"""Shared paths for tool-blurb enrichment.

Checkpoints live outside the web root so Live Server / file watchers
do not constantly reload the site while the job runs.
"""
from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def enrichment_dir() -> Path:
    base = os.environ.get("LOCALAPPDATA") or os.environ.get("XDG_CACHE_HOME")
    if base:
        path = Path(base) / "freeuniversitytools" / "enrichment"
    else:
        path = ROOT / ".cache" / "enrichment"
    path.mkdir(parents=True, exist_ok=True)
    return path


def obscura_dir() -> Path:
    """Default install folder for the Obscura binaries (never committed)."""
    return enrichment_dir().parent / "obscura"


def scrape_path() -> Path:
    return enrichment_dir() / "scrape.jsonl"


def results_path() -> Path:
    return enrichment_dir() / "blurbs.jsonl"


def summary_path() -> Path:
    return enrichment_dir() / "summary.json"


def apply_report_path() -> Path:
    return enrichment_dir() / "apply-report.json"


def legacy_results_path() -> Path:
    return ROOT / "data" / "enrichment" / "blurbs.jsonl"
