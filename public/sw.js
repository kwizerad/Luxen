const CACHE_NAME = "navo-lite-v6";
const OFFLINE_STUDY_CACHE = "navo-offline-study-v1";
const OFFLINE_URL = "/offline";

const PRECACHE_URLS = [
  "/",
  "/dashboard",
  "/offline",
  "/manifest.json",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/apple-touch-icon.png",
  "/assets/aistudio/agora-icon-160.webp",
  "/assets/aistudio/courses-icon-160.webp",
  "/assets/aistudio/results-icon-160.webp",
  "/assets/aistudio/exam-center-icon-160.webp",
  "/assets/aistudio/road-signs-icon-160.webp",
  "/assets/aistudio/Flag_of_Rwanda_4b2b50d1.svg",
  "/assets/aistudio/Flag_of_the_United_Kingdom__3-5_.svg_d8e9d47e.webp",
  "/assets/aistudio/Flag_of_France__1974_2020__241dac7d.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: "reload" })).catch(() => undefined)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== OFFLINE_STUDY_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only handle GET requests (allow offline-study image cache matches for cross-origin sign images)
  if (request.method !== "GET") {
    return;
  }

  if (url.origin !== self.location.origin) {
    if (request.destination === "image") {
      event.respondWith(
        caches
          .open(OFFLINE_STUDY_CACHE)
          .then((studyCache) =>
            studyCache.match(request).then((cached) => {
              if (cached) return cached;
              return fetch(request).then((response) => {
                if (response && (response.ok || response.type === "opaque")) {
                  studyCache.put(request, response.clone()).catch(() => undefined);
                }
                return response;
              });
            })
          )
          .catch(() => fetch(request))
      );
    }
    return;
  }

  // Never intercept Next.js App Router RSC payloads, auth routes, APIs, or HMR endpoints
  if (
    request.headers.get("RSC") === "1" ||
    request.headers.get("Next-Router-State-Tree") ||
    request.headers.get("Next-Router-Prefetch") === "1" ||
    url.searchParams.has("_rsc") ||
    url.pathname.startsWith("/auth/") ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/_next/webpack-hmr")
  ) {
    return;
  }

  // Navigation requests: network first, fallback to cached shell or /offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .match(request)
            .then((cached) => cached || caches.match(OFFLINE_URL) || caches.match("/dashboard"))
            .then((fallback) => fallback || Response.error())
        )
    );
    return;
  }

  // Static assets, OS icons, flags & sign images: cache first across app & offline-study caches
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/_next/image") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/images/") ||
    url.pathname.startsWith("/manifest.json")
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
    return;
  }

  // Everything else: stale-while-revalidate with safe fallback
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
      return cached ? fetchPromise.catch(() => cached) : fetchPromise;
    })
  );
});
