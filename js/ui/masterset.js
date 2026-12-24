// =============================================================================
// ui/masterset.js — Master-Set mode: render + interactions.
//
// Owns: the per-era / per-set card grid (renderBySet), the language filter summary,
// the Pokémon chips, the JP card injection (rows from api/jp-source.js, DOM built here),
// the data orchestrator (buildAll) and refresh/clear/reset/sort. A tile is built in
// tile.js and the preview is preview.js, both shared with the other modes. Card data
// comes through api/router.js.
// =============================================================================

import {
  state, saveChk, saveMsPrints, savePoke, saveFilter, saveSort,
  loadCache, saveCache, clearCardCache,
} from '../state.js';
import { LANGUAGES, BADGE_ORDER, CACHE_TTL } from '../config.js';
import { limitlessJpUrl, tcgdexSymbolUrl } from '../api/images.js';
import { tcgdexCardBase, standInBase, hostedEnKey } from '../api/card-image-model.js';
import { router } from '../api/router.js';
import { loadImageIndex, localImage } from '../api/local-images.js';
import { getJpCards } from '../api/jp-source.js';
import { jpImageKeyFor } from '../api/jp-model.js';
import {
  printsOf, tracksPrints, printId, applyPrint, applyCard, writeTicks, printTotals, slotCount,
} from './prints-model.js';
import { mkTile, mkArt, syncTile, tickTiles, tilesOfCard, onTiles, JP_LANG } from './tile.js';
import { openPreview } from './preview.js';
import { clearImgFailures, imgMeta } from '../api/img-cache.js';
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
  const shown=new Set([...state.checked].filter(id=>state.activeLangs.has(state._meta.get(id)?.lang)));
  const n=state.printView!=='off'?slotCount(shown,state.msPrints):shown.size;
  const b=document.getElementById('btn-print-sel'); if(b) b.textContent=`Print selected (${n})`;
  // What selectAll would do: in the tiles view it ticks prints, otherwise cards.
  labelSelectAll('btn-select-all',state.printView==='tiles'
    ?statPrints>0&&statPrintsDone===statPrints
    :statVisible>0&&statChecked===statVisible);
}

// Whole-document mutations (reset, select-all) go back through applyFilter rather
// than trying to patch every block's tally by hand: it is a single pass, it is the
// one place that owns these numbers, and it also refreshes the sidebar rows. Both
// are rare, deliberate actions — the per-card and per-set paths below stay deltas.
function resetAll(){
  if(!confirm('Clear every Master set tick?')) return;
  state.checked.clear(); saveChk();
  state.msPrints.clear(); saveMsPrints();
  syncMasterTicks();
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
  if(cached) paintMaster(cached);
}

// Every load and every paint takes a number. An answer that arrives when a newer one has
// started is dropped: it would add its cards to a page that has moved on.
let loadRun=0, paintRun=0;

/** Empty the grid and everything that indexes it. The blocks' ids and flags go with them. */
function clearGrid(){
  const container=document.getElementById('dyn');
  paintRun++;
  container.innerHTML='';
  state.setBlockNamesMap.clear(); state._meta.clear(); state.totalCards=0;
  setNavReset();
  resetCollapse();
  installCardDelegation(container);
  return container;
}

/** Draw a card list from scratch; the Japanese sets follow when they are in. */
function paintMaster({cards,setNamesAll,setMeta}){
  const container=clearGrid(), run=paintRun;
  renderBySet(cards,setNamesAll||{},container,setMeta||{dates:{},symbols:{}});
  fetchAndInjectJPCards(container,()=>run===paintRun).catch(e=>console.warn('JP fetch failed:',e.message));
  buildPills();
}

// Card interaction is DELEGATED: click, dblclick and change on #dyn for the whole grid,
// rather than three per card. The demo set alone renders 776 cards (~2,300
// listeners); a popular Pokémon renders tens of thousands. Cards are identified
// by their data-id, which renderBySet already sets, so nothing has to be
// re-bound when the grid re-renders.

/**
 * Change one card's ticks through `mutate`, then bring its tiles, the header totals and
 * the set's sidebar tally in line by delta. Every single-card tick goes through here.
 */
function changeCard(el,cardId,mutate){
  const tiles=tilesOfCard(el);
  const prints=()=>tiles.reduce((n,t)=>n+tilePrints(t)[1],0);
  const wasCard=state.checked.has(cardId), before=prints();
  mutate();
  tiles.forEach(t=>syncTile(t,book));
  // Only count it if the card is currently visible, so the running total keeps
  // matching the "N / M" denominator, which excludes lang-hidden cards.
  if(!el.classList.contains('lang-hidden')){
    const delta=(state.checked.has(cardId)?1:0)-(wasCard?1:0);
    statPrintsDone+=prints()-before;
    bumpStats(delta);
    if(delta) bumpBlock(el.closest('.set-block'),delta);
  }
  saveChk(); saveMsPrints();
}

/** This mode's ticks, for tile.js. A card's prints ride on its _meta entry. */
const book={
  get cards(){ return state.checked; },
  get prints(){ return state.msPrints; },
  keysOf:cardId=>state._meta.get(cardId)?.printKeys||[],
  on:'done',
};

/** [total, done] prints for one tile — see printTotals. */
function tilePrints(el){
  if(el.dataset.print) return [1,state.msPrints.has(el.dataset.id)?1:0];
  const id=el.dataset.id;
  return state.printView==='chips'?printTotals(state.checked,state.msPrints,id,book.keysOf(id)):[1,state.checked.has(id)?1:0];
}

/**
 * Delegated on #dyn once, for every render and for the Japanese sets that come in later:
 * a popular Pokémon has tens of thousands of tiles.
 */
function installCardDelegation(container){
  if(container.dataset.delegated) return;
  container.dataset.delegated='1';
  container.addEventListener('click',e=>{
    const head=e.target.closest?.('.set-head');
    if(!head) return;
    const block=head.closest('.set-block');
    if(e.target.closest('.set-select-btn')) selectSet(block);
    else toggleBlockCollapsed(block);
  });
  onTiles(container,'.card[data-id]',{
    book,
    toggle(tile,cardId,key){
      changeCard(tile,cardId,()=>key
        ?applyPrint(state.checked,state.msPrints,cardId,key,!state.msPrints.has(printId(cardId,key)),book.keysOf(cardId))
        :applyCard(state.checked,state.msPrints,cardId,!state.checked.has(cardId)));
    },
    restore:(tile,cardId,ticks)=>changeCard(tile,cardId,()=>writeTicks(state.checked,state.msPrints,cardId,ticks)),
    preview:(cardId,print)=>openPreview(state._meta.get(cardId),{cardId,print}),
  });
}

// ── SELECT ALL / SET ──────────────────────────────────────────────────────────
/** Tick the tiles on screen among `tiles`, or untick them when all are ticked. */
function toggleVisible(tiles){
  const visible=[...tiles].filter(t=>!t.classList.contains('lang-hidden'));
  const on=visible.some(t=>!t.classList.contains('done'));
  if(!on&&!confirmUntick(visible.length)) return;
  tickTiles(visible,on,book);
  tiles.forEach(t=>syncTile(t,book));   // in the tiles view one print changes its siblings' hint
  saveChk(); saveMsPrints(); applyFilter();
}
function selectSet(block){ toggleVisible(block.querySelectorAll('.card[data-id]')); }
// #dyn: Single set's tiles are .card too, and stay in the page (tests/pill-scope.test.mjs).
function selectAll(){ toggleVisible(document.querySelectorAll('#dyn .card[data-id]')); }

/** Repaint every tick after another tab changed them. */
export function syncMasterTicks(){
  document.querySelectorAll('#dyn .card[data-id]').forEach(t=>syncTile(t,book));
  applyFilter();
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
    rm.className='poke-chip-remove'; rm.title=`Remove ${name}`; rm.setAttribute('aria-label',rm.title); rm.textContent='×';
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

  const wrap=document.createElement('div'); wrap.className='img-wrap';
  // A div, not an <img>: .card-img is width:100% + aspect-ratio, so it resolves its own
  // height with no source, and this costs no network request.
  const img=document.createElement('div'); img.className='card-img';
  wrap.appendChild(img);
  const card=mkTile({cardId:'probe',name:'',localId:'1',badge:'EN',color:'#000',art:wrap});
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
function mkSetBlock(nameText,symSrc,headClass){
  const block=document.createElement('div'); block.className='set-block';
  // .set-chevron is a real <button> rather than role=button on the head itself: the
  // head already contains .set-select-btn, and nesting one interactive element inside
  // another is invalid ARIA. A native button also gets Enter and Space for free, and
  // its click bubbles to the head's delegated handler, so there is no keydown code.
  block.innerHTML=`<div class="set-head ${headClass}"><div class="set-head-left"><div class="set-name-block"><span class="set-name-en"></span></div></div><div class="set-head-right"><button class="set-chevron" type="button" aria-expanded="true" aria-label="Collapse this set" title="Collapse this set">▾</button><span class="set-count"></span><button class="set-select-btn">☑ Set</button></div></div><div class="cards-grid"></div>`;
  block.querySelector('.set-name-en').textContent=nameText;
  if(symSrc){
    const sym=document.createElement('img');
    sym.className='set-symbol'; sym.alt=''; sym.src=symSrc;
    sym.addEventListener('error',()=>{ sym.style.display='none'; });
    block.querySelector('.set-head-left').prepend(sym);
  }
  return block;
}
function updCount(block,n){ const e=block.querySelector('.set-count'); if(e) e.textContent=`${n} ${n===1?'card':'cards'}`; }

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

/** The Pokémon's name over its cards in a set, with its names in other languages. */
function mkDivider(name,altNames){
  const divider=document.createElement('div');
  divider.className='poke-divider'; divider.textContent=name;
  if(altNames){
    const alt=document.createElement('span');
    alt.className='poke-divider-names-alt'; alt.textContent=` · ${altNames}`;
    divider.appendChild(alt);
  }
  return divider;
}

/**
 * Fill a set's grid, one group per Pokémon.
 * @param {(card)=>string} nameOf the group a card belongs to
 * @param {(card)=>string} altNames that Pokémon's names in other languages
 * @param {(grid,card)=>number} addCard adds the card's tiles and says how many
 */
function fillSet(block,cards,gm,{nameOf,altNames,addCard}){
  const byName=new Map();
  for(const c of cards){
    const name=nameOf(c);
    if(!byName.has(name)) byName.set(name,[]);
    byName.get(name).push(c);
  }
  const grid=block.querySelector('.cards-grid');
  const groups=[];   // tiles per group: each starts on a row of its own (setGridHeightHint)
  byName.forEach((group,name)=>{
    grid.appendChild(mkDivider(name,altNames(group[0])));
    groups.push(group.reduce((n,c)=>n+addCard(grid,c),0));
  });
  const count=groups.reduce((a,b)=>a+b,0);
  state.totalCards+=count;
  updCount(block,count);
  setGridHeightHint(grid,count,byName.size,gm,groups);
}

/**
 * Add one card's tile, or in the tiles view one tile for each of its prints.
 * @param {object} c {cardId, name, native, setName, localId, badge, color, symSrc}
 * @param {{lo:(string|null)[], hi:(string|null)[]}} art image sources, best first
 * @param {{variants?:object, list?:object[]}} [prints] the card's prints, when they are known
 * @returns {number} tiles added
 */
function addTiles(grid,c,art,{variants=null,list=[]}={}){
  const tracks=tracksPrints(list);
  state._meta.set(c.cardId,{
    name:{en:c.name,native:c.native}, setName:c.setName, num:`#${c.localId}`,
    lang:c.badge, langColor:c.color, symSrc:c.symSrc, ...imgMeta(art.lo,art.hi),
    ...(tracks?{printList:list,printKeys:list.map(p=>p.key)}:{}),
  });
  const add=extra=>{
    // Preview and print read imgOk: the URL a tile has already seen working.
    const pic=mkArt(c,art.lo,src=>{ const m=state._meta.get(c.cardId); if(m) m.imgOk=src; });
    const tile=mkTile({...c,art:pic,variants,...extra});
    syncTile(tile,book);
    grid.appendChild(tile);
    return tile;
  };
  if(!tracks||state.printView==='off'){ add(); return 1; }
  if(state.printView==='chips'){ add({chips:list}); return 1; }
  const tiles=list.map(print=>add({print}));
  tiles[0].dataset.pc='1';   // stands for the card in the card totals (applyFilter)
  return tiles.length;
}

/** The tiles of one English-numbered card: one per language that shares its number. */
function addMirrorTiles(grid,card,si){
  // Names in other languages go by species, not by the printed name ("Seedot & Nuzleaf-GX").
  const species=card.species||card.name;
  const prints={variants:card.variants,list:printsOf(card.variants)};
  const tileOf=lang=>({
    cardId:mirrorTileId(lang,card.id), name:card.name, native:state.nativeNames[lang.badge]?.[species]||null,
    setName:si.enName, localId:card.localId, badge:lang.badge, color:lang.color, symSrc:si.symSrc,
  });
  let n=0;
  for(const lang of TILE_LANGS.art) n+=addTiles(grid,tileOf(lang),mirrorArt(lang,card),prints);
  // KR and SC: no scans to ask for, and no print data (mirror-model.js)
  for(const lang of TILE_LANGS.placeholder) n+=addTiles(grid,tileOf(lang),{lo:[],hi:[]});
  return n;
}

/** A card's scans in one language: TCGdex's own, the stand-in language's, then our copy. */
function mirrorArt(lang,card){
  const own=tcgdexCardBase(lang.code,card.series,card.setId,card.localId);
  const standIn=state.standInArt?standInBase(lang.code,card.series,card.setId,card.localId,{enId:true}):null;
  const enKey=hostedEnKey(lang.code,card.setId,card.localId,state.standInArt);
  const at=size=>[`${own}/${size}.webp`,standIn&&`${standIn}/${size}.webp`,enKey&&localImage(enKey,size)];
  return {lo:at('low'),hi:at('high')};
}

/** One set of English-numbered cards, not yet in the page. */
function mkMirrorSet(si,date,gm){
  const block=mkSetBlock(si.combined,si.symSrc,'c-green');
  block.dataset.releaseDate=date;   // where the Japanese sets go in between
  state.setBlockNamesMap.set(block,{namesByBadge:si.namesByBadge,enName:si.enName});
  fillSet(block,si.cards,gm,{
    nameOf:c=>c.name,
    altNames:c=>[...new Set(['JP','TW','KR'].map(b=>state.nativeNames[b]?.[c.species||c.name]).filter(Boolean))].join(' · '),
    addCard:(grid,c)=>addMirrorTiles(grid,c,si),
  });
  return block;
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
    const key=eraKey(si.setId,si.series,setMeta.setSeries,names);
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
      try{ frag.appendChild(mkMirrorSet(si,relDate(si),gm)); }
      catch(setErr){ console.error('Error rendering set',si.setId,':',setErr); }
    });
    // One flush per era, not one append per card. mkSetBlock no longer attaches
    // the block itself, so the visible blocks are laid out once instead of being
    // re-laid-out as their 33–3000 cards streamed into the live document.
    container.appendChild(frag);
  });
  setNavRebuild(container,state.setBlockNamesMap);
  // No renderStats() here: buildAll/toggleSort both reach applyFilter via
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
      // separate applyFilter()/renderStats() call here.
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
// buildPills(), which ends in it) may also call renderStats(): that was five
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
    if(!allHidden){ eraHasVisibleSet=true; updCount(node,plan.visible); }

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

function addJpTile(grid,{enName,cardName,jpnum,numKey,id,setKey},si){
  // Limitless first; then our own copy, which exists only where Limitless has no scan
  // (api/local-images.js). Limitless has one size, so both lists start with it.
  const limitless=jpnum?limitlessJpUrl(si.code,jpnum):null;
  const imgKey=jpImageKeyFor(setKey,numKey);
  return addTiles(grid,{
    cardId:id, name:cardName||enName, native:state.nativeNames.JP?.[enName]||null, setName:si.bulbaName,
    localId:jpnum?jpnum.split('/')[0]:'—',   // WotC and early DP cards print no number at all
    badge:JP_LANG.badge, color:JP_LANG.color, symSrc:si.sym,
  },{lo:[limitless,localImage(imgKey,'low')],hi:[limitless,localImage(imgKey,'high')]});
}

/** The element a Japanese set goes in front of: by date within its era; null = at the end. */
function placeInEra(container,si){
  const date=new Date(si.date).getTime();
  let at=container.querySelector(`.era-label[data-series="${si.era}"]`)?.nextElementSibling||null;
  while(at&&!at.classList.contains('era-label')){
    const other=parseInt(at.dataset.releaseDate||'0',10);
    if(at.classList.contains('set-block')&&(state.sortDesc?other<date:other>date)) return at;
    at=at.nextElementSibling;
  }
  return at;
}

/** The Japanese cards by set, in the page's sort order: [{bulbaName, code, era, date, sym, cards}]. */
function jpSetsInOrder(jp){
  const bySet=new Map();
  for(const r of jp.rows){
    const meta=jp.sets.get(r.setKey); if(!meta) continue;
    if(!bySet.has(r.setKey)) bySet.set(r.setKey,{bulbaName:meta.name, code:meta.limitless, era:meta.era, date:meta.date, sym:meta.sym, cards:[]});
    bySet.get(r.setKey).cards.push({enName:r.pokemonName, cardName:r.cardName, jpnum:r.number||'', numKey:r.numKey, id:r.id, setKey:r.setKey});
  }
  // A set with no known date (many of the oldest) goes last either way, by name.
  const when=d=>d?new Date(d).getTime():NaN;
  return [...bySet.values()].sort((a,b)=>{
    const x=when(a.date), y=when(b.date);
    if(Number.isNaN(x)||Number.isNaN(y)) return Number.isNaN(x)-Number.isNaN(y)||a.bulbaName.localeCompare(b.bulbaName);
    return state.sortDesc?y-x:x-y;
  });
}

async function fetchAndInjectJPCards(container,isCurrent){
  // JP cards from api/jp-source.js: the PokéWallet catalogue (every set, every
  //    Pokémon), else Bulbapedia (snapshot → live). Rows carry the stable ids
  //    of api/jp-model.js. The hosted-image manifest loads alongside: it never rejects
  //    (a missing file is an empty index), and it must be in hand before the first JP
  //    tile picks its image.
  const [jp] = await Promise.all([getJpCards(state.pokemonList), loadImageIndex()]);
  if(!isCurrent()) return;

  const sets=jpSetsInOrder(jp);
  if(!sets.length) return;

  // Filled first and attached last, so the page is laid out once.
  const gm=gridMetrics(container);
  for(const si of sets){
    const block=mkSetBlock(si.bulbaName,escapeUrl(si.sym),'c-orange');
    state.setBlockNamesMap.set(block,{namesByBadge:{JP:si.bulbaName},enName:si.bulbaName});
    fillSet(block,si.cards,gm,{
      nameOf:c=>c.enName,
      altNames:c=>state.nativeNames.JP?.[c.enName]||'',
      addCard:(grid,c)=>addJpTile(grid,c,si),
    });
    container.insertBefore(block,placeInEra(container,si));
  }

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
/** The tracked Pokémon's cards and their sets, or null when a newer load has started. */
async function fetchMasterData(forceRefresh,isCurrent){
  const res=await router.getCards(state.pokemonList,{forceRefresh});
  if(!isCurrent()) return null;
  // The set ids of the fetched cards ("sv05"), so getSetMeta can look up exactly their dates.
  const setIds=[...new Set(res.cards.map(c=>(c&&typeof c.id==='string'&&c.id.includes('-'))?c.id.slice(0,c.id.lastIndexOf('-')):null).filter(Boolean))];
  const meta=await router.getSetMeta({forceRefresh,setIds});
  if(!isCurrent()) return null;
  return {
    cards:res.cards, source:res.source, missing:res.missing||[], setNamesAll:meta.names,
    setMeta:{dates:meta.dates||{},symbols:meta.symbols||{},setSeries:meta.setSeries||{},series:meta.series||{}},
  };
}

/** Tell the bell what a fetch brought. @param {object|null} before the list it replaces, after a Refresh */
function noteFetched({cards,missing},before){
  if(before){
    const added=detectNew(before.cards,cards), names=[...new Set(added.map(c=>c.name))];
    if(added.length) recordNotice(`🆕 <strong>${added.length} new card(s) found</strong>: ${names.map(escapeHtml).join(', ')}`,'banner-new');
    else recordNotice('No new cards since last check.','banner-green');
  }
  if(missing.length) recordNotice(`Couldn't load ${escapeHtml(missing.join(', '))} (TCGdex unavailable). Click Refresh to retry.`,'banner-amber',{once:'src-partial'});
}

function showLoadError(container,err){
  const msg=`Failed: ${err.message} `;
  const body=mkBanner(container,'','banner-error').querySelector('.banner-body');
  body.textContent=msg;   // text: the message is not ours to trust as HTML
  recordNotice(msg,'banner-error');   // mkBanner itself records nothing
  const retry=document.createElement('button');
  retry.id='retry-btn'; retry.className='banner-retry-btn'; retry.textContent='↺ Retry';
  retry.addEventListener('click',()=>doRefresh());
  body.appendChild(retry);
}

async function buildAll(forceRefresh){
  const run=++loadRun, isCurrent=()=>run===loadRun;
  const container=clearGrid();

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
    let data=cached;
    if(!fresh){
      loadBanner.remove();
      // BELL, not a banner — see the note above buildAll's loadBanner.
      recordNotice(`Loaded from cache (${cacheAge(cached.ts)}). Click Refresh to check for new cards.`,'banner-blue');
    } else {
      loadBanner.querySelector('.banner-body').textContent='Fetching cards, set names and translations…';
      data=await fetchMasterData(forceRefresh,isCurrent);
      if(!data) return;
      loadBanner.remove();
      noteFetched(data,forceRefresh&&cached);
      // A list with Pokémon missing is not cached: a day's cache would hide them long
      // after TCGdex is back.
      if(!data.missing.length) saveCache({cards:data.cards,setNamesAll:data.setNamesAll,setMeta:data.setMeta,source:data.source});
    }

    // The hosted scans must be known before a tile picks its image. Never rejects.
    await loadImageIndex();
    if(!isCurrent()) return;
    paintMaster(data);
    updRefreshBtn(loadCache()?.ts);

  }catch(err){
    if(!isCurrent()) return;
    console.error('[masterset] buildAll failed:',err);
    // Do NOT reuse loadBanner here. It has already been .remove()'d by the time most
    // failures happen — the cache path drops it at the top, and everything after
    // renderBySet runs with it detached — so writing the error into it would leave the
    // failure, and its Retry button, invisible.
    loadBanner?.remove();
    showLoadError(container,err);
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

// ── PUBLIC API ────────────────────────────────────────────────────────────────
// main.js calls the renders directly and publishes the inline-onclick handlers on
// window (see main.js GLOBAL HANDLERS).
export {
  buildAll, renderPokeChips, updateSortBtn, renderStats, rerenderMaster,
  clearCache, doRefresh,
  resetAll, selectAll, toggleSort,
};
