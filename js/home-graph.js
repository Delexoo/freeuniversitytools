(function () {
  "use strict";

  const DATA_URL = "data/home-graph-tools.json?v=118";
  const CATS_URL = "data/home-categories.json";

  const COLORS = {
    bg: "#fafafa",
    grid: "rgba(24, 24, 27, 0.045)",
    link: "#d4d4d8",
    linkDim: "#ececee",
    node: "#3f3f46",
    nodeDim: "#d4d4d8",
    hub: "#27272a",
    hubDim: "#c4c4c8",
    label: "#3f3f46",
    labelDim: "#a1a1aa",
    match: "#18181b",
  };

  // Device profile, refreshed on resize / orientation / pointer type
  let isMobile = false;
  let isCoarse = false;
  let isLandscapeCompact = false;
  let OVERVIEW_TOOLS_MIN = 8;
  let OVERVIEW_TOOLS_MAX = 36;
  let FOCUS_TOOLS_CAP = 64;
  let SEARCH_TOOLS_CAP = 72;
  let FOCUS_CAM_MIN_K = 0.65;
  let SOFT_BOUND = 4200;
  let PARALLAX_MAX = 18;
  const FOCUS_CAM_PUNCH = 1;
  const ESC_HOLD_MS = 1000;
  const FADE_OTHER = 0.1;
  const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
  const LIVE_ALPHA = 0.024;
  const DRAG_RELEASE_ALPHA = 0.55;
  const SETTINGS_KEY = "fut-graph-settings";

  const canvas = document.getElementById("graphCanvas");
  const stage = document.getElementById("graphStage");
  const searchWrap = document.getElementById("graphSearchWrap");
  const searchForm = document.getElementById("homeSearchForm");
  const searchInput = document.getElementById("homeSearch");
  const toolsToggle = document.getElementById("graphToolsToggle");
  const iconsToggle = document.getElementById("graphIconsToggle");
  const graphControlsEl = document.getElementById("graphControls");
  const filtersPanel = document.getElementById("graphFiltersPanel");
  const filtersBtn = document.getElementById("graphFiltersBtn");
  const filtersCountEl = document.getElementById("graphFiltersCount");
  const kindFilterInputs = Array.from(
    document.querySelectorAll(".graph-controls input[data-kind]")
  );
  const hintEl = document.getElementById("graphHint");
  const focusHintEl = document.getElementById("graphFocusHint");
  const focusHintTextEl = document.getElementById("graphFocusHintText");
  const backBtn = document.getElementById("graphBackBtn");
  const catBackBtn = document.getElementById("graphCatBack");
  const escRingEl = document.getElementById("graphEscRing");
  const escRingProgress = document.getElementById("graphEscRingProgress");
  const announceEl = document.getElementById("graphAnnounce");
  const catInfoEl = document.getElementById("graphCatInfo");
  const catInfoTitleEl = document.getElementById("graphCatInfoTitle");
  const catInfoBlurbEl = document.getElementById("graphCatInfoBlurb");
  const catInfoTagsEl = document.getElementById("graphCatInfoTags");
  const toolTipEl = document.getElementById("graphToolTip");
  const toolTipTitleEl = document.getElementById("graphToolTipTitle");
  const toolTipDescEl = document.getElementById("graphToolTipDesc");
  const toolTipTagsEl = document.getElementById("graphToolTipTags");

  if (!canvas || typeof d3 === "undefined") {
    setGraphHintMessage("Could not load graph engine.");
    return;
  }

  const ctx = canvas.getContext("2d", { alpha: false });
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  /** @type {object[]} */
  let nodes = [];
  /** @type {object[]} */
  let links = [];
  /** @type {Map<string, object>} */
  const nodeById = new Map();
  /** @type {Map<string, object[]>} */
  const toolsBySlug = new Map();
  /** @type {Map<string, object>} */
  const categoryMetaBySlug = new Map();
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
  let showIcons = true;
  /** @type {Map<string, {status: string, img: HTMLImageElement|null, url: string}>} */
  const iconCache = new Map();
  /** @type {Set<string>} */
  const localIconIds = new Set();
  /** @type {Set<string>} */
  const iconQueued = new Set();
  let iconInFlight = 0;
  let ICON_MAX_INFLIGHT = 14;
  const ICON_LOAD_TIMEOUT_LOCAL_MS = 900;
  const ICON_LOAD_TIMEOUT_REMOTE_MS = 1400;
  const ICON_CACHE_MAX = 360;
  let iconRenderScheduled = false;
  let iconPrefetchTick = 0;
  let iconGen = 0;
  let rafRunning = false;
  /** @type {HTMLImageElement|null} */
  let atlasImg = null;
  /** @type {Map<string, {x:number,y:number}>} */
  const atlasMap = new Map();
  let atlasCell = 24;
  let atlasCols = 1;
  let atlasReady = false;
  /** Circle-cut copy of the atlas at its original cell size. */
  let roundAtlas = null;
  let roundCell = 24;
  let roundAtlasBuilding = false;
  // Prefer atlas for everything; remotes only if atlas missed
  let allowRemoteIcons = false;
  /** @type {string[]} */
  let iconQueueLocal = [];
  /** @type {string[]} */
  let iconQueueRemote = [];
  /** @type {Set<string>} */
  let activeKinds = new Set();
  /** @type {Set<string>} */
  let matchIds = new Set();
  /** @type {Set<string>} */
  let matchSlugs = new Set();
  /** @type {Set<string>} */
  let searchRevealIds = new Set();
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
  let mouseNormX = 0;
  let mouseNormY = 0;
  let mouseOnStage = false;
  let parallaxX = 0;
  let parallaxY = 0;
  let targetParallaxX = 0;
  let targetParallaxY = 0;
  let longPressTimer = null;
  let tipHideTimer = null;
  let focusHistoryPushed = false;
  let focusAnimToken = 0;
  let focusPendingSlug = null;
  let exitingFocus = false;
  let exitVisual = 0;
  let exitLeaveSlug = null;
  /** @type {d3.ZoomTransform | null} */
  let preFocusTransform = null;
  let searchDocked = false;
  let layoutSpreadX = 1200;
  let layoutSpreadY = 800;
  let introActive = false;
  let introToken = 0;

  function mq(query) {
    return typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : false;
  }

  function refreshDeviceFlags() {
    isMobile = mq("(max-width: 768px)");
    isCoarse =
      mq("(pointer: coarse)") ||
      (typeof navigator !== "undefined" &&
        navigator.maxTouchPoints > 0 &&
        mq("(max-width: 1024px)"));
    isLandscapeCompact = mq("(orientation: landscape) and (max-height: 520px)");

    // Mobile: denser local sample; pan for the rest of the map
    OVERVIEW_TOOLS_MIN = isMobile ? 4 : 8;
    OVERVIEW_TOOLS_MAX = isLandscapeCompact ? 12 : isMobile ? 10 : 36;
    FOCUS_TOOLS_CAP = isLandscapeCompact ? 28 : isMobile ? 36 : 64;
    SEARCH_TOOLS_CAP = isMobile ? 36 : 72;
    FOCUS_CAM_MIN_K = isMobile ? 0.55 : 0.65;
    SOFT_BOUND = isMobile ? 5200 : 4200;
    PARALLAX_MAX = isCoarse ? 0 : isMobile ? 8 : 18;
    ICON_MAX_INFLIGHT = isMobile || isCoarse ? 18 : 32;
    dpr = Math.min(
      window.devicePixelRatio || 1,
      isMobile || isCoarse ? 1.5 : 1.75
    );

    const root = document.documentElement;
    root.classList.toggle("fut-mobile", isMobile);
    root.classList.toggle("fut-coarse", isCoarse);
    root.classList.toggle("fut-landscape-compact", isLandscapeCompact);

    if (focusHintTextEl) {
      focusHintTextEl.textContent = "Hold Esc to go back";
      focusHintTextEl.setAttribute("aria-hidden", isMobile ? "true" : "false");
    }
    if (backBtn) {
      backBtn.setAttribute("aria-hidden", isMobile ? "false" : "true");
      backBtn.tabIndex = isMobile ? 0 : -1;
    }
    setFiltersOpen(
      isMobile && !!graphControlsEl?.classList.contains("is-filters-open")
    );
  }

  function announce(msg) {
    if (announceEl) announceEl.textContent = msg;
  }

  function clearLongPress() {
    if (longPressTimer) {
      window.clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function scheduleTipHide(ms) {
    if (tipHideTimer) window.clearTimeout(tipHideTimer);
    tipHideTimer = window.setTimeout(() => {
      tipHideTimer = null;
      hideToolTip();
    }, ms);
  }

  function requestClearFocus() {
    if (focusHistoryPushed && history.state && history.state.futGraphFocus) {
      history.back();
      return;
    }
    clearFocus();
  }

  function setSearchVisible(visible) {
    if (!searchWrap) return;
    searchWrap.classList.toggle("is-hidden", !visible);
  }

  function layoutHoleAmount() {
    if (searchDocked || focusedSlug || focusPendingSlug || exitingFocus) {
      return 0.05;
    }
    return isMobile ? 0.16 : 0.2;
  }

  function refreshHubHomesFromLayout({ moveNodes } = { moveNodes: false }) {
    const hole = layoutHoleAmount();
    for (const hub of nodes) {
      if (hub.type !== "category" || hub.layoutUnit == null) continue;
      const t = hole + (1 - hole) * hub.layoutUnit;
      const hx = Math.cos(hub.layoutAngle) * t * layoutSpreadX;
      const hy = Math.sin(hub.layoutAngle) * t * layoutSpreadY;
      hub.homeX = hx;
      hub.homeY = hy;
      if (!searchDocked) {
        hub.originX = hx;
        hub.originY = hy;
      }
      if (moveNodes && hub.visible !== false) {
        hub.x = hx;
        hub.y = hy;
        hub.vx = 0;
        hub.vy = 0;
      }
    }
  }

  function setSearchDocked(docked) {
    if (searchDocked === docked) return;
    searchDocked = docked;
    if (searchWrap) searchWrap.classList.toggle("is-docked", docked);

    if (hintEl && !searchQuery && !focusedSlug) {
      hintEl.classList.toggle("is-hidden", docked);
    }

    // Free the center when the main search leaves; keep a soft hole when centered
    refreshHubHomesFromLayout({ moveNodes: false });
    if (!focusedSlug && !focusPendingSlug) {
      ensureOverviewToolsVisible();
      if (simulation) {
        applyFocusForces();
        simulation.alpha(0.16).alphaTarget(LIVE_ALPHA).restart();
      }
    }
    scheduleRender();
  }

  function setFocusHintVisible(visible) {
    if (!focusHintEl) return;
    focusHintEl.classList.toggle("is-hidden", !visible);
    focusHintEl.setAttribute("aria-hidden", visible ? "false" : "true");
  }

  function hubRadius(count) {
    const c = Math.max(1, count || 1);
    const base = isMobile ? 12 : 13;
    const boost = isMobile ? 10 : 11;
    return base + Math.min(boost, Math.sqrt(c) * (isMobile ? 0.55 : 0.45));
  }

  function toolRadius() {
    return isMobile ? 7 : 7.5;
  }

  // Focused tools are drawn larger so the category view is not a field of specks
  function visualRadius(node) {
    const base = node.r || toolRadius();
    if (
      node.type === "tool" &&
      exitVisual > 0.01 &&
      exitLeaveSlug &&
      node.slug === exitLeaveSlug
    ) {
      return base * (1 + (isMobile ? 0.65 : 0.8) * exitVisual);
    }
    if (
      node.type === "tool" &&
      focusedSlug &&
      !exitingFocus &&
      nodeMatchesSlug(node, focusedSlug)
    ) {
      return base * (isMobile ? 1.65 : 1.8);
    }
    return base;
  }

  function safeIconFilename(id) {
    return String(id || "tool")
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 120);
  }

  function hostFromTool(toolOrNode) {
    const domain = String(
      (toolOrNode && (toolOrNode.d || toolOrNode.domain)) || ""
    ).trim();
    if (domain) return domain.replace(/^www\./i, "");
    const url = String((toolOrNode && (toolOrNode.u || toolOrNode.url)) || "");
    try {
      return new URL(url).hostname.replace(/^www\./i, "");
    } catch (_) {
      return "";
    }
  }

  function toolRawId(toolOrNode) {
    return String(
      (toolOrNode && (toolOrNode.toolId || toolOrNode.id)) || ""
    ).replace(/^t:/, "");
  }

  function hasLocalIconFlag(toolOrNode) {
    if (!toolOrNode) return false;
    if (toolOrNode.L === 1 || toolOrNode.hasLocalIcon) return true;
    const file = safeIconFilename(toolRawId(toolOrNode));
    return !!(file && localIconIds.has(file));
  }

  function isLocalIconUrl(url) {
    return String(url || "").indexOf("doc/tool-icons/") === 0;
  }

  function iconCandidatesFor(toolOrNode, opts) {
    const allowRemote = !!(opts && opts.allowRemote);
    const localOnly = !!(opts && opts.localOnly);
    const urls = [];
    const push = (u) => {
      let s = String(u || "").trim();
      if (!s || urls.indexOf(s) !== -1) return;
      if (/github\.com\/.+\.png/i.test(s)) {
        s = s.replace(/([?&])size=\d+/i, "$1size=40");
        if (!/[?&]size=/i.test(s)) {
          s += (s.includes("?") ? "&" : "?") + "size=40";
        }
      }
      urls.push(s);
    };
    const rawId = toolRawId(toolOrNode);
    const file = safeIconFilename(rawId);
    // Known local WebP first, same-origin and tiny
    if (file && hasLocalIconFlag(toolOrNode)) {
      push("doc/tool-icons/" + file + ".webp");
    }
    if (!localOnly && (allowRemote || allowRemoteIcons) && !hasLocalIconFlag(toolOrNode)) {
      const pageUrl = String(
        (toolOrNode && (toolOrNode.u || toolOrNode.url)) || ""
      );
      if (/github\.com\//i.test(pageUrl)) {
        try {
          const owner = new URL(pageUrl).pathname.split("/").filter(Boolean)[0];
          if (owner) push("https://github.com/" + owner + ".png?size=40");
        } catch (_) {
          /* ignore */
        }
      }
      const host = hostFromTool(toolOrNode);
      if (host) {
        // One fast remote source, avoid multi-CDN cascades
        push(
          "https://www.google.com/s2/favicons?domain=" +
            encodeURIComponent(host) +
            "&sz=64"
        );
      }
    }
    return urls;
  }

  function trimIconCache() {
    if (iconCache.size <= ICON_CACHE_MAX) return;
    const victims = [];
    for (const [id, entry] of iconCache) {
      if (entry && (entry.status === "ready" || entry.status === "letter")) {
        const node = nodeById.get(id);
        if (
          !node ||
          node.visible === false ||
          !worldInViewport(node.x, node.y, 80 / transform.k)
        ) {
          victims.push(id);
        }
      }
      if (victims.length >= iconCache.size - ICON_CACHE_MAX + 24) break;
    }
    for (const id of victims) iconCache.delete(id);
  }

  function iconUrlFor(toolOrNode) {
    const list = iconCandidatesFor(toolOrNode);
    return list[0] || "";
  }

  function hashHue(text) {
    let h = 0;
    const s = String(text || "");
    for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h) % 360;
  }

  function letterAvatarFor(node) {
    const canvasEl = document.createElement("canvas");
    canvasEl.width = 64;
    canvasEl.height = 64;
    const c = canvasEl.getContext("2d");
    if (!c) return null;
    const label = String(node.label || node.domain || node.toolId || "?").trim();
    const match = label.match(/[a-z0-9]/i);
    const ch = match ? match[0].toUpperCase() : "?";
    const hue = hashHue(node.id || label);
    c.fillStyle = "hsl(" + hue + " 38% 44%)";
    c.beginPath();
    c.arc(32, 32, 32, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#ffffff";
    c.font = "600 30px Sora, Segoe UI, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(ch, 32, 34);
    return canvasEl;
  }

  function scheduleIconRender() {
    if (iconRenderScheduled) return;
    iconRenderScheduled = true;
    requestAnimationFrame(() => {
      iconRenderScheduled = false;
      scheduleRender();
    });
  }

  function worldInViewport(x, y, pad) {
    const margin = pad != null ? pad : 48 / transform.k;
    const left = (-transform.x) / transform.k - margin;
    const top = (-transform.y) / transform.k - margin;
    const right = (width - transform.x) / transform.k + margin;
    const bottom = (height - transform.y) / transform.k + margin;
    return x >= left && x <= right && y >= top && y <= bottom;
  }

  function atlasHit(node) {
    if (!atlasReady || !atlasImg || !node) return null;
    const raw = toolRawId(node);
    return atlasMap.get(raw) || null;
  }

  function stampAllAtlasIcons() {
    if (!atlasReady || !atlasImg || !nodes.length) return 0;
    let stamped = 0;
    for (const n of nodes) {
      if (n.type !== "tool") continue;
      if (!atlasHit(n)) continue;
      const existing = iconCache.get(n.id);
      if (
        existing &&
        (existing.status === "ready" ||
          existing.status === "loading" ||
          existing.status === "pending")
      ) {
        continue;
      }
      iconCache.set(n.id, {
        status: "atlas",
        img: atlasImg,
        url: "",
        candidates: [],
        attempt: 0,
      });
      stamped += 1;
    }
    if (stamped) scheduleIconRender();
    return stamped;
  }

  function queueIconId(id, urgent, preferLocal) {
    if (iconQueued.has(id)) return;
    iconQueued.add(id);
    const q = preferLocal ? iconQueueLocal : iconQueueRemote;
    if (urgent) q.unshift(id);
    else q.push(id);
  }

  function enqueueToolIcon(node, urgent) {
    if (!showIcons || !node || node.type !== "tool") return;
    const existing = iconCache.get(node.id);
    if (
      existing &&
      (existing.status === "ready" ||
        existing.status === "loading" ||
        existing.status === "atlas")
    ) {
      return;
    }
    // Atlas = instant, no network
    if (atlasHit(node)) {
      iconCache.set(node.id, {
        status: "atlas",
        img: atlasImg,
        url: "",
        candidates: [],
        attempt: 0,
      });
      scheduleIconRender();
      return;
    }
    const hasLocal = hasLocalIconFlag(node);
    // Letter only when we must wait on remote CDN
    if (!hasLocal && (!existing || !existing.img)) {
      const avatar = letterAvatarFor(node);
      iconCache.set(node.id, {
        status: "letter",
        img: avatar,
        url: "",
        candidates: [],
        attempt: 0,
      });
      scheduleIconRender();
    }
    const candidates = iconCandidatesFor(node, {
      allowRemote: !hasLocal,
      localOnly: hasLocal,
    });
    if (!candidates.length) return;
    if (iconQueued.has(node.id)) return;
    const cur = iconCache.get(node.id) || {};
    if (cur.failed) return;
    node.iconUrl = candidates[0] || "";
    iconCache.set(node.id, {
      status: "pending",
      img: cur.img || null,
      url: candidates[0] || "",
      candidates,
      attempt: 0,
      placeholder: cur.img || cur.placeholder || null,
      localFirst: hasLocal,
    });
    queueIconId(node.id, urgent, hasLocal || isLocalIconUrl(candidates[0]));
    pumpIconQueue();
  }

  function pumpIconQueue() {
    while (iconInFlight < ICON_MAX_INFLIGHT) {
      const id = iconQueueLocal.length
        ? iconQueueLocal.shift()
        : iconQueueRemote.shift();
      if (!id) break;
      iconQueued.delete(id);
      const node = nodeById.get(id);
      if (!node || node.type !== "tool") continue;
      const entry = iconCache.get(id);
      if (entry && (entry.status === "ready" || entry.status === "atlas")) {
        continue;
      }
      if (entry && entry.status === "loading") continue;
      startIconFetch(node);
    }
  }

  function finalizeLetterIcon(node) {
    const avatar = letterAvatarFor(node);
    iconCache.set(node.id, {
      status: "letter",
      img: avatar,
      url: "",
      candidates: [],
      attempt: 0,
      failed: true,
    });
    scheduleIconRender();
  }

  function startIconFetch(node) {
    let entry = iconCache.get(node.id);
    if (!entry) {
      const candidates = iconCandidatesFor(node, { allowRemote: true });
      entry = {
        status: "pending",
        img: null,
        url: candidates[0] || "",
        candidates,
        attempt: 0,
      };
      iconCache.set(node.id, entry);
    }
    const candidates = entry.candidates || iconCandidatesFor(node, { allowRemote: true });
    entry.candidates = candidates;
    const attempt = entry.attempt || 0;
    if (attempt >= candidates.length) {
      finalizeLetterIcon(node);
      return;
    }
    const url = candidates[attempt];
    entry.status = "loading";
    entry.url = url;
    entry.attempt = attempt;
    iconInFlight += 1;
    const gen = ++iconGen;
    entry.gen = gen;
    const img = new Image();
    // Local same-origin icons: sync decode path is fine and paints sooner
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      iconInFlight = Math.max(0, iconInFlight - 1);
      const cur = iconCache.get(node.id);
      if (!cur || cur.gen !== gen) {
        pumpIconQueue();
        return;
      }
      if (ok && img.naturalWidth >= 8) {
        cur.status = "ready";
        cur.img = img;
        trimIconCache();
        scheduleIconRender();
        pumpIconQueue();
        return;
      }
      cur.attempt = (cur.attempt || 0) + 1;
      if (cur.attempt >= (cur.candidates || []).length) {
        cur.failed = true;
        if (cur.placeholder || cur.img) {
          cur.status = "letter";
          if (!cur.img && cur.placeholder) cur.img = cur.placeholder;
          if (!cur.img) finalizeLetterIcon(node);
          else scheduleIconRender();
        } else {
          finalizeLetterIcon(node);
        }
        pumpIconQueue();
        return;
      }
      cur.status = "pending";
      const nextUrl = (cur.candidates || [])[cur.attempt];
      queueIconId(node.id, true, isLocalIconUrl(nextUrl));
      pumpIconQueue();
    };
    const timeoutMs = isLocalIconUrl(url)
      ? ICON_LOAD_TIMEOUT_LOCAL_MS
      : ICON_LOAD_TIMEOUT_REMOTE_MS;
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    img.onload = () => {
      // Skip decode() for local WebP, it delays first paint
      if (!isLocalIconUrl(url) && typeof img.decode === "function") {
        img
          .decode()
          .then(() => finish(true))
          .catch(() => finish(true));
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);
    img.src = url;
  }

  function getReadyIcon(node) {
    if (!node) return null;
    // Atlas may be ready even before enqueue
    if (atlasHit(node) && atlasImg) {
      return { status: "atlas", img: atlasImg };
    }
    const entry = iconCache.get(node.id);
    if (entry && entry.img) {
      // Keep showing letter/placeholder while a better icon loads
      return entry;
    }
    return null;
  }

  function strokeIcon(x, y, radius, alpha) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(24, 24, 27, 0.14)";
    ctx.lineWidth = 1 / transform.k;
    ctx.globalAlpha = alpha;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function iconScreenPx(radius) {
    return radius * 2 * Math.max(0.2, transform.k);
  }

  function sharpReadyImage(node) {
    const entry = iconCache.get(node.id);
    if (!entry || entry.status !== "ready" || !entry.img) return null;
    const img = entry.img;
    if (img.complete === false) return null;
    if ((img.naturalWidth || 0) < 32) return null;
    return img;
  }

  function requestSharpIcon(node) {
    if (!showIcons || !node || node.type !== "tool" || !hasLocalIconFlag(node)) return;
    const existing = iconCache.get(node.id);
    if (existing && (existing.status === "loading" || existing.status === "pending")) return;
    if (
      existing &&
      existing.status === "ready" &&
      existing.img &&
      (existing.img.naturalWidth || 0) >= 32
    ) {
      return;
    }
    if (existing && existing.failed) return;
    if (iconQueued.has(node.id)) return;
    const candidates = iconCandidatesFor(node, { localOnly: true });
    if (!candidates.length) return;
    iconCache.set(node.id, {
      status: "pending",
      img: null,
      url: candidates[0] || "",
      candidates,
      attempt: 0,
      localFirst: true,
    });
    queueIconId(node.id, true, true);
    pumpIconQueue();
  }

  function drawSharpIcon(img, x, y, radius, alpha) {
    const size = radius * 2;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, x - radius, y - radius, size, size);
    ctx.restore();
    strokeIcon(x, y, radius, alpha);
  }

  function drawToolIcon(node, x, y, radius, alpha) {
    const size = radius * 2;
    const cell = atlasHit(node);
    if (iconScreenPx(radius) >= 12) {
      const sharp = sharpReadyImage(node);
      if (sharp) {
        drawSharpIcon(sharp, x, y, radius, alpha);
        return true;
      }
      requestSharpIcon(node);
    }
    if (cell && roundAtlas) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.globalAlpha = alpha;
      ctx.drawImage(
        roundAtlas,
        cell.x,
        cell.y,
        atlasCell,
        atlasCell,
        x - radius,
        y - radius,
        size,
        size
      );
      strokeIcon(x, y, radius, alpha);
      return true;
    }
    const entry = getReadyIcon(node);
    if (!entry || !entry.img) return false;
    const img = entry.img;
    if (img.complete === false) return false;
    if (img.naturalWidth != null && img.naturalWidth < 1 && !img.width) {
      return false;
    }
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.clip();
    if (cell) {
      ctx.drawImage(
        img,
        cell.x,
        cell.y,
        atlasCell,
        atlasCell,
        x - radius,
        y - radius,
        size,
        size
      );
    } else {
      ctx.drawImage(img, x - radius, y - radius, size, size);
    }
    ctx.restore();
    strokeIcon(x, y, radius, alpha);
    return true;
  }

  // Circle-cut the atlas at its real cell size. No downscale, so the
  // overview icons stay as sharp as the source artwork.
  function startRoundAtlas() {
    if (!atlasImg || roundAtlas || roundAtlasBuilding) return;
    const srcW = atlasImg.naturalWidth || atlasImg.width;
    const srcH = atlasImg.naturalHeight || atlasImg.height;
    if (!srcW || !srcH || !atlasCell) return;
    roundAtlasBuilding = true;
    roundCell = atlasCell;
    const sc = atlasCell;
    const cols = atlasCols;
    const rows = Math.max(1, Math.ceil(srcH / sc));
    const canvas = document.createElement("canvas");
    canvas.width = srcW;
    canvas.height = srcH;
    const c = canvas.getContext("2d", { alpha: true });
    if (!c) {
      roundAtlasBuilding = false;
      return;
    }
    c.imageSmoothingEnabled = false;
    c.drawImage(atlasImg, 0, 0);
    const mask = document.createElement("canvas");
    mask.width = srcW;
    mask.height = srcH;
    const m = mask.getContext("2d");
    if (!m) {
      roundAtlasBuilding = false;
      return;
    }
    let row = 0;
    const rowsPerFrame = 8;
    const step = () => {
      const end = Math.min(rows, row + rowsPerFrame);
      const rad = sc * 0.5 - 0.5;
      for (; row < end; row += 1) {
        const cy = row * sc + sc * 0.5;
        for (let col = 0; col < cols; col += 1) {
          m.beginPath();
          m.arc(col * sc + sc * 0.5, cy, rad, 0, Math.PI * 2);
          m.fill();
        }
      }
      if (row < rows) {
        requestAnimationFrame(step);
        return;
      }
      c.globalCompositeOperation = "destination-in";
      c.drawImage(mask, 0, 0);
      c.globalCompositeOperation = "source-over";
      roundAtlas = canvas;
      roundAtlasBuilding = false;
      scheduleRender();
    };
    requestAnimationFrame(step);
  }

  function needsIconUpgrade(node) {
    if (!node || node.type !== "tool") return false;
    if (atlasHit(node)) return false;
    const entry = iconCache.get(node.id);
    if (!entry) return true;
    if (entry.status === "ready" || entry.status === "atlas") return false;
    if (entry.status === "loading" || entry.status === "pending") return false;
    if (entry.failed) return false;
    // Letter placeholders should still upgrade to real favicons
    return entry.status === "letter" || !entry.img;
  }

  function prefetchVisibleIcons() {
    if (!showIcons) return;
    let budget = ICON_MAX_INFLIGHT * 8;
    const urgent =
      hovered && hovered.type === "tool"
        ? hovered
        : draggingNode && draggingNode.type === "tool"
          ? draggingNode
          : null;
    if (urgent) enqueueToolIcon(urgent, true);
    // Pass 1: local / atlas only
    for (const n of nodes) {
      if (budget <= 0) break;
      if (n.type !== "tool" || n.visible === false) continue;
      if (nodeAppear(n) < 0.12 || nodeAlpha(n) < 0.1) continue;
      if (!worldInViewport(n.x, n.y, 96 / transform.k)) continue;
      if (iconQueued.has(n.id)) continue;
      if (!needsIconUpgrade(n)) continue;
      if (!(atlasHit(n) || hasLocalIconFlag(n))) continue;
      enqueueToolIcon(n, false);
      budget -= 1;
    }
    // Pass 2: remotes for leftovers
    for (const n of nodes) {
      if (budget <= 0) break;
      if (n.type !== "tool" || n.visible === false) continue;
      if (nodeAppear(n) < 0.15 || nodeAlpha(n) < 0.12) continue;
      if (!worldInViewport(n.x, n.y, 64 / transform.k)) continue;
      if (iconQueued.has(n.id)) continue;
      if (!needsIconUpgrade(n)) continue;
      enqueueToolIcon(n, false);
      budget -= 1;
    }
  }

  function warmAllVisibleIcons() {
    if (!showIcons) return;
    stampAllAtlasIcons();
    // Only fetch leftovers the atlas doesn't cover
    for (const n of nodes) {
      if (n.type !== "tool" || n.visible === false) continue;
      const existing = iconCache.get(n.id);
      if (
        existing &&
        (existing.status === "atlas" ||
          existing.status === "ready" ||
          existing.status === "loading")
      ) {
        continue;
      }
      if (atlasHit(n)) continue;
      enqueueToolIcon(n, hasLocalIconFlag(n));
    }
  }

  async function loadOverviewAtlas() {
    try {
      const res = await fetch("doc/tool-icons/overview-atlas.json?v=3", {
        cache: "force-cache",
      });
      if (!res.ok) return;
      const data = await res.json();
      atlasCell = Number(data.cell) || 24;
      atlasCols = Math.max(1, Number(data.cols) || 1);
      atlasMap.clear();
      // Compact format: ids[] → position from index
      if (Array.isArray(data.ids)) {
        for (let i = 0; i < data.ids.length; i++) {
          const tid = data.ids[i];
          if (!tid) continue;
          atlasMap.set(String(tid), {
            x: (i % atlasCols) * atlasCell,
            y: Math.floor(i / atlasCols) * atlasCell,
          });
        }
      } else {
        const map = data.map || {};
        for (const key of Object.keys(map)) {
          const xy = map[key];
          if (Array.isArray(xy) && xy.length >= 2) {
            atlasMap.set(key, { x: xy[0] | 0, y: xy[1] | 0 });
          }
        }
      }
      await new Promise((resolve) => {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => {
          atlasImg = img;
          atlasReady = true;
          stampAllAtlasIcons();
          startRoundAtlas();
          resolve();
        };
        img.onerror = () => resolve();
        img.src = "doc/tool-icons/overview-atlas.webp?v=3";
      });
    } catch (_) {
      /* optional */
    }
  }

  async function loadLocalIconManifest() {
    // L flags on tools cover ~90% now, skip the 400KB+ manifest
    // unless we somehow have zero local markers after tools load.
    return;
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
    return normalize([tool.n, tool.d, tool.t, tool.s].join(" "));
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

  function priceLabel(price) {
    const p = String(price || "").toLowerCase();
    if (!p || p === "free") return "Free";
    if (p === "freemium") return "Freemium";
    return p.charAt(0).toUpperCase() + p.slice(1);
  }

  function setCatInfoVisible(visible) {
    if (!catInfoEl) return;
    catInfoEl.classList.toggle("is-hidden", !visible);
    catInfoEl.setAttribute("aria-hidden", visible ? "false" : "true");
  }

  function topRankedTools(slug) {
    const hub = nodeById.get(categoryId(slug));
    const meta = categoryMetaBySlug.get(slug) || {};
    const listed = ((hub && hub.top3) || meta.top3 || [])
      .filter((t) => t && t.n)
      .slice(0, 3);
    if (listed.length) return listed;
    return filteredToolList(toolsForCategorySlug(slug))
      .slice()
      .sort(
        (a, b) =>
          (a.r || 99) - (b.r || 99) ||
          String(a.n).localeCompare(String(b.n))
      )
      .slice(0, 3);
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
      const names = ranked.map((t) => t.n).filter(Boolean);
      let sentence = "Browse free tools linked in this category.";
      if (names.length === 1) sentence = "Highlights include " + names[0] + ".";
      else if (names.length === 2) {
        sentence = "Highlights include " + names[0] + " and " + names[1] + ".";
      } else if (names.length > 2) {
        sentence =
          "Highlights include " +
          names.slice(0, -1).join(", ") +
          ", and " +
          names[names.length - 1] +
          ".";
      }
      catInfoBlurbEl.hidden = false;
      catInfoBlurbEl.textContent = sentence;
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
    input.checked = !input.checked;
    input.setAttribute("aria-checked", input.checked ? "true" : "false");
    syncKindFilterState();
    writeGraphSettings();
    applyKindFilters({ animateCamera: true, prevKinds });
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
      toolTipDescEl.textContent =
        node.desc || node.domain || hostFromTool(node) || "";
    }
    if (toolTipTagsEl) {
      const tags = [
        kindLabel(node.kind),
        priceLabel(node.price),
        node.categoryName || "",
        node.domain || "",
      ].filter(Boolean);
      toolTipTagsEl.replaceChildren(
        ...tags.map((label) => {
          const el = document.createElement("span");
          el.className = "graph-tool-tip-tag";
          el.textContent = label;
          return el;
        })
      );
    }
    toolTipEl.classList.remove("is-hidden");
    toolTipEl.setAttribute("aria-hidden", "false");
    positionToolTip(clientX, clientY);
  }

  function toolAllowedByKinds(toolOrNode, kinds) {
    if (!kinds || !kinds.size) return true;
    return kinds.has(toolKind(toolOrNode));
  }

  function toolKindAllowed(toolOrNode) {
    return toolAllowedByKinds(toolOrNode, activeKinds);
  }

  function categoryAllowedByKinds(slug, kinds) {
    if (!kinds || !kinds.size) return true;
    return toolsForCategorySlug(slug).some((t) => toolAllowedByKinds(t, kinds));
  }

  function nodeAllowedByKinds(node, kinds) {
    if (!node) return false;
    if (node.type === "tool") return toolAllowedByKinds(node, kinds);
    if (node.type === "category") return categoryAllowedByKinds(node.slug, kinds);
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
      desc: "",
      descLong: "",
      price: "",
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
    categoryMetaBySlug.clear();
    overviewToolIdsBySlug.clear();

    for (const tool of tools) {
      if (!tool || !tool.s || !tool.id) continue;
      const list = toolsBySlug.get(tool.s) || [];
      list.push(tool);
      toolsBySlug.set(tool.s, list);
    }

    const validCats = categories.filter((cat) => cat && cat.slug);
    for (const cat of validCats) {
      categoryMetaBySlug.set(cat.slug, cat);
    }

    // Desktop: roughly one viewport. Mobile: nearly one screen, slight overflow to pan.
    const vw = Math.max(360, window.innerWidth || 1200);
    const vh = Math.max(480, window.innerHeight || 800);
    const spreadMul = isMobile ? (isLandscapeCompact ? 1.05 : 1.12) : 0.92;
    layoutSpreadX = vw * spreadMul;
    layoutSpreadY = vh * (isMobile ? 1.05 : 0.88);
    SOFT_BOUND = Math.max(
      SOFT_BOUND,
      Math.hypot(layoutSpreadX, layoutSpreadY) * 1.35
    );
    const hole = layoutHoleAmount();

    validCats.forEach((cat, index) => {
      const list = toolsForCategorySlug(cat.slug);
      const count = cat.count || list.length;
      const layoutUnit = Math.sqrt((index + 0.5) / validCats.length);
      const angle = index * GOLDEN_ANGLE;
      const t = hole + (1 - hole) * layoutUnit;
      const hx = Math.cos(angle) * t * layoutSpreadX;
      const hy = Math.sin(angle) * t * layoutSpreadY;

      const hub = {
        id: categoryId(cat.slug),
        type: "category",
        label: cat.name || cat.slug,
        slug: cat.slug,
        count,
        domain: cat.domain || "",
        icon: cat.icon || "",
        top3: Array.isArray(cat.top3) ? cat.top3 : [],
        search: normalize([cat.name, cat.slug].join(" ")),
        r: hubRadius(count),
        visible: true,
        layoutAngle: angle,
        layoutUnit,
        x: hx,
        y: hy,
        homeX: hx,
        homeY: hy,
        originX: hx,
        originY: hy,
        vx: 0,
        vy: 0,
      };
      nodes.push(hub);
      nodeById.set(hub.id, hub);
    });

    // Each hub is its own framework, tools link only to their category
    ensureOverviewToolsVisible();
  }

  function placeExtraToolsNearHub(slug) {
    spreadFocusCluster(slug);
  }

  function isolateFocusCluster(slug) {
    for (const node of nodes) {
      if (node.type === "category") {
        node.visible = node.slug === slug && categoryHasAllowedTools(slug);
        continue;
      }
      node.visible =
        nodeMatchesSlug(node, slug) && toolKindAllowed(node);
    }
  }

  function restoreOverviewVisibility() {
    for (const node of nodes) {
      if (node.type === "category") {
        node.visible = categoryHasAllowedTools(node.slug);
        if (node.originX != null) {
          node.homeX = node.originX;
          node.homeY = node.originY;
        }
      } else if (node.type === "tool") {
        node.visible = false;
      }
    }
    ensureOverviewToolsVisible();
  }

  // Compact cloud around the category. The camera frames a larger box than
  // this ring, so tools stay near the hub instead of stretching to the edges.
  function focusEllipseExtents(n) {
    const count = Math.max(1, Math.min(FOCUS_TOOLS_CAP, n | 0));
    const w = Math.max(360, width || window.innerWidth || 1200);
    const h = Math.max(480, height || window.innerHeight || 800);
    const t = Math.min(1, Math.sqrt(count / 48));
    const reach = (isMobile ? 0.16 : 0.17) + (isMobile ? 0.07 : 0.08) * t;
    const rx = w * reach;
    const ry = h * reach;
    const hole = Math.min(Math.min(rx, ry) * 0.38, 28 + Math.sqrt(count) * 2);
    return { rx, ry, hole, outer: Math.max(rx, ry) };
  }

  function focusSpreadTargets(slug) {
    const hub = nodeById.get(categoryId(slug));
    if (!hub) return null;
    // Stay on the hub's live dive position, never snap the category elsewhere
    const cx = hub.x;
    const cy = hub.y;
    const tools = nodes.filter(
      (n) =>
        n.type === "tool" &&
        n.visible !== false &&
        nodeMatchesSlug(n, slug)
    );
    const n = Math.max(1, tools.length);
    const { rx, ry, hole } = focusEllipseExtents(n);
    const holeT = Math.min(0.28, hole / Math.max(1, Math.min(rx, ry)));
    const targets = tools.map((tn, i) => {
      // Keep every tool in a band around the hub, not out at the corners
      const t = Math.sqrt((i + 0.5) / n);
      const angle = i * GOLDEN_ANGLE;
      const rad = holeT + t * (1 - holeT);
      return {
        node: tn,
        x: cx + Math.cos(angle) * rad * rx,
        y: cy + Math.sin(angle) * rad * ry,
      };
    });
    return { hub, cx, cy, tools, targets };
  }

  function seedToolsNearHub(slug) {
    const hub = nodeById.get(categoryId(slug));
    if (!hub) return;
    const tools = nodes.filter(
      (n) =>
        n.type === "tool" &&
        n.visible !== false &&
        nodeMatchesSlug(n, slug)
    );
    tools.forEach((tn, i) => {
      const ang = i * GOLDEN_ANGLE;
      const ring = 24 + (i % 6) * 7;
      const nearX = hub.x + Math.cos(ang) * ring;
      const nearY = hub.y + Math.sin(ang) * ring;
      if (
        !Number.isFinite(tn.x) ||
        !Number.isFinite(tn.y) ||
        Math.hypot(tn.x - hub.x, tn.y - hub.y) > 220
      ) {
        tn.x = nearX;
        tn.y = nearY;
      }
      tn.vx = 0;
      tn.vy = 0;
    });
  }

  function spreadFocusCluster(slug) {
    const pack = focusSpreadTargets(slug);
    if (!pack) return;
    pack.hub.homeX = pack.cx;
    pack.hub.homeY = pack.cy;
    for (const t of pack.targets) {
      t.node.homeX = t.x;
      t.node.homeY = t.y;
      t.node.x = t.x;
      t.node.y = t.y;
      t.node.vx = 0;
      t.node.vy = 0;
    }
  }

  // d3 caches link length and home coordinates when the force is created.
  // Re-read them after focus homes change, or the bloom snaps back to the hub.
  function syncFocusForceTargets() {
    if (!simulation) return;
    const homeX = simulation.force("homeX");
    const homeY = simulation.force("homeY");
    if (homeX && typeof homeX.x === "function") {
      homeX.x((d) => (d.homeX != null ? d.homeX : d.x));
    }
    if (homeY && typeof homeY.y === "function") {
      homeY.y((d) => (d.homeY != null ? d.homeY : d.y));
    }
    const link = simulation.force("link");
    if (link && typeof link.distance === "function") {
      link.distance(link.distance());
    }
  }

  function animateFocusSpread(slug, animToken, onDone) {
    revealCategoryInfo(slug, animToken);
    const pack = focusSpreadTargets(slug);
    if (!pack) {
      if (onDone) onDone();
      return;
    }

    pack.hub.homeX = pack.cx;
    pack.hub.homeY = pack.cy;
    pack.hub.fx = pack.cx;
    pack.hub.fy = pack.cy;
    pack.hub.appear = 1;

    const starts = [];
    let maxDist = 1;
    const dists = [];
    for (let i = 0; i < pack.targets.length; i += 1) {
      const t = pack.targets[i];
      t.node.homeX = t.x;
      t.node.homeY = t.y;
      const dx = t.x - pack.cx;
      const dy = t.y - pack.cy;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist > maxDist) maxDist = dist;
      dists.push(dist);
      const startR = dist * 0.58;
      const sx = pack.cx + (dx / dist) * startR;
      const sy = pack.cy + (dy / dist) * startR;
      t.node.x = sx;
      t.node.y = sy;
      t.node.vx = 0;
      t.node.vy = 0;
      t.node.appear = 0;
      starts.push({ x: sx, y: sy });
    }
    syncFocusForceTargets();
    if (simulation) wakeSimulation(0.02, 0.02);

    const dur = 1100;
    const startedAt = performance.now();

    function frame(now) {
      if (animToken !== focusAnimToken) {
        pack.hub.fx = null;
        pack.hub.fy = null;
        return;
      }
      const u = Math.min(1, (now - startedAt) / dur);
      for (let i = 0; i < pack.targets.length; i += 1) {
        const t = pack.targets[i];
        const s = starts[i];
        const delay = (dists[i] / maxDist) * 0.22;
        const local =
          delay >= 1 ? 0 : Math.min(1, Math.max(0, (u - delay) / (1 - delay)));
        const e = d3.easeCubicInOut(local);
        t.node.x = s.x + (t.x - s.x) * e;
        t.node.y = s.y + (t.y - s.y) * e;
        t.node.vx = 0;
        t.node.vy = 0;
        t.node.appear = e;
      }
      scheduleRender();
      if (u < 1) {
        requestAnimationFrame(frame);
        return;
      }
      for (let i = 0; i < pack.targets.length; i += 1) {
        const t = pack.targets[i];
        t.node.x = t.x;
        t.node.y = t.y;
        t.node.appear = 1;
        t.node.vx = 0;
        t.node.vy = 0;
      }
      pack.hub.fx = null;
      pack.hub.fy = null;
      if (simulation) wakeSimulation(0.08, LIVE_ALPHA);
      if (onDone) onDone();
    }

    requestAnimationFrame(frame);
  }

  function focusedToolCount() {
    if (!focusedSlug) return 0;
    return nodes.filter(
      (n) =>
        n.type === "tool" &&
        n.visible !== false &&
        nodeMatchesSlug(n, focusedSlug)
    ).length;
  }

  function expandFocusedTools(slug) {
    const list = filteredToolList(toolsForCategorySlug(slug));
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
      if (node.type !== "tool" || !nodeMatchesSlug(node, slug)) continue;
      // Virtual shelves share nodes with home categories, only hide extras
      // that were expanded for this focus and aren't in any overview sample.
      if (keep.has(node.id)) {
        node.visible = true;
        continue;
      }
      let inOtherOverview = false;
      for (const [otherSlug, ids] of overviewToolIdsBySlug) {
        if (otherSlug === slug) continue;
        if (ids.has(node.id)) {
          inOtherOverview = true;
          break;
        }
      }
      node.visible = inOtherOverview;
    }
  }

  function resetToolVisibilityForFilters() {
    overviewToolIdsBySlug.clear();
    searchRevealIds.clear();
    for (const node of nodes) {
      if (node.type === "tool") node.visible = false;
    }
  }

  function applyKindFilters({
    animateCamera = true,
    prevKinds = null,
  } = {}) {
    const keptFocus = focusedSlug;
    const keptQuery = searchQuery;
    const prev =
      prevKinds instanceof Set ? prevKinds : new Set(activeKinds);

    // Who was on-screen under the previous filter (for morph)
    const wasShown = new Set();
    for (const n of nodes) {
      if (nodeAppear(n) < 0.04) continue;
      if (!nodeAllowedByKinds(n, prev)) continue;
      if (n.type === "tool" && n.visible === false) continue;
      if (keptFocus && !nodeMatchesSlug(n, keptFocus)) continue;
      wasShown.add(n.id);
    }

    resetToolVisibilityForFilters();
    ensureOverviewToolsVisible();
    if (keptFocus) {
      focusedSlug = keptFocus;
      isolateFocusCluster(keptFocus);
      expandFocusedTools(keptFocus);
      spreadFocusCluster(keptFocus);
    }
    if (keptQuery) {
      updateSearch(keptQuery);
      return;
    }

    const leaving = [];
    const entering = [];
    for (const n of nodes) {
      let nowShown = false;
      if (keptFocus) {
        nowShown =
          nodeMatchesSlug(n, keptFocus) &&
          n.visible !== false &&
          nodeAllowedByKinds(n, activeKinds);
      } else if (n.type === "category") {
        nowShown = nodeAllowedByKinds(n, activeKinds);
      } else if (n.type === "tool") {
        nowShown =
          n.visible !== false && nodeAllowedByKinds(n, activeKinds);
      }
      const was = wasShown.has(n.id);
      if (was && !nowShown) {
        // Keep drawable while we randomly despawn
        n.visible = true;
        if (n.appear == null || n.appear < 0.2) n.appear = 1;
        leaving.push(n);
      } else if (!was && nowShown) {
        n.appear = 0;
        entering.push(n);
      } else if (nowShown) {
        n.appear = 1;
      } else {
        n.appear = 0;
      }
    }

    restartSimulation();
    if (keptFocus) {
      window.setTimeout(() => cameraToCluster(keptFocus), 180);
    } else if (animateCamera) {
      defaultCamera({ animate: true, duration: 900 });
    }

    startKindFilterMorph(leaving, entering, () => {
      for (const n of leaving) {
        const keep =
          keptFocus
            ? nodeMatchesSlug(n, keptFocus) &&
              nodeAllowedByKinds(n, activeKinds)
            : nodeAllowedByKinds(n, activeKinds) &&
              (n.type !== "tool" || n.visible !== false);
        if (!keep) {
          if (n.type === "tool" && !keptFocus) n.visible = false;
          if (keptFocus && !nodeMatchesSlug(n, keptFocus)) n.visible = false;
          if (
            n.type === "tool" &&
            keptFocus &&
            nodeMatchesSlug(n, keptFocus) &&
            !nodeAllowedByKinds(n, activeKinds)
          ) {
            n.visible = false;
          }
          n.appear = 0;
        } else {
          n.appear = 1;
        }
      }
      for (const n of entering) n.appear = 1;
      scheduleRender();
    });
    scheduleRender();
  }

  function ensureOverviewToolsVisible() {
    for (const [slug] of categoryMetaBySlug) {
      const hub = nodeById.get(categoryId(slug));
      if (!hub) continue;
      if (!categoryHasAllowedTools(slug)) continue;
      const list = toolsForCategorySlug(slug);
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

  function categoryHasAllowedTools(slug) {
    return categoryAllowedByKinds(slug, activeKinds);
  }

  function nodeAppear(node) {
    if (node.appear == null) return 1;
    return Math.max(0, Math.min(1, node.appear));
  }

  function nodeAlpha(node) {
    if (searchQuery) {
      if (!matchIds.size) return 0;
      // Exact tool hits only, parent hubs stay soft for context, nothing else
      if (matchIds.has(node.id)) return 1;
      if (node.type === "category" && matchSlugs.has(node.slug)) return 0.4;
      return 0;
    }
    if (focusedSlug) {
      if (!nodeMatchesSlug(node, focusedSlug)) return 0;
      if (node.type === "tool" && !toolKindAllowed(node)) return 0;
      if (node.type === "category" && !categoryHasAllowedTools(node.slug)) return 0;
      return 1;
    }
    // Kind filters animate via appear, don't hard-cut mid-morph
    if (node.type === "tool" && !toolKindAllowed(node)) {
      return nodeAppear(node) > 0.02 ? 1 : 0;
    }
    if (node.type === "category" && !categoryHasAllowedTools(node.slug)) {
      return nodeAppear(node) > 0.02 ? 1 : 0;
    }
    return 1;
  }

  function shuffleInPlace(list) {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function easeInBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return c3 * t * t * t - c1 * t * t;
  }

  function startFocusDespawn(keepSlug, onDone) {
    const token = ++introToken;
    for (const n of nodes) {
      if (!nodeMatchesSlug(n, keepSlug)) continue;
      if (n.type === "tool" && !toolKindAllowed(n)) {
        n.appear = 0;
        n.visible = false;
        continue;
      }
      if (n.type === "category" && !categoryHasAllowedTools(n.slug)) {
        n.appear = 0;
        continue;
      }
      n.appear = 1;
    }
    const others = shuffleInPlace(
      nodes.filter(
        (n) =>
          n.visible !== false &&
          !nodeMatchesSlug(n, keepSlug) &&
          nodeAppear(n) > 0.02 &&
          nodeAllowedByKinds(n, activeKinds)
      )
    );

    introActive = true;
    const wave = isMobile ? 720 : 920;
    const dur = 300;
    const stagger = others.length > 1 ? wave / others.length : 0;
    const startedAt = performance.now();

    function frame(now) {
      if (token !== introToken) return;
      const elapsed = now - startedAt;
      let pending = false;

      for (let i = 0; i < others.length; i += 1) {
        const local = (elapsed - i * stagger) / dur;
        if (local < 0) {
          pending = true;
          continue;
        }
        if (local >= 1) {
          others[i].appear = 0;
          continue;
        }
        others[i].appear = Math.max(0, 1 - d3.easeCubicInOut(local));
        pending = true;
      }

      scheduleRender();
      if (pending) {
        requestAnimationFrame(frame);
        return;
      }
      if (token !== introToken) return;
      introActive = false;
      if (typeof onDone === "function") onDone();
    }

    if (!others.length) {
      introActive = false;
      if (typeof onDone === "function") onDone();
      return;
    }

    requestAnimationFrame(frame);
  }

  function startIntroReveal() {
    const token = ++introToken;
    const hubs = shuffleInPlace(
      nodes.filter((n) => n.type === "category" && n.visible !== false)
    );
    const tools = shuffleInPlace(
      nodes.filter((n) => n.type === "tool" && n.visible !== false)
    );

    for (const n of nodes) n.appear = 0;
    introActive = true;

    const hubWave = isMobile ? 900 : 1100;
    const toolWave = isMobile ? 1000 : 1300;
    const hubDur = 460;
    const toolDur = 340;
    const hubStagger = hubs.length > 1 ? hubWave / hubs.length : 0;
    const toolStagger = tools.length > 1 ? toolWave / tools.length : 0;
    // Tools begin once categories are partly on screen
    const toolDelay = hubWave * 0.42 + 120;
    const startedAt = performance.now();

    function frame(now) {
      if (token !== introToken) return;
      const elapsed = now - startedAt;
      let pending = false;

      for (let i = 0; i < hubs.length; i += 1) {
        const local = (elapsed - i * hubStagger) / hubDur;
        if (local < 0) {
          hubs[i].appear = 0;
          pending = true;
          continue;
        }
        if (local >= 1) {
          hubs[i].appear = 1;
          continue;
        }
        hubs[i].appear = easeOutBack(local);
        pending = true;
      }

      for (let i = 0; i < tools.length; i += 1) {
        const local = (elapsed - (toolDelay + i * toolStagger)) / toolDur;
        if (local < 0) {
          tools[i].appear = 0;
          pending = true;
          continue;
        }
        if (local >= 1) {
          tools[i].appear = 1;
          continue;
        }
        tools[i].appear = easeOutBack(local);
        pending = true;
      }

      scheduleRender();
      if (pending) {
        requestAnimationFrame(frame);
        return;
      }
      if (token !== introToken) return;
      introActive = false;
      for (const n of nodes) n.appear = 1;
      scheduleRender();
    }

    requestAnimationFrame(frame);
  }

  function cancelIntroReveal() {
    introToken += 1;
    introActive = false;
  }

  function hideDisallowedNodes() {
    if (!activeKinds.size) return;
    for (const n of nodes) {
      if (nodeAllowedByKinds(n, activeKinds)) continue;
      n.appear = 0;
      if (n.type === "tool") n.visible = false;
    }
  }

  // Randomized smooth despawn + bloom when kind toggles change
  function startKindFilterMorph(leaving, entering, onDone) {
    const token = ++introToken;
    const outList = shuffleInPlace(leaving.slice());
    const inList = shuffleInPlace(entering.slice());

    if (!outList.length && !inList.length) {
      if (typeof onDone === "function") onDone();
      return;
    }

    introActive = true;
    const outWave = isMobile ? 520 : 700;
    const inWave = isMobile ? 640 : 860;
    const outDur = 280;
    const inDur = 360;
    const outStagger = outList.length > 1 ? outWave / outList.length : 0;
    const inStagger = inList.length > 1 ? inWave / inList.length : 0;
    const inDelay = outList.length ? outWave * 0.28 : 0;
    const startedAt = performance.now();

    function frame(now) {
      if (token !== introToken) return;
      const elapsed = now - startedAt;
      let pending = false;

      for (let i = 0; i < outList.length; i += 1) {
        const local = (elapsed - i * outStagger) / outDur;
        if (local < 0) {
          pending = true;
          continue;
        }
        if (local >= 1) {
          outList[i].appear = 0;
          continue;
        }
        outList[i].appear = Math.max(0, 1 - easeInBack(local));
        pending = true;
      }

      for (let i = 0; i < inList.length; i += 1) {
        const local = (elapsed - (inDelay + i * inStagger)) / inDur;
        if (local < 0) {
          inList[i].appear = 0;
          pending = true;
          continue;
        }
        if (local >= 1) {
          inList[i].appear = 1;
          continue;
        }
        inList[i].appear = easeOutBack(Math.min(1, local));
        pending = true;
      }

      scheduleRender();
      if (pending) {
        requestAnimationFrame(frame);
        return;
      }
      if (token !== introToken) return;
      introActive = false;
      if (typeof onDone === "function") onDone();
    }

    requestAnimationFrame(frame);
  }

  function linkAlpha(s, t) {
    return Math.min(nodeAlpha(s), nodeAlpha(t));
  }

  function viewportSize() {
    const vv = window.visualViewport;
    if (vv && vv.width && vv.height) {
      return {
        w: Math.max(1, Math.round(vv.width)),
        h: Math.max(1, Math.round(vv.height)),
      };
    }
    return {
      w: Math.max(1, window.innerWidth || 1),
      h: Math.max(1, window.innerHeight || 1),
    };
  }

  function resize() {
    const prevW = width;
    const prevH = height;
    refreshDeviceFlags();
    const size = viewportSize();
    width = size.w;
    height = size.h;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Keep the same world point in the middle when the window changes size
    if (
      zoomBehavior &&
      prevW > 1 &&
      prevH > 1 &&
      (prevW !== width || prevH !== height)
    ) {
      const next = d3.zoomIdentity
        .translate(
          transform.x + (width - prevW) / 2,
          transform.y + (height - prevH) / 2
        )
        .scale(transform.k);
      d3.select(canvas).call(zoomBehavior.transform, next);
    }
    needsRender = true;
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - transform.x - parallaxX) / transform.k,
      y: (sy - transform.y - parallaxY) / transform.k,
    };
  }

  function updateParallaxTargets() {
    if (!mouseOnStage || draggingNode || !PARALLAX_MAX || isCoarse) {
      targetParallaxX = 0;
      targetParallaxY = 0;
      return;
    }
    // Opposite of cursor so the graph gently leans with the mouse
    targetParallaxX = -mouseNormX * PARALLAX_MAX;
    targetParallaxY = -mouseNormY * PARALLAX_MAX;
  }

  function stepParallax() {
    const dx = targetParallaxX - parallaxX;
    const dy = targetParallaxY - parallaxY;
    if (Math.abs(dx) < 0.04 && Math.abs(dy) < 0.04) {
      parallaxX = targetParallaxX;
      parallaxY = targetParallaxY;
      return false;
    }
    parallaxX += dx * 0.1;
    parallaxY += dy * 0.1;
    return true;
  }

  function findNodeAt(sx, sy) {
    const p = screenToWorld(sx, sy);
    let best = null;
    let bestDist = Infinity;
    const hubPad = isCoarse || isMobile ? 22 : 14;
    const toolPad = isCoarse || isMobile ? 18 : 10;
    for (const node of visibleNodes()) {
      if (nodeAppear(node) < 0.45) continue;
      if (nodeAlpha(node) < 0.25) continue;
      const hitPad =
        (node.type === "category" ? hubPad : toolPad) / transform.k;
      const dist = Math.hypot(node.x - p.x, node.y - p.y);
      if (dist <= visualRadius(node) + hitPad && dist < bestDist) {
        best = node;
        bestDist = dist;
      }
    }
    return best;
  }

  function drawGrid() {
    const step = 48;
    const ox = (((transform.x + parallaxX * 0.35) % step) + step) % step;
    const oy = (((transform.y + parallaxY * 0.35) % step) + step) % step;
    ctx.save();
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = ox; x <= width + step; x += step) {
      ctx.moveTo(Math.floor(x) + 0.5, 0);
      ctx.lineTo(Math.floor(x) + 0.5, height);
    }
    for (let y = oy; y <= height + step; y += step) {
      ctx.moveTo(0, Math.floor(y) + 0.5);
      ctx.lineTo(width, Math.floor(y) + 0.5);
    }
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    needsRender = false;
    ctx.save();
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, height);
    drawGrid();
    ctx.translate(transform.x + parallaxX, transform.y + parallaxY);
    ctx.scale(transform.k, transform.k);

    // Category names: always on desktop; on mobile only when zoomed in enough
    // Tool names via toggle, search, focus, or close zoom
    // Suppress zoom-based tool labels while exiting so overview doesn't flash names
    const showToolLabels =
      showToolNames ||
      !!searchQuery ||
      (!!focusedSlug && !exitingFocus) ||
      (!exitingFocus &&
        !focusedSlug &&
        !focusPendingSlug &&
        transform.k >= (isMobile ? 1.85 : 1.7));
    const showCatLabels =
      !isMobile ||
      !!focusedSlug ||
      !!searchQuery ||
      transform.k >= 0.55;
    const labelPx = (focusedSlug && !exitingFocus ? 22 : 19) / transform.k;
    const viewPad = 48 / transform.k;
    const viewL = -transform.x / transform.k - viewPad;
    const viewT = -transform.y / transform.k - viewPad;
    const viewR = (width - transform.x) / transform.k + viewPad;
    const viewB = (height - transform.y) / transform.k + viewPad;
    const onScreen = (n) =>
      n.x >= viewL && n.x <= viewR && n.y >= viewT && n.y <= viewB;
    const vNodes = [];
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      if (n.visible === false) continue;
      if (!onScreen(n)) continue;
      if (nodeAlpha(n) <= 0.04) continue;
      vNodes.push(n);
    }

    for (const link of links) {
      const s = resolveEndpoint(link.source);
      const t = resolveEndpoint(link.target);
      if (!s || !t || s.visible === false || t.visible === false) continue;
      if (!onScreen(s) && !onScreen(t)) continue;
      const pop = Math.min(nodeAppear(s), nodeAppear(t));
      if (pop < 0.18) continue;
      const a = linkAlpha(s, t) * pop;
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
      const pop = nodeAppear(node);
      if (pop < 0.02) continue;
      const a = nodeAlpha(node) * Math.min(1, pop);
      if (a < 0.04) continue;
      const isHub = node.type === "category";
      // Icons replace the tool circle at the same radius (not oversized)
      const drawR = visualRadius(node) * Math.max(0.05, pop);
      let drewIcon = false;
      if (showIcons && !isHub && a > 0.2) {
        drewIcon = drawToolIcon(node, node.x, node.y, drawR, a);
      }
      if (!drewIcon) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, drawR, 0, Math.PI * 2);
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
      }

      if (hovered === node || draggingNode === node) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, drawR + 2.5 / transform.k, 0, Math.PI * 2);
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
      const pop = nodeAppear(node);
      if (pop < 0.55) continue;
      const a = nodeAlpha(node) * pop;
      if (a < 0.35) continue;
      const isHub = node.type === "category";
      if (isHub && !showCatLabels) continue;
      if (!isHub && !showToolLabels) continue;
      // In focus mode, only label the active cluster's tools
      if (!isHub && focusedSlug && !nodeMatchesSlug(node, focusedSlug))
        continue;
      const label = node.label;
      if (!label) continue;
      const maxLen = isHub ? 32 : 26;
      const text =
        label.length > maxLen ? label.slice(0, maxLen - 1) + "…" : label;
      ctx.globalAlpha = a * (isHub ? 1 : 0.92);
      ctx.fillStyle = a < 0.55 ? COLORS.labelDim : COLORS.label;
      ctx.fillText(
        text,
        node.x + visualRadius(node) * Math.max(0.05, pop) + 6 / transform.k,
        node.y
      );
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      n._px = n.x;
      n._py = n.y;
    }
  }

  function onSimTick() {
    if (draggingNode || introActive || exitingFocus || focusPendingSlug) {
      scheduleRender();
      return;
    }
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      if (n._px == null) {
        scheduleRender();
        return;
      }
      const dx = n.x - n._px;
      const dy = n.y - n._py;
      if (dx * dx + dy * dy > 0.36) {
        scheduleRender();
        return;
      }
    }
  }

  function scheduleRender() {
    needsRender = true;
    if (!rafRunning) {
      rafRunning = true;
      requestAnimationFrame(tickLoop);
    }
  }

  function tickLoop() {
    rafRunning = true;
    const parallaxMoved = stepParallax();
    const busy = needsRender || parallaxMoved || !!draggingNode || introActive;
    if (busy) draw();
    if (showIcons) {
      iconPrefetchTick += 1;
      if (iconPrefetchTick % 4 === 0) prefetchVisibleIcons();
    }
    if (
      busy ||
      iconInFlight > 0 ||
      iconQueueLocal.length > 0 ||
      iconQueueRemote.length > 0
    ) {
      requestAnimationFrame(tickLoop);
    } else {
      rafRunning = false;
    }
  }

  function unpinAll() {
    for (const node of nodes) {
      if (draggingNode && node === draggingNode) continue;
      node.fx = null;
      node.fy = null;
    }
  }

  // Soft lag tug, tools trail the hub instead of locking 1:1 with it
  function tugDragCluster(hub, dx, dy) {
    if (!hub || hub.type !== "category" || !hub.slug) return;
    if (!dx && !dy) return;
    const follow = 0.18;
    const fling = 0.12;
    for (const t of nodes) {
      if (t.type !== "tool" || t.slug !== hub.slug) continue;
      if (t.fx != null || t.fy != null) continue;
      t.x += dx * follow;
      t.y += dy * follow;
      t.vx = (t.vx || 0) + dx * fling;
      t.vy = (t.vy || 0) + dy * fling;
    }
  }

  // Gentle wall, keeps the floating graph from wandering forever off-screen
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

  function searchKeepoutWorld() {
    if (!searchWrap || searchWrap.classList.contains("is-hidden")) return null;
    if (searchDocked || focusedSlug || focusPendingSlug) return null;
    const rect = searchWrap.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    // Slight padding so labels clear the pill without a harsh wall
    const padX = 20;
    const padY = 16;
    const tl = screenToWorld(rect.left - padX, rect.top - padY);
    const br = screenToWorld(rect.right + padX, rect.bottom + padY);
    const minX = Math.min(tl.x, br.x);
    const maxX = Math.max(tl.x, br.x);
    const minY = Math.min(tl.y, br.y);
    const maxY = Math.max(tl.y, br.y);
    return {
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
      rx: Math.max(24, (maxX - minX) / 2),
      ry: Math.max(18, (maxY - minY) / 2),
    };
  }

  // Soft slide away from the search pill, velocity only, no hard snaps
  function forceSearchAvoid() {
    let simNodes = [];
    function force(alpha) {
      const zone = searchKeepoutWorld();
      if (!zone) return;
      const ease = Math.min(1, Math.max(0.04, alpha)) * 0.7;

      for (const d of simNodes) {
        if (draggingNode && d === draggingNode) continue;
        if (d.fx != null && d.fy != null) continue;

        const pad = d.r + 8;
        const nx = (d.x - zone.cx) / (zone.rx + pad);
        const ny = (d.y - zone.cy) / (zone.ry + pad);
        const inside = 1 - Math.hypot(nx, ny);
        if (inside <= 0) continue;

        let ang = Math.atan2(d.y - zone.cy, d.x - zone.cx);
        if (!Number.isFinite(ang) || (nx === 0 && ny === 0)) {
          ang = ((d.id.charCodeAt(d.id.length - 1) || 1) % 360) * (Math.PI / 180);
        }

        // Depth-squared so deep overlaps drift out faster, edges just ease away
        const slide = inside * inside * ease * 28;
        if (d.fx == null) d.vx += Math.cos(ang) * slide;
        if (d.fy == null) d.vy += Math.sin(ang) * slide;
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

  // Pull focused tools inward toward their ring around the category.
  // Stops at the home orbit so they don't collapse onto the hub.
  function forceHubPull() {
    let simNodes = [];
    function force(alpha) {
      if (!focusedSlug) return;
      let hub = null;
      for (const n of simNodes) {
        if (n.type === "category" && n.slug === focusedSlug) {
          hub = n;
          break;
        }
      }
      if (!hub) return;
      const gain = 0.045 * Math.max(alpha, 0.2);
      for (const d of simNodes) {
        if (d === hub || d.type !== "tool") continue;
        if (d.fx != null && d.fy != null) continue;
        const tx = Number.isFinite(d.homeX) ? d.homeX : hub.x;
        const ty = Number.isFinite(d.homeY) ? d.homeY : hub.y;
        const dx = tx - d.x;
        const dy = ty - d.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 2) continue;
        const accel = gain * Math.min(dist, 160);
        d.vx += (dx / dist) * accel;
        d.vy += (dy / dist) * accel;
      }
    }
    force.initialize = function (n) {
      simNodes = n;
    };
    return force;
  }

  function wakeSimulation(alpha, target) {
    if (!simulation) return;
    if (target != null) simulation.alphaTarget(target);
    if (alpha != null) simulation.alpha(alpha);
    // This d3 build's restart() only starts the clock. alpha() does not.
    simulation.restart();
  }

  function applyFocusForces() {
    if (!simulation) return;

    // Unlock nodes so they can collide / drift; soft "home" springs prevent a ball
    unpinAll();
    simulation.force("focusX", null);
    simulation.force("focusY", null);
    simulation.force("bounds", forceSoftBounds(SOFT_BOUND));
    simulation.force(
      "searchAvoid",
      focusedSlug || searchDocked ? null : forceSearchAvoid()
    );
    simulation.force("mouse", null);
    simulation.force("jitter", forceJitter(focusedSlug ? 4 : 6));

    if (focusedSlug) {
      const count = Math.max(1, focusedToolCount());
      const { outer } = focusEllipseExtents(count);
      const chargeTool = -32 - Math.sqrt(count) * 2.4;
      const collidePad = 18 + Math.min(16, Math.sqrt(count) * 1.3);
      // Soft homes hold the ring; still springy enough to feel after a pull
      simulation.force(
        "homeX",
        d3
          .forceX((d) => (d.homeX != null ? d.homeX : d.x))
          .strength((d) => (d.type === "category" ? 0.18 : 0.14))
      );
      simulation.force(
        "homeY",
        d3
          .forceY((d) => (d.homeY != null ? d.homeY : d.y))
          .strength((d) => (d.type === "category" ? 0.18 : 0.14))
      );
      simulation.force(
        "charge",
        d3
          .forceManyBody()
          .strength((d) => (d.type === "category" ? chargeTool * 1.15 : chargeTool))
          .distanceMax(Math.max(180, Math.min(outer * 0.9, 380)))
      );
      simulation.force(
        "collide",
        d3
          .forceCollide()
          .radius((d) =>
            d.type === "category" ? d.r + collidePad + 10 : d.r + collidePad
          )
          .strength(0.85)
          .iterations(2)
      );
      simulation.force("gravity", forceHubPull());
      simulation.force("jitter", forceJitter(4));
    } else {
      // Stronger home springs = rubber-band gravity after a pull
      simulation.force(
        "homeX",
        d3
          .forceX((d) => (d.homeX != null ? d.homeX : d.x))
          .strength((d) => (d.type === "category" ? 0.2 : 0.22))
      );
      simulation.force(
        "homeY",
        d3
          .forceY((d) => (d.homeY != null ? d.homeY : d.y))
          .strength((d) => (d.type === "category" ? 0.2 : 0.22))
      );
      simulation.force(
        "charge",
        d3
          .forceManyBody()
          .strength((d) => (d.type === "category" ? -42 : -16))
          .distanceMax(200)
      );
      simulation.force(
        "collide",
        d3
          .forceCollide()
          .radius((d) => d.r + (d.type === "category" ? 6 : 2))
          .strength(0.55)
          .iterations(1)
      );
      simulation.force("gravity", null);
      simulation.force("jitter", forceJitter(5));
    }

    simulation.alpha(focusedSlug ? 0.35 : 0.18).alphaTarget(LIVE_ALPHA).restart();
  }

  function setTransform(
    next,
    {
      animate = true,
      duration = 650,
      ease = d3.easeCubicOut,
      onEnd = null,
    } = {}
  ) {
    if (!zoomBehavior) {
      transform = next;
      scheduleRender();
      if (onEnd) onEnd();
      return;
    }
    const sel = d3.select(canvas);
    if (animate) {
      sel.interrupt();
      sel
        .transition("camera")
        .duration(duration)
        .ease(ease)
        .call(zoomBehavior.transform, next)
        .on("end", () => {
          if (onEnd) onEnd();
        })
        .on("interrupt", () => {
          /* superseded by a newer camera move */
        });
    } else {
      sel.interrupt();
      sel.call(zoomBehavior.transform, next);
      if (onEnd) onEnd();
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

  function cameraToBounds(
    bounds,
    {
      pad,
      maxK,
      minK,
      punch = 1,
      animate = true,
      duration = 650,
      ease = d3.easeCubicOut,
      onEnd = null,
    } = {}
  ) {
    if (!bounds) {
      if (onEnd) onEnd();
      return;
    }
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    const bw = Math.max(40, bounds.maxX - bounds.minX);
    const bh = Math.max(40, bounds.maxY - bounds.minY);
    // Fit using both axes so a wide/tall layout fills the whole viewport
    const kx = (width * pad) / bw;
    const ky = (height * pad) / bh;
    const fit = Math.min(kx, ky);
    const k = Math.min(maxK, Math.max(minK, fit * Math.max(1, punch)));
    const next = d3.zoomIdentity
      .translate(width / 2, height / 2)
      .scale(k)
      .translate(-cx, -cy);
    setTransform(next, { animate, duration, ease, onEnd });
  }

  function hubFocusBounds(hub) {
    if (!hub) return null;
    const span = isMobile ? 140 : 180;
    return {
      minX: hub.x - span,
      maxX: hub.x + span,
      minY: hub.y - span,
      maxY: hub.y + span,
    };
  }

  function focusToolCountFor(slug) {
    return Math.min(
      FOCUS_TOOLS_CAP,
      filteredToolList(toolsForCategorySlug(slug)).length
    );
  }

  // Extra margin so the ring stays in the middle and labels are not cut off
  function focusFitBounds(cx, cy, n) {
    const { rx, ry } = focusEllipseExtents(n);
    const count = Math.max(1, Math.min(FOCUS_TOOLS_CAP, n | 0));
    const t = Math.min(1, Math.sqrt(count / 48));
    const margin = 0.2 + 0.12 * (1 - t);
    const padX = rx * margin;
    const padY = ry * (margin * 0.92);
    return {
      minX: cx - rx - padX,
      maxX: cx + rx + padX,
      minY: cy - ry - padY,
      maxY: cy + ry + padY,
    };
  }

  function focusClusterTargetBounds(slug) {
    const hub = nodeById.get(categoryId(slug));
    if (!hub) return null;
    return focusFitBounds(hub.x, hub.y, focusToolCountFor(slug));
  }

  function cameraToCluster(slug, opts = {}) {
    const hub = nodeById.get(categoryId(slug));
    cameraToBounds(
      focusClusterTargetBounds(slug) || hubFocusBounds(hub),
      {
        pad: isMobile ? 0.88 : 0.9,
        maxK: isMobile ? 2.2 : 2.4,
        minK: FOCUS_CAM_MIN_K,
        punch: FOCUS_CAM_PUNCH,
        animate: true,
        duration: 1100,
        ease: d3.easeCubicInOut,
        ...opts,
      }
    );
  }

  function cameraToMatches() {
    cameraToBounds(clusterBounds((n) => matchIds.has(n.id)), {
      pad: 0.5,
      maxK: 2.0,
      minK: 0.55,
      animate: true,
      duration: 750,
      ease: d3.easeCubicOut,
    });
  }

  function defaultCamera({
    animate = false,
    duration = 900,
    ease = d3.easeCubicInOut,
    onEnd = null,
  } = {}) {
    if (isMobile) {
      // Zoom into a tight pocket of the nearest hubs so the phone feels close
      const hubs = nodes
        .filter(
          (n) =>
            n.type === "category" &&
            n.visible !== false &&
            Number.isFinite(n.x) &&
            Number.isFinite(n.y)
        )
        .slice()
        .sort(
          (a, b) =>
            Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) ||
            String(a.label || "").localeCompare(String(b.label || ""))
        );
      const nearHubs = hubs.slice(0, Math.min(5, hubs.length));
      const nearIds = new Set(nearHubs.map((n) => n.id));
      const frameSet = new Set(nearHubs);
      for (const n of nodes) {
        if (
          n.type === "tool" &&
          n.visible !== false &&
          nearIds.has(categoryId(n.slug))
        ) {
          frameSet.add(n);
        }
      }
      let bounds = clusterBounds((n) => frameSet.has(n));
      // Fallback: fixed close window around the origin
      if (!bounds) {
        const pocket = Math.min(width, height) * 0.38;
        bounds = {
          minX: -pocket,
          maxX: pocket,
          minY: -pocket * 0.72,
          maxY: pocket * 0.72,
        };
      }
      cameraToBounds(bounds, {
        pad: 0.7,
        maxK: 3.2,
        minK: 1.55,
        punch: 1.2,
        animate,
        duration,
        ease,
        onEnd,
      });
      return;
    }
    // Desktop: fill the viewport with the spread constellation
    cameraToBounds(
      clusterBounds((n) => n.visible !== false),
      {
        pad: 0.92,
        maxK: 3,
        minK: 0.05,
        punch: 1.38,
        animate,
        duration,
        ease,
        onEnd,
      }
    );
  }

  function overviewHomeBounds() {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (const n of nodes) {
      if (n.type !== "category") continue;
      if (!categoryHasAllowedTools(n.slug)) continue;
      const x = n.originX != null ? n.originX : n.homeX != null ? n.homeX : n.x;
      const y = n.originY != null ? n.originY : n.homeY != null ? n.homeY : n.y;
      const r = (n.r || 10) + 70;
      minX = Math.min(minX, x - r);
      maxX = Math.max(maxX, x + r);
      minY = Math.min(minY, y - r);
      maxY = Math.max(maxY, y + r);
      count += 1;
    }
    if (!count) return null;
    return { minX, maxX, minY, maxY };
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
              if (
                focusedSlug &&
                (nodeMatchesSlug(s, focusedSlug) ||
                  nodeMatchesSlug(t, focusedSlug))
              ) {
                const hub = s.type === "category" ? s : t;
                const tool = s.type === "tool" ? s : t;
                if (
                  tool &&
                  hub &&
                  Number.isFinite(tool.homeX) &&
                  Number.isFinite(tool.homeY) &&
                  Number.isFinite(hub.x) &&
                  Number.isFinite(hub.y)
                ) {
                  return Math.max(
                    80,
                    Math.hypot(tool.homeX - hub.x, tool.homeY - hub.y)
                  );
                }
                const { outer } = focusEllipseExtents(focusedToolCount());
                return outer * 0.55;
              }
              return 40;
            }
            return 70;
          })
          // Softer links so hubs can stretch away; gravity reels tools back
          .strength(focusedSlug ? 0.35 : 0.28)
      )
      .force(
        "charge",
        d3
          .forceManyBody()
          .strength((d) => (d.type === "category" ? -48 : -18))
          .distanceMax(220)
      )
      .force("bounds", forceSoftBounds(SOFT_BOUND))
      .force("searchAvoid", searchDocked ? null : forceSearchAvoid())
      .force("jitter", forceJitter(5))
      .force(
        "homeX",
        d3
          .forceX((d) => (d.homeX != null ? d.homeX : d.x))
          .strength((d) => (d.type === "category" ? 0.2 : 0.22))
      )
      .force(
        "homeY",
        d3
          .forceY((d) => (d.homeY != null ? d.homeY : d.y))
          .strength((d) => (d.type === "category" ? 0.2 : 0.22))
      )
      .force(
        "collide",
        d3
          .forceCollide()
          .radius((d) => d.r + (d.type === "category" ? 6 : 2))
          .strength(0.55)
          .iterations(1)
      )
      .velocityDecay(0.34)
      .alphaDecay(0.022)
      .alphaMin(0.001)
      .on("tick", onSimTick);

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

  function cloneZoomTransform(t) {
    if (!t) return null;
    return d3.zoomIdentity.translate(t.x, t.y).scale(t.k);
  }

  function enterFocus(slug) {
    if (!slug) return;
    const hub = nodeById.get(categoryId(slug));
    if (!hub) return;
    if (focusedSlug === slug || focusPendingSlug === slug) {
      cameraToCluster(slug, { duration: 900, ease: d3.easeCubicInOut });
      return;
    }

    // Focused clusters may fetch local WebPs + one remote fallback
    const token = ++focusAnimToken;
    cancelIntroReveal();
    hideDisallowedNodes();
    exitingFocus = false;
    exitVisual = 0;
    exitLeaveSlug = null;
    // Remember exactly where the overview camera was before diving in
    preFocusTransform = cloneZoomTransform(transform);
    // Keep overview visible during the dive, isolate only after zoom lands
    focusPendingSlug = slug;
    focusedSlug = null;

    setSearchVisible(false);
    if (hintEl) hintEl.classList.add("is-hidden");
    setFocusHintVisible(true);
    showCategoryInfo(slug, { reveal: false });
    hideToolTip();
    announce("Focused " + (hub.label || slug));
    try {
      const hash = "#c/" + encodeURIComponent(slug);
      const state = { futGraphFocus: true, slug: slug };
      if (!focusHistoryPushed) {
        if (location.hash === hash) {
          history.replaceState(state, "", hash);
        } else {
          history.pushState(state, "", hash);
        }
        focusHistoryPushed = true;
      } else {
        history.replaceState(state, "", hash);
      }
    } catch (_) {
      /* ignore */
    }

    if (simulation) simulation.alpha(0.05).alphaTarget(0.004);

    let diveDone = false;
    let despawnDone = false;

    // One dive to the final bloom framing, no follow-up camera nudges
    const diveBounds = focusFitBounds(
      hub.x,
      hub.y,
      focusToolCountFor(slug)
    );

    function finalizeFocusEnter() {
      if (!diveDone || !despawnDone) return;
      if (token !== focusAnimToken || focusPendingSlug !== slug) return;

      // Isolate, then bloom tools outward from the hub (no teleport snap)
      focusedSlug = slug;
      focusPendingSlug = null;
      isolateFocusCluster(slug);
      expandFocusedTools(slug);
      seedToolsNearHub(slug);
      const focusPack = focusSpreadTargets(slug);
      if (focusPack) {
        focusPack.hub.homeX = focusPack.cx;
        focusPack.hub.homeY = focusPack.cy;
        for (const t of focusPack.targets) {
          t.node.homeX = t.x;
          t.node.homeY = t.y;
        }
      }
      for (const n of nodes) {
        if (!nodeMatchesSlug(n, slug)) n.appear = 0;
        else if (n.type === "category") n.appear = 1;
      }
      restartSimulation();
      scheduleRender();

      animateFocusSpread(slug, token, () => {
        if (token !== focusAnimToken || focusedSlug !== slug) return;
        if (simulation) simulation.alphaTarget(LIVE_ALPHA);
      });
    }

    // Randomized pop-out of everything else while the camera dives in
    window.setTimeout(() => {
      if (token !== focusAnimToken || focusPendingSlug !== slug) return;
      startFocusDespawn(slug, () => {
        if (token !== focusAnimToken) return;
        despawnDone = true;
        finalizeFocusEnter();
      });
    }, 160);

    cameraToBounds(diveBounds, {
      pad: isMobile ? 0.88 : 0.9,
      maxK: isMobile ? 2.2 : 2.4,
      minK: FOCUS_CAM_MIN_K,
      punch: FOCUS_CAM_PUNCH,
      animate: true,
      duration: 1200,
      ease: d3.easeCubicInOut,
      onEnd: () => {
        if (token !== focusAnimToken || focusPendingSlug !== slug) return;
        diveDone = true;
        finalizeFocusEnter();
      },
    });

    scheduleRender();
  }

  function clearFocus() {
    const hadFocus = !!focusedSlug || !!focusPendingSlug;
    const leaving = focusedSlug;
    const token = ++focusAnimToken;
    focusPendingSlug = null;
    const savedCamera = preFocusTransform
      ? cloneZoomTransform(preFocusTransform)
      : null;

    setFocusHintVisible(false);
    hideCategoryInfo();
    hideToolTip();
    hideEscRing();
    clearLongPress();

    if (focusHistoryPushed) {
      focusHistoryPushed = false;
      try {
        if (location.hash.indexOf("#c/") === 0) {
          history.replaceState(
            null,
            "",
            location.pathname + location.search
          );
        }
      } catch (_) {
        /* ignore */
      }
    }

    if (!hadFocus) {
      focusedSlug = null;
      exitingFocus = false;
      exitVisual = 0;
      exitLeaveSlug = null;
      setSearchVisible(true);
      if (hintEl && !searchQuery) hintEl.classList.remove("is-hidden");
      scheduleRender();
      return;
    }

    announce("Returned to overview");
    cancelIntroReveal();

    // Restore the overview, then let it fade in while the camera eases back
    if (leaving) hideExtraFocusTools(leaving);
    focusedSlug = null;
    exitingFocus = true;
    exitLeaveSlug = leaving;
    exitVisual = 1;
    restoreOverviewVisibility();
    const outsiders = [];
    for (const n of nodes) {
      if (leaving && nodeMatchesSlug(n, leaving)) {
        n.appear = 1;
        continue;
      }
      n.appear = 0;
      if (n.visible !== false) outsiders.push(n);
    }
    restartSimulation();
    if (simulation) simulation.alpha(0.06).alphaTarget(0.004);

    const exitMs = 2000;
    const exitStarted = performance.now();
    function easeExitFrame(now) {
      if (token !== focusAnimToken) return;
      const t = Math.min(1, (now - exitStarted) / exitMs);
      const eased = d3.easeCubicInOut(t);
      exitVisual = 1 - eased;
      for (const n of outsiders) n.appear = eased;
      scheduleRender();
      if (t < 1) requestAnimationFrame(easeExitFrame);
    }
    requestAnimationFrame(easeExitFrame);

    window.setTimeout(() => {
      if (token !== focusAnimToken) return;
      setSearchVisible(true);
      if (hintEl && !searchQuery) hintEl.classList.remove("is-hidden");
    }, 1600);

    const finishExit = () => {
      if (token !== focusAnimToken) return;
      preFocusTransform = null;
      exitingFocus = false;
      exitVisual = 0;
      exitLeaveSlug = null;
      for (const n of outsiders) n.appear = 1;
      if (simulation) simulation.alphaTarget(LIVE_ALPHA).restart();
      scheduleRender();
    };

    if (!searchQuery && savedCamera) {
      setTransform(savedCamera, {
        animate: true,
        duration: exitMs,
        ease: d3.easeCubicInOut,
        onEnd: finishExit,
      });
    } else if (!searchQuery) {
      defaultCamera({
        animate: true,
        duration: exitMs,
        ease: d3.easeCubicInOut,
        onEnd: finishExit,
      });
    } else {
      finishExit();
    }

    scheduleRender();
  }

  function clearSearchReveal() {
    for (const id of searchRevealIds) {
      const node = nodeById.get(id);
      if (!node || node.type !== "tool") continue;
      const overview = overviewToolIdsBySlug.get(node.slug);
      if (overview && overview.has(node.id)) {
        node.visible = true;
        continue;
      }
      if (focusedSlug && nodeMatchesSlug(node, focusedSlug)) continue;
      node.visible = false;
    }
    searchRevealIds.clear();
  }

  function rankSearchHit(tool, toks, q) {
    const name = normalize(tool.n);
    let score = 0;
    if (name === q) score += 400;
    else if (name.startsWith(q)) score += 240;
    else if (toks.every((t) => name.includes(t))) score += 120;
    score -= (tool.r || 99) * 2;
    return score;
  }

  function placeSearchToolNearHub(tn, hub, index) {
    if (!hub) return;
    const ring = 34 + (index % 7) * 10;
    const ta = index * GOLDEN_ANGLE;
    const hx = (hub.homeX != null ? hub.homeX : hub.x) + Math.cos(ta) * ring;
    const hy = (hub.homeY != null ? hub.homeY : hub.y) + Math.sin(ta) * ring;
    tn.homeX = hx;
    tn.homeY = hy;
    if (
      !Number.isFinite(tn.x) ||
      Math.hypot(tn.x - hub.x, tn.y - hub.y) > 220
    ) {
      tn.x = hx;
      tn.y = hy;
      tn.vx = 0;
      tn.vy = 0;
    }
  }

  function updateSearch(q) {
    const prev = searchQuery;
    clearSearchReveal();
    searchQuery = normalize(q);
    matchIds = new Set();
    matchSlugs = new Set();
    if (!searchQuery) {
      if (hintEl && !focusedSlug) hintEl.classList.remove("is-hidden");
      if (prev && !focusedSlug) defaultCamera({ animate: true });
      restartSimulation();
      scheduleRender();
      return;
    }

    const toks = tokens(searchQuery);
    const hits = [];
    for (const list of toolsBySlug.values()) {
      for (const tool of list) {
        if (!tool || !tool.id || !tool.s) continue;
        if (!toolKindAllowed(tool)) continue;
        const blob = buildSearchBlob(tool);
        if (!toks.every((t) => blob.includes(t))) continue;
        hits.push(tool);
      }
    }

    hits.sort(
      (a, b) =>
        rankSearchHit(b, toks, searchQuery) - rankSearchHit(a, toks, searchQuery) ||
        String(a.n).localeCompare(String(b.n))
    );

    const picked = hits.slice(0, SEARCH_TOOLS_CAP);
    let placed = 0;
    for (const tool of picked) {
      const hub = nodeById.get(categoryId(tool.s));
      const tn = ensureToolNode(tool, true);
      if (hub) ensureLink(hub.id, tn.id);
      placeSearchToolNearHub(tn, hub, placed++);
      matchIds.add(tn.id);
      matchSlugs.add(tool.s);
      searchRevealIds.add(tn.id);
    }

    if (hintEl) hintEl.classList.add("is-hidden");
    restartSimulation();
    if (matchIds.size) cameraToMatches();
    else scheduleRender();
    announce(
      matchIds.size
        ? matchIds.size + " tool" + (matchIds.size === 1 ? "" : "s") + " found"
        : "No tools found"
    );
  }

  function handleClickAt(sx, sy) {
    if (Date.now() < suppressClickUntil) return;
    const now = Date.now();
    if (now - lastInteractAt < 280) return;
    lastInteractAt = now;

    const node = findNodeAt(sx, sy);
    // Empty canvas clicks keep focus, only Esc hold exits
    if (!node) return;
    if (node.type === "category") {
      if (focusedSlug === node.slug || focusPendingSlug === node.slug) {
        cameraToCluster(node.slug, { duration: 900, ease: d3.easeCubicInOut });
      } else {
        enterFocus(node.slug);
      }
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
        // Always allow pinch-zoom
        if (event.touches && event.touches.length > 1) return true;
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
        // Don't pan when starting on a node, node drag owns that gesture
        return !findNodeAt(clientX - rect.left, clientY - rect.top);
      })
      .on("start", (event) => {
        pointerMoved = false;
        dragMoved = false;
        if (isMobile && event.sourceEvent) setFiltersOpen(false);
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
        if (src) {
          const isWheel = src.type === "wheel" || src.type === "mousewheel";
          if (isWheel) {
            if (!focusedSlug && !focusPendingSlug) setSearchDocked(true);
          } else if (pointerStart) {
            const t = src.touches && src.touches[0];
            const x = t ? t.clientX : src.clientX;
            const y = t ? t.clientY : src.clientY;
            if (
              x != null &&
              Math.hypot(x - pointerStart.x, y - pointerStart.y) > 5
            ) {
              pointerMoved = true;
              if (!focusedSlug && !focusPendingSlug) setSearchDocked(true);
            }
          }
        }
        scheduleRender();
      })
      .on("end", () => {
        stage?.classList.remove("is-dragging");
        if (showIcons) warmAllVisibleIcons();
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
    function updateMouseField(e) {
      const rect = canvas.getBoundingClientRect();
      mouseOnStage =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      mouseNormX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      mouseNormY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      updateParallaxTargets();
    }

    window.addEventListener(
      "pointermove",
      (e) => {
        updateMouseField(e);
      },
      { passive: true }
    );

    window.addEventListener(
      "blur",
      () => {
        mouseOnStage = false;
        updateParallaxTargets();
      },
      { passive: true }
    );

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
      hideToolTip();
      if (simulation) {
        const alpha = simulation.alpha();
        wakeSimulation(Math.max(alpha, LIVE_ALPHA), LIVE_ALPHA);
      }
      clearLongPress();
      // Long-press on touch shows tool details (hover doesn't exist)
      if (
        isCoarse &&
        focusedSlug &&
        !exitingFocus &&
        node.type === "tool"
      ) {
        const cx = e.clientX;
        const cy = e.clientY;
        longPressTimer = window.setTimeout(() => {
          longPressTimer = null;
          if (draggingNode !== node || dragMoved) return;
          showToolTip(node, cx, cy);
          scheduleTipHide(3200);
        }, 420);
      }
      updateParallaxTargets();
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
      e.preventDefault();
    });

    canvas.addEventListener("pointermove", (e) => {
      updateMouseField(e);
      if (!draggingNode) {
        if (e.buttons) return;
        // Hover tips are for fine pointers only
        if (isCoarse) return;
        const rect = canvas.getBoundingClientRect();
        const next = findNodeAt(e.clientX - rect.left, e.clientY - rect.top);
        if (next !== hovered) {
          hovered = next;
          canvas.style.cursor = next ? "grab" : "";
          if (focusedSlug && !exitingFocus && next && next.type === "tool") {
            showToolTip(next, e.clientX, e.clientY);
          } else {
            hideToolTip();
          }
          scheduleRender();
        } else if (
          focusedSlug &&
          !exitingFocus &&
          next &&
          next.type === "tool"
        ) {
          positionToolTip(e.clientX, e.clientY);
        }
        return;
      }

      if (
        pointerStart &&
        Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y) > 4
      ) {
        dragMoved = true;
        clearLongPress();
      }
      const rect = canvas.getBoundingClientRect();
      const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      const prevX = draggingNode.x;
      const prevY = draggingNode.y;
      draggingNode.fx = world.x;
      draggingNode.fy = world.y;
      draggingNode.x = world.x;
      draggingNode.y = world.y;
      // Keep velocity zero while held; homes stay put so release springs back
      draggingNode.vx = 0;
      draggingNode.vy = 0;
      if (draggingNode.type === "category") {
        tugDragCluster(draggingNode, world.x - prevX, world.y - prevY);
      }
      if (simulation) {
        // Keep physics hot while stretching links so tools lag elastically
        wakeSimulation(Math.max(simulation.alpha(), 0.28), 0.08);
      }
      scheduleRender();
    });

    function endDrag(e) {
      if (!draggingNode) return;
      const node = draggingNode;
      const moved = dragMoved;
      draggingNode = null;
      clearLongPress();
      updateParallaxTargets();

      // Commit the drop spot as the new rest pose, no snap back to spawn
      if (moved) {
        const oldHomeX = Number.isFinite(node.homeX) ? node.homeX : node.x;
        const oldHomeY = Number.isFinite(node.homeY) ? node.homeY : node.y;
        node.homeX = node.x;
        node.homeY = node.y;
        if (Number.isFinite(node.originX)) node.originX = node.x;
        if (Number.isFinite(node.originY)) node.originY = node.y;
        if (node.type === "category" && node.slug) {
          const dx = node.homeX - oldHomeX;
          const dy = node.homeY - oldHomeY;
          for (const t of nodes) {
            if (t.type !== "tool" || t.slug !== node.slug) continue;
            if (Number.isFinite(t.homeX)) t.homeX += dx;
            if (Number.isFinite(t.homeY)) t.homeY += dy;
            if (Number.isFinite(t.originX)) t.originX += dx;
            if (Number.isFinite(t.originY)) t.originY += dy;
          }
        }
      }

      node.fx = null;
      node.fy = null;
      node.vx = 0;
      node.vy = 0;
      unpinAll();

      if (simulation) {
        syncFocusForceTargets();
        // Soft settle around the new spot (no yank to the old home)
        wakeSimulation(moved ? 0.22 : LIVE_ALPHA, LIVE_ALPHA);
      }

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
        hideToolTip();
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
      if (!focusedSlug && !focusPendingSlug) return;

      showEscRing();
      escHoldStart = Date.now();
      escRaf = requestAnimationFrame(tickEscRing);

      escTimer = window.setTimeout(() => {
        escTimer = null;
        escHoldStart = 0;
        hideEscRing();
        requestClearFocus();
        if (searchInput && searchQuery) {
          searchInput.value = "";
          updateSearch("");
        }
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

  function readGraphSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object") return null;
      const allowed = new Set(
        kindFilterInputs
          .map((input) => input.getAttribute("data-kind"))
          .filter(Boolean)
      );
      const kinds = Array.isArray(data.kinds)
        ? data.kinds.filter((kind) => typeof kind === "string" && allowed.has(kind))
        : [];
      return {
        kinds,
        showToolNames: data.showToolNames === true,
        showIcons: data.showIcons !== false,
      };
    } catch (_) {
      return null;
    }
  }

  function writeGraphSettings() {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          kinds: Array.from(activeKinds),
          showToolNames: !!showToolNames,
          showIcons: !!showIcons,
        })
      );
    } catch (_) {
      /* storage blocked */
    }
  }

  function syncKindFilterState() {
    activeKinds = new Set(
      kindFilterInputs
        .filter((input) => input.checked)
        .map((input) => input.getAttribute("data-kind"))
        .filter(Boolean)
    );
    for (const input of kindFilterInputs) {
      input.setAttribute("aria-checked", input.checked ? "true" : "false");
    }
    updateFiltersCount();
  }

  function kindFilterAnnouncement() {
    if (!activeKinds.size) return "Showing all tool types";
    const labels = [];
    if (activeKinds.has("github")) labels.push("GitHub repos");
    if (activeKinds.has("website")) labels.push("websites");
    if (activeKinds.has("ai")) labels.push("AI tools");
    return "Only " + labels.join(", ");
  }

  function setFiltersOpen(open) {
    if (!graphControlsEl) return;
    const next = !!open;
    graphControlsEl.classList.toggle("is-filters-open", next);
    if (filtersBtn) {
      filtersBtn.setAttribute("aria-expanded", next ? "true" : "false");
    }
    if (filtersPanel) {
      const hide = !next;
      filtersPanel.toggleAttribute("inert", hide);
      filtersPanel.setAttribute("aria-hidden", hide ? "true" : "false");
    }
  }

  function updateFiltersCount() {
    if (!filtersCountEl || !graphControlsEl) return;
    const checked = graphControlsEl.querySelectorAll(
      ".graph-filters-panel input[type='checkbox']:checked"
    ).length;
    filtersCountEl.textContent = String(checked);
    filtersCountEl.classList.toggle("is-hidden", checked === 0);
    filtersCountEl.setAttribute("aria-hidden", checked === 0 ? "true" : "false");
  }

  function setupToolsToggle() {
    const saved = readGraphSettings();

    if (filtersBtn && graphControlsEl) {
      filtersBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        setFiltersOpen(!graphControlsEl.classList.contains("is-filters-open"));
      });
    }

    if (toolsToggle) {
      toolsToggle.checked = !!(saved && saved.showToolNames);
      showToolNames = !!toolsToggle.checked;
      toolsToggle.setAttribute("aria-checked", showToolNames ? "true" : "false");
      toolsToggle.addEventListener("change", () => {
        showToolNames = !!toolsToggle.checked;
        toolsToggle.setAttribute("aria-checked", showToolNames ? "true" : "false");
        updateFiltersCount();
        writeGraphSettings();
        scheduleRender();
        announce(showToolNames ? "Tool names shown" : "Tool names hidden");
      });
    }

    if (iconsToggle) {
      // Checked = disable icons; default off so icons show
      iconsToggle.checked = !!(saved && saved.showIcons === false);
      showIcons = !iconsToggle.checked;
      iconsToggle.setAttribute("aria-checked", iconsToggle.checked ? "true" : "false");
      iconsToggle.addEventListener("change", () => {
        const disabled = !!iconsToggle.checked;
        showIcons = !disabled;
        iconsToggle.setAttribute("aria-checked", disabled ? "true" : "false");
        if (showIcons) {
          prefetchVisibleIcons();
        } else {
          iconQueueLocal = [];
          iconQueueRemote = [];
          iconQueued.clear();
        }
        updateFiltersCount();
        writeGraphSettings();
        scheduleRender();
        announce(showIcons ? "Tool icons enabled" : "Tool icons disabled");
      });
      if (showIcons) prefetchVisibleIcons();
    }

    const savedKinds = new Set((saved && saved.kinds) || []);
    for (const input of kindFilterInputs) {
      const kind = input.getAttribute("data-kind");
      input.checked = !!(kind && savedKinds.has(kind));
      input.setAttribute("aria-checked", input.checked ? "true" : "false");
      input.addEventListener("change", () => {
        const prevKinds = new Set(activeKinds);
        syncKindFilterState();
        writeGraphSettings();
        applyKindFilters({ animateCamera: true, prevKinds });
        announce(kindFilterAnnouncement());
        if (focusedSlug) showCategoryInfo(focusedSlug);
        else if (focusPendingSlug) {
          showCategoryInfo(focusPendingSlug, { reveal: false });
        }
      });
    }
    syncKindFilterState();

    updateFiltersCount();
    setFiltersOpen(false);

    if (catInfoTagsEl && !catInfoTagsEl.dataset.toggleBound) {
      catInfoTagsEl.dataset.toggleBound = "1";
      catInfoTagsEl.addEventListener("click", (e) => {
        const btn = e.target.closest("button.graph-cat-info-tag[data-kind]");
        if (!btn || !catInfoTagsEl.contains(btn)) return;
        e.preventDefault();
        e.stopPropagation();
        toggleKindFilter(btn.getAttribute("data-kind"));
      });
    }
  }

  function setupSearch() {
    if (!searchForm || !searchInput) return;

    let debounce = null;
    searchInput.addEventListener("input", () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => updateSearch(searchInput.value), 120);
    });

    searchInput.addEventListener("focus", () => {
      if (focusedSlug || focusPendingSlug) return;
      setSearchVisible(true);
      setSearchDocked(false);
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
        } else if (!focusedSlug && searchDocked === false) {
          // Collapse back to mini if already explored
          searchInput.blur();
        }
      }
    });

    window.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (focusedSlug) return;
        setSearchVisible(true);
        setSearchDocked(false);
        searchInput.focus();
        searchInput.select();
      }
    });
  }

  function setGraphHint(toolCount) {
    if (!hintEl) return;
    hintEl.removeAttribute("aria-busy");
    const countLabel =
      typeof toolCount === "number" && toolCount > 0
        ? toolCount.toLocaleString("en-US") +
          (toolCount === 1 ? " tool" : " tools")
        : "";
    const countEl = hintEl.querySelector(".graph-hint-count");
    if (!countEl) {
      hintEl.textContent = countLabel;
      return;
    }
    countEl.classList.remove("is-loading");
    countEl.removeAttribute("aria-label");
    countEl.textContent = countLabel;
    countEl.hidden = !countLabel;
  }

  function setGraphHintMessage(message) {
    if (!hintEl) return;
    hintEl.removeAttribute("aria-busy");
    const countEl = hintEl.querySelector(".graph-hint-count");
    if (!countEl) return;
    countEl.classList.remove("is-loading");
    countEl.removeAttribute("aria-label");
    countEl.hidden = false;
    countEl.textContent = message;
  }

  function setupBackControls() {
    [backBtn, catBackBtn].forEach((btn) => {
      if (!btn) return;
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        requestClearFocus();
      });
    });
    window.addEventListener("popstate", () => {
      if (focusedSlug || focusPendingSlug) {
        focusHistoryPushed = false;
        clearFocus();
      }
    });
  }

  function maybeEnterFocusFromHash() {
    const hash = String(location.hash || "");
    if (hash.indexOf("#c/") !== 0) return;
    const slug = decodeURIComponent(hash.slice(3));
    if (slug && nodeById.get(categoryId(slug))) enterFocus(slug);
  }

  async function init() {
    refreshDeviceFlags();
    // Atlas first (one image), do not block on the large icon manifest
    const atlasPromise = loadOverviewAtlas();
    loadLocalIconManifest();
    resize();
    setupZoom();
    setupNodeDrag();
    setupEscHold();
    setupBackControls();
    setupSearch();
    setupToolsToggle();
    setFocusHintVisible(false);
    hideEscRing();
    scheduleRender();

    const onViewportChange = () => {
      resize();
      scheduleRender();
    };
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("orientationchange", onViewportChange);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", onViewportChange);
      window.visualViewport.addEventListener("scroll", onViewportChange);
    }
    if (typeof window.matchMedia === "function") {
      const mqMobile = window.matchMedia("(max-width: 768px)");
      const mqCoarse = window.matchMedia("(pointer: coarse)");
      const onMq = () => onViewportChange();
      if (mqMobile.addEventListener) mqMobile.addEventListener("change", onMq);
      else if (mqMobile.addListener) mqMobile.addListener(onMq);
      if (mqCoarse.addEventListener) mqCoarse.addEventListener("change", onMq);
      else if (mqCoarse.addListener) mqCoarse.addListener(onMq);
    }

    try {
      const [catsRes, toolsRes] = await Promise.all([
        fetch(CATS_URL),
        fetch(DATA_URL),
        atlasPromise,
      ]);
      if (!catsRes.ok || !toolsRes.ok) throw new Error("fetch failed");
      const categories = await catsRes.json();
      const tools = await toolsRes.json();
      // Yield so the loading frame can paint before the heavy graph build
      await new Promise((r) => requestAnimationFrame(() => r()));
      buildGraph(categories, tools);
      setGraphHint(Array.isArray(tools) ? tools.length : 0);
      restartSimulation();
      // Frame the spread layout; living gravity keeps dots bumping near their homes
      defaultCamera({ animate: false });
      announce(
        "Graph ready. " +
          categories.length +
          " categories, " +
          (Array.isArray(tools) ? tools.length : 0) +
          " tools."
      );
      startIntroReveal();
      maybeEnterFocusFromHash();
      // Prefer atlas stamp; otherwise burst every on-graph icon
      stampAllAtlasIcons();
      warmAllVisibleIcons();
      window.setTimeout(() => {
        stampAllAtlasIcons();
        warmAllVisibleIcons();
      }, 50);
      window.setTimeout(() => stampAllAtlasIcons() || warmAllVisibleIcons(), 300);
      window.setTimeout(() => stampAllAtlasIcons() || warmAllVisibleIcons(), 800);
    } catch (err) {
      console.error(err);
      setGraphHintMessage(
        "Could not load tools. Serve over HTTP and check data files."
      );
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
