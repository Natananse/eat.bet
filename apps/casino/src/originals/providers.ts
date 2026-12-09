import { games, type GameDefinition } from "./games";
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

const inHouse = new InHouseProvider();
export const playerFor = (game: GameDefinition) => inHouse.playerFor(game.id);
export const launchGame = (game: GameDefinition) => inHouse.launchGame(game.id);
