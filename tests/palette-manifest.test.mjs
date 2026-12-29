// A theme is declared in three places that have no compile-time link to each other:
//
//   css/style.css             body.palette-<name> { … }   the actual colours
//   js/ui/palette-model.js    COLOURS                     its colour, light or dark
//   index.html                data-colour, data-shade     the choices in Settings
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLOURS, PALETTES, paletteOf, readPalette } from '../js/ui/palette-model.js';
import { manifests } from '../tools/build-manifests.mjs';
import { APP_MODES, PALETTE_KEY } from '../js/config.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(ROOT, p), 'utf8');

const css = read('css/style.css');
const html = read('index.html');

// `body.palette-ocean{` / `body.palette-dark {`
const cssPalettes = new Set([...css.matchAll(/^body\.(palette-[\w-]+)\s*\{/gm)].map(m => m[1]));

const inHtml = attr => [...html.matchAll(new RegExp(`data-${attr}="([^"]*)"`, 'g'))].map(m => m[1]);

const sorted = s => [...s].sort();

test('the CSS declares at least the five original palettes', () => {
  for (const name of ['palette-ocean', 'palette-dusk', 'palette-fire', 'palette-mono']) {
    assert.ok(cssPalettes.has(name), `css/style.css is missing body.${name}`);
  }
});

test('Settings has one Light and Dark switch, and each colour once', () => {
  assert.deepEqual(inHtml('shade'), ['light', 'dark']);
  assert.deepEqual(inHtml('colour'), Object.keys(COLOURS));
});

test('the picker lives outside EVERY mode-switched container', () => {
  // If it sat inside one of these, applyModeUI would hide it in the other modes and the
  // duplication that this file exists to prevent would be back. It is on the page behind the
  // gear, after every mode's own parts have closed.
  const panel = html.indexOf('id="settings-menu"');
  assert.ok(panel > -1, 'settings panel not found');
  const depthAt = (from, to) => {
    const part = html.slice(from, to).replace(/<!--[\s\S]*?-->/g, '');
    return (part.match(/<(div|details|main)\b/g) || []).length - (part.match(/<\/(div|details|main)>/g) || []).length;
  };
  const ids = ['print-items', 'more-menu', 'more-master', 'more-set', 'dash', 'dyn', 'tms-app', 'set-app'];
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
  // place whichever mode they are in. The three groups share Print in More.
  const menu = html.slice(html.indexOf('id="print-items"'), html.indexOf('id="more-master-end"'));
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

test('every theme in the model has its colours in the css, and the other way round', () => {
  // PALETTES is what takes the last theme off: one that is missing there could never be left.
  assert.deepEqual(sorted(PALETTES), sorted(cssPalettes));
});

test('a dark class gets the shared dark rule, a light one does not', () => {
  for (const [light, dark] of Object.values(COLOURS)) {
    assert.ok(dark.startsWith('palette-dark'), dark);
    assert.ok(!light.startsWith('palette-dark'), light);
  }
});

test('a class is read back as its colour and shade', () => {
  for (const colour of Object.keys(COLOURS))
    for (const dark of [false, true]) assert.deepEqual(readPalette(paletteOf(colour, dark)), { colour, dark });
  assert.deepEqual(readPalette('palette-gone'), { colour: 'forest', dark: false });
});

// ── Can it be read? ──────────────────────────────────────────────────────────────

const tokensOf = body => Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{3,6})\b/g)].map(m => [m[1], m[2]]));
const light = hex => {
  const full = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map(i => {
    const v = parseInt(full.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('every dark theme can be read: 4.5 to 1 for text on its surfaces and white on its bars', () => {
  const shared = tokensOf(css.match(/^body\[class\*="palette-dark"\]\{([\s\S]*?)^\}/m)[1]);
  for (const name of [...cssPalettes].filter(n => n.startsWith('palette-dark'))) {
    const t = { ...shared, ...tokensOf(css.match(new RegExp(`^body\\.${name}\\{([\\s\\S]*?)^\\}`, 'm'))[1]) };
    const pairs = [];
    for (const on of ['--c-body-bg', '--c-surface', '--c-surface-2', '--c-surface-3', '--c-card-done-bg'])
      for (const ink of ['--c-text', '--c-text-dim', '--c-text-muted', '--c-accent-ink', '--c-danger']) pairs.push([ink, on]);
    for (const [ink, on] of pairs) {
      const c = contrast(t[ink], t[on]);
      assert.ok(c >= 4.5, `${name}: ${ink} on ${on} is ${c.toFixed(2)}`);
    }
    for (const bar of ['--c-accent1', '--c-accent2', '--c-accent3', '--c-set-head', '--c-set-head-jp'])
      assert.ok(contrast('#ffffff', t[bar]) >= 4.5, `${name}: white on ${bar}`);
  }
});

test('the first paint reads the same stored theme', () => {
  assert.ok(html.includes(`localStorage.getItem('${PALETTE_KEY}')`));
});

test('each theme has its manifest, in its own colour (node tools/build-manifests.mjs)', () => {
  const lines = text => text.replaceAll('\r\n', '\n');
  const files = manifests(css, read('manifest.webmanifest'));
  assert.deepEqual(sorted(readdirSync(resolve(ROOT, 'manifest'))), sorted(Object.keys(files)));
  for (const [name, text] of Object.entries(files)) assert.equal(lines(read(`manifest/${name}`)), text, name);
  // The same app whichever it reads: Firefox ignores one with another start.
  const start = (file, m) => new URL(m.start_url, `https://x.test/app/${file}`).href;
  const [name, text] = Object.entries(files)[0];
  assert.equal(start(`manifest/${name}`, JSON.parse(text)), start('manifest.webmanifest', JSON.parse(read('manifest.webmanifest'))));
});
