// =============================================================================
// ui/setnav.js — "Jump to set": the list of sets beside the cards (Master sets).
//
// It lists the page's sets, jumps to them, shows how far each one is, and tracks which one
// you are looking at. From DOCK_MIN_PX it stands beside the cards; below that there is no
// room for both, and it slides over them.
//
// IMPORT DIRECTION: this module must NOT import masterset.js. tms.js already
// imports masterset, so that would close a cycle. It doesn't need to — it holds
// the set-block ELEMENTS, so it jumps by scrolling one of them into view, and
// "select every card in this set" is delegated by clicking the set head's own
// .set-select-btn, reusing the listener mkSetBlock already attached.
//
// Everything DOM-free (grouping, ids, query matching) lives in setnav-index.js so
// `node --test` can cover it without jsdom.
// =============================================================================

import * as storage from '../storage.js';
import { SETNAVSTORE } from '../config.js';
import { buildSetNavIndex, matchesNavQuery } from './setnav-index.js';
import { enterDialog, leaveDialog } from './dialog.js';
import { el } from './dom.js';

// Beside the cards from this width, a drawer over them below it. Keep in step with style.css.
const DOCK_MIN_PX = 1000;

// Row state lives here, NOT on the shared `state` object: it is owned by exactly
// this module, and every key added to that object is added to the name list
// tools/state-prefix-scan.mjs derives, which then fails the build on any bare
// identifier of the same name anywhere in js/**.
let rows = []; // [{ row, block, name, eraLabel, countEl, section }]
let sections = []; // [{ el, sets:number, shown:number }]
let query = '';
let open = false;
let spy = null; // IntersectionObserver over .set-head
let pointerInPanel = false;
let lastStickyH = -1; // last value published to --sticky-h, to skip no-op republishes
let stickyRaf = 0;

// ── SHELL ─────────────────────────────────────────────────────────────────────

function panel() {
  return document.getElementById('set-nav');
}
function listEl() {
  return document.getElementById('set-nav-list');
}
function scrimEl() {
  return document.getElementById('set-nav-scrim');
}

/**
 * The sticky header wraps to several rows and its height changes with the
 * viewport, so no fixed jump offset works. Publish the measured height as
 * --sticky-h; style.css turns it into scroll-margin-top on set blocks and era
 * labels, which scrollIntoView then honours without any manual arithmetic.
 */
function watchStickyHeight() {
  const top = document.querySelector('.sticky-top');
  if (!top || typeof ResizeObserver === 'undefined') return;
  const publish = h => {
    const px = Math.round(h);
    // Bail on a no-op republish. installSpy() disconnects and re-observes EVERY
    // .set-head in the document — 41 on the demo list, hundreds on a popular Pokémon —
    // so it must not run for a resize that did not actually change the height. The
    // sticky header re-wraps on window resizes and whenever a Pokémon chip is added or
    // removed, and ResizeObserver reports those as a burst; this collapses the burst
    // to at most one rebuild per genuine height change.
    if (px === lastStickyH) return;
    lastStickyH = px;
    document.documentElement.style.setProperty('--sticky-h', px + 'px');
    if (spy) installSpy(); // rootMargin is derived from it
  };
  publish(top.offsetHeight);
  new ResizeObserver(() => {
    // ResizeObserver can deliver several callbacks per frame; collapse them into one.
    if (stickyRaf) return;
    stickyRaf = requestAnimationFrame(() => {
      stickyRaf = 0;
      publish(top.offsetHeight);
    });
  }).observe(top);
}

function stickyH() {
  return parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sticky-h'), 10) || 140;
}

// ── OPEN / CLOSED ─────────────────────────────────────────────────────────────

function docked() {
  return window.innerWidth >= DOCK_MIN_PX;
}

function applyOpenState() {
  const p = panel();
  if (!p) return;
  const isDocked = docked();
  document.body.classList.toggle('sb-docked', open && isDocked);
  document.body.classList.toggle('sb-open', open && !isDocked);
  p.classList.toggle('open', open);
  p.setAttribute('aria-hidden', open ? 'false' : 'true');
  const btn = document.getElementById('set-nav-toggle');
  if (btn) {
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = isDocked ? (open ? 'Hide set list' : 'Set list') : 'Jump to set';
  }
  // Over the cards it is a dialog: the keyboard stays in it and Escape closes it.
  if (open && !isDocked) enterDialog(p, () => setOpen(false));
  else leaveDialog(p);
}

/** The set the top of the page shows, to come back to when the cards get another width. */
function setAtTop() {
  if (window.scrollY <= 0) return null;
  const top = stickyH() + 8;
  const r = rows.find(x => x.block.getBoundingClientRect().bottom > top);
  return r && { block: r.block, y: r.block.getBoundingClientRect().top };
}

function setOpen(next) {
  const at = docked() ? setAtTop() : null;
  open = next;
  // Only the choice made beside the cards is remembered: a drawer always closes again.
  if (docked()) storage.set(SETNAVSTORE, open ? '1' : '0');
  applyOpenState();
  if (at) window.scrollBy(0, at.block.getBoundingClientRect().top - at.y);
}

/** Inline-onclick target, published on window by main.js. */
export function toggleSetNav() {
  setOpen(!open);
}

// ── ROW RENDERING ─────────────────────────────────────────────────────────────

function jumpTo(block) {
  if (!block) return;
  block.scrollIntoView({ block: 'start', behavior: 'smooth' });
  // With content-visibility:auto the blocks above the target contribute their
  // estimated height, not their real one, so a long jump lands short and then
  // shifts as the newly-relevant grids lay out for real. Re-scroll once the
  // layout has settled, and flash the head so a residual few pixels don't matter.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      block.scrollIntoView({ block: 'start', behavior: 'auto' });
      const head = block.querySelector('.set-head');
      if (!head) return;
      head.classList.remove('sb-flash');
      void head.offsetWidth; // restart the animation
      head.classList.add('sb-flash');
    }),
  );
  if (!docked()) setOpen(false); // a drawer covers what you jumped to
}

function mkRow(entry, block) {
  const row = el('button', 'sb-row' + (entry.isJp ? ' jp' : ''));
  row.type = 'button';
  row.id = entry.navId;
  const name = el('span', 'sb-row-name', entry.name);
  const count = el('span', 'sb-row-count', '');
  row.append(name, count);
  row.addEventListener('click', () => jumpTo(block));
  // Shift-click selects/deselects the set instead of navigating to it, by
  // clicking the set head's own button — no duplicated selection logic here.
  row.addEventListener(
    'click',
    e => {
      if (!e.shiftKey) return;
      block.querySelector('.set-select-btn')?.click();
    },
    true,
  );
  return { row, count };
}

/**
 * Rebuild the index from #dyn's DIRECT CHILDREN.
 *
 * This walk (~40 elements for the default list) is the only representation that
 * is correct after fetchAndInjectJPCards splices JP blocks into computed
 * positions inside existing eras — reproducing that order from the card data
 * would mean duplicating the insertion logic. The name is the block's
 * data-name: its heading lists the set's names in the languages shown.
 *
 * @param {HTMLElement} container #dyn
 */
export function setNavRebuild(container) {
  const list = listEl();
  if (!list || !container) return;

  const blocks = [];
  const descriptors = [];
  for (const node of container.children) {
    const cl = node.classList;
    if (cl.contains('era-label')) {
      descriptors.push({ kind: 'era', label: node.textContent || '', series: node.dataset.series || null });
    } else if (cl.contains('set-block')) {
      descriptors.push({ kind: 'set', name: node.dataset.name, isJp: !!node.querySelector('.set-head.c-orange') });
      blocks.push(node);
    }
  }

  list.textContent = '';
  rows = [];
  sections = [];

  for (const section of buildSetNavIndex(descriptors)) {
    const wrap = el('div', 'sb-section');
    if (section.era) wrap.appendChild(el('div', 'sb-era', section.era.label));
    const rec = { el: wrap, sets: section.sets.length, shown: section.sets.length };
    for (const entry of section.sets) {
      const block = blocks[entry.index];
      const { row, count } = mkRow(entry, block);
      wrap.appendChild(row);
      rows.push({ row, block, name: entry.name, eraLabel: section.era?.label || '', countEl: count, section: rec });
    }
    sections.push(rec);
    list.appendChild(wrap);
  }

  setNavFilter();
  installSpy();
  updateEmpty();
  syncToggleVisibility();
}

/** Drop every row. Called before #dyn is wiped, so nothing points at dead nodes. */
export function setNavReset() {
  rows = [];
  sections = [];
  spy?.disconnect();
  spy = null;
  const list = listEl();
  if (list) list.textContent = '';
  updateEmpty();
  syncToggleVisibility(); // back to 0 rows ⇒ un-hide, ready for the coming rebuild
}

/** One set block's tallies changed: after a count of the page, or one tick. */
export function setNavSync(block, vis, done) {
  const r = rows.find(x => x.block === block);
  if (!r) return;
  r.countEl.textContent = vis ? `${done}/${vis}` : '';
  r.row.style.setProperty('--p', vis ? (done / vis).toFixed(3) : '0');
  r.row.classList.toggle('complete', vis > 0 && done === vis);
}

function applyRowVisibility(r) {
  // .set-out: the page's own view (All / Missing / Owned) left nothing of this set.
  const hidden = r.block.classList.contains('set-out') || !matchesNavQuery(r.name, r.eraLabel, query);
  r.row.hidden = hidden;
  return !hidden;
}

function updateSectionVisibility(rec) {
  if (!rec) return;
  const shown = rows.some(r => r.section === rec && !r.row.hidden);
  rec.el.hidden = !shown;
}

/** Show the rows that belong: the filter box changed, or the page hid or showed sets. */
export function setNavFilter() {
  for (const r of rows) applyRowVisibility(r);
  for (const rec of sections) updateSectionVisibility(rec);
  updateEmpty();
}

function updateEmpty() {
  const empty = document.getElementById('set-nav-empty');
  if (!empty) return;
  const any = rows.some(r => !r.row.hidden);
  empty.textContent = rows.length ? 'No sets match.' : 'No sets loaded yet.';
  empty.hidden = any;
}

// ── SCROLL SPY ────────────────────────────────────────────────────────────────

/**
 * Highlight the set you are currently looking at.
 *
 * Observes .set-head, never .cards-grid — and this is exactly why style.css puts
 * content-visibility on the GRID rather than on .set-block. Inside a skipped
 * subtree an element never reports intersecting, so heads must stay rendered or
 * the spy would go blind on precisely the off-screen sets it needs to track.
 */
function installSpy() {
  spy?.disconnect();
  if (!rows.length || typeof IntersectionObserver === 'undefined') {
    spy = null;
    return;
  }
  spy = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const block = entry.target.closest('.set-block');
        markCurrent(rows.find(r => r.block === block));
      }
    },
    { rootMargin: `-${stickyH()}px 0px -65% 0px`, threshold: 0 },
  );
  for (const r of rows) {
    const head = r.block?.querySelector('.set-head');
    if (head) spy.observe(head);
  }
}

function markCurrent(r) {
  if (!r) return;
  for (const other of rows) {
    if (other === r) continue;
    other.row.classList.remove('current');
    other.row.removeAttribute('aria-current');
  }
  r.row.classList.add('current');
  r.row.setAttribute('aria-current', 'true');
  // Don't fight a user who is scrolling the list themselves. The list's own scroll, not
  // scrollIntoView: beside the cards that would move the page as well.
  if (pointerInPanel || !open || r.row.hidden) return;
  const list = listEl(),
    box = list.getBoundingClientRect(),
    at = r.row.getBoundingClientRect();
  if (at.top < box.top) list.scrollTop -= box.top - at.top;
  else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom;
}

// ── MODE ──────────────────────────────────────────────────────────────────────

// TWO independent reasons the sidebar can be a dead control, tracked separately on
// purpose. setNavApplyMode used to write `t.style.display = ''` UNCONDITIONALLY on the
// way out of TMS, so a single shared flag would have had the mode switch un-hide a
// toggle that the one-set rule had hidden.
let hiddenForMode = false;
let hiddenForOneSet = false;

/**
 * Hide the panel, its scrim and the set list button when the sidebar has nothing to
 * offer; restore them when it does.
 *
 * LOAD-BEARING: this must NOT go through setOpen(false). setOpen persists to
 * SETNAVSTORE, so hiding a one-set page that way would silently overwrite the user's
 * open/closed preference for every other Pokémon they look at afterwards. Mirror what
 * TMS mode does instead — hide the elements, drop the body classes, and leave both
 * `open` and storage untouched, so the preference is still intact when a second set
 * arrives and the panel comes back.
 *
 * The body classes make room for the panel, so they go with it.
 */
function applyPanelVisibility() {
  const hide = hiddenForMode || hiddenForOneSet;
  const p = panel(),
    s = scrimEl(),
    t = document.getElementById('set-nav-toggle');
  if (t) t.style.display = hide ? 'none' : '';
  if (p) p.style.display = hide ? 'none' : '';
  if (s) s.style.display = hide ? 'none' : '';
  if (!hide) {
    applyOpenState();
    return;
  }
  document.body.classList.remove('sb-docked', 'sb-open');
  if (p) leaveDialog(p);
}

/**
 * One set is nothing to navigate BETWEEN — the whole page is that set.
 *
 * Hides at EXACTLY ONE row, never at zero. buildAll calls setNavReset before it wipes
 * #dyn, so the count legitimately passes through 0 on every single refresh; hiding
 * there would make the button blink out and back each time. Zero means "not built
 * yet", and setNavReset calling this is what UN-hides the toggle at the start of a
 * rebuild that may well produce more than one set.
 *
 * Called from setNavRebuild rather than once at boot because the count changes late:
 * fetchAndInjectJPCards runs un-awaited and rebuilds again, so a 1-set page can become
 * a 2-set page seconds after first paint.
 */
function syncToggleVisibility() {
  hiddenForOneSet = rows.length === 1;
  applyPanelVisibility();
}

/**
 * Only Master Set renders #dyn, and #dyn is the only thing this panel indexes. TMS's
 * main view is the Pokémon catalogue and the dashboard has no card list at all, so in
 * both the panel and its toggle are dead controls and get hidden outright.
 *
 * The test is `!== 'master'`, NOT `=== 'tms'`. Every "not TMS means Master" assumption
 * in this app broke the moment a third mode existed; this one would have shown an empty
 * set list over the dashboard.
 */
export function setNavApplyMode(mode) {
  hiddenForMode = mode !== 'master';
  applyPanelVisibility();
}

// ── INIT ──────────────────────────────────────────────────────────────────────

export function initSetNav() {
  const p = panel();
  if (!p) return;

  const head = el('div', 'sb-head');

  const top = el('div', 'sb-head-top');
  const title = el('span', 'sb-title', 'Jump to set');
  const closeBtn = el('button', 'sb-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close set list');
  closeBtn.addEventListener('click', () => setOpen(false));
  top.append(title, closeBtn);

  const search = el('input', 'sb-search');
  search.type = 'search';
  search.placeholder = 'Filter sets…';
  search.setAttribute('aria-label', 'Filter sets');
  search.addEventListener('input', e => {
    query = e.target.value;
    setNavFilter();
  });
  head.append(top, search);

  const list = el('div', 'sb-list');
  list.id = 'set-nav-list';
  const empty = el('div', 'sb-empty', 'No sets loaded yet.');
  empty.id = 'set-nav-empty';

  p.append(head, list, empty);
  p.addEventListener('pointerenter', () => {
    pointerInPanel = true;
  });
  p.addEventListener('pointerleave', () => {
    pointerInPanel = false;
  });

  scrimEl()?.addEventListener('click', () => setOpen(false));
  // Open where it stands beside the cards, unless it was closed there. Never at first over
  // them: a phone would open on the list instead of on the cards.
  open = docked() && storage.get(SETNAVSTORE) !== '0';

  watchStickyHeight();
  applyOpenState();
  window.matchMedia(`(min-width:${DOCK_MIN_PX}px)`).addEventListener('change', () => {
    open = docked() && storage.get(SETNAVSTORE) !== '0';
    applyPanelVisibility();
  });
}
