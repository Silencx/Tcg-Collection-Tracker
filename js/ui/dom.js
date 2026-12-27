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

/** "Tap" on a touch screen, "Click" with a mouse. */
export const tapWord = () => (window.matchMedia('(hover: none)').matches ? 'Tap' : 'Click');

/** Ask before a bulk button unticks `n` cards. ui/undo.js can take it back, until a reload. */
export function confirmUntick(n, question = `Untick ${n} cards?`) {
  return n < 2 || confirm(`${question} You can undo this until you reload the page.`);
}

/**
 * More's "Tick all" and "Untick all": off when they would do nothing.
 * @param {string} what 'set' or 'all', the end of the buttons' ids
 * @param {{allTicked:boolean, anyTicked:boolean, view:string}} is `view`: some cards may be hidden
 */
export function syncTickAll(what, { allTicked, anyTicked, view }) {
  const tick = document.getElementById(`btn-select-${what}`),
    untick = document.getElementById(`btn-untick-${what}`);
  if (tick) {
    tick.textContent = view === 'all' ? 'Tick all' : 'Tick all shown';
    tick.disabled = allTicked;
  }
  if (untick) untick.disabled = !anyTicked;
}
