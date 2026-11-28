#!/usr/bin/env python3
"""Resize + compress doc/tool-icons to tiny WebP (and PNG fallback).

Graph nodes are ~10-12px circles, so 64px source is plenty. Replaces large
raw downloads in place: keeps `{id}.webp` (+ small `{id}.png` when WebP fails
or --keep-png). Updates manifest.json with ids that have a usable file.

Usage:
  python scripts/optimize_tool_icons.py
  python scripts/optimize_tool_icons.py --size 64 --quality 78
"""
from __future__ import annotations

import argparse
import io
import json
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "doc" / "tool-icons"
MANIFEST_PATH = OUT_DIR / "manifest.json"
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".ico", ".svg"}


def open_image(data: bytes) -> Image.Image | None:
    try:
        im = Image.open(io.BytesIO(data))
        im = ImageOps.exif_transpose(im)
        # Flatten animated / palette / alpha onto opaque RGBA then RGB
        if getattr(im, "is_animated", False):
            im.seek(0)
        if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
            rgba = im.convert("RGBA")
            bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
            bg.paste(rgba, mask=rgba.split()[-1])
            return bg.convert("RGB")
        return im.convert("RGB")
    except (UnidentifiedImageError, OSError, ValueError):
        return None


def fit_square(im: Image.Image, size: int) -> Image.Image:
    # Cover-fit into square so canvas drawImage fills the circle cleanly
    w, h = im.size
    if w <= 0 or h <= 0:
        return im.resize((size, size), Image.Resampling.LANCZOS)
    scale = max(size / w, size / h)
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    left = (nw - size) // 2
    top = (nh - size) // 2
    return resized.crop((left, top, left + size, top + size))


def encode_webp(im: Image.Image, quality: int) -> bytes:
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=quality, method=4)
    return buf.getvalue()


def encode_png(im: Image.Image) -> bytes:
    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def stem_id(path: Path) -> str:
    return path.stem


def optimize_one(
    path: Path, size: int, quality: int, keep_png: bool, force: bool
) -> tuple[str, str, int, int]:
    """Returns (id, status, before_bytes, after_bytes)."""
    before = path.stat().st_size
    tid = stem_id(path)
    webp_path = OUT_DIR / f"{tid}.webp"
    png_path = OUT_DIR / f"{tid}.png"

    if (
        not force
        and webp_path.exists()
        and webp_path.stat().st_size > 40
        and webp_path.stat().st_size <= 6_000
        and path.resolve() != webp_path.resolve()
    ):
        # Already have a small webp; drop bulky original if different
        if path.suffix.lower() != ".webp" and before > 6_000:
            try:
                path.unlink()
            except OSError:
                pass
        return tid, "skip", before, webp_path.stat().st_size

    data = path.read_bytes()
    im = open_image(data)
    if im is None:
        return tid, "bad", before, 0

    square = fit_square(im, size)
    webp_bytes = encode_webp(square, quality)
    png_bytes = encode_png(square)

    # Prefer WebP; keep PNG only if smaller or requested
    webp_path.write_bytes(webp_bytes)
    after = len(webp_bytes)

    # Default: WebP only (graph + modern browsers). Optional tiny PNG fallback.
    if keep_png:
        png_path.write_bytes(png_bytes)
        after += len(png_bytes)
    elif png_path.exists() and png_path.resolve() != webp_path.resolve():
        try:
            png_path.unlink()
        except OSError:
            pass

    # Remove non-canonical originals (jpg/gif/huge names)
    if path.resolve() not in (webp_path.resolve(), png_path.resolve()):
        try:
            path.unlink()
        except OSError:
            pass

    return tid, "ok", before, after


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--size", type=int, default=48)
    ap.add_argument("--quality", type=int, default=68)
    ap.add_argument(
        "--keep-png",
        action="store_true",
        help="Also write a tiny PNG beside each WebP (larger on disk)",
    )
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    keep_png = bool(args.keep_png)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    files = [
        p
        for p in OUT_DIR.iterdir()
        if p.is_file() and p.suffix.lower() in IMAGE_EXTS and p.name != "manifest.json"
    ]
    # Dedupe by stem: process largest first so we keep best source
    by_stem: dict[str, list[Path]] = {}
    for p in files:
        by_stem.setdefault(stem_id(p), []).append(p)
    for stem, paths in by_stem.items():
        paths.sort(key=lambda x: x.stat().st_size, reverse=True)

    print(f"Optimizing {len(by_stem)} icons in {OUT_DIR} -> {args.size}px webp q={args.quality}")
    ok = bad = skip = 0
    before_total = after_total = 0
    ids: set[str] = set()

    for i, (stem, paths) in enumerate(sorted(by_stem.items()), 1):
        primary = paths[0]
        tid, status, before, after = optimize_one(
            primary, args.size, args.quality, keep_png, args.force
        )
        before_total += before
        after_total += after
        if status == "ok":
            ok += 1
            ids.add(tid)
        elif status == "skip":
            skip += 1
            ids.add(tid)
        else:
            bad += 1
        # Drop sibling formats left behind
        for extra in paths[1:]:
            if extra.suffix.lower() in IMAGE_EXTS and extra.name not in (
                f"{stem}.webp",
                f"{stem}.png",
            ):
                try:
                    extra.unlink()
                except OSError:
                    pass
        if i % 200 == 0 or i == len(by_stem):
            print(f"  {i}/{len(by_stem)} ok={ok} skip={skip} bad={bad}")

    # Refresh ids from what actually exists
    ids = set()
    for p in OUT_DIR.iterdir():
        if p.suffix.lower() in (".webp", ".png") and p.stat().st_size > 40:
            ids.add(p.stem)

    MANIFEST_PATH.write_text(
        json.dumps(
            {"ids": sorted(ids), "format": "webp", "size": args.size},
            separators=(",", ":"),
        )
        + "\n",
        encoding="utf-8",
    )
    print(
        json.dumps(
            {
                "ok": ok,
                "skip": skip,
                "bad": bad,
                "ids": len(ids),
                "before_mb": round(before_total / 1e6, 2),
                "after_mb": round(after_total / 1e6, 2),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
