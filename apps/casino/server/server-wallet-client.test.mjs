import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { DatabaseSync } from "node:sqlite";
import {
	initOriginalMines,
	commitMines,
	startMines,
	revealMines,
	cashoutMines,
} from "./original-mines.mjs";
import { initArcadeRounds } from "./arcade-rounds.mjs";
import {
	initGuestWallets,
	openGuestWallet,
	resetGuestWallet,
	guestGame,
} from "./guest-wallet.mjs";
import { deriveMines } from "../shared/mines.mjs";

const walletPath = fileURLToPath(
	new URL("../src/originals/wallet.ts", import.meta.url),
);
const bundle = await build({
	configFile: false,
	logLevel: "silent",
	build: { ssr: walletPath, write: false, minify: false },
});
const code =
	"data:text/javascript;base64," +
	Buffer.from(bundle.output[0].code).toString("base64");
let sequence = 0;
async function environment(t) {
	const db = new DatabaseSync(":memory:");
	initOriginalMines(db);
	initArcadeRounds(db);
	initGuestWallets(db);
	const storage = new Map();
	const browser = Object.assign(new EventTarget(), {
		localStorage: {
			getItem: (key) => storage.get(key) ?? null,
			setItem: (key, value) => storage.set(key, value),
		},
	});
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: browser,
	});
	t.after(() => {
		delete globalThis.window;
		db.close();
	});
	const state = {
		token: null,
		dropped: "",
		corruptNext: false,
		calls: [],
		legacyOwner: "testDemoWalletOwner00000000000000000000000",
	};
	t.mock.method(globalThis, "fetch", async (url, opts) => {
		const body = opts.body ? JSON.parse(opts.body) : {};
		state.calls.push({ url, body });
		let result;
		try {
			if (url === "/api/v2/originals/wallet") {
				const opening = openGuestWallet(db, state.token);
				state.token = opening.token;
				result = opening.wallet;
			} else if (url === "/api/v2/originals/wallet/reset")
				result = resetGuestWallet(db, state.token, body);
			else if (url.startsWith("/api/v2/originals/")) {
				const [game, action, roundId] = url
					.substring("/api/v2/originals/".length)
					.split("/");
				result = guestGame(
					db,
					state.token,
					game,
					action,
					roundId ? { roundId } : body,
				);
			} else {
				assert.ok(url.startsWith("/api/originals/mines/"));
				const action = url.split("/").at(-1);
				result = {
					start: startMines,
					reveal: revealMines,
					cashout: cashoutMines,
				}[action](db, state.legacyOwner, body);
			}
		} catch (e) {
			if (!e.status) throw e;
			return Response.json({ error: e.message }, { status: e.status });
		}
		if (state.held?.path === url) {
			const held = state.held;
			state.held = null;
			held.entered.resolve();
			await held.gate.promise;
		}
		if (state.dropped === url) {
			state.dropped = "";
			throw new Error("Response lost after commit");
		}
		if (state.corruptNext && result.serverSeed) {
			state.corruptNext = false;
			result = { ...result, serverSeed: "f".repeat(64) };
		}
		return Response.json(result);
	});
	return {
		db,
		state,
		storage,
		openTab: () => import(code + "#tab" + sequence++),
	};
}

test("v2 browser wallet uses the server after local tampering, resumes lost commands without another debit, and checks retained proofs", async (t) => {
	const { db, state, storage, openTab } = await environment(t);
	storage.set(
		"eatbet.originals.wallet.v1",
		JSON.stringify({
			balanceMinor: 99999999,
			commitment: null,
			pending: null,
			activeRound: null,
			history: [],
			transactions: [],
		}),
	);
	const first = await openTab();
	assert.equal(first.getSnapshot().walletStatus, "loading");
	await first.bootstrapWallet();
	assert.equal(first.getBalance(), 1000);
	const receipt = await first.prepareCommitment();
	state.dropped = "/api/v2/originals/mines/start";
	await assert.rejects(
		first.startRound(10, 3, "browser-test", receipt.commitmentId),
		/interrupted/,
	);
	assert.equal(first.getSnapshot().pending, "start");
	const second = await openTab();
	await second.bootstrapWallet();
	const round = second.getSnapshot().activeRound;
	assert.equal(second.getBalance(), 990);
	assert.equal(second.getSnapshot().pending, null);
	assert.equal(
		db
			.prepare(
				"SELECT count(*) AS n FROM original_wallet_transfers WHERE kind='stake'",
			)
			.get().n,
		1,
	);
	const ids = state.calls
		.filter((call) => call.url.endsWith("/mines/start"))
		.map((call) => call.body.requestId);
	assert.equal(ids.length, 2);
	assert.equal(ids[0], ids[1]);
	await assert.rejects(second.reset(), /Finish/);
	const { server_seed: seed } = db
		.prepare(
			"SELECT server_seed FROM original_mines_rounds WHERE round_id=?",
		)
		.get(round.roundId);
	const mineIndices = await deriveMines(
		seed,
		round.clientSeed,
		round.nonce,
		round.mineCount,
	);
	await second.revealTile(
		[...Array(25).keys()].find((tile) => !mineIndices.includes(tile)),
	);
	state.corruptNext = true;
	await assert.rejects(second.cashOut(), /proof failed/);
	assert.equal(second.getSnapshot().pending, "cashout");
	const paid = await second.resumeRound();
	assert.equal(paid.status, "cashed_out");
	const third = await openTab();
	await third.bootstrapWallet();
	assert.equal(third.getSnapshot().history[0].roundId, round.roundId);
	assert.equal(third.getBalance(), 990 + paid.payoutMinor / 100);
	assert.equal(third.getSnapshot().activeRound, null);
	assert.equal(
		db
			.prepare(
				"SELECT count(*) AS n FROM original_wallet_transfers WHERE kind='payout'",
			)
			.get().n,
		1,
	);
	assert.equal(
		db
			.prepare(
				"SELECT count(*) AS n FROM original_wallet_transfers WHERE kind='opening'",
			)
			.get().n,
		1,
	);
	state.dropped = "/api/v2/originals/wallet/reset";
	await assert.rejects(third.reset(), /interrupted/);
	const fourth = await openTab();
	await fourth.bootstrapWallet();
	assert.equal(fourth.getBalance(), 1000);
	assert.equal(
		db
			.prepare(
				"SELECT count(*) AS n FROM original_wallet_transfers WHERE kind='reset'",
			)
			.get().n,
		1,
	);
});

test("a v1 pending start drains against its original owner, settles before v2, and survives as an archived proof", async (t) => {
	const { db, state, storage, openTab } = await environment(t);
	const receipt = commitMines(db, state.legacyOwner);
	const intent = {
		kind: "start",
		requestId: "request-from-v1",
		commitmentId: receipt.commitmentId,
		clientSeed: "legacy",
		mineCount: 1,
		stakeMinor: 1000,
	};
	const prior = startMines(db, state.legacyOwner, intent);
	storage.set(
		"eatbet.originals.wallet.v1",
		JSON.stringify({
			balanceMinor: 122000,
			commitment: receipt,
			pending: intent,
			activeRound: null,
			history: [],
			transactions: [],
		}),
	);
	const tab = await openTab();
	await tab.bootstrapWallet();
	assert.equal(tab.getSnapshot().walletVersion, 1);
	assert.equal(tab.getSnapshot().activeRound.roundId, prior.roundId);
	assert.equal(state.token, null);
	await assert.rejects(
		tab.startRound(5, 5, "future", receipt.commitmentId),
		/previous round/,
	);
	const { server_seed: seed } = db
		.prepare(
			"SELECT server_seed FROM original_mines_rounds WHERE round_id=?",
		)
		.get(prior.roundId);
	const mines = await deriveMines(
		seed,
		prior.clientSeed,
		prior.nonce,
		prior.mineCount,
	);
	await tab.revealTile(mines[0]);
	assert.equal(tab.getSnapshot().walletVersion, 2);
	assert.equal(tab.getBalance(), 1000);
	assert.equal(tab.getSnapshot().history[0].roundId, prior.roundId);
	assert.equal(tab.getSnapshot().history[0].serverSeed, seed);
	assert.equal(tab.getSnapshot().archivedRounds, 1);
	assert.equal(tab.getSnapshot().history[0].archived, true);
	assert.equal(
		db.prepare("SELECT count(*) AS n FROM original_wallet_transfers").get()
			.n,
		1,
	);
	const next = await openTab();
	await next.bootstrapWallet();
	assert.equal(next.getSnapshot().history[0].roundId, prior.roundId);
});

test("the shared server wallet survives all instant games, Crash polling, simultaneous starts and cross-tab refresh", async (t) => {
	const { db, openTab } = await environment(t);
	const first = await openTab(),
		second = await openTab();
	await Promise.all([first.bootstrapWallet(), second.bootstrapWallet()]);
	const [dice, plinko, crash] = await Promise.all(
		["dice", "plinko", "crash"].map((game) =>
			first.prepareGameCommitment(game),
		),
	);
	const roll = await first.playDice({
		betCoins: 5,
		clientSeed: "dice",
		commitmentId: dice.commitmentId,
		direction: "under",
		target: 45,
	});
	const drop = await first.playPlinko({
		betCoins: 4,
		clientSeed: "plinko",
		commitmentId: plinko.commitmentId,
		risk: "high",
	});
	const flight = await first.startCrash({
		betCoins: 2,
		clientSeed: "crash",
		commitmentId: crash.commitmentId,
	});
	if (flight.status === "active") {
		const live = await first.refreshCrash(flight.roundId);
		if (live.status === "active") await first.cashOutCrash(flight.roundId);
	}
	await second.prepareCommitment();
	const commitment = second.getSnapshot().commitment;
	const calls = await Promise.allSettled([
		first.startRound(1, 2, "mines", commitment.commitmentId),
		second.startRound(1, 2, "mines", commitment.commitmentId),
	]);
	assert.ok(calls.some((result) => result.status === "fulfilled"));
	const latest = await openTab();
	await latest.bootstrapWallet();
	assert.equal(latest.getSnapshot().dice.history[0].roundId, roll.roundId);
	assert.equal(latest.getSnapshot().plinko.history[0].roundId, drop.roundId);
	assert.equal(latest.getSnapshot().crash.history[0].roundId, flight.roundId);
	const sum = db
		.prepare(
			"SELECT SUM(delta_minor) AS n FROM original_wallet_postings WHERE account='player'",
		)
		.get().n;
	assert.equal(latest.getBalance(), sum / 100);
	assert.equal(
		db
			.prepare(
				"SELECT count(*) AS n FROM original_wallet_transfers WHERE kind='stake'",
			)
			.get().n,
		4,
	);
});

function holdNext(state, path) {
	const held = {
		path,
		entered: Promise.withResolvers(),
		gate: Promise.withResolvers(),
	};
	state.held = held;
	return held;
}

async function focusUntil(tab, predicate) {
	let timer, off;
	try {
		const ready = new Promise((resolve, reject) => {
			off = tab.subscribe(() => {
				if (predicate(tab.getSnapshot())) resolve();
			});
			timer = setTimeout(
				() =>
					reject(
						new Error("Wallet did not reconcile after refocus."),
					),
				3000,
			);
		});
		window.dispatchEvent(new Event("focus"));
		await ready;
	} finally {
		off();
		clearTimeout(timer);
	}
}

test("a delayed wallet snapshot cannot rewind a newer accepted revision", async (t) => {
	const { state, openTab } = await environment(t);
	const tab = await openTab();
	await tab.bootstrapWallet();
	const dice = await tab.prepareGameCommitment("dice");
	const hold = holdNext(state, "/api/v2/originals/wallet");
	const earlier = tab.playDice({
		betCoins: 2,
		clientSeed: "earlier",
		direction: "under",
		target: 50,
		commitmentId: dice.commitmentId,
	});
	await hold.entered.promise;
	try {
		const plinko = await tab.prepareGameCommitment("plinko");
		const later = await tab.playPlinko({
			betCoins: 3,
			clientSeed: "later",
			risk: "medium",
			commitmentId: plinko.commitmentId,
		});
		const finalBalance = tab.getBalance();
		hold.gate.resolve();
		await earlier;
		assert.equal(tab.getBalance(), finalBalance);
		assert.equal(
			tab.getSnapshot().plinko.history[0].roundId,
			later.roundId,
		);
		assert.equal(tab.getSnapshot().dice.history.length, 1);
	} finally {
		hold.gate.resolve();
	}
});

test("switching a guest cookie during a command isolates saved requests and ignores the old response", async (t) => {
	const { db, state, storage, openTab } = await environment(t);
	const tab = await openTab();
	await tab.bootstrapWallet();
	const mine = await tab.prepareCommitment();
	const hold = holdNext(state, "/api/v2/originals/mines/start");
	const inFlight = tab.startRound(
		127,
		1,
		"before-cookie-change",
		mine.commitmentId,
	);
	await hold.entered.promise;
	try {
		const oldToken = state.token;
		state.token = null;
		await focusUntil(
			tab,
			(view) =>
				state.token &&
				state.token !== oldToken &&
				!view.commitment &&
				!view.pending,
		);
		assert.equal(tab.getBalance(), 1000);
		hold.gate.resolve();
		await assert.rejects(inFlight, /wallet changed/);
		assert.equal(tab.getSnapshot().activeRound, null);
		assert.equal(tab.getSnapshot().pending, null);
		assert.equal(
			openGuestWallet(db, state.token).wallet.balanceMinor,
			100000,
		);
		assert.equal(openGuestWallet(db, oldToken).wallet.balanceMinor, 87300);
		assert.equal(await tab.resumeRound(), null);
		// A local v1 balance or fictitious pending round cannot replace an established v2 guest.
		storage.set(
			"eatbet.originals.wallet.v1",
			JSON.stringify({
				balanceMinor: 999999,
				pending: { kind: "start", requestId: "made-up" },
				history: [],
				transactions: [],
			}),
		);
		const reloaded = await openTab();
		await reloaded.bootstrapWallet();
		assert.equal(reloaded.getSnapshot().walletVersion, 2);
		assert.equal(reloaded.getBalance(), 1000);
		assert.equal(reloaded.getSnapshot().pending, null);
	} finally {
		hold.gate.resolve();
	}
});
