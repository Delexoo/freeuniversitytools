"""Category display names and classifier targets for scraped-text recategorization.

Slugs never change (they are URL anchors and Top-3 keys); only display titles
do. NEW_CATEGORIES are extra targets that classify_tools.py may move tools
into, based on each tool's scraped page text.
"""
from __future__ import annotations

import re

# Shelves that mix unrelated tools. The classifier only auto-moves from these.
CATCH_ALL = {
    "utilities",
    "free-stuff",
    "courses",
    "ai",
    "github-powerhouses",
    "study",
    "science",
}
AI_SHELVES = {"ai", "github-powerhouses", "utilities", "free-stuff"}

# A new category needs at least this many tools, or its tools stay put.
MIN_NEW_CATEGORY_SIZE = 3

# slug -> clearer display title. Applied last in build_scroll_tools.py.
CATEGORY_TITLES: dict[str, str] = {
    "courses": "Online Courses",
    "ai": "AI Chatbots & Assistants",
    "osint-tools": "OSINT Investigation Tools",
    "github-powerhouses": "Popular GitHub Projects",
    "free-stuff": "Free Resource Directories",
    "utilities": "Everyday Web Utilities",
    "notepad": "Note-Taking Apps",
    "cloud": "Cloud Storage",
    "secret": "Paywall Bypass & Web Archives",
    "encode": "Encoding & Decoding",
    "format-tools": "Code & JSON Formatters",
    "immersive-reader": "Text-to-Speech Readers",
    "conversation": "AI Companion Chat",
    "management-systems": "Server & Device Management",
    "mobile-tools": "Android & iOS Apps",
    "dev-misc": "Developer Free Tiers",
    "messaging": "Messaging & Notification APIs",
    "music": "Music Streaming & Downloads",
    "non-english-tools": "Non-English Sites",
    "programming": "Programming",
    "sat-prep": "SAT Prep",
}


def display_title(slug: str, title: str) -> str:
    if slug in CATEGORY_TITLES:
        return CATEGORY_TITLES[slug]
    if slug.startswith("osint-") and not title.startswith("OSINT"):
        return f"OSINT: {title}"
    return title


# (slug, title, pattern over normalized lowercase text, shelves it may pull from)
NEW_CATEGORIES: list[tuple[str, str, re.Pattern[str], set[str]]] = [
    ("software-alternatives", "Software Alternatives", re.compile(
        r"\b(alternatives? to|open ?source alternatives?|free alternatives?|alternativeto|"
        r"openalternative|switching software|similar (sites|apps|software))\b"), CATCH_ALL),
    ("wikis-encyclopedias", "Wikis & Encyclopedias", re.compile(
        r"\b(encyclopedia\w*|wikipedia|wikisource|wiktionary|wikibooks|free encyclopedia)\b"),
        CATCH_ALL),
    ("awesome-lists", "Awesome Lists", re.compile(
        r"\b(awesome list|curated list of awesome|a curated list of|awesome [a-z]+ list)\b"),
        CATCH_ALL),
    ("subtitles", "Subtitles", re.compile(
        r"\b(subtitles?|subtitle files?|srt files?|closed captions?|subs for)\b"), CATCH_ALL),
    ("game-deals", "Game Deals & Price Trackers", re.compile(
        r"\b(game deals?|games? price (history|tracker|comparison)|steam (sales?|deals?|prices?)|"
        r"isthereanydeal|steamdb|game keys?|free games? (giveaways?|alerts?)|epic free games?)\b"),
        CATCH_ALL),
    ("censorship-bypass", "Proxies & Censorship Bypass", re.compile(
        r"\b(shadowsocks|v2ray|xray core|sing ?box|censorship circumvention|bypass censorship|"
        r"anti ?censorship|great firewall|web proxy|unblock (websites|sites)|clash (verge|meta)|"
        r"hysteria2?|outline vpn|psiphon|lantern vpn)\b"), CATCH_ALL),
    ("ad-blockers", "Ad & Tracker Blockers", re.compile(
        r"\b(ad ?block\w*|block (ads|trackers)|ads? blocker|tracker blocker|ublock|adguard|"
        r"pi ?hole|blocklists?|filter lists?|sponsorblock|ad ?free browsing)\b"), CATCH_ALL),
    ("password-managers", "Password Managers & Generators", re.compile(
        r"\b(password managers?|password generators?|passkeys? managers?|bitwarden|keepass\w*|"
        r"vaultwarden|strong (random )?passwords?)\b"), CATCH_ALL),
    ("habit-trackers", "Habit Trackers", re.compile(
        r"\b(habit (tracker|tracking|builder)s?|track (your )?habits|daily habits|streak tracker)\b"),
        CATCH_ALL),
    ("comics", "Comics & Webcomics", re.compile(
        r"\b(webcomics?|comic books?|comics (reader|online|archive)|read comics|graphic novels?)\b"),
        CATCH_ALL),
    ("ebook-tools", "Ebook Readers & Kindle Tools", re.compile(
        r"\b(e ?book readers?|epub readers?|kindle (tools?|mods?|jailbreak|plugins?|hacks?)|"
        r"calibre|koreader|e ?readers?|e ?ink devices?)\b"), CATCH_ALL),
    ("simulators", "Simulators", re.compile(
        r"\b(flight simulat\w*|space simulat\w*|driving simulat\w*|train simulat\w*|"
        r"simulation games?|physics sandbox)\b"), CATCH_ALL),
    ("self-hosted", "Self-Hosted Apps", re.compile(
        r"\b(self ?hosted|self ?hosting|host it yourself|on your own server|homelab|"
        r"docker compose)\b"), CATCH_ALL),
    ("cli-tools", "Command-Line Tools", re.compile(
        r"\b(command ?line (tool|utility|interface|app|program)s?|cli (tool|utility|app)s?|"
        r"terminal (app|tool|utility|emulator)s?|in your terminal|terminal user interface|tui)\b"),
        CATCH_ALL),
    ("linux-customization", "Linux Customization", re.compile(
        r"\b(dotfiles|ricing|window managers?|tiling (wm|window manager)|hyprland|i3wm|polybar|"
        r"waybar|gtk themes?|icon themes?|plasma themes?|desktop customi[sz]ation|conky)\b"),
        CATCH_ALL),
    ("dev-roadmaps", "Developer Roadmaps & Interview Prep", re.compile(
        r"\b(developer roadmaps?|roadmap sh|coding interviews?|interview (prep|preparation)|"
        r"interview questions|system design|tech interviews?|faang)\b"), CATCH_ALL),
    ("ai-coding-agents", "AI Coding Agents", re.compile(
        r"\b(ai (coding|code) (agents?|assistants?|editors?)|coding agents?|ai pair programm\w*|"
        r"ai code completion|autonomous (software|coding) agents?|claude code|github copilot|"
        r"vibe coding|ai software engineer)\b"), AI_SHELVES),
    ("ai-image-generators", "AI Image Generators", re.compile(
        r"\b(ai image generat\w*|text to image|image generation models?|stable diffusion|"
        r"midjourney|ai art generat\w*|generate images with ai|comfyui|flux (dev|schnell|model))\b"),
        AI_SHELVES),
    ("self-hosted-ai", "Self-Hosted AI Interfaces", re.compile(
        r"\b(local llms?|run (llms?|models?|ai) locally|self ?hosted (ai|llms?|chatgpt)|ollama|"
        r"llama ?cpp|lm studio|open webui|web ?ui for llms?|offline ai)\b"), AI_SHELVES),
    ("prompt-libraries", "Prompt Libraries", re.compile(
        r"\b(prompt (library|libraries|collection|templates?|engineering guide)|"
        r"awesome (chatgpt )?prompts|prompts? for chatgpt|jailbreak prompts?|system prompts?)\b"),
        AI_SHELVES),
]

# Existing categories the classifier may also fill from catch-all shelves.
EXISTING_TARGETS: list[tuple[str, re.Pattern[str], set[str]]] = [
    ("torrenting", re.compile(
        r"\b(torrents?|magnet links?|bittorrent|qbittorrent|torrent (client|tracker|search))\b"),
        CATCH_ALL),
    ("vpn", re.compile(r"\b(vpn|wireguard|openvpn)\b"), CATCH_ALL),
    ("file-sharing", re.compile(
        r"\b(file (sharing|transfer|hosting)|share (large )?files|send (large )?files|"
        r"upload (and share )?files)\b"), CATCH_ALL),
    ("fonts", re.compile(r"\b(free fonts?|font (library|pairing|generator|finder)|typefaces?)\b"),
        CATCH_ALL),
    ("icons", re.compile(r"\b(icon (packs?|sets?|library|font)|svg icons?|free icons)\b"),
        CATCH_ALL),
    ("screen-recording", re.compile(r"\b(screen (record\w*|capture)|record your screen)\b"),
        CATCH_ALL),
    ("music", re.compile(
        r"\b(music (streaming|player|downloader)|stream music|listen to music|lossless music|"
        r"flac downloads?)\b"), CATCH_ALL),
    ("notepad", re.compile(r"\b(note ?taking|notes app|take notes|markdown notes)\b"), CATCH_ALL),
    ("todo-list", re.compile(r"\b(to ?do (list|app)s?|task (manager|list)s?)\b"), CATCH_ALL),
    ("email", re.compile(r"\b(email client|webmail|mail client)\b"), CATCH_ALL),
    ("osint-tools", re.compile(
        r"\b(osint|open source intelligence|reconnaissance tool|investigat(ion|ive) tools?)\b"),
        CATCH_ALL),
]

NEW_TITLES: dict[str, str] = {slug: title for slug, title, _, _ in NEW_CATEGORIES}
NEW_SLUGS = set(NEW_TITLES)
