# Build a play-coin arcade from scratch

Build one vertical slice before adding games. Dice is a good first slice: one click has one terminal outcome, so you can follow it from a button through the database to a verifiable receipt.

| Step | Build and check | Common mistake |
|---:|---|---|
| 1 | Write the rules in examples. With Under 46, 45 wins and 46 loses. Decide whether payouts include the stake and express amounts in integer hundredths. | Using decimal floating-point balances or counting a tied roll as a win. |
| 2 | Implement pure outcome and payout functions. Enumerate all 100 Dice rolls, compare winning counts and payout flooring with hand calculations. | Using a simulation to stand in for an exact probability calculation. |
| 3 | Give the local Node server a SQLite database. Create one wallet per guest, an idempotent opening grant, and balanced transfers. Prove that a retry of the grant retains the same balance. | Trusting a balance, owner ID or payout sent by JavaScript. |
| 4 | Implement commitment and reveal. Persist the private seed, send only hash, ID and nonce, then accept the client seed and stake. Share versioned mapping functions with a browser verifier. Run a published vector in a second implementation. | Revealing the seed early, hashing a different byte encoding, or using modulo on biased input. |
| 5 | Make start-and-settle one transaction for Dice. Use the original request ID on network retry and reject conflicting payloads. Exercise one database from two connections. | Debiting in one write and returning the payout in a later unprotected write. |
| 6 | Add a typed registry, an in-house launch adapter, and one game screen. The browser renders the balance returned by the server. Save a pending command before sending it and resume after a refresh. | Generating another request ID after an ambiguous timeout. The first command may already have committed. |
| 7 | Add Mines. Model committed, active, lost and cashed-out states. Test a repeated reveal, the final safe tile, and a cashout after loss. Settle each round once. | Deriving a fresh board on every reveal, or crediting a second time on replay. |
| 8 | Add Crash with a server clock and a rendering-only animation. Exercise a suspended tab, instant bust and a cashout at the exact deadline. | Accepting the multiplier or timestamp printed by the player's canvas. |
| 9 | Add Plinko. Derive one eight-bit path, map it to a bin, settle at its risk-specific multiplier, then animate that exact path. Enumerate 256 paths per risk. | Drawing a second outcome for the animation or treating all nine bins as equally likely. |
| 10 | Build the lobby and wallet with shared theme tokens, descriptive buttons, visible focus, touch targets, reduced motion and mobile layouts. Use a keyboard to select a game, play, verify and return. | Encoding selection or losses through color alone, or hiding a dev feature only through CSS while shipping its routes/data. |
| 11 | Test persistence and migrations. Drop a response, reopen the same database, race two tabs, attempt an overdraw and retry a terminal command. Use a separate database and browser profile for fixtures. | Importing a browser-controlled balance as authoritative or deploying a schema change that strands active rounds. |
| 12 | Measure return with known seeds and large trial counts. Compare the observation and its sampling interval to the theoretical value for that stake, risk and strategy. | Claiming one measured percentage applies to every cashout strategy, or that a local test certifies a live product. |

## First debugging exercise

Start with 1,000 coins. Reproduce the ten-coin Under 46 example, close the tab after sending the wager and reopen it. Check the same round ID, one stake debit, one gross credit and a balance of 1,012.22. Real play uses a random server seed, so use the published vector through the test fixture for this exact example. Next replay it with a changed roll and confirm verification fails. [Worked example](WALLET_AND_FAIRNESS.md)

## Where to go next

Read the [architecture diagram](ARCHITECTURE.md) alongside the source. Use the [game guides](games/mines.md) for exact rules and the [readiness report](REAL_MONEY_READINESS.md) to see which operational and legal questions remain outside a local virtual-coin prototype.
