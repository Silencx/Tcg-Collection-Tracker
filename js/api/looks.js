// =============================================================================
// api/looks.js — data/looks.json, asked for the first time someone wants a master set by picture.
// =============================================================================

import { jsonFiles } from './json-files.js';
import { readLooks } from './looks-model.js';

const load = jsonFiles(new URL('../../data/', import.meta.url));
let files = null;

/** @returns {Promise<{looks:Map<string, string>, codes:object}|null>} null when it did not come */
export async function loadLooks() {
  const json = files ? null : await load('looks.json');
  const looks = files ? null : readLooks(json);
  if (looks) files = { looks, codes: json.codes || {} };
  return files;
}

/** The same, when it is there already. */
export const looksNow = () => files;
