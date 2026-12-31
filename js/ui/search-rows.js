// =============================================================================
// ui/search-rows.js — one search result: scan, name, set, number, price and its button.
// =============================================================================

import { state } from '../state.js';
import { LANGUAGES } from '../config.js';
import { asianArt } from '../api/asian-source.js';
import { hostedEnKey, standInBase, tcgdexCardBase } from '../api/card-image-model.js';
import { limitlessJpUrl, tcgdexSerieSegment } from '../api/images.js';
import { imgMeta } from '../api/img-cache.js';
import { jpImageKeyFor } from '../api/jp-model.js';
import { localImage } from '../api/local-images.js';
import { hasOwnSets } from '../api/printed-model.js';
import { el } from './dom.js';
import { openPreview } from './preview.js';
import { priceSummary } from './prices.js';
import { iconNodes, mkPrintIcons, setPrintsOn } from './prints-ui.js';
import { actionFor, languageName, statusOf } from './search-ticks.js';
import { langColor, mkArt } from './tile.js';

/** One card in one language, as the chosen collection has it. */
export function resultOf(card, badge) {
  return { id: `${badge}_${card.id}`, badge, card, name: card.names?.[badge] || card.name };
}

/** The card's scans, best first, by the same rules as the page it is on. */
function sourcesOf({ card, badge }, inSets) {
  const at = size => {
    if (badge === 'JP') return [limitlessJpUrl(card.set.limitless, card.num), localImage(jpImageKeyFor(card.set.id, card.numKey), size)];
    const lang = LANGUAGES.find(l => l.badge === badge);
    const { id, serie } = card.set,
      folder = tcgdexSerieSegment(id, serie && { [id]: serie });
    if (!inSets && hasOwnSets(lang.code))
      return asianArt({ code: lang.code, serie: folder, setId: id, localId: card.num, scan: card.scan }, state.standInArt)[
        size === 'low' ? 'lo' : 'hi'
      ];
    // The scan mark is about the list's own language, and a copied list has none of its own.
    const own = inSets && (!card.scan || card.via) ? null : tcgdexCardBase(lang.code, folder, id, card.num);
    const other = state.standInArt ? standInBase(lang.code, folder, id, card.num, { enId: !inSets }) : null;
    const hosted = hostedEnKey(lang.code, id, card.num, state.standInArt);
    return [own && `${own}/${size}.webp`, other && `${other}/${size}.webp`, hosted && localImage(hosted, size)];
  };
  return { lo: at('low').filter(Boolean), hi: at('high').filter(Boolean) };
}

function metaOf(result, inSets) {
  const { card, badge, name } = result,
    { lo, hi } = sourcesOf(result, inSets);
  const native = state.nativeNames[badge]?.[card.name] || null;
  return {
    name: { en: name, native: native === name ? null : native },
    setName: card.set.name,
    num: `#${card.num || '—'}`,
    lang: badge,
    langColor: langColor(badge),
    symSrc: card.set.symbol || null,
    ...imgMeta(lo, hi),
  };
}

/** For the card window: a card that is on no page, as its tile would be. */
function ticksFor({ prints, sync, toggle }, done) {
  const tile = el('div');
  setPrintsOn(tile, prints);
  tile.append(mkPrintIcons(prints));
  const icons = iconNodes(tile);
  const isOn = key => {
    sync(tile);
    return icons.some(n => n.dataset.key === key && n.classList.contains('on'));
  };
  return {
    prints,
    isOn,
    owned: () => prints.some(p => isOn(p.key)) || tile.classList.contains('prints-unset'),
    toggle(key, off) {
      toggle(key, off);
      done();
    },
  };
}

/**
 * What a press of the result's button does. A new tick is stored only when the card is in
 * the list its page shows now: the search files can be days older (api/still-listed.js).
 */
function pressing({ act, result, where, paint, onDone, look }) {
  let checking = false;
  /** Nothing was stored, and why. `forGood`: the text takes the button's place, and its focus. */
  function refuse(text, forGood) {
    const p = el('p', 'sr-why', text);
    p.setAttribute('role', 'status');
    act.querySelector('.sr-why')?.remove();
    if (!forGood) {
      act.append(p);
      return;
    }
    result.gone = true;
    p.tabIndex = -1;
    const hadFocus = act.contains(document.activeElement);
    act.replaceChildren(p);
    if (hadFocus) p.focus({ preventScroll: true });
  }
  return async function press(todo) {
    if (checking) return;
    if (todo.listed) {
      checking = true;
      const listed = await todo.listed().catch(() => null);
      checking = false;
      if (listed === null) {
        refuse('Could not check this card. Nothing was saved. Try again.');
        return;
      }
      if (!listed) {
        refuse('This card is no longer in the card list.', true);
        return;
      }
      // Ticked elsewhere, or its Pokémon taken off, while this was being checked.
      if (actionFor(where, result).label !== todo.label) {
        paint();
        return;
      }
    }
    act.querySelector('.sr-why')?.remove();
    checking = true;
    const versions = await todo.versions?.().catch(() => null);
    checking = false;
    if (versions) {
      look(ticksFor(versions, () => onDone(todo)));
      return;
    }
    todo.run();
    onDone(todo);
  };
}

/**
 * @param {object} result resultOf's
 * @param {string} where the collection chosen above the results: 'set', 'master:<id>' or 'tms:<id>'
 * @param {(did:object) => void} onDone told after its button did something
 * @returns {{node:HTMLElement, result:object, paint:()=>void, price:()=>Promise<void>, clearPrice:()=>void}}
 */
export function mkRow(result, where, onDone) {
  const inSets = where === 'set',
    { card, badge, id } = result;
  const meta = metaOf(result, inSets);
  const spoken = `${meta.name.en}, ${card.set.name}, number ${card.num || 'unknown'}, ${languageName(badge)}`;
  const node = el('li', 'sr-row');

  const art = el('button', 'sr-art');
  art.type = 'button';
  art.setAttribute('aria-label', `Look at ${spoken}`);
  const shown = { name: meta.name.en, native: null, setName: card.set.name, localId: card.num || '—', badge };
  art.append(mkArt({ ...shown, color: meta.langColor, symSrc: meta.symSrc }, meta.imgSources));
  // A second button in this one ("try the scan again") cannot be; the preview tries again.
  const look = (ticks = null) => openPreview(meta, { cardId: id, ownSet: inSets, here: where }, null, ticks);
  art.addEventListener('click', () => look());

  const text = el('div', 'sr-text'),
    name = el('div', 'sr-name', meta.name.en),
    line = el('div', 'sr-set', `${card.set.name} · ${meta.num}`),
    lang = el('span', 'sr-lang', badge);
  if (meta.name.native) name.append(el('span', 'sr-native', ` ${meta.name.native}`));
  lang.style.background = meta.langColor;
  lang.title = languageName(badge);
  line.append(' ', lang);
  const also = el('div', 'sr-also');
  text.append(name, line, also);

  const price = el('div', 'sr-price'),
    act = el('div', 'sr-act');
  node.append(art, text, price, act);

  const press = pressing({ act, result, where, paint: () => paint(), onDone, look });

  function paint() {
    also.replaceChildren(...statusOf(result).map(line => el('div', line.startsWith('Owned') ? 'sr-owned' : '', line)));
    const todo = actionFor(where, result);
    if (result.gone && !todo.on) return;
    if (todo.why) {
      act.replaceChildren(el('p', 'sr-why', todo.why));
      return;
    }
    let b = act.querySelector('button');
    if (!b) {
      b = el('button', 'sr-btn');
      b.type = 'button';
      act.replaceChildren(b);
    }
    b.classList.toggle('on', !!todo.on);
    b.title = todo.adds ? `Adds ${todo.adds}` : '';
    b.replaceChildren(todo.label, el('span', 'sr-only', `: ${spoken}${todo.adds ? `. Adds ${todo.adds}` : ''}`));
    b.onclick = () => press(todo);
  }

  let asked = 0; // another currency was chosen while a price was on its way
  function clearPrice() {
    asked++;
    price.textContent = '';
    price.title = '';
  }
  async function loadPrice() {
    clearPrice();
    const mine = asked,
      got = await priceSummary(id, { ownSet: inSets });
    if (mine !== asked) return;
    price.textContent = got.text;
    price.title = got.title;
  }

  paint();
  return { node, result, paint, price: loadPrice, clearPrice };
}
