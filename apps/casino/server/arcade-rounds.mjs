import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { fairBlockMessage } from "../shared/fair-rng.mjs";
import {
	arcadeDomain,
	arcadeOutcome,
	crashMultiplierAt,
	crashSettlement,
	instantSettlement,
	isArcadeGame,
	maxArcadePayout,
	normalizeArcadeSettings,
} from "../shared/arcade-math.mjs";

const hash = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const fail = (status, message) => Object.assign(new Error(message), { status });
const validId = (value) =>
	typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);

export function initArcadeRounds(db) {
	db.exec(`
		PRAGMA busy_timeout=5000;
		CREATE TABLE IF NOT EXISTS original_arcade_rounds (
			commitment_id TEXT PRIMARY KEY, owner TEXT NOT NULL, game TEXT NOT NULL,
			nonce INTEGER NOT NULL, server_seed TEXT NOT NULL, server_seed_hash TEXT NOT NULL,
			round_id TEXT UNIQUE, client_seed TEXT, settings TEXT, stake_minor INTEGER,
			started_at INTEGER, outcome TEXT, settlement TEXT,
			status TEXT NOT NULL CHECK(status IN ('committed','active','won','lost')),
			UNIQUE(owner,game,nonce)
		) STRICT;
		CREATE UNIQUE INDEX IF NOT EXISTS original_arcade_pending ON original_arcade_rounds(owner,game) WHERE status='committed';
		CREATE UNIQUE INDEX IF NOT EXISTS original_arcade_active ON original_arcade_rounds(owner,game) WHERE status='active';
		CREATE TABLE IF NOT EXISTS original_arcade_commands (
			owner TEXT NOT NULL, game TEXT NOT NULL, request_id TEXT NOT NULL, command TEXT NOT NULL, response TEXT NOT NULL,
			PRIMARY KEY(owner,game,request_id)
		) STRICT;
	`);
}

function scope(token, game) {
	if (!isArcadeGame(game)) throw fail(404, "Unknown original game.");
	if (typeof token !== "string" || !/^[a-zA-Z0-9_-]{32,128}$/.test(token))
		throw fail(401, "Start a guest game session first.");
	return hash(token);
}

function transaction(db, run) {
	db.exec("BEGIN IMMEDIATE");
	try {
		const result = run();
		db.exec("COMMIT");
		return result;
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
}

function receipt(row) {
	return {
		commitmentId: row.commitment_id,
		serverSeedHash: row.server_seed_hash,
		nonce: row.nonce,
	};
}

export function commitArcade(db, token, game) {
	const owner = scope(token, game);
	return transaction(db, () => {
		const prior = db
			.prepare(
				"SELECT * FROM original_arcade_rounds WHERE owner=? AND game=? AND status='committed'",
			)
			.get(owner, game);
		if (prior) return receipt(prior);
		const { nonce } = db
			.prepare(
				"SELECT coalesce(max(nonce),-1)+1 AS nonce FROM original_arcade_rounds WHERE owner=? AND game=?",
			)
			.get(owner, game);
		const seed = randomBytes(32).toString("hex");
		const saved = db
			.prepare(
				`INSERT INTO original_arcade_rounds
			(commitment_id,owner,game,nonce,server_seed,server_seed_hash,status)
			VALUES(?,?,?,?,?,?,'committed') RETURNING *`,
			)
			.get(randomUUID(), owner, game, nonce, seed, hash(seed));
		return receipt(saved);
	});
}

function mutate(db, owner, game, requestId, args, run) {
	if (!validId(requestId)) throw fail(400, "A valid request ID is required.");
	const command = JSON.stringify(args);
	return transaction(db, () => {
		const replay = db
			.prepare(
				"SELECT command,response FROM original_arcade_commands WHERE owner=? AND game=? AND request_id=?",
			)
			.get(owner, game, requestId);
		if (replay) {
			if (replay.command !== command)
				throw fail(409, "This request ID was used for another action.");
			return JSON.parse(replay.response);
		}
		const response = run();
		db.prepare(
			"INSERT INTO original_arcade_commands(owner,game,request_id,command,response) VALUES(?,?,?,?,?)",
		).run(owner, game, requestId, command, JSON.stringify(response));
		return response;
	});
}

function findRound(db, owner, game, roundId) {
	if (!validId(roundId)) throw fail(400, "A valid round ID is required.");
	const row = db
		.prepare(
			"SELECT * FROM original_arcade_rounds WHERE round_id=? AND owner=? AND game=?",
		)
		.get(roundId, owner, game);
	if (!row) throw fail(404, "Game round could not be found.");
	return row;
}

function outcome(game, row, clientSeed) {
	const generator = arcadeOutcome(game);
	let state = generator.next();
	while (!state.done) {
		const message = fairBlockMessage(
			arcadeDomain(game),
			clientSeed,
			row.nonce,
			state.value,
		);
		state = generator.next(
			createHmac("sha256", row.server_seed)
				.update(message, "utf8")
				.digest(),
		);
	}
	return state.value;
}

function stateAt(db, row, now, cashout) {
	const settings = JSON.parse(row.settings);
	const currentTime = Math.max(now, row.started_at);
	let settlement = JSON.parse(row.settlement);
	if (row.status === "active") {
		const result = JSON.parse(row.outcome);
		if (row.game === "crash") {
			settlement = crashSettlement(
				row.started_at,
				currentTime,
				row.stake_minor,
				settings,
				result,
				cashout,
			);
		} else {
			settlement = {
				...instantSettlement(
					row.game,
					settings,
					row.stake_minor,
					result,
				),
				settledAt: row.started_at,
				result,
			};
		}
		if (settlement)
			db.prepare(
				"UPDATE original_arcade_rounds SET status=?,settlement=? WHERE round_id=?",
			).run(settlement.status, JSON.stringify(settlement), row.round_id);
	}
	const round = {
		...receipt(row),
		game: row.game,
		roundId: row.round_id,
		clientSeed: row.client_seed,
		nonce: row.nonce,
		stakeMinor: row.stake_minor,
		settings,
		startedAt: row.started_at,
		serverNow: Math.max(currentTime, settlement?.settledAt ?? 0),
	};
	if (settlement)
		return { ...round, ...settlement, serverSeed: row.server_seed };
	return {
		...round,
		status: "active",
		multiplier: crashMultiplierAt(currentTime - row.started_at),
		payoutMinor: 0,
	};
}

export function startArcade(db, token, game, input, now) {
	const owner = scope(token, game);
	const { commitmentId, requestId, clientSeed, stakeMinor } = input ?? {};
	if (!validId(commitmentId))
		throw fail(400, "Review a seed commitment before starting.");
	if (
		typeof clientSeed !== "string" ||
		!clientSeed.trim() ||
		clientSeed.length > 128 ||
		/[\u0000-\u001f\u007f]/u.test(clientSeed)
	)
		throw fail(
			400,
			"Enter a client seed of 1 to 128 characters without control characters.",
		);
	if (
		!Number.isSafeInteger(stakeMinor) ||
		stakeMinor < 100 ||
		stakeMinor % 100 !== 0
	)
		throw fail(400, "Choose a positive whole-coin stake.");
	let settings;
	try {
		settings = normalizeArcadeSettings(game, input.settings);
		maxArcadePayout(game, settings, stakeMinor);
	} catch (error) {
		throw fail(400, error.message);
	}
	return mutate(
		db,
		owner,
		game,
		requestId,
		["start", commitmentId, clientSeed, stakeMinor, settings],
		() => {
			const row = db
				.prepare(
					"SELECT * FROM original_arcade_rounds WHERE commitment_id=? AND owner=? AND game=?",
				)
				.get(commitmentId, owner, game);
			if (!row) throw fail(404, "Game commitment could not be found.");
			if (row.status !== "committed")
				throw fail(409, "This seed commitment has already been used.");
			const startedAt = now ?? Date.now();
			const previous = db
				.prepare(
					"SELECT * FROM original_arcade_rounds WHERE owner=? AND game=? AND status='active'",
				)
				.get(owner, game);
			if (
				previous &&
				stateAt(db, previous, startedAt, false).status === "active"
			)
				throw fail(409, "Resume and finish your active round first.");
			const result = outcome(game, row, clientSeed);
			const saved = db
				.prepare(
					`UPDATE original_arcade_rounds SET status='active',round_id=?,client_seed=?,
			settings=?,stake_minor=?,started_at=?,outcome=? WHERE commitment_id=? RETURNING *`,
				)
				.get(
					randomUUID(),
					clientSeed,
					JSON.stringify(settings),
					stakeMinor,
					startedAt,
					JSON.stringify(result),
					commitmentId,
				);
			return stateAt(db, saved, startedAt, false);
		},
	);
}

export function getArcadeRound(db, token, game, roundId, now) {
	const owner = scope(token, game);
	return transaction(db, () =>
		stateAt(
			db,
			findRound(db, owner, game, roundId),
			now ?? Date.now(),
			false,
		),
	);
}

export function cashoutArcade(db, token, game, input, now) {
	const owner = scope(token, game);
	if (game !== "crash") throw fail(400, "This game settles when it starts.");
	const { roundId, requestId } = input ?? {};
	return mutate(db, owner, game, requestId, ["cashout", roundId], () =>
		stateAt(
			db,
			findRound(db, owner, game, roundId),
			now ?? Date.now(),
			true,
		),
	);
}
