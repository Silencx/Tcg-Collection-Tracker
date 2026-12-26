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

/** Ask before a bulk button unticks `n` cards. ui/undo.js can take it back, until a reload. */
export function confirmUntick(n, question = `Untick ${n} cards?`) {
  return n < 2 || confirm(`${question} You can undo this until you reload the page.`);
}

/**
 * A "Select all" button says what a click would do, whatever changed the ticks.
 * @param {string} [what] 'shown' when a view hides some of the cards
 */
export function labelSelectAll(buttonId, allTicked, what = 'all') {
  const btn = document.getElementById(buttonId);
  if (btn) btn.textContent = allTicked ? `Deselect ${what}` : `Select ${what}`;
}
