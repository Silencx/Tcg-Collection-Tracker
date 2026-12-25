// Japanese card identity (js/api/jp-model.js): the new stable ids, eras, and the
// migration of both old id formats. The old ids below are real ones from the Seedot-line
// build (Master Set's index-based ids and TMS's code-based ids, 2026-10-30).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  jpCardRows,
  isSealedProduct,
  jpNumKey,
  jpCardId,
  jpImageKeyFor,
  isStableJpId,
  assignJpKeys,
  jpEra,
  readJpExtra,
  withExtraKeys,
  parseOldMasterId,
  parseOldTmsId,
  isOldJpId,
  replayOldMasterOrder,
  migrateJpId,
  plainJpId,
  currentJpCard,
} from '../js/api/jp-model.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const seedotRows = JSON.parse(readFileSync(resolve(ROOT, 'data/jp/seedot.json'), 'utf8')).jpCardsData;

// ── keys ──────────────────────────────────────────────────────────────────────
test('ids are set slug + card number, lower case, matching the image key', () => {
  assert.equal(jpCardId('miracle-of-the-desert', jpNumKey('001/053')), 'JP_miracle-of-the-desert_1');
  assert.equal(jpNumKey('TG01/TG30'), 'tg01');
  assert.equal(jpImageKeyFor('miracle-of-the-desert', '1'), 'jp/miracle-of-the-desert/1');
  assert.ok(isStableJpId('JP_miracle-of-the-desert_1'));
  assert.ok(!isStableJpId('JP_SV5M_003'));
  assert.ok(!isStableJpId('JP_jp_Seedot_Miracle of the Desert_0'));
});

test('a card with no printed number is keyed on its name', () => {
  assert.equal(jpNumKey('', 'Pikachu'), 'n-pikachu');
  assert.equal(jpNumKey(null, "Farfetch'd"), 'n-farfetch-d');
  assert.equal(jpNumKey('null', 'Mr. Mime'), 'n-mr-mime');
});

test('shared set names get their code; repeats and prints never collide', () => {
  const sets = [
    { name: 'Battle Academy', code: 'svI', id: '1' },
    { name: 'Battle Academy', code: 'svIba', id: '2' },
    { name: 'Unnumbered Promotional cards', code: 'P', id: '3' },
  ];
  const cards = [
    [0, '001/074', 'Pikachu', null],
    [1, '001/098', 'Pikachu', null],
    [2, '', 'Pikachu', null],
    [2, '', 'Pikachu', null],
    [2, '', 'Pikachu', 'Mirror Holofoil'],
  ];
  const { setKeys, numKeys } = assignJpKeys(sets, cards);
  assert.deepEqual(setKeys, ['battle-academy-svi', 'battle-academy-sviba', 'unnumbered-promotional-cards']);
  assert.deepEqual(numKeys, ['1', '1', 'n-pikachu', 'n-pikachu-2', 'n-pikachu--mirror-holofoil']);
  for (let i = 0; i < cards.length; i++) assert.ok(isStableJpId(jpCardId(setKeys[cards[i][0]], numKeys[i])));
});

test('a card listed only as a print is a card; a print of a listed card is not', () => {
  const rows = [
    ['a', '001/9', 'Weedle', null, '1'],
    ['a', '001/9', 'Weedle', 'Mirror Holofoil', '1--mirror-holofoil'],
    ['a', '002/9', 'Fearow', 'Delta Species', '2--delta-species'],
    ['a', '002/9', 'Fearow', 'Mirror', '2--mirror'],
    ['b', '002/9', 'Zubat', 'Mirror', '2--mirror-2'],
    ['b', '', 'Kadabra', 'Miki Tanaka', 'n-kadabra--miki-tanaka'],
    ['b', '', 'Kadabra', 'Shin-ichi Yoshida', 'n-kadabra--shin-ichi-yoshida'],
    ['b', '', 'Mew', null, 'n-mew'],
    ['b', '', 'Mew', 'Jumbo', 'n-mew--jumbo'],
  ];
  assert.deepEqual(jpCardRows(rows), [
    rows[0],
    ['a', '002/9', 'Fearow', null, '2'],
    ['b', '', 'Kadabra (Miki Tanaka)', null, 'n-kadabra--miki-tanaka'],
    ['b', '', 'Kadabra (Shin-ichi Yoshida)', null, 'n-kadabra--shin-ichi-yoshida'],
    rows[7],
  ]);
  assert.deepEqual(jpCardRows(undefined), []);
});

test('in data/jp-cat, one name shard tells what is a card as well as all of them', () => {
  const dir = resolve(ROOT, 'data/jp-cat');
  const all = new Map(),
    byShard = new Set();
  for (const f of readdirSync(dir).filter(f => /^cards-[a-z0]\.json$/.test(f))) {
    const { rows } = JSON.parse(readFileSync(resolve(dir, f), 'utf8'));
    for (const r of jpCardRows(rows)) byShard.add(jpCardId(r[0], r[4]));
    for (const r of rows) all.set(jpCardId(r[0], r[4]), r);
  }
  const ids = jpCardRows([...all.values()]).map(r => jpCardId(r[0], r[4]));
  assert.equal(new Set(ids).size, ids.length, 'no two cards share an id');
  assert.deepEqual(
    [...byShard].filter(id => !ids.includes(id)),
    [],
  );
  assert.equal(byShard.size, ids.length);
  assert.ok(ids.every(isStableJpId));
});

test('sealed products are not cards; real cards without a number are', () => {
  for (const name of [
    'Pokemon Card 151 Booster Box',
    'Crimson Haze Booster Box Case',
    'Pokemon Card 151 Card File Set - Venusaur, Charizard, Blastoise',
    'ex Starter Set Pikachu ex & Pawmot',
    'Generations Start Deck - Pikachu ex & Snorlax ex',
    'Arceus V.X Deck: Grass & Fire',
    "Pikachu's New Friends Collection",
    'Premium Trainer Box ex',
    'Start Deck 100',
  ]) {
    assert.equal(isSealedProduct('', name), true, name);
    assert.equal(isSealedProduct('012/100', name), false, `${name} with a number`);
  }
  for (const name of [
    'Pikachu',
    "Rocket's Mewtwo",
    '3 Deck Battle',
    'Deck Exchange',
    'Special Charge',
    'No. 1 Trainer',
    'Surfing Pikachu',
    'Basic Grass Energy',
  ])
    assert.equal(isSealedProduct('', name), false, name);
});

test('a sealed product that is ticked stays listed, so its tick can be seen', () => {
  const box = ['151', '', 'Mew Booster Box', null, 'n-mew-booster-box'],
    mew = ['151', '', 'Mew', null, 'n-mew'];
  assert.deepEqual(jpCardRows([box, mew]), [mew]);
  assert.deepEqual(jpCardRows([box, mew], new Set(['JP_151_n-mew-booster-box'])), [box, mew]);
});

// Read through once on 2026-12-24. A new hit is a name to look at: a card must not go missing.
test('in data/jp-cat the sealed rule hits products and no numbered card', () => {
  const dir = resolve(ROOT, 'data/jp-cat');
  const names = new Map();
  for (const f of readdirSync(dir).filter(f => /^cards-[a-z0]\.json$/.test(f)))
    for (const r of JSON.parse(readFileSync(resolve(dir, f), 'utf8')).rows)
      if (isSealedProduct(r[1], r[2])) names.set(jpCardId(r[0], r[4]), r[2]);
  const odd = [...names.values()].filter(n => !/\b(box|pack|deck|set|booster|collection|classic|academy|file|briefcase)\b/i.test(n));
  assert.deepEqual(odd, []);
  assert.ok(names.size > 250 && names.size < 400, `${names.size} products`);
});

// What happened on 2026-11-17: PokéWallet listed a second "Start Deck 100" and the first
// one's key gained a code suffix, orphaning every card owned in it.
test('a published set keeps its key when a set with the same name appears', () => {
  const prior = [{ key: 'start-deck-100', name: 'Start Deck 100', code: 'SI' }];
  const sets = [
    { name: 'Start Deck 100', code: 'SI', id: '1' },
    { name: 'Start Deck 100', code: 'sI100', id: '2' },
  ];
  assert.deepEqual(assignJpKeys(sets, [], prior).setKeys, ['start-deck-100', 'start-deck-100-si100']);
  // Without the published list it falls back to suffixing both, as before.
  assert.deepEqual(assignJpKeys(sets, []).setKeys, ['start-deck-100-si', 'start-deck-100-si100']);
});

test('the published keys are a fixed point: rebuilding against them changes nothing', () => {
  const sets = [
    { name: 'Battle Academy', code: 'svI', id: '1' },
    { name: 'Battle Academy', code: 'svIba', id: '2' },
    { name: 'Expansion Pack', code: null, id: '3' },
  ];
  const first = assignJpKeys(sets, []).setKeys;
  const prior = sets.map((s, i) => ({ ...s, key: first[i] }));
  assert.deepEqual(assignJpKeys([...sets].reverse(), [], prior).setKeys, [...first].reverse());
});

test('a new set never takes a key another set holds or held', () => {
  // Two names that slug alike ("Intro Pack Neo (Chikorita)" and "Intro Pack Neo Chikorita")
  // used to share one key, mixing both sets' cards under one id.
  const prior = [
    { key: 'intro-pack-neo-chikorita', name: 'Intro Pack Neo (Chikorita)', code: '24160' },
    { key: 'gone-set', name: 'Gone Set', code: 'G' },
  ];
  const sets = [
    { name: 'Intro Pack Neo (Chikorita)', code: '24160', id: '1' },
    { name: 'Intro Pack Neo Chikorita', code: 'IPNC', id: '2' },
    { name: 'Gone Set', code: 'G2', id: '3' },
  ];
  assert.deepEqual(assignJpKeys(sets, [], prior).setKeys, ['intro-pack-neo-chikorita', 'intro-pack-neo-chikorita-ipnc', 'gone-set-g2']);
});

// ── eras ──────────────────────────────────────────────────────────────────────
test('eras come from the Japanese release date first', () => {
  assert.equal(jpEra('ADV2', '2004-01-16'), 'ex');
  assert.equal(jpEra('BW3', '2011-09-16'), 'bw');
  assert.equal(jpEra('SV5M', '2024-01-26'), 'sv');
  assert.equal(jpEra('m1L', '2025-08-01'), 'me');
  assert.equal(jpEra(null, '1997-03-05'), 'base');
});

test('an undated set falls back to its code, and to null when that says nothing', () => {
  assert.equal(jpEra('DP-P', null), 'dp');
  assert.equal(jpEra('Pt3', null), 'pl');
  assert.equal(jpEra('SM4+', null), 'sm');
  assert.equal(jpEra('S-P/CS', null), 'swsh');
  assert.equal(jpEra('svIba', null), 'sv');
  assert.equal(jpEra('23730', null), null);
});

// ── migration ─────────────────────────────────────────────────────────────────
test('both old formats are recognised; new ids are not', () => {
  assert.deepEqual(parseOldMasterId('JP_jp_Seedot_Miracle of the Desert_0'), {
    pokemonName: 'Seedot',
    jpset: 'Miracle of the Desert',
    index: 0,
  });
  assert.deepEqual(parseOldTmsId('JP_SV5M_003'), { setRef: 'SV5M', localId: '003' });
  assert.deepEqual(parseOldTmsId('JP_Miracle of the Desert_001'), { setRef: 'Miracle of the Desert', localId: '001' });
  assert.ok(!isOldJpId('JP_miracle-of-the-desert_1'));
  assert.ok(!isOldJpId('EN_sv05-163'));
});

test('a Master Set tick moves to the card its index pointed at', () => {
  const replay = replayOldMasterOrder(seedotRows);
  // Seedot's rows in snapshot order: 0 Miracle of the Desert 001/053, 1 Latios ex Half Deck 001/018, …
  assert.equal(migrateJpId('JP_jp_Seedot_Miracle of the Desert_0', { replay }), 'JP_miracle-of-the-desert_1');
  assert.equal(migrateJpId('JP_jp_Seedot_Latios ex Half Deck_1', { replay }), 'JP_latios-ex-half-deck_1');
  const sky = replay.findIndex(r => r.jpset === 'Sky-Splitting Charisma' && r.jpnum === '006/096');
  assert.equal(migrateJpId(`JP_jp_Seedot_Sky-Splitting Charisma_${sky}`, { replay }), 'JP_sky-splitting-charisma_6');
});

test('a Master Set index that no longer points at the same Pokémon and set is not trusted', () => {
  const replay = replayOldMasterOrder(seedotRows);
  // Index 0 is Seedot in Miracle of the Desert; an id claiming Nuzleaf at 0 came from a
  // different Pokémon-list order — resolved only when that Pokémon has one card there.
  const one = () => ['002/053'];
  assert.equal(migrateJpId('JP_jp_Nuzleaf_Miracle of the Desert_0', { replay, candidates: one }), 'JP_miracle-of-the-desert_2');
  const two = () => ['005/096', '006/096'];
  assert.equal(migrateJpId('JP_jp_Seedot_Sky-Splitting Charisma_0', { replay, candidates: two }), null);
});

test('a TMS tick maps through its Limitless code or its set name', () => {
  assert.equal(migrateJpId('JP_SV5M_003'), 'JP_cyber-judge_3');
  assert.equal(migrateJpId('JP_M1L_007'), 'JP_mega-brave_7');
  assert.equal(migrateJpId('JP_Miracle of the Desert_001'), 'JP_miracle-of-the-desert_1');
  assert.equal(migrateJpId('JP_SMP_229'), 'JP_sm-p-promotional-cards_229');
});

// Published 2026-10-30 → 2026-11-29 with PokéWallet's float numbers in the keys.
test('a tick saved under a float card number moves to the whole number', () => {
  const moves = {
    'JP_intro-pack-squirtle_32.0': 'JP_intro-pack-squirtle_32',
    'JP_darkness-and-to-light_229.0': 'JP_darkness-and-to-light_229',
    'JP_intro-pack-bulbasaur_11.0-2': 'JP_intro-pack-bulbasaur_11-2',
    'JP_intro-pack-bulbasaur_11.0--holo': 'JP_intro-pack-bulbasaur_11--holo',
    'JP_intro-pack-squirtle_32.0#reverse': 'JP_intro-pack-squirtle_32#reverse',
  };
  for (const [old, now] of Object.entries(moves)) {
    assert.equal(isOldJpId(old), true, old);
    assert.equal(migrateJpId(old), now, old);
    assert.equal(isOldJpId(now), false, now);
  }
  assert.equal(jpCardId('intro-pack-squirtle', jpNumKey('32.0')), 'JP_intro-pack-squirtle_32');
  for (const id of ['JP_intro-pack-squirtle_32', 'JP_x_1.5', 'JP_x_10#v1.0', 'JP_jp_Seedot_Miracle of the Desert_0']) {
    assert.equal(plainJpId(id), null, id);
  }
});

// Vending Machine Series 3's rule cards are numbered "Recommended Rules No. 2" by
// PokéWallet and TCGplayer alike; until 2026-11-29 the key kept the spaces and the dot.
test('a number that is not slug-safe is slugged, and its old ticks move', () => {
  assert.equal(jpNumKey('Recommended Rules No. 2', '20 Damage from Confusion'), 'recommended-rules-no-2');
  assert.equal(jpNumKey('Ñ 1/5', 'X'), 'n-1');
  assert.equal(jpNumKey('★', 'Pikachu'), 'n-pikachu');
  for (const n of ['001/053', 'TG01/TG30', '32.0', 'SWSH001']) assert.ok(/^[a-z0-9-]+$/.test(jpNumKey(n)), n);
  const old = 'JP_vending-machine-cards-series-3-green_recommended rules no. 2';
  assert.equal(isStableJpId(old), false);
  assert.equal(isOldJpId(old), true);
  assert.equal(migrateJpId(old), 'JP_vending-machine-cards-series-3-green_recommended-rules-no-2');
});

// Every published id must already be in the stable format: the boot migration treats
// anything else as an old id, and a card id may never change once published.
test('a cached card follows its id: image key and number', () => {
  const card = {
    id: 'JP_intro-pack-bulbasaur_1',
    lang: 'JP',
    setName: 'Intro Pack (Bulbasaur)',
    localId: '1.0',
    imgSrc: null,
    imgKey: 'jp/intro-pack-bulbasaur/1.0',
  };
  const now = currentJpCard(card);
  assert.deepEqual(now, { ...card, localId: '1', imgKey: 'jp/intro-pack-bulbasaur/1' });
  assert.equal(card.imgKey, 'jp/intro-pack-bulbasaur/1.0', 'the input is left alone');
  assert.equal(currentJpCard(now), null, 'repaired once');
  // A rule card's key moved; its number never did.
  const rule = currentJpCard({
    id: 'JP_vending-machine-cards-series-3-green_recommended-rules-no-4',
    lang: 'JP',
    localId: 'Recommended Rules No. 4',
    imgKey: 'jp/vending-machine-cards-series-3-green/recommended rules no. 4',
  });
  assert.equal(rule.imgKey, 'jp/vending-machine-cards-series-3-green/recommended-rules-no-4');
  assert.equal(rule.localId, 'Recommended Rules No. 4');
  // Not ours to judge: already right, no image key, an id still in an old format, another
  // language, a malformed entry.
  assert.equal(currentJpCard({ id: 'JP_intro-pack-base_29', lang: 'JP', localId: '29', imgKey: 'jp/intro-pack-base/29' }), null);
  assert.equal(currentJpCard({ ...card, imgKey: undefined }), null);
  assert.equal(currentJpCard({ ...card, id: 'JP_intro-pack-bulbasaur_1.0' }), null);
  assert.equal(currentJpCard({ ...card, lang: 'EN' }), null);
  for (const c of [null, undefined, {}]) assert.equal(currentJpCard(c), null);
});

test('no freshly built card counts as outdated', () => {
  const dir = resolve(ROOT, 'data/jp-cat');
  for (const f of readdirSync(dir).filter(f => /^cards-[a-z0]\.json$/.test(f))) {
    for (const [set, number, , , numKey] of JSON.parse(readFileSync(resolve(dir, f), 'utf8')).rows) {
      // As ui/tms.js builds it.
      const built = {
        id: jpCardId(set, numKey),
        lang: 'JP',
        localId: number ? number.split('/')[0] : '—',
        imgKey: jpImageKeyFor(set, numKey),
      };
      assert.equal(currentJpCard(built), null, built.id);
    }
  }
});

test('every card in data/jp-cat has a stable id', () => {
  const dir = resolve(ROOT, 'data/jp-cat');
  const unstable = [];
  for (const f of readdirSync(dir).filter(f => f.startsWith('cards-'))) {
    for (const r of JSON.parse(readFileSync(resolve(dir, f), 'utf8')).rows) {
      const id = jpCardId(r[0], r[4]);
      if (!isStableJpId(id)) unstable.push(id);
    }
  }
  assert.deepEqual([...new Set(unstable)], []);
});

test('Master Set and TMS ticks of the same card land on the same new id', () => {
  const replay = replayOldMasterOrder(seedotRows);
  const i = replay.findIndex(r => r.jpset === 'Cyber Judge');
  assert.equal(migrateJpId(`JP_jp_Seedot_Cyber Judge_${i}`, { replay }), migrateJpId('JP_SV5M_003'));
});

// Per-print tracking (js/ui/prints-model.js) stores `${cardId}#${printKey}`. Such an id
// must never be read as an old JP card id and "migrated" into something else.
test('a print id is never an old JP id', async () => {
  const { PRINT_SEP, printId } = await import('../js/ui/prints-model.js');
  assert.equal(PRINT_SEP, '#', 'jp-model.js hard-codes the separator; keep the two in step');
  for (const id of [
    printId('JP_miracle-of-the-desert_1', 'reverse'),
    printId('JP_SV5M_003', 'reverse'),
    printId('JP_jp_Seedot_Miracle of the Desert_0', 'holo'),
    'JP_x_1#reverse',
  ]) {
    assert.equal(parseOldTmsId(id), null, id);
    assert.equal(parseOldMasterId(id), null, id);
    assert.equal(isOldJpId(id), false, id);
    assert.equal(migrateJpId(id), null, id);
  }
});

test('an extra set keeps its key when PokéWallet lists it under another name', () => {
  const extra = [{ key: 'battle-collection', name: 'Battle Collection', code: 'MC' }];
  const prior = [{ key: 'old', name: 'Old', code: 'A' }];
  const keys = sets => assignJpKeys(sets, [], withExtraKeys(prior, sets, extra)).setKeys;
  const old = { name: 'Old', code: 'A' };
  assert.deepEqual(keys([old, { name: 'Start Deck 100 Battle', code: 'mC' }]), ['old', 'battle-collection']);
  assert.deepEqual(keys([old]), ['old'], 'not listed: nothing changes');
  const published = [...prior, { key: 'battle-collection', name: 'Start Deck 100 Battle', code: 'mC' }];
  assert.equal(
    withExtraKeys(published, [{ name: 'Start Deck 100 Battle', code: 'mC' }], extra).length,
    2,
    'once published it is not added again',
  );
});

test('data/jp-extra.json: missing or malformed parts are skipped', () => {
  assert.deepEqual(readJpExtra(null), { sets: [], rows: [] });
  const set = { key: 'a-set', name: 'A Set' },
    row = ['a-set', '001/742', 'Mew', null, '1'];
  assert.deepEqual(
    readJpExtra({
      sets: [set, { key: 'Bad Key', name: 'x' }, null],
      rows: [row, ['other', '1', 'Mew', null, '1'], ['a-set', '002/742', 'Mew', null, '9'], 'x'],
    }),
    { sets: [set], rows: [row] },
  );
});
