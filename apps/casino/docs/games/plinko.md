# Plinko

Pick a risk tier and a whole-coin stake. The ball takes one left or right step on each of eight rows. Count its right steps to find its final bin. A path with four right steps ends in the center, even if those steps came in a different order. The animation replays the eight steps already recorded for that drop.

## Read the paytable

Each of the 256 possible paths has probability 1/256. The number of paths to bin `k` is `C(8,k)`, the number of ways to place k right steps among eight steps. The display numbers the nine bins 1–9. Proofs index them 0–8.

| Bin index | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Paths out of 256 | 1 | 8 | 28 | 56 | 70 | 56 | 28 | 8 | 1 |
| Low gross multiplier | 1.80 | 1.60 | 1.30 | 1.00 | 0.60 | 1.00 | 1.30 | 1.60 | 1.80 |
| Medium gross multiplier | 8.80 | 3.00 | 1.60 | 0.70 | 0.32 | 0.70 | 1.60 | 3.00 | 8.80 |
| High gross multiplier | 53.80 | 3.50 | 1.15 | 0.25 | 0 | 0.25 | 1.15 | 3.50 | 53.80 |

The engine stores each multiplier as an integer number of hundredths, T. Gross return is `floor(stakeMinor × T / 100)`. Whole-coin stakes are multiples of 100 minor units, so the result is exact. On medium risk, ten coins in the center return 3.20 coins including the stake, a net loss of 6.80. A positive payout in the round record means some coins were returned. A return above the starting stake is a net win.

Multiply each table entry by the number of paths to its bin, sum, and divide by 256. The result is **1.00× for every tier**, giving 100% theoretical RTP and a 0% house edge. Risk changes the spread of results. On high risk the two outer bins together pay 53.8× with probability 2/256, while the center pays zero with probability 70/256.

## Follow a drop

1. Save the commitment receipt with its ID, seed hash and nonce. Choose your client seed, risk and stake.
2. Starting a drop consumes its commitment. The server records the path, bin, settings, return and server seed in a settled round before the animation finishes.
3. An interrupted request can be retried with its original request ID and payload. Reloading the round ID retrieves the same result.
4. Choose the history entry and **Verify round**. The verifier checks the original hash, the eight bits and their sum, the risk paytable and the recorded return.

## Reproduce the path

Hash the server seed's 64 lowercase hex characters as UTF-8 text with SHA-256 and compare with the pre-bet hash. Use that text as the HMAC-SHA256 key. Encode `JSON.stringify(["eat.bet/plinko/v1", clientSeed, nonce, 0])` as UTF-8 for the message. In the first digest byte, read bits from most significant to least significant. Zero moves left. One moves right.

For server seed `0123456789abcdef` repeated four times, client seed `test-seed:☕` and nonce 5, the bits are `01010011`. They sum to four, giving the center bin for any risk setting.

## Repeat the trial

From the casino app directory run `node scripts/simulate-rtp.mjs --game plinko --rounds 1000000`. Each ten-coin drop uses the fixture server seed above, client seed `readiness-rtp-v1` and the next nonce from 0 to 999,999. Every tier uses the same million paths so differences come from payout tables. The runner also asserts that each table's weighted mean matches its stated 100% RTP.

| Risk | Observed RTP | Nominal 95% half-width in percentage points |
| --- | ---: | ---: |
| Low | 99.964760% | 0.059122 |
| Medium | 99.958600% | 0.193217 |
| High | 100.125310% | 0.935856 |

Each half-width is 1.96 times the sample standard error of gross return, assuming pseudorandom HMAC outcomes. High risk has the widest interval because a small number of 53.8× outcomes contributes a large fraction of its return.

[Path and paytables](../../shared/arcade-math.mjs) · [Round lifecycle tests](../../server/arcade-rounds.test.mjs) · [Simulation](../../scripts/simulate-rtp.mjs)
