import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { commitMines } from "./original-mines.mjs";
import { topUp } from "./ledger.mjs";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { createApi, openDatabase } from "./http.mjs";

async function app(t) {
	const db = openDatabase(":memory:");
	const server = createServer(createApi(db));
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const origin = `http://127.0.0.1:${server.address().port}`;
	t.after(async () => {
		await new Promise((resolve) => server.close(resolve));
		db.close();
	});
	async function request(path, { body, cookie, key, headers } = {}) {
		const response = await fetch(origin + "/api" + path, {
			method: body === undefined ? "GET" : "POST",
			headers: {
				...(body !== undefined && {
					"Content-Type": "application/json",
					Origin: origin,
				}),
				...(cookie && { Cookie: cookie }),
				...(key && { "Idempotency-Key": key }),
				...headers,
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		return {
			status: response.status,
			headers: response.headers,
			data: await response.json(),
		};
	}
	return { db, origin, request };
}

function credentials(phone) {
	return { phone, password: "example-test-password", adult: true };
}

async function register(request, phone) {
	const result = await request("/auth/register", {
		body: credentials(phone),
	});
	assert.equal(result.status, 200);
	const cookie = result.headers.get("set-cookie").split(";")[0];
	return { user: result.data.user, cookie, headers: result.headers };
}

test("signup establishes a scoped session, login checks credentials and logout revokes that session", async (t) => {
	const { request, db } = await app(t);
	const phone = "+1 202 555 0114";
	const input = credentials(phone);
	assert.equal((await request("/session")).data.user, null);
	assert.equal((await request("/wallet")).status, 401);
	assert.equal(
		(await request("/auth/register", { body: { ...input, adult: false } }))
			.status,
		400,
	);
	const { user, cookie, headers } = await register(request, phone);
	assert.deepEqual(Object.keys(user).sort(), ["id", "phone"]);
	assert.equal(user.phone, "+12025550114");
	assert.match(headers.get("set-cookie"), /; HttpOnly/);
	assert.match(headers.get("set-cookie"), /; SameSite=Strict/);
	assert.equal(headers.get("cache-control"), "no-store");
	const saved = db
		.prepare("SELECT password_hash FROM players WHERE id = ?")
		.get(user.id);
	assert.notEqual(saved.password_hash, input.password);
	assert.deepEqual((await request("/session", { cookie })).data.user, user);
	assert.equal(
		(await request("/auth/register", { body: credentials(user.phone) }))
			.status,
		409,
	);
	assert.equal(
		(
			await request("/auth/login", {
				body: { ...input, password: "wrong-passphrase" },
			})
		).status,
		401,
	);
	const logout = await request("/auth/logout", { cookie, body: {} });
	assert.equal(logout.status, 200);
	assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
	assert.equal((await request("/wallet", { cookie })).status, 401);
	const login = await request("/auth/login", { body: input });
	assert.equal(login.status, 200);
	assert.deepEqual(login.data.user, user);
	assert.notEqual(login.headers.get("set-cookie").split(";")[0], cookie);
});

test("Ethiopian national and international numbers reach the same account", async (t) => {
	const { request } = await app(t);
	const { user } = await register(request, "0912 345 678");
	assert.equal(user.phone, "+251912345678");

	for (const phone of ["912345678", "+251 912 345 678"]) {
		const login = await request("/auth/login", {
			body: credentials(phone),
		});
		assert.equal(login.status, 200);
		assert.deepEqual(login.data.user, user);
	}
	const duplicate = await request("/auth/register", {
		body: credentials("912-345-678"),
	});
	assert.equal(duplicate.status, 409);

	const second = await register(request, "+251712345678");
	const localLogin = await request("/auth/login", {
		body: credentials("0712345678"),
	});
	assert.deepEqual(localLogin.data.user, second.user);

	for (const phone of ["+251", "09123", "09123456789", "91234abcd"]) {
		const invalid = await request("/auth/register", {
			body: credentials(phone),
		});
		assert.equal(invalid.status, 400);
	}
});

test("the arcade exposes no deposit or withdrawal operations", async (t) => {
	const { request } = await app(t);
	const { cookie } = await register(request, "+12025550115");
	for (const path of ["/wallet/deposit", "/wallet/withdraw"]) {
		for (const session of [cookie, undefined]) {
			assert.equal(
				(
					await request(path, {
						cookie: session,
						key: "request-123",
						body: { amount: 600 },
					})
				).status,
				410,
			);
		}
		assert.equal(
			(
				await request(path, {
					cookie,
					body: { amount: 600 },
					headers: { Origin: "https://other.example" },
				})
			).status,
			403,
		);
	}
	const wallet = await request("/wallet", { cookie });
	assert.equal(wallet.data.balance, 0);
	assert.deepEqual(wallet.data.entries, []);
});

test("wagers settle once and account histories stay isolated", async (t) => {
	const { request, db } = await app(t);
	const first = await register(request, "+12025550116");
	const second = await register(request, "+12025550117");
	const ruleResponse = await request("/rules");
	assert.equal(ruleResponse.status, 200);
	const rules = ruleResponse.data;
	assert.equal(rules.drawCount, 20);
	const options = {
		cookie: first.cookie,
		key: "round-12345",
		body: {
			gameId: "fast-keno",
			stakeMinor: 50,
			numbers: [1, 4, 5],
		},
	};
	// Existing signed-in Keno players can spend previously issued test credits.
	topUp(db, first.user.id, {
		amountMinor: 200,
		requestId: "legacy-opening-fixture",
	});
	const result = await request("/bets", options);
	assert.equal(result.status, 200);
	const round = result.data;
	assert.equal(round.hits, round.matched.length);
	assert.equal(
		round.multiplier,
		rules.payoutTable[options.body.numbers.length][round.hits],
	);
	assert.equal(
		round.balanceMinor,
		200 - options.body.stakeMinor + round.payoutMinor,
	);
	assert.deepEqual((await request("/bets", options)).data, round);
	const changed = await request("/bets", {
		...options,
		body: { ...options.body, stakeMinor: 51 },
	});
	assert.equal(changed.status, 409);
	assert.equal(changed.data.code, "request_id_conflict");
	const wallet = await request("/wallet", { cookie: first.cookie });
	assert.equal(wallet.data.entries.length, 2);
	assert.equal(wallet.data.entries[0].id, round.id);
	assert.equal(wallet.data.balance, round.balanceMinor);
	const other = await request("/wallet", { cookie: second.cookie });
	assert.equal(other.data.balance, 0);
	assert.deepEqual(other.data.entries, []);
	assert.equal(
		(await request("/bets", { ...options, cookie: second.cookie })).data
			.code,
		"insufficient_funds",
	);
});

test("a failed first session rolls back account creation", async (t) => {
	const { request, db } = await app(t);
	db.exec(`
		CREATE TEMP TRIGGER fail_session BEFORE INSERT ON player_sessions BEGIN
			SELECT RAISE(ABORT, 'session write unavailable');
		END
	`);
	const body = credentials("+12025550118");
	const logged = t.mock.method(console, "error", () => {});
	const failed = await request("/auth/register", { body });
	assert.equal(failed.status, 500);
	assert.equal(failed.data.code, undefined);
	assert.equal(logged.mock.callCount(), 1);
	assert.equal(
		db.prepare("SELECT COUNT(*) AS count FROM players").get().count,
		0,
	);
	db.exec("DROP TRIGGER fail_session");
	assert.equal((await request("/auth/register", { body })).status, 200);
});

test("one guest cookie funds all four original games, with tenant and legacy boundaries", async (t) => {
	const { request, db } = await app(t);
	const base = "/v2/originals";
	const wallet = base + "/wallet";
	const cross = await request(wallet, {
		headers: { Origin: "https://other.example" },
	});
	assert.equal(cross.status, 403);
	assert.equal(cross.headers.get("set-cookie"), null);
	const opened = await request(wallet);
	assert.equal(opened.status, 200);
	assert.equal(opened.data.balanceMinor, 100000);
	const setCookie = opened.headers.get("set-cookie");
	assert.match(
		setCookie,
		/^eatbet_guest_v2=[\w-]{43}; Path=\/api\/v2\/originals; HttpOnly; SameSite=Strict/,
	);
	const cookie = setCookie.split(";")[0];
	assert.equal(
		(await request(wallet, { cookie })).headers.get("set-cookie"),
		null,
	);
	assert.equal(
		(await request(base + "/mines/commit", { body: {} })).status,
		401,
	);
	const commits = {};
	for (const game of ["mines", "crash", "dice", "plinko"]) {
		const res = await request(base + "/" + game + "/commit", {
			cookie,
			body: {},
		});
		assert.equal(res.status, 200);
		assert.deepEqual(Object.keys(res.data).sort(), [
			"commitmentId",
			"nonce",
			"serverSeedHash",
		]);
		commits[game] = res.data;
	}
	const outsider = (await request(wallet)).headers
		.get("set-cookie")
		.split(";")[0];
	const params = {
		commitmentId: commits.mines.commitmentId,
		clientSeed: "browser",
		stakeMinor: 500,
		mineCount: 3,
		requestId: "start",
	};
	assert.equal(
		(
			await request(base + "/mines/start", {
				cookie: outsider,
				body: params,
			})
		).status,
		404,
	);
	const started = await request(base + "/mines/start", {
		cookie,
		body: params,
	});
	assert.equal(started.status, 200);
	assert.equal(started.data.balanceMinor, 99500);
	assert.match(opened.data.walletId, /^[a-f0-9]{64}$/);
	assert.equal(started.data.walletId, opened.data.walletId);
	assert.notEqual(
		(await request(wallet, { cookie: outsider })).data.walletId,
		opened.data.walletId,
	);
	const roundId = started.data.roundId;
	assert.equal(
		(await request(base + "/mines/round/" + roundId, { cookie: outsider }))
			.status,
		404,
	);
	assert.equal(
		(await request(wallet, { cookie: outsider })).data.balanceMinor,
		100000,
	);
	const hydrated = (await request(wallet, { cookie })).data;
	assert.deepEqual(hydrated.games.mines.commitment, commits.mines);
	assert.equal(hydrated.games.mines.activeRound.roundId, roundId);
	assert.equal(hydrated.games.mines.activeRound.serverSeed, undefined);
	assert.deepEqual(hydrated.games.crash.commitment, commits.crash);
	assert.equal(
		(
			await request(wallet + "/reset", {
				cookie,
				body: { requestId: "r", balanceMinor: 500000 },
			})
		).status,
		400,
	);
	assert.equal(
		(await request(wallet + "/reset", { cookie, body: { requestId: "r" } }))
			.status,
		409,
	);
	assert.equal((await request("/wallet", { cookie })).status, 401);
	const raw = cookie.split("=")[1];
	const retired = "/originals/mines";
	assert.equal(
		(await request(retired + "/commit", { body: {} })).status,
		410,
	);
	assert.equal(
		(await request("/originals/dice/commit", { body: {} })).status,
		410,
	);
	assert.equal(
		(
			await request(retired + "/round/" + roundId, {
				cookie: "eatbet_arcade=" + raw,
			})
		).status,
		404,
	);
	const legacyToken = randomBytes(32).toString("base64url");
	const legacyReceipt = commitMines(db, legacyToken);
	const legacyCookie = "eatbet_arcade=" + legacyToken;
	const legacy = await request(retired + "/start", {
		cookie: legacyCookie,
		body: { ...params, commitmentId: legacyReceipt.commitmentId },
	});
	assert.equal(legacy.status, 200);
	assert.equal(
		(
			await request(retired + "/reveal", {
				cookie: legacyCookie,
				body: {
					roundId: legacy.data.roundId,
					requestId: "tile-1",
					tile: 0,
				},
			})
		).status,
		200,
	);
	assert.equal(
		(
			await request(base + "/mines/round/" + legacy.data.roundId, {
				cookie,
			})
		).status,
		404,
	);
	assert.equal((await request(wallet, { cookie })).data.balanceMinor, 99500);
	assert.notEqual(
		(
			await request(wallet, { cookie: "eatbet_guest_v2=" + legacyToken })
		).headers
			.get("set-cookie")
			.split(";")[0],
		"eatbet_guest_v2=" + legacyToken,
	);
});
