# Dice

Choose **Over** or **Under**, an integer target from 2 to 99, and a whole-coin stake. The game generates an integer roll from 1 to 100. Over wins strictly above the target. Under wins strictly below it. Rolling the target loses in both directions.

## Count the winning rolls

For target `t`, Over has `w = 100 − t` winning faces. Under has `w = t − 1`. A roll wins with probability `w/100`. At stake `S` in minor units (100 per coin), the unrounded gross multiplier is `100/w`. A win returns `floor(100 × S / w)` minor units, including the stake. A loss returns zero.

For **Over 63**, rolls 64–100 give 37 winning faces. A ten-coin stake returns 27.02 coins on a win, for a net gain of 17.02. Expected return is `0.37 × 27.02 / 10 = 99.974%`. The house edge is 0.026%. The full formula for any setting is `RTP = (w/100) × floor(100 × S / w) / S`. Its only deduction from even expected value is flooring the gross payout to the minor unit.

## Follow a roll

1. Read the server's commitment ID, SHA-256 hash and nonce before betting. Save the receipt and choose your client seed, direction, threshold and stake.
2. Start consumes the commitment and settles the roll in one server transaction. The response contains the round ID, settings, roll, payout and revealed server seed. The animation displays that recorded roll.
3. If the response is interrupted, reuse the request ID and original payload. The server can return the original receipt. Reading the round ID retrieves its settled state.
4. Open the history entry and choose **Verify round**. The verifier reproduces the commitment, roll and payout, and checks that this instant game settled at its start time.

## Reproduce a roll

The server seed is 32 random bytes rendered as 64 lowercase hex characters. SHA-256 hashes the UTF-8 text of the hex seed. Compare the digest with your pre-bet receipt, then use the same text bytes as the HMAC-SHA256 key. The UTF-8 message for each block comes from compact JSON.

```js
JSON.stringify(["eat.bet/dice/v1", clientSeed, nonce, block])
```

Beginning at block zero, read unsigned 32-bit big-endian words. Accept the first word below 4,294,967,200 and compute `1 + word mod 100`. The 96 excluded values would otherwise give the first 96 faces one extra possible input each. If every word in a block is rejected, increment the block counter. The public seed `0123456789abcdef` repeated four times, client seed `test-seed:☕` and nonce 5 produce a roll of **45**.

## Repeat the trial

From the casino app directory run `node scripts/simulate-rtp.mjs --game dice --rounds 1000000`. The baseline uses Over 63, ten coins, the public seed above, client seed `readiness-rtp-v1` and nonces 0–999,999. It first checks all 100 possible rolls against the formula. The measured run produced **369,960 wins** and **99.963192% RTP**, with a nominal 95% Monte Carlo half-width of **0.255679 percentage points**. The half-width is 1.96 times the sample standard error of gross return, treating the HMAC draws as pseudorandom trials. Rerunning with identical parameters gives identical outcomes.

[Roll and payout code](../../shared/arcade-math.mjs) · [Round lifecycle tests](../../server/arcade-rounds.test.mjs) · [Simulation](../../scripts/simulate-rtp.mjs)
