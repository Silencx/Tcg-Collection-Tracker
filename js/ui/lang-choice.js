// =============================================================================
// ui/lang-choice.js — the languages of a Master set: which it has, in the window that makes or
// changes it (mset-picker.js), and which of those you see now, in Filters (filters.js).
// =============================================================================

import { BADGE_ORDER } from '../config.js';
import { el } from './dom.js';
import { flagSvg } from './flags.js';
import { languageLabel } from './pickers.js';

/**
 * All languages in sight, as flags. Without `among` one at least stays on.
 * @param {(langs:string[]) => void} press
 * @param {string[]} [among] only these can be chosen, the others are grey; none chosen is all
 * @returns {{row:Element, sync:(set:{langs:string[]})=>void}} updated, not drawn again, so it keeps the keyboard
 */
export function langChoice(press, among = null) {
  const row = el('div', 'picker-langs'),
    head = el('div', 'picker-langs-head'),
    names = el('span'),
    grid = el('div', 'picker-langs-grid');
  head.append(el('strong', '', 'Languages'), names);
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', among ? 'Show languages' : 'Languages of the master set');
  let langs = [];
  const buttons = BADGE_ORDER.map(badge => {
    const b = el('button', 'picker-lang'),
      flag = el('span', 'picker-lang-flag');
    b.type = 'button';
    b.dataset.pill = badge; // filters.js gives it the focus back
    b.disabled = !!among && !among.includes(badge);
    flag.innerHTML = flagSvg(badge) || ''; // flags.js markup is ours
    b.append(flag, badge);
    b.setAttribute('aria-label', languageLabel(badge));
    b.addEventListener('click', () => {
      const next = langs.includes(badge) ? langs.filter(l => l !== badge) : BADGE_ORDER.filter(l => l === badge || langs.includes(l));
      if (next.length || among) press(next); // a set without a language has no cards
    });
    grid.append(b);
    return [badge, b];
  });
  row.append(head, grid);
  const sync = set => {
    langs = set.langs;
    names.textContent = among && !langs.length ? 'All' : langs.length > 3 ? `${langs.length} chosen` : langs.map(languageLabel).join(', ');
    for (const [badge, b] of buttons) {
      const on = langs.includes(badge),
        only = !among && on && langs.length === 1;
      b.setAttribute('aria-pressed', String(on));
      const why = only ? ': keep at least one language' : b.disabled ? ': not in this master set' : '';
      b.title = languageLabel(badge) + why;
    }
  };
  return { row, sync };
}
