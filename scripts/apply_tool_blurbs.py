#!/usr/bin/env python3
"""Merge scraped descriptions and site names into data/tool-enrichment.json.

Sources, best first:
  1. enrich_tool_blurbs.py checkpoint (GitHub API, Obscura cache, plain HTTP)
  2. obscura_scrape.py checkpoint, for tools the enricher hasn't reached yet

build_scroll_tools.py reads data/tool-enrichment.json on every build, so
results survive rebuilds. Hand-written KNOWN_BLURBS still win at build time.
Failed / skipped records leave the file unchanged. Safe to re-run.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))

from enrichment_paths import (  # noqa: E402
    ROOT,
    apply_report_path,
    legacy_results_path,
    results_path,
)
from obscura_scrape import best_description, load_scrape_cache  # noqa: E402

TOOLS_PATH = ROOT / "data" / "scroll-tools.json"
ENRICH_PATH = ROOT / "data" / "tool-enrichment.json"
RESULTS_PATH = results_path()
REPORT_PATH = apply_report_path()

# Many unrelated tools live on these hosts; their site name says nothing.
SHARED_HOSTS = {
    "github.com",
    "gist.github.com",
    "gitlab.com",
    "codeberg.org",
    "sourceforge.net",
    "huggingface.co",
    "reddit.com",
    "youtube.com",
    "archive.org",
    "oss.gallery",
    "openalternative.co",
    "sr.ht",
    "git.sr.ht",
    "blogspot.com",
    "wordpress.com",
    "notion.site",
    "vercel.app",
    "netlify.app",
}

WHITESPACE_RE = re.compile(r"\s+")
TEMPLATE_RE = re.compile(
    r"open-source popular open-source|"
    r"- open-source .+ on GitHub|"
    r"Curated free tools and student-friendly",
    re.I,
)
JUNK_TEXT_RE = re.compile(
    r"(checking (if |that )?you are (an actual )?human|verify(ing)? (that )?you are (a )?human|"
    r"are you a robot|enable javascript|javascript is (disabled|required)|just a moment|"
    r"ddos protection|checking your browser|attention required|access denied|captcha|"
    r"please (turn on|enable) (javascript|cookies)|your browser is (out of date|not supported)|"
    r"page not found|domain (is )?for sale|this site can.t be reached|client challenge|"
    r"a required part of this site couldn.t load|browser verification|confirm you are human|"
    r"complete the security check|error 403|403 forbidden|anubis could not load|"
    r"temporary service interruption)",
    re.I,
)
TITLE_SPLIT_RE = re.compile(r"\s+[|\-–—·:•»]\s+|\s*[|·•»]\s*")
BAD_NAME_RE = re.compile(
    r"^(home|homepage|welcome|index|untitled|loading|main page|just a moment|"
    r"checking your browser|attention required|access denied|"
    r"404|page not found|sign in|log in|github|client challenge|browser verification|"
    r"let.s confirm|error \d{3}|forbidden)\b",
    re.I,
)


def clean(text: str | None) -> str:
    if not text:
        return ""
    return WHITESPACE_RE.sub(" ", str(text)).strip()


def clip(text: str, hi: int) -> str:
    text = clean(text)
    if len(text) <= hi:
        return text
    cut = text[: hi + 1].rsplit(" ", 1)[0]
    return cut.rstrip(" ,.;:") + "…"


def quality(text: str) -> float:
    t = clean(text)
    if not t:
        return 0.0
    score = min(len(t), 220) / 220.0
    if TEMPLATE_RE.search(t):
        score *= 0.25
    if len(t) >= 60:
        score += 0.1
    if len(t) >= 100:
        score += 0.08
    return score


def brand_token(url: str) -> str:
    host = (urlparse(url).netloc or "").lower().removeprefix("www.")
    parts = host.split(".")
    if len(parts) >= 3 and parts[0] in {"app", "en", "web", "m", "docs", "my"}:
        parts = parts[1:]
    return re.sub(r"[^a-z0-9]", "", parts[0] if parts else "")


def site_name(site: str | None, title: str | None, url: str) -> str:
    """Short, human product name from og:site_name or the page title."""
    host = (urlparse(url).netloc or "").lower().removeprefix("www.")
    if host in SHARED_HOSTS or host.endswith((".google.com", ".github.com")):
        return ""
    site = clean(site)
    if site and 2 <= len(site) <= 40 and not BAD_NAME_RE.search(site):
        return site
    title = clean(title)
    if not title:
        return ""
    parts = [p.strip() for p in TITLE_SPLIT_RE.split(title) if p.strip()]
    brand = brand_token(url)
    for part in parts:
        squashed = re.sub(r"[^a-z0-9]", "", part.lower())
        if brand and len(brand) >= 3 and brand in squashed and len(part) <= 40:
            return part
    first = parts[0] if parts else ""
    if 2 <= len(first) <= 32 and not BAD_NAME_RE.search(first):
        return first
    return ""


def load_enricher_results(path: Path) -> dict[str, dict[str, Any]]:
    best: dict[str, dict[str, Any]] = {}
    if not path.exists():
        return best
    with path.open(encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line.startswith("{"):
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            if not row.get("ok"):
                continue
            tid = str(row.get("id") or "")
            x = clean(row.get("x"))
            if not tid or not x:
                continue
            prev = best.get(tid)
            if not prev or quality(x) >= quality(prev["x"]):
                best[tid] = {
                    "x": x,
                    "xd": clean(row.get("xd")) or None,
                    "src": row.get("source") or "enrich",
                    "site": row.get("site_name"),
                    "title": row.get("title"),
                }
    return best


def from_scrape_cache(cache: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for tid, row in cache.items():
        if not row.get("ok"):
            continue
        raw = clean(best_description(row))
        out[tid] = {
            "x": clip(raw, 140) if len(raw) >= 24 else "",
            "xd": clip(raw, 280) if len(raw) > 140 else None,
            "src": "obscura",
            "site": row.get("site"),
            "title": row.get("title"),
        }
    return out


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dry-run", action="store_true", help="Report without writing")
    p.add_argument(
        "--force-overwrite",
        action="store_true",
        help="Replace stored entries even when the new text scores lower",
    )
    p.add_argument("--results", type=Path, default=RESULTS_PATH, help="Path to blurbs.jsonl")
    args = p.parse_args()

    results = args.results
    if not results.exists() and legacy_results_path().exists():
        results = legacy_results_path()

    tools = json.loads(TOOLS_PATH.read_text(encoding="utf-8"))
    url_by_id = {str(t.get("id")): str(t.get("u") or "") for t in tools if t.get("id")}

    stored: dict[str, dict[str, Any]] = {}
    if ENRICH_PATH.exists():
        stored = json.loads(ENRICH_PATH.read_text(encoding="utf-8"))

    candidates = from_scrape_cache(load_scrape_cache())
    for tid, pack in load_enricher_results(results).items():
        base = candidates.get(tid, {})
        merged = {**base, **{k: v for k, v in pack.items() if v}}
        candidates[tid] = merged

    stats = {"candidates": len(candidates), "updated_x": 0, "updated_name": 0, "unchanged": 0}
    for tid, pack in candidates.items():
        if tid not in url_by_id:
            continue
        entry = dict(stored.get(tid) or {})
        changed = False
        if entry.get("xd") and entry.get("xd") == entry.get("x"):
            entry.pop("xd")
            changed = True
        new_x = clean(pack.get("x"))
        if JUNK_TEXT_RE.search(new_x) or len(new_x) < 24:
            new_x = ""
        if JUNK_TEXT_RE.search(entry.get("x", "")):
            entry.pop("x", None)
            entry.pop("xd", None)
            changed = True
        if new_x and (
            args.force_overwrite or quality(new_x) + 0.02 >= quality(entry.get("x", ""))
        ) and new_x != entry.get("x"):
            entry["x"] = new_x
            new_xd = clean(pack.get("xd"))
            if new_xd and new_xd != new_x:
                entry["xd"] = new_xd
            else:
                entry.pop("xd", None)
            entry["src"] = pack.get("src") or "scrape"
            stats["updated_x"] += 1
            changed = True
        name = site_name(pack.get("site"), pack.get("title"), url_by_id[tid])
        if JUNK_TEXT_RE.search(name) or BAD_NAME_RE.search(name):
            name = ""
        if JUNK_TEXT_RE.search(entry.get("name", "")):
            entry.pop("name")
            changed = True
        if name and name != entry.get("name"):
            entry["name"] = name
            stats["updated_name"] += 1
            changed = True
        if changed:
            stored[tid] = entry
        else:
            stats["unchanged"] += 1

    stored = {k: v for k, v in stored.items() if v}
    stats["stored_total"] = len(stored)
    stats["dry_run"] = bool(args.dry_run)
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(stats, indent=2) + "\n", encoding="utf-8")

    if not args.dry_run:
        ENRICH_PATH.write_text(
            json.dumps(dict(sorted(stored.items())), ensure_ascii=False, separators=(",", ":"))
            + "\n",
            encoding="utf-8",
        )
        print(f"Wrote {ENRICH_PATH}")
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
