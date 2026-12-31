// =============================================================================
// ui/mset-progress.js — how far a Master set is, for a page that does not show its cards:
// the page with all sets, and Home. The numbers of its own page.
//
// From our own files, kept while the page is open. Only the count is made again on every
// call, since a tick can come from anywhere.
// =============================================================================

import { LANGUAGES } from '../config.js';
import { ASIAN_LANGS, getAsianCards } from '../api/asian-source.js';
import { listedImageBase } from '../api/card-image-model.js';
import { getJpCards } from '../api/jp-source.js';
import { getSetMeta } from '../api/providers/snapshot.js';
import { router } from '../api/router.js';
import { cardPlace, mirrorTileId, setGoals } from './mirror-model.js';
import { listKey } from './mset-model.js';
import { JP_LANG } from './tile.js';
import { percentComplete } from './dashboard-model.js';

const lists = new Map(); // what a set is made of and its languages → its cards, or a promise of them
const keyOf = set => listKey(set) + [...set.langs].sort().join();

async function load(set, ticked) {
  const badges = ASIAN_LANGS.map(l => l.badge).filter(b => set.langs.includes(b));
  const [{ cards, missing }, meta, jp, asian] = await Promise.all([
    router.getMasterCards(set, { variants: false }),
    getSetMeta([]),
    // A ticked sealed product stays listed, so its page has it too.
    set.langs.includes(JP_LANG.badge) && set.pokes.length ? getJpCards(set.pokes, { keep: ticked, variants: false }) : null,
    badges.length && set.pokes.length ? getAsianCards(set.pokes, badges) : null,
  ]);
  if (missing?.length || asian?.failed.length) throw new Error('a part of the cards could not be loaded');
  const own = [...(jp?.rows || []).filter(r => jp.sets.get(r.setKey)), ...(asian?.cards || [])].map(c => c.id);
  return { cards, own, names: meta.names, dates: meta.dates || {} };
}

/** Resolves when msetProgress can answer for this set, or cannot be made to. */
export async function loadProgress(set, ticked) {
  const key = keyOf(set);
  if (!lists.has(key)) lists.set(key, load(set, ticked));
  try {
    lists.set(key, await lists.get(key));
  } catch (e) {
    console.warn('[master sets] no total:', e.message);
    lists.delete(key); // asked again next time
  }
}

/**
 * @param {import('./mset-model.js').Mset} set
 * @param {Set<string>} ticked its ticks
 * @returns {{owned:number, total:number, pct:number}|null} null while its cards are not loaded
 */
export function msetProgress(set, ticked) {
  const list = lists.get(keyOf(set));
  if (!list?.cards) return null;
  let owned = 0,
    total = list.own.length;
  for (const id of list.own) if (ticked.has(id)) owned++;
  for (const goal of setGoals(list.cards, new Set(set.langs), ticked, list.names).values()) {
    owned += goal.owned;
    total += goal.total;
  }
  return { owned, total, pct: percentComplete(owned, total) };
}

/** Per expansion, {owned, total}; empty while its cards are not loaded, or with a language whose sets are its own. */
export function msetGoals(set, ticked) {
  const list = lists.get(keyOf(set));
  return list?.cards && !list.own.length ? setGoals(list.cards, new Set(set.langs), ticked, list.names) : new Map();
}

const EN = LANGUAGES.find(l => l.badge === 'EN');

/** Its English cards with a scan, newest set first: [{name, num, image, owned}]. */
export function msetCards(set, ticked) {
  const list = lists.get(keyOf(set));
  if (!list?.cards) return [];
  const date = at => list.dates[at.setId] || '';
  return list.cards
    .map(c => ({ c, at: cardPlace(c) }))
    .filter(({ at }) => at)
    .sort((a, b) => (date(a.at) < date(b.at) ? 1 : date(a.at) > date(b.at) ? -1 : 0))
    .map(({ c, at }) => ({
      name: c.name,
      num: at.localId,
      image: listedImageBase(c.image),
      owned: ticked.has(mirrorTileId(EN, `${at.setId}-${at.localId}`)),
    }));
}
