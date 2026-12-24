// =============================================================================
// ui/io.js — backup/transfer + shareable view sessions.
//   • exportData()  : download every tcg* key as one JSON envelope.
//   • importData()  : restore an envelope, then reload. The file is read and checked by
//                     import-model.js before anything here changes.
//   • migrateCheckedOnBoot : move ids in old localStorage to their current form, once.
//   • sessions      : settings-only base64url hash (mode, filters, pokémon list,
//                     sort, palette, chosen set, print view) — auto-saved,
//                     auto-restored, URL-shareable.
// =============================================================================

import {
  state, saveChk, saveMsPrints, saveSetChk, saveSsPrints, saveTms, saveTmsPrints, saveTmsCache, flushAll,
  saveMode, saveFilter, saveTmsFilter, savePoke, saveSort, clearCardCache, saveSetTarget, savePrintView,
} from '../state.js';
import * as storage from '../storage.js';
import {
  SCHEMA_VERSION, CACHESTORE, TMSCACHESTORE, PALETTE_KEY, SESSIONSTORE, isValidMode, isValidPrintView,
} from '../config.js';
import { migrateIdToken } from '../api/id-migration.js';
import { migratePrintId } from './prints-model.js';
import { EXPORT_TOOL, PRINT_STORES, readBackup } from './import-model.js';
import { encodeSessionPayload, decodeSession, safeSetId } from './session-codec.js';

// ─────────────────────────── EXPORT ───────────────────────────
export function exportData() {
  // The checklist AND both TMS blobs are debounced — land every pending write
  // before reading the keys back, or a backup taken right after a click misses it.
  flushAll();
  const keys = {};
  storage.keys('tcg').forEach(k => {
    // Skip the MS card cache. It is the single largest key by far (hundreds of
    // KB) and importData discards it anyway to force a fresh TCGdex fetch, so
    // carrying it just bloated every backup file with data nothing reads.
    if (k === CACHESTORE) return;
    const v = storage.get(k);
    if (v != null) keys[k] = v;
  });
  const payload = {
    tool: EXPORT_TOOL,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    keys,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tcg-export-${payload.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// ─────────────────── BOOT MIGRATION (one-time) ───────────────────
// Stored ids may be in pokemontcg.io form, or carry the padded Sword & Shield numbers an
// earlier version wrote ("swsh7-005"). Both are moved to the TCGdex id before the first
// render. Runs once, guarded by a flag: bump it if the id rules change again.
const MIGRATED_FLAG = 'tcgMigrated_v2';

/** A new Set with every id moved, or null when none had to. */
function movedIds(ids, move) {
  const out = new Set([...ids].map(id => typeof id === 'string' ? move(id) : id));
  return [...ids].some(id => !out.has(id)) ? out : null;
}

export function migrateCheckedOnBoot() {
  if (storage.get(MIGRATED_FLAG)) return;

  const lists = [
    ['checked', migrateIdToken, saveChk], ['msPrints', migratePrintId, saveMsPrints],
    ['ssChecked', migrateIdToken, saveSetChk], ['ssPrints', migratePrintId, saveSsPrints],
    ['tmsIncluded', migrateIdToken, saveTms], ['tmsPrints', migratePrintId, saveTmsPrints],
  ];
  for (const [name, move, save] of lists) {
    const moved = movedIds(state[name], move);
    if (moved) { state[name] = moved; save(); }
  }

  // TMS per-Pokémon cache (entry ids) → then rebuild the id→Pokémon index so tile
  // counts stay correct without reopening every popup.
  let cacheChanged = false;
  for (const [, cards] of state.tmsPokeCache) {
    for (const c of cards) {
      const m = migrateIdToken(c.id);
      if (m !== c.id) { c.id = m; cacheChanged = true; }
    }
  }
  if (cacheChanged) {
    state._tmsCardPokemon.clear();
    for (const [poke, cards] of state.tmsPokeCache) for (const c of cards) state._tmsCardPokemon.set(c.id, poke);
    saveTmsCache();
  }

  storage.remove('tcgMigrated_v1');
  storage.set(MIGRATED_FLAG, '1');
}

// ─────────────────────────── IMPORT ───────────────────────────

/** Put back what a failed import had changed. It all fitted before, so it fits again. */
function restoreKeys(before) {
  for (const key of before.keys()) storage.remove(key);
  for (const [key, value] of before) if (value !== null) storage.set(key, value);
}

/** Write a checked backup. @returns {boolean} false when it did not fit (nothing changed) */
function writeBackup({ writes, clear }) {
  const touched = [...writes.map(([key]) => key), ...clear];
  const before = new Map(touched.map(key => [key, storage.get(key)]));
  // Refetched after the reload, and by far the biggest thing stored: make room first.
  clearCardCache();
  for (const key of touched) storage.remove(key);
  for (const [key, value] of writes) {
    if (storage.set(key, value)) continue;
    if (key === TMSCACHESTORE) { storage.remove(key); continue; }   // only a cache
    restoreKeys(before);
    return false;
  }
  return true;
}

/** `input` is the <input type="file">. Reloads so the restored state takes effect. */
export async function importData(input) {
  const file = input?.files?.[0];
  if (!file) return;
  const fail = why => { alert(`Import failed: ${why}`); input.value = ''; };

  let text;
  try { text = await file.text(); } catch { fail('could not read the file.'); return; }
  const backup = readBackup(text);
  if (backup.error) { fail(backup.error); return; }

  flushAll();   // or a tick made just now would be written over the backup
  const now = PRINT_STORES.reduce((n, [, cardKey]) => n + (storage.getJSON(cardKey, [])?.length || 0), 0);
  if (!confirm(`This backup has ${backup.cards} ticks. It will REPLACE the ${now} you have now. Continue?`)) {
    input.value = '';
    return;
  }
  if (!writeBackup(backup)) { fail('there is not enough storage space. Your data is unchanged.'); return; }
  alert('Import complete.\n\nThe page will now reload.');
  location.reload();
}

// ──────────────────── SESSIONS (settings-only hash) ────────────────────
// The codec (encodeSessionPayload/decodeSession) lives in ./session-codec.js: pure
// logic, importable without pulling in state.js or the DOM.
function currentPalette() {
  const m = document.body.className.match(/palette-[\w-]+/);
  return m ? m[0] : '';
}

export function encodeSession() {
  return encodeSessionPayload({
    v: SCHEMA_VERSION,
    mode: state.appMode,
    msf: [...state.activeLangs],
    tmsf: [...state.tmsActiveLangs],
    pokes: state.pokemonList,
    sort: state.sortDesc ? 'd' : 'a',
    pal: currentPalette(),
    // Single-set mode: the chosen set IS the view. Its language follows from the set
    // itself, and the picker's own language is device-local chrome (like SETNAVSTORE),
    // so neither rides the hash. The CHECKLIST is data and stays out too.
    set: state.ssTarget || '',
    // How prints are shown ('off' | 'chips' | 'tiles'). A setting, like the filters; the
    // print checklists themselves are data and stay out, exactly like the card ones.
    pv: state.printView,
  });
}

export { decodeSession };

// A session payload arrives from the URL fragment, so every field in it is
// attacker-controlled: anyone can hand a victim a "#s=…" link. `pokes` in
// particular ends up in the page title, the Pokémon chips, the set dividers and
// the print heading, so it is validated here as well as escaped at each sink
// (defence in depth — one missed sink should not be exploitable).
//
// Deliberately conservative: Unicode letters and digits (Flabébé, Nidoran♀,
// Porygon-Z, Mr. Mime, Type: Null all pass) plus the handful of punctuation real
// names use. No <, >, &, ", /, =, backtick or control characters.
const POKE_NAME_RE = /^[\p{L}\p{N} .':\-♀♂]{1,32}$/u;
const MAX_POKES = 50;
const PALETTE_RE = /^palette-[\w-]{1,40}$/;
// safeSetId lives in session-codec.js — pure, and its regression needs a Node test that
// cannot import this file (state.js reads localStorage at module load).

// Apply a decoded settings payload to state + persistence. Does NOT re-render —
// callers either run during boot (before first render) or reload afterwards.
export function applySession(p) {
  if (!p || typeof p !== 'object') return false;
  // isValidMode, not a second inline whitelist: this one and state.js's boot read used
  // to be the two places that decided what a mode is, and they drifted by construction —
  // a mode added to one was silently dropped by the other.
  if (isValidMode(p.mode)) state.appMode = p.mode;
  if (Array.isArray(p.msf)) state.activeLangs = new Set(p.msf);
  if (Array.isArray(p.tmsf)) state.tmsActiveLangs = new Set(p.tmsf);
  // Attacker-controlled like every other field here — this one is interpolated into a
  // TCGdex request path and into the page title, so it is constrained to the shape a
  // real set id has (sv05, base1, swshp, swsh12.5, A1a) and nothing else.
  if (typeof p.set === 'string') {
    state.ssTarget = safeSetId(p.set) ? p.set : null;
  }
  // Whitelisted, like the mode. A link from before per-print tracking has no `pv` and
  // leaves the recipient's own choice alone.
  if (isValidPrintView(p.pv)) state.printView = p.pv;
  if (Array.isArray(p.pokes) && p.pokes.length) {
    const pokes = p.pokes
      .filter(n => typeof n === 'string' && POKE_NAME_RE.test(n))
      .slice(0, MAX_POKES);
    if (pokes.length) {
      const changed = pokes.join('|') !== state.pokemonList.join('|');
      state.pokemonList = pokes;
      if (changed) clearCardCache();   // different Pokémon → stale MS cache, force refetch
    }
  }
  if (p.sort) state.sortDesc = (p.sort === 'd');
  if (typeof p.pal === 'string') {
    document.body.className = document.body.className.replace(/palette-[\w-]+/g, '').replace(/\s+/g, ' ').trim();
    // '' is the legitimate "no palette" value from currentPalette(). Anything
    // else must match the palette-* shape: classList.add throws
    // InvalidCharacterError on a space-bearing token, aborting the whole restore.
    if (p.pal === '') {
      storage.set(PALETTE_KEY, '');
    } else if (PALETTE_RE.test(p.pal)) {
      document.body.classList.add(p.pal);
      storage.set(PALETTE_KEY, p.pal);
    }
  }
  // Persist to the individual keys so the restored view sticks across reloads.
  saveMode(); saveFilter(); saveTmsFilter(); savePoke(); saveSort();
  saveSetTarget(); savePrintView();
  return true;
}

export function saveSession() {
  try { storage.set(SESSIONSTORE, encodeSession()); } catch (e) { /* quota handled in storage.js */ }
}

// One language-pill click writes tcgFilter_v1 and then fires 'tcg:settings-changed',
// which main.js wires to saveSession — a second JSON.stringify + btoa + write for
// the same gesture. Coalesce those: the session hash is a convenience snapshot, so
// it can lag the click by a moment, as long as it always lands before the tab goes.
let sessionTimer = null;
export function saveSessionSoon() {
  if (sessionTimer !== null) clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => { sessionTimer = null; saveSession(); }, 400);
}
export function flushSession() {
  if (sessionTimer === null) return;
  clearTimeout(sessionTimer); sessionTimer = null;
  saveSession();
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushSession);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSession(); });
}

/** Read a session from the URL fragment (#s=…). URL beats the stored session. */
export function sessionFromUrl() {
  const m = (location.hash || '').match(/[#&]s=([^&]+)/);
  return m ? decodeSession(m[1]) : null;
}

/** Manual restore: apply a pasted #s= link/code, or (blank) the last saved session. */
export function restoreSession() {
  const pasted = prompt('Paste a shared view link or code to apply it,\nor leave blank to restore your last saved view:', '');
  if (pasted === null) return;                 // cancelled
  let p;
  if (pasted.trim()) {
    const m = pasted.match(/[#&?]s=([^&\s]+)/);  // accept a full link or a bare code
    p = decodeSession(m ? m[1] : pasted.trim());
    if (!p) { alert('That doesn\u2019t look like a valid view link or code.'); return; }
  } else {
    p = decodeSession(storage.get(SESSIONSTORE));
    if (!p) { alert('No saved session to restore yet.'); return; }
  }
  if (applySession(p)) location.reload();
}

/** Copy a shareable link (current view settings in #s=) to the clipboard. */
export function shareSession() {
  const link = `${location.origin}${location.pathname}#s=${encodeSession()}`;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(link).then(
      () => alert(`Shareable link copied to clipboard:\n\n${link}`),
      () => prompt('Copy this shareable link:', link),
    );
  } else {
    prompt('Copy this shareable link:', link);
  }
}
