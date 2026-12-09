import { createHash, randomBytes } from "node:crypto";
import { transaction } from "./sqlite-transaction.mjs";
import {
	commitMines,
	startMines,
	revealMines,
	cashoutMines,
	getMinesRound,
} from "./original-mines.mjs";
import {
	commitArcade,
	startArcade,
	cashoutArcade,
	getArcadeRound,
} from "./arcade-rounds.mjs";
import { minesPayout } from "../shared/mines.mjs";
import { maxArcadePayout } from "../shared/arcade-math.mjs";

const games = ["mines", "crash", "dice", "plinko"];
const initialMinor = 100_000;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const problem = (status, message, code) =>
	Object.assign(new Error(message), { status, code });
const idValid = (id) => typeof id === "string" && /^[\w.:-]{1,128}$/.test(id);

export function initGuestWallets(db) {
	db.exec(`
		CREATE TABLE IF NOT EXISTS original_guest_wallets (
			owner TEXT PRIMARY KEY, balance_minor INTEGER NOT NULL DEFAULT 0 CHECK(balance_minor BETWEEN 0 AND 9007199254740991),
			revision INTEGER NOT NULL DEFAULT 0
		) STRICT;
		CREATE TABLE IF NOT EXISTS original_wallet_rounds (
			owner TEXT NOT NULL REFERENCES original_guest_wallets(owner), game TEXT NOT NULL, round_id TEXT PRIMARY KEY,
			max_payout_minor INTEGER NOT NULL CHECK(max_payout_minor BETWEEN 0 AND 9007199254740991), finished_at INTEGER
		) STRICT;
		CREATE INDEX IF NOT EXISTS original_wallet_rounds_for_owner ON original_wallet_rounds(owner,game,finished_at DESC);
		CREATE TABLE IF NOT EXISTS original_wallet_transfers (
			seq INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES original_guest_wallets(owner), event_key TEXT NOT NULL,
			kind TEXT NOT NULL CHECK(kind IN ('opening','stake','payout','reset')), round_id TEXT REFERENCES original_wallet_rounds(round_id),
			from_account TEXT NOT NULL, to_account TEXT NOT NULL,
			amount_minor INTEGER NOT NULL CHECK(amount_minor BETWEEN 0 AND 9007199254740991), created_at INTEGER NOT NULL,
			CHECK(from_account <> to_account AND (from_account='player' OR to_account='player')),
			CHECK(from_account IN ('player','issuance','game') AND to_account IN ('player','issuance','game')),
			UNIQUE(owner,event_key)
		) STRICT;
		CREATE VIEW IF NOT EXISTS original_wallet_postings AS
			SELECT seq,owner,from_account AS account,-amount_minor AS delta_minor FROM original_wallet_transfers
			UNION ALL SELECT seq,owner,to_account,amount_minor FROM original_wallet_transfers;
		CREATE TRIGGER IF NOT EXISTS original_transfers_no_update BEFORE UPDATE ON original_wallet_transfers BEGIN
			SELECT RAISE(ABORT, 'Play-coin transfers are immutable');
		END;
		CREATE TRIGGER IF NOT EXISTS original_transfers_no_delete BEFORE DELETE ON original_wallet_transfers BEGIN
			SELECT RAISE(ABORT, 'Play-coin transfers are immutable');
		END;
	`);
}

function identity(token) {
	if (typeof token !== "string" || !/^[\w-]{43}$/.test(token))
		throw problem(401, "Open your play wallet first.");
	// Older game routes accept only a 43-character cookie. This internal 64-character token
	// places v2 rounds in a separate engine namespace, even when a user presents a v1 cookie.
	const engineToken = hash("eat.bet/originals/v2/" + token);
	return {
		owner: hash(token),
		engineToken,
		engineOwner: hash(engineToken),
		walletId: hash("eat.bet/public-wallet-id/v2/" + token),
	};
}

function walletRow(db, who) {
	const row = db
		.prepare(
			"SELECT balance_minor,revision FROM original_guest_wallets WHERE owner=?",
		)
		.get(who.owner);
	if (!row) throw problem(401, "Open your play wallet first.");
	return row;
}

function transfer(db, who, kind, eventKey, roundId, delta, now) {
	const next = walletRow(db, who).balance_minor + delta;
	if (next < 0)
		throw problem(409, "Insufficient play coins.", "insufficient_funds");
	if (!Number.isSafeInteger(next))
		throw problem(
			400,
			"This wager exceeds the supported play-coin balance.",
		);
	const other = kind === "stake" || kind === "payout" ? "game" : "issuance";
	const fromPlayer = delta < 0;
	db.prepare(
		`INSERT INTO original_wallet_transfers(owner,event_key,kind,round_id,from_account,to_account,amount_minor,created_at)
		VALUES(?,?,?,?,?,?,?,?)`,
	).run(
		who.owner,
		eventKey,
		kind,
		roundId,
		fromPlayer ? "player" : other,
		fromPlayer ? other : "player",
		Math.abs(delta),
		now,
	);
	db.prepare(
		"UPDATE original_guest_wallets SET balance_minor=?,revision=revision+1 WHERE owner=?",
	).run(next, who.owner);
}

function reserve(db, who, game, round, now) {
	if (
		db
			.prepare(
				"SELECT 1 FROM original_wallet_rounds WHERE owner=? AND game=? AND round_id=?",
			)
			.get(who.owner, game, round.roundId)
	)
		return;
	const max =
		game === "mines"
			? minesPayout(
					round.stakeMinor,
					round.mineCount,
					25 - round.mineCount,
				)
			: maxArcadePayout(game, round.settings, round.stakeMinor);
	db.prepare(
		"INSERT INTO original_wallet_rounds(owner,game,round_id,max_payout_minor) VALUES(?,?,?,?)",
	).run(who.owner, game, round.roundId, max);
	transfer(
		db,
		who,
		"stake",
		"stake/" + round.roundId,
		round.roundId,
		-round.stakeMinor,
		now,
	);
	const open = db
		.prepare(
			"SELECT max_payout_minor FROM original_wallet_rounds WHERE owner=? AND finished_at IS NULL",
		)
		.all(who.owner);
	const maximum = open.reduce(
		(total, item) => total + BigInt(item.max_payout_minor),
		BigInt(walletRow(db, who).balance_minor),
	);
	if (maximum > BigInt(Number.MAX_SAFE_INTEGER))
		throw problem(
			400,
			"The potential payout exceeds the play-wallet limit.",
		);
}

function settle(db, who, round, now) {
	if (round.status === "active") return;
	const updated = db
		.prepare(
			"UPDATE original_wallet_rounds SET finished_at=? WHERE owner=? AND round_id=? AND finished_at IS NULL",
		)
		.run(round.settledAt ?? now, who.owner, round.roundId);
	if (updated.changes)
		transfer(
			db,
			who,
			"payout",
			"payout/" + round.roundId,
			round.roundId,
			round.payoutMinor,
			now,
		);
}

function getRound(db, who, game, id, now) {
	return game === "mines"
		? getMinesRound(db, who.engineToken, id)
		: getArcadeRound(db, who.engineToken, game, id, now);
}

function activeId(db, who, game) {
	return db
		.prepare(
			"SELECT round_id FROM original_wallet_rounds WHERE owner=? AND game=? AND finished_at IS NULL",
		)
		.get(who.owner, game)?.round_id;
}

function finishElapsedFlight(db, who, now) {
	const id = activeId(db, who, "crash");
	if (id) settle(db, who, getRound(db, who, "crash", id, now), now);
}

function publicReceipt(round) {
	return {
		commitmentId: round.commitmentId,
		serverSeedHash: round.serverSeedHash,
		nonce: round.nonce,
	};
}

function availableReceipt(db, who, game) {
	const fields =
		"commitment_id AS commitmentId,server_seed_hash AS serverSeedHash,nonce";
	return (
		(game === "mines"
			? db
					.prepare(
						"SELECT " +
							fields +
							" FROM original_mines_rounds WHERE owner=? AND status='committed'",
					)
					.get(who.engineOwner)
			: db
					.prepare(
						"SELECT " +
							fields +
							" FROM original_arcade_rounds WHERE owner=? AND game=? AND status='committed'",
					)
					.get(who.engineOwner, game)) ?? null
	);
}

function snapshot(db, who, now) {
	finishElapsedFlight(db, who, now);
	const state = {};
	for (const game of games) {
		const id = activeId(db, who, game);
		const activeRound = id ? getRound(db, who, game, id, now) : null;
		const history = db
			.prepare(
				`SELECT round_id,finished_at FROM original_wallet_rounds WHERE owner=? AND game=? AND finished_at IS NOT NULL
			ORDER BY finished_at DESC,rowid DESC LIMIT 10`,
			)
			.all(who.owner, game)
			.map((item) => {
				const round = getRound(db, who, game, item.round_id, now);
				return {
					...round,
					commitment: publicReceipt(round),
					finishedAt: new Date(item.finished_at).toISOString(),
				};
			});
		state[game] = {
			activeRound,
			commitment: activeRound
				? publicReceipt(activeRound)
				: availableReceipt(db, who, game),
			history,
		};
	}
	const row = walletRow(db, who);
	return {
		walletId: who.walletId,
		balanceMinor: row.balance_minor,
		revision: row.revision,
		serverNow: now,
		unit: "play-coins",
		games: state,
	};
}

export function openGuestWallet(db, givenToken, at) {
	return transaction(db, () => {
		const now = at ?? Date.now();
		let token = givenToken;
		let who =
			typeof token === "string" && /^[\w-]{43}$/.test(token)
				? identity(token)
				: null;
		let created = false;
		if (
			!who ||
			!db
				.prepare("SELECT 1 FROM original_guest_wallets WHERE owner=?")
				.get(who.owner)
		) {
			token = randomBytes(32).toString("base64url");
			who = identity(token);
			db.prepare(
				"INSERT INTO original_guest_wallets(owner) VALUES(?)",
			).run(who.owner);
			transfer(db, who, "opening", "opening", null, initialMinor, now);
			created = true;
		}
		return { token, created, wallet: snapshot(db, who, now) };
	});
}

export function resetGuestWallet(db, token, input, at) {
	return transaction(db, () => {
		const who = identity(token),
			now = at ?? Date.now();
		walletRow(db, who);
		if (!idValid(input?.requestId) || Object.keys(input).length !== 1)
			throw problem(400, "Supply a reset request ID.");
		const key = "reset/" + input.requestId;
		if (
			db
				.prepare(
					"SELECT 1 FROM original_wallet_transfers WHERE owner=? AND event_key=?",
				)
				.get(who.owner, key)
		)
			return snapshot(db, who, now);
		finishElapsedFlight(db, who, now);
		if (
			db
				.prepare(
					"SELECT 1 FROM original_wallet_rounds WHERE owner=? AND finished_at IS NULL",
				)
				.get(who.owner)
		)
			throw problem(
				409,
				"Finish the current round before resetting your play coins.",
			);
		transfer(
			db,
			who,
			"reset",
			key,
			null,
			initialMinor - walletRow(db, who).balance_minor,
			now,
		);
		return snapshot(db, who, now);
	});
}

export function guestGame(db, token, game, action, input, at) {
	return transaction(db, () => {
		const who = identity(token),
			now = at ?? Date.now();
		walletRow(db, who);
		if (!games.includes(game)) throw problem(404, "Unknown original game.");
		if (action === "commit") {
			if (Object.keys(input).length)
				throw problem(
					400,
					"The commitment request takes no parameters.",
				);
			finishElapsedFlight(db, who, now);
			const id = activeId(db, who, game);
			if (id) return publicReceipt(getRound(db, who, game, id, now));
			const previous = availableReceipt(db, who, game);
			if (previous) return previous;
			const receipt =
				game === "mines"
					? commitMines(db, who.engineToken)
					: commitArcade(db, who.engineToken, game);
			db.prepare(
				"UPDATE original_guest_wallets SET revision=revision+1 WHERE owner=?",
			).run(who.owner);
			return receipt;
		}
		let round;
		if (action === "start") {
			finishElapsedFlight(db, who, now);
			round =
				game === "mines"
					? startMines(db, who.engineToken, input)
					: startArcade(db, who.engineToken, game, input, now);
			reserve(db, who, game, round, now);
		} else {
			if (!idValid(input?.roundId))
				throw problem(400, "A valid round ID is required.");
			const record = db
				.prepare(
					"SELECT 1 FROM original_wallet_rounds WHERE owner=? AND game=? AND round_id=?",
				)
				.get(who.owner, game, input.roundId);
			if (!record) throw problem(404, "This round could not be found.");
			if (action === "round")
				round = getRound(db, who, game, input.roundId, now);
			else if (action === "reveal" && game === "mines") {
				const before = getRound(db, who, game, input.roundId, now);
				revealMines(db, who.engineToken, input);
				round = getRound(db, who, game, input.roundId, now);
				if (before.revealed.length !== round.revealed.length)
					db.prepare(
						"UPDATE original_guest_wallets SET revision=revision+1 WHERE owner=?",
					).run(who.owner);
			} else if (action === "cashout" && game === "mines")
				round = cashoutMines(db, who.engineToken, input);
			else if (action === "cashout" && game === "crash")
				round = cashoutArcade(db, who.engineToken, game, input, now);
			else throw problem(404, "Unknown game action.");
		}
		// A lost reply can be retried after other tabs have advanced or settled the same round.
		if (round.status === "active")
			round = getRound(db, who, game, round.roundId, now);
		settle(db, who, round, now);
		const row = walletRow(db, who);
		return {
			...round,
			walletId: who.walletId,
			balanceMinor: row.balance_minor,
			walletRevision: row.revision,
		};
	});
}
