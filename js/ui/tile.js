// =============================================================================
// ui/tile.js — one card tile, the same in all three modes.
//
// Master set, Single set and the True master set popup lay their tiles out differently,
// but a tile itself is one thing: the art over a placeholder, the footer, the ticks it
// shows, and what a click, a right click and the keyboard do to it. What a tick COUNTS
// for (totals, saving) is each mode's own.
//
// A tile is one of two things:
//   · a CARD tile   data-id = card id. data-versions is 'stack' when a click opens the card, to
//                   tick it there (Stacked), or 'rows' when its versions are lines (the list).
//   · a PRINT tile  data-id = `${cardId}#${key}`, data-card = card id, data-print = key.
//                   Split only; there is one for each print of the card.
//
// A mode describes its ticks with a `book`:
//   { cards: Set, prints: Set, keysOf(cardId) → print keys, on: class of a ticked tile }
// =============================================================================

import { onHold, showTip } from './hold.js';
import { LANGUAGES } from '../config.js';
import { state } from '../state.js';
import { artLabel } from '../api/card-image-model.js';
import { viableSources, markBad, markGood } from '../api/img-cache.js';
import { escapeHtml, escapeUrl } from './html.js';
import { el } from './dom.js';
import { applyPrint, clearPrintsOf, printId, printsOf, printUnset, soleVersion, splitPrintId, versionKind } from './prints-model.js';
import { markUnset, mkPrintIcons, mkPrintRows, mkPrintTag, setPrintsOn, syncChips } from './prints-ui.js';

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

/** Why a card that is not the Pokémon's own is in the set: "Seedot and Mew are in the picture". */
export const cameoLine = names => `${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} in the picture`;

let headTemplate = null; // cloned per tile, like the placeholder
/** The row above the picture: the card's number and language. */
function mkHead({ localId, badge, color, opens }) {
  if (!headTemplate) {
    headTemplate = el('div', 'card-head');
    headTemplate.innerHTML =
      '<span class="card-num"></span><span class="lang"></span>' +
      '<button type="button" class="preview-btn" aria-label="Open the large card">Open</button>';
  }
  const f = headTemplate.cloneNode(true);
  if (opens) f.querySelector('.preview-btn').remove(); // a click on the card does it
  f.querySelector('.card-num').textContent = `#${localId}`;
  const lang = f.querySelector('.lang');
  lang.textContent = badge;
  lang.style.background = color;
  return f;
}

/** What else there is to say about a card, under its picture. Nothing for most. */
function mkTags({ note, cameo }) {
  const f = el('div', 'card-tags');
  if (note) {
    const n = el('span', 'card-via', 'copy');
    n.title = note;
    f.append(n);
  }
  if (cameo) {
    const c = el('span', 'card-via', 'cameo');
    c.title = cameoLine(cameo);
    f.append(c);
  }
  return f.childNodes.length ? [f] : [];
}

/**
 * The version line of a tile, on its picture: an icon for each when they are stacked, and the
 * version it stands for when they are split. Null: none is known, or it is just the card.
 */
function versionLine({ view, opens, chips, print, variants }) {
  if (chips) return mkPrintIcons(chips);
  if (print) return mkPrintTag(print);
  const sole = view === 'off' ? null : soleVersion(variants);
  if (opens) return sole?.key ? mkPrintIcons([sole]) : null;
  return sole && view === 'tiles' ? mkPrintTag(sole) : null;
}

/** Is every version a card of its own now? A list has them under their card instead. */
export const versionsSplit = () => state.printView === 'tiles' && !state.listView;

/** Are they icons on their card? Then a click opens every card, whatever versions it has. */
export const versionsStacked = () => state.printView === 'chips' && !state.listView;

/** Fill a line of the list: the picture, the names beside it, and the versions under them. */
function fillRow(tile, { art, name, label, under, labelTitle, head, tags, chips, variants }) {
  const info = el('div', 'row-info'),
    title = el('div', 'card-name', name);
  title.title = labelTitle || name;
  info.append(title);
  const second = under || (label !== name && label);
  if (second) info.append(el('div', 'card-set', second));
  info.append(head, ...tags);
  tile.classList.add('card-row');
  tile.append(art, info, mkPrintRows(chips, state.printView === 'off' ? null : soleVersion(variants)));
}

/** What a tile is to a screen reader and the keyboard, and what a click on it is about. */
function setRole(tile, { opens, list }) {
  if (list) tile.dataset.versions = 'rows';
  else if (opens) tile.dataset.versions = 'stack';
  if (list) {
    tile.setAttribute('role', 'group'); // its lines are the checkboxes
    return;
  }
  // A tick is shown by the art being in colour, which a screen reader cannot see and a
  // keyboard cannot reach: so the tile is a checkbox to both.
  tile.setAttribute('role', tile.dataset.versions ? 'button' : 'checkbox');
  if (tile.dataset.versions) tile.setAttribute('aria-haspopup', 'dialog');
  tile.tabIndex = 0;
}

/** Say whether a tile is ticked: 'true', 'false' or 'mixed'. */
export function setChecked(tile, value) {
  if (tile.getAttribute('role') === 'checkbox') tile.setAttribute('aria-checked', String(value));
}

/**
 * One tile. Its ticks are shown by syncTile, which the caller runs once it is built.
 * @param {object} t
 * @param {string} t.cardId
 * @param {string} t.name @param {string} t.localId @param {string} t.badge @param {string} t.color
 * @param {Element} t.art from mkArt
 * @param {object} [t.variants] the prints the card has
 * @param {object[]} [t.versions] the ones that count here, when those are not all of them (a binder)
 * @param {object} [t.print] the one print this tile stands for (Split)
 * @param {object[]} [t.chips] the prints to give an icon each (Stacked), or a line (the list)
 * @param {boolean} [t.opens] a click opens it; else that is so for a card with several `chips`
 * @param {string} [t.view] another print view than the chosen one, for an example
 * @param {string} [t.under] a second line under it
 * @param {boolean} [t.list] a line of the list, not a tile of the grid
 * @param {string} [t.note] why the card is marked "copy"
 * @param {string[]} [t.cameo] the Pokémon it is in the set for, when it is not their own card
 * @param {string} [t.label] a line under the art, `labelTitle` in full when hovered
 * @param {string} [t.cls]
 */
export function mkTile(t) {
  const { cardId, name, localId, badge, color, art, variants, print, chips, note, cameo, label, labelTitle, under, list, cls = 'card' } = t;
  const { view = state.printView, opens = !list && chips?.length > 1 } = t;
  const tile = el('div', cls + (print ? ' card-print' : ''));
  tile.dataset.view = view;
  tile.dataset.id = print ? printId(cardId, print.key) : cardId;
  tile.dataset.lang = badge;
  if (print) {
    tile.dataset.card = cardId;
    tile.dataset.print = print.key;
  }
  const prints = print ? [print] : t.versions || chips || printsOf(variants);
  setPrintsOn(tile, prints);
  tile.dataset.kinds = [...new Set(prints.map(p => versionKind(p.key)))].join(' ');
  setRole(tile, { opens, list });
  tile.setAttribute('aria-label', `${name} #${localId} ${badge}${print ? `, ${print.label}` : ''}${cameo ? `, ${cameoLine(cameo)}` : ''}`);
  if (list) {
    fillRow(tile, {
      art,
      name,
      label,
      under,
      labelTitle,
      chips,
      variants,
      head: mkHead({ localId, badge, color }),
      tags: mkTags({ note, cameo }),
    });
    return tile;
  }
  tile.append(mkHead({ localId, badge, color, opens }));
  const version = versionLine({ view, opens, chips, print, variants }),
    picks = view === 'off' && prints.length > 0; // then syncPicks may put icons there
  if (picks) tile.dataset.picks = '';
  if (version || picks) {
    // Beside the art, not in it: a missing card's art is dimmed, and a retry empties it.
    const pic = el('div', 'card-pic');
    pic.append(art, ...(version ? [version] : []));
    tile.append(pic);
  } else tile.append(art);
  if (label) {
    const line = el('div', 'card-name', label);
    line.title = labelTitle || label;
    tile.append(line);
  }
  if (under) tile.append(el('div', 'card-set', under));
  tile.append(...mkTags({ note, cameo }));
  return tile;
}

/** You have the card in every version. Only said where versions are counted, and on the card itself. */
export function markComplete(tile, owned) {
  const says = tile.dataset.view !== 'off' && !tile.dataset.print;
  tile.classList.toggle('complete', says && owned && !tile.classList.contains('prints-part') && !tile.classList.contains('prints-unset'));
}

export const cardIdOf = tile => tile.dataset.card || tile.dataset.id;

/** Make one tile show what the book says. */
export function syncTile(tile, { cards, prints, keysOf, on }) {
  const id = tile.dataset.id,
    cardId = cardIdOf(tile),
    isPrint = !!tile.dataset.print;
  const ticked = (isPrint ? prints : cards).has(id);
  tile.classList.toggle(on, ticked);
  setChecked(tile, ticked);
  if (isPrint) markUnset(tile, printUnset(cards, prints, cardId, keysOf(cardId)));
  else syncChips(tile, prints, cardId, keysOf(cardId), ticked);
  markComplete(tile, ticked);
}

/** The tiles that show one card: one, or in the tiles view one for each print. */
export function tilesOfCard(tile) {
  if (!tile.dataset.print || !tile.parentNode) return [tile];
  return [...tile.parentNode.querySelectorAll(`[data-card="${CSS.escape(tile.dataset.card)}"]`)];
}

// ── TICK ALL ──────────────────────────────────────────────────────────────────

/**
 * The versions a card's tile stands for in Tick all; none in Just the card, where only the card
 * counts.
 * @param {((tile:Element) => string[])|null} about while Filters shows some versions only: which
 */
function versionsMeant(tile, keysOf, about) {
  const all = state.printView === 'off' ? [] : keysOf(tile.dataset.id),
    only = about?.(tile);
  return { all, keys: only ? all.filter(k => only.includes(k)) : all };
}

/** Is there nothing left on this tile for Tick all? */
export function isWhole(tile, { cards, prints, keysOf }, about = null) {
  const { id, print } = tile.dataset;
  if (print) return prints.has(id);
  return cards.has(id) && versionsMeant(tile, keysOf, about).keys.every(k => prints.has(printId(id, k)));
}

/** The tiles isWhole says no to, for the stylesheet's own search: fast enough after every tick. */
export const NOT_WHOLE = ':is(:not(.done),.prints-part,.prints-unset)';

/**
 * Tick or untick many tiles, a card with all its versions where those are counted. Unticked
 * cards lose their prints in one pass at the end.
 */
export function tickTiles(tiles, on, { cards, prints, keysOf }, about = null) {
  const dropped = new Set();
  for (const tile of tiles) {
    const { id, print } = tile.dataset;
    if (print) {
      const { cardId, key } = splitPrintId(id);
      if (prints.has(id) !== on) applyPrint(cards, prints, cardId, key, on, keysOf(cardId));
      continue;
    }
    const { all, keys } = versionsMeant(tile, keysOf, about);
    if (on) {
      cards.add(id);
      for (const k of keys) prints.add(printId(id, k));
    } else if (keys.length < all.length) {
      for (const k of keys) if (prints.has(printId(id, k))) applyPrint(cards, prints, id, k, false, all);
    } else {
      cards.delete(id);
      dropped.add(id);
    }
  }
  if (dropped.size) clearPrintsOf(prints, dropped);
}

// ── CLICKS ────────────────────────────────────────────────────────────────────

/**
 * What the mouse and the keyboard do to the tiles in `container`, now and later:
 *   click, Space, Enter   tick the tile's card or print; a stacked card opens instead
 *   a line of the list    tick that version; elsewhere on the row the card opens
 *   right click, holding it, the menu key (hold.js)  open the card, in every view. For the
 *                         keyboard and a screen reader there is a button too, which is only
 *                         seen when it has the focus
 * Every click counts, so two quick ones are a tick and an untick.
 * @param {Element} container
 * @param {string} selector which elements are tiles
 * @param {object} on
 * @param {object} on.book
 * @param {(tile, cardId:string, key:string|null, off?:boolean)=>void} on.toggle a print, or the card (key
 *   null); `off`: only ever untick it
 * @param {(cardId:string, print:string|undefined, ticks:import('./versions.js').Ticks|null)=>void} on.preview
 * @param {(cardId:string) => {prints:object[], sole?:object|null}|null} on.versionsOf what can be
 *   ticked in the open card; null: it can only be looked at
 * @param {string} [on.ask] what the open card asks above its versions
 * @param {boolean} [on.any] a card can be chosen without naming a version
 */
export function onTiles(container, selector, { book, toggle, preview, versionsOf, ask, any }) {
  const tileAt = e => {
    const tile = e.target.closest?.(selector);
    return tile && container.contains(tile) ? tile : null;
  };

  /** What the open card needs, to tick its versions or itself. */
  function ticksOf(tile) {
    const cardId = cardIdOf(tile),
      versions = versionsOf(cardId);
    if (!versions) return null;
    // The page can be drawn again under the window: Japanese sets come in later.
    const now = () => (tile.isConnected ? tile : container.querySelector(`[data-id="${CSS.escape(tile.dataset.id)}"]`) || tile);
    return {
      ...versions,
      ask,
      any,
      isOn: key => book.prints.has(printId(cardId, key)),
      owned: () => book.cards.has(cardId),
      toggle: (key, off) => toggle(now(), cardId, key, off),
    };
  }

  const look = tile => preview(cardIdOf(tile), tile.dataset.print, ticksOf(tile));
  onHold(container, tileAt, look);

  /** @returns {boolean} whether it ticked; else the card opened */
  function press(tile) {
    if (tile.dataset.versions) look(tile);
    else toggle(tile, cardIdOf(tile), tile.dataset.print || null);
    return !tile.dataset.versions;
  }

  container.addEventListener('click', e => {
    const tile = tileAt(e);
    if (!tile) return;
    if (e.target.closest('.preview-btn')) {
      look(tile);
      return;
    }
    const line = e.target.closest('.prow');
    if (line) toggle(tile, cardIdOf(tile), line.dataset.key || null);
    if (line || press(tile)) showTip();
  });

  container.addEventListener('keydown', e => {
    // The tile itself only: a line or the button on it has its own click.
    if ((e.key !== ' ' && e.key !== 'Enter') || !e.target.matches?.(selector)) return;
    e.preventDefault(); // or Space scrolls the page
    press(e.target);
  });
}
