// =============================================================================
// tools/lib/conflicts.mjs — where an import's source disagrees with TCGdex. Each import
// tool writes its own conflicts to tools/conflicts.json (local, gitignored: an entry may
// quote the source's words), replacing what it wrote last time, and prints set ids and
// numbers only to the build log, like the TCGplayer check. A conflict is for a person to
// look at: nothing reads the file back into the data.
//
// An entry is { tool, lang, set, number, what, ours?, theirs? }: `what` is what differs
// ('name', 'stamp', …), `ours` what TCGdex says and `theirs` what the source says.
// =============================================================================

import { readFileSync, writeFileSync } from 'node:fs';
import { naturalCompare } from '../../js/api/catalog-model.js';

const KEYS = ['tool', 'lang', 'set', 'number', 'what', 'ours', 'theirs'];
const MAX_SETS = 25,
  MAX_NUMBERS = 40;

const text = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** `existing` with `tool`'s entries replaced by `found`, each once, in a fixed order. */
export function withConflicts(existing, tool, found) {
  const byLine = new Map();
  for (const c of [...(existing || []).filter(c => c?.tool !== tool), ...(found || []).map(c => ({ ...c, tool }))]) {
    const o = {};
    for (const k of KEYS) if (c[k] !== undefined) o[k] = c[k];
    byLine.set(JSON.stringify(o), o);
  }
  return [...byLine]
    .sort(
      ([x, a], [y, b]) =>
        text(a.tool, b.tool) || text(a.lang, b.lang) || naturalCompare(a.set, b.set) || naturalCompare(a.number, b.number) || text(x, y),
    )
    .map(([, o]) => o);
}

/** The file's text, one entry per line. */
export function formatConflicts(list) {
  const lines = (list || []).map(c => JSON.stringify(c));
  return `{\n  "conflicts": [${lines.length ? `\n    ${lines.join(',\n    ')}\n  ` : ''}]\n}\n`;
}

/** The build log's lines: set ids and numbers, never the source's words. */
export function conflictLines(found, prefix) {
  const bySet = new Map();
  for (const c of found || []) {
    const id = c.lang === 'en' ? c.set : `${c.lang} ${c.set}`;
    if (!bySet.has(id)) bySet.set(id, new Set());
    bySet.get(id).add(c.number);
  }
  if (!bySet.size) return [`${prefix} no conflict with TCGdex`];
  const sets = [...bySet].sort(([a], [b]) => naturalCompare(a, b));
  const total = sets.reduce((n, [, numbers]) => n + numbers.size, 0);
  const out = [`${prefix} ${total} card(s) in ${sets.length} set(s) conflict with TCGdex (tools/conflicts.json):`];
  for (const [id, numbers] of sets.slice(0, MAX_SETS)) {
    const list = [...numbers].sort(naturalCompare);
    const more = list.length > MAX_NUMBERS ? ` … (+${list.length - MAX_NUMBERS})` : '';
    out.push(`${prefix}   ${id}: ${list.slice(0, MAX_NUMBERS).join(', ')}${more}`);
  }
  if (sets.length > MAX_SETS) out.push(`${prefix}   … and ${sets.length - MAX_SETS} more set(s)`);
  return out;
}

/** Put `tool`'s conflicts in the file at `path`. An unreadable file is started again. */
export function writeConflicts(path, tool, found) {
  let existing = [];
  try {
    const list = JSON.parse(readFileSync(path, 'utf8')).conflicts;
    if (Array.isArray(list)) existing = list;
  } catch {
    /* no file yet */
  }
  writeFileSync(path, formatConflicts(withConflicts(existing, tool, found)));
}
