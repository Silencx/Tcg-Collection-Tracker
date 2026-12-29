# Card coverage plan

A work brief for this repo: make the app able to list every card that exists, not only
the cards of the few Pokémon in `data/prebuilt.json`. Written to be handed to Claude Code
(or a person) and worked through phase by phase.

## How to work through this file

- Do the phases in order. Each one is a separate branch and PR, with its own tests.
- Before starting a phase, read the files it names. `docs/how-it-works.md` and
  `docs/data.md` are the source of truth for
  how data flows today; keep them updated in the same PR as the code.
- When a phase is done, cut it to one line under "Finished phases" in the same PR.
- Phases marked 🔑 OWNER need a decision, a key or a terms check from the owner first.
  Prepare the probe or the plan, then stop and ask. Do not ship them on your own.
- Steps marked VERIFY depend on an API behaviour that was not tested when this was
  written. Probe it first (one or two requests, script under `tools/`, report kept
  local), and adjust the plan if it doesn't hold.

## House rules (from the existing codebase, do not break)

- No framework, no build step, no runtime dependencies (ESLint and Prettier are
  development tools). Plain ES modules in `js/`, Node 24 in `tools/`.
- Run `npm run format`, `npm run lint`, `npm run check` and `npm test` before every commit.
  `node --check` misses ES module syntax errors, which is why `tools/check.mjs` exists; use it.
- New logic gets a DOM-free `*-model.js` (or `tools/lib/*.mjs`) half with `node:test`
  tests in `tests/`.
- Data files that didn't change are written back byte for byte
  (`tools/lib/built-at.mjs`), and lists are sorted by id, so a quiet week commits nothing.
- Card ids are stable forever. Never change an id format without a migration in the
  style of `js/api/id-migration.js` / `js/ui/jp-migrate.js`; an id that can't be placed
  is kept, never dropped.
- Publish facts only (set, number, name). Never commit a third party's own ids or raw
  answers; those stay in gitignored build-side folders, like `data/jp-catalog/`.
- Keys are read only by `tools/`, never shipped in `js/`, never printed or written to a
  report. The assistant cannot read `.env.local`; if a step needs a key, write the
  script and let the owner run it.
- Every source that feeds published data gets a footer credit and a row under
  "Removing a source" in `docs/data.md`.
- All app state stays on the shared `state` object; the app must still work with any
  new data file missing.

## Finished phases

How each was built, with its measurements, is in this file's git history before 2026-12-24
(`git log -- docs/card-coverage-plan.md`) and in `docs/data.md`.

- **Phase 1, gap report against set counts** ✅ The weekly build log names every set that
  lists fewer cards than it has, per language (`tools/lib/coverage.mjs`).
- **Phase 2, full species list** ✅ `data/species.json` from PokéAPI: every Pokémon can be
  picked, with its native names. No Thai or Portuguese names: PokéAPI has none.
- **Phase 3, full card list from TCGdex** ✅ `data/cat/` (`tools/build-catalog.mjs`): the
  app no longer depends on one name search per Pokémon.
- **Phase 4, match by Pokédex number** ✅ The rule is "name or number", not "number first":
  TCGdex numbers a few cards wrongly, and number first would have dropped those.
- **Phase 5, overrides and "Missing card" reports** ✅ `data/overrides.json`, the issue form
  and the workflow that turns a valid report into a pull request. Needs the repository
  setting "Allow GitHub Actions to create and approve pull requests" (owner, once).
- **Phase 6, second sources for checking** ✅ TCGplayer's catalogue through TCGCSV, every
  Monday against `tools/tcgcsv-baseline.json`; Jumbo (issue #19) and stamped prints (issue
  #24) as print overrides. pokemon-tcg-data stays a local probe (owner, 2026-11-26).
- **Phase 7, Korean and Simplified Chinese** ✅ from TCGdex, with sets of their own. Their
  tiles on English cards kept their ids (`KR_sv04-001`), so no tick was lost.

## Open: Korean and Chinese sources 🔑 OWNER

What was found on 2026-11-27, so nobody has to look again:

- **Pokémon Korea** (`pokemonkorea.co.kr/terms`, art. 11 and 12, which cover
  `pokemoncard.co.kr` too): without its written permission its data may not be copied or
  published. `robots.txt` allows everything, which does not change that. So the official
  site is not a source, and `tools/pokemonkorea-probe.mjs` stays unrun.
- **Cardmarket's** product files have no card number, no Chinese name and no set name, so
  they cannot be a card list. At most they are a local check of counts per set. Its terms
  page is behind a bot check, so only the owner can read it.

- [ ] Owner: ask Pokémon Korea for permission (`webmaster@pokemonkorea.co.kr`) before the
  probe is run or anything is built on the site.
- [ ] Owner: read Cardmarket's general terms before its counts feed any check that runs in
  CI or is published.
- [ ] Owner, optional: tell TCGdex about its `zh-cn` slips. Seven sets are copies of the
  Traditional Chinese ones, `CSV1C` is listed twice, and eight CSM sets have a lowercase
  twin. For six twins the twin's name, date and count look like the right ones: `csm1a` is
  风暴涌现, 211 cards, 2022-10-22, which fits Cardmarket's 211 singles for CSM1aC, while
  `CSM1aC` carries the name of CS1aC.

## Open: send the 149 Jumbo prints to TCGdex (issue #19)

TCGdex files a Jumbo card as a print of the normal card (`size: "jumbo"`) and lacks it for
149 cards. Until TCGdex has them, only this app shows them.

1. **The owner does the data by hand.** TCGdex's CONTRIBUTING.md refuses AI-assisted data.
   The rows here only say which cards to look at; each print is checked against a source
   the owner can cite (the card itself, a product listing, Bulbapedia).
2. **Ask first**, in an issue in tcgdex/cards-database or on their Discord: one pull request
   per set? Is `type` the Jumbo card's own finish?
3. **Start with the two promo sets** that hold 90 of them: SM Black Star Promos (54) and XY
   Black Star Promos (36). Each card file (`data/<Serie>/<Set>/<number>.ts`) gets one more
   entry in `variants`: `{ type: "holo", size: "jumbo" }`. Tab indent, double quotes, commits
   like `feat(data): Add Jumbo variants for SM Black Star Promos`.
4. **After each merge and TCGdex's next deploy**, rerun `node tools/jumbo-prints.mjs --issue
   19`: rows TCGdex now covers leave `data/print-overrides.json`.

## Phase 8: One card id across all sources (largest piece)

Only start once Phases 3 to 6 show it's needed.

- [ ] Mapping table: our card id ↔ TCGdex id ↔ PokéWallet set/number ↔ TCGplayer product
  ↔ Cardmarket product, with set code translations per language.
- [ ] Used for: "same card in other languages" in True master set, combining sources
  without duplicates, optional prices/links later.
- [ ] Build-side only for third-party ids (gitignored); what's published uses our own ids.

## Optional, after all phases

Left open on purpose.

- [ ] Phase 5: the gap report opens one issue per set that has a gap. German alone had 13
  such sets, so only for sets with a handful of missing numbers, if at all (owner).
- [ ] Phase 6: a source match auto-confirms a "Missing card" report. Do it in the weekly
  run, from the TCGplayer diff, so nobody can trigger requests to TCGCSV by opening issues.
  Auto-merge only if the owner agrees.
- [ ] Phase 6: the 48 Jumbo products that do not trace to one card
  (`tools/jumbo-prints-report.md`, local): 16 WotC box toppers (cards of their own, not
  prints), 21 with no number or several, 11 with typos or `a` numbers.
- [ ] Phase 6: the stamped prints left out (`tools/stamped-prints-report.md`, local): notes
  TCGdex has no word for, and prints with only Staff or a placing in the name.
- [ ] Phase 6: TCGplayer's Pokémon Japan category against `data/jp-cat/`
  (`node tools/tcgcsv-probe.mjs --jp`, about 330 requests, local).
- [ ] Phase 6: `tk-sm-l`, the Lycanroc half deck, lacks its 12 Fighting Energy in TCGdex:
  tell TCGdex, or add them as overrides.

## Out of scope for now

- Buy links and accounts. (Prices: `docs/data-source-plan.md`, Phase 7.)
- TCG Pocket cards (already excluded via `DIGITAL_SERIES`).
- High-res image hosting beyond what `tools/build-images.mjs` already does.
