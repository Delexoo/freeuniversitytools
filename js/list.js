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

  function rankedFor(cat) {
    if (ranked.has(cat.slug)) return ranked.get(cat.slug);
    const list = groups.get(cat.slug) || [];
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

  function warmIcons(item, from, count) {
    if (!toolsReady || !item) return;
    const cat = categories[Number(item.dataset.index)];
    if (!cat) return;
    const list = rankedFor(cat).slice(from, from + count);
    for (let i = 0; i < list.length; i++) {
      const src = iconSources(list[i])[0];
      if (!src || warmed.has(src)) continue;
      warmed.add(src);
      const img = new Image();
      img.decoding = "async";
      img.src = src;
    }
  }

  function warmNext(item) {
    const shown = item.querySelectorAll(".list-tools > li:not(.list-tool-leave)").length;
    const run = () => warmIcons(item, shown, STEP);
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 1200 });
    else window.setTimeout(run, 300);
  }

  function warmFromEvent(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const head = target.closest(".list-cat-head");
    if (head) {
      const item = head.closest(".list-cat");
      if (item && !item.classList.contains("is-open")) warmIcons(item, 0, INITIAL);
      return;
    }
    const more = target.closest('.list-action[data-action="more"]');
    if (more) {
      const item = more.closest(".list-cat");
      const shown = item.querySelectorAll(".list-tools > li:not(.list-tool-leave)").length;
      warmIcons(item, shown, STEP);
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

  function showTools(item, count) {
    const cat = categories[Number(item.dataset.index)];
    if (!cat) return;
    const list = rankedFor(cat);
    const tools = item.querySelector(".list-tools");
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
      warmNext(item);
    } else {
      hideTools(tools, end);
    }
    syncActions(item, cat, end, list.length);
  }

  function syncActions(item, cat, shown, total) {
    const name = cat.name || cat.slug;
    const more = item.querySelector('[data-action="more"]');
    const less = item.querySelector('[data-action="less"]');
    more.hidden = shown >= total;
    less.hidden = shown <= INITIAL;
    more.setAttribute("aria-label", "See " + Math.min(STEP, total - shown) + " more in " + name);
    less.setAttribute("aria-label", "See fewer in " + name);
    item.querySelector(".list-actions").hidden = more.hidden && less.hidden;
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

  function setOpen(item, open) {
    const head = item.querySelector(".list-cat-head");
    const panel = item.querySelector(".list-panel");
    head.setAttribute("aria-expanded", open ? "true" : "false");
    item.classList.toggle("is-open", open);
    window.clearTimeout(Number(item.dataset.resetTimer || 0));
    if (open) {
      panel.removeAttribute("inert");
      panel.removeAttribute("aria-hidden");
      if (toolsReady && !item.querySelector(".list-tools").children.length) showTools(item, INITIAL);
      return;
    }
    panel.setAttribute("inert", "");
    panel.setAttribute("aria-hidden", "true");
    item.dataset.resetTimer = String(
      window.setTimeout(() => {
        if (item.classList.contains("is-open")) return;
        const tools = item.querySelector(".list-tools");
        finishLeave(tools);
        tools.innerHTML = "";
      }, reduceMotion() ? 0 : 420)
    );
  }

  function renderCategories() {
    const parts = new Array(categories.length);
    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      const id = "list-" + cat.slug;
      parts[i] =
        '<section class="list-cat" id="' +
        esc(cat.slug) +
        '" data-index="' +
        i +
        '">' +
        '<h2 class="list-cat-title">' +
        '<button type="button" class="list-cat-head" aria-expanded="false" aria-controls="' +
        esc(id) +
        '">' +
        '<span class="list-cat-name">' +
        esc(cat.name || cat.slug) +
        "</span>" +
        '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">' +
        '<path d="M3.2 5.8 8 10.6l4.8-4.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>' +
        "</svg>" +
        "</button>" +
        "</h2>" +
        '<div class="list-panel" id="' +
        esc(id) +
        '" inert aria-hidden="true">' +
        '<div class="list-panel-inner">' +
        '<ul class="list-tools"></ul>' +
        '<div class="list-actions" hidden>' +
        actionButton("more", "See more", "M8 3v10M3 8h10") +
        actionButton("less", "See less", "M3 8h10") +
        "</div>" +
        "</div>" +
        "</div>" +
        "</section>";
    }
    root.innerHTML = parts.join("");
  }

  root.addEventListener("click", (event) => {
    const action = event.target.closest(".list-action");
    if (action) {
      const item = action.closest(".list-cat");
      const cat = categories[Number(item.dataset.index)];
      if (!cat) return;
      const shown = item.querySelectorAll(".list-tools > li:not(.list-tool-leave)").length;
      const kind = action.dataset.action;
      if (kind === "more") showTools(item, shown + STEP);
      else if (kind === "less") showTools(item, fewer(shown));
      const next = item.querySelector('.list-action:not([hidden])');
      if (action.hidden && next) next.focus();
      return;
    }
    const head = event.target.closest(".list-cat-head");
    if (!head) return;
    const item = head.closest(".list-cat");
    setOpen(item, head.getAttribute("aria-expanded") !== "true");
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
    const item = document.getElementById(slug);
    if (!item || !item.classList.contains("list-cat")) return;
    setOpen(item, true);
    item.scrollIntoView({ block: "start" });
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
      groups.forEach((list) => {
        list.sort((a, b) => {
          const ar = typeof a.r === "number" ? a.r : 100000;
          const br = typeof b.r === "number" ? b.r : 100000;
          if (ar !== br) return ar - br;
          return String(a.n || "").localeCompare(String(b.n || ""));
        });
      });
      toolsReady = true;
      const sections = root.querySelectorAll(".list-cat");
      for (let i = 0; i < sections.length; i++) {
        const cat = categories[Number(sections[i].dataset.index)];
        if (!cat || !groups.has(cat.slug)) sections[i].hidden = true;
      }
      const open = root.querySelectorAll(".list-cat.is-open");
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
