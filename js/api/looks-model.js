// =============================================================================
// api/looks-model.js — which cards have the same picture (data/looks.json), and the order of a
// master set's view by picture. No DOM, no fetch, no state.
//
// The file has English and Japanese cards (tools/build-looks.mjs). The other languages' cards
// follow from them: a German card has its English one's picture, and a Korean or Thai set with
// a Japanese set's code has that set's.
// =============================================================================

import { jpCardId, jpNumKey } from './jp-model.js';

/**
 * data/looks.json → card id ('sv05-163', 'JP_wild-force_12') → its picture's name. A card
 * whose picture is on no other card is not in it.
 * @returns {Map<string, string>|null} null when it is not a built file
 */
export function readLooks(json) {
  if (!json?.builtAt || !json.looks) return null;
  const out = new Map();
  for (const [set, cards] of Object.entries(json.looks))
    for (const card of String(cards).split(' ')) {
      const at = card.lastIndexOf(':');
      if (at > 0) out.set(`${set}${set.startsWith('JP_') ? '_' : '-'}${card.slice(0, at)}`, card.slice(at + 1));
    }
  return out;
}

/**
 * Which picture a tile's card has: cards with the same answer look the same. A card that is
 * in no list has a picture of its own, which its other languages share.
 * @param {string} cardId as in the checklists: 'EN_sv05-163', 'JP_wild-force_12', 'TH_S5I-006'
 * @param {{looks:Map<string, string>, codes:object}|null} files `codes`: an Asian set's id →
 *   the key of the Japanese set it is the same as
 */
export function lookOf(cardId, files) {
  let id = cardId;
  if (!id.startsWith('JP_')) {
    id = id.slice(id.indexOf('_') + 1);
    const at = id.lastIndexOf('-'),
      jpSet = files?.codes[id.slice(0, at)];
    if (jpSet && !files.looks.has(id)) id = jpCardId(jpSet, jpNumKey(id.slice(at + 1)));
  }
  const look = files?.looks.get(id);
  return look === undefined ? id : `#${look}`;
}

/**
 * Sorted cards with the same pictures together: each picture stands where its first card stood.
 * @template {{look:string}} T
 * @param {T[]} cards in their order
 * @returns {T[]}
 */
export function samePictures(cards) {
  const groups = new Map();
  for (const c of cards) {
    const group = groups.get(c.look);
    if (group) group.push(c);
    else groups.set(c.look, [c]);
  }
  return [...groups.values()].flat();
}

/**
 * Cards in the order of the view by picture: the same picture together, oldest card first, and
 * the pictures by when each first came out. Cards without a picture come after all others.
 * @template {{look:string, date:number, bare?:boolean}} T `date` in ms, NaN when it is not
 *   known: last. `bare`: there is no picture to show
 * @param {T[]} cards in the page's order, which decides between equal dates
 * @returns {T[]}
 */
export function byPicture(cards, newestFirst) {
  const groups = new Map();
  for (const c of cards.filter(x => !x.bare)) (groups.get(c.look) || groups.set(c.look, []).get(c.look)).push(c);
  const byDate = (a, b, turn = 1) => (Number.isNaN(a) || Number.isNaN(b) ? Number.isNaN(a) - Number.isNaN(b) : (a - b) * turn);
  const lists = [...groups.values()].map(g => g.sort((a, b) => byDate(a.date, b.date)));
  const turn = newestFirst ? -1 : 1;
  const bare = cards.filter(c => c.bare).sort((a, b) => byDate(a.date, b.date, turn));
  return [...lists.sort((a, b) => byDate(a[0].date, b[0].date, turn)).flat(), ...bare];
}
