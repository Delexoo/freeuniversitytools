  /* Labels, tooltip, category copy, and filters. */
  function normalize(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tokens(q) {
    return normalize(q).split(" ").filter(Boolean);
  }

  function toolDescriptionForSearch(tool) {
    if (!tool || !toolDescriptions.size) return "";
    const keys = [tool.id, tool.d];
    for (let i = 0; i < keys.length; i += 1) {
      const key = String(keys[i] || "").toLowerCase();
      if (key && toolDescriptions.has(key)) {
        return toolDescriptions.get(key) || "";
      }
    }
    return "";
  }

  function buildSearchBlob(tool) {
    const catMeta = categoryMetaBySlug.get(tool.s);
    const catName = (catMeta && catMeta.name) || tool.c || "";
    const about = CATEGORY_ABOUT[tool.s] || "";
    return normalize(
      [tool.n, tool.d, tool.t, tool.s, catName, about, toolDescriptionForSearch(tool)].join(
        " "
      )
    );
  }

  function categoryId(slug) {
    return "c:" + slug;
  }

  function toolNodeId(id) {
    return "t:" + id;
  }

  function overviewCapFor(count) {
    const n = Math.max(0, count | 0);
    if (n <= OVERVIEW_TOOLS_MIN) return n;
    // Mobile stays sparse; desktop can show denser hub samples
    const scaled = Math.round(Math.sqrt(n) * (isMobile ? 1.2 : 2.2));
    return Math.min(n, Math.max(OVERVIEW_TOOLS_MIN, Math.min(OVERVIEW_TOOLS_MAX, scaled)));
  }

  function toolKind(toolOrNode) {
    return String((toolOrNode && (toolOrNode.t || toolOrNode.kind)) || "website");
  }

  function nodeMatchesSlug(node, slug) {
    if (!node || !slug) return false;
    return node.slug === slug;
  }

  function toolsForCategorySlug(slug) {
    return toolsBySlug.get(slug) || [];
  }

  function kindLabel(kind) {
    const k = String(kind || "website");
    if (k === "ai") return "AI";
    if (k === "github") return "GitHub";
    if (k === "website") return "Website";
    return k.charAt(0).toUpperCase() + k.slice(1);
  }

  function rememberToolDescriptions(data) {
    toolDescriptions.clear();
    if (!data || typeof data !== "object") return;
    for (const key of Object.keys(data)) {
      const text = String(data[key] || "").replace(/\s+/g, " ").trim();
      if (text) toolDescriptions.set(String(key).toLowerCase(), text);
    }
  }

  function toolDescription(tool) {
    if (!tool) return "";
    const keys = [tool.toolId, tool.id, tool.d, tool.domain];
    if (toolDescriptions.size) {
      for (let i = 0; i < keys.length; i += 1) {
        const key = String(keys[i] || "").toLowerCase();
        if (key && toolDescriptions.has(key)) return toolDescriptions.get(key) || "";
      }
    }
    const kind = kindLabel(toolKind(tool)).toLowerCase();
    const category = String(tool.categoryName || "").trim();
    const price = priceLabel(toolPrice(tool));
    const categoryPart = category ? " in " + category : "";
    const pricePart = price ? " with " + price.toLowerCase() + " access" : "";
    return "A " + kind + " tool" + categoryPart + pricePart + ".";
  }

  function toolPrice(toolOrNode) {
    if (!toolOrNode) return "";
    const raw = String(toolOrNode.price || toolOrNode.p || "").toLowerCase();
    if (raw === "freemium") return "free-tier";
    if (raw === "free" || raw === "free-tier" || raw === "limited" || raw === "paid") {
      return raw;
    }
    return "";
  }

  function priceLabel(price) {
    const p = toolPrice(
      price && typeof price === "object" ? price : { price: price || "" }
    );
    if (p === "free") return "Free";
    if (p === "free-tier") return "Free tier";
    if (p === "limited") return "Limited";
    if (p === "paid") return "Paid";
    return "";
  }

  function setCatInfoVisible(visible) {
    if (!catInfoEl) return;
    catInfoEl.classList.toggle("is-hidden", !visible);
    catInfoEl.setAttribute("aria-hidden", visible ? "false" : "true");
  }

  function topRankedTools(slug) {
    const hub = nodeById.get(categoryId(slug));
    const meta = categoryMetaBySlug.get(slug) || {};
    // Price mode is always active: unchecked = free-only, checked = paid-only.
    const filtersOn = true;
    if (!filtersOn) {
      const listed = ((hub && hub.top3) || meta.top3 || [])
        .filter((t) => t && t.n)
        .slice(0, 3);
      if (listed.length) return listed;
    }
    return filteredToolList(toolsForCategorySlug(slug))
      .slice()
      .sort(
        (a, b) =>
          (a.r || 99) - (b.r || 99) ||
          String(a.n).localeCompare(String(b.n))
      )
      .slice(0, 3);
  }

  const CATEGORY_ABOUT = {
    "must-try": "A short list of tools worth opening first.",
    ai: "Chat assistants for writing, code, questions, and everyday study tasks.",
    "generative-ai": "Tools that create images, text, audio, or video from a prompt.",
    "local-ai": "Models you download and run on your own computer, offline.",
    "ai-voice": "Tools that turn text into speech, or speech into text.",
    "ai-video": "Generators that make video clips from a text prompt or a still image.",
    "ai-browser": "Browsers with a built-in assistant that can read and summarize pages.",
    "ai-agents": "Assistants that carry out multi-step tasks instead of only answering a question.",
    "ai-flows": "Builders for chaining prompts and tools into a repeatable workflow.",
    study: "Flashcards, notes, and practice tools for learning a subject.",
    courses: "Free courses and lessons you can take at your own pace.",
    "language-learning": "Practice for speaking, listening, reading, and vocabulary in another language.",
    english: "Grammar, writing, and speaking practice aimed at English learners.",
    science: "References, simulations, and explainers for science classes.",
    mathematics: "Calculators, solvers, and practice for math problems.",
    research: "Search, reading, and organization tools for papers and sources.",
    writing: "Editors and assistants for drafts, grammar, and rewriting.",
    citations: "Builders that format sources into a bibliography.",
    programming: "Lessons, references, and practice for learning to code and build websites.",
    "programming-ai": "Assistants that write, explain, and fix code.",
    "code-editors": "Editors that run in the browser, with no install.",
    css: "References and helpers for styling pages with CSS.",
    design: "Layout, graphics, and interface tools for visual work.",
    drawing: "Canvas apps for sketching and illustration.",
    "digital-art": "Painting and drawing apps made for finished artwork.",
    "logo-makers": "Tools that generate a simple logo from a name or idea.",
    branding: "Tools for colors, marks, and a consistent visual identity.",
    fonts: "Places to find and try typefaces.",
    typography: "Tools for pairing, spacing, and previewing type.",
    icons: "Libraries of small symbols you can download and use.",
    illustrations: "Ready-made drawings and scenes for slides and pages.",
    mockups: "Frames that show a design on a phone, laptop, or poster.",
    templates: "Starting layouts for documents, sites, and slides.",
    gradients: "Pickers that build a color fade you can copy as CSS.",
    "css-generators": "Visual builders that output CSS for shadows, shapes, and effects.",
    pdf: "Tools to merge, split, compress, or convert PDF files.",
    image: "Editors for cropping, resizing, and converting pictures.",
    video: "Converters that change a video into another file format.",
    audio: "Converters that change audio into another file format.",
    "gif-converters": "Tools that turn video or images into a GIF.",
    compressors: "Tools that shrink a file so it is easier to send.",
    security: "Password, scanning, and account-protection tools.",
    vpn: "Apps that route your traffic through a private connection.",
    "privacy-tools": "Tools that reduce tracking and keep browsing more private.",
    cybersecurity: "Lessons and labs for learning how security works.",
    productivity: "Apps for organizing tasks, notes, and the workday.",
    focus: "Timers and blockers that help you stay on one task.",
    "time-tracking": "Logs of how long you spend on a task or project.",
    "todo-list": "Lists for tasks you need to finish.",
    notepad: "Simple places to write and keep notes.",
    bookmarks: "Tools for saving and organizing links.",
    rss: "Readers that collect new posts from sites you follow.",
    scheduling: "Calendars and booking pages for planning time.",
    presentation: "Editors for slides and talks.",
    spreadsheets: "Grids for numbers, tables, and simple calculations.",
    "data-tools": "Utilities for cleaning, converting, and inspecting data files.",
    "data-science": "Notebooks and libraries for analyzing data.",
    diagrams: "Editors for boxes, arrows, and system sketches.",
    flowcharts: "Editors for step-by-step process diagrams.",
    "mind-mapping": "Boards for branching ideas out from a central topic.",
    "online-whiteboard": "Shared whiteboards for sketching, diagrams, and sticky notes.",
    resume: "Builders for a CV or one-page resume.",
    career: "Guides and boards for jobs, skills, and applications.",
    "remote-jobs": "Boards that list jobs you can do from anywhere.",
    internships: "Listings for student internships.",
    scholarships: "Searches for grants and scholarship money.",
    "financial-aid": "Guides to student aid, grants, and how to apply.",
    "student-discounts": "Places that list cheaper prices for students.",
    email: "Inboxes and tools for sending and organizing mail.",
    "email-marketing": "Tools for sending a newsletter to a list of people.",
    "file-sharing": "Ways to send a large file to someone else.",
    cloud: "Online drives for storing files and opening them anywhere.",
    backup: "Tools that copy your files so you can restore them later.",
    music: "Players and libraries for listening to music.",
    podcasts: "Apps for finding and playing podcast episodes.",
    "music-production": "Editors for recording and mixing audio.",
    "screen-recording": "Tools that capture your screen as a video.",
    "browser-extensions": "Add-ons that change how your browser works.",
    "api-clients": "Apps for sending a request to an API and reading the reply.",
    "api-platforms": "Hosts for building and publishing your own API.",
    "api-mocking": "Fake APIs you can call while the real one is not ready.",
    databases: "Places to store and query structured data.",
    deployment: "Hosts that publish a site or app to the internet.",
    devops: "Tools for building, shipping, and watching running software.",
    containers: "Tools for packing an app so it runs the same everywhere.",
    "source-code-repos": "Hosts for storing code and its change history.",
    "git-tools": "Helpers for commits, branches, and reviewing changes.",
    regex: "Testers that show what a regular expression matches.",
    "dev-tools": "Small utilities used while building software.",
    encode: "Converters for Base64, URL encoding, and similar formats.",
    "hash-tools": "Tools that turn text into a fingerprint hash.",
    "diff-tools": "Views that highlight what changed between two texts.",
    "format-tools": "Beautifiers that tidy JSON, code, and other text.",
    latex: "Editors for writing math and papers in LaTeX.",
    "cheat-sheets": "Short reference pages for syntax and commands.",
    "dev-docs": "Documentation sites for languages, frameworks, and APIs.",
    "markdown-tools": "Editors that preview Markdown as you type.",
    translation: "Tools that translate text from one language to another.",
    accessibility: "Checkers for contrast, labels, and other access issues.",
    "typing-practice": "Drills for typing speed and accuracy.",
    "3d": "Viewers and editors for three-dimensional models.",
    animation: "Tools for moving graphics over time.",
    maps: "Maps you can search, draw on, or embed.",
    gis: "Tools for geographic data and map layers.",
    "speed-test": "Tests that measure how fast your connection is.",
    "network-tools": "Lookups for DNS, ports, and other network details.",
    cms: "Systems for publishing and editing a website.",
    "website-builders": "Editors that let you assemble a site without coding it all.",
    "social-media": "Tools for posting, scheduling, and downloading social content.",
    "creator-tools": "Helpers for thumbnails, clips, and other creator work.",
    "browser-games": "Games that run in the browser, with nothing to install.",
    finance: "Calculators and trackers for money.",
    budgeting: "Apps for planning spending and saving.",
    wellness: "Tools for habits, mood, and day-to-day wellbeing.",
    "health-fitness": "Trackers and guides for exercise and health.",
    automation: "Tools that repeat a task when something happens.",
    hackathons: "Boards that list upcoming hackathons.",
    events: "Calendars of talks, meetups, and conferences.",
    "tech-communities": "Forums and groups where people talk about tech.",
    "open-source": "Directories for finding open-source projects.",
    "free-books": "Libraries of books you can read at no cost.",
    textbooks: "Open textbooks for classes.",
    "immersive-reader": "Text-to-speech apps that read documents and web pages aloud.",
    "free-movies": "Sites for watching films and shows without paying.",
    "live-streaming": "Places to watch or broadcast live video.",
    "free-stuff": "Collections of things you can use or download for free.",
    "stock-photos": "Photos you can download and use in a project.",
    "stock-video": "Video clips you can download and use in a project.",
    placeholders: "Temporary images used while a real picture is not ready.",
    "lorem-ipsum": "Generators for dummy text used in a layout.",
    geography: "Maps, quizzes, and references about places.",
    history: "Timelines and references for historical topics.",
    journaling: "Apps for a private daily journal.",
    "all-in-one-tools": "Sites that bundle many small utilities in one place.",
    utilities: "Small single-purpose tools for everyday file and text jobs.",
    "github-powerhouses": "Widely used GitHub projects worth knowing about.",
    "osint-tools": "Search tools for finding public information on a topic.",
    "osint-ai-tools": "Research assistants that help sort public information.",
    "osint-username": "Searches that check where a username appears online.",
    "osint-email-address": "Lookups for what is publicly tied to an email address.",
    "osint-domain-name": "Lookups for who owns a domain and how it is set up.",
    "osint-image-search": "Searches that find where a picture appears online.",
    "osint-video-search": "Searches for public videos and where they are hosted.",
    "osint-document-search": "Searches for public PDFs and other documents.",
    "osint-maps-search": "Map searches for places, imagery, and public geography.",
    "osint-location-search": "Lookups that connect a place to public records.",
    "osint-safety-tools": "Checks that help you avoid risky links and files.",
    "api-data-ml": "APIs and datasets for data and machine-learning projects.",
    "osint-social-networks": "Searches across public social-network profiles.",
    "team-collaboration": "Shared docs, chat, and boards for working with a group.",
    "cloud-providers": "Companies that rent servers and cloud services.",
    "osint-search-engines": "Search engines beyond the usual general web search.",
    "osint-ip-mac-address": "Lookups that explain what an IP address belongs to.",
    "issue-tracking": "Boards for bugs, tasks, and project issues.",
    "osint-cyber-threat-intelligence": "Feeds of known threats, indicators, and reports.",
    monitoring: "Tools that watch a site or service and alert you if it fails.",
    "osint-public-records": "Searches of records that governments publish.",
    "storage-media": "Hosts for storing files, images, and video.",
    analytics: "Tools that measure how people use a site or app.",
    "security-pki": "Tools for certificates, keys, and public-key security.",
    "osint-blockchain-cryptocurrency": "Explorers for public crypto transactions and wallets.",
    "osint-telephone-numbers": "Lookups for what is publicly tied to a phone number.",
    forms: "Builders for surveys and forms people can fill out.",
    "testing-tools": "Tools for testing that an app behaves as expected.",
    authentication: "Services that handle login and user identity.",
    "osint-business-records": "Searches of public company and business filings.",
    "osint-instant-messaging": "Searches related to public messaging accounts.",
    "osint-archives": "Saved copies of old web pages.",
    "osint-cloud-infrastructure": "Searches of publicly exposed cloud services.",
    "dev-misc": "Extra developer tools that offer a free tier.",
    "osint-malware-analysis": "Sandboxes that inspect a suspicious file.",
    "osint-mobile-osint": "Lookups for public information tied to a phone or app.",
    "code-quality": "Checkers that flag bugs and style issues in code.",
    "osint-people-search-engines": "Searches for public information about a person.",
    "web-hosting": "Places that host a website on the internet.",
    dns: "Tools for looking up and editing domain name records.",
    "managed-data": "Hosted databases and data services you do not run yourself.",
    "osint-vehicle-search": "Searches of public records tied to a vehicle.",
    "ci-cd": "Pipelines that test and publish code when you push a change.",
    "osint-dark-web": "Search of hidden sites that are not on the normal web.",
    messaging: "Chat and streaming services for sending messages.",
    paas: "Platforms that run your app without you managing the server.",
    baas: "Backends that provide a database, login, and storage as a service.",
    "payment-billing": "Tools for taking payments and sending invoices.",
    tunneling: "Tunnels that expose a local app to the internet for a demo.",
    cdn: "Networks that serve your site faster and absorb traffic spikes.",
    "osint-compliance": "References for rules and compliance checks.",
    "crash-reporting": "Collectors that record crashes from an app.",
    "osint-forum-search": "Searches of public forum posts.",
    "translation-management": "Tools for managing translated copies of an app or site.",
    "osint-fact-check": "Sites that check whether a claim has been verified.",
    "osint-dating": "Searches related to public dating profiles.",
    "osint-encoding": "Decoders for text that was encoded or obfuscated.",
    "osint-classifieds": "Searches of public classified ads.",
    "dev-education": "Courses and career guides aimed at developers.",
    "dev-resources": "Free references, samples, and downloads for developers.",
    "osint-documentation-evidence-capture": "Tools that save a page or screen as evidence.",
    "low-code": "Builders that assemble an app with little handwritten code.",
    "session-recording": "Tools that replay how someone used a site.",
    "color-tools": "Pickers and palettes for choosing colors.",
    "feature-flags": "Switches that turn a feature on for some users only.",
    "log-management": "Collectors that store and search application logs.",
    "management-systems": "Panels for managing servers, apps, and company devices.",
    "screenshot-apis": "APIs that capture a picture of a web page.",
    secret: "Paywall removers and web archives for reading saved or blocked pages.",
    "online-poll": "Tools for creating a poll and collecting votes.",
    "osint-training": "Lessons on how public-information research works.",
    "artifact-repos": "Stores for build outputs such as packages and images.",
    "code-generation": "Tools that generate boilerplate or code from a description.",
    conversation: "AI characters and companions you can chat with.",
    "dev-blogging": "Places to publish technical writing.",
    "osint-file-analysis": "Inspectors that report what is inside a file.",
    "ai-image-editing": "Editors that change a photo from a text instruction.",
    "cloud-management": "Consoles for organizing several cloud accounts.",
    "mobile-distribution": "Services that deliver a test build to phones.",
    "privacy-management": "Tools for consent banners and privacy settings.",
    "code-search": "Search across public source code.",
    commenting: "Embeds that add comments to a page.",
    docker: "Tools for building and running Docker containers.",
    domains: "Searches and registrars for buying a domain name.",
    iaas: "Rented virtual machines and raw cloud infrastructure.",
    "remote-desktop": "Apps for controlling another computer over the network.",
    "search-tools": "Specialized search boxes for a particular kind of content.",
    "osint-community-search": "Searches of public community posts and groups.",
    "osint-media-verification": "Checks for whether a photo or video was altered.",
    "package-build": "Services that compile a package from source.",
    "phone-apis": "APIs for looking up or sending to phone numbers.",
    "osint-transport-search": "Searches of public transport and travel records.",
    "osint-decoding": "Decoders for codes, ciphers, and encoded messages.",
    "flutter-tools": "Helpers for building apps with Flutter.",
    flashcards: "Decks and spaced repetition apps for memorizing facts.",
    "homework-help": "Explained answers and tutoring for homework questions.",
    "sat-prep": "SAT and PSAT question banks, official practice tests, and Bluebook practice.",
    "test-prep": "Practice tests and past papers for AP, IELTS, IGCSE, and other exams.",
    "software-alternatives": "Find free or open-source replacements for paid apps.",
    "wikis-encyclopedias": "Free encyclopedias, wikis, and reference libraries.",
    "awesome-lists": "Community-curated lists of the best resources on a topic.",
    subtitles: "Download or sync subtitles for movies and shows.",
    "game-deals": "Game price trackers, deal alerts, and free game giveaways.",
    "censorship-bypass": "Proxies and tools for reaching blocked websites.",
    "ad-blockers": "Block ads, trackers, and sponsored segments.",
    "password-managers": "Store passwords safely or generate strong new ones.",
    "habit-trackers": "Build habits and keep daily streaks.",
    comics: "Read webcomics and comic books online.",
    "ebook-tools": "Ebook reader apps, Calibre add-ons, and Kindle tools.",
    simulators: "Flight, space, driving, and other simulators.",
    "self-hosted": "Apps you can run on your own server or computer.",
    "cli-tools": "Programs that run in a terminal window.",
    "linux-customization": "Themes, dotfiles, and window managers for Linux desktops.",
    "dev-roadmaps": "Learning roadmaps and coding interview practice.",
    "ai-coding-agents": "AI assistants that write, edit, and explain code.",
    "ai-image-generators": "Make images from a text prompt with AI.",
    "self-hosted-ai": "Run AI chat models on your own machine.",
    "prompt-libraries": "Ready-made prompts for ChatGPT and other AI models.",
    biology: "Anatomy atlases, cell biology, genetics, and nature guides.",
    medicine: "Pathology, anatomy, and study resources for medical students.",
    chemistry: "Periodic tables, molecule viewers, and chemistry lessons.",
    physics: "Lectures, simulations, and practice problems for physics.",
    astronomy: "Sky maps, space missions, and astronomy images.",
    "earth-science": "Weather maps, earthquakes, volcanoes, and climate data.",
    engineering: "Electronics, circuits, CAD, and engineering study resources.",
    philosophy: "Intro texts, thought experiments, and philosophy forums.",
    "art-museums": "Virtual museums and art collections you can browse online.",
    "music-learning": "Chords, sheet music, and piano or ear training.",
    chess: "Places to play, study, and analyze chess.",
    "free-games": "Free games, game deals, and lists of free titles.",
    calculators: "Online calculators for everyday numbers.",
    "unit-converters": "Convert units of length, weight, temperature, and more.",
    timers: "Timers, stopwatches, and world clocks.",
    "random-pickers": "Spin wheels and randomizers for picking names or items.",
    "qr-codes": "Make or scan QR codes and barcodes.",
    "link-shorteners": "Turn long links into short ones.",
    radio: "Live internet radio stations from around the world.",
    "anime-manga": "Manga readers, anime news, and anime search.",
    "live-sports": "Live sports streams and scores.",
    "video-editors": "Video editors for cutting and exporting clips.",
    "video-tools": "YouTube helpers, upscalers, players, and other video utilities.",
    emulators: "Emulators, ROM tools, and retro game archives.",
    cooking: "Recipes, cooking communities, and drink guides.",
  };

  function categoryAbout(slug, name) {
    const base =
      CATEGORY_ABOUT[slug] ||
      ("Free tools for " + name + ". Each one opens on its own site.");
    const list = toolsForCategorySlug(slug);
    const total = list.length;
    if (!total) return base;

    const kindCounts = { ai: 0, github: 0, website: 0 };
    const priceCounts = { free: 0, "free-tier": 0, limited: 0, paid: 0 };
    for (const tool of list) {
      const kind = toolKind(tool);
      if (kindCounts[kind] != null) kindCounts[kind] += 1;
      const price = toolPrice(tool);
      if (priceCounts[price] != null) priceCounts[price] += 1;
    }

    const mix = [];
    if (kindCounts.website) mix.push(kindCounts.website + " websites");
    if (kindCounts.github) mix.push(kindCounts.github + " GitHub repos");
    if (kindCounts.ai) mix.push(kindCounts.ai + " AI-native tools");

    let access = "";
    if (priceCounts.paid && priceCounts.free + priceCounts["free-tier"] + priceCounts.limited) {
      access = " Includes free and paid options.";
    } else if (priceCounts.paid) {
      access = " Mostly paid options in this view.";
    } else if (priceCounts["free-tier"] || priceCounts.limited) {
      access = " Mostly free or free-tier options.";
    } else {
      access = " Mostly free options.";
    }

    const mixText = mix.length
      ? " You will find " + mix.join(", ") + "."
      : "";
    return base + " " + total + " tools listed." + mixText + access;
  }

  function showCategoryInfo(slug, opts) {
    const hub = nodeById.get(categoryId(slug));
    const meta = categoryMetaBySlug.get(slug) || {};
    if (!hub && !meta.name) {
      setCatInfoVisible(false);
      return;
    }
    const name = (hub && hub.label) || meta.name || slug;
    const ranked = topRankedTools(slug);

    if (catInfoTitleEl) catInfoTitleEl.textContent = name;
    if (catInfoBlurbEl) {
      catInfoBlurbEl.hidden = false;
      catInfoBlurbEl.textContent = categoryAbout(slug, name);
    }
    const reveal = !opts || opts.reveal !== false;
    if (catInfoTagsEl) {
      catInfoTagsEl.replaceChildren(
        ...ranked.map((tool, index) => {
          const rank = tool.r || index + 1;
          const row = document.createElement(tool.u ? "a" : "span");
          row.className = "graph-cat-info-rank";
          if (tool.u) {
            row.href = tool.u;
            row.target = "_blank";
            row.rel = "noopener noreferrer";
          }
          const num = document.createElement("span");
          num.className = "graph-cat-info-rank-n";
          num.textContent = String(rank);
          const iconSrc = tool.i || iconUrlFor(tool);
          const icon = document.createElement(iconSrc ? "img" : "span");
          icon.className = "graph-cat-info-rank-icon";
          if (iconSrc) {
            icon.src = iconSrc;
            icon.alt = "";
            icon.addEventListener("error", () => {
              const letter = document.createElement("span");
              letter.className = "graph-cat-info-rank-icon";
              letter.textContent = String(tool.n || "?").trim().charAt(0) || "?";
              icon.replaceWith(letter);
            });
          } else {
            icon.textContent = String(tool.n || "?").trim().charAt(0) || "?";
          }
          const label = document.createElement("span");
          label.className = "graph-cat-info-rank-name";
          label.textContent = tool.n;
          row.append(num, icon, label);
          return row;
        })
      );
    }
    setCatInfoVisible(reveal);
  }

  function revealCategoryInfo(slug, animToken) {
    if (!slug) return;
    if (animToken != null && animToken !== focusAnimToken) return;
    if (focusedSlug !== slug && focusPendingSlug !== slug) return;
    setCatInfoVisible(true);
  }

  function toggleKindFilter(kind) {
    if (!kind) return;
    const input = kindFilterInputs.find(
      (el) => el.getAttribute("data-kind") === kind
    );
    if (!input) return;
    const prevKinds = new Set(activeKinds);
    const prevPrices = new Set(activePrices);
    input.checked = !input.checked;
    input.setAttribute("aria-checked", input.checked ? "true" : "false");
    syncKindFilterState();
    writeGraphSettings();
    applyKindFilters({ animateCamera: true, prevKinds, prevPrices });
    announce(kindFilterAnnouncement());
    if (focusedSlug) showCategoryInfo(focusedSlug);
    else if (focusPendingSlug) showCategoryInfo(focusPendingSlug, { reveal: false });
  }

  function hideCategoryInfo() {
    setCatInfoVisible(false);
  }

  function hideToolTip() {
    if (tipHideTimer) {
      window.clearTimeout(tipHideTimer);
      tipHideTimer = null;
    }
    if (!toolTipEl) return;
    toolTipEl.classList.add("is-hidden");
    toolTipEl.setAttribute("aria-hidden", "true");
  }

  function positionToolTip(clientX, clientY) {
    if (!toolTipEl || toolTipEl.classList.contains("is-hidden")) return;
    const pad = 14;
    const tipW = toolTipEl.offsetWidth || 240;
    const tipH = toolTipEl.offsetHeight || 90;
    let left = clientX + 16;
    let top = clientY + 18;
    if (left + tipW > window.innerWidth - pad) left = clientX - tipW - 12;
    if (top + tipH > window.innerHeight - pad) top = clientY - tipH - 12;
    left = Math.max(pad, left);
    top = Math.max(pad, top);
    toolTipEl.style.left = left + "px";
    toolTipEl.style.top = top + "px";
  }

  function showToolTip(node, clientX, clientY) {
    // Tool details only while zoomed into a category
    if (
      !toolTipEl ||
      !node ||
      node.type !== "tool" ||
      !focusedSlug ||
      exitingFocus ||
      focusPendingSlug
    ) {
      hideToolTip();
      return;
    }
    if (toolTipTitleEl) toolTipTitleEl.textContent = node.label || "Tool";
    // Upgrade to real favicon while inspecting a tool in focus mode
    enqueueToolIcon(node, true);
    if (toolTipDescEl) {
      toolTipDescEl.textContent = node.domain || hostFromTool(node) || "";
    }
    if (toolTipAboutEl) {
      const about = toolDescription(node) || node.desc || "";
      toolTipAboutEl.textContent = about;
      toolTipAboutEl.hidden = !about;
    }
    if (toolTipTagsEl) {
      const price = toolPrice(node);
      const tags = [
        { label: kindLabel(node.kind), tone: node.kind || "website" },
        { label: priceLabel(price), tone: price },
        { label: node.categoryName || "", tone: "category" },
      ].filter((tag) => tag.label);
      toolTipTagsEl.replaceChildren(
        ...tags.map((tag) => {
          const el = document.createElement("span");
          el.className = "graph-tool-tip-tag";
          el.dataset.tone = tag.tone;
          el.textContent = tag.label;
          return el;
        })
      );
    }
    toolTipEl.classList.remove("is-hidden");
    toolTipEl.setAttribute("aria-hidden", "false");
    positionToolTip(clientX, clientY);
  }

  function toolAllowedByKinds(toolOrNode, kinds, prices) {
    const kindSet = kinds === undefined ? activeKinds : kinds;
    const priceSet = prices === undefined ? activePrices : prices;
    if (kindSet && kindSet.size && !kindSet.has(toolKind(toolOrNode))) return false;
    const price = toolPrice(toolOrNode);
    // Binary price mode:
    // - "Only paid" checked => paid-only
    // - "Only paid" unchecked => free-side only (exclude paid)
    if (priceSet && priceSet.size) {
      if (!priceSet.has(price)) return false;
    } else if (price === "paid") {
      return false;
    }
    return true;
  }

  function toolKindAllowed(toolOrNode) {
    return toolAllowedByKinds(toolOrNode, activeKinds, activePrices);
  }

  function categoryAllowedByKinds(slug, kinds, prices) {
    const kindSet = kinds === undefined ? activeKinds : kinds;
    const priceSet = prices === undefined ? activePrices : prices;
    return toolsForCategorySlug(slug).some((t) =>
      toolAllowedByKinds(t, kindSet, priceSet)
    );
  }

  function nodeAllowedByKinds(node, kinds, prices) {
    if (!node) return false;
    if (node.type === "tool") return toolAllowedByKinds(node, kinds, prices);
    if (node.type === "category") return categoryAllowedByKinds(node.slug, kinds, prices);
    return true;
  }

  function filteredToolList(list) {
    return (list || []).filter(toolKindAllowed);
  }

  function pickOverviewTools(list, slug) {
    const ranked = filteredToolList(list).slice().sort((a, b) => {
      const ra = a.r || 99;
      const rb = b.r || 99;
      if (ra !== rb) return ra - rb;
      return String(a.n).localeCompare(String(b.n));
    });
    const picked = ranked.slice(0, overviewCapFor(ranked.length));
    overviewToolIdsBySlug.set(
      slug,
      new Set(picked.map((t) => toolNodeId(t.id)))
    );
    return picked;
  }

  function ensureToolNode(tool, visible) {
    const id = toolNodeId(tool.id);
    let node = nodeById.get(id);
    if (node) {
      if (visible) node.visible = true;
      return node;
    }
    const catMeta = categoryMetaBySlug.get(tool.s);
    const hasLocal = tool.L === 1 || tool.L === true;
    node = {
      id,
      type: "tool",
      toolId: tool.id,
      label: tool.n,
      url: tool.u,
      slug: tool.s,
      kind: toolKind(tool),
      domain: tool.d || "",
      L: hasLocal ? 1 : 0,
      hasLocalIcon: hasLocal,
      icon: "",
      iconFallback: "",
      iconUrl: iconUrlFor(tool),
      desc: toolDescription(tool),
      descLong: "",
      price: toolPrice(tool),
      categoryName: (catMeta && catMeta.name) || "",
      search: buildSearchBlob(tool),
      r: toolRadius(),
      visible: !!visible,
      appear: introActive ? 0 : 1,
      x: (Math.random() - 0.5) * 800,
      y: (Math.random() - 0.5) * 800,
    };
    nodes.push(node);
    nodeById.set(id, node);
    return node;
  }

  const linkKeys = new Set();

