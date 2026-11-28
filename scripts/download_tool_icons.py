#!/usr/bin/env python3
"""Download tool icons into doc/tool-icons/ for the home graph.

Deep search order per tool:
  1) local doc/ brand assets referenced by `i`
  2) bundled `i` / `f` URLs (+ .webp/.png variants)
  3) GitHub owner avatar
  4) Google favicon V2 + s2
  5) DuckDuckGo icons
  6) icon.horse
  7) site /favicon.ico and /apple-touch-icon.png

Saves compressed 48px WebP. Safe to interrupt/restart.
"""
from __future__ import annotations

import argparse
import io
import json
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from PIL import Image, ImageOps, UnidentifiedImageError

ROOT = Path(__file__).resolve().parent.parent
TOOLS_PATH = ROOT / "data" / "scroll-tools.json"
DOC_DIR = ROOT / "doc"
OUT_DIR = ROOT / "doc" / "tool-icons"
MANIFEST_PATH = OUT_DIR / "manifest.json"

USER_AGENT = (
    "Mozilla/5.0 (compatible; FreeUniversityToolsIconBot/2.0; "
    "+https://freeuniversitytools.com)"
)
SAFE_RE = re.compile(r"[^a-zA-Z0-9._-]+")
ICON_SIZE = 48
WEBP_QUALITY = 68


def safe_name(tool_id: str) -> str:
    name = SAFE_RE.sub("_", tool_id).strip("_")
    return (name or "tool")[:120]


def host_from_tool(tool: dict[str, Any]) -> str:
    domain = str(tool.get("d") or "").strip().lower()
    if domain:
        return domain[4:] if domain.startswith("www.") else domain
    url = str(tool.get("u") or "").strip()
    try:
        host = urlparse(url).hostname or ""
        host = host.lower()
        return host[4:] if host.startswith("www.") else host
    except Exception:
        return ""


def url_variants(url: str) -> list[str]:
    u = str(url or "").strip()
    if not u:
        return []
    out = [u]
    lower = u.lower()
    if lower.endswith(".png"):
        out.append(u[:-4] + ".webp")
        out.append(u[:-4] + ".jpg")
    elif lower.endswith(".jpg") or lower.endswith(".jpeg"):
        base = u.rsplit(".", 1)[0]
        out.append(base + ".webp")
        out.append(base + ".png")
    elif lower.endswith(".webp"):
        out.append(u[:-5] + ".png")
    # de-dupe
    seen: set[str] = set()
    uniq: list[str] = []
    for x in out:
        if x not in seen:
            seen.add(x)
            uniq.append(x)
    return uniq


def local_doc_candidates(bundled: str) -> list[Path]:
    """If `i` points at our repo doc/, try local webp/png first."""
    if not bundled:
        return []
    m = re.search(r"/doc/([^/?#]+)$", bundled.replace("\\", "/"))
    if not m:
        return []
    name = m.group(1)
    stem = Path(name).stem
    paths = [
        DOC_DIR / f"{stem}.webp",
        DOC_DIR / f"{stem}.png",
        DOC_DIR / f"{stem}.jpg",
        DOC_DIR / name,
    ]
    return [p for p in paths if p.exists() and p.stat().st_size > 40]


def icon_candidates(tool: dict[str, Any]) -> list[str]:
    urls: list[str] = []
    push = urls.append

    bundled = str(tool.get("i") or "").strip()
    fallback = str(tool.get("f") or "").strip()
    for u in url_variants(bundled) + url_variants(fallback):
        if "FreeUniversityTools.png" in u or "FreeUniversityTools.webp" in u:
            continue
        push(u)

    page = str(tool.get("u") or "")
    if "github.com/" in page.lower():
        try:
            parts = [p for p in urlparse(page).path.split("/") if p]
            if parts:
                push(f"https://github.com/{parts[0]}.png?size=64")
        except Exception:
            pass

    host = host_from_tool(tool)
    if host:
        # Aggregators first (fast + usually good), then direct site icons
        push(
            "https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON"
            f"&fallback_opts=TYPE,SIZE,URL&url=https://{host}&size=128"
        )
        push(f"https://www.google.com/s2/favicons?domain={host}&sz=128")
        push(f"https://icons.duckduckgo.com/ip3/{host}.ico")
        push(f"https://icon.horse/icon/{host}")
        push(f"https://{host}/apple-touch-icon.png")
        push(f"https://{host}/favicon.ico")
        push(f"https://www.{host}/apple-touch-icon.png")
        push(f"https://www.{host}/favicon.ico")

    # de-dupe preserve order
    seen: set[str] = set()
    out: list[str] = []
    for u in urls:
        if not u or u in seen:
            continue
        seen.add(u)
        out.append(u)
    return out


def fetch_bytes(url: str, timeout: float = 6.0) -> bytes | None:
    req = Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        },
    )
    try:
        with urlopen(req, timeout=timeout) as res:
            ctype = (res.headers.get("Content-Type") or "").lower()
            data = res.read(2_500_000)
            if not data or len(data) < 40:
                return None
            if ctype.startswith("text/html") or ctype.startswith("application/json"):
                if b"<svg" not in data[:400].lower():
                    return None
            # Reject tiny 16x16 google placeholders later in compress
            return data
    except (HTTPError, URLError, TimeoutError, ValueError, OSError):
        return None


def compress_icon(data: bytes) -> bytes | None:
    try:
        im = Image.open(io.BytesIO(data))
        im = ImageOps.exif_transpose(im)
        if getattr(im, "is_animated", False):
            im.seek(0)
        if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
            rgba = im.convert("RGBA")
            bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
            bg.paste(rgba, mask=rgba.split()[-1])
            im = bg.convert("RGB")
        else:
            im = im.convert("RGB")
    except (UnidentifiedImageError, OSError, ValueError):
        return None

    w, h = im.size
    if w < 8 or h < 8:
        return None
    # Skip nearly-blank / default tiny glyphs when we can do better later
    scale = max(ICON_SIZE / w, ICON_SIZE / h)
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    left = (nw - ICON_SIZE) // 2
    top = (nh - ICON_SIZE) // 2
    square = resized.crop((left, top, left + ICON_SIZE, top + ICON_SIZE))

    buf = io.BytesIO()
    square.save(buf, format="WEBP", quality=WEBP_QUALITY, method=4)
    out = buf.getvalue()
    if len(out) < 40:
        return None
    return out


def already_cached(name: str) -> bool:
    webp = OUT_DIR / f"{name}.webp"
    return webp.exists() and webp.stat().st_size > 40


def download_one(tool: dict[str, Any], force: bool) -> tuple[str, bool, str]:
    tid = str(tool.get("id") or "")
    name = safe_name(tid)
    if already_cached(name) and not force:
        return name, True, "exists"

    # 1) Local doc assets first (instant, no network)
    bundled = str(tool.get("i") or "").strip()
    for path in local_doc_candidates(bundled):
        try:
            data = path.read_bytes()
        except OSError:
            continue
        compressed = compress_icon(data)
        if compressed:
            (OUT_DIR / f"{name}.webp").write_bytes(compressed)
            return name, True, f"local:{path.name}"

    # 2) Deep remote search
    for url in icon_candidates(tool):
        data = fetch_bytes(url)
        if not data:
            continue
        compressed = compress_icon(data)
        if not compressed:
            continue
        (OUT_DIR / f"{name}.webp").write_bytes(compressed)
        return name, True, url
    return name, False, "fail"


def write_manifest(ids: set[str]) -> None:
    # Always discover from disk so restarts stay accurate
    disk = {
        p.stem
        for p in OUT_DIR.glob("*.webp")
        if p.name != "overview-atlas.webp" and p.stat().st_size > 40
    }
    ids |= disk
    MANIFEST_PATH.write_text(
        json.dumps(
            {"ids": sorted(ids), "format": "webp", "size": ICON_SIZE},
            separators=(",", ":"),
        )
        + "\n",
        encoding="utf-8",
    )


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--limit", type=int, default=0)
    p.add_argument("--force", action="store_true")
    p.add_argument("--workers", type=int, default=10)
    p.add_argument(
        "--missing-only",
        action="store_true",
        help="Only tools without a local WebP yet",
    )
    p.add_argument(
        "--github-only",
        action="store_true",
        help="Only download icons for tools typed/hosted as GitHub",
    )
    args = p.parse_args()

    tools: list[dict[str, Any]] = json.loads(
        TOOLS_PATH.read_text(encoding="utf-8")
    )
    tools = [t for t in tools if isinstance(t, dict) and t.get("id")]

    if args.github_only:
        tools = [
            t
            for t in tools
            if (t.get("t") == "github")
            or "github.com/" in str(t.get("u") or "").lower()
        ]

    existing_names = {
        p.stem
        for p in OUT_DIR.glob("*.webp")
        if p.name != "overview-atlas.webp" and p.stat().st_size > 40
    }
    if args.missing_only and not args.force:
        tools = [
            t
            for t in tools
            if safe_name(str(t["id"])) not in existing_names
        ]

    # Prefer tools with a dedicated logo URL, then by rank
    tools.sort(
        key=lambda t: (
            0
            if (t.get("i") and "FreeUniversityTools" not in str(t.get("i")))
            else 1,
            t.get("r") or 99,
            str(t.get("id") or ""),
        )
    )
    if args.limit > 0:
        tools = tools[: args.limit]

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    existing = set(existing_names)

    print(
        f"Downloading icons for {len(tools)} tools -> {OUT_DIR} "
        f"(workers={args.workers}, missing_only={args.missing_only})",
        flush=True,
    )
    ok = fail = 0
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futs = {pool.submit(download_one, t, args.force): t for t in tools}
        done = 0
        for fut in as_completed(futs):
            name, success, info = fut.result()
            done += 1
            if success:
                ok += 1
                existing.add(name)
            else:
                fail += 1
            if done % 100 == 0 or done == len(futs):
                print(
                    f"  progress {done}/{len(futs)} ok={ok} fail={fail} last={info[:80]}",
                    flush=True,
                )
                if done % 500 == 0:
                    write_manifest(existing)

    write_manifest(existing)
    print(
        json.dumps(
            {"ok": ok, "fail": fail, "cached": len(existing)},
            indent=2,
        ),
        flush=True,
    )


if __name__ == "__main__":
    main()
