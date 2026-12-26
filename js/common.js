// Unique visitors for the menu.
// hits.sh adds 1 on every SVG request and has no unique-visitor switch.
// r3 is a fresh counter. hits.sh cannot zero the old r2 total.
// The menu image reads the stored total and does not add a view.
// The first visit in a browser sends one counting request. localStorage remembers it.
function mountViewCount() {
  const host = window.location.hostname || "";
  const local =
    !host ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".local");
  const seenKey = "fut-unique-view-r3";
  const totalBadge =
    "https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fhits.sh%2Fapi%2Furns%2Ffreeuniversitytools.com%2Fr3&query=%24.total&label=View&color=a1a1aa&labelColor=a1a1aa&style=flat-square&cacheSeconds=300";
  let countThisBrowser = false;
  if (!local) {
    try {
      countThisBrowser = localStorage.getItem(seenKey) !== "1";
      if (countThisBrowser) localStorage.setItem(seenKey, "1");
    } catch (err) {
      countThisBrowser = false;
    }
  }

  document.querySelectorAll("[data-updated]").forEach((btn) => {
    if (btn.closest(".legal-meta")) return;
    const parent = btn.parentElement;
    if (!parent || parent.querySelector("[data-view-count]")) return;
    const line = document.createElement("p");
    line.className = "nav-view-count";
    line.setAttribute("data-view-count", "");
    if (local) {
      line.textContent = "View: -";
    } else {
      const img = document.createElement("img");
      img.alt = "Unique views";
      img.height = 20;
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      img.src = totalBadge;
      line.appendChild(img);
    }
    btn.insertAdjacentElement("afterend", line);
  });

  if (countThisBrowser) {
    const ping = new Image();
    ping.referrerPolicy = "no-referrer";
    ping.src =
      "https://hits.sh/freeuniversitytools.com/r3.svg?view=total&style=flat-square&label=View&color=a1a1aa&labelColor=a1a1aa";
  }
}

// Fixed legal / install dock (bottom on every page)
(function () {
  if (document.getElementById("legalDock")) return;

  const script =
    document.currentScript ||
    document.querySelector('script[src*="common.js"]');
  const scriptSrc =
    script && script.getAttribute("src")
      ? script.getAttribute("src")
      : "js/common.js";
  const inSubfolder = scriptSrc.includes("../");
  const root = inSubfolder ? "../" : "";
  const policyHref = root + "legal.html";
  const manifestHref = root + "manifest.webmanifest";
  const iconHref = root + "doc/FreeUniversityTools.webp";
  const swHref = root + "sw.js";

  const onPolicyPage = /(policy|legal)\.html$/i.test(window.location.pathname);
  if (onPolicyPage) return;

  // PWA head tags (once per page)
  function ensureHeadLink(rel, href, attrs) {
    if (document.querySelector(`link[rel="${rel}"][href="${href}"]`)) return;
    const link = document.createElement("link");
    link.rel = rel;
    link.href = href;
    if (attrs) Object.entries(attrs).forEach(([k, v]) => link.setAttribute(k, v));
    document.head.appendChild(link);
  }
  function ensureMeta(name, content) {
    let el = document.querySelector(`meta[name="${name}"]`);
    if (!el) {
      el = document.createElement("meta");
      el.name = name;
      document.head.appendChild(el);
    }
    el.content = content;
  }

  ensureHeadLink("manifest", manifestHref);
  ensureHeadLink("apple-touch-icon", iconHref);
  ensureMeta("mobile-web-app-capable", "yes");
  ensureMeta("apple-mobile-web-app-capable", "yes");
  ensureMeta("apple-mobile-web-app-status-bar-style", "default");
  ensureMeta("apple-mobile-web-app-title", "freeuniversitytools");
  if (!document.querySelector('meta[name="theme-color"]')) {
    ensureMeta("theme-color", "#0a6b5c");
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register(swHref).catch(() => {});
    });
  }

  const dock = document.createElement("div");
  dock.id = "legalDock";
  dock.className = "legal-dock";
  dock.setAttribute("role", "group");
  dock.setAttribute("aria-label", "Site actions");

  const badge = document.createElement("a");
  badge.id = "legalBadge";
  badge.className = "legal-badge";
  badge.href = policyHref;
  badge.setAttribute("aria-label", "Legal");
  badge.textContent = "Legal";

  const installBtn = document.createElement("button");
  installBtn.id = "installAppBtn";
  installBtn.type = "button";
  installBtn.className = "legal-badge install-app-btn";
  installBtn.setAttribute("aria-label", "Install app to this device");
  installBtn.textContent = "Install app";

  dock.appendChild(badge);
  dock.appendChild(installBtn);
  document.body.appendChild(dock);

  const isHomeGraph = document.body.classList.contains("page-home-body");
  const menuInstallBtn = document.getElementById("menuInstallAppBtn");

  let deferredPrompt = null;
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  function setInstallLabel(text) {
    installBtn.textContent = text;
    if (menuInstallBtn) menuInstallBtn.textContent = text;
  }

  function setInstallHidden(hidden) {
    installBtn.hidden = hidden;
    if (menuInstallBtn) menuInstallBtn.hidden = hidden;
  }

  if (isStandalone) {
    setInstallHidden(true);
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    setInstallHidden(false);
    setInstallLabel("Install app");
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    setInstallLabel("Installed");
    setTimeout(() => {
      setInstallHidden(true);
    }, 1600);
  });

  // Legal + Install live in the full-screen menu; keep dock for install logic only
  const hasSiteMenu = Boolean(document.getElementById("menuInstallAppBtn"));
  if (isHomeGraph || hasSiteMenu) {
    dock.setAttribute("hidden", "");
    dock.style.display = "none";
  }

  function isIos() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent);
  }

  function closeInstallSheet(immediate) {
    const el = document.getElementById("installHelpModal");
    if (!el) return;
    if (immediate) {
      el.remove();
      return;
    }
    el.classList.remove("is-open");
    window.setTimeout(() => el.remove(), 180);
  }

  function showInstallSheet({ canPrompt }) {
    closeInstallSheet(true);
    const overlay = document.createElement("div");
    overlay.id = "installHelpModal";
    overlay.className = "install-sheet";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "installHelpTitle");

    let bodyHtml = "";
    let actionsHtml = "";

    if (canPrompt) {
      bodyHtml = `
        <p class="install-sheet-lede">Add this site to your device. It opens in its own window.</p>`;
      actionsHtml = `
        <div class="install-sheet-actions">
          <button type="button" class="install-sheet-secondary" data-install-dismiss>Not now</button>
          <button type="button" class="install-sheet-primary" data-install-confirm>Install</button>
        </div>`;
    } else {
      let steps = "";
      if (isIos()) {
        steps = `
          <ol class="install-sheet-steps">
            <li>Tap Share in Safari</li>
            <li>Choose Add to Home Screen</li>
            <li>Tap Add</li>
          </ol>`;
      } else if (/android/i.test(navigator.userAgent)) {
        steps = `
          <ol class="install-sheet-steps">
            <li>Open the browser menu</li>
            <li>Tap Install app or Add to Home screen</li>
            <li>Confirm</li>
          </ol>`;
      } else {
        steps = `
          <ol class="install-sheet-steps">
            <li>Open the browser menu</li>
            <li>Choose Install, or Apps then Install this site</li>
            <li>Confirm</li>
          </ol>`;
      }
      bodyHtml = `
        <p class="install-sheet-lede">This browser needs a couple of taps.</p>
        ${steps}`;
      actionsHtml = `
        <div class="install-sheet-actions">
          <button type="button" class="install-sheet-primary" data-install-dismiss>Close</button>
        </div>`;
    }

    overlay.innerHTML = `
      <div class="install-sheet-panel">
        <h2 id="installHelpTitle">Install app</h2>
        ${bodyHtml}
        ${actionsHtml}
      </div>`;

    const onKey = (e) => {
      if (e.key === "Escape") {
        closeInstallSheet();
        document.removeEventListener("keydown", onKey);
      }
    };

    overlay.addEventListener("click", async (e) => {
      if (e.target === overlay || e.target.closest("[data-install-dismiss]")) {
        closeInstallSheet();
        document.removeEventListener("keydown", onKey);
        return;
      }

      const confirmBtn = e.target.closest("[data-install-confirm]");
      if (!confirmBtn || !deferredPrompt) return;

      confirmBtn.disabled = true;
      closeInstallSheet();
      document.removeEventListener("keydown", onKey);

      try {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
      } catch (_) {
        /* user dismissed native prompt */
      }
      deferredPrompt = null;
    });

    document.addEventListener("keydown", onKey);
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add("is-open"));
    overlay.querySelector(".install-sheet-primary")?.focus();
  }

  function openInstall() {
    if (isStandalone) return;
    showInstallSheet({ canPrompt: Boolean(deferredPrompt) });
  }

  installBtn.addEventListener("click", openInstall);
  if (menuInstallBtn) {
    menuInstallBtn.addEventListener("click", openInstall);
  }
})();

// Home is the simple landing page; the map lives on legacy.html.


// Full-screen hamburger menu
(function setupSiteMenu() {
  const menuToggle =
    document.getElementById("menuToggle") ||
    document.getElementById("mobileMenuToggle");
  const mainNav = document.getElementById("mainNav");
  if (!menuToggle || !mainNav) return;

  const labelEl = menuToggle.querySelector(".menu-toggle-label");

  // Keep the sheet on the viewport. A transformed or filtered header
  // would otherwise trap position:fixed and leave the page showing around it.
  if (mainNav.parentElement !== document.body) {
    document.body.appendChild(mainNav);
  }

  function setLabel(text) {
    if (labelEl) labelEl.textContent = text;
  }

  function closeMenu() {
    mainNav.classList.remove("is-open", "mobile-open");
    mainNav.setAttribute("aria-hidden", "true");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Open menu");
    setLabel("Menu");
    document.body.classList.remove("menu-open", "mobile-nav-open");
  }

  function restartStackDeal() {
    mainNav
      .querySelectorAll(".site-menu-links .nav-link, .nav-updated")
      .forEach((el) => {
        el.style.animation = "none";
        // Force reflow so the deal-in animation can replay
        void el.offsetWidth;
        el.style.animation = "";
      });
  }

  function openMenu() {
    document.body.classList.add("menu-open", "mobile-nav-open");
    mainNav.classList.add("is-open", "mobile-open");
    mainNav.setAttribute("aria-hidden", "false");
    menuToggle.setAttribute("aria-expanded", "true");
    menuToggle.setAttribute("aria-label", "Close menu");
    setLabel("Close");
    restartStackDeal();
  }

  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.setAttribute("aria-controls", "mainNav");

  menuToggle.addEventListener("click", function (e) {
    e.stopPropagation();
    if (mainNav.classList.contains("is-open") || mainNav.classList.contains("mobile-open")) {
      closeMenu();
    } else {
      openMenu();
    }
  });

  mainNav
    .querySelectorAll(".nav-link, [data-updated], [data-menu-install]")
    .forEach((link) => {
      link.addEventListener("click", closeMenu);
    });

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!mainNav.classList.contains("is-open") && !mainNav.classList.contains("mobile-open")) {
      return;
    }
    closeMenu();
  });
})();

// Last updated: latest commit on the public GitHub repo
(function setupLastUpdated() {
  const REPO_URL = "https://github.com/Delexoo/freeuniversitytools";
  const COMMITS_URL =
    "https://api.github.com/repos/Delexoo/freeuniversitytools/commits?per_page=1";
  let committedAt = 0;
  let fetchedAt = 0;
  let loading = false;

  function agoLabel(then) {
    const sec = Math.max(0, Math.floor((Date.now() - then) / 1000));
    const minutes = Math.floor(sec / 60);
    const hours = Math.floor(sec / 3600);
    const days = Math.floor(sec / 86400);
    const weeks = Math.floor(days / 7);
    const months = Math.floor(days / 30);
    const years = Math.floor(days / 365);
    let count = sec;
    let unit = "second";
    if (years >= 1) {
      count = years;
      unit = "year";
    } else if (months >= 1) {
      count = months;
      unit = "month";
    } else if (weeks >= 1) {
      count = weeks;
      unit = "week";
    } else if (days >= 1) {
      count = days;
      unit = "day";
    } else if (hours >= 1) {
      count = hours;
      unit = "hour";
    } else if (minutes >= 1) {
      count = minutes;
      unit = "minute";
    }
    const word = count === 1 ? unit : unit + "s";
    return "Last updated: " + count + " " + word + " ago";
  }

  function links() {
    return Array.from(document.querySelectorAll("[data-updated]"));
  }

  function paint() {
    if (!committedAt) return;
    const text = agoLabel(committedAt);
    links().forEach((link) => {
      link.textContent = text;
    });
  }

  function ensureLinks() {
    document.querySelectorAll(".nav-dropdown-content, .site-menu").forEach((menu) => {
      if (menu.querySelector("[data-updated]")) return;
      const link = document.createElement("a");
      link.className = "nav-link nav-updated";
      link.setAttribute("data-updated", "");
      link.href = REPO_URL;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Last updated: …";
      const old = menu.querySelector("[data-hard-refresh]");
      if (old) old.replaceWith(link);
      else menu.appendChild(link);
    });
  }

  async function loadCommit() {
    if (loading) return;
    if (fetchedAt && Date.now() - fetchedAt < 60000) {
      paint();
      return;
    }
    loading = true;
    try {
      const res = await fetch(COMMITS_URL, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!res.ok) return;
      const data = await res.json();
      const commit = data && data[0] && data[0].commit;
      const stamp =
        (commit && commit.committer && commit.committer.date) ||
        (commit && commit.author && commit.author.date);
      const parsed = stamp ? Date.parse(stamp) : NaN;
      if (!Number.isFinite(parsed)) return;
      committedAt = parsed;
      fetchedAt = Date.now();
      paint();
    } catch {
      /* leave the placeholder if GitHub is unreachable */
    } finally {
      loading = false;
    }
  }

  ensureLinks();
  mountViewCount();
  loadCommit();
  window.setInterval(paint, 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") loadCommit();
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest("#menuToggle, #mobileMenuToggle")) loadCommit();
  });
})();

(function () {
  const nav = document.querySelector(".page-nav");
  const stack = document.querySelector(".page-nav-stack");
  const menu = document.getElementById("pageMenu");
  const openBtn = document.getElementById("pageMenuBtn");
  const closeBtn = document.getElementById("pageMenuClose");
  if (!nav || !stack || !menu || !openBtn || !closeBtn) return;

  const mobileQuery = window.matchMedia("(max-width: 760px)");
  let closeTimer = 0;

  function pinMenuBtn(pin) {
    if (!pin) {
      openBtn.style.position = "";
      openBtn.style.top = "";
      openBtn.style.left = "";
      openBtn.style.zIndex = "";
      return;
    }
    const rect = openBtn.getBoundingClientRect();
    openBtn.style.position = "fixed";
    openBtn.style.top = rect.top + "px";
    openBtn.style.left = rect.left + "px";
    openBtn.style.zIndex = "70";
  }

  function setMenuOpen(open) {
    const next = mobileQuery.matches && open;
    window.clearTimeout(closeTimer);
    if (next) {
      pinMenuBtn(true);
      menu.hidden = false;
      menu.setAttribute("aria-hidden", "false");
      void menu.offsetWidth;
      menu.classList.add("is-open");
      document.body.classList.add("page-menu-open");
      openBtn.setAttribute("aria-expanded", "true");
      openBtn.setAttribute("aria-label", "Close menu");
      return;
    }
    menu.classList.remove("is-open");
    document.body.classList.remove("page-menu-open");
    openBtn.setAttribute("aria-expanded", "false");
    openBtn.setAttribute("aria-label", "Open menu");
    if (menu.contains(document.activeElement)) openBtn.focus();
    closeTimer = window.setTimeout(() => {
      if (document.body.classList.contains("page-menu-open")) return;
      menu.hidden = true;
      menu.setAttribute("aria-hidden", "true");
      pinMenuBtn(false);
    }, 340);
  }

  function syncMenuPlacement() {
    if (mobileQuery.matches) {
      if (stack.parentElement !== menu) menu.appendChild(stack);
      return;
    }
    if (stack.parentElement !== nav) nav.appendChild(stack);
    setMenuOpen(false);
  }

  openBtn.addEventListener("click", () => {
    setMenuOpen(!document.body.classList.contains("page-menu-open"));
  });
  closeBtn.addEventListener("click", () => setMenuOpen(false));
  menu.addEventListener("click", (event) => {
    if (event.target.closest("a, [data-menu-install]")) setMenuOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && document.body.classList.contains("page-menu-open")) setMenuOpen(false);
  });
  if (typeof mobileQuery.addEventListener === "function") {
    mobileQuery.addEventListener("change", syncMenuPlacement);
  } else if (typeof mobileQuery.addListener === "function") {
    mobileQuery.addListener(syncMenuPlacement);
  }
  window.addEventListener("resize", () => {
    if (!document.body.classList.contains("page-menu-open")) return;
    pinMenuBtn(false);
    pinMenuBtn(true);
  });
  syncMenuPlacement();
})();

// Header scroll effect (passive + rAF for lighter scroll work)
(function () {
  const header = document.getElementById("header");
  if (!header) return;
  let ticking = false;
  window.addEventListener(
    "scroll",
    function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        header.classList.toggle("scrolled", window.scrollY > 50);
        ticking = false;
      });
    },
    { passive: true }
  );
})();
