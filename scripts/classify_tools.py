#!/usr/bin/env python3
"""Suggest better categories from each tool's scraped page text.

Reads the Obscura scrape cache (obscura_scrape.py) and data/tool-enrichment.json,
scores every category rule, then writes:

  data/category-overrides.json  automatic moves ("auto"), approved review rows
                                ("approved"), and rejected suggestions ("rejected")
  data/category-review.json     uncertain suggestions, each with "approve": null

Review workflow: set "approve" to true (accept), false (reject), or another
category slug (move there instead), then run:

    python scripts/classify_tools.py --apply-review

Automatic moves only happen for tools on catch-all shelves (Utilities, Free
Stuff, Online Courses, ...) with a clear winning score. Tools already in a
specific category can only appear in the review file.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))

from catalog_categories import (  # noqa: E402
    CATCH_ALL,
    EXISTING_TARGETS,
    MIN_NEW_CATEGORY_SIZE,
    NEW_CATEGORIES,
    NEW_SLUGS,
)
from catalog_subjects import EXCLUDE, RULES, TITLES  # noqa: E402
from enrichment_paths import ROOT  # noqa: E402
from obscura_scrape import load_scrape_cache  # noqa: E402

TOOLS_PATH = ROOT / "data" / "scroll-tools.json"
ENRICH_PATH = ROOT / "data" / "tool-enrichment.json"
OVERRIDES_PATH = ROOT / "data" / "category-overrides.json"
REVIEW_PATH = ROOT / "data" / "category-review.json"

STRONG_WEIGHT = 3  # name, title, site name, h1, meta/scraped description
BODY_WEIGHT = 1  # visible page text
MAX_HITS = 3  # distinct matches counted per field group
AUTO_MIN = 6  # e.g. two strong matches, or one strong + three in the body
AUTO_MARGIN = 3  # winner must beat the runner-up by this much
REVIEW_MIN = 3
SPECIFIC_REVIEW_MIN = 9  # bar for suggesting a move out of a specific category


def norm(text: str) -> str:
    text = re.sub(r"([a-z])([A-Z])", r"\1 \2", text or "").lower()
    return re.sub(r"[^a-z0-9+]+", " ", text).strip()


def build_targets(slug_titles: dict[str, str]) -> list[tuple[str, str, re.Pattern[str], set[str] | None]]:
    targets: list[tuple[str, str, re.Pattern[str], set[str] | None]] = []
    for slug, pattern, sources in RULES:
        targets.append((slug, TITLES.get(slug, slug), pattern, sources | CATCH_ALL))
    for slug, title, pattern, sources in NEW_CATEGORIES:
        targets.append((slug, title, pattern, sources))
    for slug, pattern, sources in EXISTING_TARGETS:
        targets.append((slug, slug_titles.get(slug, slug), pattern, sources))
    return targets


def hits(pattern: re.Pattern[str], text: str) -> list[re.Match[str]]:
    if not text:
        return []
    seen: dict[str, re.Match[str]] = {}
    for m in pattern.finditer(text):
        seen.setdefault(m.group(0), m)
        if len(seen) >= MAX_HITS:
            break
    return list(seen.values())


def snippet(text: str, m: re.Match[str], width: int = 60) -> str:
    a, b = max(0, m.start() - width), min(len(text), m.end() + width)
    return ("…" if a else "") + text[a:b].strip() + ("…" if b < len(text) else "")


def tool_texts(tool: dict[str, Any], scrape: dict[str, Any], enr: dict[str, Any]) -> tuple[str, str, bool]:
    """(strong text, body text, has_scraped_text)."""
    path = urlparse(tool.get("u") or "").path
    strong_parts = [tool.get("n") or "", tool.get("d") or "", path]
    body = ""
    scraped = False
    if scrape.get("ok"):
        strong_parts += [scrape.get(k) or "" for k in ("title", "site", "h1", "desc", "og", "tw")]
        body = scrape.get("text") or ""
        scraped = True
    if enr.get("x"):
        strong_parts += [enr.get("x") or "", enr.get("xd") or ""]
        scraped = True
    return norm(" ".join(strong_parts)), norm(body), scraped


def score_tool(
    base: str,
    strong: str,
    body: str,
    targets: list[tuple[str, str, re.Pattern[str], set[str] | None]],
    respect_sources: bool,
) -> list[dict[str, Any]]:
    scored: dict[str, dict[str, Any]] = {}
    for slug, title, pattern, sources in targets:
        if slug == base:
            continue
        if respect_sources and sources is not None and base not in sources:
            continue
        s_hits = hits(pattern, strong)
        b_hits = hits(pattern, body)
        if not s_hits and not b_hits:
            continue
        skip = EXCLUDE.get(slug)
        if skip and (skip.search(strong) or skip.search(body)):
            continue
        score = STRONG_WEIGHT * len(s_hits) + BODY_WEIGHT * len(b_hits)
        prev = scored.get(slug)
        if prev and prev["score"] >= score:
            continue
        m, src = (s_hits[0], strong) if s_hits else (b_hits[0], body)
        scored[slug] = {
            "slug": slug,
            "title": title,
            "score": score,
            "evidence": snippet(src, m),
        }
    return sorted(scored.values(), key=lambda r: -r["score"])


def load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def write_json(path: Path, data: Any) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def empty_overrides() -> dict[str, dict]:
    return {"auto": {}, "approved": {}, "rejected": {}}


def apply_review() -> None:
    overrides = {**empty_overrides(), **load_json(OVERRIDES_PATH, {})}
    review = load_json(REVIEW_PATH, {"rows": []})
    rows = review.get("rows") or []
    tools = load_json(TOOLS_PATH, [])
    slug_titles = {t.get("s"): t.get("c") for t in tools if t.get("s")}
    slug_titles.update(TITLES)
    slug_titles.update({s: t for s, t, _, _ in NEW_CATEGORIES})

    kept, accepted, rejected = [], 0, 0
    for row in rows:
        decision = row.get("approve")
        tid = str(row.get("id") or "")
        if decision is True or (isinstance(decision, str) and decision.strip()):
            slug = row["suggest"] if decision is True else decision.strip()
            overrides["approved"][tid] = {
                "s": slug,
                "c": slug_titles.get(slug, slug),
                "from": row.get("from"),
            }
            overrides["auto"].pop(tid, None)
            overrides["rejected"].pop(tid, None)
            accepted += 1
        elif decision is False:
            overrides["rejected"][tid] = row.get("suggest")
            overrides["auto"].pop(tid, None)
            rejected += 1
        else:
            kept.append(row)
    review["rows"] = kept
    review["count"] = len(kept)
    write_json(OVERRIDES_PATH, overrides)
    write_json(REVIEW_PATH, review)
    print(json.dumps({"accepted": accepted, "rejected": rejected, "still_pending": len(kept)}, indent=2))


def classify() -> None:
    tools: list[dict[str, Any]] = load_json(TOOLS_PATH, [])
    enrichment: dict[str, dict] = load_json(ENRICH_PATH, {})
    scraped = load_scrape_cache()
    overrides = {**empty_overrides(), **load_json(OVERRIDES_PATH, {})}
    old_review = {str(r.get("id")): r for r in (load_json(REVIEW_PATH, {}).get("rows") or [])}

    slug_titles = {t.get("s"): t.get("c") for t in tools if t.get("s")}
    targets = build_targets(slug_titles)

    current = {**overrides["auto"], **overrides["approved"]}
    auto: dict[str, dict] = {}
    review_rows: list[dict] = []
    skipped_no_text = 0

    for tool in tools:
        tid = str(tool.get("id") or "")
        if not tid or tid in overrides["approved"]:
            continue
        # Classify from the shelf the tool had before any earlier override
        prev = current.get(tid)
        base = prev["from"] if prev and prev.get("s") == tool.get("s") and prev.get("from") else tool.get("s")
        base_title = slug_titles.get(base, base)
        strong, body, has_text = tool_texts(tool, scraped.get(tid) or {}, enrichment.get(tid) or {})
        if not has_text:
            skipped_no_text += 1
            continue

        catch_all = base in CATCH_ALL
        ranked = score_tool(base, strong, body, targets, respect_sources=catch_all)
        if not ranked:
            continue
        top = ranked[0]
        runner = ranked[1]["score"] if len(ranked) > 1 else 0
        if overrides["rejected"].get(tid) == top["slug"]:
            continue

        confident = top["score"] >= AUTO_MIN and top["score"] - runner >= AUTO_MARGIN
        if catch_all and confident:
            auto[tid] = {
                "s": top["slug"],
                "c": top["title"],
                "from": base,
                "score": top["score"],
                "_row": (tool, base_title, top, runner),
            }
            continue
        if top["score"] >= (REVIEW_MIN if catch_all else SPECIFIC_REVIEW_MIN):
            review_rows.append(review_row(tool, base, base_title, top, runner, old_review))

    # New categories need enough members; otherwise send them to review instead
    new_counts = Counter(r["s"] for r in auto.values() if r["s"] in NEW_SLUGS)
    for tid in list(auto):
        row = auto[tid]
        if row["s"] in NEW_SLUGS and new_counts[row["s"]] < MIN_NEW_CATEGORY_SIZE:
            tool, base_title, top, runner = row["_row"]
            review_rows.append(review_row(tool, row["from"], base_title, top, runner, old_review))
            del auto[tid]
    for row in auto.values():
        row.pop("_row", None)

    overrides["auto"] = auto
    write_json(OVERRIDES_PATH, overrides)
    review_rows.sort(key=lambda r: (r["suggest"], -r["score"], r["name"] or ""))
    write_json(
        REVIEW_PATH,
        {
            "note": (
                "Set approve to true, false, or another category slug, then run "
                "python scripts/classify_tools.py --apply-review"
            ),
            "count": len(review_rows),
            "rows": review_rows,
        },
    )
    moves = Counter(r["s"] for r in auto.values())
    print(json.dumps(
        {
            "tools": len(tools),
            "no_scraped_text": skipped_no_text,
            "auto_moves": len(auto),
            "review_rows": len(review_rows),
            "approved_kept": len(overrides["approved"]),
            "rejected_kept": len(overrides["rejected"]),
            "top_auto_targets": moves.most_common(30),
        },
        indent=2,
    ))


def review_row(
    tool: dict[str, Any],
    base: str,
    base_title: str,
    top: dict[str, Any],
    runner: int,
    old_review: dict[str, dict],
) -> dict[str, Any]:
    tid = str(tool.get("id"))
    prev = old_review.get(tid) or {}
    keep = prev.get("approve") if prev.get("suggest") == top["slug"] else None
    return {
        "id": tid,
        "name": tool.get("n"),
        "url": tool.get("u"),
        "from": base,
        "from_title": base_title,
        "suggest": top["slug"],
        "suggest_title": top["title"],
        "score": top["score"],
        "runner_up": runner,
        "evidence": top["evidence"],
        "approve": keep,
    }


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--apply-review", action="store_true", help="Merge decided review rows into overrides")
    args = p.parse_args()
    if args.apply_review:
        apply_review()
    else:
        classify()


if __name__ == "__main__":
    main()
