// =============================================================================
// ui/preview.js — the big card, opened from a tile in any mode.
// =============================================================================

import { artLabel } from '../api/card-image-model.js';
import { loadFirstImage, metaSources } from '../api/img-cache.js';
import { showPreviewAlsoIn } from './also-in.js';
import { enterDialog, leaveDialog } from './dialog.js';
import { escapeHtml } from './html.js';
import { showPreviewPrice } from './prices.js';
import { printsOf } from './prints-model.js';
import { buildPlaceholderHTML, cameoLine } from './tile.js';

/** What the badges on a tile stand for, in words. */
function versionsLine(variants) {
  const names = printsOf(variants).map(p => (p.inferred ? `${p.label} (very likely)` : p.label));
  return names.length ? `<br>Versions: ${escapeHtml(names.join(', '))}` : '';
}

const overlay = () => document.getElementById('preview-overlay');
const box = () => document.getElementById('preview-box');

// Each open takes a number, and an image is only shown while its number is the current
// one: a slow scan must not land on the card opened after it.
let opened = 0;

/**
 * Show one card. The placeholder is there at once and the image replaces it, as in the
 * grids, so the box never opens empty.
 * @param {object} m a card's display data: names, set, number, language, image sources
 * @param {{cardId, ownSet, print, here}|null} price which card to price (ui/prices.js); `here`: the
 *   collection it is shown in, to name the others that have it (ui/also-in.js)
 * @param {{label:string, run:()=>void}|null} action a button under the card; it closes the preview
 */
export async function openPreview(m, price = null, action = null) {
  if (!m) return;
  const content = document.getElementById('preview-content');
  const line = document.getElementById('preview-meta');
  const { en, native } = m.name;
  const run = ++opened;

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
    <br>${escapeHtml(m.setName)} &middot; ${escapeHtml(m.num)} &middot;
    <span class="preview-lang" style="background:${escapeHtml(m.langColor)}">${escapeHtml(m.lang)}</span>${m.cameo ? `<br>Cameo: ${escapeHtml(cameoLine(m.cameo))}` : ''}${versionsLine(m.variants)}`;

  const act = document.getElementById('preview-action');
  act.hidden = !action;
  act.textContent = action?.label || '';
  act.onclick = () => {
    closePreview();
    action.run();
  };

  overlay().classList.add('open');
  enterDialog(box(), closePreview);
  showPreviewPrice(price);
  showPreviewAlsoIn(price);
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
}

/** Inline-onclick target: the × or the dark area around the card, not the card itself. */
export function closePreview(e) {
  if (e && e.target !== overlay()) return;
  overlay().classList.remove('open');
  leaveDialog(box());
}
