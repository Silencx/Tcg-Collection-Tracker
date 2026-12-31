// Export, then import, through the real ui/io.js with a stand-in for the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TICK_STORES } from '../js/ui/import-model.js';
import { CHKSTORE, CHKPRINTSTORE, SETCHKSTORE, TMSSTORE, TMSCACHESTORE, TMSOWNEDSTORE } from '../js/config.js';

const store = new Map();
let room = Infinity;
globalThis.localStorage = new Proxy(
  {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      const used = [...store].reduce((n, [key, val]) => n + (key === k ? 0 : val.length), 0);
      if (used + v.length > room) throw new Error('quota');
      store.set(k, String(v));
    },
    removeItem: k => {
      store.delete(k);
    },
  },
  { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) },
);

const alerts = [];
let reloads = 0;
globalThis.location = {
  hash: '',
  reload: () => {
    reloads++;
  },
};
globalThis.CustomEvent = class {
  constructor(type) {
    this.type = type;
  }
};
const el = () => ({ click() {}, remove() {}, style: {}, append() {}, appendChild() {} });
globalThis.document = {
  createElement: el,
  getElementById: () => null,
  body: { appendChild() {}, className: '' },
  dispatchEvent() {},
  addEventListener() {},
};
let exported = null;
URL.createObjectURL = blob => {
  exported = blob;
  return 'blob:x';
};
URL.revokeObjectURL = () => {};

const ids = ['EN_swsh7-5', 'EN_sv05-001', 'EN_base1-1', 'JP_cyber-judge_1'];
for (const key of TICK_STORES) store.set(key, JSON.stringify(/Prints/.test(key) ? ids.map(i => `${i}#holo`) : ids));
const { state, saveChk } = await import('../js/state.js');
const io = await import('../js/ui/io.js');
const { ask } = await import('../js/ui/ask.js');
ask.confirm = async () => true;
ask.tell = async (...said) => void alerts.push(said.join(': '));
const ticks = () => Object.fromEntries(TICK_STORES.map(k => [k, store.get(k)]));
const pick = blob => io.importData({ files: [blob], value: 'x' });

test('export then import gives the same lists, whatever Master set is showing', async () => {
  state._meta.set('EN_xy1-1', {}); // a render with none of these cards
  const before = ticks();
  io.exportData();
  store.clear();
  await pick(exported);
  assert.deepEqual(ticks(), before);
  assert.equal(reloads, 1);
});

test('a backup that does not fit changes nothing and says so', async () => {
  store.set('tcgData_v24', 'x'.repeat(50));
  const before = ticks();
  const big = Array.from({ length: 500 }, (_, i) => `EN_sv05-${i}`);
  const blob = new Blob([JSON.stringify({ tool: 'pokemon-master-set-tool', keys: { [CHKSTORE]: JSON.stringify(big) } })]);
  room = 2000;
  await pick(blob);
  room = Infinity;
  assert.deepEqual(ticks(), before);
  assert.match(alerts.at(-1), /Could not restore.*unchanged/s);
  assert.equal(reloads, 1);
});

test('a cache that does not fit is left out, the ticks still arrive', async () => {
  const keys = { [CHKSTORE]: '["EN_sv05-009"]', [TMSCACHESTORE]: JSON.stringify([['Mew', [{ id: 'EN_sv05-009', x: 'x'.repeat(3000) }]]]) };
  room = 2000;
  await pick(new Blob([JSON.stringify({ tool: 'pokemon-master-set-tool', keys })]));
  room = Infinity;
  assert.equal(store.get(CHKSTORE), '["EN_sv05-009"]');
  assert.equal(store.has(TMSCACHESTORE), false);
  assert.equal(store.has(SETCHKSTORE), false);
});

test('ids an older version padded are put right once at boot, in all lists', () => {
  store.clear(); // what the import above wrote belongs to a page that has reloaded since
  state.checked.clear(); // the lists themselves: they are one Master set's
  state.msPrints.clear();
  ['EN_swsh7-005', 'EN_sv05-001'].forEach(id => state.checked.add(id));
  state.msPrints.add('EN_swsh7-005#holo');
  store.set('tcgPokemon_v1', '["Mew"]');
  state.ssChecked = new Set(['EN_swsh4-010']);
  store.set(TMSSTORE, '[]'); // there is a binder
  state.tmsIncluded.clear();
  state.tmsOwned.clear();
  ['EN_swsh1-001', 'EN_swsh9-001'].forEach(id => state.tmsIncluded.add(id));
  state.tmsOwned.add('EN_swsh1-001');
  io.migrateCheckedOnBoot();
  io.exportData(); // lands the pending writes
  assert.equal(store.get(CHKSTORE), '["EN_swsh7-5","EN_sv05-001"]');
  assert.equal(store.get(CHKPRINTSTORE), '["EN_swsh7-5#holo"]');
  assert.equal(store.get(SETCHKSTORE), '["EN_swsh4-10"]');
  assert.equal(store.get(TMSSTORE), '["EN_swsh1-1","EN_swsh9-001"]');
  assert.equal(store.get(TMSOWNEDSTORE), '["EN_swsh1-1"]');
  state.checked.add('EN_swsh7-005');
  saveChk();
  io.migrateCheckedOnBoot();
  assert.ok(state.checked.has('EN_swsh7-005'), 'runs once');
});

test('a shared link is used once, and asks before it adds a Master set to yours', async () => {
  const { encodeSessionPayload } = await import('../js/ui/session-codec.js');
  const link = { v: 1, pokes: ['Pikachu'], msf: ['EN'] };
  const asked = [];
  let answer = false;
  ask.confirm = async m => {
    asked.push(m);
    return answer;
  };
  globalThis.history = {
    replaceState: () => {
      location.hash = '';
    },
  };
  Object.assign(location, { pathname: '/', search: '', hash: `#s=${encodeSessionPayload(link)}` });

  const p = io.takeSessionFromUrl();
  assert.deepEqual(p, link);
  assert.equal(io.takeSessionFromUrl(), null, 'gone from the address, so a reload does not apply it again');

  store.clear();
  assert.equal(await io.acceptsSession(p), true); // nothing of your own to lose
  const mine = name => {
    store.set('tcgPokemon_v1', JSON.stringify([name]));
    state.pokemonList = [name];
  };
  mine('Pikachu');
  assert.equal(await io.acceptsSession(p), true); // same list
  assert.equal(asked.length, 0);
  mine('Mew');
  assert.equal(await io.acceptsSession(p), false);
  assert.match(asked[0].text[0], /adds the master set “Pikachu”/);
  answer = true;
  assert.equal(await io.acceptsSession(p), true);
  assert.equal(await io.acceptsSession(null), false);

  document.body.className = '';
  io.applySession({ ...p, parts: [['artist', 'Yuka Morii']], name: 'Theirs' });
  assert.equal(store.get('tcgPokemon_v1'), '["Mew"]', 'your own set is as it was');
  assert.notEqual(state.msId, 'main');
  assert.deepEqual([state.msName, state.pokemonList, state.msParts], ['Theirs', ['Pikachu'], [['artist', 'Yuka Morii']]]);
  const id = state.msId;
  io.applySession({ ...p, parts: [['artist', 'Yuka Morii']] });
  assert.equal(state.msId, id, 'the same set again is not added twice');
});

test('a link with more Pokémon than the limit says how many are left out, before it is opened', async () => {
  const { encodeSessionPayload } = await import('../js/ui/session-codec.js');
  const { LINK_POKES } = await import('../js/ui/mset-model.js');
  const names = Array.from({ length: LINK_POKES + 30 }, (_, i) => `Mon ${i}`);
  let asked = null;
  ask.confirm = async q => {
    asked = q;
    return true;
  };
  store.clear();
  const old = { v: 1, mode: 'master', msf: ['EN'], pokes: names };
  assert.equal(await io.acceptsSession(old), true);
  assert.match(asked.text.join(' '), /30 more Pokémon did not fit/, 'also for someone without sets');

  asked = null;
  await io.acceptsSession({ ...old, pokes: names.slice(0, LINK_POKES) });
  assert.equal(asked, null, 'all of it fits: nothing to say');
  for (const more of ['5', -1, 1e9, {}]) await io.acceptsSession({ ...old, pokes: ['Mew'], more });
  assert.equal(asked, null, 'a strange number is not shown');

  // Sharing: the link has the first ones and the number of the others, and says so at once.
  Object.assign(state, { appMode: 'master', msOpen: true, pokemonList: names, msParts: [] });
  const told = [];
  ask.text = async q => void told.push(q);
  await io.shareSession();
  const p = io.decodeSession(told[0].value.split('#s=')[1]);
  assert.deepEqual([p.pokes.length, p.more], [LINK_POKES, 30]);
  assert.match(told[0].text.join(), /first 250 of your 280 Pokémon/);
  assert.ok(encodeSessionPayload(p).length < 5000);
  state.msOpen = false;
});

test('a link that was cut off is told apart from no link, and leaves the address', async () => {
  const { encodeSessionPayload } = await import('../js/ui/session-codec.js');
  const code = encodeSessionPayload({ v: 1, mode: 'master', msf: ['EN'], pokes: ['Pikachu', 'Flabébé'] });
  location.hash = '';
  assert.equal(io.takeSessionFromUrl(), null);
  for (const cut of ['', code.slice(0, 1), code.slice(0, 30), code.slice(0, -1), code.slice(0, -2), 'NQ']) {
    location.hash = `#s=${cut}`;
    const p = io.takeSessionFromUrl();
    assert.equal(p, false, cut);
    assert.equal(location.hash, '');
    assert.equal(await io.acceptsSession(p), false);
  }
});

const damagedFile = keys => new Blob([JSON.stringify({ tool: 'pokemon-master-set-tool', keys })]);

test('a backup with one damaged list leaves that list on this device alone, and names it', async () => {
  store.clear();
  store.set(SETCHKSTORE, '["EN_sv05-001"]');
  store.set('tcgSetChkPrints_v1', '["EN_sv05-001#holo"]');
  store.set(CHKSTORE, '["EN_sv05-007"]');
  let asked = null;
  ask.confirm = async q => {
    asked = q;
    return true;
  };
  await pick(damagedFile({ [CHKSTORE]: '["EN_sv05-009"]', [SETCHKSTORE]: '["EN_sv05-002"]', tcgSetChkPrints_v1: '["EN_' }));
  assert.match(asked.title, /the rest/);
  assert.match(asked.text[0], /^Damaged, so not restored: Sets\. What you have of that stays as it is\.$/);
  assert.equal(store.get(SETCHKSTORE), '["EN_sv05-001"]');
  assert.equal(store.get('tcgSetChkPrints_v1'), '["EN_sv05-001#holo"]');
  assert.equal(store.get(CHKSTORE), '["EN_sv05-009"]');
});

test('with a full storage, a backup has the ticks that are not saved, and restoring does not bring them back', async () => {
  store.clear();
  const { flushAll, unsavedTicks } = await import('../js/state.js');
  store.set(CHKSTORE, '["EN_sv05-001"]');
  state.msId = 'main';
  const { msetTicks } = await import('../js/state.js');
  const { cards, saveCards } = msetTicks('main');
  cards.clear();
  cards.add('EN_sv05-001').add('EN_sv05-055');
  room = 0;
  saveCards();
  flushAll();
  assert.ok(unsavedTicks().has(CHKSTORE));
  io.exportData();
  const file = JSON.parse(await exported.text());
  assert.match(file.keys[CHKSTORE], /EN_sv05-055/);
  ask.confirm = async () => {
    room = Infinity; // only now: the list is still waiting when the backup is written
    return true;
  };
  await pick(damagedFile({ [CHKSTORE]: '["EN_sv05-009"]' }));
  flushAll(); // the page is closed for the reload
  assert.equal(store.get(CHKSTORE), '["EN_sv05-009"]');
});
