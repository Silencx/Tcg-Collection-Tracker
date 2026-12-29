// =============================================================================
// ui/card-details.js — number, rarity, illustrator and the like, in the large card window
// (preview.js). They come with the card's prices in one answer (api/prices.js), so they cost
// no request of their own. Which lines there are: api/card-details-model.js.
// =============================================================================

import { detailRows, setIdOf } from '../api/card-details-model.js';
import { dexFinder } from '../api/match-model.js';
import { getPriceDetail } from '../api/prices.js';
import { getSetMeta } from '../api/providers/snapshot.js';
import { state } from '../state.js';
import { formatSetDate } from './dashboard-model.js';
import { el } from './dom.js';

let run = 0;
let chosen = false; // opened or closed by hand: then it stays so for this card
let watched = false;

/** Open while the window has room for them, else one line to open them with. */
function fitDetails() {
  if (chosen) return;
  const fold = document.getElementById('preview-more'),
    room = document.getElementById('preview-in');
  fold.open = true;
  fold.classList.add('fits');
  if (room.scrollHeight <= room.clientHeight + 1) return;
  fold.classList.remove('fits');
  fold.open = false;
}

/** Whatever changes the room: the window's size, the prices, the picture. */
function watchRoom() {
  if (watched) return;
  watched = true;
  const seen = new ResizeObserver(fitDetails);
  for (const id of ['preview-in', 'preview-content', 'preview-versions', 'preview-end']) seen.observe(document.getElementById(id));
  document.querySelector('#preview-more summary').addEventListener('click', () => (chosen = true));
}

/**
 * Show what is known at once, and the rest when it is there.
 * @param {object} m the card's display data
 * @param {{cardId:string, ownSet?:boolean}|null} target
 */
export async function showCardDetails(m, target) {
  const box = document.getElementById('preview-details'),
    mine = ++run;
  const known = { num: m.num, dex: dexFinder(state.speciesCatalog)(m.name.en), showDate: formatSetDate };
  const paint = detail => {
    box.replaceChildren(
      ...detailRows(detail, known).map(([label, value]) => {
        const row = el('div', 'detail');
        row.append(el('dt', '', label), el('dd', '', value));
        return row;
      }),
    );
    document.getElementById('preview-more').hidden = !box.childElementCount;
    fitDetails();
  };
  chosen = false;
  watchRoom();
  box.classList.toggle('loading', !!target);
  paint(null);
  if (!target) return;
  const setId = setIdOf(target.cardId);
  const [detail, sets] = await Promise.all([
    getPriceDetail(target.cardId, target).catch(() => null),
    setId ? getSetMeta([]).catch(() => null) : null,
  ]);
  if (mine !== run) return;
  known.released = sets?.dates[setId];
  box.classList.remove('loading');
  paint(detail);
}
