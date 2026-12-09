# eat.bet original arcade

The lobby combines the public Cassa catalog with four playable originals at `/games/mines`, `/games/crash`, `/games/dice` and `/games/plinko`. Guests start with 1,000 virtual coins in this browser. The studio catalog preserves the source IDs, titles, provider labels and all 15 public categories. “Playable” lists titles with an embedded demo. Other studio titles display “Catalog only”.

## Local preview

Use Node 22.13 or later. Run `npm ci`, `npm run build`, then `npm start` for the local app on port 4173. Development uses `npm run dev`. The Node server and the Vite development middleware both implement the originals API. Gameplay requires one of those backends. Static-only hosting serves the interface.

## Registry and providers

`src/originals/games.ts` defines the IDs, titles, provider names, thumbnail paths, routes and publication status. `GameProvider.launchGame(gameId)` in `src/originals/providers.ts` resolves an available title to its local player route. `studioCatalog.ts` reads the saved Cassa snapshot. The studio adapter permits only published demo launchers in `shared/game-frames.mjs`. Its iframe runs on a local player route with popup and top-navigation restrictions. Studio sessions use their own practice credits.

## Virtual wallet and original games

`src/originals/wallet.ts` exports `getBalance`, `placeBet`, `creditWin` and `reset`. The public amounts are coins, and stored amounts use integer hundredths. Write operations are asynchronous. Bets and credits take a transaction ID so callers can safely retry. Each original reserves its stake together with its pending round request, verifies settlement before crediting, and saves its latest ten round proofs. Reset restores 1,000 coins after the current round finishes. Coins and history belong to the browser profile and origin.

The player chooses 1–24 mines on a 25-tile grid. Each safe pick increases the gross payout multiplier. All safe tiles revealed ends the round with automatic cashout. A mine pays zero. Payouts are rounded down to the nearest hundredth of a coin.

Crash uses the server clock to grow its multiplier until the committed crash point. Dice rolls a whole number from 1 to 100 against a strict over/under target. Plinko uses eight seed-derived left/right decisions and the chosen risk table to determine a bin and payout.

## Verifying a round

1. Before the wager, the server returns a commitment ID, a nonce and the SHA-256 hash of a new 32-byte random server seed encoded as lowercase hex. The browser saves this receipt. The seed stays on the server until settlement.
2. The player supplies a client seed. The server uses the UTF-8 server seed string as an HMAC-SHA256 key. Each input message is the UTF-8 encoding of the JSON array `["eat.bet/mines/v1", clientSeed, nonce, block]`, with block numbers starting at zero.
3. A Fisher–Yates shuffle consumes unsigned big-endian 32-bit words from that stream. Rejection sampling keeps all tile choices equally likely. The first selected tiles form the mine layout.
4. After settlement, **Verify round** checks the revealed seed against the saved commitment, reconstructs the board and checks the result and payout. Verification runs in the browser. The server retains commitments and retry receipts in SQLite, scoped to an anonymous HttpOnly session.

Crash, Dice and Plinko use the same seed commitment scheme with their own game domains. The browser replays the HMAC stream and checks each result against the settings and saved commitment. Crash also checks the payout against the server’s recorded settlement time.

## Artwork

The four locally bundled WebP thumbnails in `arcade-public/originals/` were made with the built-in ImageGen tool. The shared art direction was a dark, low-poly arcade scene with studio lighting, without text or branding. The prompts called for emerald crystals on black geode stone (Mines), an orange rocket and glowing trail (Crash), two floating blue glass dice (Dice), and a gold ball over a plum pegboard (Plinko). The studio catalog uses 32 original illustrations bundled in two local WebP atlases. Source cover images are excluded from the client assets.

## Checks

Run `npm run typecheck`, `npm test`, `npm run build` and `npm run test:sites`. With Chrome installed, run `npm --prefix catalog ci` followed by `node --test catalog/onsite-play.test.mjs` for the desktop and mobile flows. Browser tests use a temporary database and fresh profiles.
