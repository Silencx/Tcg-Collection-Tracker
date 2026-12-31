// =============================================================================
// api/jp-versions-model.js — reads data/jp-versions.json, the versions of Japanese cards
// (tools/build-jp-versions.mjs). Pure.
//
//   kinds  the lists of versions that occur, each in TCGdex's words: [[{type, foil?, …}, …], …]
//   sets   set key → {index in kinds: "1 2 4", the cards' number keys}
//
// Only cards with two or more versions are in it. A card that is not has no known versions,
// which is not the same as one version: the list leaves out everything two sources don't agree on.
// =============================================================================

import { jpCardId } from './jp-model.js';
import { normalizeVariants } from './variants.js';

/** A list of versions → a card's `variants` (variants.js); null when it holds nothing usable. */
function variantsOf(prints) {
  if (!Array.isArray(prints)) return null;
  const has = type => prints.some(p => p?.type === type),
    stamped = prints.some(p => p?.stamp?.includes?.('1st-edition'));
  const flags = { normal: has('normal'), holo: has('holo'), reverse: has('reverse'), firstEdition: stamped };
  return flags.normal || flags.holo || flags.reverse ? normalizeVariants({ variants: flags, variants_detailed: prints }) : null;
}

/**
 * @param {object|null} json
 * @returns {Map<string, object>} card id → its `variants`; empty when it is not a built file
 */
export function readJpVersions(json) {
  const out = new Map(),
    kinds = (Array.isArray(json?.kinds) ? json.kinds : []).map(variantsOf);
  for (const [set, byKind] of Object.entries(json?.sets || {}))
    for (const [kind, cards] of Object.entries(byKind || {}))
      if (kinds[kind]) for (const num of String(cards).split(' ')) out.set(jpCardId(set, num), kinds[kind]);
  return out;
}
