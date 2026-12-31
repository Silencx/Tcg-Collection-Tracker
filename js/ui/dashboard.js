// =============================================================================
// ui/dashboard.js — Home.
//
// Two versions, chosen in Settings and remembered on this device: "Continue" (what you were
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
import { state, binderTicks, msetOf, msetTicks, saveSetTarget, saveSetPicker, settlePlace } from '../state.js';
import { binderIds, binderName } from '../binders.js';
import { MAIN, msetIds } from '../msets.js';
import { LANGUAGES, HOMEVIEWSTORE, BACKUPSTORE } from '../config.js';
import { getSetMeta } from '../api/providers/snapshot.js';
import { router } from '../api/router.js';
import { loadOverrides } from '../api/overrides.js';
import { listedImageBase } from '../api/card-image-model.js';
import { summarise, languageBars, plural, expansionRows, trackedOfCatalog, percentComplete } from './dashboard-model.js';
import { startedSets, extraCards, galleryOf, shownSet } from './setmode-model.js';
import { listKey, msetName } from './mset-model.js';
import { loadProgress, msetCards, msetGoals, msetProgress } from './mset-progress.js';
import { newBinder } from './binder-shelf.js';
import { newMset } from './mset-shelf.js';
import { continuePlace, backupLine } from './home-model.js';
import { expansionCard } from './expansion-card.js';
import { exportData, importData } from './io.js';
import { alsoInQuestion } from './also-in.js';
import { nextInBinder } from './binder.js';
import { whereSaved } from './banners.js';
import { countBinder } from './tms.js';
import { demoTiles } from './demo-cards.js';
import { langColor } from './tile.js';
import { el, tapWord } from './dom.js';
import { openWord } from './hold.js';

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

/**
 * One Master set. How far it is, is known once its cards are loaded (renderDashboard draws
 * again then); until that it says how many cards are ticked.
 */
function masterPlace(id) {
  const set = msetOf(id),
    { cards } = msetTicks(id);
  const at = msetProgress(set, cards) || { owned: cards.size, total: 0, pct: null };
  const open = view => document.dispatchEvent(new CustomEvent('tcg:open-mset', { detail: { id, view } }));
  return { mode: 'master', id, name: msetName(set), ...at, ticks: cards.size, open, missing: async () => missingOfMset(set, cards) };
}

/** The next cards of a Master set, newest expansion first; English scans, so only with English on. */
function missingOfMset(set, cards) {
  if (!set.langs.includes('EN')) return [];
  return msetCards(set, cards)
    .filter(c => !c.owned)
    .slice(0, NEXT);
}

/** What a Master set is called in a sentence: with only one, "Master sets" says it. */
const msetLabel = place => (place.only ? 'Master sets' : `“${place.name}”`);

function binderPlace(id) {
  const { owned, total } = countBinder(id, true);
  const pct = percentComplete(owned, total);
  const open = view => document.dispatchEvent(new CustomEvent('tcg:open-binder', { detail: { id, view } }));
  return { mode: 'tms', id, name: binderName(id), owned, total, pct, open, missing: () => nextInBinder(NEXT, id) };
}

const samePlace = (a, b) => a.mode === b.mode && (a.mode === 'set' || a.id === b.id);

function setPlace(row) {
  return { mode: 'set', ...row, open: view => openSet(row.id, { lang: row.lang, view }), missing: () => missingOfSet(row) };
}

const NEXT = 5; // "Next missing" cards

const setLists = new Map(); // `${lang} ${set}` → its cards, for as long as the page is open

/** The cards of a set, in an array of your own. */
async function listOfSet(id, lang) {
  const at = `${lang} ${id}`;
  if (!setLists.has(at)) setLists.set(at, (await router.getSetCards(id, { lang })).cards || []);
  return [...setLists.get(at)];
}

/** The first cards of a set that are not ticked: [{name, num, image}]. */
async function missingOfSet({ id, lang, plus }) {
  const cards = await listOfSet(id, lang);
  if (plus) cards.push(...(await listOfSet(galleryOf(id).id, lang)));
  const badge = LANGUAGES.find(l => l.code === lang)?.badge || 'EN';
  return cards
    .filter(c => !state.ssChecked.has(`${badge}_${c.id}`))
    .slice(0, NEXT)
    .map(c => ({ name: c.name, num: c.localId, image: listedImageBase(c.image) }));
}

/** To Master sets, with the search for a new one open. */
function startMset() {
  state.msOpen = false;
  go('master');
  newMset();
}

/** Straight into the only binder there is or can be; else to the page with all of them. */
function startBinder() {
  const ids = binderIds();
  if (!ids.length) newBinder();
  else if (ids.length === 1) binderPlace(ids[0]).open();
  else go('tms');
}

/** The goal chosen in the first setup (setup.js). @param {'set'|'mset'|'binder'} goal */
export const startGoal = goal => ({ set: openSetList, mset: startMset, binder: startBinder })[goal]();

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

function newCard(title, blurb, run) {
  const card = button('dash-card', null, run);
  card.append(el('span', 'dash-card-title', title), el('span', 'dash-card-blurb', blurb));
  return card;
}

function backupPanel() {
  const p = panel(null, 'dash-backup');
  const text = el('div');
  const [where, allow] = whereSaved();
  text.append(el('strong', '', where), el('p', '', allow || backupLine(storage.get(BACKUPSTORE))));
  const b = button('btn-plain', 'Back up', exportData);
  b.title = 'Download all your data as one file';
  p.append(text, b);
  return p;
}

const allSets = () => button('dash-link', 'All sets', openSetList);

function renderContinue(root, sum, now) {
  if (now.place) root.append(continuePanel(now.place));
  const near = section('Closest to complete', allSets());
  const open = now.sets.filter(s => s.left !== 0).slice(0, 4);
  if (open.length) {
    const grid = el('div', 'dash-exp-grid');
    grid.append(...open.map(setCard));
    near.append(grid);
  } else near.append(el('p', 'dash-note', sum.setCards ? 'Every set you started is complete.' : 'You have not started a set yet.'));
  root.append(near, backupPanel());

  const own = section('Your master sets and binders');
  const cards = el('div', 'dash-cards');
  cards.append(...now.masters.map(m => placeCard(m, m.ticks || m.total ? null : 'Nothing ticked yet')));
  if (!now.masters.length) {
    cards.append(newCard('New master set', 'Every card of a Pokémon, an illustrator or a theme', startMset));
  }
  cards.append(...now.binders.map(b => placeCard(b, b.total ? null : 'No cards yet')));
  if (!now.binders.length) cards.append(newCard('New binder', 'Only the cards you choose', newBinder));
  own.append(cards);
  root.append(own);
}

// ── OVERVIEW ──────────────────────────────────────────────────────────────────

const ROWS = 10;
const binderStat = b => (b?.total ? [`${b.owned} of ${b.total}`, `cards in ${b.name}`] : [0, 'cards in a binder']);

function renderOverview(root, sum, now) {
  const stats = el('div', 'dash-stats');
  for (const [n, label] of [
    [sum.setCards, 'cards in Sets'],
    [now.sets.length, 'sets started'],
    [now.sets.filter(s => s.left === 0).length, 'sets complete'],
    now.masters.length > 1 ? [now.masters.length, 'master sets'] : [sum.cards, 'cards in Master sets'],
    now.binders.length > 1 ? [now.binders.length, 'binders'] : binderStat(now.binders[0]),
  ]) {
    const box = el('div', 'dash-stat');
    box.append(el('b', '', String(n)), el('span', '', label));
    stats.append(box);
  }

  const resume = panel('Continue', 'dash-list');
  const near = now.sets.find(s => s.left !== 0);
  const places = [now.place, near && setPlace(near), ...now.masters, ...now.binders]
    .filter(Boolean)
    .filter((p, i, all) => all.findIndex(q => samePlace(q, p)) === i);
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
  root.append(stats, board, ...(now.master ? [languagesPanel(sum, now.master), expansionsSection(now.dated, now.master)] : []));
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
 * The Master set used last by language, as a column chart. Heights are relative to the TALLEST language,
 * not to the total (see languageBars), so the true proportion goes in the tooltip where it
 * cannot be misread off the bar.
 */
function languagesPanel(sum, master) {
  const p = panel(`${msetLabel(master)} by language`);
  const { pokes } = msetOf(master.id);
  if (pokes.length) p.append(el('p', 'dash-note', `Pokémon tracked: ${trackedOfCatalog(pokes, state.speciesCatalog)}`));
  const bars = languageBars(sum.languages);
  if (!bars.length) {
    p.appendChild(el('p', 'dash-note', 'Nothing ticked yet.'));
    return p;
  }
  const chart = el('div', 'dash-chart');
  for (const b of bars) {
    const col = el('div', 'dash-col');
    col.title = `${b.key}: ${plural(b.count, 'card')} — ${b.share}% of ${master.only ? 'your master set' : master.name}`;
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
 * One card per set you hold in the Master set used last, with its progress towards the goal there: the
 * cards it asks for in the languages you show, the same numbers as its set list. While they
 * are not loaded a set shows its card total and no bar.
 */
function expansionsSection(sum, master) {
  const wrap = section(`Sets in ${msetLabel(master)}`, el('span', 'dash-section-count', plural(sum.setsTouched, 'set')));
  if (!sum.sets.length) {
    wrap.appendChild(el('p', 'dash-note', 'No sets yet. Tick a card in it.'));
    return wrap;
  }
  const grid = el('div', 'dash-exp-grid');
  const goals = msetGoals(msetOf(master.id), msetTicks(master.id).cards);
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

/** Three cards to try a tick on, and the word that says they are only that. */
function demoCards() {
  const wrap = el('div', 'dash-demo-wrap'),
    box = el('div', 'dash-demo');
  const cards = DEMO.map(([num, name]) => ({ name, num, setName: 'Mega Evolution', at: `me/me01/${num}` }));
  demoTiles(box, cards, 'off', [cards[1].at]);
  wrap.append(el('p', 'dash-kicker', 'Example: try it here'), box);
  return wrap;
}

function renderFirstRun(root) {
  const intro = panel(null, 'dash-first');
  const text = el('div');
  const how = `${tapWord()} a card you have. It turns to colour. ${openWord()} it to see it large. Each list keeps its own ticks.`;
  text.append(el('h2', 'dash-continue-name', 'Which cards do you own?'), el('p', '', how));
  intro.append(text, demoCards());

  const goals = section('Start with a goal');
  const cards = el('div', 'dash-cards');
  for (const goal of [
    ['Complete a set', 'Every card of one set.', openSetList],
    ['Make a master set', 'Every card of a Pokémon, an illustrator or a theme.', startMset],
    ['Make a binder', 'Only the cards you choose.', startBinder],
  ])
    cards.append(newCard(...goal));
  goals.append(cards);

  const restore = el('label', 'dash-link', 'Restore it');
  const file = el('input', 'sr-only');
  file.type = 'file';
  file.accept = 'application/json,.json';
  file.addEventListener('change', () => importData(file));
  restore.append(file);
  const [where, allow] = whereSaved();
  const note = el('p', 'dash-note', allow ? `${where}. ${allow}` : `${where}. Have a backup, also from another device? `);
  if (!allow) note.append(restore);
  root.append(intro, goals, note);
}

// ── HOME ──────────────────────────────────────────────────────────────────────

const homeView = () => (storage.get(HOMEVIEWSTORE) === 'overview' ? 'overview' : 'continue');

/** Inline-onclick target (Settings): which Home to show, from now on. */
export function setHomeView(view) {
  storage.set(HOMEVIEWSTORE, view === 'overview' ? 'overview' : 'continue');
  syncHomeView();
  renderDashboard();
}

/** Paint the choice in Settings. */
export function syncHomeView() {
  const view = homeView();
  document.querySelectorAll('.home-opt').forEach(b => {
    const on = b.dataset.home === view;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

/** The line of totals in the row under the tabs. */
function renderDashBar(sum, masters, binders) {
  const box = document.getElementById('dash-bar');
  if (!box) return;
  const line = el('div', 'dash-bar-text');
  const bits = [
    [sum.setCards, 'in Sets'],
    [masters.length > 1 ? 0 : sum.cards, 'in Master sets'],
  ].filter(([n]) => n > 0);
  const { owned, total } = binders.length === 1 ? countBinder(binders[0], true) : {};
  if (total) bits.push([`${owned} of ${total}`, `in ${binderName(binders[0])}`]);
  // Each is a collection of its own, so there is no total of them.
  if (masters.length > 1) bits.push([masters.length, 'master sets', true]);
  if (binders.length > 1) bits.push([binders.length, 'binders', true]);
  if (!bits.length) line.textContent = 'Nothing ticked yet';
  bits.forEach(([n, where, noCards], i) =>
    line.append(i ? ' · ' : '', el('strong', '', String(n)), noCards ? ` ${where}` : ` ${n === 1 ? 'card' : 'cards'} ${where}`),
  );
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
  const all = msetIds();
  const used = state.lastPlaces.filter(p => p.mode === 'master').map(p => p.set || MAIN);
  const last = used.find(id => all.includes(id)) || all[0]; // the Overview's lists are about this one
  const binderAll = binderIds();
  const lastIds = last ? [...msetTicks(last).cards] : [];
  const ids = {
    msIds: lastIds,
    tmsIds: binderAll.flatMap(id => [...binderTicks(id).cards]),
    setIds: [...state.ssChecked],
    pokemon: last ? msetOf(last).pokes : [],
  };
  const sum = summarise(ids);
  renderDashBar(sum, all, binderAll);
  // Whoever made a second set or binder is past the first page, ticks or not.
  if (sum.empty && all.length < 2 && binderAll.length < 2) {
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
  const sets = startedSets(state.ssChecked, meta || {}, extra, state.ssGalleries);
  const masters = all.map(id => ({ ...masterPlace(id), only: all.length === 1 })),
    master = masters.find(m => m.id === last),
    binders = binderAll.map(binderPlace);
  const ticks = new Map(masters.map(m => [m.id, m.ticks]));
  const shown = id => shownSet(id, state.ssGalleries);
  const places = state.lastPlaces.map(p => (p.mode === 'set' ? { ...p, set: shown(p.set) } : p));
  const at = continuePlace(places, {
    target: shown(state.ssTarget),
    sets,
    masters: ticks,
    binders: new Map(binders.map(b => [b.id, b.total])),
  });
  settlePlace(at);
  const row = at.mode === 'set' && sets.find(s => s.id === at.set && s.lang === at.lang);
  const place = row ? setPlace(row) : [...masters, ...binders].find(p => p.mode === at.mode && p.id === (at.set || MAIN));
  const now = { sets, master, masters, binders, place, dated: summarise({ ...ids, setDates: meta?.dates || {} }) };

  root.replaceChildren();
  (view === 'overview' ? renderOverview : renderContinue)(root, sum, now);
  const question = alsoInQuestion();
  if (question) root.firstElementChild.after(question);
  countMasters(masters);
}

let counting = 0;

/** Load what the Master sets' totals need, and draw Home again when there is something new. */
function countMasters(masters) {
  const mine = ++counting;
  const open = masters.filter(m => !m.total && !tried.has(askedFor(m.id)));
  if (!open.length) return;
  // Once each: a set that cannot be counted now must not be drawn again and again.
  open.forEach(m => tried.add(askedFor(m.id)));
  Promise.all(open.map(m => loadProgress(msetOf(m.id), msetTicks(m.id).cards))).then(() => {
    if (mine === counting && state.appMode === 'dash') renderDashboard();
  });
}
const tried = new Set();
const askedFor = id => listKey(msetOf(id)) + msetOf(id).langs;
