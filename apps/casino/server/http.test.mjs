import assert from "node:assert/strict";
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
		const login = await request("/auth/login", { body: credentials(phone) });
		assert.equal(login.status, 200);
		assert.deepEqual(login.data.user, user);
	}
	const duplicate = await request("/auth/register", { body: credentials("912-345-678") });
	assert.equal(duplicate.status, 409);

	const second = await register(request, "+251712345678");
	const localLogin = await request("/auth/login", { body: credentials("0712345678") });
	assert.deepEqual(localLogin.data.user, second.user);

	for (const phone of ["+251", "09123", "09123456789", "91234abcd"]) {
		const invalid = await request("/auth/register", { body: credentials(phone) });
		assert.equal(invalid.status, 400);
	}
});

test("wallet writes require a same-origin browser request and an idempotency key", async (t) => {
	const { request, origin } = await app(t);
	const { cookie } = await register(request, "+12025550115");
	const opts = { cookie, key: "fund-12345", body: { amount: 600 } };
	for (const otherOrigin of [
		"https://other.example",
		"null",
		origin.replace("http:", "https:"),
	]) {
		const denied = await request("/wallet/deposit", {
			...opts,
			headers: { Origin: otherOrigin },
		});
		assert.equal(denied.status, 403);
	}
	assert.equal(
		(await request("/wallet/deposit", { ...opts, key: undefined })).status,
		400,
	);
	assert.equal((await request("/wallet", { cookie })).data.balance, 0);
	const funds = await request("/wallet/deposit", opts);
	assert.equal(funds.status, 200);
	assert.deepEqual((await request("/wallet/deposit", opts)).data, funds.data);
	const over = await request("/wallet/withdraw", {
		cookie,
		key: "withdraw-over-01",
		body: { amount: 601 },
	});
	assert.equal(over.status, 409);
	assert.equal(over.data.code, "insufficient_funds");
	const redemption = await request("/wallet/withdraw", {
		cookie,
		key: "withdraw-01",
		body: { amount: 100 },
	});
	assert.equal(redemption.status, 200);
	assert.equal(redemption.data.balanceMinor, 500);
	const wallet = await request("/wallet", { cookie });
	assert.equal(wallet.data.balance, 500);
	assert.equal(wallet.data.entries.length, 2);
	assert.equal(wallet.data.entries[0].amount, -100);
});

test("wagers settle once and account histories stay isolated", async (t) => {
	const { request } = await app(t);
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
	await request("/wallet/deposit", {
		cookie: first.cookie,
		key: "topup-12345",
		body: { amount: 200 },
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
