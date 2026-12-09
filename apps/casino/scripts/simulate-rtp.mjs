import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { parseArgs } from "node:util";
import { fairBlockMessage } from "../shared/fair-rng.mjs";
import {
	MINES_RNG_DOMAIN,
	minesPayout,
	minesShuffle,
} from "../shared/mines.mjs";
import {
	arcadeDomain,
	arcadeOutcome,
	crashSettlement,
	instantSettlement,
	plinkoMultipliers,
} from "../shared/arcade-math.mjs";

const { values } = parseArgs({
	options: {
		game: { type: "string", default: "all" },
		rounds: { type: "string", default: "1000000" },
		seed: { type: "string", default: "0123456789abcdef".repeat(4) },
		"client-seed": { type: "string", default: "readiness-rtp-v1" },
		help: { type: "boolean", short: "h" },
	},
});
if (values.help) {
	console.log(
		"node scripts/simulate-rtp.mjs [--game all|mines|dice|plinko|crash] [--rounds 1000000] [--seed 64-lowercase-hex] [--client-seed text]",
	);
	process.exit(0);
}

const names = ["mines", "dice", "plinko", "crash"];
const rounds = Number(values.rounds);
const secret = values.seed;
const client = values["client-seed"];
if (values.game !== "all" && !names.includes(values.game))
	throw new Error("Unknown game. Use --help for valid choices.");
if (!Number.isSafeInteger(rounds) || rounds < 2)
	throw new Error("Rounds must be an integer of at least 2.");
if (!/^[0-9a-f]{64}$/.test(secret))
	throw new Error("Supply a 64-character lowercase hex simulation seed.");
if (
	!client.trim() ||
	client.length > 128 ||
	/[\u0000-\u001f\u007f]/u.test(client)
)
	throw new Error("Supply a valid client seed of 1 to 128 characters.");

const stakeMinor = 1000;
const games = values.game === "all" ? names : [values.game];
const risks = ["low", "medium", "high"];
const targets = [1.01, 2, 10];
const uint32Range = 2 ** 32;

function choose(n, k) {
	let ways = 1;
	for (let i = 1; i <= k; i++) ways = (ways * (n - i + 1)) / i;
	return ways;
}

function draw(generator, domain, nonce) {
	let step = generator.next();
	while (!step.done) {
		const message = fairBlockMessage(domain, client, nonce, step.value);
		const digest = createHmac("sha256", secret)
			.update(message, "utf8")
			.digest();
		step = generator.next(digest);
	}
	return step.value;
}

class Sample {
	count = 0;
	positive = 0;
	mean = 0;
	sumSquaredDeviations = 0;

	record(paidMinor) {
		const grossReturn = paidMinor / stakeMinor;
		if (paidMinor > 0) this.positive++;
		this.count++;
		// Welford's recurrence keeps sampling uncertainty stable without retaining rounds.
		const deviation = grossReturn - this.mean;
		this.mean += deviation / this.count;
		this.sumSquaredDeviations += deviation * (grossReturn - this.mean);
	}

	report(scenario, theoreticalRtp) {
		const standardError = Math.sqrt(
			this.sumSquaredDeviations / (this.count - 1) / this.count,
		);
		console.log(
			JSON.stringify({
				scenario,
				rounds: this.count,
				positiveGrossReturns: this.positive,
				observedRtpPct: 100 * this.mean,
				theoreticalRtpPct: 100 * theoreticalRtp,
				theoreticalHouseEdgePct: 100 * (1 - theoreticalRtp),
				nominal95HalfWidthPctPoints:
					100 * 1.95996398454 * standardError,
			}),
		);
	}
}

function simulateMines() {
	const mines = 3,
		picks = 3;
	const total = choose(25, picks),
		safe = choose(25 - mines, picks);
	const paid = minesPayout(stakeMinor, mines, picks);
	assert.equal(paid, Math.floor((stakeMinor * total) / safe));
	const sample = new Sample();
	for (let nonce = 0; nonce < rounds; nonce++) {
		const board = draw(minesShuffle(mines), MINES_RNG_DOMAIN, nonce);
		sample.record(board.some((tile) => tile < picks) ? 0 : paid);
	}
	sample.report(
		"mines: 3 mines, cash out after tiles 0, 1, 2",
		((safe / total) * paid) / stakeMinor,
	);
}

function simulateDice() {
	const settings = { direction: "over", target: 63 };
	const payout = Math.floor((stakeMinor * 100) / 37);
	for (let roll = 1; roll <= 100; roll++) {
		assert.equal(
			instantSettlement("dice", settings, stakeMinor, { roll })
				.payoutMinor,
			roll > 63 ? payout : 0,
		);
	}
	const sample = new Sample();
	for (let nonce = 0; nonce < rounds; nonce++) {
		const result = draw(arcadeOutcome("dice"), arcadeDomain("dice"), nonce);
		sample.record(
			instantSettlement("dice", settings, stakeMinor, result).payoutMinor,
		);
	}
	sample.report("dice: over 63", ((37 / 100) * payout) / stakeMinor);
}

function simulatePlinko() {
	const samples = new Map(risks.map((risk) => [risk, new Sample()]));
	for (const risk of risks) {
		const table = plinkoMultipliers(risk);
		const weighted = table.reduce(
			(sum, multiplier, bin) =>
				sum +
				choose(8, bin) *
					Math.floor(
						(stakeMinor * Math.round(100 * multiplier)) / 100,
					),
			0,
		);
		assert.equal(weighted, 256 * stakeMinor);
	}
	for (let nonce = 0; nonce < rounds; nonce++) {
		const result = draw(
			arcadeOutcome("plinko"),
			arcadeDomain("plinko"),
			nonce,
		);
		for (const [risk, sample] of samples) {
			sample.record(
				instantSettlement("plinko", { risk }, stakeMinor, result)
					.payoutMinor,
			);
		}
	}
	for (const [risk, sample] of samples) sample.report("plinko: " + risk, 1);
}

function targetProbability(target) {
	const cents = Math.round(100 * target);
	return Math.floor((100 * uint32Range) / (cents + 1)) / uint32Range;
}

function simulateCrash() {
	const samples = new Map(targets.map((target) => [target, new Sample()]));
	for (const target of targets) {
		// The last losing word and first winning word straddle the strict tie rule.
		const firstWinningWord =
			uint32Range - targetProbability(target) * uint32Range;
		for (const word of [firstWinningWord - 1, firstWinningWord]) {
			const bytes = Buffer.alloc(32);
			bytes.writeUInt32BE(word, 0);
			const generator = arcadeOutcome("crash");
			generator.next();
			const result = generator.next(bytes).value;
			const settled = crashSettlement(
				0,
				60000,
				stakeMinor,
				{ autoCashout: target },
				result,
				false,
			);
			assert.equal(
				settled.payoutMinor,
				word === firstWinningWord ? stakeMinor * target : 0,
			);
		}
	}
	for (let nonce = 0; nonce < rounds; nonce++) {
		const result = draw(
			arcadeOutcome("crash"),
			arcadeDomain("crash"),
			nonce,
		);
		for (const [autoCashout, sample] of samples) {
			// Sixty seconds exceeds the time needed to reach the flight's 100× cap.
			sample.record(
				crashSettlement(
					0,
					60000,
					stakeMinor,
					{ autoCashout },
					result,
					false,
				).payoutMinor,
			);
		}
	}
	for (const [target, sample] of samples)
		sample.report(
			"crash: auto at " + target + "x",
			target * targetProbability(target),
		);
}

console.log(
	JSON.stringify({
		games,
		roundsPerGame: rounds,
		stakeMinor,
		publicTestSeed: secret,
		clientSeed: client,
		firstNonce: 0,
		lastNonce: rounds - 1,
		unit: "100 minor per play coin",
	}),
);
const run = {
	mines: simulateMines,
	dice: simulateDice,
	plinko: simulatePlinko,
	crash: simulateCrash,
};
for (const game of games) run[game]();
