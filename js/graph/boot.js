  /* Pointer input, saved settings, and startup. */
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
    // Block browser autoscroll so middle-mouse can pan the map.
    const blockMiddleDefault = (e) => {
      if (e.button === 1) e.preventDefault();
    };
    canvas.addEventListener("pointerdown", blockMiddleDefault, {
      capture: true,
    });
    canvas.addEventListener("mousedown", blockMiddleDefault, { capture: true });
    canvas.addEventListener("auxclick", (e) => {
      if (e.button === 1) e.preventDefault();
    });

    zoomBehavior = d3
      .zoom()
      .scaleExtent([0.12, 4])
      .filter((event) => {
        if (draggingNode) return false;
        if (event.type === "wheel") return true;
        if (event.ctrlKey) return true;
        // Always allow pinch-zoom
        if (event.touches && event.touches.length > 1) return true;
        const button = event.button;
        // Left (0) and middle (1) pan; ignore right-click / other buttons
        if (button != null && button !== 0 && button !== 1) return false;
        // Middle mouse always pans, even when starting on a node
        if (button === 1) return true;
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
          syncSearchClear();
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
      const allowedPrices = new Set(
        priceFilterInputs
          .map((input) => input.getAttribute("data-price"))
          .filter(Boolean)
      );
      const prices = Array.isArray(data.prices)
        ? data.prices.filter((price) => typeof price === "string" && allowedPrices.has(price))
        : [];
      return {
        kinds,
        prices,
        hideTools: typeof data.hideTools === "boolean" ? data.hideTools : null,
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
          prices: Array.from(activePrices),
          ...(hideToolsChosen ? { hideTools: !!hideTools } : {}),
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

  function kindFilterAnnouncement() {
    if (!activeKinds.size && !activePrices.size) return "Only free tools";
    const labels = [];
    if (activeKinds.has("github")) labels.push("GitHub repos");
    if (activeKinds.has("website")) labels.push("websites");
    if (activeKinds.has("ai")) labels.push("AI tools");
    labels.push(activePrices.has("paid") ? "paid tools" : "free tools");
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

  function applyShowIcons(disabled, announcement) {
    showIcons = !disabled;
    if (iconsToggle) {
      iconsToggle.checked = disabled;
      iconsToggle.setAttribute("aria-checked", disabled ? "true" : "false");
    }
    iconLagSamples.length = 0;
    iconLagReadyAt = performance.now() + (showIcons ? 2500 : 4000);
    if (showIcons) {
      prefetchVisibleIcons();
    } else {
      iconQueueLocal = [];
      iconQueueRemote = [];
      iconQueued.clear();
      iconPlateKey = "";
    }
    updateFiltersCount();
    writeGraphSettings();
    scheduleRender();
    if (announcement) announce(announcement);
  }

  function syncHideToolsToggle() {
    if (!toolsToggle) return;
    toolsToggle.checked = !!hideTools;
    toolsToggle.setAttribute("aria-checked", hideTools ? "true" : "false");
  }

  function revealToolsForHideToggle() {
    if (focusedSlug || focusPendingSlug) {
      scheduleRender();
      return;
    }
    iconPlateKey = "";
    animateHideToolsToggle(!!hideTools);
  }

  function applyAutomaticHideTools() {
    if (hideToolsChosen) return;
    const next = mobileHidesTools();
    if (next === hideTools) {
      syncHideToolsToggle();
      return;
    }
    hideTools = next;
    syncHideToolsToggle();
    revealToolsForHideToggle();
    updateFiltersCount();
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
      if (saved && typeof saved.hideTools === "boolean") {
        hideTools = saved.hideTools;
        hideToolsChosen = true;
      } else {
        hideTools = mobileHidesTools();
        hideToolsChosen = false;
      }
      syncHideToolsToggle();
      toolsToggle.addEventListener("change", () => {
        hideToolsChosen = true;
        hideTools = !!toolsToggle.checked;
        syncHideToolsToggle();
        revealToolsForHideToggle();
        updateFiltersCount();
        writeGraphSettings();
        announce(
          hideTools
            ? "Tools stay hidden until you open a category or search"
            : "Tools shown on the map"
        );
      });
    }

    if (iconsToggle) {
      // Checked = disable icons; default off so icons show
      iconsToggle.checked = !!(saved && saved.showIcons === false);
      showIcons = !iconsToggle.checked;
      iconsToggle.setAttribute("aria-checked", iconsToggle.checked ? "true" : "false");
      iconsToggle.addEventListener("change", () => {
        applyShowIcons(
          !!iconsToggle.checked,
          iconsToggle.checked ? "Tool icons disabled" : "Tool icons enabled"
        );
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
        const prevPrices = new Set(activePrices);
        syncKindFilterState();
        writeGraphSettings();
        applyKindFilters({ animateCamera: true, prevKinds, prevPrices });
        announce(kindFilterAnnouncement());
        if (focusedSlug) showCategoryInfo(focusedSlug);
        else if (focusPendingSlug) {
          showCategoryInfo(focusPendingSlug, { reveal: false });
        }
      });
    }
    const savedPrices = new Set((saved && saved.prices) || []);
    for (const input of priceFilterInputs) {
      const price = input.getAttribute("data-price");
      input.checked = !!(price && savedPrices.has(price));
      input.setAttribute("aria-checked", input.checked ? "true" : "false");
      input.addEventListener("change", () => {
        const prevKinds = new Set(activeKinds);
        const prevPrices = new Set(activePrices);
        syncKindFilterState();
        writeGraphSettings();
        applyKindFilters({ animateCamera: true, prevKinds, prevPrices });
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

  function syncSearchClear() {
    if (!searchForm || !searchInput) return;
    const hasValue = Boolean(searchInput.value);
    searchForm.classList.toggle("has-value", hasValue);
    if (searchClear) searchClear.hidden = !hasValue;
  }

  function clearGraphSearch() {
    if (!searchInput) return;
    searchInput.value = "";
    syncSearchClear();
    updateSearch("");
    searchInput.focus();
  }

  function setupSearch() {
    if (!searchForm || !searchInput) return;

    let debounce = null;
    searchInput.addEventListener("input", () => {
      syncSearchClear();
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => updateSearch(searchInput.value), 120);
    });
    syncSearchClear();

    if (searchClear) {
      searchClear.addEventListener("mousedown", (event) => {
        event.preventDefault();
      });
      searchClear.addEventListener("click", clearGraphSearch);
    }

    searchInput.addEventListener("focus", () => {
      if (focusedSlug || focusPendingSlug) return;
      setSearchVisible(true);
      setSearchDocked(false);
      if (isMobile && simulation) {
        // Keyboard typing should feel stable; stop graph churn while focused.
        simulation.alphaTarget(0);
      }
      if (hintEl && isMobile) hintEl.classList.add("is-hidden");
      // Next frame: keyboard / visualViewport often settle after focus.
      syncSearchKeyboardPose();
      window.requestAnimationFrame(() => syncSearchKeyboardPose());
    });

    searchInput.addEventListener("blur", () => {
      window.requestAnimationFrame(() => {
        if (isMobile && simulation) {
          simulation.alphaTarget(LIVE_ALPHA);
        }
        syncSearchKeyboardPose();
        if (
          hintEl &&
          !searchDocked &&
          !searchQuery &&
          !focusedSlug &&
          !focusPendingSlug
        ) {
          hintEl.classList.remove("is-hidden");
        }
      });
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
          clearGraphSearch();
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
    hintEl.classList.remove("is-ready");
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
    window.requestAnimationFrame(() => {
      hintEl.classList.add("is-ready");
    });
  }

  function setGraphHintMessage(message) {
    if (!hintEl) return;
    hintEl.removeAttribute("aria-busy");
    hintEl.classList.remove("is-ready");
    const countEl = hintEl.querySelector(".graph-hint-count");
    if (!countEl) return;
    countEl.classList.remove("is-loading");
    countEl.removeAttribute("aria-label");
    countEl.hidden = false;
    countEl.textContent = message;
    window.requestAnimationFrame(() => {
      hintEl.classList.add("is-ready");
    });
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
      syncSearchKeyboardPose();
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
      const descPromise = fetch(DESC_URL)
        .then((res) => (res.ok ? res.json() : {}))
        .catch(() => ({}));
      const [catsRes, toolsRes, descriptions] = await Promise.all([
        fetch(CATS_URL),
        fetch(DATA_URL),
        descPromise,
        atlasPromise,
      ]);
      if (!catsRes.ok || !toolsRes.ok) throw new Error("fetch failed");
      const categories = await catsRes.json();
      const tools = await toolsRes.json();
      rememberToolDescriptions(descriptions);
      // Yield so the loading frame can paint before the heavy graph build
      await new Promise((r) => requestAnimationFrame(() => r()));
      buildGraph(categories, tools);
      setGraphHint(Array.isArray(tools) ? tools.length : 0);
      restartSimulation();
      // Frame the spread layout; living gravity keeps dots bumping near their homes
      defaultCamera({ animate: false });
      announce(
        "Legacy ready. " +
          categories.length +
          " categories, " +
          (Array.isArray(tools) ? tools.length : 0) +
          " tools."
      );
      startIntroReveal();
      maybeEnterFocusFromHash();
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
