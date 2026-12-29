// =============================================================================
// ui/tile.js — one card tile, the same in all three modes.
//
// Master set, Single set and the True master set popup lay their tiles out differently,
// but a tile itself is one thing: the art over a placeholder, the footer, the ticks it
// shows, and what a click, a double click and the keyboard do to it. What a tick COUNTS
// for (totals, saving) is each mode's own.
//
// A tile is one of two things:
//   · a CARD tile   data-id = card id. With several versions, data-versions is 'stack' (an icon
//                   for each) or 'rows' (a line for each, in the list).
//   · a PRINT tile  data-id = `${cardId}#${key}`, data-card = card id, data-print = key.
//                   Split only; there is one for each print of the card.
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
import {
  applyPrint,
  clearPrintsOf,
  printId,
  printsOf,
  printUnset,
  readTicks,
  soleVersion,
  splitPrintId,
  versionKind,
} from './prints-model.js';
import { iconNodes, markUnset, mkPrintIcons, mkPrintRows, mkPrintTag, setPrintsOn, syncChips } from './prints-ui.js';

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

let headTemplate = null; // cloned per tile, like the placeholder
/** The row above the picture: the card's number and language. */
function mkHead({ localId, badge, color, opens }) {
  if (!headTemplate) {
    headTemplate = el('div', 'card-head');
    headTemplate.innerHTML =
      '<span class="card-num"></span><span class="lang"></span>' +
      '<button type="button" class="preview-btn" aria-label="Open the large card">🔍</button>';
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
function mkTags({ variants, note, cameo }) {
  const f = el('div', 'card-tags');
  if (variants) f.innerHTML = variantBadgesHtml(variants);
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
 * The version line of a tile, on its picture. While versions are ticked every card has one:
 * the version it stands for, an icon for each, or soleVersion. Null: versions are off, or
 * none is known.
 */
function versionLine({ chips, print, variants }) {
  if (chips) return mkPrintIcons(chips);
  if (print) return mkPrintTag(print);
  const sole = state.printView === 'tiles' ? soleVersion(variants) : null; // stacked there is nothing to choose
  return sole && mkPrintTag(sole);
}

/** Is every version a card of its own now? A list has them under their card instead. */
export const versionsSplit = () => state.printView === 'tiles' && !state.listView;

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
function setRole(tile, { chips, list }) {
  if (list) tile.dataset.versions = 'rows';
  else if (chips?.length > 1) tile.dataset.versions = 'stack';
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
 * @param {object} [t.variants] the prints to show as badges, or in the version line
 * @param {object} [t.print] the one print this tile stands for (Split)
 * @param {object[]} [t.chips] the prints to give an icon each (Stack), or a line (the list)
 * @param {string} [t.under] a second line under it
 * @param {boolean} [t.list] a line of the list, not a tile of the grid
 * @param {string} [t.note] why the card is marked "copy"
 * @param {string[]} [t.cameo] the Pokémon it is in the set for, when it is not their own card
 * @param {string} [t.label] a line under the art, `labelTitle` in full when hovered
 * @param {string} [t.cls]
 */
export function mkTile(t) {
  const { cardId, name, localId, badge, color, art, variants, print, chips, note, cameo, label, labelTitle, under, list, cls = 'card' } = t;
  const tile = el('div', cls + (print ? ' card-print' : ''));
  tile.dataset.id = print ? printId(cardId, print.key) : cardId;
  tile.dataset.lang = badge;
  if (print) {
    tile.dataset.card = cardId;
    tile.dataset.print = print.key;
  }
  const prints = print ? [print] : chips || printsOf(variants);
  setPrintsOn(tile, prints);
  tile.dataset.kinds = [...new Set(prints.map(p => versionKind(p.key)))].join(' ');
  setRole(tile, { chips, list });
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
  tile.append(mkHead({ localId, badge, color, opens: chips?.length > 1 }));
  const version = versionLine({ chips, print, variants });
  if (version) {
    // Beside the art, not in it: a missing card's art is dimmed, and a retry empties it.
    const pic = el('div', 'card-pic');
    pic.append(art, version);
    tile.append(pic);
  } else tile.append(art);
  if (label) {
    const line = el('div', 'card-name', label);
    line.title = labelTitle || label;
    tile.append(line);
  }
  if (under) tile.append(el('div', 'card-set', under));
  // Icons and names say what the badges do while versions are off.
  tile.append(...mkTags({ note, cameo, variants: state.printView === 'off' ? variants : null }));
  return tile;
}

/** You have the card in every version. Only said while there are versions, and on the card itself. */
export function markComplete(tile, owned) {
  const says = state.printView !== 'off' && !tile.dataset.print;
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
 *   click, Space, Enter   tick the tile's card or print; on a card with several versions open
 *                         them, in the preview (versions.js)
 *   a line of the list    tick that version; elsewhere on the row the preview opens
 *   holding it (hold.js), a double click or a version badge  open the preview; for the keyboard and a
 *                         screen reader there is a button, which is only seen when it has the focus
 * A double click is not told apart by delaying the first one, since ticking hundreds of
 * tiles is the core of the app. So the first click ticks, and the double click puts the
 * card back as it was.
 * @param {Element} container
 * @param {string} selector which elements are tiles
 * @param {object} on
 * @param {object} on.book
 * @param {(tile, cardId:string, key:string|null, off?:boolean)=>void} on.toggle a print, or the card (key
 *   null); `off`: only ever untick it
 * @param {(tile, cardId:string, ticks:object)=>void} on.restore
 * @param {(cardId:string, key:string|undefined)=>void} [on.preview] without it a tile cannot be opened
 * @param {string} [on.ask] what the preview asks above a card's versions
 * @param {boolean} [on.any] a card can be chosen without naming a version
 */
export function onTiles(container, selector, { book, toggle, restore, preview = null, ask, any }) {
  let before = null;
  const tileAt = e => {
    const tile = e.target.closest?.(selector);
    return tile && container.contains(tile) ? tile : null;
  };
  const look = tile => preview?.(cardIdOf(tile), tile.dataset.print, ticksOf(tile));
  if (preview) onHold(container, tileAt, look);
  const toggleTile = tile => toggle(tile, cardIdOf(tile), tile.dataset.print || null);

  /** A card with several versions: what the preview needs to tick them. */
  function ticksOf(tile) {
    if (!tile.dataset.versions || iconNodes(tile).length < 2) return null;
    // The page can be drawn again under the window: Japanese sets come in later.
    const now = () =>
      tile.isConnected ? tile : container.querySelector(`[data-id="${CSS.escape(tile.dataset.id)}"][data-versions]`) || tile;
    return { tile: now, ask, any, toggle: (key, off) => toggle(now(), cardIdOf(tile), key, off) };
  }

  /** @returns {boolean} false: the card has one version, so a click ticks it */
  function opened(tile) {
    if (tile.dataset.versions) look(tile);
    return !!tile.dataset.versions;
  }

  container.addEventListener('click', e => {
    const tile = tileAt(e);
    if (!tile) return;
    const cardId = cardIdOf(tile);
    if (e.target.closest('.preview-btn, .vbadges')) {
      look(tile);
      return;
    }
    if (e.detail > 1) return; // the second click of a double click
    const line = e.target.closest('.prow');
    if (line) {
      toggle(tile, cardId, line.dataset.key || null);
      return;
    }
    if (opened(tile)) return;
    before = { cardId, ticks: readTicks(book.cards, book.prints, cardId), places: state.lastPlaces };
    toggleTile(tile);
  });

  container.addEventListener('dblclick', e => {
    const tile = tileAt(e);
    if (!tile || tile.dataset.versions || e.target.closest('.preview-btn, .vbadges, .img-retry-btn')) return;
    const cardId = cardIdOf(tile);
    if (before?.cardId === cardId) {
      restore(tile, cardId, before.ticks);
      restorePlaces(before.places); // a look at a card is not a tick
    }
    look(tile);
  });

  container.addEventListener('keydown', e => {
    // The tile itself only: a line or the 🔍 on it is a button, with its own click.
    if ((e.key !== ' ' && e.key !== 'Enter') || !e.target.matches?.(selector)) return;
    e.preventDefault(); // or Space scrolls the page
    if (!opened(e.target)) toggleTile(e.target);
  });
}
