// A palette is declared in THREE places that have no compile-time link to each other:
//
//   css/style.css   body.palette-<name> { … }        the actual colours
//   index.html      data-palette="palette-<name>"    the .theme-grid picker in the gear panel
//   js/main.js      PALETTES = [ … ]                 what setPalette can REMOVE
//
// Two failure modes this catches, both silent in a browser:
//   • adding the CSS + swatches but forgetting main.js's PALETTES — the theme applies
//     and can never be switched away from, because classList.remove(...PALETTES) does
//     not know about it;
//   • a second copy of the picker creeping back in (there used to be one per mode row,
//     and they drifted).
//
// Source-scanning rather than importing, in the same zero-dependency style as
// tests/import-graph.test.mjs: main.js touches document at import time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_MODES } from '../js/config.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(ROOT, p), 'utf8');

const css = read('css/style.css');
const html = read('index.html');
const mainJs = read('js/main.js');

// `body.palette-ocean{` / `body.palette-dark {`
const cssPalettes = new Set([...css.matchAll(/^body\.(palette-[\w-]+)\s*\{/gm)].map(m => m[1]));

// The picker is the .theme-grid inside the settings panel. '' is the Forest default,
// which is a real option but deliberately has no CSS class of its own.
//
// There used to be TWO copies — one per mode control row, because applyModeUI hides
// whichever row is inactive — and this file asserted they stayed identical. The settings
// panel sits at .header level and survives both modes, so a single copy is now correct
// and duplication is the thing to guard against.
const pickerBlocks = [...html.matchAll(/<div class="theme-grid">([\s\S]*?)<\/div>/g)].map(
  m => new Set([...m[1].matchAll(/data-palette="([^"]*)"/g)].map(d => d[1])),
);

const jsPalettes = (() => {
  const m = mainJs.match(/const PALETTES\s*=\s*\[([^\]]*)\]/);
  assert.ok(m, 'could not find the PALETTES array literal in js/main.js');
  return new Set([...m[1].matchAll(/'([^']+)'/g)].map(s => s[1]));
})();

const sorted = s => [...s].sort();

test('the CSS declares at least the five original palettes', () => {
  for (const name of ['palette-ocean', 'palette-dusk', 'palette-fire', 'palette-mono']) {
    assert.ok(cssPalettes.has(name), `css/style.css is missing body.${name}`);
  }
});

test('there is exactly one theme picker', () => {
  // A second copy would mean the settings panel had been pushed back inside a mode row,
  // which is what forced the duplication — and the drift — in the first place.
  assert.equal(pickerBlocks.length, 1, 'expected exactly one .theme-grid picker in index.html');
});

test('the picker lives outside EVERY mode-switched container', () => {
  // If it sat inside one of these, applyModeUI would hide it in the other modes and the
  // duplication that this file exists to prevent would be back. It is in the More menu,
  // whose parts for one mode are siblings of it: closed before it opens, or after it.
  const panel = html.indexOf('id="settings-menu"');
  assert.ok(panel > -1, 'settings panel not found');
  const depthAt = (from, to) => {
    const part = html.slice(from, to).replace(/<!--[\s\S]*?-->/g, '');
    return (part.match(/<(div|details|main)\b/g) || []).length - (part.match(/<\/(div|details|main)>/g) || []).length;
  };
  const ids = ['print-items', 'home-switch', 'more-master', 'more-set', 'dash', 'dyn', 'tms-app', 'set-app'];
  for (const id of ids) {
    const at = html.search(new RegExp(`<(div|details|main)[^>]*id="${id}"`));
    assert.ok(at > -1, `#${id} not found in index.html`);
    if (at > panel) continue; // it opens later, so it cannot hold the panel
    // Somewhere between the two, the container has closed again.
    const tags = [...html.slice(at, panel).matchAll(/<\/?(div|details|main)\b/g)];
    assert.ok(
      tags.some(t => depthAt(at, at + t.index + t[0].length + 1) <= 0),
      `the settings panel must be outside #${id}`,
    );
  }
});

test('every mode prints from one menu that opens with Print selected, then Print checklist', () => {
  // The point is muscle memory: the two controls people reach for should be in the same
  // place whichever mode they are in. The three groups share the Print menu.
  const menu = html.slice(html.indexOf('id="print-items"'), html.indexOf('id="more-menu"'));
  for (const id of ['print-master', 'print-tms', 'print-set']) {
    assert.ok(menu.includes(`id="${id}"`), `#${id} must be in #print-items`);
    const open = html.indexOf(`id="${id}"`);
    assert.ok(open > -1, `#${id} not found`);
    const row = html.slice(open, html.indexOf('</div>', open));
    const handlers = [...row.matchAll(/onclick="(\w+)\(\)"/g)].map(m => m[1]);
    assert.equal(handlers.length > 1, true, `#${id} has fewer than two buttons`);
    assert.match(handlers[0], /^print\w*Selected$/, `#${id}'s first button is ${handlers[0]}, expected a Print selected handler`);
    assert.match(handlers[1], /^print\w*Checklist$/, `#${id}'s second button is ${handlers[1]}, expected a Print checklist handler`);
  }
});

test('every mode has a switch button, and every button names a real mode', () => {
  // applyModeUI drives .active from a table keyed on these ids; a mode with no button
  // is unreachable, and a button for a mode that does not exist is a dead control.
  const buttons = [...html.matchAll(/id="btn-mode-([\w-]+)"[^>]*onclick="setMode\('([\w-]+)'\)"/g)];
  const byId = new Map(buttons.map(m => [m[1], m[2]]));
  for (const [suffix, mode] of byId) {
    assert.equal(suffix, mode, `#btn-mode-${suffix} switches to '${mode}' — keep the id in step`);
  }
  // Derived from APP_MODES, not a literal: config.js is the single source of truth for
  // how many modes exist, and a test that restates the list is just a fourth place to
  // forget to update.
  assert.deepEqual(
    [...byId.values()].sort(),
    [...APP_MODES].sort(),
    'index.html must offer exactly the modes config.js declares in APP_MODES',
  );
});

test('main.js PALETTES matches the palettes declared in the CSS', () => {
  assert.deepEqual(
    sorted(jsPalettes),
    sorted(cssPalettes),
    'PALETTES in js/main.js must list every body.palette-* rule — setPalette uses it to ' +
      'REMOVE the previous theme, so an omission makes that palette impossible to leave',
  );
});

test('the picker offers every CSS palette, plus the empty default', () => {
  const expected = sorted(new Set([...cssPalettes, '']));
  assert.deepEqual(sorted(pickerBlocks[0]), expected);
});
