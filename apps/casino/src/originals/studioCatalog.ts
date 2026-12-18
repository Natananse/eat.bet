import snapshot from "../../catalog/catalog.json";
import { footballOffers, getDemoPlayers } from "../provider-offers.js";

export interface StudioGame {
	id: string;
	title: string;
	provider: string;
	thumbnail: string;
	footballCover?: "top" | "bottom";
	service?: string;
	route: string;
	status: "available" | "catalog_only";
	categoryIds: string[];
}

export const footballCategory = {
	id: "virtual-football",
	title: "Virtual football",
	gameIds: footballOffers.map((offer) => offer.id),
};

export const studioCategories = [
	footballCategory,
	...snapshot.categories.map(({ slug, title, gameIds }) => ({
		id: slug,
		title,
		gameIds,
	})),
];

// Keep the original grid order and source IDs, even for identically named titles.
const listings = [
	...snapshot.games.map(({ id, title, provider }) => ({
		id,
		title,
		provider,
	})),
	...footballOffers.map(
		({ id, studio, service }) =>
			({
				id,
				title: footballCategory.title,
				provider: studio,
				service,
				footballCover: studio === "Sportradar" ? "top" : "bottom",
			}) as const,
	),
];
export const studioGames: StudioGame[] = listings.map((entry) => ({
	...entry,
	thumbnail: "",
	route: "/games/studio/" + entry.id,
	status: getDemoPlayers(entry).primary ? "available" : "catalog_only",
	categoryIds: studioCategories
		.filter((category) => category.gameIds.includes(entry.id))
		.map((category) => category.id),
}));
export const studioById = new Map(studioGames.map((game) => [game.id, game]));
