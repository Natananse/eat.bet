import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { once } from "node:events";
import {
	getHistory,
	getWallet,
	initLedger,
	kenoRules,
	playKeno,
	topUp,
	withdraw,
} from "./ledger.mjs";

function fixture(t) {
	const db = new DatabaseSync(":memory:");
	initLedger(db);
	t.after(() => db.close());
	return db;
}

const wager = {
	requestId: "round-1",
	gameId: "classic-keno",
	numbers: [11, 3, 80],
	stakeMinor: 100,
};

test("top-ups and withdrawals append one signed change and replay the original response", (t) => {
	const db = fixture(t);
	assert.equal(getWallet(db, "a").balanceMinor, 0);
	const input = { amountMinor: 750, requestId: "fund" };
	const added = topUp(db, "a", input);
	const removed = withdraw(db, "a", {
		amountMinor: 250,
		requestId: "redeem",
	});
	assert.equal(removed.amountMinor, -250);
	assert.equal(removed.balanceMinor, 500);
	assert.deepEqual(topUp(db, "a", input), added);
	assert.throws(() => topUp(db, "a", { ...input, amountMinor: 751 }), {
		code: "request_id_conflict",
	});
	assert.throws(() => withdraw(db, "a", input), {
		code: "request_id_conflict",
	});
	assert.deepEqual(getWallet(db, "a"), {
		balanceMinor: 500,
		unit: "test-credit",
	});
	assert.deepEqual(getHistory(db, "a"), [removed, added]);
	assert.equal(topUp(db, "b", input).balanceMinor, 750);
	assert.equal(getHistory(db, "a").length, 2);
});

test("invalid inputs and insufficient funds leave the ledger unchanged", (t) => {
	const db = fixture(t);
	for (const amountMinor of [
		-1,
		0,
		0.8,
		Infinity,
		"100",
		Number.MAX_SAFE_INTEGER + 1,
	]) {
		assert.throws(
			() => topUp(db, "a", { amountMinor, requestId: "retry" }),
			{ code: "invalid_amount" },
		);
	}
	for (const numbers of [
		[],
		[1, 1],
		[2.2],
		[81],
		[0],
		["5"],
		[null],
		Array(11).fill(10),
		Array(1),
	]) {
		assert.throws(() => playKeno(db, "a", { ...wager, numbers }), {
			code: "invalid_picks",
		});
	}
	assert.throws(() => playKeno(db, "a", { ...wager, gameId: "123" }), {
		code: "unknown_game",
	});
	assert.throws(
		() =>
			playKeno(db, "a", {
				...wager,
				stakeMinor: kenoRules.maxStakeMinor + 1,
			}),
		{ code: "invalid_amount" },
	);
	assert.throws(() => playKeno(db, "a", wager), {
		code: "insufficient_funds",
	});
	assert.throws(
		() => withdraw(db, "a", { requestId: "retry", amountMinor: 1 }),
		{ code: "insufficient_funds" },
	);
	assert.throws(() => topUp(db, "", { requestId: "retry", amountMinor: 1 }), {
		code: "unauthenticated",
	});
	assert.throws(() => topUp(db, "a", { amountMinor: 1 }), {
		code: "invalid_request_id",
	});
	assert.deepEqual(getHistory(db, "a"), []);
	topUp(db, "a", { requestId: "starter", amountMinor: 1 });
	assert.equal(
		withdraw(db, "a", { requestId: "retry", amountMinor: 1 }).balanceMinor,
		0,
	);
});

test("rounds settle using the published rules for every pick count and game", (t) => {
	const db = fixture(t);
	let balance = topUp(db, "a", {
		requestId: "fund",
		amountMinor: 100_000,
	}).balanceMinor;
	for (let count = 1; count <= kenoRules.maxPicks; count++) {
		const numbers = Array.from({ length: count }, (_, i) => i + 1);
		for (const gameId of kenoRules.gameIds) {
			const input = {
				...wager,
				requestId: gameId + count,
				numbers,
				gameId,
			};
			const round = playKeno(db, "a", input);
			assert.equal(round.draw.length, 20);
			assert.equal(new Set(round.draw).size, round.draw.length);
			assert.ok(
				round.draw.every(
					(n) => Number.isInteger(n) && n >= 1 && n <= 80,
				),
			);
			const hits = numbers.filter((n) => round.draw.includes(n));
			assert.deepEqual(round.hits, hits);
			assert.equal(
				round.multiplier,
				kenoRules.payoutTable[count][hits.length],
			);
			assert.equal(
				round.payoutMinor,
				wager.stakeMinor * round.multiplier,
			);
			assert.equal(
				round.amountMinor,
				round.payoutMinor - round.stakeMinor,
			);
			balance += round.amountMinor;
			assert.equal(round.balanceMinor, balance);
			assert.deepEqual(
				playKeno(db, "a", {
					...input,
					numbers: [...numbers].reverse(),
				}),
				round,
			);
			assert.throws(
				() => playKeno(db, "a", { ...input, stakeMinor: 1 }),
				{ code: "request_id_conflict" },
			);
		}
	}
	assert.equal(getWallet(db, "a").balanceMinor, balance);
});

test("history pages and balance survive reopening a database", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "keno-ledger-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const file = join(dir, "casino.db");
	let db = new DatabaseSync(file);
	initLedger(db);
	const added = topUp(db, "a", { requestId: "fund", amountMinor: 300 });
	const round = playKeno(db, "a", wager);
	topUp(db, "b", { requestId: "fund", amountMinor: 90 });
	db.close();

	db = new DatabaseSync(file);
	t.after(() => db.close());
	initLedger(db);
	assert.deepEqual(getHistory(db, "a", { limit: 1 }), [round]);
	assert.deepEqual(getHistory(db, "a", { limit: 1, beforeId: round.id }), [
		added,
	]);
	assert.deepEqual(getHistory(db, "a", { beforeId: added.id }), []);
	assert.deepEqual(playKeno(db, "a", wager), round);
	assert.equal(getWallet(db, "a").balanceMinor, round.balanceMinor);
	assert.throws(() => getHistory(db, "a", { limit: 0 }), {
		code: "invalid_limit",
	});
	assert.throws(() => getHistory(db, "a", { beforeId: -1 }), {
		code: "invalid_cursor",
	});
});

test("numeric limits reject unpayable stakes before drawing", (t) => {
	const db = fixture(t);
	topUp(db, "a", { requestId: "max", amountMinor: Number.MAX_SAFE_INTEGER });
	assert.throws(() => topUp(db, "a", { requestId: "over", amountMinor: 1 }), {
		code: "wallet_limit",
	});
	assert.throws(() => playKeno(db, "a", wager), { code: "wallet_limit" });
	assert.equal(getHistory(db, "a").length, 1);
});

test("two concurrent database connections cannot redeem the same balance twice", async (t) => {
	const directory = mkdtempSync(join(tmpdir(), "keno-concurrency-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const file = join(directory, "casino.db");
	const db = new DatabaseSync(file);
	t.after(() => db.close());
	initLedger(db);
	topUp(db, "a", { requestId: "fund", amountMinor: 100 });
	const moduleURL = new URL("./ledger.mjs", import.meta.url).href;
	const workerSource = `
		import { workerData, parentPort } from "node:worker_threads";
		import { DatabaseSync } from "node:sqlite";
		const { withdraw, initLedger } = await import(workerData.moduleURL);
		const db = new DatabaseSync(workerData.file);
		initLedger(db);
		parentPort.postMessage("ready");
		parentPort.once("message", () => {
			try {
				withdraw(db, "a", { amountMinor: 80, requestId: workerData.requestId });
				parentPort.postMessage("ok");
			} catch (error) {
				parentPort.postMessage(error.code);
			} finally {
				db.close();
			}
		});
	`;
	const workerURL = new URL(
		"data:text/javascript," + encodeURIComponent(workerSource),
	);
	const workers = ["first", "second"].map(
		(requestId) =>
			new Worker(workerURL, {
				workerData: { file, requestId, moduleURL },
			}),
	);
	t.after(() => Promise.all(workers.map((worker) => worker.terminate())));
	await Promise.all(workers.map((worker) => once(worker, "message")));
	const outcomes = await Promise.all(
		workers.map(async (worker) => {
			const next = once(worker, "message");
			worker.postMessage("redeem");
			return (await next)[0];
		}),
	);
	assert.deepEqual(outcomes.sort(), ["insufficient_funds", "ok"]);
	assert.equal(getWallet(db, "a").balanceMinor, 20);
	assert.equal(getHistory(db, "a").length, 2);
});
