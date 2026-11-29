  /* Screen size, search dock, and node radius. */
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
    ICON_MAX_INFLIGHT =
      isMobile || isCoarse
        ? focusedSlug || focusPendingSlug
          ? 6
          : 3
        : 6;
    syncGraphResolutionProfile();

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
    applyAutomaticHideTools();
    syncSearchKeyboardPose();
  }

  function mobileHidesTools() {
    return true;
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

  function searchInputFocused() {
    return !!(searchInput && document.activeElement === searchInput);
  }

  function searchTypingActive() {
    return !!(isMobile && searchInputFocused() && !searchDocked);
  }

  function syncGraphResolutionProfile() {
    const nativeDpr = window.devicePixelRatio || 1;
    let cap = 1.35;
    if (isMobile || isCoarse) {
      if (searchTypingActive()) cap = 1.2;
      else if (focusedSlug || focusPendingSlug) cap = 1.6;
      else cap = 1.32;
    }
    const next = Math.min(nativeDpr, cap);
    if (!next || Math.abs(next - dpr) < 0.01) return;
    dpr = next;
    // Resize backing buffers immediately so sharpness/perf changes apply without
    // waiting for a viewport resize event.
    if (!canvas || !ctx || !width || !height) return;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sceneDirty = true;
    iconPlateKey = "";
    scheduleRender();
  }

  // Keep the undocked pill in the visible area above the keyboard.
  // 50dvh centers into the layout viewport, which slides under the chrome on iOS.
  function syncSearchKeyboardPose() {
    if (!searchWrap) return;
    if (searchDocked || !isMobile || !searchInputFocused()) {
      searchWrap.classList.remove("is-typing");
      searchWrap.style.removeProperty("--search-y");
      syncGraphResolutionProfile();
      return;
    }
    searchWrap.classList.add("is-typing");
    const vv = window.visualViewport;
    const viewTop = vv ? vv.offsetTop : 0;
    const viewH = vv ? vv.height : window.innerHeight || 0;
    const pad = 12;
    const menuBtn = document.getElementById("menuToggle");
    const menuBottom = menuBtn
      ? menuBtn.getBoundingClientRect().bottom
      : viewTop + 52;
    let y = Math.max(viewTop + pad, menuBottom + 10);
    const maxY = viewTop + Math.max(pad, viewH - 64);
    if (y > maxY) y = maxY;
    searchWrap.style.setProperty("--search-y", Math.round(y) + "px");
    syncGraphResolutionProfile();
  }

  function searchPillNearCenter() {
    if (searchDocked || focusedSlug || focusPendingSlug || exitingFocus) return false;
    if (!searchWrap || searchWrap.classList.contains("is-hidden")) return false;
    if (isMobile && searchWrap.classList.contains("is-typing")) return false;
    const rect = searchWrap.getBoundingClientRect();
    // Before the first layout, the pill rests in the center.
    if (!rect.width || !rect.height) return true;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return Math.hypot(cx - window.innerWidth / 2, cy - window.innerHeight / 2) < 80;
  }

  function layoutHoleAmount() {
    if (!searchPillNearCenter()) return 0.05;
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

  function applySearchLayout() {
    refreshHubHomesFromLayout({ moveNodes: false });
    if (!focusedSlug && !focusPendingSlug && simulation) {
      ensureOverviewToolsVisible();
      applyFocusForces();
      simulation.alpha(0.12).alphaTarget(LIVE_ALPHA).restart();
    }
    scheduleRender();
  }

  function setSearchDocked(docked) {
    if (searchDocked === docked) return;
    searchDocked = docked;
    if (searchWrap) searchWrap.classList.toggle("is-docked", docked);
    syncSearchKeyboardPose();

    if (hintEl && !searchQuery && !focusedSlug) {
      // On phones the count sits under the pill and crowds the keyboard view.
      const hideHint = docked || (isMobile && searchInputFocused());
      hintEl.classList.toggle("is-hidden", hideHint);
    }

    window.clearTimeout(searchDockTimer);
    // Bringing the pill back must not retarget the whole layout. Only nodes
    // that actually sit under the pill ease aside, and only once it arrives.
    if (!docked && searchWrap) {
      const onEnd = (event) => {
        if (event.propertyName !== "transform") return;
        searchWrap.removeEventListener("transitionend", onEnd);
        window.clearTimeout(searchDockTimer);
        easeNodesOffSearch();
      };
      searchWrap.addEventListener("transitionend", onEnd);
      searchDockTimer = window.setTimeout(() => {
        searchWrap.removeEventListener("transitionend", onEnd);
        easeNodesOffSearch();
      }, 1800);
      scheduleRender();
      return;
    }

    applySearchLayout();
  }

  function easeNodesOffSearch() {
    if (searchDocked || focusedSlug || focusPendingSlug || !simulation) return;
    if (!searchPillNearCenter()) return;
    applyFocusForces();
    simulation.alpha(0.08).alphaTarget(LIVE_ALPHA).restart();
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

