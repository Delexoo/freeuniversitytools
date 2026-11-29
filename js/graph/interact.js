  /* Search, focus enter and exit. */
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
    // Start icon upgrades immediately so focus view lands with sharper icons.
    prefetchFocusIcons(slug);
    window.requestAnimationFrame(() => prefetchFocusIcons(slug));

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
        if (nodeMatchesSlug(n, slug)) {
          n.viewAway = false;
          n.viewIn = 1;
          n._viewQueued = false;
        }
      }
      restartSimulation();
      scheduleRender();
      // Swap the soft overview atlas for crisp per-tool icons while focused.
      prefetchFocusIcons(slug);
      window.requestAnimationFrame(() => prefetchFocusIcons(slug));

      animateFocusSpread(slug, token, () => {
        if (token !== focusAnimToken || focusedSlug !== slug) return;
        if (simulation) simulation.alphaTarget(LIVE_ALPHA);
        prefetchFocusIcons(slug);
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
      if (!hideTools && overview && overview.has(node.id)) {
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
      if (!hideTools && !focusedSlug) ensureOverviewToolsVisible();
      if (hintEl && !focusedSlug) hintEl.classList.remove("is-hidden");
      if (prev && !focusedSlug) defaultCamera({ animate: true });
      restartSimulation(0.05);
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
    restartSimulation(0.05);
    if (matchIds.size) cameraToMatches();
    else scheduleRender();
    announce(
      matchIds.size
        ? matchIds.size + " tool" + (matchIds.size === 1 ? "" : "s") + " found"
        : "No tools found"
    );
  }

