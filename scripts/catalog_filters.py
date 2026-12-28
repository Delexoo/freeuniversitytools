"""Filters that drop non-tool links while the catalog is built."""
from __future__ import annotations

import re
from urllib.parse import urlparse

# Links removed on purpose. Stored as host + path (no scheme, "www.", or
# trailing slash) so source rescrapes and staging imports can't re-add them.
REMOVED_URLS: frozenset[str] = frozenset(
    {
        "websites.umich.edu/~archive",
        "2012books.lardbucket.org",
        "schmitztimo.wordpress.com/2026/04/07/a-brief-cantonese-manual",
        "abookofcreatures.com",
        "boards.4chan.org/co/catalog",
        "albalearning.com",
        "uncensored.chat",
        "jmcrafter26.github.io",
    }
)


def removed_key(url: str) -> str:
    p = urlparse((url or "").strip().rstrip("/"))
    host = (p.netloc or "").lower().replace("www.", "")
    return f"{host}{p.path.rstrip('/')}".lower()


def is_removed(url: str) -> bool:
    key = removed_key(url)
    if key in REMOVED_URLS:
        return True
    # A bare host in the denylist drops every page on that site.
    return key.split("/", 1)[0] in REMOVED_URLS


def is_junk_utility(name: str, url: str, domain: str) -> bool:
    """Drop invite links, CDN files, and other non-tool Utilities junk."""
    n = (name or "").strip()
    u = (url or "").lower()
    d = (domain or "").lower()

    if any(
        x in d
        for x in (
            "telegram.me",
            "telegram.dog",
            "t.me",
            "i.imgur.com",
            "imgur.com",
            "i.ibb.co",
            "files.catbox.moe",
            "redd.it",
            "vk.com",
            "vkvideo.ru",
        )
    ):
        return True
    if re.search(r"(telegram\.(me|dog)|t\.me)/", u):
        return True
    if re.search(r"\.(png|jpe?g|gif|webp|bmp|svg)(\?|$)", u):
        return True
    if re.search(r"\.(png|jpe?g|gif|webp)$", n, re.I):
        return True
    # Invite / channel handles (not real product names)
    if re.match(r"^(\+|@|~)", n):
        return True
    if re.search(r"/invite|/joinchat", u):
        return True
    if "rentry.co" in d or "rentry.org" in d:
        return True
    # Generic path junk titles
    nl = n.lower().strip()
    if nl in {
        "index",
        "home",
        "main",
        "page",
        "forum",
        "forums",
        "community",
        "communities",
        "search",
        "login",
        "signup",
        "about",
        "contact",
        "download",
        "docs",
        "wiki",
    }:
        return True
    if re.match(r"^(index|home|main|default)\.(php|html?|aspx?|jsp)$", nl):
        return True
    if re.search(r"/(index|home|main|default)\.(php|html?|aspx?|jsp)(\?|$)", u):
        return True
    return False


# (pattern, short action label, description)
UTILITY_ACTIONS: list[tuple[re.Pattern[str], str, str]] = [
    (
        re.compile(r"url\s*short|shorten|tinyurl|bitly|shorturl|is\.gd|t\.ly|cutt\.ly"),
        "Shorten",
        "Shorten long links into compact shareable URLs",
    ),
    (
        re.compile(r"password\s*gen|passwordgenerator|strong\s*password|password\s*generator"),
        "Passwords",
        "Generate strong random passwords you can copy instantly",
    ),
    (
        re.compile(r"qr[\s.-]?code|qr\s*gen"),
        "QR",
        "Create QR codes from text, links, or contact info",
    ),
    (
        re.compile(r"bar[\s-]?code|barcode"),
        "Barcode",
        "Generate barcodes for products, inventory, or labels",
    ),
    (
        re.compile(r"unit\s*convert|convertunits|unitconverters|measurement"),
        "Units",
        "Convert between common units of measurement",
    ),
    (
        re.compile(r"epoch|unix\s*time|timestamp\s*convert|epochconverter"),
        "Epoch",
        "Convert Unix timestamps to readable dates and back",
    ),
    (
        re.compile(r"world\s*clock|timeanddate|timezone|time\s*zone"),
        "Clock",
        "Check world clocks, time zones, and calendars",
    ),
    (
        re.compile(r"random\.org|random org|list\s*random|randomiz|random\s*number|dice\s*roll"),
        "Random",
        "Generate random numbers, picks, lists, or dice rolls",
    ),
    (
        re.compile(r"calculat|calculator\.net|calculator"),
        "Calculate",
        "Run everyday and specialty calculators in your browser",
    ),
    (
        re.compile(r"ifixit|repair\s*guide"),
        "Repair",
        "Follow step-by-step device repair guides and parts info",
    ),
    (
        re.compile(r"cheat\s*sheet"),
        "Cheatsheet",
        "Quick reference cheat sheets for common skills and tools",
    ),
    (
        re.compile(r"color\s*pick|eyedrop|hex\s*color|color\s*convert"),
        "Colors",
        "Pick colors and convert between HEX, RGB, and more",
    ),
    (
        re.compile(r"json\s*(format|beaut|valid|lint)|jsonlint"),
        "JSON",
        "Format, validate, or inspect JSON data",
    ),
    (
        re.compile(r"base64|hash\s*(gen|tool)|md5|sha ?256|uuid\s*gen"),
        "Encode",
        "Encode, decode, or hash text and identifiers",
    ),
    (
        re.compile(r"regex|regexp|regular\s*expression"),
        "Regex",
        "Test and build regular expressions interactively",
    ),
    (
        re.compile(r"\bdiff\b|compare\s*text|text\s*compare|csvdiff"),
        "Diff",
        "Compare two texts or files and highlight differences",
    ),
    (
        re.compile(r"word\s*count|character\s*count|lorem"),
        "Count",
        "Count words and characters or generate placeholder text",
    ),
    (
        re.compile(r"markdown|md\s*edit|md\s*preview"),
        "Markdown",
        "Write and preview Markdown in the browser",
    ),
    (
        re.compile(r"\bpdf\b"),
        "PDF",
        "View, edit, compress, or convert PDF documents",
    ),
    (
        re.compile(r"image\s*(compress|resize|convert|crop|edit)|photo\s*edit|img\s*2"),
        "Images",
        "Resize, compress, convert, or edit images online",
    ),
    (
        re.compile(r"video\s*(convert|compress|download|edit)|youtube\s*download"),
        "Video",
        "Convert, compress, or download video files",
    ),
    (
        re.compile(r"audio\s*(convert|compress|edit|cut)|mp3\s*convert"),
        "Audio",
        "Convert, trim, or compress audio files",
    ),
    (
        re.compile(r"\bzip\b|unzip|\brar\b|extract\s*archive|file\s*compress"),
        "Archive",
        "Compress or extract ZIP and other archive files",
    ),
    (
        re.compile(r"temp\s*mail|disposable|10\s*min.*mail|guerrilla\s*mail"),
        "Tempmail",
        "Get a disposable email inbox without signing up",
    ),
    (
        re.compile(r"\bvpn\b|\bproxy\b|\btor\b"),
        "Privacy",
        "Browse more privately with VPN, proxy, or Tor helpers",
    ),
    (
        re.compile(r"speed\s*test|bandwidth\s*test|fast\.com"),
        "Speed",
        "Measure your internet download and upload speed",
    ),
    (
        re.compile(r"whois|dns\s*lookup|ip\s*lookup|my\s*ip|whatismyip"),
        "Network",
        "Look up IPs, DNS records, or your public network info",
    ),
    (
        re.compile(r"translate|dictionary|thesaurus"),
        "Translate",
        "Translate text or look up words and synonyms",
    ),
    (
        re.compile(r"habit|todo|task\s*list|checklist"),
        "Habits",
        "Track habits, tasks, or daily checklists",
    ),
    (
        re.compile(r"\bnote\b|notepad|sticky\s*note|\bmemo\b"),
        "Notes",
        "Jot quick notes in the browser without setup",
    ),
    (
        re.compile(r"pastebin|hastebin|\bpaste\b|\bgist\b"),
        "Paste",
        "Share text snippets with a quick paste link",
    ),
    (
        re.compile(r"screenshot|screen\s*capture|\bsnip\b"),
        "Capture",
        "Capture screenshots or snip parts of your screen",
    ),
    (
        re.compile(r"wifi|wi-fi"),
        "WiFi",
        "Find or share Wi-Fi passwords and network details",
    ),
    (
        re.compile(r"\bcsv\b|spreadsheet|\bexcel\b|\bxsv\b"),
        "CSV",
        "Inspect, convert, or diff CSV and spreadsheet data",
    ),
    (
        re.compile(r"cron|crontab"),
        "Cron",
        "Build and explain cron schedules for automation",
    ),
    (
        re.compile(r"\bjwt\b|token\s*decod"),
        "Tokens",
        "Decode and inspect JWT or auth tokens safely",
    ),
    (
        re.compile(r"httpie|http\s*prompt|api\s*client|rest\s*client"),
        "HTTP",
        "Send and explore HTTP/API requests from your machine",
    ),
    (
        re.compile(r"benchmark|hyperfine|\bperf\b"),
        "Benchmark",
        "Benchmark commands or measure performance",
    ),
    (
        re.compile(r"\bssh\b|tunnel|port\s*forward|sshuttle"),
        "SSH",
        "SSH, tunnel, or forward ports for remote access",
    ),
    (
        re.compile(r"monitor|watch\s*file|watchexec|bandwhich"),
        "Monitor",
        "Watch files, processes, or network activity live",
    ),
    (
        re.compile(r"coolmath|browser\s*game|\bgames?\b"),
        "Play",
        "Play a quick browser game or interactive toy",
    ),
    (
        re.compile(r"compress|optimizer|minify"),
        "Compress",
        "Compress or minify files to save space",
    ),
    (
        re.compile(r"convert|converter|transcode"),
        "Convert",
        "Convert files between formats online",
    ),
    (
        re.compile(r"download|downloader"),
        "Download",
        "Download files or media from the web",
    ),
    (
        re.compile(r"generator|generate"),
        "Generate",
        "Generate text, codes, or assets instantly",
    ),
    (
        re.compile(r"editor|\bedit\b"),
        "Edit",
        "Edit files or text quickly in your browser",
    ),
    (
        re.compile(r"weather|forecast"),
        "Weather",
        "Check weather conditions and forecasts",
    ),
    (
        re.compile(r"calendar|\bdate\b|countdown"),
        "Dates",
        "Work with dates, calendars, or countdowns",
    ),
    (
        re.compile(r"map\b|geo|coordinate"),
        "Maps",
        "Explore maps, places, or coordinates",
    ),
    (
        re.compile(r"toolfk|10015|all-?in-?one\s*tool|online\s*tools?\s*box"),
        "Toolkit",
        "Browse a suite of small everyday browser utilities",
    ),
]
