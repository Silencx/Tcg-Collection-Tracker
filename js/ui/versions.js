// =============================================================================
// ui/versions.js — the versions of a card, by name, in the large card window (preview.js):
// each with its price and a tick. A card with one version, or none that is known, has one
// line, which is the card's own tick.
//
// The page keeps the truth: a tick here goes through the page's own `toggle`, and the lines
// are read again after it.
// =============================================================================

import { button, el } from './dom.js';
import { mkPriceButton } from './price-check.js';
import { markPrint, mkPrintRow, showRowPrice } from './prints-ui.js';

/**
 * @typedef {object} Ticks
 * @property {object[]} prints the versions to tick one by one; empty: only the card itself
 * @property {{key?:string, label:string}|null} [sole] what the one line says then
 * @property {(key:string) => boolean} isOn is this version ticked
 * @property {() => boolean} owned is the card ticked
 * @property {string} [ask] what the ticks mean, for a screen reader: the lines speak for themselves
 * @property {boolean} [any] the card can also be chosen without naming a version
 * @property {(key:string|null, off?:boolean) => void} toggle a version, or the card itself
 */

/** Without a known version the line can only say what its tick means. */
const UNKNOWN = { key: '', label: 'I have it' };

/**
 * @param {Ticks} ticks
 * @returns {{nodes:Element[], foot:Element|null, paint:()=>void, price:((textOf:(key:string)=>string, about?:object)=>void)|null}}
 *   `foot`: null when there is one line; `price`: null when no version is known. Its `about`: once
 *   the prices are read, what price-check.js needs of the card
 */
export function mkVersions({ prints: several, sole, isOn: keyOn, owned, ask = 'Which ones do you have?', any = false, toggle }) {
  const whole = !several.length,
    prints = whole ? [sole || UNKNOWN] : several;
  const isOn = p => (whole ? owned() : keyOn(p.key));
  const all = () => prints.every(isOn);
  /** The card is chosen and no version named: what a binder can want, and else a tick for just the card. */
  const unnamed = () => owned() && !prints.some(isOn);

  const line = (row, change) => {
    row.addEventListener('click', () => {
      change();
      paint();
    });
    return row;
  };
  const rows = prints.map(p => line(mkPrintRow(p, '', whole), () => toggle(whole ? null : p.key)));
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
    foot = prints.length > 1 ? el('div', 'preview-foot') : null;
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
  foot?.append(every);

  function price(textOf, about = null) {
    rows.forEach((row, i) => {
      const { key, label } = prints[i],
        text = textOf(key);
      lines[i].replaceChildren(row);
      showRowPrice(row.querySelector('.prow-price'), text);
      const btn = about && mkPriceButton(text, { ...about, key, label }, panel => lines[i].append(panel));
      if (btn) row.after(btn);
    });
  }
  return { nodes: [box], foot, paint, price: prints[0].key ? price : null };
}
