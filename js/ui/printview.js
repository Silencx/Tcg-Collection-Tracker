// =============================================================================
// ui/printview.js — how the cards are shown: their prints (off / chips / tiles), and in a grid
// or as a list.
//
// One setting for all three checklist modes (state.printView, a shareable setting that
// rides #s=). Settings holds the three-way choice; the View menu above the
// cards has Stack (chips), Split (tiles) and List.
//
// Lives in its own module because it re-renders all three modes, and each of them
// importing the others' render functions would be a cycle. The switch for stand-in art
// (state.standInArt) is here for the same reason.
// =============================================================================

import { state, saveListView, savePrintView, saveStandInArt } from '../state.js';
import { isValidPrintView } from '../config.js';
import { rerenderMaster, renderStats } from './masterset.js';
import { repaintSet } from './setmode.js';
import { rerenderBinder } from './binder.js';

/** Inline-onclick target (Settings): choose how prints are shown. */
export function setPrintView(v) {
  if (!isValidPrintView(v) || v === state.printView) {
    syncPrintViewUI();
    return;
  }
  state.printView = v;
  savePrintView();
  syncPrintViewUI();
  rerenderAll();
}

/** Inline-onclick target (Settings): show another language's scan where there is none. */
export function setStandInArt(on) {
  if (on !== state.standInArt) {
    state.standInArt = on;
    saveStandInArt();
    rerenderAll();
  }
  syncPrintViewUI();
}

/**
 * View, above the cards: Stack, Split or List, and Grid instead of the first two while versions are
 * not shown. `show`: 'list' or a print view.
 */
function showAs(show) {
  const list = show === 'list',
    print = list ? state.printView : show;
  if (list === state.listView && print === state.printView) return;
  state.listView = list;
  state.printView = print;
  saveListView();
  savePrintView();
  syncPrintViewUI();
  rerenderAll();
}

document.getElementById('view-menu')?.addEventListener('click', e => {
  const item = e.target.closest('.view-item');
  if (item) showAs(item.dataset.show);
});

function rerenderAll() {
  // Every mode that has been rendered, not just the visible one: applyModeUI only
  // toggles display, so a mode rendered earlier would otherwise show the old view when
  // you switch back to it. Each of these is a no-op for a mode that was never rendered.
  rerenderMaster();
  renderStats();
  repaintSet();
  rerenderBinder();
}

function syncViewMenu() {
  const now = state.listView ? 'list' : state.printView,
    off = state.printView === 'off';
  for (const item of document.querySelectorAll('.view-item')) {
    const { show } = item.dataset,
      on = show === now;
    item.hidden = show !== 'list' && off !== (show === 'off');
    item.setAttribute('aria-pressed', String(on));
    if (!on) continue;
    const word = item.querySelector('b').textContent;
    document.querySelector('#view-now .view-icon').replaceChildren(item.querySelector('svg').cloneNode(true));
    document.querySelector('#view-now .view-word').textContent = word;
    document.getElementById('view-now').setAttribute('aria-label', `View: ${word}`);
  }
}

/** Paint the choices from state. */
export function syncPrintViewUI() {
  document.body.classList.toggle('list-view', state.listView); // for the stylesheet
  syncViewMenu();
  document.querySelectorAll('.pv-opt').forEach(b => {
    const on = b.dataset.pv === state.printView;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  document.querySelectorAll('.sia-opt').forEach(b => {
    const on = (b.dataset.sia === 'on') === state.standInArt;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
