import { maxMinesStakeCoins, type MinesRound } from "./fairness.ts";
import * as old from "./legacy-wallet.ts";
import { validateClientSeed } from "./legacy-wallet-store.ts";
import {
	reconcile,
	walletId,
	ensureWallet,
	games,
	getSnapshot,
	hasLegacyWork,
	notifyOtherTabs,
	pendingFor,
	readSaved,
	withGameLock,
	writeSaved,
} from "./wallet-store.ts";
import {
	command,
	legacyAction,
	minorStake,
	prepareGameCommitment,
	recover,
} from "./game-wallet.ts";

export {
	getBalance,
	getSnapshot,
	subscribe,
	type MinesHistoryRound,
	type WalletSnapshot,
	type GameHistoryRound,
	type GameWalletSnapshot,
} from "./wallet-store.ts";
export {
	cashOutCrash,
	playDice,
	playPlinko,
	prepareGameCommitment,
	refreshCrash,
	resumeGame,
	startCrash,
} from "./game-wallet.ts";
export const prepareCommitment = () => prepareGameCommitment("mines");
export const resumeRound = () => recover("mines") as Promise<MinesRound | null>;

let bootstrap: Promise<void> | null = null;
export function bootstrapWallet(): Promise<void> {
	if (bootstrap) return bootstrap;
	bootstrap = (async () => {
		await ensureWallet();
		// A saved intent may have reached the server before the browser lost the response.
		// Recover each one using precisely its original key, including v1 requests in transit at upgrade.
		for (const game of games) {
			const view = getSnapshot();
			const block = game === "mines" ? view : view[game];
			if (
				block.pending ||
				(view.walletVersion === 1 &&
					game === "crash" &&
					block.activeRound)
			)
				await recover(game);
		}
		if (getSnapshot().walletVersion === 2 && readSaved<string>("reset"))
			await reset();
	})().finally(() => {
		bootstrap = null;
	});
	return bootstrap;
}
export async function startRound(
	betCoins: number,
	mineCount: number,
	clientSeed: string,
	commitmentId: string,
): Promise<MinesRound> {
	validateClientSeed(clientSeed);
	if (betCoins > maxMinesStakeCoins(mineCount))
		throw new Error("This stake exceeds the supported payout range.");
	return (await command("mines", "start", {
		commitmentId,
		clientSeed,
		mineCount,
		stakeMinor: minorStake(betCoins),
	})) as MinesRound;
}
export async function revealTile(tile: number): Promise<MinesRound> {
	await ensureWallet();
	if (!Number.isInteger(tile) || tile < 0 || tile > 24)
		throw new Error("Choose a tile on the board.");
	if (getSnapshot().walletVersion === 1)
		return legacyAction(() => old.revealTile(tile));
	return (await command("mines", "reveal", {
		roundId: getSnapshot().activeRound?.roundId,
		tile,
	})) as MinesRound;
}
export async function cashOut(): Promise<MinesRound> {
	await ensureWallet();
	if (getSnapshot().walletVersion === 1)
		return legacyAction(() => old.cashOut());
	return (await command("mines", "cashout", {
		roundId: getSnapshot().activeRound?.roundId,
	})) as MinesRound;
}
export async function reset(): Promise<number> {
	await ensureWallet();
	return withGameLock("reset", async () => {
		if (hasLegacyWork() || games.some((game) => pendingFor(game)))
			throw new Error(
				"Finish the current round before resetting your play coins.",
			);
		const owner = walletId();
		const id = readSaved<string>("reset", owner) ?? crypto.randomUUID();
		writeSaved("reset", id, owner);
		try {
			await reconcile(id);
		} catch (error) {
			if (
				[400, 401, 403, 409, 422].includes(
					(error as { status: number }).status,
				)
			)
				writeSaved("reset", null, owner);
			throw error;
		}
		writeSaved("reset", null, owner);
		notifyOtherTabs();
		return getSnapshot().balance;
	});
}
