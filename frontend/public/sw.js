// Service worker of Digital Labour Marketplace. Own code, about 100 lines.
// RULE: only static files are ever cached. API answers (/api/...) and anything private are never
// stored: the service worker does not even look at them, so they always go to the server.
//   - built assets (/assets/*, hashed names), icons, fonts, the manifest: cache first
//   - page loads (navigation): network first; when offline, the cached app shell (index.html)
//   - the team's recorded help clips (/audio/help/...): cache first, so help plays offline.
//     A media element asks for a clip in pieces (Range, status 206), which is never stored: the whole
//     file is fetched once without a Range and kept.
// A new version replaces the old cache on activation.
// Module 10: the start page is stored together with the program files that it names, so that the website opens without internet
// after one visit. Before, a copy was made after the page had read the answer, so no program file was ever stored.
const VERSION = 'dlm-static-v2';
const SHELL = ['/', '/favicon.svg', '/favicon-32.png', '/manifest.webmanifest', '/icons/icon-192.png'];

const isStatic = (url) =>
  url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') ||
  /\.(?:woff2?|svg|png|webmanifest)$/.test(url.pathname);
const isClip = (url) => url.pathname.startsWith('/audio/help/') && /\.(?:webm|mp3|m4a|ogg)$/.test(url.pathname);

const isPage = (response) => /text\/html/i.test(response.headers.get('Content-Type') ?? '');
// The program and its styles, as the start page names them (built names under /assets/)
const namedFiles = (html) => [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((found) => found[1]))];

// The names of the built files change with their content, so one name is always the same file. Without ignoreVary the browser would not find a
// file that was stored at the installation: a server that answers "Vary: Origin" makes the page's own request a different one.
const SAME = { ignoreVary: true };

async function keepStart() {
  const cache = await caches.open(VERSION);
  await cache.addAll(SHELL);
  const page = await cache.match('/');
  await cache.addAll(namedFiles(await page.text())).catch(() => {}); // a file that fails is stored when the page asks for it
}

// After an update of the website: the new start page is kept only when all its files are stored already. Until then the old one stays, which is
// complete. Files that the new page does not name are deleted; the ones that are still needed are stored again when a page asks for them.
async function renewStart(response) {
  if (response.status !== 200 || response.type !== 'basic' || !isPage(response)) return;
  const cache = await caches.open(VERSION);
  const html = await response.clone().text();
  const files = namedFiles(html);
  if (files.length === 0 || (await (await cache.match('/'))?.text()) === html) return;
  for (const file of files) if (!(await cache.match(file, SAME))) return;
  await cache.put('/', response);
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url);
    if (pathname.startsWith('/assets/') && !files.includes(pathname)) await cache.delete(url, SAME);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(keepStart().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// Stores a plain, successful, public answer. `response` must be a copy (clone) that was made BEFORE the page got the answer. A page is never
// stored here: after an update the server answers the old name of a file with the start page.
async function keep(request, response) {
  if (!response || response.status !== 200 || response.type !== 'basic' || isPage(response)) return;
  if (/no-store|private/i.test(response.headers.get('Cache-Control') ?? '')) return;
  const cache = await caches.open(VERSION);
  await cache.put(request, response);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // never: API answers can be private

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then((response) => {
        event.waitUntil(renewStart(response.clone()).catch(() => {}));
        return response;
      }).catch(async () => (await caches.match('/')) ?? Response.error())
    );
    return;
  }

  if (isClip(url)) {
    event.respondWith(
      caches.match(url.pathname).then((cached) => cached ?? fetch(url.pathname).then((response) => {
        event.waitUntil(keep(new Request(url.pathname), response.clone()));
        return response;
      }))
    );
    return;
  }

  if (isStatic(url)) {
    event.respondWith(
      caches.match(request, SAME).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          event.waitUntil(keep(request, response.clone()));
          return response;
        });
      })
    );
  }
});
