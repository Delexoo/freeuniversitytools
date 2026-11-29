  /* Graph build, focus layout, and filter animation. */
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
    keepViewport = true,
    prevKinds = null,
    prevPrices = null,
  } = {}) {
    const keptFocus = focusedSlug;
    const keptQuery = searchQuery;
    const prev =
      prevKinds instanceof Set ? prevKinds : new Set(activeKinds);
    const prevPrice =
      prevPrices instanceof Set ? prevPrices : new Set(activePrices);

    // Who was on-screen under the previous filter (for morph)
    const wasShown = new Set();
    for (const n of nodes) {
      if (nodeAppear(n) < 0.04) continue;
      if (!nodeAllowedByKinds(n, prev, prevPrice)) continue;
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
    } else if (animateCamera && !keepViewport) {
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

  function animateHideToolsToggle(nextHide) {
    if (focusedSlug || focusPendingSlug) {
      scheduleRender();
      return;
    }
    // Search view already controls visibility by matches; keep it snappy.
    if (searchQuery) {
      if (nextHide) concealLooseTools();
      else ensureOverviewToolsVisible();
      if (simulation && nodes.length) restartSimulation(nextHide ? 0.05 : 0.08);
      else scheduleRender();
      return;
    }

    const visibleNow = new Set();
    for (const n of nodes) {
      if (n.type !== "tool" || n.visible === false) continue;
      if (nodeAppear(n) < 0.04) continue;
      visibleNow.add(n.id);
    }

    if (nextHide) {
      const leaving = [];
      for (const n of nodes) {
        if (n.type !== "tool" || n.visible === false) continue;
        if (visibleNow.has(n.id)) {
          if (n.appear == null || n.appear < 0.2) n.appear = 1;
          leaving.push(n);
        }
      }
      if (!leaving.length) {
        concealLooseTools();
        scheduleRender();
        return;
      }
      restartSimulation(0.05);
      startKindFilterMorph(leaving, [], () => {
        for (const n of leaving) {
          n.visible = false;
          n.appear = 0;
        }
        scheduleRender();
      });
      scheduleRender();
      return;
    }

    // Showing tools: expose overview set, then animate only newcomers.
    ensureOverviewToolsVisible();
    const entering = [];
    for (const n of nodes) {
      if (n.type !== "tool" || n.visible === false) continue;
      if (visibleNow.has(n.id)) continue;
      n.appear = 0;
      entering.push(n);
    }
    restartSimulation(0.08);
    if (!entering.length) {
      scheduleRender();
      return;
    }
    startKindFilterMorph([], entering, () => {
      for (const n of entering) n.appear = 1;
      scheduleRender();
    });
    scheduleRender();
  }

  function concealLooseTools() {
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (node.type !== "tool") continue;
      if (searchQuery && matchIds.has(node.id)) continue;
      if (
        focusedSlug &&
        !exitingFocus &&
        node.visible !== false &&
        nodeMatchesSlug(node, focusedSlug)
      ) {
        continue;
      }
      node.visible = false;
    }
  }

  function ensureOverviewToolsVisible() {
    if (hideTools) {
      if (!focusedSlug && !searchQuery) concealLooseTools();
      return;
    }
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

  function nodeMotion(node) {
    if (!node || node.appear == null) return 1;
    const v = +node.appear;
    return Number.isFinite(v) ? v : 1;
  }

  function nodeAppear(node) {
    return Math.max(0, Math.min(1, nodeMotion(node)));
  }

  // Off-screen nodes stay out of the draw. viewIn is 1 when settled.
  function nodeViewMotion(node) {
    if (!node || node.viewIn == null) return 1;
    if (introActive || kindMorph || exitingFocus || focusPendingSlug) return 1;
    const v = +node.viewIn;
    return Number.isFinite(v) ? v : 1;
  }

  function nodeDrawMotion(node) {
    const view = nodeViewMotion(node);
    if (view === 1) return nodeMotion(node);
    return nodeMotion(node) * view;
  }

  function viewportBounds(padPx) {
    const k = transform.k || 1;
    const pad = padPx / k;
    return {
      l: -transform.x / k - pad,
      t: -transform.y / k - pad,
      r: (width - transform.x) / k + pad,
      b: (height - transform.y) / k + pad,
    };
  }

  function insideViewport(node, bounds) {
    return (
      node.x >= bounds.l &&
      node.x <= bounds.r &&
      node.y >= bounds.t &&
      node.y <= bounds.b
    );
  }

  function seedViewportPresence() {
    if (!(width > 1) || !(height > 1)) return;
    const near = viewportBounds(36);
    viewEnterItems = [];
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      n._viewQueued = false;
      if (!n || n.visible === false || !Number.isFinite(n.x) || !Number.isFinite(n.y)) {
        n.viewAway = true;
        n.viewIn = 0;
        continue;
      }
      if (insideViewport(n, near)) {
        n.viewAway = false;
        n.viewIn = 1;
      } else {
        n.viewAway = true;
        n.viewIn = 0;
      }
    }
    iconPlateKey = "";
  }

  function beginViewEnter(list, now) {
    shuffleInPlace(list);
    const wave = Math.min(isMobile ? 560 : 720, 80 + list.length * 16);
    const dur = isMobile ? 460 : 520;
    const stagger = list.length > 1 ? wave / list.length : 0;
    for (let i = 0; i < list.length; i += 1) {
      const node = list[i];
      if (!node || node._viewQueued) continue;
      node._viewQueued = true;
      node.viewIn = 0;
      viewEnterItems.push({
        node,
        startAt: now + i * stagger,
        dur,
      });
    }
  }

  function stepViewEnter(now) {
    if (!viewEnterItems.length) return false;
    const next = [];
    for (let i = 0; i < viewEnterItems.length; i += 1) {
      const item = viewEnterItems[i];
      const node = item.node;
      if (!node || node.viewAway || node.visible === false) {
        if (node) node._viewQueued = false;
        continue;
      }
      const local = (now - item.startAt) / item.dur;
      if (local < 0) {
        node.viewIn = 0;
        next.push(item);
        continue;
      }
      if (local >= 1) {
        node.viewIn = 1;
        node._viewQueued = false;
        continue;
      }
      node.viewIn = easeOutBack(local);
      next.push(item);
    }
    const wasRunning = viewEnterItems.length > 0;
    viewEnterItems = next;
    const finished = wasRunning && !viewEnterItems.length;
    if (finished) iconPlateKey = "";
    return viewEnterItems.length > 0 || finished;
  }

  // Drop nodes that have left the screen. Ease a shuffled wave back in
  // when the camera brings them on screen again.
  function syncViewportPresence(now) {
    if (introActive || kindMorph || exitingFocus || focusPendingSlug) return false;
    if (!(width > 1) || !(height > 1)) return false;
    const near = viewportBounds(32);
    const far = viewportBounds(96);
    const entered = [];
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      if (!n || n.visible === false) continue;
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      if (n.viewAway) {
        if (!insideViewport(n, near)) continue;
        n.viewAway = false;
        n.viewIn = 0;
        entered.push(n);
      } else if (!insideViewport(n, far)) {
        n.viewAway = true;
        n.viewIn = 0;
        n._viewQueued = false;
      }
    }
    if (entered.length) beginViewEnter(entered, now);
    return stepViewEnter(now);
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
      // While a filter morph is running, scale/fade drives visibility.
      // A hard zero here made the toggle snap instead of playing out.
      if (kindMorph) return nodeMotion(node) > 0.02 ? 1 : 0;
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

  // Grow through the whole tween, overshoot, then settle
  function spawnMotion(t) {
    const p = Math.max(0, Math.min(1, t));
    if (p < 0.72) {
      const u = p / 0.72;
      return 1.34 * (1 - Math.pow(1 - u, 3));
    }
    const u = (p - 0.72) / 0.28;
    return 1.34 - 0.34 * (1 - Math.pow(1 - u, 2));
  }

  // Pop slightly, then shrink across the whole tween (not only the last sliver)
  function despawnMotion(t) {
    const p = Math.max(0, Math.min(1, t));
    if (p < 0.2) {
      const u = p / 0.2;
      return 1 + 0.28 * (1 - Math.pow(1 - u, 3));
    }
    const u = (p - 0.2) / 0.8;
    return 1.28 * (1 - u * u * u);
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

    const hubWave = isMobile ? 1550 : 1880;
    const toolWave = isMobile ? 1720 : 2220;
    const hubDur = 780;
    const toolDur = 580;
    const hubStagger = hubs.length > 1 ? hubWave / hubs.length : 0;
    const toolStagger = tools.length > 1 ? toolWave / tools.length : 0;
    // Tools begin once categories are partly on screen
    const toolDelay = hubWave * 0.42 + 200;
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
      seedViewportPresence();
      iconLagSamples.length = 0;
      iconLagLastAt = 0;
      iconLagReadyAt = performance.now() + 2500;
      scheduleRender();
    }

    requestAnimationFrame(frame);
  }

  function cancelIntroReveal() {
    introToken += 1;
    introActive = false;
    kindMorph = null;
  }

  function hideDisallowedNodes() {
    for (const n of nodes) {
      if (nodeAllowedByKinds(n, activeKinds)) continue;
      n.appear = 0;
      if (n.type === "tool") n.visible = false;
    }
  }

  // Randomized despawn + bloom. Stepped from the paint loop so each drawn
  // frame shows the next scale, and a late frame cannot skip the wave.
  function startKindFilterMorph(leaving, entering, onDone) {
    const token = ++introToken;
    const outList = shuffleInPlace(leaving.slice());
    const inList = shuffleInPlace(entering.slice());

    if (!outList.length && !inList.length) {
      kindMorph = null;
      if (typeof onDone === "function") onDone();
      return;
    }

    introActive = true;
    const outSpread = isMobile ? 640 : 920;
    const inSpread = isMobile ? 720 : 1040;
    const inLead = outList.length ? (isMobile ? 180 : 240) : 0;
    kindMorph = {
      token,
      onDone,
      elapsed: 0,
      lastNow: performance.now(),
      outItems: outList.map((node) => ({
        node,
        delay: Math.random() * outSpread,
        dur: (isMobile ? 420 : 500) + Math.random() * 180,
      })),
      inItems: inList.map((node) => ({
        node,
        delay: inLead + Math.random() * inSpread,
        dur: (isMobile ? 480 : 560) + Math.random() * 200,
      })),
    };
    scheduleRender();
  }

  function stepKindFilterMorph(now) {
    const morph = kindMorph;
    if (!morph) return;
    if (morph.token !== introToken) {
      kindMorph = null;
      return;
    }
    const dt = Math.min(34, Math.max(0, now - morph.lastNow));
    morph.lastNow = now;
    morph.elapsed += dt;
    const elapsed = morph.elapsed;
    let pending = false;

    for (let i = 0; i < morph.outItems.length; i += 1) {
      const item = morph.outItems[i];
      const local = (elapsed - item.delay) / item.dur;
      if (local < 0) {
        pending = true;
        continue;
      }
      if (local >= 1) {
        item.node.appear = 0;
        continue;
      }
      item.node.appear = despawnMotion(local);
      pending = true;
    }

    for (let i = 0; i < morph.inItems.length; i += 1) {
      const item = morph.inItems[i];
      const local = (elapsed - item.delay) / item.dur;
      if (local < 0) {
        item.node.appear = 0;
        pending = true;
        continue;
      }
      if (local >= 1) {
        item.node.appear = 1;
        continue;
      }
      item.node.appear = spawnMotion(local);
      pending = true;
    }

    sceneDirty = true;
    needsRender = true;
    if (pending) return;
    if (morph.token !== introToken) return;
    kindMorph = null;
    introActive = false;
    if (typeof morph.onDone === "function") morph.onDone();
  }

