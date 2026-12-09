import {
	initGuestWallets,
	openGuestWallet,
	resetGuestWallet,
	guestGame,
} from "./guest-wallet.mjs";
import {
	createHash,
	randomBytes,
	randomUUID,
	scrypt,
	timingSafeEqual,
} from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { normalizePhone, phoneEntryError } from "../shared/phone.mjs";
import { initLedger, getHistory, playKeno, kenoRules } from "./ledger.mjs";

import { sendCatalogArtwork } from "./artwork.mjs";
import {
	initOriginalMines,
	startMines,
	revealMines,
	cashoutMines,
	getMinesRound,
} from "./original-mines.mjs";
import {
	initArcadeRounds,
	startArcade,
	getArcadeRound,
	cashoutArcade,
} from "./arcade-rounds.mjs";

const deriveKey = promisify(scrypt);
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
const dummySalt = randomBytes(16).toString("hex");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const problem = (status, message) =>
	Object.assign(new Error(message), { status });

async function jsonBody(req) {
	if (req.headers["content-type"]?.split(";")[0] !== "application/json")
		throw problem(415, "Send JSON data.");
	let bytes = 0;
	const chunks = [];
	for await (const chunk of req) {
		bytes += chunk.length;
		if (bytes > 8192) throw problem(413, "Request is too large.");
		chunks.push(chunk);
	}
	try {
		const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
		if (data && typeof data === "object" && !Array.isArray(data))
			return data;
	} catch {}
	throw problem(400, "Enter valid request data.");
}

function send(res, status, data) {
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-store",
		"X-Content-Type-Options": "nosniff",
	});
	res.end(JSON.stringify(data));
}

export function openDatabase(
	filename = process.env.EATBET_DB ||
		resolve(
			process.env.XDG_STATE_HOME || resolve(homedir(), ".local/state"),
			"eat-bet/test-wallet.sqlite",
		),
) {
	if (filename !== ":memory:")
		mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
	const db = new DatabaseSync(filename);
	db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA busy_timeout=5000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY, phone TEXT UNIQUE NOT NULL, salt TEXT NOT NULL,
      password_hash TEXT NOT NULL, accepted_adult_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS player_sessions (
      token_hash TEXT PRIMARY KEY, player_id TEXT NOT NULL REFERENCES players(id),
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS session_expiry ON player_sessions(expires_at);
  `);
	initLedger(db);
	initOriginalMines(db);
	initArcadeRounds(db);
	initGuestWallets(db);
	return db;
}

export function createApi(db) {
	const attempts = new Map();
	function throttle(ip) {
		const now = Date.now();
		const current = attempts.get(ip);
		if (!current || now >= current.until) {
			for (const [key, value] of attempts)
				if (now >= value.until) attempts.delete(key);
			attempts.set(ip, { count: 1, until: now + 60_000 });
		} else if (++current.count > 12)
			throw problem(429, "Too many attempts. Try again in a minute.");
	}
	function beginSession(player, credentials) {
		const token = randomBytes(32).toString("base64url");
		const now = Date.now();
		db.exec("BEGIN IMMEDIATE");
		try {
			if (credentials) {
				const saved = db
					.prepare(
						`
          INSERT INTO players (id, phone, salt, password_hash, accepted_adult_at)
          VALUES (?, ?, ?, ?, ?) ON CONFLICT(phone) DO NOTHING
        `,
					)
					.run(
						player.id,
						player.phone,
						credentials.salt,
						credentials.encoded,
						now,
					);
				if (!saved.changes)
					throw problem(
						409,
						"This phone number already has an account.",
					);
			}
			db.prepare("DELETE FROM player_sessions WHERE expires_at <= ?").run(
				now,
			);
			db.prepare(
				"INSERT INTO player_sessions (token_hash, player_id, expires_at) VALUES (?, ?, ?)",
			).run(hash(token), player.id, now + sessionLifetime);
			db.exec("COMMIT");
			return token;
		} catch (error) {
			db.exec("ROLLBACK");
			throw error;
		}
	}
	function cookie(token, secure, age) {
		return `eatbet_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? "; Secure" : ""}`;
	}
	return async function handle(req, res, next) {
		const path = (req.url || "").split("?")[0];
		if (!path.startsWith("/api/")) return next?.();
		const artworkPrefix = "/api/catalog/art/";
		if (path.startsWith(artworkPrefix))
			return sendCatalogArtwork(
				req,
				res,
				path.slice(artworkPrefix.length),
			);
		try {
			const method = req.method;
			const secure = Boolean(
				req.socket.encrypted || process.env.EATBET_HTTPS === "1",
			);
			const origin = req.headers.origin;
			if (
				(method === "POST" || path.startsWith("/api/v2/originals/")) &&
				(req.headers["sec-fetch-site"] === "cross-site" ||
					(origin !== undefined &&
						origin !==
							`${secure ? "https" : "http"}://${req.headers.host}`))
			) {
				throw problem(403, "Request origin is not allowed.");
			}
			if (path.startsWith("/api/v2/originals/")) {
				const endpoint = path.slice("/api/v2/originals/".length);
				const token = req.headers.cookie?.match(
					/(?:^|;\s*)eatbet_guest_v2=([\w-]{43})(?:;|$)/,
				)?.[1];
				if (method === "GET" && endpoint === "wallet") {
					const opened = openGuestWallet(db, token);
					if (opened.created)
						res.setHeader(
							"Set-Cookie",
							`eatbet_guest_v2=${opened.token}; Path=/api/v2/originals; HttpOnly; SameSite=Strict; Max-Age=31536000${secure ? "; Secure" : ""}`,
						);
					return send(res, 200, opened.wallet);
				}
				if (method === "POST" && endpoint === "wallet/reset")
					return send(
						res,
						200,
						resetGuestWallet(db, token, await jsonBody(req)),
					);
				const route =
					/^(mines|crash|dice|plinko)\/(commit|start|reveal|cashout|round\/([\w.:-]+))$/.exec(
						endpoint,
					);
				if (route) {
					const [, game, action, id] = route;
					if (method === "GET" && id)
						return send(
							res,
							200,
							guestGame(db, token, game, "round", {
								roundId: id,
							}),
						);
					if (method === "POST" && !id)
						return send(
							res,
							200,
							guestGame(
								db,
								token,
								game,
								action,
								await jsonBody(req),
							),
						);
				}
				throw problem(404, "This play-coin endpoint does not exist.");
			}
			if (path.startsWith("/api/originals/mines/")) {
				const action = path.slice("/api/originals/mines/".length);
				const owner = req.headers.cookie?.match(
					/(?:^|;\s*)eatbet_arcade=([\w-]{43})(?:;|$)/,
				)?.[1];
				if (method === "POST" && action === "commit")
					throw problem(
						410,
						"This legacy game can only finish an existing round.",
					);

				if (!owner)
					throw problem(
						401,
						"Request a seed commitment to start a Mines session.",
					);
				if (method === "GET" && action.startsWith("round/"))
					return send(
						res,
						200,
						getMinesRound(db, owner, action.slice(6)),
					);
				const commands = {
					start: startMines,
					reveal: revealMines,
					cashout: cashoutMines,
				};
				if (method === "POST" && Object.hasOwn(commands, action))
					return send(
						res,
						200,
						commands[action](db, owner, await jsonBody(req)),
					);
				throw problem(404, "This Mines action does not exist.");
			}
			const arcade = path.match(
				/^\/api\/originals\/(crash|dice|plinko)\/(commit|start|cashout|round\/[^/]+)$/,
			);
			if (arcade) {
				const [, game, action] = arcade;
				const owner = req.headers.cookie?.match(
					/(?:^|;\s*)eatbet_originals=([\w-]{43})(?:;|$)/,
				)?.[1];
				if (method === "POST" && action === "commit")
					throw problem(
						410,
						"This legacy game can only finish an existing round.",
					);
				if (!owner)
					throw problem(
						401,
						"Request a game commitment before playing.",
					);
				if (method === "GET" && action.startsWith("round/"))
					return send(
						res,
						200,
						getArcadeRound(db, owner, game, action.slice(6)),
					);
				if (method === "POST" && action === "start")
					return send(
						res,
						200,
						startArcade(db, owner, game, await jsonBody(req)),
					);
				if (
					method === "POST" &&
					action === "cashout" &&
					game === "crash"
				)
					return send(
						res,
						200,
						cashoutArcade(db, owner, game, await jsonBody(req)),
					);
				throw problem(404, "Unknown game action.");
			}
			const token = req.headers.cookie?.match(
				/(?:^|;\s*)eatbet_session=([\w-]{43})(?:;|$)/,
			)?.[1];
			function sessionUser() {
				return token
					? db
							.prepare(
								"SELECT p.id,p.phone FROM player_sessions s JOIN players p ON p.id=s.player_id WHERE token_hash=? AND expires_at>?",
							)
							.get(hash(token), Date.now())
					: null;
			}
			if (method === "GET" && path === "/api/session")
				return send(res, 200, {
					user: sessionUser() || null,
					mode: "test",
				});
			if (method === "GET" && path === "/api/rules")
				return send(res, 200, {
					...kenoRules,
					drawCount: kenoRules.drawSize,
				});
			if (
				method === "POST" &&
				["/api/auth/register", "/api/auth/login"].includes(path)
			) {
				throttle(req.socket.remoteAddress || "local");
				const data = await jsonBody(req);
				const phone = normalizePhone(data.phone);
				if (!phone) throw problem(400, phoneEntryError);
				const password = data.password;
				if (
					typeof password !== "string" ||
					password.length < 8 ||
					password.length > 128
				)
					throw problem(
						400,
						"Use a password with 8 to 128 characters.",
					);
				let player;
				let credentials;
				if (path.endsWith("/register")) {
					if (data.adult !== true)
						throw problem(400, "Confirm you are at least 21.");
					const salt = randomBytes(16).toString("hex");
					const encoded = (
						await deriveKey(password, salt, 64)
					).toString("hex");
					player = { id: randomUUID(), phone };
					credentials = { salt, encoded };
				} else {
					const row = db
						.prepare("SELECT * FROM players WHERE phone=?")
						.get(phone);
					const digest = await deriveKey(
						password,
						row?.salt || dummySalt,
						64,
					);
					const matches = timingSafeEqual(
						digest,
						row
							? Buffer.from(row.password_hash, "hex")
							: Buffer.alloc(64),
					);
					if (!row || !matches)
						throw problem(
							401,
							"Check your phone number and password.",
						);
					player = { id: row.id, phone: row.phone };
				}
				const sessionToken = beginSession(player, credentials);
				res.setHeader(
					"Set-Cookie",
					cookie(sessionToken, secure, sessionLifetime / 1000),
				);
				return send(res, 200, { user: player });
			}
			if (method === "POST" && path === "/api/auth/logout") {
				await jsonBody(req);
				if (token)
					db.prepare(
						"DELETE FROM player_sessions WHERE token_hash=?",
					).run(hash(token));
				res.setHeader("Set-Cookie", cookie("", secure, 0));
				return send(res, 200, { user: null });
			}
			if (method === "GET" && path === "/api/wallet") {
				const user = sessionUser();
				if (!user) throw problem(401, "Log in to access your account.");
				const entries = getHistory(db, user.id, { limit: 50 }).map(
					(e) => ({
						...e,
						amount: e.amountMinor,
						balance: e.balanceMinor,
					}),
				);
				return send(res, 200, {
					balance: entries[0]?.balanceMinor ?? 0,
					entries,
					mode: "test",
				});
			}
			if (
				method === "POST" &&
				["/api/wallet/deposit", "/api/wallet/withdraw"].includes(path)
			)
				throw problem(
					410,
					"Deposits and withdrawals are unavailable in this play-coin arcade.",
				);
			if (method === "POST" && path === "/api/bets") {
				const data = await jsonBody(req);
				// Resolve the active session after the complete body has arrived.
				const user = sessionUser();
				if (!user) throw problem(401, "Log in to access your account.");
				const requestId = req.headers["idempotency-key"];
				if (
					typeof requestId !== "string" ||
					!/^[\w-]{8,80}$/.test(requestId)
				)
					throw problem(
						400,
						"A valid request reference is required.",
					);
				const round = playKeno(db, user.id, {
					gameId: data.gameId,
					numbers: data.numbers,
					stakeMinor: data.stakeMinor,
					requestId,
				});
				return send(res, 200, {
					...round,
					hits: round.hits.length,
					matched: round.hits,
				});
			}
			throw problem(404, "This endpoint does not exist.");
		} catch (e) {
			const status = Number(e.status) || 500;
			if (status === 500) console.error("eat.bet API error:", e.message);
			if (!res.headersSent)
				send(res, status, {
					error:
						status === 500
							? "The request could not be completed."
							: e.message,
					code: status === 500 ? undefined : e.code,
				});
		}
	};
}
