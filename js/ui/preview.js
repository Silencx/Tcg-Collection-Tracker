// =============================================================================
// ui/preview.js — the big card, opened from a tile in any mode.
// =============================================================================

import { artLabel } from '../api/card-image-model.js';
import { loadFirstImage, metaSources } from '../api/img-cache.js';
import { saveCardGlow, state } from '../state.js';
import { showPreviewAlsoIn } from './also-in.js';
import { showCardDetails } from './card-details.js';
import { enterDialog, leaveDialog } from './dialog.js';
import { escapeHtml } from './html.js';
import { showPreviewPrice } from './prices.js';
import { printsOf } from './prints-model.js';
import { buildPlaceholderHTML, cameoLine } from './tile.js';
import { initTilt } from './tilt.js';
import { mkVersions } from './versions.js';

/** The versions of a card that can only be looked at. One version is named beside its price. */
function versionsLine(variants) {
  const names = printsOf(variants).map(p => (p.inferred ? `${p.label} (very likely)` : p.label));
  return names.length > 1 ? `<div class="preview-names">Versions: ${escapeHtml(names.join(', '))}</div>` : '';
}

const overlay = () => document.getElementById('preview-overlay');
const box = () => document.getElementById('preview-box');

// Each open takes a number, and an image is only shown while its number is the current
// one: a slow scan must not land on the card opened after it.
let opened = 0;
let versions = null; // of the card that is open (versions.js)
let ready = false; // the parts that listen are set up
let fresh = false; // just opened, and nothing in it clicked yet

/**
 * The first click of a double click opens the window, and the second lands on whatever came up
 * under the mouse: a version, or "Remove from …". That one is not meant for it.
 */
function refuseSecondClick(e) {
  if (fresh && e.detail > 1) {
    e.preventDefault();
    e.stopPropagation();
  } else fresh = false;
}

// An undo, or a tick in another tab. The pages bring their tiles in line on this event first.
document.addEventListener('tcg:ticks-synced', () => setTimeout(() => versions?.paint()));

/**
 * Show one card. The placeholder is there at once and the image replaces it, as in the
 * grids, so the box never opens empty.
 * @param {object} m a card's display data: names, set, number, language, image sources
 * @param {{cardId, ownSet, print, here}|null} price which card to price (ui/prices.js); `here`: the
 *   collection it is shown in, to name the others that have it (ui/also-in.js)
 * @param {{label:string, run:()=>void}|null} action a button under the card; it closes the preview
 * @param {import('./versions.js').Ticks|null} ticks it is ticked here, or its versions are; null: it can only be looked at
 */
export async function openPreview(m, price = null, action = null, ticks = null) {
  if (!m) return;
  const content = document.getElementById('preview-content');
  const line = document.getElementById('preview-meta');
  const { en, native } = m.name;
  const run = ++opened;
  if (!ready) {
    initTilt(content);
    box().addEventListener('click', refuseSecondClick, true);
  }
  ready = fresh = true;

  content.innerHTML = `<div class="preview-placeholder">${buildPlaceholderHTML(
    m.symSrc,
    m.lang,
    m.langColor,
    en,
    native,
    m.setName,
    m.num.replace('#', ''),
  )}</div>`;
  const ph = content.firstElementChild;
  const sources = metaSources(m);
  // Only while something is really loading: without a source the placeholder is the answer.
  if (sources.length) ph.classList.add('ph-loading');

  line.innerHTML = `<strong>${escapeHtml(en)}</strong>${native ? ` · ${escapeHtml(native)}` : ''}
    <br>${escapeHtml(m.setName)} &middot;
    <span class="preview-lang" style="background:${escapeHtml(m.langColor)}">${escapeHtml(m.lang)}</span>${m.cameo ? `<br>Cameo: ${escapeHtml(cameoLine(m.cameo))}` : ''}${ticks ? '' : versionsLine(m.variants)}`;

  const act = document.getElementById('preview-action');
  act.hidden = !action;
  act.textContent = action?.label || '';
  act.onclick = () => {
    closePreview();
    action.run();
  };

  versions = ticks && mkVersions(ticks);
  document.getElementById('preview-versions').replaceChildren(...(versions?.nodes || []));
  document.getElementById('preview-foot').replaceChildren(...(versions?.foot ? [versions.foot] : []));
  document.getElementById('preview-in').scrollTop = 0;
  showGlow(null);

  overlay().classList.add('open');
  enterDialog(box(), closePreview);
  showPreviewPrice(price && { ...price, words: `${en} ${m.num.replace('#', '')} ${m.setName}` }, versions?.price);
  showPreviewAlsoIn(price);
  showCardDetails(m, price);
  if (!sources.length) return;

  const hit = await loadFirstImage(sources);
  if (run !== opened) return;
  ph.classList.remove('ph-loading');
  if (!hit) return;
  m.imgOk ||= hit.url; // for print and the next time
  const art = artLabel(hit.url, m.lang);
  if (art) line.insertAdjacentHTML('beforeend', ` &middot; ${escapeHtml(art)}`);
  hit.img.className = 'preview-img';
  hit.img.alt = en;
  content.replaceChildren(hit.img);
  if (state.cardGlow) showGlow(hit.url);
}

/** The picture itself, far out of focus (css), behind the card; null: the colour of the theme. */
function showGlow(url) {
  const glow = document.getElementById('preview-glow');
  glow.classList.toggle('on', !!url);
  glow.style.backgroundImage = url ? `url(${JSON.stringify(url)})` : '';
}

/** Inline-onclick target (Settings): the card's own colours behind it, or the theme's. */
export function setCardGlow(on) {
  state.cardGlow = !!on;
  saveCardGlow();
  syncCardGlowUI();
}

export function syncCardGlowUI() {
  document.querySelectorAll('.glow-opt').forEach(b => {
    const on = (b.dataset.glow === 'card') === state.cardGlow;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

/** Inline-onclick target: the × or the dark area around the card, not the card itself. */
export function closePreview(e) {
  // Nor the second click of a double click on a card: the first one opened this.
  if (e && (e.target !== overlay() || e.detail > 1)) return;
  versions = null;
  overlay().classList.remove('open');
  leaveDialog(box());
}
