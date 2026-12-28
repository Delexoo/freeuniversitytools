/* Minimal service worker, required for installable PWA */
const CACHE = "fut-shell-v204";
const ICON_CACHE = "fut-icons-v1";
const SHELL = [
  "./",
  "./index.html",
  "./legacy.html",
  "./manifest.webmanifest",
  "./doc/favicon-32.png",
  "./doc/icon-192.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all(SHELL.map((url) => cache.add(url).catch(() => undefined)))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE && k !== ICON_CACHE).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const path = url.pathname;
  // Tool icons outlive shell bumps; bump ICON_CACHE to refresh them
  const toolIcon = path.includes("/doc/tool-icons/");
  const iconAsset = toolIcon || /\.(webp|png|jpg|jpeg|gif|ico|svg)$/i.test(path);

  // Network-first for shell + graph assets so updates are not stuck on stale SW cache
  const networkFirst =
    /\.(js|css)$/i.test(path) ||
    path.endsWith("/index.html") ||
    path.endsWith("/tools.html") ||
    path.endsWith("/about.html") ||
    path.endsWith("/policy.html") ||
    path.endsWith("/legal.html") ||
    path === "/" ||
    path === "/graph.html" ||
    path === "/legacy.html" ||
    path === "/tools" ||
    path === "/tools/" ||
    path === "/about" ||
    path === "/about/" ||
    path === "/why" ||
    path === "/why/" ||
    path === "/list" ||
    path === "/list/" ||
    path.endsWith("/list.html") ||
    path === "/issues" ||
    path === "/issues/" ||
    path === "/policy" ||
    path === "/policy/" ||
    path === "/legal" ||
    path === "/legal/" ||
    path === "/robots.txt" ||
    path === "/sitemap.xml" ||
    path === "/llms.txt" ||
    path.startsWith("/data/") ||
    path.endsWith("/home-graph-tools.json") ||
    path.endsWith("/home-categories.json");

  if (iconAsset && !networkFirst) {
    const store = toolIcon ? ICON_CACHE : CACHE;
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(store).then((cache) => cache.put(req, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  if (networkFirst) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) {
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const fetched = fetch(req)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) {
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetched;
    })
  );
});
