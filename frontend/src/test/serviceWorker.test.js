// The service worker (public/sw.js) in a small made-up browser: what it stores, and that the website opens without internet after one visit.
// Found by a browser test of Module 10: no program file had ever been stored, because the copy was made after the page had read it.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { beforeEach, describe, expect, test } from 'vitest';

const ORIGIN = 'https://dlm.example';
const page = (...files) => `<!doctype html><html><head>${files.map((f) => (f.endsWith('.css') ? `<link rel="stylesheet" crossorigin href="${f}">` : `<script type="module" crossorigin src="${f}"></script>`)).join('')}</head></html>`;
// An answer of the own website has the type "basic", and so has its copy.
const basic = (response) => Object.defineProperties(response, { type: { value: 'basic' }, clone: { value: () => basic(Response.prototype.clone.call(response)) } });
const answer = (body, type, init = {}) => basic(new Response(body, { status: 200, ...init, headers: { 'Content-Type': type, ...init.headers } }));

function browser() {
  const stored = new Map();
  const origin = (r) => (typeof r === 'string' ? '' : r.headers.get('Origin') ?? '');
  const path = (r) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).pathname;
  const site = { online: true, files: {} };
  const asked = [];
  const fetch = async (request) => {
    asked.push(path(request));
    if (!site.online) throw new TypeError('Failed to fetch');
    const make = site.files[path(request)] ?? (path(request).startsWith('/api/') ? () => answer('{"user":"private"}', 'application/json') : site.files['/']); // like Vercel: everything unknown is the page
    return make();
  };
  const cache = {
    // like a browser: "Vary: Origin" makes an answer to a request without that header a different one, unless the program says ignoreVary
    match: async (r, { ignoreVary = false } = {}) => { const hit = stored.get(path(r)); return hit && (ignoreVary || !hit.headers.has('Vary') || hit.origin === origin(r)) ? hit.clone() : undefined; },
    put: async (r, response) => { if (response.bodyUsed) throw new TypeError('body is already used'); stored.set(path(r), Object.assign(basic(new Response(await response.arrayBuffer(), { status: response.status, headers: response.headers })), { origin: origin(r) })); },
    addAll: async (list) => { const got = await Promise.all(list.map(async (u) => [u, await fetch(u)])); if (got.some(([, r]) => r.status !== 200)) throw new TypeError('bad answer'); for (const [u, r] of got) await cache.put(u, r); },
    keys: async () => [...stored.keys()].map((p) => ({ url: ORIGIN + p })),
    delete: async (r) => stored.delete(path(r)),
  };
  const listeners = {};
  const self = { location: { origin: ORIGIN }, clients: { claim: async () => {} }, skipWaiting: async () => {}, addEventListener: (name, run) => { listeners[name] = run; } };
  vm.runInNewContext(readFileSync('public/sw.js', 'utf8'), { self, fetch, URL, Response, Request, caches: { open: async () => cache, match: cache.match, keys: async () => [], delete: async () => true } });
  const fire = async (name, extra = {}) => {
    const wait = [];
    let reply;
    listeners[name]({ waitUntil: (p) => wait.push(p), respondWith: (p) => { reply = p; }, ...extra });
    const response = reply && await reply;
    const body = response ? await response.text() : undefined; // the page reads the answer at once
    await Promise.allSettled(wait);
    return { handled: Boolean(reply), body };
  };
  const get = (url, mode = 'cors') => fire('fetch', { request: { url: ORIGIN + url, method: 'GET', mode, headers: new Headers(url.startsWith('/assets/') ? { Origin: ORIGIN } : {}) } });
  return { site, stored, asked, install: () => fire('install'), get, open: (url) => get(url, 'navigate') };
}

let b;
const VARY = { headers: { Vary: 'Origin' } };
const release = (n) => {
  b.site.files = Object.fromEntries(['/favicon.svg', '/favicon-32.png', '/manifest.webmanifest', '/icons/icon-192.png'].map((f) => [f, () => answer(f, 'image/png')]));
  Object.assign(b.site.files, {
    '/': () => answer(page(`/assets/index-${n}.js`, `/assets/index-${n}.css`), 'text/html; charset=utf-8'),
    [`/assets/index-${n}.js`]: () => answer(`program ${n}`, 'text/javascript', VARY), [`/assets/index-${n}.css`]: () => answer(`style ${n}`, 'text/css', VARY), [`/assets/Later-${n}.js`]: () => answer(`later ${n}`, 'text/javascript', VARY),
  });
};
beforeEach(() => { b = browser(); release(1); });

describe('service worker', () => {
  test('after ONE visit the website opens without internet: the page and the files that it names are there', async () => {
    await b.install();
    b.site.online = false;
    expect((await b.open('/worker/jobs')).body).toContain('/assets/index-1.js');
    expect((await b.get('/assets/index-1.js')).body).toBe('program 1');
    expect((await b.get('/assets/index-1.css')).body).toBe('style 1');
  });
  test('a file that the page asks for later is stored, although the page reads the answer at once', async () => {
    await b.install();
    expect((await b.get('/assets/Later-1.js')).body).toBe('later 1');
    b.site.online = false;
    expect((await b.get('/assets/Later-1.js')).body).toBe('later 1');
  });
  test('a page is never stored under the name of a program file (after an update the server answers an old name with the page)', async () => {
    await b.install();
    await b.get('/assets/Gone-0.js');
    expect(b.stored.has('/assets/Gone-0.js')).toBe(false);
  });
  test('answers of the server are not looked at, and private or refused answers are not stored', async () => {
    await b.install();
    expect(await b.get('/api/auth/session')).toEqual({ handled: false, body: undefined });
    b.site.files['/icons/private.png'] = () => answer('x', 'image/png', { headers: { 'Cache-Control': 'private' } });
    b.site.files['/icons/bad.png'] = () => answer('x', 'image/png', { status: 500 });
    await b.get('/icons/private.png');
    await b.get('/icons/bad.png');
    expect([...b.stored.keys()].filter((k) => /api|private|bad/.test(k))).toEqual([]);
  });
  test('after an update: the new page is kept only when all its files are there; the old files go', async () => {
    await b.install();
    release(2);
    expect((await b.open('/')).body).toContain('index-2.js'); // with internet always the new one
    expect(await b.stored.get('/').clone().text()).toContain('index-1.js'); // its files are not stored yet: the old, complete one stays
    await b.get('/assets/index-2.js');
    await b.get('/assets/index-2.css');
    await b.open('/find');
    expect(await b.stored.get('/').clone().text()).toContain('index-2.js');
    expect([...b.stored.keys()].filter((k) => k.startsWith('/assets/')).sort()).toEqual(['/assets/index-2.css', '/assets/index-2.js']);
    b.site.online = false;
    expect((await b.open('/worker')).body).toContain('index-2.js');
  });
  test('a picture that is opened as a page does not become the start page; a failed file at the start stops nothing', async () => {
    await b.install();
    await b.open('/favicon.svg');
    expect(await b.stored.get('/').clone().text()).toContain('index-1.js');
    b = browser();
    release(1);
    b.site.files['/assets/index-1.css'] = () => answer('', 'text/css', { status: 500 });
    await b.install();
    expect(b.stored.has('/')).toBe(true);
  });
});
