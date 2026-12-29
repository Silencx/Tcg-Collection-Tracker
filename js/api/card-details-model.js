// =============================================================================
// card-details-model.js — what the large card says about a card beside its versions.
// Pure: no DOM, no fetch.
// =============================================================================

const isDate = /^\d{4}[-/]\d\d[-/]\d\d$/;

/** The set a card is in by its id, in the lists that carry TCGdex's own ids: 'EN_sv08.5-004' → 'sv08.5'. */
export function setIdOf(cardId) {
  const id = String(cardId || '');
  if (id.startsWith('JP_')) return null; // Limitless' name of the set, not an id
  return /^[A-Z]{2}_(.+)-[^-]+$/.exec(id)?.[1] ?? null;
}

/** What it is: a Pokémon's type, or which kind of Trainer or Energy card. */
function kindOf(d) {
  if (d.types?.length) return ['Type', d.types.join(' / ')];
  if (d.category !== 'Trainer' && d.category !== 'Energy') return null;
  return ['Type', [d.category, d.trainerType || d.energyType].filter(Boolean).join(' · ')];
}

/**
 * The lines to show, in order. What is not known has no line.
 * @param {object|null} detail TCGdex's card, or null while it is loading and when there is none
 * @param {{num:string, dex:number|null, released:string, showDate:(iso:string)=>string}} known
 *   what the app knows without asking: the number as printed ('#004'), and the set's day
 * @returns {Array<[label:string, value:string]>}
 */
export function detailRows(detail, { num, dex = null, released = '', showDate = d => d }) {
  const d = detail || {},
    number = String(num || '').replace('#', ''),
    official = d.set?.cardCount?.official;
  // A promo is numbered in a series without an end, and SWSH123 or TG05 is no "of 185".
  const counted = official > 0 && /^\d+$/.test(number);
  const day = String(released || '').replaceAll('/', '-');
  const rows = [
    number && number !== '—' && ['Card number', counted ? `${number} of ${official}` : number],
    (d.dexId?.length || dex) && ['Pokédex number', d.dexId?.length ? d.dexId.join(' / ') : String(dex)],
    d.rarity && d.rarity !== 'None' && ['Rarity', d.rarity],
    kindOf(d),
    d.hp && ['HP', String(d.hp)],
    d.regulationMark && ['Regulation mark', d.regulationMark],
    isDate.test(day) && ['Released', showDate(day)],
    d.illustrator && ['Illustrator', d.illustrator],
  ];
  return rows.filter(Boolean);
}
