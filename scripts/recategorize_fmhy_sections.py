#!/usr/bin/env python3
"""Create dedicated FMHY-driven categories and move imported tools into them."""

from __future__ import annotations

import json
import re
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
HTML_PATH = ROOT / "data" / "student-directory.html"
STAGING_PATH = ROOT / "scripts" / "_staging_new_tools.json"

FMHY_SOURCE_TO_SLUG = {
    "fmhy:https://fmhy.net/torrenting": ("torrenting", "Torrenting"),
    "fmhy:https://fmhy.net/downloading": ("downloading", "Downloading"),
    "fmhy:https://fmhy.net/mobile": ("mobile-tools", "Mobile Tools"),
    "fmhy:https://fmhy.net/linux-macos": ("linux-macos-tools", "Linux & macOS Tools"),
    "fmhy:https://fmhy.net/non-english": ("non-english-tools", "Non-English Tools"),
}

SECTION_RE = re.compile(
    r'(<section class="tool-category"[^>]*\bdata-category="([^"]+)"[^>]*>\s*'
    r'<h3 class="category-title">([^<]*)</h3>\s*'
    r'<div class="category-tools">\s*)(.*?)(\s*</div>\s*</section>)',
    re.DOTALL,
)

ANCHOR_RE = re.compile(
    r'(<a\s+href="([^"]+)"[^>]*class="tool-link"[^>]*>.*?</a>)',
    re.DOTALL | re.IGNORECASE,
)


def norm_url(url: str) -> str:
    p = urlparse(url.strip().rstrip("/"))
    host = (p.netloc or "").lower().replace("www.", "")
    path = p.path.rstrip("/")
    return f"{host}{path}".lower()


def section_block(slug: str, title: str) -> str:
    return (
        f'\n<section class="tool-category" data-category="{slug}">\n'
        f' <h3 class="category-title">{title}</h3>\n'
        f' <div class="category-tools">\n'
        f' </div>\n'
        f' </section>\n'
    )


def main() -> None:
    html = HTML_PATH.read_text(encoding="utf-8")
    staged = json.loads(STAGING_PATH.read_text(encoding="utf-8"))

    move_map: dict[str, tuple[str, str]] = {}
    for row in staged:
        src = str(row.get("source") or "")
        target = FMHY_SOURCE_TO_SLUG.get(src)
        if not target:
            continue
        u = str(row.get("u") or "").strip()
        if not u:
            continue
        move_map[norm_url(u)] = target

    sections: list[dict] = []
    for m in SECTION_RE.finditer(html):
        start, slug, title, body, end = m.groups()
        anchors = [am.group(1) for am in ANCHOR_RE.finditer(body)]
        section = {
            "full": m.group(0),
            "start": start,
            "slug": slug,
            "title": title,
            "anchors": anchors,
            "end": end,
        }
        sections.append(section)

    by_slug = {s["slug"]: s for s in sections}

    # Ensure target categories exist
    for _, (slug, title) in FMHY_SOURCE_TO_SLUG.items():
        if slug not in by_slug:
            html += section_block(slug, title)

    # Re-parse after potentially appending sections
    sections = []
    for m in SECTION_RE.finditer(html):
        start, slug, title, body, end = m.groups()
        anchors = [am.group(1) for am in ANCHOR_RE.finditer(body)]
        sections.append(
            {
                "full": m.group(0),
                "start": start,
                "slug": slug,
                "title": title,
                "anchors": anchors,
                "end": end,
            }
        )
    by_slug = {s["slug"]: s for s in sections}

    moved = 0
    moved_by_slug: dict[str, int] = {}
    captured: dict[str, list[str]] = {slug: [] for slug, _ in FMHY_SOURCE_TO_SLUG.values()}

    # Remove anchors from current categories and collect for target categories.
    for section in sections:
        kept: list[str] = []
        for a in section["anchors"]:
            m = re.search(r'href="([^"]+)"', a)
            href = m.group(1) if m else ""
            key = norm_url(href) if href else ""
            target = move_map.get(key)
            if target:
                to_slug, _ = target
                if to_slug != section["slug"]:
                    captured[to_slug].append(a)
                    moved += 1
                    moved_by_slug[to_slug] = moved_by_slug.get(to_slug, 0) + 1
                    continue
            kept.append(a)
        section["anchors"] = kept

    # Append captured anchors to target categories.
    for slug, anchors in captured.items():
        if not anchors:
            continue
        by_slug[slug]["anchors"].extend(anchors)

    # Rebuild html
    new_parts = []
    cursor = 0
    for m, section in zip(SECTION_RE.finditer(html), sections):
        new_parts.append(html[cursor : m.start()])
        body = "\n".join(section["anchors"])
        if body:
            body = body + "\n"
        rebuilt = section["start"] + body + section["end"]
        new_parts.append(rebuilt)
        cursor = m.end()
    new_parts.append(html[cursor:])
    out = "".join(new_parts)
    HTML_PATH.write_text(out, encoding="utf-8")

    print(
        json.dumps(
            {
                "targets": sorted({slug for slug, _ in FMHY_SOURCE_TO_SLUG.values()}),
                "move_candidates": len(move_map),
                "moved": moved,
                "moved_by_slug": moved_by_slug,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
