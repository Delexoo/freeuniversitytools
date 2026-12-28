# Scrape, describe, and recategorize tools

This pipeline reads each tool's live page so the catalog gets accurate descriptions, real site names, and better categories.

[Obscura](https://github.com/h4ckf0r0day/obscura) is an open-source headless browser written in Rust. It runs JavaScript, so sites that send plain HTTP an empty app shell still return a real title, description, and page text.

## Pipeline

```text
data/student-directory.html
  -> build_scroll_tools.py      -> data/scroll-tools.json
  -> obscura_scrape.py          -> scrape.jsonl (checkpoint, outside the repo)
  -> enrich_tool_blurbs.py      -> blurbs.jsonl (optional: GitHub API + HTTP fallback)
  -> classify_tools.py          -> data/category-overrides.json, data/category-review.json
  -> apply_tool_blurbs.py       -> data/tool-enrichment.json
  -> build_scroll_tools.py      (uses overrides + enrichment)
  -> build_home_categories.py, build_home_graph_tools.py, build_tool_descriptions.py
```

`data/tool-enrichment.json` and `data/category-overrides.json` are committed. Every build reads them, so scraped results survive rebuilds.

## Install Obscura (Windows)

With [Scoop](https://scoop.sh/):

```powershell
scoop install https://raw.githubusercontent.com/h4ckf0r0day/obscura/main/scoop/obscura.json
```

Or download `obscura-x86_64-windows.zip` from [Releases](https://github.com/h4ckf0r0day/obscura/releases) and extract it to `%LOCALAPPDATA%\freeuniversitytools\obscura\`. Keep `obscura.exe`, `obscura-worker.exe`, and the DLLs together.

`obscura_scrape.py` looks for the binary in `OBSCURA_BIN`, then on `PATH`, then in that folder. Never commit the binaries.

Python deps (for the optional HTTP enricher):

```bash
pip install -r requirements-audit.txt
```

## Run

```bash
# 1. Scrape live pages (resumable; interrupt and re-run any time)
python scripts/obscura_scrape.py --limit 200          # smoke test
python scripts/obscura_scrape.py                      # full catalog, several hours
python scripts/obscura_scrape.py --only-slugs utilities,free-stuff
python scripts/obscura_scrape.py --retry-errors       # retry failed pages

# 2. Optional: GitHub API descriptions + plain-HTTP fallback for unscraped sites
python scripts/enrich_tool_blurbs.py

# 3. Suggest categories from the scraped text
python scripts/classify_tools.py

# 4. Save descriptions and site names
python scripts/apply_tool_blurbs.py

# 5. Rebuild the site data
python scripts/build_scroll_tools.py
python scripts/build_home_categories.py
python scripts/build_home_graph_tools.py
python scripts/build_tool_descriptions.py
```

### Scraper flags

- `--limit N`: scrape N tools, then stop
- `--only-slugs a,b`: only these category slugs
- `--force`: re-scrape tools already in the checkpoint
- `--retry-errors`: re-scrape tools whose last attempt failed
- `--batch 50` / `--concurrency 10` / `--timeout 20`: URLs per Obscura process, parallel pages, per-page timeout in seconds
- `--ignore-robots`: skip robots.txt checks (they are obeyed by default)
- `--report-only`: only rebuild `data/dead-links-review.json`

The scraper never uses Obscura's `--stealth` mode, keeps its block on private-network addresses, and spreads requests to the same host across batches. Cloudflare-style bot walls are recorded as `bot_challenge`, not as content or dead links.

## Reviewing category moves

`classify_tools.py` scores every category rule (in `catalog_subjects.py` and `catalog_categories.py`) against each tool's scraped title, site name, description, and page text:

- **Automatic moves** go to the `auto` section of `data/category-overrides.json`. A tool only moves automatically when it sits on a catch-all shelf (Utilities, Free Stuff, Online Courses, AI, GitHub, Study, Science), the winning category scores at least 6, and it beats the runner-up by 3.
- **Uncertain suggestions** go to `data/category-review.json`. Set each row's `approve` to `true`, to `false`, or to a different category slug, then run:

```bash
python scripts/classify_tools.py --apply-review
```

Approved rows win over automatic moves, and rejected suggestions are never proposed again. Hand placements in `catalog_subjects.PLACEMENTS` beat everything.

New categories in `catalog_categories.NEW_CATEGORIES` only appear once they hold at least 3 tools. Display names for existing categories are in `catalog_categories.CATEGORY_TITLES`; slugs never change.

## Dead links

`data/dead-links-review.json` lists unreachable, parked, soft-404, and empty pages. It is a report only. Nothing is removed automatically; check each link by hand and delete it from `data/student-directory.html`. To keep a removed link from coming back on the next source rescrape, add it to `REMOVED_URLS` in `catalog_filters.py`.

## Checkpoints

Checkpoints are written **outside the web root**, so Live Server doesn't keep reloading:

- Windows: `%LOCALAPPDATA%\freeuniversitytools\enrichment\`
- Fallback: `.cache/enrichment/` in the repo

Files:

- `scrape.jsonl`: one Obscura record per tool (title, site name, descriptions, page text)
- `blurbs.jsonl`: enricher results (resume checkpoint)
- `summary.json` and `apply-report.json`: last run stats
