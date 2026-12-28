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
    return group.dataset.branch ? branchList(cat, group.dataset.branch) : rankedFor(cat);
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
      openFromHash();
    } catch (err) {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = "Could not load the list.";
      }
    }
  }

  load();
})();
