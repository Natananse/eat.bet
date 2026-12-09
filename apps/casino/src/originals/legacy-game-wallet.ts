import { api } from "../api.js";
import {
	maxArcadePayout,
	normalizeArcadeSettings,
	verifyArcadeRound,
	type ArcadeGame,
	type ArcadeRound,
	type ArcadeSettings,
	type CrashSettings,
	type DiceSettings,
	type PlinkoSettings,
} from "../../shared/arcade-math.mjs";
import {
	applyDelta,
	editWallet,
	ensurePayoutFits,
	gameState,
	prepareReceipt,
	read,
	save,
	validateClientSeed,
	withLock,
	type GameHistoryRound,
	type GameStart,
	type GameIntent,
} from "./legacy-wallet-store.ts";

interface BetInput {
	betCoins: number;
	clientSeed: string;
	commitmentId: string;
}
const base = (game: ArcadeGame) => "/originals/" + game + "/";
export const prepareGameCommitment = (game: ArcadeGame) => prepareReceipt(game);

function storedRound<G extends ArcadeGame>(
	entry: GameHistoryRound<G>,
): ArcadeRound<G> {
	const { commitment, finishedAt, ...round } = entry;
	return round as ArcadeRound<G>;
}

function sameBet<G extends ArcadeGame>(
	a: {
		stakeMinor: number;
		clientSeed: string;
		commitmentId: string;
		settings: ArcadeSettings<G>;
	},
	b: {
		stakeMinor: number;
		clientSeed: string;
		commitmentId: string;
		settings: ArcadeSettings<G>;
	},
): boolean {
	return (
		a.stakeMinor === b.stakeMinor &&
		a.clientSeed === b.clientSeed &&
		a.commitmentId === b.commitmentId &&
		JSON.stringify(a.settings) === JSON.stringify(b.settings)
	);
}

async function accept<G extends ArcadeGame>(
	game: G,
	round: ArcadeRound<G>,
	intent?: GameIntent<G>,
): Promise<ArcadeRound<G>> {
	const block = gameState(read(), game);
	const receipt = block.commitment;
	const previous = block.activeRound;
	const wager = intent?.kind === "start" ? intent : previous;
	if (!intent || block.pending?.requestId !== intent.requestId) {
		const completed = block.history.find(
			(item) => item.roundId === round?.roundId,
		);
		if (completed) return storedRound(completed);
	}
	if (
		!receipt ||
		!round ||
		round.game !== game ||
		typeof round.roundId !== "string" ||
		!round.roundId ||
		round.serverSeedHash !== receipt.serverSeedHash ||
		round.nonce !== receipt.nonce ||
		round.commitmentId !== receipt.commitmentId ||
		!Number.isSafeInteger(round.serverNow) ||
		!Number.isSafeInteger(round.startedAt) ||
		round.serverNow < round.startedAt ||
		!wager ||
		!sameBet(wager, round) ||
		(previous &&
			(previous.roundId !== round.roundId ||
				previous.startedAt !== round.startedAt)) ||
		(intent?.kind === "cashout" && intent.roundId !== round.roundId)
	)
		throw new Error("The server response did not match the saved round.");
	const active = round.status === "active";
	if (
		active &&
		(game !== "crash" ||
			round.serverSeed !== undefined ||
			round.result !== undefined)
	)
		throw new Error("The server returned an invalid live round.");
	if (!active && !(await verifyArcadeRound(round as ArcadeRound, receipt)))
		throw new Error(
			"The round proof did not verify. Your wager is saved for retry.",
		);
	return editWallet((state) => {
		const latest = gameState(state, game);
		const finished = latest.history.find(
			(item) => item.roundId === round.roundId,
		);
		if (finished) return storedRound(finished);
		if (
			intent
				? latest.pending?.requestId !== intent.requestId
				: latest.activeRound?.roundId !== round.roundId
		)
			throw new Error("This game request has already changed.");
		if (active) {
			// A delayed poll cannot rewind the server clock or clear a cashout being sent.
			if (
				!latest.activeRound ||
				round.serverNow >= latest.activeRound.serverNow
			) {
				latest.activeRound = round;
				latest.receivedAt = Date.now();
			}
			if (intent) latest.pending = null;
		} else {
			state.balanceMinor = applyDelta(
				state.balanceMinor,
				round.payoutMinor,
			);
			latest.history = [
				{
					...round,
					commitment: receipt,
					finishedAt: new Date(
						round.settledAt ?? round.serverNow,
					).toISOString(),
				},
				...latest.history,
			].slice(0, 10);
			latest.activeRound = null;
			latest.pending = null;
			latest.commitment = null;
			latest.receivedAt = Date.now();
		}
		save(state);
		return active ? latest.activeRound! : round;
	});
}

async function send<G extends ArcadeGame>(
	game: G,
	intent: GameIntent<G>,
): Promise<ArcadeRound<G>> {
	const body =
		intent.kind === "start"
			? {
					requestId: intent.requestId,
					commitmentId: intent.commitmentId,
					stakeMinor: intent.stakeMinor,
					clientSeed: intent.clientSeed,
					settings: intent.settings,
				}
			: { requestId: intent.requestId, roundId: intent.roundId };
	let round: ArcadeRound<G>;
	try {
		round = await api(base(game) + intent.kind, body);
	} catch (error) {
		const code = (error as { status?: number }).status;
		if (intent.kind === "cashout" && code === 409) {
			round = await api(
				base(game) + "round/" + encodeURIComponent(intent.roundId),
			);
			return accept(game, round, intent);
		}
		if (
			intent.kind === "start" &&
			code &&
			[400, 404, 409, 410, 422].includes(code)
		) {
			await editWallet((state) => {
				const block = gameState(state, game);
				if (block.pending?.requestId !== intent.requestId) return;
				state.balanceMinor = applyDelta(
					state.balanceMinor,
					intent.stakeMinor,
				);
				block.pending = null;
				block.commitment = null;
				save(state);
			});
		}
		throw error;
	}
	return accept(game, round, intent);
}

function start<G extends ArcadeGame>(
	game: G,
	input: BetInput,
	options: ArcadeSettings<G>,
): Promise<ArcadeRound<G>> {
	return withLock(game, async () => {
		const { betCoins, commitmentId, clientSeed } = input;
		validateClientSeed(clientSeed);
		const stakeMinor = betCoins * 100;
		if (
			!Number.isSafeInteger(betCoins) ||
			betCoins <= 0 ||
			!Number.isSafeInteger(stakeMinor)
		)
			throw new Error("Choose a positive whole-coin wager.");
		const settings = normalizeArcadeSettings(game, options);
		maxArcadePayout(game, settings, stakeMinor);
		const previous = gameState(read(), game);
		const resumingFlight =
			game === "crash" &&
			Boolean(previous.activeRound || previous.pending);
		const next = await editWallet((state) => {
			const block = gameState(state, game);
			const wager = { commitmentId, clientSeed, settings, stakeMinor };
			const done = block.history.find((entry) => sameBet(entry, wager));
			if (done) return storedRound(done);
			if (
				!block.commitment ||
				block.commitment.commitmentId !== commitmentId
			)
				throw new Error(
					"Review the current seed commitment before starting.",
				);
			if (block.pending) {
				if (
					block.pending.kind === "start" &&
					sameBet(block.pending, wager)
				)
					return block.pending;
				throw new Error(
					"Retry the saved request before starting another round.",
				);
			}
			if (block.activeRound) {
				if (sameBet(block.activeRound, wager)) return block.activeRound;
				throw new Error(
					"Finish the current round before starting another.",
				);
			}
			const command: GameStart<G> = {
				...wager,
				kind: "start",
				game,
				requestId: crypto.randomUUID(),
			};
			state.balanceMinor = applyDelta(state.balanceMinor, -stakeMinor);
			block.pending = command;
			ensurePayoutFits(state);
			save(state);
			return command;
		});
		const round = "kind" in next ? await send(game, next) : next;
		if (resumingFlight && round.status === "active") {
			const current: ArcadeRound<G> = await api(
				base(game) + "round/" + encodeURIComponent(round.roundId),
			);
			return accept(game, current);
		}
		return round;
	});
}

export const startCrash = (input: BetInput & CrashSettings) =>
	start(
		"crash",
		input,
		input.autoCashout === undefined
			? {}
			: { autoCashout: input.autoCashout },
	);
export const playDice = (input: BetInput & DiceSettings) =>
	start("dice", input, { direction: input.direction, target: input.target });
export const playPlinko = (input: BetInput & PlinkoSettings) =>
	start("plinko", input, { risk: input.risk });

const crashPolls = new Map<string, Promise<ArcadeRound<"crash"> | null>>();
export function refreshCrash(
	roundId?: string,
): Promise<ArcadeRound<"crash"> | null> {
	const block = read().games.crash;
	const id = roundId ?? block.activeRound?.roundId;
	if (!id) return Promise.resolve(null);
	if (id !== block.activeRound?.roundId)
		return Promise.resolve(
			block.history.find((r) => r.roundId === id) ?? null,
		);
	const existing = crashPolls.get(id);
	if (existing) return existing;
	const poll = (async () => {
		const round = await api(
			base("crash") + "round/" + encodeURIComponent(id),
		);
		const latest = read().games.crash;
		if (latest.activeRound?.roundId !== id)
			return latest.history.find((r) => r.roundId === id) ?? null;
		return accept("crash", round);
	})().finally(() => crashPolls.delete(id));
	crashPolls.set(id, poll);
	return poll;
}

export function cashOutCrash(roundId: string): Promise<ArcadeRound<"crash">> {
	return withLock("crash", async () => {
		const next = await editWallet((state) => {
			const block = state.games.crash;
			const completed = block.history.find(
				(item) => item.roundId === roundId,
			);
			if (completed) return storedRound(completed);
			if (!block.activeRound || block.activeRound.roundId !== roundId)
				throw new Error("Start a Crash round first.");
			if (block.pending) {
				if (
					block.pending.kind === "cashout" &&
					block.pending.roundId === roundId
				)
					return block.pending;
				throw new Error("Retry the saved request before cashing out.");
			}
			const command = {
				kind: "cashout" as const,
				roundId,
				requestId: crypto.randomUUID(),
			};
			block.pending = command;
			save(state);
			return command;
		});
		return "kind" in next ? send("crash", next) : next;
	});
}

export function resumeGame<G extends ArcadeGame>(
	game: G,
): Promise<ArcadeRound<G> | null>;
export function resumeGame(game: ArcadeGame): Promise<ArcadeRound | null> {
	return withLock(game, async () => {
		const block = gameState(read(), game);
		const round = block.pending
			? await send(game, block.pending)
			: block.activeRound;
		return round?.game === "crash" && round.status === "active"
			? refreshCrash(round.roundId)
			: round;
	});
}
