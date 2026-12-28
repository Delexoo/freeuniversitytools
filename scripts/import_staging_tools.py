#!/usr/bin/env python3
"""Append staged tools into data/student-directory.html category sections."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
from catalog_filters import REMOVED_URLS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
HTML_PATH = ROOT / "data" / "student-directory.html"
STAGING = ROOT / "scripts" / "_staging_new_tools.json"

SECTION_RE = re.compile(
    r'(<section class="tool-category"[^>]*\bdata-category="([^"]+)"[^>]*>.*?'
    r'<div class="category-tools">)(.*?)(</div>\s*</section>)',
    re.DOTALL,
)
HREF_RE = re.compile(r'<a\s+href="([^"]+)"[^>]*class="tool-link"', re.I)


def norm_url(url: str) -> str:
    p = urlparse(url.strip().rstrip("/"))
    host = (p.netloc or "").lower().replace("www.", "")
    path = p.path.rstrip("/")
    return f"{host}{path}".lower()


def domain_of(url: str) -> str:
    try:
        return urlparse(url).netloc.lower().replace("www.", "")
    except Exception:
        return ""


def esc_attr(value: str) -> str:
    return (
        str(value)
        .replace("&", "&amp;")
        .replace('"', "&quot;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


def esc_text(value: str) -> str:
    return (
        str(value)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


def tool_markup(tool: dict) -> str:
    url = tool["u"]
    name = tool["n"]
    pricing = tool.get("p") or "free"
    domain = tool.get("d") or domain_of(url)
    icon = f"https://icon.horse/icon/{domain}" if domain else "https://icon.horse/icon/example.com"
    return (
        f'<a href="{esc_attr(url)}" target="_blank" rel="noopener noreferrer" '
        f'class="tool-link" data-pricing="{esc_attr(pricing)}">'
        f'<img src="{esc_attr(icon)}" data-fallback="{esc_attr(icon)}" alt="" '
        f'class="tool-link-icon">'
        f'<span class="tool-link-name">{esc_text(name)}</span></a>'
    )


def main() -> None:
    if not STAGING.exists():
        print("Missing staging file:", STAGING)
        sys.exit(1)
    tools = json.loads(STAGING.read_text(encoding="utf-8"))
    if not isinstance(tools, list):
        print("Staging JSON must be a list")
        sys.exit(1)

    html = HTML_PATH.read_text(encoding="utf-8")
    existing = {norm_url(h) for h in HREF_RE.findall(html)} | set(REMOVED_URLS)

    by_slug: dict[str, list[dict]] = {}
    skipped_dup = 0
    skipped_bad = 0
    for tool in tools:
        if not isinstance(tool, dict):
            skipped_bad += 1
            continue
        url = str(tool.get("u") or "").strip()
        name = str(tool.get("n") or "").strip()
        slug = str(tool.get("s") or "").strip()
        if not url or not name or not slug:
            skipped_bad += 1
            continue
        key = norm_url(url)
        if key in existing:
            skipped_dup += 1
            continue
        existing.add(key)
        by_slug.setdefault(slug, []).append(tool)

    missing_slugs = sorted(s for s in by_slug if f'data-category="{s}"' not in html)
    if missing_slugs:
        print("WARNING: categories missing in HTML (tools skipped):", missing_slugs)
        for s in missing_slugs:
            skipped_bad += len(by_slug.pop(s, []))

    imported = 0
    imported_by: dict[str, int] = {}

    def replacer(match: re.Match[str]) -> str:
        nonlocal imported
        prefix, slug, body, suffix = match.group(1), match.group(2), match.group(3), match.group(4)
        batch = by_slug.get(slug) or []
        if not batch:
            return match.group(0)
        # Append before closing div; keep existing whitespace style
        chunks = [tool_markup(t) for t in batch]
        addition = "\n".join(chunks)
        if body and not body.endswith("\n"):
            addition = "\n" + addition
        elif not body.endswith("\n"):
            addition = addition + "\n"
        else:
            addition = addition + "\n"
        imported += len(batch)
        imported_by[slug] = imported_by.get(slug, 0) + len(batch)
        # consume so we don't double-insert if regex somehow re-enters
        by_slug[slug] = []
        return prefix + body + addition + suffix

    new_html = SECTION_RE.sub(replacer, html)
    leftover = sum(len(v) for v in by_slug.values())
    if leftover:
        print("WARNING: could not place", leftover, "tools (section match miss)")

    if imported:
        HTML_PATH.write_text(new_html, encoding="utf-8")

    print(
        json.dumps(
            {
                "staged": len(tools),
                "imported": imported,
                "skipped_dup": skipped_dup,
                "skipped_bad": skipped_bad,
                "by_slug": dict(sorted(imported_by.items(), key=lambda x: (-x[1], x[0]))),
                "wrote": bool(imported),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
