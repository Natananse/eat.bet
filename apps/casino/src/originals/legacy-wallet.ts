import { api } from "../api.js";
import {
	maxMinesStakeCoins,
	verifyMinesRound,
	type MinesRound,
} from "./fairness.ts";
import {
	applyDelta,
	editWallet,
	ensurePayoutFits,
	getSnapshot,
	prepareReceipt,
	read,
	save,
	validateClientSeed,
	withLock,
	type MinesIntent as Intent,
	type MinesMove as Move,
	type MinesStart as Start,
} from "./legacy-wallet-store.ts";

export {
	creditWin,
	getBalance,
	getSnapshot,
	placeBet,
	reset,
	subscribe,
	type MinesHistoryRound,
	type WalletSnapshot,
	type GameHistoryRound,
	type GameWalletSnapshot,
} from "./legacy-wallet-store.ts";
export {
	cashOutCrash,
	playDice,
	playPlinko,
	prepareGameCommitment,
	refreshCrash,
	resumeGame,
	startCrash,
} from "./legacy-game-wallet.ts";

const base = "/originals/mines/";
export const prepareCommitment = () => prepareReceipt("mines");

function matchesStart(start: Start, round: MinesRound): boolean {
	return (
		start.commitmentId === round.commitmentId &&
		start.mineCount === round.mineCount &&
		start.stakeMinor === round.stakeMinor &&
		start.clientSeed === round.clientSeed
	);
}

async function complete(
	intent: Intent,
	round: MinesRound,
): Promise<MinesRound> {
	const state = read();
	if (state.pending?.requestId !== intent.requestId) return round;
	const receipt = state.commitment;
	const prior = state.activeRound;
	if (
		!receipt ||
		!round ||
		round.commitmentId !== receipt.commitmentId ||
		round.serverSeedHash !== receipt.serverSeedHash ||
		round.nonce !== receipt.nonce ||
		typeof round.roundId !== "string" ||
		!round.roundId ||
		!Array.isArray(round.revealed) ||
		(intent.kind === "start"
			? !matchesStart(intent, round)
			: !prior ||
				round.roundId !== intent.roundId ||
				prior.clientSeed !== round.clientSeed ||
				prior.mineCount !== round.mineCount ||
				prior.stakeMinor !== round.stakeMinor)
	)
		throw new Error("The server response did not match the saved round.");
	const finished = round.status !== "active";
	if (finished && !(await verifyMinesRound(round, receipt)))
		throw new Error(
			"The round proof did not verify. Your last request is saved for retry.",
		);
	return editWallet((latest) => {
		if (latest.pending?.requestId !== intent.requestId) return round;
		latest.activeRound = finished ? null : round;
		latest.pending = null;
		if (finished) {
			latest.balanceMinor = applyDelta(
				latest.balanceMinor,
				round.payoutMinor,
			);
			latest.history = [
				{
					...round,
					commitment: receipt,
					finishedAt: new Date().toISOString(),
				},
				...latest.history,
			].slice(0, 10);
			latest.commitment = null;
		}
		save(latest);
		return round;
	});
}

async function send(intent: Intent): Promise<MinesRound> {
	const { kind, ...body } = intent;
	let round: MinesRound;
	try {
		round = await api(base + kind, body);
	} catch (error) {
		const status = (error as { status?: number }).status;
		if (status && [400, 404, 409, 410, 422].includes(status)) {
			if (kind !== "start" && (status === 409 || status === 410)) {
				const current: MinesRound = await api(
					base + "round/" + (intent as Move).roundId,
				);
				await complete(intent, current);
				return current;
			}
			await editWallet((state) => {
				if (state.pending?.requestId === intent.requestId) {
					if (intent.kind === "start") {
						state.balanceMinor = applyDelta(
							state.balanceMinor,
							intent.stakeMinor,
						);
						state.commitment = null;
					}
					state.pending = null;
					save(state);
				}
			});
		}
		throw error;
	}
	return complete(intent, round);
}

export function resumeRound(): Promise<MinesRound | null> {
	return withLock("mines", () => {
		const state = read();
		return state.pending ? send(state.pending) : state.activeRound;
	});
}

export function startRound(
	betCoins: number,
	mineCount: number,
	clientSeed: string,
	commitmentId: string,
): Promise<MinesRound> {
	return withLock("mines", async () => {
		const next = await editWallet((state) => {
			if (!Number.isInteger(mineCount) || mineCount < 1 || mineCount > 24)
				throw new Error("Choose between 1 and 24 mines.");
			if (
				!Number.isSafeInteger(betCoins) ||
				betCoins < 1 ||
				betCoins > maxMinesStakeCoins(mineCount)
			)
				throw new Error(
					"Choose a whole stake within the supported payout range.",
				);
			validateClientSeed(clientSeed);
			const stakeMinor = betCoins * 100;
			if (
				!state.commitment ||
				state.commitment.commitmentId !== commitmentId
			)
				throw new Error(
					"Review the current seed commitment before starting.",
				);
			if (state.pending) {
				const p = state.pending;
				if (
					p.kind === "start" &&
					p.stakeMinor === stakeMinor &&
					p.mineCount === mineCount &&
					p.clientSeed === clientSeed &&
					p.commitmentId === commitmentId
				)
					return p;
				throw new Error(
					"Retry the saved request before starting another round.",
				);
			}
			const intent: Start = {
				kind: "start",
				requestId: crypto.randomUUID(),
				commitmentId,
				mineCount,
				clientSeed,
				stakeMinor,
			};
			if (state.activeRound) {
				if (matchesStart(intent, state.activeRound))
					return state.activeRound;
				throw new Error(
					"Finish the current round before starting another.",
				);
			}
			state.balanceMinor = applyDelta(state.balanceMinor, -stakeMinor);
			state.pending = intent;
			ensurePayoutFits(state);
			save(state);
			return intent;
		});
		return "kind" in next ? send(next) : next;
	});
}

function move(kind: Move["kind"], tile?: number): Promise<MinesRound> {
	const expected = getSnapshot().activeRound?.roundId;
	return withLock("mines", async () => {
		const next = await editWallet((state) => {
			const round = state.activeRound;
			if (!expected || round?.roundId !== expected) {
				const settled = state.history.find(
					(entry) => entry.roundId === expected,
				);
				if (settled) return settled;
				throw new Error("Start a round first.");
			}
			if (state.pending) {
				const p = state.pending;
				if (
					p.kind === kind &&
					p.roundId === expected &&
					(p.kind === "cashout" || p.tile === tile)
				)
					return p;
				throw new Error(
					"Retry the saved request before making another move.",
				);
			}
			let intent: Move;
			if (kind === "reveal") {
				if (
					tile === undefined ||
					!Number.isInteger(tile) ||
					tile < 0 ||
					tile > 24
				)
					throw new Error("Choose a tile on the board.");
				if (round.revealed.includes(tile)) return round;
				intent = {
					kind,
					tile,
					roundId: expected,
					requestId: crypto.randomUUID(),
				};
			} else {
				if (!round.revealed.length)
					throw new Error("Reveal a safe tile before cashing out.");
				intent = {
					kind,
					roundId: expected,
					requestId: crypto.randomUUID(),
				};
			}
			state.pending = intent;
			save(state);
			return intent;
		});
		return "kind" in next ? send(next) : next;
	});
}

export const revealTile = (tile: number): Promise<MinesRound> =>
	move("reveal", tile);
export const cashOut = (): Promise<MinesRound> => move("cashout");
