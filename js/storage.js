// =============================================================================
// storage.js — the ONLY module that talks to localStorage directly.
//
// Why a wrapper: a future migration to a server / IndexedDB backend should only
// need to edit this file. And a swallowed quota error makes checklist/TMS data
// appear to vanish with no warning, so write failures go through a replaceable
// handler: banners.js installs the real one at boot, and until then a minimal
// always-on red banner guarantees the failure is never silent.
// =============================================================================

import { TMSCACHESTORE, IMGFAILSTORE } from './config.js';

/**
 * UI hook for storage write failures (quota exceeded, private-mode, etc.).
 * banners.js can override this via setQuotaErrorHandler().
 * @type {(key: string, err: unknown) => void}
 */
let onQuotaError = (key, err) => {
  console.error('[storage] write failed for key:', key, err);
  showFallbackBanner(FULL);
};
let onSaved = () => document.getElementById('storage-quota-banner')?.remove();

export const FULL = 'Storage is full: your last changes are not saved. Back up, then delete a list you no longer need.';

/**
 * Replace the default quota/write-error handler (called by banners.js).
 * @param {(key: string, err: unknown) => void} fn called once for a key, until it is saved
 * @param {() => void} saved called when nothing is waiting to be saved any more
 */
export function setQuotaErrorHandler(fn, saved) {
  onQuotaError = fn;
  onSaved = saved;
}

const failed = new Set(); // the keys the last write of which did not fit

/** What could not be saved is saved, or no longer matters: the warning goes. */
export function forgetFailures() {
  if (!failed.size) return;
  failed.clear();
  onSaved();
}

/** Bare-bones fixed banner so write failures are visible even before banners.js loads. */
function showFallbackBanner(msg) {
  let el = document.getElementById('storage-quota-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'storage-quota-banner';
    // Styled by css/style.css, which is a blocking <link> in <head> and so is always
    // parsed before this module can run.
    document.body.appendChild(el);
  }
  el.textContent = msg;
}

// ── BLOCKED ───────────────────────────────────────────────────────────────────
// A browser that blocks cookies and site data throws on every use of localStorage. The app
// then keeps everything in memory, until the page closes, and main.js says so. Decided once,
// at the first read: what is stored is not known, so nothing may be written over it later.
let memory; // Map: blocked. null: not blocked. undefined: not looked yet

export function isBlocked() {
  if (memory === undefined) {
    try {
      localStorage.getItem('tcg');
      Object.keys(localStorage);
      memory = null;
    } catch (err) {
      console.warn('[storage] blocked, nothing is saved:', err.message);
      memory = new Map();
    }
  }
  return memory !== null;
}

const read = key => (isBlocked() ? (memory.get(key) ?? null) : localStorage.getItem(key));
const write = (key, value) => (isBlocked() ? void memory.set(key, String(value)) : localStorage.setItem(key, value));

// ── RAW STRING ACCESS ─────────────────────────────────────────────────────────

/** @returns {string|null} */
export function get(key) {
  return read(key);
}

// Downloaded again when needed, so they make room for what cannot be.
const isCache = key => key.startsWith('tcgData') || key === TMSCACHESTORE || key === IMGFAILSTORE;

/** @returns {boolean} true on success, false if the write was rejected. */
export function set(key, value) {
  if (tryWrite(key, value)) return true;
  try {
    keys('tcg').filter(isCache).forEach(remove); // full: make room
    write(key, value);
  } catch (err) {
    if (isCache(key))
      console.warn('[storage] no room to cache', key); // nothing of the user's is lost
    else fail(key, err);
    return false;
  }
  saved(key);
  return true;
}

/** Something of the user's is not saved: say so, once until it is. */
export function fail(key, err) {
  if (failed.has(key)) return;
  failed.add(key);
  onQuotaError(key, err);
}

function tryWrite(key, value) {
  try {
    write(key, value);
  } catch {
    return false;
  }
  saved(key);
  return true;
}

function saved(key) {
  if (failed.delete(key) && !failed.size) onSaved();
}

export function remove(key) {
  if (isBlocked()) memory.delete(key);
  else localStorage.removeItem(key);
}

export function has(key) {
  return read(key) !== null;
}

/** All keys, optionally filtered by prefix (e.g. 'tcg' for the export feature). */
export function keys(prefix) {
  const all = isBlocked() ? [...memory.keys()] : Object.keys(localStorage);
  return prefix ? all.filter(k => k.startsWith(prefix)) : all;
}

// ── JSON HELPERS ──────────────────────────────────────────────────────────────

/** Parse a JSON value; on missing key or parse error, return `fallback`. */
export function getJSON(key, fallback) {
  try {
    const raw = read(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** @returns {boolean} true on success, false if the write was rejected. */
export function setJSON(key, value) {
  return set(key, JSON.stringify(value));
}
