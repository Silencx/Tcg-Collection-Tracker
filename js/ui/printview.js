// =============================================================================
// ui/printview.js — the per-print tracking SWITCH: off / chips / tiles.
//
// One setting for all three checklist modes (state.printView, a shareable setting that
// rides #s=). Settings holds the three-way choice.
//
// Lives in its own module because it re-renders all three modes, and each of them
// importing the others' render functions would be a cycle. The switch for stand-in art
// (state.standInArt) is here for the same reason.
// =============================================================================

import { state, savePrintView, saveStandInArt } from '../state.js';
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

function rerenderAll() {
  // Every mode that has been rendered, not just the visible one: applyModeUI only
  // toggles display, so a mode rendered earlier would otherwise show the old view when
  // you switch back to it. Each of these is a no-op for a mode that was never rendered.
  rerenderMaster();
  renderStats();
  repaintSet();
  rerenderBinder();
}

/** Paint the choices in Settings from state. */
export function syncPrintViewUI() {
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
