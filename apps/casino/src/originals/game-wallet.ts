import { api } from "../api.js";
import {
	normalizeArcadeSettings,
	type ArcadeCommitment,
	type ArcadeGame,
	type ArcadeRound,
	type ArcadeSettings,
	type CrashSettings,
	type DiceSettings,
	type PlinkoSettings,
} from "../../shared/arcade-math.mjs";
import * as old from "./legacy-wallet.ts";
import { validateClientSeed } from "./legacy-wallet-store.ts";
import {
	base,
	checkRound,
	ensureWallet,
	getSnapshot,
	hasLegacyWork,
	notifyOtherTabs,
	pendingFor,
	publish,
	reconcile,
	reloadWallet,
	rememberReceipt,
	useLegacyView,
	withGameLock,
	walletId,
	writeSaved,
	acceptPolledCrash,
	type Action,
	type Game,
	type Pending,
	type Round,
} from "./wallet-store.ts";

function block(game: Game) {
	const view = getSnapshot();
	return game === "mines" ? view : view[game];
}

export async function legacyAction<T>(action: () => Promise<T>): Promise<T> {
	try {
		return await action();
	} finally {
		if (hasLegacyWork()) useLegacyView();
		else await reloadWallet();
	}
}

export async function prepareGameCommitment(
	game: Game,
): Promise<ArcadeCommitment> {
	await ensureWallet();
	return withGameLock(game, async () => {
		const current = block(game).commitment;
		if (getSnapshot().walletVersion === 1) {
			if (current && (block(game).activeRound || block(game).pending))
				return current;
			throw new Error(
				"Finish your previous round before starting a new one.",
			);
		}
		if (current) {
			rememberReceipt(game, current);
			return current;
		}
		const path = base + game + "/commit";
		let receipt: ArcadeCommitment;
		try {
			receipt = await api(path, {});
		} catch (error) {
			if ((error as { status?: number }).status !== 401) throw error;
			await reconcile();
			receipt = await api(path, {});
		}
		await reconcile();
		if (block(game).commitment?.commitmentId !== receipt.commitmentId)
			throw new Error(
				"The wallet changed. Review the current seed commitment.",
			);
		rememberReceipt(game, receipt);
		notifyOtherTabs();
		return receipt;
	});
}

function matchingCommand(
	pending: Pending,
	action: Action,
	body: Record<string, unknown>,
) {
	const { requestId: _id, ...original } = pending.body;
	return (
		pending.action === action &&
		JSON.stringify(original) === JSON.stringify(body)
	);
}
function matchesWager(round: Round, wager: Record<string, unknown>) {
	return (
		round.commitmentId === wager.commitmentId &&
		round.stakeMinor === wager.stakeMinor &&
		round.clientSeed === wager.clientSeed &&
		("mineCount" in round
			? round.mineCount === wager.mineCount
			: JSON.stringify(round.settings) === JSON.stringify(wager.settings))
	);
}

async function send(game: Game, pending: Pending): Promise<Round> {
	const { action, body, receipt } = pending;
	let round: Round & {
		walletId: string;
		walletRevision: number;
		balanceMinor: number;
	};
	try {
		round = await api(base + game + "/" + action, body);
	} catch (error) {
		const status = (error as { status?: number }).status;
		// A definite rejection ends an intent. A timeout or lost response keeps the request ID for a safe replay.
		if (status && [400, 401, 403, 404, 409, 410, 422].includes(status)) {
			writeSaved("intent." + game, null, pending.walletId);
			publish();
			await reconcile();
			notifyOtherTabs();
			const final = block(game).history.find((entry) =>
				action === "start"
					? matchesWager(entry, body)
					: entry.roundId === body.roundId,
			);
			if (final) return final;
		}
		throw error;
	}
	if (
		action === "start"
			? !matchesWager(round, body)
			: round.roundId !== body.roundId
	)
		throw new Error("The server response did not match the saved command.");
	if (
		round.walletId !== pending.walletId ||
		!Number.isSafeInteger(round.walletRevision) ||
		!Number.isSafeInteger(round.balanceMinor) ||
		round.balanceMinor < 0
	)
		throw new Error(
			"The reply did not match the wallet that placed the wager.",
		);
	await checkRound(game, round, receipt, pending.walletId);
	await reconcile();
	writeSaved("intent." + game, null, pending.walletId);
	publish();
	notifyOtherTabs();
	if (walletId() !== pending.walletId)
		throw new Error("The previous wallet changed during this request.");
	const state = block(game);
	return state.activeRound?.roundId === round.roundId
		? state.activeRound
		: (state.history.find((entry) => entry.roundId === round.roundId) ??
				round);
}

export async function command(
	game: Game,
	action: Action,
	body: Record<string, unknown>,
): Promise<Round> {
	await ensureWallet();
	if (getSnapshot().walletVersion === 1)
		throw new Error(
			"Finish your previous round before starting a new one.",
		);
	return withGameLock(game, async () => {
		const pending = pendingFor(game);
		if (pending) {
			if (!matchingCommand(pending, action, body))
				throw new Error(
					"Retry the saved request before making another move.",
				);
			return send(game, pending);
		}
		const state = block(game);
		if (action === "start") {
			const done = state.history.find((entry) =>
				matchesWager(entry, body),
			);
			if (done) return done;
			if (state.activeRound && matchesWager(state.activeRound, body))
				return state.activeRound;
			if (state.activeRound)
				throw new Error(
					"Finish the current round before starting another.",
				);
		} else {
			const done = state.history.find(
				(entry) => entry.roundId === body.roundId,
			);
			if (done) return done;
			if (
				!state.activeRound ||
				state.activeRound.roundId !== body.roundId
			)
				throw new Error("Start a round first.");
			if (
				action === "reveal" &&
				"revealed" in state.activeRound &&
				state.activeRound.revealed.includes(body.tile as number)
			)
				return state.activeRound;
		}
		const receipt = state.commitment;
		if (
			!receipt ||
			(action === "start" && receipt.commitmentId !== body.commitmentId)
		)
			throw new Error(
				"Review the current seed commitment before starting.",
			);
		rememberReceipt(game, receipt);
		const intent = {
			walletId: walletId(),
			action,
			body: { ...body, requestId: crypto.randomUUID() },
			receipt,
		};
		writeSaved("intent." + game, intent);
		publish();
		return send(game, intent);
	});
}
export async function recover(game: Game): Promise<Round | null> {
	await ensureWallet();
	if (getSnapshot().walletVersion === 1) {
		return legacyAction(() =>
			game === "mines"
				? (old.resumeRound() as Promise<Round | null>)
				: old.resumeGame(game),
		);
	}
	return withGameLock(game, async () => {
		const saved = pendingFor(game);
		if (saved) return send(game, saved);
		const current = block(game).activeRound;
		if (game === "crash" && current) return refreshCrash(current.roundId);
		return current;
	});
}

export function minorStake(coins: number) {
	if (
		!Number.isSafeInteger(coins) ||
		coins < 1 ||
		!Number.isSafeInteger(coins * 100)
	)
		throw new Error("Choose a positive whole-coin wager.");
	return coins * 100;
}
interface BetInput {
	betCoins: number;
	clientSeed: string;
	commitmentId: string;
}
async function start<G extends ArcadeGame>(
	game: G,
	input: BetInput,
	options: ArcadeSettings<G>,
) {
	validateClientSeed(input.clientSeed);
	const settings = normalizeArcadeSettings(game, options);
	return (await command(game, "start", {
		commitmentId: input.commitmentId,
		clientSeed: input.clientSeed,
		stakeMinor: minorStake(input.betCoins),
		settings,
	})) as ArcadeRound<G>;
}
export const playDice = (input: BetInput & DiceSettings) =>
	start("dice", input, { direction: input.direction, target: input.target });
export const playPlinko = (input: BetInput & PlinkoSettings) =>
	start("plinko", input, { risk: input.risk });
export const startCrash = (input: BetInput & CrashSettings) =>
	start(
		"crash",
		input,
		input.autoCashout === undefined
			? {}
			: { autoCashout: input.autoCashout },
	);
export const resumeGame = <G extends ArcadeGame>(game: G) =>
	recover(game) as Promise<ArcadeRound<G> | null>;

const polls = new Map<string, Promise<ArcadeRound<"crash"> | null>>();
export async function refreshCrash(
	roundId?: string,
): Promise<ArcadeRound<"crash"> | null> {
	await ensureWallet();
	if (getSnapshot().walletVersion === 1)
		return legacyAction(() => old.refreshCrash(roundId));
	const state = getSnapshot().crash;
	const id = roundId ?? state.activeRound?.roundId;
	if (!id) return null;
	if (state.activeRound?.roundId !== id)
		return state.history.find((entry) => entry.roundId === id) ?? null;
	const previous = polls.get(id);
	if (previous) return previous;
	const request = (async () => {
		const round = await api(base + "crash/round/" + encodeURIComponent(id));
		await acceptPolledCrash(round);
		return getSnapshot().crash.activeRound?.roundId === id
			? getSnapshot().crash.activeRound
			: (getSnapshot().crash.history.find(
					(entry) => entry.roundId === id,
				) ?? null);
	})().finally(() => polls.delete(id));
	polls.set(id, request);
	return request;
}
export async function cashOutCrash(
	roundId: string,
): Promise<ArcadeRound<"crash">> {
	await ensureWallet();
	if (getSnapshot().walletVersion === 1)
		return legacyAction(() => old.cashOutCrash(roundId));
	return (await command("crash", "cashout", {
		roundId,
	})) as ArcadeRound<"crash">;
}
