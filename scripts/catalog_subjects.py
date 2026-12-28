"""Move tools out of broad shelves into specific subject categories."""
from __future__ import annotations

import re
from urllib.parse import urlparse

# slug -> display title. Existing slugs must keep their current titles.
TITLES: dict[str, str] = {
    "biology": "Biology & Anatomy",
    "medicine": "Medicine",
    "chemistry": "Chemistry",
    "physics": "Physics",
    "astronomy": "Astronomy & Space",
    "earth-science": "Earth & Weather",
    "engineering": "Engineering & Electronics",
    "economics": "Economics",
    "philosophy": "Philosophy",
    "art-museums": "Art & Museums",
    "music-learning": "Music Learning",
    "chess": "Chess",
    "sat-prep": "SAT Prep",
    "test-prep": "Test Prep",
    "flashcards": "Flashcards",
    "homework-help": "Homework Help",
    "calculators": "Calculators",
    "unit-converters": "Unit Converters",
    "timers": "Timers & Clocks",
    "random-pickers": "Random Pickers",
    "qr-codes": "QR Codes",
    "temp-email": "Temporary Email",
    "link-shorteners": "Link Shorteners",
    "radio": "Internet Radio",
    "anime-manga": "Anime & Manga",
    "live-sports": "Live Sports",
    "emulators": "Emulators & Retro Games",
    "cooking": "Cooking & Food",
    "history": "History",
    "geography": "Geography",
    "language-learning": "Language Learning",
    "english": "English",
    "mathematics": "Mathematics Tools",
    "programming": "Programming",
    "cybersecurity": "Cybersecurity Learning",
    "drawing": "Drawing",
    "focus": "Focus",
    "typing-practice": "Typing Practice",
    "health-fitness": "Health & Fitness",
    "translation": "Translation Tools",
    "pdf": "PDF Tools",
    "image": "Image Tools",
    "video": "Video Converters",
    "audio": "Audio Converters",
    "browser-games": "Browser Games",
    "free-games": "Free Games",
    "free-movies": "Free Movies",
    "free-books": "Free Books",
}

# Broad shelves whose tools are re-homed when a rule clearly matches.
BROAD = {"courses", "study", "science", "utilities", "free-stuff", "github-powerhouses", "ai"}
LEARNING = {"courses", "study", "science"}
WEB = {"utilities", "free-stuff"}
NOT_GITHUB = BROAD - {"github-powerhouses"}

# Hand placements win over keyword rules. Key: domain, or domain + path prefix.
PLACEMENTS: dict[str, str] = {
    "human-atlas.co": "biology",
    "biointeractive.org": "biology",
    "mol.org": "biology",
    "webpath.med.utah.edu": "medicine",
    "sites.google.com/a/umich.edu/bluelink": "medicine",
    "masterorganicchemistry.com": "chemistry",
    "molview.org": "chemistry",
    "ptable.com": "chemistry",
    "pubchem.ncbi.nlm.nih.gov": "chemistry",
    "isaacscience.org": "physics",
    "feynmanlectures.caltech.edu": "physics",
    "youtube.com/c/physicswallah": "physics",
    "nasa.gov": "astronomy",
    "stellarium-web.org": "astronomy",
    "historicspacecraft.com": "astronomy",
    "wunderground.com": "earth-science",
    "windy.com": "earth-science",
    "slider.cira.colostate.edu": "earth-science",
    "scied.ucar.edu": "earth-science",
    "gallerix.org": "art-museums",
    "frick.org": "art-museums",
    "rct.uk": "art-museums",
    "lastmuseum.com": "art-museums",
    "3d.si.edu": "art-museums",
    "naturalhistory.si.edu": "biology",
    "youtube.com/user/prokotv": "drawing",
    "worldstatesmen.org": "history",
    "history.navy.mil": "history",
    "royalnavyresearcharchive.org.uk": "history",
    "ibiblio.org/hyperwar": "history",
    "ww2db.com": "history",
    "seeing-theory.brown.edu": "mathematics",
    "proofwiki.org": "mathematics",
    "algebrica.org": "mathematics",
    "wumbo.net": "mathematics",
    "mathplanet.com": "mathematics",
    "pwn.college": "cybersecurity",
    "echoctf.red": "cybersecurity",
    "cstimer.net": "timers",
    "trace.moe": "anime-manga",
    "chegg.com": "homework-help",
    "coursehero.com": "homework-help",
    "brainly.com": "homework-help",
    "socratic.org": "homework-help",
    "studocu.com": "homework-help",
    "schoolhouse.world": "homework-help",
    "quizlet.com": "flashcards",
    "ankiweb.net": "flashcards",
    "brainscape.com": "flashcards",
    "cram.com": "flashcards",
    "memrise.com": "language-learning",
    "supermemo.com": "flashcards",
    "knowt.com": "flashcards",
    "quizgecko.com": "flashcards",
    "revisely.com": "flashcards",
    "rosettastone.com/flashcards": "flashcards",
    "1600.lol": "sat-prep",
    "bluebooky.org": "sat-prep",
    "satsuite.collegeboard.org": "sat-prep",
    "khanacademy.org/sat": "sat-prep",
    "mcelroytutoring.com/lower.php": "sat-prep",
    "satslayer.org": "sat-prep",
    "satslayer.vercel.app": "sat-prep",
    "satdbfor.me": "sat-prep",
    "satarchive.com": "sat-prep",
    "discourse.32bit.cafe/t/resources-list-for-the-personal-web": "programming",
    "collegeboard.org": "test-prep",
    "magoosh.com": "test-prep",
    "240tutoring.com": "test-prep",
    "testprepreview.com": "test-prep",
    "examsnet.com": "test-prep",
    "apfrqs.com": "test-prep",
    "ieltswritingpractice.app": "test-prep",
    "ieltswritingchecker.org": "test-prep",
    "reddit.com/r/catpreparation": "test-prep",
    "reddit.com/r/igcse": "test-prep",
    "reddit.com/r/jeeneetards": "test-prep",
    "sites.google.com/view/igcseresources": "test-prep",
    "drive.google.com/drive/folders/1kg84_tepph4beqqu2gnyx84xuzbdfglw": "test-prep",
    "science.nasa.gov/earth": "earth-science",
    "science.nasa.gov/climate-change": "earth-science",
    "science.nasa.gov/specials/your-name-in-landsat": "earth-science",
    "search.earthdata.nasa.gov": "earth-science",
    "worldview.earthdata.nasa.gov": "earth-science",
    "visibleearth.nasa.gov": "earth-science",
    "formula-timer.com": "live-sports",
    "apps.apple.com/app/id337472899": "health-fitness",
    "spreadthesign.com": "language-learning",
    "diffordsguide.com": "cooking",
}

_LANG = (
    r"spanish|french|german|japanese|korean|chinese|italian|russian|arabic|portuguese|"
    r"cantonese|mandarin|sanskrit|pashto|latin|hebrew|swahili|turkish|vietnamese|"
    r"hindi|polish|dutch|ukrainian|persian|farsi|esperanto|toki pona"
)

# (target slug, pattern, shelves it may pull from). First match wins.
RULES: list[tuple[str, re.Pattern[str], set[str]]] = [
    ("temp-email", re.compile(
        r"\b(temp ?mail|temporary (e ?mail|mail|inbox)|disposable (e ?mail|mail|inbox)|"
        r"guerrilla ?mail|10 ?min(ute)?s? ?(e ?mail|mail)|fake ?(e ?mail|mail)|"
        r"trash ?mail|burner (e ?mail|mail)|yopmail|mailinator|emailnator|tempmailo)\b"), WEB),
    ("link-shorteners", re.compile(
        r"\b(url ?shorten\w*|link ?shorten\w*|shorten (links?|urls?)|short ?links?|tinyurl)\b"),
        BROAD),
    ("qr-codes", re.compile(r"\b(qr ?codes?|qrcode\w*|barcodes?)\b"), BROAD),
    ("cybersecurity", re.compile(
        r"\b(ctf\w*|capture the flag|cyber ?security|ethical hacking|pentest\w*|"
        r"penetration testing|hack ?the ?box|tryhackme|overthewire|picoctf)\b"), NOT_GITHUB),
    ("sat-prep", re.compile(
        r"\b(digital sat|official sat|psat\w*|bluebook|sat (prep|practice|pdfs?|tests?|questions?|"
        r"question ?bank|math|reading|writing|vocab\w*|scores?|study))\b"), NOT_GITHUB),
    ("test-prep", re.compile(
        r"\b(ielts|toefl|gre|gmat|lsat|mcat|igcse|gcse|a ?levels?|jee|neet|upsc|"
        r"sat (prep|practice|pdfs?|tests?)|official sat|digital sat|act (prep|practice)|"
        r"ap (exams?|frqs?|classes|calculus|biology|chemistry|physics|history|psychology)|"
        r"frqs?|past papers?|exam ?prep|test ?prep|practice (tests?|exams?)|mock (tests?|exams?))\b"),
        NOT_GITHUB),
    ("flashcards", re.compile(r"\b(flash ?cards?|spaced repetition)\b"), BROAD),
    ("homework-help", re.compile(r"\b(homework|step by step (answers|solutions))\b"), NOT_GITHUB),
    ("medicine", re.compile(
        r"\b(medic(al|ine)|med ?school|usmle|pharmac\w*|nursing|pathology|histology|"
        r"radiology|clinical|patholog\w*|first aid)\b"), NOT_GITHUB),
    ("biology", re.compile(
        r"\b(biology|biolog(ical|ist)|anatomy|anatomical|physiology|genetics?|genomics?|"
        r"microbiolog\w*|ecology|botany|zoology|neuroscience|neuroanatomy|human body|"
        r"cell biology|biointeractive|bird ?id|inaturalist|tree of life)\b"), BROAD),
    ("chemistry", re.compile(
        r"\b(chemistry|chem|chemical|periodic table|molecul(e|es|ar)|organic chem\w*|"
        r"stoichiometr\w*|biochem\w*)\b"), BROAD),
    ("earth-science", re.compile(
        r"\b(weather|climate|meteorolog\w*|geolog\w*|earthquakes?|volcano\w*|"
        r"ocean(s|ography|ic)?|seismic|hurricanes?|tornado\w*|wind ?maps?|geoscience|"
        r"satellite imagery|earth ?observatory|earthdata|landsat|visible ?earth)\b"), BROAD),
    ("astronomy", re.compile(
        r"\b(astronom\w*|astrophysic\w*|nasa|spacecraft|space (object|telescope|station|"
        r"flight|exploration)|stellarium|planets|planetarium|telescopes?|"
        r"exoplanets?|solar system|night sky|star ?maps?|space ?weather)\b"), BROAD),
    ("physics", re.compile(
        r"\b(physics|physic\w+|feynman\w*|quantum mechanics|thermodynamics|"
        r"electromagnetism|relativity|optics|kinematics)\b"), BROAD),
    ("history", re.compile(
        r"\b(history|historic(al)?|world war|ww ?(1|2|i|ii)|ancient (rome|greece|egypt|history)|"
        r"medieval|archaeolog\w*|civili[sz]ations?)\b"), LEARNING | {"free-stuff"}),
    ("geography", re.compile(
        r"\b(geograph\w*|geoguessr|openguessr|seterra|countries quiz|flags? (quiz|game)|"
        r"capitals? quiz|map quiz|world ?map game)\b"), BROAD),
    ("art-museums", re.compile(
        r"\b(museums?|art history|artworks?|paintings?|wikiart|old masters)\b"), NOT_GITHUB),
    ("drawing", re.compile(
        r"\b(drawing|draw|sketch(ing|book)?|figure drawing|life drawing)\b"),
        LEARNING | {"free-stuff"}),
    ("music-learning", re.compile(
        r"\b(music theory|ear training|piano (lessons?|trainer|tutor)|learn (piano|guitar)|"
        r"guitar (lessons?|chords?|tabs?)|chords?|sheet music|musescore|metronome)\b"), BROAD),
    ("chess", re.compile(r"\b(chess\w*|lichess|blitz ?tactics|stockfish)\b"), BROAD),
    ("economics", re.compile(
        r"\b(economics?|macroeconom\w*|microeconom\w*|econometric\w*|investopedia)\b"), BROAD),
    ("philosophy", re.compile(r"\b(philosoph\w*|stanford encyclopedia)\b"), BROAD),
    ("english", re.compile(
        r"\b(learn ?english|learningenglish|learnenglish\w*|english (grammar|learners?|lessons?)|"
        r"esl)\b"), NOT_GITHUB),
    ("language-learning", re.compile(
        rf"\b(learn ?({_LANG})|({_LANG}) (course|courses|lessons?|resources|grammar|vocab\w*|"
        rf"podcast|for beginners)|speak(ing)? ?({_LANG})|talk ?to ?me ?in ?\w+|"
        r"kana|hiragana|katakana|kanji|language (learning|courses?|exchange)|"
        r"fsi language|sign language|conjugat\w*)\b"), BROAD),
    ("mathematics", re.compile(
        r"\b(math|maths|mathematics|mathemati\w*|algebra|calculus|geometry|trigonometr\w*|"
        r"probability|equations?|geogebra|desmos|wolfram ?alpha|symbolab|proofs|proofwiki|"
        r"number theory|arithmetic|linear algebra)\b"), BROAD),
    ("engineering", re.compile(
        r"\b(engineers?|engineering|electronics?|circuits?|arduino|raspberry ?pi|kicad|"
        r"solidworks|freecad|aerospace|robotics?)\b"), LEARNING | WEB),
    ("programming", re.compile(
        r"\b(learn (to code|coding|programming|python|javascript|java|c\+\+|rust|go|sql|html|css)|"
        r"(python|javascript|java|c\+\+|cpp|rust|golang|sql|html|css|typescript) (tutorials?|"
        r"course|guide|for beginners)|learncpp|tour go|go tour|coding (interview|challenges?|"
        r"practice)|algorithms?|data structures?|programming|freecodecamp|codecademy|leetcode)\b"),
        LEARNING),
    ("typing-practice", re.compile(r"\b(typing (test|practice|speed|tutor)|keybr|monkeytype|typeracer)\b"),
        NOT_GITHUB),
    ("focus", re.compile(r"\b(pomodoro|focus timer)\b"), BROAD),
    ("timers", re.compile(r"\b(timer|stopwatch|countdown|alarm clock|world clock|time ?zones?)\b"),
        WEB),
    ("calculators", re.compile(r"\b(calculator|calculators|gpa calc\w*)\b"), WEB | LEARNING),
    ("unit-converters", re.compile(
        r"\b(unit convert\w*|units? converter|convert units|measurement convert\w*|"
        r"currency convert\w*)\b"), WEB),
    ("random-pickers", re.compile(
        r"\b(random (number|name|picker|word|generator|team)|randomi[sz]er|spin ?the ?wheel|"
        r"wheel ?of ?names|coin ?flip|flip a coin|dice roll\w*|roll dice|name picker)\b"), WEB),
    ("radio", re.compile(r"\b(radio|radios|internet radio|radio stations?)\b"), WEB),
    ("anime-manga", re.compile(
        r"\b(anime\w*|manga\w*|manhwa|manhua|webtoons?|myanimelist|donghua)\b"), WEB),
    ("live-sports", re.compile(
        r"\b(sports? (streams?|streaming|live)|live ?sports?|football (streams?|live)|"
        r"soccer (streams?|live)|nba streams?|nfl streams?|f1 streams?|ufc streams?|ppv|"
        r"sportsurge|streameast)\b"), WEB),
    ("emulators", re.compile(
        r"\b(emulat(or|ors|ion)|roms?|retro ?gam\w*|n64|snes|gba|ps1|ps2|psp|gamecube|"
        r"retroarch|dosbox|abandonware)\b"), BROAD),
    ("cooking", re.compile(
        r"\b(recipes?|cooking|cookbook|cocktails?|baking|meal ?plan\w*)\b"), BROAD),
    ("health-fitness", re.compile(
        r"\b(fitness|workouts?|exercises?|gym|yoga|calories|nutrition|meditation|mental health)\b"),
        WEB),
    ("translation", re.compile(r"\b(translat(e|or|ion|ions))\b"), WEB),
    ("pdf", re.compile(r"\bpdf\b"), {"utilities"}),
    ("image", re.compile(
        r"\b((image|photo|jpg|jpeg|png|webp|heic|svg) (to|convert\w*|compress\w*|resiz\w*|"
        r"crop\w*|editor|upscal\w*)|background remov\w*|remove background|upscal(e|er))\b"),
        {"utilities"}),
    ("video", re.compile(
        r"\b((video|mp4|mov|avi|mkv|webm) (to|convert\w*|compress\w*|trim\w*|cutter|editor)|"
        r"youtube (download\w*|to mp\d))\b"), {"utilities"}),
    ("audio", re.compile(
        r"\b((audio|mp3|wav|flac|ogg|m4a) (to|convert\w*|cutter|trim\w*|join\w*|editor)|"
        r"vocal remov\w*)\b"), {"utilities"}),
    ("free-books", re.compile(r"\b(e ?books?|audiobooks?|light novels?|novels?)\b"), WEB),
    ("free-movies", re.compile(
        r"\b(movies?|films?|tv shows?|watch (movies|series|online)|cinema)\b"), WEB),
    ("browser-games", re.compile(
        r"\b(puzzles?|wordle|octordle|quordle|dordle|heardle|worldle|globle|flagle|sudoku|"
        r"kakuro|crosswords?|trivia|io games?)\b"), WEB),
    ("free-games", re.compile(r"\b(games?|gaming|game deals|free to play)\b"), WEB),
]

# A rule is skipped when its exclusion also matches the same text.
EXCLUDE: dict[str, re.Pattern[str]] = {
    "chess": re.compile(r"\bauto ?chess\b"),
    "emulators": re.compile(r"\b(android (rom|privacy)|custom rom|rom list)\b"),
    "engineering": re.compile(
        r"\b(ai (and ml )?engineer\w*|software engineer\w*|prompt engineer\w*|"
        r"circuit training|globe engineer|browser engineering)\b"),
    "history": re.compile(r"\bprice ?history\b"),
    "link-shorteners": re.compile(r"\bbypass\b"),
    "free-books": re.compile(r"\boss gallery\b"),
    "free-movies": re.compile(r"\b(movie parser|darkroom)\b"),
    "free-games": re.compile(r"\bgame ?(dev\w*|sounds?|audio|engines?|industry|mods?)\b"),
}


def _text(name: str, url: str, domain: str) -> str:
    path = urlparse(url or "").path
    blob = re.sub(r"([a-z])([A-Z])", r"\1 \2", f"{name or ''} {domain or ''} {path}").lower()
    return re.sub(r"[^a-z0-9+]+", " ", blob).strip()


def _placement(url: str, domain: str) -> str | None:
    d = (domain or "").lower().removeprefix("www.")
    p = urlparse(url or "")
    full = (d + p.path.lower()).rstrip("/")
    for key, slug in PLACEMENTS.items():
        if "/" in key:
            if full == key or full.startswith(key + "/"):
                return slug
    return PLACEMENTS.get(d)


def placement_for(url: str, domain: str) -> tuple[str, str] | None:
    """Hand placement for this URL, if any."""
    target = _placement(url, domain)
    return (target, TITLES[target]) if target else None


def subject_for(slug: str, name: str, url: str, domain: str) -> tuple[str, str] | None:
    """Return (slug, title) when a tool belongs somewhere more specific.

    Hand placements apply on every shelf; keyword rules only re-home tools
    that sit on a broad shelf.
    """
    target = _placement(url, domain)
    if not target and slug not in BROAD:
        return None
    if not target:
        text = _text(name, url, domain)
        for rule_slug, pattern, sources in RULES:
            if slug not in sources or not pattern.search(text):
                continue
            skip = EXCLUDE.get(rule_slug)
            if skip and skip.search(text):
                continue
            target = rule_slug
            break
    if not target or target == slug:
        return None
    return target, TITLES[target]
