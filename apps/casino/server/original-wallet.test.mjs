import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { deriveMines, verifyMinesRound } from "../shared/mines.mjs";
import {
	initOriginalMines,
	commitMines,
	startMines,
	revealMines,
	cashoutMines,
} from "./original-mines.mjs";

async function setupWallet(t) {
	const db = new DatabaseSync(":memory:");
	initOriginalMines(db);
	t.after(() => db.close());
	const owner = "testDemoWalletOwner00000000000000000000";
	const walletPath = fileURLToPath(
		new URL("../src/originals/legacy-wallet.ts", import.meta.url),
	);
	const bundle = await build({
		configFile: false,
		logLevel: "silent",
		build: { ssr: walletPath, write: false, minify: false },
	});
	const moduleUrl =
		"data:text/javascript;base64," +
		Buffer.from(
			bundle.output[0].code + "\n//# sourceURL=eatbet-wallet-test.js",
		).toString("base64");
	// Node versions without a native Web Locks API share the same lock across the two simulated tabs.
	if (!navigator.locks) {
		const queues = new Map();
		Object.defineProperty(navigator, "locks", {
			configurable: true,
			value: {
				request: (name, action) => {
					const result = (queues.get(name) ?? Promise.resolve()).then(
						action,
					);
					queues.set(
						name,
						result.catch(() => {}),
					);
					return result;
				},
			},
		});
		t.after(() => {
			delete navigator.locks;
		});
	}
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

	const firstTab = await import(moduleUrl + "#first");
	const secondTab = await import(moduleUrl + "#second");
	t.after(() => {
		delete globalThis.window;
	});
	return { db, owner, firstTab, secondTab, storage };
}

test("Mines wallet recovers lost responses once, keeps verified history and serializes game actions", async (t) => {
	const { db, owner, firstTab, secondTab } = await setupWallet(t);
	const commands = {
		commit: commitMines,
		start: startMines,
		reveal: revealMines,
		cashout: cashoutMines,
	};
	const requestIds = { commit: [], start: [], reveal: [], cashout: [] };
	let dropResponse;
	let badProof = false;
	t.mock.method(globalThis, "fetch", async (url, options) => {
		const action = url.split("/").at(-1);
		const body = JSON.parse(options.body);
		requestIds[action].push(body.requestId);
		const round = commands[action](db, owner, body);
		if (action === dropResponse) {
			dropResponse = undefined;
			throw new Error("connection closed after server commit");
		}
		if (badProof && round.serverSeed) round.serverSeed = "0".repeat(64);
		return Response.json(round);
	});

	let changes = 0;
	const unsubscribe = firstTab.subscribe(() => {
		changes++;
	});
	t.after(unsubscribe);
	assert.equal(firstTab.getBalance(), 1000);
	const [receipt, duplicate] = await Promise.all([
		firstTab.prepareCommitment(),
		secondTab.prepareCommitment(),
	]);
	assert.deepEqual(receipt, duplicate);
	assert.equal(requestIds.commit.length, 1);
	const untouched = firstTab.getSnapshot();
	assert.equal(untouched, firstTab.getSnapshot());
	await assert.rejects(
		firstTab.startRound(10, 3, "玩家", "wrong receipt"),
		/commitment/,
	);
	assert.equal(firstTab.getBalance(), 1000);
	dropResponse = "start";
	await assert.rejects(
		firstTab.startRound(10, 3, "玩家", receipt.commitmentId),
		/interrupt/,
	);
	assert.equal(secondTab.getBalance(), 990);
	assert.equal(secondTab.getSnapshot().pending, "start");
	await assert.rejects(secondTab.reset(), /Finish/);
	const live = await secondTab.resumeRound();
	assert.equal(live.status, "active");
	assert.deepEqual(requestIds.start, [
		requestIds.start[0],
		requestIds.start[0],
	]);
	assert.equal(firstTab.getBalance(), 990);
	await firstTab.startRound(10, 3, "玩家", receipt.commitmentId);
	assert.equal(requestIds.start.length, 2);

	async function safeTile(round) {
		const seed = db
			.prepare(
				"SELECT server_seed FROM original_mines_rounds WHERE round_id=?",
			)
			.get(round.roundId).server_seed;
		const mines = await deriveMines(
			seed,
			round.clientSeed,
			round.nonce,
			round.mineCount,
		);
		return Array.from({ length: 25 }, (_, i) => i).find(
			(i) => !mines.includes(i),
		);
	}
	const safe = await safeTile(live);
	const [openA, openB] = await Promise.all([
		firstTab.revealTile(safe),
		secondTab.revealTile(safe),
	]);
	assert.deepEqual(openA.revealed, [safe]);
	assert.deepEqual(openB.revealed, [safe]);
	assert.equal(requestIds.reveal.length, 1);
	dropResponse = "cashout";
	await assert.rejects(secondTab.cashOut(), /interrupt/);
	badProof = true;
	await assert.rejects(firstTab.resumeRound(), /proof/);
	assert.equal(firstTab.getBalance(), 990);
	assert.equal(firstTab.getSnapshot().history.length, 0);
	badProof = false;
	const [settled] = await Promise.all([
		secondTab.resumeRound(),
		firstTab.resumeRound(),
	]);
	assert.equal(settled.status, "cashed_out");
	assert.equal(new Set(requestIds.cashout).size, 1);
	assert.equal(firstTab.getBalance(), (99000 + settled.payoutMinor) / 100);
	const [entry] = firstTab.getSnapshot().history;
	assert.deepEqual(entry.commitment, receipt);
	assert.equal(await verifyMinesRound(entry, receipt), true);
	assert.equal(firstTab.getSnapshot().activeRound, null);
	assert.equal(firstTab.getSnapshot().pending, null);

	for (let i = 0; i < 10; i++) {
		const commit = await firstTab.prepareCommitment();
		const active = await firstTab.startRound(
			1,
			24,
			"all-safe-autocash",
			commit.commitmentId,
		);
		const result = await firstTab.revealTile(await safeTile(active));
		assert.equal(result.status, "cashed_out");
	}
	assert.equal(firstTab.getSnapshot().history.length, 10);
	assert.ok(
		!firstTab
			.getSnapshot()
			.history.some((item) => item.roundId === settled.roundId),
	);
	const nextReceipt = await firstTab.prepareCommitment();
	const highStake = await firstTab.startRound(
		1001,
		3,
		"loss",
		nextReceipt.commitmentId,
	);
	const lossSeed = db
		.prepare(
			"SELECT server_seed FROM original_mines_rounds WHERE round_id=?",
		)
		.get(highStake.roundId).server_seed;
	const [mine] = await deriveMines(
		lossSeed,
		highStake.clientSeed,
		highStake.nonce,
		highStake.mineCount,
	);
	const balanceAfterWager = firstTab.getBalance();
	const lost = await firstTab.revealTile(mine);
	assert.equal(lost.status, "lost");
	assert.equal(firstTab.getBalance(), balanceAfterWager);
	assert.equal(
		await verifyMinesRound(firstTab.getSnapshot().history[0], nextReceipt),
		true,
	);
	assert.ok(changes > 0);

	assert.equal(await firstTab.reset(), 1000);
	assert.equal(await firstTab.placeBet(25, "test-bet"), 975);
	assert.equal(await secondTab.placeBet(25, "test-bet"), 975);
	await assert.rejects(firstTab.creditWin(5, "test-bet"), /another amount/);
	await assert.rejects(
		firstTab.placeBet(976, "test-insufficient"),
		/Insufficient/,
	);
	assert.equal(await firstTab.creditWin(7.25, "test-win"), 982.25);
	assert.equal(await secondTab.creditWin(7.25, "test-win"), 982.25);
	assert.equal(await secondTab.reset(), 1000);
	assert.equal(await firstTab.creditWin(7.25, "test-win"), 1000);
});

test("one saved wallet settles overlapping games, verifies replayed proofs, and restores expired Crash rounds", async (t) => {
	const {
		db,
		owner,
		firstTab: a,
		secondTab: b,
		storage,
	} = await setupWallet(t);
	const {
		initArcadeRounds,
		commitArcade,
		startArcade,
		cashoutArcade,
		getArcadeRound,
	} = await import("./arcade-rounds.mjs");
	const { deriveArcadeOutcome, verifyArcadeRound } =
		await import("../shared/arcade-math.mjs");
	initArcadeRounds(db);
	let now = 1_800_000_000_000;
	let drop, corrupt, pauseDice;
	const sent = [];
	t.mock.method(globalThis, "fetch", async (url, options) => {
		const [, , , game, action, id] = url.split("/");
		const body = options.body && JSON.parse(options.body);
		sent.push({ game, action, id: body?.requestId });
		let round;
		if (game === "mines") round = revealMines(db, owner, body);
		else if (action === "commit") round = commitArcade(db, owner, game);
		else if (action === "round")
			round = getArcadeRound(db, owner, game, id, now);
		else if (action === "start")
			round = startArcade(db, owner, game, body, now);
		else round = cashoutArcade(db, owner, game, body, now);
		if (game === "dice" && action === "start" && pauseDice) {
			pauseDice.started();
			await pauseDice.release;
			pauseDice = null;
		}
		if (drop === game + "/" + action) {
			drop = null;
			throw Error("response lost");
		}
		if (corrupt === game && round.serverSeed)
			round.serverSeed = "0".repeat(64);
		return Response.json(round);
	});
	const minesReceipt = commitMines(db, owner);
	const mines = startMines(db, owner, {
		...minesReceipt,
		clientSeed: "saved",
		stakeMinor: 25000,
		mineCount: 3,
		requestId: crypto.randomUUID(),
	});
	storage.set(
		"eatbet.originals.wallet.v1",
		JSON.stringify({
			balanceMinor: 75000,
			commitment: minesReceipt,
			activeRound: mines,
			history: [],
			pending: null,
			transactions: [{ id: "legacy-credit", delta: 100 }],
		}),
	);
	assert.equal(a.getBalance(), 750);
	assert.equal(a.getSnapshot().activeRound.roundId, mines.roundId);
	assert.equal(a.getSnapshot().canReset, false);
	assert.equal(await b.creditWin(1, "legacy-credit"), 750);

	async function crashInput(betCoins, autoCashout) {
		const receipt = await a.prepareGameCommitment("crash");
		const seed = db
			.prepare(
				"SELECT server_seed FROM original_arcade_rounds WHERE commitment_id=?",
			)
			.get(receipt.commitmentId).server_seed;
		for (let i = 0; i < 512; i++) {
			const clientSeed = "flight-" + i;
			if (
				(
					await deriveArcadeOutcome(
						"crash",
						seed,
						clientSeed,
						receipt.nonce,
					)
				).crashPoint > 3
			)
				return {
					betCoins,
					autoCashout,
					clientSeed,
					commitmentId: receipt.commitmentId,
				};
		}
		throw Error("fixture could not obtain a long flight");
	}
	const flight = await a.startCrash(await crashInput(500));
	assert.equal(a.getBalance(), 250);
	const [dice, plinko] = await Promise.all([
		a.prepareGameCommitment("dice"),
		b.prepareGameCommitment("plinko"),
	]);
	const roll = {
		betCoins: 200,
		direction: "under",
		target: 50,
		commitmentId: dice.commitmentId,
		clientSeed: "dice",
	};
	await assert.rejects(
		a.playDice({ ...roll, betCoins: 251 }),
		/Insufficient/,
	);
	const started = Promise.withResolvers(),
		release = Promise.withResolvers();
	pauseDice = { started: started.resolve, release: release.promise };
	corrupt = "dice";
	const rolling = a.playDice(roll);
	await started.promise;
	assert.equal(b.getBalance(), 50);
	const ball = {
		betCoins: 60,
		risk: "high",
		commitmentId: plinko.commitmentId,
		clientSeed: "ball",
	};
	await assert.rejects(b.playPlinko(ball), /Insufficient/);
	// A pending request for Dice must not block a time-sensitive flight cashout.
	now += 1100;
	drop = "crash/cashout";
	await assert.rejects(b.cashOutCrash(flight.roundId), /interrupt/);
	const result = await b.resumeGame("crash");
	assert.equal(result.status, "won");
	const cashouts = sent.filter(
		(r) => r.game === "crash" && r.action === "cashout",
	);
	assert.equal(cashouts.length, 2);
	assert.equal(cashouts[0].id, cashouts[1].id);
	const paid = await b.playPlinko(ball);
	assert.deepEqual(await a.playPlinko(ball), paid);
	release.resolve();
	await assert.rejects(rolling, /proof/);
	assert.equal(a.getSnapshot().dice.pending, "start");
	assert.equal(a.getSnapshot().dice.history.length, 0);
	corrupt = null;
	const rolled = await b.resumeGame("dice");
	assert.equal(await verifyArcadeRound(rolled, dice), true);
	assert.equal(await verifyArcadeRound(paid, plinko), true);
	assert.equal(
		Math.round(a.getBalance() * 100),
		75000 -
			50000 -
			20000 -
			6000 +
			result.payoutMinor +
			paid.payoutMinor +
			rolled.payoutMinor,
	);

	// Replaying start returns its original live response, then GET settles against the current server clock.
	const auto = await crashInput(1, 1.2);
	drop = "crash/start";
	await assert.rejects(a.startCrash(auto), /interrupt/);
	now += 3000;
	const recovered = await b.resumeGame("crash");
	assert.equal(recovered.status, "won");
	assert.equal(recovered.result.cashoutKind, "auto");
	assert.equal(b.getSnapshot().crash.activeRound, null);
	assert.equal(b.getSnapshot().crash.history.length, 2);
	assert.equal(
		(await a.cashOutCrash(recovered.roundId)).roundId,
		recovered.roundId,
	);

	for (let index = 0; index < 11; index++) {
		const d = await a.prepareGameCommitment("dice"),
			p = await b.prepareGameCommitment("plinko");
		await Promise.all([
			a.playDice({ ...roll, betCoins: 1, commitmentId: d.commitmentId }),
			b.playPlinko({
				...ball,
				betCoins: 1,
				commitmentId: p.commitmentId,
			}),
		]);
		const active = await a.startCrash(await crashInput(1));
		now += 60_000;
		assert.equal((await b.refreshCrash(active.roundId)).status, "lost");
	}
	for (const game of ["crash", "dice", "plinko"]) {
		const history = a.getSnapshot()[game].history;
		assert.equal(history.length, 10);
		assert.equal(new Set(history.map((r) => r.roundId)).size, 10);
		assert.ok(
			(
				await Promise.all(
					history.map((r) => verifyArcadeRound(r, r.commitment)),
				)
			).every(Boolean),
		);
	}
	await assert.rejects(b.reset(), /Finish/);
	const savedSeed = db
		.prepare(
			"SELECT server_seed FROM original_mines_rounds WHERE round_id=?",
		)
		.get(mines.roundId).server_seed;
	const [mine] = await deriveMines(
		savedSeed,
		mines.clientSeed,
		mines.nonce,
		mines.mineCount,
	);
	assert.equal((await a.revealTile(mine)).status, "lost");
	assert.equal(a.getSnapshot().canReset, true);
	assert.equal(await a.reset(), 1000);
	assert.equal(a.getSnapshot().crash.history.length, 10);
});
