# Data source plan

A work brief that follows `docs/card-coverage-plan.md`: fill the gaps the gap audit found,
in the order it ranks them, with as few new sources as possible. It replaces a first draft
(December 2026) that was written without the repo at hand; "Changes from the first draft"
at the end says what moved and why.

## How to work through this file

- The house rules, the 🔑 OWNER and VERIFY markers and the one-branch-and-PR-per-phase rule
  are those of `docs/card-coverage-plan.md`. Read its "House rules" first.
- Phase 1 comes first. After that, run `npm run gap-report` after every phase: the ranking
  it prints decides which phase is next, not the numbering here.
- Numbers below were measured on 2026-12-04 against the snapshot of 2026-11-27. Re-measure
  before relying on them.

## Phase 0: Gap audit ✅

- [x] `tools/gap-report.mjs` (`npm run gap-report`) and `tools/lib/gaps.mjs`, with tests.
  Reads the committed snapshot, TCGdex's print data (7 GraphQL requests, cached) and the
  TCGplayer and pokemon-tcg-data answers earlier probes cached. Writes
  `tools/gap-report.md` (local: it names TCGplayer product lines) with each set's list
  against its printed and full size, cards with no scan or no print data, sets with no
  data, and every gap ranked.

What it found:

| Gap | Size | Reachable from |
|---|---:|---|
| Sets TCGdex names with no card list: Korean, Italian, Indonesian, Thai, Simplified Chinese, Spanish, Portuguese, Traditional Chinese | 92, 76, 48, 42, 40, 40, 22, 15 sets | the same set in English or Japanese (Phase 2) |
| Cards with no scan: German, Traditional Chinese, French, Thai, Indonesian, English, Portuguese, Italian, Spanish | 5,488, 5,290, 2,941, 1,697, 1,636, 1,622, 1,157, 1,030, 1,005 | the same card's scan in another language (Phase 3); pokemon-tcg-data for 852 English ones (Phase 5) |
| English reverse holos inferred from rarity (BW, XY, SM), not listed by TCGdex | 3,064 | TCGplayer printings (Phase 4) |
| Numbered products in 25 TCGplayer product lines with no TCGdex set (Prize Pack, World Championship Decks, League cards…) | 1,497 | mostly stamped reprints (Phase 6) |
| Japanese cards with no hosted scan and no Limitless code | 823 | TCGdex Japanese (Phase 8) |
| Stamped prints `tools/stamped-prints.mjs` left out | 109 | Phase 6, then Bulbapedia (Phase 9) |
| Japanese holes in sets that have a list | 95 in 40 sets | TCGdex Japanese (Phase 8) |
| Pattern and foil prints TCGplayer sells that TCGdex lacks | 9 (bwp, smp) | print overrides (Phase 6) |
| Prices | none, by design | Phase 7 (shown live since 2026-12-23) |

And what it did not find:

- **English print variants are nearly complete.** Every English card has print flags. TCGdex
  lists every Poké Ball, Master Ball, Energy, Cosmos and Cracked Ice print TCGplayer sells as
  a product of its own, 9 promo prints aside. The first draft expected Scarlet & Violet
  reverses to be the worst gap; they are complete.
- **English card lists are close to complete**: 41 holes in 5 sets. Small fixes, no phase
  needed: the Lycanroc trainer kit's 12 Energy (`tk-sm-l`), My First Battle 35–48 (`mfb`),
  W Promotional (`wp`, 7) and Sample (`sp`, 10) with no list, ME promos 111–117 (TCGplayer
  has them; TCGdex may by the next catalogue build). These go to TCGdex by hand, or through
  the Missing card form.
- **TCGdex's own repo holds the same data as its API.** A Korean-era card file in
  `tcgdex/cards-database` (`data-asia/SV/SV5M/001.ts`) has `ja`, `zh-tw` and `th` names and
  no `ko`, matching the API's empty Korean set. On that evidence, reading the repo instead
  of the API adds only what is merged but not yet deployed.

## Phase 1: Derived data, marked as derived ✅

The first draft's merge layer, cut to what the later phases need. The app already merges
at load time: catalogue, then the per-Pokémon shards, then live TCGdex; hand-added cards
(`data/overrides.json`) last; hand-added prints (`data/print-overrides.json`) after that.
Each of those readers works without the others' files. A `{ value, source }` pair on every
field would change every reader and double the files for what is today one main source.
What the later phases need is narrower: a way to ship a card list, a print or an image that
came from a rule or another language, marked so the app can say so, and a log of where a
second source disagrees.

- [x] A `via` marker on derived rows: a catalogue row copied from another language's list
  (Phase 2) says which (`en`, `ja`). Rows without it are the language's own. Readers that do
  not know the marker ignore it, so an old app reading a new file shows the card unmarked,
  and a new app reading an old file sees no derived rows.
- [x] Prints that are known not to exist: a print-overrides row with `absent: true` removes a
  print a rule inferred (Phase 4). Validated like the other rows; tests.
- [x] Conflicts: each import tool writes where its source disagrees with TCGdex to
  `tools/conflicts.json` (local) and prints set ids and numbers to the build log, like the
  TCGplayer check. A derived value never replaces a value the language's own list has.
- [x] Matching stays in code, tested, in `tools/lib/`: TCGplayer groups to sets
  (`tools/lib/tcgcsv.mjs`), pokemon-tcg-data sets to sets (`matchPtcgSets` in
  `tools/lib/gaps.mjs`; move `tools/ptcg-data-probe.mjs` onto it). No committed set-id map:
  the other sources' ids stay on the build machine (house rule).
- [x] Hand fixes keep going to the two override files, which already win over every source.
  No third overrides file.

Done when: the build writes byte for byte what it writes today (nothing is derived yet), and
tests show readers load rows with and without the marker, and skip an `absent` print.

## Phase 2: Card lists for sets TCGdex names without one ✅

The largest gap, and it needs no new source: the cards are already in TCGdex, under another
language.

- **European languages share set ids with English, and their lists match it.** Of the 654
  sets that have both lists, 632 have the same numbers as English, and in the other 22 the
  language lists fewer cards, never other ones. Copying English's list into the sets
  TCGdex names but leaves empty adds Italian 4,973 cards (69 sets), Spanish 2,245 (34),
  Portuguese 2,152 (22) and German 31 (2). Promo sets are left out: nothing shows their
  contents match across languages.
- **Korean, Thai and Indonesian sets are the Japanese set of the same id.** Of the 73 sets
  that have both lists, 62 have the same main run (1 to the printed size) as TCGdex's
  Japanese list; the differences are nearly all secret rares, which these languages list
  fewer of. So only the main run is copied: Korean 4,717 cards (58 sets), Indonesian 1,535
  (17), Thai 960 (11). TCGdex's Japanese list (`/v2/ja/cards`, one request, 13,361 cards in
  124 sets) is new to the build but not a new source.
- Not reachable: Traditional Chinese's 15 empty CS sets and Simplified Chinese's 40 (no
  list anywhere in TCGdex), and the Thai and Indonesian SC sets.

Owner decided (2026-12-22): yes, marked as copied.

As built (`tools/lib/copied.mjs`), re-measured on 2026-12-22: 15,032 cards in 199 sets
(Italian 4,973, Korean 4,789, Portuguese 2,152, Indonesian 1,441, Thai 960, Spanish 686,
German 31). Two differences from the steps below: the copies are in a file of their own,
`data/cat/{lang}/copied.json`, so a copied set costs one file to open and no tool takes a
copy for TCGdex's own list; and a name is translated only when all of it is known, so
"Dark Charizard" stays English rather than becoming half German.

- [x] `tools/build-catalog.mjs`: for each set a language names without cards, copy the rows of
  the same set id from English (European languages) or from TCGdex Japanese (Korean, Thai,
  Indonesian; main run only), marked `via` (Phase 1). Promo sets and the two sets TCGdex
  files elsewhere (`jumbo`, `rc`) are skipped. Only set, number and name are copied.
- [x] Names: the language's own Pokémon name from `data/species.json` where the card's
  Pokémon is known (by Pokédex number for English rows, by Japanese name for Japanese rows),
  otherwise the source language's name, shown as untranslated.
- [x] Set mode asks TCGdex first and reads the catalogue only when that fails; a set TCGdex
  answers with no cards must fall back to the copied rows too, and stop being greyed out.
- [x] Set mode shows a copied list with a note, and its tiles a small marker. Ticks use the
  language's own card id (`IT_base3-1`), the id the card will keep when TCGdex adds the
  real list, so no tick is lost and no migration is needed.
- [x] When TCGdex lists a set itself, the copy stops for that set at the next build; the
  build log says which sets switched.
- [x] The coverage report and the gap report count copied sets apart from listed ones.
- [x] Tests: the copy rule (promos skipped, main run only for Asian languages, own list
  wins), the marker in Set mode, stable tick ids.

Done when: Set mode opens every named Italian, Spanish, Portuguese and German expansion
and the reachable Korean, Thai and Indonesian sets with a card list, and the gap report's
"no card list" rows shrink by about 16,600 cards.

## Phase 3: Stand-in scans from the same card in another language ✅

App-side only, no new source. A card with no scan in its language often has one in the
language it shares the card with. German has 5,488 cards with no scan, and the English
card of the same id has one for 4,613 of them; French 1,402 of 2,941; Portuguese 507 of
1,157, Italian 339 of 1,030, Spanish 298 of 1,005. The copied lists of Phase 2 get the
same treatment.

Owner decided (2026-12-22): yes, with the badge, on by default, with a setting to turn it
off.

As built, measured against TCGdex's lists on 2026-12-22 without TCG Pocket: 22,885 cards,
of which 12,562 have a list of their own (German 4,613, Traditional Chinese 2,001, French
1,402, Spanish 1,387, Thai 1,322, Indonesian 752, Portuguese 507, Italian 339, Korean 239)
and 10,323 are in the copied lists of Phase 2. The same id was checked to be the same card
by comparing Pokémon names. Asian promo sets fail that check (73 of 74 Traditional Chinese
SV-P cards differ from the Japanese card of that number), so they get no stand-in.

- [x] Image order in `js/api/card-image-model.js`: the language's own scan, then the same card
  in English (European languages) or Japanese (Asian languages, from TCGdex's Japanese
  scans: 4,010 of its 13,361 cards have one; VERIFY how many of the missing Thai,
  Indonesian and Traditional Chinese scans that covers), then the placeholder.
- [x] The badge on the tile and in the print views; a setting to turn stand-ins off.
- [x] The image negative cache (`IMGFAILSTORE`) keys on the address, so a failed stand-in
  falls through to the placeholder like a failed scan today.
- [x] Tests in `tests/card-image-model.test.mjs`.

Done when: German and French Set mode show art for about 6,000 more cards, each marked.

## Phase 4: Check the inferred reverse holos against TCGplayer ✅

TCGdex has no reverse-holo data for Black & White, XY and Sun & Moon, so 3,064 English
reverse holos come from the rarity rule (`REVERSE_GAP` in `js/api/variants.js`) and show
with a dashed outline. The rule matched TCGplayer on 99.92% of those sets' cards in October,
via pokemontcg.io. This phase makes that check repeatable and turns "inferred" into
"confirmed" or "absent".

As built (`tools/reverse-check.mjs`), 2026-12-22: all 2,981 inferred reverses are confirmed,
none is absent and none is missing. They are in 27 XY and Sun & Moon era sets: TCGdex now
lists the Black & White reverses itself. The two October misses are
gone: TCGplayer now lists a reverse for bw6-53, and TCGdex lists bw1-110's itself. So no
print-overrides row was needed. The confirmed ids are in `data/reverse-check.json`, a file of
its own, so the Jumbo and stamped imports cannot drop them. The check is of English prints:
a set opened in another language keeps the dashed outline.

- [x] VERIFY: TCGCSV's per-group prices file lists each product's printings (`subTypeName`:
  Normal, Holofoil, Reverse Holofoil), which `tools/stamped-prints.mjs` already reads. The
  sets in `REVERSE_GAP` are about 40 groups, so about 40 requests, cached, under the
  probe's guidelines. TCGdex's REST card detail would also do (`pricing.tcgplayer` has one
  key per printing) but costs one request per card, about 6,200.
- [x] `tools/reverse-check.mjs`: per card the rule marks, TCGplayer lists a reverse →
  confirmed; TCGplayer has the card but no reverse → a print-overrides row with
  `absent: true`; no TCGplayer product → left inferred. Cards outside the rule that
  TCGplayer sells in reverse → print-overrides rows.
- [x] The app drops the dashed outline for confirmed cards. "Confirmed" travels with the card
  as a list of card ids in `data/print-overrides.json` or a small file of its own; decide
  in the PR.
- [x] Rerun by hand like the Jumbo and stamped imports, after `tools/tcgcsv-probe.mjs`.

Done when: the dashed outline is left only on cards TCGplayer does not list.

## Phase 5: English scans and numbers from pokemon-tcg-data ✅

pokemon-tcg-data (MIT, `PokemonTCG/pokemon-tcg-data`, static JSON on GitHub, already
probed and cached) has an image for 852 of the 1,622 English cards TCGdex has no scan for:
Shining Fates' Shiny Vault (122), Shining Legends (78), Dragon Majesty (78), Crown Zenith's
Galarian Gallery (70), the SM promos (67), the four SWSH trainer galleries (120), the
McDonald's collections (about 140), Aquapolis and Skyridge (64) and smaller ones. Its
images are on `images.pokemontcg.io`, which the move to Scrydex may retire.

Owner decides: link to `images.pokemontcg.io` (its set ids end up in the addresses we
publish, and it may go away), or host the 852 like the Japanese scans
(`tools/build-images.mjs`, `img/` committed, low size only)? Hosting is the safer of the two.

Owner's choice (2026-12-22): host them.

As built (`tools/en-images.mjs`), 2026-12-22: 856 scans in `img/en/`, 18.8 MB, saved as WebP
at the source's 245×342. Of the 1,629 English cards without a scan, 906 have a picture listed
there; 50 of those are 404s in every size (McDonald's 2014, 2015, 2017 and 2018, HGSS18,
SVP 102). Set, number and name must agree. The 30th Celebration Classic Collection's pictures
are on Scrydex, a paid service, and were left alone.

- [x] A build-side step that picks the cards (TCGdex no scan, pokemon-tcg-data has an
  image), matched by set (`matchPtcgSets`) and number.
- [x] Hosted: download low-size images, add them to `data/img-index.json` under the English
  card id, and let `js/api/card-image-model.js` use a hosted English scan before the
  placeholder. Credit in the footer, a "Withdrawing it" note in the README.
- [x] The 110 numbers only pokemon-tcg-data lists: 28 Unown (TCGdex's `exu`), 22 Classic
  Collection cards and 4 Aquapolis `a`/`b` cards are numbering differences; the 56 Sun &
  Moon `a`/`b` cards (Tapu Lele-GX 60a, Pokégear 3.0 182a…) are reviewed by hand and become
  overrides where they are real cards. Now 109.
  Unown and Classic Collection got their scans by matching around the numbering. The 4
  Aquapolis numbers did not: TCGdex splits each into `a` and `b`, and there is one picture.
  The `a`/`b` cards number 55 and are real: TCGplayer does list all 55, with the same
  number and name. They are in `data/overrides.json` under issue #37, with a hosted scan each.
- [x] The weekly build does not depend on it: pokemon-tcg-data stays a by-hand step, and its
  repository going stale costs nothing already shipped.

Done when: the English "no scan" row in the gap report drops by about 850.

## Phase 6: TCGplayer product lines as stamped prints ✅

TCGplayer has 25 product lines TCGdex has no set for, with 1,497 numbered products: Prize
Pack Series (203), World Championship Decks (208), Deck Exclusives (152), League &
Championship Cards (146), Miscellaneous (165), Blister Exclusives (84), Professor Program
(56), Battle Academy (about 115), Trick or Trade (about 82) and smaller ones. Most are
stamped reprints of cards we list, which is how TCGdex files them when it has them
(`player-rewards-program` 221 prints, World Championship player stamps, `pokemon-center`,
`countdown-calendar`).

- [x] VERIFY first: trace every product in those groups to the card it reprints, with
  `stampedPrintOf` and the number-in-name reading it already has. Count three outcomes per
  group: TCGdex already lists the print, TCGdex lacks the print, and not a reprint (a card
  of its own). Report only; nothing written.
- [x] For the prints TCGdex lacks: extend the stamp vocabulary in `tools/lib/stamped.mjs` with
  TCGdex's own slugs for these lines, and import them as print-overrides rows, like issue
  #24. The 109 left out today get the same pass.
- [x] Cards of their own (not reprints) go through the Missing card path as overrides.
  The Alternate Art Promos are all listed: by TCGdex, or since Phase 5 by
  `data/overrides.json`. Trading Card Game Classic (102 cards), McDonald's 2026 (15) and the
  Pikachu World Collection need a set TCGdex does not have, which an override cannot make.
- [x] The 9 pattern and foil prints TCGdex lacks (bwp Cosmos and Cracked Ice, smp-SM184
  Cosmos) as print-overrides rows.
- [x] The TCGplayer check's baseline shrinks by what was imported; update it in the same PR.

As built (`tools/lib/product-lines.mjs`, `tools/stamped-prints.mjs`), 2026-12-22: issue #24
went from 311 rows to 1,968, none of the old ones lost or changed: 1,515 stamped (9 of
them Jumbo), 291 Cosmos, Cracked Ice and league foils, 162 theme deck cards without their
holo foil. 1,720 prints TCGdex lists already. The rows gained a `foil` field. A line or a
note gets a word only where TCGdex uses that word on the same cards, and nothing is invented.

| Line | TCGdex lists | Added | Left | Why |
|---|---:|---:|---:|---|
| Alternate Art Promos | 56 | 0 | 0 |  |
| Blister Exclusives | 20 | 116 | 3 | foils TCGdex has no word for |
| Burger King Promos | 22 | 0 | 2 | numbers TCGplayer writes wrong |
| Countdown Calendar Promos | 23 | 0 | 1 | a number TCGdex writes another way |
| Deck Exclusives | 182 | 205 | 65 | holos of a theme deck, whose pattern TCGplayer does not name |
| First Partner Pack | 15 | 9 | 0 |  |
| Kids WB Promos | 5 | 0 | 0 |  |
| League & Championship Cards | 121 | 209 | 100 | league cups, challenges with no placing and the North America Championships, which TCGdex has no word for |
| Miscellaneous Cards & Products | 278 | 155 | 14 | shop promos with no stamp of their own (Library, Costco, General Mills), metal cards and cards with no note |
| Prize Pack Series Cards | 153 | 647 | 49 | basic Energy, whose number alone names no set |
| Professor Program Promos | 18 | 27 | 25 | basic Energy, whose number alone names no set, and placings TCGdex has no print of |
| Southeast Asia Exclusives | 7 | 31 | 0 |  |
| Trick or Trade BOOster Bundle 2023 | 1 | 29 | 0 |  |
| Trick or Trade BOOster Bundle 2024 | 4 | 26 | 0 |  |
| Trick or Trade BOOster Bundle | 0 | 30 | 0 |  |
| World Championship Decks | 620 | 270 | 826 | players TCGdex has no word for yet (most decks of 2013-2024) |

The gap report's product-line row went from 1,497 to 739. It counts distinct numbers; the
table counts products, and one number can have many. Left whole, for want of a
TCGdex word or set: Battle Academy (3 lines), the Alolan Sandslash & Ninetales trainer kit,
EX Battle Stadium, Trading Card Game Classic, McDonald's 2026 and the Pikachu World Collection.

Done when: the gap report's product-line row counts only products that are neither imported
nor already in TCGdex, and each group left says why.

## Phase 7: Prices (step 1 ✅, totals 🔑 OWNER)

`docs/card-coverage-plan.md` lists prices as out of scope, and the snapshot has none. The
first draft wanted TCGplayer and Cardmarket prices. Decide first whether the app shows
prices at all; everything below waits on that.

What is known (2026-12-04):

- TCGdex's REST card detail carries `pricing.tcgplayer` (USD, per printing) and
  `pricing.cardmarket` (EUR, with holo averages), updated daily, also per print in
  `variants_detailed`. Its GraphQL has no pricing field, so it costs one request per card:
  about 21,400 for English.
- TCGCSV publishes TCGplayer's prices per group, one request each (about 220 for English),
  and `tools/lib/tcgcsv.mjs` already matches its products to our cards. The owner checked
  its terms for the catalogue check; republishing prices is a separate question.
- The Pokémon TCG API was rejected as a runtime source (frequent 500/502 in October) and is
  moving to Scrydex.

- [x] Owner, 2026-12-23: in scope, both markets, with a switch between € and $. Step 1
  first: the price of the card being looked at, live from TCGdex, with nothing stored.
- [x] Step 1: on hover in all three modes and in the preview, per print
  (`js/api/prices-model.js`, `js/ui/prices.js`; README, "Prices").
- [ ] Step 2, owner: set and collection totals. They need every card's price at once, so
  the sweep and the stored file below, and the terms for republishing either market.
- [ ] VERIFY, for step 2: ask TCGdex whether a weekly sweep of every card's detail is acceptable, or
  whether there is a bulk price export.
- [ ] Step 2, if yes: `data/prices/{lang}.json` (card id → per-print market price and date, our ids
  only), refreshed by the weekly job, written byte for byte when unchanged; the app reads
  it like any other optional file and shows a set total. Credit and "Withdrawing it" note.

As read on 2026-12-23: TCGdex's site states no terms for showing prices, no key and no hard
rate limit, and asks apps to be considerate and cache. Cardmarket's and TCGplayer's own
terms were not read. Its card detail prices every print it links to a product.

Done when: step 1, a price shows for every English card TCGdex prices. Step 2, the owner
has decided on totals.

## Phase 8: TCGdex's Japanese list as a second Japanese source ✅

Japanese cards come from PokéWallet's catalogue (`data/jp-cat/`, 485 sets, 28,964 cards)
and Bulbapedia. TCGdex has a Japanese list too: 124 sets with 13,361 cards and 4,010
scans, keyless, in one request (`/v2/ja/cards`), already read build-side by Phase 2.

- [x] Match TCGdex's Japanese sets to `data/jp-cat/` sets by the code both carry (`SV5M`)
  where they share one, else by name and date, and diff the
  card numbers, like the TCGplayer check: a local report, set keys and numbers in the log.
- [x] Holes in `data/jp-cat/` that TCGdex fills (95 today, in 40 sets) become `ja` overrides
  after a look. 89 Pokémon cards, under issue #40 (`tools/jp-check.mjs --issue 40`).
- [x] Scans: for the 823 Japanese cards with no hosted scan and no Limitless code, use
  TCGdex's scan where it has one (VERIFY how many), linked from TCGdex's CDN like the other
  languages.

As built (`tools/jp-check.mjs`, `tools/lib/jp-check.mjs`), 2026-12-22:

- **The larger gap was ours.** 439 cards were in `data/jp-cat/` and never shown, because
  PokéWallet lists them only as a print ("Delta Species") and the app hides prints: 61 of the
  68 cards of Offense and Defense of the Furthest Ends, 42 of Holon Phantom's 52. The app
  now shows them (`jpCardRows`), as 505 cards: a numberless one counts once per print.
- **Match**: 123 of 124 sets, 24 of them by a table, since the old sets share no code. Of
  the numbers both lists have, 9,368 name the same Pokémon and 7 another. Ten sets have no
  numbers in our list and are only counted.
- **Only TCGdex**: 89 Pokémon cards (58 M-P and 24 SV-P promos, 5 of 30th Celebration,
  Hop's Sandaconda, Luxio), 137 Trainer and Energy cards, which the app shows nowhere, and 2
  cards our list has under a neighbour's number.
- **A set we lack**: Start Deck 100 Battle Collection (MC, 774 cards). An override needs a
  set we have, so it is Phase 11.
- **Scans: none needed.** TCGdex has Japanese scans for 34 sets, all on Limitless already
  (270 of 272 sampled cards answered). The 823 were all prints the app does not show.
  Counting only the cards it shows, 1,064 have no scan: 644 PokéWallet has none for, and
  420 shown for the first time, which the daily image build now asks for.
- The gap report has the holes neither source fills (86 in 32 sets), and TCGdex's cards and
  sets on rows of their own.

Done when: the Japanese rows of the gap report show what neither source has.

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

## Phase 11: Start Deck 100 Battle Collection ✅

The one Japanese set Phase 8 found that TCGdex lists and PokéWallet does not: MC,
2025-12-19, 774 cards. An override needs a set `data/jp-cat/` has, and `data/jp-cat/` is
rebuilt from PokéWallet every day, so the set needs a file of its own.

- [x] `data/jp-extra.json`, written by `tools/jp-check.mjs --sets`; the app, the gap report
  and the "Missing card" check read it next to the catalogue.
- [x] Names: the reader learned regional forms, Mega X and Y, and Larry's Pokémon.
- [x] The set keeps its key, and so its ticks, when PokéWallet lists it (`withExtraKeys`).

As built, 2026-12-23: 653 Pokémon cards; the 121 Trainer and Energy cards are left out, as
the app shows them nowhere in Japanese. Every name was checked against the species number
TCGdex gives the card: 653 of 653 agree. Scans come from Limitless, which has all 653.

Done when: the set shows for its Pokémon, with scans.

## Order

1. Phase 1 (small, and every later phase writes through it).
2. Phases 2 and 3: the largest gaps, no new source, one owner decision each. They can go in
   either order; Phase 3 also covers Phase 2's copied lists, so 2 first.
3. Phase 4: about 40 requests to a source already in use.
4. Phases 5, 6 and 8, in the order the gap report ranks them after 2–4.
5. Phase 7 whenever the owner decides on prices; it depends on nothing above.
6. Phase 9 only if gaps remain that need it.
7. Phase 11 after 8, which found it.

## Changes from the first draft

| First draft | Here | Why |
|---|---|---|
| 0 Gap audit | Phase 0, done | As asked. It extends the existing set-count check (`tools/lib/coverage.mjs`) rather than repeating it. |
| 1 Merge layer: card key, `data/set-map.json`, `{ value, source }` per field, conflicts, `data/overrides.json` | Phase 1, smaller | The app merges at load time already, and `data/overrides.json` already exists (hand-added cards). A set map would publish other sources' ids. Kept: provenance (as a marker on derived rows), conflict log, matching in code. |
| 2 TCGdex from `tcgdex/cards-database` | dropped | The repo holds what the API serves (checked on a Korean-era card file). Node's type stripping cannot import its card files as they are either: their imports have no extension, and they import a type from `interfaces.d.ts` without `import type`. |
| 3 Pokémon TCG API: prices, legality, a second count | split: counts and images in Phase 5, prices in Phase 7 | pokemon-tcg-data's second count adds 56 possible cards; its images add 852 scans. Prices are an owner decision, and TCGdex already carries them. Legality needs no new source either: TCGdex has `legal` on every card, GraphQL included; the app does not show it today. |
| 4 Bulbapedia, starting with Scarlet & Violet | Phase 9, deferred | Scarlet & Violet's special reverses are complete in TCGdex. Bulbapedia's blocks and licence make it the last resort. |
| 5 Variants in the UI, session hash size | dropped | Already built: print tracking (chips or tiles) in all three modes and in print views, kept in Export/Import. The shared link carries view settings, not ticks, so it does not grow with prints. Each phase above adds its own UI marker. |
| 6 TCG Collector | Phase 10 | Rejected 2026-12-22: no API access for personal projects. |
| — | Phases 2, 3, 4, 6 and 8 | New: the gap report showed the largest gaps can be filled from data already at hand. |
