// =============================================================================
// ui/list-head.js — the name above an open set, master set or binder, with the way back.
//
// #list-head and #list-bar in index.html are the same for the three lists. The name scrolls
// away; the row of buttons under it stays. `has-list` on <body> shows both, and hides the row
// under the tabs, which is for the other pages.
// =============================================================================

const $ = id => document.getElementById(id);

/**
 * @param {{back:string, name:string, note?:string|null, symbol?:string|null}|null} head null: no list is open
 */
export function drawListHead(head) {
  document.body.classList.toggle('has-list', !!head);
  if (!head) return;
  $('list-back').textContent = `‹ ${head.back}`;
  $('list-name').textContent = head.name;
  $('list-note').textContent = head.note || '';
  const sym = $('list-sym');
  sym.hidden = !head.symbol;
  sym.onerror = () => (sym.hidden = true);
  if (head.symbol) sym.src = head.symbol;
  else sym.removeAttribute('src');
}
