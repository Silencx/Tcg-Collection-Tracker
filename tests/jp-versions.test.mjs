// The versions of Japanese cards: what the build accepts (tools/lib/jp-versions.mjs), the file
// it wrote, and how the app reads it. fetch is stubbed with the real files of data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readJpVersions } from '../js/api/jp-versions-model.js';
import { inferReverse, normalizeVariants } from '../js/api/variants.js';
import { cardPrices } from '../js/api/prices-model.js';
import { applyPrint, checklistRows, inTickView, printTotals, printUnset, printsOf, prunePrints } from '../js/ui/prints-model.js';
import { EDITION_SETS, listedPatterns, mergeVersions, readPublished, versionsBody, versionsOf } from '../tools/lib/jp-versions.mjs';

const FILE = JSON.parse(readFileSync(new URL('../data/jp-versions.json', import.meta.url), 'utf8'));
const EEVEE = 'JP_pokemon-card-151_133';
const keys = v => printsOf(v).map(p => p.key);
const detail = (variants_detailed, more) => ({ category: 'Pokemon', dexId: [133], set: { id: 'SV2a' }, variants_detailed, ...more });
const NORMAL = { type: 'normal' },
  POKE = { type: 'reverse', foil: 'pokeball' },
  MASTER = { type: 'reverse', foil: 'masterball' };
const balls = { dex: [133], patterns: new Set(['pokeball', 'masterball']) };

test('Eevee of 151 has its three versions, under the keys its prices have', () => {
  const v = readJpVersions(FILE).get(EEVEE);
  assert.deepEqual(keys(v), ['normal', 'reverse.pokeball', 'reverse.masterball']);
  assert.deepEqual(
    printsOf(v).map(p => p.name),
    ['Normal', 'Poké Ball', 'Master Ball'],
  );
  const price = n => ({ pricing: { cardmarket: { idProduct: n, trend: n, 'trend-holo': n } } });
  const d = { set: { id: 'SV2a' }, variants: { normal: true, reverse: true }, ...price(1) };
  d.variants_detailed = [
    { ...NORMAL, ...price(1) },
    { ...POKE, ...price(2) },
    { ...MASTER, ...price(3) },
  ];
  assert.deepEqual(
    cardPrices(d, 'eur').rows.map(r => r.keys[0]),
    keys(v),
  );
});

test('the file: only cards with versions, and none of the doubtful ones', () => {
  const cards = readPublished(FILE);
  assert.equal(cards.size, readJpVersions(FILE).size);
  assert.ok(cards.size >= 1364);
  for (const [id, v] of readJpVersions(FILE)) assert.ok(printsOf(v).length >= 2, id);
  assert.equal(FILE.sets['pokemon-vs'], undefined);
  assert.equal(FILE.sets['base-expansion-pack'], undefined);
  assert.deepEqual(versionsBody(cards), { ...FILE, builtAt: null }, 'written in the same order again');
});

test('versions only when both sources say the same', () => {
  assert.deepEqual(versionsOf(detail([NORMAL, MASTER, POKE]), balls).prints, [NORMAL, POKE, MASTER]);
  const why = (list, card = balls, more) => versionsOf(detail(list, more), card).why;
  assert.ok(why([NORMAL, POKE]), 'one missing at TCGdex');
  assert.ok(why([NORMAL, POKE, MASTER], { ...balls, patterns: new Set(['pokeball']) }), 'one missing at TCGplayer');
  assert.ok(why([NORMAL, { type: 'reverse' }], { ...balls, patterns: new Set(['pokeball']) }), 'a pattern without its name');
  assert.ok(why([NORMAL]), 'the default');
  assert.ok(why([NORMAL, { type: 'holo' }, POKE, MASTER]), 'normal and holo at once');
  assert.ok(why([NORMAL, POKE, MASTER], { ...balls, dex: [134] }), 'another Pokémon');
  assert.ok(why([NORMAL, POKE, MASTER], balls, { dexId: undefined }), 'no Pokémon named');
  assert.ok(versionsOf(null, balls).why);
});

test('1st Edition and Unlimited, in either order and spelling', () => {
  const unlimited = { type: 'normal', subtype: 'unlimited' },
    first = { type: 'normal', stamp: ['1st edition'] },
    card = { dex: [133], editions: true },
    pcg = { set: { id: 'PCG1' }, variants: { normal: true } };
  const { prints } = versionsOf(detail([unlimited, first], { ...pcg, rarity: 'Common' }), card);
  assert.deepEqual(prints, [{ type: 'normal', stamp: ['1st-edition'] }, unlimited]);
  assert.ok(versionsOf(detail([unlimited, first], { ...pcg, rarity: 'Holo Rare' }), card).why, 'a holo rare listed as normal');
  assert.ok(versionsOf(detail([first], pcg), card).why, 'only one of the two');
  for (const set of EDITION_SETS) assert.ok(FILE.sets[set], set);
  // The price window reads TCGdex's spelling, and has to name the same print.
  const own = readJpVersions({ kinds: [prints], sets: { x: { 0: '1' } } }).get('JP_x_1');
  assert.deepEqual(keys(normalizeVariants(detail([unlimited, first], pcg))).sort(), keys(own).sort());
});

test('a pattern counts only beside its plain card', () => {
  const row = (numKey, print) => ['s', '1', 'Eevee', print, numKey];
  const at = listedPatterns([
    row('1', null),
    row('1--mirror-foil', 'Mirror Foil'),
    row('2--mirror-foil', 'Mirror Foil'),
    row('1--x', 'Jumbo'),
  ]);
  assert.deepEqual([...at], [['s_1', new Set([''])]]);
});

test('no reverse holo is worked out for a Japanese card', () => {
  for (const id of ['SM1S', 'SM7', 'XY2', 'BW2', 'SM2p']) {
    const d = { set: { id }, localId: '001', rarity: 'Common', category: 'Pokemon', variants: { normal: true, reverse: false } };
    assert.equal(inferReverse(d), false, id);
    assert.equal(normalizeVariants(d).reverse, false, id);
  }
});

test('a published card can only get more versions', () => {
  const had = new Map(['s_1', 's_2', 's_3'].map(c => [c, [NORMAL, POKE]]));
  const found = new Map([
    ['s_1', [NORMAL, POKE, MASTER]],
    ['s_2', [NORMAL, MASTER]],
    ['s_4', [NORMAL, POKE]],
  ]);
  const { cards, differs } = mergeVersions(had, found);
  assert.deepEqual(differs, ['s_2']);
  assert.deepEqual([...cards.keys()], ['s_1', 's_2', 's_3', 's_4']);
  assert.equal(cards.get('s_1').length, 3);
  assert.deepEqual(cards.get('s_2'), [NORMAL, POKE]);
});

test('a tick from before stays, as "version not said"', () => {
  const list = printsOf(readJpVersions(FILE).get(EEVEE)),
    all = list.map(p => p.key),
    cards = new Set([EEVEE]),
    prints = new Set(prunePrints([], cards));
  assert.equal(printUnset(cards, prints, EEVEE, all), true);
  assert.deepEqual(printTotals(cards, prints, EEVEE, all), [3, 0]);
  assert.equal(inTickView('missing', cards, prints, EEVEE, undefined, all), false);
  assert.equal(checklistRows({}, EEVEE, list, cards, prints).length, 1);
  applyPrint(cards, prints, EEVEE, 'reverse.masterball', true, all);
  assert.ok(cards.has(EEVEE));
  assert.deepEqual(prunePrints([...prints], cards), [`${EEVEE}#reverse.masterball`]);
});

// ── the loaded lists ──────────────────────────────────────────────────────────
let down = false,
  asked = 0;
globalThis.fetch = async url => {
  const u = String(url);
  if (!u.startsWith('file:')) throw new TypeError('no internet in tests');
  if (u.endsWith('/jp-versions.json')) {
    asked++;
    if (down) throw new TypeError('fetch failed');
  }
  const file = fileURLToPath(u);
  return existsSync(file)
    ? { ok: true, status: 200, json: async () => JSON.parse(readFileSync(file, 'utf8')) }
    : { ok: false, status: 404, json: async () => null };
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { getJpCards, jpVariants } = await import('../js/api/jp-source.js');

test('getJpCards: versions on the cards that have them, and the same cards as before', async () => {
  const idsOf = res => res.rows.map(r => r.id);
  down = true;
  const without = await getJpCards(['Eevee'], { live: false });
  assert.equal(without.noVersions, true);
  assert.ok(without.rows.every(r => !r.variants));
  down = false;
  const res = await getJpCards(['Eevee'], { live: false });
  assert.equal(res.noVersions, undefined, 'asked again after a failure');
  assert.deepEqual(idsOf(res), idsOf(without));
  const eevee = res.rows.find(r => r.id === EEVEE);
  assert.equal(keys(eevee.variants).length, 3);
  assert.ok(res.rows.some(r => !r.variants));
  assert.deepEqual(keys(await jpVariants(EEVEE)), keys(eevee.variants));
  assert.equal(await jpVariants('JP_gx-ultra-shiny_100'), null);
  assert.equal(asked, 2);
  const counted = await getJpCards(['Eevee'], { live: false, variants: false });
  assert.ok(counted.rows.every(r => !r.variants));
});
