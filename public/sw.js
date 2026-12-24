const CACHE_NAME = "navo-lite-v8";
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

  // Next.js chunks: network-first with cache fallback so stale dev/deployment chunks never cause ChunkLoadError
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (appCache) => {
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            appCache.put(request, response.clone()).catch(() => undefined);
          }
          return response;
        } catch (err) {
          const cached = await appCache.match(request);
          if (cached) return cached;
          throw err;
        }
      })
    );
    return;
  }

  // Static assets, OS icons, flags & sign images: cache first across app & offline-study caches
  if (
    url.pathname.startsWith("/_next/image") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/images/") ||
    url.pathname.startsWith("/manifest.json")
  ) {
    event.respondWith(
      Promise.all([caches.open(CACHE_NAME), caches.open(OFFLINE_STUDY_CACHE)]).then(
        async ([appCache, studyCache]) => {
          const cached = (await appCache.match(request)) || (await studyCache.match(request));
          if (cached) return cached;
          const response = await fetch(request);
          if (response && response.ok) {
            appCache.put(request, response.clone()).catch(() => undefined);
          }
          return response;
        }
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

// Web Push: display urgent & scheduled system notifications
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Navo Alert", body: event.data ? event.data.text() : "" };
  }

  const title = typeof payload.title === "string" && payload.title.trim() ? payload.title.trim() : "Navo Alert";
  const body = typeof payload.body === "string" ? payload.body : "";
  const severity = payload.severity || "warning";
  const rawUrl = typeof payload.url === "string" ? payload.url.trim() : "/dashboard";
  const safeUrl =
    rawUrl.startsWith("/") && !rawUrl.startsWith("//")
      ? rawUrl
      : rawUrl.startsWith("https://") || rawUrl.startsWith("http://")
      ? rawUrl
      : "/dashboard";

  const options = {
    body,
    icon: "/icons/icon-192x192.svg",
    badge: "/icons/icon-96x96.svg",
    tag: payload.tag || "navo-hard-alert",
    renotify: severity === "critical" || severity === "warning",
    requireInteraction: payload.requireInteraction !== false,
    vibrate: severity === "critical" ? [240, 120, 240, 120, 320] : [180, 100, 180],
    data: { url: safeUrl, alertId: payload.id || null },
    actions: [{ action: "open", title: "Open Navo" }],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const rawUrl = typeof data.url === "string" ? data.url : "/dashboard";
  const targetUrl =
    rawUrl.startsWith("/") && !rawUrl.startsWith("//")
      ? new URL(rawUrl, self.location.origin).toString()
      : rawUrl;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ("focus" in client && client.url.startsWith(self.location.origin)) {
          if ("navigate" in client && targetUrl) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

