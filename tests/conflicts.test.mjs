// Where an import's source disagrees with TCGdex (tools/lib/conflicts.mjs): the local
// tools/conflicts.json and the build log's set ids and numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withConflicts, formatConflicts, conflictLines, writeConflicts } from '../tools/lib/conflicts.mjs';
import { catalogueIndex, jumboPrintRows } from '../tools/lib/jumbo.mjs';
import { stampedPrintRows } from '../tools/lib/stamped.mjs';

const entry = (set, number, extra = {}) => ({ lang: 'en', set, number, what: 'name', ...extra });
const product = (number, name) => ({ productId: 1, name, extendedData: [{ name: 'Number', value: number }] });
const index = catalogueIndex([
  ['xy3', '74', 'Dragonite-EX', 'P'],
  ['smp', 'SM78', 'Champions Festival', 'T'],
]);

test("a tool replaces its own entries and keeps the others', in a fixed order", () => {
  const first = withConflicts([], 'jumbo-prints', [entry('xy10', '2'), entry('xy2', '10'), entry('xy2', '9'), entry('xy2', '9')]);
  assert.deepEqual(
    first.map(c => `${c.set} ${c.number}`),
    ['xy2 9', 'xy2 10', 'xy10 2'],
    'natural order, each once',
  );
  const both = withConflicts(first, 'stamped-prints', [entry('sm1', '1')]);
  assert.equal(both.length, 4);
  assert.deepEqual(
    withConflicts(both, 'jumbo-prints', []).map(c => c.tool),
    ['stamped-prints'],
  );
  assert.equal(formatConflicts([]), '{\n  "conflicts": []\n}\n');
  assert.deepEqual(JSON.parse(formatConflicts(both)).conflicts, both);
});

test('the file is written, added to, and started again when it cannot be read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'conflicts-'));
  const file = join(dir, 'conflicts.json');
  const read = () => JSON.parse(readFileSync(file, 'utf8')).conflicts.map(c => `${c.tool} ${c.set}`);
  try {
    writeConflicts(file, 'a', [entry('s1', '1')]);
    writeConflicts(file, 'b', [entry('s2', '1')]);
    assert.deepEqual(read(), ['a s1', 'b s2']);
    writeFileSync(file, 'not json');
    writeConflicts(file, 'b', [entry('s2', '1')]);
    assert.deepEqual(read(), ['b s2']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the log prints set ids and numbers, never the source's words", () => {
  const lines = conflictLines(
    [
      entry('xy2', '10', { theirs: 'Secret name' }),
      entry('xy2', '9'),
      entry('xy2', '9', { what: 'stamp' }),
      entry('S1', '1', { lang: 'ja' }),
    ],
    '[t]',
  );
  assert.deepEqual(lines, ['[t] 3 card(s) in 2 set(s) conflict with TCGdex (tools/conflicts.json):', '[t]   ja S1: 1', '[t]   xy2: 9, 10']);
  assert.deepEqual(conflictLines([], '[t]'), ['[t] no conflict with TCGdex']);
});

test('the Jumbo import reports a number one card has under another name', () => {
  const { left, conflicts } = jumboPrintRows([product('74/111', 'Salamence EX - 74/111'), product('999/111', 'Nobody')], index, {
    counts: { xy3: { official: 111 } },
    issue: 1,
  });
  assert.equal(left.length, 2);
  assert.deepEqual(conflicts, [{ lang: 'en', set: 'xy3', number: '74', what: 'name', ours: 'Dragonite-EX', theirs: 'Salamence EX' }]);
});

test('the stamped import reports other names and stamps TCGdex spells its own way', () => {
  const groups = [
    {
      name: 'SM Promos',
      products: [
        product('74/111', 'Salamence EX 74/111 (Prerelease)'),
        product('SM78', 'Champions Festival - SM78 (World Championships 2018)'),
      ],
    },
  ];
  const tcgdex = new Map([['smp-SM78', { flags: {}, prints: [{ type: 'holo', stamp: ['worlds-2019'] }] }]]);
  const { conflicts } = stampedPrintRows(groups, index, {
    counts: { xy3: { official: 111 } },
    promoSets: new Set(['smp']),
    tcgdex,
    issue: 1,
  });
  assert.deepEqual(conflicts, [
    { lang: 'en', set: 'xy3', number: '74', what: 'name', ours: 'Dragonite-EX', theirs: 'Salamence EX' },
    { lang: 'en', set: 'smp', number: 'SM78', what: 'stamp', ours: ['worlds-2019'], theirs: 'worlds-2018' },
  ]);
});
