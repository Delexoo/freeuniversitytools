#!/usr/bin/env python3
"""Resumable full-catalog tool blurb enricher.

Sources (priority):
  1. GitHub REST API description + topics for github.com/owner/repo
  2. Obscura scrape cache (JS-rendered meta / Open Graph / body text),
     written by scripts/obscura_scrape.py
  3. Site meta / Open Graph / Twitter description (plain HTTP)
  4. First meaningful paragraph as a last resort

Writes JSONL checkpoints outside the web root (safe to interrupt/restart).
Apply results with: python scripts/apply_tool_blurbs.py
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import shutil
import time
from collections import defaultdict
from datetime import datetime, timezone
from html import unescape
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

try:
    from bs4 import BeautifulSoup
except ImportError:  # pragma: no cover
    BeautifulSoup = None  # type: ignore

# Allow `python scripts/enrich_tool_blurbs.py` without installing a package
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from enrichment_paths import (  # noqa: E402
    ROOT,
    enrichment_dir,
    legacy_results_path,
    results_path,
    summary_path,
)
from obscura_scrape import best_description, load_scrape_cache  # noqa: E402

TOOLS_PATH = ROOT / "data" / "scroll-tools.json"
OUT_DIR = enrichment_dir()
RESULTS_PATH = results_path()
SUMMARY_PATH = summary_path()
FLUSH_EVERY = 25

USER_AGENT = (
    "FreeUniversityToolsBlurbBot/1.0 (+https://freeuniversitytools.com; research)"
)
GITHUB_API = "https://api.github.com"

TEMPLATE_RE = re.compile(
    r"open-source popular open-source|"
    r"- open-source .+ on GitHub|"
    r"Curated free tools and student-friendly|"
    r"- download media or files from the web|"
    r"Browse free tools linked",
    re.I,
)
BOILERPLATE_RE = re.compile(
    r"^(home|welcome|loading|just a moment|sign in|log in|subscribe|"
    r"cookie|privacy policy|terms of service|enable javascript|"
    r"attention required|access denied)\b",
    re.I,
)
SOFT_404_RE = re.compile(
    r"page not found|does(?: not|n't) exist|404 error|nothing here|"
    r"no longer available|domain for sale|parked domain",
    re.I,
)
WHITESPACE_RE = re.compile(r"\s+")
TAG_RE = re.compile(r"<[^>]+>")
REPO_PATH_RE = re.compile(r"^/([^/]+)/([^/]+)(?:/|$)", re.I)

META_PATTERNS = [
    re.compile(
        r'<meta[^>]+property=["\']og:description["\'][^>]+content=["\']([^"\']+)["\']',
        re.I,
    ),
    re.compile(
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:description["\']',
        re.I,
    ),
    re.compile(
        r'<meta[^>]+name=["\']twitter:description["\'][^>]+content=["\']([^"\']+)["\']',
        re.I,
    ),
    re.compile(
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+name=["\']twitter:description["\']',
        re.I,
    ),
    re.compile(
        r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']+)["\']',
        re.I,
    ),
    re.compile(
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+name=["\']description["\']',
        re.I,
    ),
]


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def clean_text(raw: str | None) -> str:
    if not raw:
        return ""
    text = unescape(TAG_RE.sub(" ", raw))
    text = WHITESPACE_RE.sub(" ", text).strip()
    return text


def clip(text: str, lo: int, hi: int) -> str:
    text = clean_text(text)
    if len(text) <= hi:
        return text
    cut = text[: hi + 1]
    if " " in cut:
        cut = cut.rsplit(" ", 1)[0]
    return cut.rstrip(" ,.;:") + "…"


def is_junk(text: str) -> bool:
    t = clean_text(text)
    if len(t) < 24:
        return True
    if BOILERPLATE_RE.search(t):
        return True
    if SOFT_404_RE.search(t):
        return True
    # Too repetitive / template-like
    words = t.lower().split()
    if len(words) >= 6 and len(set(words)) <= 3:
        return True
    return False


def quality_score(text: str) -> float:
    """Higher is better. Used so we never replace good blurbs with worse ones."""
    t = clean_text(text)
    if not t:
        return 0.0
    score = min(len(t), 220) / 220.0
    if TEMPLATE_RE.search(t):
        score *= 0.25
    if is_junk(t):
        score *= 0.2
    # Prefer sentences that look specific
    if re.search(r"\b(for|that|with|from|to)\b", t, re.I):
        score += 0.08
    if len(t) >= 60:
        score += 0.1
    if len(t) >= 100:
        score += 0.08
    return score


def needs_enrichment(tool: dict[str, Any]) -> bool:
    x = clean_text(tool.get("x") or "")
    if not x:
        return True
    if len(x) < 48:
        return True
    if TEMPLATE_RE.search(x):
        return True
    if quality_score(x) < 0.45:
        return True
    # Still enrich later for xd if missing, but lower priority
    if not clean_text(tool.get("xd") or ""):
        return True
    return False


def priority_key(tool: dict[str, Any]) -> tuple:
    x = clean_text(tool.get("x") or "")
    vague = 0
    if TEMPLATE_RE.search(x):
        vague = 0
    elif len(x) < 40:
        vague = 1
    elif len(x) < 60:
        vague = 2
    elif not clean_text(tool.get("xd") or ""):
        vague = 3
    else:
        vague = 4
    return (vague, len(x), tool.get("id") or "")


def parse_github_repo(url: str) -> tuple[str, str] | None:
    try:
        p = urlparse(url)
    except Exception:
        return None
    host = (p.netloc or "").lower()
    if host not in {"github.com", "www.github.com"}:
        return None
    m = REPO_PATH_RE.match(p.path or "")
    if not m:
        return None
    owner, repo = m.group(1), m.group(2)
    if owner.lower() in {
        "features",
        "topics",
        "settings",
        "marketplace",
        "organizations",
        "login",
        "join",
        "about",
        "pricing",
        "explore",
        "sponsors",
        "collections",
        "events",
        "codespaces",
        "issues",
        "pulls",
        "notifications",
    }:
        return None
    if repo.lower().endswith(".git"):
        repo = repo[:-4]
    return owner, repo


def extract_meta_description(html: str) -> str:
    for pat in META_PATTERNS:
        m = pat.search(html)
        if m:
            text = clean_text(m.group(1))
            if text and not is_junk(text):
                return text
    return ""


def extract_paragraph(html: str) -> str:
    if BeautifulSoup is None:
        # Fallback: crude first long text blob
        text = clean_text(TAG_RE.sub(" ", html[:80000]))
        for chunk in re.split(r"(?<=[.!?])\s+", text):
            if len(chunk) >= 40 and not is_junk(chunk):
                return chunk
        return ""
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "header"]):
        tag.decompose()
    for sel in ("main p", "article p", ".markdown-body p", "p"):
        for node in soup.select(sel):
            text = clean_text(node.get_text(" ", strip=True))
            if len(text) >= 40 and not is_junk(text):
                return text
    return ""


def normalize_pair(raw: str, topics: list[str] | None = None) -> tuple[str, str]:
    raw = clean_text(raw)
    if topics:
        topic_bit = ", ".join(topics[:4])
        if topic_bit and topic_bit.lower() not in raw.lower():
            raw = f"{raw} ({topic_bit})" if raw else topic_bit
    xd = clip(raw, 80, 280)
    x = clip(raw, 48, 140)
    return x, xd


def load_checkpoint(path: Path) -> dict[str, dict[str, Any]]:
    done: dict[str, dict[str, Any]] = {}
    if not path.exists():
        return done
    with path.open(encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line.startswith("{"):
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            tid = row.get("id")
            if tid:
                done[str(tid)] = row
    return done


class ResultWriter:
    """Buffer JSONL lines so we don't touch disk on every single tool."""

    def __init__(self, path: Path, flush_every: int = FLUSH_EVERY) -> None:
        self.path = path
        self.flush_every = max(1, flush_every)
        self._buf: list[str] = []
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def append(self, row: dict[str, Any]) -> None:
        self._buf.append(json.dumps(row, ensure_ascii=False))
        if len(self._buf) >= self.flush_every:
            self.flush()

    def flush(self) -> None:
        if not self._buf:
            return
        with self.path.open("a", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(self._buf) + "\n")
        self._buf.clear()


def migrate_legacy_checkpoint() -> None:
    legacy = legacy_results_path()
    if not legacy.exists() or RESULTS_PATH.exists():
        return
    RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(legacy, RESULTS_PATH)
    print(f"Migrated checkpoint {legacy} -> {RESULTS_PATH}")


class HostGate:
    def __init__(self, spacing: float) -> None:
        self.spacing = spacing
        self._next: dict[str, float] = defaultdict(float)
        self._lock = asyncio.Lock()

    async def wait(self, host: str) -> None:
        async with self._lock:
            now = time.monotonic()
            due = self._next[host]
            delay = max(0.0, due - now)
            self._next[host] = max(now, due) + self.spacing
        if delay:
            await asyncio.sleep(delay)


async def fetch_github(
    client: httpx.AsyncClient,
    owner: str,
    repo: str,
    token: str | None,
    gate: HostGate,
) -> tuple[str, list[str], str]:
    await gate.wait("api.github.com")
    headers = {"Accept": "application/vnd.github+json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    r = await client.get(
        f"{GITHUB_API}/repos/{owner}/{repo}",
        headers=headers,
        timeout=20.0,
    )
    if r.status_code == 403 and "rate limit" in r.text.lower():
        return "", [], "github_rate_limit"
    if r.status_code == 404:
        return "", [], "github_not_found"
    r.raise_for_status()
    data = r.json()
    desc = clean_text(data.get("description") or "")
    topics = [clean_text(t) for t in (data.get("topics") or []) if t]
    return desc, topics, "github_api"


async def fetch_site(
    client: httpx.AsyncClient,
    url: str,
    gate: HostGate,
) -> tuple[str, str]:
    host = urlparse(url).netloc.lower() or "unknown"
    await gate.wait(host)
    r = await client.get(
        url,
        timeout=18.0,
        follow_redirects=True,
    )
    if r.status_code >= 400:
        return "", f"http_{r.status_code}"
    ctype = (r.headers.get("content-type") or "").lower()
    if "text/html" not in ctype and "application/xhtml" not in ctype and ctype:
        # Still try if body looks like HTML
        body_head = r.text[:200].lower()
        if "<html" not in body_head and "<!doctype" not in body_head:
            return "", "non_html"
    html = r.text[:180_000]
    if SOFT_404_RE.search(html[:4000]):
        return "", "soft_404"
    meta = extract_meta_description(html)
    if meta:
        return meta, "meta"
    para = extract_paragraph(html)
    if para:
        return para, "paragraph"
    return "", "empty"


async def enrich_one(
    client: httpx.AsyncClient,
    tool: dict[str, Any],
    token: str | None,
    gh_gate: HostGate,
    web_gate: HostGate,
    scraped: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    tid = str(tool.get("id") or "")
    url = str(tool.get("u") or "")
    old_x = clean_text(tool.get("x") or "")
    old_xd = clean_text(tool.get("xd") or "")
    old_score = max(quality_score(old_x), quality_score(old_xd) * 0.9)

    row: dict[str, Any] = {
        "id": tid,
        "url": url,
        "name": tool.get("n"),
        "ok": False,
        "source": None,
        "x": None,
        "xd": None,
        "topics": [],
        "error": None,
        "old_x": old_x,
        "fetched_at": utc_now(),
    }

    snap = (scraped or {}).get(tid) or {}
    obscura_raw = best_description(snap) if snap.get("ok") else ""
    if snap.get("ok"):
        row["site_name"] = (snap.get("site") or "").strip() or None
        row["title"] = (snap.get("title") or "").strip() or None

    try:
        repo = parse_github_repo(url)
        raw = ""
        topics: list[str] = []
        source = ""

        if repo:
            owner, name = repo
            raw, topics, source = await fetch_github(
                client, owner, name, token, gh_gate
            )
            if source == "github_rate_limit" and not obscura_raw:
                row["error"] = source
                return row
            if not raw and obscura_raw:
                raw, source = obscura_raw, "obscura"
            elif not raw:
                # Fall through to HTML scrape of the repo page
                raw2, source2 = await fetch_site(client, url, web_gate)
                if raw2:
                    raw, source = raw2, source2
        elif obscura_raw and not is_junk(obscura_raw):
            raw, source = obscura_raw, "obscura"
        else:
            raw, source = await fetch_site(client, url, web_gate)

        if not raw or is_junk(raw):
            row["error"] = source or "no_text"
            return row

        x, xd = normalize_pair(raw, topics)
        new_score = max(quality_score(x), quality_score(xd) * 0.95)
        if new_score + 0.05 < old_score and old_x:
            # Keep existing if clearly better; still store candidate for review
            row["error"] = "kept_existing_better"
            row["candidate_x"] = x
            row["candidate_xd"] = xd
            row["source"] = source
            return row

        row.update(
            {
                "ok": True,
                "source": source,
                "x": x,
                "xd": xd,
                "topics": topics,
            }
        )
        return row
    except httpx.TimeoutException:
        row["error"] = "timeout"
        return row
    except httpx.HTTPError as e:
        row["error"] = f"http:{type(e).__name__}"
        return row
    except Exception as e:  # pragma: no cover
        row["error"] = f"error:{type(e).__name__}:{e}"
        return row


async def run(args: argparse.Namespace) -> None:
    migrate_legacy_checkpoint()
    tools: list[dict[str, Any]] = json.loads(
        TOOLS_PATH.read_text(encoding="utf-8")
    )
    done = {} if args.force else load_checkpoint(RESULTS_PATH)
    token = args.token or os.environ.get("GITHUB_TOKEN") or None
    scraped = load_scrape_cache()
    print(f"Obscura scrape cache: {len(scraped)} records")

    pending = [
        t
        for t in tools
        if t.get("id")
        and t.get("u")
        and str(t["id"]) not in done
        and (args.force or needs_enrichment(t) or args.all)
    ]
    pending.sort(key=priority_key)
    if args.limit and args.limit > 0:
        pending = pending[: args.limit]

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    writer = ResultWriter(RESULTS_PATH, flush_every=FLUSH_EVERY)
    print(
        f"Enriching {len(pending)} tools "
        f"(checkpoint has {len(done)}; catalog {len(tools)})"
    )
    print(f"Checkpoint: {RESULTS_PATH}")

    gh_gate = HostGate(args.github_spacing)
    web_gate = HostGate(args.host_spacing)
    sem = asyncio.Semaphore(args.concurrency)
    ok_n = fail_n = 0
    lock = asyncio.Lock()

    limits = httpx.Limits(
        max_connections=max(8, args.concurrency * 2),
        max_keepalive_connections=args.concurrency,
    )

    async with httpx.AsyncClient(
        headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/json"},
        limits=limits,
        http2=True,
    ) as client:

        async def worker(tool: dict[str, Any]) -> None:
            nonlocal ok_n, fail_n
            async with sem:
                row = await enrich_one(
                    client, tool, token, gh_gate, web_gate, scraped
                )
            async with lock:
                writer.append(row)
                if row.get("ok"):
                    ok_n += 1
                else:
                    fail_n += 1
                total = ok_n + fail_n
                if total % 25 == 0 or total == len(pending):
                    print(
                        f"  progress {total}/{len(pending)} "
                        f"ok={ok_n} fail={fail_n}"
                    )

        try:
            await asyncio.gather(*(worker(t) for t in pending))
        finally:
            writer.flush()

    summary = {
        "finished_at": utc_now(),
        "attempted": len(pending),
        "ok": ok_n,
        "fail": fail_n,
        "checkpoint_total": len(load_checkpoint(RESULTS_PATH)),
        "results_path": str(RESULTS_PATH),
    }
    SUMMARY_PATH.write_text(
        json.dumps(summary, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(summary, indent=2))


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--limit", type=int, default=0, help="Only process N tools")
    p.add_argument(
        "--force",
        action="store_true",
        help="Ignore checkpoint and re-fetch everything selected",
    )
    p.add_argument(
        "--all",
        action="store_true",
        help="Include tools that already look fine (still skip checkpoint hits)",
    )
    p.add_argument("--concurrency", type=int, default=6)
    p.add_argument("--host-spacing", type=float, default=0.35)
    p.add_argument("--github-spacing", type=float, default=0.8)
    p.add_argument(
        "--token",
        default="",
        help="GitHub token (or set GITHUB_TOKEN)",
    )
    args = p.parse_args()
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
