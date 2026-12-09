import { games, type GameDefinition } from "./games";
import { studioById, type StudioGame } from "./studioCatalog";
import type { ComponentType } from "react";
import Mines from "./Mines";
import Crash from "./Crash";
import Dice from "./Dice";
import Plinko from "./Plinko";

// A launch always returns an eat.bet route. A future aggregator can first request
// a session on the backend and show its resulting player at that local route.
export interface GameProvider {
	launchGame(gameId: string): Promise<{ route: string }>;
}

export class InHouseProvider implements GameProvider {
	private readonly players: Record<string, ComponentType> = {
		mines: Mines,
		crash: Crash,
		dice: Dice,
		plinko: Plinko,
	};

	playerFor(gameId: string) {
		return Object.hasOwn(this.players, gameId)
			? this.players[gameId]
			: undefined;
	}
	async launchGame(gameId: string) {
		const game = games.find((entry) => entry.id === gameId);
		if (game?.status !== "available" || !this.playerFor(gameId))
			throw new Error("This game is coming soon.");
		return { route: game.route };
	}
}

class StudioDemoProvider implements GameProvider {
	async launchGame(gameId: string) {
		const game = studioById.get(gameId);
		if (game?.status !== "available")
			throw new Error("This title has no on-site demo.");
		return { route: game.route };
	}
}

const inHouse = new InHouseProvider();
const studios = new StudioDemoProvider();
export const playerFor = (game: GameDefinition) => inHouse.playerFor(game.id);
export const launchGame = (game: GameDefinition | StudioGame) =>
	("categoryIds" in game ? studios : inHouse).launchGame(game.id);
