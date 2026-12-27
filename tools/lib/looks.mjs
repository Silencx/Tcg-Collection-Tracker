// =============================================================================
// tools/lib/looks.mjs — which cards have the same picture, from small copies of their scans.
// Pure; tools/build-looks.mjs fetches and writes.
//
// Only cards of one Pokémon (or, for a Trainer or Energy, of one name) are compared, so two
// pictures that happen to have the same colours never meet. The upper part of the card is
// looked at, where the picture is; its text differs per language. A copy is compared at
// several small offsets, since Japanese and old frames hold the picture a little differently.
// =============================================================================

import { naturalCompare } from '../../js/api/catalog-model.js';

// The copy of a card: its area of a WIDTH x HEIGHT scan, in RGB.
export const WIDTH = 40;
export const HEIGHT = 56;
export const AREA = { x: 3, y: 6, w: 34, h: 24 };
export const COPY_BYTES = AREA.w * AREA.h * 3;

const SHIFT_X = 2,
  SHIFT_Y = 3;
const W = AREA.w - 2 * SHIFT_X,
  H = AREA.h - 2 * SHIFT_Y;

/**
 * From here on two pictures are the same one (random pairs looked at by eye, December 2026:
 * right down to 0.80, wrong ones from 0.76). A Pokémon with many cards has more that merely look
 * alike: two Pikachu in one pose had 0.83.
 */
export const SAME = 0.8;
export const SAME_OF_MANY = 0.86;
const MANY = 200;
// Below this in place, no offset brings a pair to SAME.
const HOPELESS = 0.35;

/** One offset of a copy as a vector of length 1, each colour around its own middle. */
function vector(copy, dx, dy) {
  const out = new Float32Array(W * H * 3);
  for (let c = 0; c < 3; c++) {
    const at = c * W * H;
    let sum = 0,
      i = at;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) sum += out[i++] = copy[((y + dy) * AREA.w + x + dx) * 3 + c];
    const mean = sum / (W * H);
    let squares = 0;
    for (i = at; i < at + W * H; i++) squares += (out[i] -= mean) * out[i];
    const length = Math.sqrt(squares * 3) || 1;
    for (i = at; i < at + W * H; i++) out[i] /= length;
  }
  return out;
}

const middle = copy => vector(copy, SHIFT_X, SHIFT_Y);

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function allOffsets(copy) {
  const out = [];
  for (let dy = 0; dy <= 2 * SHIFT_Y; dy++) for (let dx = 0; dx <= 2 * SHIFT_X; dx++) out.push(vector(copy, dx, dy));
  return out;
}

/** How alike two copies are, up to 1. */
export function likeness(a, b) {
  const still = middle(a);
  return Math.max(...allOffsets(b).map(v => dot(still, v)));
}

/**
 * The pairs in a pool that have the same picture.
 * @param {Array<{id:string, copy:Uint8Array, isNew:boolean}>} pool
 * @returns {Array<[string, string]>} pairs of ids; two known cards are not compared again
 */
export function samePairs(pool) {
  const still = pool.map(c => middle(c.copy)),
    moved = pool.map(() => null),
    limit = pool.length > MANY ? SAME_OF_MANY : SAME,
    out = [];
  for (let i = 0; i < pool.length; i++)
    for (let j = i + 1; j < pool.length; j++) {
      if (!pool[i].isNew && !pool[j].isNew) continue;
      const first = dot(still[i], still[j]);
      if (first < HOPELESS) continue;
      moved[j] ||= first >= limit ? null : allOffsets(pool[j].copy);
      if (first >= limit || moved[j].some(v => dot(still[i], v) >= limit)) out.push([pool[i].id, pool[j].id]);
    }
  return out;
}

/** Cards that belong together, by any chain of pairs. */
export function groupsOf(pairs) {
  const up = new Map();
  const top = id => {
    while (up.has(id)) id = up.get(id);
    return id;
  };
  for (const [a, b] of pairs) {
    const x = top(a),
      y = top(b);
    if (x !== y) up.set(y, x);
  }
  const groups = new Map();
  for (const id of new Set(pairs.flat())) (groups.get(top(id)) || groups.set(top(id), []).get(top(id))).push(id);
  return [...groups.values()];
}

/** 'JP_{set}_{n}' and '{set}-{n}' → [set as in the file, number]. */
function split(id) {
  const at = id.startsWith('JP_') ? id.lastIndexOf('_') : id.lastIndexOf('-');
  return [id.slice(0, at), id.slice(at + 1)];
}

/** Ids → { set → 'n n n' }, in a fixed order. */
export function packIds(ids) {
  const bySet = new Map();
  for (const [set, number] of ids.map(split)) (bySet.get(set) || bySet.set(set, []).get(set)).push(number);
  return Object.fromEntries([...bySet.keys()].sort(naturalCompare).map(set => [set, bySet.get(set).sort(naturalCompare).join(' ')]));
}

/**
 * Groups → the file's shape: { set → 'number:group number:group' }, groups in base 36. The
 * groups are numbered by their first card, so the same groups always give the same file.
 */
export function packLooks(groups) {
  const sorted = groups.map(g => [...g].sort(naturalCompare)).sort((a, b) => naturalCompare(a[0], b[0]));
  const bySet = new Map();
  sorted.forEach((group, n) => {
    for (const id of group) {
      const [set, number] = split(id);
      (bySet.get(set) || bySet.set(set, []).get(set)).push([number, n]);
    }
  });
  const text = cards =>
    cards
      .sort((a, b) => naturalCompare(a[0], b[0]))
      .map(([number, n]) => `${number}:${n.toString(36)}`)
      .join(' ');
  return Object.fromEntries([...bySet.keys()].sort(naturalCompare).map(set => [set, text(bySet.get(set))]));
}

const plain = s =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ'’]/g, '')
    .replace(/♀/g, ' f')
    .replace(/♂/g, ' m')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** @returns {(name:string, dex?:number[]) => string[]} the pools a card is compared in */
export function poolsBy(species) {
  const dexOf = new Map(species.map(s => [plain(s.name), s.dex]));
  return (name, dex = []) => {
    if (dex.length) return dex.map(String);
    const words = plain(name).split(' '),
      found = new Set();
    for (let i = 0; i < words.length; i++)
      for (let n = 1; n <= 3; n++) {
        const d = dexOf.get(words.slice(i, i + n).join(' '));
        if (d) found.add(String(d));
      }
    return found.size ? [...found] : [plain(name)];
  };
}
