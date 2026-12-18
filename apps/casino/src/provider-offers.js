import exactplay from "./provider-embeds.json" with { type: "json" };
import igaming from "./provider-igaming-embeds.json" with { type: "json" };
import slotRanker from "./provider-slotranker.json" with { type: "json" };
import faziWidgets from "./provider-fazi-embeds.json" with { type: "json" };
import studios from "./provider-studio-embeds.json" with { type: "json" };
import { footballDemos, isGamePlayer } from "../shared/game-frames.mjs";

// Our local IDs are independent of the imported Cassa listings.
export const footballOffers = [
	{
		id: "virtual-football-sportradar",
		studio: "Sportradar",
		service: "Playradar",
		url: footballDemos.playradar,
		hint: "Playradar may label demo matches “Real Play”.",
		previewOnly: true,
	},
	{
		id: "virtual-football-goldenrace",
		studio: "GoldenRace",
		service: "GoldenRace",
		url: footballDemos.goldenrace,
		mobileUrl: footballDemos.goldenraceMobile,
		hint: "Choose Football, then select a league or tournament.",
		previewOnly: true,
	},
];

export function getDemoPlayers(game) {
	const football = footballOffers.find((offer) => offer.id === game.id);
	if (football) {
		const valid =
			isGamePlayer(football) &&
			(!football.mobileUrl || isGamePlayer({ url: football.mobileUrl }));
		return { primary: valid ? football : undefined, alternate: undefined };
	}
	const direct = exactplay[game.id];
	// Playson redirects to an unavailable host. 777 Super Strike redirects off the game network.
	const useExactplay =
		direct?.studio !== "Playson" &&
		game.id !== "ce_5b59b89f-8f88-455f-b155-35bbca3bf414";
	const players = [
		studios[game.id],
		igaming[game.id],
		slotRanker[game.id] ?? faziWidgets[game.id],
		useExactplay ? direct : null,
	].filter(isGamePlayer);
	return { primary: players[0], alternate: players[1] };
}

export function hasFreeDemo(game) {
	return Boolean(game.kenoId || getDemoPlayers(game).primary);
}
