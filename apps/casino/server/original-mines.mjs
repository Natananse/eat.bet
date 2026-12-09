import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { fairBlockMessage } from "../shared/fair-rng.mjs";
import {
	MINES_CELLS,
	MINES_RNG_DOMAIN,
	maxMinesStakeCoins,
	minesMultiplier,
	minesPayout,
	minesShuffle,
} from "../shared/mines.mjs";

const sha256 = (value) =>
	createHash("sha256").update(value, "utf8").digest("hex");
const problem = (status, message) =>
	Object.assign(new Error(message), { status });

export function initOriginalMines(db) {
	db.exec(`
		PRAGMA busy_timeout=5000;
		CREATE TABLE IF NOT EXISTS original_mines_rounds (
			commitment_id TEXT PRIMARY KEY, owner TEXT NOT NULL, nonce INTEGER NOT NULL,
			server_seed TEXT NOT NULL, server_seed_hash TEXT NOT NULL, round_id TEXT UNIQUE,
			client_seed TEXT, mine_count INTEGER, stake_minor INTEGER,
			status TEXT NOT NULL CHECK(status IN ('committed','active','lost','cashed_out')),
			revealed TEXT NOT NULL DEFAULT '[]', UNIQUE(owner, nonce)
		) STRICT;
		CREATE UNIQUE INDEX IF NOT EXISTS original_mines_pending
			ON original_mines_rounds(owner) WHERE status='committed';
		CREATE UNIQUE INDEX IF NOT EXISTS original_mines_active
			ON original_mines_rounds(owner) WHERE status='active';
		CREATE TABLE IF NOT EXISTS original_mines_commands (
			owner TEXT NOT NULL, request_id TEXT NOT NULL, command TEXT NOT NULL,
			response TEXT NOT NULL, PRIMARY KEY(owner,request_id)
		) STRICT;
	`);
}

function ownerHash(token) {
	if (typeof token !== "string" || !/^[a-zA-Z0-9_-]{32,128}$/.test(token))
		throw problem(401, "Your browser needs a Mines session.");
	return sha256(token);
}

function transaction(db, work) {
	db.exec("BEGIN IMMEDIATE");
	try {
		const result = work();
		db.exec("COMMIT");
		return result;
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
}

function commitment(row) {
	return {
		commitmentId: row.commitment_id,
		serverSeedHash: row.server_seed_hash,
		nonce: row.nonce,
	};
}

export function commitMines(db, token) {
	const owner = ownerHash(token);
	return transaction(db, () => {
		const pending = db
			.prepare(
				"SELECT * FROM original_mines_rounds WHERE owner=? AND status='committed'",
			)
			.get(owner);
		if (pending) return commitment(pending);
		const { nonce } = db
			.prepare(
				"SELECT coalesce(max(nonce),-1)+1 AS nonce FROM original_mines_rounds WHERE owner=?",
			)
			.get(owner);
		const seed = randomBytes(32).toString("hex");
		const row = db
			.prepare(
				`INSERT INTO original_mines_rounds
			(commitment_id,owner,nonce,server_seed,server_seed_hash,status)
			VALUES(?,?,?,?,?,'committed') RETURNING *`,
			)
			.get(randomUUID(), owner, nonce, seed, sha256(seed));
		return commitment(row);
	});
}

function cellsFor(row) {
	const shuffle = minesShuffle(row.mine_count);
	let step = shuffle.next();
	while (!step.done) {
		const message = fairBlockMessage(
			MINES_RNG_DOMAIN,
			row.client_seed,
			row.nonce,
			step.value,
		);
		step = shuffle.next(
			createHmac("sha256", row.server_seed)
				.update(message, "utf8")
				.digest(),
		);
	}
	return step.value;
}

function publicRound(row, mines) {
	const revealed = JSON.parse(row.revealed);
	const safe = row.status === "lost" ? revealed.length - 1 : revealed.length;
	const amount =
		row.status === "lost" || !safe
			? 0
			: minesPayout(row.stake_minor, row.mine_count, safe);
	const round = {
		...commitment(row),
		roundId: row.round_id,
		clientSeed: row.client_seed,
		mineCount: row.mine_count,
		stakeMinor: row.stake_minor,
		status: row.status,
		revealed,
		multiplier:
			row.status === "lost" ? 0 : minesMultiplier(row.mine_count, safe),
		cashoutMinor: amount,
		payoutMinor: row.status === "cashed_out" ? amount : 0,
	};
	if (row.status !== "active") {
		round.serverSeed = row.server_seed;
		round.mines = mines ?? cellsFor(row);
	}
	return round;
}

function validId(id) {
	return typeof id === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(id);
}

function findRound(db, owner, id) {
	if (!validId(id)) throw problem(400, "Invalid round ID.");
	const row = db
		.prepare(
			"SELECT * FROM original_mines_rounds WHERE owner=? AND round_id=?",
		)
		.get(owner, id);
	if (!row) throw problem(404, "Mines round could not be found.");
	return row;
}

export function getMinesRound(db, token, roundId) {
	return publicRound(findRound(db, ownerHash(token), roundId));
}

function command(db, token, requestId, parameters, act) {
	const owner = ownerHash(token);
	if (!validId(requestId))
		throw problem(400, "A valid Mines request ID is required.");
	const fingerprint = JSON.stringify(parameters);
	return transaction(db, () => {
		const prior = db
			.prepare(
				"SELECT command,response FROM original_mines_commands WHERE owner=? AND request_id=?",
			)
			.get(owner, requestId);
		if (prior) {
			if (prior.command !== fingerprint)
				throw problem(
					409,
					"This request ID belongs to a different Mines action.",
				);
			return JSON.parse(prior.response);
		}
		const response = act(owner);
		db.prepare(
			"INSERT INTO original_mines_commands(owner,request_id,command,response) VALUES(?,?,?,?)",
		).run(owner, requestId, fingerprint, JSON.stringify(response));
		return response;
	});
}

export function startMines(db, token, input) {
	const { commitmentId, clientSeed, mineCount, stakeMinor, requestId } =
		input ?? {};
	if (!validId(commitmentId))
		throw problem(400, "Request a seed commitment before placing a bet.");
	if (
		typeof clientSeed !== "string" ||
		!clientSeed.trim() ||
		clientSeed.length > 128 ||
		/[\u0000-\u001f\u007f]/u.test(clientSeed)
	)
		throw problem(
			400,
			"Enter a client seed of 1 to 128 characters without control characters.",
		);
	if (
		!Number.isInteger(mineCount) ||
		mineCount < 1 ||
		mineCount >= MINES_CELLS
	)
		throw problem(400, "Choose between 1 and 24 mines.");
	if (
		!Number.isSafeInteger(stakeMinor) ||
		stakeMinor < 100 ||
		stakeMinor % 100 !== 0 ||
		stakeMinor / 100 > maxMinesStakeCoins(mineCount)
	)
		throw problem(
			400,
			"Choose a positive whole-coin stake within the supported payout range.",
		);
	return command(
		db,
		token,
		requestId,
		["start", commitmentId, clientSeed, mineCount, stakeMinor],
		(owner) => {
			const pending = db
				.prepare(
					"SELECT status FROM original_mines_rounds WHERE owner=? AND commitment_id=?",
				)
				.get(owner, commitmentId);
			if (!pending)
				throw problem(404, "Mines commitment could not be found.");
			if (pending.status !== "committed")
				throw problem(
					409,
					"This seed commitment has already been used.",
				);
			if (
				db
					.prepare(
						"SELECT 1 FROM original_mines_rounds WHERE owner=? AND status='active'",
					)
					.get(owner)
			)
				throw problem(409, "Finish your active Mines round first.");
			const row = db
				.prepare(
					`UPDATE original_mines_rounds SET status='active',round_id=?,client_seed=?,mine_count=?,stake_minor=?
			WHERE owner=? AND commitment_id=? RETURNING *`,
				)
				.get(
					randomUUID(),
					clientSeed,
					mineCount,
					stakeMinor,
					owner,
					commitmentId,
				);
			return publicRound(row);
		},
	);
}

export function revealMines(db, token, input) {
	const { roundId, tile, requestId } = input ?? {};
	if (!Number.isInteger(tile) || tile < 0 || tile >= MINES_CELLS)
		throw problem(400, "Choose a tile between 0 and 24.");
	return command(db, token, requestId, ["reveal", roundId, tile], (owner) => {
		const row = findRound(db, owner, roundId);
		const revealed = JSON.parse(row.revealed);
		if (revealed.includes(tile)) return publicRound(row);
		if (row.status !== "active")
			throw problem(409, "This Mines round is already finished.");
		const mines = cellsFor(row);
		revealed.push(tile);
		let status = "active";
		if (mines.includes(tile)) status = "lost";
		else if (revealed.length === MINES_CELLS - row.mine_count)
			status = "cashed_out";
		const updated = db
			.prepare(
				"UPDATE original_mines_rounds SET revealed=?,status=? WHERE round_id=? RETURNING *",
			)
			.get(JSON.stringify(revealed), status, roundId);
		return publicRound(updated, mines);
	});
}

export function cashoutMines(db, token, input) {
	const { roundId, requestId } = input ?? {};
	return command(db, token, requestId, ["cashout", roundId], (owner) => {
		const row = findRound(db, owner, roundId);
		if (row.status === "cashed_out") return publicRound(row);
		if (row.status === "lost")
			throw problem(409, "A mine ended this round.");
		if (!JSON.parse(row.revealed).length)
			throw problem(409, "Reveal a safe tile before cashing out.");
		const updated = db
			.prepare(
				"UPDATE original_mines_rounds SET status='cashed_out' WHERE round_id=? RETURNING *",
			)
			.get(roundId);
		return publicRound(updated);
	});
}
