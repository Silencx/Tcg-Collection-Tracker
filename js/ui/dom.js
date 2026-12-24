// =============================================================================
// ui/dom.js — the one tiny element builder the node-built views share.
//
// Kept out of html.js on purpose: that module is DOM-free so `node --test` can import
// it, and this one touches `document`.
// =============================================================================

/** createElement with an optional class and text content (text, never markup). */
export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** Ask before a bulk button unticks `n` cards: there is no undo. */
export function confirmUntick(n) {
  return n < 2 || confirm(`Untick ${n} cards? This cannot be undone.`);
}

/** A "Select all" button says what a click would do, whatever changed the ticks. */
export function labelSelectAll(buttonId, allTicked) {
  const btn = document.getElementById(buttonId);
  if (btn) btn.textContent = allTicked ? '☐ Deselect all' : '☑ Select all';
}
