# Data source plan

A work brief that follows `docs/card-coverage-plan.md`: fill the gaps the gap audit found,
in the order it ranks them, with as few new sources as possible. Every phase is finished,
rejected or waiting for the owner.

## How to work through this file

- The house rules, the 🔑 OWNER and VERIFY markers and the one-branch-and-PR-per-phase rule
  are those of `docs/card-coverage-plan.md`. Read its "House rules" first.
- `npm run gap-report` ranks what is still missing. That ranking says what is worth doing
  next.

## Finished phases

How each was built, with its measurements, is in this file's git history before 2026-12-24
(`git log -- docs/data-source-plan.md`) and in `docs/data.md`.

- **Phase 0, gap audit** ✅ `npm run gap-report`. English print variants and card lists
  turned out nearly complete; the big gaps were lists and scans in other languages.
- **Phase 1, derived data marked as derived** ✅ `via` on a row copied from another
  language, `absent` on a print that is known not to exist, and `tools/conflicts.json`
  (local). A derived value never replaces a language's own.
- **Phase 2, lists for sets TCGdex names without one** ✅ Copied from English or Japanese
  into `data/cat/{lang}/copied.json` (owner, 2026-12-22: yes, marked as copied). Promo sets
  are left out: nothing shows their contents match across languages.
- **Phase 3, stand-in scans from another language** ✅ With a badge and a setting to turn
  them off (owner, 2026-12-22). Not for Asian promo sets: the same number is another card.
- **Phase 4, inferred reverse holos checked against TCGplayer** ✅ All confirmed
  (`data/reverse-check.json`, `tools/reverse-check.mjs`, rerun by hand).
- **Phase 5, English scans from pokemon-tcg-data** ✅ Hosted in `img/en/`, not linked
  (owner, 2026-12-22): its image host may go away. The 55 Sun & Moon `a`/`b` cards are
  overrides under issue #37.
- **Phase 6, TCGplayer product lines as stamped prints** ✅ In `data/print-overrides.json`,
  issue #24. A stamp gets a word only where TCGdex uses that word; nothing is invented.
- **Phase 7, prices** ✅ Live from TCGdex, in € or $, nothing stored (owner, 2026-12-23):
  one card on hover and in the preview, and the total of the open list.
- **Phase 8, TCGdex's Japanese list as a second source** ✅ `tools/jp-check.mjs`; 89 cards
  became overrides under issue #40.
- **Phase 11, Start Deck 100 Battle Collection** ✅ `data/jp-extra.json`, the one Japanese
  set PokéWallet lacks. It keeps its key, and its ticks, when PokéWallet lists it.

- **Phase 12, what only Limitless has** ✅ `tools/jp-limitless.mjs`: five Japanese products and 12
  M-P promos, each also on TCGplayer's list, and 194 English scans (`tools/en-images.mjs`).

## Still open

- [ ] Owner: one total for the whole collection. It needs a stored price file, so both
  markets' terms read (their pages refuse automated reading) and TCGdex asked about a weekly
  sweep of every card: its card detail has the prices, at one request per card.
- [ ] Sets TCGdex does not have. Trading Card Game Classic, McDonald's 2026 and the Alolan
  Sandslash & Ninetales trainer kit are added by hand (`js/api/added-sets.js`; owner,
  2026-12-27). Not added: Battle Academy and EX Battle Stadium, which are stamped reprints, and
  the Pikachu World Collection, for later.
- [ ] Pictures no source above has (2026-12-27): about 700 English cards, nearly all in trainer kits,
  My First Battle, McDonald's 2014 to 2026 and the Trading Card Game Classic. TCGplayer has photos of them, but
  they are its own.
- [ ] World Championship Decks: 826 prints (2026-12-22) wait for TCGdex to name the players.
- [ ] Small English holes (measured 2026-12-04) for TCGdex or the Missing card form: My First Battle 35–48
  (`mfb`), W Promotional (`wp`), Sample (`sp`), ME promos 111–117.

## Phase 9: Bulbapedia, deferred 🔑 OWNER

Bulbapedia has what TCGdex and TCGplayer may both lack (league and staff stamps, prerelease
and exclusive prints, Japanese set lists), but it is the costliest source here:

- It refused the build's requests from September 2026 (the Japanese shards in `data/jp/` are
  kept from 2026-09-07 since), but answered a request with a tool User-Agent from this
  machine on 2026-12-04 (one `siteinfo` call). VERIFY that a `parse` request for set-list
  wikitext goes through the same way, from CI too.
- Its text is CC BY-NC-SA. Derived data goes in a file of its own with that licence note,
  and the footer credits Bulbapedia. The app is MIT and free, which fits NC; owner confirms.
- Requests one at a time with a descriptive User-Agent, raw wikitext cached in
  `tools/.cache/bulbapedia/` (gitignored), never fetched twice.

Start it only if, after Phases 6 and 8, the gap report still ranks a Bulbapedia-shaped gap
high (stamped prints left out, Japanese holes). Write one parser per era, starting with the
era the report ranks worst then. Today that would not be Scarlet & Violet: its special
reverses are complete in TCGdex.

Done when: the eras picked have complete print lists, and their mismatches with TCGdex
have been checked by hand.

## Phase 10: TCG Collector ❌ rejected

Its terms (tcgcollector.com/legal/terms-of-service, updated 2026-12-20) give API access to
approved business partners only and say personal projects are not approved. They also forbid
republishing its materials, and its acceptable use policy forbids bulk collection outside the
API. Linking to it as proof in a Missing card report is fine.

Looked at the same day and not used: JustTCG, tcgapi.dev and tcgapis.com. They sell
TCGplayer and Cardmarket prices for English and Japanese cards, which TCGdex's card detail
already carries (Phase 7), and their terms bar publishing the data as files.
