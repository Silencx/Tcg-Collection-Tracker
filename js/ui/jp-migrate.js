// =============================================================================
// jp-migrate.js — move saved Japanese ticks to the stable id format (api/jp-model.js).
//
// Runs at boot, before the first render, and only does anything while an old-format id
// is still stored. It covers every place a JP id lives: the Master Set checklist, the
// binder's chosen and owned lists, and the persisted TMS card cache (whose entry ids feed the per-
// Pokémon tile counts).
//
// Old Master Set ids carried a render-order index, so they are resolved by replaying the
// old order from the committed Bulbapedia snapshot — and only trusted when the replayed
// row is the same Pokémon and set. An id that cannot be resolved with certainty is KEPT
// as it is: a tick is never dropped, it just stays unrendered until it can be placed.
// Not flagged as done-once for that reason: the next boot tries again (e.g. after the
// catalogue appears), and with nothing old left the check is a single pass over the ids.
// Ticks saved under a float card number ('JP_intro-pack-squirtle_32.0', jp-model.plainJpId)
// move to the whole number the same way, and ticks saved under a key with spaces
// ('…_recommended rules no. 2', jp-model.jpNumKey) to its slug.
//
// refreshJpCacheOnBoot then repairs cached cards whose id moved but whose image key and
// number did not. The popup, printing and the checklist all read that cache.
// =============================================================================

import { state, msetTicks, saveTms, saveTmsOwned, saveTmsCache } from '../state.js';
import { MAIN, readStored } from '../msets.js';
import { snapshot } from '../api/providers/snapshot.js';
import { getJpCards } from '../api/jp-source.js';
import { currentJpCard, isOldJpId, parseOldMasterId, replayOldMasterOrder, migrateJpId } from '../api/jp-model.js';

// Only the first Master set can have old ids: there was no other when they were written.
const firstSet = () => msetTicks(MAIN);

function oldIds() {
  const out = new Set();
  for (const id of firstSet().cards) if (isOldJpId(id)) out.add(id);
  for (const id of state.tmsIncluded) if (isOldJpId(id)) out.add(id);
  for (const id of state.tmsOwned) if (isOldJpId(id)) out.add(id);
  for (const [, cards] of state.tmsPokeCache) for (const c of cards) if (c && isOldJpId(c.id)) out.add(c.id);
  return out;
}

/** @returns {Promise<{moved:number, kept:number}>} */
export async function migrateJpIdsOnBoot() {
  const old = oldIds();
  if (!old.size) return { moved: 0, kept: 0 };

  const snap = await snapshot.getJpRawPartial(readStored(MAIN).pokes).catch(() => null);
  const replay = replayOldMasterOrder(snap?.data);
  // Card numbers known per (Pokémon, set name), for ids the replay cannot place:
  // the snapshot's rows plus the catalogue's (never the live network at boot).
  const names = [
    ...new Set(
      [...old]
        .map(parseOldMasterId)
        .filter(Boolean)
        .map(p => p.pokemonName),
    ),
  ];
  const jp = names.length ? await getJpCards(names, { live: false }).catch(() => null) : null;
  const byPair = new Map();
  const add = (p, s, n) => {
    const k = `${p}\u0000${s}`;
    (byPair.get(k) || byPair.set(k, []).get(k)).push(n);
  };
  for (const r of snap?.data || []) add(r.pokemonName, r.jpset, r.jpnum);
  for (const r of jp?.rows || []) add(r.pokemonName, jp.sets.get(r.setKey)?.name, r.number);
  const ctx = { replay, candidates: (p, s) => byPair.get(`${p}\u0000${s}`) || [] };

  const map = new Map();
  for (const id of old) {
    const n = migrateJpId(id, ctx);
    if (n) map.set(id, n);
  }
  if (!map.size) return { moved: 0, kept: old.size };

  const remap = set => {
    let changed = false;
    const out = new Set();
    for (const id of set) {
      const n = map.get(id);
      out.add(n || id);
      if (n) changed = true;
    }
    return changed ? out : null;
  };
  const { cards, saveCards } = firstSet();
  const chk = remap(cards);
  if (chk) {
    cards.clear();
    chk.forEach(id => cards.add(id));
    saveCards();
  }
  const inc = remap(state.tmsIncluded);
  if (inc) {
    state.tmsIncluded = inc;
    saveTms();
  }
  const owned = remap(state.tmsOwned);
  if (owned) {
    state.tmsOwned = owned;
    saveTmsOwned();
  }

  let cacheChanged = false;
  for (const [, cards] of state.tmsPokeCache) {
    for (const c of cards) {
      const n = c && map.get(c.id);
      if (n) {
        c.id = n;
        cacheChanged = true;
      }
    }
  }
  if (cacheChanged) {
    state._tmsCardPokemon.clear();
    for (const [poke, cards] of state.tmsPokeCache) for (const c of cards) state._tmsCardPokemon.set(c.id, poke);
    saveTmsCache();
  }
  console.info(`[jp-migrate] ${map.size} Japanese id(s) moved to the stable format, ${old.size - map.size} kept as they were.`);
  return { moved: map.size, kept: old.size - map.size };
}

/**
 * Repair the cached TMS cards that no longer match their id (jp-model.currentJpCard).
 * Run after migrateJpIdsOnBoot, and whether or not that moved anything: from #27 until
 * this, the ids moved without the rest of the card. No request; once repaired it is a
 * single pass over the cache.
 * @returns {number} cards repaired
 */
export function refreshJpCacheOnBoot() {
  let fixed = 0;
  for (const [, cards] of state.tmsPokeCache) {
    cards.forEach((c, i) => {
      const now = currentJpCard(c);
      if (now) {
        cards[i] = now;
        fixed++;
      }
    });
  }
  if (fixed) {
    saveTmsCache();
    console.info(`[jp-migrate] ${fixed} cached Japanese card(s) repaired.`);
  }
  return fixed;
}
