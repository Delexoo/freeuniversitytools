(function () {
  "use strict";

  const toolsRoot = document.getElementById("landingTools");
  const statusEl = document.getElementById("landingStatus");
  const tocNav = document.getElementById("landingTocNav");
  const toc = document.getElementById("landingToc");
  const tocToggle = document.getElementById("landingTocToggle");
  const tocHead = document.getElementById("landingTocHead");
  const searchForm = document.querySelector(".landing-search");
  const searchInput = document.getElementById("landingSearch");
  const searchClear = document.getElementById("landingSearchClear");
  const intro = document.getElementById("landingIntro");
  const toolsSection = document.getElementById("landingToolsSection");
  let browseBtn = document.querySelector(".landing-browse");
  if (!toolsRoot || !tocNav || !toc || !tocToggle || !tocHead) return;

  const PREVIEW = 3;
  const BATCH = 10;
  const CATEGORY_BATCH = 2;
  const CATALOG_LOOKAHEAD = 160;
  const TOC_BATCH = 20;
  const groups = new Map();
  const ranked = new Map();
  const searched = new Map();
  let categories = [];
  let visibleCats = [];
  let mountedCount = 0;
  let tocCats = [];
  let tocRendered = 0;
  let tocSentinel = null;
  let tocObserver = null;
  let query = "";
  let searchTimer = 0;
  let fillObserver = null;
  let viewObserver = null;
  let moreObserver = null;
  let moreSentinel = null;
  let catalogStarted = false;
  const desktopQuery = window.matchMedia("(min-width: 1180px)");
  let desktopTocReady = false;
  const pageNav = document.querySelector(".page-nav");
  const pageMeta = document.querySelector(".page-nav-meta");
  let navAnchorY = window.scrollY;
  let navOpenHeight = 0;

  function mobileNav() {
    return window.matchMedia("(max-width: 1099px)").matches;
  }

  function measureNavHeight() {
    if (!pageNav) return 0;
    const prevMax = pageNav.style.maxHeight;
    const prevTransition = pageNav.style.transition;
    pageNav.style.transition = "none";
    pageNav.style.maxHeight = "none";
    const height = Math.ceil(pageNav.getBoundingClientRect().height);
    pageNav.style.maxHeight = prevMax;
    pageNav.style.transition = prevTransition;
    return height;
  }

  function navHeightAnimating() {
    return Boolean(
      pageNav &&
        pageNav.getAnimations().some((animation) => animation.transitionProperty === "max-height")
    );
  }

  function syncNavMaxHeight() {
    if (!pageNav) return;
    if (!mobileNav()) {
      pageNav.style.maxHeight = "";
      navOpenHeight = 0;
      return;
    }
    if (navHeightAnimating()) return;
    if (document.body.classList.contains("landing-nav-away")) {
      pageNav.style.maxHeight = "0px";
      return;
    }
    navOpenHeight = measureNavHeight();
    pageNav.style.maxHeight = navOpenHeight + "px";
  }

  function syncHeaderHeight() {
    const header = document.getElementById("header");
    if (!header) return;
    syncNavMaxHeight();
    const headerH = Math.ceil(header.getBoundingClientRect().height);
    document.documentElement.style.setProperty("--header-h", headerH + "px");
    if (toolsSection) toolsSection.style.scrollMarginTop = headerH + "px";
    if (intro && window.scrollY < 8) {
      intro.style.height = Math.max(320, window.innerHeight - headerH) + "px";
    }
    syncPastHero();
  }

  function syncPastHero() {
    const header = document.getElementById("header");
    const headerH = header ? header.getBoundingClientRect().height : 64;
    const past = !intro || intro.getBoundingClientRect().bottom <= headerH + 8;
    document.body.classList.toggle("landing-past-hero", past);
    syncPageNav();
  }

  function setPageNavAway(away) {
    const changed = document.body.classList.contains("landing-nav-away") !== away;
    if (changed && pageNav && mobileNav()) {
      if (away) {
        navOpenHeight = Math.ceil(pageNav.getBoundingClientRect().height) || navOpenHeight || measureNavHeight();
        pageNav.style.maxHeight = navOpenHeight + "px";
      } else {
        pageNav.style.maxHeight = "0px";
      }
      pageNav.getBoundingClientRect();
    }
    document.body.classList.toggle("landing-nav-away", away);
    if (pageNav) pageNav.setAttribute("aria-hidden", away ? "true" : "false");
    if (pageMeta) pageMeta.setAttribute("aria-hidden", away ? "true" : "false");
    if (changed && pageNav && mobileNav()) {
      const openHeight = navOpenHeight || measureNavHeight();
      navOpenHeight = openHeight;
      window.requestAnimationFrame(() => {
        pageNav.style.maxHeight = away ? "0px" : openHeight + "px";
      });
      window.setTimeout(syncHeaderHeight, 440);
    }
  }

  function syncPageNav() {
    const y = window.scrollY;
    const inTools =
      document.body.classList.contains("landing-past-hero") ||
      document.body.classList.contains("landing-searching");
    const navFocused =
      (pageNav && pageNav.contains(document.activeElement)) ||
      (pageMeta && pageMeta.contains(document.activeElement));
    const menuOpen =
      document.body.classList.contains("page-menu-open") ||
      document.body.classList.contains("page-menu-closing");

    if (!inTools || y < 24 || navFocused || menuOpen) {
      setPageNavAway(false);
      navAnchorY = y;
      return;
    }
    if (y - navAnchorY > 8) {
      setPageNavAway(true);
      navAnchorY = y;
    } else if (navAnchorY - y > 8) {
      setPageNavAway(false);
      navAnchorY = y;
    }
  }

  function norm(value) {
    return String(value || "").toLowerCase();
  }

  function categoryMatches(cat) {
    if (!query) return true;
    const slug = norm(String((cat && cat.slug) || "").replace(/-/g, " "));
    return norm(cat && cat.name).includes(query) || slug.includes(query);
  }

  function toolMatches(tool, cat) {
    if (!query) return true;
    if (categoryMatches(cat)) return true;
    return (
      norm(tool.n).includes(query) ||
      norm(tool.d).includes(query) ||
      norm(tool.c).includes(query)
    );
  }

  function matchRank(tool) {
    const name = norm(tool.n);
    if (name === query) return 0;
    if (name.indexOf(query) === 0) return 1;
    if (name.includes(query)) return 2;
    if (norm(tool.d).includes(query)) return 3;
    return 4;
  }

  function previewCount() {
    return query ? BATCH : PREVIEW;
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function sameTool(a, b) {
    if (a && b && a.u && b.u && a.u === b.u) return true;
    const left = String((a && a.n) || "").toLowerCase();
    const right = String((b && b.n) || "").toLowerCase();
    return !!left && left === right;
  }

  function safeIconFilename(id) {
    return String(id || "tool")
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 120);
  }

  function iconSources(tool) {
    const sources = [];
    if (tool && tool.L === 1 && tool.id) {
      sources.push("/doc/tool-icons/" + safeIconFilename(tool.id) + ".webp");
    }
    const pageUrl = String((tool && tool.u) || "");
    if (/github\.com\//i.test(pageUrl)) {
      try {
        const owner = new URL(pageUrl).pathname.split("/").filter(Boolean)[0];
        if (owner) sources.push("https://avatars.githubusercontent.com/" + encodeURIComponent(owner) + "?s=128");
      } catch (_) {
        /* ignore bad urls */
      }
    }
    const host = String((tool && tool.d) || "").replace(/^www\./i, "");
    if (host) {
      sources.push(
        "https://www.google.com/s2/favicons?domain=" +
          encodeURIComponent(host) +
          "&sz=128"
      );
      sources.push(
        "https://icons.duckduckgo.com/ip3/" + encodeURIComponent(host) + ".ico"
      );
    }
    return sources;
  }

  function rankedFor(cat) {
    if (ranked.has(cat.slug)) return ranked.get(cat.slug);
    const list = groups.get(cat.slug) || [];
    const top = [];
    const tips = Array.isArray(cat.top3) ? cat.top3 : [];
    for (let i = 0; i < tips.length && top.length < PREVIEW; i++) {
      const tip = tips[i];
      if (!tip || !tip.n) continue;
      for (let j = 0; j < list.length; j++) {
        if (sameTool(list[j], tip)) {
          top.push(list[j]);
          break;
        }
      }
    }
    if (!top.length) {
      for (let i = 0; i < list.length && top.length < PREVIEW; i++) top.push(list[i]);
    }
    const rest = [];
    for (let i = 0; i < list.length; i++) {
      let featured = false;
      for (let j = 0; j < top.length; j++) {
        if (sameTool(list[i], top[j])) {
          featured = true;
          break;
        }
      }
      if (!featured) rest.push(list[i]);
    }
    const ordered = top.concat(rest);
    ranked.set(cat.slug, ordered);
    return ordered;
  }

  function listFor(cat) {
    const ordered = rankedFor(cat);
    if (!query) return ordered;
    if (searched.has(cat.slug)) return searched.get(cat.slug);
    const matched = [];
    for (let i = 0; i < ordered.length; i++) {
      if (toolMatches(ordered[i], cat)) matched.push(ordered[i]);
    }
    if (!categoryMatches(cat)) {
      matched.sort((a, b) => matchRank(a) - matchRank(b));
    }
    searched.set(cat.slug, matched);
    return matched;
  }

  function appMarkup(tool, eager) {
    const letter = esc(String(tool.n || "?").trim().charAt(0) || "?");
    const sources = iconSources(tool);
    const localIcon = Boolean(sources[0] && sources[0].indexOf("/doc/tool-icons/") === 0);
    const icon = sources.length
      ? '<img class="landing-app-icon' +
        (localIcon ? "" : " is-fallback") +
        '" src="' +
        esc(sources[0]) +
        '" alt="" width="72" height="72"' +
        (eager ? "" : ' loading="lazy"') +
        ' decoding="async" data-letter="' +
        letter +
        '"' +
        (sources.length > 1
          ? ' data-fallbacks="' + esc(sources.slice(1).join(" ")) + '"'
          : "") +
        ">"
      : '<span class="landing-app-icon landing-app-letter">' + letter + "</span>";
    return (
      '<a class="landing-app" href="' +
      esc(tool.u) +
      '" target="_blank" rel="noopener noreferrer">' +
      icon +
      '<span class="landing-app-name">' +
      esc(tool.n || tool.d || "Untitled") +
      "</span></a>"
    );
  }

  function showIconLetter(img) {
    const letter = document.createElement("span");
    letter.className = "landing-app-icon landing-app-letter";
    letter.textContent = img.dataset.letter || "?";
    img.replaceWith(letter);
  }

  function advanceIcon(img) {
    const failed = img.getAttribute("src") || "";
    if (img.dataset.iconFailed === failed) return;
    img.dataset.iconFailed = failed;
    const rest = String(img.getAttribute("data-fallbacks") || "")
      .split(" ")
      .map((part) => part.trim())
      .filter(Boolean);
    const next = rest.shift() || "";
    if (!next) {
      showIconLetter(img);
      return;
    }
    img.setAttribute("data-fallbacks", rest.join(" "));
    img.classList.add("is-fallback");
    img.src = next;
  }

  function bindIcons(root) {
    const images = root.querySelectorAll("img.landing-app-icon");
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      img.addEventListener("error", function () {
        advanceIcon(img);
      });
      img.addEventListener("load", function () {
        const src = img.currentSrc || img.src || "";
        if (src.indexOf("/doc/tool-icons/") !== -1) return;
        if (img.naturalWidth >= 32 && img.naturalHeight >= 32) return;
        advanceIcon(img);
      });
      if (!img.complete) continue;
      if (!img.naturalWidth) advanceIcon(img);
      else if ((img.currentSrc || img.src || "").indexOf("/doc/tool-icons/") === -1) {
        if (img.naturalWidth < 32 || img.naturalHeight < 32) advanceIcon(img);
      }
    }
  }

  function shownCount(section, total) {
    const floor = previewCount();
    const raw = Number(section.dataset.shown || floor);
    if (!Number.isFinite(raw) || raw < floor) return Math.min(floor, total);
    return Math.min(Math.max(floor, raw), total);
  }

  function reduceMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function clearAppsMotion(apps) {
    if (!apps) return;
    apps.style.height = "";
    apps.style.overflow = "";
    apps.style.transition = "";
  }

  function appsPreviewHeight(apps, preview) {
    const tiles = apps.querySelectorAll(".landing-app");
    const last = tiles[Math.min(preview, tiles.length) - 1];
    if (!last) return 0;
    return last.getBoundingClientRect().bottom - apps.getBoundingClientRect().top;
  }

  function animateAppsHeight(apps, from, to, done) {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      apps.removeEventListener("transitionend", onEnd);
      done();
      clearAppsMotion(apps);
    };
    const onEnd = (event) => {
      if (event.target !== apps || event.propertyName !== "height") return;
      finish();
    };
    if (reduceMotion() || Math.abs(to - from) < 2) {
      finish();
      return;
    }
    apps.style.transition = "none";
    apps.style.height = from + "px";
    apps.style.overflow = "hidden";
    apps.getBoundingClientRect();
    apps.style.transition = "height 0.62s cubic-bezier(0.22, 1, 0.36, 1)";
    apps.addEventListener("transitionend", onEnd);
    window.requestAnimationFrame(() => {
      apps.style.height = to + "px";
    });
    window.setTimeout(finish, 780);
  }

  function expandSection(section, cat) {
    const total = listFor(cat).length;
    const before = shownCount(section, total);
    if (before >= total) return;
    const apps = section.querySelector(".landing-apps");
    const start = apps ? apps.getBoundingClientRect().height : 0;
    section.dataset.shown = String(Math.min(total, before + BATCH));
    section.dataset.revealFrom = String(before);
    renderSection(section);
    if (!apps || reduceMotion()) return;
    const end = apps.getBoundingClientRect().height;
    section.dataset.resizing = "1";
    animateAppsHeight(apps, start, end, () => {
      delete section.dataset.resizing;
    });
  }

  function collapseSection(section, cat) {
    const total = listFor(cat).length;
    const preview = Math.min(previewCount(), total);
    const apps = section.querySelector(".landing-apps");
    const tiles = apps ? [...apps.querySelectorAll(".landing-app")] : [];
    const leaving = tiles.slice(preview);

    const finish = () => {
      delete section.dataset.collapsing;
      section.dataset.shown = String(preview);
      renderSection(section);
    };

    if (!leaving.length || reduceMotion() || !apps) {
      finish();
      return;
    }

    section.dataset.collapsing = "1";
    const drop = section.querySelector("[data-drop]");
    const extend = section.querySelector("[data-extend]");
    if (drop) {
      drop.setAttribute("aria-expanded", "false");
      drop.setAttribute("aria-label", "Show more in " + (cat.name || cat.slug));
    }
    if (extend) extend.hidden = true;
    for (let i = 0; i < leaving.length; i++) {
      leaving[i].classList.remove("landing-app-enter");
      leaving[i].classList.add("landing-app-leave");
      leaving[i].style.animationDelay = Math.min(leaving.length - 1 - i, 9) * 55 + "ms";
    }
    const start = apps.getBoundingClientRect().height;
    const end = appsPreviewHeight(apps, preview);
    animateAppsHeight(apps, start, end, finish);
  }

  function renderSection(section) {
    const cat = categories[Number(section.dataset.index)];
    if (!cat || section.hidden) return;
    const list = listFor(cat);
    const shown = shownCount(section, list.length);
    section.dataset.shown = String(shown);
    const apps = section.querySelector(".landing-apps");
    const drop = section.querySelector("[data-drop]");
    if (!apps || !drop) return;
    clearAppsMotion(apps);
    const revealAt = Number(section.dataset.revealFrom);
    const eagerFrom = Number.isFinite(revealAt) ? revealAt : shown;
    const parts = new Array(shown);
    for (let i = 0; i < shown; i++) parts[i] = appMarkup(list[i], i >= eagerFrom);
    apps.innerHTML = parts.join("");
    bindIcons(apps);

    const preview = Math.min(previewCount(), list.length);
    const canExtend = list.length > previewCount();
    const expanded = shown > preview;
    const more = shown < list.length;
    const name = cat.name || cat.slug;
    drop.hidden = !canExtend;
    drop.setAttribute("aria-expanded", expanded ? "true" : "false");
    drop.setAttribute("aria-label", (expanded ? "Show less in " : "Show more in ") + name);
    let extend = section.querySelector("[data-extend]");
    if (expanded && more) {
      if (!extend) {
        extend = document.createElement("button");
        extend.type = "button";
        extend.className = "landing-extend";
        extend.setAttribute("data-extend", "");
        section.appendChild(extend);
      }
      extend.hidden = false;
      extend.textContent = "Show more";
      extend.setAttribute("aria-label", "Show more in " + name);
    } else if (extend) {
      extend.hidden = true;
    }
    const revealFrom = Number(section.dataset.revealFrom);
    if (Number.isFinite(revealFrom)) {
      const tiles = apps.querySelectorAll(".landing-app");
      for (let i = revealFrom; i < tiles.length; i++) {
        tiles[i].classList.add("landing-app-enter");
        tiles[i].style.animationDelay = Math.min(i - revealFrom, 9) * 55 + "ms";
      }
      delete section.dataset.revealFrom;
    }
    section.dataset.filled = "1";
    section.style.minHeight = "";
  }

  function setTocCollapsed(collapsed) {
    const next = desktopQuery.matches && collapsed;
    document.body.classList.toggle("landing-toc-collapsed", next);
    tocHead.setAttribute("aria-expanded", next ? "false" : "true");
    tocNav.hidden = next;
  }

  function setTocOpen(open) {
    const mobile = !desktopQuery.matches;
    const next = mobile && open;
    document.body.classList.toggle("landing-toc-open", next);
    tocToggle.setAttribute("aria-expanded", next ? "true" : "false");
    tocToggle.textContent = next ? "Close" : "Contents";
    tocHead.setAttribute("aria-expanded", mobile ? (next ? "true" : "false") : tocHead.getAttribute("aria-expanded"));
    toc.hidden = false;
    if (mobile) toc.setAttribute("aria-hidden", next ? "false" : "true");
    else toc.removeAttribute("aria-hidden");
    if (next) {
      const current = tocNav.querySelector('[aria-current="location"]') || tocNav.querySelector("a");
      if (current) current.focus();
    }
  }

  function syncTocMode() {
    if (desktopQuery.matches) {
      document.body.classList.remove("landing-toc-open");
      toc.hidden = false;
      toc.removeAttribute("aria-hidden");
      if (!desktopTocReady) {
        setTocCollapsed(true);
        desktopTocReady = true;
      }
      tocNav.hidden = document.body.classList.contains("landing-toc-collapsed");
      tocToggle.setAttribute("aria-expanded", "false");
      tocToggle.textContent = "Contents";
      tocHead.setAttribute(
        "aria-expanded",
        document.body.classList.contains("landing-toc-collapsed") ? "false" : "true"
      );
      return;
    }
    desktopTocReady = false;
    document.body.classList.remove("landing-toc-collapsed");
    tocNav.hidden = false;
    setTocOpen(document.body.classList.contains("landing-toc-open"));
  }

  function visibleIndex(slug) {
    for (let i = 0; i < visibleCats.length; i++) {
      if (visibleCats[i].slug === slug) return i;
    }
    return -1;
  }

  function categoryIndex(cat) {
    for (let i = 0; i < categories.length; i++) {
      if (categories[i] === cat) return i;
    }
    return -1;
  }

  function makeSection(cat) {
    const list = listFor(cat);
    const section = document.createElement("section");
    section.className = "landing-cat";
    section.id = cat.slug;
    section.dataset.slug = cat.slug;
    section.dataset.index = String(categoryIndex(cat));
    section.dataset.shown = String(Math.min(previewCount(), list.length));
    section.style.minHeight = "176px";
    section.innerHTML =
      '<h2 class="landing-cat-title">' +
      '<span class="landing-cat-name">' +
      esc(cat.name || cat.slug) +
      "</span>" +
      '<button type="button" class="landing-cat-drop" data-drop hidden aria-expanded="false">' +
      '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">' +
      '<path d="M3.2 5.8 8 10.6l4.8-4.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>' +
      "</svg>" +
      "</button>" +
      "</h2>" +
      '<div class="landing-apps"></div>';
    return section;
  }

  function syncSentinel() {
    if (!moreSentinel) return;
    moreSentinel.hidden = mountedCount >= visibleCats.length;
  }

  function catalogApproaching() {
    if (document.body.classList.contains("landing-searching")) return true;
    if (!toolsSection) return false;
    const top = toolsSection.getBoundingClientRect().top;
    if (window.scrollY < 8) return top < window.innerHeight - 24;
    return top <= window.innerHeight + CATALOG_LOOKAHEAD;
  }

  function mountMore(count) {
    if (!catalogStarted && !catalogApproaching()) {
      syncSentinel();
      return;
    }
    catalogStarted = true;
    const end = Math.min(visibleCats.length, mountedCount + count);
    if (end <= mountedCount) {
      syncSentinel();
      return;
    }
    const frag = document.createDocumentFragment();
    const added = [];
    for (let i = mountedCount; i < end; i++) {
      const section = makeSection(visibleCats[i]);
      frag.appendChild(section);
      added.push(section);
    }
    toolsRoot.appendChild(frag);
    mountedCount = end;
    for (let i = 0; i < added.length; i++) {
      if (fillObserver) fillObserver.observe(added[i]);
      if (viewObserver) viewObserver.observe(added[i]);
    }
    syncSentinel();
    renderNearby();
  }

  function fillCatalogViewport() {
    if (!catalogStarted && !catalogApproaching()) return;
    catalogStarted = true;
    let guard = 0;
    while (mountedCount < visibleCats.length && guard < 8) {
      if (moreSentinel && !moreSentinel.hidden) {
        const top = moreSentinel.getBoundingClientRect().top;
        if (top > window.innerHeight + CATALOG_LOOKAHEAD) break;
      }
      const before = mountedCount;
      mountMore(CATEGORY_BATCH);
      if (mountedCount === before) break;
      guard += 1;
    }
    renderNearby();
  }

  function startCatalog() {
    if (!visibleCats.length) return;
    catalogStarted = true;
    if (mountedCount === 0) mountMore(CATEGORY_BATCH);
    fillCatalogViewport();
  }

  function ensureThrough(index) {
    if (index < 0) return;
    catalogStarted = true;
    if (index >= mountedCount) mountMore(index - mountedCount + 1);
  }

  function syncTocSentinel() {
    if (!tocSentinel) return;
    tocSentinel.hidden = tocRendered >= tocCats.length;
  }

  function mountToc(count) {
    const end = Math.min(tocCats.length, tocRendered + count);
    if (end <= tocRendered) {
      syncTocSentinel();
      return;
    }
    const frag = document.createDocumentFragment();
    for (let i = tocRendered; i < end; i++) {
      const cat = tocCats[i];
      const item = document.createElement("a");
      item.href = "#" + cat.slug;
      item.textContent = cat.name || cat.slug;
      frag.appendChild(item);
    }
    if (tocSentinel) tocNav.insertBefore(frag, tocSentinel);
    else tocNav.appendChild(frag);
    tocRendered = end;
    syncTocSentinel();
  }

  function resetToc(list) {
    tocCats = list;
    tocRendered = 0;
    tocNav.innerHTML = "";
    if (!tocSentinel) {
      tocSentinel = document.createElement("div");
      tocSentinel.className = "landing-more";
      tocSentinel.setAttribute("aria-hidden", "true");
    }
    tocNav.appendChild(tocSentinel);
    mountToc(TOC_BATCH);
  }

  function ensureTocThrough(index) {
    if (index < 0) return;
    if (index >= tocRendered) mountToc(index - tocRendered + 1);
  }

  function resetMounted(list) {
    if (fillObserver) fillObserver.disconnect();
    if (viewObserver) viewObserver.disconnect();
    visibleCats = list;
    mountedCount = 0;
    catalogStarted = false;
    toolsRoot.innerHTML = "";
    syncSentinel();
    if (catalogApproaching()) startCatalog();
    resetToc(list);
  }

  function fillMounted() {
    const mounted = toolsRoot.querySelectorAll(".landing-cat");
    for (let i = 0; i < mounted.length; i++) {
      if (mounted[i].dataset.filled !== "1") renderSection(mounted[i]);
    }
  }

  function scrollRoomReady(section) {
    const header = document.getElementById("header");
    const offset = (header ? header.getBoundingClientRect().height : 64) + 12;
    const needed = section.getBoundingClientRect().top + window.scrollY - offset;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    return maxScroll + 1 >= needed;
  }

  function scrollToSlug(slug) {
    const index = visibleIndex(slug);
    if (index < 0) return;
    ensureThrough(index);
    ensureTocThrough(index);
    const section = document.getElementById(slug);
    if (!section) return;
    fillMounted();
    let guard = 0;
    while (!scrollRoomReady(section) && mountedCount < visibleCats.length && guard < 48) {
      mountMore(CATEGORY_BATCH);
      fillMounted();
      guard += 1;
    }
    alignSection(section);
    requestAnimationFrame(() => alignSection(section));
  }

  function headerOffset() {
    const header = document.getElementById("header");
    return header ? header.getBoundingClientRect().height : 64;
  }

  function ensureCatalogScrollRoom() {
    if (!visibleCats.length) return;
    startCatalog();
    let guard = 0;
    while (mountedCount < visibleCats.length && guard < 10) {
      const top = Math.max(0, toolsSection.getBoundingClientRect().top + window.scrollY - headerOffset());
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (maxScroll + 1 >= top) break;
      const before = mountedCount;
      mountMore(CATEGORY_BATCH);
      if (mountedCount === before) break;
      guard += 1;
    }
  }

  function scrollToCatalog(smooth) {
    if (!toolsSection) return;
    ensureCatalogScrollRoom();
    const top = Math.max(0, toolsSection.getBoundingClientRect().top + window.scrollY - headerOffset());
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top,
      left: 0,
      behavior: smooth && !reduce ? "smooth" : "auto",
    });
  }

  function alignSection(section) {
    const offset = headerOffset() + 12;
    const top = section.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo(0, Math.max(0, top));
  }

  function markCurrent(slug) {
    ensureTocThrough(visibleIndex(slug));
    const links = tocNav.querySelectorAll("a");
    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      const on = link.getAttribute("href") === "#" + slug;
      if (on) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
      if (on && desktopQuery.matches) {
        const navRect = tocNav.getBoundingClientRect();
        const linkRect = link.getBoundingClientRect();
        if (linkRect.top < navRect.top) tocNav.scrollTop -= navRect.top - linkRect.top;
        else if (linkRect.bottom > navRect.bottom) tocNav.scrollTop += linkRect.bottom - navRect.bottom;
      }
    }
  }

  function build() {
    if (statusEl) {
      statusEl.hidden = true;
      statusEl.textContent = "";
    }

    fillObserver = new IntersectionObserver(
      (entries) => {
        for (let i = 0; i < entries.length; i++) {
          if (!entries[i].isIntersecting) continue;
          const section = entries[i].target;
          if (section.dataset.filled !== "1") renderSection(section);
        }
      },
      { rootMargin: CATALOG_LOOKAHEAD + "px 0px" }
    );

    viewObserver = new IntersectionObserver(
      (entries) => {
        let best = null;
        for (let i = 0; i < entries.length; i++) {
          if (!entries[i].isIntersecting) continue;
          if (!best || entries[i].boundingClientRect.top < best.boundingClientRect.top) {
            best = entries[i];
          }
        }
        if (best) markCurrent(best.target.id);
      },
      { rootMargin: "-20% 0px -70% 0px", threshold: 0 }
    );

    moreSentinel = document.createElement("div");
    moreSentinel.className = "landing-more";
    moreSentinel.setAttribute("aria-hidden", "true");
    toolsRoot.after(moreSentinel);
    moreObserver = new IntersectionObserver(
      (entries) => {
        for (let i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) fillCatalogViewport();
        }
      },
      { rootMargin: CATALOG_LOOKAHEAD + "px 0px" }
    );
    moreObserver.observe(moreSentinel);

    tocObserver = new IntersectionObserver(
      (entries) => {
        for (let i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) mountToc(TOC_BATCH);
        }
      },
      { root: tocNav, rootMargin: "80px 0px" }
    );

    resetMounted(categories);
    if (tocSentinel && tocObserver) tocObserver.observe(tocSentinel);

    const hash = decodeURIComponent((location.hash || "").replace(/^#/, ""));
    if (hash === "landingToolsSection") {
      scrollToCatalog();
      startCatalog();
    } else if (hash) scrollToSlug(hash);
    else if (visibleCats[0]) markCurrent(visibleCats[0].slug);
    syncPastHero();
    if (hash && window.scrollY > 24) setPageNavAway(true);
  }

  const warmed = new Set();

  function warmFromEvent(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const control = target.closest("[data-extend], [data-drop]");
    if (!control) return;
    const section = control.closest(".landing-cat");
    const cat = section && categories[Number(section.dataset.index)];
    if (!cat) return;
    const list = listFor(cat);
    const shown = shownCount(section, list.length);
    const next = list.slice(shown, shown + BATCH);
    for (let i = 0; i < next.length; i++) {
      const src = iconSources(next[i])[0];
      if (!src || warmed.has(src)) continue;
      warmed.add(src);
      const img = new Image();
      img.decoding = "async";
      img.src = src;
    }
  }

  toolsRoot.addEventListener("pointerover", warmFromEvent);
  toolsRoot.addEventListener("focusin", warmFromEvent);
  toolsRoot.addEventListener("touchstart", warmFromEvent, { passive: true });

  toolsRoot.addEventListener("click", (event) => {
    const extend = event.target.closest("[data-extend]");
    const button = extend ? null : event.target.closest("[data-drop]");
    if (!extend && !button) return;
    const section = (extend || button).closest(".landing-cat");
    if (!section) return;
    const cat = categories[Number(section.dataset.index)];
    if (!cat) return;
    const total = listFor(cat).length;
    const before = shownCount(section, total);
    const preview = Math.min(previewCount(), total);
    if (section.dataset.collapsing === "1" || section.dataset.resizing === "1") return;
    if (extend || before <= preview) {
      expandSection(section, cat);
      return;
    }
    delete section.dataset.revealFrom;
    collapseSection(section, cat);
  });

  tocNav.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    const slug = decodeURIComponent((link.getAttribute("href") || "").replace(/^#/, ""));
    if (!slug) return;
    event.preventDefault();
    history.replaceState(null, "", "#" + slug);
    scrollToSlug(slug);
    markCurrent(slug);
    if (!desktopQuery.matches) {
      setTocOpen(false);
      tocToggle.focus();
    }
  });

  tocToggle.addEventListener("click", () => {
    setTocOpen(tocToggle.getAttribute("aria-expanded") !== "true");
  });

  tocHead.addEventListener("click", () => {
    if (!desktopQuery.matches) {
      setTocOpen(false);
      tocToggle.focus();
      return;
    }
    setTocCollapsed(!document.body.classList.contains("landing-toc-collapsed"));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!document.body.classList.contains("landing-toc-open")) return;
    setTocOpen(false);
    tocToggle.focus();
  });

  if (typeof desktopQuery.addEventListener === "function") {
    desktopQuery.addEventListener("change", syncTocMode);
  } else if (typeof desktopQuery.addListener === "function") {
    desktopQuery.addListener(syncTocMode);
  }

  function renderNearby() {
    const sections = toolsRoot.querySelectorAll(".landing-cat");
    const limit = window.innerHeight + CATALOG_LOOKAHEAD;
    for (let i = 0; i < sections.length; i++) {
      const section = sections[i];
      if (section.hidden) continue;
      const rect = section.getBoundingClientRect();
      if (section.dataset.filled === "1") continue;
      if (rect.bottom >= -CATALOG_LOOKAHEAD && rect.top <= limit) renderSection(section);
    }
  }

  function setStatus(toolsShown) {
    if (!statusEl || !categories.length) return;
    if (!query || toolsShown) {
      statusEl.hidden = true;
      statusEl.textContent = "";
      return;
    }
    statusEl.hidden = false;
    statusEl.textContent = 'No tools match "' + query + '"';
  }

  function applySearch() {
    searched.clear();
    query = norm(searchInput ? searchInput.value : "").trim();
    const matches = [];
    let toolsShown = 0;
    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      const list = listFor(cat);
      const visible = list.length > 0;
      if (visible) {
        matches.push(cat);
        toolsShown += list.length;
      }
    }
    document.body.classList.toggle("landing-searching", Boolean(query));
    resetMounted(matches);
    setStatus(toolsShown);
    window.scrollTo(0, 0);
    if (query) startCatalog();
    if (matches[0]) markCurrent(matches[0].slug);
    navAnchorY = 0;
    setPageNavAway(false);
    syncPastHero();
  }

  async function load() {
    try {
      const [catRes, toolRes] = await Promise.all([
        fetch("/data/home-categories.json"),
        fetch("/data/home-graph-tools.json"),
      ]);
      if (!catRes.ok || !toolRes.ok) throw new Error("catalog");
      const cats = await catRes.json();
      const tools = await toolRes.json();
      for (let i = 0; i < tools.length; i++) {
        const tool = tools[i];
        const slug = tool.s;
        if (!slug) continue;
        let list = groups.get(slug);
        if (!list) {
          list = [];
          groups.set(slug, list);
        }
        list.push(tool);
      }
      groups.forEach((list) => {
        list.sort((a, b) => {
          const ar = typeof a.r === "number" ? a.r : 100000;
          const br = typeof b.r === "number" ? b.r : 100000;
          if (ar !== br) return ar - br;
          return String(a.n || "").localeCompare(String(b.n || ""));
        });
      });
      categories = cats.filter((cat) => groups.has(cat.slug));
      build();
      syncTocMode();
      syncHeaderHeight();
      if (searchInput && searchInput.value.trim()) applySearch();
    } catch (err) {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = "Could not load the tool list.";
      }
    }
  }

  function onBrowseClick(event) {
    event.preventDefault();
    scrollToCatalog(true);
    if (location.hash !== "#landingToolsSection") {
      history.replaceState(null, "", "#landingToolsSection");
    }
    syncPastHero();
  }

  if (browseBtn) browseBtn.addEventListener("click", onBrowseClick);

  const scrollHint = document.querySelector(".landing-scroll-hint");
  if (scrollHint) scrollHint.addEventListener("click", onBrowseClick);

  if (searchForm) {
    searchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      if (categories.length) applySearch();
    });
  }

  function syncSearchOpen() {
    if (!searchForm || !searchInput) return;
    const hasValue = Boolean(searchInput.value.trim());
    searchForm.classList.toggle("is-open", hasValue);
    if (searchClear) searchClear.hidden = !hasValue;
  }

  function clearSearch() {
    if (!searchInput) return;
    searchInput.value = "";
    syncSearchOpen();
    if (categories.length) applySearch();
    searchInput.focus();
  }

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      syncSearchOpen();
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        if (categories.length) applySearch();
      }, 120);
    });
    syncSearchOpen();
  }

  if (searchClear) {
    searchClear.addEventListener("mousedown", (event) => {
      event.preventDefault();
    });
    searchClear.addEventListener("click", clearSearch);
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !searchInput) return;
    if (document.body.classList.contains("landing-toc-open")) return;
    if (!searchInput.value) return;
    clearSearch();
  });

  if (pageNav) {
    pageNav.addEventListener("focusin", () => setPageNavAway(false));
  }

  if (pageMeta) {
    pageMeta.addEventListener("focusin", () => setPageNavAway(false));
  }

  function revealIntro(animate) {
    const title = document.getElementById("landingTitle");
    const root = document.documentElement;
    if (!title || !intro) {
      root.classList.remove("landing-intro-pending");
      return;
    }
    if (animate !== false && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.classList.remove("landing-intro-pending");
      return;
    }

    const browse = title.querySelector(".landing-browse");
    const words = [];
    const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      if (!browse || !browse.contains(node)) {
        const parts = node.textContent.split(/(\s+)/);
        for (let i = 0; i < parts.length; i++) {
          if (parts[i]) words.push(parts[i]);
        }
      }
      node = walker.nextNode();
    }

    title.textContent = "";
    const pieces = [];
    for (let i = 0; i < words.length; i++) {
      if (/^\s+$/.test(words[i])) {
        const space = document.createTextNode(" ");
        title.appendChild(space);
        pieces.push(space);
      } else {
        const span = document.createElement("span");
        span.className = "landing-intro-word";
        span.textContent = words[i];
        title.appendChild(span);
        pieces.push(span);
      }
    }
    if (browse) {
      const end = document.createElement("span");
      end.className = "landing-intro-end";
      const last = pieces[pieces.length - 1];
      if (last && last.classList && last.textContent === "place.") {
        title.removeChild(last);
        pieces.pop();
        end.appendChild(last);
      }
      end.appendChild(document.createTextNode(" "));
      end.appendChild(browse);
      title.appendChild(end);
      pieces.push(end);
    }

    const lines = [];
    let current = [];
    let lineTop = null;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (piece.nodeType === Node.TEXT_NODE) {
        if (current.length) current.push(piece);
        continue;
      }
      const top = Math.round(piece.getBoundingClientRect().top);
      if (lineTop === null) lineTop = top;
      if (Math.abs(top - lineTop) > 6 && current.length) {
        lines.push(current);
        current = [];
        lineTop = top;
      }
      current.push(piece);
    }
    if (current.length) lines.push(current);

    title.textContent = "";
    for (let i = 0; i < lines.length; i++) {
      const line = document.createElement("span");
      line.className = "landing-intro-line";
      line.style.setProperty("--line-index", String(i));
      for (let j = 0; j < lines[i].length; j++) {
        line.appendChild(lines[i][j]);
      }
      title.appendChild(line);
    }

    browseBtn = title.querySelector(".landing-browse");
    if (animate !== false) intro.classList.add("is-revealing");
    else intro.classList.remove("is-revealing");
    root.classList.remove("landing-intro-pending");
  }

  function startIntroReveal() {
    const ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    ready.then(() => revealIntro(true)).catch(() => revealIntro(true));
  }

  let introResizeTimer = 0;
  window.addEventListener("resize", () => {
    window.clearTimeout(introResizeTimer);
    introResizeTimer = window.setTimeout(() => {
      if (document.querySelector(".landing-intro-line")) revealIntro(false);
    }, 120);
  });

  window.addEventListener("resize", syncHeaderHeight);
  window.addEventListener("scroll", syncPastHero, { passive: true });
  window.addEventListener(
    "scroll",
    () => {
      if (!catalogStarted && catalogApproaching()) startCatalog();
      else if (catalogStarted) fillCatalogViewport();
    },
    { passive: true }
  );
  syncHeaderHeight();
  syncTocMode();
  startIntroReveal();
  load();
})();
