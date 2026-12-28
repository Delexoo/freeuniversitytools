"""Branches: topic groups inside a big category, shown as nested lists on /list/.

A tool's branch is stored as `b` in scroll-tools.json; every tool in a branched
category gets one, with an "other" branch as the fallback.

Courses use curated first-match rules (specific topics before broad ones).
The other categories score topic rules: name/URL hits count double, and a
description only counts when it is real text, not a template blurb.
"""
from __future__ import annotations

import re
from urllib.parse import urlparse

MIN_BRANCH_SIZE = 3

COURSE_PLATFORMS = frozenset(
    {
        "edx.org",
        "ocw.mit.edu",
        "coursera.org",
        "oyc.yale.edu",
        "oyc.yale.edu/courses",
        "saylor.org",
        "learn.saylor.org",
        "mindluster.com",
        "khanacademy.org",
        "udacity.com",
        "open.edu",
        "open.edu/openlearn",
        "futurelearn.com",
        "skillshare.com",
        "lynda.com",
        "udemy.com",
        "pluralsight.com",
        "classcentral.com",
        "alison.com",
        "openculture.com/freeonlinecourses",
        "grow.google/intl/uk/courses-and-tools",
        "oli.cmu.edu/independent-learner-courses",
        "nptel.ac.in/courses",
        "see.stanford.edu",
        "learnoutloud.com",
        "learn-anything.xyz",
        "freelearninglist.org",
        "learnamic.com",
        "fmhy.net/educational",
        "ck12.org/browse",
        "educationalhub.in",
        "academynetwork.net",
        }
)

COURSE_HAND: dict[str, str] = {
    "code.org": "programming",
    "reddit.com/r/learnprogramming": "programming",
    "github.com/hackclub/hackclub": "programming",
    "youtube.com/@computerphile": "programming",
    "youtube.com/@csdojo": "programming",
    "youtube.com/@amigoscode": "languages-code",
    "youtube.com/@codevolution": "web-dev",
    "developer.mozilla.org": "web-dev",
    "hasura.io/learn": "web-dev",
    "learningseo.io": "society",
    "edumedia.com": "science",
    "learnwitholiver.com": "languages",
    "learntocloud.guide": "cloud",
    "web.dev/learn": "web-dev",
    "reddit.com/r/medicalschoolanki": "medicine",
    "forum.language-learners.org": "languages",
    "qb64tutorial.com": "languages-code",
    "paveldogreat.github.io/webgl-fluid-simulation": "science",
    "haxiomic.github.io/gpu-fluid-experiments/html5": "science",
    "theabbie.github.io/doublependulum": "science",
    "link.springer.com/search": "books",
    "freebookcentre.net": "books",
    "infobooks.org": "books",
    "books.google.com/ngrams": "research",
    "encyclopedia2000.com": "research",
    "compend.org": "research",
    "corpus.eduhk.hk/cantonese/e_index.html": "languages",
    "eduhk.hk/cle/resources/mini_mooc2/index.htm": "languages",
    "www-cs-students.stanford.edu/~amitp/gameprog.html": "game-dev",
    "bettermelon.ru": "languages",
    "coolmathgames.com/c/number-games": "math",
    "vibemathed.com": "math",
    "libraryofjuggling.com": "hobbies",
    "survivorlibrary.com": "survival",
    "library.mondecast.com": "languages",
    "wikdict.com": "languages",
    "monikasun88.github.io/koreankeyboardlearner": "languages",
    "reddit.com/r/chineselanguage": "languages",
    "reddit.com/r/learnpython": "python",
    "xiaoyifang.github.io/goldendict-ng": "languages",
    "congeegator.com": "languages",
    "dictz.github.io/dsl_converter.html": "languages",
    "onlineconversion.com": "calculators",
    "virgili0.github.io/virgilio": "ai",
    "github.com/noob-hackers/infect": "cybersecurity",
    "moz.com/learn/seo/search-operators": "research",
    "youtube.com/c/misterwootube": "math",
    "youtube.com/user/tdewitt451": "science",
    "youtube.com/@nasaspaceflight": "space",
    "youtube.com/@sen": "space",
    "youtube.com/@johnlcoker": "space",
    "youtube.com/@chrisbrady737": "engineering",
    "youtube.com/@sabincivil": "engineering",
    "youtube.com/@_johnhammond": "cybersecurity",
    "hackster.io": "engineering",
    "lean-lang.org": "math",
    "live.lean-lang.org": "math",
    "rocq-prover.org": "math",
    "hol-theorem-prover.org": "math",
    "claraseg.com": "medicine",
    "atlas.thecubeindex.com": "hobbies",
    "theculturalatlas.org": "geography",
    "boinc.berkeley.edu": "science",
    "boinc.berkeley.edu/central": "science",
    "github.com/microsoft/ai-system": "ai",
    "github.com/microsoft/ai-edu": "ai",
    "github.com/huggingface/picotron": "ai",
    "github.com/showlab/code2video": "ai",
    "nixified.ai": "ai",
    "learnedeasy.com": "study-tools",
    "storm.genie.stanford.edu": "research",
    "github.com/logisim-evolution/logisim-evolution": "programming",
    "github.com/mortbopet/ripes": "programming",
    "github.com/hneemann/digital": "programming",
    "github.com/yhzhang0128/egos-2000": "programming",
    "github.com/carbon-app/carbon": "programming",
    "github.com/rathena/rathena": "game-dev",
    "github.com/petoicamp/opencat-quadruped-robot": "engineering",
    "github.com/ob-f/openbot": "engineering",
    "github.com/jieyab89/osint-cheat-sheet": "cybersecurity",
    "github.com/0atman/noboilerplate": "languages-code",
    "github.com/marialetta/free-gophers-pack": "languages-code",
    "github.com/codingtrain/website-archive": "programming",
    "github.com/berwin/blog": "javascript",
    "github.com/hug-sun/element3": "javascript",
    "github.com/brycewang-stanford/auto-empirical-research-skills": "research",
    "github.com/alchaincyf/zhangxuefeng-skill": "study-tools",
    "github.com/ivmm/student-resources": "study-tools",
    "github.com/anu0012/awesome-computer-science-opportunities": "programming",
    "github.com/mikesprague/udacity-nanodegrees": "programming",
    "github.com/zero-to-mastery/start-here-guidelines": "programming",
    "github.com/gendotnew/books": "books",
    "github.com/kantord/librelingo": "languages",
    "github.com/blastrock/kakugo": "languages",
    "github.com/blueaxis/poricom": "languages",
    "github.com/livinglist/manji": "languages",
    "github.com/echo-loop/echo-loop": "languages",
    "github.com/ligi/survivalmanual": "survival",
    "github.com/crosstalk-solutions/project-nomad": "survival",
    "github.com/digitalplatdev/freedomain": "other",
    "github.com/dicklesworthstone/markdown_web_browser": "other",
    "github.com/workersio/breakscale": "other",
    "github.com/penecho/penecho": "other",
    "github.com/dozentwelve/papermorph": "other",
    "github.com/noodle-run/noodle": "study-tools",
    "github.com/wowlusitong/awesome-education": "study-tools",
    "github.com/frappe/lms": "study-tools",
    "github.com/learnhouse/learnhouse": "study-tools",
    "github.com/openedx/openedx-platform": "study-tools",
    "github.com/oppia/oppia": "study-tools",
    "github.com/rolling-scopes/rsschool-app": "study-tools",
    "github.com/classisland/classisland": "study-tools",
    "github.com/lovasoa/whitebophir": "study-tools",
    "github.com/gsantner/markor": "study-tools",
    "foambubble.github.io": "study-tools",
    "github.com/jushbjj/mr.-ranedeer-ai-tutor": "ai",
    "github.com/grantjenks/free-python-games": "python",
    "github.com/processing/p5.js": "javascript",
    "github.com/sonic-pi-net/sonic-pi": "music",
    "github.com/juliapluto/pluto.jl": "languages-code",
    "github.com/mitmath/computational-thinking": "math",
    "github.com/ossu/bioinformatics": "science",
    "github.com/clementwzk/opencalc": "calculators",
    "github.com/vishaltelangre/nerdcalci": "calculators",
    "codeberg.org/litekin/wealth-visualize": "society",
    "pantheon.world": "history",
    "readscottalexander.com": "society",
    "pudding.cool": "videos",
    "karpathy.ai/tristan-tube": "videos",
    "hackertube.org": "videos",
    "number.academy": "languages",
    "learnablemeta.com": "geography",
    "commons.princeton.edu/soviet": "history",
    "arzamas.academy": "other-languages",
    "repository.duke.edu/catalog": "history",
    "neurophysics.ucsd.edu/manuals": "science",
    "wikipedia.org/wiki/wikipedia:irc/tutorial": "other",
    "otcs.minuspoint.com/schedule.html": "videos",
    "worldconcerthall.com/en/schedule-list": "music",
    "audioz.download/tutorials": "music",
    "pymedusa.com": "other",
    "redump.info": "other",
    "eduke32.com": "other",
    "matterport.com": "art-museums",
    "discover.matterport.com": "art-museums",
    "haraldjoergens.com/panoramas.php": "art-museums",
    "tech2.npm.edu.tw/720vr/enhome.html": "art-museums",
    "persepolis.getty.edu": "art-museums",
    "photos.app.goo.gl/q5grdpsvaraqhbsh6": "art-museums",
    "cosmos.so/public-work": "art-museums",
    "poly.booru.nl": "art-museums",
    "strauh.al": "art-museums",
    "darkclassics.blogspot.com": "art-museums",
    "sdcason.com/categories": "art-museums",
    "watercolourworld.org": "art-museums",
    "fashionhistory.fitnyc.edu": "history",
    "emblematica.grainger.illinois.edu": "history",
    "sites.pitt.edu/~dash/folktexts.html": "history",
    "ufdc.ufl.edu/juv": "history",
    "acdc.amherst.edu": "history",
    "d.lib.msu.edu": "history",
    "alexandria.ucsb.edu": "history",
    "radicalscatters.unl.edu/indices.html": "history",
    "siarchives.si.edu": "history",
    "digital-collections.princeton.edu": "history",
    "deutsche-digitale-bibliothek.de": "history",
    "academia.edu": "research",
    "academica.edu.pl": "books",
    "onlinebooks.library.upenn.edu": "books",
    "erewhon.superkuh.com/library": "books",
    "guide.bash.academy": "command-line",
    "makefiletutorial.com": "command-line",
    "learnbyexample.github.io": "command-line",
    "browse.library.kiwix.org": "survival",
    "rammb-slider.cira.colostate.edu": "space",
    "spacebook.com": "space",
    "satobs.org": "space",
    "lpi.usra.edu/resources/apollo": "space",
    "tothemoon.ser.asu.edu": "space",
    "tothemoon.im-ldi.com": "space",
    "m-selig.ae.illinois.edu/ads.html": "engineering",
    "webodm.org": "engineering",
    "f-16.net": "history",
    "lab.learnbin.net": "science",
    "unihedron.com/projects/spectrum/downloads/spectrum-20190805.pdf": "science",
    "pubq-studio.onrender.com": "science",
    "naturethisweek.com": "science",
    "bodilyoddities.com": "medicine",
    "youtu.be/w9r6zrdl6jm": "videos",
    "youtu.be/x5j_kxigpwe": "videos",
    "tokyvideo.com/documentaries": "videos",
    "heavenlypath.notion.site": "languages",
    "talkingdictionary.swarthmore.edu": "languages",
    "gloss.dliflc.edu": "languages",
    "lrc.la.utexas.edu": "languages",
    "play.google.com/store/apps/developer": "languages",
    "docs.google.com/spreadsheets/d/1r9p2nt0sqbl8gqeo_hcpjwizcm-4s0bbjifm-1aj0bc": "languages",
    "docs.google.com/spreadsheets/d/1egpflfjdykgkj8lxxa099ddf1yb6zqgr_mmtbnycy8": "languages",
    "docs.google.com/document/d/13jllzslumma_jd1womxetvss9wkhjnojwxygxtjakcc": "languages",
    "docs.google.com/spreadsheets/u/6/d/1s-ym81rvd11h9uotba_xsbkey-nw8pexim2uxslwdre/edit": "study-tools",
    "docs.google.com/document/d/14mn1craa-cv5yzakozttrmkt6n2o4ol-2ehixhzxzbo0a/edit": "other",
    "omniglot.eu": "languages",
    "sematos.eu/en": "languages",
    "dictio.info": "languages",
    "frathwiki.com": "languages",
    "elararchive.org": "languages",
    "stenophile.com/shorthands": "languages",
    "chromewebstore.google.com/detail/cite-this-for-me-web-cite/nnnmhgkokpalnmbeighfomegjfkklkle": "research",
    "chromewebstore.google.com/detail/modern-classroom/bbeejocagpeechkgliijfedcbeggncne": "study-tools",
    "discover.discourse.com": "other",
    "quora.com": "other",
    "stackoverflow.com": "programming",
    "geeksforgeeks.org": "programming",
    "dmdev.it/webscreens": "history",
    "tubevault.app": "history",
    "killedbydiscord.com": "history",
    "obsoletesony.com": "history",
    "dark-tourism.com": "history",
    "mythopedia.com": "history",
    "blackdrago.com": "history",
    "openfactbook.org": "geography",
    "worldfindr.com": "geography",
    "farflung.game": "geography",
    "cherrieswriter.com": "history",
    "vintorez.com": "history",
    "navweaps.com": "history",
    "navsource.net": "history",
    "shipbucket.com": "history",
    "dreadnoughtproject.org": "history",
    "mustangsmustangs.com/p-51": "history",
    "b17flyingfortress.de/en": "history",
    "lifesaver.org.uk": "medicine",
    "dose.wiki": "medicine",
    "go.drugbank.com": "medicine",
    "sites.ucsd.edu/clinicalmedguide": "medicine",
    "ptree.org": "science",
    "chempirical.com": "science",
    "youtube.com/@theorganicchemistrytutor": "science",
    "lastbook.org": "survival",
    "wikiciv.org": "survival",
    "cd3wdproject.org": "survival",
    "projectnomad.us": "survival",
    "teoria.com": "music",
    "warlockguitar.com": "music",
    "reco.nz": "hobbies",
    "encroissant.org/docs/assets/databases": "hobbies",
    "lumbrasgigabase.com": "hobbies",
    "syzygy-tables.info": "hobbies",
    "olympiadstats.fun": "math",
    "naturalcrit.com": "hobbies",
    "leocad.org": "hobbies",
    "brickfact.com": "hobbies",
    "225.designorigami.net": "hobbies",
    "activisthandbook.org": "society",
    "loc.closertotruth.com": "society",
    "dreamagainusa.org": "society",
    "oilprice.com": "society",
    "wealth-inequality.sucks.lt": "society",
    "mkorostoff.github.io/incarceration-in-real-numbers": "society",
    "data.unodc.org": "society",
    "sipri.org/databases": "society",
    "globaledge.msu.edu": "society",
    "atlas.hks.harvard.edu": "society",
    "iep.utm.edu/fallacy": "society",
    "x.com/devinkorwin/status/1278049901709012995": "art-drawing",
    "x6ud.github.io": "art-drawing",
    "drawingbooks.org": "art-drawing",
    "theetheringtonbrothers.blogspot.com": "art-drawing",
    "mclelun.com/p/tutorial.html": "art-drawing",
    "learningmusic.ableton.com": "music",
    "learningsynths.ableton.com": "music",
    "image-line.com/learn": "music",
    "image-line.com/fl-studio-learning/fl-studio-online-manual": "music",
    "ccrma.stanford.edu/~tzfeng/webchuck-ide": "music",
    "cs.hmc.edu/~keller/jazz/improvisor": "music",
    "morse.withgoogle.com/learn": "hobbies",
    "globalshakespeares.mit.edu": "history",
    "heliumedu.com": "study-tools",
    "studyn.org": "study-tools",
    "openboard.ch/en": "study-tools",
    "notebookcast.com": "study-tools",
    "edu-games.org": "study-tools",
    "allaboutcircuits.com/education": "engineering",
    "sendcutsend.com/education": "engineering",
    "howtomechatronics.com": "engineering",
    "matweb.com": "engineering",
    "altium.com/viewer": "engineering",
    "devbisme.github.io/skidl": "engineering",
    "start.atopile.io": "engineering",
    "wikis.mit.edu/confluence/display/rocketteam/mit+rocket+team+home": "space",
    "starrocketry.github.io/archive/ae4l": "space",
    "reddit.com/r/rocketry": "space",
    "boostertracker.com": "space",
    "telemetry.starshipspaceprogram.com": "space",
    "facebook.com/groups/2255560886": "space",
    "einsteinpapers.press.princeton.edu": "history",
    "hyperphysics.phy-astr.gsu.edu/hbase": "science",
    "movebank.org/cms/webapp": "science",
    "koreaves.com/gis": "science",
    "birdnet.cornell.edu": "science",
    "biodiversitylibrary.org": "science",
    "quantumflytrap.com": "science",
    "labplot.org": "data-science",
    "towardsdatascience.com": "data-science",
    "r-project.org": "data-science",
    "analyticsvidhya.com": "data-science",
    "datacamp.com": "data-science",
    "dataquest.io": "data-science",
    "openml.org": "ai",
    "deepspeed.ai": "ai",
    "mmdeploy.readthedocs.io/en/latest": "ai",
    "github.com/lutzroeder/netron": "ai",
    "projectlearn.io": "programming",
    "thecopenhagenbook.com": "web-dev",
    "pixactly.app": "web-dev",
    "protocol-explorer-alpha.vercel.app": "programming",
    "google.com/about/careers/applications/buildyourfuture/resources": "programming",
    "link.springer.com/brands/apress/books": "books",
    "eylenburg.github.io": "other",
    "handbook.vantage.sh": "cloud",
    "pshenok.github.io/server-survival": "cloud",
    "blog.emilua.org/2025/01/12/software-sandboxing-basics": "cybersecurity",
    "garykessler.net/library/crypto.html": "cybersecurity",
    "guyinatuxedo.github.io": "cybersecurity",
    "shenouda.nl/cti-handbook": "cybersecurity",
    "owasp.org/projects/juice-shop": "cybersecurity",
    "allfreedumps.com": "course-downloads",
    "eduvpn.org": "other",
    "skillsbuild.org/college-students/course-catalog/artificial-intelligence-fundamentals": "ai",
    "skills.google/course_templates/554": "ai",
    "skills.google/paths": "cloud",
    "learn.nzsl.nz": "sign-language",
    "alb-accmedia.austincc.edu/signs": "sign-language",
    "iltyemiltyem.com": "sign-language",
    "isl.danfishgold.com": "sign-language",
    "msld.manadmw.org": "sign-language",
    "fundacioncnse-dilse.org": "sign-language",
    "ssc.education.ed.ac.uk/bsl": "sign-language",
    "masterstech-home.com/asldict.html": "sign-language",
    "ziggyasl.com": "sign-language",
    "realsasl.com": "sign-language",
    "slownikpjm.uw.edu.pl": "sign-language",
    "lesco.cenarec.go.cr/index.php/diccionariolesco": "sign-language",
    "signbank.libras.ufsc.br": "sign-language",
    "blogs.ntu.edu.sg/sgslsignbank": "sign-language",
    "projects.lib.rochester.edu/lsf-asl-app": "sign-language",
    "nuremberg.law.harvard.edu": "history",
    "presidency.ucsb.edu": "history",
    "nsarchive.gwu.edu": "history",
    "afghanistandl.nyu.edu": "history",
    "perseus.tufts.edu/hopper": "history",
    "quod.lib.umich.edu/e/eebogroup": "history",
    "quod.lib.umich.edu/m/moa": "history",
    "anatomylearning.com": "medicine",
    "tmedweb.tulane.edu/pharmwiki/doku.php/start": "medicine",
    "healio.com/cardiology/learn-the-heart/ecg-review": "medicine",
    "ecg.bidmc.harvard.edu/maven/mavenmain.asp": "medicine",
    "litfl.com/ecg-library": "medicine",
    "library.med.utah.edu/kw/pharm/hyperheart": "medicine",
    "med.libretexts.org/bookshelves": "medicine",
    "stats.libretexts.org/bookshelves": "data-science",
    "human.libretexts.org/bookshelves/languages": "languages",
    "socialsci.libretexts.org/bookshelves": "society",
    "geo.libretexts.org/bookshelves": "geography",
    "hscmathsbytopic.firsteducation.com.au": "math",
    "phet.colorado.edu/en/simulations/filter": "science",
    "learncs.online": "programming",
    "runestone.academy": "programming",
    "csacademy.com": "programming",
    "codeforces.com": "programming",
    "codelabs.developers.google.com": "programming",
    "nand2tetris.org/course": "programming",
    "functionalcs.github.io/curriculum": "programming",
    "appinventor.mit.edu": "programming",
    "cs50.harvard.edu": "programming",
    "cs50.harvard.edu/x": "programming",
    "cs50.harvard.edu/python": "python",
    "tutorialkart.com": "programming",
    "icourse163.org": "other-languages",
    "veduca.org": "other-languages",
    "academy.omie.com.br": "other-languages",
    "hcmut-courseware.org/courses": "other-languages",
}

_LANG_HOSTS = re.compile(r"\.(br|ru|vn|cz|ro)$")

COURSE_RULES: list[tuple[str, str]] = [
    ("course-downloads", r"freecoursesites?|learningdl|coursevania|onlinecourses\.ooo|coursesbag|udemyfreecourses|comidoc|online-courses\.club|coursehunter|udemy paid courses|premium courses"),
    ("sign-language", r"\bsign ?(language|learner|academy|bank)\b|\b(asl|bsl|nzsl)\b"),
    ("html-css", r"\b(html|css)\b|cssgrid"),
    ("command-line", r"\b(git|bash|shell|vim|vimtricks|makefile|command line)\b|learngitbranching|missing[- ]semester"),
    ("databases", r"\b(sql|mysql|postgres(ql)?)\b|sql-mother|miniob"),
    ("game-dev", r"\bgame ?dev\w*|\bgame development|\bpico-?8\b|\bopengl\b|gdscript|gameprog"),
    ("ai", r"\b(ai|artificial intelligence|machine learning|ml|deep learning|neural network|llms?|generative ai|stable[- ]diffusion|modelscope|agents?|chatgpt)\b"),
    ("data-science", r"\bdata ?science|\bdata analy\w*|\bpower bi\b|\br for data\b"),
    ("python", r"\bpython\b"),
    ("javascript", r"\b(javascript|js|es6|react|angular|vue|node\.?js|typescript)\b"),
    ("web-dev", r"\b(web[- ]?dev\w*|frontend|front-end|full-stack|fullstack|php|web development|next\.?js|web skills|webgl|bigfrontend)\b|web\.dev"),
    ("languages-code", r"\b(c\+\+|learn c|java|kotlin|swift(ui)?|rust|teach-rs|golang|perl|assembly|qb64)\b|cppcoreguidelines|learn-c\.org"),
    ("cybersecurity", r"\b(security|infosec|hack(er|ing)?\d*|bug[- ]?bounty|ctf|fuzzing\d*|pentest\w*|forensics|exploit\w*|malware|cryptography|cyber\w*)\b|hacker101|bugcrowd"),
    ("cloud", r"\b(cloud|azure|aws|devops|kubernetes|docker)\b"),
    ("programming", r"\b(programming|computer science|coding|learn to code|cs50\w*|algorithms?|developer|software engineering|computing|interview\w*|competitive programming)\b|hello-algo|algorithmica|interviews"),
    ("calculators", r"\b(calc\w*|qalculate|conversion)\b|artifice"),
    ("math", r"\b(math\w*|calculus|algebra|geometry|mooculus|ximera|xcas|giac|packing|modal ?logic)\b"),
    ("space", r"\b(space\w*|astro\w*|nasa|apollo|moon|satellites?|starship|universe|planet\w*|light ?pollution\w*|telescope)\b|lightpollutionmap|sky\.esa|perigee|périgée"),
    ("medicine", r"\b(medic\w*|med|anatomy|ecg|ekg|heart|cardio\w*|pharm\w*|drugs?|clinical|kenhub)\b"),
    ("science", r"\b(physics|chemistry|chem\w*|biology|science|scientific|simulat\w*|fluid|quantum|pendulum|nuclear|phet|nature|birds?)\b"),
    ("engineering", r"\b(electronics?|circuits?|mechatronics|engineering|robot\w*|aerospace)\b"),
    ("languages", r"\b(languages?|japanese|kanji|chinese|cantonese|mandarin|korean|hangul|french|german|spanish|icelandic|thai|urdu|sanskrit|ipa|dictionar\w*|dict|lexi\w*|vocabulary|grammar|english|esol|toki pona|ithkuil|na'?vi|eberban|xextan|thuum|readlang|lute|yomitan|tatsumoto|manabi|memento|renshuu|jpdb|tofugu|nativshark|bettermelon|learnduck|dialects|stroke order|librelingo|opalingo|phrasal|refold|comprehensible input|thesaurus|learnnavi|learnwitholiver|esolcourses|marshall)\b|oxfordlearners|guidetojapanese|heylearning|letslearnhangul|frenchtutorial"),
    ("music", r"\b(music\w*|synth\w*|fl studio|guitar|jazz|concert|ableton|field recording)\b"),
    ("art-drawing", r"\b(draw\w*|paint\w*|sketch\w*|illustrat\w*|photoshop\w*|pixel art|character design|colou?r guide|anime style)\b|marcobucci|alphonso|fzd|circle ?line|domdesigns|phlearn|piximperfect"),
    ("art-museums", r"\b(museum|gallery|artvee|wga|artchive|artnap|arthur|faenum|pompidou|guggenheim|louvre|moma|rijksmuseum|haltadefinizione|semantic art|arts & culture|the met|nga|v&a|ashmolean|npg|vads|artic)\b"),
    ("hobbies", r"\b(crochet\w*|knit\w*|pattern library|bracelet\w*|juggling|origami|cubing|speedcube\w*|chess|baduk|d&d|dnd|homebrewery|unearthedarcana|lego)\b"),
    ("geography", r"\b(geograph\w*|geo\w*|flags?|vexillolog\w*|heraldry|hotw)\b|flagguessr|vexle"),
    ("history", r"\b(history|historical|archives?|digital (library|collections?)|military|battle ?order|nato|anzac|vietnam ?gear)\b"),
    ("survival", r"\b(survival\w*|preppers?|prepperfileshare|preparedness)\b"),
    ("society", r"\b(econom\w*|wealth|inequality|philosoph\w*|politic\w*|business|marketing|seo)\b"),
    ("research", r"\b(citations?|cite|jabref|grobid|inciteful|research)\b"),
    ("books", r"\b(e-?books?|books?|pdf|textbooks?|springer|de gruyter|bookgoldmine|infobooks|freebookcentre)\b"),
    ("videos", r"\b(youtube|crash ?course|documentar\w*|explainlikeimfive|educationalgifs|coolguides)\b|youtu\.be"),
    ("study-tools", r"\b(planner|whiteboard|classroom|student|flashcards?)\b"),
]

COURSE_TITLES: dict[str, str] = {
    "platforms": "Course Platforms",
    "programming": "Programming & Computer Science",
    "html-css": "HTML & CSS",
    "javascript": "JavaScript & React",
    "web-dev": "Web Development",
    "python": "Python",
    "languages-code": "C, Java, Rust & Other Languages",
    "command-line": "Git, Linux & Command Line",
    "databases": "Databases & SQL",
    "game-dev": "Game Development",
    "ai": "AI & Machine Learning",
    "data-science": "Data Science & Statistics",
    "cybersecurity": "Cybersecurity & Hacking",
    "cloud": "Cloud & DevOps",
    "math": "Math",
    "calculators": "Calculators & Converters",
    "science": "Science",
    "space": "Space & Astronomy",
    "medicine": "Medicine & Anatomy",
    "engineering": "Engineering & Electronics",
    "languages": "Language Learning",
    "sign-language": "Sign Language",
    "other-languages": "Courses in Other Languages",
    "music": "Music",
    "art-drawing": "Art & Drawing",
    "art-museums": "Art Museums & Collections",
    "history": "History & Archives",
    "geography": "Geography & Flags",
    "society": "Economics, Business & Society",
    "research": "Research & Reference",
    "books": "Free Books & Textbooks",
    "videos": "Video Lessons & Explainers",
    "hobbies": "Hobbies, Games & Crafts",
    "survival": "Survival & Preparedness",
    "study-tools": "Study Tools & Classroom Apps",
    "course-downloads": "Free Course Downloads",
    "other": "Other Learning Resources",
}

# Shared topics for big mixed categories: slug -> (title, pattern)
TOPICS: dict[str, tuple[str, str]] = {
    "ai": ("AI Tools", r"\b(ai|a\.i\.|llms?|gpt\w*|chatgpt|claude|gemini|ollama|machine learning|neural|stable[- ]diffusion|deep ?learning|agents?)\b"),
    "pdf": ("PDF Tools", r"\bpdf\w*"),
    "downloaders": ("Downloaders", r"\b(download(er|ers)|yt-?dlp|youtube-?dl|save ?from|video download\w*)\b"),
    "converters": ("File Converters", r"\b(convert\w*|converter|to (mp4|mp3|pdf|png|jpe?g|gif|webp))\b"),
    "image": ("Image Tools", r"\b(images?|photos?|pictures?|jpe?g|png|webp|heic|upscal\w*|background remov\w*|exif|screenshots?)\b"),
    "video": ("Video Tools", r"\b(videos?|mp4|webm|mkv|ffmpeg|clips?)\b"),
    "audio": ("Audio & Music", r"\b(audio|music|mp3|flac|songs?|spotify|podcasts?|radio|sounds?)\b"),
    "dev": ("Developer Tools", r"\b(developers?|dev ?tools?|api|apis|json|yaml|regex|git|github actions|code|coding|programming|sdk|npm|database|sql|framework|javascript|typescript|python|rust|golang|java|kotlin|react|vue|node\.?js|compiler|debug\w*|linter|frontend|backend)\b"),
    "cli": ("Command Line & Terminal", r"\b(cli|command[- ]line|terminal|shell|bash|zsh|tui|dotfiles)\b"),
    "self-hosted": ("Self-Hosted Apps", r"\b(self-?host\w*|home ?server|homelab|docker|docker-compose|kubernetes)\b"),
    "web": ("Websites & Hosting", r"\b(hosting|website builder|static site|deploy\w*|cdn|wordpress|ssl|domains?)\b"),
    "security": ("Security & Privacy", r"\b(security|privacy|vpn|proxy|encrypt\w*|passwords?|2fa|authenticat\w*|ad ?block\w*|firewall|malware|antivirus|tor|pentest\w*|hack\w*)\b"),
    "files": ("File Sharing & Storage", r"\b(file ?(sharing|transfer|hosting|upload\w*)|upload\w*|cloud storage|storage|backups?|sync\w*)\b"),
    "email": ("Email & Temp Mail", r"\b(e-?mails?|inbox|temp ?mail|smtp|mailbox)\b"),
    "text": ("Text & Writing", r"\b(text|writ\w*|notes?|markdown|word count\w*|grammar|typing|lorem|essays?)\b"),
    "productivity": ("Productivity & Organization", r"\b(productivity|todo|to-do|tasks?|calendars?|planner|timers?|pomodoro|bookmarks?|habits?|kanban|schedul\w*|focus)\b"),
    "calculators": ("Calculators & Converters", r"\b(calculat\w*|units?|conversion|currency|math\w*)\b"),
    "social": ("Social Media Tools", r"\b(twitter|tweets?|instagram|tiktok|reddit|facebook|discord|telegram|youtube|twitch|social media|bluesky|mastodon)\b"),
    "browser": ("Browser Extensions & Userscripts", r"\b(extensions?|add-?ons?|userscripts?|greasyfork|chrome ?web ?store|firefox|tampermonkey|browsers?)\b|chromewebstore|addons\.mozilla"),
    "games": ("Games & Emulation", r"\b(games?|gaming|emulat\w*|roms?|steam|minecraft|nintendo|playstation|xbox|retro)\b"),
    "movies": ("Movies, TV & Anime", r"\b(movies?|films?|tv shows?|series|anime|manga|watch|streaming)\b"),
    "books": ("Books & Reading", r"\b(e-?books?|books?|reading|epub|librar(y|ies)|comics?|novels?|audiobooks?)\b"),
    "learning": ("Learning & Education", r"\b(learn\w*|courses?|tutorials?|education\w*|study|students?|school|lessons?|teach\w*)\b"),
    "desktop": ("Windows, Mac & Linux", r"\b(linux|windows|macos|mac|ubuntu|arch|debian|desktop|wsl|powershell|win11|win10)\b"),
    "mobile": ("Android & iOS", r"\b(android|ios|iphone|ipad|apk|mobile)\b|apps\.apple|play\.google"),
    "network": ("Network & Internet Tools", r"\b(network\w*|ip|ips|speed ?test|ping|wi-?fi|router|internet|bandwidth|ports?|dns|whois)\b"),
    "design": ("Design & Graphics", r"\b(design\w*|icons?|colou?rs?|palettes?|svg|vectors?|illustrat\w*|logos?|figma|ui|ux|fonts?)\b"),
    "maps": ("Maps, Travel & Weather", r"\b(maps?|travel|flights?|weather|geo\w*|transit|trains?)\b"),
    "deals": ("Deals & Freebies", r"\b(deals?|coupons?|discounts?|shopping|prices?|giveaways?|freebies?|free stuff)\b"),
    "links": ("Links, URLs & QR Codes", r"\b(urls?|links?|shorten\w*|qr ?codes?|redirect\w*)\b"),
    "health": ("Health & Fitness", r"\b(health|fitness|workouts?|diet|nutrition|sleep|medical|meditat\w*)\b"),
    "finance": ("Money & Finance", r"\b(financ\w*|budget\w*|invest\w*|stocks?|crypto\w*|bitcoin|money|banking|tax)\b"),
    "awesome": ("Awesome Lists & Directories", r"\b(awesome|curated|lists?|directory|directories|collections?|resources|alternatives?|wiki|megathread|index)\b"),
}

_OSINT = [
    ("leaks", "Data Leaks & Breaches", r"\b(leak\w*|breach\w*|pastes?|pastebin|dumps?|stealers?|hash\w*|credentials?)\b"),
    ("usernames", "Usernames & Social Media", r"\b(usernames?|sherlock|maigret|social (media|networks?)|twitter|instagram|facebook|tiktok|reddit|telegram|discord|linkedin|youtube|snapchat)\b"),
    ("email-phone", "Email & Phone Lookup", r"\b(e-?mails?|phone|phone ?numbers?|holehe|caller ?id)\b"),
    ("people", "People Search", r"\b(people ?search|person|persons|background ?checks?|whitepages|full ?name)\b"),
    ("images", "Images, Faces & Metadata", r"\b(images?|photos?|faces?|facial|reverse image|exif|metadata|pimeyes)\b"),
    ("maps", "Maps, Flights & Ships", r"\b(maps?|geo\w*|satellites?|flights?|aircraft|planes?|ships?|maritime|vessels?|trains?|transport|webcams?|cameras?)\b"),
    ("domains", "Domains, IPs & Websites", r"\b(domains?|whois|dns|ip|ips|subdomains?|ssl|certificates?|urls?|websites?|wayback|web archives?)\b"),
    ("threat", "Threat Intel & Recon", r"\b(threats?|malware|cyber\w*|vulnerab\w*|cve|exploit\w*|scan\w*|recon\w*|shodan|censys|log4j|attack)\b"),
    ("records", "Public Records & Companies", r"\b(public records?|courts?|government|compan(y|ies)|business(es)?|corporate|sanctions|nonprofits?|legislation|police|property|elections?)\b"),
    ("code", "Code Search", r"\b(code search|grep|source ?code|sourcegraph|github search)\b"),
    ("dataviz", "Data Visualizations", r"\bflourish\b|\bvisuali[sz]ations?\b"),
    ("search", "Search Engines", r"\b(search engines?|meta ?search|search)\b"),
    ("guides", "OSINT Guides & Blogs", r"\b(blogs?|medium|guides?|tutorials?|awesome|cheat ?sheets?|techniques|courses?|newsletter)\b"),
]

_MOVIES = [
    ("anime", "Anime", r"\b(anime\w*|animes|donghua|hianime|aniwatch|gogoanime|crunchyroll|myanimelist)\b|anix|anime\."),
    ("live-tv", "Live TV & Sports", r"\b(live ?tv|iptv|tv channels?|live sports?|sports?|football|soccer|nba|nfl|f1|ufc|boxing|cricket|pluto\.tv|channels)\b|streams?\b.*\bsports"),
    ("torrents", "Movie Torrents", r"\b(torrent\w*|magnet|yts|1337x|rarbg|eztv)\b"),
    ("media-apps", "Media Servers & Apps", r"\b(jellyfin|plex|emby|kodi|stremio|swiftfin|media ?server|addons?|apps?|android|ios|player)\b|apps\.apple|github\.com"),
    ("databases", "Movie Databases & Trackers", r"\b(imdb|tmdb|themoviedb|letterboxd|trakt|tvdb|thetvdb|watchlists?|justwatch|reelgood|reviews?|ratings?)\b|developer\.themoviedb"),
    ("subtitles", "Subtitles", r"\b(subtitles?|subs|srt|captions?)\b"),
    ("cartoons", "Cartoons & Kids", r"\b(cartoons?|kids|toons?)\b"),
    ("dramas", "Asian & International Dramas", r"\b(k-?dramas?|kdrama|dorama|asian ?dramas?|turkish|bollywood|hindi|dizi|dramas?|telenovelas?|korean|chinese|thai)\b"),
    ("documentaries", "Documentaries", r"\b(documentar\w*)\b"),
    ("non-english", "Non-English Streaming", r"\b(film ?izle|izle|filmes|peliculas|películas|series online|ver online|assistir|regarder|streaming vf|vostfr|кино|фильмы|смотреть)\b|\.(ru|tr|br|es|fr|it|de|pl|vn|id|ro|bg|cz)$"),
    ("guides", "Streaming Guides & Lists", r"\b(guides?|megathread|wiki|lists?|reddit|index|mirrors?|status)\b"),
    ("streaming", "Movie & TV Streaming Sites", r"\b(stream\w*|watch\w*|movies?|films?|series|tv ?shows?|cinema|flix\w*|hd)\b|flix|movie|cine"),
]

_AI = [
    ("ai-local", "Local & Self-Hosted AI", r"\b(local(ly)?|offline|self-?host\w*|ollama|llama\.cpp|on-device|in-browser|webllm|gguf|lm ?studio|private)\b"),
    ("ai-coding", "AI Coding Tools", r"\b(cod(e|ing|er)|developers?|programming|ide|github|copilot|cursor|sdk|code review|agentic)\b"),
    ("ai-image", "AI Image Generators", r"\b(images?|photos?|art|pictures?|draw\w*|text[- ]to[- ]image|stable[- ]diffusion|midjourney|flux|upscal\w*|background|avatars?|headshots?|logos?)\b"),
    ("ai-video", "AI Video Tools", r"\b(videos?|animat\w*|lip ?sync|text[- ]to[- ]video|clips?)\b"),
    ("ai-voice", "AI Voice, Music & Audio", r"\b(voice\w*|speech|tts|text[- ]to[- ]speech|audio|music|songs?|transcri\w*|podcasts?|suno)\b"),
    ("ai-writing", "AI Writing Tools", r"\b(writ\w*|essays?|paraphras\w*|grammar|summar\w*|humaniz\w*|copywrit\w*|blog|rewrit\w*)\b"),
    ("ai-search", "AI Search & Research", r"\b(search|research|papers?|answer engine|perplexity|scholar)\b"),
    ("ai-agents", "AI Agents & Automation", r"\b(agents?|automat\w*|workflows?|autonomous|mcp)\b"),
    ("ai-productivity", "AI for Slides, Docs & Notes", r"\b(presentations?|slides|notes?|meetings?|pdf|documents?|spreadsheets?|excel)\b"),
    ("ai-learning", "AI Courses & Resources", r"\b(learn\w*|courses?|tutorials?|roadmaps?|guides?|awesome|resources|prompts?)\b"),
    ("ai-chat", "AI Chatbots & Assistants", r"\b(chat\w*|gpt\w*|claude|gemini|llama|assistants?|deepseek|mistral|grok|llms?|qwen|kimi|ai)\b"),
]

_BOOKS = [
    ("audiobooks", "Audiobooks", r"\b(audio ?books?|librivox|audible|loyalbooks|tokybook)\b"),
    ("comics", "Comics, Manga & Webtoons", r"\b(comics?|manga\w*|manhwa|manhua|webtoons?|graphic novels?|komik)\b"),
    ("papers", "Academic Papers & Journals", r"\b(papers?|journals?|scholar\w*|research|scientific|academic|arxiv|sci-?hub)\b"),
    ("textbooks", "Textbooks", r"\b(textbooks?|openstax|lecture notes)\b"),
    ("novels", "Novels & Fiction", r"\b(novels?|fiction|fanfic\w*|stories|wattpad|webnovel|light novel)\b"),
    ("readers", "E-Book Readers & Tools", r"\b(readers?|calibre|epub|mobi|kindle|koreader|e-?reader|reading app|catalog\w*)\b"),
    ("discovery", "Book Discovery & Reviews", r"\b(goodreads|recommend\w*|reading orders?|book lists?|reviews?|storygraph|bookhype)\b"),
    ("pdf", "PDF Book Sites", r"\bpdf\w*"),
    ("libraries", "E-Book Libraries", r"\b(librar(y|ies)|archives?|gutenberg|libgen|anna|z-?lib\w*|e-?books?|books?)\b"),
]

_DESIGN = [
    ("fonts", "Fonts & Typography", r"\b(fonts?|typefaces?|typography|lettering|calligraph\w*)\b"),
    ("icons", "Icons & Emoji", r"\b(icons?|emoji\w*|iconify)\b"),
    ("colors", "Colors & Gradients", r"\b(colou?rs?|palettes?|gradients?|swatch\w*)\b"),
    ("pixel-art", "Pixel Art", r"\b(pixel ?art|sprites?|lospec)\b"),
    ("3d", "3D Models & Tools", r"\b(3d|blender|models?|render\w*)\b"),
    ("ui-ux", "UI/UX & Prototyping", r"\b(mockups?|ui ?kits?|wireframe\w*|prototyp\w*|figma|ux|ui|design systems?|components?)\b"),
    ("stock", "Stock Photos & Wallpapers", r"\b(stock|unsplash|pexels|pixabay|wallpapers?|royalty-?free|free ?images|photographic)\b"),
    ("vectors", "Illustrations, Vectors & Patterns", r"\b(illustrations?|vectors?|clip ?art|svg|patterns?|textures?|backgrounds?|shapes?)\b"),
    ("image-editing", "Image Editors", r"\b(edit\w*|resiz\w*|crop\w*|split\w*|filters?|photo editor|upscal\w*|glitch\w*|images?|photos?)\b"),
    ("drawing", "Drawing & Digital Art", r"\b(draw\w*|paint\w*|sketch\w*|art|generative|procedural)\b"),
    ("logos", "Logos & Branding", r"\b(logos?|brand\w*)\b"),
    ("inspiration", "Design Inspiration", r"\b(inspiration|gallery|showcase|dribbble|behance|awwwards|checklist)\b"),
]

_PRIVACY = [
    ("vpn", "VPNs, Proxies & Tor", r"\b(vpns?|proxy|proxies|tor|wireguard|openvpn|onion|i2p)\b"),
    ("adblock", "Ad Blockers & Filter Lists", r"\b(ad ?block\w*|ublock|adguard|pi-?hole|sponsorblock|block ?lists?|hosts|filters?|trackers? block\w*)\b"),
    ("passwords", "Passwords & 2FA", r"\b(passwords?|authenticat\w*|2fa|totp|passkeys?|bitwarden|keepass\w*)\b"),
    ("email", "Private Email & Aliases", r"\b(e-?mails?|alias\w*|temp ?mail|inbox)\b"),
    ("messaging", "Private Messaging", r"\b(messeng\w*|chat|signal|matrix|session|simplex|xmpp)\b"),
    ("dns", "DNS, IP & Leak Tests", r"\b(dns|doh|nextdns|leaks?|leak tests?|ip|what ?is ?my|browser ?check|panopticlick|fingerprint\w*)\b"),
    ("browsers", "Private Browsers", r"\b(browsers?|firefox|chromium|brave|librewolf|mullvad browser|helium)\b"),
    ("encryption", "Encryption Tools", r"\b(encrypt\w*|pgp|gpg|veracrypt|cryptomator)\b"),
    ("data-removal", "Account Deletion & Data Removal", r"\b(delete\w*|opt[- ]?out|data brokers?|data removal|remov\w*)\b"),
    ("os", "Private Operating Systems", r"\b(linux|grapheneos|whonix|tails|qubes|calyx\w*|os)\b"),
    ("antivirus", "Antivirus & Malware Scanners", r"\b(antivirus|malware|virus|scanner)\b"),
    ("guides", "Privacy Guides & Communities", r"\b(guides?|wiki|awesome|anonymity|handbook|reddit|multireddit|privacy)\b"),
]

_MUSIC = [
    ("downloads", "Music Downloads", r"\b(download\w*|mp3|flac|rip\w*|lossless|lucida|soulseek|deemix|spotdl)\b"),
    ("radio", "Radio & Podcasts", r"\b(radio|podcasts?|antennapod)\b"),
    ("lyrics", "Lyrics, Chords & Sheet Music", r"\b(lyrics?|chords?|tabs?|sheet music|scores?|carols?|songbook)\b"),
    ("production", "Music Production", r"\b(daw|production|synth\w*|midi|beats?|sampl\w*|mix\w*|plugins?|vst|mastering)\b"),
    ("discovery", "Music Discovery & Stats", r"\b(discover\w*|recommend\w*|charts?|playlists?|last\.?fm|rateyourmusic|stats|similar)\b"),
    ("tagging", "Tagging & Converters", r"\b(tags?|tagger|metadata|convert\w*)\b"),
    ("gear", "Headphones & Gear", r"\b(headphones?|speakers?|audiophile|iems?|eq)\b"),
    ("players", "Music Players", r"\b(players?|cmus|gramophone|foobar|musicbee|winamp|symphony)\b"),
    ("streaming", "Music Streaming", r"\b(stream\w*|spotify|deezer|tidal|apple music|soundcloud|youtube music|listen\w*|music)\b"),
]

# Checked in order, first match wins (broad "formats" last); BRANCHES["video"]["display"] sets the list order.
_VIDEO = [
    ("all-in-one", "All-in-One Converters",
     r"\b(freeconvert|cloudconvert|online-?convert|convertio|zamzar|123apps|ffmpeg\w*|handbrake)\b"
     r"|tinywow\.com\s+tools"),
    ("compressors", "Video Compressors", r"\b(compress\w*|reduce|shrink)\b"),
    ("transcripts", "Video to Text & Subtitles", r"\b(to text|transcri\w*|subtitles?|summari[sz]\w*)\b"),
    ("to-audio", "Video to MP3 & Audio", r"\bto (mp3|wav|aac|flac|ogg|m4a|m4r)\b"),
    ("to-gif", "Video to GIF & Images", r"\bto (gif|webp|png|jpe?g|apng|images?)\b"),
    ("edit", "Trim, Crop & Resize",
     r"\b(trim\w*|cut\w*|crop\w*|resiz\w*|flip\w*|rotat\w*|mute|merg\w*|speed|loop|revers\w*)\b"),
    ("formats", "Format Converters", r"\b(convert\w*|mp4|mov|avi|mkv|webm|wmv|flv|m4a|aac|gif|ogg)\b"),
]

_VIDEO_TOOLS = [
    ("downloaders", "Video Downloaders", r"\b(download\w*|youtube-?dl|yt-?dlp|save ?from|cnvmp3|vsave)\b"),
    ("youtube", "YouTube Tools", r"\b(youtube|yt|sponsorblock|nosuggest|invidious|piped|looptube)\b"),
    ("upscaling", "Upscaling & AI Video",
     r"\b(upscal\w*|enhanc\w*|waifu2x\w*|video2x|dandere2x|interpolat\w*|face ?swap|deep-?live\w*|simswap|ai)\b"),
    ("players", "Players & Casting", r"\b(players?|mpv|vlc|cast\w*|airplay|uxplay\w*|screen ?share|kast)\b"),
    ("guides", "Guides & Forums", r"\b(guides?|forums?|wiki|videohelp|reddit|tier list|school)\b"),
]

_MOBILE = [
    ("ios", "iPhone & Sideloading", r"\b(ios|iphone|ipad|sideload\w*|altstore|ipa|jailbreak\w*|trollstore)\b|apps\.apple"),
    ("root", "Rooting & Custom ROMs", r"\b(root\w*|magisk|kernel|custom roms?|lineage\w*|twrp|bootloader|shizuku|xposed|lsposed|kernelsu)\b"),
    ("stores", "App Stores & APKs", r"\b(f-?droid|stores?|apk\w*|aurora|obtainium|droid-?ify)\b"),
    ("patches", "Patched & Modded Apps", r"\b(patch\w*|revanced|morphe|mods?|modded)\b"),
    ("emulation", "Emulators & Virtual Machines", r"\b(emulat\w*|vm|vms|winlator|gamenative|joiplay|virtual)\b"),
    ("media", "Media Apps", r"\b(music|videos?|players?|tunes|youtube|yt|anime|manga|reader)\b"),
    ("privacy", "Privacy & Security Apps", r"\b(privacy|firewall|trackers?|vpn|sstp|focus|lock\w*)\b"),
    ("android", "Android Apps & Tweaks", r"\b(android|launchers?|keyboards?|widgets?|terminal|manager)\b"),
]

_GAMES = [
    ("daily", "Puzzles, Word & Daily Games", r"\b(daily|wordle|puzzles?|crosswords?|sudoku|word games?|trivia|quiz\w*|guess\w*)\b|\w+dle\b"),
    ("retro", "Retro & Classic Games", r"\b(retro|roms?|c64|nes|snes|game ?boy|psx|playstation|arcade|flash|dos|classic)\b"),
    ("mods", "Mods, Saves & Game Tools", r"\b(mod\w*|cheat\w*|trainers?|saves?|backups?|assets?|ripper|steamgriddb|launcher)\b"),
    ("multiplayer", "Multiplayer & .io Games", r"\b(multiplayer|online games?|mmo\w*|multi)\b|\.io\b"),
    ("wikis", "Game Wikis & Databases", r"\b(wiki|database|datacenter|guides?|walkthroughs?)\b"),
    ("unblocked", "Unblocked Games", r"\b(unblocked|school)\b"),
]

_PROGRAMMING = [
    ("ai-coding", "AI Coding Tools", r"\b(ai|llm|agents?|copilot|claude|gpt|codex|cursor|z\.ai)\b"),
    ("html-css", "HTML & CSS", r"\b(html|css)\b"),
    ("javascript", "JavaScript & React", r"\b(javascript|js|react\w*|angular|vue|node\.?js|typescript|npm)\b"),
    ("python", "Python", r"\b(python|pip|ruff|jupyter|django|flask)\b"),
    ("languages", "C, Java, Rust & Other Languages", r"\b(c\+\+|c|java|kotlin|swift|rust|golang|go|perl|php|ruby|haskell|elixir|zig)\b"),
    ("editors", "Code Editors & IDEs", r"\b(editors?|ide|vs ?code|zed|vim|neovim|emacs)\b"),
    ("interview", "Interview Prep & Challenges", r"\b(interview\w*|contests?|challenges?|leetcode|algorithms?|data structures)\b"),
    ("github", "GitHub Tools & Badges", r"\b(git|badges?|forks?|readme|gitstalk|contributions?)\b|github(?!\.(com|io))"),
    ("dev-tools", "Formatters & Dev Utilities", r"\b(format\w*|minif\w*|beautif\w*|linter|snippets?|generators?|cli|tokei|regex|json)\b"),
    ("learning", "Learn to Code", r"\b(learn\w*|courses?|tutorials?|academy|codecademy|bootcamp|book|visualized)\b"),
    ("resources", "Awesome Lists & Resources", r"\b(awesome|resources|roadmaps?|cheat ?sheets?|free|lists?)\b"),
]

GENERIC_ORDER = [
    "ai", "pdf", "downloaders", "converters", "image", "video", "audio", "email", "links",
    "security", "files", "self-hosted", "cli", "dev", "web", "network", "browser", "social",
    "mobile", "desktop", "games", "movies", "books", "learning", "design", "text",
    "productivity", "calculators", "maps", "deals", "finance", "health", "awesome",
]


def _compile(entries: list, fallback_title: str) -> dict:
    rules: list[tuple[str, re.Pattern]] = []
    titles: dict[str, str] = {}
    for entry in entries:
        if isinstance(entry, str):
            title, pattern = TOPICS[entry]
            slug = entry
        else:
            slug, title, pattern = entry
        rules.append((slug, re.compile(pattern, re.I)))
        titles[slug] = title
    titles["other"] = fallback_title
    return {"rules": rules, "titles": titles, "fallback": "other", "order": "count", "score": True}


BRANCHES: dict[str, dict] = {
    "courses": {
        "platforms": COURSE_PLATFORMS,
        "hand": COURSE_HAND,
        "lang_hosts": True,
        "rules": [(slug, re.compile(pat, re.I)) for slug, pat in COURSE_RULES],
        "titles": COURSE_TITLES,
        "fallback": "other",
        "order": "titles",
    },
    "free-movies": _compile(_MOVIES, "Other Movie Sites"),
    "osint-tools": _compile(_OSINT, "Other OSINT Tools"),
    "ai": _compile(_AI, "Other AI Tools"),
    "free-books": _compile(_BOOKS, "Other Book Sites"),
    "design": _compile(_DESIGN, "Other Design Tools"),
    "privacy-tools": _compile(_PRIVACY, "Other Privacy Tools"),
    "music": _compile(_MUSIC, "Other Music Tools"),
    "video": {
        **_compile(_VIDEO, "Other Video Converters"),
        "score": False,
        "order": "titles",
        "display": ["all-in-one", "formats", "compressors", "edit", "to-audio", "to-gif", "transcripts", "other"],
    },
    "video-tools": _compile(_VIDEO_TOOLS, "Other Video Tools"),
    "mobile-tools": _compile(_MOBILE, "Other Mobile Tools"),
    "browser-games": _compile(_GAMES, "More Browser Games"),
    "programming": _compile(_PROGRAMMING, "Other Programming Tools"),
    "utilities": _compile(GENERIC_ORDER, "Other Utilities"),
    "free-stuff": _compile(GENERIC_ORDER, "Other Directories"),
    "github-powerhouses": _compile(GENERIC_ORDER, "Other GitHub Projects"),
}

_GENERIC_BLURB = re.compile(r"courses and tutorials|online tool at|AI chat assistant for", re.I)
_FILE_EXT = re.compile(r"\.(html?|php|aspx?|jsp)\b", re.I)


def url_key(url: str) -> str:
    p = urlparse((url or "").strip())
    host = (p.netloc or "").lower().removeprefix("www.")
    return f"{host}{p.path.rstrip('/')}".lower()


def _hand(hand: dict[str, str], key: str) -> str | None:
    if key in hand:
        return hand[key]
    host = key.split("/", 1)[0]
    return hand.get(host) if host != key else None


def _match_parts(tool: dict, real_blurb: bool | None = None) -> tuple[str, str]:
    """(name + url, description); template descriptions are dropped."""
    p = urlparse(tool.get("u") or "")
    name = tool.get("n") or ""
    head = _FILE_EXT.sub(" ", " ".join([name, p.netloc, re.sub(r"[/_+-]", " ", p.path)]))
    blurb = tool.get("x") or ""
    if real_blurb is None:
        real_blurb = not (_GENERIC_BLURB.search(blurb) or blurb.startswith(name + ","))
    return head, _FILE_EXT.sub(" ", blurb) if real_blurb else ""


def _match_text(tool: dict, real_blurb: bool | None = None) -> str:
    return " ".join(_match_parts(tool, real_blurb))


def _hits(rx: re.Pattern, text: str) -> int:
    return len({m.group(0).lower() for m in rx.finditer(text)})


def _best_scored(rules: list[tuple[str, re.Pattern]], tool: dict, real_blurb: bool | None) -> str | None:
    """Name/URL hits count double; a lone description word only counts if nothing else matches."""
    head, blurb = _match_parts(tool, real_blurb)
    best, best_score, singles = None, 1, []
    for slug, rx in rules:
        score = 2 * _hits(rx, head) + _hits(rx, blurb)
        if score > best_score:
            best, best_score = slug, score
        elif score == 1:
            singles.append(slug)
    if best:
        return best
    return singles[0] if len(singles) == 1 else None


def branch_for(tool: dict, real_blurb: bool | None = None) -> str | None:
    """Branch slug for a tool, or None when its category has no branches."""
    cfg = BRANCHES.get(tool.get("s") or "")
    if not cfg:
        return None
    key = url_key(tool.get("u") or "")
    if key in cfg.get("platforms", ()):
        return "platforms"
    hand = _hand(cfg.get("hand", {}), key)
    if hand:
        return hand
    host = (tool.get("d") or "").lower()
    if cfg.get("lang_hosts") and _LANG_HOSTS.search(host):
        return "other-languages"
    if cfg.get("score"):
        return _best_scored(cfg["rules"], tool, real_blurb) or cfg["fallback"]
    text = _match_text(tool, real_blurb)
    for slug, rx in cfg["rules"]:
        if rx.search(text):
            return slug
    return cfg["fallback"]


def assign_branches(
    tools: list[dict], real_blurbs: set[str] | None = None
) -> dict[str, dict[str, int]]:
    """Set `b` on tools in branched categories; small branches fold into the fallback.

    real_blurbs: ids whose description is scraped or hand-written (not a template).
    """
    counts: dict[str, dict[str, int]] = {}
    picked: list[tuple[dict, str]] = []
    for tool in tools:
        tool.pop("b", None)
        real = None if real_blurbs is None else tool.get("id") in real_blurbs
        branch = branch_for(tool, real)
        if not branch:
            continue
        picked.append((tool, branch))
        per = counts.setdefault(tool["s"], {})
        per[branch] = per.get(branch, 0) + 1
    for tool, branch in picked:
        per = counts[tool["s"]]
        floor = max(MIN_BRANCH_SIZE, sum(per.values()) // 200)
        if per[branch] < floor:
            branch = BRANCHES[tool["s"]]["fallback"]
        tool["b"] = branch
    final: dict[str, dict[str, int]] = {}
    for tool, _ in picked:
        per = final.setdefault(tool["s"], {})
        per[tool["b"]] = per.get(tool["b"], 0) + 1
    return final


def branch_index(slug: str, counts: dict[str, int]) -> list[dict]:
    """Ordered branch list for home-categories.json."""
    cfg = BRANCHES.get(slug)
    if not cfg or not counts:
        return []
    titles = cfg["titles"]
    fallback = cfg["fallback"]
    if cfg["order"] == "titles":
        order = cfg.get("display") or list(titles)
        key = lambda b: (order.index(b) if b in order else len(order), b)
    else:
        key = lambda b: (b == fallback, -counts[b], titles.get(b, b))
    return [
        {"slug": b, "name": titles.get(b, b), "count": counts[b]}
        for b in sorted(counts, key=key)
    ]
