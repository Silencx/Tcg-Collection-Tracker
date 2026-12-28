// =============================================================================
// ui/tile.js — one card tile, the same in all three modes.
//
// Master set, Single set and the True master set popup lay their tiles out differently,
// but a tile itself is one thing: the art over a placeholder, the footer, the ticks it
// shows, and what a click, a double click and the keyboard do to it. What a tick COUNTS
// for (totals, saving) is each mode's own.
//
// A tile is one of two things:
//   · a CARD tile   data-id = card id. In the chips view it carries a .pchips row.
//   · a PRINT tile  data-id = `${cardId}#${key}`, data-card = card id, data-print = key.
//                   Tiles view only; there is one for each print of the card.
//
// A mode describes its ticks with a `book`:
//   { cards: Set, prints: Set, keysOf(cardId) → print keys, on: class of a ticked tile }
// =============================================================================

import { onHold } from './hold.js';
import { LANGUAGES } from '../config.js';
import { state, restorePlaces } from '../state.js';
import { artLabel } from '../api/card-image-model.js';
import { viableSources, markBad, markGood } from '../api/img-cache.js';
import { variantBadges, printsSummary } from '../api/variants.js';
import { escapeHtml, escapeUrl } from './html.js';
import { el } from './dom.js';
import { applyPrint, clearPrintsOf, printId, printUnset, readTicks, soleVersion, splitPrintId } from './prints-model.js';
import { markUnset, mkPrintChips, mkPrintTag, syncChips } from './prints-ui.js';

export const JP_LANG = { badge: 'JP', color: '#4527a0' };

export function langColor(badge) {
  return ([...LANGUAGES, JP_LANG].find(l => l.badge === badge) || {}).color || '#555';
}

// ── PLACEHOLDER ───────────────────────────────────────────────────────────────

/**
 * The stand-in card as an HTML STRING, because the print sheets embed the same markup in
 * the documents they write. Every value is remote or typed by the user, so each is escaped
 * here: this is the choke point for the grids and for print.
 */
export function buildPlaceholderHTML(symSrc, badge, bColor, cardName, nativeName, setName, localId) {
  const symUrl = escapeUrl(symSrc);
  const sym = symUrl ? `<img class="cp-symbol" src="${symUrl}" alt="" onerror="this.style.display='none'">` : '';
  const nat = nativeName ? `<span class="cp-native">${escapeHtml(nativeName)}</span>` : '';
  return `<div class="custom-placeholder">${sym}<span class="cp-lang" style="background:${escapeHtml(bColor)}">${escapeHtml(badge)}</span><span class="cp-name">${escapeHtml(cardName)}</span>${nat}<span class="cp-set">${escapeHtml(setName)}</span><span class="cp-num">#${escapeHtml(localId)}</span></div>`;
}

// Parsed once and cloned per card: a popular Pokémon has tens of thousands of tiles. The
// template comes from the function above, so the two cannot drift. Its dummy symbol must
// pass escapeUrl AND load: one that fails would run the onerror on the template, and
// every clone would inherit the hidden style.
const DUMMY_SYMBOL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
let phTemplate = null;

/** @param {{symSrc, badge, color, name, native, setName, localId}} c */
function mkPlaceholder({ symSrc, badge, color, name, native, setName, localId }) {
  if (!phTemplate) {
    const holder = el('div');
    holder.innerHTML = buildPlaceholderHTML(DUMMY_SYMBOL, 'X', '#000', 'n', 'n', 's', '0');
    phTemplate = holder.firstElementChild;
  }
  const ph = phTemplate.cloneNode(true);
  const sym = ph.querySelector('.cp-symbol'),
    symUrl = escapeUrl(symSrc);
  if (symUrl) {
    sym.src = symUrl;
    sym.removeAttribute('style');
  } else sym.remove();
  const lang = ph.querySelector('.cp-lang');
  lang.style.background = color;
  lang.textContent = badge;
  ph.querySelector('.cp-name').textContent = name;
  const nat = ph.querySelector('.cp-native');
  if (native) nat.textContent = native;
  else nat.remove();
  ph.querySelector('.cp-set').textContent = setName;
  ph.querySelector('.cp-num').textContent = `#${localId}`;
  return ph;
}

// ── ART ───────────────────────────────────────────────────────────────────────

/**
 * The art of one card: the placeholder at once, and the first of `sources` that loads
 * underneath it. So a card without a scan never shows an empty box.
 *
 * The PLACEHOLDER is what floats (.ph-over); the image keeps its normal place, where its
 * width and aspect-ratio reserve the box and loading="lazy" works.
 *
 * A URL that failed before is skipped without a request (img-cache.js). Once all have
 * failed, a retry button asks for them again.
 * @param {{symSrc, badge, color, name, native, setName, localId}} card
 * @param {(string|null)[]} sources
 * @param {(src:string)=>void} [onGood] told which source loaded
 */
export function mkArt(card, sources, onGood) {
  const wrap = el('div', 'img-wrap');
  const all = sources.filter(Boolean);

  function load(recheck) {
    const ph = mkPlaceholder(card);
    wrap.replaceChildren(ph);
    const tries = recheck ? all : viableSources(all);
    if (tries.length) tryNext(tries, ph);
    else if (all.length) addRetry(ph);
  }

  function tryNext([src, ...rest], ph) {
    ph.classList.add('ph-over');
    const img = el('img', 'card-img');
    // Hundreds of tiles must not compete with the page's own requests.
    img.loading = 'lazy';
    img.decoding = 'async';
    img.fetchPriority = 'low';
    img.alt = `${card.name} #${card.localId} ${card.badge}`;
    img.onload = () => {
      ph.remove();
      markGood(src);
      markArt(wrap, src, card.badge);
      onGood?.(src);
    };
    img.onerror = () => {
      img.remove();
      markBad(src);
      if (rest.length) {
        tryNext(rest, ph);
        return;
      }
      ph.classList.remove('ph-over');
      addRetry(ph);
    };
    img.src = src;
    wrap.appendChild(img);
  }

  function addRetry(ph) {
    const btn = el('button', 'img-retry-btn', '↺ retry');
    btn.type = 'button';
    btn.addEventListener('click', e => {
      e.stopPropagation();
      load(true);
    });
    ph.appendChild(btn);
  }

  load(false);
  return wrap;
}

/** Say so on the tile when the scan that loaded is another language's ("EN art"). */
function markArt(wrap, src, badge) {
  const label = artLabel(src, badge);
  if (!label) return;
  const tag = el('span', 'art-tag', label);
  tag.title = `No ${badge} scan yet, so this is the same card's ${label.replace(' art', '')} one`;
  wrap.appendChild(tag);
}

// ── TILE ──────────────────────────────────────────────────────────────────────

/** Badges for the prints a card has (api/variants.js). A normal print gets none. */
function variantBadgesHtml(v) {
  const b = variantBadges(v);
  if (!b.length) return '';
  const all = printsSummary(v);
  return (
    `<span class="vbadges"${all ? ` title="${escapeHtml(all)}"` : ''}>` +
    b
      .map(x => `<span class="vbadge${x.inferred ? ' vbadge-inferred' : ''}" title="${escapeHtml(x.title)}">${escapeHtml(x.text)}</span>`)
      .join('') +
    '</span>'
  );
}

/** Why a card that is not the Pokémon's own is in the set: "Seedot and Mew are in the picture". */
export const cameoLine = names => `${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} in the picture`;

let footerTemplate = null; // cloned per tile, like the placeholder
function mkFooter({ localId, badge, color, variants, note, cameo }) {
  if (!footerTemplate) {
    footerTemplate = el('div', 'card-footer');
    footerTemplate.innerHTML =
      '<span class="card-num"></span><span class="lang"></span>' +
      '<button type="button" class="preview-btn" title="Preview (or double-click the card)" aria-label="Preview">🔍</button>';
  }
  const f = footerTemplate.cloneNode(true);
  f.querySelector('.card-num').textContent = `#${localId}`;
  const lang = f.querySelector('.lang');
  lang.textContent = badge;
  lang.style.background = color;
  if (variants) lang.insertAdjacentHTML('beforebegin', variantBadgesHtml(variants));
  if (note) {
    const n = el('span', 'card-via', 'copy');
    n.title = note;
    lang.before(n);
  }
  if (cameo) {
    const c = el('span', 'card-via', 'cameo');
    c.title = cameoLine(cameo);
    lang.before(c);
  }
  return f;
}

/**
 * The version line of a tile, above its number. While versions are ticked every card has one:
 * the version it stands for, a button for each, or soleVersion. Null: versions are off, or
 * none is known.
 */
function versionLine({ chips, print, variants }) {
  if (chips) return mkPrintChips(chips);
  if (print) return mkPrintTag(print);
  const sole = state.printView === 'off' ? null : soleVersion(variants);
  return sole && mkPrintTag(sole);
}

/**
 * One tile. Its ticks are shown by syncTile, which the caller runs once it is built.
 * @param {object} t
 * @param {string} t.cardId
 * @param {string} t.name @param {string} t.localId @param {string} t.badge @param {string} t.color
 * @param {Element} t.art from mkArt
 * @param {object} [t.variants] the prints to show as badges, or in the version line
 * @param {object} [t.print] the one print this tile stands for (tiles view)
 * @param {object[]} [t.chips] the prints to give a chip each (chips view)
 * @param {string} [t.note] why the card is marked "copy"
 * @param {string[]} [t.cameo] the Pokémon it is in the set for, when it is not their own card
 * @param {string} [t.label] a line under the art, `labelTitle` in full when hovered
 * @param {string} [t.cls]
 */
export function mkTile({ cardId, name, localId, badge, color, art, variants, print, chips, note, cameo, label, labelTitle, cls = 'card' }) {
  const tile = el('div', cls + (print ? ' card-print' : ''));
  tile.dataset.id = print ? printId(cardId, print.key) : cardId;
  tile.dataset.lang = badge;
  if (print) {
    tile.dataset.card = cardId;
    tile.dataset.print = print.key;
  }
  // A tick is shown by the art being in colour, which a screen reader cannot see and a
  // keyboard cannot reach: so the tile is a checkbox to both.
  tile.setAttribute('role', 'checkbox');
  tile.tabIndex = 0;
  tile.setAttribute('aria-label', `${name} #${localId} ${badge}${print ? `, ${print.label}` : ''}${cameo ? `, ${cameoLine(cameo)}` : ''}`);
  tile.append(art);
  if (label) {
    const line = el('div', 'card-name', label);
    line.title = labelTitle || label;
    tile.append(line);
  }
  const version = versionLine({ chips, print, variants });
  if (version) tile.append(version);
  // The version line says what the badges did.
  tile.append(mkFooter({ localId, badge, color, note, cameo, variants: version ? null : variants }));
  return tile;
}

export const cardIdOf = tile => tile.dataset.card || tile.dataset.id;

/** Make one tile show what the book says. */
export function syncTile(tile, { cards, prints, keysOf, on }) {
  const id = tile.dataset.id,
    cardId = cardIdOf(tile),
    isPrint = !!tile.dataset.print;
  const ticked = (isPrint ? prints : cards).has(id);
  tile.classList.toggle(on, ticked);
  tile.setAttribute('aria-checked', String(ticked));
  if (isPrint) markUnset(tile, printUnset(cards, prints, cardId, keysOf(cardId)));
  else syncChips(tile, prints, cardId, keysOf(cardId), ticked);
}

/** The tiles that show one card: one, or in the tiles view one for each print. */
export function tilesOfCard(tile) {
  if (!tile.dataset.print || !tile.parentNode) return [tile];
  return [...tile.parentNode.querySelectorAll(`[data-card="${CSS.escape(tile.dataset.card)}"]`)];
}

/** Tick or untick many tiles. Unticked cards lose their prints in one pass at the end. */
export function tickTiles(tiles, on, { cards, prints, keysOf }) {
  const dropped = new Set();
  for (const {
    dataset: { id, print },
  } of tiles) {
    if (print) {
      const { cardId, key } = splitPrintId(id);
      if (prints.has(id) !== on) applyPrint(cards, prints, cardId, key, on, keysOf(cardId));
    } else if (on) cards.add(id);
    else {
      cards.delete(id);
      dropped.add(id);
    }
  }
  if (dropped.size) clearPrintsOf(prints, dropped);
}

/**
 * What the mouse and the keyboard do to the tiles in `container`, now and later:
 *   click, Space, Enter   tick the tile's card or print
 *   a chip                tick that print, never the card under it
 *   🔍, a version badge or a double click  open the preview; on a touch screen, holding the tile (hold.js)
 * A double click is not told apart by delaying the first one, since ticking hundreds of
 * tiles is the core of the app. So the first click ticks, and the double click puts the
 * card back as it was.
 * @param {Element} container
 * @param {string} selector which elements are tiles
 * @param {object} on
 * @param {object} on.book
 * @param {(tile, cardId:string, key:string|null)=>void} on.toggle a print, or the card (key null)
 * @param {(tile, cardId:string, ticks:object)=>void} on.restore
 * @param {(cardId:string, key:string|undefined)=>void} [on.preview] without it a tile cannot be opened
 */
export function onTiles(container, selector, { book, toggle, restore, preview = null }) {
  let before = null;
  const tileAt = e => {
    const tile = e.target.closest?.(selector);
    return tile && container.contains(tile) ? tile : null;
  };
  if (preview) onHold(container, tileAt, tile => preview(cardIdOf(tile), tile.dataset.print));
  const toggleTile = tile => toggle(tile, cardIdOf(tile), tile.dataset.print || null);

  container.addEventListener('click', e => {
    const tile = tileAt(e);
    if (!tile) return;
    const cardId = cardIdOf(tile);
    if (e.target.closest('.preview-btn, .vbadges')) {
      preview?.(cardId, tile.dataset.print);
      return;
    }
    if (e.detail > 1) return; // the second click of a double click
    const chip = e.target.closest('.pchip');
    if (chip) {
      toggle(tile, cardId, chip.dataset.key);
      return;
    }
    before = { cardId, ticks: readTicks(book.cards, book.prints, cardId), places: state.lastPlaces };
    toggleTile(tile);
  });

  container.addEventListener('dblclick', e => {
    const tile = tileAt(e);
    if (!tile || e.target.closest('.preview-btn, .vbadges, .img-retry-btn, .pchip')) return;
    const cardId = cardIdOf(tile);
    if (before?.cardId === cardId) {
      restore(tile, cardId, before.ticks);
      restorePlaces(before.places); // a look at a card is not a tick
    }
    preview?.(cardId, tile.dataset.print);
  });

  container.addEventListener('keydown', e => {
    // The tile itself only: a chip or the 🔍 on it is a button, with its own click.
    if ((e.key !== ' ' && e.key !== 'Enter') || !e.target.matches?.(selector)) return;
    e.preventDefault(); // or Space scrolls the page
    toggleTile(e.target);
  });
}
