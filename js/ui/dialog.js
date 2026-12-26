// =============================================================================
// ui/dialog.js — the keyboard in a dialog: focus goes in, stays in, and comes back.
//
// Not the browser's own <dialog>: that is drawn over everything else in the page, the
// hover price (prices.js) included.
// =============================================================================

const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex="0"]';

// The open dialogs, the one on top last: a preview opens over the True master set popup.
const open = [];

/**
 * Call when a dialog has just been shown.
 * @param {Element} box what the focus stays in
 * @param {() => void} close closes the dialog; it must call `leaveDialog(box)`
 * @param {Element} [first] what to focus, when that is not the first button
 */
export function enterDialog(box, close, first) {
  if (open.some(d => d.box === box)) return; // shown again while open (a retry)
  open.push({ box, close, back: document.activeElement });
  (first || focusables(box)[0])?.focus({ preventScroll: true });
}

/** Call when it closes: the focus goes back to what opened it. */
export function leaveDialog(box) {
  const i = open.findIndex(d => d.box === box);
  if (i < 0) return;
  const [{ back }] = open.splice(i, 1);
  if (back?.isConnected) back.focus({ preventScroll: true });
}

function focusables(box) {
  // The undo bar (ui/undo.js) stands over a dialog and is about what was done in it.
  const undo = document.getElementById?.('undo-bar');
  return [box, undo].flatMap(b => [...(b?.querySelectorAll(FOCUSABLE) || [])]).filter(e => !e.disabled && e.offsetParent);
}

// Caught on the way down, so an Escape closes the top dialog and nothing under it.
document.addEventListener(
  'keydown',
  e => {
    const top = open.at(-1);
    if (!top) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      top.close();
      return;
    }
    if (e.key !== 'Tab') return;
    const list = focusables(top.box),
      at = list.indexOf(document.activeElement);
    const leaving = at < 0 || at === (e.shiftKey ? 0 : list.length - 1);
    if (!leaving) return;
    e.preventDefault();
    list.at(e.shiftKey ? -1 : 0)?.focus();
  },
  true,
);
