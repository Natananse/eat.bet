export interface GameDefinition {
	id: string;
	title: string;
	provider: string;
	thumbnail: string;
	route: string;
	status: "available" | "coming_soon";
	description: string;
}

// Publication is explicit: reserving a game route does not make it playable.
export const games: readonly GameDefinition[] = [
	{
		id: "mines",
		title: "Mines",
		provider: "In-house",
		thumbnail: "/originals/mines.webp",
		route: "/games/mines",
		status: "available",
		description:
			"Find the gems hidden across 25 tiles. Cash out before you uncover a mine.",
	},
	{
		id: "crash",
		title: "Crash",
		provider: "In-house",
		thumbnail: "/originals/crash.webp",
		route: "/games/crash",
		status: "available",
		description:
			"Follow the rising multiplier and choose when to cash out.",
	},
	{
		id: "dice",
		title: "Dice",
		provider: "In-house",
		thumbnail: "/originals/dice.webp",
		route: "/games/dice",
		status: "available",
		description: "Set your target and roll over or under.",
	},
	{
		id: "plinko",
		title: "Plinko",
		provider: "In-house",
		thumbnail: "/originals/plinko.webp",
		route: "/games/plinko",
		status: "available",
		description: "Choose your risk and drop a ball through the pegs.",
	},
];
