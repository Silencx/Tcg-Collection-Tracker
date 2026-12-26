// =============================================================================
// ui/dashboard.js — Home.
//
// Two versions, chosen in More and remembered on this device: "Continue" (what you were
// doing and what is nearly done) and "Overview" (every number). With nothing ticked at all
// it is the first-run page instead.
//
// What it counts is already in localStorage, and names and sizes come from the committed
// data/sets.json, so Home works offline. The one request it makes is the card list behind
// "Next missing", after the page is on screen; without an answer that part stays away.
//
// The three checklists stay apart here: their numbers are never added up, since the same
// card can be ticked in more than one of them.
//
// Built with createElement/textContent throughout. Set names come from a remote API via
// the snapshot, and the Pokémon list can come from a shared "#s=" link, so nothing here
// may go anywhere near innerHTML.
// =============================================================================

import * as storage from '../storage.js';
import { state, saveSetTarget, saveSetPicker, loadCache, settlePlace } from '../state.js';
import { LANGUAGES, HOMEVIEWSTORE, BACKUPSTORE } from '../config.js';
import { getSetMeta } from '../api/providers/snapshot.js';
import { router } from '../api/router.js';
import { loadOverrides } from '../api/overrides.js';
import { listedImageBase } from '../api/card-image-model.js';
import { summarise, languageBars, plural, expansionRows, trackedOfCatalog, percentComplete } from './dashboard-model.js';
import { startedSets, extraCards } from './setmode-model.js';
import { setGoals, cardPlace, mirrorTileId, ownSetLangs } from './mirror-model.js';
import { continuePlace, backupLine } from './home-model.js';
import { expansionCard } from './expansion-card.js';
import { exportData, importData } from './io.js';
import { alsoInQuestion } from './also-in.js';
import { nextInBinder } from './binder.js';
import { countBinder } from './tms.js';
import { JP_LANG, langColor, mkTile, mkArt, syncTile, onTiles } from './tile.js';
import { el } from './dom.js';

// data/sets.json and the cards our overrides add to each set. Read once: they are build
// artefacts, so within one document they cannot change. meta is null when the file is not
// there: sets then show their id, which is no reason to ask for it on every render.
let known; // { meta, extra }

async function loadKnown() {
  const [meta, overrides] = await Promise.all([getSetMeta([]).catch(() => null), loadOverrides().catch(() => [])]);
  known = { meta, extra: extraCards(overrides) };
}

// An event, not an import of setMode: main.js imports this module, so calling back into it
// would close a cycle.
const go = (mode, view) => document.dispatchEvent(new CustomEvent('tcg:set-mode', { detail: { mode, view } }));

/** Open a set in Sets, in `lang` when that is known. */
function openSet(setId, { lang, view } = {}) {
  if (lang && lang !== state.ssPickerLang) {
    state.ssPickerLang = lang;
    saveSetPicker();
  }
  state.ssTarget = setId;
  saveSetTarget();
  go('set', view);
}

function openSetList() {
  state.ssTarget = null;
  saveSetTarget();
  go('set');
}

// ── PIECES ────────────────────────────────────────────────────────────────────

function button(cls, text, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function panel(title, cls = '') {
  const p = el('section', `dash-panel ${cls}`.trim());
  if (title) p.appendChild(el('h2', 'dash-panel-title', title));
  return p;
}

function section(title, link) {
  const s = el('section', 'dash-section');
  const head = el('div', 'dash-section-head');
  head.append(el('h2', 'dash-section-title', title));
  if (link) head.append(link);
  s.append(head);
  return s;
}

function bar(pct) {
  const track = el('div', 'dash-exp-track' + (pct === null ? ' unknown' : ''));
  const fill = el('div', 'dash-exp-fill');
  fill.style.width = `${pct ?? 0}%`;
  track.append(fill);
  return track;
}

const setCard = row => {
  const other = row.lang === 'en' ? '' : ` (${LANGUAGES.find(l => l.code === row.lang)?.label || row.lang})`;
  return expansionCard({ ...row, name: row.name + other }, { onPick: () => openSet(row.id, row) });
};

/** How far a place is, in words. */
function standing({ owned, total }) {
  if (!total) return plural(owned, 'card');
  if (owned >= total) return `All ${plural(total, 'card')}`;
  return `${owned} of ${plural(total, 'card')}, ${total - owned} to go`;
}

// ── THE PLACES ────────────────────────────────────────────────────────────────

/** Master sets' goal per set, from the card list it stored. */
function masterGoals() {
  const list = loadCache();
  return setGoals(list?.cards, state.activeLangs, state.checked, list?.setNamesAll);
}

/**
 * How far Master sets is. The goal is known once its card list is stored, and not with
 * Japanese or another Asian language on: those sets are not in that list.
 */
function masterPlace(sum) {
  const goals = [JP_LANG, ...ownSetLangs()].some(l => state.activeLangs.has(l.badge)) ? new Map() : masterGoals();
  const total = [...goals.values()].reduce((n, g) => n + g.total, 0);
  const owned = total ? [...goals.values()].reduce((n, g) => n + g.owned, 0) : sum.cards;
  return {
    mode: 'master',
    name: state.pokemonList.join(', '),
    owned,
    total,
    pct: percentComplete(owned, total),
    open: view => go('master', view),
    missing: async () => missingOfPokemon(),
  };
}

function binderPlace() {
  const { owned, total } = countBinder();
  const pct = percentComplete(owned, total);
  return { mode: 'tms', name: 'My binder', owned, total, pct, open: view => go('tms', view), missing: () => nextInBinder(NEXT) };
}

function setPlace(row) {
  return { mode: 'set', ...row, open: view => openSet(row.id, { lang: row.lang, view }), missing: () => missingOfSet(row) };
}

const NEXT = 5; // "Next missing" cards

const setLists = new Map(); // `${lang} ${set}` → its cards, for as long as the page is open

/** The first cards of a set that are not ticked: [{name, num, image}]. */
async function missingOfSet({ id, lang }) {
  const at = `${lang} ${id}`;
  if (!setLists.has(at)) setLists.set(at, (await router.getSetCards(id, { lang })).cards || []);
  const badge = LANGUAGES.find(l => l.code === lang)?.badge || 'EN';
  return setLists
    .get(at)
    .filter(c => !state.ssChecked.has(`${badge}_${c.id}`))
    .slice(0, NEXT)
    .map(c => ({ name: c.name, num: c.localId, image: listedImageBase(c.image) }));
}

/** The same for the tracked Pokémon, newest set first; English scans, so only with English on. */
function missingOfPokemon() {
  const en = LANGUAGES.find(l => l.badge === 'EN');
  if (!state.activeLangs.has(en.badge)) return [];
  const date = c => known.meta?.dates?.[cardPlace(c)?.setId] || '';
  return (loadCache()?.cards || [])
    .filter(c => {
      const at = cardPlace(c);
      return at && !state.checked.has(mirrorTileId(en, `${at.setId}-${at.localId}`));
    })
    .sort((a, b) => (date(a) < date(b) ? 1 : date(a) > date(b) ? -1 : 0))
    .slice(0, NEXT)
    .map(c => ({ name: c.name, num: cardPlace(c).localId, image: listedImageBase(c.image) }));
}

// ── CONTINUE ──────────────────────────────────────────────────────────────────

function continuePanel(place) {
  const p = panel(null, 'dash-continue');
  const left = el('div', 'dash-continue-main');
  left.append(el('p', 'dash-kicker', 'Continue where you left off'), el('h2', 'dash-continue-name', place.name));
  left.append(el('p', 'dash-continue-count', standing(place)));
  if (place.pct !== null) left.append(bar(place.pct));
  const done = place.total > 0 && place.owned >= place.total;
  const missing = place.missing && !done;
  const label = missing ? 'Show missing cards' : 'Open';
  left.append(button('btn-main', label, () => place.open(missing ? 'missing' : undefined)));
  p.append(left);
  if (missing) addNextMissing(p, place);
  return p;
}

/** The next cards to look for, once their list is here. */
async function addNextMissing(p, place) {
  let cards;
  try {
    cards = await place.missing();
  } catch {
    return; // offline, or a set no source lists: the rest of the panel does without
  }
  if (!cards.length || !p.isConnected) return;
  const box = el('div', 'dash-next'),
    row = el('div', 'dash-minis');
  for (const c of cards) {
    const b = button('dash-mini', null, () => place.open('missing'));
    b.setAttribute('aria-label', `Missing: ${c.name} #${c.num}`);
    b.title = `${c.name} #${c.num}`;
    const art = el('span', 'dash-mini-art');
    art.append(el('span', 'dash-mini-name', c.name)); // under the scan, or instead of it
    const src = c.src || (c.image && `${c.image}/low.webp`);
    if (src) {
      const img = el('img');
      img.alt = '';
      img.src = src;
      img.onerror = () => img.remove();
      art.append(img);
    }
    b.append(art, el('span', 'dash-mini-num', `#${c.num}`));
    row.append(b);
  }
  box.append(el('p', 'dash-kicker', 'Next missing'), row);
  p.append(box);
}

function placeCard(place, note) {
  const card = button('dash-card', null, () => place.open());
  card.append(el('span', 'dash-card-title', place.name));
  if (place.pct !== null) card.append(bar(place.pct));
  card.append(el('span', 'dash-card-blurb', note || standing(place)));
  return card;
}

function backupPanel() {
  const p = panel(null, 'dash-backup');
  const text = el('div');
  text.append(el('strong', '', 'Your collections are saved only in this browser'), el('p', '', backupLine(storage.get(BACKUPSTORE))));
  const b = button('btn-plain', 'Back up', exportData);
  b.title = 'Download all your data as one file';
  p.append(text, b);
  return p;
}

const allSets = () => button('dash-link', 'All sets', openSetList);

function renderContinue(root, sum, now) {
  root.append(continuePanel(now.place));
  const near = section('Closest to complete', allSets());
  const open = now.sets.filter(s => s.left !== 0).slice(0, 4);
  if (open.length) {
    const grid = el('div', 'dash-exp-grid');
    grid.append(...open.map(setCard));
    near.append(grid);
  } else near.append(el('p', 'dash-note', sum.setCards ? 'Every set you started is complete.' : 'You have not started a set yet.'));
  root.append(near, backupPanel());

  const own = section('Your master set and binder');
  const cards = el('div', 'dash-cards');
  cards.append(
    placeCard(now.master, sum.cards ? null : 'Nothing ticked yet'),
    placeCard(now.binder, sum.tmsCards ? null : 'Choose exactly the cards you want'),
  );
  own.append(cards);
  root.append(own);
}

// ── OVERVIEW ──────────────────────────────────────────────────────────────────

const ROWS = 10;

function renderOverview(root, sum, now) {
  const stats = el('div', 'dash-stats');
  for (const [n, label] of [
    [sum.setCards, 'cards in Sets'],
    [now.sets.length, 'sets started'],
    [now.sets.filter(s => s.left === 0).length, 'sets complete'],
    [sum.cards, 'cards in Master sets'],
    [sum.tmsCards ? `${now.binder.owned} of ${now.binder.total}` : 0, 'cards in My binder'],
  ]) {
    const box = el('div', 'dash-stat');
    box.append(el('b', '', String(n)), el('span', '', label));
    stats.append(box);
  }

  const resume = panel('Continue', 'dash-list');
  const near = now.sets.find(s => s.left !== 0);
  const places = [now.place, near && setPlace(near), now.master, now.binder]
    .filter(Boolean)
    .filter((p, i, all) => all.findIndex(q => q.mode === p.mode) === i);
  for (const place of places) {
    const row = button('dash-row', null, () => place.open());
    row.append(el('span', 'dash-row-name', place.name));
    row.append(el('span', 'dash-row-num', place.total ? `${place.owned}/${place.total}` : plural(place.owned, 'card')));
    resume.append(row);
  }

  const side = el('div', 'dash-side');
  side.append(resume, backupPanel());
  const board = el('div', 'dash-board');
  board.append(setsPanel(now.sets), side);
  root.append(stats, board, languagesPanel(sum), expansionsSection(now.dated));
}

function setsPanel(sets) {
  const p = panel('Sets, closest to complete first', 'dash-list');
  const rows = el('div');
  const show = limit => rows.replaceChildren(...sets.slice(0, limit).map(setLine));
  show(ROWS);
  if (!sets.length) rows.append(el('p', 'dash-note', 'You have not started a set yet.'));
  const links = el('div', 'dash-list-links');
  if (sets.length > ROWS) {
    const more = button('dash-link', `Show all ${sets.length}`, () => {
      show(Infinity);
      more.remove();
    });
    links.append(more);
  }
  links.append(allSets());
  p.append(rows, links);
  return p;
}

function setLine(s) {
  const row = button('dash-row', null, () => openSet(s.id, s));
  const other = s.lang === 'en' ? '' : ` (${s.lang.toUpperCase()})`;
  row.append(el('span', 'dash-row-name', s.name + other), bar(s.pct));
  row.append(el('span', 'dash-row-num', s.total ? `${s.owned}/${s.total}` : String(s.owned)));
  row.append(el('span', 'dash-row-left', s.left === null ? '' : s.left ? `${s.left} to go` : 'Complete'));
  return row;
}

/**
 * Master sets by language, as a column chart. Heights are relative to the TALLEST language,
 * not to the total (see languageBars), so the true proportion goes in the tooltip where it
 * cannot be misread off the bar.
 */
function languagesPanel(sum) {
  const p = panel('Master sets by language');
  p.append(el('p', 'dash-note', `Pokémon tracked: ${trackedOfCatalog(state.pokemonList, state.speciesCatalog)}`));
  const bars = languageBars(sum.languages);
  if (!bars.length) {
    p.appendChild(el('p', 'dash-note', 'Nothing ticked yet.'));
    return p;
  }
  const chart = el('div', 'dash-chart');
  for (const b of bars) {
    const col = el('div', 'dash-col');
    col.title = `${b.key}: ${plural(b.count, 'card')} — ${b.share}% of your master sets`;
    col.append(el('span', 'dash-col-value', String(b.count)));
    const track = el('span', 'dash-col-track');
    const fill = el('span', 'dash-col-fill');
    fill.style.height = `${Math.max(b.pct, 2)}%`; // 2% floor so a count of 1 is still a bar
    fill.style.background = langColor(b.key);
    track.appendChild(fill);
    const badge = el('span', 'dash-col-badge', b.key);
    badge.style.background = langColor(b.key);
    col.append(track, badge);
    chart.appendChild(col);
  }
  p.appendChild(chart);
  return p;
}

const FIRST_SETS = 6;

/**
 * One card per set you hold in Master sets, with its progress towards the goal there: the
 * cards of your Pokémon in the languages you show, the same numbers as its set list. They
 * come from the card list Master sets stored. Without it (nothing loaded yet, another
 * Pokémon added) a set shows its card total and no bar.
 */
function expansionsSection(sum) {
  const wrap = section('Sets in Master sets', el('span', 'dash-section-count', plural(sum.setsTouched, 'set')));
  if (!sum.sets.length) {
    wrap.appendChild(el('p', 'dash-note', 'No sets yet. Tick a card in Master sets.'));
    return wrap;
  }
  const grid = el('div', 'dash-exp-grid');
  const goals = masterGoals();
  const cards = limit => expansionRows(sum.setsByDate, known.meta || undefined, limit, goals);
  const show = limit => grid.replaceChildren(...cards(limit).map(r => expansionCard(r, { onPick: id => openSet(id, r) })));
  show(FIRST_SETS);
  wrap.appendChild(grid);
  if (sum.sets.length > FIRST_SETS) {
    const all = button('btn-plain', `Show all ${sum.sets.length} sets`, () => {
      show(Infinity);
      all.remove();
    });
    wrap.appendChild(all);
  }
  return wrap;
}

// ── FIRST RUN ─────────────────────────────────────────────────────────────────

const DEMO = [
  ['001', 'Bulbasaur'],
  ['002', 'Ivysaur'],
  ['003', 'Mega Venusaur ex'],
];

/** Three cards to try a tick on. Nothing of it is saved. */
function demoCards() {
  const box = el('div', 'dash-demo');
  const book = { cards: new Set(['demo-1']), prints: new Set(), keysOf: () => [], on: 'done' };
  DEMO.forEach(([num, name], i) => {
    const shown = { cardId: `demo-${i}`, name, native: null, setName: 'Mega Evolution', localId: num, badge: 'EN', color: langColor('EN') };
    const tile = mkTile({ ...shown, art: mkArt(shown, [`https://assets.tcgdex.net/en/me/me01/${num}/low.webp`]) });
    syncTile(tile, book);
    box.append(tile);
  });
  const flip = (tile, id) => {
    if (!book.cards.delete(id)) book.cards.add(id);
    syncTile(tile, book);
  };
  onTiles(box, '.card', { book, toggle: flip, restore: () => {}, preview: () => {} });
  return box;
}

function renderFirstRun(root) {
  const intro = panel(null, 'dash-first');
  const text = el('div');
  const how =
    'Click or tap a card to tick it. Grey means missing, colour means you have it. Try it on these three. ' +
    'Every set, Pokémon list and binder keeps its own ticks.';
  text.append(el('h2', 'dash-continue-name', 'Which cards do you own?'), el('p', '', how));
  intro.append(text, demoCards());

  const goals = section('Start with a goal');
  const cards = el('div', 'dash-cards');
  for (const [title, blurb, open] of [
    ['Complete a set', 'Pick one expansion and tick it off.', openSetList],
    ['Collect a Pokémon', 'See every card of your favourites, across all sets.', () => go('master')],
    ['Build my binder', 'Pick exactly the cards you want.', () => go('tms')],
  ]) {
    const card = button('dash-card', null, open);
    card.append(el('span', 'dash-card-title', title), el('span', 'dash-card-blurb', blurb));
    cards.append(card);
  }
  goals.append(cards);

  const restore = el('label', 'dash-link', 'Restore it');
  const file = el('input', 'sr-only');
  file.type = 'file';
  file.accept = 'application/json,.json';
  file.addEventListener('change', () => importData(file));
  restore.append(file);
  const note = el('p', 'dash-note', 'Your collections are saved in this browser only. Already have a backup? ');
  note.append(restore);
  root.append(intro, goals, ...[alsoInQuestion()].filter(Boolean), note);
}

// ── HOME ──────────────────────────────────────────────────────────────────────

const homeView = () => (storage.get(HOMEVIEWSTORE) === 'overview' ? 'overview' : 'continue');

/** Inline-onclick target (More): which Home to show, from now on. */
export function setHomeView(view) {
  storage.set(HOMEVIEWSTORE, view === 'overview' ? 'overview' : 'continue');
  renderDashboard();
}

/** The line of totals in the row under the tabs. */
function renderDashBar(sum) {
  const box = document.getElementById('dash-bar');
  if (!box) return;
  const line = el('div', 'dash-bar-text');
  const bits = [
    [sum.setCards, 'in Sets'],
    [sum.cards, 'in Master sets'],
  ].filter(([n]) => n > 0);
  const { owned, total } = countBinder();
  if (total) bits.push([`${owned} of ${total}`, 'in My binder']);
  if (!bits.length) line.textContent = 'Nothing ticked yet';
  bits.forEach(([n, where], i) => line.append(i ? ' · ' : '', el('strong', '', String(n)), ` ${n === 1 ? 'card' : 'cards'} ${where}`));
  box.replaceChildren(line);
}

/**
 * Render Home into #dash.
 * @returns {Promise<void>|undefined} settles when it is on the page, if it is not there yet
 */
export function renderDashboard() {
  const root = document.getElementById('dash');
  if (!root) return;
  const view = homeView();
  document.querySelectorAll('.home-opt').forEach(b => {
    const on = b.dataset.home === view;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const ids = { msIds: [...state.checked], tmsIds: [...state.tmsIncluded], setIds: [...state.ssChecked], pokemon: state.pokemonList };
  const sum = summarise(ids);
  renderDashBar(sum);
  if (sum.empty) {
    root.replaceChildren();
    renderFirstRun(root);
    return;
  }
  // The names and sizes are a file of our own, read once.
  if (!known)
    return loadKnown().then(() => {
      if (state.appMode === 'dash') renderDashboard();
    });

  const { meta, extra } = known;
  const sets = startedSets(state.ssChecked, meta || {}, extra);
  const master = masterPlace(sum),
    binder = binderPlace();
  const at = continuePlace(state.lastPlaces, { target: state.ssTarget, sets, master: sum.cards, binder: sum.tmsCards });
  settlePlace(at);
  const row = at.mode === 'set' && sets.find(s => s.id === at.set && s.lang === at.lang);
  const place = row ? setPlace(row) : at.mode === 'tms' ? binder : master;
  const now = { sets, master, binder, place, dated: summarise({ ...ids, setDates: meta?.dates || {} }) };

  root.replaceChildren();
  (view === 'overview' ? renderOverview : renderContinue)(root, sum, now);
  const question = alsoInQuestion();
  if (question) root.firstElementChild.after(question);
}
