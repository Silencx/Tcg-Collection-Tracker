// =============================================================================
// ui/menus.js — the menus of the top bar (Filter, Print and More).
//
// Each is a <details class="more-menu"> in index.html, so opening one needs no code. This
// adds what <details> does not do: closing it again, and moving the controls that have no
// room in a phone's bar into its menus. MOVED, not copied: two copies of a button are two
// labels to keep in step, and their ids could only be on one of them.
//
// On a phone a menu is a sheet over the page, so there it is a dialog too (dialog.js): the
// back button closes it, and the focus stays in it.
// =============================================================================

import { enterDialog, leaveDialog } from './dialog.js';

// Keep in step with the PHONE block in css/style.css.
const PHONE = '(max-width:760px)';

/** [what moves, where it goes on a phone]. In this order inside each menu. */
const MOVES = [
  ['app-open', 'top-row'],
  ['print-items', 'print-slot'],
  ['poke-bar', 'filter-slot'],
  ['lang-bar', 'filter-slot-2'],
  ['set-nav-toggle', 'filter-slot-2'],
];

const menus = () => document.querySelectorAll('.more-menu');

function close(menu, { refocus = false } = {}) {
  // Not when the action opened a dialog: that has taken the focus already.
  const back = refocus && menu.contains(document.activeElement);
  menu.open = false;
  leaveDialog(menu.querySelector('.more-panel'));
  if (back) menu.querySelector('summary').focus();
}

function placeControls() {
  const homes = MOVES.map(([id]) => {
    const el = document.getElementById(id),
      home = document.createComment(id);
    el.before(home);
    return home;
  });
  const query = window.matchMedia(PHONE);
  const place = () =>
    MOVES.forEach(([id, slot], i) => {
      const el = document.getElementById(id);
      if (query.matches) document.getElementById(slot).append(el);
      else homes[i].after(el);
    });
  query.addEventListener('change', place);
  place();
}

/** Wire the menus. Called once at boot, before the first render. */
export function initMenus() {
  placeControls();
  for (const menu of menus()) {
    menu.querySelector('.sheet-close')?.addEventListener('click', () => close(menu, { refocus: true }));
    // After the item's own onclick, which is on the button itself.
    menu.addEventListener('click', e => {
      const item = e.target.closest('button.menu-item, #set-nav-toggle');
      if (item && !item.hasAttribute('data-stay')) close(menu, { refocus: true });
    });
    menu.addEventListener('focusout', e => {
      if (e.relatedTarget && !menu.contains(e.relatedTarget)) close(menu);
    });
    // Next time it opens on its first level again.
    menu.addEventListener('toggle', () => {
      const panel = menu.querySelector('.more-panel');
      if (menu.open) {
        if (window.matchMedia(PHONE).matches) enterDialog(panel, () => close(menu, { refocus: true }));
        return;
      }
      leaveDialog(panel);
      menu.querySelectorAll('.more-sub[open]').forEach(d => (d.open = false));
    });
  }
  document.addEventListener('click', e => {
    // On a phone the dimmed page around the sheet is the <details> itself (its ::before).
    for (const menu of menus()) if (menu.open && (e.target === menu || !menu.contains(e.target))) close(menu);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    for (const menu of menus()) if (menu.open) close(menu, { refocus: true });
  });
}
