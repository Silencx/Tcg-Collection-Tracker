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
import { el } from './dom.js';
import { NAME_MAX, msetName, partLabel, samePart, tidyName } from './mset-model.js';
import { hint, sectionLabel, showModal, tileGrid } from './pickers.js';

const MOST_POKES = 36;
const MOST_ARTISTS = 12;
const START = 'Type a Pokémon, an illustrator or a theme. For example: Pikachu, Yuka Morii, clay, Rocket or Radiant.';
const ENGLISH_ONLY =
  'Illustrators and themes give English cards and their European printings. Japanese and other Asian cards come with Pokémon only.';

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
  field.setAttribute('aria-label', 'Name of the set (optional)');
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

function cameoText(set, off) {
  if (off) return 'For sets with a Pokémon in them.';
  if (!set.pokes.length) return 'Other cards that have your Pokémon in the picture.';
  const n = cameoCount(set);
  const count = n === null ? '' : ` ${n ? `Up to ${cardCount(n)} in English.` : 'None are known in English.'}`;
  return `Other cards that have ${set.pokes.length === 1 ? set.pokes[0] : 'one of these Pokémon'} in the picture.${count}`;
}

const cardCount = n => `${n.toLocaleString()} ${n === 1 ? 'card' : 'cards'}`;

/**
 * @param {object} opts
 * @param {string} opts.title
 * @param {{pokes:string[], parts:[string,string][], cameos:boolean}} opts.set what is in it to begin with
 * @param {(set:{pokes, parts, cameos}) => void} [opts.onChange] called on every change: the open set
 * @param {(set:{pokes, parts, cameos, name}) => void} [opts.onCreate] instead: a new set, once it is done
 */
export function openMsetPicker({ title, set, onChange, onCreate }) {
  let { pokes, parts, cameos } = set;
  let createBtn = null,
    nameField = null,
    failed = false;

  function changed(next) {
    ({ pokes, parts, cameos } = { pokes, parts, cameos, ...next });
    const key = document.activeElement?.dataset?.key;
    onChange?.({ pokes, parts, cameos });
    syncFoot();
    modal.repaint();
    // The tile that was pressed was drawn again: keep the keyboard on it.
    if (key) [...modal.list.querySelectorAll('[data-key]')].find(t => t.dataset.key === key)?.focus({ preventScroll: true });
  }

  const pokeTile = (name, note = '') => {
    const on = pokes.includes(name);
    const press = () => changed({ pokes: on ? pokes.filter(p => p !== name) : [...pokes, name] });
    return tile({ key: `poke:${name}`, label: name, note, on, press });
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
    const group = (name, tiles) => tiles.length && list.append(sectionLabel(name), tileGrid(tiles));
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
    list.append(hint(english || failed ? 'Nothing found. Try another name, or one word of it.' : 'Loading illustrators and themes…'));
  }

  function paint(q, list) {
    list.textContent = '';
    if (q) paintFound(q, list);
    else list.append(hint(START));
    if (failed) list.append(hint('Illustrators and themes could not be loaded, so this finds Pokémon only.'));
    const n = pokes.length + parts.length;
    if (!n) return;
    list.append(sectionLabel(`In this set (${n})`), tileGrid([...pokes.map(p => pokeTile(p)), ...parts.map(p => partTile(p))]));
    if (parts.length) list.append(el('p', 'picker-note', ENGLISH_ONLY));
  }

  const cameoRow = cameoSwitch(on => changed({ cameos: on }));

  function syncFoot() {
    cameoRow.sync({ pokes, parts, cameos });
    if (!createBtn) return;
    createBtn.disabled = !(pokes.length + parts.length);
    nameField.placeholder = createBtn.disabled ? 'Name (optional)' : msetName({ name: '', pokes, parts });
  }

  const modal = showModal({
    title,
    sub: 'Everything you pick goes in this one set, with ticks of its own.',
    search: 'Search Pokémon, illustrators, themes…',
    paint,
    foot(foot) {
      foot.before(cameoRow.row);
      syncFoot();
      if (!onCreate) {
        foot.append(footButton('picker-act', 'Done', () => modal.close()));
        return;
      }
      nameField = nameInput();
      createBtn = footButton('btn-main', 'Create set', () => {
        modal.close();
        onCreate({ pokes, parts, cameos, name: tidyName(nameField.value) });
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
