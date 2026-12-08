// Intentionally network-only.
//
// This app's files are NOT content-hashed at the root (icons, docs, images,
// platform logos), so caching them here could pin an old build in a user's
// browser forever. An earlier version of this worker also did not handle
// updates, which left devices showing a blank page after a bad deploy.
// Keep the worker registered (it cleans up older caches) but never serve
// app files from cache: always go to the network, and let the CDN handle
// caching through the headers in vercel.json.

const CACHE_PREFIX = 'dbot-';

self.addEventListener('install', (event) => {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            try {
                const keys = await caches.keys();
                await Promise.all(
                    keys.filter((key) => key.startsWith(CACHE_PREFIX)).map((key) => caches.delete(key))
                );
            } catch {
                // Cache storage may be unavailable (private mode); nothing to clean up.
            }
            await self.clients.claim();
        })()
    );
});

// No fetch handler on purpose: requests fall through to the network as if the
// worker were not installed, so a stale shell can never cause a white screen.
