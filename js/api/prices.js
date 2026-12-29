// =============================================================================
// prices.js — fetches prices from TCGdex: one card's when someone looks at the card, a
// set's when someone asks for its total.
//
// Nothing is stored in data/ or localStorage: prices change daily, and both markets come
// in the one card detail, so switching currency costs no request. The answer is kept in
// memory for an hour (TCGdex asks apps to cache rather than ask again).
// The rules are in prices-model.js.
// =============================================================================

import { priceRefs, uniqueSetCodes } from './prices-model.js';
import { jpSetList } from './jp-source.js';

const API = 'https://api.tcgdex.net/v2';
export const KEEP_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 8000;

const kept = new Map(); // 'en/sv05-163' → {at, promise of the detail or null}

function fetchDetail(lang, id) {
  const path = `${lang}/cards/${encodeURIComponent(id)}`;
  const hit = kept.get(path);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.promise;
  const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined;
  const promise = fetch(`${API}/${path}`, { signal }).then(r => {
    if (r.status === 404) return null; // no such card there: remembered too
    if (!r.ok) throw new Error(`HTTP ${r.status} — ${path}`);
    return r.json();
  });
  kept.set(path, { at: Date.now(), promise });
  promise.catch(() => kept.delete(path)); // a failure is asked again next time
  return promise;
}

let jpCodes = null;
const loadJpCodes = () => (jpCodes ??= jpSetList().then(uniqueSetCodes));

/**
 * TCGdex's detail for a checklist card (prices-model.cardPrices reads it), or null when
 * TCGdex has no such card. Rejects when TCGdex cannot be reached.
 * @param {string} cardId
 * @param {{ownSet?:boolean}} [opts] see priceRefs
 */
export async function getPriceDetail(cardId, { ownSet = false } = {}) {
  const codes = String(cardId).startsWith('JP_') ? await loadJpCodes() : null;
  for (const [lang, id] of priceRefs(cardId, { ownSet, jpCodes: codes })) {
    const d = await fetchDetail(lang, id);
    if (d) return d;
  }
  return null;
}

// A list's total asks for every card, so it goes gently, and gives up when TCGdex does not
// answer rather than sending the rest.
const AT_ONCE = 6;
const MAX_FAILED = 10;

/**
 * The details of a whole set. A card TCGdex does not have is null; one that could not be
 * loaded is left out and counted. Rejects when TCGdex keeps failing or `signal` aborts.
 * @param {string[]} cardIds
 * @param {{ownSet?:boolean, onProgress?:(done:number)=>void, signal?:AbortSignal,
 *   get?:typeof getPriceDetail}} [opts]
 * @returns {Promise<{details:Map<string, object|null>, failed:number}>}
 */
export async function getSetPriceDetails(cardIds, { ownSet = false, onProgress, signal, get = getPriceDetail } = {}) {
  const details = new Map();
  let next = 0,
    done = 0,
    failed = 0;
  const worker = async () => {
    while (next < cardIds.length && failed < MAX_FAILED && !signal?.aborted) {
      const id = cardIds[next++];
      try {
        details.set(id, await get(id, { ownSet }));
      } catch {
        failed++;
      }
      onProgress?.(++done);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  if (signal?.aborted) throw new Error('stopped');
  if (failed >= MAX_FAILED || (failed && !details.size)) throw new Error(`TCGdex failed for ${failed} cards`);
  return { details, failed };
}
