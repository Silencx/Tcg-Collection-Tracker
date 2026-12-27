// =============================================================================
// ui/shelf.js — the tiles of a page with all your Master sets, or all your binders: pictures,
// a name, how far it is, and a menu to rename or delete it.
// =============================================================================

import { percentComplete } from './dashboard-model.js';
import { el } from './dom.js';

export const FAN = 3; // pictures on a tile

export function button(cls, text, run) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', run);
  return b;
}

/** Only cards with a picture, or three empty ones while there is none. */
function fan(srcs) {
  const box = el('span', 'mset-fan');
  box.setAttribute('aria-hidden', 'true');
  const shown = srcs.filter(Boolean).slice(0, FAN);
  for (const src of shown.length ? shown : Array(FAN).fill(null)) {
    const place = el('span', 'mset-fan-card');
    if (src) {
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = src;
      img.onerror = () => (box.children.length > 1 ? place : img).remove();
      place.append(img);
    }
    box.append(place);
  }
  return box;
}

function menu(name, { rename, remove }) {
  const box = el('details', 'mset-menu'),
    sum = el('summary', '', '⋯');
  sum.setAttribute('aria-label', `Rename or delete ${name}`);
  const items = el('div', 'mset-menu-items');
  items.append(button('menu-item', 'Rename', rename), button('menu-item btn-danger', 'Delete…', remove));
  box.append(sum, items);
  box.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !box.open) return;
    e.stopPropagation();
    box.open = false;
    sum.focus();
  });
  return box;
}

/**
 * One tile. `fill` says what is on it, and may be called again when more is known.
 * @param {string} name
 * @param {{open:()=>void, rename:()=>void, remove:()=>void}} acts
 */
export function mkShelfTile(name, acts) {
  const box = el('div', 'mset-tile'),
    face = button('mset-open', null, acts.open);
  box.append(face, menu(name, acts));
  /** @param {{srcs:(string|null)[], of?:string, count:string, owned?:number, total?:number}} is */
  const fill = ({ srcs, of, count, owned, total }) => {
    const text = el('span', 'mset-text');
    text.append(el('span', 'mset-name', name));
    if (of) text.append(el('span', 'mset-of', of));
    if (total) {
      const track = el('span', 'dash-exp-track'),
        done = el('span', 'dash-exp-fill');
      done.style.width = `${percentComplete(owned, total)}%`;
      track.append(done);
      text.append(track);
    }
    text.append(el('span', 'mset-count', count));
    face.replaceChildren(fan(srcs), text);
  };
  return { box, fill };
}

/** What stands above the first "+ New" button. */
export function shelfIntro(title, ...lines) {
  const intro = el('section', 'dash-panel mset-intro');
  intro.append(el('h2', 'dash-panel-title', title), ...lines.map(t => el('p', '', t)));
  return intro;
}

document.addEventListener('click', e => {
  for (const m of document.querySelectorAll('.mset-menu[open]')) if (!m.contains(e.target)) m.open = false;
});
