(function () {
  "use strict";

  const DATA_URL = "data/scroll-tools.json";
  const CATS_URL = "data/home-categories.json";

  const COLORS = {
    bg: "#ffffff",
    link: "#d4d4d8",
    linkDim: "#ececee",
    node: "#3f3f46",
    nodeDim: "#d4d4d8",
    hub: "#27272a",
    hubDim: "#c4c4c8",
    label: "#3f3f46",
    labelDim: "#a1a1aa",
    match: "#18181b",
    matchRing: "#0a6b5c",
  };

  const isMobile =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 768px)").matches;

  // Overview samples per hub (scaled by category size); focus shows far more
  const OVERVIEW_TOOLS_MIN = isMobile ? 4 : 8;
  const OVERVIEW_TOOLS_MAX = isMobile ? 18 : 36;
  const FOCUS_TOOLS_CAP = isMobile ? 80 : 160;
  const ESC_HOLD_MS = 1000;
  const FADE_OTHER = 0.1;
  const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
  const LIVE_ALPHA = 0.012;
  const SOFT_BOUND = isMobile ? 2800 : 4200;

  const canvas = document.getElementById("graphCanvas");
  const stage = document.getElementById("graphStage");
  const searchWrap = document.getElementById("graphSearchWrap");
  const searchForm = document.getElementById("homeSearchForm");
  const searchInput = document.getElementById("homeSearch");
  const toolsToggle = document.getElementById("graphToolsToggle");
  const loadingEl = document.getElementById("graphLoading");
  const hintEl = document.getElementById("graphHint");
  const focusHintEl = document.getElementById("graphFocusHint");
  const escRingEl = document.getElementById("graphEscRing");
  const escRingProgress = document.getElementById("graphEscRingProgress");
  const announceEl = document.getElementById("graphAnnounce");

  if (!canvas || typeof d3 === "undefined") {
    if (loadingEl) loadingEl.textContent = "Could not load graph engine.";
    return;
  }

  const ctx = canvas.getContext("2d", { alpha: false });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  /** @type {object[]} */
  let nodes = [];
  /** @type {object[]} */
  let links = [];
  /** @type {Map<string, object>} */
  const nodeById = new Map();
  /** @type {Map<string, object[]>} */
  const toolsBySlug = new Map();
  /** @type {Map<string, Set<string>>} */
  const overviewToolIdsBySlug = new Map();

  let simulation = null;
  let zoomBehavior = null;
  let transform = d3.zoomIdentity;
  let width = 0;
  let height = 0;
  let focusedSlug = null;
  let searchQuery = "";
  let showToolNames = false;
  /** @type {Set<string>} */
  let matchIds = new Set();
  let hovered = null;
  let needsRender = true;
  let escTimer = null;
  let escHoldStart = 0;
  let escRaf = null;
  let pointerMoved = false;
  let pointerStart = null;
  let lastInteractAt = 0;
  let draggingNode = null;
  let dragMoved = false;
  let suppressClickUntil = 0;

  function announce(msg) {
    if (announceEl) announceEl.textContent = msg;
  }

  function setSearchVisible(visible) {
    if (!searchWrap) return;
    searchWrap.classList.toggle("is-hidden", !visible);
  }

  function setFocusHintVisible(visible) {
    if (!focusHintEl) return;
    focusHintEl.classList.toggle("is-hidden", !visible);
    focusHintEl.setAttribute("aria-hidden", visible ? "false" : "true");
  }

  function hubRadius(count) {
    const c = Math.max(1, count || 1);
    return 9 + Math.min(8, Math.sqrt(c) * 0.45);
  }

  function toolRadius() {
    return isMobile ? 5.5 : 5;
  }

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

  function buildSearchBlob(tool) {
    return normalize([tool.n, tool.d, tool.c, tool.t, tool.p, tool.x].join(" "));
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
    // Larger hubs show more dots so big categories don't look empty
    const scaled = Math.round(Math.sqrt(n) * (isMobile ? 1.6 : 2.2));
    return Math.min(n, Math.max(OVERVIEW_TOOLS_MIN, Math.min(OVERVIEW_TOOLS_MAX, scaled)));
  }

  function pickOverviewTools(list, slug) {
    const ranked = list.slice().sort((a, b) => {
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
    node = {
      id,
      type: "tool",
      label: tool.n,
      url: tool.u,
      slug: tool.s,
      domain: tool.d || "",
      search: buildSearchBlob(tool),
      r: toolRadius(),
      visible: !!visible,
      x: (Math.random() - 0.5) * 800,
      y: (Math.random() - 0.5) * 800,
    };
    nodes.push(node);
    nodeById.set(id, node);
    return node;
  }

  const linkKeys = new Set();

  function ensureLink(sourceId, targetId) {
    const key =
      sourceId < targetId ? sourceId + "|" + targetId : targetId + "|" + sourceId;
    if (linkKeys.has(key)) return;
    linkKeys.add(key);
    const sNode = nodeById.get(sourceId);
    const tNode = nodeById.get(targetId);
    links.push({
      key,
      source: sourceId,
      target: targetId,
      slug: (sNode && sNode.slug) || (tNode && tNode.slug) || null,
    });
  }

  function buildGraph(categories, tools) {
    nodes = [];
    links = [];
    linkKeys.clear();
    nodeById.clear();
    toolsBySlug.clear();
    overviewToolIdsBySlug.clear();

    for (const tool of tools) {
      if (!tool || !tool.s || !tool.id) continue;
      const list = toolsBySlug.get(tool.s) || [];
      list.push(tool);
      toolsBySlug.set(tool.s, list);
    }

    const validCats = categories.filter((cat) => cat && cat.slug);
    // Ellipse matching the viewport so a fit-to-screen framing fills the display
    const vw = Math.max(360, window.innerWidth || 1200);
    const vh = Math.max(480, window.innerHeight || 800);
    const spreadX = vw * 0.92;
    const spreadY = vh * 0.88;

    validCats.forEach((cat, index) => {
      const list = toolsBySlug.get(cat.slug) || [];
      const count = cat.count || list.length;
      const t = Math.sqrt((index + 0.5) / validCats.length);
      const angle = index * GOLDEN_ANGLE;
      const hx = Math.cos(angle) * t * spreadX;
      const hy = Math.sin(angle) * t * spreadY;

      const hub = {
        id: categoryId(cat.slug),
        type: "category",
        label: cat.name || cat.slug,
        slug: cat.slug,
        count,
        search: normalize([cat.name, cat.slug].join(" ")),
        r: hubRadius(count),
        visible: true,
        x: hx,
        y: hy,
        homeX: hx,
        homeY: hy,
        vx: 0,
        vy: 0,
      };
      nodes.push(hub);
      nodeById.set(hub.id, hub);
    });

    // Each hub is its own framework — tools link only to their category
    ensureOverviewToolsVisible();
  }

  function placeExtraToolsNearHub(slug) {
    const hub = nodeById.get(categoryId(slug));
    if (!hub) return;
    const extras = nodes.filter(
      (n) => n.type === "tool" && n.slug === slug && n.visible !== false
    );
    extras.forEach((tn, ti) => {
      if (
        tn.x != null &&
        Number.isFinite(tn.x) &&
        Math.hypot(tn.x - hub.x, tn.y - hub.y) < 160
      ) {
        return;
      }
      const ring = 36 + (ti % 8) * 10;
      const ta = ti * GOLDEN_ANGLE;
      const hx = hub.x + Math.cos(ta) * ring;
      const hy = hub.y + Math.sin(ta) * ring;
      tn.homeX = hx;
      tn.homeY = hy;
      tn.x = hx;
      tn.y = hy;
      tn.vx = 0;
      tn.vy = 0;
    });
  }

  function expandFocusedTools(slug) {
    const list = toolsBySlug.get(slug) || [];
    const hub = nodeById.get(categoryId(slug));
    if (!hub) return;

    const ranked = list
      .slice()
      .sort(
        (a, b) =>
          (a.r || 99) - (b.r || 99) || String(a.n).localeCompare(String(b.n))
      )
      .slice(0, FOCUS_TOOLS_CAP);

    for (const tool of ranked) {
      const tn = ensureToolNode(tool, true);
      ensureLink(hub.id, tn.id);
      tn.visible = true;
    }
  }

  function hideExtraFocusTools(slug) {
    // Always keep the default overview tools; hide only the extra focus expansions
    const keep = overviewToolIdsBySlug.get(slug) || new Set();
    for (const node of nodes) {
      if (node.type !== "tool" || node.slug !== slug) continue;
      node.visible = keep.has(node.id);
    }
  }

  function ensureOverviewToolsVisible() {
    for (const [slug, list] of toolsBySlug) {
      const hub = nodeById.get(categoryId(slug));
      if (!hub) continue;
      const picked = pickOverviewTools(list, slug);
      picked.forEach((tool, ti) => {
        const tn = ensureToolNode(tool, true);
        ensureLink(hub.id, tn.id);
        tn.visible = true;
        const ring = 28 + (ti % 4) * 8;
        const ta = ti * GOLDEN_ANGLE + (hub.homeX || hub.x || 0) * 0.001;
        const hx = (hub.homeX != null ? hub.homeX : hub.x) + Math.cos(ta) * ring;
        const hy = (hub.homeY != null ? hub.homeY : hub.y) + Math.sin(ta) * ring;
        tn.homeX = hx;
        tn.homeY = hy;
        if (
          !Number.isFinite(tn.x) ||
          Math.hypot(tn.x - hub.x, tn.y - hub.y) > 200
        ) {
          tn.x = hx;
          tn.y = hy;
          tn.vx = 0;
          tn.vy = 0;
        }
      });
    }
  }

  function visibleNodes() {
    return nodes.filter((n) => n.visible !== false);
  }

  function resolveEndpoint(ref) {
    if (typeof ref === "object" && ref) return ref;
    return nodeById.get(ref);
  }

  function visibleLinkDefs() {
    const out = [];
    for (const link of links) {
      const s = resolveEndpoint(link.source);
      const t = resolveEndpoint(link.target);
      if (!s || !t) continue;
      if (s.visible === false || t.visible === false) continue;
      out.push({ source: s.id, target: t.id, slug: link.slug, key: link.key });
    }
    return out;
  }

  function nodeAlpha(node) {
    if (searchQuery && matchIds.size) {
      if (matchIds.has(node.id)) return 1;
      if (focusedSlug && node.slug === focusedSlug) return 0.35;
      return FADE_OTHER;
    }
    if (focusedSlug) {
      return node.slug === focusedSlug ? 1 : FADE_OTHER;
    }
    return 1;
  }

  function linkAlpha(s, t) {
    return Math.min(nodeAlpha(s), nodeAlpha(t));
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    needsRender = true;
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - transform.x) / transform.k,
      y: (sy - transform.y) / transform.k,
    };
  }

  function findNodeAt(sx, sy) {
    const p = screenToWorld(sx, sy);
    let best = null;
    let bestDist = Infinity;
    for (const node of visibleNodes()) {
      if (focusedSlug && node.slug !== focusedSlug && nodeAlpha(node) < 0.25) {
        continue;
      }
      const hitPad =
        (node.type === "category" ? (isMobile ? 18 : 14) : isMobile ? 12 : 10) /
        transform.k;
      const dist = Math.hypot(node.x - p.x, node.y - p.y);
      if (dist <= node.r + hitPad && dist < bestDist) {
        best = node;
        bestDist = dist;
      }
    }
    return best;
  }

  function draw() {
    needsRender = false;
    ctx.save();
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, height);
    ctx.translate(transform.x, transform.y);
    ctx.scale(transform.k, transform.k);

    // Category names always; tool names via toggle (or when focused / zoomed in)
    const showToolLabels =
      showToolNames ||
      !!focusedSlug ||
      transform.k >= (isMobile ? 0.9 : 0.8);
    const showCatLabels = true;
    const vNodes = visibleNodes();
    const labelPx = (focusedSlug ? 17 : 16) / transform.k;

    for (const link of links) {
      const s = resolveEndpoint(link.source);
      const t = resolveEndpoint(link.target);
      if (!s || !t || s.visible === false || t.visible === false) continue;
      const a = linkAlpha(s, t);
      if (a < 0.05) continue;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(t.x, t.y);
      ctx.strokeStyle = a < 0.5 ? COLORS.linkDim : COLORS.link;
      ctx.globalAlpha = Math.max(0.1, a * 0.9);
      ctx.lineWidth = (focusedSlug && a > 0.8 ? 1.4 : 1) / transform.k;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const node of vNodes) {
      const a = nodeAlpha(node);
      if (a < 0.04) continue;
      const isHub = node.type === "category";
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.r, 0, Math.PI * 2);
      ctx.fillStyle =
        a < 0.5
          ? isHub
            ? COLORS.hubDim
            : COLORS.nodeDim
          : isHub
            ? COLORS.hub
            : COLORS.node;
      ctx.globalAlpha = a;
      ctx.fill();

      if (matchIds.has(node.id) && searchQuery) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.r + 3 / transform.k, 0, Math.PI * 2);
        ctx.strokeStyle = COLORS.matchRing;
        ctx.lineWidth = 2 / transform.k;
        ctx.globalAlpha = 1;
        ctx.stroke();
      }

      if (hovered === node || draggingNode === node) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.r + 2.5 / transform.k, 0, Math.PI * 2);
        ctx.strokeStyle = COLORS.match;
        ctx.lineWidth = 1.6 / transform.k;
        ctx.globalAlpha = 1;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    ctx.font = `500 ${labelPx}px Sora, Segoe UI, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    for (const node of vNodes) {
      const a = nodeAlpha(node);
      if (a < 0.35) continue;
      const isHub = node.type === "category";
      if (isHub && !showCatLabels) continue;
      if (!isHub && !showToolLabels) continue;
      // In focus mode, only label the active cluster's tools
      if (!isHub && focusedSlug && node.slug !== focusedSlug) continue;
      const label = node.label;
      if (!label) continue;
      const maxLen = isHub ? 32 : 26;
      const text =
        label.length > maxLen ? label.slice(0, maxLen - 1) + "…" : label;
      ctx.globalAlpha = a * (isHub ? 1 : 0.92);
      ctx.fillStyle = a < 0.55 ? COLORS.labelDim : COLORS.label;
      ctx.fillText(text, node.x + node.r + 6 / transform.k, node.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function scheduleRender() {
    needsRender = true;
  }

  function tickLoop() {
    if (
      needsRender ||
      (simulation && simulation.alpha() > 0.001) ||
      draggingNode
    ) {
      draw();
    }
    requestAnimationFrame(tickLoop);
  }

  function unpinAll() {
    for (const node of nodes) {
      if (draggingNode && node === draggingNode) continue;
      node.fx = null;
      node.fy = null;
    }
  }

  // Pin background hubs during focus so only the active cluster drifts
  function pinCategoryHubs(exceptSlug) {
    for (const node of nodes) {
      if (node.type !== "category") continue;
      if (draggingNode && node === draggingNode) continue;
      if (exceptSlug && node.slug === exceptSlug) {
        node.fx = null;
        node.fy = null;
        continue;
      }
      node.fx = node.x;
      node.fy = node.y;
      node.vx = 0;
      node.vy = 0;
    }
  }

  // Gentle wall — keeps the floating graph from wandering forever off-screen
  function forceSoftBounds(bound) {
    let simNodes = [];
    function force(alpha) {
      const k = alpha * 0.06;
      for (const d of simNodes) {
        if (d.fx != null || d.fy != null) continue;
        const dist = Math.hypot(d.x, d.y) || 1;
        if (dist <= bound) continue;
        const push = ((dist - bound) / dist) * k;
        d.vx -= d.x * push;
        d.vy -= d.y * push;
      }
    }
    force.initialize = function (n) {
      simNodes = n;
    };
    return force;
  }

  // Tiny continuous nudge so collisions keep happening (Obsidian-like life)
  function forceJitter(amount) {
    let simNodes = [];
    function force(alpha) {
      const a = amount * alpha;
      for (const d of simNodes) {
        if (d.fx != null || d.fy != null) continue;
        d.vx += (Math.random() - 0.5) * a;
        d.vy += (Math.random() - 0.5) * a;
      }
    }
    force.initialize = function (n) {
      simNodes = n;
    };
    return force;
  }

  function applyFocusForces() {
    if (!simulation) return;

    // Unlock nodes so they can collide / drift; soft "home" springs prevent a ball
    unpinAll();
    simulation.force("focusX", null);
    simulation.force("focusY", null);
    simulation.force("bounds", forceSoftBounds(SOFT_BOUND));
    simulation.force("jitter", forceJitter(focusedSlug ? 4 : 6));

    if (focusedSlug) {
      simulation.force(
        "homeX",
        d3
          .forceX((d) => (d.homeX != null ? d.homeX : d.x))
          .strength((d) => (d.slug === focusedSlug ? 0.02 : 0.06))
      );
      simulation.force(
        "homeY",
        d3
          .forceY((d) => (d.homeY != null ? d.homeY : d.y))
          .strength((d) => (d.slug === focusedSlug ? 0.02 : 0.06))
      );
      simulation.force(
        "charge",
        d3
          .forceManyBody()
          .strength((d) => {
            if (d.slug !== focusedSlug) return -10;
            return d.type === "category" ? -40 : -14;
          })
          .distanceMax(220)
      );
    } else {
      // Soft drift near homes — calm, not aggressive collisions
      simulation.force(
        "homeX",
        d3
          .forceX((d) => (d.homeX != null ? d.homeX : d.x))
          .strength((d) => (d.type === "category" ? 0.055 : 0.07))
      );
      simulation.force(
        "homeY",
        d3
          .forceY((d) => (d.homeY != null ? d.homeY : d.y))
          .strength((d) => (d.type === "category" ? 0.055 : 0.07))
      );
      simulation.force(
        "charge",
        d3
          .forceManyBody()
          .strength((d) => (d.type === "category" ? -35 : -12))
          .distanceMax(180)
      );
    }

    simulation.alpha(0.18).alphaTarget(LIVE_ALPHA).restart();
  }

  function setTransform(next, { animate } = { animate: true }) {
    if (!zoomBehavior) {
      transform = next;
      scheduleRender();
      return;
    }
    const sel = d3.select(canvas);
    if (animate) {
      sel
        .transition()
        .duration(650)
        .ease(d3.easeCubicOut)
        .call(zoomBehavior.transform, next);
    } else {
      sel.call(zoomBehavior.transform, next);
    }
  }

  function clusterBounds(predicate) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (const n of visibleNodes()) {
      if (!predicate(n)) continue;
      minX = Math.min(minX, n.x - n.r);
      maxX = Math.max(maxX, n.x + n.r);
      minY = Math.min(minY, n.y - n.r);
      maxY = Math.max(maxY, n.y + n.r);
      count += 1;
    }
    if (!count) return null;
    return { minX, maxX, minY, maxY };
  }

  function cameraToBounds(bounds, { pad, maxK, minK, animate }) {
    if (!bounds) return;
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    const bw = Math.max(40, bounds.maxX - bounds.minX);
    const bh = Math.max(40, bounds.maxY - bounds.minY);
    // Fit using both axes so a wide/tall layout fills the whole viewport
    const kx = (width * pad) / bw;
    const ky = (height * pad) / bh;
    const k = Math.min(maxK, Math.max(minK, Math.min(kx, ky)));
    const next = d3.zoomIdentity
      .translate(width / 2, height / 2)
      .scale(k)
      .translate(-cx, -cy);
    setTransform(next, { animate });
  }

  function cameraToCluster(slug) {
    cameraToBounds(clusterBounds((n) => n.slug === slug && n.visible !== false), {
      pad: 0.5,
      maxK: 1.8,
      minK: 0.55,
      animate: true,
    });
  }

  function cameraToMatches() {
    cameraToBounds(clusterBounds((n) => matchIds.has(n.id)), {
      pad: 0.5,
      maxK: 2.0,
      minK: 0.55,
      animate: true,
    });
  }

  function defaultCamera({ animate } = { animate: false }) {
    // Fill the viewport with the spread constellation (small margin only)
    cameraToBounds(
      clusterBounds((n) => n.visible !== false),
      {
        pad: isMobile ? 0.9 : 0.92,
        maxK: 3,
        minK: 0.05,
        animate,
      }
    );
  }

  function restartSimulation() {
    const vNodes = visibleNodes();
    const vLinks = visibleLinkDefs();

    if (simulation) simulation.stop();

    simulation = d3
      .forceSimulation(vNodes)
      .force(
        "link",
        d3
          .forceLink(vLinks)
          .id((d) => d.id)
          .distance((l) => {
            const s = resolveEndpoint(l.source);
            const t = resolveEndpoint(l.target);
            if (
              s &&
              t &&
              ((s.type === "category" && t.type === "tool") ||
                (s.type === "tool" && t.type === "category"))
            ) {
              return focusedSlug &&
                (s.slug === focusedSlug || t.slug === focusedSlug)
                ? 48
                : 40;
            }
            return 70;
          })
          .strength(0.6)
      )
      .force(
        "charge",
        d3
          .forceManyBody()
          .strength((d) => (d.type === "category" ? -35 : -12))
          .distanceMax(180)
      )
      .force("bounds", forceSoftBounds(SOFT_BOUND))
      .force("jitter", forceJitter(6))
      .force(
        "homeX",
        d3
          .forceX((d) => (d.homeX != null ? d.homeX : d.x))
          .strength((d) => (d.type === "category" ? 0.055 : 0.07))
      )
      .force(
        "homeY",
        d3
          .forceY((d) => (d.homeY != null ? d.homeY : d.y))
          .strength((d) => (d.type === "category" ? 0.055 : 0.07))
      )
      .force(
        "collide",
        d3
          .forceCollide()
          .radius((d) => d.r + (d.type === "category" ? 6 : 2))
          .strength(0.5)
          .iterations(1)
      )
      .velocityDecay(0.42)
      .alphaDecay(0.022)
      .alphaMin(0.001)
      .on("tick", scheduleRender);

    const byKey = new Map(vLinks.map((l) => [l.key, l]));
    for (const link of links) {
      const live = byKey.get(link.key);
      if (live) {
        link.source = live.source;
        link.target = live.target;
      }
    }

    applyFocusForces();
  }

  function enterFocus(slug) {
    if (!slug) return;
    focusedSlug = slug;
    expandFocusedTools(slug);
    placeExtraToolsNearHub(slug);
    const hub = nodeById.get(categoryId(slug));
    restartSimulation();
    setSearchVisible(false);
    if (hintEl) hintEl.classList.add("is-hidden");
    setFocusHintVisible(true);
    announce("Focused " + (hub?.label || slug));
    // Camera follows the cluster; nodes keep a gentle local drift
    cameraToCluster(slug);
    window.setTimeout(() => cameraToCluster(slug), 320);
    scheduleRender();
  }

  function clearFocus() {
    const hadFocus = !!focusedSlug;
    if (hadFocus) {
      hideExtraFocusTools(focusedSlug);
      focusedSlug = null;
      restartSimulation();
    } else {
      focusedSlug = null;
    }
    setSearchVisible(true);
    setFocusHintVisible(false);
    hideEscRing();
    if (hintEl && !searchQuery) hintEl.classList.remove("is-hidden");
    if (hadFocus) announce("Returned to overview");
    scheduleRender();
  }

  function updateSearch(q) {
    const prev = searchQuery;
    searchQuery = normalize(q);
    matchIds = new Set();
    if (!searchQuery) {
      if (hintEl && !focusedSlug) hintEl.classList.remove("is-hidden");
      if (prev && !focusedSlug) defaultCamera({ animate: true });
      scheduleRender();
      return;
    }
    const toks = tokens(searchQuery);
    for (const node of nodes) {
      if (node.visible === false) continue;
      const blob = node.search || normalize(node.label);
      if (toks.every((t) => blob.includes(t))) matchIds.add(node.id);
    }
    if (hintEl) hintEl.classList.add("is-hidden");
    scheduleRender();
  }

  function handleClickAt(sx, sy) {
    if (Date.now() < suppressClickUntil) return;
    const now = Date.now();
    if (now - lastInteractAt < 280) return;
    lastInteractAt = now;

    const node = findNodeAt(sx, sy);
    if (!node) {
      clearFocus();
      return;
    }
    if (node.type === "category") {
      if (focusedSlug === node.slug) cameraToCluster(node.slug);
      else enterFocus(node.slug);
      return;
    }
    if (node.type === "tool" && node.url) {
      window.open(node.url, "_blank", "noopener,noreferrer");
    }
  }

  function setupZoom() {
    zoomBehavior = d3
      .zoom()
      .scaleExtent([0.12, 4])
      .filter((event) => {
        if (draggingNode) return false;
        if (event.type === "wheel") return true;
        if (event.ctrlKey) return true;
        if (event.button) return false;
        const src = event;
        const rect = canvas.getBoundingClientRect();
        let clientX = src.clientX;
        let clientY = src.clientY;
        if (src.touches && src.touches[0]) {
          clientX = src.touches[0].clientX;
          clientY = src.touches[0].clientY;
        }
        if (clientX == null) return true;
        // Don't pan when starting on a node — node drag owns that gesture
        return !findNodeAt(clientX - rect.left, clientY - rect.top);
      })
      .on("start", (event) => {
        pointerMoved = false;
        dragMoved = false;
        const src = event.sourceEvent;
        if (src) {
          stage?.classList.add("is-dragging");
          const t = src.touches && src.touches[0];
          pointerStart = {
            x: t ? t.clientX : src.clientX,
            y: t ? t.clientY : src.clientY,
          };
        } else {
          pointerStart = null;
        }
      })
      .on("zoom", (event) => {
        transform = event.transform;
        const src = event.sourceEvent;
        if (src && pointerStart) {
          const t = src.touches && src.touches[0];
          const x = t ? t.clientX : src.clientX;
          const y = t ? t.clientY : src.clientY;
          if (
            x != null &&
            Math.hypot(x - pointerStart.x, y - pointerStart.y) > 5
          ) {
            pointerMoved = true;
          }
        }
        scheduleRender();
      })
      .on("end", () => {
        stage?.classList.remove("is-dragging");
      });

    d3.select(canvas).call(zoomBehavior).on("dblclick.zoom", null);

    canvas.addEventListener("click", (e) => {
      if (dragMoved || draggingNode) return;
      if (pointerStart) {
        const dist = Math.hypot(
          e.clientX - pointerStart.x,
          e.clientY - pointerStart.y
        );
        if (dist > 8) return;
      } else if (pointerMoved) {
        return;
      }
      const rect = canvas.getBoundingClientRect();
      handleClickAt(e.clientX - rect.left, e.clientY - rect.top);
    });

    transform = d3.zoomIdentity.translate(width / 2, height / 2).scale(0.25);
    d3.select(canvas).call(zoomBehavior.transform, transform);
  }

  function setupNodeDrag() {
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button != null && e.button !== 0) return;
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const node = findNodeAt(sx, sy);
      if (!node) return;

      draggingNode = node;
      dragMoved = false;
      pointerStart = { x: e.clientX, y: e.clientY };
      node.fx = node.x;
      node.fy = node.y;
      if (simulation) simulation.alphaTarget(0.28).restart();
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
      e.preventDefault();
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!draggingNode) {
        if (e.buttons) return;
        const rect = canvas.getBoundingClientRect();
        const next = findNodeAt(e.clientX - rect.left, e.clientY - rect.top);
        if (next !== hovered) {
          hovered = next;
          canvas.style.cursor = next ? "grab" : "";
          scheduleRender();
        }
        return;
      }

      if (
        pointerStart &&
        Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y) > 4
      ) {
        dragMoved = true;
      }
      const rect = canvas.getBoundingClientRect();
      const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      draggingNode.fx = world.x;
      draggingNode.fy = world.y;
      scheduleRender();
    });

    function endDrag(e) {
      if (!draggingNode) return;
      const node = draggingNode;
      const moved = dragMoved;
      draggingNode = null;
      node.fx = null;
      node.fy = null;
      // Nudge simulation so collisions resume after a pull
      if (simulation) simulation.alpha(0.15).alphaTarget(LIVE_ALPHA).restart();
      canvas.style.cursor = "";
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch (_) {
        /* ignore */
      }
      if (moved) {
        suppressClickUntil = Date.now() + 350;
        lastInteractAt = Date.now();
      }
      scheduleRender();
    }

    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("pointerleave", () => {
      if (!draggingNode && hovered) {
        hovered = null;
        scheduleRender();
      }
    });
  }

  function setEscRingProgress(p) {
    if (!escRingProgress) return;
    const clamped = Math.max(0, Math.min(1, p));
    const circ = 2 * Math.PI * 16;
    escRingProgress.style.strokeDasharray = String(circ);
    escRingProgress.style.strokeDashoffset = String(circ * (1 - clamped));
  }

  function showEscRing() {
    if (!escRingEl) return;
    escRingEl.classList.add("is-visible");
    escRingEl.setAttribute("aria-hidden", "false");
    setEscRingProgress(0);
  }

  function hideEscRing() {
    if (escRaf) {
      cancelAnimationFrame(escRaf);
      escRaf = null;
    }
    if (!escRingEl) return;
    escRingEl.classList.remove("is-visible");
    escRingEl.setAttribute("aria-hidden", "true");
    setEscRingProgress(0);
  }

  function tickEscRing() {
    if (!escHoldStart) return;
    const p = (Date.now() - escHoldStart) / ESC_HOLD_MS;
    setEscRingProgress(p);
    if (p < 1) {
      escRaf = requestAnimationFrame(tickEscRing);
    }
  }

  function setupEscHold() {
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (e.repeat) return;
      if (escTimer) return;
      if (!focusedSlug) return;

      showEscRing();
      escHoldStart = Date.now();
      escRaf = requestAnimationFrame(tickEscRing);

      escTimer = window.setTimeout(() => {
        escTimer = null;
        escHoldStart = 0;
        hideEscRing();
        clearFocus();
        if (searchQuery) {
          searchQuery = "";
          matchIds = new Set();
          if (searchInput) searchInput.value = "";
        }
        setSearchVisible(true);
        if (hintEl) hintEl.classList.remove("is-hidden");
        announce("Search restored");
        scheduleRender();
      }, ESC_HOLD_MS);
    });

    window.addEventListener("keyup", (e) => {
      if (e.key !== "Escape") return;
      if (escTimer) {
        window.clearTimeout(escTimer);
        escTimer = null;
      }
      escHoldStart = 0;
      hideEscRing();
    });

    window.addEventListener("blur", () => {
      if (escTimer) {
        window.clearTimeout(escTimer);
        escTimer = null;
      }
      escHoldStart = 0;
      hideEscRing();
    });
  }

  function setupToolsToggle() {
    if (!toolsToggle) return;
    toolsToggle.checked = false;
    toolsToggle.setAttribute("aria-checked", "false");
    toolsToggle.addEventListener("change", () => {
      showToolNames = !!toolsToggle.checked;
      toolsToggle.setAttribute("aria-checked", showToolNames ? "true" : "false");
      scheduleRender();
      announce(showToolNames ? "Tool names shown" : "Tool names hidden");
    });
  }

  function setupSearch() {
    if (!searchForm || !searchInput) return;

    let debounce = null;
    searchInput.addEventListener("input", () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => updateSearch(searchInput.value), 120);
    });

    searchForm.addEventListener("submit", (e) => {
      e.preventDefault();
      updateSearch(searchInput.value);
      if (matchIds.size === 1) {
        const only = nodeById.get([...matchIds][0]);
        if (only?.type === "tool" && only.url) {
          window.open(only.url, "_blank", "noopener,noreferrer");
          return;
        }
        if (only?.type === "category") {
          enterFocus(only.slug);
          return;
        }
      }
      if (matchIds.size) cameraToMatches();
    });

    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!focusedSlug && searchInput.value) {
          e.stopPropagation();
          searchInput.value = "";
          updateSearch("");
        }
      }
    });

    window.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (focusedSlug) return;
        setSearchVisible(true);
        searchInput.focus();
        searchInput.select();
      }
    });
  }

  async function init() {
    resize();
    setupZoom();
    setupNodeDrag();
    setupEscHold();
    setupSearch();
    setupToolsToggle();
    setFocusHintVisible(false);
    hideEscRing();
    tickLoop();

    window.addEventListener("resize", () => {
      resize();
      scheduleRender();
    });

    try {
      const [catsRes, toolsRes] = await Promise.all([
        fetch(CATS_URL),
        fetch(DATA_URL),
      ]);
      if (!catsRes.ok || !toolsRes.ok) throw new Error("fetch failed");
      const categories = await catsRes.json();
      const tools = await toolsRes.json();
      buildGraph(categories, tools);
      restartSimulation();
      // Frame the spread layout; living gravity keeps dots bumping near their homes
      defaultCamera({ animate: false });
      if (loadingEl) loadingEl.hidden = true;
      announce("Graph ready. " + categories.length + " categories.");
    } catch (err) {
      console.error(err);
      if (loadingEl) {
        loadingEl.textContent =
          "Could not load tools. Serve over HTTP and check data files.";
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
