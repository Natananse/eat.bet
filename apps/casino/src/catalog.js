import snapshot from "../catalog/catalog.json";
import sourceAccess from "../catalog/source-access.json";
import { hasFreeDemo } from "./provider-offers.js";

const sourceSignIn = new Set(sourceAccess.requiresSignIn);
const entries = snapshot.games.map((entry) => ({
	id: entry.id,
	name: entry.title,
	provider: entry.provider,
	image: __EATBET_CATALOG_ART__[entry.id] ?? null,
	sourceUrl: entry.detailsUrl,
	sourceRequiresAccount: sourceSignIn.has(entry.id),
	kenoId: entry.kenoId,
	fresh: entry.isNew === true,
}));
const byId = new Map(entries.map((game) => [game.id, game]));
const byKenoId = new Map(
	entries.filter((game) => game.kenoId).map((game) => [game.kenoId, game]),
);

export function resolveGame(id) {
	return byId.get(id) || byKenoId.get(id);
}

const sourceLobby = snapshot.categories.find(
	(category) => category.slug === "lobby",
);
const lobbyOrder = new Set([...(sourceLobby?.gameIds || []), ...byId.keys()]);
const lobby = { slug: "lobby", title: "Lobby", gameIds: [...lobbyOrder] };
export const categories = [
	lobby,
	{
		slug: "free-demos",
		title: "Free demos",
		gameIds: lobby.gameIds.filter((id) => hasFreeDemo(byId.get(id))),
	},
	...snapshot.categories.filter(
		(category) =>
			!["lobby", "favourites", "recently-played", "recent"].includes(
				category.slug,
			),
	),
	{ slug: "favourites", title: "Favourites" },
	{ slug: "recently-played", title: "Recently played" },
];
export const categoryBySlug = new Map(
	categories.map((category) => [category.slug, category]),
);
export const categoryPath = (slug) =>
	slug === "lobby" ? "/" : "/games/category/" + slug;
export function categoryFromUrl() {
	const slug = location.pathname.replace(/\/$/, "").split("/").at(-1);
	return categoryBySlug.has(slug) ? slug : "lobby";
}

export function listGames(slug, query, favourites, history) {
	let ids;
	if (slug === "favourites") ids = favourites;
	else if (slug === "recently-played")
		ids = [
			...new Set(history.map((entry) => entry.gameId).filter(Boolean)),
		];
	else ids = categoryBySlug.get(slug).gameIds;
	const needle = query.trim().toLocaleLowerCase();
	return ids
		.map(resolveGame)
		.filter(
			(game) =>
				game &&
				(!needle ||
					game.name.toLocaleLowerCase().includes(needle) ||
					game.provider?.toLocaleLowerCase().includes(needle)),
		);
}
