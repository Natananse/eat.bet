import { api } from "../api.js";
import {
	verifyArcadeRound,
	type ArcadeCommitment,
	type ArcadeGame,
	type ArcadeRound,
} from "../../shared/arcade-math.mjs";
import { verifyMinesRound, type MinesRound } from "./fairness.ts";
import * as legacy from "./legacy-wallet-store.ts";
import type {
	MinesHistoryRound,
	GameHistoryRound,
	GameWalletSnapshot,
} from "./legacy-wallet-store.ts";

export type { MinesHistoryRound, GameHistoryRound, GameWalletSnapshot };
export type Game = ArcadeGame | "mines";
export type Round = MinesRound | ArcadeRound;
export type Action = "start" | "reveal" | "cashout";
export type Pending = {
	walletId: string;
	action: Action;
	body: Record<string, unknown> & { requestId: string };
	receipt: ArcadeCommitment;
};
export type WalletSnapshot = legacy.WalletSnapshot & {
	archivedRounds: number;
	crash: GameWalletSnapshot<"crash"> & { archivedRounds: number };
	dice: GameWalletSnapshot<"dice"> & { archivedRounds: number };
	plinko: GameWalletSnapshot<"plinko"> & { archivedRounds: number };
	walletStatus: "loading" | "ready" | "error";
	walletError: string | null;
	walletVersion: 1 | 2;
};
type Block<R, H> = {
	commitment: ArcadeCommitment | null;
	activeRound: R | null;
	history: H[];
};
type WalletResponse = {
	walletId: string;
	balanceMinor: number;
	revision: number;
	serverNow: number;
	unit: "play-coins";
	games: { mines: Block<MinesRound, MinesHistoryRound> } & {
		[G in ArcadeGame]: Block<ArcadeRound<G>, GameHistoryRound<G>>;
	};
};
export const games = ["mines", "crash", "dice", "plinko"] as const;
export const base = "/v2/originals/";
const prefix = "eatbet.originals.server.v2.";
const listeners = new Set<() => void>();
const noGame = {
	archivedRounds: 0,
	commitment: null,
	activeRound: null,
	history: [],
	pending: null,
	receivedAt: 0,
};
let snapshot: WalletSnapshot = {
	walletStatus: "loading",
	walletError: null,
	walletVersion: 2,
	balance: 0,
	canReset: false,
	...noGame,
	crash: noGame,
	dice: noGame,
	plinko: noGame,
};
let remote: WalletResponse | null = null;
let receivedAt = 0;
let sequence = 0;
let acceptedSequence = 0;
export const walletId = () => remote?.walletId ?? "";
let loading: Promise<void> | null = null;
let watching = false;

export const getSnapshot = () => snapshot;
export const getBalance = () => snapshot.balance;
export const withGameLock = <T>(game: string, work: () => Promise<T>) =>
	legacy.withLock("v2:" + game, work);

function storageKey(key: string, owner: string) {
	return prefix + owner + "." + key;
}
export function readSaved<T>(key: string, owner = walletId()): T | null {
	const value = window.localStorage.getItem(storageKey(key, owner));
	return value === null ? null : JSON.parse(value);
}
export function writeSaved(key: string, value: unknown, owner = walletId()) {
	window.localStorage.setItem(storageKey(key, owner), JSON.stringify(value));
}
export const pendingFor = (game: Game) => readSaved<Pending>("intent." + game);
export const notifyOtherTabs = () =>
	window.localStorage.setItem(prefix + "changed", crypto.randomUUID());

function uniqueHistory<H extends { roundId: string }>(
	current: H[],
	archived: H[],
): H[] {
	const ids = new Set(current.map((entry) => entry.roundId));
	return [
		...current,
		...archived
			.slice(0, 10)
			.filter((entry) => !ids.has(entry.roundId))
			.map((entry) => ({ ...entry, archived: true as const })),
	];
}

function emit(view: WalletSnapshot) {
	snapshot = view;
	for (const listener of listeners) listener();
}
function migrated() {
	return (
		remote !== null ||
		window.localStorage.getItem(prefix + "migrated") === "1"
	);
}
function legacySnapshot(): legacy.WalletSnapshot {
	try {
		return legacy.getSnapshot();
	} catch (cause) {
		// Once the server is in charge, an unreadable browser archive must not disable its wallet.
		if (!migrated()) {
			const raw = window.localStorage.getItem(
				"eatbet.originals.wallet.v1",
			);
			let old;
			try {
				old = JSON.parse(raw ?? "null");
			} catch {
				/* No recoverable round identifiers. */
			}
			if (
				old &&
				[old, ...Object.values(old.games ?? {})].some(
					(block) => block?.activeRound || block?.pending,
				)
			)
				throw cause;
		}
		return {
			...noGame,
			balance: 0,
			canReset: true,
			crash: noGame,
			dice: noGame,
			plinko: noGame,
		};
	}
}
export function hasLegacyWork() {
	return !migrated() && !legacySnapshot().canReset;
}
export function useLegacyView() {
	const old = legacySnapshot();
	emit({
		...old,
		archivedRounds: 0,
		crash: { ...old.crash, archivedRounds: 0 },
		dice: { ...old.dice, archivedRounds: 0 },
		plinko: { ...old.plinko, archivedRounds: 0 },
		walletStatus: "ready",
		walletError: null,
		walletVersion: 1,
		canReset: false,
	});
}

function gameView<G extends ArcadeGame>(
	game: G,
	data: WalletResponse,
	old: legacy.WalletSnapshot,
): GameWalletSnapshot<G> & { archivedRounds: number } {
	const block = data.games[game] as Block<
		ArcadeRound<G>,
		GameHistoryRound<G>
	>;
	const pending = pendingFor(game);
	const history = uniqueHistory(
		block.history,
		old[game].history as GameHistoryRound<G>[],
	);
	return {
		...block,
		history,
		archivedRounds: history.length - block.history.length,
		pending:
			pending?.action === "start"
				? "start"
				: pending?.action === "cashout"
					? "cashout"
					: null,
		receivedAt,
	};
}

export function publish() {
	if (hasLegacyWork()) return useLegacyView();
	if (!remote) return;
	const old = legacySnapshot();
	const { games: blocks } = remote;
	const pending = pendingFor("mines");
	const history = uniqueHistory(blocks.mines.history, old.history);
	emit({
		walletStatus: "ready",
		walletError: null,
		walletVersion: 2,
		balance: remote.balanceMinor / 100,
		...blocks.mines,
		history,
		archivedRounds: history.length - blocks.mines.history.length,
		pending: pending?.action ?? null,
		crash: gameView("crash", remote, old),
		dice: gameView("dice", remote, old),
		plinko: gameView("plinko", remote, old),
		canReset: games.every(
			(game) => !blocks[game].activeRound && !pendingFor(game),
		),
	});
}

export function checkReceipt(receipt: ArcadeCommitment) {
	if (
		!receipt?.commitmentId ||
		!/^[a-f0-9]{64}$/.test(receipt.serverSeedHash) ||
		!Number.isSafeInteger(receipt.nonce) ||
		receipt.nonce < 0
	)
		throw new Error("The server returned an invalid seed commitment.");
}
function sameReceipt(first: ArcadeCommitment, second: ArcadeCommitment) {
	return (
		first.commitmentId === second.commitmentId &&
		first.serverSeedHash === second.serverSeedHash &&
		first.nonce === second.nonce
	);
}
// Retain what the browser saw before the bet, separately from the server's settlement receipt.
export function rememberReceipt(game: Game, receipt: ArcadeCommitment) {
	checkReceipt(receipt);
	const key = "receipts." + game;
	const receipts = readSaved<ArcadeCommitment[]>(key) ?? [];
	const original = receipts.find(
		(entry) => entry.commitmentId === receipt.commitmentId,
	);
	if (original) {
		if (!sameReceipt(original, receipt))
			throw new Error(
				"The seed commitment changed after it was displayed.",
			);
	} else {
		writeSaved(key, [receipt, ...receipts].slice(0, 16));
	}
}

const verified = new Map<string, string>();
export async function checkRound(
	game: Game,
	round: Round,
	receipt: ArcadeCommitment,
	owner = walletId(),
) {
	checkReceipt(receipt);
	if (
		!round?.roundId ||
		!sameReceipt(round, receipt) ||
		(game === "mines"
			? !("mineCount" in round)
			: !("game" in round) || round.game !== game)
	)
		throw new Error(
			"The returned round does not match its commitment and game.",
		);
	const saved = readSaved<ArcadeCommitment[]>(
		"receipts." + game,
		owner,
	)?.find((entry) => entry.commitmentId === receipt.commitmentId);
	if (saved && !sameReceipt(saved, receipt))
		throw new Error(
			"The finished round differs from its pre-bet commitment.",
		);
	if (round.status === "active") {
		if (
			round.serverSeed !== undefined ||
			("mines" in round && round.mines !== undefined) ||
			("result" in round && round.result !== undefined) ||
			(game !== "mines" && game !== "crash")
		)
			throw new Error("The server returned an invalid live round.");
		return;
	}
	if (
		"serverNow" in round &&
		(!Number.isSafeInteger(round.serverNow) ||
			round.settledAt === undefined ||
			round.serverNow < round.settledAt)
	)
		throw new Error("The server returned an invalid settlement time.");
	// serverNow changes on every wallet read, even when all settled proof fields are identical.
	const proof = JSON.stringify([round, receipt], (key, value) =>
		["serverNow", "walletRevision", "balanceMinor"].includes(key)
			? undefined
			: value,
	);
	if (verified.get(round.roundId) === proof) return;
	const valid =
		"mineCount" in round
			? await verifyMinesRound(round, receipt)
			: await verifyArcadeRound(round, receipt);
	if (!valid)
		throw new Error(
			"The round proof failed verification. Retry to reload the server record.",
		);
	if (verified.size >= 96) verified.clear();
	verified.set(round.roundId, proof);
}

async function acceptWallet(data: WalletResponse, requestOrder: number) {
	if (
		!data ||
		typeof data.walletId !== "string" ||
		!data.walletId ||
		data.unit !== "play-coins" ||
		!Number.isSafeInteger(data.balanceMinor) ||
		data.balanceMinor < 0 ||
		!Number.isSafeInteger(data.revision) ||
		data.revision < 0 ||
		!Number.isSafeInteger(data.serverNow)
	)
		throw new Error("The server returned an invalid play wallet.");
	function stale() {
		if (remote && remote.walletId !== data.walletId)
			return requestOrder < acceptedSequence;
		return (
			remote !== null &&
			(data.revision < remote.revision ||
				(data.revision === remote.revision &&
					data.serverNow < remote.serverNow))
		);
	}
	if (stale()) return;
	for (const game of games) {
		const block = data.games?.[game];
		if (
			!block ||
			!Array.isArray(block.history) ||
			(block.activeRound && !block.commitment)
		)
			throw new Error("The play wallet is missing game records.");
		if (block.commitment) checkReceipt(block.commitment);
		if (block.activeRound)
			await checkRound(
				game,
				block.activeRound,
				block.commitment!,
				data.walletId,
			);
		for (const entry of block.history)
			await checkRound(game, entry, entry.commitment, data.walletId);
	}
	if (stale()) return;
	remote = data;
	if (window.localStorage.getItem(prefix + "migrated") !== "1")
		window.localStorage.setItem(prefix + "migrated", "1");
	acceptedSequence = Math.max(acceptedSequence, requestOrder);
	receivedAt = Date.now();
	publish();
}

export function reloadWallet(): Promise<void> {
	if (loading) return loading;
	loading = withGameLock("bootstrap", async () => {
		// Shared Web Locks serialize the first cookie-setting response across browser tabs.
		if (hasLegacyWork()) return useLegacyView();
		await reconcile();
	})
		.catch((error) => {
			emit({
				...snapshot,
				walletStatus: "error",
				walletError:
					error instanceof Error
						? error.message
						: "Could not load the play wallet.",
				canReset: false,
			});
			throw error;
		})
		.finally(() => {
			loading = null;
		});
	return loading;
}
let invalidated = false;
let watchingRefresh = false;
function invalidate() {
	invalidated = true;
	if (watchingRefresh) return;
	watchingRefresh = true;
	void (async () => {
		try {
			while (invalidated) {
				invalidated = false;
				// A storage event can arrive after an earlier GET captured an obsolete revision.
				if (loading) await loading.catch(() => {});
				await reloadWallet().catch(() => {});
			}
		} finally {
			watchingRefresh = false;
		}
	})();
}
function watch() {
	if (watching || typeof window === "undefined") return;
	watching = true;
	window.addEventListener("storage", (event) => {
		if (
			event.key === prefix + "changed" ||
			event.key === "eatbet.originals.wallet.v1" ||
			event.key === null
		)
			invalidate();
		else if (event.key?.startsWith(storageKey("intent.", walletId())))
			publish();
	});
	window.addEventListener("focus", invalidate);
}
export function subscribe(listener: () => void) {
	watch();
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
export function ensureWallet(): Promise<void> {
	watch();
	if (
		snapshot.walletStatus !== "ready" ||
		(snapshot.walletVersion === 1 && !hasLegacyWork()) ||
		(snapshot.walletVersion === 2 && hasLegacyWork())
	)
		return reloadWallet();
	return Promise.resolve();
}

// An already in-flight GET can predate a command. Always start this GET after its POST resolves.
export async function reconcile(resetRequestId?: string) {
	const requestOrder = ++sequence;
	const response = resetRequestId
		? await api(base + "wallet/reset", { requestId: resetRequestId })
		: await api(base + "wallet");
	await acceptWallet(response, requestOrder);
}
export async function acceptPolledCrash(
	round: ArcadeRound<"crash"> & { walletRevision: number; walletId: string },
) {
	const block = remote?.games.crash;
	if (
		round.status === "active" &&
		remote &&
		block?.activeRound?.roundId === round.roundId &&
		block.commitment &&
		remote.walletId === round.walletId &&
		remote.revision === round.walletRevision
	) {
		await checkRound("crash", round, block.commitment);
		if (
			remote?.games.crash === block &&
			block.activeRound &&
			round.serverNow >= block.activeRound.serverNow
		) {
			block.activeRound = round;
			receivedAt = Date.now();
			publish();
		}
	} else {
		await reconcile();
		if (round.status !== "active") notifyOtherTabs();
	}
}
