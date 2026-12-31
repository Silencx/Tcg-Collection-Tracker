// =============================================================================
// ticks-model.js — tick lists: one shared by two open tabs, and taking a bulk change back.
// DOM-free.
// =============================================================================

import { clearPrintsOf, forgetPlaces, splitPrintId } from './ui/prints-model.js';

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

// ── UNDO OF A BULK CHANGE ─────────────────────────────────────────────────────
// What a change did, not a copy of the list from before it: a copy put back would wipe
// whatever another tab, or a later click, ticked in the meantime.

// My binder has two pairs of lists: what you chose, and in `owned` what you have
// (ui/binder-model.js). Both are copied, compared and taken back together.

/** The lists of one checklist as they are now, for ticksChanged. */
export const copyTicks = ({ cards, prints, owned }) => ({
  cards: new Set(cards),
  prints: new Set(prints),
  ...(owned && { owned: copyTicks(owned) }),
});

const setDiff = (before, now) => ({ added: [...now].filter(id => !before.has(id)), removed: [...before].filter(id => !now.has(id)) });

/**
 * What changed between a copyTicks and now, or null for nothing.
 * @returns {{cards:{added:string[],removed:string[]}, prints:{added:string[],removed:string[]}, owned?:object}|null}
 */
export function ticksChanged(before, { cards, prints, owned }) {
  const change = { cards: setDiff(before.cards, cards), prints: setDiff(before.prints, prints) };
  const n = [change.cards, change.prints].reduce((sum, d) => sum + d.added.length + d.removed.length, 0);
  const had = owned && ticksChanged(before.owned, owned);
  if (had) change.owned = had;
  return n || had ? change : null;
}

/**
 * Take a change back, in place. Without other changes since, both lists are exactly what
 * they were; ticks made since on other cards stay as they are. A print never outlives its
 * card (prints-model.js): not one ticked since on a card this unticks, and not one of a
 * card that was unticked since. Nor does an owned mark outlive the place in the binder this
 * takes out again, whenever it was made.
 */
export function revertTicks({ cards, prints, owned }, change) {
  for (const id of change.cards.added) cards.delete(id);
  for (const id of change.cards.removed) cards.add(id);
  for (const id of change.prints.added) prints.delete(id);
  for (const id of change.prints.removed) if (cards.has(splitPrintId(id).cardId)) prints.add(id);
  clearPrintsOf(prints, new Set(change.cards.added));
  if (!owned) return;
  forgetPlaces(owned, change.cards.added, change.prints.added);
  if (change.owned) revertTicks(owned, change.owned);
}

const count = (n, one) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

/** "Ticked 205 cards", or versions when the change touched no whole card. `words`: for a list you choose from. */
export function changeLabel({ cards, prints }, words = ['Ticked', 'Unticked']) {
  const [d, unit] = cards.added.length || cards.removed.length ? [cards, 'card'] : [prints, 'version'];
  const parts = [
    d.added.length && `${words[0]} ${count(d.added.length, unit)}`,
    d.removed.length && `${words[1]} ${count(d.removed.length, unit)}`,
  ];
  return parts.filter(Boolean).join(', ');
}
