// =============================================================================
// ui/setup.js — the first setup: how it looks, how versions are ticked, what you collect.
//
// Shown once, to someone who has nothing in the app yet; Settings opens it again. Every
// choice is made at once by the same functions as in Settings, so Skip loses nothing.
// The colour buttons are copies of the ones in Settings, and the versions carry the same mark
// (.pv-opt), so what paints the choice there paints it here too.
// =============================================================================

import * as storage from '../storage.js';
import { hasNoLists } from '../state.js';
import { SETUPSTORE } from '../config.js';
import { closeApp } from './app-page.js';
import { whereSaved } from './banners.js';
import { startGoal } from './dashboard.js';
import { DEMO_VERSIONS, demoScan, demoTiles } from './demo-cards.js';
import { enterDialog, leaveDialog } from './dialog.js';
import { el, tapWord } from './dom.js';
import { importData } from './io.js';
import { setPrintView, syncPrintViewUI } from './printview.js';

const SEEDOT = { name: 'Seedot', num: '003', setName: 'Temporal Forces', at: 'sv/sv05/003' },
  NUZLEAF = { name: 'Nuzleaf', num: '004', setName: 'Temporal Forces', at: 'sv/sv05/004' },
  SHIFTRY = { name: 'Shiftry', num: '005', setName: 'Temporal Forces', at: 'sv/sv05/005' };

function button(cls, text, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

// ── THE STEPS ─────────────────────────────────────────────────────────────────

/** The two things to do with a card. The examples above it do both. */
function howTo() {
  const mouse = tapWord() === 'Click',
    box = el('div', 'setup-how');
  for (const [what, then] of [
    [`${tapWord()} a card`, 'It turns to colour: you have it.'],
    [mouse ? 'Hold or double-click a card' : 'Hold a card', 'It opens large, with its prices.'],
  ]) {
    const line = el('p');
    line.append(el('strong', '', what), el('span', '', then));
    box.append(line);
  }
  return box;
}

function lookStep() {
  const demo = el('div', 'setup-demo'),
    shades = el('div', 'setup-two'),
    grid = el('div', 'setup-three');
  demoTiles(demo, [SEEDOT, NUZLEAF, SHIFTRY], [SEEDOT.at]);
  const copies = what => [...document.querySelectorAll(`#settings-menu [${what}]`)].map(b => b.cloneNode(true));
  shades.append(...copies('data-shade'));
  grid.append(...copies('data-colour'));
  const restore = el('label', 'dash-link setup-restore', 'Used this on another device? Restore a backup'),
    file = el('input', 'sr-only');
  file.type = 'file';
  file.accept = 'application/json,.json';
  file.addEventListener('change', () => importData(file));
  restore.append(file);
  return [demo, howTo(), shades, grid, restore];
}

const WAYS = [
  ['off', 'Just the card', 'One tick, whichever version you have.', [SEEDOT, NUZLEAF], [SEEDOT.at]],
  [
    'chips',
    'Stacked on one card',
    'One card, with a small icon for each version.',
    [{ ...SEEDOT, more: { chips: DEMO_VERSIONS } }],
    [`${SEEDOT.at}#normal`],
  ],
  [
    'tiles',
    'Split into cards',
    'Each version has its own place in the list.',
    DEMO_VERSIONS.map(print => ({ ...SEEDOT, more: { print } })),
    [`${SEEDOT.at}#normal`],
  ],
];

function versionStep() {
  const ways = WAYS.map(([view, title, text, cards, ticked]) => {
    const way = el('div', 'setup-way'),
      pick = button('pv-opt setup-pick', null, () => {}),
      demo = el('div', 'setup-way-cards');
    pick.dataset.pv = view;
    pick.append(el('strong', '', title), el('span', '', text));
    demoTiles(demo, cards, ticked);
    way.append(pick, demo);
    // Trying a card of an option chooses that option too.
    way.addEventListener('click', () => setPrintView(view));
    way.addEventListener('keydown', e => (e.key === ' ' || e.key === 'Enter') && e.target.closest('.card') && setPrintView(view));
    return way;
  });
  const row = el('div', 'setup-ways');
  row.append(...ways);
  return [el('p', 'setup-lead', 'Reverse holo: the card shines around the picture. Do you want to tick it separately?'), row];
}

const GOALS = [
  ['set', 'A whole set', 'Every card of one set, such as Temporal Forces.', [SEEDOT.at, NUZLEAF.at, SHIFTRY.at]],
  [
    'mset',
    'A Pokémon, illustrator or theme',
    'For example every Seedot card, from all sets. This is a master set.',
    ['me/me01/013', 'ex/ex5/71', 'sm/sm7/11'],
  ],
  ['binder', 'Cards I choose', 'Only the cards you pick yourself. This is a binder.', [SHIFTRY.at, 'ex/ex5/71', NUZLEAF.at]],
];

function goalStep(run) {
  const goals = GOALS.map(([id, title, text, scans]) => {
    const b = button('setup-goal', null, () => {
        run.goal = run.goal === id ? null : id;
        goals.forEach(g => g.setAttribute('aria-pressed', String(g === b && !!run.goal)));
        run.sync();
      }),
      fan = el('span', 'setup-fan'),
      words = el('span', 'setup-goal-text');
    b.setAttribute('aria-pressed', String(run.goal === id));
    for (const at of scans) {
      const img = el('img');
      img.alt = '';
      img.src = demoScan(at);
      img.onerror = () => (img.style.visibility = 'hidden');
      fan.append(img);
    }
    words.append(el('strong', '', title), el('span', '', text));
    b.append(fan, words);
    return b;
  });
  return [
    el('p', 'setup-lead', 'Each list has its own ticks. A tick in one never shows in another.'),
    ...goals,
    el('p', 'setup-hint', `${whereSaved()[0]}. Back up with the gear at the top.`),
  ];
}

const STEPS = [
  ['How should it look?', lookStep],
  ['Normal or reverse holo?', versionStep],
  ['What do you collect?', goalStep],
];

// ── THE WINDOW ────────────────────────────────────────────────────────────────

/** The window's parts, empty. */
function frame() {
  const overlay = el('div', 'picker-overlay open setup'),
    box = el('div', 'picker-modal'),
    head = el('div', 'setup-head'),
    names = el('div', 'setup-names'),
    title = el('h2', '', ''),
    count = el('span', '', ''),
    bar = el('div', 'setup-bar'),
    fill = el('i'),
    body = el('div', 'picker-body'),
    foot = el('div', 'picker-foot');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'setup-title');
  title.id = 'setup-title';
  title.tabIndex = -1;
  names.append(title, count);
  bar.append(fill);
  box.append(head, bar, body, foot);
  overlay.append(box);
  return { overlay, box, head, names, title, count, fill, body, foot };
}

/** @param {{again?:boolean}} [opts] `again`: opened from Settings */
export function openSetup({ again = false } = {}) {
  if (document.querySelector('.setup')) return;
  const ui = frame();
  let step = 0;

  function finish(goal = null) {
    storage.set(SETUPSTORE, 'done');
    ui.overlay.remove();
    leaveDialog(ui.box);
    if (goal) startGoal(goal);
  }
  const goBack = () => (step ? show(step - 1) : finish());
  const back = button('app-back', '‹ Back', goBack),
    skip = button('app-back', again ? 'Close' : 'Skip', () => finish()),
    next = button('btn-main', '', () => (step < STEPS.length - 1 ? show(step + 1) : finish(run.goal)));
  const run = {
    goal: null,
    sync() {
      const last = step === STEPS.length - 1;
      next.textContent = !last ? 'Next' : run.goal ? 'Start' : again ? 'Done' : 'Look around first';
    },
  };

  function show(to) {
    step = to;
    const [title, content] = STEPS[step];
    ui.title.textContent = title;
    ui.count.textContent = `Step ${step + 1} of ${STEPS.length}`;
    ui.fill.style.width = `${((step + 1) / STEPS.length) * 100}%`;
    back.style.visibility = step ? '' : 'hidden';
    ui.body.replaceChildren(...content(run));
    ui.body.scrollTop = 0;
    syncPrintViewUI();
    run.sync();
    ui.title.focus({ preventScroll: true }); // read aloud, and Tab goes on from here
  }

  ui.head.append(back, ui.names, skip);
  ui.foot.append(next);
  document.body.append(ui.overlay);
  // The browser's back button goes one step back first.
  enterDialog(ui.box, goBack, ui.title);
  show(0);
}

/** Has this browser never been used for anything? */
const isNew = () => storage.get(SETUPSTORE) === null && hasNoLists();

/** Open it for someone new. Called once at boot, but not for a shared link: they came to look at that. */
export function initSetup() {
  if (isNew()) openSetup();
}

/** Inline-onclick target (Settings). */
export function setupAgain() {
  closeApp();
  openSetup({ again: true });
}
