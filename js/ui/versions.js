// =============================================================================
// ui/versions.js — the versions of a stacked card, by name, in the large card window
// (preview.js): each with its price and a tick. The small icons on the card only say which
// there are.
//
// The tile keeps the truth: a tick here goes through the page's own `toggle`, and the lines
// are read back from the tile after it.
// =============================================================================

import { button, el } from './dom.js';
import { mkPriceButton } from './price-check.js';
import { iconNodes, markPrint, mkPrintRow, printsOn, showRowPrice } from './prints-ui.js';

/**
 * @typedef {object} Ticks
 * @property {() => Element} tile the card's tile as it is on the page now
 * @property {string} [ask] what the ticks mean, for a screen reader: the lines speak for themselves
 * @property {boolean} [any] the card can also be chosen without naming a version
 * @property {(key:string|null, off?:boolean) => void} toggle a version, or the card itself
 */

/**
 * @param {Ticks} ticks
 * @returns {{nodes:Element[], foot:Element, paint:()=>void, price:(textOf:(key:string)=>string, about?:object)=>void}}
 *   `about`: once the prices are read, what price-check.js needs of the card
 */
export function mkVersions({ tile, ask = 'Which ones do you have?', any = false, toggle }) {
  const prints = printsOn(tile());
  const isOn = p => iconNodes(tile()).some(n => n.dataset.key === p.key && n.classList.contains('on'));
  const all = () => prints.every(isOn);
  /** The card is chosen and no version named: what a binder can want, and else a tick from before versions. */
  const unnamed = () => tile().classList.contains('prints-unset');

  const line = (row, change) => {
    row.addEventListener('click', () => {
      change();
      paint();
    });
    return row;
  };
  const rows = prints.map(p => line(mkPrintRow(p), () => toggle(p.key)));
  const card = line(mkPrintRow({ key: '', label: 'Any version' }, '', true), () => {
    if (unnamed()) toggle(null, true);
    else {
      for (const p of prints) if (isOn(p)) toggle(p.key);
      toggle(null);
    }
  });
  /** Ticked without a version, and no line of its own to untick it. */
  const stray = () => !any && unnamed();
  const every = line(button('btn-plain', ''), () => {
    if (stray()) return toggle(null, true);
    const to = !all();
    for (const p of prints) if (isOn(p) !== to) toggle(p.key);
  });

  function paint() {
    rows.forEach((row, i) => markPrint(row, isOn(prints[i])));
    markPrint(card, unnamed());
    every.textContent = stray() ? 'Untick card' : all() ? 'Untick all' : 'Tick all';
  }
  paint();

  const box = el('div', 'prows'),
    foot = el('div', 'preview-foot');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', ask);
  // The price is a button of its own, and a button can't be in a button: it lies on the line.
  const lines = rows.map(row => {
    const node = el('div', 'price-line');
    node.append(row);
    return node;
  });
  box.append(...lines);
  if (any) box.append(card);
  foot.append(every);
  return {
    nodes: [box],
    foot,
    paint,
    price(textOf, about = null) {
      rows.forEach((row, i) => {
        const { key, label } = prints[i],
          text = textOf(key);
        lines[i].replaceChildren(row);
        showRowPrice(row.querySelector('.prow-price'), text);
        const btn = about && mkPriceButton(text, { ...about, key, label }, panel => lines[i].append(panel));
        if (btn) row.after(btn);
      });
    },
  };
}
