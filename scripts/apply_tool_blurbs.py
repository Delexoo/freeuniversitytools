#!/usr/bin/env python3
"""Merge successful enrichment records into data/scroll-tools.json.

Reads the enrichment checkpoint (from enrich_tool_blurbs.py) and updates
each matching tool's `x` (short blurb) and optional `xd` (longer detail).

Failed / skipped records leave tools unchanged. Safe to re-run as enrichment
progresses.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

from enrichment_paths import (  # noqa: E402
    ROOT,
    apply_report_path,
    legacy_results_path,
    results_path,
)

TOOLS_PATH = ROOT / "data" / "scroll-tools.json"
RESULTS_PATH = results_path()
REPORT_PATH = apply_report_path()

WHITESPACE_RE = re.compile(r"\s+")
TEMPLATE_RE = re.compile(
    r"open-source popular open-source|"
    r"- open-source .+ on GitHub|"
    r"Curated free tools and student-friendly",
    re.I,
)


def clean(text: str | None) -> str:
    if not text:
        return ""
    return WHITESPACE_RE.sub(" ", str(text)).strip()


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


def load_best_results(path: Path) -> dict[str, dict[str, Any]]:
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
            xd = clean(row.get("xd"))
            if not tid or not x:
                continue
            prev = best.get(tid)
            if not prev or quality(x) >= quality(clean(prev.get("x"))):
                best[tid] = {"x": x, "xd": xd or None, "source": row.get("source")}
    return best


def apply(
    tools: list[dict[str, Any]],
    enrichments: dict[str, dict[str, Any]],
    *,
    only_better: bool = True,
) -> dict[str, int]:
    updated_x = 0
    updated_xd = 0
    skipped = 0
    for tool in tools:
        tid = str(tool.get("id") or "")
        pack = enrichments.get(tid)
        if not pack:
            continue
        new_x = clean(pack.get("x"))
        new_xd = clean(pack.get("xd"))
        old_x = clean(tool.get("x"))
        old_xd = clean(tool.get("xd"))
        changed = False

        if new_x and (
            not only_better or quality(new_x) + 0.02 >= quality(old_x)
        ):
            if new_x != old_x:
                tool["x"] = new_x
                updated_x += 1
                changed = True
        if new_xd and (
            not old_xd or not only_better or quality(new_xd) + 0.02 >= quality(old_xd)
        ):
            if new_xd != old_xd:
                tool["xd"] = new_xd
                updated_xd += 1
                changed = True
        if not changed:
            skipped += 1
    return {
        "matched": len(enrichments),
        "updated_x": updated_x,
        "updated_xd": updated_xd,
        "unchanged": skipped,
    }


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--dry-run",
        action="store_true",
        help="Report changes without writing scroll-tools.json",
    )
    p.add_argument(
        "--force-overwrite",
        action="store_true",
        help="Apply enrichment even when quality score is slightly lower",
    )
    p.add_argument(
        "--results",
        type=Path,
        default=RESULTS_PATH,
        help="Path to blurbs.jsonl",
    )
    args = p.parse_args()

    results = args.results
    if not results.exists():
        legacy = legacy_results_path()
        if legacy.exists():
            results = legacy
        else:
            raise SystemExit(f"No enrichment results at {args.results}")

    tools: list[dict[str, Any]] = json.loads(
        TOOLS_PATH.read_text(encoding="utf-8")
    )
    enrichments = load_best_results(results)
    stats = apply(
        tools,
        enrichments,
        only_better=not args.force_overwrite,
    )
    stats["tools"] = len(tools)
    stats["dry_run"] = bool(args.dry_run)

    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(stats, indent=2) + "\n", encoding="utf-8")

    if not args.dry_run and (stats["updated_x"] or stats["updated_xd"]):
        TOOLS_PATH.write_text(
            json.dumps(tools, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )
        print(f"Wrote {TOOLS_PATH}")
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
