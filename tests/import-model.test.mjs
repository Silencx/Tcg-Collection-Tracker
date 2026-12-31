import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBackup, backupVersion, describeLists, EXPORT_TOOL, TICK_STORES } from '../js/ui/import-model.js';
import * as config from '../js/config.js';

const backup = keys => JSON.stringify({ tool: EXPORT_TOOL, keys });
const written = (result, key) => JSON.parse(result.writes.find(([k]) => k === key)[1]);

test('ticks of cards this device has never shown are kept', () => {
  const ids = ['EN_sv05-001', 'EN_base1-1', 'JP_cyber-judge_1', 'KR_sv05-001', 'EN_swsh7-5'];
  const r = readBackup(backup({ [config.CHKSTORE]: JSON.stringify(ids) }));
  assert.deepEqual(written(r, config.CHKSTORE), ids);
  assert.match(r.holds, /Master sets/);
  assert.match(r.holds, /5/);
});

test('old and wrongly padded ids move to the current ones, prints with their card', () => {
  const r = readBackup(
    backup({
      [config.SETCHKSTORE]: JSON.stringify(['EN_sv5-3', 'EN_swsh7-005', 'EN_swsh7-5']),
      [config.SETCHKPRINTSTORE]: JSON.stringify(['EN_sv5-3#reverse', 'EN_swsh7-005#holo', 'EN_base1-1#holo']),
    }),
  );
  assert.deepEqual(written(r, config.SETCHKSTORE), ['EN_sv05-003', 'EN_swsh7-5']);
  // The Base Set print goes: its card is not ticked.
  assert.deepEqual(written(r, config.SETCHKPRINTSTORE), ['EN_sv05-003#reverse', 'EN_swsh7-5#holo']);
});

test('a tick store the backup lacks is cleared, not left mixed in', () => {
  const r = readBackup(backup({ [config.CHKSTORE]: '[]' }));
  assert.deepEqual(r.clear.sort(), [...TICK_STORES.filter(k => k !== config.CHKSTORE), 'tcgMset_main', 'tcgBinder_main'].sort());
});

test('a damaged file is refused as a whole', () => {
  const bad = [
    '{',
    'null',
    '[]',
    '{"tool":"other","keys":{}}',
    `{"tool":"${EXPORT_TOOL}"}`,
    backup({ [config.CHKSTORE]: '["EN_sv05-001","EN_sv' }),
    backup({ [config.CHKSTORE]: '{"a":1}' }),
    backup({ [config.CHKSTORE]: ['EN_sv05-001'] }),
  ];
  for (const text of bad) assert.ok(readBackup(text).error, text);
});

test('a backup from a newer version is refused, one from this version or before is not', () => {
  const file = schemaVersion => JSON.stringify({ tool: EXPORT_TOOL, schemaVersion, keys: { [config.CHKSTORE]: '["EN_sv05-001"]' } });
  assert.match(readBackup(file(config.BACKUP_VERSION + 1)).error, /newer version/);
  for (const v of [config.BACKUP_VERSION, 1, undefined, null, 'x']) assert.equal(readBackup(file(v)).error, undefined, String(v));
});

test('unknown keys, wrong types and the big card cache are not written', () => {
  const r = readBackup(
    backup({
      other: 'x',
      tcgNope_v1: 'x',
      [config.CACHESTORE]: '{}',
      [config.SORTSTORE]: { a: 1 },
      [config.PALETTE_KEY]: 'palette-dark evil',
      [config.CHKSTORE]: '["EN_sv05-001",5,null]',
      [config.TMSCACHESTORE]: '[["Pikachu",[null,{"id":"EN_sv5-1"}]],["x"],7]',
    }),
  );
  assert.deepEqual(
    r.writes.map(([k]) => k),
    [config.CHKSTORE, config.TMSCACHESTORE],
  );
  assert.deepEqual(written(r, config.CHKSTORE), ['EN_sv05-001']);
  assert.deepEqual(written(r, config.TMSCACHESTORE), [['Pikachu', [{ id: 'EN_sv05-001' }], 0]]);
});

test('every stored key in config.js is one an import knows', () => {
  const skipped = [config.CACHESTORE, config.IMGFAILSTORE]; // caches, rebuilt by themselves
  const keys = Object.values(config).filter(v => typeof v === 'string' && /^tcg[A-Z]/.test(v) && !skipped.includes(v));
  assert.ok(keys.length > 15);
  for (const key of keys) {
    const value = key === config.PALETTE_KEY ? 'palette-dark' : key === config.SETPICKERSTORE ? '{}' : '[]';
    assert.ok(
      readBackup(backup({ [key]: value })).writes.some(([k]) => k === key),
      `${key} is lost on import`,
    );
  }
});

const chosen = JSON.stringify(['EN_sv05-001', 'EN_sv05-002']);

test('a backup from before owned marks brings the chosen cards, and marks none as owned', () => {
  const r = readBackup(JSON.stringify({ tool: EXPORT_TOOL, schemaVersion: 1, keys: { [config.TMSSTORE]: chosen } }));
  assert.deepEqual(written(r, config.TMSSTORE), ['EN_sv05-001', 'EN_sv05-002']);
  // Cleared, not written empty: the notice about earlier ticks has to show again.
  assert.ok(r.clear.includes(config.TMSOWNEDSTORE) && r.clear.includes(config.TMSOWNEDPRINTSTORE));
});

test('the language of the Pokémon names travels in a backup', () => {
  const r = readBackup(backup({ [config.TMSSTORE]: chosen, [config.POKENAMESTORE]: 'FR' }));
  assert.ok(r.writes.some(([k, v]) => k === config.POKENAMESTORE && v === 'FR'));
});

test('the "Also in" answer travels in a backup, and an older backup leaves yours alone', () => {
  const r = readBackup(backup({ [config.TMSSTORE]: chosen, [config.ALSOINSTORE]: 'on', [config.CARDGLOWSTORE]: 'card' }));
  assert.ok(r.writes.some(([k, v]) => k === config.ALSOINSTORE && v === 'on'));
  assert.ok(r.writes.some(([k, v]) => k === config.CARDGLOWSTORE && v === 'card'));
  const old = readBackup(backup({ [config.TMSSTORE]: chosen }));
  assert.ok(!old.clear.includes(config.ALSOINSTORE) && !old.writes.some(([k]) => k === config.ALSOINSTORE));
});

const several = {
  [config.POKESTORE]: '["Mew"]',
  [config.CHKSTORE]: '["EN_sv05-001"]',
  tcgMset_clay: JSON.stringify({ name: 'Clay', pokes: [], parts: [['artist', 'Yuka Morii']], langs: ['EN', 'DE'], made: 5 }),
  tcgMsetChk_clay: '["EN_swsh7-005","EN_base1-1"]',
  tcgMsetPrints_clay: '["EN_swsh7-005#holo","EN_sv05-009#holo"]',
};

test('a backup brings every Master set, each with its own ticks, and names them', () => {
  assert.equal(backupVersion(several), 3);
  const r = readBackup(backup(several));
  assert.deepEqual(r.extra, { msets: ['clay'], binders: [] });
  assert.deepEqual(written(r, 'tcgMsetChk_clay'), ['EN_swsh7-5', 'EN_base1-1']);
  assert.deepEqual(written(r, 'tcgMsetPrints_clay'), ['EN_swsh7-5#holo']);
  assert.deepEqual(written(r, config.CHKSTORE), ['EN_sv05-001']);
  assert.equal(written(r, 'tcgMset_clay').name, 'Clay');
  assert.match(r.holds, /Master set “Mew” 1, Master set “Clay” 2, Sets 0/);
});

test('one damaged list: the others come, and nothing of its Master set is written or cleared', () => {
  for (const bad of ['tcgMsetChk_clay', 'tcgMsetPrints_clay', 'tcgMset_clay']) {
    const r = readBackup(backup({ ...several, [bad]: '["EN_' }), () => true);
    assert.deepEqual([r.damaged.names.length, r.damaged.stays], [1, true], bad);
    assert.ok(![...r.writes.map(([k]) => k), ...r.clear].some(k => k.endsWith('_clay')), bad);
    assert.deepEqual(r.extra.msets, ['clay'], 'it is not taken for one the backup does not have');
    assert.deepEqual(written(r, config.CHKSTORE), ['EN_sv05-001']);
    assert.doesNotMatch(r.holds, /Clay/);
  }
});

test('the first Master set damaged: its Pokémon and languages stay with its ticks', () => {
  const file = { ...several, [config.FILTERSTORE]: '["DE"]', [config.CHKSTORE]: '["EN_' };
  const r = readBackup(backup(file), () => true);
  const touched = [...r.writes.map(([k]) => k), ...r.clear];
  for (const key of [config.CHKSTORE, config.CHKPRINTSTORE, config.POKESTORE, config.FILTERSTORE, 'tcgMset_main']) {
    assert.ok(!touched.includes(key), key);
  }
  assert.deepEqual(r.damaged.names, ['Master set “Mew”']);
  assert.equal(written(r, 'tcgMsetChk_clay').length, 2);
});

test('on a device without that collection, the part of it that can be read comes', () => {
  const r = readBackup(backup({ ...several, tcgMsetPrints_clay: '["EN_' }));
  assert.deepEqual(written(r, 'tcgMsetChk_clay'), ['EN_swsh7-5', 'EN_base1-1']);
  assert.ok(!r.writes.some(([k]) => k === 'tcgMsetPrints_clay'));
  assert.deepEqual(r.damaged, { names: ['part of Master set “Clay”'], stays: false });
  const lost = readBackup(backup({ ...several, tcgMset_clay: '{"name":"Cl' }));
  assert.equal(written(lost, 'tcgMset_clay').name, '', 'without a record its ticks would belong to nothing');
  assert.equal(written(lost, 'tcgMsetChk_clay').length, 2);
  const none = readBackup(backup({ ...several, tcgMsetChk_clay: '["EN_' }));
  assert.ok(!none.writes.some(([k]) => k.endsWith('_clay')));
  assert.deepEqual(none.damaged.names, ['Master set “Clay”']);
});

test('a strange record is made readable', () => {
  const r = readBackup(backup({ ...several, tcgMset_clay: '{"name":"<b>x</b>","parts":[["evil","x"],["word","Rocket"]],"pokes":7}' }));
  const set = written(r, 'tcgMset_clay');
  assert.ok(!set.name.includes('<'));
  assert.deepEqual([set.parts, set.pokes, set.langs], [[['word', 'Rocket']], [], ['EN']]);
});

const binders = {
  [config.TMSSTORE]: '["EN_sv05-001","EN_sv05-002"]',
  [config.TMSOWNEDSTORE]: '["EN_sv05-001"]',
  tcgBinder_trade: '{"name":"Trade","made":5}',
  tcgBinderPick_trade: '["EN_swsh7-005","EN_base1-1","EN_base1-2"]',
  tcgBinderPickPrints_trade: '["EN_swsh7-005#holo"]',
  tcgBinderChk_trade: '["EN_swsh7-005"]',
  tcgBinderPrints_trade: '["EN_swsh7-005#holo"]',
};

test('a backup brings every binder, with what you chose and what you have', () => {
  assert.equal(backupVersion(binders), 4);
  const r = readBackup(backup(binders));
  assert.deepEqual(r.extra, { msets: [], binders: ['trade'] });
  assert.deepEqual(written(r, 'tcgBinderPick_trade'), ['EN_swsh7-5', 'EN_base1-1', 'EN_base1-2']);
  assert.deepEqual(written(r, 'tcgBinderChk_trade'), ['EN_swsh7-5']);
  assert.deepEqual(written(r, 'tcgBinderPrints_trade'), ['EN_swsh7-5#holo']);
  assert.equal(written(r, 'tcgBinder_trade').name, 'Trade');
  assert.match(r.holds, /Binder “My binder” 1 of 2, Binder “Trade” 1 of 3$/);
});

test('a binder of which one list is damaged stays whole: what you chose and what you have', () => {
  for (const bad of ['tcgBinderPick_trade', 'tcgBinderChk_trade', 'tcgBinderPickPrints_trade', 'tcgBinderPrints_trade']) {
    const r = readBackup(backup({ ...binders, [bad]: '["EN_' }), () => true);
    assert.ok(![...r.writes.map(([k]) => k), ...r.clear].some(k => k.endsWith('_trade')), bad);
    assert.deepEqual(r.damaged.names, ['Binder “Trade”']);
    assert.deepEqual(written(r, config.TMSOWNEDSTORE), ['EN_sv05-001']);
  }
});

test('only a backup with owned marks needs the new version', () => {
  assert.equal(backupVersion({ [config.TMSSTORE]: chosen }), 1);
  assert.equal(backupVersion({ [config.TMSSTORE]: chosen, [config.TMSOWNEDSTORE]: '[]' }), 2);
});

test('the restore question names each collection, and what of the binder you have', () => {
  const lists = { [config.TMSSTORE]: ['a', 'b', 'c'], [config.TMSOWNEDSTORE]: ['a'], [config.CHKSTORE]: ['x'] };
  const text = describeLists(k => lists[k] || [], false);
  assert.match(text, /Master sets/);
  assert.match(text, /1 of 3/);
});
