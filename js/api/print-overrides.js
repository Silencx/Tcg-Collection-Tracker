// =============================================================================
// api/print-overrides.js — data/print-overrides.json and data/reverse-check.json, each loaded
// once a session for the router. The rules for reading and merging them are in
// print-overrides-model.js.
//
// Never rejects: no file, a failed request or a malformed file all read as no print
// overrides, and every card keeps exactly the prints its sources gave.
// =============================================================================

import { readConfirmed, readPrintOverrides } from './print-overrides-model.js';

const FILE = new URL('../../data/print-overrides.json', import.meta.url);

const CONFIRMED = new URL('../../data/reverse-check.json', import.meta.url);

let memo = null,
  confirmed = null;

/** The valid print-override rows, or [] when there are none. */
export function loadPrintOverrides() {
  memo ||= fetch(FILE, { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null)
    .then(readPrintOverrides);
  return memo;
}

/** The ids of the cards whose inferred reverse holo is confirmed; empty without the file. */
export function loadConfirmed() {
  confirmed ||= fetch(CONFIRMED, { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null)
    .then(readConfirmed);
  return confirmed;
}
