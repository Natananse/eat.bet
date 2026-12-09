import { commitServerSeed, createFairBlockReader } from "./fair-rng.mjs";

export { commitServerSeed as hashMinesSeed };
export const MINES_CELLS = 25;
export const MINES_RNG_DOMAIN = "eat.bet/mines/v1";

// The caller supplies 32-byte HMAC blocks. Node and the browser use the same
// unsigned, big-endian draws and rejection threshold for each shuffle step.
export function* minesShuffle(mineCount) {
	if (
		!Number.isInteger(mineCount) ||
		mineCount < 1 ||
		mineCount >= MINES_CELLS
	)
		throw new RangeError("Mine count must be between 1 and 24.");
	const tiles = Array.from({ length: MINES_CELLS }, (_, index) => index);
	let block = 0;
	let offset = 32;
	let words;
	for (let end = MINES_CELLS - 1; end > 0; end--) {
		const choices = end + 1;
		// Drop the incomplete final group so every possible swap has equally many words.
		const limit = 0x100000000 - (0x100000000 % choices);
		let word;
		do {
			if (offset === 32) {
				const bytes = yield block++;
				if (!(bytes instanceof Uint8Array) || bytes.byteLength !== 32)
					throw new TypeError("Expected a 32-byte HMAC digest.");
				words = new DataView(
					bytes.buffer,
					bytes.byteOffset,
					bytes.byteLength,
				);
				offset = 0;
			}
			word = words.getUint32(offset, false);
			offset += 4;
		} while (word >= limit);
		const index = word % choices;
		[tiles[end], tiles[index]] = [tiles[index], tiles[end]];
	}
	return tiles.slice(0, mineCount).sort((a, b) => a - b);
}

function combinations(n, k) {
	let value = 1n;
	for (let i = 1; i <= k; i++)
		value = (value * BigInt(n - i + 1)) / BigInt(i);
	return value;
}

function odds(mineCount, safeReveals) {
	if (
		!Number.isInteger(mineCount) ||
		mineCount < 1 ||
		mineCount >= MINES_CELLS ||
		!Number.isInteger(safeReveals) ||
		safeReveals < 0 ||
		safeReveals > MINES_CELLS - mineCount
	)
		throw new RangeError("Invalid mine count or number of safe reveals.");
	return [
		combinations(MINES_CELLS, safeReveals),
		combinations(MINES_CELLS - mineCount, safeReveals),
	];
}

export function minesMultiplier(mineCount, safeReveals) {
	const [numerator, denominator] = odds(mineCount, safeReveals);
	return Number(numerator) / Number(denominator);
}

export function maxMinesStakeCoins(mineCount) {
	const [largestMultiplier] = odds(mineCount, MINES_CELLS - mineCount);
	return Number(BigInt(Number.MAX_SAFE_INTEGER) / (100n * largestMultiplier));
}

export function minesPayout(stakeMinor, mineCount, safeReveals) {
	if (!Number.isSafeInteger(stakeMinor) || stakeMinor < 0)
		throw new RangeError("Invalid stake.");
	const [numerator, denominator] = odds(mineCount, safeReveals);
	// Divide once using exact integers. The rounded UI multiplier is for display only.
	const result = (BigInt(stakeMinor) * numerator) / denominator;
	if (result > BigInt(Number.MAX_SAFE_INTEGER))
		throw new RangeError("Return exceeds the supported amount.");
	return Number(result);
}

export async function deriveMines(serverSeed, clientSeed, nonce, mineCount) {
	const readBlock = await createFairBlockReader(
		MINES_RNG_DOMAIN,
		serverSeed,
		clientSeed,
		nonce,
	);
	const shuffle = minesShuffle(mineCount);
	let step = shuffle.next();
	while (!step.done) step = shuffle.next(await readBlock(step.value));
	return step.value;
}

export async function verifyMinesRound(round, commitment) {
	if (round.status !== "lost" && round.status !== "cashed_out") return false;
	if (
		!round.serverSeed ||
		!/^[0-9a-f]{64}$/.test(round.serverSeed) ||
		!Array.isArray(round.mines)
	)
		return false;
	if (
		!Number.isInteger(round.mineCount) ||
		round.mineCount < 1 ||
		round.mineCount >= MINES_CELLS ||
		!Number.isSafeInteger(round.nonce) ||
		round.nonce < 0 ||
		typeof round.clientSeed !== "string" ||
		!Number.isSafeInteger(round.stakeMinor) ||
		round.stakeMinor < 100 ||
		round.stakeMinor / 100 > maxMinesStakeCoins(round.mineCount) ||
		round.stakeMinor % 100 !== 0
	)
		return false;
	if (
		commitment &&
		(commitment.serverSeedHash !== round.serverSeedHash ||
			commitment.nonce !== round.nonce ||
			commitment.commitmentId !== round.commitmentId)
	)
		return false;
	if ((await commitServerSeed(round.serverSeed)) !== round.serverSeedHash)
		return false;
	const mines = await deriveMines(
		round.serverSeed,
		round.clientSeed,
		round.nonce,
		round.mineCount,
	);
	if (
		mines.length !== round.mines.length ||
		!mines.every((tile, index) => tile === round.mines[index])
	)
		return false;
	const tiles = round.revealed;
	if (
		!Array.isArray(tiles) ||
		!tiles.length ||
		new Set(tiles).size !== tiles.length ||
		tiles.some(
			(tile) =>
				!Number.isInteger(tile) || tile < 0 || tile >= MINES_CELLS,
		)
	)
		return false;
	if (round.status === "lost")
		return (
			mines.includes(tiles[tiles.length - 1]) &&
			tiles.slice(0, -1).every((tile) => !mines.includes(tile)) &&
			round.payoutMinor === 0 &&
			round.cashoutMinor === 0 &&
			round.multiplier === 0
		);
	return (
		tiles.every((tile) => !mines.includes(tile)) &&
		round.payoutMinor ===
			minesPayout(round.stakeMinor, round.mineCount, tiles.length) &&
		round.cashoutMinor === round.payoutMinor &&
		round.multiplier === minesMultiplier(round.mineCount, tiles.length)
	);
}
