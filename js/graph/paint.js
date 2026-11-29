  /* Camera, forces, and canvas drawing. */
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
      if (node.viewAway) continue;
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

  function ensureSceneCanvas() {
    if (!sceneCanvas) {
      sceneCanvas = document.createElement("canvas");
      sceneCtx = sceneCanvas.getContext("2d", { alpha: true });
    }
    if (sceneCanvas.width !== canvas.width || sceneCanvas.height !== canvas.height) {
      sceneCanvas.width = canvas.width;
      sceneCanvas.height = canvas.height;
      sceneDirty = true;
    }
  }

  function draw() {
    needsRender = false;
    if (introActive) sceneDirty = true;
    ensureSceneCanvas();
    if (sceneDirty) {
      const savedX = parallaxX;
      const savedY = parallaxY;
      const mainCtx = ctx;
      parallaxX = 0;
      parallaxY = 0;
      ctx = sceneCtx;
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, sceneCanvas.width, sceneCanvas.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        paintGraph();
      } finally {
        ctx = mainCtx;
        parallaxX = savedX;
        parallaxY = savedY;
      }
      sceneDirty = false;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, height);
    drawGrid();
    ctx.setTransform(dpr, 0, 0, dpr, parallaxX * dpr, parallaxY * dpr);
    ctx.drawImage(sceneCanvas, 0, 0, width, height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function paintGraph() {
    ctx.save();
    ctx.translate(transform.x + parallaxX, transform.y + parallaxY);
    ctx.scale(transform.k, transform.k);

    // Category names: always on desktop; on mobile only when zoomed in enough
    // Tool names in search, in a category, or when zoomed close
    const mobileTyping = !!(
      isMobile &&
      searchWrap &&
      searchWrap.classList.contains("is-typing")
    );
    const showToolLabels =
      !!searchQuery ||
      (!!focusedSlug && !exitingFocus) ||
      (!exitingFocus &&
        !focusedSlug &&
        !focusPendingSlug &&
        !mobileTyping &&
        transform.k >= (isMobile ? 1.85 : 1.7));
    const showCatLabels =
      !isMobile ||
      !!focusedSlug ||
      !!searchQuery ||
      (!mobileTyping && transform.k >= 0.55);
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

    const uniformLinks =
      !searchQuery && !focusedSlug && !exitingFocus && !introActive && !kindMorph;
    if (uniformLinks) {
      ctx.beginPath();
      ctx.lineWidth = 1 / transform.k;
      ctx.strokeStyle = COLORS.link;
      ctx.globalAlpha = 0.9;
      for (const link of links) {
        const s = resolveEndpoint(link.source);
        const t = resolveEndpoint(link.target);
        if (!s || !t || s.visible === false || t.visible === false) continue;
        if (!onScreen(s) && !onScreen(t)) continue;
        const pop = Math.min(nodeAppear(s), nodeAppear(t));
        if (pop < 0.18) continue;
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(t.x, t.y);
      }
      ctx.stroke();
    } else {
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
    }
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "low";

    for (let i = 0; i < vNodes.length; i += 1) {
      const node = vNodes[i];
      if (node.type !== "category") continue;
      const motion = nodeMotion(node);
      if (motion < 0.02) continue;
      const appear = Math.max(0, Math.min(1, motion));
      const a = nodeAlpha(node) * appear;
      if (a < 0.04) continue;
      const drawR = visualRadius(node) * Math.max(0.05, Math.min(1.75, motion));
      ctx.beginPath();
      ctx.arc(node.x, node.y, drawR, 0, Math.PI * 2);
      ctx.fillStyle = a < 0.5 ? COLORS.hubDim : COLORS.hub;
      ctx.globalAlpha = a;
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // One blit of every overview icon. Cells are already circular.
    const plated = tryDrawIconPlate();

    for (let i = 0; i < vNodes.length; i += 1) {
      const node = vNodes[i];
      if (node.type === "category") continue;
      const motion = nodeMotion(node);
      if (motion < 0.02) continue;
      const appear = Math.max(0, Math.min(1, motion));
      const a = nodeAlpha(node) * appear;
      if (a < 0.04) continue;
      const drawR = visualRadius(node) * Math.max(0.05, Math.min(1.75, motion));
      let drewIcon = false;
      if (plated && a > 0.2 && atlasHit(node)) {
        drewIcon = true;
      } else if (showIcons && a > 0.2) {
        drewIcon = drawToolIcon(node, node.x, node.y, drawR, a);
      }
      if (!drewIcon) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, drawR, 0, Math.PI * 2);
        ctx.fillStyle = a < 0.5 ? COLORS.nodeDim : COLORS.node;
        ctx.globalAlpha = a;
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    const ringNode = draggingNode || hovered;
    if (ringNode && ringNode.visible !== false) {
      const motion = nodeMotion(ringNode);
      if (motion >= 0.02) {
        const drawR =
          visualRadius(ringNode) * Math.max(0.05, Math.min(1.75, motion));
        ctx.beginPath();
        ctx.arc(ringNode.x, ringNode.y, drawR + 2.5 / transform.k, 0, Math.PI * 2);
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
      const motion = nodeDrawMotion(node);
      const pop = Math.max(0, Math.min(1, motion));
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
        node.x +
          visualRadius(node) * Math.max(0.05, Math.min(1.75, motion)) +
          6 / transform.k,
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
    sceneDirty = true;
    if (!rafRunning) {
      rafRunning = true;
      requestAnimationFrame(tickLoop);
    }
  }

  function noteIconFrame(now) {
    // Phones can turn icons off when frames stay slow. Desktop keeps icons on.
    if (
      !isMobile ||
      !showIcons ||
      introActive ||
      kindMorph ||
      exitingFocus ||
      document.hidden
    ) {
      iconLagLastAt = now;
      return;
    }
    if (!iconLagLastAt || now < iconLagReadyAt) {
      iconLagLastAt = now;
      return;
    }
    const dt = now - iconLagLastAt;
    iconLagLastAt = now;
    // A gap means the loop was idle or the tab was in the background.
    if (dt < 8 || dt > 240) return;
    iconLagSamples.push(dt);
    if (iconLagSamples.length > 24) iconLagSamples.shift();
    if (iconLagSamples.length < 18) return;
    let slow = 0;
    let sum = 0;
    for (let i = 0; i < iconLagSamples.length; i += 1) {
      sum += iconLagSamples[i];
      if (iconLagSamples[i] > 48) slow += 1;
    }
    if (sum / iconLagSamples.length > 40 && slow >= 12) {
      applyShowIcons(true, "Disable icons is on so the graph can keep up");
    }
  }

  function tickLoop() {
    rafRunning = true;
    const now = performance.now();
    noteIconFrame(now);
    if (kindMorph) stepKindFilterMorph(now);
    const viewBusy = syncViewportPresence(now);
    if (viewBusy) {
      needsRender = true;
      sceneDirty = true;
    }
    const parallaxMoved = stepParallax();
    const busy = needsRender || parallaxMoved || !!draggingNode || introActive || viewBusy;
    if (busy) draw();
    if (showIcons && (focusedSlug || transform.k >= 1.6)) {
      iconPrefetchTick += 1;
      if (iconPrefetchTick % 8 === 0) prefetchVisibleIcons();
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
    if (!searchPillNearCenter()) return null;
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

  function restartSimulation(alpha) {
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
    if (alpha != null) simulation.alpha(alpha);
  }

