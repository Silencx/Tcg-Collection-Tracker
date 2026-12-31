// =============================================================================
// ui/prices.js — prices on hover and in the preview, and the setting for them.
//
// Two settings: state.priceCur ('eur', 'usd' or 'off') and state.priceKind (which of the
// market's prices). Their buttons are `.cur-opt` and `.kind-opt`, painted by syncPriceUI. Off
// asks TCGdex for nothing.
//
// The hover note is one element for the whole page, driven by listeners on the document:
// the three grids build their own tiles, and thousands of them, so nothing is added per
// tile. A tile says what it is through data-id / data-card / data-print, as it already
// does for ticking. Touch has no hover; there the preview shows the price.
// =============================================================================

import { state, savePriceCur, savePriceKind } from '../state.js';
import { PRICE_KINDS, isValidPriceCur } from '../config.js';
import { MARKETS, cardPrices, formatPrice, kindFor, priceKinds, priceName, priceRefs, rowsForPrint } from '../api/prices-model.js';
import { getPriceDetail } from '../api/prices.js';
import { el } from './dom.js';
import { mkPriceButton } from './price-check.js';

const TILE = '.card[data-id],.tms-popup-card[data-id]';
// Long enough that crossing the grid to tick a card asks for nothing.
const HOVER_MS = 350;
const TIP_ROWS = 6;

const on = () => state.priceCur !== 'off';

// ── ONE CARD'S PRICES AS NODES ────────────────────────────────────────────────

/** What a price does not split, said where it matters: any card that is not English. */
export function languageNote(cardId) {
  if (cardId.startsWith('EN_')) return '';
  return state.priceCur === 'usd' ? 'Price of the English card' : 'Same for all languages';
}

function priceNodes(detail, { cardId, print = null, max = Infinity, words = '' }) {
  const market = MARKETS[state.priceCur];
  const { rows, updated } = cardPrices(detail, state.priceCur, state.priceKind);
  const mine = rowsForPrint(rows, print);
  const priced = mine.filter(r => r.price !== null);
  if (!priced.length) return [el('div', 'price-none', `No ${market.name} price${print ? ' for this version' : ''}`)];

  const out = [];
  const shown = mine.length > max ? priced.slice(0, max) : mine;
  for (const r of shown) {
    const row = el('div', 'price-row'),
      label = r.labels.join(' / '),
      text = r.price === null ? 'no price' : formatPrice(r.price, state.priceCur);
    const btn = words && mkPriceButton(text, { detail, key: r.keys[0], label, cardId, words }, panel => row.after(panel));
    row.append(el('span', 'price-print', label), btn || el('span', 'price-amount', text));
    out.push(row);
    if (r.price !== null && r.sharedWith?.length) {
      out.push(el('div', 'price-note', `${market.name} has one price for this and ${r.sharedWith.join(', ')}`));
    }
  }
  if (shown.length < mine.length) out.push(el('div', 'price-note', `+${mine.length - shown.length} more`));
  out.push(sourceNote(updated, cardId, mine));
  return out;
}

// Fill `box` with the card's prices. `current()` says whether the box still shows it.
async function fill(box, target, current) {
  box.replaceChildren(el('div', 'price-none', 'Loading price…'));
  let nodes;
  try {
    nodes = priceNodes(await getPriceDetail(target.cardId, target), target);
  } catch {
    nodes = [el('div', 'price-none', 'Could not load the price')];
  }
  if (current()) box.replaceChildren(...nodes);
}

/**
 * The same where the versions have lines of their own: the amounts go there, and `box` says
 * whose prices they are.
 * @param {(textOf:(key:string)=>string, about?:object)=>void} amounts puts each version's price on its line
 */
async function fillVersions(box, amounts, target, current) {
  amounts(() => 'not loaded');
  box.replaceChildren(el('div', 'price-none', 'Loading price…'));
  let detail;
  try {
    detail = await getPriceDetail(target.cardId, target);
  } catch {
    if (current()) box.replaceChildren(el('div', 'price-none', 'Could not load the price'));
    return;
  }
  if (!current()) return;
  const { rows, updated } = cardPrices(detail, state.priceCur, state.priceKind),
    { name } = MARKETS[state.priceCur];
  if (!rows.some(r => r.price !== null)) {
    amounts(() => 'no price');
    box.replaceChildren(el('div', 'price-none', `No ${name} price`));
    return;
  }
  const about = { detail, cardId: target.cardId, words: target.words };
  amounts(key => {
    const price = rowsForPrint(rows, key)[0]?.price ?? null;
    return price === null ? 'no price' : formatPrice(price, state.priceCur);
  }, about);
  const shared = rows.filter(r => r.price !== null && r.labels.length > 1);
  box.replaceChildren(
    ...shared.map(r => el('div', 'price-note', `${name} has one price for ${r.labels.join(' and ')}`)),
    sourceNote(updated, target.cardId, rows),
  );
}

/** Whose price it is, which one, and of which day. */
function sourceNote(updated, cardId, rows) {
  const when = updated ? new Date(updated) : null;
  const day = when && !Number.isNaN(when.getTime()) ? when.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
  const note = el('div', 'price-note', [priceName(state.priceCur, state.priceKind, rows), day].filter(Boolean).join(' · ')),
    language = languageNote(cardId);
  if (language) note.append(el('div', '', language));
  return note;
}

/**
 * A card's price in a few words, for a search result: "from €0.12" when its prints differ.
 * @returns {Promise<{text:string, title:string}>} empty when prices are off
 */
export async function priceSummary(cardId, { ownSet = false } = {}) {
  const cur = state.priceCur,
    market = MARKETS[cur]?.name;
  if (!on() || !canPrice({ cardId, ownSet })) return { text: '', title: '' };
  try {
    const { rows } = cardPrices(await getPriceDetail(cardId, { ownSet }), cur, state.priceKind);
    const prices = [...new Set(rows.map(r => r.price).filter(p => p !== null))];
    if (!prices.length) return { text: 'No price', title: `No ${market} price` };
    const low = formatPrice(Math.min(...prices), cur);
    return {
      text: prices.length > 1 ? `from ${low}` : low,
      title: [priceName(cur, state.priceKind, rows), languageNote(cardId)].filter(Boolean).join(' · '),
    };
  } catch {
    return { text: 'Price not loaded', title: '' };
  }
}

// ── HOVER NOTE ────────────────────────────────────────────────────────────────

let tip = null,
  tipTile = null,
  tipTimer = null,
  tipToken = 0;

function targetOf(tile) {
  return {
    cardId: tile.dataset.card || tile.dataset.id,
    print: tile.dataset.print || null,
    ownSet: !!tile.closest('#set-app'),
    max: TIP_ROWS,
  };
}

// A tile that can have no price gets no note. Japanese tiles are decided by the fetch,
// which knows the set codes.
const canPrice = t => t.cardId.startsWith('JP_') || priceRefs(t.cardId, t).length > 0;

function placeTip() {
  const r = tipTile.getBoundingClientRect();
  const w = tip.offsetWidth,
    h = tip.offsetHeight,
    gap = 6;
  const below = r.bottom + gap + h <= window.innerHeight;
  const top = below ? r.bottom + gap : Math.max(gap, r.top - gap - h);
  const left = Math.min(Math.max(gap, r.left + r.width / 2 - w / 2), window.innerWidth - w - gap);
  tip.style.top = `${top}px`;
  tip.style.left = `${left}px`;
}

function hideTip() {
  clearTimeout(tipTimer);
  tipTile = null;
  tipToken++;
  if (tip) tip.hidden = true;
}

async function showTip(tile) {
  const target = targetOf(tile);
  if (!on() || !tile.isConnected || saysPrice(tile) || !canPrice(target)) return;
  if (!tip) {
    tip = el('div', 'price-tip');
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
  }
  const token = ++tipToken;
  tip.hidden = false;
  const done = fill(tip, target, () => token === tipToken);
  placeTip();
  await done;
  if (token === tipToken) placeTip(); // its size changed
}

/** In the list the lines of a card say what it costs, once the prices are read. */
const saysPrice = tile => [...tile.querySelectorAll('.prow-price')].some(p => p.textContent && !p.classList.contains('waits'));

function enterTile(tile) {
  if (tile === tipTile) return;
  hideTip();
  if (!tile || !on()) return;
  tipTile = tile;
  tipTimer = setTimeout(() => showTip(tile), HOVER_MS);
}

/** Wire the hover note once, at boot. */
export function initPrices() {
  let missed = false, // the pointer may be on a tile that nothing was said about: its next movement looks again
    at = ''; // where it was last
  const place = e => `${e.clientX},${e.clientY}`;
  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    // A window that closes leaves a tile under a pointer that stands still. That is no
    // question about its price.
    if (place(e) === at) {
      if (e.target.closest?.(TILE) !== tipTile) hideTip(); // the one it is about is gone
      missed = true;
      return;
    }
    enterTile(e.target.closest?.(TILE) || null);
  });
  document.documentElement.addEventListener('pointerleave', hideTip);
  // Keyboard: the tiles are focusable, so moving to one shows its price as well.
  let tabbed = false; // the focus also comes back to a tile when a window closes
  document.addEventListener(
    'keydown',
    e => {
      tabbed = e.key === 'Tab';
    },
    true,
  );
  document.addEventListener('focusin', e => {
    if (tabbed && e.target.matches?.(TILE) && e.target.matches(':focus-visible')) enterTile(e.target);
  });
  document.addEventListener('focusout', e => {
    if (e.target === tipTile) hideTip();
  });
  // Scrolling the tile away takes its note along, and the browser does not say on which tile
  // the pointer is then. Another panel scrolling (the set list follows the page) is no reason to hide it.
  document.addEventListener(
    'scroll',
    e => {
      if (!tipTile || !e.target.contains(tipTile)) return;
      hideTip();
      missed = true;
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    'pointermove',
    e => {
      at = place(e);
      if (!missed || e.pointerType === 'touch') return;
      missed = false;
      enterTile(e.target.closest?.(TILE) || null);
    },
    { passive: true },
  );
  document.addEventListener('dblclick', hideTip);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') hideTip();
  });
  syncPriceUI();
}

// ── PREVIEW ───────────────────────────────────────────────────────────────────

let previewTarget = null,
  previewAmounts = null,
  previewPriceToken = 0;

/**
 * Show a card's prices under the preview.
 * @param {{cardId:string, ownSet?:boolean, print?:string, words:string}|null} target `print`: only
 *   that one; `words`: name, number and set, to look further with
 * @param {function} [amounts] puts the prices on the versions' own lines (versions.js)
 */
export function showPreviewPrice(target, amounts = null) {
  previewTarget = target;
  previewAmounts = amounts;
  hideTip();
  paintPreviewPrice();
}

function paintPreviewPrice() {
  const box = document.getElementById('preview-price');
  const body = document.getElementById('preview-price-rows');
  if (!box || !body) return;
  const token = ++previewPriceToken;
  box.hidden = !on() || !previewTarget || !canPrice(previewTarget);
  const current = () => token === previewPriceToken;
  if (box.hidden) previewAmounts?.(() => (on() && previewTarget ? 'no price' : ''));
  else if (previewAmounts) fillVersions(body, previewAmounts, previewTarget, current);
  else fill(body, previewTarget, current);
}

// ── THE SWITCH ────────────────────────────────────────────────────────────────

/** Inline-onclick target (Settings): 'eur', 'usd' or 'off'. */
export function setPriceCur(cur) {
  if (isValidPriceCur(cur) && cur !== state.priceCur) {
    state.priceCur = cur;
    savePriceCur();
    hideTip();
  }
  syncPriceUI();
}

/** Inline-onclick target (Settings): one of PRICE_KINDS. */
export function setPriceKind(kind) {
  if (PRICE_KINDS.includes(kind) && kind !== state.priceKind) {
    state.priceKind = kind;
    savePriceKind();
    hideTip();
  }
  syncPriceUI();
}

/** Paint every price control from state; the price panel (ui/price-panel.js) follows the event. */
export function syncPriceUI() {
  document.dispatchEvent(new CustomEvent('tcg:price-cur'));
  const press = (b, active) => {
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', active ? 'true' : 'false');
  };
  document.querySelectorAll('.cur-opt').forEach(b => press(b, b.dataset.cur === state.priceCur));

  // Which price: not every market has them all, or calls them the same.
  const row = document.getElementById('price-kind');
  if (!row) return;
  row.hidden = !on();
  if (row.hidden) return;
  const kinds = priceKinds(state.priceCur),
    chosen = kindFor(state.priceCur, state.priceKind);
  row.querySelectorAll('.kind-opt').forEach(b => {
    const kind = kinds[b.dataset.kind];
    b.hidden = !kind;
    if (kind) b.textContent = kind.button;
    press(b, b.dataset.kind === chosen);
  });
  row.querySelector('.theme-grid').classList.toggle('sia-grid', Object.keys(kinds).length === 2);
  row.querySelector('.settings-note').textContent = kinds[chosen].means;
}
