# How it works

The app is a static site of plain ES modules: no framework, no build step, no runtime
dependencies. GitHub Pages serves the repository as it is. Where the card data comes from is in
[data.md](data.md).

## Files

```
index.html            markup; loads js/main.js
css/style.css         all styles
sw.js                 the app without internet
js/                   config, state, storage, main (boot and page switching)
  api/                data: the router, TCGdex, the files in data/, search, prices
  ui/                 a module per page and feature; *-model.js files don't touch the page
data/                 card lists and other data files, committed, rebuilt by a workflow
img/                  card pictures no public source serves
tools/                scripts that build data/ and img/, and tools/lib/ behind them
tests/                node:test, plus tests that scan the source for mistakes
.github/workflows/    ci.yml, refresh-data.yml (data), missing-card.yml (reports)
```

Start with `js/main.js`, `js/api/router.js` (where data comes from) and `js/ui/masterset.js` (the
largest page). A card in a list is `js/ui/tile.js` everywhere.

`state.printView` is the view: `off` (Just the card), `chips` (Stacked) or `tiles` (Split). It
decides what a click does (`onTiles` in `tile.js`) and what a page counts: cards in `off`, versions
in the other two (`printTotals` in `js/ui/prints-model.js`). `js/ui/hold.js` opens a card, by
right-click, menu key or hold. List is a separate switch, `state.listView`, and counts like the view
it is combined with. Home and the pages with all lists don't load versions, so they count cards.

All state is on one exported object, `state`, because a module can't reassign another module's
bindings. The markup calls functions with inline `onclick="fn()"`; `main.js` puts those on `window`.
`npm run check` finds a state key used without `state.` in front, which would only fail when that
line runs.

CI runs the check, lint, format check and tests on Node 24.

## Where data comes from at run time

Each kind of data has a first choice and a fallback:

| Data | First | Then |
|---|---|---|
| English cards in master sets and binders | `data/cat/en/` | `data/cards/`, then TCGdex live |
| Their versions | the Pokémon's file in `data/cards/` | TCGdex GraphQL, by name and Pokédex number |
| The cards of a set | TCGdex live | `data/cat/{lang}/`, also when TCGdex has no list |
| Set names, dates, symbols | `data/sets.json` | TCGdex live |
| Pokémon names and numbers | `data/species.json` | 357 species in `js/config.js` |
| Japanese cards | `data/jp-cat/` | `data/jp/`, then Bulbapedia live |
| Their versions | `data/jp-versions.json` | none |
| Prices | TCGdex live, when a card is looked at | none |

Cards and versions we add ourselves (`data/overrides.json`, `data/print-overrides.json`) are merged
in last. **Check for new cards** skips the English files and asks TCGdex. The list on the page and in
the cache stays until a whole new one is there: `js/api/refresh-model.js` decides that. A list that
lacks a Pokémon, or came without any set names, doesn't replace a whole one.

When TCGdex can't be asked for the versions, the cards are shown without them, a message says so, and
the list is marked: `noVersions` in the router's answer and in the saved list names the Pokémon. Every
visit shows such a list at once and asks again behind it. It keeps the versions an older list had, and
never replaces the whole list of another master set. A card TCGdex has no versions for is not marked.
The rules are in `js/api/versions-model.js`.

A Japanese card that isn't in `data/jp-versions.json` has no known versions and stays one box. If the
file can't be loaded, the same message says so.

Sets asks TCGdex first because that is one request and includes the versions, while the
files would mean loading a whole language.

## Which card belongs to a Pokémon

`js/api/match-model.js` has the one rule. A card counts when its name has the Pokémon as a
whole word ("Mewtwo" is not Mew's) or when TCGdex's Pokédex numbers for it include the Pokémon. The
numbers catch names the first rule can't read, such as "Nidoran ♀" and "Terapagos & Friends"
(Pikachu's too). Tag Team cards count for everyone on them. A name that is plainly another Pokémon's wins
over a wrong number: TCGdex numbers one Electrode as Gyarados.

A master set follows the English card list and shows a card in another language only when that
language has the set (`js/api/printed-model.js`). Where TCGdex lists cards without naming their set
in that language, the file has an exception. A card ticked before that check stays.

Asian sets are not translations of English ones. Chinese, Korean, Thai and Indonesian cards come
from those languages' own lists (`js/api/asian-source.js`), never from a copied one. TCGdex gives
them no Pokédex numbers, so `npm run build-search` works them out from the names and logs what it
can't place.

A card without a picture borrows the English one (German, French, Spanish, Italian, Portuguese) or the
Japanese one (Korean, Thai, Indonesian, Chinese). Asian promo sets don't, because each
language numbers its own. English Trading Card Game Classic stays empty: with Japanese pictures it
looked like a Japanese set.

## What the browser stores

Everything is in `localStorage`. `js/state.js` reads and writes it, and `js/config.js` has the names.

| List | Names |
|---|---|
| Sets | `tcgSetChk_v1`, `tcgSetChkPrints_v1`; joined galleries in `tcgSetGalleries_v1` |
| First master set | `tcgPokemon_v1`, `tcgFilter_v1`, `tcgChk_v1`, `tcgChkPrints_v1`, and `tcgMset_main` for name, illustrators and themes |
| Other master sets | `tcgMset_<id>`, `tcgMsetChk_<id>`, `tcgMsetPrints_<id>` |
| First binder, its cards | `tcgTMS_v1`, `tcgTMSPrints_v1`; name in `tcgBinder_main` |
| First binder, what you own | `tcgTMSOwned_v1`, `tcgTMSOwnedPrints_v1` |
| Other binders | `tcgBinder_<id>`, `tcgBinderPick_<id>`, `tcgBinderPickPrints_<id>`, `tcgBinderChk_<id>`, `tcgBinderPrints_<id>` |

The first ones keep the names from when there could be only one, so nobody's ticks had to move. In
the code a binder is often `tms`. Read ticks through `msetTicks(id)` and `binderTicks(id)`; they work
whether the list is open or not.

A card's id is language, set and number: `EN_sv03.5-006`. Japanese ones are `JP_{set}_{number}`
(`js/api/jp-model.js`). Older Japanese ids are moved once at start (`js/ui/jp-migrate.js`), and an id
that can't be placed for certain is kept.

A backup holds every list and setting; one with binders is version 4. Restoring an older backup
removes the lists it doesn't have, and says so first. If one list in it is damaged, that whole
collection is left out and stays as it is on the device. A device that has nothing of it gets the
part that can be read. `js/ui/import-model.js` has the rules.

A tick list that doesn't fit in storage stays in memory, and is saved again after the next change that
is saved, when a list is deleted, when another tab changes something, and when the page is hidden or
closed. A backup has those ticks too. If the browser blocks storage from the start, the app runs in
memory and says that nothing is saved (`isBlocked` in `js/storage.js`).

A shared link to a master set adds it beside your own. It holds 250 Pokémon at most (`LINK_POKES`),
because each one costs two requests when the link is opened.

## Galleries

`GALLERIES` in `js/ui/setmode-model.js` says which nine sets have a gallery that TCGdex lists apart.
Nothing in the data links them. Joining one only changes what is shown and counted: the ids and
the ticks stay the same.

## Search

`data/search/{lang}.json` has the name and number of every card. The app loads only the languages a
search needs, at the first search. Matching and ranking are in `js/api/search-model.js`.

The files are rebuilt on Mondays, so a new card can be missing and a removed one can still be
found. Before search stores a tick, `js/api/still-listed.js` looks in the list the page itself
shows. If the card isn't there, or the list can't be loaded, nothing is stored and the result says
why. What the button of a result does is in `js/ui/search-ticks.js`. After changing `data/cat/` or
`data/jp-cat/`, run `npm run build-search`. Cards in `data/overrides.json` need no rebuild.

## Prices

`js/api/prices.js` asks TCGdex for one card when someone looks at it. The answer has both markets,
so switching currency costs nothing. It stays in memory for an hour and is stored nowhere.
`js/api/prices-model.js` decides which figure belongs to which version:

- People choose the lowest offer, the trend or the 30-day average (`KINDS`). The trend is the
  standard. An average stands in for a missing trend, and the trend for a missing 30-day average.
  TCGplayer has the lowest offer and its market price.
- Some Cardmarket trends are wrong: €0.02 for a card that sells for €200. A trend at least 10 times
  below each of the averages over 1, 7 and 30 days counts as no price, and the 7-day average is shown
  instead. The note under the price then says "7 days". On 2026-12-31 that was 26 of 3,048 trends.
- Cardmarket sells a normal card and its reverse holo as one product. The plain figures are the
  card's, the `-holo` ones the reverse's. A patterned reverse is a product of its own.
- A version without a product has no price. It never gets the card's.
- A Japanese card is found by set code and number, only when one set has that code. On 2026-12-23
  that was about 10,300 of 31,600 cards. In a sample of 240, 169 had a Pokédex number to check and
  168 agreed.
- TCGdex has no price per condition or grade, so the app estimates none. Pressing a price in the large
  card (`js/ui/price-check.js`) shows the other figures and links to Cardmarket, TCGplayer and eBay.
  The rules are in `js/api/price-check-model.js`. Nothing of it is stored.
- Chinese, Korean, Thai and Indonesian cards are looked up in their own set. Only some have prices.

The total above a list (`js/ui/price-panel.js`) reads every card of it, six at a time, because TCGdex
has no price list per set. Above 300 cards it waits for a click, and it stops after ten failures.
Prices are not stored in `data/`: neither market's terms could be read, and it would take a
request per card every week.

## Without internet

`sw.js` is a service worker. With internet it passes on what the site answers. Without, or when an
answer takes too long, it uses its copy:

- **The app**: `index.html` and everything it loads, saved as one whole version, so old and new
  scripts never mix.
- **`data/`**: by the hashes in `data/offline.json`, so only changed files are fetched again.
  Run `npm run build-offline` after adding or removing a data file; a test checks the names.
- **Pictures** from TCGdex and `img/`: the last 4,000 looked at. Limitless doesn't let a page read
  its pictures, and an unreadable copy takes megabytes of the quota, so those aren't saved.

A picture that got no answer is not remembered as missing. To try it: open the app, wait for the
line in Settings, stop the server and reload.

An installed app takes the colours of the phone's bars from its manifest. `manifest/` has one for
each theme; run `node tools/build-manifests.mjs` after changing a page background.

## Deploying

Push to `main`. In the repository, **Settings → Pages** must be set to deploy from the branch
`main`, folder `/ (root)`. The site is then at `https://<user>.github.io/<repo>/`. The only thing
that runs on a server is the workflow that rebuilds `data/` and `img/`.
