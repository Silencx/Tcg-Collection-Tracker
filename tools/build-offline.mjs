#!/usr/bin/env node
// =============================================================================
// build-offline.mjs — data/offline.json: every file of data/ with a hash of what is in it.
// sw.js saves these on a device, and fetches only the ones whose hash changed.
//
//   npm run build-offline      after adding or removing a file in data/
//
// The daily refresh runs it, so a hash is at most a day behind a file changed by hand.
// =============================================================================

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data');

/**
 * The files to save, as paths inside data/. What git ignores is only on the machine that builds
 * (data/jp-catalog/, which the daily refresh has too), so the site does not have it.
 */
export function dataFiles() {
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: DATA, encoding: 'utf8' });
  const all = [...new Set(listed.split('\0'))].filter(f => f.endsWith('.json') && f !== 'offline.json');
  return all.filter(f => existsSync(join(DATA, f))).sort();
}

// Git may turn line ends around on Windows; that is no change.
const hashOf = file =>
  createHash('sha256')
    .update(readFileSync(join(DATA, file), 'utf8').replaceAll('\r\n', '\n'))
    .digest('hex')
    .slice(0, 12);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = Object.fromEntries(dataFiles().map(f => [f, hashOf(f)]));
  writeFileSync(join(DATA, 'offline.json'), `${JSON.stringify({ schemaVersion: 1, files })}\n`);
  console.log(`[build-offline] ${Object.keys(files).length} files`);
}
