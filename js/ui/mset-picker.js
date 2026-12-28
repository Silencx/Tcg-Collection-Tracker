// =============================================================================
// ui/mset-picker.js — the one search a Master set is made with: Pokémon, illustrators and
// themes together. The same dialog makes a new set and changes an open one.
//
// EMPTY UNTIL YOU TYPE: a thousand Pokémon and four hundred illustrators are no list to
// scroll. What is in the set already is shown at once, since taking something out is the other
// half of what this is for.
// =============================================================================

import { state } from '../state.js';
import { foldName, searchSpecies } from '../api/species-model.js';
import { allParts, inParts, searchParts } from '../api/themes-model.js';
import { englishCards, loadCameos, loadThemes, themesNow } from '../api/themes.js';
import { BADGE_ORDER } from '../config.js';
import { el } from './dom.js';
import { flagSvg } from './flags.js';
import { NAME_MAX, msetName, partLabel, samePart, tidyName } from './mset-model.js';
import { hint, languageLabel, sectionLabel, showModal, tileGrid } from './pickers.js';

const MOST_POKES = 36;
const MOST_ARTISTS = 12;
const START = 'For example: Pikachu, Yuka Morii, clay or Rocket.';
const ENGLISH_ONLY = 'Illustrators and themes have no Japanese or other Asian cards.';

let english = null; // every English card, for counting the names with a word

function tile({ key, label, note, on, press, tall = false }) {
  const b = el('button', ['picker-tile', on && 'selected', tall && 'picker-tall'].filter(Boolean).join(' '));
  b.type = 'button';
  b.dataset.key = key;
  b.setAttribute('aria-pressed', String(on));
  b.title = on ? `Take ${label} out` : `Add ${label}`;
  b.append(el('span', 'picker-tile-name', label), el('span', 'picker-tile-meta', on && !tall ? '✓' : note)); // text: names come from links too
  b.addEventListener('click', press);
  return b;
}

function footButton(cls, text, run) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', run);
  return b;
}

function nameInput() {
  const field = el('input', 'picker-search picker-name');
  field.type = 'text';
  field.maxLength = NAME_MAX;
  field.autocomplete = 'off';
  field.setAttribute('aria-label', 'Name of the master set (optional)');
  return field;
}

/** The two lists, asked for once; what fails says so in the dialog. */
async function loadSources() {
  try {
    // Without the cameo list the switch only has no number.
    const [themes, cards] = await Promise.all([loadThemes(), englishCards(), loadCameos().catch(() => null)]);
    english = cards;
    return !!themes && !!cards;
  } catch {
    return false;
  }
}

/** The English cards a set gets with cameos on and not without; null while the list is not there. */
function cameoCount({ pokes }) {
  const files = themesNow();
  if (!files?.cameo || !english) return null;
  const parts = allParts({ pokes, cameos: true });
  return english.filter(c => inParts(parts, c, files)).length;
}

/**
 * The cameo switch, between the list and the buttons: always in sight, also before a Pokémon
 * is picked. One element that is updated, not drawn again, so it keeps the keyboard.
 * @param {(on:boolean) => void} press
 */
function cameoSwitch(press) {
  const row = el('label', 'picker-cameo'),
    box = el('input', 'toggle'),
    text = el('span', 'picker-cameo-text'),
    about = el('span');
  box.type = 'checkbox';
  box.setAttribute('role', 'switch');
  box.addEventListener('change', () => press(box.checked));
  text.append(el('strong', '', 'Include cameo cards'), about);
  row.append(text, box);
  const sync = set => {
    box.checked = set.cameos;
    // An illustrator or a theme is in no picture.
    box.disabled = !set.pokes.length && set.parts.length > 0;
    about.textContent = cameoText(set, box.disabled);
  };
  return { row, sync };
}

/**
 * The languages of the set, above the cameo switch: all of them in sight, as flags.
 * @param {(langs:string[]) => void} press
 */
function langChoice(press) {
  const row = el('div', 'picker-langs'),
    head = el('div', 'picker-langs-head'),
    names = el('span'),
    grid = el('div', 'picker-langs-grid');
  head.append(el('strong', '', 'Languages'), names);
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Languages of the master set');
  let langs = [];
  const buttons = BADGE_ORDER.map(badge => {
    const b = el('button', 'picker-lang'),
      flag = el('span', 'picker-lang-flag');
    b.type = 'button';
    flag.innerHTML = flagSvg(badge) || ''; // flags.js markup is ours
    b.append(flag, badge);
    b.setAttribute('aria-label', languageLabel(badge));
    b.addEventListener('click', () => {
      const next = langs.includes(badge) ? langs.filter(l => l !== badge) : BADGE_ORDER.filter(l => l === badge || langs.includes(l));
      if (next.length) press(next); // a set without a language has no cards
    });
    grid.append(b);
    return [badge, b];
  });
  row.append(head, grid);
  const sync = set => {
    langs = set.langs;
    names.textContent = langs.length > 3 ? `${langs.length} chosen` : langs.map(languageLabel).join(', ');
    for (const [badge, b] of buttons) {
      const on = langs.includes(badge),
        only = on && langs.length === 1;
      b.setAttribute('aria-pressed', String(on));
      b.title = only ? `${languageLabel(badge)}: keep at least one language` : languageLabel(badge);
    }
  };
  return { row, sync };
}

function cameoText(set, off) {
  if (off) return 'For sets with a Pokémon in them.';
  if (!set.pokes.length) return 'Other cards that have your Pokémon in the picture.';
  const n = cameoCount(set);
  const count = n === null ? '' : ` ${n ? `Up to ${cardCount(n)} in English.` : 'None are known in English.'}`;
  return `Other cards that have ${set.pokes.length === 1 ? set.pokes[0] : 'one of these Pokémon'} in the picture.${count}`;
}

const cardCount = n => `${n.toLocaleString()} ${n === 1 ? 'card' : 'cards'}`;

/** What the search found, marked for Enter. */
function foundGrid(tiles) {
  const grid = tileGrid(tiles);
  grid.dataset.found = '1';
  return grid;
}

/** Enter picks the result you typed in full, or the only one there is. */
function pickTyped(modal) {
  const typed = foldName(modal.query());
  if (!typed) return;
  const found = [...modal.list.querySelectorAll('[data-found] > *')];
  const hit = found.length === 1 ? found[0] : found.find(t => foldName(t.querySelector('.picker-tile-name').textContent) === typed);
  if (hit?.getAttribute('aria-pressed') === 'false') hit.click();
}

/**
 * @param {object} opts
 * @param {string} opts.title
 * @param {{pokes:string[], parts:[string,string][], cameos:boolean, langs:string[]}} opts.set what is in it to begin with
 * @param {(set:{pokes, parts, cameos, langs}) => void} [opts.onChange] called on every change: the open set
 * @param {(set:{pokes, parts, cameos, langs, name}) => void} [opts.onCreate] instead: a new set, once it is done
 */
export function openMsetPicker({ title, set, onChange, onCreate }) {
  let { pokes, parts, cameos, langs } = set;
  let createBtn = null,
    nameField = null,
    failed = false;

  function changed(next) {
    ({ pokes, parts, cameos, langs } = { pokes, parts, cameos, langs, ...next });
    const key = document.activeElement?.dataset?.key;
    onChange?.({ pokes, parts, cameos, langs });
    syncFoot();
    modal.repaint();
    // The tile that was pressed was drawn again: keep the keyboard on it.
    if (key) [...modal.list.querySelectorAll('[data-key]')].find(t => t.dataset.key === key)?.focus({ preventScroll: true });
  }

  const pokeTile = (name, note = '') => {
    const on = pokes.includes(name);
    const next = on ? pokes.filter(p => p !== name) : [...pokes, name];
    return tile({ key: `poke:${name}`, label: name, note, on, press: () => changed({ pokes: next }) });
  };
  const partTile = (part, note = '') => {
    const on = parts.some(p => samePart(p, part));
    const press = () => changed({ parts: on ? parts.filter(p => !samePart(p, part)) : [...parts, part] });
    return tile({ key: part.join(':'), label: partLabel(part), note: note && on ? `✓ ${note}` : note, on, press, tall: !!note });
  };

  function paintFound(q, list) {
    const species = searchSpecies(state.speciesCatalog, q, { native: state.nativeNames });
    const { artists, themes } = searchParts(q, themesNow(), english || []);
    // "pikachu" as a word is the Pokémon again, with fewer cards.
    const whole = species.some(p => foldName(p.name) === foldName(q));
    const shown = whole ? themes.filter(t => t.part[0] !== 'word') : themes;
    const group = (name, tiles) => tiles.length && list.append(sectionLabel(name), foundGrid(tiles));
    group(
      'Pokémon',
      species.slice(0, MOST_POKES).map(p => pokeTile(p.name, `#${String(p.dex).padStart(3, '0')}`)),
    );
    group(
      'Illustrators',
      artists.slice(0, MOST_ARTISTS).map(a => partTile(a.part, [a.style, cardCount(a.count)].filter(Boolean).join(' · '))),
    );
    group(
      'Themes',
      shown.map(t => partTile(t.part, `${t.part[0] === 'word' ? 'in the name' : 'rarity'} · ${cardCount(t.count)}`)),
    );
    if (species.length || artists.length || shown.length) return;
    list.append(hint(english || failed ? 'Nothing found. Try one word of the name.' : 'Loading illustrators and themes…'));
  }

  function paint(q, list) {
    list.textContent = '';
    if (q) paintFound(q, list);
    else list.append(hint(START));
    if (failed) list.append(hint('Illustrators and themes could not be loaded. This finds Pokémon only.'));
    const n = pokes.length + parts.length;
    if (n) list.append(sectionLabel(`Cards of (${n})`), tileGrid([...pokes.map(p => pokeTile(p)), ...parts.map(p => partTile(p))]));
    if (parts.length) list.append(el('p', 'picker-note', ENGLISH_ONLY));
  }

  const cameoRow = cameoSwitch(on => changed({ cameos: on })),
    langRow = langChoice(next => changed({ langs: next }));

  function syncFoot() {
    cameoRow.sync({ pokes, parts, cameos });
    langRow.sync({ langs });
    if (!createBtn) return;
    createBtn.disabled = !(pokes.length + parts.length);
    createBtn.textContent = createBtn.disabled ? 'Choose a result first' : 'Create master set';
    nameField.placeholder = createBtn.disabled ? 'Name (optional)' : msetName({ name: '', pokes, parts });
  }

  const modal = showModal({
    title,
    search: 'Search Pokémon, illustrators, themes…',
    paint,
    onEnter: () => pickTyped(modal),
    foot(foot) {
      foot.before(langRow.row, cameoRow.row);
      syncFoot();
      if (!onCreate) {
        foot.append(footButton('picker-act', 'Done', () => modal.close()));
        return;
      }
      nameField = nameInput();
      createBtn = footButton('btn-main', 'Create master set', () => {
        modal.close();
        onCreate({ pokes, parts, cameos, langs, name: tidyName(nameField.value) });
      });
      foot.append(nameField, createBtn);
      syncFoot();
    },
  });

  loadSources().then(ok => {
    failed = !ok;
    syncFoot(); // the number of cameos is known now
    modal.repaint();
  });
}
