const CACHE_NAME = 'alexjsully-portfolio';
const RUNTIME_CACHE = 'runtime-cache';

// The most responses the runtime cache keeps
const RUNTIME_CACHE_LIMIT = 60;

// Path of the Next.js image optimizer, which serves the thumbnails and the avatar
const OPTIMIZED_IMAGE_PATH = '/_next/image';

// Assets to cache immediately, and to keep whatever the runtime cache deletes
const PRECACHE_URLS = ['/', '/manifest.webmanifest', '/icon/favicon.ico'];

// Install event - cache core assets
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches
            .open(CACHE_NAME)
            .then((cache) => cache.addAll(PRECACHE_URLS))
            .then(() => self.skipWaiting())
    );
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
    const currentCaches = [CACHE_NAME, RUNTIME_CACHE];
    event.waitUntil(
        caches
            .keys()
            .then((cacheNames) => {
                return cacheNames.filter((cacheName) => !currentCaches.includes(cacheName));
            })
            .then((cachesToDelete) => {
                return Promise.all(
                    cachesToDelete.map((cacheToDelete) => {
                        return caches.delete(cacheToDelete);
                    })
                );
            })
            .then(() => self.clients.claim())
    );
});

/**
 * Stores a core asset over its precached copy, so that an install and a visit always replace the same entry. Stores any
 * other response in the runtime cache, then deletes the entries stored longest ago past the limit.
 */
async function store(request, response) {
    const { pathname, search } = new URL(request.url);

    if (PRECACHE_URLS.includes(pathname + search)) {
        const precache = await caches.open(CACHE_NAME);
        await precache.put(request, response);
        return;
    }

    const cache = await caches.open(RUNTIME_CACHE);
    await cache.put(request, response);

    // Cache keys are listed in the order they were last stored.
    const keys = await cache.keys();
    const surplus = keys.slice(0, Math.max(0, keys.length - RUNTIME_CACHE_LIMIT));
    await Promise.all(surplus.map((key) => cache.delete(key)));
}

/** Fetches the event's request, and keeps the worker alive while a successful response is stored. */
async function fetchAndStore(event) {
    const response = await fetch(event.request);

    if (response.ok) {
        // Always clone before putting into cache to avoid "body used" errors
        event.waitUntil(store(event.request, response.clone()));
    }

    return response;
}

/** Answers a navigation from the network, falling back to the cached page and then the cached home page. */
async function networkFirst(event) {
    try {
        return await fetchAndStore(event);
    } catch {
        return (await caches.match(event.request)) || caches.match('/');
    }
}

/** Answers from the cache and refreshes the entry in the background, or from the network when nothing is cached. */
async function staleWhileRevalidate(event) {
    const cachedResponse = await caches.match(event.request);
    const networkResponse = fetchAndStore(event);

    if (!cachedResponse) {
        return networkResponse;
    }

    event.waitUntil(networkResponse);

    return cachedResponse;
}

// Fetch event - Network First strategy for HTML, Stale-While-Revalidate for others
self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);

    // Skip caching for:
    // 1. Non-GET requests (POST, PUT, DELETE, etc. can't be cached)
    // 2. Cross-origin requests (covers analytics and other third-party calls)
    // 3. Next.js URLs, other than optimized images
    // 4. API calls
    if (
        request.method !== 'GET' ||
        !request.url.startsWith(self.location.origin) ||
        url.pathname.includes('__nextjs') ||
        (url.pathname.includes('/_next/') && url.pathname !== OPTIMIZED_IMAGE_PATH) ||
        url.pathname.includes('/api/')
    ) {
        return;
    }

    event.respondWith(request.mode === 'navigate' ? networkFirst(event) : staleWhileRevalidate(event));
});
