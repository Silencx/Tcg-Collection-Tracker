import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBackup, EXPORT_TOOL, TICK_STORES } from '../js/ui/import-model.js';
import * as config from '../js/config.js';

const backup = keys => JSON.stringify({ tool: EXPORT_TOOL, keys });
const written = (result, key) => JSON.parse(result.writes.find(([k]) => k === key)[1]);

test('ticks of cards this device has never shown are kept', () => {
  const ids = ['EN_sv05-001', 'EN_base1-1', 'JP_cyber-judge_1', 'KR_sv05-001', 'EN_swsh7-5'];
  const r = readBackup(backup({ [config.CHKSTORE]: JSON.stringify(ids) }));
  assert.deepEqual(written(r, config.CHKSTORE), ids);
  assert.equal(r.cards, ids.length);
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
  assert.deepEqual(r.clear.sort(), TICK_STORES.filter(k => k !== config.CHKSTORE).sort());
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
