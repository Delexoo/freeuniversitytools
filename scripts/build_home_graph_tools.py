#!/usr/bin/env python3
"""Build a slim data/home-graph-tools.json for the home force-graph.

Keeps only fields the graph needs. Drops long enrichment blurbs and redundant
category titles so first paint stays fast (~half the previous payload).
"""
from __future__ import annotations

import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "scroll-tools.json"
OUT = ROOT / "data" / "home-graph-tools.json"
ICONS = ROOT / "doc" / "tool-icons"
# Graph needs: id, name, url, type, slug, domain, rank, price
# Skip blurbs (x/xd), tooltips use domain; keeps first paint light
KEEP = ("id", "n", "u", "t", "s", "d", "r", "p", "c", "b")
SAFE_RE = __import__("re").compile(r"[^a-zA-Z0-9._-]+")


def safe_icon_name(tool_id: str) -> str:
    name = SAFE_RE.sub("_", tool_id).strip("_")
    return (name or "tool")[:120]


def main() -> None:
    tools = json.loads(SRC.read_text(encoding="utf-8"))
    # scandir is far faster than Path.glob+stat on large icon folders
    local_ids = set()
    with os.scandir(ICONS) as it:
        for entry in it:
            name = entry.name
            if not name.endswith(".webp") or name == "overview-atlas.webp":
                continue
            if entry.is_file(follow_symlinks=False):
                local_ids.add(name[:-5])
    slim = []
    local_marked = 0
    for t in tools:
        if not isinstance(t, dict) or not t.get("id"):
            continue
        row = {}
        for k in KEEP:
            if k not in t:
                continue
            row[k] = t[k]
        # Tiny flag: local WebP exists, avoids 404 cascades + huge manifest
        if safe_icon_name(str(t["id"])) in local_ids:
            row["L"] = 1
            local_marked += 1
        slim.append(row)

    OUT.write_text(
        json.dumps(slim, separators=(",", ":"), ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    src_mb = SRC.stat().st_size / 1e6
    out_mb = OUT.stat().st_size / 1e6
    print(
        json.dumps(
            {
                "tools": len(slim),
                "local_icons": local_marked,
                "src_mb": round(src_mb, 2),
                "out_mb": round(out_mb, 2),
                "fields": list(KEEP) + ["L?"],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
