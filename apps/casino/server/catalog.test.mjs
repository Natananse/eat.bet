import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { kenoRules } from "./ledger.mjs";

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

test("every cover packaged for the catalog has a WebP header", async () => {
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
		"provider-links",
		"provider-extra",
	]) {
		const offers = await json("../src/" + name + ".json");
		for (const [id, offer] of Object.entries(offers)) {
			assert.ok(catalogIds.has(id), id);
			const url = new URL(offer.url);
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
			} else if (name === "provider-slotranker") {
				assert.equal(url.origin, "https://slotranker.com");
				assert.match(
					url.pathname,
					/^\/embed\/demo\/[a-z0-9-]+\/[a-z0-9-]+$/,
				);
			}
		}
	}
});
