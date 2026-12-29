// =============================================================================
// ui/hold.js — hold a card to open it, with a finger or the mouse. A tap or a click ticks, so
// opening needs something else, and it is the same on a phone and a computer.
//
// Android asks for its own menu on a long press and iOS for a callout: the first is refused
// here, the second in the CSS (-webkit-touch-callout), with the tiles' text not selectable.
// =============================================================================

import * as storage from '../storage.js';
import { el, tapWord } from './dom.js';

const HOLD_MS = 450; // under the half second after which Android calls it a long press
const MOVED = 10; // px: a scroll, not a hold
const TIPSTORE = 'tcgHoldTip_v1';

/**
 * @param {Element} container
 * @param {(e:Event) => Element|null} tileAt the tile an event is on, or null
 * @param {(tile:Element) => void} open
 */
export function onHold(container, tileAt, open) {
  let timer = 0,
    from = null, // where the finger or the mouse came down; null when none is
    touch = false;
  const stop = () => {
    clearTimeout(timer);
    from = null;
  };
  container.addEventListener('pointerdown', e => {
    stop();
    touch = e.pointerType === 'touch';
    const tile = e.isPrimary && !e.button && !e.target.closest('button') && tileAt(e);
    if (!tile) return;
    from = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      from = null;
      swallowRest();
      navigator.vibrate?.(10);
      learned();
      open(tile);
    }, HOLD_MS);
  });
  container.addEventListener('pointermove', e => {
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > MOVED) stop();
  });
  container.addEventListener('pointerup', stop);
  container.addEventListener('pointercancel', stop);
  container.addEventListener('dragstart', e => tileAt(e) && e.preventDefault()); // a mouse would take the picture along
  container.addEventListener('contextmenu', e => touch && tileAt(e) && e.preventDefault());
  container.addEventListener('click', e => tileAt(e) && showTip());
}

/**
 * What else the same hold brings, on the tile or on what opened over it: the phone's own menu
 * (save image) just after, and a tap when the finger comes up.
 */
function swallowRest() {
  const refuse = e => {
    e.preventDefault();
    e.stopPropagation();
  };
  const kinds = ['click', 'contextmenu'];
  const done = () => setTimeout(() => kinds.forEach(k => document.removeEventListener(k, refuse, true)), 400);
  kinds.forEach(k => document.addEventListener(k, refuse, true));
  document.addEventListener('pointerup', done, { once: true, capture: true });
  document.addEventListener('pointercancel', done, { once: true, capture: true });
}

// ── THE TIP ───────────────────────────────────────────────────────────────────
// Nothing on a tile says it can be held, so the first tap does, once.

let tip = null;

function learned() {
  storage.set(TIPSTORE, '1');
  tip?.remove();
  tip = null;
}

function showTip() {
  if (tip || document.querySelector('.preview-overlay.open, .setup') || storage.has(TIPSTORE)) return;
  tip = el('div', 'undo-bar', `Hold${tapWord() === 'Click' ? ' or double-click' : ''} a card to see it large.`);
  tip.setAttribute('role', 'status');
  const ok = el('button', 'undo-btn', 'Got it');
  ok.type = 'button';
  ok.addEventListener('click', learned);
  tip.append(ok);
  document.body.append(tip);
}
