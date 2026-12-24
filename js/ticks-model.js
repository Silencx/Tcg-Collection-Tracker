// =============================================================================
// ticks-model.js — one tick list shared by two open tabs, DOM-free.
// =============================================================================

/**
 * The list to keep when storage may hold another tab's changes: what is stored, plus and
 * minus only what THIS tab changed since it last read or wrote the list.
 * @param {Iterable<string>} stored what storage holds now
 * @param {Set<string>} base        what this tab last read or wrote
 * @param {Set<string>} live        this tab's list
 * @returns {Set<string>}
 */
export function mergeTicks(stored, base, live) {
  const out = new Set(stored);
  for (const id of live) if (!base.has(id)) out.add(id);
  for (const id of base) if (!live.has(id)) out.delete(id);
  return out;
}
