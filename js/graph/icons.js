  /* Icon atlas, queue, and drawing. */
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
    const highQuality = !!(opts && opts.highQuality);
    const ghSize = highQuality ? 128 : 40;
    const favSize = highQuality ? 128 : 64;
    const urls = [];
    const push = (u) => {
      let s = String(u || "").trim();
      if (!s || urls.indexOf(s) !== -1) return;
      if (/github\.com\/.+\.png/i.test(s)) {
        s = s.replace(/([?&])size=\d+/i, "$1size=" + ghSize);
        if (!/[?&]size=/i.test(s)) {
          s += (s.includes("?") ? "&" : "?") + "size=" + ghSize;
        }
      }
      urls.push(s);
    };
    const rawId = toolRawId(toolOrNode);
    const file = safeIconFilename(rawId);
    const pushLocal = () => {
      if (file && hasLocalIconFlag(toolOrNode)) {
        push("doc/tool-icons/" + file + ".webp");
      }
    };
    const pushRemote = () => {
      if (localOnly) return;
      if (!(allowRemote || allowRemoteIcons || highQuality)) return;
      // Overview skips remotes when a local WebP exists; focus HQ upgrades past atlas/local.
      if (!highQuality && hasLocalIconFlag(toolOrNode)) return;
      const pageUrl = String(
        (toolOrNode && (toolOrNode.u || toolOrNode.url)) || ""
      );
      if (/github\.com\//i.test(pageUrl)) {
        try {
          const owner = new URL(pageUrl).pathname.split("/").filter(Boolean)[0];
          if (owner) push("https://github.com/" + owner + ".png?size=" + ghSize);
        } catch (_) {
          /* ignore */
        }
      }
      const host = hostFromTool(toolOrNode);
      if (host) {
        push(
          "https://www.google.com/s2/favicons?domain=" +
            encodeURIComponent(host) +
            "&sz=" +
            favSize
        );
        if (highQuality) {
          push(
            "https://www.google.com/s2/favicons?sz=" +
              favSize +
              "&domain_url=" +
              encodeURIComponent("https://" + host)
          );
        }
      }
    };
    // Focus HQ: local first for instant crispness, then remote upgrade.
    if (highQuality) {
      pushLocal();
      pushRemote();
    } else {
      pushLocal();
      pushRemote();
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
    roundSources.add(canvasEl);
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
    // Drawing reads the atlas directly. Filling a cache entry per tool just stalls startup.
    return atlasReady && atlasImg ? 1 : 0;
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
      const minW = cur.highQuality ? 32 : 8;
      if (ok && img.naturalWidth >= minW) {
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
      : entry.highQuality
        ? Math.max(ICON_LOAD_TIMEOUT_REMOTE_MS, 2200)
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
    // Keep drawing the last sharp bitmap even while a higher-quality retry is pending.
    // This prevents visible atlas <-> sharp flicker during focus/hover transitions.
    if (!entry || !entry.img) return null;
    if (
      entry.status !== "ready" &&
      entry.status !== "pending" &&
      entry.status !== "loading"
    ) {
      return null;
    }
    const img = entry.img;
    if (img.complete === false) return null;
    // Atlas cells are ~24px; anything sharper is worth drawing when zoomed in.
    if ((img.naturalWidth || 0) < 32) return null;
    return img;
  }

  function wantsFocusIconUpgrade(node) {
    if (!showIcons || !node || node.type !== "tool") return false;
    const existing = iconCache.get(node.id);
    if (existing && existing.failed && existing.status === "letter") return false;
    if (existing && (existing.status === "loading" || existing.status === "pending")) {
      return false;
    }
    if (
      existing &&
      existing.status === "ready" &&
      existing.img &&
      (existing.img.naturalWidth || 0) >= 96
    ) {
      return false;
    }
    return true;
  }

  function requestSharpIcon(node) {
    if (!showIcons || !node || node.type !== "tool") return false;
    if (!wantsFocusIconUpgrade(node)) return false;
    if (iconQueued.has(node.id)) return false;
    const focusHQ = !!(focusedSlug || focusPendingSlug);
    let candidates = focusHQ
      ? iconCandidatesFor(node, { highQuality: true, allowRemote: true })
      : iconCandidatesFor(node, { localOnly: true });
    // In focus mode, force a fast local fetch first when available.
    if (focusHQ && hasLocalIconFlag(node)) {
      const localFast = iconCandidatesFor(node, { localOnly: true });
      if (localFast.length) {
        const merged = [];
        for (const u of localFast.concat(candidates)) {
          if (merged.indexOf(u) === -1) merged.push(u);
        }
        candidates = merged;
      }
    }
    if (!candidates.length) return false;
    const existing = iconCache.get(node.id);
    const placeholder =
      (existing && existing.status === "ready" && existing.img) ||
      (existing && existing.placeholder) ||
      null;
    iconCache.set(node.id, {
      status: "pending",
      img: placeholder,
      url: candidates[0] || "",
      candidates,
      attempt: 0,
      localFirst: isLocalIconUrl(candidates[0]),
      placeholder,
      highQuality: focusHQ,
    });
    queueIconId(node.id, true, isLocalIconUrl(candidates[0]));
    pumpIconQueue();
    return true;
  }

  function prefetchFocusIcons(slug) {
    if (!showIcons || !slug) return;
    allowRemoteIcons = true;
    let queued = 0;
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      if (n.type !== "tool" || n.visible === false) continue;
      if (!nodeMatchesSlug(n, slug)) continue;
      if (requestSharpIcon(n)) queued += 1;
    }
    if (queued) scheduleRender();
  }

  function bakeRoundAtlas(src) {
    const w = src.width | 0;
    const h = src.height | 0;
    if (w < 2 || h < 2 || !atlasMap.size) return null;
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const c = out.getContext("2d", { alpha: true });
    if (!c) return null;
    c.drawImage(src, 0, 0);
    const mask = document.createElement("canvas");
    mask.width = w;
    mask.height = h;
    const m = mask.getContext("2d", { alpha: true });
    if (!m) return null;
    m.fillStyle = "#fff";
    const rad = atlasCell * 0.5 - 0.85;
    const half = atlasCell * 0.5;
    m.beginPath();
    for (const cell of atlasMap.values()) {
      const cx = cell.x + half;
      const cy = cell.y + half;
      m.moveTo(cx + rad, cy);
      m.arc(cx, cy, rad, 0, Math.PI * 2);
    }
    m.fill();
    c.globalCompositeOperation = "destination-in";
    c.drawImage(mask, 0, 0);
    c.globalCompositeOperation = "source-over";
    return out;
  }

  function roundedSource(img) {
    if (!img || roundSources.has(img)) return img;
    const cached = roundIconCache.get(img);
    if (cached) return cached;
    const s = 128;
    const cnv = document.createElement("canvas");
    cnv.width = s;
    cnv.height = s;
    const c = cnv.getContext("2d", { alpha: true });
    if (!c) return img;
    c.beginPath();
    c.arc(s / 2, s / 2, s / 2 - 0.75, 0, Math.PI * 2);
    c.closePath();
    c.clip();
    c.drawImage(img, 0, 0, s, s);
    roundSources.add(cnv);
    roundIconCache.set(img, cnv);
    return cnv;
  }

  function drawClippedIcon(img, sx, sy, sw, sh, x, y, radius, alpha) {
    const size = radius * 2;
    const dx = x - radius;
    const dy = y - radius;
    const screenPx = size * Math.max(0.2, transform.k);
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = screenPx >= 28 ? "high" : "low";
    if (sw) {
      if (roundSources.has(img)) {
        ctx.drawImage(img, sx, sy, sw, sh, dx, dy, size, size);
      } else {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, sx, sy, sw, sh, dx, dy, size, size);
        ctx.restore();
      }
    } else {
      const source = roundedSource(img);
      ctx.drawImage(source, dx, dy, size, size);
    }
    if (screenPx >= 22) strokeIcon(x, y, radius, alpha);
    ctx.globalAlpha = 1;
  }

  function canUseIconPlate() {
    if (!showIcons || !atlasRound || !atlasReady || draggingNode) return false;
    if (focusedSlug || exitingFocus || focusPendingSlug || searchQuery || introActive || kindMorph) {
      return false;
    }
    return transform.k <= (isMobile ? 1.65 : 2.15);
  }

  function overviewIconPose() {
    const area = plateWorldRect();
    let x = 0;
    let y = 0;
    let vis = 0;
    let anim = 0;
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      if (!n || n.type !== "tool" || n.visible === false) continue;
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      if (n.x < area.l || n.x > area.r || n.y < area.t || n.y > area.b) continue;
      vis += 1;
      x += n.x;
      y += n.y;
      if (n.appear != null && n.appear < 0.96) anim += 1;
    }
    return {
      anim,
      key:
        vis +
        "|" +
        (x | 0) +
        "|" +
        (y | 0) +
        "|" +
        (showIcons ? 1 : 0) +
        "|" +
        Math.round((dpr || 1) * 100) +
        "|" +
        (isMobile ? 1 : 0),
    };
  }

  function plateWorldRect() {
    const k = transform.k || 1;
    const l = -transform.x / k;
    const t = -transform.y / k;
    const r = (width - transform.x) / k;
    const b = (height - transform.y) / k;
    const extraX = (r - l) * 0.28;
    const extraY = (b - t) * 0.28;
    return { l: l - extraX, t: t - extraY, r: r + extraX, b: b + extraY, k };
  }

  function viewInsidePlate() {
    if (!iconPlate || iconPlate.width < 2 || !iconPlateK) return false;
    const k = transform.k || 1;
    if (Math.abs(k - iconPlateK) > Math.max(0.06, iconPlateK * 0.08)) return false;
    const l = -transform.x / k;
    const t = -transform.y / k;
    const r = (width - transform.x) / k;
    const b = (height - transform.y) / k;
    const slackX = (r - l) * 0.06;
    const slackY = (b - t) * 0.06;
    const right = iconPlateOriginX + iconPlateWorldW;
    const bottom = iconPlateOriginY + iconPlateWorldH;
    return (
      l >= iconPlateOriginX + slackX &&
      t >= iconPlateOriginY + slackY &&
      r <= right - slackX &&
      b <= bottom - slackY
    );
  }

  function rebuildIconPlate(pose) {
    const area = plateWorldRect();
    plateNodes.length = 0;
    plateReadyIds.clear();
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      if (!n || n.type !== "tool" || n.visible === false) continue;
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      if (n.x < area.l || n.x > area.r || n.y < area.t || n.y > area.b) continue;
      if (n.viewAway) continue;
      if (n.viewIn != null && n.viewIn < 0.96) continue;
      if (!atlasHit(n)) continue;
      plateNodes.push(n);
      plateReadyIds.add(n.id);
    }
    iconPlateKey = pose.key;
    iconPlateK = area.k;
    if (!plateNodes.length) {
      iconPlate = null;
      return;
    }
    const pad = 4;
    const minX = area.l - pad;
    const minY = area.t - pad;
    const maxX = area.r + pad;
    const maxY = area.b + pad;
    const maxPx = isMobile ? 2048 : 4096;
    let scale = Math.max(1, area.k) * (dpr || 1);
    let worldW = Math.max(1, maxX - minX);
    let worldH = Math.max(1, maxY - minY);
    if (worldW * scale > maxPx) scale = maxPx / worldW;
    if (worldH * scale > maxPx) scale = maxPx / worldH;
    const pw = Math.max(1, Math.ceil(worldW * scale));
    const ph = Math.max(1, Math.ceil(worldH * scale));
    if (!iconPlate) {
      iconPlate = document.createElement("canvas");
      iconPlateCtx = iconPlate.getContext("2d", { alpha: true });
    }
    if (!iconPlateCtx) return;
    if (iconPlate.width !== pw || iconPlate.height !== ph) {
      iconPlate.width = pw;
      iconPlate.height = ph;
    }
    const pctx = iconPlateCtx;
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    pctx.clearRect(0, 0, pw, ph);
    pctx.imageSmoothingQuality = "low";
    for (let i = 0; i < plateNodes.length; i += 1) {
      const n = plateNodes[i];
      const cell = atlasHit(n);
      if (!cell) continue;
      const rad = (n.r || toolRadius()) * scale;
      const cx = (n.x - minX) * scale;
      const cy = (n.y - minY) * scale;
      const size = Math.max(1, Math.round(rad * 2));
      pctx.imageSmoothingEnabled = size > atlasCell + 1;
      pctx.drawImage(
        atlasRound,
        cell.x,
        cell.y,
        atlasCell,
        atlasCell,
        Math.round(cx - size / 2),
        Math.round(cy - size / 2),
        size,
        size
      );
    }
    iconPlateOriginX = minX;
    iconPlateOriginY = minY;
    iconPlateWorldW = worldW;
    iconPlateWorldH = worldH;
    iconPlateScale = scale;
  }

  function tryDrawIconPlate() {
    if (!canUseIconPlate()) return false;
    const pose = overviewIconPose();
    if (pose.anim) return false;
    if (!viewInsidePlate() || iconPlateKey !== pose.key) rebuildIconPlate(pose);
    if (!iconPlate || iconPlate.width < 2) return false;
    const ratio = (transform.k * (dpr || 1)) / (iconPlateScale || 1);
    ctx.imageSmoothingEnabled = ratio > 1.12 || ratio < 0.88;
    ctx.imageSmoothingQuality = "low";
    ctx.globalAlpha = 1;
    ctx.drawImage(
      iconPlate,
      iconPlateOriginX,
      iconPlateOriginY,
      iconPlateWorldW,
      iconPlateWorldH
    );
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "low";
    return true;
  }

  function drawToolIcon(node, x, y, radius, alpha) {
    const cell = atlasHit(node);
    const screenPx = iconScreenPx(radius);
    const inFocus =
      !!focusedSlug &&
      !exitingFocus &&
      nodeMatchesSlug(node, focusedSlug);
    // Focus / zoomed tools prefer a sharp bitmap over the 24px overview atlas.
    if (inFocus || screenPx >= 22) {
      const sharp = sharpReadyImage(node);
      if (sharp) {
        drawClippedIcon(sharp, 0, 0, 0, 0, x, y, radius, alpha);
        return true;
      }
    }
    if (cell && atlasImg) {
      drawClippedIcon(
        atlasImg,
        cell.x,
        cell.y,
        atlasCell,
        atlasCell,
        x,
        y,
        radius,
        alpha
      );
      return true;
    }
    const entry = getReadyIcon(node);
    if (!entry || !entry.img) return false;
    const img = entry.img;
    if (img.complete === false) return false;
    if (img.naturalWidth != null && img.naturalWidth < 1 && !img.width) {
      return false;
    }
    if (cell) {
      drawClippedIcon(img, cell.x, cell.y, atlasCell, atlasCell, x, y, radius, alpha);
    } else {
      drawClippedIcon(img, 0, 0, 0, 0, x, y, radius, alpha);
    }
    return true;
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
    if (focusedSlug || focusPendingSlug || transform.k >= 1.35) {
      let sharpBudget = focusedSlug || focusPendingSlug ? 48 : 8;
      for (let i = 0; i < nodes.length && sharpBudget > 0; i += 1) {
        const n = nodes[i];
        if (n.type !== "tool" || n.visible === false) continue;
        if (focusedSlug && !nodeMatchesSlug(n, focusedSlug)) continue;
        if (focusPendingSlug && !nodeMatchesSlug(n, focusPendingSlug)) continue;
        if (!worldInViewport(n.x, n.y, 80 / transform.k)) continue;
        if (!focusedSlug && !focusPendingSlug && iconScreenPx(visualRadius(n)) < 26) {
          continue;
        }
        if (requestSharpIcon(n)) sharpBudget -= 1;
      }
    }
    let budget = ICON_MAX_INFLIGHT * 4;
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
    // The overview atlas already covers these nodes. Do not fetch one file per tool.
    if (!showIcons || !atlasReady) return;
    prefetchVisibleIcons();
  }

  async function loadOverviewAtlas() {
    try {
      const res = await fetch("doc/tool-icons/overview-atlas.json?v=5", {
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
      const imgRes = await fetch("doc/tool-icons/overview-atlas.webp?v=5", {
        cache: "force-cache",
      });
      if (!imgRes.ok) return;
      const blob = await imgRes.blob();
      // Decode off the main thread. The atlas is one large image.
      let bitmap = null;
      try {
        bitmap = await createImageBitmap(blob);
      } catch (_) {
        bitmap = await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = URL.createObjectURL(blob);
        });
      }
      if (!bitmap) return;
      const roundCanvas = bakeRoundAtlas(bitmap);
      let finalImg = bitmap;
      if (roundCanvas) {
        try {
          finalImg = await createImageBitmap(roundCanvas);
        } catch (_) {
          finalImg = roundCanvas;
        }
        if (finalImg !== bitmap && typeof bitmap.close === "function") {
          try {
            bitmap.close();
          } catch (_) {
            /* already released */
          }
        }
      }
      atlasImg = finalImg;
      atlasRound = roundCanvas ? finalImg : null;
      if (atlasRound) roundSources.add(atlasRound);
      iconPlateKey = "";
      atlasReady = true;
      sceneDirty = true;
      scheduleRender();
    } catch (_) {
      /* optional */
    }
  }

  async function loadLocalIconManifest() {
    // L flags on tools cover ~90% now, skip the 400KB+ manifest
    // unless we somehow have zero local markers after tools load.
    return;
  }

