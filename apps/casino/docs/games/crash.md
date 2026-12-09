# Crash

Place a whole-coin stake and start a flight. Its multiplier rises with server time. A cashout processed before the crash returns the stake times the current multiplier. Reaching the crash point first loses the stake, including a tie. A flight can crash immediately at 1.00×.

## Derive the crash point and curve

The server generates a 32-byte random seed and publishes the SHA-256 hash of its 64 lowercase hexadecimal characters encoded as UTF-8. Keep the hash, commitment ID and nonce before starting. After settlement, use the disclosed seed text as the HMAC-SHA256 key. Encode the message `JSON.stringify(["eat.bet/crash/v1", clientSeed, nonce, 0])` as UTF-8. Let `u` be the first unsigned big-endian 32-bit word of that digest.

```text
Q = 2³²
crash point in hundredths = min(10000, floor(100 × Q / (Q − u)))
curve at t milliseconds   = min(10000, floor(100 × exp(t / 10000))) / 100
```

For a server time before the start, use t = 0. The flight crashes at the first integer millisecond when the curve reaches the crash point. The 100× upper bound is a bust whenever reached. A manual payout uses the server's elapsed time at processing. For example, if the crash point is 1.13× and a cashout arrives at 800 ms, the curve pays 1.08×. Ten coins then return 10.80 coins including the stake. The public server seed `0123456789abcdef` repeated four times, client seed `test-seed:☕` and nonce 5 reproduce that 1.13× crash point.

## Understand a fixed cashout target

The engine also accepts a preselected automatic cashout from 1.01× through 99.99× in hundredths. The game screen offers manual cashout. A fixed automatic target makes an exact return calculation possible without modeling player reactions or network latency.

Let `c` be the target in hundredths, so 2.00× corresponds to 200. The crash point must reach at least c + 1 for the player to collect. This leaves exactly `floor(100 × Q / (c + 1))` winning 32-bit words out of Q. For a stake S in minor units (100 per coin), a win pays `floor(S × c / 100)`. For whole coins this is exact. Expected RTP equals the win probability times `c/100`.

At 2.00× the win probability is 49.751244%, theoretical RTP is 99.502488% and the house edge is 0.497512%. The edge changes with the threshold because the point is quantized to hundredths and a tie loses. A manual cashout can be received after the displayed multiplier has changed.

## Follow a flight

1. Save the commitment receipt and set the client seed and stake. Starting consumes the receipt once and records the start in server epoch milliseconds. The server keeps the hidden crash point.
2. During an active flight the response gives the server clock, current multiplier and round ID. Pressing **Cash out** sends the ID and an idempotent request ID. The server determines the effective time.
3. Reopening the round after a disconnect evaluates elapsed server time. An eligible automatic cashout strictly before the crash settles at its crossing time, even if the round is reopened later. Otherwise a reached crash records a loss. Retries of an already accepted command use the same request ID and payload.
4. Settlement reveals the server seed, crash point, payout and settlement time, plus the cashout kind for a win. Open history and choose **Verify round**. The verifier checks the pre-bet hash, recalculates the point and replays the time-based settlement. The recorded times establish mathematical consistency. Independently measuring network latency or the instant the host received a click requires separate telemetry.

## Repeat the trial

From the casino app directory run `node scripts/simulate-rtp.mjs --game crash --rounds 1000000`. The runner stakes ten coins, uses the fixture server seed above and client seed `readiness-rtp-v1`, and enumerates nonces 0–999,999. It tests each fixed target against the same million crash points. Before sampling, it checks the two adjacent 32-bit inputs on opposite sides of each target's winning boundary.

| Auto target | Theoretical RTP | Observed RTP | Nominal 95% half-width in percentage points |
| --- | ---: | ---: | ---: |
| 1.01× | 99.019608% | 98.997170% | 0.027598 |
| 2.00× | 99.502488% | 99.440200% | 0.195993 |
| 10.00× | 99.900100% | 99.755000% | 0.587349 |

The half-width is 1.96 times the sample standard error of gross return under the assumption of pseudorandom HMAC draws. Expected return in this table applies to the named fixed targets. A player's manual timing needs its own strategy model.

[Point, curve and settlement code](../../shared/arcade-math.mjs) · [Round lifecycle tests](../../server/arcade-rounds.test.mjs) · [Simulation](../../scripts/simulate-rtp.mjs)
