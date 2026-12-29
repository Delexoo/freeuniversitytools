(function () {
  "use strict";

  const root = document.getElementById("listCats");
  const statusEl = document.getElementById("listStatus");
  if (!root) return;

  const INITIAL = 5;
  const STEP = 15;
  const LEAVE_MS = 320;
  const LEAVE_STAGGER = 30;
  const FEATURED = 3;
  const groups = new Map();
  const ranked = new Map();
  let categories = [];
  let toolsReady = false;
  const SEARCH_OPEN = 8;
  const found = new Map();
  let query = "";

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
        if (owner) sources.push("https://avatars.githubusercontent.com/" + encodeURIComponent(owner) + "?s=64");
      } catch (_) {
        /* ignore bad urls */
      }
    }
    const host = String((tool && tool.d) || "").replace(/^www\./i, "");
    if (host) {
      sources.push("https://www.google.com/s2/favicons?domain=" + encodeURIComponent(host) + "&sz=64");
      sources.push("https://icons.duckduckgo.com/ip3/" + encodeURIComponent(host) + ".ico");
    }
    return sources;
  }

  // After Add Watermark: the tools the directory calls out, then the other
  // TinyWow PDF pages, then the 10015.io PDF tools. Everything else keeps
  // the alphabetical order from the sort above.
  const PDF_AFTER_WATERMARK = [
    "tinywow.com/pdf/compress",
    "tinywow.com/pdf/create",
    "tinywow.com/pdf/crop",
    "tinywow.com/pdf/from-azw3",
    "tinywow.com/pdf/annotate",
  ];

  function pdfKey(tool) {
    return String((tool && (tool.id || tool.u)) || "")
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/$/, "");
  }

  function orderPdf(list) {
    const at = list.findIndex((tool) => pdfKey(tool) === "tinywow.com/pdf/watermark");
    if (at < 0) return;
    const pinned = [];
    for (let i = 0; i < PDF_AFTER_WATERMARK.length; i++) {
      const hit = list.find((tool) => pdfKey(tool) === PDF_AFTER_WATERMARK[i]);
      if (hit) pinned.push(hit);
    }
    const tiny = [];
    const io15 = [];
    const rest = [];
    for (let i = 0; i < list.length; i++) {
      if (i <= at) continue;
      const tool = list[i];
      if (pinned.indexOf(tool) >= 0) continue;
      const key = pdfKey(tool);
      if (key.indexOf("tinywow.com/pdf/") === 0 || key.indexOf("tinywow.com/converter/") === 0) tiny.push(tool);
      else if (key.indexOf("10015.io/tools/") === 0) io15.push(tool);
      else rest.push(tool);
    }
    list.splice(at + 1, list.length, ...pinned, ...tiny, ...io15, ...rest);
  }

  function rankedFor(cat) {
    if (ranked.has(cat.slug)) return ranked.get(cat.slug);
    const list = (groups.get(cat.slug) || []).filter((tool) => !tool.b);
    const top = [];
    const tips = Array.isArray(cat.top3) ? cat.top3 : [];
    for (let i = 0; i < tips.length && top.length < FEATURED; i++) {
      const tip = tips[i];
      if (!tip || !tip.n) continue;
      for (let j = 0; j < list.length; j++) {
        if (sameTool(list[j], tip)) {
          top.push(list[j]);
          break;
        }
      }
    }
    const rest = list.filter((tool) => !top.some((pick) => sameTool(tool, pick)));
    const ordered = top.concat(rest);
    ranked.set(cat.slug, ordered);
    return ordered;
  }

  function branchList(cat, branch) {
    const key = cat.slug + "/" + branch;
    if (ranked.has(key)) return ranked.get(key);
    const list = (groups.get(cat.slug) || []).filter((tool) => tool.b === branch);
    ranked.set(key, list);
    return list;
  }

  function catOf(group) {
    const item = group.closest(".list-cat");
    return item ? categories[Number(item.dataset.index)] : null;
  }

  function listOf(group) {
    const cat = catOf(group);
    if (!cat) return [];
    const branch = group.dataset.branch;
    if (query) return found.get(branch ? cat.slug + "/" + branch : cat.slug) || [];
    return branch ? branchList(cat, branch) : rankedFor(cat);
  }

  function groupName(group) {
    const cat = catOf(group);
    if (!cat) return "";
    if (!group.dataset.branch) return cat.name || cat.slug;
    const branch = (cat.branches || []).find((b) => b.slug === group.dataset.branch);
    return branch ? branch.name : group.dataset.branch;
  }

  function own(group, selector) {
    return group.querySelector(":scope > .list-panel > .list-panel-inner > " + selector);
  }

  function shownCount(group) {
    return own(group, ".list-tools").querySelectorAll(":scope > li:not(.list-tool-leave)").length;
  }

  function toolMarkup(tool) {
    const letter = esc(String(tool.n || "?").trim().charAt(0) || "?");
    const sources = iconSources(tool);
    const icon = sources.length
      ? '<img class="list-tool-icon" src="' +
        esc(sources[0]) +
        '" alt="" width="24" height="24" decoding="async" data-letter="' +
        letter +
        '"' +
        (sources.length > 1 ? ' data-fallbacks="' + esc(sources.slice(1).join(" ")) + '"' : "") +
        ">"
      : '<span class="list-tool-icon list-tool-letter">' + letter + "</span>";
    const host = String(tool.d || "").replace(/^www\./i, "");
    return (
      '<li><a class="list-tool" href="' +
      esc(tool.u) +
      '" target="_blank" rel="noopener noreferrer">' +
      icon +
      '<span class="list-tool-name">' +
      esc(tool.n || host || "Untitled") +
      "</span></a></li>"
    );
  }

  const warmed = new Set();

  function warmIcons(group, from, count) {
    if (!toolsReady || !group) return;
    const list = listOf(group).slice(from, from + count);
    for (let i = 0; i < list.length; i++) {
      const src = iconSources(list[i])[0];
      if (!src || warmed.has(src)) continue;
      warmed.add(src);
      const img = new Image();
      img.decoding = "async";
      img.src = src;
    }
  }

  function warmNext(group) {
    const shown = shownCount(group);
    const run = () => warmIcons(group, shown, STEP);
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 1200 });
    else window.setTimeout(run, 300);
  }

  function warmFromEvent(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const head = target.closest(".list-cat-head, .list-branch-head");
    if (head) {
      const group = head.closest(".list-group");
      if (group && !group.classList.contains("is-open")) warmIcons(group, 0, INITIAL);
      return;
    }
    const more = target.closest('.list-action[data-action="more"]');
    if (more) {
      const group = more.closest(".list-group");
      warmIcons(group, shownCount(group), STEP);
    }
  }

  root.addEventListener("pointerover", warmFromEvent);
  root.addEventListener("focusin", warmFromEvent);
  root.addEventListener("touchstart", warmFromEvent, { passive: true });

  function showIconLetter(img) {
    const letter = document.createElement("span");
    letter.className = "list-tool-icon list-tool-letter";
    letter.textContent = img.dataset.letter || "?";
    img.replaceWith(letter);
  }

  function advanceIcon(img) {
    const failed = img.getAttribute("src") || "";
    if (img.dataset.iconFailed === failed) return;
    img.dataset.iconFailed = failed;
    const rest = String(img.getAttribute("data-fallbacks") || "")
      .split(" ")
      .filter(Boolean);
    const next = rest.shift();
    if (!next) {
      showIconLetter(img);
      return;
    }
    img.setAttribute("data-fallbacks", rest.join(" "));
    img.src = next;
  }

  function bindIcons(images) {
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      img.addEventListener("error", () => advanceIcon(img));
      img.addEventListener("load", () => {
        const src = img.currentSrc || img.src || "";
        if (src.indexOf("/doc/tool-icons/") !== -1) return;
        if (img.naturalWidth >= 16 && img.naturalHeight >= 16) return;
        advanceIcon(img);
      });
      if (img.complete && !img.naturalWidth) advanceIcon(img);
    }
  }

  function reduceMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function finishLeave(tools) {
    window.clearTimeout(Number(tools.dataset.leaveTimer || 0));
    delete tools.dataset.leaveTimer;
    const leaving = tools.querySelectorAll(".list-tool-leave");
    for (let i = 0; i < leaving.length; i++) leaving[i].remove();
    tools.style.height = "";
    tools.style.overflow = "";
    tools.style.transition = "";
  }

  function hideTools(tools, end) {
    const leaving = Array.from(tools.children).slice(end);
    if (!leaving.length) return;
    if (reduceMotion()) {
      for (let i = 0; i < leaving.length; i++) leaving[i].remove();
      return;
    }
    const top = tools.getBoundingClientRect().top;
    const startHeight = tools.offsetHeight;
    const endHeight = Math.max(0, leaving[0].getBoundingClientRect().top - top);
    const last = leaving.length - 1;
    for (let i = 0; i <= last; i++) {
      leaving[i].classList.add("list-tool-leave");
      leaving[i].style.animationDelay = (last - i) * LEAVE_STAGGER + "ms";
    }
    const duration = last * LEAVE_STAGGER + LEAVE_MS;
    tools.style.height = startHeight + "px";
    tools.style.overflow = "hidden";
    void tools.offsetHeight;
    tools.style.transition = "height " + duration + "ms cubic-bezier(0.4, 0, 0.2, 1)";
    tools.style.height = endHeight + "px";
    tools.dataset.leaveTimer = String(window.setTimeout(() => finishLeave(tools), duration + 20));
  }

  function showTools(group, count) {
    if (!catOf(group)) return;
    const list = listOf(group);
    const tools = own(group, ".list-tools");
    finishLeave(tools);
    const from = tools.children.length;
    const end = Math.max(0, Math.min(list.length, count));
    if (end > from) {
      const holder = document.createElement("ul");
      holder.innerHTML = list.slice(from, end).map(toolMarkup).join("");
      const images = holder.querySelectorAll("img.list-tool-icon");
      const added = Array.from(holder.children);
      const frag = document.createDocumentFragment();
      for (let i = 0; i < added.length; i++) {
        if (from > 0 && i < STEP && !reduceMotion()) {
          added[i].classList.add("list-tool-enter");
          added[i].style.animationDelay = i * 45 + "ms";
        }
        frag.appendChild(added[i]);
      }
      tools.appendChild(frag);
      bindIcons(images);
      warmNext(group);
    } else {
      hideTools(tools, end);
    }
    syncActions(group, end, list.length);
  }

  function syncActions(group, shown, total) {
    const name = groupName(group);
    const actions = own(group, ".list-actions");
    const more = actions.querySelector('[data-action="more"]');
    const less = actions.querySelector('[data-action="less"]');
    more.hidden = shown >= total;
    less.hidden = shown <= INITIAL;
    more.setAttribute("aria-label", "See " + Math.min(STEP, total - shown) + " more in " + name);
    less.setAttribute("aria-label", "See fewer in " + name);
    actions.hidden = more.hidden && less.hidden;
  }

  function fewer(shown) {
    if (shown <= INITIAL) return INITIAL;
    return INITIAL + Math.floor((shown - INITIAL - 1) / STEP) * STEP;
  }

  function actionButton(action, label, path) {
    return (
      '<button type="button" class="list-action" data-action="' +
      action +
      '" hidden>' +
      '<span class="list-action-icon" aria-hidden="true">' +
      '<svg viewBox="0 0 16 16" width="11" height="11">' +
      '<path d="' +
      path +
      '" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
      "</svg>" +
      "</span>" +
      "<span>" +
      label +
      "</span>" +
      "</button>"
    );
  }

  function setOpen(group, open) {
    const head = group.querySelector(":scope > .list-group-title > button");
    const panel = group.querySelector(":scope > .list-panel");
    head.setAttribute("aria-expanded", open ? "true" : "false");
    group.classList.toggle("is-open", open);
    window.clearTimeout(Number(group.dataset.resetTimer || 0));
    if (open) {
      panel.removeAttribute("inert");
      panel.removeAttribute("aria-hidden");
      if (toolsReady && !own(group, ".list-tools").children.length) showTools(group, INITIAL);
      return;
    }
    panel.setAttribute("inert", "");
    panel.setAttribute("aria-hidden", "true");
    group.dataset.resetTimer = String(
      window.setTimeout(() => {
        if (group.classList.contains("is-open")) return;
        const tools = own(group, ".list-tools");
        finishLeave(tools);
        tools.innerHTML = "";
        const branches = group.querySelectorAll(".list-branch.is-open");
        for (let i = 0; i < branches.length; i++) setOpen(branches[i], false);
      }, reduceMotion() ? 0 : 420)
    );
  }

  const CHEVRON =
    '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">' +
    '<path d="M3.2 5.8 8 10.6l4.8-4.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>' +
    "</svg>";

  function panelMarkup(id, extra) {
    return (
      '<div class="list-panel" id="' +
      esc(id) +
      '" inert aria-hidden="true">' +
      '<div class="list-panel-inner">' +
      '<ul class="list-tools"></ul>' +
      '<div class="list-actions" hidden>' +
      actionButton("more", "See more", "M8 3v10M3 8h10") +
      actionButton("less", "See less", "M3 8h10") +
      "</div>" +
      (extra || "") +
      "</div>" +
      "</div>"
    );
  }

  function branchMarkup(cat, branch) {
    const key = cat.slug + "/" + branch.slug;
    return (
      '<section class="list-branch list-group" id="' +
      esc(key) +
      '" data-branch="' +
      esc(branch.slug) +
      '">' +
      '<h3 class="list-branch-title list-group-title">' +
      '<button type="button" class="list-branch-head" aria-expanded="false" aria-controls="' +
      esc("list-" + key) +
      '">' +
      '<span class="list-branch-name">' +
      esc(branch.name) +
      "</span>" +
      '<span class="list-branch-count">' +
      esc(branch.count) +
      "</span>" +
      CHEVRON +
      "</button>" +
      "</h3>" +
      panelMarkup("list-" + key) +
      "</section>"
    );
  }

  function renderCategories() {
    const parts = new Array(categories.length);
    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      const branches = Array.isArray(cat.branches) ? cat.branches : [];
      const nested = branches.length
        ? '<div class="list-branches">' + branches.map((b) => branchMarkup(cat, b)).join("") + "</div>"
        : "";
      parts[i] =
        '<section class="list-cat list-group" id="' +
        esc(cat.slug) +
        '" data-index="' +
        i +
        '">' +
        '<h2 class="list-cat-title list-group-title">' +
        '<button type="button" class="list-cat-head" aria-expanded="false" aria-controls="' +
        esc("list-" + cat.slug) +
        '">' +
        '<span class="list-cat-name">' +
        esc(cat.name || cat.slug) +
        "</span>" +
        CHEVRON +
        "</button>" +
        "</h2>" +
        panelMarkup("list-" + cat.slug, nested) +
        "</section>";
    }
    root.innerHTML = parts.join("");
  }

  root.addEventListener("click", (event) => {
    const action = event.target.closest(".list-action");
    if (action) {
      const group = action.closest(".list-group");
      if (!catOf(group)) return;
      const shown = shownCount(group);
      const kind = action.dataset.action;
      if (kind === "more") showTools(group, shown + STEP);
      else if (kind === "less") showTools(group, fewer(shown));
      const next = own(group, ".list-actions").querySelector(".list-action:not([hidden])");
      if (action.hidden && next) next.focus();
      return;
    }
    const head = event.target.closest(".list-cat-head, .list-branch-head");
    if (!head) return;
    setOpen(head.closest(".list-group"), head.getAttribute("aria-expanded") !== "true");
  });

  const header = document.getElementById("header");
  let navAnchorY = window.scrollY;

  function setNavAway(away) {
    document.body.classList.toggle("list-nav-away", away);
    if (header) header.setAttribute("aria-hidden", away ? "true" : "false");
  }

  function syncNav() {
    const y = window.scrollY;
    const menuOpen =
      document.body.classList.contains("page-menu-open") ||
      document.body.classList.contains("page-menu-closing");
    const navFocused = header && header.contains(document.activeElement);
    if (y < 24 || menuOpen || navFocused) {
      setNavAway(false);
      navAnchorY = y;
      return;
    }
    if (y - navAnchorY > 8) {
      setNavAway(true);
      navAnchorY = y;
    } else if (navAnchorY - y > 8) {
      setNavAway(false);
      navAnchorY = y;
    }
  }

  window.addEventListener("scroll", syncNav, { passive: true });
  if (header) header.addEventListener("focusin", () => setNavAway(false));

  function openFromHash() {
    const slug = decodeURIComponent((location.hash || "").replace(/^#/, ""));
    if (!slug) return;
    const group = document.getElementById(slug);
    if (!group || !group.classList.contains("list-group")) return;
    const item = group.closest(".list-cat");
    setOpen(group, true);
    group.scrollIntoView({ block: "start" });
    if (item !== group) {
      setOpen(item, true);
      window.setTimeout(() => group.scrollIntoView({ block: "start" }), reduceMotion() ? 0 : 460);
    }
  }

  const searchForm = document.getElementById("listSearchForm");
  const searchInput = document.getElementById("listSearch");
  const searchClear = document.getElementById("listSearchClear");
  const toolKeys = new WeakMap();
  let searchTimer = 0;
  let openedBefore = [];

  function norm(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function slugWords(slug) {
    return norm(String(slug || "").replace(/-/g, " "));
  }

  function wordsOf(text) {
    return text ? text.split(" ") : [];
  }

  function stem(word) {
    if (word.length < 4) return word;
    if (word.length > 4 && word.slice(-3) === "ies") return word.slice(0, -3) + "y";
    if (word.length > 5 && word.slice(-3) === "ing") return undouble(word.slice(0, -3));
    if (word.length > 4 && word.slice(-2) === "ed") return undouble(word.slice(0, -2));
    if (word.length > 4 && word.slice(-2) === "es" && word.slice(-3) !== "ses") return word.slice(0, -2);
    if (word.length > 3 && word.slice(-1) === "s" && word.slice(-2) !== "ss") return word.slice(0, -1);
    return word;
  }

  function undouble(word) {
    const last = word.charAt(word.length - 1);
    if (word.length >= 4 && last === word.charAt(word.length - 2) && "aeiou".indexOf(last) === -1) {
      return word.slice(0, -1);
    }
    return word;
  }

  function editDistance(a, b, limit) {
    const al = a.length;
    const bl = b.length;
    if (Math.abs(al - bl) > limit) return limit + 1;
    let prev = new Array(bl + 1);
    for (let j = 0; j <= bl; j++) prev[j] = j;
    for (let i = 1; i <= al; i++) {
      const cur = new Array(bl + 1);
      cur[0] = i;
      let rowMin = cur[0];
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= bl; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        let v = prev[j] + 1;
        const del = cur[j - 1] + 1;
        if (del < v) v = del;
        const sub = prev[j - 1] + cost;
        if (sub < v) v = sub;
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > limit) return limit + 1;
      prev = cur;
    }
    return prev[bl];
  }

  function keysOf(tool) {
    let keys = toolKeys.get(tool);
    if (!keys) {
      const n = norm(tool.n);
      const d = norm(tool.d);
      keys = { n: n, d: d, words: wordsOf(n + " " + d) };
      toolKeys.set(tool, keys);
    }
    return keys;
  }

  // 0 exact word, 1 shared stem or prefix, 2 close spelling, -1 no match.
  // "rounded" reaches "round" because the shorter word is the start of the longer one.
  function wordScore(term, word) {
    if (!term || !word) return -1;
    if (term === word) return 0;
    const ts = stem(term);
    const ws = stem(word);
    if (ts === ws) return 1;
    const short = ts.length <= ws.length ? ts : ws;
    const long = ts.length <= ws.length ? ws : ts;
    if (short.length >= 4 && long.indexOf(short) === 0) return 1;
    const len = Math.max(term.length, word.length);
    if (len < 4 || term.charAt(0) !== word.charAt(0)) return -1;
    const limit = len >= 8 ? 2 : 1;
    if (editDistance(term, word, limit) <= limit) return 2;
    if (ts !== term || ws !== word) {
      const stemLen = Math.max(ts.length, ws.length);
      if (stemLen >= 4 && ts.charAt(0) === ws.charAt(0)) {
        const stemLimit = stemLen >= 8 ? 2 : 1;
        if (editDistance(ts, ws, stemLimit) <= stemLimit) return 2;
      }
    }
    return -1;
  }

  function bestWordScore(term, words) {
    let best = -1;
    for (let i = 0; i < words.length; i++) {
      const score = wordScore(term, words[i]);
      if (score === 0) return 0;
      if (score > best) best = score;
    }
    return best;
  }

  function textHasTerm(text, words, term) {
    if (text.indexOf(term) !== -1) return true;
    return bestWordScore(term, words) !== -1;
  }

  function hasAll(text, terms) {
    const words = wordsOf(text);
    for (let i = 0; i < terms.length; i++) {
      if (!textHasTerm(text, words, terms[i])) return false;
    }
    return true;
  }

  function toolMatches(tool, terms, context) {
    const keys = keysOf(tool);
    const contextWords = wordsOf(context);
    let direct = false;
    for (let i = 0; i < terms.length; i++) {
      const term = terms[i];
      if (
        keys.n.indexOf(term) !== -1 ||
        keys.d.indexOf(term) !== -1 ||
        bestWordScore(term, keys.words) !== -1
      ) {
        direct = true;
      } else if (!textHasTerm(context, contextWords, term)) {
        return false;
      }
    }
    return direct;
  }

  function matchRank(tool) {
    const keys = keysOf(tool);
    if (keys.n === query || keys.d === query) return 0;
    if (keys.n.indexOf(query) === 0) return 1;
    if (keys.n.indexOf(query) !== -1) return 2;
    const terms = query.split(" ");
    let worst = 0;
    let similar = terms.length > 0;
    for (let i = 0; i < terms.length; i++) {
      const score = bestWordScore(terms[i], keys.words);
      if (score < 0) {
        similar = false;
        break;
      }
      if (score > worst) worst = score;
    }
    if (similar && worst === 0 && terms.length === 1) return 1;
    if (similar && worst <= 1) return 3;
    if (keys.d.indexOf(query) !== -1) return 4;
    if (similar && worst === 2) return 4;
    return 5;
  }

  function filterGroup(list, terms, context, whole) {
    if (whole) {
      let best = 3;
      for (let i = 0; i < list.length && best > 0; i++) {
        const rank = matchRank(list[i]);
        if (rank < best) best = rank;
      }
      return { list: list, best: best };
    }
    const matched = [];
    let best = 5;
    for (let i = 0; i < list.length; i++) {
      if (toolMatches(list[i], terms, context)) matched.push(list[i]);
    }
    matched.sort((a, b) => matchRank(a) - matchRank(b));
    if (matched.length) best = matchRank(matched[0]);
    return { list: matched, best: best };
  }

  function resetGroup(group) {
    window.clearTimeout(Number(group.dataset.resetTimer || 0));
    delete group.dataset.resetTimer;
    group.querySelector(":scope > .list-group-title > button").setAttribute("aria-expanded", "false");
    group.classList.remove("is-open");
    const panel = group.querySelector(":scope > .list-panel");
    panel.setAttribute("inert", "");
    panel.setAttribute("aria-hidden", "true");
    const tools = own(group, ".list-tools");
    finishLeave(tools);
    if (tools.firstChild) tools.innerHTML = "";
    own(group, ".list-actions").hidden = true;
  }

  function placeInOrder(parent, items) {
    const frag = document.createDocumentFragment();
    let moved = false;
    for (let i = 0; i < items.length; i++) {
      if (parent.children[i] !== items[i]) {
        moved = true;
        break;
      }
    }
    if (!moved) return;
    for (let i = 0; i < items.length; i++) frag.appendChild(items[i]);
    parent.appendChild(frag);
  }

  function nameScore(name) {
    const words = wordsOf(name);
    const terms = query.split(" ");
    let worst = 0;
    for (let i = 0; i < terms.length; i++) {
      let score = bestWordScore(terms[i], words);
      if (score < 0 && name.indexOf(terms[i]) !== -1) score = 0;
      if (score < 0) return -1;
      if (score > worst) worst = score;
    }
    return terms.length ? worst : -1;
  }

  function groupRank(name, best) {
    if (name === query || best === 0) return 0;
    const named = nameScore(name);
    if (named === 0 || name.indexOf(query) === 0 || best === 1) return 1;
    if (named === 1) return 2;
    if (best <= 2) return 3;
    if (named === 2) return 4;
    return 5 + Math.max(0, best);
  }

  function searchCategory(section, cat, terms) {
    const name = norm(cat.name || cat.slug);
    const context = name + " " + slugWords(cat.slug);
    const whole = hasAll(context, terms);
    const direct = filterGroup(rankedFor(cat), terms, context, whole);
    found.set(cat.slug, direct.list);
    let total = direct.list.length;
    let best = direct.list.length ? direct.best : 5;
    const holder = own(section, ".list-branches");
    const hits = [];
    const rest = [];
    const branches = Array.isArray(cat.branches) ? cat.branches : [];
    for (let i = 0; i < branches.length; i++) {
      const branch = branches[i];
      const key = cat.slug + "/" + branch.slug;
      const el = document.getElementById(key);
      if (!el) continue;
      const branchName = norm(branch.name);
      const branchContext = context + " " + branchName + " " + slugWords(branch.slug);
      const branchWhole = whole || hasAll(branchContext, terms);
      const result = filterGroup(branchList(cat, branch.slug), terms, branchContext, branchWhole);
      found.set(key, result.list);
      el.hidden = !result.list.length;
      if (!result.list.length) {
        rest.push(el);
        continue;
      }
      el.querySelector(".list-branch-count").textContent = String(result.list.length);
      total += result.list.length;
      if (result.best < best) best = result.best;
      hits.push({ el: el, rank: whole ? 0 : groupRank(branchName, result.best), index: i });
    }
    hits.sort((a, b) => a.rank - b.rank || a.index - b.index);
    const shown = hits.map((hit) => hit.el);
    if (holder) placeInOrder(holder, shown.concat(rest));
    return {
      el: section,
      total: total,
      whole: whole,
      direct: direct.list.length,
      branches: hits,
      rank: groupRank(name, best),
      index: Number(section.dataset.index),
    };
  }

  function restoreCategory(section, cat) {
    const holder = own(section, ".list-branches");
    if (!holder) return;
    const branches = Array.isArray(cat.branches) ? cat.branches : [];
    const ordered = [];
    for (let i = 0; i < branches.length; i++) {
      const el = document.getElementById(cat.slug + "/" + branches[i].slug);
      if (!el) continue;
      el.hidden = false;
      el.querySelector(".list-branch-count").textContent = String(branches[i].count);
      ordered.push(el);
    }
    placeInOrder(holder, ordered);
  }

  function applySearch() {
    if (!toolsReady || !searchInput) return;
    const raw = searchInput.value.trim();
    const next = norm(raw);
    if (next === query) return;
    const all = Array.from(root.querySelectorAll(".list-group"));
    if (!query) {
      openedBefore = Array.from(
        root.querySelectorAll(".list-cat.is-open, .list-cat.is-open .list-branch.is-open")
      );
    }
    query = next;
    found.clear();
    root.classList.add("is-instant");
    for (let i = 0; i < all.length; i++) resetGroup(all[i]);

    const sections = Array.from(root.children).sort(
      (a, b) => Number(a.dataset.index) - Number(b.dataset.index)
    );

    if (!query) {
      for (let i = 0; i < sections.length; i++) {
        const cat = categories[Number(sections[i].dataset.index)];
        sections[i].hidden = !groups.has(cat.slug);
        restoreCategory(sections[i], cat);
      }
      placeInOrder(root, sections);
      for (let i = 0; i < openedBefore.length; i++) setOpen(openedBefore[i], true);
      openedBefore = [];
      if (statusEl) {
        statusEl.hidden = true;
        statusEl.classList.remove("list-status--empty");
      }
    } else {
      const terms = query.split(" ");
      const hits = [];
      const rest = [];
      for (let i = 0; i < sections.length; i++) {
        const section = sections[i];
        const cat = categories[Number(section.dataset.index)];
        const hit = groups.has(cat.slug) ? searchCategory(section, cat, terms) : null;
        section.hidden = !hit || !hit.total;
        if (section.hidden) rest.push(section);
        else hits.push(hit);
      }
      hits.sort((a, b) => a.rank - b.rank || a.index - b.index);
      placeInOrder(root, hits.map((hit) => hit.el).concat(rest));

      let budget = SEARCH_OPEN;
      for (let i = 0; i < hits.length && budget > 0; i++) {
        const hit = hits[i];
        setOpen(hit.el, true);
        budget--;
        if (hit.whole && hit.direct) continue;
        const limit = hit.direct || hit.whole ? 1 : 2;
        for (let j = 0; j < hit.branches.length && j < limit && budget > 0; j++) {
          setOpen(hit.branches[j].el, true);
          budget--;
        }
      }

      if (statusEl) {
        statusEl.hidden = hits.length > 0;
        statusEl.classList.toggle("list-status--empty", !hits.length);
        statusEl.textContent = hits.length ? "" : 'No tools match "' + raw + '"';
      }
    }

    void root.offsetHeight;
    window.requestAnimationFrame(() => root.classList.remove("is-instant"));
  }

  function syncSearch() {
    if (searchClear) searchClear.hidden = !searchInput.value;
  }

  function clearSearch() {
    window.clearTimeout(searchTimer);
    searchInput.value = "";
    syncSearch();
    applySearch();
    searchInput.focus();
  }

  if (searchForm && searchInput) {
    searchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      window.clearTimeout(searchTimer);
      applySearch();
      if (window.matchMedia("(hover: none) and (pointer: coarse)").matches) searchInput.blur();
    });
    searchInput.addEventListener("input", () => {
      syncSearch();
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(applySearch, 100);
    });
    searchForm.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !searchInput.value) return;
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
    });
    if (searchClear) {
      searchClear.addEventListener("mousedown", (event) => event.preventDefault());
      searchClear.addEventListener("click", clearSearch);
    }
    syncSearch();
  }

  async function load() {
    try {
      const catRes = await fetch("/data/home-categories.json");
      if (!catRes.ok) throw new Error("categories");
      const cats = await catRes.json();
      categories = cats.filter((cat) => cat && cat.slug && Number(cat.count) > 0);
      renderCategories();
      if (statusEl) statusEl.hidden = true;

      const toolRes = await fetch("/data/home-graph-tools.json");
      if (!toolRes.ok) throw new Error("tools");
      const tools = await toolRes.json();
      for (let i = 0; i < tools.length; i++) {
        const tool = tools[i];
        if (!tool.s) continue;
        let list = groups.get(tool.s);
        if (!list) {
          list = [];
          groups.set(tool.s, list);
        }
        list.push(tool);
      }
      groups.forEach((list, slug) => {
        list.sort((a, b) => {
          const ar = typeof a.r === "number" ? a.r : 100000;
          const br = typeof b.r === "number" ? b.r : 100000;
          if (ar !== br) return ar - br;
          return String(a.n || "").localeCompare(String(b.n || ""));
        });
        if (slug === "pdf") orderPdf(list);
      });
      toolsReady = true;
      const sections = root.querySelectorAll(".list-cat");
      for (let i = 0; i < sections.length; i++) {
        const cat = categories[Number(sections[i].dataset.index)];
        if (!cat || !groups.has(cat.slug)) sections[i].hidden = true;
      }
      const open = root.querySelectorAll(".list-group.is-open");
      for (let i = 0; i < open.length; i++) showTools(open[i], INITIAL);
      if (searchInput && searchInput.value.trim()) applySearch();
      else openFromHash();
    } catch (err) {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = "Could not load the list.";
      }
    }
  }

  load();
})();
