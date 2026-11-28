#!/usr/bin/env python3
"""Pack ALL graph tool icons into one WebP atlas for instant paint.

Streams tiles into the atlas (no giant tile list). Compact ids[] map.
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
import time
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT / "data" / "home-graph-tools.json"
ICONS = ROOT / "doc" / "tool-icons"
OUT_WEBP = ICONS / "overview-atlas.webp"
OUT_JSON = ICONS / "overview-atlas.json"

SAFE_RE = re.compile(r"[^a-zA-Z0-9._-]+")
CELL = 24


def safe_name(tool_id: str) -> str:
    name = SAFE_RE.sub("_", tool_id).strip("_")
    return (name or "tool")[:120]


_letter_cache: dict[str, Image.Image] = {}


def letter_tile(label: str, tid: str) -> Image.Image:
    import colorsys

    key = (label[:1] + tid)[:24]
    hit = _letter_cache.get(key)
    if hit is not None:
        return hit
    h = 0
    for c in tid:
        h = (h * 31 + ord(c)) & 0xFFFFFFFF
    r, g, b = colorsys.hls_to_rgb((h % 360) / 360, 0.44, 0.38)
    im = Image.new("RGB", (CELL, CELL), (int(r * 255), int(g * 255), int(b * 255)))
    draw = ImageDraw.Draw(im)
    ch = "?"
    for c in label or tid:
        if c.isalnum():
            ch = c.upper()
            break
    try:
        font = ImageFont.load_default()
    except Exception:
        font = None
    draw.text((CELL // 2, CELL // 2), ch, fill=(255, 255, 255), anchor="mm", font=font)
    _letter_cache[key] = im
    return im


def load_tile(path: Path, label: str, tid: str) -> Image.Image:
    try:
        with Image.open(path) as im:
            im = im.convert("RGB")
            if im.size != (CELL, CELL):
                im = im.resize((CELL, CELL), Image.Resampling.BILINEAR)
            return im.copy()
    except Exception:
        return letter_tile(label, tid)


def main() -> None:
    t0 = time.time()
    print("loading tools…", flush=True)
    tools = json.loads(TOOLS.read_text(encoding="utf-8"))
    tools = [t for t in tools if isinstance(t, dict) and t.get("id")]
    n = len(tools)
    cols = max(1, int(math.ceil(math.sqrt(n))))
    rows = max(1, int(math.ceil(n / cols)))
    print(f"tiles={n} grid={cols}x{rows} px={cols*CELL}x{rows*CELL}", flush=True)

    local = set()
    with os.scandir(ICONS) as it:
        for entry in it:
            name = entry.name
            if name.endswith(".webp") and name != "overview-atlas.webp":
                local.add(name[:-5])
    print(f"local_files={len(local)}", flush=True)

    atlas = Image.new("RGB", (cols * CELL, rows * CELL), (250, 250, 250))
    ids: list[str] = []
    from_disk = 0
    for i, t in enumerate(tools):
        tid = str(t["id"])
        name = safe_name(tid)
        label = str(t.get("n") or "")
        if name in local:
            tile = load_tile(ICONS / f"{name}.webp", label, tid)
            from_disk += 1
        else:
            tile = letter_tile(label, tid)
        x = (i % cols) * CELL
        y = (i // cols) * CELL
        atlas.paste(tile, (x, y))
        ids.append(tid)
        if (i + 1) % 1000 == 0 or i + 1 == n:
            print(
                f"  {i+1}/{n} from_disk={from_disk} {time.time()-t0:.1f}s",
                flush=True,
            )

    print("encoding webp…", flush=True)
    ICONS.mkdir(parents=True, exist_ok=True)
    atlas.save(OUT_WEBP, format="WEBP", quality=55, method=3)
    OUT_JSON.write_text(
        json.dumps(
            {"cell": CELL, "cols": cols, "rows": rows, "ids": ids},
            separators=(",", ":"),
        )
        + "\n",
        encoding="utf-8",
    )
    print(
        json.dumps(
            {
                "tiles": n,
                "from_disk": from_disk,
                "cols": cols,
                "rows": rows,
                "px": f"{cols * CELL}x{rows * CELL}",
                "webp_kb": round(OUT_WEBP.stat().st_size / 1024, 1),
                "json_kb": round(OUT_JSON.stat().st_size / 1024, 1),
                "seconds": round(time.time() - t0, 1),
            },
            indent=2,
        ),
        flush=True,
    )


if __name__ == "__main__":
    main()
