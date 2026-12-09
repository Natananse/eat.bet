# Mines

A 5 × 5 board hides 1–24 mines. Choose the mine count and a whole number of play coins before starting. Each safe reveal increases the amount available to collect. Hitting a mine loses the stake. You can cash out after the first safe reveal, and clearing every safe tile pays automatically. The return includes the original stake. One coin equals 100 minor units.

## Calculate the return

Let `m` be the mine count, `k` the number of different tiles you plan to reveal before collecting, and `S` the stake in minor units. Of the `C(25,k)` possible sets of picks, `C(25−m,k)` contain only safe tiles. Here `C(n,k)` counts unordered selections of k items from n.

```text
survival probability p = C(25−m,k) / C(25,k)
gross multiplier       = 1 / p
gross return if safe   = floor(S / p) minor units
expected RTP           = p × floor(S / p) / S
```

With three mines, the chance of surviving three reveals is `(22/25) × (21/24) × (20/23) = 1540/2300`. Ten coins return 14.93 coins on success or zero on a mine. Expected return is 99.966087% of the stake, giving a 0.033913% house edge. The unrounded odds have zero edge. The engine floors the final gross return to a minor unit once. Rounding the multiplier displayed by the UI before applying it will give the wrong answer for some settings.

## Follow a round

1. Before accepting the bet, the server sends a commitment ID, a SHA-256 hash and a game nonce. Keep that receipt. You can set your client seed before starting.
2. Start consumes the commitment once. The active round contains its ID, stake, mine count and previously revealed tiles. The server retains the hidden board.
3. Each reveal names one tile. The server records its position and returns either an available cashout or a loss. The cashout action pays the amount for the current safe count.
4. Reopening an active round resumes the same board. A repeated command with the same request ID and payload retrieves its original receipt. Reading the round ID retrieves its latest state.
5. A finished round includes the server seed and the sorted mine indices. In history, open the proof and choose **Verify round**. It checks the commitment, board, reveal order, terminal status and payout.

## Reproduce the board

The server generates 32 random bytes and represents them as 64 lowercase hex characters. Hash the **UTF-8 text** of those characters with SHA-256 and compare the hex digest to the saved pre-bet hash. That same UTF-8 text is the HMAC-SHA256 key. For each block, encode the following JSON array as UTF-8 using compact JavaScript JSON serialization. Start the block counter at zero.

```js
JSON.stringify(["eat.bet/mines/v1", clientSeed, nonce, block])
```

Start with the integers 0 through 24. Shuffle backwards from index 24 to 1. At each step let `b = index + 1`. Read an unsigned big-endian 32-bit word from the HMAC stream. Discard words greater than or equal to `2³² − (2³² mod b)` so all b swap choices have equal probability. Swap the current element with element `word mod b`. Consume the next block after every eight words. The first m shuffled values identify the mines. Sort them for comparison. The UI labels tiles 1–25, while the proof numbers them 0–24.

For a fixed public example, use server seed `0123456789abcdef` repeated four times, client seed `test-seed:☕`, nonce 5 and eight mines. The sorted indices are `[0, 2, 3, 5, 11, 17, 19, 22]`. Changing any seed input can change the board. Saving the pre-bet receipt lets you check that the disclosed seed was already committed when you made your choice.

## Repeat the trial

From the casino app directory run `node scripts/simulate-rtp.mjs --game mines --rounds 1000000`. The baseline stakes ten coins on tiles 0, 1 and 2 with three mines. It uses the published test seed above, client seed `readiness-rtp-v1` and nonces 0–999,999. Exactly 669,483 boards survived. Observed RTP was **99.953812%**, with a nominal 95% Monte Carlo half-width of **0.137650 percentage points**. The interval uses the sample standard deviation of gross return divided by the square root of the round count, multiplied by 1.96. The mathematical expectation above is exact for this strategy. The interval describes sampling variation under the assumption of pseudorandom HMAC outputs.

[Board and payout code](../../shared/mines.mjs) · [Round lifecycle tests](../../server/original-mines.test.mjs) · [Simulation](../../scripts/simulate-rtp.mjs)
