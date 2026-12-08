// Read the anonymous public game cards and their matching catalogue responses.
// Output is replaced atomically only after every advertised category validates.
import assert from "node:assert/strict";
import { writeFile, rename } from "node:fs/promises";
import { chromium } from "playwright-core";
import { completeGlobalInventory } from "./global-search.mjs";

const reference = "https://www.playcassa.com/games/category/keno-and-spin";
const demos = {
	"ce_7095575e-83a0-4408-a475-e059984d4bf2": "classic-keno",
	"01a00056-568e-77a9-bf3e-763f1279d068": "fast-keno",
	"ce_853154f1-f75e-4e47-af44-d6927d98bd75": "super-keno",
	"ce_abc2df71-9ffb-46f3-b02f-7f962cf66faa": "insta-keno",
	"019eca60-1429-760d-8d0a-46cbfb69d98f": "power-keno",
};
let queryEndpoint;
const pageTimeout = 90000;
const gameCards = '[aria-label$=" games"] a[href]';
const browser = await chromium.launch({
	args: ["--blink-settings=imagesEnabled=false"],
	...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" }),
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
context.setDefaultTimeout(pageTimeout);

function isCategoryResponse(response) {
	const request = response.request();
	if (request.method() !== "POST" || !response.url().endsWith("/games/query")) return false;
	const { selections } = request.postDataJSON() ?? {};
	return selections?.length === 1 && selections[0].pageSize === 40;
}

async function readCategory(category) {
	const tab = await context.newPage();
	try {
		let navigate = () => tab.goto(category.url, { waitUntil: "commit" });
		const games = [];
		let total;
		for (let pageNumber = 1; ; pageNumber++) {
			const [response] = await Promise.all([tab.waitForResponse(isCategoryResponse), navigate()]);
			queryEndpoint ??= response.url();
			assert.equal(response.url(), queryEndpoint);
			assert.equal(response.status(), 200, `HTTP error on ${category.slug}`);
			const json = await response.json();
			assert.equal(json.success, true);
			assert.equal(json.data.length, 1);
			const [{ items, pagination, selection }] = json.data;
			assert.equal(selection.page, pageNumber);
			assert.equal(pagination.page, pageNumber);
			assert.equal(pagination.pageSize, 40);
			total ??= pagination.total;
			assert.equal(pagination.total, total, `Catalogue changed while importing ${category.slug}`);
			assert.equal(pagination.totalPages, Math.ceil(total / pagination.pageSize));
			assert.equal(items.length, Math.min(40, total - games.length));

			// Actual rendered links must match the IDs, names and order returned
			// by this same page. No game URLs are synthesized from IDs.
			await tab.waitForFunction(({ selector, wanted }) => {
				const cards = [...document.querySelectorAll(selector)];
				return cards.length === wanted.length && cards.every((card, index) =>
					card.querySelector("h2")?.textContent === wanted[index].title &&
					decodeURIComponent(new URL(card.href).pathname.split("/").at(-1)) === wanted[index].id);
			}, { selector: gameCards, wanted: items.map(item => ({ title: item.displayName, id: item.id })) });
			console.log(`  ${category.slug} page ${pageNumber}: ${tab.url()}`);
			const cards = await tab.locator(gameCards).evaluateAll(elements => elements.map(card => {
				const image = card.querySelector("img");
				const source = image?.currentSrc || image?.src;
				let artwork = source ? new URL(source, location.href) : null;
				if (artwork?.pathname === "/_next/image" && artwork.searchParams.get("url")) {
					artwork = new URL(artwork.searchParams.get("url"), location.href);
				}
				return { href: card.href, provider: card.querySelector("p")?.textContent.trim(), artwork: artwork?.href ?? null };
			}));
			items.forEach((item, index) => {
				assert.equal(typeof item.id, "string");
				assert.ok(item.displayName);
				const provider = cards[index].provider || item.providerName || item.provider;
				assert.ok(provider);
				const details = new URL(cards[index].href);
				assert.equal(details.origin, new URL(reference).origin);
				const artwork = cards[index].artwork;
				if (artwork) {
					const image = new URL(artwork);
					assert.equal(image.protocol, "https:");
					assert.ok(!image.username && !image.password && !image.searchParams.has("token"));
				}
				games.push({
					id: item.id, title: item.displayName, provider, artwork,
					detailsUrl: details.href, kenoId: demos[item.id] ?? null,
					isNew: item.isNew === true, tags: [...new Set(item.categories ?? [])].sort(),
				});
			});
			if (pageNumber >= pagination.totalPages) break;
			const next = tab.getByRole("button", { name: "Next", exact: true });
			navigate = async () => {
				const close = tab.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).first();
				if (await close.isVisible()) await close.click();
				await next.click();
			};
		}
		const gameIds = games.map(game => game.id);
		assert.equal(new Set(gameIds).size, total, `Duplicate/missing IDs in ${category.slug}`);
		console.log(`${category.title}: ${total} / ${total} across ${Math.max(1, Math.ceil(total / 40))} page(s)`);
		return { games, category: { slug: category.slug, title: category.title, gameIds } };
	} finally {
		await tab.close();
	}
}

try {
	const navigation = await context.newPage();
	await navigation.goto(reference, { waitUntil: "commit" });
	const categoryLinks = navigation.locator('nav[aria-label="Game categories"] a[href*="/games/category/"]');
	await categoryLinks.first().waitFor();
	const categories = await categoryLinks.evaluateAll(links => links.map(a => ({
		slug: a.pathname.split("/").at(-1), title: a.textContent.trim(), url: a.href,
	})));
	assert.ok(categories.length > 0);
	assert.equal(categories.length, new Set(categories.map(c => c.slug)).size);
	await navigation.close();

	// Keep only two public page visits active at a time and retain nav order.
	const sections = [];
	for (let index = 0; index < categories.length; index += 2) {
		sections.push(...await Promise.all(categories.slice(index, index + 2).map(readCategory)));
	}
	const known = new Map();
	for (const section of sections) {
		for (const game of section.games) {
			const prior = known.get(game.id);
			if (prior) {
				assert.equal(prior.title, game.title);
				assert.equal(prior.provider, game.provider);
				assert.equal(prior.detailsUrl, game.detailsUrl);
				prior.tags = [...new Set([...prior.tags, ...game.tags])].sort();
			} else known.set(game.id, game);
		}
	}
	const snapshot = await completeGlobalInventory(context, queryEndpoint, {
		source: reference, capturedAt: new Date().toISOString(),
		categories: sections.map(section => section.category), games: [...known.values()],
	});
	const temporary = new URL(`./catalog.${process.pid}.tmp`, import.meta.url);
	await writeFile(temporary, JSON.stringify(snapshot) + "\n");
	await rename(temporary, new URL("./catalog.json", import.meta.url));
	console.log(`${snapshot.games.length} distinct source IDs across ${snapshot.categories.length} public categories and the lobby search.`);
} finally {
	await browser.close();
}
