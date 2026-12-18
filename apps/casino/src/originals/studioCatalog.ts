import snapshot from "../../catalog/catalog.json";
import { getDemoPlayers } from "../provider-offers.js";

export interface StudioGame {
	id: string;
	title: string;
	provider: string;
	thumbnail: string;
	footballCover?: "top" | "bottom";
	route: string;
	status: "available" | "catalog_only";
	categoryIds: string[];
}

// Preserve the source's ordering and IDs, including separate editions with identical titles.
export const studioCategories = snapshot.categories.map(
	({ slug, title, gameIds }) => ({ id: slug, title, gameIds }),
);
export const studioGames: StudioGame[] = snapshot.games.map((entry) => ({
	id: entry.id,
	title: entry.title,
	provider: entry.provider,
	thumbnail: "",
	route: "/games/studio/" + entry.id,
	status: getDemoPlayers(entry).primary ? "available" : "catalog_only",
	categoryIds: studioCategories
		.filter((category) => category.gameIds.includes(entry.id))
		.map((category) => category.id),
}));
export const studioById = new Map(studioGames.map((game) => [game.id, game]));
