import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { commitMines, startMines } from "../server/original-mines.mjs";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { deriveMines } from "../shared/mines.mjs";
import {
	deriveArcadeOutcome,
	verifyArcadeRound,
} from "../shared/arcade-math.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const oldDatabase = process.env.EATBET_DB;
const oldFlag = process.env.SHOW_STUDIO_DEMOS;
let directory, server, studioServer, browser, fixture, origin, studioOrigin;

before(async () => {
	directory = await mkdtemp(join(tmpdir(), "eatbet-originals-qa-"));
	process.env.EATBET_DB = join(directory, "guest.sqlite");
	delete process.env.SHOW_STUDIO_DEMOS;
	const options = {
		root,
		configFile: join(root, "vite.config.mjs"),
		configLoader: "runner",
		cacheDir: join(directory, "vite"),
		logLevel: "error",
		server: { host: "127.0.0.1", port: 0, hmr: false },
	};
	server = await createServer(options);
	await server.listen();
	origin = "http://127.0.0.1:" + server.httpServer.address().port;
	process.env.SHOW_STUDIO_DEMOS = "true";
	studioServer = await createServer({
		...options,
		cacheDir: join(directory, "studio-vite"),
	});
	await studioServer.listen();
	studioOrigin = "http://127.0.0.1:" + studioServer.httpServer.address().port;
	if (oldFlag === undefined) delete process.env.SHOW_STUDIO_DEMOS;
	else process.env.SHOW_STUDIO_DEMOS = oldFlag;
	fixture = new DatabaseSync(process.env.EATBET_DB, { readOnly: true });
	browser = await chromium.launch({
		executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
	});
});

after(async () => {
	await browser?.close();
	fixture?.close();
	await server?.close();
	await studioServer?.close();
	if (oldDatabase === undefined) delete process.env.EATBET_DB;
	else process.env.EATBET_DB = oldDatabase;
	if (directory) await rm(directory, { recursive: true, force: true });
});

function observe(page, action, game = "mines") {
	return page
		.waitForResponse(
			(r) =>
				r.url() ===
					origin + "/api/v2/originals/" + game + "/" + action &&
				r.request().method() === "POST",
		)
		.then(async (response) => {
			assert.equal(response.status(), 200, await response.text());
			return response.json();
		});
}

async function startRound(page) {
	const button = page.getByRole("button", {
		name: "Start round",
		exact: true,
	});
	await page
		.locator(".mg-hash code")
		.filter({ hasText: /^[a-f\d]{64}$/ })
		.waitFor();
	const hash = await page.locator(".mg-hash code").innerText();
	const [round] = await Promise.all([observe(page, "start"), button.click()]);
	assert.equal(round.serverSeedHash, hash);
	assert.equal(round.status, "active");
	assert.equal(round.serverSeed, undefined);
	assert.equal(round.mines, undefined);
	return round;
}

// Only the test runner reads its private fixture DB. This selects moves for
// both outcomes deterministically without modifying the server RNG or any round.
async function boardFor(round) {
	const row = fixture
		.prepare(
			"SELECT server_seed FROM original_mines_rounds WHERE round_id=?",
		)
		.get(round.roundId);
	return deriveMines(
		row.server_seed,
		round.clientSeed,
		round.nonce,
		round.mineCount,
	);
}

async function verifyInBrowser(page, round) {
	await page
		.getByRole("button", {
			name: "View fairness proof for nonce " + round.nonce,
		})
		.click();
	await page.getByText(round.serverSeed, { exact: true }).waitFor();
	await page
		.getByRole("button", { name: "Verify round", exact: true })
		.click();
	await page
		.getByText(/Verified\. The seed, mine positions and payout match/)
		.waitFor();
}

test("a settled big win updates the session once and respects reduced motion after reload", async (t) => {
	const context = await browser.newContext({ reducedMotion: "reduce" });
	t.after(() => context.close());
	const page = await context.newPage();
	await page.goto(origin + "/games/mines");
	await page.locator("#mg-mines").selectOption("24");
	const active = await startRound(page);
	const mines = await boardFor(active);
	const safe = Array.from({ length: 25 }, (_, index) => index).find(
		(index) => !mines.includes(index),
	);
	const tile = page.getByRole("button", {
		name: `Tile ${safe + 1}, covered`,
		exact: true,
	});
	const [settled] = await Promise.all([observe(page, "reveal"), tile.click()]);
	assert.equal(settled.payoutMinor, active.stakeMinor * 25);
	const banner = page.getByRole("complementary", { name: "Round celebration" });
	await banner.getByText("25× · 250 play coins returned", { exact: true }).waitFor();
	assert.equal(await banner.locator(".celebration-shower i").count(), 0);

	await page.reload();
	await page.getByRole("button", { name: "Play wallet, 1,240 play coins" }).waitFor();
	assert.equal(await banner.count(), 0);
	await page.getByRole("link", { name: "eat.bet lobby" }).click();
	const summary = page.getByRole("region", { name: "Session summary" });
	await summary.getByText("+240 coins", { exact: true }).waitFor();
	await summary.getByText("1", { exact: true }).waitFor();
});

for (const width of [1440, 390]) {
	test(`originals and guest Mines work in one tab at ${width}px`, async (t) => {
		const context = await browser.newContext({
			viewport: { width, height: 844 },
			serviceWorkers: "block",
		});
		t.after(() => context.close());
		const external = [],
			popups = [],
			errors = [],
			accountCalls = [];
		await context.route(/^https?:/, (route) => {
			const url = new URL(route.request().url());
			if (url.origin === origin) {
				if (url.pathname.startsWith("/api/auth/"))
					accountCalls.push(url.pathname);
				return route.continue();
			}
			external.push(url.origin);
			return route.abort();
		});
		const page = await context.newPage();
		page.setDefaultTimeout(10000);
		page.on("pageerror", (e) => errors.push(e.message));
		context.on("page", (tab) => popups.push(tab));
		await page.goto(origin);
		const play = page
			.getByRole("link", { name: "Play Mines", exact: true })
			.first();
		await play.waitFor();
		for (const title of ["Crash", "Dice", "Plinko", "Mines"]) {
			const link = page
				.getByRole("link", { name: "Play " + title, exact: true })
				.first();
			await link.waitFor();
			assert.equal(
				await link.getAttribute("href"),
				"/games/" + title.toLowerCase(),
			);
		}
		await page
			.getByRole("button", { name: /^Play wallet, 1,000 play coins$/i })
			.waitFor();
		await play.click();
		await page
			.getByRole("heading", { name: "Mines", exact: true })
			.waitFor();
		assert.equal(page.url(), origin + "/games/mines");
		assert.equal(
			await page
				.getByRole("button", { name: /^Tile \d+, covered$/ })
				.count(),
			25,
		);
		await page.locator("#mg-mines").selectOption("5");
		const active = await startRound(page);
		const mines = await boardFor(active);
		const safe = Array.from({ length: 25 }, (_, i) => i).find(
			(i) => !mines.includes(i),
		);
		const safeTile = page.getByRole("button", {
			name: "Tile " + (safe + 1) + ", covered",
			exact: true,
		});
		const [revealed] = await Promise.all([
			observe(page, "reveal"),
			safeTile.click(),
		]);
		assert.deepEqual(revealed.revealed, [safe]);
		assert.equal(revealed.serverSeed, undefined);
		await page.getByRole("button", { name: /^Cash out ·/ }).waitFor();
		await page.reload();
		await page.getByRole("button", { name: /^Cash out ·/ }).waitFor();
		assert.equal(
			await page.locator(".mg-hash code").innerText(),
			active.serverSeedHash,
		);
		assert.equal(
			await page
				.getByRole("button", {
					name: "Tile " + (safe + 1) + ", gem",
					exact: true,
				})
				.count(),
			1,
		);
		const [win] = await Promise.all([
			observe(page, "cashout"),
			page.getByRole("button", { name: /^Cash out ·/ }).click(),
		]);
		assert.equal(win.payoutMinor, active.stakeMinor * 1.25);
		await verifyInBrowser(page, win);

		const second = await startRound(page);
		const [mine] = await boardFor(second);
		const [loss] = await Promise.all([
			observe(page, "reveal"),
			page
				.getByRole("button", {
					name: "Tile " + (mine + 1) + ", covered",
					exact: true,
				})
				.click(),
		]);
		assert.equal(loss.status, "lost");
		assert.equal(loss.payoutMinor, 0);
		await verifyInBrowser(page, loss);
		await page.reload();
		const history = page.getByRole("table");
		await history.getByText("Cashed out", { exact: true }).waitFor();
		await history.getByText("Mine hit", { exact: true }).waitFor();
		const expected =
			(100000 - active.stakeMinor + win.payoutMinor - second.stakeMinor) /
			100;
		await page
			.getByRole("button", {
				name:
					"Play wallet, " +
					expected.toLocaleString("en-US") +
					" play coins",
				exact: true,
			})
			.waitFor();
		assert.equal(await page.locator("iframe").count(), 0);
		assert.ok(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		);
		await page
			.getByRole("link", { name: "eat.bet lobby", exact: true })
			.click();
		await play.waitFor();
		assert.equal(new URL(page.url()).pathname, "/");
		await play.click();
		await history.getByText("Mine hit", { exact: true }).waitFor();
		assert.equal(page.url(), origin + "/games/mines");
		assert.deepEqual(errors, []);
		assert.deepEqual(external, []);
		assert.deepEqual(popups, []);
		assert.deepEqual(accountCalls, []);
	});
}

// Select a long flight against the disposable test database so the test
// can exercise manual cashout without racing a legitimately instant bust.
async function flightSeed(commitmentHash) {
	const { server_seed: secret, nonce } = fixture
		.prepare(
			"SELECT server_seed,nonce FROM original_arcade_rounds WHERE server_seed_hash=?",
		)
		.get(commitmentHash);
	for (let i = 0; i < 512; i++) {
		const seed = "browser-flight-" + i;
		if (
			(await deriveArcadeOutcome("crash", secret, seed, nonce))
				.crashPoint > 4
		)
			return seed;
	}
	throw new Error("Could not select a long flight in the test fixture");
}

for (const width of [1440, 390]) {
	test(`Crash, Dice and Plinko stay in the public arcade at ${width}px`, async (t) => {
		const context = await browser.newContext({
			viewport: { width, height: 844 },
			serviceWorkers: "block",
			reducedMotion: "reduce",
		});
		t.after(() => context.close());
		const page = await context.newPage();
		page.setDefaultTimeout(12000);
		const popups = [],
			errors = [],
			unexpected = [];
		context.on("page", (p) => popups.push(p));
		page.on("pageerror", (error) => errors.push(error.message));
		await context.route(/^https?:/, (route) => {
			if (new URL(route.request().url()).origin === origin)
				return route.continue();
			unexpected.push(route.request().url());
			return route.abort();
		});
		await page.goto(origin);
		let balanceMinor = 100000;
		for (const [game, title, action] of [
			["crash", "Crash", "Start flight"],
			["dice", "Dice", "Roll dice"],
			["plinko", "Plinko", "Drop ball"],
		]) {
			await page
				.getByRole("link", { name: "Play " + title, exact: true })
				.first()
				.click();
			await page
				.getByRole("heading", { name: title, exact: true })
				.waitFor();
			assert.equal(new URL(page.url()).pathname, "/games/" + game);
			const code = page
				.locator(".round-receipt code")
				.filter({ hasText: /^[a-f0-9]{64}$/ });
			await code.waitFor();
			const hash = await code.textContent();
			if (game === "crash")
				await page
					.getByLabel("Client seed")
					.fill(await flightSeed(hash));
			if (game === "dice")
				await page
					.getByRole("button", { name: "Roll over", exact: true })
					.click();
			if (game === "plinko")
				await page
					.getByRole("button", { name: "High", exact: true })
					.click();
			let [round] = await Promise.all([
				observe(page, "start", game),
				page.getByRole("button", { name: action, exact: true }).click(),
			]);
			assert.equal(round.serverSeedHash, hash);
			if (game === "crash") {
				assert.equal(round.status, "active");
				assert.equal(round.serverSeed, undefined);
				await page.reload();
				[round] = await Promise.all([
					observe(page, "cashout", game),
					page
						.getByRole("button", { name: "Cash out", exact: true })
						.click(),
				]);
				assert.equal(round.result.cashoutKind, "manual");
			}
			if (game === "dice") assert.equal(round.settings.direction, "over");
			if (game === "plinko") {
				assert.equal(round.settings.risk, "high");
				assert.equal(round.result.path.length, 8);
			}
			assert.equal(await verifyArcadeRound(round), true);
			balanceMinor += round.payoutMinor - round.stakeMinor;
			await page
				.getByText("Round #" + round.nonce + " verification", {
					exact: true,
				})
				.click();
			await page
				.getByRole("button", { name: "Verify round", exact: true })
				.click();
			await page
				.getByText("Verified. The seed, outcome and payout match.", {
					exact: true,
				})
				.waitFor();
			const balanceLabel =
				"Play wallet, " +
				(balanceMinor / 100).toLocaleString("en-US") +
				" play coins";
			await page
				.getByRole("button", { name: balanceLabel, exact: true })
				.waitFor();
			assert.ok(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			);
			await page
				.getByRole("link", { name: "eat.bet lobby", exact: true })
				.click();
		}

		for (const path of [
			"/dev/studios",
			"/games/category/virtual-football",
			"/games/studio/virtual-football-sportradar",
			"/games/studio/virtual-football-goldenrace",
			"/games/category/keno-and-spin",
			"/games/studio/019c4c1e-38a6-7dcc-85b5-b00ed1ef4864",
		]) {
			const response = await page.goto(origin + path);
			assert.equal(response.status(), 404);
			assert.equal(
				await page
					.getByRole("region", { name: "Studio games" })
					.count(),
				0,
			);
			assert.equal(await page.locator("iframe").count(), 0);
		}
		assert.deepEqual(popups, []);
		assert.deepEqual(errors, []);
		assert.deepEqual(unexpected, []);
	});
}

for (const width of [390, 1280]) {
	test(`virtual football loads only the chosen demo at ${width}px`, async (t) => {
		const page = await browser.newPage({
			viewport: { width, height: 844 },
		});
		t.after(() => page.close());
		page.setDefaultTimeout(10000);
		const playradar = "https://demo.playradar.com/virtual";
		const goldenrace =
			"https://virtual-games.virtustec.com/demo/" +
			(width === 390 ? "mobileV5/" : "desktopV5/");
		const requests = [];
		await page.route(/^https?:/, (route) => {
			const request = route.request();
			const url = request.url();
			if ([origin, studioOrigin].includes(new URL(url).origin))
				return route.continue();
			requests.push([url, request.headers().referer]);
			return route.fulfill({
				contentType: "text/html",
				body: `<p>Preview ${requests.length}</p>`,
			});
		});
		await page.goto(origin);
		await page.getByRole("heading", { name: "Game library" }).waitFor();
		const link = page.getByRole("link", { name: "Studio", exact: true });
		assert.equal(await link.count(), 0);
		await page.goto(studioOrigin);
		await page
			.getByRole("region", { name: "Featured game" })
			.getByRole("link", { name: "Play Mines", exact: true })
			.waitFor();
		await link.click();
		const section = page.getByRole("region", { name: "Studio games" });
		await section.waitFor();
		assert.equal(
			await page.getByRole("heading").first().innerText(),
			"Studio games",
		);
		assert.equal(await section.locator("article").count(), 24);
		const search = section.getByRole("searchbox");
		await search.fill("playradar");
		assert.equal(await section.locator("article").count(), 1);
		await section.getByText("Sportradar", { exact: true }).waitFor();
		await search.fill("virtual football");
		const category = section.getByRole("combobox", {
			name: "Game category",
		});
		await category.selectOption("virtual-football");
		assert.equal(await section.locator("article").count(), 2);
		await section
			.getByRole("button", { name: "Playable", exact: true })
			.click();
		const save = section.getByRole("button", {
			name: /Virtual football by GoldenRace favourite/,
		});
		await save.click();
		assert.equal(await save.getAttribute("aria-pressed"), "true");
		const frame = page.locator("iframe");
		assert.equal(await frame.count(), 0);
		assert.deepEqual(requests, []);
		const preview = page.frameLocator("iframe");
		await section
			.getByRole("link", { name: "Play Virtual football by Sportradar" })
			.click();
		await preview.getByText("Preview 1").waitFor();
		assert.equal(
			await frame.getAttribute("sandbox"),
			"allow-scripts allow-same-origin",
		);
		const external = page.getByRole("link", { name: "Open in new tab" });
		assert.equal(await external.getAttribute("href"), playradar);
		assert.equal(await external.getAttribute("rel"), "noopener noreferrer");
		await page.getByRole("button", { name: "Reload game" }).click();
		await preview.getByText("Preview 2").waitFor();
		const back = page.getByRole("button", { name: "Back to games" });
		await back.click();
		assert.equal(await category.inputValue(), "virtual-football");
		assert.equal(await search.inputValue(), "virtual football");
		assert.equal(await save.getAttribute("aria-pressed"), "true");
		assert.equal(
			await page.locator(":focus").getAttribute("href"),
			"/games/studio/virtual-football-sportradar",
		);
		await section
			.getByRole("link", { name: "Play Virtual football by GoldenRace" })
			.click();
		await preview.getByText("Preview 3").waitFor();
		assert.equal(await external.getAttribute("href"), goldenrace);
		assert.equal(await frame.count(), 1);
		assert.ok(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		);
		await back.click();
		await section.waitFor();
		assert.equal(await category.inputValue(), "virtual-football");
		assert.equal(await frame.count(), 0);
		assert.deepEqual(requests, [
			[playradar, undefined],
			[playradar, undefined],
			[goldenrace, undefined],
		]);
		await page
			.getByRole("button", { name: "Play wallet, 1,000 play coins" })
			.waitFor();
		await page.goto(studioOrigin + "/games/category/virtual-football");
		assert.equal(await category.inputValue(), "virtual-football");
		assert.equal(await save.getAttribute("aria-pressed"), "true");
		assert.equal(await frame.count(), 0);
	});
}

test("studio demos require a separate opted-in development server", async (t) => {
	const context = await browser.newContext({
		viewport: { width: 390, height: 844 },
		serviceWorkers: "block",
	});
	t.after(() => context.close());
	const page = await context.newPage();
	page.setDefaultTimeout(10000);
	const errors = [],
		popups = [],
		unexpected = [];
	context.on("page", (p) => popups.push(p));
	page.on("pageerror", (e) => errors.push(e.message));
	const playerUrl = "https://demo.i-gaming.tools/iframe/plinko-b10/";
	await context.route(/^https?:/, (route) => {
		const url = route.request().url();
		if (new URL(url).origin === studioOrigin) return route.continue();
		if (url === playerUrl)
			return route.fulfill({
				contentType: "text/html",
				body: '<p>Studio test player</p><button onclick="this.textContent=\'Round complete\'">Play preview</button><a target="_blank" href="https://outside.invalid/">Open tab</a><a target="_top" href="https://outside.invalid/">Leave page</a>',
			});
		unexpected.push(url);
		return route.abort();
	});

	await page.goto(studioOrigin + "/games/category/keno-and-spin");
	const catalog = page.getByRole("region", { name: "Studio games" });
	const category = catalog.getByRole("combobox", {
		name: "Game category",
	});
	await category.waitFor();
	assert.equal(await category.inputValue(), "keno-and-spin");
	assert.equal(await catalog.locator("article").count(), 5);
	await category.selectOption("");
	await catalog.getByRole("button", { name: "Show more games" }).click();
	assert.equal(await catalog.locator("article").count(), 48);
	const search = catalog.getByRole("searchbox", {
		name: "Search studio games",
	});
	await catalog
		.getByRole("button", { name: "Catalog only", exact: true })
		.click();
	await search.fill("Aviator");
	const unavailable = catalog
		.locator("article")
		.filter({ hasText: "Aviator" })
		.first();
	await unavailable.waitFor();
	assert.equal(await unavailable.getByRole("link").count(), 0);
	assert.equal(
		await unavailable.getByRole("button", { name: /^Play / }).count(),
		0,
	);
	await unavailable.click();
	assert.equal(await page.locator("iframe").count(), 0);
	await search.fill("");
	await category.selectOption("plinko");
	await catalog
		.getByRole("button", { name: "Playable", exact: true })
		.click();
	const launch = catalog.getByRole("link", {
		name: "Play Plinko by BGaming",
		exact: true,
	});
	await launch.click();
	const player = page.frameLocator('iframe[title="Plinko demo"]');
	await player.getByRole("button", { name: "Play preview" }).click();
	await player.getByRole("button", { name: "Round complete" }).waitFor();
	await player.getByText("Open tab").click();
	await player.getByText("Leave page").click();
	assert.equal(
		new URL(page.url()).pathname,
		"/games/studio/019c4c1e-38a6-7dcc-85b5-b00ed1ef4864",
	);
	assert.ok(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	);
	await page
		.getByRole("button", { name: "Back to games", exact: true })
		.click();
	await catalog.waitFor();
	assert.equal(await page.locator("iframe").count(), 0);
	assert.deepEqual(popups, []);
	assert.deepEqual(errors, []);
	assert.deepEqual(unexpected, []);
});

test("an upgrading browser finishes its old round before the 1,000-coin grant and retains the proof", async (t) => {
	const db = new DatabaseSync(process.env.EATBET_DB);
	t.after(() => db.close());
	const owner = randomBytes(32).toString("base64url");
	const commitment = commitMines(db, owner);
	const activeRound = startMines(db, owner, {
		commitmentId: commitment.commitmentId,
		requestId: "old-start-for-upgrade",
		stakeMinor: 1000,
		mineCount: 2,
		clientSeed: "before-upgrade",
	});
	const mines = await boardFor(activeRound);
	const context = await browser.newContext({
		viewport: { width: 390, height: 844 },
	});
	t.after(() => context.close());
	await context.addCookies([
		{
			name: "eatbet_arcade",
			value: owner,
			url: origin,
			httpOnly: true,
			sameSite: "Strict",
		},
	]);
	// Seed the historical browser format once. A refresh must use its updated state.
	await context.addInitScript(
		({ commitment, activeRound }) => {
			const storageKey = "eatbet.originals.wallet.v1";
			if (!localStorage.getItem(storageKey))
				localStorage.setItem(
					storageKey,
					JSON.stringify({
						balanceMinor: 321000,
						commitment,
						activeRound,
						history: [],
						transactions: [],
						pending: null,
					}),
				);
		},
		{ commitment, activeRound },
	);
	const page = await context.newPage();
	page.setDefaultTimeout(10000);
	await page.goto(origin + "/games/dice");
	const resume = page.getByRole("link", { name: "Resume Mines" });
	await resume.waitFor();
	assert.equal(
		await page
			.getByRole("button", { name: "Roll dice", exact: true })
			.isDisabled(),
		true,
	);
	assert.equal(
		(await context.cookies()).some((c) => c.name === "eatbet_guest_v2"),
		false,
	);
	await page.getByRole("button", { name: /^Play wallet,/ }).click();
	await page
		.getByRole("dialog")
		.getByRole("button", { name: "Resume Mines" })
		.click();
	await page
		.getByRole("button", {
			name: "Tile " + (mines[0] + 1) + ", covered",
			exact: true,
		})
		.click();
	await page
		.getByRole("button", {
			name: "Play wallet, 1,000 play coins",
			exact: true,
		})
		.waitFor();
	await page.reload();
	await page.getByText("Previous wallet", { exact: true }).waitFor();
	await page
		.getByRole("button", {
			name:
				"View fairness proof for nonce " +
				activeRound.nonce +
				", previous wallet",
			exact: true,
		})
		.click();
	await page
		.getByRole("button", { name: "Verify round", exact: true })
		.click();
	await page
		.getByText(/Verified\. The seed, mine positions and payout match/)
		.waitFor();
	assert.equal(
		await page.getByRole("link", { name: "Resume Mines" }).count(),
		0,
	);
});
