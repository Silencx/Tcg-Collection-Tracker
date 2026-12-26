// =============================================================================
// ui/prices.js — prices on hover and in the preview, and the € / $ switch.
//
// One setting (state.priceCur: 'eur', 'usd' or 'off') and three places to change it: the
// gear panel, the toolbar button and the preview. Every control is a `.cur-opt`, painted
// by syncPriceUI. Off asks TCGdex for nothing.
//
// The hover note is one element for the whole page, driven by listeners on the document:
// the three grids build their own tiles, and thousands of them, so nothing is added per
// tile. A tile says what it is through data-id / data-card / data-print, as it already
// does for ticking. Touch has no hover; there the preview shows the price.
// =============================================================================

import { state, savePriceCur } from '../state.js';
import { isValidPriceCur } from '../config.js';
import { MARKETS, cardPrices, formatPrice, priceRefs, rowsForPrint } from '../api/prices-model.js';
import { getPriceDetail } from '../api/prices.js';
import { el } from './dom.js';

const TILE = '.card[data-id],.tms-popup-card[data-id]';
// Long enough that crossing the grid to tick a card asks for nothing.
const HOVER_MS = 350;
const TIP_ROWS = 6;

const on = () => state.priceCur !== 'off';

// ── ONE CARD'S PRICES AS NODES ────────────────────────────────────────────────

/** What a price does not split, said where it matters: any card that is not English. */
export function languageNote(cardId) {
  if (cardId.startsWith('EN_')) return '';
  return state.priceCur === 'usd' ? 'Price of the English card' : 'One price for all languages of this card';
}

function priceNodes(detail, { cardId, print = null, max = Infinity }) {
  const market = MARKETS[state.priceCur];
  const { rows, updated } = cardPrices(detail, state.priceCur);
  const mine = rowsForPrint(rows, print);
  const priced = mine.filter(r => r.price !== null);
  if (!priced.length) return [el('div', 'price-none', `No ${market.name} price${print ? ' for this print' : ''}`)];

  const out = [];
  const shown = mine.length > max ? priced.slice(0, max) : mine;
  for (const r of shown) {
    const row = el('div', 'price-row');
    row.append(
      el('span', 'price-print', r.labels.join(' / ')),
      el('span', 'price-amount', r.price === null ? 'no price' : formatPrice(r.price, state.priceCur)),
    );
    out.push(row);
    if (r.price !== null && r.sharedWith?.length) {
      out.push(el('div', 'price-note', `${market.name} has one price for this and ${r.sharedWith.join(', ')}`));
    }
  }
  if (shown.length < mine.length) out.push(el('div', 'price-note', `+${mine.length - shown.length} more`));
  const when = updated ? new Date(updated) : null;
  const day = when && !Number.isNaN(when.getTime()) ? when.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
  out.push(el('div', 'price-note', [market.name, day, languageNote(cardId)].filter(Boolean).join(' · ')));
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
 * A card's price in a few words, for a search result: "from €0.12" when its prints differ.
 * @returns {Promise<{text:string, title:string}>} empty when prices are off
 */
export async function priceSummary(cardId, { ownSet = false } = {}) {
  const cur = state.priceCur,
    market = MARKETS[cur]?.name;
  if (!on() || !canPrice({ cardId, ownSet })) return { text: '', title: '' };
  try {
    const { rows } = cardPrices(await getPriceDetail(cardId, { ownSet }), cur);
    const prices = [...new Set(rows.map(r => r.price).filter(p => p !== null))];
    if (!prices.length) return { text: 'No price', title: `No ${market} price` };
    const low = formatPrice(Math.min(...prices), cur);
    return { text: prices.length > 1 ? `from ${low}` : low, title: [market, languageNote(cardId)].filter(Boolean).join(' · ') };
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
  if (!on() || !tile.isConnected || !canPrice(target)) return;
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

function enterTile(tile) {
  if (tile === tipTile) return;
  hideTip();
  if (!tile || !on()) return;
  tipTile = tile;
  tipTimer = setTimeout(() => showTip(tile), HOVER_MS);
}

/** Wire the hover note once, at boot. */
export function initPrices() {
  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    enterTile(e.target.closest?.(TILE) || null);
  });
  document.documentElement.addEventListener('pointerleave', hideTip);
  // Keyboard: the tiles are focusable, so moving to one shows its price as well.
  document.addEventListener('focusin', e => {
    if (e.target.matches?.(TILE) && e.target.matches(':focus-visible')) enterTile(e.target);
  });
  document.addEventListener('focusout', e => {
    if (e.target === tipTile) hideTip();
  });
  // Scrolling the tile away takes its note along. The pointer may still be on a tile then,
  // and the browser says nothing about that, so the next movement looks again. Another
  // panel scrolling (the set list follows the page) is no reason to hide it.
  let scrolled = false;
  document.addEventListener(
    'scroll',
    e => {
      if (!tipTile || !e.target.contains(tipTile)) return;
      hideTip();
      scrolled = true;
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    'pointermove',
    e => {
      if (!scrolled || e.pointerType === 'touch') return;
      scrolled = false;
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
  previewPriceToken = 0;

/**
 * Show a card's prices under the preview.
 * @param {{cardId:string, ownSet?:boolean, print?:string}|null} target `print`: only that one
 */
export function showPreviewPrice(target) {
  previewTarget = target;
  hideTip();
  paintPreviewPrice();
}

function paintPreviewPrice() {
  const box = document.getElementById('preview-price');
  const body = document.getElementById('preview-price-rows');
  if (!box || !body) return;
  const token = ++previewPriceToken;
  box.hidden = !on() || !previewTarget || !canPrice(previewTarget);
  if (!box.hidden) fill(body, previewTarget, () => token === previewPriceToken);
}

// ── THE SWITCH ────────────────────────────────────────────────────────────────

/** Inline-onclick target (gear panel, preview): 'eur', 'usd' or 'off'. */
export function setPriceCur(cur) {
  if (isValidPriceCur(cur) && cur !== state.priceCur) {
    state.priceCur = cur;
    savePriceCur();
    hideTip();
    if (document.getElementById('preview-overlay')?.classList.contains('open')) paintPreviewPrice();
  }
  syncPriceUI();
}

/** Inline-onclick target (More): the other currency. */
export function swapPriceCur() {
  setPriceCur(state.priceCur === 'usd' ? 'eur' : 'usd');
}

/** Paint every price control from state; the set total (ui/set-total.js) follows the event. */
export function syncPriceUI() {
  document.dispatchEvent(new CustomEvent('tcg:price-cur'));
  document.querySelectorAll('.cur-opt').forEach(b => {
    const active = b.dataset.cur === state.priceCur;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  const sw = document.getElementById('btn-price-cur');
  if (!sw) return;
  sw.hidden = !on() || state.appMode === 'dash';
  if (!on()) return;
  const other = state.priceCur === 'usd' ? 'eur' : 'usd';
  sw.textContent = `Show prices in ${MARKETS[other].label}`;
  sw.title = `Point at a card to see its ${MARKETS[state.priceCur].name} price. Click for ${MARKETS[other].label} (${MARKETS[other].name}).`;
}
