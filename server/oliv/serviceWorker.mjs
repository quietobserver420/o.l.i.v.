/**
 * Authenticated PWA Service Worker middleware for O.L.I.V. OMNI.
 *
 * Serves `/oliv/sw.js` with `Service-Worker-Allowed: /` behind `cloudAuthGate.mjs`.
 * The service worker is strictly network-only pass-through: it satisfies Chrome
 * standalone PWA installability without EVER caching `401` responses, API
 * payloads, authentication state, or secrets.
 */

export const OLIV_SW_PATH = '/oliv/sw.js';

export const OLIV_SW_SOURCE = `/* O.L.I.V. OMNI network-only pass-through service worker.
 * Satisfies standalone PWA installability behind authenticated Cloud Run gate
 * without ever caching 401 responses, API payloads, or secrets.
 */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (typeof caches !== 'undefined') {
        const names = await caches.keys();
        await Promise.all(names.map((name) => caches.delete(name)));
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request || request.method !== 'GET') return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/api' ||
    url.pathname.startsWith('/mcp') ||
    url.pathname === '/oliv-auth' ||
    url.pathname === '/healthz'
  ) {
    return;
  }
  event.respondWith(fetch(request));
});
`;

/**
 * Create a Connect/Node HTTP middleware serving `/oliv/sw.js` with
 * `Service-Worker-Allowed: /` and strict no-store headers.
 */
export function createOlivServiceWorkerMiddleware() {
  return (req, res, next) => {
    const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
    const method = String(req.method || 'GET').toUpperCase();
    if (pathname !== OLIV_SW_PATH) {
      next();
      return;
    }
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, {
        Allow: 'GET, HEAD',
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end('Method Not Allowed');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Service-Worker-Allowed': '/',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(method === 'HEAD' ? undefined : OLIV_SW_SOURCE);
  };
}
