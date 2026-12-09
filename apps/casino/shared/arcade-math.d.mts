export type ArcadeGame = "crash" | "dice" | "plinko";
export type DiceDirection = "over" | "under";
export type PlinkoRisk = "low" | "medium" | "high";
export interface ArcadeCommitment {
	commitmentId: string;
	serverSeedHash: string;
	nonce: number;
}
export interface CrashSettings {
	autoCashout?: number;
}
export interface DiceSettings {
	direction: DiceDirection;
	target: number;
}
export interface PlinkoSettings {
	risk: PlinkoRisk;
}
interface SettingsByGame {
	crash: CrashSettings;
	dice: DiceSettings;
	plinko: PlinkoSettings;
}
export type ArcadeSettings<G extends ArcadeGame = ArcadeGame> =
	SettingsByGame[G];
export interface CrashResult {
	crashPoint: number;
	cashoutKind?: "manual" | "auto";
}
export interface DiceResult {
	roll: number;
}
export interface PlinkoResult {
	path: (0 | 1)[];
	bin: number;
}
interface ResultByGame {
	crash: CrashResult;
	dice: DiceResult;
	plinko: PlinkoResult;
}
export type ArcadeRound<G extends ArcadeGame = ArcadeGame> = {
	[K in G]: ArcadeCommitment & {
		game: K;
		roundId: string;
		clientSeed: string;
		stakeMinor: number;
		settings: SettingsByGame[K];
		status: "active" | "won" | "lost";
		startedAt: number;
		serverNow: number;
		settledAt?: number;
		multiplier: number;
		payoutMinor: number;
		serverSeed?: string;
		result?: ResultByGame[K];
	};
}[G];
export type CrashRound = ArcadeRound<"crash">;
export type DiceRound = ArcadeRound<"dice">;
export type PlinkoRound = ArcadeRound<"plinko">;
export const PLINKO_ROWS: 8;
export function crashMultiplierAt(elapsedMs: number): number;
export function diceChance(direction: DiceDirection, target: number): number;
export function plinkoMultipliers(risk: PlinkoRisk): readonly number[];
export function maxArcadePayout<G extends ArcadeGame>(
	game: G,
	settings: ArcadeSettings<G>,
	stakeMinor: number,
): number;
export function normalizeArcadeSettings<G extends ArcadeGame>(
	game: G,
	settings: unknown,
): ArcadeSettings<G>;
export function isArcadeGame(input: unknown): input is ArcadeGame;
export function arcadeDomain(game: ArcadeGame): string;
export function arcadeOutcome<G extends ArcadeGame>(
	game: G,
): Generator<number, ResultByGame[G], Uint8Array>;
export function deriveArcadeOutcome<G extends ArcadeGame>(
	game: G,
	serverSeed: string,
	clientSeed: string,
	nonce: number,
): Promise<ResultByGame[G]>;
export function verifyArcadeRound(
	round: ArcadeRound,
	commitment?: ArcadeCommitment,
): Promise<boolean>;

interface Settlement {
	status: "won" | "lost";
	multiplier: number;
	payoutMinor: number;
}
export function instantSettlement<G extends "dice" | "plinko">(
	game: G,
	settings: ArcadeSettings<G>,
	stakeMinor: number,
	result: ResultByGame[G],
): Settlement;
export function crashSettlement(
	startedAt: number,
	now: number,
	stakeMinor: number,
	settings: CrashSettings,
	result: CrashResult,
	cashout: boolean,
): (Settlement & { settledAt: number; result: CrashResult }) | null;
