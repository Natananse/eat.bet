import { commitServerSeed, createFairBlockReader } from "./fair-rng.mjs";

export const PLINKO_ROWS = 8;

// Each row has binomial weights 1,8,28,56,70,56,28,8,1. Multipliers
// are stored in hundredths, and each weighted sum is exactly 25,600.
const plinkoTables = {
	low: [180, 160, 130, 100, 60, 100, 130, 160, 180],
	medium: [880, 300, 160, 70, 32, 70, 160, 300, 880],
	high: [5380, 350, 115, 25, 0, 25, 115, 350, 5380],
};
const uint32Range = 0x100000000;

export function isArcadeGame(game) {
	return game === "dice" || game === "plinko" || game === "crash";
}

export function arcadeDomain(game) {
	if (!isArcadeGame(game)) throw new RangeError("Unknown original game.");
	return "eat.bet/" + game + "/v1";
}

function validateDice(direction, target) {
	if (direction !== "over" && direction !== "under")
		throw new RangeError("Choose Over or Under.");
	if (!Number.isInteger(target) || target < 2 || target > 99)
		throw new RangeError("Choose a whole target between 2 and 99.");
	return direction === "over" ? 100 - target : target - 1;
}

export function diceChance(direction, target) {
	return validateDice(direction, target) / 100;
}

function plinkoTable(risk) {
	if (typeof risk !== "string" || !Object.hasOwn(plinkoTables, risk))
		throw new RangeError("Choose low, medium or high risk.");
	return plinkoTables[risk];
}

export function plinkoMultipliers(risk) {
	return plinkoTable(risk).map((multiplier) => multiplier / 100);
}

function cents(multiplier) {
	return Math.round(multiplier * 100);
}

export function normalizeArcadeSettings(game, settings) {
	if (!settings || typeof settings !== "object" || Array.isArray(settings))
		throw new RangeError("Supply game settings.");
	if (game === "dice") {
		validateDice(settings.direction, settings.target);
		return { direction: settings.direction, target: settings.target };
	}
	if (game === "plinko") {
		plinkoTable(settings.risk);
		return { risk: settings.risk };
	}
	if (game !== "crash") throw new RangeError("Unknown original game.");
	const auto = settings.autoCashout;
	if (auto == null) return {};
	if (
		typeof auto !== "number" ||
		!Number.isFinite(auto) ||
		auto < 1.01 ||
		auto > 99.99 ||
		cents(auto) / 100 !== auto
	)
		throw new RangeError(
			"Auto cashout must be 1.01–99.99 with at most two decimal places.",
		);
	return { autoCashout: auto };
}

function gross(stake, numerator, denominator) {
	if (!Number.isSafeInteger(stake) || stake <= 0)
		throw new RangeError("Invalid coin stake.");
	const payout = (BigInt(stake) * BigInt(numerator)) / BigInt(denominator);
	if (payout > BigInt(Number.MAX_SAFE_INTEGER))
		throw new RangeError("This stake exceeds the supported payout range.");
	return Number(payout);
}

export function maxArcadePayout(game, settings, stakeMinor) {
	const normalized = normalizeArcadeSettings(game, settings);
	if (game === "dice")
		return gross(
			stakeMinor,
			100,
			validateDice(normalized.direction, normalized.target),
		);
	if (game === "plinko")
		return gross(
			stakeMinor,
			Math.max(...plinkoTable(normalized.risk)),
			100,
		);
	return gross(stakeMinor, cents(normalized.autoCashout ?? 100), 100);
}

// Each caller feeds the next 32-byte HMAC block. Unbiased dice rolls may
// require another block; Plinko consumes eight fair bits; Crash uses one word.
export function* arcadeOutcome(game) {
	if (!isArcadeGame(game)) throw new RangeError("Unknown original game.");
	let blockIndex = 0;
	while (true) {
		const bytes = yield blockIndex++;
		if (!(bytes instanceof Uint8Array) || bytes.byteLength !== 32)
			throw new TypeError("Expected a 32-byte HMAC digest.");
		const data = new DataView(
			bytes.buffer,
			bytes.byteOffset,
			bytes.byteLength,
		);
		if (game === "plinko") {
			const path = Array.from(
				{ length: PLINKO_ROWS },
				(_, index) => (bytes[0] >> (7 - index)) & 1,
			);
			return { path, bin: path.reduce((sum, bit) => sum + bit, 0) };
		}
		if (game === "crash") {
			// Subtracting from 2³² keeps the divisor positive even for the largest word.
			const denominator = BigInt(uint32Range - data.getUint32(0, false));
			const point = Number((100n * BigInt(uint32Range)) / denominator);
			return { crashPoint: Math.min(10000, point) / 100 };
		}
		// The top 96 words would give faces 1–96 one extra possible input each.
		const limit = uint32Range - (uint32Range % 100);
		for (let offset = 0; offset < bytes.length; offset += 4) {
			const value = data.getUint32(offset, false);
			if (value < limit) return { roll: 1 + (value % 100) };
		}
	}
}

export async function deriveArcadeOutcome(game, serverSeed, clientSeed, nonce) {
	const read = await createFairBlockReader(
		arcadeDomain(game),
		serverSeed,
		clientSeed,
		nonce,
	);
	const generator = arcadeOutcome(game);
	let state = generator.next();
	while (!state.done) state = generator.next(await read(state.value));
	return state.value;
}

export function crashMultiplierAt(elapsedMs) {
	if (!Number.isFinite(elapsedMs))
		throw new RangeError("Invalid flight time.");
	return (
		Math.min(
			10000,
			Math.floor(100 * Math.exp(Math.max(0, elapsedMs) / 10000)),
		) / 100
	);
}

function crossingTime(multiplier) {
	let elapsed = Math.ceil(10000 * Math.log(multiplier));
	// Match the integer-clock threshold even at a floating-point log boundary.
	while (crashMultiplierAt(elapsed) < multiplier) elapsed++;
	return elapsed;
}

export function instantSettlement(game, settings, stakeMinor, result) {
	let payoutMinor, multiplier;
	if (game === "dice") {
		const { direction, target } = settings;
		const win =
			direction === "over" ? result.roll > target : result.roll < target;
		const ways = validateDice(direction, target);
		multiplier = win ? 100 / ways : 0;
		payoutMinor = win ? gross(stakeMinor, 100, ways) : 0;
	} else if (game === "plinko") {
		const units = plinkoTable(settings.risk)[result.bin];
		multiplier = units / 100;
		payoutMinor = gross(stakeMinor, units, 100);
	} else throw new RangeError("This round does not settle instantly.");
	return { status: payoutMinor ? "won" : "lost", payoutMinor, multiplier };
}

// Resolve events in chronological order. A cashout request carries no player
// timestamp; reaching the bust point takes precedence over a tied auto target.
export function crashSettlement(
	startedAt,
	now,
	stakeMinor,
	settings,
	result,
	cashout,
) {
	const elapsed = Math.max(0, now - startedAt);
	const { crashPoint } = result;
	const auto = settings.autoCashout;
	if (
		auto !== undefined &&
		auto < crashPoint &&
		elapsed >= crossingTime(auto)
	) {
		return {
			status: "won",
			multiplier: auto,
			payoutMinor: gross(stakeMinor, cents(auto), 100),
			settledAt: startedAt + crossingTime(auto),
			result: { crashPoint, cashoutKind: "auto" },
		};
	}
	const endsAfter = crossingTime(crashPoint);
	if (elapsed >= endsAfter)
		return {
			status: "lost",
			multiplier: crashPoint,
			payoutMinor: 0,
			settledAt: startedAt + endsAfter,
			result: { crashPoint },
		};
	if (!cashout) return null;
	const multiplier = crashMultiplierAt(elapsed);
	return {
		status: "won",
		multiplier,
		payoutMinor: gross(stakeMinor, cents(multiplier), 100),
		settledAt: startedAt + elapsed,
		result: { crashPoint, cashoutKind: "manual" },
	};
}

export async function verifyArcadeRound(round, commitment) {
	if (
		!round ||
		!isArcadeGame(round.game) ||
		!["won", "lost"].includes(round.status) ||
		typeof round.serverSeed !== "string" ||
		!/^[a-f0-9]{64}$/.test(round.serverSeed) ||
		!round.result ||
		typeof round.clientSeed !== "string" ||
		!round.clientSeed.trim() ||
		round.clientSeed.length > 128 ||
		!Number.isSafeInteger(round.nonce) ||
		round.nonce < 0 ||
		!Number.isSafeInteger(round.stakeMinor) ||
		round.stakeMinor < 100 ||
		round.stakeMinor % 100 !== 0 ||
		!Number.isSafeInteger(round.startedAt) ||
		!Number.isSafeInteger(round.settledAt) ||
		!Number.isSafeInteger(round.serverNow) ||
		round.startedAt < 0 ||
		round.settledAt < round.startedAt ||
		round.serverNow < round.settledAt
	)
		return false;
	if (
		commitment &&
		(round.commitmentId !== commitment.commitmentId ||
			round.serverSeedHash !== commitment.serverSeedHash ||
			round.nonce !== commitment.nonce)
	)
		return false;
	if ((await commitServerSeed(round.serverSeed)) !== round.serverSeedHash)
		return false;
	const result = await deriveArcadeOutcome(
		round.game,
		round.serverSeed,
		round.clientSeed,
		round.nonce,
	);
	let settlement;
	try {
		const settings = normalizeArcadeSettings(round.game, round.settings);
		maxArcadePayout(round.game, settings, round.stakeMinor);
		if (round.game === "crash") {
			if (round.result.crashPoint !== result.crashPoint) return false;
			settlement = crashSettlement(
				round.startedAt,
				round.settledAt,
				round.stakeMinor,
				settings,
				result,
				round.result.cashoutKind === "manual",
			);
			if (
				!settlement ||
				settlement.settledAt !== round.settledAt ||
				settlement.result.cashoutKind !== round.result.cashoutKind
			)
				return false;
		} else {
			if (round.settledAt !== round.startedAt) return false;
			if (round.game === "dice" && result.roll !== round.result.roll)
				return false;
			if (
				round.game === "plinko" &&
				(result.bin !== round.result.bin ||
					!Array.isArray(round.result.path) ||
					round.result.path.length !== result.path.length ||
					!result.path.every(
						(bit, index) => bit === round.result.path[index],
					))
			)
				return false;
			settlement = instantSettlement(
				round.game,
				settings,
				round.stakeMinor,
				result,
			);
		}
	} catch (error) {
		if (error instanceof RangeError) return false;
		throw error;
	}
	return (
		settlement.status === round.status &&
		settlement.multiplier === round.multiplier &&
		settlement.payoutMinor === round.payoutMinor
	);
}
