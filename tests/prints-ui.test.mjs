// Which icon stands for a version, and which kind it is in Filters: ui/prints-ui.js and
// ui/prints-model.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { foilOf, markIcon, setPrintsOn } = await import('../js/ui/prints-ui.js');
const { fitsVersions, inTickView, versionKind, VERSION_KINDS } = await import('../js/ui/prints-model.js');

const iconOf = (key, label = '') => {
  const node = { dataset: {} };
  markIcon(node, { key, label });
  return node.dataset.letter || node.dataset.icon;
};

test('every version has an icon, and the ball patterns can be told apart', () => {
  assert.equal(iconOf('normal'), 'normal');
  assert.equal(iconOf('reverse'), 'reverse');
  assert.equal(iconOf('reverse.pokeball', 'Reverse holo · Poké Ball pattern'), 'ball');
  assert.equal(iconOf('reverse.masterball', 'Reverse holo · Master Ball pattern'), 'M');
  assert.equal(iconOf('holo.cosmos', 'Holo · Cosmos pattern'), 'spark');
  assert.equal(iconOf('normal.player-rewards-program', 'Normal · Player rewards program stamp'), 'cup');
  assert.equal(iconOf('normal.staff', 'Normal · Staff stamp'), 'star');
  assert.equal(iconOf('holo.1st-edition', 'Holo · 1st Edition'), '1');
});

test('the small card of a version shines where the real one does', () => {
  assert.deepEqual(['normal', 'holo', 'reverse', 'reverse.pokeball', 'holo.cosmos', 'normal.staff', 'metal'].map(foilOf), [
    'normal',
    'holo',
    'reverse',
    'reverse',
    'holo',
    'normal',
    'normal',
  ]);
});

test('each icon has its picture in the stylesheet', () => {
  const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
  for (const icon of ['normal', 'holo', 'reverse', 'ball', 'spark', 'star', 'flag', 'cup', 'snow'])
    assert.ok(css.includes(`[data-icon=${icon}]{--icon:`), icon);
  // The letters are drawn as well; CSS wants quotes around a 1.
  const letters = ['masterball', 'duskball', 'loveball', 'friendball', 'quickball', 'team-rocket', '1st-edition', 'shadowless', 'jumbo'];
  for (const key of letters) {
    const node = { dataset: {} };
    markIcon(node, { key: `holo.${key}` });
    const icon = node.dataset.icon;
    assert.ok(css.includes(`[data-icon=${icon === '1' ? '"1"' : icon}]{--icon:`), key);
  }
});

test('two versions of a card never look the same', () => {
  const list = ['holo', 'holo.staff', 'holo.pre-release', 'holo.set-logo'].map(key => ({ key, label: key }));
  setPrintsOn({}, list);
  const looks = list.map(p => {
    const node = { dataset: {} };
    markIcon(node, p);
    return node.dataset.letter || node.dataset.icon;
  });
  assert.deepEqual(looks, ['holo', 'star', '2', 'flag']);
});

test('Missing with Reverse holo leaves out a card whose reverse you have', () => {
  const keys = ['normal', 'reverse'],
    cards = new Set(['a']);
  const missing = (prints, kinds) =>
    fitsVersions(new Set(kinds), { keys, kinds: keys }, key => inTickView('missing', cards, new Set(prints), 'a', key, keys));
  assert.equal(missing(['a#reverse'], ['reverse']), false);
  assert.equal(missing(['a#reverse'], ['normal']), true);
  assert.equal(missing(['a#normal'], ['reverse']), true);
  assert.equal(missing(['a#reverse'], []), true, 'without a filter it is still partly missing');
});

test('a version with a stamp, a pattern or a size is special in Filters', () => {
  assert.deepEqual(['normal', 'holo', 'reverse', 'reverse.pokeball', 'holo.jumbo', 'metal'].map(versionKind), [
    'normal',
    'holo',
    'reverse',
    'special',
    'special',
    'special',
  ]);
  for (const [kind] of VERSION_KINDS) assert.ok(iconOf(kind), `${kind} has an icon in Filters`);
});
