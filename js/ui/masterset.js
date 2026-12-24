// =============================================================================
// ui/masterset.js — Master-Set mode: render + interactions.
//
// Owns: the per-era / per-set card grid (renderBySet), the language filter summary,
// the Pokémon chips, the image-wrap/placeholder builders, the JP card injection
// (rows from api/jp-source.js, DOM built here), the data orchestrator (buildAll),
// refresh/clear/reset/sort, and the image preview modal. Card data comes through
// api/router.js; the TMS mode and the print views live in tms.js and print.js.
// =============================================================================

import {
  state, saveChk, saveMsPrints, savePoke, saveFilter, saveSort,
  loadCache, saveCache, clearCardCache,
} from '../state.js';
import {
  LANGUAGES, BADGE_ORDER, CACHE_TTL,
} from '../config.js';
import { limitlessJpUrl, tcgdexSymbolUrl } from '../api/images.js';
import { tcgdexCardBase, standInBase, artLabel, hostedEnKey } from '../api/card-image-model.js';
import { router } from '../api/router.js';
import { variantBadges, printsSummary } from '../api/variants.js';
import { loadImageIndex, localImage } from '../api/local-images.js';
import { getJpCards } from '../api/jp-source.js';
import { jpImageKeyFor } from '../api/jp-model.js';
import {
  printsOf, tracksPrints, printId, splitPrintId, applyPrint, applyCard, clearPrintsOf,
  printTotals, printUnset, slotCount,
} from './prints-model.js';
import { mkPrintChips, syncChips, markUnset, mkPrintTag } from './prints-ui.js';
import {
  viableSources, markBad, markGood, loadFirstImage, clearImgFailures,
  imgMeta, metaSources,
} from '../api/img-cache.js';
import { escapeHtml, escapeUrl } from './html.js';
import { confirmUntick, labelSelectAll } from './dom.js';
import {
  planGridVisibility, blockAllHidden, estimateGridHeight,
  KIND_CARD, KIND_DIVIDER, KIND_OTHER,
} from './filter-pass.js';
import { seriesNames, eraKey, eraLabel } from './era-model.js';
import { setNavReset, setNavRebuild, setNavSync } from './setnav.js';
import { toggleBlockCollapsed, applyCollapseState, resetCollapse } from './collapse.js';
import { cacheAge } from './notify-model.js';
import { showPreviewPrice } from './prices.js';
import { record as recordNotice } from './notify.js';
import { mirrorTileId, mirrorLangs, cardListShare, mirrorNotice } from './mirror-model.js';
import { getSetMeta as snapshotSetMeta } from '../api/providers/snapshot.js';
import {
  openPokemonPicker as openPokemonPickerModal, openLanguagePicker, renderLangSummary,
} from './pickers.js';

// Running totals behind the "N / M collected" badge. Nothing recounts by walking
// the document any more: applyFilter is the one place that visits every card, so
// it assigns these outright, and every later mutation adjusts them by a delta.
// (A recount ran on every single checkbox click once, over ~776 cards on the
// default list and ten times that for a popular Pokémon.)
let statVisible = 0, statChecked = 0;
// The "P / Q prints" figure, kept the same way: applyFilter assigns, clicks adjust.
// Only shown while per-print tracking is on (state.printView !== 'off').
let statPrints = 0, statPrintsDone = 0;

// Per-set tallies from the last applyFilter pass: block → {vis, done}. Populated
// by the pass that was going to compute them anyway, so per-set progress in the
// sidebar — and set-scoped stat deltas below — cost no extra traversal.
// A WeakMap, not a Map: every re-render throws its set blocks away, and a strong
// map would pin all of them — the same unbounded growth the _meta note in
// rerenderMaster guards against.
const blockTallies = new WeakMap();

/** Adjust the running totals for one card whose checked state just changed. */
function bumpStats(delta){
  statChecked += delta;
  renderStats();
}

/** Adjust one block's tally alongside the global one, and tell the sidebar. */
function bumpBlock(block,delta){
  if(!block) return;
  const t=blockTallies.get(block);
  if(t){ t.done+=delta; setNavSync(block,t.vis,t.done,block.classList.contains('all-hidden')); }
}

// EXPLICIT ownership, not "not TMS". #stats is shared by every mode — TMS writes
// 'N cards included' from _updateTmsStats, the dashboard doesn't use it at all — and
// the old `appMode==='tms'` guard meant any mode that wasn't TMS got Master's numbers
// stamped over whatever the mode actually owned.
function renderStats(){
  if(state.appMode!=='master') return;
  const el=document.getElementById('stats');
  if(el){
    // "collected" is in its own element so the phone layout can drop it — at 390px the
    // identity row is within ~10px of wrapping, and this word is the difference.
    el.textContent=`${statChecked} / ${statVisible}`;
    const word=document.createElement('span');
    word.className='stats-word'; word.textContent=' collected';
    el.appendChild(word);
    if(state.printView!=='off'){
      // Its own element for the same reason as "collected": the phone layout drops it.
      const pr=document.createElement('span');
      pr.className='stats-prints'; pr.textContent=` · ${statPrintsDone} / ${statPrints} prints`;
      el.appendChild(pr);
    }
  }
  // With prints on, Print selected prints one sheet cell per ticked print (print.js).
  const n=state.printView!=='off'?slotCount(state.checked,state.msPrints):state.checked.size;
  const b=document.getElementById('btn-print-sel'); if(b) b.textContent=`Print selected (${n})`;
  // What selectAll would do: in the tiles view it ticks prints, otherwise cards.
  labelSelectAll('btn-select-all',state.printView==='tiles'
    ?statPrints>0&&statPrintsDone===statPrints
    :statVisible>0&&statChecked===statVisible);
}

// Repaint the badge from the running totals. #stats is shared between the two
// modes, and in TMS mode it belongs to _updateTmsStats ('N cards included') —
// renderStats guards on that, mirroring how renderPokeChips branches for the
// page title. main.js calls this when switching back into Master mode, where the
// totals are still whatever the last filter pass left them.
function updateStats(){ renderStats(); }

// Whole-document mutations (reset, select-all) go back through applyFilter rather
// than trying to patch every block's tally by hand: it is a single pass, it is the
// one place that owns these numbers, and it also refreshes the sidebar rows. Both
// are rare, deliberate actions — the per-card and per-set paths below stay deltas.
function resetAll(){
  if(!confirm('Mark every card as not owned?')) return;
  state.checked.clear(); saveChk();
  state.msPrints.clear(); saveMsPrints();
  document.querySelectorAll('#dyn .card.done').forEach(e=>{
    e.classList.remove('done');
    e.setAttribute('aria-checked','false');
  });
  document.querySelectorAll('#dyn .pchip[aria-pressed="true"]').forEach(b=>b.setAttribute('aria-pressed','false'));
  document.querySelectorAll('#dyn .prints-unset').forEach(e=>markUnset(e,false));
  applyFilter();
}

// ── SORT ORDER ────────────────────────────────────────────────────────────────
function updateSortBtn(){
  const btn=document.getElementById('btn-sort'); if(!btn) return;
  btn.textContent = state.sortDesc ? '↓ Newest first' : '↑ Oldest first';
  btn.title = state.sortDesc ? 'Currently: newest sets first. Click to reverse.' : 'Currently: oldest sets first. Click to reverse.';
}
function toggleSort(){
  state.sortDesc = !state.sortDesc;
  saveSort();
  updateSortBtn();
  rerenderMaster();
}

/**
 * Re-render the grid from the card cache — no network request. Used by the sort toggle
 * and by the print-view switch (js/ui/printview.js), both of which change how the same
 * cards are laid out. A no-op before the first buildAll, which renders the new layout
 * itself.
 */
function rerenderMaster(){
  const cached = loadCache();
  if(cached && cached.cards){
    const container = document.getElementById('dyn');
    container.innerHTML = '';
    installCardDelegation(container);   // idempotent; guards against a sort before the first buildAll
    // _meta is rebuilt by renderBySet, so it must be cleared alongside
    // setBlockNamesMap — otherwise every sort toggle and Pokémon change leaves
    // the previous render's ids behind. It grew without bound, and the stale ids
    // leaked into the import validator and Print Selected.
    state.setBlockNamesMap.clear(); state._meta.clear(); state.totalCards = 0;
    setNavReset();   // renderBySet rebuilds it; the old rows point at removed blocks
    resetCollapse(); // a re-render starts expanded, or the flag outlives the blocks
    renderBySet(cached.cards, cached.setNamesAll||{}, container, cached.setMeta||{dates:{},symbols:{}});
    fetchAndInjectJPCards(container).catch(e=>console.warn('JP sort re-inject failed:',e.message));
    buildPills();
  }
}

// Card interaction is DELEGATED: click, dblclick and change on #dyn for the whole grid,
// rather than three per card. The demo set alone renders 776 cards (~2,300
// listeners); a popular Pokémon renders tens of thousands. Cards are identified
// by their data-id, which renderBySet already sets, so nothing has to be
// re-bound when the grid re-renders.
function setCardChecked(el,id,on){
  const before=tilePrints(el);
  // applyCard, not a bare add/delete: unticking a card also clears its prints, even
  // with tracking switched off (they are hidden then, not gone).
  applyCard(state.checked,state.msPrints,id,on);
  syncTile(el);
  // Only count it if the card is currently visible, so the running total keeps
  // matching the "N / M" denominator, which excludes lang-hidden cards.
  if(!el.classList.contains('lang-hidden')){
    const delta=on?1:-1;
    statPrintsDone+=tilePrints(el)[1]-before[1];
    bumpStats(delta);
    // Bounded walk (card → grid → block), not a document query, so the sidebar's
    // per-set progress stays live at the cost of three parentNode hops.
    bumpBlock(el.closest('.set-block'),delta);
  }
  saveChk(); saveMsPrints();
}

// ── PER-PRINT TRACKING (js/ui/prints-model.js has the rules) ──────────────────
// A tile is one of two things:
//   · a CARD tile   data-id = card id. In the chips view it may carry a .pchips row.
//   · a PRINT tile  data-id = `${cardId}#${key}`, data-card = card id, data-print = key.
//                   Tiles view only; the card's first print tile also has data-pc="1",
//                   and it is the one that counts toward the card tallies.
// The print list rides on the card's _meta entry (printKeys / printList), so the filter
// pass and the print sheets read exactly what the render built from.

/** The card's print keys, or [] when it is not tracked per print. */
function keysOf(cardId){ return state._meta.get(cardId)?.printKeys||[]; }

/** [total, done] prints for one tile — see printTotals. */
function tilePrints(el){
  if(el.dataset.print) return [1,state.msPrints.has(el.dataset.id)?1:0];
  const id=el.dataset.id;
  return state.printView==='chips'?printTotals(state.checked,state.msPrints,id,keysOf(id)):[1,state.checked.has(id)?1:0];
}

/** Make one tile's classes match the two sets. */
function syncTile(el){
  if(el.dataset.print){
    const card=el.dataset.card, on=state.msPrints.has(el.dataset.id);
    el.classList.toggle('done',on);
    el.setAttribute('aria-checked',on?'true':'false');
    markUnset(el,printUnset(state.checked,state.msPrints,card,keysOf(card)));
    return;
  }
  const id=el.dataset.id, on=state.checked.has(id);
  el.classList.toggle('done',on);
  el.setAttribute('aria-checked',on?'true':'false');
  syncChips(el,state.msPrints,id,keysOf(id),on);
}

/** The tiles of one card in the tiles view: its print tiles are siblings in one grid. */
function printTilesOf(el){
  const grid=el.parentNode; if(!grid) return [el];
  return [...grid.querySelectorAll(`.card[data-card="${CSS.escape(el.dataset.card)}"]`)];
}

/**
 * Tick/untick one print — a chip on a card tile, or a print tile. Keeps the card stats,
 * the set's sidebar tally and the prints figure in step by delta, like setCardChecked.
 */
function togglePrint(el,cardId,printKey){
  const tiles=el.dataset.print?printTilesOf(el):[el];
  const wasCard=state.checked.has(cardId);
  const before=tilePrints(el);
  applyPrint(state.checked,state.msPrints,cardId,printKey,!state.msPrints.has(printId(cardId,printKey)),keysOf(cardId));
  tiles.forEach(syncTile);
  if(!el.classList.contains('lang-hidden')){
    const delta=(state.checked.has(cardId)?1:0)-(wasCard?1:0);
    statPrintsDone+=tilePrints(el)[1]-before[1];
    bumpStats(delta);
    if(delta) bumpBlock(el.closest('.set-block'),delta);
  }
  saveChk(); saveMsPrints();
}

/**
 * Tick or untick a batch of tiles (select set / select all). Unticked cards have their
 * prints cleared in ONE pass at the end — per card it would be cards × prints.
 */
function setTilesBulk(tiles,on){
  const dropped=new Set();
  for(const el of tiles){
    if(el.dataset.print){
      const {cardId,key:printKey}=splitPrintId(el.dataset.id);
      if(state.msPrints.has(el.dataset.id)!==on) applyPrint(state.checked,state.msPrints,cardId,printKey,on,keysOf(cardId));
    } else if(on) state.checked.add(el.dataset.id);
    else { state.checked.delete(el.dataset.id); dropped.add(el.dataset.id); }
  }
  if(dropped.size) clearPrintsOf(state.msPrints,dropped);
}

function installCardDelegation(container){
  if(!container||container.dataset.delegated) return;
  container.dataset.delegated='1';

  container.addEventListener('click',e=>{
    // Set head → collapse/expand just that set. Delegated like everything else here,
    // which is also what gives the JP blocks injected later the same behaviour with no
    // extra wiring. .set-select-btn stopPropagations so it never reaches this listener;
    // the guard is belt and braces for whoever removes that call.
    const head=e.target.closest?.('.set-head');
    if(head&&container.contains(head)){
      if(e.target.closest('.set-select-btn')) return;
      toggleBlockCollapsed(head.closest('.set-block'));
      return;
    }
    const card=e.target.closest?.('.card[data-id]');
    if(!card||!container.contains(card)) return;
    const id=card.dataset.id;
    if(e.target.classList.contains('preview-btn')){ e.stopPropagation(); openPreview(card.dataset.card||id,card.dataset.print); return; }
    // A print chip ticks that print, never the card under it. The second click of a
    // double-click is dropped here too, so a double-tap on a chip is one toggle.
    const chip=e.target.closest('.pchip');
    if(chip&&card.contains(chip)){ if(e.detail<=1) togglePrint(card,id,chip.dataset.key); return; }
    // (The per-card checkbox is gone — the tile itself is the toggle, and owning a card
    // is shown by the artwork being in full colour. The two LOAD-BEARING notes that used
    // to live here were both about stopping the checkbox and this handler from toggling
    // the same card twice; with one control there is nothing left to disambiguate.)
    //
    // The second click of a double-click must not toggle: MouseEvent.detail is 2 there.
    // The dblclick listener below undoes the FIRST click's toggle, so a double-click is
    // net-zero on the checklist and just opens the preview.
    if(e.detail>1) return;
    toggleTile(card);
  });

  // Double-click anywhere on a card opens the big preview — the 🔍 button stays for
  // discoverability and for keyboard/touch, but reaching for a 7px target was the
  // complaint. Deliberately NOT implemented by delaying the single click: the core
  // loop here is bulk-checking hundreds of tiles, and 250ms of latency on every check
  // to serve an occasional preview is the wrong trade.
  container.addEventListener('dblclick',e=>{
    const card=e.target.closest?.('.card[data-id]');
    if(!card||!container.contains(card)) return;
    if(e.target.classList.contains('preview-btn')||e.target.classList.contains('img-retry-btn')) return;
    if(e.target.closest('.pchip')) return;
    // Revert the toggle the first click of this double already applied.
    toggleTile(card);
    openPreview(card.dataset.card||card.dataset.id,card.dataset.print);
  });

  // Keyboard. The tile is role=checkbox now that the real one is gone, so it owes the
  // two keys a checkbox answers to. Space is preventDefault'd or the page scrolls under
  // the grid you are ticking.
  container.addEventListener('keydown',e=>{
    if(e.key!==' '&&e.key!=='Enter') return;
    const card=e.target.closest?.('.card[data-id]');
    if(!card||!container.contains(card)) return;
    if(e.target.closest('.pchip')) return;   // a chip is a real button: its own click handles it
    e.preventDefault();
    toggleTile(card);
  });
}

/** One click on a tile: a print tile toggles its print, a card tile its card. */
function toggleTile(card){
  if(card.dataset.print) togglePrint(card,card.dataset.card,card.dataset.print);
  else setCardChecked(card,card.dataset.id,!card.classList.contains('done'));
}

// ── SELECT ALL / SET ──────────────────────────────────────────────────────────
function selectSet(block){
  // Only affect visible (not lang-hidden) cards in this block
  const cards=[...block.querySelectorAll('.card[data-id]')].filter(c=>!c.classList.contains('lang-hidden'));
  const any=cards.some(c=>!c.classList.contains('done'));
  if(!any&&!confirmUntick(cards.length)) return;
  // With prints tracked a tile is not always a card (tiles view), and one toggle can move
  // the card, the prints figure and the "which print?" hint of sibling tiles at once — so
  // recount with the one pass that owns the numbers instead of patching deltas.
  if(state.printView!=='off'){
    setTilesBulk(cards,any);
    block.querySelectorAll('.card[data-id]').forEach(syncTile);
    saveChk(); saveMsPrints(); applyFilter();
    return;
  }
  let delta=0;
  cards.forEach(c=>{
    const id=c.dataset.id; if(!id) return;
    if(any){ if(!c.classList.contains('done')) delta++;
             c.classList.add('done');c.setAttribute('aria-checked','true'); }
    else{    if(c.classList.contains('done')) delta--;
             c.classList.remove('done');c.setAttribute('aria-checked','false'); }
  });
  setTilesBulk(cards,any);   // also clears the (hidden) prints of unticked cards
  saveChk(); saveMsPrints();
  statChecked+=delta; renderStats(); bumpBlock(block,delta);
}
function selectAll(){
  // Only affect visible (not lang-hidden) cards. #dyn: Single set's tiles are .card too, and
  // stay in the page while this mode is showing (tests/pill-scope.test.mjs).
  const all=[...document.querySelectorAll('#dyn .card[data-id]')].filter(c=>!c.classList.contains('lang-hidden'));
  const any=all.some(c=>!c.classList.contains('done'));
  if(!any&&!confirmUntick(all.length)) return;
  setTilesBulk(all,any);
  document.querySelectorAll('#dyn .card[data-id]').forEach(syncTile);
  saveChk(); saveMsPrints(); applyFilter();
}

// ── POKÉMON SELECTOR UI ───────────────────────────────────────────────────────
// Master Set's chips ONLY. The h1 and the document title belong to main.js's
// applyModeTitle (one table for every mode); this returns early anywhere but Master.
function renderPokeChips(){
  if(state.appMode!=='master') return;
  const c=document.getElementById('poke-chips'); if(!c) return; c.innerHTML='';
  // Built as nodes, not markup: pokemonList can come from a shared "#s=" link,
  // which is attacker-controlled. Interpolating it into innerHTML here made a
  // crafted share link run script in the victim's page — with access to their
  // whole localStorage.
  state.pokemonList.forEach(name=>{
    const chip=document.createElement('span'); chip.className='poke-chip';
    chip.appendChild(document.createTextNode(name));
    const rm=document.createElement('button');
    rm.className='poke-chip-remove'; rm.title=`Remove ${name}`; rm.textContent='×';
    rm.addEventListener('click',()=>removePoke(name));
    chip.appendChild(rm);
    c.appendChild(chip);
  });
  // The h1 stays STATIC rather than listing the Pokémon: every name is already a chip
  // right below it, and a list there grows without bound. The document title does list
  // them (main.js MODE_TITLE); savePoke fires 'tcg:settings-changed', which re-applies it.
}

/**
 * Everything that has to happen when the tracked-Pokémon list changes, whoever changed
 * it. The picker modal owns the list itself (it writes state.pokemonList and calls
 * savePoke); this is the render half, which is Master Set's business, not the modal's.
 */
export function onPokemonListChanged(){
  renderPokeChips();
  // Pokémon list changed → drop cached cards so we refetch.
  clearCardCache();
  buildAll(false);
}

/** Inline-onclick target: open the add/remove modal. */
export function openPokemonPicker(){
  openPokemonPickerModal(onPokemonListChanged);
}

function removePoke(name){
  if(state.pokemonList.length<=1){ alert('You need at least one Pokémon.'); return; }
  state.pokemonList=state.pokemonList.filter(p=>p!==name); savePoke();
  onPokemonListChanged();
}

// No name normalization here: the picker only ever hands back a state.speciesCatalog entry,
// which already carries the real casing ('Ho-Oh', 'Tapu Koko'). Title-casing a typed
// name got those wrong, and the API then matched nothing.

// ── DOM HELPERS ───────────────────────────────────────────────────────────────
const JP_DEF = {badge:'JP', color:'#4527a0'};
// Which languages' tiles on an English card get art, and which a placeholder.
const TILE_LANGS = mirrorLangs();

/**
 * The bell's note on each placeholder language (KR, SC), with how many of its sets
 * TCGdex has a card list for. data/sets.json is memoized, so after the first read this
 * costs no request; without the file the note says less. Once per session.
 */
function noteMirrorLangs(){
  snapshotSetMeta([]).catch(()=>null).then(meta=>{
    for(const pl of TILE_LANGS.placeholder){
      recordNotice(mirrorNotice(pl,meta&&cardListShare(meta,pl.code)),'banner-amber',{once:`plang-${pl.badge}`});
    }
  });
}

function langColor(badge){
  return ([...LANGUAGES,JP_DEF].find(l=>l.badge===badge)||{}).color||'#555';
}

// Informational print-variant badges. `variants` is the card's normalized TCGdex print
// data (api/variants.js): the five flags plus, when there is more to say, `prints` and
// `inferred`. Normal prints get no badge. The group's hover text lists every print.
export function variantBadgesHtml(v){
  const b=variantBadges(v);
  if(!b.length) return '';
  const all=printsSummary(v);
  return `<span class="vbadges"${all?` title="${escapeHtml(all)}"`:''}>`
    +b.map(x=>`<span class="vbadge${x.inferred?' vbadge-inferred':''}" title="${escapeHtml(x.title)}">${escapeHtml(x.text)}</span>`).join('')
    +`</span>`;
}

// ── GRID HEIGHT HINT (content-visibility) ─────────────────────────────────────
// An off-screen .cards-grid contributes contain-intrinsic-block-size instead of
// its real height, so a flat guess makes the scrollbar jump and lands sidebar
// jumps short. Derive the column count from the container's real width ONCE per
// render (grids are built inside a DocumentFragment and would measure 0), then
// give each grid its own estimate. Only the first paint uses it — `auto` remembers
// the true size once a grid has been rendered.
// MEASURES, never mirrors. This used to restate twelve CSS values in JS — tile width,
// gap, grid padding, card padding, the 63.5:88.9 ratio, an assumed footer height — and
// two of them were already wrong: the gap and padding were the desktop figures even on a
// phone, and the card's 2px border was ignored despite box-sizing:border-box. Sizes are
// clamp()-on-vw now and the card's own text scales with the tile, so restating any of it
// is not merely fragile, it is unrepresentable.
//
// Instead: build one real grid holding one real card, let the browser lay it out, read
// the answers back, throw it away. Appended and removed within a single task, so no
// paint happens in between and nothing flickers.
function gridMetrics(container){
  const FALLBACK={cols:7,tilePx:280,gapPx:10,padPx:16,dividerPx:22};
  if(!container) return FALLBACK;

  const probe=document.createElement('div');
  probe.className='cards-grid';
  // .cards-grid carries content-visibility:auto, which would let the browser SKIP
  // laying this out and hand back zeros. Force it to render.
  probe.style.cssText='content-visibility:visible;contain-intrinsic-block-size:auto none;';

  const card=document.createElement('div'); card.className='card';
  const wrap=document.createElement('div'); wrap.className='img-wrap';
  // A div, not an <img>: .card-img is width:100% + aspect-ratio, so it resolves its own
  // height with no source, and this costs no network request.
  const img=document.createElement('div'); img.className='card-img';
  wrap.appendChild(img); card.appendChild(wrap);
  card.appendChild(footerTemplate().cloneNode(true));
  const divider=document.createElement('div'); divider.className='poke-divider'; divider.textContent='M';
  // Card first: .poke-divider:first-child drops its border and padding, which would
  // measure short.
  probe.append(card,divider);
  container.appendChild(probe);

  let m=FALLBACK;
  try{
    const cs=getComputedStyle(probe);
    // On a laid-out grid this resolves auto-fill to a real track list, e.g.
    // "200px 200px 200px …" — column count and cell width for free.
    const tracks=cs.gridTemplateColumns.split(/\s+/).filter(Boolean);
    m={
      cols:Math.max(1,tracks.length),
      tilePx:Math.round(card.getBoundingClientRect().height)||FALLBACK.tilePx,
      gapPx:Math.round(parseFloat(cs.rowGap)||0),
      padPx:Math.round((parseFloat(cs.paddingTop)||0)+(parseFloat(cs.paddingBottom)||0)),
      dividerPx:Math.round(divider.getBoundingClientRect().height)||FALLBACK.dividerPx,
    };
  }catch(e){ /* keep the fallback — a bad hint only costs scroll accuracy */ }
  probe.remove();
  return m;
}
// `groups` is the per-Pokémon card counts. Each divider starts a fresh row, so the
// row count is the sum of each group's rows, not one division of the total.
function setGridHeightHint(grid,cards,dividers,m,groups){
  grid.style.setProperty('--cv-h',estimateGridHeight({cards,dividers,groups,...m})+'px');
}

function mkEra(parent,text,series){
  const e=document.createElement('div'); e.className='era-label'; e.textContent=text;
  if(series) e.dataset.series=series;
  parent.appendChild(e); return e;
}

// An in-flow banner at the top of #dyn. Only two exist — buildAll's "Loading…" and its
// failure banner with a Retry button — because both describe the page you are looking
// at; everything merely informational goes to the bell (notify.js) instead. Neither
// expires on a timer: the loading one is removed when the work finishes, and the failure
// one owns a control.
//
// NOT recorded to the bell: "Loading…" is not news, and logging it put one more unread
// row in the bell on every Master render. The failure path records its own message.
function mkBanner(parent,html,cls){
  const e=document.createElement('div'); e.className=`banner ${cls}`;
  const body=document.createElement('div'); body.className='banner-body'; body.innerHTML=html;
  e.appendChild(body);
  parent.appendChild(e);
  return e;
}

// `nameText` is plain TEXT despite the old parameter name — buildSetsMap joins the
// localized set names with ' | '. It and symSrc both come from remote set metadata,
// so they go in as a text node and a property: interpolated into innerHTML, a quote
// in either would break out of the markup (symSrc landed inside a src="…" attribute
// right next to an inline onerror handler).
function mkSetBlock(nameText,symSrc,headClass,parent){
  const block=document.createElement('div'); block.className='set-block';
  // .set-chevron is a real <button> rather than role=button on the head itself: the
  // head already contains .set-select-btn, and nesting one interactive element inside
  // another is invalid ARIA. A native button also gets Enter and Space for free, and
  // its click bubbles to the head's delegated handler, so there is no keydown code.
  block.innerHTML=`<div class="set-head ${headClass}"><div class="set-head-left"><div class="set-name-block"><span class="set-name-en"></span></div></div><div class="set-head-right"><button class="set-chevron" type="button" aria-expanded="true" aria-label="Collapse this set" title="Collapse this set">▾</button><span class="set-count">0 entries</span><button class="set-select-btn">☑ Set</button></div></div><div class="cards-grid"></div>`;
  block.querySelector('.set-name-en').textContent=nameText;
  if(symSrc){
    const sym=document.createElement('img');
    sym.className='set-symbol'; sym.alt=''; sym.src=symSrc;
    sym.addEventListener('error',()=>{ sym.style.display='none'; });
    block.querySelector('.set-head-left').prepend(sym);
  }
  parent.appendChild(block);
  block.querySelector('.set-select-btn').addEventListener('click',e=>{e.stopPropagation();selectSet(block);});
  return block;
}
function updCount(block,n){ const e=block.querySelector('.set-count'); if(e) e.textContent=`${n} ${n===1?'entry':'entries'}`; }

// ── IMAGE WRAP ────────────────────────────────────────────────────────────────
// Image per language:
//   EN + the other TCGdex languages: TCGdex asset CDN (loSrc) → placeholder
//   JP: handled separately in fetchAndInjectJPCards
//
// PLACEHOLDER-FIRST: the placeholder is painted immediately, and the candidate image
// loads *underneath* it — the placeholder is what gets absolutely positioned (.ph-over),
// not the image. The old order was image-then-placeholder-on-error, so a card sat as an
// empty box for the whole of its image load, and through a 404 when it had no artwork
// at all.
//
// The image deliberately keeps its original normal-flow layout: `width:100%` +
// `aspect-ratio` means it reserves its full box even before it decodes (so the wrap
// never collapses), and leaving it unpositioned keeps `loading="lazy"` behaving exactly
// as it did before this change. Overlaying the *image* instead would have altered the
// layout of every lazy image in the grid — not worth the risk for the same visual result.
// speciesName: the Pokémon this card was matched for. state.nativeNames is keyed by
// species, while cardName is the real printed name ("Seedot & Nuzleaf-GX"), so
// the two differ on cameo cards. Defaults to cardName for callers with no species.
// A URL that has already 404'd/403'd is skipped WITHOUT a request (img-cache.js), so
// a language TCGdex holds no artwork for costs one failed request per URL ever
// instead of one per render. `recheck` (the retry button) ignores that memory.
function mkImgWrap(loSrc,cardName,localId,enSetName,symSrc,badge,bColor,cardId,speciesName=cardName,fallbacks=[]){
  const wrap=document.createElement('div');
  wrap.className='img-wrap';
  const nat=(state.nativeNames[badge]||{})[speciesName]||null;
  const allSources=[loSrc,...fallbacks].filter(Boolean);

  // Retry is only offered once every candidate has failed — otherwise the button would
  // flash over every card that is merely still loading.
  function addRetry(ph){
    if(!ph||ph.querySelector('.img-retry-btn')) return;
    const btn=document.createElement('button');
    btn.className='img-retry-btn'; btn.textContent='↺ retry';
    // An explicit retry means "I don't believe the cached failure" — clear these
    // URLs' entries so the request is actually re-issued.
    btn.addEventListener('click',e=>{ e.stopPropagation(); start(true); });
    ph.appendChild(btn);
  }

  // Walk the candidate list in order; the first that decodes wins and drops the
  // placeholder. When they are all exhausted the placeholder returns to normal flow
  // (nothing is left to give the wrap its height) and gains the retry button.
  function tryFrom(sources,idx,ph){
    const src=sources[idx];
    if(!src){ ph.classList.remove('ph-over'); addRetry(ph); return; }
    const img=document.createElement('img');
    img.className='card-img';
    // loading/aspect-ratio: see the PLACEHOLDER-FIRST note above — do not change.
    // decoding:async keeps a decode off the main thread; fetchPriority:low keeps
    // hundreds of grid tiles from competing with the page's own requests.
    img.loading='lazy'; img.decoding='async'; img.fetchPriority='low';
    img.alt=`${cardName} #${localId} ${badge}`;
    img.onload=()=>{
      ph.remove();
      markGood(src);
      markArt(wrap,src,badge);
      // Record the OUTCOME, not the guess: preview and print read imgOk so they
      // no longer re-request a URL this tile already proved works (or doesn't).
      const m=state._meta.get(cardId);
      if(m) m.imgOk=src;
    };
    img.onerror=()=>{ img.remove(); markBad(src); tryFrom(sources,idx+1,ph); };
    img.src=src;
    wrap.appendChild(img);
  }

  function start(recheck=false){
    wrap.innerHTML='';
    const ph=mkPlaceholderEl(symSrc,badge,bColor,cardName,nat,enSetName,localId);
    wrap.appendChild(ph);
    const sources=recheck?allSources:viableSources(allSources);
    // Every candidate already known bad → straight to the placeholder, no requests.
    if(!sources.length){ addRetry(ph); return; }
    ph.classList.add('ph-over');
    tryFrom(sources,0,ph);
  }

  start();
  return wrap;
}

/** Say so on the tile when the scan that loaded is another language's ("EN art"). */
function markArt(wrap,src,badge){
  const label=artLabel(src,badge);
  if(!label) return;
  const tag=document.createElement('span');
  tag.className='art-tag'; tag.textContent=label;
  tag.title=`No ${badge} scan yet, so this is the same card's ${label.replace(' art','')} one`;
  wrap.appendChild(tag);
}

// Returns an HTML STRING (not an element) because the print views embed the same
// markup into their generated documents. Every interpolated value is remote or
// user-supplied, so each is escaped here — this one function is the choke point
// for the grid tiles AND for print.
// No retry button in here: mkImgWrap adds one only once every image source has failed.
function buildPlaceholderHTML(symSrc,badge,bColor,cardName,nativeName,setName,localId){
  const symUrl=escapeUrl(symSrc);
  const sym=symUrl?`<img class="cp-symbol" src="${symUrl}" alt="" onerror="this.style.display='none'">`:'' ;
  const nat=nativeName?`<span class="cp-native">${escapeHtml(nativeName)}</span>`:'';
  return `<div class="custom-placeholder">${sym}<span class="cp-lang" style="background:${escapeHtml(bColor)}">${escapeHtml(badge)}</span><span class="cp-name">${escapeHtml(cardName)}</span>${nat}<span class="cp-set">${escapeHtml(setName)}</span><span class="cp-num">#${escapeHtml(localId)}</span></div>`;
}

/**
 * Same placeholder as buildPlaceholderHTML, but returned as a detached ELEMENT so the
 * caller can hold a reference to it (to toggle .ph-over, or remove it once the real
 * image decodes) without re-querying the wrap.
 */
//
// The markup is parsed ONCE, at first use, and cloned per card thereafter. Parsing it
// per card, together with the two card footers, is ~1550 HTML parses for the default
// Pokémon list, and ten times that for a popular one.
//
// The template is derived FROM buildPlaceholderHTML rather than hand-written as DOM
// calls, so the structure cannot drift from the escaping choke point documented
// above (which print.js still consumes as a string). Dummy values are chosen so
// every OPTIONAL node exists in the template; the clone removes the ones a given
// card has no value for. Filling by property assignment means no escaping is
// involved on this path at all.
// The template's dummy symbol src has two hard requirements, both learned the hard
// way. It must SURVIVE escapeUrl (a scheme'd dummy like 'about:blank' is dropped,
// leaving a template with no .cp-symbol node to clone at all), and it must LOAD
// successfully — buildPlaceholderHTML bakes in `onerror="this.style.display='none'"`,
// so any dummy that 404s fires that handler against the TEMPLATE and every clone
// inherits style="display:none", hiding all ~770 set symbols. A 1×1 transparent GIF
// satisfies both: escapeUrl explicitly permits data:image/, and it always decodes.
const PH_TEMPLATE_SYM = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
let phTemplate=null;
function placeholderTemplate(){
  if(!phTemplate){
    const holder=document.createElement('div');
    holder.innerHTML=buildPlaceholderHTML(PH_TEMPLATE_SYM,'X','#000','n','n','s','0');
    phTemplate=holder.firstElementChild;
  }
  return phTemplate;
}
function mkPlaceholderEl(symSrc,badge,bColor,cardName,nativeName,setName,localId){
  const el=placeholderTemplate().cloneNode(true);
  const sym=el.querySelector('.cp-symbol');
  // escapeUrl still gates the scheme: it returns '' for anything that could execute,
  // and that must keep meaning "no symbol", exactly as in the string path.
  const symUrl=escapeUrl(symSrc);
  if(sym){
    if(symUrl){
      sym.src=symUrl;
      // Belt and braces: never let a hidden template leak into a clone, whatever
      // the dummy above turns out to do in some future browser.
      sym.removeAttribute('style');
    } else sym.remove();
  }
  const lang=el.querySelector('.cp-lang');
  lang.style.background=bColor; lang.textContent=badge;
  el.querySelector('.cp-name').textContent=cardName;
  const nat=el.querySelector('.cp-native');
  if(nativeName) nat.textContent=nativeName; else nat.remove();
  el.querySelector('.cp-set').textContent=setName;
  el.querySelector('.cp-num').textContent=`#${localId}`;
  return el;
}

// Same idea for the card footer, which all three grid paths built by string.
//
// NO CHECKBOX any more. Owning a card is shown by the ARTWORK: unowned cards render
// desaturated, owned ones in full colour, and the whole tile is the toggle. That reads
// at a glance across a 776-tile grid in a way a 14px tick never did, and it removes the
// tap-target problem the checkbox needed a <label> wrapper to work around.
// The tile carries role="checkbox" + aria-checked so the control is still a control —
// see mkCardShell and the keydown handler in installCardDelegation.
let footerTpl=null;
function footerTemplate(){
  if(!footerTpl){
    const f=document.createElement('div'); f.className='card-footer';
    f.innerHTML='<span class="card-num"></span><span class="lang"></span><button class="preview-btn" title="Preview (or double-click the card)">🔍</button>';
    footerTpl=f;
  }
  return footerTpl;
}
/**
 * @param {string} langClass e.g. 'lang-EN' — the stylesheet carries the colour.
 * @param {string} color inline background, for badges with no stylesheet class
 *   (the placeholder languages, whose colours live in config.js).
 * @param {object} variants normalized print variants (api/variants.js); null for
 *   languages TCGdex has no print data for.
 */
function mkCardFooter(localId,badge,{langClass=null,color=null,variants=null}={}){
  const f=footerTemplate().cloneNode(true);
  f.querySelector('.card-num').textContent=`#${localId}`;
  const lang=f.querySelector('.lang');
  lang.textContent=badge;
  if(langClass) lang.classList.add(langClass);
  else if(color) lang.style.background=color;
  const vb=variants?variantBadgesHtml(variants):'';
  if(vb){
    const holder=document.createElement('div'); holder.innerHTML=vb;
    f.insertBefore(holder.firstElementChild,lang);
  }
  // Owned/not owned is the TILE's business (.done → full colour + aria-checked), not here.
  return f;
}

/**
 * Make a card tile a real toggle for assistive tech.
 *
 * The visible affordance is now colour, which a screen reader cannot see and a keyboard
 * cannot reach — so the tile takes the role the deleted checkbox used to carry.
 * role=checkbox rather than button: "owned / not owned" is a two-state choice, and that
 * is what aria-checked announces.
 */
function markCardToggle(el,isDone){
  el.setAttribute('role','checkbox');
  el.setAttribute('aria-checked',isDone?'true':'false');
  el.tabIndex=0;
}

/**
 * One tile of the tiles view: a single print of card `cardId`, ticked on its own.
 * `first` marks the tile that stands for the card in the card tallies (data-pc).
 */
function mkPrintTile(cardId,pr,first,badge){
  const pid=printId(cardId,pr.key), on=state.msPrints.has(pid);
  const el=document.createElement('div');
  el.className='card card-print'+(on?' done':'');
  el.dataset.id=pid; el.dataset.card=cardId; el.dataset.print=pr.key; el.dataset.lang=badge;
  if(first) el.dataset.pc='1';
  markCardToggle(el,on);
  el.setAttribute('aria-label',pr.label);
  markUnset(el,printUnset(state.checked,state.msPrints,cardId,keysOf(cardId)));
  return el;
}

// ── BUILD SETS MAP ────────────────────────────────────────────────────────────
// Cards are TCGdex-shaped (providers/tcgdex.js getCards): { id, name, species, image,
// localId, variants }, where `image` is the EN asset base
// "https://assets.tcgdex.net/en/{series}/{setId}/{localId}". Series and set id are read
// from that URL rather than sliced from the id: it is the path TCGdex actually serves,
// and the id-slicing guess is wrong for a large minority of sets (tcgdexSerieSegment).
function buildSetsMap(enCards, setNamesAll, setMeta = { dates: {}, symbols: {} }){
  const map = new Map();
  for(const card of enCards){
    if(!card.image) continue;
    const parts = card.image.replace(/^https?:\/\/assets\.tcgdex\.net\/[^/]+\//, '').split('/').filter(Boolean);
    if(parts.length < 2) continue;
    const [series, setId, localId = ''] = parts;

    if(!map.has(setId)){
      const enName = (setNamesAll['en']||{})[setId] || setId;
      const namesByBadge = {};
      for(const lang of LANGUAGES){
        namesByBadge[lang.badge] = (setNamesAll[lang.code]||{})[setId] || enName;
      }
      for(const pl of TILE_LANGS.placeholder) namesByBadge[pl.badge] = enName;
      namesByBadge['JP'] = enName;
      const allUnique = [...new Set(Object.values(namesByBadge))];
      map.set(setId,{
        setId, series, enName,
        releaseDate: setMeta.dates[setId] || '1999/01/01',
        combined: allUnique.join(' | '), namesByBadge,
        symSrc: setMeta.symbols[setId] || tcgdexSymbolUrl(series, setId),
        cards:[]
      });
    }
    map.get(setId).cards.push({
      localId, series, setId,
      // name = the card's real printed name (shown, and grouped on);
      // species = the Pokémon it was matched for (keys state.nativeNames). Providers
      // that don't distinguish the two fall back to name.
      name:card.name, species:card.species||card.name,
      // Checklist id, TCGdex format ("sv05-163").
      id:`${setId}-${localId}`,
      variants: card.variants||null,   // api/variants.js shape: five flags (+ prints, inferred)
    });
  }
  return map;
}

function renderBySet(enCards, setNamesAll, container, setMeta = { dates: {}, symbols: {} }){
  if(!enCards.length) return;

  const setsMap=buildSetsMap(enCards,setNamesAll,setMeta);
  const gm=gridMetrics(container);
  // Group by ERA for display: the set's TCGdex series from sets.json, not the CDN
  // segment, which is a guess for cards listed without art (see era-model.js eraKey).
  const names=seriesNames(setMeta.series);
  const bySeries=new Map();
  setsMap.forEach(si=>{
    const key=eraKey(si.tcgdexSetId,si.series,setMeta.setSeries,names);
    if(!bySeries.has(key)) bySeries.set(key,[]);
    bySeries.get(key).push(si);
  });

  // Placeholder-language notices go to the BELL ONLY — recordNotice, not mkBanner.
  //
  // "The KR tiles here are placeholders" is a standing fact about the data, not an
  // event: it was true before you opened the page and will be true after. As an in-flow
  // banner it would be a permanent strip above the sets on every render, saying the same
  // thing every time. The notification log is the right home for a message you read
  // once and go back to when you wonder why KR tiles are blank.
  noteMirrorLangs();

  // Sort eras and sets by release date (data/sets.json, or TCGdex live)
  function relDate(si){ return new Date(si.releaseDate||'1999/01/01').getTime(); }

  const eraEntries = [...bySeries.entries()].sort((a,b)=>{
    const aDate = Math.min(...a[1].map(relDate));
    const bDate = Math.min(...b[1].map(relDate));
    return state.sortDesc ? bDate - aDate : aDate - bDate;
  });

  eraEntries.forEach(([series, sets])=>{
    const sortedSets = [...sets].sort((a,b)=>{
      const diff = relDate(a) - relDate(b);
      return state.sortDesc ? -diff : diff;
    });

    // Build the whole era detached, then attach it in one go (flushed below).
    const frag=document.createDocumentFragment();
    mkEra(frag,eraLabel(series,names),series);
    sortedSets.forEach(si=>{
      try{
      const block=mkSetBlock(si.combined,si.symSrc,'c-green',frag);
      block.dataset.releaseDate=relDate(si); // used by JP sort insertion
      state.setBlockNamesMap.set(block,{namesByBadge:si.namesByBadge,enName:si.enName});
      const grid=block.querySelector('.cards-grid');
      let count=0;

      // Group cards by Pokémon name (preserving natural order)
      const byPokemon=new Map();
      si.cards.forEach(card=>{
        if(!byPokemon.has(card.name)) byPokemon.set(card.name,[]);
        byPokemon.get(card.name).push(card);
      });

      // Tiles rendered per divider group. Each group starts on a fresh row, so the
      // height estimate needs the per-group counts, not just the total.
      const groups=[];
      byPokemon.forEach((cards,pokeName)=>{
        const groupStart=count;
        // Pokémon name divider — all names inline. state.nativeNames is keyed by
        // SPECIES while the divider shows the card's real printed name, so look
        // up via the species the provider matched ('Nuzleaf' for a card printed
        // 'Seedot & Nuzleaf-GX'), falling back to the displayed name for
        // providers that don't set it.
        const speciesKey=cards[0]?.species||pokeName;
        const altNames=[...new Set([
          state.nativeNames.JP?.[speciesKey],
          state.nativeNames.TW?.[speciesKey],
          state.nativeNames.KR?.[speciesKey],
        ].filter(Boolean))].join(' · ');
        const divider=document.createElement('div');
        divider.className='poke-divider';
        // Nodes, not markup — pokeName is a remote card name (and can originate
        // from a shared link's Pokémon list).
        divider.appendChild(document.createTextNode(pokeName));
        if(altNames){
          const alt=document.createElement('span');
          alt.className='poke-divider-names-alt'; alt.textContent=`· ${altNames}`;
          divider.appendChild(document.createTextNode(' '));
          divider.appendChild(alt);
        }
        grid.appendChild(divider);

        cards.forEach(card=>{
          // state.nativeNames is keyed by species, not by printed card name.
          const spec=card.species||card.name;
          // Per-print tracking: the card's prints, once for all its language tiles (the
          // variant data is the EN card's, exactly as the footer badges already use it).
          const plist=printsOf(card.variants);
          const tracked=state.printView!=='off'&&tracksPrints(plist);
          const pmeta=tracksPrints(plist)?{printList:plist,printKeys:plist.map(x=>x.key)}:{};
          // TCGdex languages with art (KR and SC follow as placeholders)
          for(const langDef of TILE_LANGS.art){
            const id=mirrorTileId(langDef,card.id), isDone=state.checked.has(id);
            // TCGdex asset CDN for every language; a missing scan falls to the placeholder.
            // The folder is TCGdex's (zh-tw for TW), not langDef.code: card-image-model.js.
            // These are EN ids, and TW/TH/ID set ids share none with English, so those
            // tiles mostly 404 once and are then skipped by the negative cache.
            const base=tcgdexCardBase(langDef.code, card.series, card.setId, card.localId);
            const loSrc=`${base}/low.webp`, hiSrc=`${base}/high.webp`;
            const alt=state.standInArt?standInBase(langDef.code,card.series,card.setId,card.localId,{enId:true}):null;
            const altLo=alt&&`${alt}/low.webp`, altHi=alt&&`${alt}/high.webp`;
            const enKey=hostedEnKey(langDef.code,card.setId,card.localId,state.standInArt);
            const hostLo=enKey&&localImage(enKey,'low'), hostHi=enKey&&localImage(enKey,'high');
            state._meta.set(id,{name:{en:card.name,native:(state.nativeNames[langDef.badge]||{})[spec]||null},setName:si.enName,num:`#${card.localId}`,lang:langDef.badge,langColor:langDef.color,...imgMeta([loSrc,altLo,hostLo],[hiSrc,altHi,hostHi]),symSrc:si.symSrc,...pmeta});
            // hiSrc is not passed — mkImgWrap only renders the low-res tile; the high-res
            // candidate reaches the preview/print via _meta.hiSources above.
            const mkWrap=()=>mkImgWrap(loSrc,card.name,card.localId,si.enName,si.symSrc,langDef.badge,langDef.color,id,spec,[altLo,hostLo]);
            // Tiles view: one tile per print, in place of the card's single tile.
            if(tracked&&state.printView==='tiles'){
              plist.forEach((pr,pi)=>{
                const el=mkPrintTile(id,pr,pi===0,langDef.badge);
                const footer=mkCardFooter(card.localId,langDef.badge,{langClass:`lang-${langDef.badge}`});
                footer.insertBefore(mkPrintTag(pr),footer.querySelector('.lang'));
                el.appendChild(mkWrap()); el.appendChild(footer);
                grid.appendChild(el); count++;
              });
              continue;
            }
            const el=document.createElement('div');
            el.className='card'+(isDone?' done':''); el.dataset.id=id; el.dataset.lang=langDef.badge;
            markCardToggle(el,isDone);
            const footer=mkCardFooter(card.localId,langDef.badge,
              // Chips view: the chips say everything the badges did, and are clickable.
              {langClass:`lang-${langDef.badge}`,variants:tracked?null:card.variants});
            el.appendChild(mkWrap());
            if(tracked){
              el.appendChild(mkPrintChips(plist));
              syncChips(el,state.msPrints,id,pmeta.printKeys,isDone);
            }
            el.appendChild(footer);
            grid.appendChild(el); count++;
          }
          // Placeholder langs (KR, SC): no image request, ids as before (mirror-model.js)
          for(const pl of TILE_LANGS.placeholder){
            const id=mirrorTileId(pl,card.id), isDone=state.checked.has(id);
            const nat=(state.nativeNames[pl.badge]||{})[spec]||null;
            state._meta.set(id,{name:{en:card.name,native:nat},setName:si.enName,num:`#${card.localId}`,lang:pl.badge,langColor:pl.color,...imgMeta([],[]),symSrc:si.symSrc});
            const el=document.createElement('div');
            el.className='card'+(isDone?' done':''); el.dataset.id=id; el.dataset.lang=pl.badge;
            markCardToggle(el,isDone);
            const phWrap=document.createElement('div'); phWrap.className='img-wrap';
            phWrap.appendChild(mkPlaceholderEl(si.symSrc,pl.badge,pl.color,card.name,nat,si.enName,card.localId));
            const footer=mkCardFooter(card.localId,pl.badge,{color:pl.color});
            el.appendChild(phWrap); el.appendChild(footer);
            grid.appendChild(el); count++;
          }
        });
        groups.push(count-groupStart);
      });

      state.totalCards+=count; updCount(block,count);
      setGridHeightHint(grid,count,byPokemon.size,gm,groups);
      }catch(setErr){ console.error('Error rendering set',si.setId,':',setErr); }
    });
    // One flush per era, not one append per card. mkSetBlock no longer attaches
    // the block itself, so the visible blocks are laid out once instead of being
    // re-laid-out as their 33–3000 cards streamed into the live document.
    container.appendChild(frag);
  });
  setNavRebuild(container,state.setBlockNamesMap);
  // No updateStats() here: buildAll/toggleSort both reach applyFilter via
  // buildPills() immediately after, and that is what owns the totals now.
}

// ── LANGUAGE FILTER ───────────────────────────────────────────────────────────
function buildPills(){
  const c=document.getElementById('filter-pills'); if(!c) return;
  c.innerHTML='';

  const present=new Set([...document.querySelectorAll('#dyn .card[data-lang]')].map(x=>x.dataset.lang));

  // Reset state.activeLangs only if the saved set is STALE — non-empty, but with no
  // overlap with the cards actually present (localStorage from a previous Pokémon
  // selection, say). Empty is now a deliberate, reachable choice, not a broken one:
  // it means "the user turned every language off", and applyFilter's empty notice
  // explains the blank grid. The old `size===0 ||` clause silently re-selected every
  // language, which is what made the English-only default impossible to hold.
  const overlap=[...state.activeLangs].filter(b=>present.has(b));
  if(state.activeLangs.size>0&&overlap.length===0) state.activeLangs=new Set([...present]);

  // A SUMMARY BUTTON, not twelve pills. Twelve two-letter badges in a 34px row were
  // clipped mid-badge on anything narrower than a laptop, and 'TW' vs 'TH' vs 'SC' told
  // you nothing about which language you were toggling. The modal has room for a flag and
  // the full name; this row keeps the flags of what is currently on, which is the part
  // you need at a glance.
  renderLangSummary(c,{
    available:[...present],
    active:state.activeLangs,
    onOpen:()=>openLanguagePicker({
      available:[...present],
      active:state.activeLangs,
      // Recount: the filter changes which cards count toward "N / M collected".
      // buildPills ends in applyFilter, which owns the stats recount — hence no
      // separate applyFilter()/updateStats() call here.
      onChange:()=>{ saveFilter(); buildPills(); },
    }),
  });
  applyFilter();
}

// INVARIANT: never query the bare .filter-pill class document-wide. It is a shared STYLE
// class owned by pill sets that are all in the document at once — TMS's
// #tms-filter-pills (state.tmsActiveLangs) and the TMS popup's #tms-popup-toolbar
// (state._tmsPopupActive) — so an unscoped repaint from Master's state makes TMS's pills
// lie about the filter applied. tests/pill-scope.test.mjs fails the build on one.

// Update one set head to show only the names of the languages still active.
function syncSetHeadName(block){
  const info=state.setBlockNamesMap.get(block); if(!info) return;
  const nameEl=block.querySelector('.set-name-en'); if(!nameEl) return;
  const names=[...new Set(
    BADGE_ORDER.filter(b=>state.activeLangs.has(b)&&info.namesByBadge[b]).map(b=>info.namesByBadge[b])
  )];
  nameEl.textContent=names.length>0?names.join(' | '):info.enName;
}

// applyFilter OWNS the stats recount — it already visits every card, so a separate
// walk afterwards was pure duplication. Nothing that calls applyFilter() (or
// buildPills(), which ends in it) may also call updateStats(): that was five
// whole-document walks per language-pill click.
//
// One pass in document order over #dyn's children handles everything the four
// querySelectorAll passes and the two sibling walks used to: per-block card
// visibility and divider hiding (planGridVisibility), the block's own .all-hidden
// state, its head names, its tallies, the running stats totals, and the era
// labels — eras resolve for free because set blocks are visited in order after
// the label they belong to.
function applyFilter(){
  const container=document.getElementById('dyn'); if(!container) return;

  statVisible=0; statChecked=0; statPrints=0; statPrintsDone=0;
  const printsTracked=state.printView!=='off';
  let eraLabel=null, eraHasVisibleSet=false;
  const finishEra=()=>{ if(eraLabel) eraLabel.classList.toggle('era-hidden',!eraHasVisibleSet); };

  for(const node of container.children){
    const cl=node.classList;

    if(cl.contains('era-label')){ finishEra(); eraLabel=node; eraHasVisibleSet=false; continue; }
    if(!cl.contains('set-block')) continue;            // banners etc.

    const grid=node.querySelector('.cards-grid'); if(!grid) continue;
    const kids=grid.children, n=kids.length;
    const plan=planGridVisibility(n,
      i=>{ const k=kids[i].classList;
           return k.contains('card') ? KIND_CARD : k.contains('poke-divider') ? KIND_DIVIDER : KIND_OTHER; },
      i=>state.activeLangs.has(kids[i].dataset.lang),
      // A print tile's .done is its PRINT; the card tallies want the card.
      i=>{ const c=kids[i].dataset.card; return c?state.checked.has(c):kids[i].classList.contains('done'); },
      printsTracked?{
        countedAt:i=>!kids[i].dataset.print||kids[i].dataset.pc==='1',
        printsAt:i=>tilePrints(kids[i]),
      }:{});

    for(let i=0;i<n;i++){
      const on=plan.show[i]===1;
      if(plan.kind[i]===KIND_CARD) kids[i].classList.toggle('lang-hidden',!on);
      // '' not 'block': a divider is a grid item spanning grid-column:1/-1.
      else if(plan.kind[i]===KIND_DIVIDER) kids[i].style.display=on?'':'none';
    }

    const allHidden=blockAllHidden(plan.cards,plan.visible);
    node.classList.toggle('all-hidden',allHidden);
    if(!allHidden) eraHasVisibleSet=true;

    statVisible+=plan.visible; statChecked+=plan.done;
    statPrints+=plan.prints; statPrintsDone+=plan.printsDone;
    blockTallies.set(node,{vis:plan.visible,done:plan.done});
    setNavSync(node,plan.visible,plan.done,allHidden);
    syncSetHeadName(node);
  }
  finishEra();
  syncEmptyNotice(container);

  renderStats();
}

// Turning every language off is a reachable state now that the default is English only,
// and it renders a completely blank page: every tile gets .lang-hidden, every block
// .all-hidden (which is display:none), and the sidebar reads "No sets match". Say why,
// rather than looking broken.
//
// Lives INSIDE #dyn on purpose — applyModeUI toggles #dyn's display, so the notice is
// hidden along with everything else in TMS mode for free, and buildAll's
// `container.innerHTML=''` disposes of it. Appended after the loop, never during it.
function syncEmptyNotice(container){
  const existing=document.getElementById('ms-empty');
  if(!(state.totalCards>0&&statVisible===0)){ existing?.remove(); return; }
  if(existing) return;
  const el=document.createElement('div');
  el.id='ms-empty';
  el.className='empty-note';
  el.textContent='No languages selected. Add one from the Language bar above to see your cards.';
  container.appendChild(el);
}

// ── CACHE ─────────────────────────────────────────────────────────────────────
// The cache age is NOT in the button label: the button sits in .sticky-top, so a
// relative time there would be pinned on screen all session and go stale ("5m ago"
// hours later). The bell's "Loaded from cache" entry carries the age; the tooltip
// carries the exact timestamp.
function updRefreshBtn(ts){
  const btn=document.getElementById('btn-refresh'); if(!btn) return;
  btn.disabled=false;
  btn.textContent='↺ Refresh';
  btn.title=ts?`Cached ${new Date(ts).toLocaleString()} — click to re-fetch`:'Fetch data from TCGdex';
}


// ── FETCH ─────────────────────────────────────────────────────────────────────
//
// Sources:
//   EN card list → router (data/ snapshot → live TCGdex)
//   JP card list → api/jp-source.js (PokéWallet catalogue → Bulbapedia); ids are
//                  api/jp-model.js's stable `JP_{set}_{number}`, the same in TMS
//   Images: TCGdex CDN for EN and the other TCGdex languages, then a hosted English scan
//   (card-image-model.js, rule 4); JP from the Limitless
//   CDN → hosted copy (img/) → placeholder.

async function fetchAndInjectJPCards(container){
  // 1. JP cards from api/jp-source.js: the PokéWallet catalogue (every set, every
  //    Pokémon), else Bulbapedia (snapshot → live). Rows carry the stable ids
  //    of api/jp-model.js. The hosted-image manifest loads alongside: it never rejects
  //    (a missing file is an empty index), and it must be in hand before the first JP
  //    tile picks its image.
  const [jp] = await Promise.all([getJpCards(state.pokemonList), loadImageIndex()]);

  // 2. Group by set. jpSets: Map<setKey, {set meta, cards:[{enName,cardName,jpnum,numKey,id,setKey}]}>
  const jpSets=new Map();
  for(const r of jp.rows){
    const meta=jp.sets.get(r.setKey); if(!meta) continue;
    if(!jpSets.has(r.setKey)) jpSets.set(r.setKey,{bulbaName:meta.name, code:meta.limitless, era:meta.era, date:meta.date, sym:meta.sym, cards:[]});
    jpSets.get(r.setKey).cards.push({enName:r.pokemonName, cardName:r.cardName, jpnum:r.number||'', numKey:r.numKey, id:r.id, setKey:r.setKey});
  }

  if(!jpSets.size) return;

  // 3. Sort sets by release date, respecting state.sortDesc. A set with no known date
  //    (the catalogue has many, mostly WotC-era) goes last either way, by name.
  const when=d=>d?new Date(d).getTime():NaN;
  const sortedSets=[...jpSets.values()].sort((a,b)=>{
    const x=when(a.date), y=when(b.date);
    if(Number.isNaN(x)||Number.isNaN(y)) return Number.isNaN(x)-Number.isNaN(y)||a.bulbaName.localeCompare(b.bulbaName);
    return state.sortDesc?y-x:x-y;
  });

  // 4. Inject each JP set block into the correct era
  const gm=gridMetrics(container);
  sortedSets.forEach(si=>{
    // Find era label in DOM
    const eraLabel=container.querySelector(`.era-label[data-series="${si.era}"]`);
    let insertBefore=null;
    if(eraLabel){
      // Find correct insertion point by comparing JP set date vs EN set dates in this era
      const jpDate=new Date(si.date).getTime();
      let sib=eraLabel.nextElementSibling;
      while(sib&&!sib.classList.contains('era-label')){
        if(sib.classList.contains('set-block')){
          const sibDate=parseInt(sib.dataset.releaseDate||'0',10);
          if(state.sortDesc ? sibDate < jpDate : sibDate > jpDate){ insertBefore=sib; break; }
        }
        sib=sib.nextElementSibling;
      }
      // If no insertion point found within era, insert before next era
      if(!insertBefore){
        let s2=eraLabel.nextElementSibling;
        while(s2&&!s2.classList.contains('era-label')) s2=s2.nextElementSibling;
        insertBefore=s2;
      }
    }

    const block=document.createElement('div'); block.className='set-block';
    const symUrl=escapeUrl(si.sym);
    const symEl=symUrl?`<img class="set-symbol" src="${symUrl}" alt="" onerror="this.style.display='none'">`:'' ;
    block.innerHTML=`<div class="set-head c-orange"><div class="set-head-left">${symEl}<div class="set-name-block"><span class="set-name-en">${escapeHtml(si.bulbaName)} <span style="font-size:9px;opacity:.7">(JP)</span></span></div></div><div class="set-head-right"><button class="set-chevron" type="button" aria-expanded="true" aria-label="Collapse this set" title="Collapse this set">▾</button><span class="set-count">0 entries</span><button class="set-select-btn">☑ Set</button></div></div><div class="cards-grid"></div>`;
    // NOT inserted yet — the block is filled while detached and attached at the
    // bottom of this loop body, so its cards never lay out one-by-one in the live
    // document (the same reason renderBySet builds each era into a fragment).
    block.querySelector('.set-select-btn').addEventListener('click',e=>{e.stopPropagation();selectSet(block);});
    state.setBlockNamesMap.set(block,{namesByBadge:{JP:si.bulbaName},enName:si.bulbaName});

    const grid=block.querySelector('.cards-grid');
    let count=0;

    // Group cards by Pokémon
    const byPokemon=new Map();
    si.cards.forEach(c=>{
      if(!byPokemon.has(c.enName)) byPokemon.set(c.enName,[]);
      byPokemon.get(c.enName).push(c);
    });

    const groups=[];   // per-group tile counts — see setGridHeightHint
    byPokemon.forEach((cards,enName)=>{
      const groupStart=count;
      const jpNat=state.nativeNames.JP?.[enName]||'';
      const divider=document.createElement('div'); divider.className='poke-divider';
      // Nodes, not markup — enName comes from Bulbapedia wikitext.
      divider.appendChild(document.createTextNode(enName));
      if(jpNat){
        const alt=document.createElement('span');
        alt.className='poke-divider-names-alt'; alt.textContent=`· ${jpNat}`;
        divider.appendChild(document.createTextNode(' '));
        divider.appendChild(alt);
      }
      grid.appendChild(divider);

      cards.forEach(({enName,cardName,jpnum,numKey,id,setKey})=>{
        // "005" from "005/071"; Japanese WotC and early-DP cards print no number at all.
        const localId=jpnum?jpnum.split('/')[0]:'—';
        const isDone=state.checked.has(id);
        // Limitless first; then our own hosted copy, which exists only where Limitless has
        // no scan (api/local-images.js) — including single cards inside a covered set.
        const limitless=jpnum?limitlessJpUrl(si.code,jpnum):null;
        const imgKey=jpImageKeyFor(setKey,numKey);
        const loList=[limitless,localImage(imgKey,'low')], hiList=[limitless,localImage(imgKey,'high')];
        const jpNatName=state.nativeNames.JP?.[enName]||null;

        state._meta.set(id,{
          name:{en:cardName||enName,native:jpNatName},
          setName:si.bulbaName, num:`#${localId}`,
          lang:'JP', langColor:'#4527a0',
          // Limitless serves one resolution for JP, so lo and hi are the same URL there.
          ...imgMeta(loList,hiList), symSrc:si.sym,
        });

        const el=document.createElement('div');
        el.className='card'+(isDone?' done':''); el.dataset.id=id; el.dataset.lang='JP';
        markCardToggle(el,isDone);

        // Placeholder-first, same as mkImgWrap: Limitless JP art 404s frequently, and
        // painting only after the error left an empty box on screen meanwhile.
        const wrap=document.createElement('div'); wrap.className='img-wrap';
        const ph=mkPlaceholderEl(si.sym,'JP','#4527a0',cardName||enName,jpNatName,si.bulbaName,localId);
        wrap.appendChild(ph);
        // Skip candidates already known missing — Limitless answers 403 for every scan it
        // does not have (SM7_105 vs SM7_6) — and fall through to the next.
        const srcs=viableSources(loList.filter(Boolean));
        if(srcs.length){
          ph.classList.add('ph-over');
          const img=document.createElement('img');
          img.className='card-img';
          img.loading='lazy'; img.decoding='async'; img.fetchPriority='low';
          img.alt=`${cardName||enName} JP #${localId}`;
          let i=0;
          img.onload=()=>{ ph.remove(); markGood(srcs[i]); const mm=state._meta.get(id); if(mm) mm.imgOk=srcs[i]; };
          img.onerror=()=>{ markBad(srcs[i]); if(++i<srcs.length){ img.src=srcs[i]; return; } img.remove(); ph.classList.remove('ph-over'); };
          img.src=srcs[0];
          wrap.appendChild(img);
        }

        const footer=mkCardFooter(localId,'JP',{langClass:'lang-JP'});
        el.appendChild(wrap); el.appendChild(footer);
        grid.appendChild(el); count++;
      });
      groups.push(count-groupStart);
    });
    state.totalCards+=count; updCount(block,count);
    setGridHeightHint(grid,count,byPokemon.size,gm,groups);
    // Fully built — attach it now, in the position computed above.
    if(insertBefore) container.insertBefore(block,insertBefore);
    else container.appendChild(block);
  });

  // Never `state.activeLangs.add('JP')` here: JP must be able to stay deselected across
  // renders. buildPills below offers it in the language picker instead.
  //
  // This fetch is kicked off without `await`, so "Collapse all" can land while it is
  // still in flight. Stamp the current state onto the blocks it just appended, or they
  // arrive expanded into an otherwise collapsed page. No-op when nothing is collapsed.
  applyCollapseState(container);
  // JP blocks are spliced into the middle of existing eras, so the sidebar's index
  // has to be rebuilt from the DOM — its order cannot be derived from data alone.
  setNavRebuild(container,state.setBlockNamesMap);
  buildPills();
}
async function buildAll(forceRefresh){
  const container=document.getElementById('dyn');
  container.innerHTML=''; state.totalCards=0;
  // _meta is repopulated by renderBySet below; clear it with setBlockNamesMap so
  // ids from a previous Pokémon selection don't accumulate (see rerenderMaster).
  state.setBlockNamesMap.clear(); state._meta.clear();
  setNavReset();
  resetCollapse();   // see rerenderMaster: the flag must not outlive the blocks it described
  installCardDelegation(container);

  // The ONLY two in-flow banners are this one and the failure banner in the catch below
  // (see mkBanner). Everything else buildAll reports — loaded from cache, N new cards,
  // partial results, the placeholder-language notes — is status, so it goes to the bell
  // rather than pushing the grid down.
  const loadBanner=mkBanner(container,'Loading…','banner-load');
  const btn=document.getElementById('btn-refresh');
  if(btn){btn.disabled=true;btn.textContent='Loading…';}

  loadImageIndex();   // alongside the cards; awaited before they render
  try{
    const cached=loadCache();
    // A cache saved before setMeta carried setSeries would put its sets back under the
    // guessed CDN segments (raw "cel", "2024sv" headings), so it is refetched instead.
    const fresh=forceRefresh||!cached||(Date.now()-cached.ts)>CACHE_TTL||!cached.setMeta?.setSeries;
    let cards, setNamesAll, setMeta, source;

    if(!fresh){
      cards=cached.cards; setNamesAll=cached.setNamesAll||{};
      setMeta=cached.setMeta||{dates:{},symbols:{}}; source=cached.source||'tcgdex';
      loadBanner.remove();
      // BELL, not a banner — see the note above buildAll's loadBanner.
      recordNotice(`Loaded from cache (${cacheAge(cached.ts)}). Click Refresh to check for new cards.`,'banner-blue');
    } else {
      loadBanner.querySelector('.banner-body').textContent='Fetching cards, set names and translations…';
      const cardRes=await router.getCards(state.pokemonList,{forceRefresh});
      cards=cardRes.cards; source=cardRes.source;
      // TCGdex set ids from the fetched cards (e.g. "sv05") → lets getSetMeta fetch
      // accurate release dates for exactly the sets in play.
      const setIds=[...new Set(cards.map(c=>(c&&typeof c.id==='string'&&c.id.includes('-'))?c.id.slice(0,c.id.lastIndexOf('-')):null).filter(Boolean))];
      const metaRes=await router.getSetMeta({forceRefresh,setIds});
      setNamesAll=metaRes.names;
      setMeta={dates:metaRes.dates||{},symbols:metaRes.symbols||{},
        setSeries:metaRes.setSeries||{},series:metaRes.series||{}};   // era headings

      if(forceRefresh&&cached){
        const nc=detectNew(cached.cards,cards);
        loadBanner.remove();
        if(nc.length){
          recordNotice(`🆕 <strong>${nc.length} new card(s) found</strong>: ${[...new Set(nc.map(c=>c.name))].join(', ')}`,'banner-new');
        } else {
          recordNotice('No new cards since last check.','banner-green');
        }
      } else { loadBanner.remove(); }

      if(cardRes.missing?.length){
        // The snapshot covered part of the list and TCGdex could not supply the rest.
        // Not cached: a 24h cache would hide those Pokémon long after TCGdex is back.
        // Non-blocking, so it goes to the bell.
        recordNotice(`Couldn't load ${escapeHtml(cardRes.missing.join(', '))} (TCGdex unavailable). Click Refresh to retry.`,'banner-amber',{once:'src-partial'});
      } else {
        saveCache({cards,setNamesAll,setMeta,source});
      }
    }

    // The hosted scans must be known before a tile picks its image. Never rejects.
    await loadImageIndex();
    // Clear any remaining loading banner before rendering
    loadBanner?.remove?.();
    renderBySet(cards,setNamesAll,container,setMeta);

    // JP: fetch all JP cards, filter by name, inject as own sets with images
    fetchAndInjectJPCards(container).catch(e=>console.warn('JP fetch failed:',e.message));

    updRefreshBtn(loadCache()?.ts);
    buildPills();

  }catch(err){
    console.error('[masterset] buildAll failed:',err);
    // Do NOT reuse loadBanner here. It has already been .remove()'d by the time most
    // failures happen — the cache path drops it at the top, and everything after
    // renderBySet runs with it detached — so writing the error into it would leave the
    // failure, and its Retry button, invisible.
    loadBanner?.remove();
    const errBanner=mkBanner(container,'','banner-error');
    const body=errBanner.querySelector('.banner-body');
    const msg=`Failed: ${err.message} `;
    body.textContent=msg;   // textContent: err.message is not ours to trust as HTML
    // mkBanner records nothing, so log the failure here or it is missing from the bell.
    recordNotice(msg,'banner-error');
    const retry=document.createElement('button');
    retry.id='retry-btn'; retry.className='banner-retry-btn'; retry.textContent='↺ Retry';
    retry.addEventListener('click',()=>doRefresh());
    body.appendChild(retry);
    if(btn){btn.disabled=false;btn.textContent='↺ Refresh';}
  }
}

/** Cards in `newCards` whose id was not in `oldCards` — the Refresh notice's "N new". */
function detectNew(oldCards,newCards){
  const old=new Set((oldCards||[]).map(c=>c.id));
  return newCards.filter(c=>!old.has(c.id));
}

function doRefresh(){buildAll(true);}
function clearCache(){
  if(!confirm('Clear all cached card data and reload?')) return;
  clearCardCache();          // removes all tcgData* keys
  clearImgFailures();        // forget which image URLs 404'd, so all are retried
  location.reload();
}

function showPlaceholderInPreview(content, m, en, nat){
  const ph = buildPlaceholderHTML(m.symSrc, m.lang, m.langColor, en, nat, m.setName, m.num.replace('#',''));
  content.innerHTML = `<div class="preview-placeholder">${ph}</div>`;
  return content.firstElementChild;
}

// Guards against a slow load painting into an overlay the user has already closed
// and reopened on a different card: each open takes a token, and a resolved image
// is only mounted while its token is still the current one.
let previewToken = 0;

// PLACEHOLDER-FIRST, matching the grid (see mkImgWrap): paint the stand-in
// synchronously, resolve the image underneath, swap on success — so the overlay never
// opens empty beside an already-painted meta line while the image loads or 404s.
async function openPreview(id,print){
  const m=state._meta.get(id); if(!m) return;
  return openPreviewMeta(m,{cardId:id,print});
}

/**
 * The preview modal, from a meta object rather than an id.
 *
 * Split out for single-set mode, which renders its own tiles and keeps no index in
 * state._meta — and must NOT write to it, because buildAll clears that map and refills
 * it with Master Set's cards, so an id present in both modes would race.
 *
 * `price` says which card to price ({cardId, ownSet, print}, see ui/prices.js).
 */
async function openPreviewMeta(m,price=null){
  if(!m) return;
  const overlay=document.getElementById('preview-overlay');
  const content=document.getElementById('preview-content');
  const meta=document.getElementById('preview-meta');
  if(!overlay||!content||!meta) return;

  const en=typeof m.name==='object'?m.name.en:m.name;
  const nat=typeof m.name==='object'?m.name.native:null;
  const token=++previewToken;

  const ph=showPlaceholderInPreview(content,m,en,nat);
  const sources=metaSources(m);
  // Spinner only while something is genuinely in flight. When every candidate is
  // absent or already known bad there is nothing to wait for, so the placeholder is
  // the final answer immediately rather than after a visible pause.
  if(sources.length) ph?.classList.add('ph-loading');

  meta.innerHTML=`
    <strong>${escapeHtml(en)}</strong>${nat?` · ${escapeHtml(nat)}`:''}
    <br>${escapeHtml(m.setName)} &middot; ${escapeHtml(m.num)} &middot;
    <span style="background:${escapeHtml(m.langColor)};color:white;padding:0 5px;border-radius:3px;font-size:10px">${escapeHtml(m.lang)}</span>
  `.trim();

  // Open BEFORE awaiting: the overlay must appear on click, not once the network says so.
  overlay.classList.add('open');
  showPreviewPrice(price);

  if(!sources.length) return;
  const hit=await loadFirstImage(sources);
  if(token!==previewToken) return;         // superseded by a later open
  ph?.classList.remove('ph-loading');
  if(!hit) return;                          // every candidate failed — placeholder stands
  m.imgOk=m.imgOk||hit.url;                 // remember for print and the next open
  const art=artLabel(hit.url,m.lang);
  if(art) meta.insertAdjacentHTML('beforeend',` &middot; ${escapeHtml(art)}`);
  hit.img.className='preview-img'; hit.img.alt=en;
  content.replaceChildren(hit.img);
}

function closePreview(e){
  if(e && e.target!==document.getElementById('preview-overlay') && !e.target.classList.contains('preview-close')) return;
  document.getElementById('preview-overlay')?.classList.remove('open');
}

document.addEventListener('keydown',e=>{ if(e.key==='Escape') document.getElementById('preview-overlay')?.classList.remove('open'); });

// ── PUBLIC API ────────────────────────────────────────────────────────────────
// main.js calls the renders directly and publishes the inline-onclick handlers on
// window (see main.js GLOBAL HANDLERS). The placeholder builders, langColor and
// markCardToggle are shared with print.js, tms.js and setmode.js.
export {
  buildAll, renderPokeChips, updateSortBtn, updateStats, rerenderMaster,
  clearCache, closePreview, doRefresh,
  resetAll, selectAll, toggleSort,
  langColor, buildPlaceholderHTML, mkPlaceholderEl, openPreviewMeta, markCardToggle, markArt,
};
