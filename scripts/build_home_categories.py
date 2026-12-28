"""Build lightweight category index for the home search page."""
import json
import sys
from collections import OrderedDict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from catalog_branches import branch_index

ROOT = Path(__file__).resolve().parent.parent
TOOLS = json.loads((ROOT / "data" / "scroll-tools.json").read_text(encoding="utf-8"))
OUT = ROOT / "data" / "home-categories.json"

# Student-facing categories first, then the rest by size.
PRIORITY = [
    "must-try",
    "courses",
    "free-movies",
    "free-books",
    "pdf",
    "video",
    "video-editors",
    "video-tools",
    "gif-converters",
    "compressors",
    "vpn",
    "notepad",
    "todo-list",
    "cloud",
    "music",
    "study",
    "flashcards",
    "homework-help",
    "sat-prep",
    "test-prep",
    "textbooks",
    "image",
    "audio",
    "writing",
    "citations",
    "translation",
    "mathematics",
    "biology",
    "chemistry",
    "physics",
    "astronomy",
    "earth-science",
    "medicine",
    "engineering",
    "economics",
    "philosophy",
    "history",
    "geography",
    "art-museums",
    "music-learning",
    "research",
    "productivity",
    "presentation",
    "spreadsheets",
    "resume",
    "file-sharing",
    "screen-recording",
    "all-in-one-tools",
    "utilities",
    "calculators",
    "unit-converters",
    "timers",
    "random-pickers",
    "qr-codes",
    "temp-email",
    "link-shorteners",
    "email",
    "scholarships",
    "student-discounts",
    "focus",
    "calendars",
    "diagrams",
    "mind-mapping",
    "markdown-tools",
    "language-learning",
    "english",
    "typing-practice",
    "budgeting",
    "ai",
    "generative-ai",
    "ai-image-generators",
    "ai-coding-agents",
    "local-ai",
    "self-hosted-ai",
    "prompt-libraries",
    "ai-voice",
    "ai-video",
    "ai-browser",
    "ai-agents",
    "ai-flows",
    "science",
    "programming",
    "dev-roadmaps",
    "programming-ai",
    "code-editors",
    "cli-tools",
    "self-hosted",
    "css",
    "web-dev",
    "design",
    "drawing",
    "digital-art",
    "logo-makers",
    "branding",
    "fonts",
    "typography",
    "icons",
    "illustrations",
    "mockups",
    "templates",
    "gradients",
    "css-generators",
    "security",
    "privacy-tools",
    "password-managers",
    "ad-blockers",
    "censorship-bypass",
    "cybersecurity",
    "time-tracking",
    "bookmarks",
    "rss",
    "scheduling",
    "data-tools",
    "data-science",
    "flowcharts",
    "online-whiteboard",
    "career",
    "remote-jobs",
    "internships",
    "financial-aid",
    "email-marketing",
    "backup",
    "podcasts",
    "music-production",
    "browser-extensions",
    "api-clients",
    "api-platforms",
    "api-mocking",
    "databases",
    "deployment",
    "devops",
    "containers",
    "source-code-repos",
    "git-tools",
    "regex",
    "dev-tools",
    "encode",
    "hash-tools",
    "diff-tools",
    "format-tools",
    "latex",
    "math-docs",
    "cheat-sheets",
    "dev-docs",
    "accessibility",
    "3d",
    "animation",
    "maps",
    "gis",
    "speed-test",
    "network-tools",
    "cms",
    "blogging",
    "website-builders",
    "social-media",
    "creator-tools",
    "browser-games",
    "game-deals",
    "simulators",
    "comics",
    "subtitles",
    "habit-trackers",
    "ebook-tools",
    "linux-customization",
    "finance",
    "wellness",
    "health-fitness",
    "collaboration",
    "automation",
    "hackathons",
    "events",
    "tech-communities",
    "open-source",
    "software-alternatives",
    "awesome-lists",
    "wikis-encyclopedias",
    "ebooks",
    "immersive-reader",
    "live-streaming",
    "free-stuff",
    "stock-photos",
    "stock-video",
    "stock-audio",
    "placeholders",
    "lorem-ipsum",
    "geography",
    "history",
    "journaling",
    "github-powerhouses",
    "osint-tools",
    "osint-ai-tools",
    "osint-username",
    "osint-email-address",
    "osint-domain-name",
    "osint-image-search",
    "osint-video-search",
    "osint-document-search",
    "osint-maps-search",
    "osint-location-search",
    "osint-safety-tools",
]


def main() -> None:
    cats = OrderedDict()
    top_by_cat: dict[str, list[dict]] = {}
    branch_counts: dict[str, dict[str, int]] = {}
    for t in TOOLS:
        slug = t.get("s") or "utilities"
        if t.get("b"):
            per = branch_counts.setdefault(slug, {})
            per[t["b"]] = per.get(t["b"], 0) + 1
        if slug not in cats:
            cats[slug] = {
                "slug": slug,
                "name": t.get("c") or slug,
                "count": 0,
                "icon": t.get("i") or t.get("f") or "",
                "domain": t.get("d") or "",
                "top3": [],
            }
        cats[slug]["count"] += 1
        rank = t.get("r")
        if rank in (1, 2, 3):
            top_by_cat.setdefault(slug, []).append(t)
        icon = t.get("i") or ""
        if icon and "FreeUniversityTools.png" not in icon:
            if (
                not cats[slug]["icon"]
                or "FreeUniversityTools.png" in (cats[slug]["icon"] or "")
            ):
                cats[slug]["icon"] = icon

    for slug, ranked in top_by_cat.items():
        ranked.sort(key=lambda t: t.get("r") or 99)
        cats[slug]["top3"] = [
            {
                "n": t.get("n") or "",
                "u": t.get("u") or "",
                "i": t.get("i") or t.get("f") or "",
                "r": t.get("r"),
                "d": t.get("d") or "",
            }
            for t in ranked[:3]
        ]

    for slug, per in branch_counts.items():
        cats[slug]["branches"] = branch_index(slug, per)

    ordered = []
    seen = set()
    for slug in PRIORITY:
        if slug in cats and slug not in seen:
            ordered.append(cats[slug])
            seen.add(slug)

    rest = sorted(
        (c for s, c in cats.items() if s not in seen),
        key=lambda c: (-c["count"], c["name"].lower()),
    )
    ordered.extend(rest)

    OUT.write_text(json.dumps(ordered, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(ordered)} categories to {OUT}")
    with_top = sum(1 for c in ordered if c.get("top3"))
    print(f"Categories with Top 3: {with_top}")


if __name__ == "__main__":
    main()
