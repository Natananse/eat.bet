// The public lobby requires a nonempty search or a category/provider filter.
// Reconcile its searchable inventory with the visible navigation categories.
import assert from "node:assert/strict";

export async function discoverPublicGames(endpoint, categoryGames) {
	const found = new Map();
	const filters = new Map();
	const queue = [];
	function addFilter(filter) {
		const key = JSON.stringify(filter);
		if (filters.has(key)) return;
		filters.set(key, { total: undefined, seen: new Set() });
		queue.push({ filter, key, page: 1 });
	}
	function addNames(title) {
		for (const character of title || "") {
			if (character.codePointAt(0) > 127 && /[\p{L}\p{N}]/u.test(character)) addFilter({ searchQuery: character });
		}
	}

	for (const query of "abcdefghijklmnopqrstuvwxyz0123456789") addFilter({ searchQuery: query });
	for (const game of categoryGames) addNames(game.title);
	while (queue.length) {
		const requests = queue.splice(0, 12);
		const selections = requests.map(({ filter, page }) => ({ ...filter, page, pageSize: 40 }));
		const response = await fetch(endpoint, {
			method: "POST", headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ selections }), signal: AbortSignal.timeout(60000),
		});
		assert.equal(response.status, 200, "Public catalogue query failed");
		const data = await response.json();
		assert.equal(data.success, true);
		assert.equal(data.data.length, requests.length);
		for (const [index, group] of data.data.entries()) {
			const { filter, key, page } = requests[index];
			const state = filters.get(key);
			const { pagination, items, selection } = group;
			assert.deepEqual(selection, selections[index], "Public selection changed");
			assert.equal(pagination.page, page);
			assert.equal(pagination.pageSize, 40);
			assert.equal(pagination.totalPages, Math.ceil(pagination.total / 40));
			if (page === 1) {
				state.total = pagination.total;
				for (let next = 2; next <= pagination.totalPages; next++) queue.push({ filter, key, page: next });
			}
			assert.equal(state.total, pagination.total, "Public search inventory changed during import");
			assert.equal(items.length, Math.max(0, Math.min(40, state.total - (page - 1) * 40)));
			for (const item of items) {
				assert.ok(item.id && item.displayName);
				state.seen.add(item.id);
				found.set(item.id, item);
				addNames(item.displayName);
			}
		}
	}
	for (const [key, state] of filters) assert.equal(state.total, state.seen.size, "Duplicate or missing source ID for " + key);
	return { found, filterCounts: [...filters].map(([key, { total }]) => ({ ...JSON.parse(key), total })) };
}

async function searchTermsForTitles(endpoint, items) {
	const terms = new Map();
	for (let start = 0; start < items.length; start += 12) {
		const group = items.slice(start, start + 12);
		// Public search occasionally indexes a word variant of the visible name.
		// Select a term whose first result page actually contains the source ID.
		const words = group.map(item => item.displayName.trim().split(/\s+/u));
		for (const candidates of [
			group.map(item => item.displayName),
			words.map(parts => parts[0]),
			words.map(parts => parts.at(-1)),
			group.map(item => item.slug),
		]) {
			const pending = group.map((item, index) => ({ item, term: candidates[index] }))
				.filter(({ item, term }) => !terms.has(item.id) && term);
			if (!pending.length) continue;
			const selections = pending.map(({ term }) => ({ searchQuery: term, page: 1, pageSize: 40 }));
			const response = await fetch(endpoint, {
				method: "POST", headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ selections }), signal: AbortSignal.timeout(60000),
			});
			assert.equal(response.status, 200);
			const data = await response.json();
			assert.equal(data.success, true);
			assert.equal(data.data.length, pending.length);
			for (const [index, result] of data.data.entries()) {
				const { item, term } = pending[index];
				assert.equal(result.selection.searchQuery, term);
				if (result.items.some(row => row.id === item.id)) terms.set(item.id, term);
			}
		}
	}
	assert.equal(terms.size, items.length, "A public listing no longer appears in exact or partial-title search");
	return terms;
}

export async function captureAdditionalCards(context, endpoint, home, items) {
	if (!items.length) return [];
	const results = [];
	const searchTerms = await searchTermsForTitles(endpoint, items);
	const tab = await context.newPage();
	try {
		await tab.goto(home, { waitUntil: "commit" });
		const input = tab.getByPlaceholder("Find a Game", { exact: true }).first();
		await tab.locator('a[href^="/games/"]:not([href*="/category/"])').first().waitFor();
		for (const item of items) {
			const title = item.displayName;
			// Replace the lobby's controlled input exactly. Some versions append
			// keystrokes to the old query when the search field regains focus.
			await input.evaluate((field, term) => {
				const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
				setter.call(field, term);
				field.dispatchEvent(new Event("input", { bubbles: true }));
			}, searchTerms.get(item.id));
			const handle = await tab.waitForFunction(({ id, title }) =>
				[...document.querySelectorAll("a[href]")].find(a =>
					a.offsetWidth && decodeURIComponent(new URL(a.href).pathname.split("/").at(-1)) === id &&
					a.textContent.includes(title)), { id: item.id, title });
			const card = await handle.evaluate(a => {
				const image = a.querySelector("img");
				const source = image?.currentSrc || image?.src;
				let artwork = source ? new URL(source, location.href) : null;
				if (artwork?.pathname === "/_next/image" && artwork.searchParams.get("url")) {
					artwork = new URL(artwork.searchParams.get("url"), location.href);
				}
				return { href: a.href, artwork: artwork?.href ?? null };
			});
			assert.equal(new URL(card.href).origin, new URL(home).origin);
			assert.ok(!card.artwork || new URL(card.artwork).protocol === "https:");
			results.push({ id: item.id, title, provider: item.providerName || item.provider,
				artwork: card.artwork, detailsUrl: card.href, kenoId: null, isNew: item.isNew === true,
				tags: [...new Set(item.categories ?? [])].sort() });
			console.log("Global search:", title);
		}
	} finally {
		await tab.close();
	}
	return results;
}

export async function completeGlobalInventory(context, endpoint, snapshot) {
	const ids = new Set(snapshot.games.map(g => g.id));
	const { found, filterCounts } = await discoverPublicGames(endpoint, snapshot.games);
	const additional = [...found.values()].filter(item => !ids.has(item.id));
	console.log(`Found ${additional.length} listings outside the navigation categories.`);
	const games = await captureAdditionalCards(context, endpoint, new URL("/", snapshot.source).href, additional);
	return { ...snapshot, games: [...snapshot.games, ...games], coverage: {
		categoryMemberships: snapshot.categories.reduce((sum, c) => sum + c.gameIds.length, 0),
		categoryUniqueIds: ids.size, searchUniqueIds: found.size, additionalListings: games.length, filterCounts,
	} };
}
