import { randomInt } from "node:crypto";

// All multipliers are gross returns including the stake. These are the rules
// of the local test-credit game. Each row is indexed by the number of matches.
const payoutTable = {
	1: [0, 3],
	2: [0, 1, 8],
	3: [0, 0, 3, 24],
	4: [0, 0, 1, 8, 72],
	5: [0, 0, 0, 4, 20, 220],
	6: [0, 0, 0, 2, 9, 52, 500],
	7: [0, 0, 0, 1, 5, 20, 100, 1200],
	8: [0, 0, 0, 0, 4, 12, 45, 220, 2000],
	9: [0, 0, 0, 0, 2, 8, 25, 100, 500, 4000],
	10: [0, 0, 0, 0, 1, 5, 16, 65, 250, 1000, 6000],
};
Object.values(payoutTable).forEach(Object.freeze);

export const kenoRules = Object.freeze({
	poolSize: 80,
	drawSize: 20,
	minPicks: 1,
	maxPicks: 10,
	maxStakeMinor: 100_000_000,
	payoutTable: Object.freeze(payoutTable),
	gameIds: Object.freeze([
		"classic-keno",
		"fast-keno",
		"super-keno",
		"insta-keno",
		"power-keno",
	]),
});

function ledgerError(status, code, message) {
	return Object.assign(new Error(message), { status, code });
}

export function initLedger(db) {
	db.exec(`
		PRAGMA busy_timeout = 5000;
		CREATE TABLE IF NOT EXISTS wallet_entries (
			id INTEGER PRIMARY KEY,
			user_id TEXT NOT NULL,
			request_id TEXT NOT NULL,
			command TEXT NOT NULL,
			type TEXT NOT NULL CHECK (type IN ('topup', 'withdrawal', 'wager')),
			amount_minor INTEGER NOT NULL,
			balance_minor INTEGER NOT NULL CHECK (balance_minor BETWEEN 0 AND 9007199254740991),
			details TEXT NOT NULL,
			created_at TEXT NOT NULL,
			UNIQUE (user_id, request_id)
		) STRICT;
		CREATE INDEX IF NOT EXISTS wallet_history ON wallet_entries (user_id, id DESC);
	`);
}

function ownerKey(userId) {
	if (typeof userId === "string" && userId.trim() !== "") return userId;
	if (Number.isSafeInteger(userId) && userId > 0) return String(userId);
	throw ledgerError(
		401,
		"unauthenticated",
		"A signed-in account is required.",
	);
}

function validateAmount(amount, max = Number.MAX_SAFE_INTEGER) {
	if (!Number.isSafeInteger(amount) || amount < 1 || amount > max) {
		throw ledgerError(
			400,
			"invalid_amount",
			`Amount must be a whole number from 1 to ${max} minor units.`,
		);
	}
}

function balanceFor(db, owner) {
	return (
		db
			.prepare(
				`
		SELECT balance_minor FROM wallet_entries
		WHERE user_id = ? ORDER BY id DESC LIMIT 1
	`,
			)
			.get(owner)?.balance_minor ?? 0
	);
}

export function getWallet(db, userId) {
	return {
		balanceMinor: balanceFor(db, ownerKey(userId)),
		unit: "test-credit",
	};
}

function publicEntry(row) {
	return {
		id: row.id,
		type: row.type,
		amountMinor: row.amount_minor,
		balanceMinor: row.balance_minor,
		createdAt: row.created_at,
		...JSON.parse(row.details),
	};
}

function applyCommand(db, userId, requestId, type, parameters, resolve) {
	const owner = ownerKey(userId);
	if (
		typeof requestId !== "string" ||
		!/^[A-Za-z0-9._:-]{1,128}$/.test(requestId)
	) {
		throw ledgerError(
			400,
			"invalid_request_id",
			"Supply a request ID of 1–128 letters, digits, dots, underscores, colons, or hyphens.",
		);
	}
	const command = JSON.stringify([type, parameters]);

	// A write lock covers the previous balance, draw and append. A retried
	// command sees the original result even after later wallet activity.
	db.exec("BEGIN IMMEDIATE");
	try {
		const prior = db
			.prepare(
				"SELECT * FROM wallet_entries WHERE user_id = ? AND request_id = ?",
			)
			.get(owner, requestId);
		if (prior) {
			if (prior.command !== command) {
				throw ledgerError(
					409,
					"request_id_conflict",
					"This request ID has already been used for a different operation.",
				);
			}
			const entry = publicEntry(prior);
			db.exec("COMMIT");
			return entry;
		}

		const balance = balanceFor(db, owner);
		const { delta, details = {} } = resolve(balance);
		const nextBalance = balance + delta;
		if (nextBalance < 0)
			throw ledgerError(
				409,
				"insufficient_funds",
				"Insufficient test credits.",
			);
		if (!Number.isSafeInteger(nextBalance)) {
			throw ledgerError(
				409,
				"wallet_limit",
				"This operation exceeds the wallet balance limit.",
			);
		}

		const row = db
			.prepare(
				`
			INSERT INTO wallet_entries
				(user_id, request_id, command, type, amount_minor, balance_minor, details, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *
		`,
			)
			.get(
				owner,
				requestId,
				command,
				type,
				delta,
				nextBalance,
				JSON.stringify(details),
				new Date().toISOString(),
			);
		const entry = publicEntry(row);
		db.exec("COMMIT");
		return entry;
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
}

export function topUp(db, userId, input) {
	const { amountMinor, requestId } = input ?? {};
	validateAmount(amountMinor);
	return applyCommand(
		db,
		userId,
		requestId,
		"topup",
		{ amountMinor },
		() => ({ delta: amountMinor }),
	);
}

export function withdraw(db, userId, input) {
	const { amountMinor, requestId } = input ?? {};
	validateAmount(amountMinor);
	return applyCommand(
		db,
		userId,
		requestId,
		"withdrawal",
		{ amountMinor },
		() => ({ delta: -amountMinor }),
	);
}

function drawNumbers() {
	const pool = Array.from(
		{ length: kenoRules.poolSize },
		(_, index) => index + 1,
	);
	// The first 20 positions of a uniformly shuffled pool give a uniform
	// sample without replacement. randomInt uses rejection sampling.
	for (let index = 0; index < kenoRules.drawSize; index++) {
		const next = randomInt(index, pool.length);
		[pool[index], pool[next]] = [pool[next], pool[index]];
	}
	return pool.slice(0, kenoRules.drawSize);
}

export function playKeno(db, userId, input) {
	const { gameId, numbers, stakeMinor, requestId } = input ?? {};
	if (!kenoRules.gameIds.includes(gameId))
		throw ledgerError(400, "unknown_game", "Choose a supported Keno game.");
	validateAmount(stakeMinor, kenoRules.maxStakeMinor);
	if (
		!Array.isArray(numbers) ||
		numbers.length < kenoRules.minPicks ||
		numbers.length > kenoRules.maxPicks ||
		new Set(numbers).size !== numbers.length ||
		!Array.from(numbers).every(
			(n) => Number.isInteger(n) && n >= 1 && n <= kenoRules.poolSize,
		)
	) {
		throw ledgerError(
			400,
			"invalid_picks",
			"Pick 1–10 distinct whole numbers from 1 to 80.",
		);
	}

	const picks = [...numbers].sort((left, right) => left - right);
	const parameters = { gameId, numbers: picks, stakeMinor };
	return applyCommand(
		db,
		userId,
		requestId,
		"wager",
		parameters,
		(balance) => {
			if (stakeMinor > balance)
				throw ledgerError(
					409,
					"insufficient_funds",
					"Insufficient test credits.",
				);
			const maximumReturn = stakeMinor * payoutTable[picks.length].at(-1);
			if (
				balance - stakeMinor >
				Number.MAX_SAFE_INTEGER - maximumReturn
			) {
				throw ledgerError(
					409,
					"wallet_limit",
					"The largest possible payout would exceed the wallet balance limit.",
				);
			}
			const draw = drawNumbers();
			const hits = picks.filter((pick) => draw.includes(pick));
			const multiplier = payoutTable[picks.length][hits.length];
			const payoutMinor = stakeMinor * multiplier;
			return {
				delta: payoutMinor - stakeMinor,
				details: { ...parameters, draw, hits, multiplier, payoutMinor },
			};
		},
	);
}

export function getHistory(db, userId, { limit = 25, beforeId } = {}) {
	const owner = ownerKey(userId);
	if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
		throw ledgerError(
			400,
			"invalid_limit",
			"Page size must be a whole number from 1 to 100.",
		);
	}
	if (
		beforeId !== undefined &&
		(!Number.isSafeInteger(beforeId) || beforeId < 1)
	) {
		throw ledgerError(
			400,
			"invalid_cursor",
			"History cursor must be a positive whole number.",
		);
	}
	return db
		.prepare(
			`
		SELECT * FROM wallet_entries
		WHERE user_id = ? AND (? IS NULL OR id < ?)
		ORDER BY id DESC LIMIT ?
	`,
		)
		.all(owner, beforeId ?? null, beforeId ?? null, limit)
		.map(publicEntry);
}
