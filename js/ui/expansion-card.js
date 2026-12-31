// =============================================================================
// ui/expansion-card.js — a set as a card: Home's sets and the list of sets show the same.
// =============================================================================

import { el } from './dom.js';
import { formatSetDate, plural } from './dashboard-model.js';

/**
 * One expansion card: art, name, date, progress, "N of M".
 *
 * Always a <button>: on Home it opens the set, in the list of sets it chooses one.
 * `plus` names the gallery that counts along. `onPick` receives the row's set id.
 */
export function expansionCard(r, { onPick, inert = false } = {}) {
  const card = el('button', 'dash-exp' + (inert ? ' inert' : ''));
  card.type = 'button';
  if (inert) card.disabled = true;
  else if (onPick) card.addEventListener('click', () => onPick(r.id));

  // Logo first — it is the wordmark art, which is what makes a set recognisable at a
  // glance. The symbol is the mono glyph and works as a fallback; some sets have neither,
  // so the art box has to look deliberate when empty.
  const art = el('div', 'dash-exp-art');
  const artSrc = r.logo || r.symbol;
  if (artSrc) {
    const img = el('img', r.logo ? 'dash-exp-logo' : 'dash-exp-sym');
    img.src = artSrc;
    img.alt = '';
    img.loading = 'lazy';
    // Text fallback rather than an empty box, and it has to be installed on ERROR too:
    // a url that 404s leaves exactly the same hole as no url at all.
    img.onerror = () => {
      img.remove();
      art.appendChild(el('span', 'dash-exp-artid', r.id));
    };
    art.appendChild(img);
  } else {
    art.appendChild(el('span', 'dash-exp-artid', r.id));
  }
  card.appendChild(art);

  const body = el('div', 'dash-exp-body');
  const name = el('div', 'dash-exp-name', r.name);
  if (r.plus) name.append(' ', el('span', 'dash-exp-plus', `+ ${r.plus}`));
  body.append(name, el('div', 'dash-exp-date', formatSetDate(r.date) || r.id));
  const track = el('div', 'dash-exp-track');
  const fill = el('div', 'dash-exp-fill');
  fill.style.width = `${r.pct ?? 0}%`;
  track.appendChild(fill);
  // No count in sets.json ⇒ no bar at all, rather than an empty one that reads as 0%.
  if (r.pct === null) track.classList.add('unknown');
  body.appendChild(track);

  const foot = el('div', 'dash-exp-foot');
  foot.appendChild(el('span', 'dash-exp-count', r.total ? `${r.owned} of ${plural(r.total, 'card')}` : plural(r.owned, 'card')));
  if (r.more) foot.appendChild(el('span', 'dash-exp-more', r.more.text));
  // The symbol goes here rather than in the art box when the logo already occupies it —
  // the two are different marks and the set is identified by both.
  // Home says how many are left instead; there is no room for both.
  if (r.left != null) foot.appendChild(el('span', 'dash-exp-pct', r.left ? `${r.left} to go` : 'Complete'));
  else if (r.pct !== null) foot.appendChild(el('span', 'dash-exp-pct', `${r.pct}%`));
  // Next to the logo only: without one the symbol is the art already.
  if (r.symbol && r.logo) {
    const sym = el('img', 'dash-exp-foot-sym');
    sym.src = r.symbol;
    sym.alt = '';
    sym.loading = 'lazy';
    sym.onerror = () => sym.remove();
    foot.appendChild(sym);
  }
  body.appendChild(foot);
  card.appendChild(body);
  // Printings only differ once you collect the same card in more than one language, so
  // they are a footnote, not a column.
  const have = r.total ? `${r.owned} of ${plural(r.total, 'card')}` : plural(r.owned, 'card');
  const across = r.printings != null && r.printings !== r.owned ? ` across ${plural(r.printings, 'printing')}` : '';
  card.title = `${r.name}${r.plus ? ` + ${r.plus}` : ''} — ${have}${across}${r.more ? `, ${r.more.title}` : ''}`;
  return card;
}
