export {
	deriveMines,
	hashMinesSeed,
	maxMinesStakeCoins,
	minesMultiplier,
	minesPayout,
	verifyMinesRound,
} from "../../shared/mines.mjs";

export interface MinesCommitment {
	commitmentId: string;
	serverSeedHash: string;
	nonce: number;
}

export interface MinesRound extends MinesCommitment {
	roundId: string;
	clientSeed: string;
	mineCount: number;
	stakeMinor: number;
	status: "active" | "lost" | "cashed_out";
	revealed: number[];
	multiplier: number;
	cashoutMinor: number;
	payoutMinor: number;
	serverSeed?: string;
	mines?: number[];
}
