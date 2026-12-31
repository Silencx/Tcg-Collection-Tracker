// =============================================================================
// ui/hold.js — open a card: right-click it, or hold it on a touch screen. A tap or a click
// ticks in most views, so opening needs something else, and it is the same in all of them.
//
// The browser wants to show its own menu at both. That is refused here, and the callout of iOS
// in the CSS (-webkit-touch-callout), with the tiles' text not selectable.
// =============================================================================

import * as storage from '../storage.js';
import { el, tapWord } from './dom.js';

const HOLD_MS = 450; // under the half second after which Android calls it a long press
const MOVED = 10; // px: a scroll, not a hold
// Two, as they say something else: who dismissed the one about holding has not read about the
// right mouse button.
const TIPSTORE = { touch: 'tcgHoldTip_v1', mouse: 'tcgRightClickTip_v1' };

/**
 * @param {Element} container
 * @param {(e:Event) => Element|null} tileAt the tile an event is on, or null
 * @param {(tile:Element) => void} open
 */
export function onHold(container, tileAt, open) {
  let timer = 0,
    from = null, // where the finger came down; null when none is
    touch = false;
  const stop = () => {
    clearTimeout(timer);
    from = null;
  };
  const held = tile => {
    stop();
    swallowRest();
    navigator.vibrate?.(10);
    learned('touch');
    open(tile);
  };
  container.addEventListener('pointerdown', e => {
    stop();
    touch = e.pointerType !== 'mouse';
    const tile = touch && e.isPrimary && !e.button && !e.target.closest('button') && tileAt(e);
    if (!tile) return;
    from = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => held(tile), HOLD_MS);
  });
  container.addEventListener('pointermove', e => {
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > MOVED) stop();
  });
  container.addEventListener('pointerup', stop);
  container.addEventListener('pointercancel', stop);
  container.addEventListener('dragstart', e => tileAt(e) && e.preventDefault()); // a click that moves a little is still a click
  container.addEventListener('contextmenu', e => {
    const tile = tileAt(e);
    if (!tile) return;
    // Shift + F10 is the key for this menu: it has Shift too, but no right button.
    if (e.shiftKey && e.button === 2) return;
    e.preventDefault();
    // The key has no pointer. An older browser does not say: then it was the last one.
    const byFinger = e.pointerType === undefined ? touch : e.pointerType === 'touch' || e.pointerType === 'pen';
    if (byFinger) {
      if (from) held(tile); // a busy phone can come with its menu before the timer runs
      return;
    }
    if (e.button === 2) learned('mouse');
    open(tile);
  });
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
// Nothing on a tile says it can be opened, so the first tick does, once.

/** How a card is opened, to begin a sentence with. */
export const openWord = () => (tapWord() === 'Click' ? 'Right-click' : 'Hold');

let tip = null;

function learned(how) {
  storage.set(TIPSTORE[how], '1');
  tip?.remove();
  tip = null;
}

/** After a click that ticked: where a click opens the card there is nothing to tell. */
export function showTip() {
  const how = tapWord() === 'Click' ? 'mouse' : 'touch';
  if (tip || storage.has(TIPSTORE[how]) || document.querySelector('.preview-overlay.open, .setup')) return;
  tip = el('div', 'undo-bar open-tip', `${openWord()} a card to open it.`);
  tip.setAttribute('role', 'status');
  const ok = el('button', 'undo-btn', 'Got it');
  ok.type = 'button';
  ok.addEventListener('click', () => learned(how));
  tip.append(ok);
  document.body.append(tip);
}
