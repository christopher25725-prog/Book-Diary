// Book Diary service worker: works offline, updates itself.
const SHELL = 'bd-shell-7024cf1ce1';
const IMAGES = 'bd-images-v1';
const EXTERNAL = 'bd-external-v1';
const CORE = ['./', './index.html', './data.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('bd-shell-') && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  const saved = async () => (await cache.match(req)) || (req.mode === 'navigate' ? await cache.match('./index.html') : undefined);
  const net = fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) cache.put(req, res.clone()).catch(() => {}); return res; });
  // On a very slow connection, open the saved copy after four seconds instead of a blank page.
  const slow = new Promise(done => setTimeout(done, 4000)).then(saved).then(hit => hit || net);
  try {
    return await Promise.race([net, slow]);
  } catch (e) {
    return (await saved()) || Response.error();
  }
}
async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone()).catch(() => {});
  return res;
}
// The sync library: answer from the saved copy, and renew that copy in the background, so a bad one never sticks.
async function library(req) {
  const cache = await caches.open(EXTERNAL);
  const hit = await cache.match(req);
  const fresh = fetch(req.url, { mode: 'cors', credentials: 'omit' }).then(res => { if (res.ok) cache.put(req, res.clone()).catch(() => {}); return res; });
  if (!hit) return fresh;
  fresh.catch(() => {});
  return hit;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (!url.pathname.startsWith(new URL('./', self.registration.scope).pathname)) return;
    if (/\/(covers|icons)\//.test(url.pathname)) return e.respondWith(cacheFirst(req, IMAGES));
    return e.respondWith(networkFirst(req));
  }
  // Sync data, sign-in and book-catalog searches always go to the network.
  if (url.hostname.endsWith('supabase.co') && !url.pathname.includes('/storage/v1/object/public/')) return;
  if (url.hostname === 'openlibrary.org' || url.hostname === 'www.googleapis.com') return;
  if (url.hostname === 'cdn.jsdelivr.net') return e.respondWith(library(req));
  // Catalog covers and uploaded pictures: keep a copy for offline use.
  if (req.destination === 'image') return e.respondWith(cacheFirst(req, EXTERNAL).catch(() => fetch(req)));
});
