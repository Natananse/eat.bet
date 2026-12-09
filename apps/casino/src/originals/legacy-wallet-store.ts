import { api } from "../api.js";
import {
	minesPayout,
	type MinesRound,
	type MinesCommitment,
} from "./fairness.ts";
import {
	maxArcadePayout,
	type ArcadeCommitment,
	type ArcadeGame,
	type ArcadeRound,
	type ArcadeSettings,
} from "../../shared/arcade-math.mjs";

export interface MinesStart {
	kind: "start";
	requestId: string;
	commitmentId: string;
	clientSeed: string;
	mineCount: number;
	stakeMinor: number;
}
export type MinesMove =
	| { kind: "reveal"; requestId: string; roundId: string; tile: number }
	| { kind: "cashout"; requestId: string; roundId: string };
export type MinesIntent = MinesStart | MinesMove;
export type MinesHistoryRound = MinesRound & {
	commitment: MinesCommitment;
	finishedAt: string;
	archived?: true;
};
export interface GameStart<G extends ArcadeGame = ArcadeGame> {
	kind: "start";
	requestId: string;
	game: G;
	commitmentId: string;
	clientSeed: string;
	stakeMinor: number;
	settings: ArcadeSettings<G>;
}
export type GameCashout = {
	kind: "cashout";
	requestId: string;
	roundId: string;
};
export type GameIntent<G extends ArcadeGame = ArcadeGame> =
	GameStart<G> | GameCashout;
export type GameHistoryRound<G extends ArcadeGame> = ArcadeRound<G> & {
	commitment: ArcadeCommitment;
	finishedAt: string;
	archived?: true;
};
interface StoredGame<G extends ArcadeGame> {
	commitment: ArcadeCommitment | null;
	activeRound: ArcadeRound<G> | null;
	history: GameHistoryRound<G>[];
	pending: GameIntent<G> | null;
	receivedAt: number;
}
export interface StoredWallet {
	balanceMinor: number;
	commitment: MinesCommitment | null;
	activeRound: MinesRound | null;
	history: MinesHistoryRound[];
	pending: MinesIntent | null;
	transactions: { id: string; delta: number }[];
	games: { [G in ArcadeGame]: StoredGame<G> };
}
export type GameWalletSnapshot<G extends ArcadeGame> = Omit<
	StoredGame<G>,
	"pending"
> & { pending: "start" | "cashout" | null };
export interface WalletSnapshot {
	balance: number;
	commitment: MinesCommitment | null;
	activeRound: MinesRound | null;
	history: MinesHistoryRound[];
	pending: MinesIntent["kind"] | null;
	crash: GameWalletSnapshot<"crash">;
	dice: GameWalletSnapshot<"dice">;
	plinko: GameWalletSnapshot<"plinko">;
	canReset: boolean;
}

const key = "eatbet.originals.wallet.v1";
const listeners = new Set<() => void>();
const emptyGame = <G extends ArcadeGame>(): StoredGame<G> => ({
	commitment: null,
	activeRound: null,
	history: [],
	pending: null,
	receivedAt: 0,
});
const emptyGames = (): StoredWallet["games"] => ({
	crash: emptyGame(),
	dice: emptyGame(),
	plinko: emptyGame(),
});
const initial = (): StoredWallet => ({
	balanceMinor: 100_000,
	activeRound: null,
	commitment: null,
	history: [],
	pending: null,
	transactions: [],
	games: emptyGames(),
});

export function gameState<G extends ArcadeGame>(
	state: StoredWallet,
	game: G,
): StoredGame<G> {
	return state.games[game] as StoredGame<G>;
}

function canReset(state: StoredWallet): boolean {
	return (
		!state.activeRound &&
		!state.pending &&
		Object.values(state.games).every((g) => !g.activeRound && !g.pending)
	);
}

function gameView<G extends ArcadeGame>(
	block: StoredGame<G>,
): GameWalletSnapshot<G> {
	return { ...block, pending: block.pending?.kind ?? null };
}

function view(state: StoredWallet): WalletSnapshot {
	return {
		balance: state.balanceMinor / 100,
		commitment: state.commitment,
		activeRound: state.activeRound,
		history: state.history,
		pending: state.pending?.kind ?? null,
		crash: gameView(state.games.crash),
		dice: gameView(state.games.dice),
		plinko: gameView(state.games.plinko),
		canReset: canReset(state),
	};
}

function parse(raw: string | null): StoredWallet {
	if (raw === null) return initial();
	const state: StoredWallet = JSON.parse(raw);
	if (
		!Number.isSafeInteger(state.balanceMinor) ||
		state.balanceMinor < 0 ||
		!Array.isArray(state.history) ||
		!Array.isArray(state.transactions)
	)
		throw new Error("The saved demo wallet could not be read.");
	// Wallets from the Mines-only release have all their original fields at the root.
	state.games ??= emptyGames();
	return state;
}

let previousRaw: string | null = null;
let snapshot = view(initial());
export function getSnapshot(): WalletSnapshot {
	if (typeof window === "undefined") return snapshot;
	const raw = window.localStorage.getItem(key);
	if (raw !== previousRaw) {
		snapshot = view(parse(raw));
		previousRaw = raw;
	}
	return snapshot;
}
export function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	function changed(event: StorageEvent) {
		if (event.key === key || event.key === null) listener();
	}
	const browser = window;
	browser.addEventListener("storage", changed);
	return () => {
		listeners.delete(listener);
		browser.removeEventListener("storage", changed);
	};
}
export function read(): StoredWallet {
	return parse(window.localStorage.getItem(key));
}
export function save(state: StoredWallet): void {
	const raw = JSON.stringify(state);
	window.localStorage.setItem(key, raw);
	previousRaw = raw;
	snapshot = view(state);
	for (const listener of listeners) listener();
}

// Separate round-request locks keep a slow request for another game from delaying Crash cashout.
const queues = new Map<string, Promise<unknown>>();
export async function withLock<T>(
	scope: string,
	work: () => Promise<T> | T,
): Promise<T> {
	const name = scope ? key + ":" + scope : key;
	if (globalThis.navigator?.locks)
		return await navigator.locks.request(name, async () => work());
	const result = (queues.get(name) ?? Promise.resolve()).then(work, work);
	queues.set(
		name,
		result.catch(() => undefined),
	);
	return result;
}
export function editWallet<T>(change: (state: StoredWallet) => T): Promise<T> {
	return withLock("", () => change(read()));
}

export const getBalance = (): number => getSnapshot().balance;
export function applyDelta(balance: number, delta: number): number {
	const next = balance + delta;
	if (!Number.isSafeInteger(next))
		throw new Error("This amount exceeds the demo wallet limit.");
	if (next < 0) throw new Error("Insufficient demo coins.");
	return next;
}

// A paid round must be able to settle even if every other outstanding round also wins.
export function ensurePayoutFits(state: StoredWallet): void {
	let maximum = state.balanceMinor;
	const mines =
		state.activeRound ||
		(state.pending?.kind === "start" ? state.pending : null);
	if (mines)
		maximum = applyDelta(
			maximum,
			minesPayout(
				mines.stakeMinor,
				mines.mineCount,
				25 - mines.mineCount,
			),
		);
	for (const block of Object.values(state.games)) {
		const wager =
			block.activeRound ||
			(block.pending?.kind === "start" ? block.pending : null);
		if (wager)
			maximum = applyDelta(
				maximum,
				maxArcadePayout(wager.game, wager.settings, wager.stakeMinor),
			);
	}
}

export function validateClientSeed(seed: string): void {
	if (
		typeof seed !== "string" ||
		!seed.trim() ||
		seed.length > 128 ||
		/[\x00-\x1f\x7f]/.test(seed)
	)
		throw new Error(
			"Enter a client seed of 1 to 128 characters without control characters.",
		);
}
function transact(coins: number, id: string, credit: boolean): Promise<number> {
	return editWallet((state) => {
		if (typeof id !== "string" || !id.trim())
			throw new Error("A transaction ID is required.");
		const amount = Math.round(coins * 100);
		if (
			!Number.isSafeInteger(amount) ||
			amount <= 0 ||
			amount / 100 !== coins
		)
			throw new Error(
				"Enter a positive amount with at most two decimal places.",
			);
		const delta = credit ? amount : -amount;
		const existing = state.transactions.find((tx) => tx.id === id);
		if (existing) {
			if (existing.delta !== delta)
				throw new Error(
					"This transaction ID was used for another amount.",
				);
			return state.balanceMinor / 100;
		}
		state.balanceMinor = applyDelta(state.balanceMinor, delta);
		if (credit) ensurePayoutFits(state);
		state.transactions.push({ id, delta });
		save(state);
		return state.balanceMinor / 100;
	});
}
export const placeBet = (
	coins: number,
	transactionId: string,
): Promise<number> => transact(coins, transactionId, false);
export const creditWin = (
	coins: number,
	transactionId: string,
): Promise<number> => transact(coins, transactionId, true);
export function reset(): Promise<number> {
	return editWallet((state) => {
		if (!canReset(state))
			throw new Error(
				"Finish the current round before resetting your demo coins.",
			);
		state.balanceMinor = 100_000;
		save(state);
		return state.balanceMinor / 100;
	});
}

export function prepareReceipt(
	game: ArcadeGame | "mines",
): Promise<ArcadeCommitment> {
	return withLock("commit", async () => {
		const state = read();
		const current = (game === "mines" ? state : state.games[game])
			.commitment;
		if (current) return current;
		const receipt: ArcadeCommitment = await api(
			"/originals/" + game + "/commit",
			{},
		);
		if (
			typeof receipt?.commitmentId !== "string" ||
			!receipt.commitmentId ||
			!/^[0-9a-f]{64}$/.test(receipt.serverSeedHash) ||
			!Number.isSafeInteger(receipt.nonce) ||
			receipt.nonce < 0
		)
			throw new Error("The server returned an invalid commitment.");
		return editWallet((latest) => {
			const block = game === "mines" ? latest : latest.games[game];
			if (block.commitment) return block.commitment;
			block.commitment = receipt;
			save(latest);
			return receipt;
		});
	});
}
