// =============================================================================
// api/versions-model.js — card lists whose versions (`variants`) could not be asked. DOM-free.
//
// A card without `variants` is one of two things: TCGdex has none for it, which is an answer,
// or TCGdex did not answer. Only the second is a gap. A list names its gaps in `noVersions`,
// the Pokémon of those cards; [] is a list that has everything there is.
// =============================================================================

const nameOf = c => c.species || c.name || c.id;

/** The Pokémon of the cards whose ids are in `unread`, each once. */
export const namesOf = (cards, unread) => (unread?.size ? [...new Set(cards.filter(c => unread.has(c.id)).map(nameOf))] : []);

/**
 * The gaps of a saved list. One from before `noVersions` was saved is judged by its cards: a
 * Pokémon with no version on any card was most likely a failure. A wrong guess costs one
 * request, as the list is then saved with `noVersions`.
 * @param {{cards:object[], noVersions?:string[]}|null} list
 */
export function gapsOf(list) {
  if (!list) return [];
  if (Array.isArray(list.noVersions)) return list.noVersions;
  const asked = list.cards.filter(c => c && !c.cameo), // a cameo's versions are in our own file
    fine = new Set(asked.filter(c => c.variants).map(nameOf));
  return [...new Set(asked.map(nameOf))].filter(n => !fine.has(n));
}

/**
 * A new list with gaps gets the versions the older list of the same cards had. What is still
 * open after that stays in `noVersions`; a card the older, whole list had none for is no gap.
 */
export function keepVersions(list, old) {
  if (!list.noVersions.length || !old) return list;
  const before = new Map(old.cards.map(c => [c.id, c.variants])),
    whole = !gapsOf(old).length;
  const cards = list.cards.map(c => (!c.variants && before.get(c.id) ? { ...c, variants: before.get(c.id) } : c));
  const open = new Set(cards.filter(c => !c.variants && !(whole && before.has(c.id))).map(nameOf));
  return { ...list, cards, noVersions: list.noVersions.filter(n => open.has(n)) };
}

export const countVersions = cards => cards.filter(c => c.variants).length;

/**
 * As gapsOf, for a binder's list from before that was saved with it. There `null` is "none
 * came", and a card that never has versions has no `variants` at all (ui/tms.js).
 */
export const looksUnread = cards => cards.some(c => c?.variants === null) && !cards.some(c => c?.variants);
