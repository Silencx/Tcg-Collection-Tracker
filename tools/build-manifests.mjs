// One web app manifest for each theme, in manifest/. An installed app has no other way to
// colour the phone's bar at the bottom (index.html, colourBars).
//
//   node tools/build-manifests.mjs     after changing manifest.webmanifest or a --c-body-bg
//
// tests/palette-manifest.test.mjs fails when they are out of date.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PALETTES } from '../js/ui/palette-model.js';

/** @returns {Record<string, string>} file name → its text */
export function manifests(css, base) {
  const colourOf = selector => {
    const at = css.search(selector);
    return css.slice(at).match(/--c-body-bg:(#[0-9a-f]+)/i)[1];
  };
  const up = path => path.replace(/^(\.\/)?/, '../'); // they are one folder down
  const one = colour => {
    const m = JSON.parse(base);
    const icons = m.icons.map(i => ({ ...i, src: up(i.src) }));
    return `${JSON.stringify({ ...m, start_url: up(m.start_url), scope: up(m.scope), background_color: colour, theme_color: colour, icons }, null, 2)}\n`;
  };
  const files = { 'palette-forest.webmanifest': one(colourOf(/^:root\s*\{/m)) };
  for (const cls of PALETTES) files[`${cls}.webmanifest`] = one(colourOf(new RegExp(`^body\\.${cls}\\s*\\{`, 'm')));
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = resolve(import.meta.dirname, '..');
  const read = path => readFileSync(resolve(root, path), 'utf8');
  mkdirSync(resolve(root, 'manifest'), { recursive: true });
  const files = manifests(read('css/style.css'), read('manifest.webmanifest'));
  for (const [name, text] of Object.entries(files)) writeFileSync(resolve(root, 'manifest', name), text);
  console.log(`${Object.keys(files).length} manifests written`);
}
