// Match a Cassa listing to an active game in Exactplay's public, no-key demo API.
// Studio identity must be grounded in the source provider a named provider category, or an explicit artwork credit.
import assert from "node:assert/strict";
import { readFile, rename, writeFile } from "node:fs/promises";

const origin = "https://gameserver.exactplay.com";
const norm = (value) =>
	String(value)
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, "");
const catalog = JSON.parse(
	await readFile(new URL("./catalog.json", import.meta.url), "utf8"),
);
async function json(url) {
	for (let attempt = 0; ; attempt++) {
		try {
			const response = await fetch(url, {
				signal: AbortSignal.timeout(240000),
			});
			if (!response.ok)
				throw new Error(
					`Exactplay returned ${response.status} for ${url.pathname}`,
				);
			return await response.json();
		} catch (error) {
			if (attempt === 2)
				throw new Error(`Could not retrieve ${url}`, { cause: error });
			await new Promise((resolve) =>
				setTimeout(resolve, 1000 * (attempt + 1)),
			);
		}
	}
}
const studios = await json(new URL("/api/v1/providers", origin));
const byName = new Map();
for (const s of studios.filter((s) => !s.isDisabled)) {
	byName.set(norm(s.providerName), s.providerSlug);
	byName.set(norm(s.providerSlug), s.providerSlug);
}
const coverCredits = JSON.parse(
	await readFile(new URL("./studio-credits.json", import.meta.url), "utf8"),
);
const categoryStudios = new Map();
for (const category of catalog.categories) {
	const slug = byName.get(norm(category.title));
	if (slug)
		for (const id of category.gameIds) {
			const set = categoryStudios.get(id) || new Set();
			categoryStudios.set(id, set.add(slug));
		}
}
const byStudio = new Map();
for (const g of catalog.games) {
	const credit = coverCredits[g.id];
	const creditedStudio = credit && credit.title === g.title && credit.studio;
	const direct =
		byName.get(norm(g.provider)) ||
		(creditedStudio && byName.get(norm(creditedStudio)));
	const groups = direct ? [direct] : categoryStudios.get(g.id) || [];
	for (const group of groups) {
		if (!byStudio.has(group)) byStudio.set(group, []);
		byStudio.get(group).push(g);
	}
}

const embeds = {};
async function matchStudio([slug, games]) {
	const candidates = new Map();
	let totalPages = 1;
	for (let page = 1; page <= totalPages; page++) {
		const url = new URL("/api/v1/games", origin);
		url.search = new URLSearchParams({
			provider: slug,
			pageSize: "100",
			page: String(page),
		});
		const { data, meta } = await json(url);
		assert.ok(
			Array.isArray(data) &&
				meta.page === page &&
				Number.isInteger(meta.totalPages),
		);
		totalPages = meta.totalPages;
		for (const item of data) {
			const studio = item.providers.find(
				(s) => s.providerSlug === slug && !s.isDisabled,
			);
			if (item.isDisabled || !studio) continue;
			const launch = new URL(item.gameLauncher);
			if (
				launch.origin !== origin ||
				launch.username ||
				launch.password ||
				!/^\/game\/[a-z0-9-]+\/[a-z0-9_-]+\/?$/i.test(launch.pathname)
			)
				continue;
			if (launch.pathname.split("/")[2] !== slug) continue;
			const key = norm(item.gameName);
			const list = candidates.get(key) || [];
			if (!list.some((link) => link.url === launch.href))
				list.push({
					url: launch.href,
					studio: studio.providerName,
					service: "Exactplay Spin",
				});
			candidates.set(key, list);
		}
	}
	for (const game of games) {
		const matches = candidates.get(norm(game.title));
		if (matches?.length === 1) embeds[game.id] = matches[0];
	}
	console.log(
		slug,
		games.filter((g) => embeds[g.id]).length,
		"matched out of",
		games.length,
	);
}
const queue = byStudio[Symbol.iterator]();
async function consume() {
	for (const studio of queue) await matchStudio(studio);
}
await Promise.all([consume(), consume(), consume()]);
const target = new URL("../src/provider-embeds.json", import.meta.url);
const temp = new URL("./demo-matches." + process.pid + ".tmp", import.meta.url);
await writeFile(
	temp,
	JSON.stringify(Object.fromEntries(Object.entries(embeds).sort()), null, 2) +
		"\n",
);
await rename(temp, target);
console.log(
	Object.keys(embeds).length,
	"game IDs matched to a published demo launcher.",
);
