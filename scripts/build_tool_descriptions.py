#!/usr/bin/env python3
"""Build data/tool-descriptions.json for graph tooltips.

Uses the hand-written catalog notes, plus longer notes for tools that need
more than one short line. Skips generic filler such as "online tool at …".
"""
from __future__ import annotations

import ast
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "scripts" / "catalog_blurbs.py"
TOOLS = ROOT / "data" / "home-graph-tools.json"
SCROLL = ROOT / "data" / "scroll-tools.json"
OUT = ROOT / "data" / "tool-descriptions.json"

GENERIC_RE = re.compile(
    r", (online tool at |web tool for |AI-powered tool|everyday utility|"
    r"open-source .+ repository|browser add-on|mobile or desktop app)"
)

# Longer than the one-line catalog note. Shown in the graph tooltip.
DETAIL = {
    "fontjoy.com": (
        "Jack Qiao's generator for pairing Google Fonts. It suggests a headline, "
        "an introduction, and body text that share a theme and still contrast. "
        "Lock fonts you want to keep, generate another mix, or choose one yourself, "
        "and edit the sample text."
    ),
    "cs50.harvard.edu": (
        "Harvard's introduction to computer science and programming, taught by "
        "David Malan. Lectures, shorts, labs, and problem sets are free on the "
        "course site. A verified certificate on edX is optional and paid."
    ),
    "cs50.harvard.edu/x": (
        "The public, self-paced version of CS50 for learners outside Harvard. "
        "It uses the same lectures and problem sets, and it is free to audit. "
        "A verified certificate is optional and paid."
    ),
    "cs50.harvard.edu/python": (
        "CS50's Introduction to Programming with Python, taught by David Malan. "
        "It is a free Harvard course with its own lectures and problem sets, "
        "separate from CS50x. A verified certificate is optional and paid."
    ),
}


def known_blurbs() -> dict[str, str]:
    tree = ast.parse(SRC.read_text(encoding="utf-8"))
    for node in tree.body:
        if not isinstance(node, ast.Assign):
            continue
        for target in node.targets:
            if isinstance(target, ast.Name) and target.id == "KNOWN_BLURBS":
                data = ast.literal_eval(node.value)
                if isinstance(data, dict):
                    return {str(k): str(v).strip() for k, v in data.items() if v}
    raise SystemExit("KNOWN_BLURBS not found")


def usable(text: str, allow_generic: bool = False) -> str:
    cleaned = " ".join(str(text or "").split())
    if not cleaned:
        return ""
    if allow_generic:
        return cleaned
    if GENERIC_RE.search(cleaned):
        return ""
    if cleaned.endswith("on GitHub") or "popular open-source project" in cleaned:
        return ""
    return cleaned


def main() -> None:
    notes = known_blurbs()
    notes.update(DETAIL)
    tools = json.loads(TOOLS.read_text(encoding="utf-8"))
    scroll = {
        str(tool.get("id")): str(tool.get("x") or "")
        for tool in json.loads(SCROLL.read_text(encoding="utf-8"))
        if isinstance(tool, dict) and tool.get("id")
    }
    out: dict[str, str] = {}
    for tool in tools:
        if not isinstance(tool, dict) or not tool.get("id"):
            continue
        tid = str(tool["id"])
        domain = str(tool.get("d") or "").lower()
        url = str(tool.get("u") or "").lower()
        text = notes.get(tid) or notes.get(domain) or ""
        if not text:
            for key, value in notes.items():
                if "/" in key and key in url:
                    text = value
                    break
        if tid in DETAIL or domain in DETAIL:
            text = usable(text, allow_generic=True)
        else:
            text = usable(text) or usable(scroll.get(tid, ""))
        if text:
            out[tid] = text
    OUT.write_text(
        json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(
        json.dumps(
            {
                "tools": len(out),
                "cs50": out.get("cs50.harvard.edu", ""),
            }
        )
    )


if __name__ == "__main__":
    main()
