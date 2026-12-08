// Cache thumbnails as delivered by the public catalog pages. Match each image
// to both its source game link and artwork URL before saving it locally.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const snapshot = JSON.parse(
	await readFile(new URL("./catalog.json", import.meta.url), "utf8"),
);
const directory = new URL("../public/catalog-art/", import.meta.url);
await mkdir(directory, { recursive: true });
const files = new Set(await readdir(directory));
const games = new Map(snapshot.games.map((game) => [game.id, game]));
const urls = new Set(
	snapshot.games.map((game) => game.artwork).filter(Boolean),
);
const filename = (url) =>
	createHash("sha256").update(url).digest("hex") + ".webp";
const needsCover = (game) =>
	game?.artwork && !files.has(filename(game.artwork));
if (![...games.values()].some(needsCover)) {
	console.log("All " + urls.size + " distinct covers are already cached.");
	process.exit(0);
}
const received = new Map();
const denied = new Set();

function originalUrl(src) {
	const parsed = new URL(src);
	if (parsed.pathname === "/_next/image" && parsed.searchParams.has("url")) {
		return new URL(parsed.searchParams.get("url"), parsed.origin).href;
	}
	return parsed.href;
}

const browser = await chromium.launch(
	process.env.CHROME_BIN
		? { executablePath: process.env.CHROME_BIN }
		: { channel: "chrome" },
);
try {
	const context = await browser.newContext({
		viewport: { width: 1440, height: 900 },
	});
	context.setDefaultNavigationTimeout(90000);
	const tab = await context.newPage();
	// Avoid loading unrelated banners and already-cached artwork while browsing.
	await tab.route("**/*", (route) => {
		const request = route.request();
		if (request.resourceType() === "image") {
			const url = originalUrl(request.url());
			if (!urls.has(url) || files.has(filename(url)))
				return route.abort();
		}
		if (request.resourceType() === "media") return route.abort();
		return route.continue();
	});
	const decoder = await context.newPage();
	// Keep the original response body for eligible source images only.
	context.on("response", (response) => {
		let request = response.request();
		if (request.resourceType() !== "image") return;
		while (request) {
			const url = originalUrl(request.url());
			if (urls.has(url) && !files.has(filename(url))) {
				if ([401, 403].includes(response.status())) denied.add(url);
				if (response.ok())
					received.set(
						url,
						response.body().catch(() => null),
					);
			}
			request = request.redirectedFrom();
		}
	});

	async function saveCardImages(page, targetId) {
		const cards = await page
			.locator(
				targetId
					? 'a[href="/games/' + targetId + '"] img'
					: 'a[href*="/games/"] img',
			)
			.evaluateAll(async (images) => {
				await Promise.race([
					Promise.allSettled(
						images.map((image) => {
							image.loading = "eager";
							return image.decode();
						}),
					),
					new Promise((resolve) => setTimeout(resolve, 18000)),
				]);
				return images
					.filter((image) => image.complete && image.naturalWidth > 0)
					.map((image) => ({
						href: image.closest("a").href,
						src: image.currentSrc || image.src,
					}));
			});
		for (const card of cards) {
			const game = games.get(
				decodeURIComponent(
					new URL(card.href).pathname.split("/").at(-1),
				),
			);
			if (
				(targetId && game?.id !== targetId) ||
				!needsCover(game) ||
				originalUrl(card.src) !== game.artwork
			)
				continue;
			const input = await received.get(game.artwork);
			if (!input || input.length > 12 * 1024 * 1024) continue;
			const base64 = await decoder
				.evaluate(async (encoded) => {
					const binary = Uint8Array.from(atob(encoded), (c) =>
						c.charCodeAt(0),
					);
					const image = await createImageBitmap(new Blob([binary]));
					try {
						const scale = Math.min(
							1,
							384 / Math.max(image.width, image.height),
						);
						const canvas = document.createElement("canvas");
						canvas.width = Math.max(
							1,
							Math.round(image.width * scale),
						);
						canvas.height = Math.max(
							1,
							Math.round(image.height * scale),
						);
						const ctx = canvas.getContext("2d");
						ctx.imageSmoothingQuality = "high";
						ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
						return canvas
							.toDataURL("image/webp", 0.83)
							.split(",")[1];
					} finally {
						image.close();
					}
				}, input.toString("base64"))
				.catch(() => null);
			if (!base64) continue;
			const name = filename(game.artwork),
				temp = new URL(name + "." + process.pid + ".tmp", directory);
			await writeFile(temp, Buffer.from(base64, "base64"));
			await rename(temp, new URL(name, directory));
			files.add(name);
			received.delete(game.artwork);
		}
	}

	const closePromo = async (page) => {
		const close = page
			.getByRole("dialog")
			.getByRole("button", { name: "Close", exact: true })
			.first();
		if (await close.isVisible()) await page.keyboard.press("Escape");
	};
	const source = new URL(snapshot.source);
	const sourceCategories = await (async () => {
		if (
			!snapshot.categories.some((category) =>
				category.gameIds.some((id) => needsCover(games.get(id))),
			)
		)
			return {};
		await tab.goto(source.href, { waitUntil: "commit" });
		const anchors = tab.locator(
			'nav[aria-label="Game categories"] a[href*="/games/category/"]',
		);
		await anchors.first().waitFor({ timeout: 60000 });
		return anchors.evaluateAll((links) =>
			Object.fromEntries(
				links.map((link) => [
					new URL(link.href).pathname.split("/").at(-1),
					link.href,
				]),
			),
		);
	})();
	const sections = [...snapshot.categories].sort(
		(a, b) => b.gameIds.length - a.gameIds.length,
	);
	for (const category of sections) {
		if (
			!category.gameIds.some((id) => needsCover(games.get(id))) ||
			!sourceCategories[category.slug]
		)
			continue;
		await tab.goto(sourceCategories[category.slug], {
			waitUntil: "commit",
		});
		for (let offset = 0; offset < category.gameIds.length; offset += 40) {
			const wanted = category.gameIds[offset];
			await tab
				.locator('a[href="/games/' + wanted + '"] img')
				.first()
				.waitFor({ timeout: 45000 });
			await saveCardImages(tab);
			if (offset + 40 < category.gameIds.length) {
				await closePromo(tab);
				await tab
					.getByRole("button", { name: "Next", exact: true })
					.click();
			}
		}
		console.log(
			category.title +
				": " +
				[...urls].filter((url) => files.has(filename(url))).length +
				" available",
		);
	}
	// Home search also lists titles outside the category rails.
	const extra = [...games.values()].filter(
		(game) => needsCover(game) && !denied.has(game.artwork),
	);
	if (extra.length) {
		await tab.goto(source.origin, { waitUntil: "commit" });
		await tab
			.locator('a[href^="/games/"]:not([href*="/category/"])')
			.first()
			.waitFor({ timeout: 60000 });
		const input = tab
			.getByPlaceholder("Find a Game", { exact: true })
			.first();
		for (const game of extra) {
			await closePromo(tab);
			const match = tab
				.locator('a[href="/games/' + game.id + '"]')
				.filter({ hasText: game.title })
				.first();
			// The source can return a title for a shorter search but omit it
			// from an exact-title search. Always verify the result's game ID.
			const words = game.title
				.split(/[^\p{L}\p{N}]+/u)
				.filter((word) => word.length >= 3);
			for (const term of new Set([game.title, ...words.slice(0, 2)])) {
				await input.evaluate((field, value) => {
					const setter = Object.getOwnPropertyDescriptor(
						HTMLInputElement.prototype,
						"value",
					).set;
					setter.call(field, value);
					field.dispatchEvent(new Event("input", { bubbles: true }));
				}, term);
				const found = await match.waitFor({ timeout: 9000 }).then(
					() => true,
					() => false,
				);
				if (!found) continue;
				await saveCardImages(tab, game.id);
				if (!needsCover(game)) console.log("Saved " + game.title);
				break;
			}
		}
	}
} finally {
	await browser.close();
}
const missing = [...games.values()].filter(needsCover);
console.log(
	"Ready: " +
		[...urls].filter((url) => files.has(filename(url))).length +
		" of " +
		urls.size +
		" distinct artwork URLs. Missing game covers: " +
		missing.length,
);
for (const game of missing)
	console.log(
		game.id +
			" " +
			game.title +
			(denied.has(game.artwork)
				? " (source denied image)"
				: " (image unavailable)"),
	);
if (missing.length) process.exitCode = 1;
