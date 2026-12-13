(function () {
  "use strict";

  const SETTINGS_KEY = "fut-graph-settings";
  const root = document.getElementById("toolsCats");
  const filterInput = document.getElementById("toolsFilter");
  const statusEl = document.getElementById("toolsStatus");
  const filtersRoot = document.getElementById("toolsFilters");
  const filtersBtn = document.getElementById("toolsFiltersBtn");
  const filtersCountEl = document.getElementById("toolsFiltersCount");
  const kindFilterInputs = Array.from(
    document.querySelectorAll("#toolsFiltersPanel input[data-kind]")
  );
  const priceFilterInputs = Array.from(
    document.querySelectorAll("#toolsFiltersPanel input[data-price]")
  );
  if (!root) return;

  const groups = new Map();
  let categories = [];
  let query = "";
  let toolTotal = 0;
  let toolDescriptions = new Map();
  let activeKinds = new Set();
  let activePrices = new Set();

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function norm(value) {
    return String(value || "").toLowerCase();
  }

  function toolKind(tool) {
    return String((tool && tool.t) || "website");
  }

  function toolPrice(tool) {
    const raw = String((tool && tool.p) || "").toLowerCase();
    if (raw === "freemium") return "free-tier";
    if (
      raw === "free" ||
      raw === "free-tier" ||
      raw === "limited" ||
      raw === "paid"
    ) {
      return raw;
    }
    return "";
  }

  function toolAllowed(tool) {
    if (activeKinds.size && !activeKinds.has(toolKind(tool))) return false;
    const price = toolPrice(tool);
    // Match graph: paid toggle on = paid only; off = exclude paid.
    if (activePrices.size) {
      if (!activePrices.has(price)) return false;
    } else if (price === "paid") {
      return false;
    }
    return true;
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

  function toolMatches(tool, q, cat) {
    if (norm(tool.n).includes(q) || norm(tool.d).includes(q)) return true;
    if (norm(tool.c).includes(q)) return true;
    if (norm(toolDescriptionForSearch(tool)).includes(q)) return true;
    if (cat) {
      const slug = norm(String(cat.slug || "").replace(/-/g, " "));
      if (slug.includes(q)) return true;
    }
    return false;
  }

  function nameMatches(cat) {
    return norm(cat.name).includes(query) || norm(cat.slug).includes(query);
  }

  function filterKey() {
    return (
      query +
      "|" +
      Array.from(activeKinds).sort().join(",") +
      "|" +
      Array.from(activePrices).sort().join(",")
    );
  }

  function viewFor(cat) {
    const list = (groups.get(cat.slug) || []).filter(toolAllowed);
    if (!query || nameMatches(cat)) return { visible: list.length > 0, list };
    const matched = [];
    for (let i = 0; i < list.length; i++) {
      if (toolMatches(list[i], query, cat)) matched.push(list[i]);
    }
    return { visible: matched.length > 0, list: matched };
  }

  function isOpen(catEl) {
    return catEl.classList.contains("is-open");
  }

  function sameTool(a, b) {
    if (a.u && b.u && a.u === b.u) return true;
    return norm(a.n) && norm(a.n) === norm(b.n);
  }

  function bestFor(cat, list) {
    // Resolve top3 against the already-filtered list so kind/price stay accurate.
    const ranked = [];
    const top3 = Array.isArray(cat.top3) ? cat.top3 : [];
    for (let i = 0; i < top3.length && ranked.length < 3; i++) {
      const tip = top3[i];
      if (!tip || !tip.n) continue;
      for (let j = 0; j < list.length; j++) {
        if (sameTool(list[j], tip)) {
          ranked.push(list[j]);
          break;
        }
      }
    }
    const source = ranked.length ? ranked : list.slice(0, 3);
    if (!query || nameMatches(cat)) return source;
    const matched = [];
    for (let i = 0; i < source.length; i++) {
      if (toolMatches(source[i], query, cat)) matched.push(source[i]);
    }
    return matched;
  }

  function iconSrc(url) {
    const s = String(url || "");
    const match = s.match(/\/doc\/([^/?#]+?)\.(?:png|jpe?g|webp)$/i);
    if (!match) return s;
    return "/doc/" + match[1] + ".webp";
  }

  function bestIcon(tool) {
    const letter = esc(String(tool.n || "?").trim().charAt(0) || "?");
    if (!tool.i) {
      return '<span class="tool-cat-best-icon tool-cat-best-letter">' + letter + "</span>";
    }
    const local = iconSrc(tool.i);
    const remote = local === tool.i ? "" : esc(tool.i);
    return (
      '<img class="tool-cat-best-icon" src="' +
      esc(local) +
      '" alt="" width="22" height="22" loading="lazy" decoding="async" data-letter="' +
      letter +
      '"' +
      (remote ? ' data-remote="' + remote + '"' : "") +
      ' onerror="if(this.dataset.remote&&!this.dataset.tried){this.dataset.tried=1;this.src=this.dataset.remote;return}this.replaceWith(Object.assign(document.createElement(\'span\'),{className:\'tool-cat-best-icon tool-cat-best-letter\',textContent:this.getAttribute(\'data-letter\')||\'?\'}))">'
    );
  }

  function renderList(catEl, list) {
    const ul = catEl.querySelector(".tool-cat-list");
    const bestEl = catEl.querySelector(".tool-cat-best");
    const cat = categories[Number(catEl.dataset.index)];
    const best = bestFor(cat, list);
    const rest = [];
    for (let i = 0; i < list.length; i++) {
      const tool = list[i];
      let ranked = false;
      for (let j = 0; j < best.length; j++) {
        if (sameTool(tool, best[j])) {
          ranked = true;
          break;
        }
      }
      if (!ranked) rest.push(tool);
    }
    if (bestEl) {
      const labelEl = catEl.querySelector(".tool-cat-best-label");
      if (!best.length) {
        bestEl.hidden = true;
        bestEl.innerHTML = "";
        if (labelEl) labelEl.hidden = true;
      } else {
        const rows = new Array(best.length);
        for (let i = 0; i < best.length; i++) {
          const tool = best[i];
          const rank = tool.r || i + 1;
          rows[i] =
            "<li" +
            (i < 12 ? ' style="--i:' + i + '"' : "") +
            '><a href="' +
            esc(tool.u) +
            '" target="_blank" rel="noopener noreferrer"><span class="tool-cat-best-n">' +
            esc(rank) +
            "</span>" +
            bestIcon(tool) +
            '<span class="tool-cat-label">' +
            esc(tool.n) +
            "</span></a></li>";
        }
        bestEl.hidden = false;
        if (labelEl) labelEl.hidden = false;
        bestEl.innerHTML = rows.join("");
      }
    }
    if (!rest.length) {
      ul.innerHTML = best.length
        ? ""
        : '<li class="tool-cat-empty">Nothing in this category matches.</li>';
      catEl.dataset.filled = filterKey();
      return;
    }
    const parts = new Array(rest.length);
    for (let i = 0; i < rest.length; i++) {
      const tool = rest[i];
      const domain = tool.d
        ? '<span class="tool-cat-domain">' + esc(tool.d) + "</span>"
        : "";
      const motion = i < 12 ? ' style="--i:' + i + '"' : "";
      parts[i] =
        "<li" +
        motion +
        '><a href="' +
        esc(tool.u) +
        '" target="_blank" rel="noopener noreferrer"><span class="tool-cat-label">' +
        esc(tool.n || tool.d || "Untitled") +
        "</span>" +
        domain +
        "</a></li>";
    }
    ul.innerHTML = parts.join("");
    catEl.dataset.filled = filterKey();
  }

  function setOpen(catEl, open) {
    catEl.classList.toggle("is-open", open);
    const btn = catEl.querySelector(".tool-cat-toggle");
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (!open) return;
    const current = categories[Number(catEl.dataset.index)];
    renderList(catEl, viewFor(current).list);
  }

  function updateFiltersCount() {
    const n = activeKinds.size + activePrices.size;
    if (!filtersCountEl) return;
    filtersCountEl.textContent = String(n);
    filtersCountEl.classList.toggle("is-hidden", n === 0);
    filtersCountEl.setAttribute("aria-hidden", n === 0 ? "true" : "false");
  }

  function syncFilterState() {
    activeKinds = new Set(
      kindFilterInputs
        .filter((input) => input.checked)
        .map((input) => input.getAttribute("data-kind"))
        .filter(Boolean)
    );
    for (const input of kindFilterInputs) {
      input.setAttribute("aria-checked", input.checked ? "true" : "false");
    }
    activePrices = new Set(
      priceFilterInputs
        .filter((input) => input.checked)
        .map((input) => input.getAttribute("data-price"))
        .filter(Boolean)
    );
    for (const input of priceFilterInputs) {
      input.setAttribute("aria-checked", input.checked ? "true" : "false");
    }
    updateFiltersCount();
  }

  function readSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object") return null;
      const allowedKinds = new Set(
        kindFilterInputs.map((input) => input.getAttribute("data-kind")).filter(Boolean)
      );
      const allowedPrices = new Set(
        priceFilterInputs
          .map((input) => input.getAttribute("data-price"))
          .filter(Boolean)
      );
      return {
        kinds: Array.isArray(data.kinds)
          ? data.kinds.filter((kind) => typeof kind === "string" && allowedKinds.has(kind))
          : [],
        prices: Array.isArray(data.prices)
          ? data.prices.filter(
              (price) => typeof price === "string" && allowedPrices.has(price)
            )
          : [],
      };
    } catch (_) {
      return null;
    }
  }

  function writeSettings() {
    try {
      let prev = {};
      try {
        prev = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") || {};
      } catch (_) {
        prev = {};
      }
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          ...prev,
          kinds: Array.from(activeKinds),
          prices: Array.from(activePrices),
        })
      );
    } catch (_) {
      /* storage blocked */
    }
  }

  function applyFilter() {
    const nodes = root.querySelectorAll(".tool-cat");
    const key = filterKey();
    let shown = 0;
    let toolsShown = 0;
    for (let i = 0; i < nodes.length; i++) {
      const catEl = nodes[i];
      const cat = categories[Number(catEl.dataset.index)];
      const view = viewFor(cat);
      catEl.hidden = !view.visible;
      if (!view.visible) {
        if (isOpen(catEl)) setOpen(catEl, false);
        continue;
      }
      shown += 1;
      toolsShown += view.list.length;
      const countEl = catEl.querySelector(".tool-cat-count");
      if (countEl) countEl.textContent = String(view.list.length);
      if (isOpen(catEl) && catEl.dataset.filled !== key) {
        renderList(catEl, view.list);
      }
    }
    if (!statusEl) return;
    if (!categories.length) return;
    const filtering = !!query || activeKinds.size > 0 || activePrices.size > 0;
    statusEl.textContent = filtering
      ? shown.toLocaleString("en-US") +
        (shown === 1 ? " category" : " categories") +
        " · " +
        toolsShown.toLocaleString("en-US") +
        (toolsShown === 1 ? " tool" : " tools")
      : categories.length.toLocaleString("en-US") +
        " categories · " +
        toolTotal.toLocaleString("en-US") +
        " tools";
  }

  function build() {
    const frag = document.createDocumentFragment();
    for (let index = 0; index < categories.length; index++) {
      const cat = categories[index];
      const catEl = document.createElement("div");
      catEl.className = "tool-cat" + (index < 16 ? " tool-cat--enter" : "");
      catEl.dataset.index = String(index);
      if (index < 16) catEl.style.setProperty("--i", String(index));
      const count = (groups.get(cat.slug) || []).filter(toolAllowed).length;
      const panelId = "tool-cat-panel-" + index;
      catEl.innerHTML =
        '<button type="button" class="tool-cat-toggle" aria-expanded="false" aria-controls="' +
        panelId +
        '">' +
        '<span class="tool-cat-name">' +
        esc(cat.name || cat.slug) +
        "</span>" +
        '<span class="tool-cat-count">' +
        count +
        "</span>" +
        '<svg class="tool-cat-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">' +
        '<path d="M3 4.5L6 7.5L9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
        "</svg></button>" +
        '<div class="tool-cat-panel" id="' +
        panelId +
        '"><div class="tool-cat-panel-inner"><p class="tool-cat-best-label" hidden>Best</p><ol class="tool-cat-best" hidden></ol><ul class="tool-cat-list"></ul></div></div>';
      catEl.querySelector(".tool-cat-toggle").addEventListener("click", () => {
        setOpen(catEl, !isOpen(catEl));
      });
      frag.appendChild(catEl);
    }
    root.appendChild(frag);
    applyFilter();

    const hash = decodeURIComponent(location.hash.replace(/^#/, ""));
    if (!hash) return;
    const index = categories.findIndex((cat) => cat.slug === hash);
    if (index < 0) return;
    const catEl = root.querySelector('.tool-cat[data-index="' + index + '"]');
    if (!catEl || catEl.hidden) return;
    setOpen(catEl, true);
    catEl.scrollIntoView({ block: "start" });
  }

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
  }

  function setupFilters() {
    const saved = readSettings();
    if (saved) {
      for (const input of kindFilterInputs) {
        input.checked = saved.kinds.includes(input.getAttribute("data-kind"));
      }
      for (const input of priceFilterInputs) {
        input.checked = saved.prices.includes(input.getAttribute("data-price"));
      }
    }
    syncFilterState();

    if (filtersBtn && filtersRoot) {
      filtersBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const open = !filtersRoot.classList.contains("is-filters-open");
        filtersRoot.classList.toggle("is-filters-open", open);
        filtersBtn.setAttribute("aria-expanded", open ? "true" : "false");
      });
      document.addEventListener("click", (e) => {
        if (!filtersRoot.classList.contains("is-filters-open")) return;
        if (filtersRoot.contains(e.target)) return;
        filtersRoot.classList.remove("is-filters-open");
        filtersBtn.setAttribute("aria-expanded", "false");
      });
      document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        if (!filtersRoot.classList.contains("is-filters-open")) return;
        filtersRoot.classList.remove("is-filters-open");
        filtersBtn.setAttribute("aria-expanded", "false");
      });
    }

    const onChange = () => {
      syncFilterState();
      writeSettings();
      applyFilter();
    };
    for (const input of kindFilterInputs) {
      input.addEventListener("change", onChange);
    }
    for (const input of priceFilterInputs) {
      input.addEventListener("change", onChange);
    }
  }

  async function load() {
    try {
      const [catRes, toolRes, descRes] = await Promise.all([
        fetch("/data/home-categories.json"),
        fetch("/data/home-graph-tools.json"),
        fetch("/data/tool-descriptions.json"),
      ]);
      if (!catRes.ok || !toolRes.ok) throw new Error("catalog");
      const cats = await catRes.json();
      const tools = await toolRes.json();
      if (descRes.ok) {
        const descriptions = await descRes.json();
        toolDescriptions.clear();
        if (descriptions && typeof descriptions === "object") {
          for (const key of Object.keys(descriptions)) {
            const text = String(descriptions[key] || "").replace(/\s+/g, " ").trim();
            if (text) toolDescriptions.set(String(key).toLowerCase(), text);
          }
        }
      }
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
        toolTotal += 1;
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
    } catch (err) {
      setStatus("Could not load the tool list.");
    }
  }

  let timer = 0;
  if (filterInput) {
    filterInput.addEventListener("input", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        query = norm(filterInput.value).trim();
        applyFilter();
      }, 80);
    });
  }

  setupFilters();
  load();
})();
