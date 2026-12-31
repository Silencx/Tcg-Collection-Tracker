// =============================================================================
// api/jp-versions.js — data/jp-versions.json, loaded once and only when Japanese cards are
// shown. What is in it: jp-versions-model.js.
// =============================================================================

import { readJpVersions } from './jp-versions-model.js';

const FILE = new URL('../../data/jp-versions.json', import.meta.url);

let memo = null;

/**
 * Card id → `variants`. A site without the file knows no versions, which is an empty map.
 * @returns {Promise<Map<string, object>|null>} null: it could not be loaded; asked again next time
 */
export function loadJpVersions() {
  memo ||= fetch(FILE, { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : r.status === 404 ? null : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then(readJpVersions)
    .catch(() => (memo = null));
  return memo;
}
