import exactplay from "./provider-embeds.json" with { type: "json" };
import igaming from "./provider-igaming-embeds.json" with { type: "json" };
import slotRanker from "./provider-slotranker.json" with { type: "json" };
import faziWidgets from "./provider-fazi-embeds.json" with { type: "json" };
import studios from "./provider-studio-embeds.json" with { type: "json" };
import { isGamePlayer } from "../shared/game-frames.mjs";

export function getDemoPlayers(game) {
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
