(function () {
  "use strict";

  const root = document.getElementById("toolsCats");
  const filterInput = document.getElementById("toolsFilter");
  const statusEl = document.getElementById("toolsStatus");
  if (!root) return;

  const groups = new Map();
  let categories = [];
  let query = "";
  let toolTotal = 0;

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

  function toolMatches(tool, q) {
    return norm(tool.n).includes(q) || norm(tool.d).includes(q);
  }

  function nameMatches(cat) {
    return norm(cat.name).includes(query) || norm(cat.slug).includes(query);
  }

  function viewFor(cat) {
    const list = groups.get(cat.slug) || [];
    if (!query || nameMatches(cat)) return { visible: true, list: list };
    const matched = [];
    for (let i = 0; i < list.length; i++) {
      if (toolMatches(list[i], query)) matched.push(list[i]);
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
    const ranked = (Array.isArray(cat.top3) ? cat.top3 : [])
      .filter((tool) => tool && tool.n)
      .slice(0, 3);
    const source = ranked.length
      ? ranked
      : list.slice(0, 3).map((tool) => ({
          n: tool.n,
          u: tool.u,
          i: tool.i || "",
          r: tool.r,
          d: tool.d,
        }));
    if (!query || nameMatches(cat)) return source;
    const matched = [];
    for (let i = 0; i < source.length; i++) {
      if (toolMatches(source[i], query)) matched.push(source[i]);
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
      catEl.dataset.filled = query;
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
    catEl.dataset.filled = query;
  }

  function setOpen(catEl, open) {
    catEl.classList.toggle("is-open", open);
    const btn = catEl.querySelector(".tool-cat-toggle");
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (!open) return;
    const current = categories[Number(catEl.dataset.index)];
    renderList(catEl, viewFor(current).list);
  }

  function applyFilter() {
    const nodes = root.querySelectorAll(".tool-cat");
    let shown = 0;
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
      const countEl = catEl.querySelector(".tool-cat-count");
      if (countEl) countEl.textContent = String(view.list.length);
      if (isOpen(catEl) && catEl.dataset.filled !== query) {
        renderList(catEl, view.list);
      }
    }
    if (!statusEl) return;
    if (!categories.length) return;
    statusEl.textContent = query
      ? shown.toLocaleString("en-US") +
        (shown === 1 ? " category" : " categories")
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
      const count = (groups.get(cat.slug) || []).length;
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
    if (!catEl) return;
    setOpen(catEl, true);
    catEl.scrollIntoView({ block: "start" });
  }

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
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

  load();
})();
