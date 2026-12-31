// =============================================================================
// ui/io.js — backup/transfer + shareable view sessions.
//   • exportData()  : download every tcg* key as one JSON envelope.
//   • importData()  : restore an envelope, then reload. The file is read and checked by
//                     import-model.js before anything here changes.
//   • migrateCheckedOnBoot : move ids in old localStorage to their current form, once.
//   • sessions      : settings-only base64url hash (mode, filters, pokémon list,
//                     sort, palette, chosen set, print view), shared as a link.
// =============================================================================

import {
  state,
  addMset,
  binderTicks,
  dropUnsaved,
  unsavedTicks,
  changeMset,
  msetOf,
  msetTicks,
  openMset,
  saveSetChk,
  saveSsPrints,
  saveTmsCache,
  flushAll,
  hasNoLists,
  saveMode,
  saveTmsFilter,
  clearCardCache,
  saveSetTarget,
  savePrintView,
} from '../state.js';
import * as storage from '../storage.js';
import { binderIds, binderName, extraBinders, keysOfBinder } from '../binders.js';
import { extraIds, keysOfMset, msetIds } from '../msets.js';
import {
  SCHEMA_VERSION,
  CACHESTORE,
  TMSCACHESTORE,
  PALETTE_KEY,
  BACKUPSTORE,
  SETUPSTORE,
  isValidMode,
  isValidPrintView,
} from '../config.js';
import { migrateIdToken } from '../api/id-migration.js';
import { ask, historySettled } from './ask.js';
import { tellBlocked } from './banners.js';
import { migratePrintId } from './prints-model.js';
import { EXPORT_TOOL, backupVersion, describeLists, readBackup } from './import-model.js';
import { LINK_POKES, madeOf, msetName, readMset, sameContents } from './mset-model.js';
import { encodeSessionPayload, decodeSession, safeSetId } from './session-codec.js';

// ─────────────────────────── EXPORT ───────────────────────────
export function exportData() {
  // The checklist AND both TMS blobs are debounced — land every pending write
  // before reading the keys back, or a backup taken right after a click misses it.
  flushAll();
  const exportedAt = new Date().toISOString();
  storage.set(BACKUPSTORE, exportedAt); // first, so the file says it too
  const keys = {};
  storage.keys('tcg').forEach(k => {
    // Skip the MS card cache. It is the single largest key by far (hundreds of
    // KB) and importData discards it anyway to force a fresh TCGdex fetch, so
    // carrying it just bloated every backup file with data nothing reads.
    if (k === CACHESTORE) return;
    const v = storage.get(k);
    if (v != null) keys[k] = v;
  });
  for (const [key, ids] of unsavedTicks()) keys[key] = JSON.stringify(ids); // the storage is full
  const payload = { tool: EXPORT_TOOL, schemaVersion: backupVersion(keys), exportedAt, keys };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tcg-backup-${exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  document.dispatchEvent(new CustomEvent('tcg:backed-up'));
}

// ─────────────────── BOOT MIGRATION (one-time) ───────────────────
// Stored ids may be in pokemontcg.io form, or carry the padded Sword & Shield numbers an
// earlier version wrote ("swsh7-005"). Both are moved to the TCGdex id before the first
// render. Runs once, guarded by a flag: bump it if the id rules change again.
const MIGRATED_FLAG = 'tcgMigrated_v2';

/** A new Set with every id moved, or null when none had to. */
function movedIds(ids, move) {
  const out = new Set([...ids].map(id => (typeof id === 'string' ? move(id) : id)));
  return [...ids].some(id => !out.has(id)) ? out : null;
}

function replaceAll(set, ids) {
  set.clear();
  ids.forEach(id => set.add(id));
}

export function migrateCheckedOnBoot() {
  if (storage.get(MIGRATED_FLAG)) return;

  const binders = binderIds().map(binderTicks);
  for (const ticks of [...msetIds().map(msetTicks), ...binders, ...binders.map(b => b.owned)]) {
    const cards = movedIds(ticks.cards, migrateIdToken),
      prints = movedIds(ticks.prints, migratePrintId);
    if (cards) replaceAll(ticks.cards, cards);
    if (prints) replaceAll(ticks.prints, prints);
    if (cards || prints) ticks.save();
  }

  const lists = [
    ['ssChecked', migrateIdToken, saveSetChk],
    ['ssPrints', migratePrintId, saveSsPrints],
  ];
  for (const [name, move, save] of lists) {
    const moved = movedIds(state[name], move);
    if (moved) {
      state[name] = moved;
      save();
    }
  }

  // TMS per-Pokémon cache (entry ids) → then rebuild the id→Pokémon index so tile
  // counts stay correct without reopening every popup.
  let cacheChanged = false;
  for (const [, cards] of state.tmsPokeCache) {
    for (const c of cards) {
      const m = migrateIdToken(c.id);
      if (m !== c.id) {
        c.id = m;
        cacheChanged = true;
      }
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
function writeBackup({ writes, clear, extra }) {
  // The Master sets and binders it does not have go: the question named them (importData).
  const keys = storage.keys('tcg');
  const gone = [
    ...extraIds(keys)
      .filter(id => !extra.msets.includes(id))
      .flatMap(keysOfMset),
    ...extraBinders(keys)
      .filter(id => !extra.binders.includes(id))
      .flatMap(keysOfBinder),
  ];
  const touched = [...writes.map(([key]) => key), ...clear, ...gone];
  const before = new Map(touched.map(key => [key, storage.get(key)]));
  // Refetched after the reload, and by far the biggest thing stored: make room first.
  clearCardCache();
  for (const key of touched) storage.remove(key);
  for (const [key, value] of writes) {
    if (storage.set(key, value)) continue;
    if (key === TMSCACHESTORE) {
      storage.remove(key);
      continue;
    } // only a cache
    restoreKeys(before);
    return false;
  }
  dropUnsaved(touched);
  flushAll(); // a list the backup leaves alone may fit now
  return true;
}

/** Is there something of the user's under this key, to be left alone when a backup is damaged? */
function isHere(key) {
  const raw = storage.get(key);
  return (raw !== null && raw !== '[]') || !!unsavedTicks().get(key)?.length;
}

/** `input` is the <input type="file">. Reloads so the restored state takes effect. */
export async function importData(input) {
  const file = input?.files?.[0];
  if (!file) return;
  const fail = why => {
    ask.tell('Could not restore', `${why[0].toUpperCase()}${why.slice(1)}`);
    input.value = '';
  };
  if (storage.isBlocked()) {
    input.value = '';
    tellBlocked();
    return;
  }

  let text;
  try {
    text = await file.text();
  } catch {
    fail('could not read the file.');
    return;
  }
  flushAll(); // or a tick made just now would be written over the backup
  const backup = readBackup(text, isHere);
  if (backup.error) {
    fail(backup.error);
    return;
  }

  const stored = key => {
    const list = unsavedTicks().get(key) || storage.getJSON(key, null);
    return Array.isArray(list) ? list : [];
  };
  const msets = msetIds().map(id => ({ id, name: msetName(msetOf(id)) }));
  const binders = binderIds().map(id => ({ id, name: binderName(id) }));
  const now = describeLists(stored, state.printView !== 'off', msets, binders);
  const bad = backup.damaged;
  const holds = [
    ...(bad ? [`Damaged, so not restored: ${bad.names.join(', ')}.${bad.stays ? ' What you have of that stays as it is.' : ''}`] : []),
    `${bad ? 'What can be restored' : 'In the backup'}: ${backup.holds}`,
  ];
  // Someone new, on a second device, has nothing to replace.
  const sure = await ask.confirm(
    hasNoLists()
      ? { title: bad ? 'Restore the rest of this backup?' : 'Restore this backup?', text: holds, act: 'Restore' }
      : {
          title: bad ? 'Replace the rest with this backup?' : 'Replace everything with this backup?',
          text: [...holds, `You have now: ${now}`],
          act: 'Replace',
          danger: true,
        },
  );
  if (!sure) {
    input.value = '';
    return;
  }
  if (!writeBackup(backup)) {
    fail('there is not enough storage space. Your data is unchanged.');
    return;
  }
  storage.set(SETUPSTORE, 'done'); // an older backup does not say so
  await ask.tell('Backup restored', 'The page reloads now.');
  await historySettled();
  location.reload();
}

// ──────────────────── SESSIONS (settings-only hash) ────────────────────
// The codec (encodeSessionPayload/decodeSession) lives in ./session-codec.js: pure
// logic, importable without pulling in state.js or the DOM.
function currentPalette() {
  const m = document.body.className.match(/palette-[\w-]+/);
  return m ? m[0] : '';
}

/** How many Pokémon of the open Master set do not go in a link. */
const leftOut = () => (state.appMode === 'master' && state.msOpen ? Math.max(0, state.pokemonList.length - LINK_POKES) : 0);

export function encodeSession() {
  return encodeSessionPayload({
    v: SCHEMA_VERSION,
    mode: state.appMode,
    // One Master set, and only when it is what you are looking at. Your other sets stay out.
    ...(state.appMode === 'master' && state.msOpen
      ? {
          msf: [...state.activeLangs],
          pokes: state.pokemonList.slice(0, LINK_POKES),
          ...(leftOut() && { more: leftOut() }),
          parts: state.msParts,
          name: state.msName,
          ...(state.msCameos && { cam: true }),
          ord: state.msOrder,
        }
      : {}),
    tmsf: [...state.tmsActiveLangs],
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
// attacker-controlled: anyone can hand a victim a "#s=…" link. The names in it end up in
// the page title, the chips, the set dividers and the print heading, so they are checked here
// (readMset leaves out what no name has, "<" for one) as well as escaped at each sink.

/**
 * The Master set a link brings, or null. A link to another page has none, or an old one's list.
 * `left`: how many Pokémon it had besides those, as the link says, or as they are cut off here.
 */
function sharedMset(p) {
  if (!p || (p.mode && p.mode !== 'master')) return null;
  const set = readMset({
    name: p.name,
    pokes: p.pokes,
    parts: p.parts,
    langs: p.msf || ['EN'],
    cameos: p.cam === true,
    order: p.ord ?? (p.sort === 'a' ? 'old' : ''),
  });
  const pokes = set.pokes.slice(0, LINK_POKES),
    said = Number.isInteger(p.more) && p.more > 0 && p.more < 10000 ? p.more : 0;
  return pokes.length || set.parts.length ? { ...set, pokes, left: said + set.pokes.length - pokes.length } : null;
}

const mineLike = set => msetIds().find(id => sameContents(msetOf(id), set));

/** Open the Master set of a link: yours when you have the same one, else a new one beside yours. */
function openShared(set) {
  const mine = mineLike(set),
    id = mine ?? addMset(set);
  if (!id) return;
  openMset(id);
  if (mine) changeMset(id, { langs: set.langs, ...(set.order && { order: set.order }) });
  state.msOpen = true;
}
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
  const shared = sharedMset(p);
  if (shared) openShared(shared);
  if (typeof p.pal === 'string') {
    document.body.className = document.body.className
      .replace(/palette-[\w-]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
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
  saveMode();
  saveTmsFilter();
  saveSetTarget();
  savePrintView();
  return true;
}

const linkCode = text => text.match(/[#&?]s=([^&\s]+)/)?.[1];

/**
 * Take the view out of the address (#s=…). Used once: left there, every reload would apply it again.
 * @returns {object|false|null} null without one, false for one that cannot be read
 */
export function takeSessionFromUrl() {
  if (!/[#&]s=/.test(location.hash || '')) return null;
  const code = linkCode(location.hash);
  history.replaceState(null, '', location.pathname + location.search);
  return (code && decodeSession(code)) || false;
}

export const tellBadLink = () =>
  ask.tell('This link cannot be read', 'A part of it is missing. Ask for the link again, or copy all of it.');

/** A link may bring a Master set, and has filters and a theme: ask before it adds one to yours. */
export async function acceptsSession(p) {
  const set = sharedMset(p);
  if (!set || mineLike(set) || (!set.left && !msetIds().length)) return !!p;
  const name = set.name ? `“${set.name}” (${madeOf(set)})` : `“${msetName(set)}”`;
  return ask.confirm({
    title: 'Open this shared view?',
    text: [
      `It adds the master set ${name}, and changes your filters and theme.`,
      ...(set.left ? [`${set.left} more Pokémon did not fit in the link.`] : []),
      'Your own lists and ticks do not change.',
    ],
    act: 'Open',
  });
}

/** Open a pasted link or code, the same way as following it. */
export async function openSharedView() {
  const given = await ask.text({ title: 'Paste the link of a shared view', value: '', act: 'Open' });
  const pasted = given?.trim();
  if (!pasted) return;
  const code = linkCode(pasted) || pasted;
  if (!decodeSession(code)) {
    if (linkCode(pasted)) tellBadLink();
    else ask.tell('This is not a link of a shared view');
    return;
  }
  await historySettled();
  location.hash = `s=${code}`; // main.js reloads on it
}

/** Copy a shareable link (current view settings in #s=) to the clipboard. */
export function shareSession() {
  const link = `${location.origin}${location.pathname}#s=${encodeSession()}`;
  // Said here too: who gets the link may not know what should be in it.
  const n = state.pokemonList.length,
    short = leftOut() ? [`Only the first ${LINK_POKES} of your ${n} Pokémon fit in it.`] : [];
  const byHand = () => ask.text({ title: 'Copy this link', text: short, value: link, readOnly: true });
  if (!navigator.clipboard?.writeText) return byHand();
  return navigator.clipboard
    .writeText(link)
    .then(() => ask.tell('Link copied', [...short, 'It opens this view. Your ticks are not in it.']), byHand);
}
