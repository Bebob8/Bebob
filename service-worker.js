const CACHE_NAME = "bevocab-cache-v1";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./BeVocab.html",
  "./success.html",
  "./manifest.json",
  "./service-worker.js"
  // You can manually add icons and audio files here once they exist, e.g.:
  // "./icons/icon-192.png",
  // "./icons/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Only handle GET
  if (request.method !== "GET") return;

  // Cache-first for audio files
  if (url.pathname.includes("/audio/") || request.destination === "audio") {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request)
            .then((response) => {
              if (response.ok) {
                cache.put(request, response.clone());
              }
              return response;
            })
            .catch(() => cached || Response.error());
        })
      )
    );
    return;
  }

  // Cache-first for app shell + offline
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          return response;
        })
        .catch(() => {
          // If offline and requesting HTML, fall back to BeVocab
          if (request.headers.get("accept")?.includes("text/html")) {
            return caches.match("./BeVocab.html");
          }
          return cached;
        });
    })
  );
});

