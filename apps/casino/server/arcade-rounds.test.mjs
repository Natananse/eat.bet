import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	initArcadeRounds,
	commitArcade,
	startArcade,
	getArcadeRound,
	cashoutArcade,
} from "./arcade-rounds.mjs";
import {
	arcadeOutcome,
	deriveArcadeOutcome,
	verifyArcadeRound,
	maxArcadePayout,
	crashMultiplierAt,
	diceChance,
	plinkoMultipliers,
	instantSettlement,
} from "../shared/arcade-math.mjs";

const owner = randomBytes(32).toString("base64url");
const outsider = randomBytes(32).toString("base64url");
const seed = "0123456789abcdef".repeat(4);
const clientSeed = "test-seed:☕";
const now = 1700000000000;
const hash = (value) => createHash("sha256").update(value).digest("hex");

function database(t) {
	const db = new DatabaseSync(":memory:");
	initArcadeRounds(db);
	t.after(() => db.close());
	return db;
}

// Publish a known commitment before the test player selects its seed/settings.
// The test hash and HMAC outcomes are independent fixed protocol vectors.
function published(db, game) {
	db.prepare(
		`INSERT INTO original_arcade_rounds(commitment_id,owner,game,nonce,server_seed,server_seed_hash,status)
		VALUES(?,?,?,5,?,?,'committed')`,
	).run("receipt-" + game, hash(owner), game, seed, hash(seed));
	return commitArcade(db, owner, game);
}
function wager(receipt, settings) {
	return {
		commitmentId: receipt.commitmentId,
		stakeMinor: 1000,
		requestId: "start",
		clientSeed,
		settings,
	};
}

test("three public vectors reproduce the game-specific HMAC stream", async () => {
	assert.deepEqual(await deriveArcadeOutcome("crash", seed, clientSeed, 5), {
		crashPoint: 1.13,
	});
	assert.deepEqual(await deriveArcadeOutcome("dice", seed, clientSeed, 5), {
		roll: 45,
	});
	assert.deepEqual(await deriveArcadeOutcome("plinko", seed, clientSeed, 5), {
		path: [0, 1, 0, 1, 0, 0, 1, 1],
		bin: 4,
	});
	// 2^32 is not divisible by 100. Every rejected word in block zero must be skipped.
	const dice = arcadeOutcome("dice");
	assert.equal(dice.next().value, 0);
	assert.equal(dice.next(new Uint8Array(32).fill(255)).value, 1);
	assert.deepEqual(dice.next(new Uint8Array(32)).value, { roll: 1 });
	const maxCrash = arcadeOutcome("crash");
	maxCrash.next();
	assert.deepEqual(maxCrash.next(new Uint8Array(32).fill(255)).value, {
		crashPoint: 100,
	});
});

test("Dice respects strict boundaries, reports exact odds, and settles once", async (t) => {
	const db = database(t);
	const receipt = published(db, "dice");
	const input = wager(receipt, { direction: "under", target: 46 });
	const round = startArcade(db, owner, "dice", input, now);
	assert.equal(round.result.roll, 45);
	assert.equal(round.status, "won");
	assert.equal(round.payoutMinor, 2222);
	assert.equal(round.settledAt, now);
	assert.equal(await verifyArcadeRound(round, receipt), true);
	assert.equal(
		await verifyArcadeRound({ ...round, result: { roll: 44 } }, receipt),
		false,
	);
	assert.equal(
		await verifyArcadeRound({ ...round, payoutMinor: 100 }, receipt),
		false,
	);
	assert.deepEqual(startArcade(db, owner, "dice", input, now + 1000), round);
	assert.throws(
		() =>
			startArcade(
				db,
				owner,
				"dice",
				{ ...input, clientSeed: "changed" },
				now,
			),
		{ status: 409 },
	);
	assert.throws(
		() =>
			startArcade(
				db,
				owner,
				"dice",
				{ ...input, requestId: "reuse" },
				now,
			),
		{ status: 409 },
	);
	for (let target = 2; target <= 99; target++) {
		for (const direction of ["over", "under"]) {
			let wins = 0;
			for (let roll = 1; roll <= 100; roll++) {
				const settled = instantSettlement(
					"dice",
					{ direction, target },
					100,
					{ roll },
				);
				if (settled.status === "won") wins++;
				if (roll === target) assert.equal(settled.payoutMinor, 0);
			}
			assert.equal(wins / 100, diceChance(direction, target));
		}
	}
});

test("Plinko path and bin map to three distinct exact weighted returns", async (t) => {
	const db = database(t);
	const receipt = published(db, "plinko");
	const round = startArcade(
		db,
		owner,
		"plinko",
		wager(receipt, { risk: "medium" }),
		now,
	);
	assert.equal(round.result.bin, 4);
	assert.equal(round.payoutMinor, 320);
	assert.equal(await verifyArcadeRound(round, receipt), true);
	assert.equal(
		await verifyArcadeRound(
			{ ...round, result: { ...round.result, bin: 5 } },
			receipt,
		),
		false,
	);
	assert.equal(
		await verifyArcadeRound(
			{
				...round,
				result: {
					...round.result,
					path: [...round.result.path].reverse(),
				},
			},
			receipt,
		),
		false,
	);
	const tables = [];
	for (const risk of ["low", "medium", "high"]) {
		const table = plinkoMultipliers(risk);
		tables.push(table);
		let total = 0;
		for (let bits = 0; bits < 256; bits++) {
			const gen = arcadeOutcome("plinko");
			gen.next();
			const bytes = new Uint8Array(32);
			bytes[0] = bits;
			const { bin, path } = gen.next(bytes).value;
			assert.equal(bin, path.filter(Boolean).length);
			total += instantSettlement("plinko", { risk }, 100, {
				bin,
			}).payoutMinor;
		}
		assert.equal(total, 256 * 100);
		assert.equal(
			maxArcadePayout("plinko", { risk }, 100),
			Math.round(Math.max(...table) * 100),
		);
	}
	assert.equal(new Set(tables.map((x) => JSON.stringify(x))).size, 3);
});

test("the server clock controls Crash manual payout and the live seed stays secret", async (t) => {
	const db = database(t);
	const receipt = published(db, "crash");
	const input = wager(receipt, {});
	const active = startArcade(db, owner, "crash", input, now);
	assert.equal(active.status, "active");
	assert.equal(active.serverSeed, undefined);
	assert.equal(active.result, undefined);
	assert.equal(active.settledAt, undefined);
	assert.equal(await verifyArcadeRound(active, receipt), false);
	assert.deepEqual(startArcade(db, owner, "crash", input, now + 500), active);
	const live = getArcadeRound(db, owner, "crash", active.roundId, now + 500);
	assert.equal(live.serverNow, now + 500);
	assert.equal(live.multiplier, crashMultiplierAt(500));
	const command = {
		roundId: active.roundId,
		requestId: "collect",
		timestamp: now + 45000,
		multiplier: 90,
	};
	const win = cashoutArcade(db, owner, "crash", command, now + 800);
	assert.deepEqual(win.result, { crashPoint: 1.13, cashoutKind: "manual" });
	assert.equal(win.multiplier, 1.08);
	assert.equal(win.payoutMinor, 1080);
	assert.equal(win.settledAt, now + 800);
	assert.equal(await verifyArcadeRound(win, receipt), true);
	assert.equal(
		await verifyArcadeRound(
			{ ...win, settledAt: now + 4000, serverNow: now + 5000 },
			receipt,
		),
		false,
	);
	assert.deepEqual(
		cashoutArcade(db, owner, "crash", command, now + 9000),
		win,
	);
	assert.equal(
		cashoutArcade(
			db,
			owner,
			"crash",
			{ ...command, requestId: "retry" },
			now + 9000,
		).payoutMinor,
		1080,
	);
	assert.equal(
		getArcadeRound(db, owner, "crash", active.roundId, now + 30000).status,
		"won",
	);
});

test("offline Crash resumes after bust or auto cashout and auto ties bust", async () => {
	for (const [settings, expected] of [
		[{}, "lost"],
		[{ autoCashout: 1.05 }, "won"],
		[{ autoCashout: 1.13 }, "lost"],
	]) {
		const dir = mkdtempSync(join(tmpdir(), "eatbet-arcade-"));
		const file = join(dir, "guest.sqlite");
		try {
			const db = new DatabaseSync(file);
			initArcadeRounds(db);
			const receipt = published(db, "crash");
			const active = startArcade(
				db,
				owner,
				"crash",
				wager(receipt, settings),
				now,
			);
			db.close();
			const restarted = new DatabaseSync(file);
			try {
				initArcadeRounds(restarted);
				const final = getArcadeRound(
					restarted,
					owner,
					"crash",
					active.roundId,
					now + 50000,
				);
				assert.equal(final.status, expected);
				assert.ok(final.settledAt < final.serverNow);
				assert.equal(final.payoutMinor, expected === "won" ? 1050 : 0);
				assert.equal(
					final.result.cashoutKind,
					expected === "won" ? "auto" : undefined,
				);
				assert.equal(await verifyArcadeRound(final, receipt), true);
				assert.equal(
					cashoutArcade(
						restarted,
						owner,
						"crash",
						{ roundId: active.roundId, requestId: "late" },
						now + 51000,
					).payoutMinor,
					final.payoutMinor,
				);
				assert.equal(
					commitArcade(restarted, owner, "crash").nonce,
					receipt.nonce + 1,
				);
			} finally {
				restarted.close();
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}
});

test("receipts, active rounds, input limits and action retries are scoped to guest and title", (t) => {
	const db = database(t);
	const cr = published(db, "crash"),
		di = commitArcade(db, owner, "dice");
	assert.deepEqual(Object.keys(di).sort(), [
		"commitmentId",
		"nonce",
		"serverSeedHash",
	]);
	assert.notEqual(cr.serverSeedHash, di.serverSeedHash);
	assert.deepEqual(commitArcade(db, owner, "dice"), di);
	assert.equal(di.nonce, 0);
	assert.throws(() => commitArcade(db, owner, "__proto__"), { status: 404 });
	assert.throws(() => commitArcade(db, "short", "crash"), { status: 401 });
	for (const bad of [
		{ direction: "under", target: 0 },
		{ direction: "under", target: 1.5 },
		{ direction: "unknown", target: 2 },
	])
		assert.throws(
			() => startArcade(db, owner, "dice", wager(di, bad), now),
			{ status: 400 },
		);
	for (const autoCashout of [1, 100, 101, 1.133, "1.50"])
		assert.throws(
			() =>
				startArcade(
					db,
					owner,
					"crash",
					wager(cr, { autoCashout }),
					now,
				),
			{ status: 400 },
		);
	const input = wager(cr, {});
	for (const bad of [
		{ clientSeed: "\r" },
		{ clientSeed: "a".repeat(129) },
		{ stakeMinor: 101 },
		{ stakeMinor: 0 },
		{ stakeMinor: 9000000000000000 },
		{ requestId: "" },
	])
		assert.throws(
			() => startArcade(db, owner, "crash", { ...input, ...bad }, now),
			{ status: 400 },
		);
	assert.throws(() => startArcade(db, outsider, "crash", input, now), {
		status: 404,
	});
	assert.throws(
		() =>
			startArcade(
				db,
				owner,
				"dice",
				wager(cr, { direction: "under", target: 51 }),
				now,
			),
		{ status: 404 },
	);
	const active = startArcade(db, owner, "crash", input, now);
	assert.throws(
		() => getArcadeRound(db, outsider, "crash", active.roundId, now),
		{ status: 404 },
	);
	assert.throws(
		() => getArcadeRound(db, owner, "plinko", active.roundId, now),
		{ status: 404 },
	);
	assert.throws(
		() =>
			startArcade(
				db,
				owner,
				"crash",
				{
					...wager(commitArcade(db, owner, "crash"), {}),
					requestId: "second",
				},
				now,
			),
		{ status: 409 },
	);
	assert.throws(
		() =>
			cashoutArcade(
				db,
				owner,
				"dice",
				{ roundId: active.roundId, requestId: "wrong" },
				now,
			),
		{ status: 400 },
	);
});

test("an expired unpolled flight does not permanently block the next commitment", (t) => {
	const db = database(t);
	const receipt = published(db, "crash"),
		old = startArcade(db, owner, "crash", wager(receipt, {}), now);
	const next = commitArcade(db, owner, "crash");
	const second = startArcade(
		db,
		owner,
		"crash",
		{ ...wager(next, {}), requestId: "next" },
		now + 50000,
	);
	assert.notEqual(second.roundId, old.roundId);
	assert.equal(
		getArcadeRound(db, owner, "crash", old.roundId, now + 50000).status,
		"lost",
	);
});
