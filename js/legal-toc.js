(function () {
  const toc = document.getElementById("legalToc");
  const tocNav = document.getElementById("legalTocNav");
  const tocHead = document.getElementById("legalTocHead");
  const tocToggle = document.getElementById("legalTocToggle");
  if (!toc || !tocNav || !tocHead || !tocToggle) return;

  const desktopQuery = window.matchMedia("(min-width: 980px)");
  const links = Array.prototype.slice.call(tocNav.querySelectorAll("a"));
  const sections = links
    .map((link) => document.getElementById((link.getAttribute("href") || "").slice(1)))
    .filter(Boolean);
  let desktopTocReady = false;
  let pinnedId = "";

  function setTocCollapsed(collapsed) {
    const next = desktopQuery.matches && collapsed;
    document.body.classList.toggle("legal-toc-collapsed", next);
    tocHead.setAttribute("aria-expanded", next ? "false" : "true");
    tocNav.hidden = next;
  }

  function setTocOpen(open) {
    const mobile = !desktopQuery.matches;
    const next = mobile && open;
    document.body.classList.toggle("legal-toc-open", next);
    tocToggle.setAttribute("aria-expanded", next ? "true" : "false");
    tocToggle.textContent = next ? "Close" : "Contents";
    toc.hidden = mobile && !next;
    if (next) {
      const current = tocNav.querySelector('[aria-current="location"]') || tocNav.querySelector("a");
      if (current) current.focus();
    }
  }

  function syncTocMode() {
    if (desktopQuery.matches) {
      document.body.classList.remove("legal-toc-open");
      toc.hidden = false;
      if (!desktopTocReady) {
        setTocCollapsed(false);
        desktopTocReady = true;
      }
      tocNav.hidden = document.body.classList.contains("legal-toc-collapsed");
      tocToggle.setAttribute("aria-expanded", "false");
      tocToggle.textContent = "Contents";
      tocHead.setAttribute(
        "aria-expanded",
        document.body.classList.contains("legal-toc-collapsed") ? "false" : "true"
      );
      return;
    }
    desktopTocReady = false;
    document.body.classList.remove("legal-toc-collapsed");
    tocNav.hidden = false;
    setTocOpen(document.body.classList.contains("legal-toc-open"));
  }

  function headerOffset() {
    const header = document.getElementById("header");
    return header ? Math.round(header.getBoundingClientRect().height) : 64;
  }

  function markCurrent(id) {
    links.forEach((link) => {
      const on = link.getAttribute("href") === "#" + id;
      if (on) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  }

  function currentSection() {
    if (pinnedId && document.getElementById(pinnedId)) return document.getElementById(pinnedId);
    const offset = headerOffset() + 24;
    let current = sections[0];
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].getBoundingClientRect().top - offset <= 0) current = sections[i];
    }
    return current;
  }

  function scrollToSection(id) {
    const section = document.getElementById(id);
    if (!section) return;
    pinnedId = id;
    const top = window.scrollY + section.getBoundingClientRect().top - headerOffset() - 12;
    window.scrollTo({ top: Math.max(0, top), behavior: "auto" });
    history.replaceState(null, "", "#" + id);
    markCurrent(id);
  }

  function releasePin() {
    pinnedId = "";
  }

  tocHead.addEventListener("click", () => {
    if (!desktopQuery.matches) return;
    setTocCollapsed(!document.body.classList.contains("legal-toc-collapsed"));
  });

  tocToggle.addEventListener("click", () => {
    setTocOpen(!document.body.classList.contains("legal-toc-open"));
  });

  tocNav.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    const id = (link.getAttribute("href") || "").slice(1);
    if (!id) return;
    event.preventDefault();
    scrollToSection(id);
    if (!desktopQuery.matches) setTocOpen(false);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && document.body.classList.contains("legal-toc-open")) {
      setTocOpen(false);
      tocToggle.focus();
    }
  });

  window.addEventListener("wheel", releasePin, { passive: true });
  window.addEventListener("touchmove", releasePin, { passive: true });
  window.addEventListener("keydown", (event) => {
    if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) releasePin();
  });

  window.addEventListener(
    "scroll",
    () => {
      const section = currentSection();
      if (section) markCurrent(section.id);
    },
    { passive: true }
  );

  if (desktopQuery.addEventListener) desktopQuery.addEventListener("change", syncTocMode);
  else desktopQuery.addListener(syncTocMode);

  syncTocMode();
  const hash = (location.hash || "").slice(1);
  if (hash && document.getElementById(hash)) {
    requestAnimationFrame(() => scrollToSection(hash));
  } else if (sections[0]) {
    markCurrent(sections[0].id);
  }
})();
