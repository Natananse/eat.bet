# One wallet, one verifiable round

A coin has 100 minor units. The initial 1,000 play coins are stored as the integer 100,000. A bet is a debit. A winning payout is a **gross** return, including the stake. Adding the stake back separately credits it twice.

## Who can change the balance?

1. Opening `GET /api/v2/originals/wallet` without a recognized guest cookie creates a SQLite wallet and grants 100,000 units. One random `eatbet_guest_v2` cookie identifies the guest across all four games. The browser sends it automatically. The server marks it HttpOnly and SameSite=Strict, scopes it to the v2 originals path, and adds Secure on HTTPS. The JSON response also contains a public `walletId`. The browser uses that ID to group receipts and recognize a change of guest. Only the cookie authenticates requests. [HTTP routes and cookie settings](../server/http.mjs)
2. The browser requests a commitment and retains its ID, seed hash and nonce before sending the wager. The server keeps the seed private until settlement.
3. Starting a round sends the stake, client seed, game settings and a unique request ID. The server uses one SQLite write transaction for accepting the round and debiting its stake. Insufficient funds or a failed write rolls back both. Dice and Plinko settle immediately in the same transaction. Mines and Crash can hold simultaneous active rounds against the remaining balance.
4. The server calculates the gross return. When a round finishes, marking its completion and recording the payout succeed or roll back together. A lost response can be retried with the same request ID and parameters. The server returns the round's current state and balance, and the second attempt cannot create another transfer. Loading the wallet also settles a Crash flight whose server deadline has passed.
5. **Reset wallet** posts the difference required to return the balance to 1,000 play coins. It refuses a new reset while a round is active. Retrying a completed reset leaves later wagers and payouts intact. The guest's completed proofs remain available. [Wallet and settlement](../server/guest-wallet.mjs) · [Concurrent requests and failure recovery tests](../server/guest-wallet.test.mjs)

### Check the journal

Each row in `original_wallet_transfers` holds one amount in minor units, one source account and one destination. A unique event key per guest identifies the opening grant, each round's stake and payout, or a reset request. The database rejects updates and deletes on the journal. The `original_wallet_postings` view negates the amount for the source and adds it for the destination. A zero-payout loss has two zero-valued legs. This read-only query should return zero rows in the arcade database.

```sql
SELECT seq
FROM original_wallet_postings
GROUP BY seq
HAVING COUNT(*) <> 2 OR SUM(delta_minor) <> 0;
```

Balancing the legs checks arithmetic. Reconciliation also checks that each guest's recorded balance agrees with their player-account postings and that each completed round has exactly one stake and payout, including a zero payout on a loss. A database administrator can change the schema or restore older data. The journal provides local accounting evidence. [Ledger schema](../server/guest-wallet.mjs) · [Reconciliation tests](../server/guest-wallet.test.mjs)

## Work a Dice example

Start with 1,000 coins, stake 10, choose **Under 46** and use the following public test values. This seed is deliberately public so two people can get the same result. A live game generates a fresh private seed.

| Input | Exact value |
|---|---|
| Server seed (UTF-8 text) | `0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef` |
| Displayed SHA-256 commitment | `a8ae6e6ee929abea3afcfc5258c8ccd6f85273e0d4626d26c7279f3250f77c8e` |
| Client seed | `test-seed:☕` |
| Nonce and first block | 5 and 0 |
| Exact UTF-8 block message | `["eat.bet/dice/v1","test-seed:☕",5,0]` |
| HMAC-SHA256 digest | `cdfecf1caa00578a16dcdd65b3c77f161dd90dbffa418c272066dd673cefda0e` |

The first four digest bytes, `cd fe cf 1c`, represent 3,456,028,444 in big-endian order. This is below the acceptance limit of 4,294,967,200. The roll is `1 + (3456028444 % 100) = 45`. Forty-five outcomes win out of 100. The server returns `floor(1000 × 100 / 45) = 2222` minor units.

| Movement | Change to guest | Guest balance |
|---|---:|---:|
| Opening grant | +1,000.00 | 1,000.00 |
| Stake | −10.00 | 990.00 |
| Gross winning return | +22.22 | **1,012.22** |

The player's net gain is 12.22 coins. A losing roll would finish at 990.00. In the journal the counterparty has the opposite movement for each transfer, so the sum of the two legs is zero.

### Reproduce it without the interface

From the casino app directory, this command uses only Node's standard crypto library. Compact JSON and the UTF-8 bytes of the 64-character server seed string are part of the format. Decoding that string into 32 raw key bytes changes the digest.

```sh
node --input-type=module <<'JS'
import { createHash, createHmac } from 'node:crypto';
const seed = '0123456789abcdef'.repeat(4);
const commit = createHash('sha256').update(seed, 'utf8').digest('hex');
const message = JSON.stringify(['eat.bet/dice/v1', 'test-seed:☕', 5, 0]);
const block = createHmac('sha256', seed).update(message, 'utf8').digest();
const word = block.readUInt32BE(0);
console.log(commit, block.toString('hex'), word, 1 + word % 100);
JS
```

This abbreviated example uses a known accepted word. The actual sampler skips rejected words and requests another HMAC block when needed. The domain identifies the game. The nonce identifies successive commitments for the same guest and game. The block counter allows one round to consume more bytes. [HMAC encoding](../shared/fair-rng.mjs) · [Outcome mapping](../shared/arcade-math.mjs)

## What the Verify button proves

A match says the revealed seed hashes to the earlier commitment and the published rules reproduce the recorded outcome and payout. Changing one letter in the client seed changes the HMAC message. Changing a displayed roll without changing the proof makes verification fail. A locally retained pre-bet receipt lets the player check what was actually presented. For Crash, recorded server times remain an input to settlement. A matching seed alone cannot prove network arrival time, database integrity or the operator's conduct.

## Migrating an older browser

Earlier versions stored the balance, pending actions and up to ten completed proofs per game in `eatbet.originals.wallet.v1`. The old server stored Mines outcomes under one guest cookie and the other three games under another. Independent local credits and resets prevent reconstructing the old balance solely from those game records.

The browser finishes outstanding legacy commands under their original credentials before opening the v2 wallet. Legacy routes can consume a commitment issued before migration or finish its round. They reject new commitments. The new server wallet starts at 1,000 coins and imports no browser balance. Its snapshot supplies pending commitments, active rounds and the ten latest completed proofs for each game. The browser displays up to ten additional archived legacy proofs per game from its original storage. The archive is read-only evidence of earlier play. [Browser migration and retained proofs](../src/originals/wallet-store.ts) · [Migration tests](../server/server-wallet-client.test.mjs)

Clearing the old browser data can erase the archive. Losing the original legacy cookies can prevent a pending legacy round from being recovered. Clearing the v2 guest cookie loses access to that anonymous server wallet. The next wallet request creates a new guest with its own balance and history. Phone-account login and the public `walletId` cannot recover a lost guest credential.
