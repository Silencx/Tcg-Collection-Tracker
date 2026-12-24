// =============================================================================
// tools/lib/product-lines.mjs — TCGplayer's product lines that are no set of ours (Prize
// Pack, World Championship Decks, league cards …) and what a product in each one is, in
// TCGdex's words. tools/lib/stamped.mjs reads the products with it.
//
// Most of these products are reprints of a card we list, under that card's own number,
// with a stamp or another foil. TCGdex files such a reprint as a print of the card. A line
// or a note gets a word here only when TCGdex already uses that word on the same cards;
// the counts next to each rule are that evidence (TCGCSV build of 2026-12-21, TCGdex the
// day after). A line TCGdex has no word for says so in `why`, and nothing is made up for
// it: a word of ours would become a second print the day TCGdex files the first.
// Pure: no fs, no fetch.
// =============================================================================

// A year or a season, which TCGdex's words leave out ("(2004-2005)", "(2023)").
const YEAR = /^\d{4}(?:-\d{4})?$/;
// Sets of the eras a league note is known for.
const BW_TO_SM = /^(?:bw[1-7]|dv1|xy\d+|dc1|g1|sm[\d.]+)$/;

/**
 * Fields of a line:
 *   stamp, size  what every product of the line has
 *   notes        [pattern, { stamp?, foil?, skip? }, sets?]: a product note's words, for
 *                cards of the sets matching `sets`; `skip` for a note that says nothing
 *   closed       only `notes` count: any other note leaves the product out
 *   player       the last (…) is a World Championship player, a stamp of their name
 *   deck         products are theme deck cards: with no note but the set's name, the card
 *                without its holo foil
 *   own          products are cards of their own; the ones we list need nothing
 *   why          what is left, and why
 */
const LINES = [
  // 125 of its cards carry the stamp at TCGdex, plain and Cosmos as two prints.
  [
    /^Prize Pack Series Cards$/,
    {
      stamp: ['player-rewards-program'],
      closed: true,
      notes: [
        [/^(?:prize pack )?series \d+$/i, { skip: true }],
        [/^(?:left|right) stamp$/i, { skip: true }],
      ],
      why: 'basic Energy, whose number alone names no set',
    },
  ],
  // 22 of 23.
  [/^Countdown Calendar Promos$/, { stamp: ['countdown-calendar'], closed: true, why: 'a number TCGdex writes another way' }],
  // Every one: `platinum` for 2009's, the set's logo for 2008's.
  [
    /^Burger King Promos$/,
    {
      closed: true,
      notes: [
        [/^platinum$/i, { stamp: 'platinum' }],
        [/^diamond (?:&|and) pearl$/i, { stamp: 'set-logo' }],
      ],
      why: 'numbers TCGplayer writes wrong',
    },
  ],
  // 5 cards of the 2023 and 2024 bundles.
  [
    /^Trick or Trade BOOster Bundle/,
    { stamp: ['trick-or-trade'], closed: true, notes: [[/^\d{4} copyright date$/i, { skip: true }]], why: '' },
  ],
  // 20 of 21 up to 2013, and every one TCGdex has reached since.
  [
    /^Professor Program Promos$/,
    {
      stamp: ['professor-program'],
      closed: true,
      notes: [[YEAR, { skip: true }]],
      why: 'basic Energy, whose number alone names no set, and placings TCGdex has no print of',
    },
  ],
  // Every deck of 2004-2011 but one; a few cards each of 2012, 2023 and 2024.
  [/^World Championship Decks$/, { player: true, closed: true, why: 'players TCGdex has no word for yet (most decks of 2013-2024)' }],
  // 15 of 24; the three of Base Set it stamps `pikachu`, the same 25th anniversary logo.
  [/^First Partner Pack$/, { stamp: ['25th-celebration'], size: 'jumbo', closed: true, why: '' }],
  [
    /^Southeast Asia Exclusives$/,
    {
      notes: [
        [/^gym$/i, { stamp: 'gym-challenge' }], // 4 cards
        [/^great ball league$/i, { stamp: 'great-ball-league' }],
        [/^ultra ball league$/i, { stamp: 'ultra-ball-league' }], // 2
        [/^master ball league$/i, { stamp: 'master-ball-league' }],
      ],
      why: 'a card of its own',
    },
  ],
  [
    /^League & Championship Cards$/,
    {
      strict: true,
      notes: [
        // 11 of 11 placings; `poke-ball-league` alone on 5 cards. Black & White's last sets
        // and Sword & Shield have the Play! Pokémon stamp instead, so they are left out.
        [/^pokemon league$/i, { stamp: 'poke-ball-league' }, BW_TO_SM],
        [/^league challenge$/i, { stamp: 'poke-ball-league', placed: true }, BW_TO_SM],
        [/^play! pokemon(?: promo)?$/i, { stamp: 'player-rewards-program' }], // 9 of 16
        [/^league promo$/i, { foil: 'league' }, /^(?:dp[3-7]|pl[1-4]|hgss[1-3])$/], // 46 of 52
        [/^championship series$/i, { stamp: 'regional-championships' }, /^bw3$/], // 4 of 4
      ],
      why: 'league cups, challenges with no placing and the North America Championships, which TCGdex has no word for',
    },
  ],
  [
    /^Miscellaneous Cards & Products$/,
    {
      strict: true,
      notes: [
        [/^holiday calendar$/i, { stamp: 'snowflake' }], // 29 of 31
        [/^(?:gamestop|game stop)(?: exclusive| promo)?$/i, { stamp: 'gamestop' }], // 13 of 17
        [/^eb ?games(?: exclusive| promo)?(?: apac)?$/i, { stamp: 'eb-games' }], // 17 of 20
        [/^build-a-bear workshop exclusive$/i, { stamp: 'build-a-bear' }], // 3 of 13
      ],
      why: 'shop promos with no stamp of their own (Library, Costco, General Mills), metal cards and cards with no note',
    },
  ],
  [/^Deck Exclusives$/, { deck: true, why: 'holos of a theme deck, whose pattern TCGplayer does not name' }],
  [/^Blister Exclusives$/, { why: 'foils TCGdex has no word for' }],
  [/^Alternate Art Promos$/, { own: true, why: 'cards TCGdex lacks, for the Missing card form' }],
  [/^Kids WB Promos$/, { own: true, why: '' }],
  // No word at TCGdex for any of these cards.
  [/^Battle Academy/, { why: 'deck cards with their place in the deck printed on them: TCGdex has no word for it' }],
  [/^SM Trainer Kit: Alolan Sandslash/, { why: 'deck cards numbered for the kit: TCGdex has no such kit nor a word for it' }],
  [/^EX Battle Stadium$/, { why: 'deck cards, some of them TCGdex files as "no e-Reader strip"; the numbers name no set' }],
  [/^Trading Card Game Classic$/, { why: 'cards of their own, in three decks TCGdex has no set for' }],
  [/^McDonald's Promos 2026$/, { why: 'a set of its own that TCGdex does not have yet' }],
  [/^Pikachu World Collection Promos$/, { why: 'one card in nine languages: TCGdex has no set for it' }],
  [/^e-Reader Sample Cards$/, { why: 'a card of its own' }],
];

/** The line a TCGplayer group is, or null for a group that is a set or a promo set. */
export function productLine(groupName) {
  return LINES.find(([re]) => re.test(String(groupName || '')))?.[1] ?? null;
}

// How TCGdex spells the players TCGplayer writes another way.
const PLAYERS = { 'ross-cawthon': 'ross-cawthorn', 'sakuya-o': 'sakuya-ota', 'jeremy-moran': 'jeremy-maron' };

/** "Jeremy Scharff-Kim" → 'jeremy-scharff-kim', in TCGdex's spelling. */
export function playerStamp(name) {
  const slug = String(name || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return PLAYERS[slug] || slug || null;
}

/** Every stamp word TCGdex uses, from its English cards (print-sources.mjs). */
export function stampWords(cards) {
  return new Set((cards || []).flatMap(c => (c?.variants_detailed || []).flatMap(v => v?.stamp || [])));
}
