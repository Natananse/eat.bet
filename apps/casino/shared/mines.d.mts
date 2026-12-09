export const MINES_CELLS: 25;
export const MINES_RNG_DOMAIN: "eat.bet/mines/v1";
export function minesShuffle(
	mineCount: number,
): Generator<number, number[], Uint8Array>;
export function minesMultiplier(mineCount: number, safeReveals: number): number;
export function maxMinesStakeCoins(mineCount: number): number;
export function minesPayout(
	stakeMinor: number,
	mineCount: number,
	safeReveals: number,
): number;
export function hashMinesSeed(serverSeed: string): Promise<string>;
export function deriveMines(
	serverSeed: string,
	clientSeed: string,
	nonce: number,
	mineCount: number,
): Promise<number[]>;
export function verifyMinesRound(
	round: import("../src/originals/fairness").MinesRound,
	commitment?: import("../src/originals/fairness").MinesCommitment,
): Promise<boolean>;
