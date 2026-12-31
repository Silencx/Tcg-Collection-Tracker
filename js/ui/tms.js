// =============================================================================
// ui/tms.js — "Add cards" of My binder: the Pokémon browser and, per Pokémon, the popup in
// which a click chooses a card or takes it out. The binder itself is binder.js, which uses
// the card lists loaded here.
//
// The popup's cards come through the same paths as Master Set — the router for the
// TCGdex languages, api/jp-source.js for Japanese — so ids match across the two modes.
// Each Pokémon's built card list is cached in state.tmsPokeCache (persisted).
// =============================================================================

import * as storage from '../storage.js';
import { binderIds, binderName } from '../binders.js';
import { msetIds } from '../msets.js';
import {
  state,
  msetOf,
  binderPlace,
  binderTicks,
  chosenAnywhere,
  rememberPlace,
  saveTms,
  saveTmsOwned,
  saveTmsFilter,
  saveTmsCache,
  settleTmsOwned,
  tmsOwnedKnown,
} from '../state.js';
import { LANGUAGES, BADGE_ORDER, DIGITAL_SERIES, TMS_CACHE_TTL, TMSFILTERSTORE } from '../config.js';
import { hasTile, mirrorTileId, mirrorLangs } from './mirror-model.js';
import { limitlessJpUrl, tcgdexSymbolUrl, tcgdexSerieSegment } from '../api/images.js';
import { tcgdexCardBase, isMisfiledCdnUrl, standInBase, hostedEnKey, savedCardSources } from '../api/card-image-model.js';
import { asianArt, getAsianCards } from '../api/asian-source.js';
import { router } from '../api/router.js';
import { imgMeta } from '../api/img-cache.js';
import { loadImageIndex, localImage } from '../api/local-images.js';
import { getJpCards } from '../api/jp-source.js';
import { jpImageKeyFor } from '../api/jp-model.js';
import { JP_LANG, langColor, mkTile, mkArt, syncTile, tilesOfCard, onTiles } from './tile.js';
import { openPreview } from './preview.js';
import { enterDialog, leaveDialog } from './dialog.js';
import { tapWord } from './dom.js';
import { bulkTicks, takeBack } from './undo.js';
import { binderCount, changeChosen } from './binder-model.js';
import { catalogGens } from '../api/species-model.js';
import { countVersions } from '../api/versions-model.js';
import { noteVersions } from './versions-notice.js';
import { OTHER_LANGUAGE, findPokes, tileNames } from './poke-names.js';
import { printsOf, tracksPrints, printId, applyPrint, applyCard, clearPrintsOf, writeTicks } from './prints-model.js';

// Which languages' tiles on an English card get art, and which a placeholder.
const TILE_LANGS = mirrorLangs();

// Per-print tracking in the popup: TMS card id → its prints, for the open Pokémon's cards
// that have two or more. Rebuilt by renderTmsPopupCards. In this mode a print is a binder
// SLOT to include, exactly as a card is — the three rules in prints-model.js are the same.
const popupPrints = new Map();
const popupKeys = id => (popupPrints.get(id) || []).map(p => p.key);

/** What you have, of the cards you chose. */
export const ownedLists = {
  get cards() {
    return state.tmsOwned;
  },
  get prints() {
    return state.tmsOwnedPrints;
  },
};

/** What you chose, for tile.js, undo.js and binder-model.js. */
export const chosenBook = {
  get cards() {
    return state.tmsIncluded;
  },
  get prints() {
    return state.tmsPrints;
  },
  owned: ownedLists,
  keysOf: popupKeys,
  on: 'tms-in',
};
const book = chosenBook;

/** One binder's lists for undo.js: still this one's when another binder is open by then. */
export function binderBook(id = state.bdId) {
  const { cards, prints, owned } = binderTicks(id);
  return { binder: id, cards, prints, owned: { cards: owned.cards, prints: owned.prints }, words: ['added', 'removed'] };
}

/** Its name in a sentence. */
export const binderLabel = (id = state.bdId) => (binderIds().length > 1 ? `“${binderName(id)}”` : binderName(id));

/**
 * Change what is chosen. A first card in an empty binder settles that nothing is owned yet:
 * the notice about ticks from before that (binder.js) is not for a new binder.
 */
function choose(mutate, id = state.bdId) {
  const lists = binderBook(id),
    wasEmpty = !lists.cards.size;
  changeChosen(lists, mutate);
  if (wasEmpty && lists.cards.size && !tmsOwnedKnown(id)) settleTmsOwned(id);
}

/** The same with an undo, for many cards or for one you had. @returns {object|null} for takeBack */
export const chooseWithUndo = (mutate, id = state.bdId) =>
  bulkTicks(
    binderBook(id),
    binderLabel(id),
    () => saveChosen(id),
    () => choose(mutate, id),
  );

/** A chosen card's data and its Pokémon; `c` is undefined while that Pokémon's list is not loaded. */
export function tmsCard(id) {
  const poke = state._tmsCardPokemon.get(id);
  return { poke, c: state.tmsPokeCache.get(poke)?.find(x => x.id === id) };
}

function tmsCountForPoke(pokeName) {
  let n = 0;
  state.tmsIncluded.forEach(id => {
    if (state._tmsCardPokemon.get(id) === pokeName) n++;
  });
  return n;
}

/**
 * pokeName → number of included cards, built in ONE pass over tmsIncluded.
 *
 * The grid render needs a count for each of up to ~1,000 tiles, and
 * tmsCountForPoke walks the whole of tmsIncluded every time it is called — so
 * the render was O(tiles × includes). One shared map makes it O(tiles + includes).
 */
function tmsCountsByPoke() {
  const counts = new Map();
  state.tmsIncluded.forEach(id => {
    const poke = state._tmsCardPokemon.get(id);
    if (poke) counts.set(poke, (counts.get(poke) || 0) + 1);
  });
  return counts;
}

// Pending search debounce, at module scope so a full re-render can cancel a
// keystroke that is still in flight against the old (now discarded) input.
let tmsSearchTimer = null;
let goBack = () => {}; // to the binder; it imports this module, so it hands this over

// ── TMS: Render the Pokémon catalog browser ───────────────────────────────────
/** @param {() => void} [back] what "‹ My binder" does */
function renderTMS(back = goBack) {
  const app = document.getElementById('tms-app');
  if (!app) return;
  goBack = back;
  clearTimeout(tmsSearchTimer);
  app.innerHTML = '';

  // Generation filter and search, in this mode's bar so they stay in view.
  const bar = document.getElementById('tms-filter-bar');
  bar.textContent = '';
  const genDiv = document.createElement('div');
  genDiv.className = 'tms-gen-filter';
  // One button per generation the catalogue holds, so a new generation in data/species.json
  // gets its button without a code change.
  [0, ...catalogGens(state.speciesCatalog)].forEach(g => {
    const lbl = g ? `Gen ${g}` : 'All';
    const btn = document.createElement('button');
    btn.className = 'tms-gen-btn' + (state.tmsGenFilter === g ? ' active' : '');
    btn.textContent = lbl;
    btn.onclick = () => {
      state.tmsGenFilter = g;
      genDiv.querySelectorAll('.tms-gen-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderTmsGrid();
    };
    genDiv.appendChild(btn);
  });
  const srch = document.createElement('input');
  srch.type = 'text';
  srch.className = 'tms-search';
  srch.placeholder = 'Search Pokémon…';
  srch.setAttribute('aria-label', 'Search Pokémon');
  srch.value = state.tmsSearchQ;
  // Grid-only re-render, debounced. This used to call renderTMS(), which wipes
  // #tms-app — destroying the very input being typed into, so focus and caret
  // were lost after each character and the field could not hold a whole word.
  // 120ms is long enough that a fast typist filters the ~1,000-tile catalog once
  // instead of once per keystroke, short enough to still feel immediate.
  srch.oninput = e => {
    const q = e.target.value.trim().toLowerCase();
    clearTimeout(tmsSearchTimer);
    tmsSearchTimer = setTimeout(() => {
      state.tmsSearchQ = q;
      renderTmsGrid();
    }, 120);
  };
  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'bar-btn';
  backBtn.id = 'binder-back';
  backBtn.textContent = `‹ ${binderName(state.bdId)}`;
  backBtn.onclick = () => goBack();
  bar.append(backBtn, srch, genDiv);

  // NO "Global language" ROW HERE, DELIBERATELY.
  //
  // It was 26 buttons (+EN −EN +DE −DE … for twelve languages plus JP) sitting between
  // the toolbar and the grid, and it only ever acted on state.tmsPokeCache — the Pokémon
  // whose popup you had ALREADY opened this session. So "+ DE" looked like a catalogue-
  // wide switch and was in fact a bulk edit of an invisible, order-dependent subset.
  //
  // The same job, scoped to something the user can see, is already in the popup: its
  // language pills plus "+ Add all shown" / "− Remove all shown".

  // Pokémon grid — an empty shell here; renderTmsGrid fills it and is the only
  // thing search and the gen filter need to re-run.
  const grid = document.createElement('div');
  grid.className = 'tms-poke-grid';
  grid.id = 'tms-poke-grid';
  app.appendChild(grid);
  renderTmsGrid();
  _updateTmsStats();
}

// Re-render ONLY the Pokémon tiles, leaving the toolbar (and therefore the
// focused search input) untouched.
function renderTmsGrid() {
  const grid = document.getElementById('tms-poke-grid');
  if (!grid) return;
  grid.innerHTML = '';

  const filtered = findPokes(state.tmsSearchQ, state.tmsGenFilter);
  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'tms-no-results';
    empty.textContent = 'No Pokémon match the current filter.';
    grid.appendChild(empty);
  }
  if (filtered[0]?.via) {
    const other = document.createElement('div');
    other.className = 'tms-other';
    other.textContent = OTHER_LANGUAGE;
    grid.appendChild(other);
  }
  const counts = tmsCountsByPoke(); // one pass, shared by every tile below
  filtered.forEach(p => {
    const cnt = counts.get(p.name) || 0;
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tms-poke-tile' + (cnt > 0 ? ' has-cards' : '');
    tile.dataset.pokeName = p.name;
    const dexEl = document.createElement('div');
    dexEl.className = 'tms-poke-dex';
    dexEl.textContent = '#' + String(p.dex).padStart(3, '0');
    const nameEl = document.createElement('div');
    nameEl.className = 'tms-poke-name';
    const { label, also } = tileNames(p);
    nameEl.textContent = label;
    tile.appendChild(dexEl);
    tile.appendChild(nameEl);
    if (also) {
      const alsoEl = document.createElement('div');
      alsoEl.className = 'tms-poke-also';
      alsoEl.textContent = also;
      tile.appendChild(alsoEl);
    }
    if (cnt > 0) {
      const cntEl = document.createElement('div');
      cntEl.className = 'tms-poke-count';
      cntEl.textContent = `${cnt} card${cnt === 1 ? '' : 's'}`;
      tile.appendChild(cntEl);
    }
    tile.onclick = () => openTmsPopup(p.name);
    grid.appendChild(tile);
  });
}

document.addEventListener('tcg:poke-names', renderTmsGrid); // Settings opens over this page

/** Until you choose, the popup shows the languages you collect in elsewhere. */
function startLanguages() {
  if (storage.has(TMSFILTERSTORE)) return;
  const picked = LANGUAGES.find(l => l.code === state.ssPickerLang)?.badge || 'EN';
  state.tmsActiveLangs = new Set([picked, ...msetIds().flatMap(id => msetOf(id).langs)]);
}

function showTmsPopup(pokeName, cards) {
  const body = document.getElementById('tms-popup-body'),
    y = body.scrollTop;
  state._tmsPopupAllCards = cards;
  renderTmsPopup(pokeName);
  body.scrollTop = y;
}

// ── TMS: Open popup for a Pokémon ─────────────────────────────────────────────
async function openTmsPopup(pokeName) {
  state._tmsOpenPoke = pokeName;
  startLanguages();
  const overlay = document.getElementById('tms-overlay');
  const titleEl = document.getElementById('tms-popup-title');
  const subEl = document.getElementById('tms-popup-sub');
  const toolbar = document.getElementById('tms-popup-toolbar');
  const body = document.getElementById('tms-popup-body');
  titleEl.textContent = pokeName;
  subEl.textContent = 'Loading cards…';
  toolbar.innerHTML = '';
  body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--c-text-muted);font-size:11px">Fetching card data…</div>';
  overlay.classList.add('open');
  enterDialog(document.getElementById('tms-popup'), closeTmsPopup);
  try {
    // The hosted-image manifest never rejects; it is read at RENDER time (see
    // renderTmsPopupCards) so entries already in the persisted TMS cache pick it up too.
    // A saved list that only lacks versions is shown at once, while they are asked again.
    const saved = state.tmsNoVersions.has(pokeName) && state.tmsPokeCache.get(pokeName);
    const loading = fetchTmsCardsForPoke(pokeName);
    loading.catch(() => {}); // it is awaited below, after the pictures
    await loadImageIndex();
    if (saved && state._tmsOpenPoke === pokeName) showTmsPopup(pokeName, saved);
    const cards = await loading;
    if (state._tmsOpenPoke !== pokeName) return; // closed, or another Pokémon opened meanwhile
    if (saved && countVersions(cards) === countVersions(saved)) return; // nothing new to draw
    showTmsPopup(pokeName, cards);
  } catch (e) {
    if (state._tmsOpenPoke !== pokeName) return;
    console.warn('[tms] card list failed:', e.message);
    subEl.textContent = 'Could not load the cards.';
    body.textContent = '';
    const retry = document.createElement('button');
    retry.className = 'banner-retry-btn';
    retry.textContent = '↺ Retry';
    retry.onclick = () => openTmsPopup(pokeName);
    body.appendChild(retry);
  }
}

// ── TMS: Fetch card data for one Pokémon ─────────────────────────────────────
function firstOfEach(rows) {
  const seen = new Set();
  return rows.filter(r => !seen.has(r.id) && seen.add(r.id));
}

/**
 * What a saved list was made with. 1: European cards only where they were printed.
 * 2: the Asian cards as well. An older list is read again.
 */
const LIST_RULES = 2;

/** The English-numbered cards, once for each language they were printed in. */
async function mirrorCards(rows, pokeName) {
  const list = firstOfEach(rows.filter(c => typeof c?.id === 'string' && c.id.includes('-')));
  const setOf = id => id.slice(0, id.lastIndexOf('-'));
  const meta = await router.getSetMeta({ setIds: [...new Set(list.map(c => setOf(c.id)))] }).catch(() => ({}));
  return list.flatMap(c => {
    const setId = setOf(c.id),
      localId = c.id.slice(setId.length + 1);
    // The set's real CDN segment from data/sets.json's setSeries, not a slice of its id.
    const serie = tcgdexSerieSegment(setId, meta.setSeries);
    const shared = {
      pokeName,
      setId,
      setName: meta.names?.en?.[setId] || setId,
      releaseDate: meta.dates?.[setId] || '1999/01/01',
      localId,
      symSrc: meta.symbols?.[setId] || tcgdexSymbolUrl(serie, setId),
      serie,
      rules: LIST_RULES,
    };
    const has = lang => hasTile(lang, setId, localId, meta.names, chosenAnywhere);
    const tile = lang => ({ id: mirrorTileId(lang, c.id), ...shared, lang: lang.badge, langColor: lang.color });
    return [
      ...TILE_LANGS.art.filter(has).map(lang => {
        // The CDN folder, not lang.code: TW art lives under zh-tw (card-image-model.js).
        const base = tcgdexCardBase(lang.code, serie, setId, localId);
        return { ...tile(lang), imgSrc: `${base}/low.webp`, hiSrc: `${base}/high.webp`, variants: c.variants || null };
      }),
      // KR and SC: a placeholder, no image request (mirror-model.js).
      ...TILE_LANGS.placeholder.filter(has).map(lang => ({ ...tile(lang), imgSrc: null, hiSrc: null })),
    ];
  });
}

/** The Chinese, Korean, Thai and Indonesian cards, of those languages' own sets. */
function asianCards(cards, pokeName) {
  return cards.map(c => {
    const { lo, hi } = asianArt(c, false); // the stand-in is a setting: tmsStandIn asks when it is drawn
    return {
      id: c.id,
      pokeName,
      setId: c.setId,
      setName: c.setName,
      releaseDate: c.date || '1999/01/01',
      localId: c.localId,
      lang: c.badge,
      langColor: c.color,
      imgSrc: lo[0] || null,
      hiSrc: hi[0] || null,
      symSrc: c.symbol,
      serie: c.serie,
      native: c.name === pokeName ? null : c.name,
      ownSet: true,
      rules: LIST_RULES,
    };
  });
}

/**
 * The Japanese cards, under the same stable ids as Master set. `imgKey` is the hosted
 * scan's name, looked up when a tile is drawn, so a cached list picks up scans added later.
 */
function jpCards(jp, pokeName) {
  return firstOfEach(jp.rows.filter(r => jp.sets.has(r.setKey))).map(r => {
    const m = jp.sets.get(r.setKey);
    return {
      id: r.id,
      pokeName,
      setId: r.setKey,
      setName: m.name,
      releaseDate: m.date || '1999/01/01',
      localId: r.number ? r.number.split('/')[0] : '—',
      lang: JP_LANG.badge,
      langColor: JP_LANG.color,
      imgSrc: m.limitless && r.number ? limitlessJpUrl(m.limitless, r.number) : null,
      hiSrc: null,
      symSrc: m.sym || null,
      imgKey: jpImageKeyFor(r.setKey, r.numKey),
      ...(r.variants && { variants: r.variants }),
      rules: LIST_RULES,
    };
  });
}

const unread = new Set(); // the Pokémon whose versions could not be loaded, since the app opened

function noteGap(pokeName, open) {
  for (const names of [state.tmsNoVersions, unread]) names[open ? 'add' : 'delete'](pokeName);
  noteVersions('binder', [...unread]);
}

export async function fetchTmsCardsForPoke(pokeName) {
  // A cached list is read again after a while (new cards come out), and when a source
  // failed the last time. It is also rebuilt, once, when it predates any of these fixes:
  //   • the stable JP ids (no `imgKey` on its JP cards) — it predates the catalogue,
  //     so refetch rather than show the old, shorter JP list;
  //   • the real CDN series (no `serie` on its other cards) — its image URLs were built
  //     from the id-slicing guess, which 404s for a large minority of sets;
  //   • the zh-tw image folder (a TW URL under /zh-Hant/, which is always a 404);
  //   • LIST_RULES; a Japanese card without it is from before the Japanese versions.
  // And when TCGdex did not answer for the versions the last time.
  const cached = state.tmsPokeCache.get(pokeName);
  if (cached && !state.tmsNoVersions.has(pokeName) && Date.now() - (state.tmsCacheTimes.get(pokeName) || 0) < TMS_CACHE_TTL) {
    const stale = c =>
      c &&
      (c.rules !== LIST_RULES || (c.lang === 'JP' ? !c.imgKey : !c.serie || DIGITAL_SERIES.has(c.serie) || isMisfiledCdnUrl(c.imgSrc)));
    if (!cached.some(stale)) return cached;
  }

  // Intl card index through the ROUTER (snapshot → TCGdex), so TMS ids match the
  // Master Set (TCGdex format) and the popup gets the same failover path. JP through
  // api/jp-source.js (catalogue → Bulbapedia), exactly like the Master-Set JP injection.
  const [cardRes, jp, asian] = await Promise.all([
    router.getCards([pokeName]).catch(e => ({ error: e })),
    getJpCards([pokeName], { keep: chosenAnywhere }).catch(e => ({ rows: [], sets: new Map(), error: e })),
    getAsianCards([pokeName]).catch(() => ({ cards: [], failed: ['all'] })),
  ]);
  // The router answers from the overrides alone when everything else is down.
  const failed = cardRes.error || cardRes.missing?.length;
  if (failed && cached) return cached;
  if (failed) throw cardRes.error || new Error('card list unavailable');
  const cards = [...(await mirrorCards(cardRes.cards || [], pokeName)), ...jpCards(jp, pokeName), ...asianCards(asian.cards, pokeName)];
  for (const c of cards) state._tmsCardPokemon.set(c.id, pokeName);

  // The prints are best effort (router.js), so a list without them keeps the ones it had.
  const had = new Map((cached || []).map(c => [c.id, c.variants]));
  for (const c of cards) if (!c.variants && had.get(c.id)) c.variants = had.get(c.id);
  // Still a gap: a card without them that an earlier, whole list did not have.
  const whole = !state.tmsNoVersions.has(pokeName);
  const open = !!cardRes.noVersions && cards.some(c => c.variants === null && !(whole && had.has(c.id)));
  noteGap(pokeName, open || (!!jp.noVersions && jp.rows.length > 0));

  // A list never gets shorter under your ticks: a card you included stays. Nor when a language
  // could not be loaded: all its cards stay.
  const listed = new Set(cards.map(c => c.id));
  const noJp = jp.error || jp.failed || jp.source !== 'catalogue',
    down = c => (c.lang === JP_LANG.badge ? noJp : c.ownSet && ['all', c.lang].some(l => asian.failed.includes(l)));
  for (const c of cached || []) if ((chosenAnywhere.has(c.id) || down(c)) && !listed.has(c.id)) cards.push({ ...c, rules: LIST_RULES });

  state.tmsPokeCache.set(pokeName, cards);
  // Without the Japanese or an Asian list this one is short, so it is read again next time.
  state.tmsCacheTimes.set(pokeName, !noJp && !asian.failed.length ? Date.now() : 0);
  saveTmsCache();
  return cards;
}

// ── TMS: Render the popup content ─────────────────────────────────────────────
function renderTmsPopup(pokeName) {
  const toolbar = document.getElementById('tms-popup-toolbar');
  toolbar.innerHTML = '';

  // Language pills — same filter-pill style as MS
  const present = [...new Set(state._tmsPopupAllCards.map(c => c.lang))];
  const ordered = BADGE_ORDER.filter(b => present.includes(b));
  ordered.forEach(badge => {
    const pill = document.createElement('button');
    pill.className = 'filter-pill' + (state.tmsActiveLangs.has(badge) ? ' active' : '');
    pill.setAttribute('aria-pressed', state.tmsActiveLangs.has(badge));
    pill.textContent = badge;
    pill.style.background = langColor(badge);
    const l = LANGUAGES.find(x => x.badge === badge);
    pill.title = l ? l.label : badge === 'JP' ? 'Japanese' : badge;
    pill.onclick = () => {
      const on = !state.tmsActiveLangs.has(badge);
      if (on) state.tmsActiveLangs.add(badge);
      else state.tmsActiveLangs.delete(badge);
      saveTmsFilter(); // the next Pokémon opens in the same languages
      pill.classList.toggle('active', on);
      pill.setAttribute('aria-pressed', on);
      renderTmsPopupCards(pokeName);
    };
    toolbar.appendChild(pill);
  });
  // Separator
  const sep = document.createElement('span');
  sep.className = 'tms-toolbar-sep';
  toolbar.appendChild(sep);
  // Action buttons
  const incAll = document.createElement('button');
  incAll.className = 'tms-act-btn success';
  incAll.textContent = '+ Add all shown';
  incAll.onclick = () => tmsPopupBulk(true);
  toolbar.appendChild(incAll);
  const excAll = document.createElement('button');
  excAll.className = 'tms-act-btn danger';
  excAll.textContent = '− Remove all shown';
  excAll.onclick = () => tmsPopupBulk(false);
  toolbar.appendChild(excAll);

  renderTmsPopupCards(pokeName);
}

const popupLine = (pokeName, shown) =>
  `${tmsCountForPoke(pokeName)} in ${binderLabel()} · ${shown} shown. ${tapWord()} a card to add it or take it out.`;

function renderTmsPopupCards(pokeName) {
  const subEl = document.getElementById('tms-popup-sub');
  const body = document.getElementById('tms-popup-body');
  body.innerHTML = '';
  installTiles(body);

  const visible = state._tmsPopupAllCards.filter(c => state.tmsActiveLangs.has(c.lang));

  // Group by set, in Master set's order
  const bySet = new Map();
  visible.forEach(c => {
    const key = c.releaseDate + '|' + c.setId;
    if (!bySet.has(key)) bySet.set(key, { setName: c.setName, releaseDate: c.releaseDate, symSrc: c.symSrc, cards: [] });
    bySet.get(key).cards.push(c);
  });
  const sorted = [...bySet.values()].sort((a, b) => new Date(b.releaseDate) - new Date(a.releaseDate));

  const grid = document.createElement('div');
  grid.className = 'tms-popup-grid';

  if (!visible.length) {
    const e = document.createElement('div');
    e.style.cssText = 'grid-column:1/-1;padding:20px;text-align:center;color:var(--c-text-muted);font-size:11px;';
    e.textContent = 'No cards match the selected languages.';
    grid.appendChild(e);
  }

  popupPrints.clear();
  for (const c of visible) {
    const list = printsOf(c.variants);
    if (tracksPrints(list)) popupPrints.set(c.id, list);
  }
  const pv = state.printView;

  sorted.forEach(si => {
    // Set divider
    const div = document.createElement('div');
    div.className = 'tms-popup-set-divider';
    if (si.symSrc) {
      const sym = document.createElement('img');
      sym.src = si.symSrc;
      sym.style.cssText = 'width:12px;height:12px;object-fit:contain;filter:brightness(0.3);';
      sym.onerror = () => sym.remove();
      div.appendChild(sym);
    }
    div.appendChild(document.createTextNode(si.setName));
    grid.appendChild(div);

    si.cards.forEach(c => {
      const list = pv !== 'off' ? popupPrints.get(c.id) : null;
      // Split: one tile per print, in place of the card's single tile.
      if (list && pv === 'tiles') {
        list.forEach(pr => grid.appendChild(tmsPopupTile(c, pokeName, pr, null)));
        return;
      }
      grid.appendChild(tmsPopupTile(c, pokeName, null, list));
    });
  });

  body.appendChild(grid);

  // Update subtitle
  if (subEl) subEl.textContent = popupLine(pokeName, visible.length);
}

/**
 * Another language's asset base for a saved card, or null. Worked out when the card is
 * shown, not saved with it, so the setting and lists saved before it existed both work.
 */
export function tmsStandIn(c) {
  if (!state.standInArt || c.imgKey) return null;
  const code = LANGUAGES.find(l => l.badge === c.lang)?.code;
  return standInBase(code, c.serie, c.setId, c.localId, { enId: !c.ownSet });
}

/** The hosted English scan a saved card may show (card-image-model.hostedEnKey), or null. */
export function tmsEnKey(c) {
  if (c.imgKey) return null;
  return hostedEnKey(LANGUAGES.find(l => l.badge === c.lang)?.code, c.setId, c.localId, state.standInArt);
}

/** What the preview and the print sheet show of a saved card. */
export function tmsMeta(c, pokeName) {
  const { lo, hi } = savedCardSources(c, localImage, tmsStandIn(c), tmsEnKey(c));
  return {
    name: { en: pokeName, native: c.native || state.nativeNames[c.lang]?.[pokeName] || null },
    setName: c.setName,
    num: `#${c.localId}`,
    lang: c.lang,
    langColor: c.langColor,
    symSrc: c.symSrc,
    variants: c.variants,
    ...imgMeta(lo, hi),
  };
}

/** One popup tile: a card, or (Split) one `print` of it. `chips`: its prints (Stack). */
function tmsPopupTile(c, pokeName, print, chips) {
  const meta = tmsMeta(c, pokeName);
  const shown = {
    cardId: c.id,
    name: pokeName,
    native: meta.name.native,
    setName: c.setName,
    localId: c.localId,
    badge: c.lang,
    color: c.langColor,
    symSrc: c.symSrc,
  };
  const tile = mkTile({ ...shown, art: mkArt(shown, meta.imgSources), print, chips, variants: c.variants, cls: 'tms-popup-card' });
  syncTile(tile, book);
  return tile;
}

/** Show one card's new state, and count again. */
function repaintCard(tile, cardId) {
  if (state.tmsIncluded.has(cardId)) state._tmsCardPokemon.set(cardId, state._tmsOpenPoke);
  tilesOfCard(tile).forEach(t => syncTile(t, book));
  showCounts();
}

let undoable = null; // what the last click took out, if you had it: a double click puts it back

function toggleCard(tile, cardId, key) {
  const on = !(key ? state.tmsPrints.has(printId(cardId, key)) : state.tmsIncluded.has(cardId));
  const change = () =>
    key
      ? applyPrint(state.tmsIncluded, state.tmsPrints, cardId, key, on, popupKeys(cardId))
      : applyCard(state.tmsIncluded, state.tmsPrints, cardId, on);
  undoable = null;
  // Taking out a card you have forgets that too, which a second click does not bring back.
  if (!on && state.tmsOwned.has(cardId)) undoable = chooseWithUndo(change);
  else {
    choose(change);
    saveChosen();
  }
  repaintCard(tile, cardId);
}

function restoreCard(tile, cardId, ticks) {
  if (undoable) takeBack(undoable);
  else {
    choose(() => writeTicks(state.tmsIncluded, state.tmsPrints, cardId, ticks));
    saveChosen();
  }
  undoable = null;
  repaintCard(tile, cardId);
}

function installTiles(body) {
  if (body.dataset.delegated) return;
  body.dataset.delegated = '1';
  onTiles(body, '.tms-popup-card', {
    book,
    toggle: toggleCard,
    ask: 'Which ones do you want?',
    any: true,
    restore: restoreCard,
    preview(cardId, print, ticks) {
      const c = state._tmsPopupAllCards.find(x => x.id === cardId);
      if (c) openPreview(tmsMeta(c, state._tmsOpenPoke), { cardId, print, here: 'tms' }, null, ticks);
    },
  });
}

/** Repaint the grid and the open popup after another tab changed the ticks. */
export function syncTmsTicks() {
  renderTMS();
  updateTmsPrintSelBtn();
  document.querySelectorAll('#tms-popup-body .tms-popup-card').forEach(t => syncTile(t, book));
  showCounts();
}

/** Choosing counts as "where you left off" on Home, as ticking does: a new binder starts with it. */
function saveChosen(id = state.bdId) {
  saveTms(id);
  if (tmsOwnedKnown(id)) saveTmsOwned(id); // or the notice in binder.js would never show
  rememberPlace(binderPlace(id));
}

function showCounts() {
  // Update subtitle + tile count
  const sub = document.getElementById('tms-popup-sub');
  if (sub && state._tmsOpenPoke) {
    const vis = state._tmsPopupAllCards.filter(c => state.tmsActiveLangs.has(c.lang)).length;
    sub.textContent = popupLine(state._tmsOpenPoke, vis);
  }
  _updateTmsTile(state._tmsOpenPoke);
  _updateTmsStats();
}

// ── TMS: Bulk include/exclude all visible popup cards ─────────────────────────
function tmsPopupBulk(include) {
  const visible = state._tmsPopupAllCards.filter(c => state.tmsActiveLangs.has(c.lang));
  // In Split a print tile is what you see, so "add all" chooses every print.
  const everyPrint = include && state.printView === 'tiles';
  chooseWithUndo(() => {
    visible.forEach(c => {
      if (include) {
        state.tmsIncluded.add(c.id);
        state._tmsCardPokemon.set(c.id, state._tmsOpenPoke);
        if (everyPrint) {
          const keys = popupKeys(c.id);
          for (const k of keys) applyPrint(state.tmsIncluded, state.tmsPrints, c.id, k, true, keys);
        }
      } else state.tmsIncluded.delete(c.id);
    });
    // Removed cards lose their prints — one pass, not one per card.
    if (!include) clearPrintsOf(state.tmsPrints, new Set(visible.map(c => c.id)));
  });
  renderTmsPopupCards(state._tmsOpenPoke);
  _updateTmsTile(state._tmsOpenPoke);
  _updateTmsStats();
}

// ── TMS: Update a Pokémon tile count in the grid ──────────────────────────────
function _updateTmsTile(pokeName) {
  if (!pokeName) return;
  const tile = document.querySelector(`.tms-poke-tile[data-poke-name="${CSS.escape(pokeName)}"]`);
  if (!tile) return;
  const cnt = tmsCountForPoke(pokeName);
  let cntEl = tile.querySelector('.tms-poke-count');
  if (cnt > 0) {
    if (!cntEl) {
      cntEl = document.createElement('div');
      cntEl.className = 'tms-poke-count';
      tile.appendChild(cntEl);
    }
    cntEl.textContent = `${cnt} card${cnt === 1 ? '' : 's'}`;
    tile.classList.add('has-cards');
  } else {
    cntEl?.remove();
    tile.classList.remove('has-cards');
  }
}

const byPrint = () => state.printView !== 'off';
/** "12 of 40" as numbers, counted the way the prints are shown now. */
export const countBinder = (id = state.bdId) => binderCount(binderBook(id), byPrint());

function _updateTmsStats() {
  const el = document.getElementById('stats');
  // Not while the binder itself is on the page: it shows how many of them you have.
  if (!el || state.appMode !== 'tms' || !document.getElementById('tms-poke-grid')) return;
  el.textContent = `${countBinder().total} in ${binderLabel()}`;
}

// ── TMS: Close popup ──────────────────────────────────────────────────────────
function closeTmsPopup(e) {
  if (e && e.target !== document.getElementById('tms-overlay')) return;
  document.getElementById('tms-overlay').classList.remove('open');
  state._tmsOpenPoke = null;
  state._tmsPopupAllCards = [];
  leaveDialog(document.getElementById('tms-popup'));
}

// ── The numbers in the Print menu ─────────────────────────────────────────────
function updateTmsPrintSelBtn() {
  const { owned, total } = countBinder();
  for (const [id, label, n] of [
    ['btn-tms-print-sel', 'Print all cards', total],
    ['btn-tms-print-owned', 'Print owned cards', owned],
    ['btn-tms-print-missing', 'Print missing cards', total - owned],
  ]) {
    const btn = document.getElementById(id);
    if (btn) btn.textContent = `${label} (${n})`;
  }
}

/** Re-render the open popup in the current print view (js/ui/printview.js). */
function rerenderTmsPopup() {
  if (state._tmsOpenPoke) renderTmsPopupCards(state._tmsOpenPoke);
  updateTmsPrintSelBtn();
  _updateTmsStats();
}

// state.saveTms() dispatches 'tcg:tms-changed' on document (it can't call UI
// directly); keep the counts in the Print menu in sync here.
document.addEventListener('tcg:tms-changed', updateTmsPrintSelBtn);

export { renderTMS, updateTmsPrintSelBtn, closeTmsPopup, rerenderTmsPopup };
