# Enrich tool blurbs

Resumable full-catalog job that upgrades vague tool descriptions in `data/scroll-tools.json` for richer focus-mode tooltips.

## Sources

1. **GitHub API**, `description` + `topics` for `github.com/owner/repo` URLs  
2. **Site meta**, `og:description` / `twitter:description` / `<meta name="description">`  
3. **Fallback**, first meaningful paragraph on the page

## Setup

```bash
pip install -r requirements-audit.txt
```

Optional (much higher GitHub rate limits):

```bash
set GITHUB_TOKEN=ghp_...
```

## Run

```bash
# Full catalog over time (resumable; vague blurbs first)
python scripts/enrich_tool_blurbs.py

# Smoke test
python scripts/enrich_tool_blurbs.py --limit 50

# Merge successful results into scroll-tools.json
python scripts/apply_tool_blurbs.py

# Preview merge only
python scripts/apply_tool_blurbs.py --dry-run
```

Useful flags:

- `--limit N`, process N tools then stop  
- `--force`, ignore checkpoint rows and re-fetch the selected set  
- `--all`, include tools that already look fine (still skips checkpoint hits unless `--force`)  
- `--concurrency 6`, parallel workers  
- `--host-spacing 0.35` / `--github-spacing 0.8`, polite per-host delays  

## Outputs

Checkpoints are written **outside the web root** so Live Server does not constantly reload:

- Windows: `%LOCALAPPDATA%\freeuniversitytools\enrichment\`
- Fallback: `.cache/enrichment/` in the repo

Files:

- `blurbs.jsonl`, one JSON record per attempt (resume checkpoint)  
- `summary.json`, last run counts  
- `apply-report.json`, last apply stats  

Re-run enrich + apply periodically; tooltips pick up new `x` / `xd` fields after a hard refresh. Only `apply_tool_blurbs.py` writes `data/scroll-tools.json`.
