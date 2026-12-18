# eat.bet original arcade

Play Mines, Crash, Dice and Plinko in the same tab with one wallet of virtual coins. The Blue Hour lobby features an original crystal cavern, four playable game posters, and shelves for your recent games and favourites. Guests can play without registering.

## Run locally

Use Node 22.13 or later. From this directory, run `npm ci`, `npm run build`, then `npm start`. Open [the local arcade](http://127.0.0.1:4173/). For live development run `npm run dev`. Both servers implement the originals API. Static files alone can display the lobby but game actions require the Node server and SQLite.

The optional studio catalog is disabled by default. Use `SHOW_STUDIO_DEMOS=true npm run dev` and visit `/dev/studios` to inspect the saved catalog and its available embedded demos during development. A production build always uses the originals-only lobby.

### Virtual football

Choose **Studio** in the development lobby, then **Virtual football** in the category menu. You can also open `/games/category/virtual-football` or search for a provider. The two demo cards use the same controls as the other Studio games.

- [Sportradar (Playradar)](https://demo.playradar.com/virtual) opens the leagues and cups catalog.
- [GoldenRace](https://virtual-games.virtustec.com/demo/) opens its mobile or desktop demo. Choose **Football** to see the matches.

Only the selected demo loads. **Back to games** closes it and returns to the filtered grid. If a provider blocks embedded play, use **Open in new tab**.

These previews use the providers’ public demo sites without API keys. Playradar can label games “Real Play” within its demo site. The app sends neither player credentials nor play coins to either provider. No odds feed, settlement API or real-money account is connected.

## How the arcade works

- The [in-house registry](src/originals/games.ts) defines titles, statuses and local player routes. [Game providers](src/originals/providers.ts) resolve a launch. The [theme](src/originals/theme.css) controls the palette, typography, corner radii, shadows and glows.
- A new anonymous server wallet starts at 1,000 play coins. The server records each stake and gross payout in integer hundredths. Reset restores the starting balance after open rounds settle. Keep the guest cookie and the database to retain access to that wallet.
- An existing browser with an unfinished round can settle it under its original identity. Its prior proofs remain in that browser. Its old balance is never imported as server funds.
- Each wager has a seed commitment. After settlement, the player can use the browser's **Verify round** control to reproduce the outcome and payout.

## Guides

[Architecture and request flow](docs/ARCHITECTURE.md) · [Wallet and a worked fairness proof](docs/WALLET_AND_FAIRNESS.md) · [Build from scratch](docs/BUILD_FROM_SCRATCH.md) · [Real-money readiness review](docs/REAL_MONEY_READINESS.md)

Game rules and math are documented for [Mines](docs/games/mines.md), [Crash](docs/games/crash.md), [Dice](docs/games/dice.md) and [Plinko](docs/games/plinko.md).

## Checks

Run `npm run typecheck`, `npm test`, `npm run build` and `npm run test:sites`. For desktop and mobile browser checks install Chrome and run `npm --prefix catalog ci` followed by `node --test catalog/onsite-play.test.mjs`. These tests use a temporary SQLite database and fresh browser profiles. Run `node scripts/simulate-rtp.mjs` to reproduce the one-million-round sample for each original.
