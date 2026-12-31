# Card data

Where every card list and picture comes from, how it is rebuilt, and how to take a source out again.
How the app uses the files is in [how-it-works.md](how-it-works.md). The reasons behind the larger
steps are in the [coverage plan](card-coverage-plan.md) and the [source plan](data-source-plan.md).

- [The refresh](#the-refresh)
- [Scripts](#scripts)
- [Keys](#keys)
- [Card lists from TCGdex](#card-lists-from-tcgdex)
- [Copied card lists](#copied-card-lists)
- [Japanese cards](#japanese-cards)
- [Versions of Japanese cards](#versions-of-japanese-cards)
- [Missing cards](#missing-cards)
- [Versions TCGdex lacks](#versions-tcgdex-lacks)
- [Pictures](#pictures)
- [Pokémon, themes, cameos and looks](#pokémon-themes-cameos-and-looks)
- [Finding gaps](#finding-gaps)
- [Removing a source](#removing-a-source)

Two rules hold for every source. We publish facts (set, number, name) and never another
service's own ids or raw answers. And what a rule or another language suggests is marked, so it can
be told apart from what a source says.

## The refresh

`.github/workflows/refresh-data.yml` rebuilds `data/` and `img/` and commits what changed.

- **Every day**: the Japanese list, new Japanese pictures, dropping hand-added cards a source now has,
  and the list of files for offline use.
- **Mondays, and when started by hand**: also everything from TCGdex, versions of Japanese cards, themes, cameos, the TCGplayer
  check, search files and picture comparison.

A file whose contents did not change is written back byte for byte, with its old `builtAt`
(`tools/lib/built-at.mjs`), so a quiet day commits nothing.

`data/prebuilt.json` names up to 60 Pokémon whose versions and Bulbapedia rows are saved in
`data/cards/` and `data/jp/`. Someone who follows only those makes no API calls. Any other Pokémon
costs two requests. To add more, start the workflow by hand and fill in `add`.

## Scripts

Run them with `node`, for example `node tools/build-images.mjs --all`. PowerShell drops the `--` that
`npm run` needs to pass options on.

**In the refresh**

| Script | Reads | Writes |
|---|---|---|
| `build-data` | TCGdex, Bulbapedia, `data/prebuilt.json`, `data/jp-cat/` | `data/sets.json`, `data/index.json`, `data/cards/`, `data/jp/`, coverage report |
| `build-catalog` | TCGdex | `data/cat/` |
| `build-themes` | TCGdex, `data/cat/` | `data/themes.json` |
| `build-cameos` | RotomAmiti's sheet, TCGdex | `data/cameos.json` |
| `tcgcsv-probe` | TCGplayer via TCGCSV, `data/cat/en/` | log and report |
| `build-jp-catalog` | PokéWallet (key) | `data/jp-cat/`, and `data/jp-catalog/` locally |
| `build-jp-versions` | TCGdex, `data/jp-cat/` | `data/jp-versions.json` |
| `build-images` | PokéWallet (key), `data/jp-catalog/` | `img/jp/`, `data/img-index.json` |
| `prune-overrides` | the card lists | `data/overrides.json` |
| `build-search` | the card lists | `data/search/` |
| `build-looks` | scans of new cards | `data/looks.json`, `tools/looks-seen.json` |
| `build-offline` | `data/` | `data/offline.json` |

**By hand**

| Script | For | Writes |
|---|---|---|
| `build-species` | a new generation of Pokémon | `data/species.json` |
| `build-manifests` | a changed theme colour | `manifest/` |
| `en-images` | English pictures (after `ptcg-data-probe`) | `img/en/`, `data/img-index.json` |
| `jumbo-prints`, `stamped-prints` | versions from TCGplayer (after `tcgcsv-probe`) | `data/print-overrides.json` |
| `reverse-check` | the reverse holo rule (after `tcgcsv-probe`) | `data/reverse-check.json`, `data/print-overrides.json` with `--issue` |
| `jp-check` | comparing Japanese lists | report; `data/overrides.json` with `--issue`, `data/jp-extra.json` with `--sets` |
| `jp-limitless` | Japanese products only Limitless lists | `data/jp-extra.json`; `data/overrides.json` with `--issue` |
| `gap-report` | every gap, ranked | `tools/gap-report.md` |

`missing-card` is run by its own workflow, and `check` by `npm run check`. `ptcg-data-probe`, `pokemonkorea-probe` and
`jp-gap-size` are research scripts. Reports and caches stay local (`.gitignore`).

## Keys

Only `POKEWALLET_IO_PROD_KEY` exists, for the Japanese list and pictures. Scripts in `tools/` read it;
it never reaches `js/`. In CI it is a repository secret. On your own computer, put a separate
development key in `.env.local`, which git ignores. Without a key those steps do nothing, so the
refresh also works in a fork.

## Card lists from TCGdex

`data/cat/` has every card TCGdex lists in eleven languages: about 128,000 cards in 6 MB.

```
data/cat/index.json                  languages, card counts, files
data/cat/{lang}/cards-{a-z,0}.json   [set, number, name, category, [dex…]?, 0?]
data/cat/{lang}/copied.json          lists copied from another language
```

- A card is filed under the first letter of every word in its name, so a master set loads one file
  per Pokémon. Names without a Latin letter are in `cards-0.json`.
- The category is `P`, `T` or `E` for Pokémon, Trainer and Energy. English rows add Pokédex numbers,
  and a card is also filed under each Pokémon those name.
- A last `0` means TCGdex has no scan. That is about two thirds of the Traditional Chinese, Thai and
  Indonesian cards.
- The id is always `{set}-{number}`, and the picture's address follows from `data/sets.json`, so
  neither is stored.

A rebuild takes about 64 requests. A language that fails, or loses more than a tenth of its cards,
keeps its old files, and so does English when under 90% of its Pokémon cards come back with numbers.
`--force` overrides that. `node tools/build-catalog.mjs en de` does only those languages.

**Things to know about the sets**

- The maps in `data/sets.json` are shared by all languages, with exceptions under `lang`. Read
  them through `dateFor` and `countFor` in `js/ui/setmode-model.js`. Every set needs a date: a gap
  makes the whole file count as a miss.
- The folder in a picture's address is the set's series. Use `tcgdexSerieSegment` in
  `js/api/images.js`; never cut it from the id.
- `js/api/set-list-model.js` cleans up TCGdex's lists. It removes the Traditional Chinese sets
  repeated under Simplified Chinese, eight doubles of CSM sets, and 15 Simplified Chinese sets that
  other languages show under Triplet Beat's name. `SET_NAMES` there corrects wrong names, each next to the
  wrong one, so a correction by TCGdex is kept.
- TCG Pocket (`DIGITAL_SERIES` in `js/config.js`) is left out everywhere.

Korean has 80 sets, of which 3 have a list of their own and 59 a copied one. Simplified Chinese has
41, and 1 with a list (December 2026).

## Copied card lists

TCGdex often names a set without listing its cards. If another language has that list,
`build-catalog` copies it (`tools/lib/copied.mjs`) and the app says so above the cards.

- German, French, Spanish, Italian and Portuguese take the English list.
- Korean, Thai and Indonesian take the main numbers of the Japanese list. They print fewer secret
  rares, so those are left out.
- Promo sets, TCG Pocket, `jumbo` and `rc` are skipped.

A copied row ends in the language it came from (`en`, `ja`). A name is translated only when it is a
Pokémon's, alone or with ex, GX, V and the like. Card ids are the language's own, so ticks stay when TCGdex adds the
real list, and the next build drops the copy. If the source stops listing over a tenth of the copied
sets, the copies stay. `node tools/build-catalog.mjs --copies` redoes only this part.

## Japanese cards

The list is built from [PokéWallet](https://pokewallet.io/) into `data/jp-cat/`: 485 sets and about
30,000 cards. **Keep PokéWallet's credit on the About page for as long as the list is published.**
PokéWallet's own ids stay in `data/jp-catalog/`, which git ignores.

The daily run reads new sets, sets whose size changed and the 40 read longest ago, about 45
requests. All sets together take 560, more than the free plan's 100 an hour, so answers are kept in
`tools/.cache/pokewallet/jp-sets/` and CI saves that folder between runs. Only a complete walk
replaces the committed files. If the cache is lost, the old list stays until a new walk is done,
which takes about six days. That cache holds PokéWallet's ids: it is never committed, but any
workflow in this repository could restore it, a pull request's included.

```bash
npm run build-jp-catalog                       # what is new or changed
node tools/build-jp-catalog.mjs --rotate 40    # and the 40 read longest ago, as CI does
node tools/build-jp-catalog.mjs --refresh      # everything
node tools/build-jp-catalog.mjs --emit-only    # rebuild from the local copy, no requests
```

**Ids stay stable.** Each build reads the published `sets.json` first. A published set keeps its key,
matched by name and code. A new set is left out when at least 70% of its cards repeat one that stays,
because PokéWallet lists some sets twice. The log names those.

**Rows that aren't plain cards.** PokéWallet files a version such as "(Mirror Holofoil)" as a row of
its own, and the app leaves those out. About 440 cards exist only as such a row, for example the
Delta Species cards of three sets; `jpCardRows` in `js/api/jp-model.js` shows them as cards.
Some 300 booster boxes and decks are listed as cards without a number; `isSealedProduct` recognises
them by name.

**Other lists.** `tools/jp-check.mjs` compares with TCGdex's Japanese list. Under 9,368 shared
numbers both name the same Pokémon, and under 7 they don't. With `--issue N` it adds the Pokémon
cards only TCGdex has. Trainer and Energy cards are left out, because the app shows none in Japanese.

A whole set PokéWallet lacks goes in `data/jp-extra.json`, with its name, key and date in
`EXTRA_SETS` (`tools/lib/jp-check.mjs`). There are six: Start Deck 100 Battle Collection from TCGdex, and
MP1, MEE, MEM, MEZ and MG from Limitless. When PokéWallet adds one with the same code it gets
the same key (`withExtraKeys`). If the code differs, set the key by hand first or the ticks are
lost from view.

## Versions of Japanese cards

`data/jp-versions.json` (6 KB) has the versions of 1,364 cards in 21 sets (2026-12-31). TCGdex's GraphQL
knows no Japanese cards, so `tools/build-jp-versions.mjs` asks for each card that may have versions, and
only for those not in the file yet: about 630 a week. The rules are in `tools/lib/jp-versions.mjs`.

A card gets versions only when two sources agree:

- **Reverse holos and patterns** (11 sets, from 2021 on): TCGdex's list equals the version rows PokéWallet
  has for that number, which are TCGplayer's products.
- **1st Edition and Unlimited** (10 sets, 2003 to 2006): TCGdex lists both, and TCGplayer sells both in that
  set. That was checked by hand, so the sets are named in `EDITION_SETS`.

The Pokémon has to be the same too. Every other card keeps one box. On 2026-12-31 these were left out:

- 111 holo rares from 2004 to 2006 that TCGdex has as normal cards.
- 30 cards of MEGA Dream ex where TCGdex doesn't name the pattern, or names another one.
- Sets where only TCGplayer has reverse holos, such as GX Ultra Shiny, Tag All Stars and Shiny Star V.
- The e-Card, VS and web sets, where the two disagree about Unlimited.

Ticks name a version, so a published card never loses one. `--all` asks for every card again and lists
those that differ now; change those by hand.

## Missing cards

Cards no source lists are rows in `data/overrides.json`:

```json
{ "lang": "en", "set": "swshp", "number": "SWSH020", "name": "Pikachu", "dexId": [25], "source": "<link>", "issue": 12 }
```

`set` is TCGdex's id, or for Japanese the key in `data/jp-cat/sets.json`. The number is written the way that
set writes its numbers. The app merges these last (`js/api/overrides-model.js`) and never replaces a
card a source lists. They have no scan, so they show a placeholder.

A set TCGdex doesn't have is also an entry in `js/api/added-sets.js`. Today those are McDonald's
Collection 2026, the three decks of Trading Card Game Classic, and the Alolan Sandslash and Alolan
Ninetales trainer kit.

**Reports.** The "Missing card" form starts `missing-card.yml`, which runs `tools/missing-card.mjs` when a
report is opened or edited. It checks that the set exists, that the number fits, that we don't have the card yet
and that the link is on an allowed site (`PROOF_HOSTS` in `tools/lib/overrides.mjs`). A good report
becomes a pull request from `missing-card/issue-N` that a person merges. Another one gets the label
`needs-info` and a comment saying what to fix.

The report is untrusted input. It reaches the script only as an environment variable, the job has
only the permissions it needs, and it never pushes to `main`. `tests/missing-card.test.mjs` checks
this. Pull requests made by the workflow don't start CI; that runs after the merge.

One setting is needed for the pull requests: **Settings → Actions → General → Workflow permissions →
Allow GitHub Actions to create and approve pull requests**.

Every day `tools/prune-overrides.mjs` removes rows a source now lists, and the report gets a comment.

```bash
node tools/missing-card.mjs --issue 12 --body-file body.md --out tmp/mc --dry-run
```

## Versions TCGdex lacks

`data/print-overrides.json` adds versions to English cards. TCGdex's own always win, so a row
steps aside once TCGdex has the version. We take from TCGplayer only that a version exists and its
finish; names and numbers are TCGdex's.

```json
{"lang":"en","card":"bw4-12","type":"normal","stamp":["pre-release","staff"],"source":"https://…","issue":24}
```

```bash
node tools/tcgcsv-probe.mjs                # first: save TCGplayer's list
node tools/jumbo-prints.mjs --issue 19     # rewrites the rows of issue 19
node tools/stamped-prints.mjs --issue 24   # rewrites the rows of issue 24
node tools/reverse-check.mjs
```

**Jumbo cards** (148 rows, issue 19). TCGdex files a jumbo card as a version of the normal one. The script
traces TCGplayer's jumbo products to the card they enlarge, by number, set size and name.

**Stamped cards** (1,968 rows, issue 24). TCGplayer often files these under the original's number, such
as "Arcanine - 12/99 (Prerelease) [Staff]". `tools/lib/stamped.mjs` turns the notes into TCGdex's stamp words.
If one note has no such word, the card is left out: half its stamps would be wrong. TCGdex sometimes
uses its own word for the same stamp (`set-logo` where TCGplayer says Prerelease, from Sword & Shield
on), and those count as the same version. For Worlds cards TCGdex is followed, because the two don't
always agree on the year.

About 25 TCGplayer groups aren't sets but product lines, such as Prize Pack and World Championship
Decks. `tools/lib/product-lines.mjs` says per line which TCGdex word applies. A line without one is
skipped: a word of our own would become a double the day TCGdex adds the real one.

A row that exists keeps its type, because people's ticks name it.

**Reverse holos.** TCGdex has none for most XY and Sun & Moon sets, so the app works them out from
the rarity (`REVERSE_GAP` in `js/api/variants.js`). `tools/reverse-check.mjs` compares those with
TCGplayer and writes the confirmed ones to `data/reverse-check.json`. The rest get a dashed outline.
On 2026-12-22 all 2,981 English ones were confirmed. A row with `"absent": true` takes away a version the app
worked out, never one TCGdex lists.

Where a source disagrees with TCGdex, the script writes it to `tools/conflicts.json`.

## Pictures

TCGdex's own scan comes first, then Limitless for Japanese. `img/` fills gaps, and `data/img-index.json` names the source
of each file.

**Japanese** (`img/jp/`, from PokéWallet). About 10,000 cards are in sets Limitless has no scans for. The files
are small, around 200×280 and 20 KB, about 220 MB together. Large scans would pass a
gigabyte, too much for GitHub Pages. A card that has a picture is never fetched again. One that
can't be used is marked `unavailable`; delete its line to try again.

```bash
node tools/build-images.mjs --all --dry-run    # what is still missing
node tools/build-images.mjs --all --max 1200   # about an hour's worth
```

It needs `data/jp-catalog/`, so run `build-jp-catalog` first. `--pokemon "A,B"` picks Pokémon.

**English** (`img/en/`, 1,105 files). From pokemon-tcg-data, and for 194 cards from Limitless. They are copied
because `images.pokemontcg.io`, which serves the first, may be retired. A picture is used only when
set, number and name agree. It needs Chrome or Edge to make the files; `CHROME_PATH` points to another one.

```bash
node tools/ptcg-data-probe.mjs --refresh
node tools/en-images.mjs --dry-run
node tools/en-images.mjs
```

## Pokémon, themes, cameos and looks

**`data/species.json`** has every Pokémon with its number, generation and names, from PokéAPI. It has no
Portuguese, so those names come from TCGdex's cards (`cardNames` in `tools/lib/species.mjs`). Answers
are cached, so a rerun fetches only new ones (`--refresh` for all). If one fails, nothing is written.
Names use a straight apostrophe, as TCGdex does.

**`data/themes.json`** has the English card ids per illustrator and per rarity. Common, Uncommon and TCG
Pocket are left out, and spellings of one name are joined. About 3% of the English cards have no
illustrator at the source. Who works in clay or crochet is a list made by hand, `STYLES` in
`js/api/themes-model.js`.

**`data/cameos.json`** says in which pictures a Pokémon appears: 1,475 cards for 696 Pokémon. It
comes from [RotomAmiti's public sheet](https://docs.google.com/spreadsheets/d/18nIkOgqQrHZTz0TrH_gL1e1nL1RcHiCmPF5finAjToY),
credited on the About page. The sheet has no licence, so remove the file if its maker asks. Rows
are matched by set, number and the start of the name; `npm run build-cameos -- --log` lists the ones that
fit no card. A master set stores `cameos: true`, and `allParts` in `js/api/themes-model.js` does the rest.

**`data/looks.json`** says which English and Japanese cards have the same picture. No source has that,
so `tools/build-looks.mjs` compares small copies (40 × 56 pixels) of the scans. Two cards of one
Pokémon are the same when the upper part matches for 0.80 or more, or 0.86 for a Pokémon with over 200
cards (`tools/lib/looks.mjs`). Mondays it compares only new cards. `npm run build-looks -- --all` redoes everything: about
50,000 scans and ten minutes the first time. It needs Chrome or Edge.

## Finding gaps

**Against the set's own size.** `build-data` ends with a line per language for every set whose list
is too short, and writes the numbers to `tools/coverage-report.md` (local). It costs no requests.

```
[coverage]   de: 13 set(s), 491 card(s) missing — basep -29, bw11 -9, …
```

*Missing* is a number up to the printed size without a card. *Short* means another language lists
more cards. *Duplicate* is one number twice. Japanese sizes are read from the numbers on the cards
(`001/011`), so promo sets can't be checked.

**Against TCGplayer.** On Mondays `tools/tcgcsv-probe.mjs` compares the English list with TCGplayer's,
through [TCGCSV](https://tcgcsv.com/)'s daily copy: about 225 requests, 150 ms apart. Groups are
matched to sets by name, date and cards. Known differences are in `tools/tcgcsv-baseline.json`, and
the log shows only new ones. It has set ids and numbers only; names are in the local report. On a 403 or 429 it
stops and tries again next Monday.

```bash
node tools/tcgcsv-probe.mjs --offline           # again, on saved answers
node tools/tcgcsv-probe.mjs --update-baseline   # after looking: these differences are known
```

**All gaps, ranked.** `npm run gap-report` writes `tools/gap-report.md`.

## Removing a source

If a source asks, or stops, take it out like this. Where the last column says nothing, the app needs no change:
it copes with a missing file. Take the source's credit off the About page and the README too. Removed files stay in
git's history unless that is rewritten.

| Source or feature | Delete | Also |
|---|---|---|
| PokéWallet's list | `data/jp-cat/`, `data/search/ja.json`, the workflow step | The app falls back to Bulbapedia |
| PokéWallet's pictures | `img/jp/` and every line with `"source":"pokewallet"` in `data/img-index.json`, the workflow step | |
| English pictures | `img/en/` and the `en/` lines in `data/img-index.json` | |
| TCGdex's lists | `data/cat/`, the workflow step | Run `npm run build-search`; Sets loses its fallback |
| Korean or Simplified Chinese | its folder in `data/cat/` | Set `hasSetsApi: false` for it in `js/config.js` |
| Copied lists | every `data/cat/*/copied.json` | Empty `COPY_FROM` in `tools/lib/copied.mjs`, and remove `copied` from `data/cat/index.json` |
| Versions of Japanese cards | `data/jp-versions.json`, the workflow step | Ticks are kept, and the cards have one box |
| Extra Japanese sets | `data/jp-extra.json` | Ticks are kept but not shown |
| Hand-added cards | `data/overrides.json`, the form, `missing-card.yml`, the prune steps | |
| Jumbo and stamped versions | `data/print-overrides.json` | Ticks are kept but not shown |
| Reverse holo check | `data/reverse-check.json` | The dashed outlines return |
| Weekly TCGplayer check | its workflow step, `tools/tcgcsv-baseline.json` | |
| PokéAPI | `data/species.json` | 357 Pokémon stay |
| Cameos | `data/cameos.json`, the workflow step | |
| Search | `data/search/`, the workflow step | Remove `initSearch()` from `js/main.js`, and its markup |
| Prices | | In `js/config.js`, set `DEFAULT_PRICE_CUR` to `'off'` and let `isValidPriceCur` accept only that. Remove the Prices setting and `preview-price` from `index.html` |
