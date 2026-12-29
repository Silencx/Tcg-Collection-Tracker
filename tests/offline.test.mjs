// sw.js, which keeps the app usable without internet, run with a made-up internet and cache.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dataFiles } from '../tools/build-offline.mjs';

const ROOT = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, ROOT), 'utf8');
const SITE = 'https://site.test/app/';
const CARD = 'https://assets.tcgdex.net/en/base/base1/58/low.webp';

/** The worker on a site of `files` (path → text); `net` can be changed while it runs. */
function setup(files = {}) {
  const net = { on: true, files, version: 'v1', asked: [] };
  const stores = new Map(),
    on = {},
    told = [];
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      match: async k => store.get(k)?.clone(),
      put: async (k, r) => void store.set(k, r),
      delete: async k => store.delete(k),
      keys: async () => [...store.keys()],
    };
  };
  const self = {
    location: { href: `${SITE}sw.js` },
    addEventListener: (type, fn) => (on[type] = fn),
    clients: { get: async () => ({ postMessage: m => told.push(m) }), claim: async () => {} },
    skipWaiting: () => {},
  };
  const fetch = async request => {
    const address = request.url || request;
    net.asked.push(address);
    if (!net.on) throw new TypeError('no internet');
    const body = net.files[address.startsWith(SITE) ? address.slice(SITE.length) || 'index.html' : address];
    return body === undefined ? new Response('', { status: 404 }) : new Response(body, { headers: { etag: net.version } });
  };
  const caches = { open, keys: async () => [...stores.keys()], delete: async n => stores.delete(n) };
  const context = createContext({ self, caches, fetch, Response, URL, Error, setTimeout, clearTimeout, console: { info() {} } });
  runInContext(read('sw.js'), context);
  const get = async (address, { mode = 'no-cors', destination = '', client = 'c1' } = {}) => {
    let answer = null;
    const wait = [];
    on.fetch({
      request: { method: 'GET', url: address.startsWith('http') ? address : SITE + address, mode, destination },
      clientId: client,
      resultingClientId: client,
      respondWith: a => (answer = a),
      waitUntil: p => wait.push(p),
    });
    const r = await answer;
    await Promise.all(wait);
    return r;
  };
  const save = () => runInContext('save()', context);
  const page = client => get('', { mode: 'navigate', client });
  return { net, get, page, save, told, stores, run: code => runInContext(code, context) };
}

const FILES = {
  'index.html': '<link rel="stylesheet" href="css/a.css"><script type="module" src="js/main.js"></script><a href="https://x.test">',
  'css/a.css': 'a{}',
  'js/main.js': "import {\n  a,\n} from './ui/a.js';\nimport './b.js';",
  'js/ui/a.js': "export { c } from '../b.js';",
  'js/b.js': '1',
  'data/offline.json': JSON.stringify({ files: { 'x.json': '1' } }),
  'data/x.json': '"x1"',
};
const text = async r => (await r).text();

test('after one save the page, its files and its data are there without internet', async () => {
  const t = setup({ ...FILES });
  assert.equal(await t.save(), true);
  t.net.on = false;
  assert.equal(await text(t.page()), FILES['index.html']);
  assert.equal(await text(t.get('js/b.js')), '1');
  assert.equal(await text(t.get('data/x.json')), '"x1"');
  await assert.rejects(t.get('data/other.json'));
});

test('with internet the newest version is used, saved or not', async () => {
  const t = setup({ ...FILES });
  await t.save();
  t.net.files['js/b.js'] = '2';
  await t.page();
  assert.equal(await text(t.get('js/b.js')), '2');
});

test('a page from the saved copy gets no newer files with it', async () => {
  const t = setup({ ...FILES });
  await t.save();
  t.net.on = false;
  await t.page('old');
  t.net.on = true;
  t.net.files['js/b.js'] = '2';
  assert.equal(await text(t.get('js/b.js', { client: 'old' })), '1');
  assert.equal(await text(t.get('js/b.js', { client: 'new' })), '2');
});

test('an update that breaks off leaves the version before it whole', async () => {
  const t = setup({ ...FILES });
  t.run('Date.now = () => 1000'); // both in one millisecond, as on a fast computer
  await t.save();
  t.net.version = 'v2';
  t.net.files['index.html'] += ' ';
  delete t.net.files['js/b.js'];
  assert.equal(await t.save(), true);
  t.net.on = false;
  assert.equal(await text(t.page()), FILES['index.html']);
  assert.equal(await text(t.get('js/b.js')), '1');
  assert.equal([...t.stores.keys()].filter(n => n.startsWith('tcg-shell-')).length, 1);
});

test('only what changed is fetched again', async () => {
  const t = setup({ ...FILES, 'data/offline.json': JSON.stringify({ files: { 'x.json': '1', 'y.json': '1' } }), 'data/y.json': '"y"' });
  await t.save();
  t.net.asked.length = 0;
  t.net.files['data/offline.json'] = JSON.stringify({ files: { 'x.json': '2' } });
  await t.save();
  assert.deepEqual(
    t.net.asked.map(a => a.slice(SITE.length)),
    ['index.html', 'data/offline.json', 'data/x.json'],
  );
  t.net.on = false;
  await assert.rejects(t.get('data/y.json'), 'it is gone from the list');
});

test('a picture seen once is there without internet; of another the page hears it was not asked', async () => {
  const t = setup({ [CARD]: 'scan' });
  const image = { destination: 'image' };
  await t.get(CARD, image);
  t.net.on = false;
  assert.equal(await text(t.get(CARD, image)), 'scan');
  const other = CARD.replace('58', '59');
  assert.equal((await t.get(other, image)).type, 'error');
  assert.deepEqual(
    t.told.map(m => m.noAnswer),
    [other],
  );
});

test('prices, other sites and what stands beside the app are left alone', async () => {
  const t = setup();
  for (const a of [
    'https://api.tcgdex.net/v2/en/cards/base1-58',
    'https://limitlesstcg.test/a.png',
    'https://site.test/other/js/a.js',
    'docs/a.md',
  ])
    assert.equal(await t.get(a), null);
});

test('it finds every script the real page loads', () => {
  const t = setup();
  const found = new Set(['index.html']);
  for (const f of found) {
    assert.ok(existsSync(new URL(f, ROOT)), f);
    if (/\.(html|js)$/.test(f)) for (const n of t.run(`needs(${JSON.stringify(f)}, ${JSON.stringify(read(f))})`)) found.add(n);
  }
  const scripts = readdirSync(new URL('js/', ROOT), { recursive: true }).map(f => `js/${f.replaceAll('\\', '/')}`);
  const missed = scripts.filter(f => f.endsWith('.js') && !found.has(f));
  assert.deepEqual(missed, [], 'not reached from index.html');
});

test('data/offline.json names every data file (npm run build-offline)', () => {
  assert.deepEqual(Object.keys(JSON.parse(read('data/offline.json')).files), dataFiles());
});

test('a file git ignores is not in the list: the site does not have it', () => {
  const dir = new URL('data/jp-catalog/', ROOT),
    file = new URL('offline-test.json', dir),
    had = existsSync(dir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, '{}');
  try {
    assert.deepEqual(
      dataFiles().filter(f => f.startsWith('jp-catalog/')),
      [],
    );
  } finally {
    rmSync(had ? file : dir, { recursive: true });
  }
});

test('without an answer a picture is not remembered as missing', async () => {
  const kept = new Map();
  globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) };
  const { isKnownBad, markBad, noAnswerFrom } = await import('../js/api/img-cache.js');
  markBad(CARD);
  assert.equal(isKnownBad(CARD), true);
  noAnswerFrom(CARD);
  assert.equal(isKnownBad(CARD), false, 'told after the picture failed');
  markBad(CARD);
  assert.equal(isKnownBad(CARD), false, 'told before');
});
