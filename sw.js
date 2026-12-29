// =============================================================================
// sw.js — the app without internet. The browser runs this beside the page (a "service
// worker"), and every request of the page passes through it.
//
// With internet the page gets what is on the internet. Without, it gets the saved copy:
//   shell     index.html and every script and style it needs, saved together as one version:
//             half of a new one with half of an old one would not run
//   data      data/, one file at a time, by the hashes in data/offline.json
//   pictures  only the ones you have looked at
//
// Not saved: prices, and scans of a site that lets no page read them (Limitless).
// At the top of the site, because it only sees requests at its own level and below.
// =============================================================================

const SHELL = 'tcg-shell-', // + when it was saved
  DATA = 'tcg-data',
  PICTURES = 'tcg-pictures';
const DONE = '__saved'; // the last thing put in a shell: without it the shell is not whole
const LIST = 'data/offline.json';
const MAX_PICTURES = 4000; // about 17 KB each
const SLOW = { page: 4000, file: 10_000, data: 5000 }; // ms without an answer before the saved copy is used

const HOME = new URL('./', self.location.href);
const url = path => new URL(path, HOME).href;

/** @returns {{kind:'page'|'shell'|'data'|'picture'|null, key?:string}} what a request is for; null is not ours */
function kindOf(address, isPage) {
  const u = new URL(address);
  if (u.origin === 'https://assets.tcgdex.net') return { kind: 'picture', key: u.href };
  if (u.origin !== HOME.origin || !u.pathname.startsWith(HOME.pathname)) return { kind: null };
  const path = u.pathname.slice(HOME.pathname.length),
    key = url(path);
  if (path === '' || path === 'index.html') return isPage ? { kind: 'page', key: url('index.html') } : { kind: 'shell', key };
  if (/^(js|css|icons)\/|^manifest\.webmanifest$/.test(path)) return { kind: 'shell', key };
  if (path.startsWith('data/') && path !== LIST) return { kind: 'data', key };
  if (path.startsWith('img/')) return { kind: 'picture', key };
  return { kind: null };
}

/** The files a file of the app needs, as paths from the top of the site. */
function needs(path, text) {
  const found = path.endsWith('.html')
    ? [...text.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^":]+)"/g)]
    : path.endsWith('.js')
      ? [...text.matchAll(/^\s*(?:import|export|\})[^'"\n;]*['"](\.{1,2}\/[^'"]+\.js)['"]/gm)]
      : [];
  return found.map(m => new URL(m[1], url(path)).href.slice(HOME.href.length));
}

/** Files to fetch and files to drop, from the list saved last time and the one of now. */
function changes(was, now) {
  return { get: Object.keys(now).filter(f => was[f] !== now[f]), drop: Object.keys(was).filter(f => !(f in now)) };
}

// ── ANSWERING ─────────────────────────────────────────────────────────────────

/** A fetch that gives up after `ms`. It rejects without internet too. */
function ask(request, ms, opts) {
  return new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error('slow')), ms);
    fetch(request, opts)
      .then(ok, fail)
      .finally(() => clearTimeout(timer));
  });
}

/** The newest whole shell's cache name, or null. */
async function shellName() {
  const names = (await caches.keys()).filter(n => n.startsWith(SHELL)).sort();
  for (const name of names.reverse()) if (await (await caches.open(name)).match(DONE)) return name;
  return null;
}

async function savedCopy(kind, key) {
  const name = kind === 'data' ? DATA : kind === 'picture' ? PICTURES : await shellName();
  return name ? (await caches.open(name)).match(key) : undefined;
}

// The open pages that came from the saved copy: the rest of what they need does as well.
const fromSaved = new Set();

async function answerPage(event, key) {
  let live;
  try {
    live = await ask(event.request, SLOW.page);
    if (live.status < 500) return live;
  } catch {
    /* no internet, or as good as none */
  }
  const saved = await savedCopy('page', key);
  if (saved) fromSaved.add(event.resultingClientId);
  return saved || live || fetch(event.request);
}

async function answerFile(event, kind, key) {
  if (fromSaved.has(event.clientId)) {
    const saved = await savedCopy(kind, key);
    if (saved) return saved;
  }
  try {
    return await ask(event.request, SLOW[kind === 'data' ? 'data' : 'file']);
  } catch {
    return (await savedCopy(kind, key)) || fetch(event.request);
  }
}

/** A published picture never changes, so the saved one is as good. */
async function answerPicture(event, key) {
  const cache = await caches.open(PICTURES);
  const saved = await cache.match(key);
  if (saved) return saved;
  let live;
  try {
    // Asked for so that it can be read: a copy that cannot be counts as megabytes.
    live = await fetch(key, { mode: 'cors', credentials: 'omit' });
  } catch {
    try {
      return await fetch(event.request); // a picture that is not there may not be read either
    } catch {
      // The page must not take this for "there is no such picture" (js/api/img-cache.js).
      const page = await self.clients.get(event.clientId);
      page?.postMessage({ noAnswer: event.request.url });
      return Response.error();
    }
  }
  if (live.ok) event.waitUntil(keepPicture(cache, key, live.clone()).catch(() => {}));
  return live;
}

let kept = 0;
async function keepPicture(cache, key, response) {
  await cache.put(key, response);
  if (kept++ % 100) return;
  const keys = await cache.keys(); // the oldest first
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_PICTURES)).map(k => cache.delete(k)));
}

// ── SAVING ────────────────────────────────────────────────────────────────────

/** Always checked with the server: a copy the browser still has may be of the version before. */
async function fresh(path) {
  const r = await fetch(url(path), { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r;
}

const versionOf = r => r?.headers.get('etag') || r?.headers.get('last-modified') || null;

/** Run `job` on every item, six at a time. */
async function each(items, job) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await job(items[next++]);
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

/** Save the app itself, all of it or nothing. Each update of the site changes index.html's version. */
async function saveShell() {
  const old = await shellName(),
    now = versionOf(await fresh('index.html'));
  if (old && now && versionOf(await (await caches.open(old)).match(url('index.html'))) === now) return;
  // Never the name of the one before: a save that breaks off throws its own cache away.
  const after = old ? Number(old.slice(SHELL.length)) + 1 : 0;
  const name = SHELL + String(Math.max(Date.now(), after)).padStart(15, '0'),
    cache = await caches.open(name);
  try {
    const files = new Set(['index.html']);
    // A file added to the set on the way is found by the next round.
    for (let done = 0; done < files.size;) {
      const round = [...files].slice(done);
      done = files.size;
      await each(round, async path => {
        const r = await fresh(path);
        if (/\.(html|js)$/.test(path)) for (const f of needs(path, await r.clone().text())) files.add(f);
        await cache.put(url(path), r);
      });
    }
    if (versionOf(await fresh('index.html')) !== now) throw new Error('the site was updated meanwhile');
    await cache.put(DONE, new Response(''));
  } catch (err) {
    await caches.delete(name);
    throw err;
  }
  for (const n of await caches.keys()) if (n.startsWith(SHELL) && n !== name) await caches.delete(n);
}

async function saveData() {
  const cache = await caches.open(DATA),
    listed = await fresh(LIST);
  const now = (await listed.clone().json()).files,
    was = (await (await cache.match(url(LIST)))?.json())?.files || {};
  const { get, drop } = changes(was, now);
  await each(get, async f => cache.put(url(`data/${f}`), await fresh(`data/${f}`)));
  for (const f of drop) await cache.delete(url(`data/${f}`));
  // Last: until it is here the next visit starts over.
  await cache.put(url(LIST), listed);
}

const isSaved = async () => !!(await shellName()) && !!(await (await caches.open(DATA)).match(url(LIST)));

let saving = null;
/** @returns {Promise<boolean>} whether the app can now be opened without internet */
function save() {
  saving ||= saveShell()
    .then(saveData)
    .catch(err => console.info('[offline] not saved this time:', err.message))
    .then(isSaved)
    .finally(() => (saving = null));
  return saving;
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('message', event => {
  if (event.data !== 'save') return;
  event.waitUntil(
    (async () => {
      event.source.postMessage({ saved: await isSaved(), busy: true });
      event.source.postMessage({ saved: await save() });
    })(),
  );
});

self.addEventListener('fetch', event => {
  const { method, mode, url: address, destination } = event.request;
  if (method !== 'GET') return;
  const { kind, key } = kindOf(address, mode === 'navigate');
  if (kind === 'page') event.respondWith(answerPage(event, key));
  else if (kind === 'picture' && destination === 'image') event.respondWith(answerPicture(event, key));
  else if (kind === 'shell' || kind === 'data') event.respondWith(answerFile(event, kind, key));
});
