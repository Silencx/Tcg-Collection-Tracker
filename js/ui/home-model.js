// =============================================================================
// ui/home-model.js — what Home continues with, and how old the backup is. DOM-free.
// =============================================================================

/** @typedef {{mode:'set', set:string, lang:string}|{mode:'master'|'tms', set?:string}} Place one set
 *   in one language, a Master set or a binder ('tms'). Of those `set` is the id; without one it is the first */

const KEEP_PLACES = 10;
const samePlace = (a, b) => a.mode === b.mode && a.set === b.set && a.lang === b.lang;
const isPlace = p => p?.mode === 'master' || p?.mode === 'tms' || (p?.mode === 'set' && !!p.set && !!p.lang);

/** The stored places, without what cannot be read. */
export const readPlaces = stored => (Array.isArray(stored) ? stored.filter(isPlace).slice(0, KEEP_PLACES) : []);

/** `places` after a tick or untick in `place`: that one first, each place once. */
export const tickedIn = (places, place) => [place, ...places.filter(p => !samePlace(p, place))].slice(0, KEEP_PLACES);

/** `places` with `place` as the last resort. */
export const lastResort = (places, place) => (places.some(p => samePlace(p, place)) ? places : [...places, place]);

/**
 * The place Home continues with: where a card was ticked or unticked last. A place without
 * any ticks now (all unticked, cleared or undone) gives way to the one before it.
 *
 * With none left, as after an update from a version that did not keep them: the set that
 * was open, else the most likely place.
 *
 * @param {Place[]} places state.lastPlaces, newest first
 * @param {object} have
 * @param {string|null} have.target the set chosen last (state.ssTarget)
 * @param {Array<{id:string, lang:string}>} have.sets setmode-model.startedSets
 * @param {Map<string, number>} have.masters Master set id → its ticks
 * @param {Map<string, number>} have.binders binder id → the cards chosen for it
 * @returns {Place}
 */
export function continuePlace(places, { target = null, sets = [], masters = new Map(), binders = new Map() }) {
  const hasTicks = p => {
    if (p.mode === 'set') return sets.some(s => s.id === p.set && s.lang === p.lang);
    return (p.mode === 'tms' ? binders : masters).get(p.set || 'main') > 0;
  };
  const last = places.find(hasTicks);
  if (last) return last;
  const row = sets.find(s => s.id === target) || sets[0];
  if (row) return { mode: 'set', set: row.id, lang: row.lang };
  for (const [mode, lists] of [
    ['master', masters],
    ['tms', binders],
  ]) {
    const [id] = [...lists].find(([, cards]) => cards > 0) || [];
    if (id) return id === 'main' ? { mode } : { mode, set: id };
  }
  return { mode: 'master' };
}

const DAY = 24 * 60 * 60 * 1000;

/** When the last backup was, for people. `iso` null: never. */
export function backupLine(iso, now = Date.now()) {
  const at = Date.parse(iso ?? '');
  if (Number.isNaN(at)) return 'You have not made a backup yet.';
  const days = Math.floor((now - at) / DAY);
  if (days < 1) return 'Last backup: today.';
  return days === 1 ? 'Last backup: yesterday.' : `Last backup: ${days} days ago.`;
}
