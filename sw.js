// Service worker. APP_VERSION must always match PAGE_VERSION in index.html;
// /release bumps both together.
importScripts('/config.js');   // PROJECT_SLUG

const APP_VERSION = '0.30';
const CACHE_NAME = `${PROJECT_SLUG}-v${APP_VERSION}`;

// Precached for offline use. Every file listed must exist: one 404 fails the
// whole install.
const CORE_ASSETS = [
    '/',
    '/index.html',
    '/styles.css',
    '/config.js',
    '/audience.js',
    '/i18n.js',
    '/words.js',
    '/speech.js',
    '/api.js',
    '/ads.js',
    '/tracking.js',
    '/share.js',
    '/install.js',
    '/cloud-layout.js',
    '/controls-config.js',
    '/touch-controls.js',
    '/app.js',
    '/starfield.js',
    '/manifest.json',
    '/favicon.ico',
    '/icons/icon-192x192.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
    );
    self.skipWaiting();
});

// Remove this project's old caches (under earlier names too), take control,
// then tell open pages
self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const prefixes = [PROJECT_SLUG, ...LEGACY_SLUGS].map((slug) => `${slug}-v`);
        const names = await caches.keys();
        await Promise.all(
            names
                .filter((name) => name !== CACHE_NAME && prefixes.some((prefix) => name.startsWith(prefix)))
                .map((name) => caches.delete(name))
        );
        await self.clients.claim();
        const clients = await self.clients.matchAll({ type: 'window' });
        clients.forEach((client) => {
            client.postMessage({ type: 'SW_UPDATED', version: APP_VERSION });
        });
    })());
});

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'GET_VERSION') {
        event.source.postMessage({ type: 'SW_VERSION', version: APP_VERSION });
    }
});

async function fetchAndCache(request) {
    const response = await fetch(request);
    if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
    }
    return response;
}

// Our own static files: cache first, refreshed in the background.
// Everything else (API calls, other hosts) goes straight to the network.
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (event.request.method !== 'GET') return;
    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith('/api/')) return;

    event.respondWith((async () => {
        const cached = await caches.match(event.request);
        if (!cached) return fetchAndCache(event.request);
        event.waitUntil(fetchAndCache(event.request).catch(() => {}));
        return cached;
    })());
});
