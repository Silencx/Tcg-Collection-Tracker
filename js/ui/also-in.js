// =============================================================================
// ui/also-in.js — "Also in", in the preview and in search; its setting and its question.
//
// Off until someone says yes (state.showAlsoIn is null while nobody has answered). It is
// asked once, on Home; closing the question is a no. The rules are in also-in-model.js.
// =============================================================================

import { state, binderTicks, msetOf, msetTicks, saveAlsoIn } from '../state.js';
import { binderIds, binderName } from '../binders.js';
import { msetIds } from '../msets.js';
import { LANGUAGES } from '../config.js';
import { getSetMeta } from '../api/providers/snapshot.js';
import { alsoIn } from './also-in-model.js';
import { el } from './dom.js';
import { msetName } from './mset-model.js';
import { setDisplayName } from './setmode-model.js';

let names = null; // data/sets.json; a set shows its id while that is not there

/** Resolves when the sets' names are known, or cannot be. */
export async function loadSetNames() {
  names ??= await getSetMeta([]).catch(() => null);
}

export const setName = (setId, badge) => (names && setDisplayName(names, setId, LANGUAGES.find(l => l.badge === badge)?.code)) || setId;

/**
 * Which other collections have this card.
 * @param {string} cardId
 * @param {string} here 'set', 'master' or 'tms' (the open one), or 'master:<id>' or 'tms:<id>'
 * @returns {string|null} null while the setting is not on, '' when nowhere
 */
export function alsoInOf(cardId, here) {
  if (!state.showAlsoIn) return null;
  const places = ownedIn(cardId, here);
  return places.length ? `Also in: ${places.join(' · ')}` : '';
}

/** The names of the lists you own this card in, without the one in `here`. */
export function ownedIn(cardId, here = '') {
  const lists = {
    masters: msetIds().map(id => ({ id, name: msetName(msetOf(id)), ...msetTicks(id) })),
    set: { cards: state.ssChecked, prints: state.ssPrints },
    binders: binderIds().map(id => ({ id, name: binderName(id), ...binderTicks(id) })),
  };
  const open = { master: `master:${state.msId}`, tms: `tms:${state.bdId}` };
  return alsoIn(cardId, open[here] || here, lists, { setName, byPrint: state.printView !== 'off' });
}

/** Under the card in the preview. @param {{cardId:string, here?:string}|null} target */
export async function showPreviewAlsoIn(target) {
  const box = document.getElementById('preview-also');
  const found = () => target?.here && alsoInOf(target.cardId, target.here);
  box.textContent = '';
  box.dataset.card = target?.cardId || '';
  if (!found()) return;
  await loadSetNames();
  if (box.dataset.card !== target.cardId || !found()) return; // another card by now
  box.replaceChildren(el('div', '', found()));
}

// ── THE SETTING ───────────────────────────────────────────────────────────────

/** Inline-onclick target (Settings), and the answer to the question. */
export function setAlsoIn(on) {
  state.showAlsoIn = !!on;
  saveAlsoIn();
  syncAlsoInUI();
  document.querySelector('.also-ask')?.remove();
}

export function syncAlsoInUI() {
  document.querySelectorAll('.also-opt').forEach(b => {
    // Not answered yet is shown as what it does: hide.
    const on = (b.dataset.also === 'on') === !!state.showAlsoIn;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

/** Is any card in two of the lists? Before that the question is about nothing. */
function someCardTwice() {
  const lists = [state.ssChecked, ...msetIds().map(id => msetTicks(id).cards), ...binderIds().map(id => binderTicks(id).owned.cards)];
  const seen = new Set();
  return lists.some(cards => {
    const twice = [...cards].some(id => seen.has(id));
    cards.forEach(id => seen.add(id));
    return twice;
  });
}

/** The question for Home, or null: answered already, or no card is in two lists yet. */
export function alsoInQuestion() {
  if (state.showAlsoIn !== null || !someCardTwice()) return null;
  const box = el('section', 'dash-panel binder-notice also-ask');
  box.setAttribute('aria-labelledby', 'also-ask');
  const text = el('div', 'also-ask-text'),
    question = el('h2', 'dash-panel-title', 'Show when a card is also in another list?');
  question.id = 'also-ask';
  text.append(question, el('p', '', 'Example: Also in: My binder'));
  const answer = (cls, label, on) => {
    const b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', () => {
      // The question goes, and the focus with it: on to the next button, or the one before.
      const near = [box.nextElementSibling, box.previousElementSibling].map(e => e?.querySelector('button')).find(Boolean);
      setAlsoIn(on);
      near?.focus({ preventScroll: true });
    });
    return b;
  };
  const acts = el('div', 'binder-notice-acts');
  acts.append(answer('btn-main', 'Show', true), answer('btn-plain', 'Hide', false));
  const close = answer('also-ask-close', '×', false);
  close.setAttribute('aria-label', 'Close: do not show it');
  box.append(text, acts, close);
  return box;
}
