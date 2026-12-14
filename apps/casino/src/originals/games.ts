export interface GameDefinition {
	id: string;
	title: string;
	provider: string;
	thumbnail: string;
	poster?: string;
	detail: string;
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
		thumbnail: "/originals/blue-hour/mines.webp",
		poster: "/originals/mines.webp",
		detail: "25 tiles",
		route: "/games/mines",
		status: "available",
		description: "Find the gems before you hit a mine.",
	},
	{
		id: "crash",
		title: "Crash",
		provider: "In-house",
		thumbnail: "/originals/blue-hour/crash.webp",
		poster: "/originals/crash.webp",
		detail: "Live multiplier",
		route: "/games/crash",
		status: "available",
		description:
			"Follow the rising multiplier and choose when to cash out.",
	},
	{
		id: "dice",
		title: "Dice",
		provider: "In-house",
		thumbnail: "/originals/blue-hour/dice.webp",
		poster: "/originals/dice.webp",
		detail: "Over or under",
		route: "/games/dice",
		status: "available",
		description: "Set your target and roll over or under.",
	},
	{
		id: "plinko",
		title: "Plinko",
		provider: "In-house",
		thumbnail: "/originals/blue-hour/plinko.webp",
		poster: "/originals/plinko.webp",
		detail: "8-row pegboard",
		route: "/games/plinko",
		status: "available",
		description: "Choose your risk and drop a ball through the pegs.",
	},
];
