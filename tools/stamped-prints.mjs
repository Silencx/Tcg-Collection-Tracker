#!/usr/bin/env node
// =============================================================================
// tools/stamped-prints.mjs — add the stamped prints TCGdex lacks to data/print-overrides.json.
//
// TCGplayer files many stamped prints (prerelease, staff, W, event and set-logo stamps)
// under the original card's number, mostly in its promo groups, and more under a promo's
// own number ("Hawlucha - 007 (Prerelease)"). Its product lines that are no set (Prize
// Pack, World Championship Decks, league cards …) are reprints too: a stamp, a foil, or a
// theme deck card without its holo foil (tools/lib/product-lines.mjs). Each is traced back to that card and its
// notes become TCGdex's stamp words (tools/lib/stamped.mjs); a print TCGdex does not
// list gets a row. All rows belong to one GitHub issue, the import's: a
// rerun replaces them, so rerunning after TCGdex adds a print drops its row (the app
// already skips it). The Jumbo rows are tools/jumbo-prints.mjs's, under their own issue.
//
// Reads the TCGplayer answers tools/tcgcsv-probe.mjs cached (newest build in
// tools/.cache/tcgcsv/; run the probe first). Requests: TCGdex GraphQL for every English
// card's prints (7), and TCGCSV for the printings of the groups that get rows, once per
// group and build (about 25, cached next to the products, as TCGCSV's guidelines ask).
// What does not trace goes to tools/stamped-prints-report.md (gitignored: it quotes
// TCGplayer's product names).
// Run: node tools/stamped-prints.mjs --issue N [--dry-run]
// =============================================================================

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatPrintOverrides, readPrintOverrides, withImport } from './lib/print-overrides.mjs';
import { conflictLines, writeConflicts } from './lib/conflicts.mjs';
import { printKind } from '../js/api/print-overrides-model.js';
import { readOverrides } from '../js/api/overrides-model.js';
import { catalogueIndex, overrideRows } from './lib/jumbo.mjs';
import { cachedTcgplayer, printingsOf, tcgdexEnglishPrints } from './lib/print-sources.mjs';
import { loose } from './lib/tcgcsv.mjs';
import { priceGuide, promoSetsOf, stampedPrintRows } from './lib/stamped.mjs';
import { productLine, stampWords } from './lib/product-lines.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = resolve(ROOT, 'data');
const FILE = resolve(DATA, 'print-overrides.json');
const REPORT = resolve(ROOT, 'tools/stamped-prints-report.md');
const CONFLICTS = resolve(ROOT, 'tools/conflicts.json');
const readJSON = p => JSON.parse(readFileSync(p, 'utf8'));

async function main() {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--issue');
  const issue = at >= 0 ? Number(argv[at + 1]) : NaN;
  if (!Number.isInteger(issue) || issue < 1) throw new Error('--issue N: the GitHub issue the import belongs to');
  const dryRun = argv.includes('--dry-run');

  const before = existsSync(FILE) ? readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n') : '';
  const json = before ? JSON.parse(before) : { prints: [] };
  const existing = readPrintOverrides(json);
  if (existing.length !== (json.prints || []).length) throw new Error('data/print-overrides.json has rows the app skips: fix them first');
  if (existing.some(r => r.issue === issue && r.size === 'jumbo' && !r.stamp))
    throw new Error(`issue #${issue} holds the Jumbo import: give the stamped prints their own issue`);
  const sets = readJSON(resolve(DATA, 'sets.json'));
  const catRows = [];
  for (const f of readdirSync(resolve(DATA, 'cat/en')).filter(f => /^cards-[a-z0]\.json$/.test(f))) {
    catRows.push(...(readJSON(resolve(DATA, 'cat/en', f)).rows || []));
  }
  const index = catalogueIndex([...catRows, ...overrideRows(readOverrides(readJSON(resolve(DATA, 'overrides.json'))))], {
    setSeries: sets.setSeries || {},
  });
  const opts = {
    counts: sets.counts || {},
    setNames: new Set(Object.values(sets.names?.en || {}).map(loose)),
    promoSets: promoSetsOf(sets.names?.en),
    issue,
  };

  const tp = cachedTcgplayer(ROOT);
  const td = await tcgdexEnglishPrints();
  const tdPrints = new Map(td.cards.map(c => [c.id, { flags: c.variants || {}, prints: c.variants_detailed || [] }]));
  opts.words = stampWords(td.cards);
  // A print keeps the finish it was first published with: a saved tick names it.
  opts.was = new Map(existing.filter(r => r.issue === issue).map(r => [`${r.card}|${printKind(r)}`, r.type]));
  // Printings only for the groups that get rows, and for theme decks, where they decide.
  const first = stampedPrintRows(tp.groups, index, { ...opts, tcgdex: tdPrints });
  const need = new Set(first.rows.map(r => r.source));
  const pr = await printingsOf(
    tp.dir,
    tp.groups.filter(g => need.has(priceGuide(g.name)) || productLine(g.name)?.deck),
  );
  const { rows, covered, left, conflicts, lines } = stampedPrintRows(tp.groups, index, {
    ...opts,
    tcgdex: tdPrints,
    printings: pr.printings,
  });

  const next = formatPrintOverrides(withImport(existing, rows, issue));
  const changed = next !== before;
  if (changed && !dryRun) writeFileSync(FILE, next);

  const outside = left.filter(l => !productLine(l.group));
  const reason = l => l.reason.replace(/^"[^"]*"/, '"…"').replace(/ (of|for) \S+-\S+/, '');
  const reasons = {};
  for (const l of left) reasons[reason(l)] = (reasons[reason(l)] || 0) + 1;
  const stamps = {};
  for (const r of rows) {
    const k = [r.foil, r.size, ...(r.stamp || [])].filter(Boolean).join('+') || 'no holo foil';
    stamps[k] = (stamps[k] || 0) + 1;
  }
  writeFileSync(
    REPORT,
    [
      '# Stamped prints',
      '',
      `TCGCSV build ${tp.build}. Stamped prints filed under a card of ours (its original number or a promo's own): ${covered.length} TCGdex lists, ${rows.length} it does not (rows for #${issue}: ${Object.entries(
        stamps,
      )
        .map(([k, v]) => `${k} ${v}`)
        .join(', ')}), ${outside.length} left out, and ${left.length - outside.length} more in the product lines below.`,
      '',
      '## Product lines',
      '',
      '| Line | Products TCGdex lists | Added | Left out | What is left |',
      '|---|---:|---:|---:|---|',
      ...[...lines]
        .sort()
        .map(([name, l]) => `| ${name} | ${l.listed} | ${l.added} | ${l.left} | ${l.left ? productLine(name).why : ''} |`),
      '',
      ...Object.entries(reasons).map(([k, v]) => `- ${k}: ${v}`),
      '',
      '## Rows',
      '',
      '| Card | Type | Stamps | Group |',
      '|---|---|---|---|',
      ...rows.map(
        r =>
          `| ${r.card} | ${r.type} | ${[r.foil, r.size, ...(r.stamp || [])].filter(Boolean).join(', ')} | ${r.source.slice(r.source.lastIndexOf('/') + 1)} |`,
      ),
      '',
      '## Left out',
      '',
      '| Group | Number | TCGplayer name | Why |',
      '|---|---|---|---|',
      ...left.map(l => `| ${l.group} | ${l.number} | ${l.name.replace(/\|/g, '/')} | ${l.reason.replace(/\|/g, '/')} |`),
      '',
    ].join('\n'),
  );

  console.log(
    `[stamped] ${covered.length} stamped print(s) TCGdex lists, ${rows.length} row(s) for #${issue}, ${left.length} left out (tools/stamped-prints-report.md)`,
  );
  console.log(
    `[stamped] requests: TCGCSV ${pr.requests}, TCGdex ${td.requests}; data/print-overrides.json ${changed ? (dryRun ? 'would change (dry run)' : 'written') : 'unchanged'}`,
  );
  writeConflicts(CONFLICTS, 'stamped-prints', conflicts);
  for (const line of conflictLines(conflicts, '[stamped]')) console.log(line);
}

main().catch(err => {
  console.error(`[stamped] ${err.message}`);
  process.exit(1);
});
