#!/usr/bin/env python3
"""Scrape every catalog tool's live page with Obscura (headless browser).

Obscura renders JavaScript, so single-page apps that return an empty shell to
plain HTTP still give us a real title, description, and body text. Results go
to a resumable JSONL checkpoint outside the web root; classify_tools.py and
enrich_tool_blurbs.py read it.

Obscura: https://github.com/h4ckf0r0day/obscura (see enrich_tool_blurbs.md).

    python scripts/obscura_scrape.py --limit 200
    python scripts/obscura_scrape.py --only-slugs utilities,free-stuff
    python scripts/obscura_scrape.py --retry-errors
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from collections import Counter, defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))

from enrichment_paths import ROOT, obscura_dir, scrape_path  # noqa: E402

TOOLS_PATH = ROOT / "data" / "scroll-tools.json"
DEAD_PATH = ROOT / "data" / "dead-links-review.json"
SCRAPE_PATH = scrape_path()

# Store listings and file hosts don't describe the tool itself.
SKIP_HOSTS = {
    "chromewebstore.google.com",
    "addons.mozilla.org",
    "microsoftedge.microsoft.com",
    "play.google.com",
    "apps.apple.com",
    "apps.microsoft.com",
    "drive.google.com",
    "docs.google.com",
    "t.me",
}

EVAL_JS = r"""(() => {
  const meta = (sel) => {
    const el = document.querySelector(sel);
    return el ? (el.getAttribute("content") || "").trim() : "";
  };
  const squash = (s, n) => (s || "").replace(/\s+/g, " ").trim().slice(0, n);
  let text = "";
  const root = document.querySelector("main, article, [role=main]") || document.body;
  if (root) {
    const copy = root.cloneNode(true);
    copy.querySelectorAll("script,style,noscript,svg,nav,footer,header,template,iframe")
      .forEach((n) => n.remove());
    text = squash(copy.textContent, 1500);
  }
  const h1 = document.querySelector("h1");
  return JSON.stringify({
    title: squash(document.title, 300),
    site: meta('meta[property="og:site_name"]'),
    desc: meta('meta[name="description"]'),
    og: meta('meta[property="og:description"]'),
    tw: meta('meta[name="twitter:description"]'),
    h1: h1 ? squash(h1.textContent, 200) : "",
    lang: document.documentElement.getAttribute("lang") || "",
    text,
    final_url: location.href,
  });
})()"""

SOFT_404_RE = re.compile(
    r"\b(page not found|404 not found|error 404|this page (does not|doesn't) exist|"
    r"site (is )?(not found|unavailable|suspended|discontinued)|account (has been )?suspended|"
    r"no longer available|this site can.t be reached|deployment not found|"
    r"there isn.t a github pages site here)\b",
    re.I,
)
CHALLENGE_RE = re.compile(
    r"^(just a moment|checking your browser|attention required|please wait|"
    r"verifying you are human|ddos-guard|access denied|one more step)\b",
    re.I,
)
PARKED_RE = re.compile(
    r"\b(domain (is |may be )?for sale|buy this domain|this domain is parked|parked (free|domain)|"
    r"domain parking|hugedomains|sedo(parking)?\.com|dan\.com|afternic|"
    r"the domain name .{0,40} is for sale|godaddy\.com/domainsearch)\b",
    re.I,
)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def find_obscura(explicit: str | None = None) -> str | None:
    """OBSCURA_BIN, then PATH, then the default install folder."""
    for cand in (explicit, os.environ.get("OBSCURA_BIN")):
        if cand and Path(cand).is_file():
            return str(cand)
    found = shutil.which("obscura")
    if found:
        return found
    exe = "obscura.exe" if os.name == "nt" else "obscura"
    local = obscura_dir() / exe
    return str(local) if local.is_file() else None


def host_of(url: str) -> str:
    try:
        return (urlparse(url).netloc or "").lower().removeprefix("www.")
    except Exception:
        return ""


def load_scrape_cache(path: Path = SCRAPE_PATH) -> dict[str, dict[str, Any]]:
    """Latest record per tool id (later lines win)."""
    out: dict[str, dict[str, Any]] = {}
    if not path.exists():
        return out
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
                out[str(tid)] = normalize_row(row)
    return out


def best_description(row: dict[str, Any]) -> str:
    """Pick the most useful description text from a scrape record."""
    for key in ("desc", "og", "tw"):
        val = (row.get(key) or "").strip()
        if len(val) >= 24:
            return val
    text = (row.get("text") or "").strip()
    for chunk in re.split(r"(?<=[.!?])\s+", text):
        if 40 <= len(chunk) <= 400:
            return chunk
    return ""


def error_code(raw: str) -> str:
    """Collapse Obscura's error text into a short code."""
    low = (raw or "").lower()
    if "robots.txt" in low:
        return "robots_blocked"
    if "dns error" in low or "no such host" in low or "name or service not known" in low:
        return "dns_not_found"
    if "timeout" in low or "timed out" in low:
        return "timeout"
    if "tls" in low or "certificate" in low or "handshake" in low:
        return "tls_error"
    if "connect" in low or "connection refused" in low or "connection reset" in low:
        return "connection_failed"
    return "other_error"


# Error codes that point to a site that is gone, not just slow or guarded
DEAD_ERRORS = {"dns_not_found", "connection_failed", "tls_error"}
LIKELY_DEAD = DEAD_ERRORS | {"parked_domain", "soft_404"}


def dead_reason(row: dict[str, Any]) -> str | None:
    err = row.get("error")
    if err:
        return err if err in DEAD_ERRORS else None
    blob = " ".join(str(row.get(k) or "") for k in ("title", "h1", "desc", "text"))[:3000]
    if PARKED_RE.search(blob):
        return "parked_domain"
    head = " ".join(str(row.get(k) or "") for k in ("title", "h1"))
    if SOFT_404_RE.search(head) or (len(row.get("text") or "") < 400 and SOFT_404_RE.search(blob)):
        return "soft_404"
    if not any((row.get(k) or "").strip() for k in ("title", "desc", "og", "text")):
        return "empty_page"
    return None


def interleave_by_host(tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Round-robin across hosts so one batch never hammers the same site."""
    queues: dict[str, deque] = defaultdict(deque)
    order: list[str] = []
    for t in tools:
        h = host_of(t["u"])
        if h not in queues:
            order.append(h)
        queues[h].append(t)
    out: list[dict[str, Any]] = []
    while order:
        nxt: list[str] = []
        for h in order:
            out.append(queues[h].popleft())
            if queues[h]:
                nxt.append(h)
        order = nxt
    return out


def chunks(items: list[Any], size: int) -> Iterable[list[Any]]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


def run_batch(
    binary: str,
    batch: list[dict[str, Any]],
    args: argparse.Namespace,
) -> list[dict[str, Any]]:
    urls = [t["u"] for t in batch]
    cmd = [binary]
    if args.obey_robots:
        cmd.append("--obey-robots")
    if args.user_agent:
        cmd += ["--user-agent", args.user_agent]
    cmd += [
        "scrape",
        *urls,
        "--concurrency",
        str(args.concurrency),
        "--timeout",
        str(args.timeout),
        "--format",
        "json",
        "--quiet",
        "--eval",
        EVAL_JS,
    ]
    waves = -(-len(urls) // max(1, args.concurrency))
    budget = args.batch_timeout or (waves * (args.timeout + 10) + 60)
    stamp = utc_now()
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=budget,
        )
        payload = json.loads(proc.stdout or "{}")
    except subprocess.TimeoutExpired:
        return [
            {"id": t["id"], "url": t["u"], "ok": False, "error": "batch_timeout", "fetched_at": stamp}
            for t in batch
        ]
    except json.JSONDecodeError:
        return [
            {"id": t["id"], "url": t["u"], "ok": False, "error": "bad_output", "fetched_at": stamp}
            for t in batch
        ]

    by_url: dict[str, dict[str, Any]] = {}
    for res in payload.get("results") or []:
        by_url.setdefault(str(res.get("url") or ""), res)

    rows: list[dict[str, Any]] = []
    for t in batch:
        res = by_url.get(t["u"]) or {}
        row: dict[str, Any] = {
            "id": t["id"],
            "url": t["u"],
            "ok": False,
            "error": None,
            "fetched_at": stamp,
        }
        if not res:
            row["error"] = "missing_result"
        elif res.get("error"):
            row["error"] = error_code(str(res["error"]))
            row["error_detail"] = str(res["error"])[:200]
        else:
            data: dict[str, Any] = {}
            raw = res.get("eval")
            if isinstance(raw, str):
                try:
                    data = json.loads(raw)
                except json.JSONDecodeError:
                    data = {}
            elif isinstance(raw, dict):
                data = raw
            if not data.get("title") and res.get("title"):
                data["title"] = res["title"]
            row.update({k: data.get(k) or "" for k in (
                "title", "site", "desc", "og", "tw", "h1", "lang", "text", "final_url"
            )})
            row["ok"] = True
        if row["ok"] and CHALLENGE_RE.search((row.get("title") or "").strip()):
            # Bot wall, not the site's content; the site itself is usually fine
            row["ok"] = False
            row["error"] = "bot_challenge"
            row["dead"] = None
        else:
            row["dead"] = dead_reason(row)
        if row["dead"] and row["ok"]:
            row["ok"] = False
        rows.append(row)
    return rows


def normalize_row(row: dict[str, Any]) -> dict[str, Any]:
    """Upgrade checkpoint rows written before error codes existed."""
    err = row.get("error")
    known = {"robots_blocked", "dns_not_found", "timeout", "tls_error", "connection_failed",
             "other_error", "bot_challenge", "batch_timeout", "bad_output", "missing_result"}
    if err and err not in known:
        row["error_detail"] = str(err)[:200]
        row["error"] = error_code(str(err))
    if row.get("ok") and CHALLENGE_RE.search((row.get("title") or "").strip()):
        row["ok"] = False
        row["error"] = "bot_challenge"
    if row.get("error") or not row.get("ok"):
        row["dead"] = dead_reason(row) if row.get("error") != "bot_challenge" else None
    return row


def write_dead_report(cache: dict[str, dict[str, Any]], tools: list[dict[str, Any]]) -> int:
    by_id = {str(t.get("id")): t for t in tools}
    likely: list[dict[str, Any]] = []
    unverified: list[dict[str, Any]] = []
    errors: Counter = Counter()
    for tid, row in cache.items():
        tool = by_id.get(tid)
        if not tool:
            continue
        normalize_row(row)
        if row.get("error"):
            errors[row["error"]] += 1
        reason = row.get("dead")
        if not reason:
            continue
        entry = {
            "id": tid,
            "name": tool.get("n"),
            "url": tool.get("u"),
            "category": tool.get("c"),
            "reason": reason,
            "title": row.get("title") or "",
            "detail": row.get("error_detail") or "",
            "checked_at": row.get("fetched_at"),
        }
        entry["failed_checks"] = row.get("fail_streak") or 1
        confirmed = reason in ("parked_domain", "soft_404") or entry["failed_checks"] >= 2
        (likely if reason in LIKELY_DEAD and confirmed else unverified).append(entry)
    for group in (likely, unverified):
        group.sort(key=lambda r: (r["reason"], r["category"] or "", r["name"] or ""))
    DEAD_PATH.write_text(
        json.dumps(
            {
                "note": (
                    "Report only. Nothing here is removed automatically; check each link by "
                    "hand. likely_dead = parked domains, 404 pages, and DNS/connection/TLS "
                    "failures seen on two checks in a row. unverified = a single failed check "
                    "(run --retry-errors to confirm) or a page that loaded but rendered nothing "
                    "readable (often a JavaScript app). Timeouts, robots.txt blocks, and bot "
                    "walls are counted in errors but not listed."
                ),
                "likely_dead_count": len(likely),
                "unverified_count": len(unverified),
                "errors": dict(errors.most_common()),
                "likely_dead": likely,
                "unverified": unverified,
            },
            ensure_ascii=False,
            indent=1,
        )
        + "\n",
        encoding="utf-8",
    )
    return len(likely)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--limit", type=int, default=0, help="Only scrape N tools this run")
    p.add_argument("--force", action="store_true", help="Re-scrape tools already in the checkpoint")
    p.add_argument("--retry-errors", action="store_true", help="Re-scrape tools whose last attempt failed")
    p.add_argument("--only-slugs", default="", help="Comma-separated category slugs to scrape")
    p.add_argument("--batch", type=int, default=50, help="URLs per Obscura process")
    p.add_argument("--concurrency", type=int, default=8, help="Parallel pages per batch")
    p.add_argument("--timeout", type=int, default=35, help="Per-page navigation timeout (s)")
    p.add_argument("--batch-timeout", type=int, default=0, help="Kill a batch after N seconds")
    p.add_argument("--pause", type=float, default=1.0, help="Seconds to wait between batches")
    p.add_argument("--ignore-robots", dest="obey_robots", action="store_false",
                   help="Do not check robots.txt (default: obey it)")
    p.add_argument("--user-agent", default="", help="Override Obscura's User-Agent")
    p.add_argument("--obscura", default="", help="Path to the obscura binary")
    p.add_argument("--report-only", action="store_true", help="Only rebuild dead-links-review.json")
    args = p.parse_args()

    tools: list[dict[str, Any]] = json.loads(TOOLS_PATH.read_text(encoding="utf-8"))
    cache = load_scrape_cache()

    if args.report_only:
        print(f"Dead-link candidates: {write_dead_report(cache, tools)} -> {DEAD_PATH}")
        return

    binary = find_obscura(args.obscura or None)
    if not binary:
        raise SystemExit(
            "Obscura not found. Install it (see scripts/enrich_tool_blurbs.md), "
            "put it on PATH, or set OBSCURA_BIN."
        )

    only = {s.strip() for s in args.only_slugs.split(",") if s.strip()}
    pending = []
    for t in tools:
        tid, url = str(t.get("id") or ""), str(t.get("u") or "")
        if not tid or not url.startswith("http"):
            continue
        if host_of(url) in SKIP_HOSTS:
            continue
        if only and t.get("s") not in only:
            continue
        prev = cache.get(tid)
        if prev and not args.force:
            if not args.retry_errors or prev.get("ok"):
                continue
        pending.append({"id": tid, "u": url})

    pending = interleave_by_host(pending)
    if args.limit > 0:
        pending = pending[: args.limit]

    print(f"Obscura: {binary}")
    print(f"Scraping {len(pending)} tools (checkpoint has {len(cache)}; catalog {len(tools)})")
    print(f"Checkpoint: {SCRAPE_PATH}")

    SCRAPE_PATH.parent.mkdir(parents=True, exist_ok=True)
    ok_n = fail_n = 0
    started = time.monotonic()
    for i, batch in enumerate(chunks(pending, max(1, args.batch)), start=1):
        rows = run_batch(binary, batch, args)
        with SCRAPE_PATH.open("a", encoding="utf-8", newline="\n") as f:
            for row in rows:
                prev = cache.get(str(row["id"])) or {}
                if row.get("dead"):
                    row["fail_streak"] = (prev.get("fail_streak") or (1 if prev.get("dead") else 0)) + 1
                # Page text can contain lone surrogates, which UTF-8 cannot store.
                f.write(json.dumps(row, ensure_ascii=True) + "\n")
                cache[str(row["id"])] = row
        ok_n += sum(1 for r in rows if r.get("ok"))
        fail_n += sum(1 for r in rows if not r.get("ok"))
        done = ok_n + fail_n
        rate = done / max(1e-6, time.monotonic() - started)
        print(f"  batch {i}: {done}/{len(pending)} ok={ok_n} fail={fail_n} ({rate:.1f}/s)", flush=True)
        if args.pause and done < len(pending):
            time.sleep(args.pause)

    dead_n = write_dead_report(cache, tools)
    print(json.dumps(
        {"attempted": len(pending), "ok": ok_n, "fail": fail_n, "dead_candidates": dead_n},
        indent=2,
    ))


if __name__ == "__main__":
    main()
