// =============================================================================
// ui/notify.js — the messages, on the page behind the gear (app-page.js).
//
// Status messages ("Loaded from cache", "N new cards", partial results, the
// placeholder-language notes) live here rather than as in-flow banners, which pushed
// the grid around and scrolled out of sight. The gear shows an unread count until they are
// opened. Of the two remaining in-flow banners (masterset mkBanner), only the
// failure is logged here; "Loading…" is not.
//
// NOT persisted, deliberately. Every entry describes THIS session's fetch, so a
// stored "Loaded from cache (5m ago)" would resurface days later, stale and wrong.
// If persistence is ever wanted the key would be NOTIFSTORE='tcgNotif_v1' in
// config.js (the tcg prefix is functional — storage.keys('tcg') drives export), and
// that is the point at which the log should move onto `state`.
//
// =============================================================================

import { onAppView } from './app-page.js';
import { pushNotice, unreadCount, gearLabel, cacheAge, toPlainText, nextNoticeId, dropNotice } from './notify-model.js';

const CAP = 30;

let log = [];
let lastSeenTs = 0;
// Keys already recorded this session. Standing facts (the placeholder-language notes)
// are re-emitted by every buildAll, and without this a Refresh would stack a second
// identical "Korean cards exist but…" row on top of the first. NOT applied to ordinary
// banners: "No new cards since last check" repeating IS the information.
const seenKeys = new Set();

// renderList clears its target outright, so the rows have a container of their own, beside
// the "Clear all" header.
function els() {
  return {
    count: document.getElementById('notif-count'),
    rows: document.getElementById('notif-rows'),
    head: document.getElementById('notif-head'),
    clear: document.getElementById('notif-clear-all'),
    live: document.getElementById('notif-live'),
    fresh: document.getElementById('notif-new'),
    gear: document.getElementById('app-open'),
  };
}

function renderBadge() {
  const { count, fresh, gear } = els();
  const unread = unreadCount(log, lastSeenTs);
  if (count) {
    count.textContent = String(unread);
    count.hidden = unread === 0;
  }
  if (fresh) {
    fresh.textContent = `${unread} new`;
    fresh.hidden = unread === 0;
  }
  // The count must not be visual-only.
  if (gear) gear.setAttribute('aria-label', gearLabel(unread));
}

function renderList() {
  const { rows, head } = els();
  if (!rows) return;
  rows.textContent = '';
  if (head) head.hidden = !log.length; // nothing to clear ⇒ no "Clear all"
  if (!log.length) {
    const empty = document.createElement('div');
    empty.className = 'notif-empty';
    empty.textContent = 'No messages yet.';
    rows.appendChild(empty);
    return;
  }
  // Newest first: the reason you opened the panel is almost always the latest thing.
  for (const n of [...log].reverse()) {
    const row = document.createElement('div');
    row.className = `notif-item notif-${n.level}`;
    const text = document.createElement('span');
    text.className = 'notif-text';
    text.textContent = n.text; // textContent, not innerHTML: stored as plain text
    const when = document.createElement('time');
    when.className = 'notif-when';
    when.dateTime = new Date(n.ts).toISOString();
    when.textContent = cacheAge(n.ts);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'notif-close';
    close.textContent = '×';
    close.title = 'Dismiss';
    close.setAttribute('aria-label', `Dismiss: ${n.text}`);
    close.addEventListener('click', () => dismiss(n.id));
    row.append(text, when, close);
    rows.appendChild(row);
  }
}

/** Drop one entry. renderBadge recomputes from the log, so an unread row decrements it. */
function dismiss(id) {
  log = dropNotice(log, id);
  renderBadge();
  renderList();
}

/** Drop everything. */
function clearAll() {
  log = [];
  renderBadge();
  renderList();
}

/** Map a banner variant class to a coarse level for styling and screen-reader urgency. */
function levelFor(cls) {
  if (cls === 'banner-error') return 'error';
  if (cls === 'banner-amber') return 'warn';
  return 'info';
}

/**
 * Record a notice.
 *
 * @param {string} html  the banner's HTML; stored as plain text
 * @param {string} cls   the banner variant class
 * @param {object} [opts]
 * @param {string} [opts.once] record at most once per session under this key
 */
export function record(html, cls, { once = null } = {}) {
  if (once) {
    if (seenKeys.has(once)) return;
    seenKeys.add(once);
  }
  const text = toPlainText(html);
  if (!text) return;
  log = pushNotice(log, { id: nextNoticeId(), ts: Date.now(), text, level: levelFor(cls), once }, CAP);
  renderBadge();
  renderList();

  const { live } = els();
  // Banners are appended into #dyn, which nothing announces. aria-live goes on this
  // small dedicated node instead — never on #dyn itself, which would try to announce
  // a 776-tile render.
  if (live) live.textContent = text;
}

/** Take back what was recorded under `once`, as it is no longer true. It may be said again. */
export function withdraw(once) {
  if (!seenKeys.delete(once)) return;
  log = log.filter(n => n.once !== once);
  renderBadge();
  renderList();
}

/** Wire the messages. Safe to call once at boot; no-op if the markup is absent. */
export function initNotify() {
  const { rows, clear } = els();
  if (!rows) return;
  renderBadge();
  renderList();
  // addEventListener, not an inline onclick=: the header comment's promise that this
  // module needs no entry in main.js's window manifest is worth keeping.
  clear?.addEventListener('click', clearAll);
  onAppView('notif-menu', () => {
    lastSeenTs = Date.now(); // opening them is what clears the count
    renderBadge();
    renderList(); // the relative times
  });
}
