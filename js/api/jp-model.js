// =============================================================================
// jp-model.js — Japanese card identity: stable ids, eras, and the one-time migration of
// the two old id formats. Pure (no DOM, no fetch, no state), shared by the browser, the
// build (tools/) and the tests.
//
// THE ID: `JP_{setKey}_{numKey}`, e.g. JP_miracle-of-the-desert_1. All lower case.
//   setKey  the set's name slugged (local-images.setSlug); a name two sets share
//           ("Battle Academy", "Champion Road") gets its code appended. Once
//           published, a set keeps its key (assignJpKeys, `prior`).
//   numKey  the card number without padding or total ("001/053" → "1"); a card with no
//           printed number — every Japanese WotC and early-DP card — is keyed on its
//           name instead ("n-pikachu"), with "-2", "-3" for repeats within a set.
// The same `{setKey}/{numKey}` names the card's hosted image (img/jp/…), so a tile and
// its file can never disagree about which card they are.
//
// WHY IT CHANGED: Master Set used `JP_jp_{pokemon}_{set}_{index}`, where index counted
// every JP row rendered so far — adding one card anywhere shifted every tick after it.
// TMS used `JP_{code|set}_{number}`, which was stable but disagreed with Master Set.
// =============================================================================

import { setSlug, cardNumber, plainNumber } from './local-images.js';
import { JP_BULBA_SET_MAP } from './bulba-jp.js';

const blank = n => n == null || String(n).trim() === '' || String(n).trim() === 'null';

/**
 * Card number → key; numberless cards fall back to their name. A number that is not
 * slug-safe is slugged, so the id stays isStableJpId: PokéWallet and TCGplayer number
 * Vending Machine Series 3's rule cards "Recommended Rules No. 2" → "recommended-rules-no-2"
 * (until 2026-11-29 the key kept the spaces and dot; migrateJpId moves those ticks).
 */
export function jpNumKey(number, name) {
  if (blank(number)) return `n-${setSlug(name)}`;
  const k = cardNumber(number).toLowerCase();
  if (/^[a-z0-9-]+$/.test(k)) return k;
  const s = k
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || `n-${setSlug(name)}`;
}

export function jpCardId(setKey, numKey) {
  return `JP_${setKey}_${numKey}`;
}

/** The hosted-image key for the same card (api/local-images.js layout). */
export function jpImageKeyFor(setKey, numKey) {
  return `jp/${setKey}/${numKey}`;
}

/** An id already in the new format — lower case, two slug segments. */
export function isStableJpId(id) {
  return /^JP_[a-z0-9-]+_[a-z0-9-]+$/.test(String(id));
}

/**
 * A card saved in the TMS card cache, brought in line with its id; null when it already
 * is, or when it is not ours to judge (another language, an id still in an old format, or
 * no `imgKey`: the popup refetches those). The id names the hosted image (jpImageKeyFor),
 * so a card whose id moved (migrateJpId) but whose `imgKey` did not points at a file that
 * has since been renamed, and its number may still read "1.0".
 */
export function currentJpCard(card) {
  const m = card?.lang === 'JP' && card.imgKey ? /^JP_([a-z0-9-]+)_([a-z0-9-]+)$/.exec(String(card.id)) : null;
  if (!m) return null;
  const imgKey = jpImageKeyFor(m[1], m[2]);
  return imgKey === card.imgKey ? null : { ...card, imgKey, localId: plainNumber(card.localId) };
}

/** What identifies a set from one build to the next: its name and code (PokéWallet's own
 *  set id never leaves the build). */
export const jpSetIdentity = s => `${s.name}\u0000${s.code ?? ''}`;

/**
 * Give every set a key and every card a numKey, deterministically, in place.
 * `sets` [{name, code, id}], `cards` [[setIndex, number, name, print, …]] (catalogue
 * tuples). Separately-listed prints share their base card's number, so they get the
 * same numKey with "--{print}" appended and never take a base card's slot. (A slug never
 * starts with "-", so "--" cannot occur in a base key, and the id stays isStableJpId.)
 *
 * `prior` is the published set list (data/jp-cat/sets.json, [{key, name, code}]). A set
 * found there by name + code keeps the key it was published under, whatever else
 * changed: on 2026-11-17 PokéWallet listed a second "Start Deck 100", and suffixing both
 * renamed the first, so every card owned in it lost its id. Only a set not published
 * before gets a fresh key, and never one another set holds or held.
 * @returns {{setKeys:string[], numKeys:string[]}} parallel to sets / cards
 */
export function assignJpKeys(sets, cards, prior = []) {
  const counts = new Map();
  for (const s of sets) counts.set(s.name, (counts.get(s.name) || 0) + 1);
  const published = new Map(); // identity → its keys, in order
  for (const p of prior) (published.get(jpSetIdentity(p)) || published.set(jpSetIdentity(p), []).get(jpSetIdentity(p))).push(p.key);
  const held = new Set(prior.map(p => p.key));
  const used = new Set();
  const setKeys = sets.map(s => {
    const k = published.get(jpSetIdentity(s))?.find(x => !used.has(x));
    if (k) used.add(k);
    return k || null;
  });
  sets.forEach((s, i) => {
    if (setKeys[i]) return;
    const base = setSlug(s.name);
    const coded = `${base}-${setSlug(s.code || s.id)}`;
    let k = counts.get(s.name) > 1 || used.has(base) || held.has(base) ? coded : base;
    for (let n = 2; used.has(k) || held.has(k); n++) k = `${coded}-${n}`;
    used.add(k);
    setKeys[i] = k;
  });
  const taken = sets.map(() => new Map());
  const numKeys = cards.map(c => {
    const base = jpNumKey(c[1], c[2]);
    const k = c[3] ? `${base}--${setSlug(c[3])}` : base;
    const seen = taken[c[0]];
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    return n === 1 ? k : `${k}-${n}`;
  });
  return { setKeys, numKeys };
}

// PokéWallet lists what TCGplayer sells, so booster boxes, decks and gift sets stand between
// a set's cards, without a number (2026-12-24: some 300 of the 3,120 numberless rows).
const SEALED = new RegExp(
  [
    String.raw`\bbooster (box|pack)`,
    String.raw`\bpromo booster\b`,
    String.raw`\b(build|collector|futuristic|golden|gym|koko|special|trainer) box\b`,
    String.raw`\b(battle|box|build|card|deck|file|klara and avery|special|starter) set\b`,
    String.raw`\b(master|start|starter) deck\b`,
    String.raw`\bdeck( kit\b|: )`,
    String.raw`\b(3-card|construction) pack\b`,
    String.raw`\b(battle academy|briefcase|card game classic|new friends collection|premium file)\b`,
  ].join('|'),
  'i',
);

/**
 * Is a catalogue row a sealed product, not a card? Only ever a row without a number:
 * most of those are real cards (every WotC one), so the name decides, and a numbered
 * "Bug Catching Set" is never asked. "3 Deck Battle" and "Deck Exchange" are cards too.
 */
export const isSealedProduct = (number, name) => blank(number) && SEALED.test(String(name || ''));

/**
 * The cards among catalogue rows [setKey, number, name, print, numKey], in their order.
 * A separately-listed print ("Mirror Holofoil") is a print of its base card and is left
 * out. But PokéWallet lists some 440 cards only as a print (2026-12-22): every Delta
 * Species card of three 2005-06 sets, the Team Plasma cards, Wormadam's three cloaks.
 * Those are cards:
 *   numbered     one card per number, under the number's own key ("10--delta-species" →
 *                "10"), so its id stays the same if the plain card is listed later;
 *   numberless   every print under its published key, with the print in its name: they are
 *                nearly all different cards ("Kadabra (Miki Tanaka)").
 * A repeated print key ("37--mirror-holofoil-2") is a card filed under another's number
 * and stays out. All prints of a card share a name, so one name shard is enough to tell.
 * Sealed products are left out too, except an id in `keep`: one ticked before they were
 * left out stays on the page, where its tick can be seen and removed.
 * @param {{has:(id:string)=>boolean}} [keep] card ids
 * @returns {Array[]} rows of the same shape, print null, with the key the card goes by
 */
export function jpCardRows(rows, keep = new Set()) {
  const at = r => `${r[0]}|${r[4].split('--')[0]}`;
  const taken = new Set((rows || []).filter(r => !r[3]).map(r => `${r[0]}|${r[4]}`));
  const out = [];
  for (const r of rows || []) {
    if (isSealedProduct(r[1], r[2]) && !keep.has(jpCardId(r[0], r[4]))) continue;
    if (!r[3]) {
      out.push(r);
      continue;
    }
    if (taken.has(at(r))) continue;
    const base = r[4].split('--')[0];
    if (blank(r[1])) out.push([r[0], r[1], `${r[2]} (${r[3]})`, null, r[4]]);
    else if (r[4] === `${base}--${setSlug(r[3])}`) {
      taken.add(at(r));
      out.push([r[0], r[1], r[2], null, base]);
    }
  }
  return out;
}

// ── sets PokéWallet does not list (data/jp-extra.json) ────────────────────────
const codeOf = c =>
  String(c || '')
    .toLowerCase()
    .replace(/[^a-z0-9+]/g, '');

/** data/jp-extra.json as {sets, rows}, less anything malformed; empty when it is missing. */
export function readJpExtra(json) {
  const sets = (Array.isArray(json?.sets) ? json.sets : []).filter(
    s => s && /^[a-z0-9-]+$/.test(s.key) && typeof s.name === 'string' && s.name,
  );
  const keys = new Set(sets.map(s => s.key));
  const rows = (Array.isArray(json?.rows) ? json.rows : []).filter(
    r => Array.isArray(r) && keys.has(r[0]) && typeof r[1] === 'string' && typeof r[2] === 'string' && r[4] === jpNumKey(r[1], r[2]),
  );
  return { sets, rows };
}

/**
 * The published set list (`prior`) for a build, plus the extra sets the source now lists
 * itself, under its own spelling of their name. assignJpKeys then gives such a set the key
 * its cards already have, so their ticks stay.
 */
export function withExtraKeys(prior, sets, extraSets) {
  const held = new Set(prior.map(p => p.key)),
    known = new Set(prior.map(jpSetIdentity));
  const add = [];
  for (const x of extraSets) {
    // A published set can have the same code: "MG" was a deck kit in 2013 and is a deck set in 2026.
    const hits = sets.filter(s => codeOf(x.code) && codeOf(s.code) === codeOf(x.code) && !known.has(jpSetIdentity(s)));
    if (hits.length !== 1 || held.has(x.key)) continue;
    add.push({ key: x.key, name: hits[0].name, code: hits[0].code });
  }
  return [...prior, ...add];
}

// ── name shards ───────────────────────────────────────────────────────────────
// The app-facing catalogue is split by the first letter of every word in a card's name
// (data/jp-cat/cards-{a…z,0}.json), so looking up one Pokémon loads ~1/26th of 28,000
// rows. A card is filed under each of its words' letters — "Pikachu & Zekrom-GX" sits in
// p, z and g — and a Pokémon is looked up under its FIRST word's letter, which is always
// one of its cards' words because matching is whole-word (tcgdex.namesSpecies).
const words = s =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
const letterOf = w => (/^[a-z]/.test(w) ? w[0] : '0');
// Words that are never the FIRST word of a Pokémon's name, so filing under them only
// bloats a shard ("ex" and "Energy" alone made cards-e 9,440 rows). Single letters too
// ("Team Aqua's" → "s"). A card is still filed under every other word it has.
const NOT_A_SPECIES_WORD = new Set([
  'ex',
  'gx',
  'vmax',
  'vstar',
  'lv',
  'break',
  'prime',
  'legend',
  'tag',
  'team',
  'energy',
  'dark',
  'light',
  'shining',
  'radiant',
  'alolan',
  'galarian',
  'hisuian',
  'paldean',
  'mega',
  'rocket',
  'trainer',
  'the',
  'of',
  'and',
  'box',
  'star',
]);

export function nameShardLetters(cardName) {
  const keep = words(cardName).filter(w => w.length > 1 && !NOT_A_SPECIES_WORD.has(w));
  return [...new Set(keep.map(letterOf))];
}
export function speciesShardLetter(species) {
  const w = words(species)[0];
  return w ? letterOf(w) : null;
}

// ── eras ──────────────────────────────────────────────────────────────────────
// A JP set block is spliced into the Master Set page under the EN era it belongs to
// (the page's .era-label[data-series]). Japanese release dates, by era start.
const ERA_STARTS = [
  ['1996-01-01', 'base'],
  ['1998-10-01', 'gym'],
  ['1999-07-01', 'neo'],
  ['2001-10-01', 'ecard'],
  ['2003-07-01', 'ex'],
  ['2006-12-01', 'dp'],
  ['2008-09-01', 'pl'],
  ['2009-12-01', 'hgss'],
  ['2010-12-01', 'bw'],
  ['2013-12-01', 'xy'],
  ['2016-12-01', 'sm'],
  ['2019-12-01', 'swsh'],
  ['2023-01-01', 'sv'],
  ['2025-08-01', 'me'],
];
// For the sets PokéWallet gives no date. Order matters: SM/SV before plain S.
const ERA_CODES = [
  [/^(sv|svm|svi)/i, 'sv'],
  [/^sm/i, 'sm'],
  [/^m\d/i, 'me'],
  [/^s(\d|[a-z]\b|-p)/i, 'swsh'],
  [/^xy/i, 'xy'],
  [/^bw/i, 'bw'],
  [/^(l\d|hs|ll)/i, 'hgss'],
  [/^pt/i, 'pl'],
  [/^dp/i, 'dp'],
  [/^(adv|pcg)/i, 'ex'],
  [/^(e\d|vs|web)/i, 'ecard'],
];

/** EN series id for a JP set, or null when neither its date nor its code says. */
export function jpEra(code, isoDate) {
  if (isoDate) {
    let era = null;
    for (const [start, id] of ERA_STARTS) if (isoDate >= start) era = id;
    if (era) return era;
  }
  const c = String(code || '');
  for (const [re, id] of ERA_CODES) if (re.test(c)) return id;
  return null;
}

// ── migration of the old ids ──────────────────────────────────────────────────
// A per-print id (`${cardId}#${printKey}`, ui/prints-model.js PRINT_SEP) is never an old
// card id, whatever card it belongs to: `JP_x_1#reverse` would otherwise parse as an old
// TMS id with localId "1#reverse". No old JP set name or code contains '#'.
const isPrintId = s => s.includes('#');

/** 'JP_jp_Seedot_Miracle of the Desert_0' → {pokemonName, jpset, index}. */
export function parseOldMasterId(id) {
  if (isPrintId(String(id))) return null;
  const m = /^JP_jp_([^_]+)_(.+)_(\d+)$/.exec(String(id));
  return m ? { pokemonName: m[1], jpset: m[2], index: Number(m[3]) } : null;
}

/** 'JP_SV5M_003' / 'JP_Miracle of the Desert_001' → {setRef, localId}. */
export function parseOldTmsId(id) {
  const s = String(id);
  if (!s.startsWith('JP_') || s.startsWith('JP_jp_') || isStableJpId(s) || isPrintId(s)) return null;
  const rest = s.slice(3);
  const u = rest.lastIndexOf('_');
  return u > 0 ? { setRef: rest.slice(0, u), localId: rest.slice(u + 1) } : null;
}

/**
 * 'JP_intro-pack-squirtle_32.0' → 'JP_intro-pack-squirtle_32'; anything else → null.
 * From 2026-10-30 to 2026-11-29 five sets were published with PokéWallet's float card
 * numbers ("32.0") in their keys, so ticks were saved under them. The whole number
 * replaces the float wherever it heads the numKey: before a repeat suffix ("11.0-2"),
 * a print suffix ("11.0--holo") and a per-print id's '#'.
 */
export function plainJpId(id) {
  const m = /^(JP_[a-z0-9-]+_)(\d+)\.0+(?=$|-|#)(.*)$/s.exec(String(id));
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

export const isOldJpId = id => !!(parseOldMasterId(id) || plainJpId(id) || parseOldTmsId(id));

/**
 * The rows the old Master Set numbered, in the order it numbered them: Bulbapedia rows
 * for the Pokémon list, skipping sets JP_BULBA_SET_MAP did not know (the old code skipped
 * those without advancing the index).
 */
export function replayOldMasterOrder(rows) {
  return (rows || []).filter(r => r && JP_BULBA_SET_MAP[r.jpset]);
}

/**
 * Old id → new id, or null when it cannot be resolved with certainty (the caller keeps
 * the old id then: a tick is never dropped, only left unrendered).
 * @param {object} ctx
 * @param {Array}  ctx.replay  replayOldMasterOrder(...) for the current Pokémon list
 * @param {(pokemonName:string, jpset:string)=>string[]} ctx.candidates  card numbers
 *   known for that Pokémon in that set (Bulbapedia snapshot and/or catalogue)
 */
export function migrateJpId(id, { replay = [], candidates = () => [] } = {}) {
  const plain = plainJpId(id);
  if (plain) return plain;
  const m = parseOldMasterId(id);
  if (m) {
    const r = replay[m.index];
    // The index is only trusted when the row it points at is the same Pokémon and set —
    // a Pokémon list reordered since the tick would otherwise move it to another card.
    if (r && r.pokemonName === m.pokemonName && r.jpset === m.jpset) {
      return jpCardId(setSlug(m.jpset), jpNumKey(r.jpnum));
    }
    const nums = [...new Set(candidates(m.pokemonName, m.jpset).map(n => jpNumKey(n)))];
    return nums.length === 1 ? jpCardId(setSlug(m.jpset), nums[0]) : null;
  }
  const t = parseOldTmsId(id);
  if (t) {
    const byCode = Object.entries(JP_BULBA_SET_MAP).find(([, v]) => v.code && v.code === t.setRef);
    const name = byCode ? byCode[0] : t.setRef;
    return jpCardId(setSlug(name), jpNumKey(t.localId));
  }
  return null;
}
