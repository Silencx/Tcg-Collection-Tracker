// =============================================================================
// ui/pickers.js — the dialog that a choice is made in.
//
// The page's bar has no room for a list to choose from, so its choices are dialogs. ONE shell
// (open/close, backdrop click, focus: dialog.js), used by
// filters.js, and by mset-picker.js for what is in a Master set.
//
// No inline onclick= for anything INSIDE a modal: these elements are created
// here and never appear in index.html, so main.js's window manifest needs none of them.
// =============================================================================

import { LANGUAGES } from '../config.js';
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
 * @param {string} [opts.cls]          a class of its own, for the stylesheet
 * @returns {{close:()=>void, repaint:()=>void, query:()=>string, list:HTMLElement}} `list`: what `paint` fills
 */
export function showModal({ title, sub, search, paint, onEnter, foot, onClose, cls }) {
  openModal?.close();

  const overlay = document.createElement('div');
  overlay.className = `picker-overlay open ${cls || ''}`.trim();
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
    // Not the second half of a double click on what opened it.
    if (e.target === overlay && e.detail < 2) close();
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
