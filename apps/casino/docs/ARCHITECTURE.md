# How eat.bet works

eat.bet is a local play-coin arcade with four games. The page chooses what to render. The server owns the secrets, decides the outcome and accounts for each new virtual round. Player actions, including cashing out of a flight, stay on the local game's route.

## Find the code

| Location in the casino app | Responsibility |
|---|---|
| `src/main.jsx`, `src/originals/Arcade.tsx` | Mount React, handle local navigation, show the featured game, game library and wallet |
| `src/originals/games.ts`, `providers.ts` | Describe each original, resolve its launch route and player component |
| `src/originals/theme.css` | Blue Hour palette, fonts and shared visual roles. Both controls and Canvas use these tokens |
| `src/originals/Mines.tsx`, `Crash.tsx`, `Dice.tsx`, `Plinko.tsx` | Input, playfield, animation, accessible results, history and proof controls |
| `src/originals/RoundScreen.tsx` | Common bet controls, history and verifier for Crash, Dice and Plinko. Mines has its own multi-move board |
| `src/originals/wallet.ts`, `src/api.js` | Coordinate browser state and HTTP actions, recover interrupted requests and update subscribers |
| `server/http.mjs` and [the SQLite wallet](../server/guest-wallet.mjs) | Parse requests, scope the guest, validate commands and commit accounting with the round |
| `server/original-mines.mjs`, `server/arcade-rounds.mjs` | Own hidden seeds, moves, round state, settlement times and idempotent action results |
| `shared/fair-rng.mjs`, `shared/mines.mjs`, `shared/arcade-math.mjs` | Encode the HMAC stream, map bytes to outcomes, calculate payouts and verify proofs |
| `arcade-public/`, `catalog/` | Local artwork and fonts; separate studio snapshot and browser tests. Studio demos require an explicit development flag |
| `server/*.test.mjs`, `scripts/simulate-rtp.mjs` | Persistence, migration, session and math checks; reproducible outcome simulations |
| `vite.config.mjs`, `server/start.mjs`, `worker/` | Development middleware, local production preview and Sites static-shell packaging respectively |

## Trace one click

```mermaid
sequenceDiagram
    actor Player
    participant UI as Lobby and Dice screen
    participant Client as Browser wallet coordinator
    participant API as Local Node API
    participant DB as SQLite
    Player->>UI: Open the Dice card
    UI->>Client: Load game and guest wallet
    Client->>API: Request a commitment
    API->>DB: Store private seed and nonce
    API-->>UI: Commitment ID, public hash, nonce
    Player->>UI: Set stake, threshold and client seed
    Client->>API: Start with request ID and settings
    API->>DB: Lock, validate funds, debit, settle and post gross payout
    DB-->>API: Commit round and coin movements together
    API-->>Client: Terminal round and authoritative wallet state
    Client-->>UI: Update header balance and history
    Player->>UI: Verify round
    UI->>UI: Hash revealed seed, replay HMAC, compare result and payout
```

The featured **Play** button and the game cards each resolve the selected ID via the provider and open its local route. An original requires no studio frame. In development the studio adapter can launch an eligible third-party practice session; its separate credits cannot fund originals.

Dice and Plinko finish at start. Mines instead moves from *committed* to *active*, with safe reveals increasing the claimable payout. Hitting a mine or taking the return ends the round. Crash compares authoritative time with the committed bust point when polled or when a cashout arrives. A tab can sleep through the end. The next server read resolves a due flight before the wallet is displayed. See [Mines](games/mines.md), [Crash](games/crash.md), [Dice](games/dice.md) and [Plinko](games/plinko.md) for the exact rules.

## What changed in the server-wallet migration

| Previously | Now | Reason |
|---|---|---|
| A browser record held the spendable balance for all four games. | SQLite holds the guest balance, a transfer journal and the rounds it funds. | Two tabs can spend from the same balance safely, and editing browser storage cannot mint coins. |
| The server already generated Mines layouts, Crash points, Dice rolls and Plinko paths. The browser accounted for the resulting stake and return. | The same outcome engines run inside the server wallet's transaction. | A failed write or retry must leave the round and its coin movements consistent. |
| Reloading depended on the browser's stored round. | The server returns open rounds and recent history. The browser retains pending request IDs and the commitments it observed before betting. | A lost response is safe to replay and the player can independently check the receipt after settlement. |
| Older profiles used two guest cookies and could reset their local balance. | A legacy round can finish first. One new guest cookie covers all four games, starting at 1,000 coins. Previous proofs remain available in the original profile. | The server cannot substantiate an old local balance from historical outcomes alone. |

## What a retry means

A lost HTTP response does not tell the browser whether SQLite committed. Reuse the original request ID and payload. Two different wagers require two different IDs. Check ownership before returning a recorded response. Independently guard the underlying round transition so another request ID cannot settle a finished round twice.

A browser may cache a pending command, the commitment it actually saw and old proofs. Those records help the player resume and verify. Available funds and accepted moves come from the server. The optional phone login has its own cookie and lifetime. Recovering a guest wallet requires its guest cookie and its original server database.

## Run it locally

From `apps/casino`, use `npm ci`, `npm run build`, then `npm start` for the Node preview on port 4173. For development use `npm run dev`. Both entry points mount the game API. Set `EATBET_DB` to an isolated SQLite path for test data. The default is under `$XDG_STATE_HOME/eat-bet/test-wallet.sqlite`, falling back to `~/.local/state`. Seed material makes this file private. The static Sites package contains the interface; real game actions require the Node/SQLite API.

Read [Wallet and fairness](WALLET_AND_FAIRNESS.md) for a round you can reproduce by hand, and [Build from scratch](BUILD_FROM_SCRATCH.md) for an implementation sequence.
