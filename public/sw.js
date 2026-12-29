/// <reference lib="webworker" />

// Ported from axis public/sw.js @ 4aa8b3c. Pages cached here hold financial data:
// sign-out sends CLEAR_VAULT_CACHE, and nothing under /api/ is ever cached
// (in particular /api/plaid/*). A session can also end without the button (expired, or refused by
// the proxy); landing on /login or getting a 403 clears the saved pages then.
const CACHE_PREFIX = "vault-pwa-";
const CACHE_VERSION = "vault-pwa-v3";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const PAGE_CACHE = `${CACHE_VERSION}-pages`;

const STATIC_ASSETS = [
  "/manifest.json",
  "/offline.html",
  "/icon.svg",
  "/icons/icon-192.png",
  "/icons/badge-96.png",
];

const SAME_ORIGIN = self.location.origin;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.flatMap((key) => !key.startsWith(CACHE_VERSION) ? [caches.delete(key)] : [])
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== SAME_ORIGIN) return;

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  // Never cache API responses (Plaid routes, push subscriptions, cron).
  if (url.pathname.startsWith("/api/")) return;

  if (url.pathname === "/login" && request.mode === "navigate") {
    event.respondWith(loginPage(request));
    return;
  }

  if (isNavigationLikeRequest(request, url)) {
    event.respondWith(networkFirstPage(request));
  }
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "CLEAR_VAULT_CACHE") {
    event.waitUntil(
      deleteVaultCaches().then(() => {
        event.source?.postMessage({ type: "VAULT_CACHE_CLEARED" });
      })
    );
  }
});

self.addEventListener("push", (event) => {
  const payload = readPushPayload(event);
  if (!payload) return;

  const title = payload.title || "Vault";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body,
      icon: payload.icon || "/icons/icon-192.png",
      badge: payload.badge || "/icons/badge-96.png",
      tag: payload.tag,
      data: {
        url: payload.url || "/home",
      },
      timestamp: payload.timestamp || Date.now(),
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = new URL(event.notification.data?.url || "/home", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => client.url === targetUrl);
      if (existing) return existing.focus();
      return self.clients.openWindow(targetUrl);
    })
  );
});

function readPushPayload(event) {
  if (!event.data) return null;
  try {
    return event.data.json();
  } catch {
    return {
      title: "Vault",
      body: event.data.text(),
      url: "/home",
    };
  }
}

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.json" ||
    url.pathname === "/icon.svg" ||
    url.pathname === "/offline.html"
  );
}

function isNavigationLikeRequest(request, url) {
  if (url.pathname.startsWith("/api/")) return false;
  if (url.pathname.startsWith("/auth/")) return false;
  if (url.pathname === "/login") return false;
  if (url.pathname.startsWith("/_next/image")) return false;
  if (url.pathname === "/sw.js") return false;

  return (
    request.mode === "navigate" ||
    request.headers.get("accept")?.includes("text/html") ||
    request.headers.get("rsc") === "1" ||
    url.searchParams.has("_rsc")
  );
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (isCacheable(response)) {
    cache.put(request, response.clone());
  }
  return response;
}

async function loginPage(request) {
  const response = await fetch(request);
  // Only an answer from the server means the session is over; a failed fetch is just offline.
  if (response.ok) await caches.delete(PAGE_CACHE);
  return response;
}

function sessionEnded(response) {
  return response.status === 403 || (response.redirected && new URL(response.url).pathname === "/login");
}

async function networkFirstPage(request) {
  const cache = await caches.open(PAGE_CACHE);

  try {
    const response = await fetch(request);
    if (sessionEnded(response)) {
      await caches.delete(PAGE_CACHE);
    } else if (isCacheable(response)) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;

    if (request.mode === "navigate") {
      return caches.match("/offline.html");
    }

    return Response.error();
  }
}

function isCacheable(response) {
  return response && response.ok && response.status === 200 && response.type === "basic";
}

async function deleteVaultCaches() {
  const keys = await caches.keys();
  await Promise.all(keys.flatMap((key) => key.startsWith(CACHE_PREFIX) ? [caches.delete(key)] : []));
}
