# 🌰 Pokémon TCG Collection Tracker

Keep track of the Pokémon cards you own: one set, every card of your favourite Pokémon, or a
binder you put together yourself. It's free, it runs in your browser and there is no account.

**[Open the app](https://silencx.github.io/Tcg-Collection-Tracker/)**

![The set 151 in the app: owned cards are in colour, missing ones are grey](docs/images/set.jpg)

## What you can collect

- **Sets**: one expansion in one language, every card in it, secret cards included.
- **Master sets**: every card of a Pokémon, an illustrator or a theme such as Radiant, across all
  sets and in the languages you choose.
- **Binders**: cards you pick one by one, for a trade binder or a wish list.

You can have several master sets and binders. Each list has its own ticks: a card you tick in a
binder stays unticked in your master set.

If you like, the app also tracks which versions of a card you have, such as normal and reverse
holo. It shows current prices from Cardmarket or TCGplayer, prints checklists for a trade day, and
works without internet once it has saved itself.

<table>
<tr>
<td width="66%"><img src="docs/images/card.jpg" alt="A card opened large, with a tick and a price for each of its versions"></td>
<td><img src="docs/images/phone.jpg" alt="Home on a phone, with the next missing cards of a set"></td>
</tr>
</table>

The [guide](docs/guide.md) explains the parts that need explaining.

## Before you start

**Make backups.** Your ticks live in your browser and nowhere else. Clear its data and they are
gone. The gear at the top has **Back up, move or share**, which saves everything in one file. You
use the same file to move to another phone or computer.

**Some languages have gaps.** English, German, French, Spanish, Italian, Portuguese and Japanese
are the most complete. Traditional Chinese, Thai and Indonesian often lack pictures, and Korean
and Simplified Chinese lack most of their card lists. The app shows what its sources have.

**A card is missing?** [Report it](https://github.com/Silencx/Tcg-Collection-Tracker/issues/new?template=missing-card.yml)
with a link that shows it exists. A bot checks the report and prepares the change.

## Run it yourself

The app is plain HTML, CSS and JavaScript, with no build step and no dependencies. It does need a
web server, because browsers don't load modules from `file://`.

```bash
npm run dev      # then open http://localhost:8000
npm test         # the tests, Node only
npm run check    # syntax and a scan for a common mistake
```

`dev.sh` and `dev.bat` start the same server. For the linter and the formatter, run
`npm install --ignore-scripts` once, then `npm run lint` and `npm run format`.

| Read | For |
|---|---|
| [How it works](docs/how-it-works.md) | the code, storage, prices, search and offline use |
| [Card data](docs/data.md) | where every list and picture comes from, and how to rebuild or remove it |
| [Style rules](docs/style-rules.md) | the app's wording, and where a control goes |
| [Design language](docs/design-language.md) | the look, compared with DexTCG |
| [Card coverage plan](docs/card-coverage-plan.md), [data source plan](docs/data-source-plan.md) | what was done to fill the gaps, and what is open |

## Credits

- [TCGdex](https://www.tcgdex.net/): most card lists, set details, versions, pictures and prices
- [PokéWallet](https://pokewallet.io/): the Japanese card list and some Japanese pictures
- [Limitless TCG](https://limitlesstcg.com/): Japanese pictures, some English ones, and a few
  Japanese products
- [Bulbapedia](https://bulbapedia.bulbagarden.net/): Japanese cards the other lists lack
- [pokemon-tcg-data](https://github.com/PokemonTCG/pokemon-tcg-data): English pictures TCGdex lacks
- [PokéAPI](https://pokeapi.co/): Pokémon names and numbers
- [RotomAmiti's Cameo Pokémon Card Database](https://docs.google.com/spreadsheets/d/18nIkOgqQrHZTz0TrH_gL1e1nL1RcHiCmPF5finAjToY):
  which Pokémon appear in the picture of another one's card
- [TCGplayer](https://www.tcgplayer.com/), through [TCGCSV](https://tcgcsv.com/): jumbo and stamped
  cards, and a weekly check of the English list
- [Cardmarket](https://www.cardmarket.com/) and TCGplayer, through TCGdex: prices
- Collectors who reported a missing card

[MIT licence](LICENSE). This project is not affiliated with, endorsed by or sponsored by
Nintendo, The Pokémon Company or The Pokémon Company International.
