#!/usr/bin/env python3
"""Scrape FMHY, TinyWow, and GitHub lists into a staging JSON of new tools.

Uses Playwright for JS-rendered pages and the GitHub Search API (or Playwright
fallback) for top-starred repos. Dedupes with the same norm_url rules as
build_scroll_tools.py.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import urljoin, urlparse, quote_plus

import httpx
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from catalog_filters import REMOVED_URLS, is_junk_utility

ROOT = Path(__file__).resolve().parent.parent
SCROLL = ROOT / "data" / "scroll-tools.json"
HTML_PATH = ROOT / "data" / "student-directory.html"
OUT = ROOT / "scripts" / "_staging_new_tools.json"

FMHY_PAGES = [
    ("https://fmhy.net/privacy", "privacy-tools"),
    ("https://fmhy.net/ai", "ai"),
    ("https://fmhy.net/video", "video"),
    ("https://fmhy.net/audio", "audio"),
    ("https://fmhy.net/torrenting", "free-movies"),
    ("https://fmhy.net/downloading", "utilities"),
    ("https://fmhy.net/reading", "free-books"),
    ("https://fmhy.net/gaming", "browser-games"),
    ("https://fmhy.net/educational", "courses"),
    ("https://fmhy.net/mobile", "utilities"),
    ("https://fmhy.net/linux-macos", "utilities"),
    ("https://fmhy.net/non-english", "free-stuff"),
    ("https://fmhy.net/misc", "free-stuff"),
]

TINYWOW_HUBS = [
    ("https://tinywow.com/", "utilities"),
    ("https://tinywow.com/tools/pdf", "pdf"),
    ("https://tinywow.com/tools/image", "image"),
    ("https://tinywow.com/tools/video", "video"),
    ("https://tinywow.com/tools/write", "writing"),
    ("https://tinywow.com/tools/file_conversion", "utilities"),
]

GITHUB_SEARCHES = [
    ("osint", "osint-tools"),
    ("pdf", "pdf"),
    ("sherlock", "osint-tools"),
    ("ai", "ai"),
    ("tools", "dev-tools"),
    ("education", "courses"),
    ("ethical hacking", "cybersecurity"),
    ("coding", "programming"),
]

FMHY_SKIP_HOSTS = {
    "fmhy.net",
    "www.fmhy.net",
    "github.com",  # keep github tool links; filtered below by path
    "discord.com",
    "discord.gg",
    "reddit.com",
    "www.reddit.com",
    "rentry.co",
    "rentry.org",
}

SKIP_SCHEMES = ("mailto:", "javascript:", "data:", "tel:")
GITHUB_LINK_RE = re.compile(
    r"https?://(?:www\.)?github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)",
    re.I,
)
SECTION_RE = re.compile(
    r'<section class="tool-category"[^>]*\bdata-category="([^"]+)"[^>]*>.*?'
    r'<div class="category-tools">(.*?)</div>\s*</section>',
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


def clean_name(text: str) -> str:
    name = re.sub(r"\s+", " ", (text or "").strip())
    name = re.sub(r"^[\W_]+|[\W_]+$", "", name)
    # Strip common FMHY markers
    name = re.sub(r"\s*[⭐★✦✧❖◆◇▶►●•]+.*$", "", name).strip()
    name = re.sub(r"\s*\([^)]*(star|stars|recommended)[^)]*\)\s*$", "", name, flags=re.I)
    return name[:120].strip()


def load_existing_ids() -> set[str]:
    seen: set[str] = set(REMOVED_URLS)
    if SCROLL.exists():
        try:
            tools = json.loads(SCROLL.read_text(encoding="utf-8"))
            for t in tools:
                if isinstance(t, dict) and t.get("id"):
                    seen.add(str(t["id"]).lower())
                elif isinstance(t, dict) and t.get("u"):
                    seen.add(norm_url(str(t["u"])))
        except Exception as exc:
            print("warn: could not read scroll-tools.json:", exc)
    if HTML_PATH.exists():
        html = HTML_PATH.read_text(encoding="utf-8", errors="ignore")
        for href in HREF_RE.findall(html):
            seen.add(norm_url(href))
    return seen


def is_skippable_url(url: str) -> bool:
    raw = (url or "").strip()
    if not raw or raw.startswith("#"):
        return True
    low = raw.lower()
    if low.startswith(SKIP_SCHEMES):
        return True
    host = domain_of(raw)
    if not host:
        return True
    if host in {"fmhy.net", "www.fmhy.net"}:
        return True
    if host in {"discord.com", "discord.gg", "discordapp.com"}:
        return True
    if "reddit.com" in host and "/r/" in low:
        # Keep tool repos/sites; skip FMHY subreddit chrome only when path is just /r/FREEMEDIAHECKYEAH
        if "freemediaheckyeah" in low:
            return True
    return False


def refine_fmhy_slug(default_slug: str, heading: str, href: str, name: str) -> str:
    h = (heading or "").lower()
    blob = f"{h} {name} {href}".lower()
    if default_slug == "video":
        if any(x in blob for x in ("stream", "movie", "anime", "tv ", "show", "iptv")):
            return "free-movies"
        return "video"
    if default_slug == "audio":
        if any(x in blob for x in ("music", "song", "playlist", "spotify", "radio")):
            return "music"
        return "audio"
    if default_slug in {"free-movies", "utilities"} and any(
        x in blob for x in ("torrent", "piracy", "warez", "crack", "movie", "stream")
    ):
        return "free-movies"
    if default_slug == "courses":
        if any(x in blob for x in ("flashcard", "quiz", "study", "notes", "exam")):
            return "study"
        return "courses"
    return default_slug


def add_candidate(
    out: list[dict],
    seen: set[str],
    *,
    url: str,
    name: str,
    slug: str,
    pricing: str = "free",
    kind: str = "",
    source: str = "",
) -> bool:
    url = url.strip()
    if is_skippable_url(url):
        return False
    name = clean_name(name) or domain_of(url)
    if not name:
        return False
    key = norm_url(url)
    if not key or key in seen:
        return False
    domain = domain_of(url)
    if is_junk_utility(name, url, domain):
        return False
    # Skip github user/org homepages and non-repo noise unless it's a real repo
    if domain == "github.com":
        m = GITHUB_LINK_RE.match(url.split("?")[0].split("#")[0])
        if not m:
            return False
        owner, repo = m.group(1), m.group(2)
        if repo.lower() in {"sponsors", "topics", "settings", "marketplace", "pulls", "issues"}:
            return False
        if not kind:
            kind = "github"
        # Prefer canonical repo URL
        url = f"https://github.com/{owner}/{repo}"
        key = norm_url(url)
        if key in seen:
            return False
        if not name or name.lower() in {"github", "repo", "repository"}:
            name = repo
    if not kind:
        kind = "github" if domain == "github.com" else "website"
        if any(x in domain for x in (".ai", "openai", "claude", "gemini", "ollama")):
            kind = "ai"
    seen.add(key)
    out.append(
        {
            "n": name,
            "u": url,
            "s": slug,
            "p": pricing,
            "t": kind,
            "d": domain,
            "id": key,
            "source": source,
        }
    )
    return True


def extract_links_from_page(page, base_url: str) -> list[tuple[str, str, str]]:
    """Return list of (href, text, nearest_heading)."""
    return page.evaluate(
        """() => {
          const skipHosts = new Set(['fmhy.net','www.fmhy.net','discord.com','discord.gg']);
          const main = document.querySelector('main') || document.body;
          const out = [];
          const seen = new Set();
          function headingFor(el) {
            let n = el;
            while (n && n !== main) {
              let p = n.previousElementSibling;
              while (p) {
                if (/^H[1-4]$/.test(p.tagName)) return (p.textContent || '').trim();
                p = p.previousElementSibling;
              }
              n = n.parentElement;
            }
            return '';
          }
          for (const a of main.querySelectorAll('a[href]')) {
            const href = a.href || '';
            if (!href || href.startsWith('javascript:') || href.startsWith('mailto:')) continue;
            try {
              const u = new URL(href);
              if (skipHosts.has(u.hostname.replace(/^www\\./,'')) && !u.hostname.includes('github')) {
                // allow non-fmhy only; handled in python for github
              }
            } catch (e) { continue; }
            const text = (a.textContent || '').replace(/\\s+/g, ' ').trim();
            if (!text || text.length < 2) continue;
            if (seen.has(href)) continue;
            seen.add(href);
            out.push([href, text, headingFor(a)]);
          }
          return out;
        }"""
    )


def scrape_fmhy(page, results: list[dict], seen: set[str]) -> int:
    added = 0
    for url, default_slug in FMHY_PAGES:
        print(f"FMHY {url} …")
        try:
            page.goto(url, wait_until="domcontentloaded", timeout=90000)
            page.wait_for_timeout(1200)
            links = extract_links_from_page(page, url)
        except Exception as exc:
            print(f"  fail: {exc}")
            continue
        page_added = 0
        for href, text, heading in links:
            host = domain_of(href)
            # Skip FMHY internal navigation
            if host in {"fmhy.net", "www.fmhy.net"}:
                continue
            slug = refine_fmhy_slug(default_slug, heading, href, text)
            if add_candidate(
                results,
                seen,
                url=href,
                name=text,
                slug=slug,
                source=f"fmhy:{url}",
            ):
                page_added += 1
                added += 1
        print(f"  +{page_added} new ({len(links)} links seen)")
        time.sleep(0.4)
    return added


def scrape_tinywow(page, results: list[dict], seen: set[str]) -> int:
    added = 0
    for url, slug in TINYWOW_HUBS:
        print(f"TinyWow {url} …")
        try:
            page.goto(url, wait_until="domcontentloaded", timeout=90000)
            page.wait_for_timeout(1500)
            # Click "Load more" a few times if present
            for _ in range(8):
                btn = page.locator("text=Load more").first
                if btn.count() == 0 or not btn.is_visible():
                    break
                try:
                    btn.click(timeout=2000)
                    page.wait_for_timeout(800)
                except Exception:
                    break
            hrefs = page.evaluate(
                """() => {
                  const out = [];
                  const seen = new Set();
                  for (const a of document.querySelectorAll('a[href]')) {
                    const href = a.href || '';
                    if (!href.includes('tinywow.com/')) continue;
                    if (/\\/(tools|categories|blog|login|signup)(\\/|$)/i.test(href) && !/\\/tools\\/(pdf|image|video|write|file_conversion)/i.test(href)) {
                      // keep tool deep links; skip pure hub pages later
                    }
                    const text = (a.textContent || '').replace(/\\s+/g,' ').trim();
                    if (!text || text.length < 2) continue;
                    if (seen.has(href)) continue;
                    seen.add(href);
                    out.push([href, text]);
                  }
                  return out;
                }"""
            )
        except Exception as exc:
            print(f"  fail: {exc}")
            continue
        page_added = 0
        for href, text in hrefs:
            path = urlparse(href).path.rstrip("/")
            # Skip hub-only / marketing pages
            if path in {"", "/", "/tools", "/tools/pdf", "/tools/image", "/tools/video", "/tools/write", "/tools/file_conversion"}:
                continue
            if path.startswith("/blog") or path.startswith("/login"):
                continue
            # Tool pages look like /pdf/merge-pdf or /image/remove-bg
            if add_candidate(
                results,
                seen,
                url=href.split("?")[0],
                name=text,
                slug=slug,
                pricing="free",
                kind="website",
                source=f"tinywow:{url}",
            ):
                page_added += 1
                added += 1
        print(f"  +{page_added} new")
        time.sleep(0.3)
    return added


def scrape_osint_framework(page, results: list[dict], seen: set[str]) -> int:
    url = "https://github.com/lockfale/osint-framework"
    print(f"OSINT framework {url} …")
    added = 0
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=90000)
        page.wait_for_timeout(1000)
        # Prefer raw README / linked public/index and external links
        links = page.evaluate(
            """() => {
              const out = [];
              for (const a of document.querySelectorAll('a[href]')) {
                const href = a.href || '';
                const text = (a.textContent || '').replace(/\\s+/g,' ').trim();
                if (!href || !text) continue;
                out.push([href, text]);
              }
              return out;
            }"""
        )
        # Also open the live tree if linked
        for href, text in links:
            if "osintframework.com" in href or href.endswith("public/index.html"):
                try:
                    page.goto(href, wait_until="domcontentloaded", timeout=60000)
                    page.wait_for_timeout(1500)
                    more = extract_links_from_page(page, href)
                    links.extend(more)
                except Exception:
                    pass
                break
    except Exception as exc:
        print(f"  fail: {exc}")
        return 0

    for item in links:
        href = item[0]
        text = item[1]
        if add_candidate(
            results,
            seen,
            url=href,
            name=text,
            slug="osint-tools",
            source="github:lockfale/osint-framework",
        ):
            added += 1
    print(f"  +{added} new")
    return added


def github_search_api(query: str, limit: int = 100) -> list[dict]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "freeuniversitytools-scraper",
    }
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    out: list[dict] = []
    page_n = 1
    per_page = 100
    with httpx.Client(timeout=45.0, headers=headers, follow_redirects=True) as client:
        while len(out) < limit:
            params = {
                "q": query,
                "sort": "stars",
                "order": "desc",
                "per_page": min(per_page, limit - len(out)),
                "page": page_n,
            }
            r = client.get("https://api.github.com/search/repositories", params=params)
            if r.status_code == 403:
                print(f"  API rate limited for {query!r}; backing off")
                time.sleep(20)
                r = client.get("https://api.github.com/search/repositories", params=params)
            if r.status_code != 200:
                print(f"  API {r.status_code} for {query!r}: {r.text[:180]}")
                break
            items = r.json().get("items") or []
            if not items:
                break
            out.extend(items)
            if len(items) < params["per_page"]:
                break
            page_n += 1
            time.sleep(1.2 if not token else 0.35)
    return out[:limit]


def github_search_playwright(page, query: str, limit: int = 100) -> list[tuple[str, str]]:
    """Fallback: scrape GitHub search HTML for repo cards."""
    collected: list[tuple[str, str]] = []
    seen_local: set[str] = set()
    for page_n in range(1, 11):
        if len(collected) >= limit:
            break
        q = quote_plus(query)
        url = f"https://github.com/search?q={q}&type=repositories&s=stars&o=desc&p={page_n}"
        try:
            page.goto(url, wait_until="domcontentloaded", timeout=90000)
            page.wait_for_timeout(1500)
            rows = page.evaluate(
                """() => {
                  const out = [];
                  const anchors = document.querySelectorAll('a[href]');
                  for (const a of anchors) {
                    const href = a.getAttribute('href') || '';
                    const m = href.match(/^\\/([A-Za-z0-9_.-]+)\\/([A-Za-z0-9_.-]+)$/);
                    if (!m) continue;
                    // Prefer search result title links
                    const cls = a.className || '';
                    const text = (a.textContent || '').replace(/\\s+/g,' ').trim();
                    if (!text) continue;
                    if (a.closest('[data-testid="results-list"]') || a.closest('.repo-list') || cls.includes('search')) {
                      out.push(['https://github.com' + href, text]);
                    }
                  }
                  // Broader fallback: unique owner/repo links with stars nearby
                  if (!out.length) {
                    for (const a of document.querySelectorAll('a[href*="/"]')) {
                      const href = a.getAttribute('href') || '';
                      const m = href.match(/^\\/([A-Za-z0-9_.-]+)\\/([A-Za-z0-9_.-]+)$/);
                      if (!m) continue;
                      const text = (a.textContent || '').replace(/\\s+/g,' ').trim();
                      if (text.includes('/')) out.push(['https://github.com' + href, text]);
                    }
                  }
                  return out;
                }"""
            )
        except Exception as exc:
            print(f"  playwright search fail p{page_n}: {exc}")
            break
        before = len(collected)
        for href, text in rows:
            key = norm_url(href)
            if key in seen_local:
                continue
            seen_local.add(key)
            collected.append((href, text))
            if len(collected) >= limit:
                break
        if len(collected) == before:
            break
        time.sleep(0.8)
    return collected[:limit]


def scrape_github_searches(page, results: list[dict], seen: set[str]) -> int:
    added = 0
    for query, slug in GITHUB_SEARCHES:
        print(f"GitHub search {query!r} → {slug} …")
        page_added = 0
        items = github_search_api(query, 100)
        if items:
            for repo in items:
                full = repo.get("full_name") or ""
                html_url = repo.get("html_url") or (f"https://github.com/{full}" if full else "")
                name = (repo.get("name") or full or "").strip()
                if add_candidate(
                    results,
                    seen,
                    url=html_url,
                    name=name,
                    slug=slug,
                    kind="github",
                    source=f"github-search:{query}",
                ):
                    page_added += 1
                    added += 1
        else:
            print("  falling back to Playwright search HTML")
            for href, text in github_search_playwright(page, query, 100):
                if add_candidate(
                    results,
                    seen,
                    url=href,
                    name=text.split("/")[-1] if "/" in text else text,
                    slug=slug,
                    kind="github",
                    source=f"github-search:{query}",
                ):
                    page_added += 1
                    added += 1
        print(f"  +{page_added} new")
        time.sleep(0.5)
    return added


MANUAL_TOOLS = [
    {
        "n": "freeuniversitytools",
        "u": "https://freeuniversitytools.com",
        "s": "free-stuff",
        "p": "free",
        "t": "website",
        "source": "manual",
    },
    {
        "n": "MusicWidget",
        "u": "https://github.com/Delexoo/MusicWidget",
        "s": "music",
        "p": "free",
        "t": "github",
        "source": "manual",
    },
    {
        "n": "Orbint",
        "u": "https://orbint.net/",
        "s": "osint-tools",
        "p": "free",
        "t": "website",
        "source": "manual",
    },
]


def add_manual(results: list[dict], seen: set[str]) -> int:
    added = 0
    for row in MANUAL_TOOLS:
        if add_candidate(
            results,
            seen,
            url=row["u"],
            name=row["n"],
            slug=row["s"],
            pricing=row["p"],
            kind=row["t"],
            source=row["source"],
        ):
            added += 1
            print(f"manual + {row['n']} → {row['s']}")
        else:
            print(f"manual skip (dup/filter) {row['n']}")
    return added


def main() -> None:
    seen = load_existing_ids()
    print(f"Existing catalog ids: {len(seen)}")
    results: list[dict] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            user_agent=(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/122.0.0.0 Safari/537.36"
            ),
            viewport={"width": 1400, "height": 900},
        )
        page = context.new_page()
        fmhy_n = scrape_fmhy(page, results, seen)
        tiny_n = scrape_tinywow(page, results, seen)
        osint_n = scrape_osint_framework(page, results, seen)
        gh_n = scrape_github_searches(page, results, seen)
        browser.close()

    manual_n = add_manual(results, seen)

    OUT.write_text(
        json.dumps(results, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    by_slug: dict[str, int] = {}
    for r in results:
        by_slug[r["s"]] = by_slug.get(r["s"], 0) + 1
    print(
        json.dumps(
            {
                "staged": len(results),
                "fmhy": fmhy_n,
                "tinywow": tiny_n,
                "osint_framework": osint_n,
                "github_search": gh_n,
                "manual": manual_n,
                "by_slug": dict(sorted(by_slug.items(), key=lambda x: (-x[1], x[0]))),
                "out": str(OUT),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
