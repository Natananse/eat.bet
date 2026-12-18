import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { kenoRules } from "./ledger.mjs";
import { getDemoPlayers, hasFreeDemo } from "../src/provider-offers.js";
import { footballDemos, isGamePlayer } from "../shared/game-frames.mjs";

async function json(path) {
	return JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
}
const catalog = await json("../catalog/catalog.json");
const catalogIds = new Set(catalog.games.map((game) => game.id));

test("catalog keeps distinct source IDs and full source category coverage", () => {
	assert.equal(catalogIds.size, catalog.games.length);
	const memberships = catalog.categories.flatMap(
		(category) => category.gameIds,
	);
	assert.equal(new Set(memberships).size, catalog.coverage.categoryUniqueIds);
	assert.equal(memberships.length, catalog.coverage.categoryMemberships);
	assert.equal(
		catalog.games.length,
		new Set(memberships).size + catalog.coverage.additionalListings,
	);
	for (const category of catalog.categories) {
		assert.equal(new Set(category.gameIds).size, category.gameIds.length);
		for (const id of category.gameIds) assert.ok(catalogIds.has(id));
	}
	const aliases = catalog.games.map((game) => game.kenoId).filter(Boolean);
	assert.deepEqual(aliases.toSorted(), [...kenoRules.gameIds].sort());
	for (const game of catalog.games) {
		const url = new URL(game.detailsUrl);
		assert.equal(url.origin, "https://www.playcassa.com");
		assert.equal(url.pathname.split("/").at(-1), game.id);
	}
});

test("source sign-in notes refer to individual catalog listings", async () => {
	const { checkedOn, requiresSignIn } = await json(
		"../catalog/source-access.json",
	);
	assert.match(checkedOn, /^\d{4}-\d{2}-\d{2}$/);
	assert.equal(new Set(requiresSignIn).size, requiresSignIn.length);
	for (const id of requiresSignIn) assert.ok(catalogIds.has(id), id);
});

test("only local games and supported game frames are playable in the lobby", async () => {
	const official = await json("../src/provider-links.json");
	const extra = await json("../src/provider-extra.json");
	for (const game of catalog.games) {
		const { primary, alternate } = getDemoPlayers(game);
		assert.equal(
			hasFreeDemo(game),
			Boolean(game.kenoId || primary),
			game.title,
		);
		for (const player of [primary, alternate].filter(Boolean)) {
			assert.ok(isGamePlayer(player), game.title);
			assert.notEqual(player.url, game.detailsUrl);
		}
	}
	const sourceOnly = catalog.games.find(
		(game) =>
			(official[game.id] || extra[game.id]) &&
			!game.kenoId &&
			!getDemoPlayers(game).primary,
	);
	assert.ok(sourceOnly);
	assert.equal(hasFreeDemo(sourceOnly), false);
	assert.equal(
		isGamePlayer({ url: "https://slotranker.com/casinos" }),
		false,
	);
	assert.equal(isGamePlayer({ url: "https://example.com/game/demo" }), false);
	const unverified = getDemoPlayers({
		id: "ce_5b59b89f-8f88-455f-b155-35bbca3bf414",
	});
	assert.ok(
		![unverified.primary, unverified.alternate].some(
			(p) => p?.service === "Exactplay Spin",
		),
	);
});

test("virtual football resolves to preview players outside the Cassa snapshot", () => {
	for (const [id, studio, url] of [
		["virtual-football-sportradar", "Sportradar", footballDemos.playradar],
		["virtual-football-goldenrace", "GoldenRace", footballDemos.goldenrace],
	]) {
		assert.equal(catalogIds.has(id), false, id);
		const { primary } = getDemoPlayers({ id });
		assert.ok(primary, id);
		assert.equal(primary.studio, studio);
		assert.equal(primary.url, url);
		assert.equal(primary.previewOnly, true);
		if (studio === "GoldenRace") {
			assert.equal(primary.mobileUrl, footballDemos.goldenraceMobile);
		}
	}
});

test("football frames accept only the exact public demo URLs", () => {
	assert.deepEqual(footballDemos, {
		playradar: "https://demo.playradar.com/virtual",
		goldenrace: "https://virtual-games.virtustec.com/demo/desktopV5/",
		goldenraceMobile: "https://virtual-games.virtustec.com/demo/mobileV5/",
	});
	for (const url of Object.values(footballDemos)) {
		assert.ok(isGamePlayer({ url }), url);
		for (const modified of [
			url + "extra",
			url + "?gameMode=REAL",
			url + "#extra",
			url.replace("https:", "http:"),
			url.replace("://", "://user:pass@"),
			url.replace("://", "://other."),
		]) {
			assert.equal(isGamePlayer({ url: modified }), false, modified);
		}
	}
});

test("every archived source cover has a WebP header", async () => {
	for (const game of catalog.games) {
		if (!game.artwork) continue;
		const digest = createHash("sha256").update(game.artwork).digest("hex");
		const bytes = await readFile(
			new URL(
				"../public/catalog-art/" + digest + ".webp",
				import.meta.url,
			),
		);
		assert.equal(bytes.toString("ascii", 0, 4), "RIFF", game.id);
		assert.equal(bytes.toString("ascii", 8, 12), "WEBP", game.id);
	}
});

test("published demo maps only expose catalog IDs, HTTPS URLs and the matching launcher studio", async () => {
	const normalize = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
	for (const name of [
		"provider-embeds",
		"provider-igaming-embeds",
		"provider-slotranker",
		"provider-fazi-embeds",
		"provider-studio-embeds",
		"provider-links",
		"provider-extra",
	]) {
		const offers = await json("../src/" + name + ".json");
		for (const [id, offer] of Object.entries(offers)) {
			assert.ok(catalogIds.has(id), id);
			const url = new URL(offer.url);
			if (
				["provider-studio-embeds", "provider-fazi-embeds"].includes(
					name,
				)
			)
				assert.ok(isGamePlayer(offer), `${name}: ${id}`);
			assert.equal(url.protocol, "https:");
			assert.equal(url.username + url.password, "");
			if (name === "provider-embeds") {
				assert.equal(url.origin, "https://gameserver.exactplay.com");
				assert.equal(
					normalize(url.pathname.split("/")[2]),
					normalize(offer.studio),
					id,
				);
			} else if (name === "provider-igaming-embeds") {
				assert.equal(url.origin, "https://demo.i-gaming.tools");
			} else if (
				name === "provider-slotranker" ||
				name === "provider-fazi-embeds"
			) {
				assert.equal(url.origin, "https://slotranker.com");
				assert.match(
					url.pathname,
					/^\/embed\/demo\/[a-z0-9-]+\/[a-z0-9-]+$/,
				);
			}
		}
	}
});
