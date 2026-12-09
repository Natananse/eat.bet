import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { once } from "node:events";
import { openDatabase } from "./http.mjs";
import {
	guestGame,
	openGuestWallet,
	resetGuestWallet,
} from "./guest-wallet.mjs";
import { deriveMines, verifyMinesRound } from "../shared/mines.mjs";
import {
	deriveArcadeOutcome,
	verifyArcadeRound,
} from "../shared/arcade-math.mjs";

const epoch = 1_800_000_000_000;

function fixture(t, filename = ":memory:") {
	const db = openDatabase(filename);
	t.after(() => db.close());
	const { token } = openGuestWallet(db, undefined, epoch);
	const act = (game, action, input = {}, offset = 0) =>
		guestGame(db, token, game, action, input, epoch + offset);
	const wallet = (offset = 0) =>
		openGuestWallet(db, token, epoch + offset).wallet;
	const reset = (id, offset = 0) =>
		resetGuestWallet(db, token, { requestId: id }, epoch + offset);
	return { db, token, act, wallet, reset };
}

function wager(receipt, fields = {}) {
	return {
		commitmentId: receipt.commitmentId,
		stakeMinor: 1000,
		clientSeed: "round-test",
		requestId: "start-" + receipt.nonce,
		...fields,
	};
}

function audit(db, balance) {
	const transfers = db
		.prepare(
			"SELECT seq,SUM(delta_minor) AS net,COUNT(*) AS legs FROM original_wallet_postings GROUP BY seq",
		)
		.all();
	assert.ok(transfers.length);
	for (const item of transfers) {
		assert.equal(item.net, 0);
		assert.equal(item.legs, 2);
	}
	assert.equal(
		db
			.prepare(
				"SELECT SUM(delta_minor) AS balance FROM original_wallet_postings WHERE account='player'",
			)
			.get().balance,
		balance,
	);
}

test("Mines reserves funds, atomically settles a proof, and recovers from a failed payout", async (t) => {
	const { db, act, wallet, reset } = fixture(t);
	const receipt = act("mines", "commit");
	const poor = wager(receipt, { mineCount: 3, stakeMinor: 100100 });
	assert.throws(() => act("mines", "start", poor), {
		code: "insufficient_funds",
	});
	assert.equal(wallet().balanceMinor, 100000);
	assert.deepEqual({ ...wallet().games.mines.commitment }, receipt);
	const input = wager(receipt, { mineCount: 3 });
	const open = act("mines", "start", input);
	assert.equal(open.balanceMinor, 99000);
	assert.equal(open.serverSeed, undefined);
	assert.throws(() => reset("still-playing"), { status: 409 });
	assert.equal(
		act("mines", "start", input).walletRevision,
		open.walletRevision,
	);
	assert.throws(() => act("mines", "start", { ...input, stakeMinor: 200 }), {
		status: 409,
	});
	const seed = db
		.prepare(
			"SELECT server_seed FROM original_mines_rounds WHERE round_id=?",
		)
		.get(open.roundId).server_seed;
	const mines = await deriveMines(
		seed,
		input.clientSeed,
		open.nonce,
		open.mineCount,
	);
	const tile = Array.from({ length: 25 }, (_, i) => i).find(
		(i) => !mines.includes(i),
	);
	const reveal = { roundId: open.roundId, tile, requestId: "open-cell" };
	const safe = act("mines", "reveal", reveal);
	assert.deepEqual(safe.revealed, [tile]);
	assert.equal(
		act("mines", "reveal", reveal).walletRevision,
		safe.walletRevision,
	);
	assert.equal(
		wallet().games.mines.activeRound.cashoutMinor,
		safe.cashoutMinor,
	);
	db.exec(
		"CREATE TEMP TRIGGER fail_settlement BEFORE INSERT ON original_wallet_transfers WHEN NEW.kind='payout' BEGIN SELECT RAISE(ABORT,'fixture settlement failure'); END",
	);
	const cashout = { roundId: open.roundId, requestId: "collect" };
	assert.throws(
		() => act("mines", "cashout", cashout),
		/fixture settlement failure/,
	);
	assert.equal(wallet().games.mines.activeRound.status, "active");
	assert.equal(wallet().balanceMinor, 99000);
	db.exec("DROP TRIGGER fail_settlement");
	const settled = act("mines", "cashout", cashout);
	assert.ok(await verifyMinesRound(settled, receipt));
	assert.equal(settled.balanceMinor, 99000 + safe.cashoutMinor);
	assert.equal(
		act("mines", "cashout", cashout).walletRevision,
		settled.walletRevision,
	);
	assert.equal(act("mines", "start", input).status, "cashed_out");
	const history = wallet().games.mines.history;
	assert.deepEqual(history[0].commitment, receipt);
	assert.equal(history[0].roundId, open.roundId);
	assert.equal(wallet().games.mines.activeRound, null);
	audit(db, settled.balanceMinor);
	assert.equal(reset("reset").balanceMinor, 100000);
	act("mines", "start", wager(act("mines", "commit"), { mineCount: 3 }));
	assert.equal(reset("reset").balanceMinor, 99000);
	audit(db, 99000);
});

test("instant game, stake journal and command replay all roll back together", async (t) => {
	const { db, act, wallet } = fixture(t);
	const receipt = act("dice", "commit");
	const input = wager(receipt, {
		settings: { direction: "under", target: 72 },
		balanceMinor: 10000000,
		payoutMinor: 777777777,
	});
	db.exec(
		"CREATE TEMP TRIGGER fail_reserve BEFORE INSERT ON original_wallet_transfers WHEN NEW.kind='stake' BEGIN SELECT RAISE(ABORT,'fixture stake failure'); END",
	);
	assert.throws(() => act("dice", "start", input), /fixture stake failure/);
	assert.equal(wallet().balanceMinor, 100000);
	assert.equal(wallet().games.dice.history.length, 0);
	assert.equal(
		db.prepare("SELECT count(*) AS n FROM original_arcade_commands").get()
			.n,
		0,
	);
	assert.equal(
		wallet().games.dice.commitment.commitmentId,
		receipt.commitmentId,
	);
	db.exec("DROP TRIGGER fail_reserve");
	const started = act("dice", "start", input);
	assert.equal(await verifyArcadeRound(started, receipt), true);
	assert.equal(started.balanceMinor, 99000 + started.payoutMinor);
	assert.equal(
		act("dice", "start", input).walletRevision,
		started.walletRevision,
	);
	assert.equal(wallet().games.dice.history.length, 1);
	assert.equal(
		db.prepare("SELECT count(*) AS n FROM original_wallet_transfers").get()
			.n,
		3,
	);
	audit(db, started.balanceMinor);
});

test("on session recovery Crash settles the expired flight once at the server's auto-cashout time", async (t) => {
	const { db, act, wallet, reset } = fixture(t);
	const receipt = act("crash", "commit");
	const seed = db
		.prepare(
			"SELECT server_seed FROM original_arcade_rounds WHERE commitment_id=?",
		)
		.get(receipt.commitmentId).server_seed;
	let clientSeed;
	for (let i = 0; i < 200; i++) {
		const candidate = "flight-fixture-" + i;
		if (
			(await deriveArcadeOutcome("crash", seed, candidate, receipt.nonce))
				.crashPoint > 3
		) {
			clientSeed = candidate;
			break;
		}
	}
	assert.ok(clientSeed);
	const input = wager(receipt, {
		clientSeed,
		settings: { autoCashout: 1.2 },
	});
	const open = act("crash", "start", input);
	assert.equal(open.status, "active");
	assert.equal(open.result, undefined);
	assert.equal(wallet(100).games.crash.activeRound.result, undefined);
	assert.throws(() => reset("live", 100), { status: 409 });
	const recovered = wallet(60000);
	assert.equal(recovered.balanceMinor, 100200);
	assert.equal(recovered.games.crash.activeRound, null);
	assert.equal(recovered.games.crash.history.length, 1);
	const [flight] = recovered.games.crash.history;
	assert.equal(flight.result.cashoutKind, "auto");
	assert.equal(await verifyArcadeRound(flight, receipt), true);
	const replay = act("crash", "start", input, 62000);
	assert.equal(replay.status, "won");
	assert.equal(replay.balanceMinor, 100200);
	assert.equal(
		act("crash", "round", { roundId: open.roundId }, 63000).walletRevision,
		recovered.revision,
	);
	assert.equal(
		act(
			"crash",
			"cashout",
			{ roundId: open.roundId, requestId: "late" },
			64000,
		).walletRevision,
		recovered.revision,
	);
	audit(db, 100200);
});

test("the last ten completed proofs are per game, retain their pre-bet receipts, and survive reopening SQLite", async (t) => {
	const directory = mkdtempSync(join(tmpdir(), "eatbet-guest-history-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const filename = join(directory, "wallet.sqlite");
	const { db, token, act, wallet } = fixture(t, filename);
	let sum = 100000;
	for (const game of ["dice", "plinko"]) {
		const settings =
			game === "dice"
				? { direction: "over", target: 16 }
				: { risk: "medium" };
		for (let i = 0; i < 12; i++) {
			const receipt = act(game, "commit", {}, i);
			const round = act(
				game,
				"start",
				wager(receipt, { settings, stakeMinor: 100 }),
				i,
			);
			sum += round.payoutMinor - 100;
		}
	}
	const state = wallet(30);
	assert.equal(state.balanceMinor, sum);
	for (const game of ["dice", "plinko"]) {
		const history = state.games[game].history;
		assert.deepEqual(
			history.map((round) => round.nonce),
			[11, 10, 9, 8, 7, 6, 5, 4, 3, 2],
		);
		for (const round of history)
			assert.ok(await verifyArcadeRound(round, round.commitment));
	}
	audit(db, sum);
	const reopened = openDatabase(filename);
	t.after(() => reopened.close());
	const restored = openGuestWallet(reopened, token, epoch + 30);
	assert.equal(restored.created, false);
	assert.deepEqual(restored.wallet, state);
});

test("parallel SQLite connections serialize overlapping Mines and Crash stake requests", async (t) => {
	const directory = mkdtempSync(join(tmpdir(), "eatbet-guest-race-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const filename = join(directory, "wallet.sqlite");
	const { db, token, act, wallet } = fixture(t, filename);
	const games = ["crash", "mines"];
	const workerSource = `
 const {workerData,parentPort}=require("node:worker_threads");
 const {DatabaseSync}=require("node:sqlite");
 (async()=>{
  const {guestGame}=await import(workerData.module);
  const db=new DatabaseSync(workerData.filename);
  db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
  parentPort.postMessage("ready");
  await new Promise(resolve=>parentPort.once("message",resolve));
  try {
   const round=guestGame(db,workerData.token,workerData.game,"start",workerData.input,workerData.at);
   parentPort.postMessage({accepted:true,roundId:round.roundId});
  } catch(error){parentPort.postMessage({accepted:false,status:error.status,code:error.code});}
  finally{db.close();}
 })();`;
	const workers = games.map((game) => {
		const receipt = act(game, "commit");
		const input = wager(receipt, {
			stakeMinor: 60000,
			...(game === "crash" ? { settings: {} } : { mineCount: 3 }),
		});
		return new Worker(workerSource, {
			eval: true,
			workerData: {
				module: new URL("./guest-wallet.mjs", import.meta.url).href,
				filename,
				token,
				game,
				input,
				at: epoch,
			},
		});
	});
	t.after(() => Promise.all(workers.map((worker) => worker.terminate())));
	await Promise.all(workers.map((worker) => once(worker, "message")));
	const settled = Promise.all(
		workers.map((worker) =>
			once(worker, "message").then(([result]) => result),
		),
	);
	for (const worker of workers) worker.postMessage("start");
	const outcomes = await settled;
	assert.equal(outcomes.filter((result) => result.accepted).length, 1);
	assert.equal(
		outcomes.find((result) => !result.accepted).code,
		"insufficient_funds",
	);
	assert.equal(wallet().balanceMinor, 40000);
	audit(db, 40000);
});
