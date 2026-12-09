import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import { once } from "node:events";
import {
	initOriginalMines,
	commitMines,
	startMines,
	revealMines,
	cashoutMines,
	getMinesRound,
} from "./original-mines.mjs";
import {
	deriveMines,
	hashMinesSeed,
	maxMinesStakeCoins,
	minesMultiplier,
	minesPayout,
	minesShuffle,
	verifyMinesRound,
} from "../shared/mines.mjs";

function database(t, path = ":memory:") {
	const db = new DatabaseSync(path);
	initOriginalMines(db);
	t.after(() => db.close());
	return db;
}

const owner = randomBytes(32).toString("base64url");
const outsider = randomBytes(32).toString("base64url");
const bet = (commitment) => ({
	commitmentId: commitment.commitmentId,
	mineCount: 5,
	stakeMinor: 100,
	requestId: "start",
	clientSeed: "café 👋",
});

async function testBoard(db, round) {
	// Inspect the test database to drive both branches. No active API exposes this value.
	const { seed } = db
		.prepare(
			"SELECT server_seed AS seed FROM original_mines_rounds WHERE round_id=?",
		)
		.get(round.roundId);
	const mines = await deriveMines(
		seed,
		round.clientSeed,
		round.nonce,
		round.mineCount,
	);
	const safe = Array.from({ length: 25 }, (_, index) => index).filter(
		(tile) => !mines.includes(tile),
	);
	return { mines, safe };
}

test("commit precedes configuration and the authenticated browser resumes its original round", async (t) => {
	const db = database(t);
	assert.throws(() => commitMines(db, "short"), { status: 401 });
	const receipt = commitMines(db, owner);
	assert.deepEqual(Object.keys(receipt).sort(), [
		"commitmentId",
		"nonce",
		"serverSeedHash",
	]);
	assert.match(receipt.serverSeedHash, /^[a-f0-9]{64}$/);
	assert.equal(receipt.nonce, 0);
	assert.deepEqual(commitMines(db, owner), receipt);
	const data = bet(receipt);
	const round = startMines(db, owner, data);
	assert.equal(round.status, "active");
	assert.equal(round.serverSeedHash, receipt.serverSeedHash);
	assert.equal(round.serverSeed, undefined);
	assert.equal(round.mines, undefined);
	assert.equal(round.payoutMinor, 0);
	assert.deepEqual(getMinesRound(db, owner, round.roundId), round);
	assert.throws(() => getMinesRound(db, outsider, round.roundId), {
		status: 404,
	});
	assert.throws(() => startMines(db, outsider, data), { status: 404 });
	assert.throws(
		() => startMines(db, owner, { ...data, requestId: "new-id" }),
		{ status: 409 },
	);
	assert.throws(() => startMines(db, owner, { ...data, stakeMinor: 200 }), {
		status: 409,
	});
	const next = commitMines(db, owner);
	assert.equal(next.nonce, 1);
	assert.throws(
		() => startMines(db, owner, { ...bet(next), requestId: "new-id" }),
		{ status: 409 },
	);
	assert.deepEqual(startMines(db, owner, data), round);
	const storedOwners = db
		.prepare("SELECT DISTINCT owner FROM original_mines_rounds")
		.all();
	assert.ok(
		storedOwners.every(
			(row) => row.owner !== owner && /^[a-f0-9]{64}$/.test(row.owner),
		),
	);
	const { safe } = await testBoard(db, round);
	const reveal = { roundId: round.roundId, tile: safe[0], requestId: "tile" };
	const opened = revealMines(db, owner, reveal);
	assert.deepEqual(opened.revealed, [safe[0]]);
	assert.equal(opened.cashoutMinor, 125);
	assert.equal(opened.serverSeed, undefined);
	assert.deepEqual(
		revealMines(db, owner, { ...reveal, requestId: "another" }),
		opened,
	);
	const close = { roundId: round.roundId, requestId: "cashout" };
	const final = cashoutMines(db, owner, close);
	assert.equal(final.status, "cashed_out");
	assert.equal(final.payoutMinor, 125);
	assert.equal(await verifyMinesRound(final, receipt), true);
	assert.equal(
		await verifyMinesRound({ ...final, mines: [] }, receipt),
		false,
	);
	assert.equal(
		await verifyMinesRound(
			{ ...final, serverSeed: "a".repeat(64) },
			receipt,
		),
		false,
	);
	assert.equal(
		await verifyMinesRound(
			{ ...final, payoutMinor: final.payoutMinor + 1 },
			receipt,
		),
		false,
	);
	assert.equal(
		await verifyMinesRound(final, { ...receipt, nonce: 9 }),
		false,
	);
	assert.deepEqual(cashoutMines(db, owner, close), final);
	assert.deepEqual(
		cashoutMines(db, owner, { ...close, requestId: "new-close" }),
		final,
	);
	assert.deepEqual(revealMines(db, owner, reveal), opened);
	assert.deepEqual(startMines(db, owner, data), round);
	assert.deepEqual(getMinesRound(db, owner, round.roundId), final);
	assert.throws(() => revealMines(db, owner, { ...reveal, tile: safe[1] }), {
		status: 409,
	});
	assert.throws(
		() =>
			revealMines(db, owner, {
				...reveal,
				tile: safe[1],
				requestId: "late",
			}),
		{ status: 409 },
	);
	const second = startMines(db, owner, {
		...bet(next),
		requestId: "next-round",
	});
	assert.notEqual(second.roundId, round.roundId);
});

test("loss, auto-cashout, and malformed bets leave consistent state", async (t) => {
	const db = database(t);
	const receipt = commitMines(db, owner);
	const data = bet(receipt);
	const maxCoins = maxMinesStakeCoins(data.mineCount);
	assert.throws(
		() =>
			startMines(db, owner, {
				...data,
				stakeMinor: (maxCoins + 1) * 100,
			}),
		{ status: 400 },
	);
	for (const invalid of [
		{ mineCount: 0 },
		{ mineCount: 25 },
		{ mineCount: 2.4 },
		{ clientSeed: " " },
		{ clientSeed: "abc\n" },
		{ clientSeed: "a".repeat(129) },
		{ stakeMinor: 99 },
		{ stakeMinor: 100001 },
		{ requestId: "" },
	])
		assert.throws(() => startMines(db, owner, { ...data, ...invalid }), {
			status: 400,
		});
	const round = startMines(db, owner, {
		...data,
		stakeMinor: 200000,
		mineCount: 1,
	});
	const { mines, safe } = await testBoard(db, round);
	assert.throws(
		() =>
			cashoutMines(db, owner, {
				roundId: round.roundId,
				requestId: "premature",
			}),
		{ status: 409 },
	);
	assert.throws(
		() =>
			revealMines(db, owner, {
				roundId: round.roundId,
				tile: 25,
				requestId: "invalid",
			}),
		{ status: 400 },
	);
	revealMines(db, owner, {
		roundId: round.roundId,
		tile: safe[0],
		requestId: "safe",
	});
	const lose = { roundId: round.roundId, tile: mines[0], requestId: "lose" };
	const lost = revealMines(db, owner, lose);
	assert.equal(lost.status, "lost");
	assert.deepEqual(lost.revealed, [safe[0], mines[0]]);
	assert.equal(lost.payoutMinor, 0);
	assert.equal(await verifyMinesRound(lost, receipt), true);
	assert.deepEqual(revealMines(db, owner, lose), lost);
	assert.throws(
		() =>
			cashoutMines(db, owner, {
				roundId: round.roundId,
				requestId: "cashout",
			}),
		{ status: 409 },
	);
	const next = commitMines(db, owner);
	const single = startMines(db, owner, {
		...bet(next),
		requestId: "auto",
		mineCount: 24,
	});
	const board = await testBoard(db, single);
	const full = revealMines(db, owner, {
		roundId: single.roundId,
		tile: board.safe[0],
		requestId: "last",
	});
	assert.equal(full.status, "cashed_out");
	assert.equal(full.payoutMinor, 2500);
	assert.equal(await verifyMinesRound(full, next), true);
});

test("SQLite persists commitments and replayed actions across process connections", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "eatbet-mines-"));
	const path = join(dir, "rounds.sqlite");
	try {
		const first = new DatabaseSync(path);
		initOriginalMines(first);
		const receipt = commitMines(first, owner);
		const active = startMines(first, owner, bet(receipt));
		const board = await testBoard(first, active);
		first.close();
		const second = new DatabaseSync(path);
		try {
			initOriginalMines(second);
			assert.deepEqual(startMines(second, owner, bet(receipt)), active);
			const action = {
				roundId: active.roundId,
				requestId: "reveal",
				tile: board.safe[0],
			};
			const saved = revealMines(second, owner, action);
			assert.deepEqual(
				getMinesRound(second, owner, active.roundId),
				saved,
			);
			const third = new DatabaseSync(path);
			try {
				initOriginalMines(third);
				assert.deepEqual(revealMines(third, owner, action), saved);
				assert.throws(
					() =>
						startMines(third, owner, {
							...bet(receipt),
							requestId: "parallel",
						}),
					{ status: 409 },
				);
			} finally {
				third.close();
			}
		} finally {
			second.close();
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("published browser-verifiable vector, rejected words and exact fair payouts", async () => {
	const seed = "0123456789abcdef".repeat(4);
	assert.equal(
		await hashMinesSeed(seed),
		"a8ae6e6ee929abea3afcfc5258c8ccd6f85273e0d4626d26c7279f3250f77c8e",
	);
	assert.deepEqual(
		await deriveMines(seed, "test-seed:☕", 5, 8),
		[0, 2, 3, 5, 11, 17, 19, 22],
	);
	assert.notDeepEqual(
		await deriveMines(seed, "test-seed:☕", 6, 8),
		[0, 2, 3, 5, 11, 17, 19, 22],
	);
	const run = (reject) => {
		const generator = minesShuffle(8);
		let step = generator.next();
		let blocks = 0;
		while (!step.done) {
			const bytes = new Uint8Array(32);
			if (reject && blocks === 0) bytes.fill(255);
			blocks++;
			step = generator.next(bytes);
		}
		return { result: step.value, blocks };
	};
	const normal = run(false),
		rejected = run(true);
	assert.deepEqual(rejected.result, normal.result);
	assert.equal(rejected.blocks, normal.blocks + 1);
	assert.equal(minesPayout(100, 1, 1), 104);
	assert.equal(minesMultiplier(5, 1), 1.25);
	assert.equal(minesPayout(100000, 12, 13), 520030000000);
	for (let count = 1; count < 25; count++) {
		const maxCoins = maxMinesStakeCoins(count);
		assert.ok(
			Number.isSafeInteger(
				minesPayout(maxCoins * 100, count, 25 - count),
			),
		);
		assert.throws(() =>
			minesPayout((maxCoins + 1) * 100, count, 25 - count),
		);
	}
});

test("two simultaneous clients cannot consume a commitment twice", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "eatbet-mines-race-"));
	const path = join(dir, "guest.db");
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const db = new DatabaseSync(path);
	initOriginalMines(db);
	const stake = bet(commitMines(db, owner));
	db.close();
	const barrier = new SharedArrayBuffer(4);
	const moduleUrl = new URL("./original-mines.mjs", import.meta.url).href;
	const code = `
		import { workerData, parentPort } from "node:worker_threads";
		import { DatabaseSync } from "node:sqlite";
		const { startMines } = await import(workerData.moduleUrl);
		const db = new DatabaseSync(workerData.path);
		db.exec("PRAGMA busy_timeout=5000");
		const gate = new Int32Array(workerData.barrier);
		parentPort.postMessage("ready");
		Atomics.wait(gate, 0, 0);
		try {
			const result = startMines(db, workerData.owner, workerData.stake);
			parentPort.postMessage({ status: 200, id: result.roundId });
		} catch (error) {
			parentPort.postMessage({ status: error.status, message: error.message });
		} finally { db.close(); }
	`;
	const script = new URL("data:text/javascript," + encodeURIComponent(code));
	const workers = [1, 2].map(
		(number) =>
			new Worker(script, {
				workerData: {
					moduleUrl,
					path,
					owner,
					barrier,
					stake: { ...stake, requestId: "racer-" + number },
				},
			}),
	);
	try {
		await Promise.all(workers.map((worker) => once(worker, "message")));
		const messages = Promise.all(
			workers.map((worker) => once(worker, "message")),
		);
		const gate = new Int32Array(barrier);
		Atomics.store(gate, 0, 1);
		Atomics.notify(gate, 0);
		const results = (await messages).flat();
		assert.deepEqual(
			results.map((result) => result.status).sort(),
			[200, 409],
		);
		const reader = new DatabaseSync(path, { readOnly: true });
		try {
			assert.equal(
				reader
					.prepare(
						"SELECT count(*) AS n FROM original_mines_rounds WHERE status='active'",
					)
					.get().n,
				1,
			);
		} finally {
			reader.close();
		}
	} finally {
		await Promise.all(workers.map((worker) => worker.terminate()));
	}
});
