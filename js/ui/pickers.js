// =============================================================================
// ui/pickers.js — the dialog that a choice is made in, and the language choice.
//
// The page's bar has no room for a list to choose from, so its choices are dialogs. ONE shell
// (open/close, backdrop click, focus: dialog.js), used here for the languages and by
// mset-picker.js for what is in a Master set.
//
// No inline onclick= for anything INSIDE a modal: these elements are created
// here and never appear in index.html, so main.js's window manifest needs none of them.
// =============================================================================

import { LANGUAGES, BADGE_ORDER } from '../config.js';
import { tapWord } from './dom.js';
import { flagSvg } from './flags.js';
import { escapeHtml } from './html.js';
import { enterDialog, leaveDialog } from './dialog.js';

// At most one modal at a time.
let openModal = null;

/**
 * Build and show the shell.
 *
 * @param {object} opts
 * @param {string} opts.title
 * @param {string} opts.sub          one line under the title
 * @param {string} [opts.search]     placeholder; omitted means no search field
 * @param {(q:string, body:HTMLElement)=>void} opts.paint  fills the body for a query
 * @param {()=>void} [opts.onEnter]    Enter in the search field
 * @param {(foot:HTMLElement)=>void} [opts.foot]           optional footer controls
 * @param {()=>void} [opts.onClose]
 * @returns {{close:()=>void, repaint:()=>void, query:()=>string, list:HTMLElement}} `list`: what `paint` fills
 */
export function showModal({ title, sub, search, paint, onEnter, foot, onClose }) {
  openModal?.close();

  const overlay = document.createElement('div');
  overlay.className = 'picker-overlay open';
  overlay.innerHTML = `
    <div class="picker-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="picker-head">
        <button type="button" class="picker-close" aria-label="Close">&times;</button>
        <div class="picker-title">${escapeHtml(title)}</div>
        ${sub ? `<div class="picker-sub">${escapeHtml(sub)}</div>` : ''}
      </div>
      <div class="picker-body">
        ${search ? `<input type="text" class="picker-search" placeholder="${escapeHtml(search)}" aria-label="${escapeHtml(search)}" autocomplete="off">` : ''}
        <div class="picker-list"></div>
      </div>
      <div class="picker-foot"></div>
    </div>`;
  document.body.appendChild(overlay);

  const box = overlay.querySelector('.picker-modal');
  const list = overlay.querySelector('.picker-list');
  const searchEl = overlay.querySelector('.picker-search');
  const footEl = overlay.querySelector('.picker-foot');

  const query = () => searchEl?.value.trim() || '';
  const repaint = () => paint(query(), list);

  function close() {
    overlay.remove();
    leaveDialog(box);
    if (openModal?.close === close) openModal = null;
    onClose?.();
  }

  overlay.querySelector('.picker-close').addEventListener('click', close);
  // Backdrop only — a click that started inside the modal must not close it.
  overlay.addEventListener('click', e => {
    if (e.target === overlay) close();
  });
  searchEl?.addEventListener('input', repaint);
  searchEl?.addEventListener('keydown', e => e.key === 'Enter' && !e.isComposing && onEnter?.());

  if (foot) foot(footEl);
  else footEl.remove();
  repaint();
  enterDialog(box, close, searchEl);

  openModal = { close, repaint, query, list };
  return openModal;
}

export function tileGrid(tiles) {
  const grid = document.createElement('div');
  grid.className = 'picker-grid';
  grid.append(...tiles);
  return grid;
}

// ── LANGUAGES ────────────────────────────────────────────────────────────────

/** Display name for a badge, including JP, which pills also handle. */
export function languageLabel(badge) {
  const l = LANGUAGES.find(x => x.badge === badge);
  if (l) return l.label;
  if (badge === 'JP') return 'Japanese';
  return badge;
}

/**
 * Toggle which languages are shown.
 *
 * `available` is the badges actually PRESENT in the current render — the same set the
 * pills were built from. Offering a language the fetch returned nothing for is offering
 * a filter that can only ever empty the grid.
 *
 * @param {object} opts
 * @param {string[]} opts.available
 * @param {Set<string>} opts.active   mutated in place, like the pills did
 * @param {()=>void} opts.onChange    persist + re-filter
 */
export function openLanguagePicker({ available, active, onChange }) {
  const ordered = BADGE_ORDER.filter(b => available.includes(b));
  showModal({
    title: 'Languages',
    paint(_q, list) {
      list.textContent = '';
      const grid = document.createElement('div');
      grid.className = 'picker-grid lang-grid';
      for (const badge of ordered) {
        grid.appendChild(
          langTile(badge, active, () => {
            if (active.has(badge)) active.delete(badge);
            else active.add(badge);
            onChange();
            openModal?.repaint();
          }),
        );
      }
      list.appendChild(grid);
      if (!ordered.length) list.appendChild(hint('No languages in this view yet.'));
    },
    foot(f) {
      const all = document.createElement('button');
      all.type = 'button';
      all.className = 'picker-act';
      all.textContent = 'Show all';
      all.addEventListener('click', () => {
        for (const b of ordered) active.add(b);
        onChange();
        openModal?.repaint();
      });
      const none = document.createElement('button');
      none.type = 'button';
      none.className = 'picker-act';
      none.textContent = 'Hide all';
      none.addEventListener('click', () => {
        active.clear();
        onChange();
        openModal?.repaint();
      });
      f.append(all, none);
    },
  });
}

function langTile(badge, active, onClick) {
  const on = active.has(badge);
  const b = document.createElement('button');
  b.type = 'button';
  // .selected drives the border and background; .off drives the greyscale filter on the
  // flag, which is the same treatment the card grid uses for a card you do not own.
  b.className = 'picker-tile lang-tile' + (on ? ' selected' : ' off');
  b.setAttribute('aria-pressed', String(on));
  b.title = on ? `Hide ${languageLabel(badge)}` : `Show ${languageLabel(badge)}`;
  const flag = flagSvg(badge);
  if (flag) {
    const wrap = document.createElement('span');
    wrap.className = 'lang-flag-wrap';
    wrap.innerHTML = flag; // flags.js markup is ours, not user data
    b.appendChild(wrap);
  }
  const name = document.createElement('span');
  name.className = 'picker-tile-name';
  name.textContent = languageLabel(badge);
  b.appendChild(name);
  const code = document.createElement('span');
  code.className = 'picker-tile-meta';
  code.textContent = badge;
  b.appendChild(code);
  b.addEventListener('click', onClick);
  return b;
}

/**
 * The sticky bar's stand-in for the pill row: which languages are on, and a click target.
 * Shared by Master Set and True Master Set, which is why the state it reads is passed in
 * rather than imported.
 *
 * BADGES ONLY, NO FLAGS. This row first showed the flags AND then the badge letters, which
 * said the same thing twice in a 34px strip — and flag-then-letters is the arrangement that
 * looked worst, because the eye reads the flag, then has to read the code anyway. The flags
 * earn their place in the MODAL, where each one sits beside a full language name and is the
 * fastest way to find the row you want. Here, 'EN · DE' is shorter and already unambiguous.
 */
export function renderLangSummary(container, { available, active, onOpen }) {
  container.textContent = '';
  const ordered = BADGE_ORDER.filter(b => available.includes(b));
  const on = ordered.filter(b => active.has(b));

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'lang-summary';
  btn.setAttribute('aria-haspopup', 'dialog');

  // Up to four badges, then "+N" — four two-letter codes plus the label is what fits in
  // the bar on a 375px phone without the button becoming the thing that overflows it.
  const SHOWN = 4;
  const text = document.createElement('span');
  text.className = 'lang-summary-text';
  if (!on.length) text.textContent = 'No language';
  else if (on.length <= SHOWN) text.textContent = on.join(' · ');
  else text.textContent = `${on.slice(0, SHOWN).join(' · ')} +${on.length - SHOWN}`;
  btn.appendChild(text);

  const caret = document.createElement('span');
  caret.className = 'lang-summary-caret';
  caret.textContent = '▾';
  btn.appendChild(caret);

  btn.title = `${on.length} of ${ordered.length} languages shown. ${tapWord()} to change`;
  btn.addEventListener('click', onOpen);
  container.appendChild(btn);
}

// ── SHARED BITS ──────────────────────────────────────────────────────────────

export function sectionLabel(text) {
  const d = document.createElement('div');
  d.className = 'picker-section';
  d.textContent = text;
  return d;
}

export function hint(text) {
  const d = document.createElement('p');
  d.className = 'picker-hint';
  d.textContent = text;
  return d;
}
