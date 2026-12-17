const launchPaths = new Map([
	["https://gameserver.exactplay.com", /^\/game\/[\w-]+\/[\w-]+\/?$/],
	["https://demo.i-gaming.tools", /^\/iframe\/[\w-]+\/?$/],
	["https://slotranker.com", /^\/embed\/demo\/[\w-]+\/[\w-]+\/?$/],
	["https://demo.bgaming-network.com", /^\/play\/[\w-]+\/FUN\/?$/],
	["https://released.playngonetwork.com", /^\/casino\/ContainerLauncher$/],
	["https://endorphina.com", /^\/games\/[\w-]+\/play\/?$/],
	["https://eu-server.ssgportal.com", /^\/GameLauncher\/Loader\.aspx$/],
]);

// Public demo pages only. They don't accept an eat.bet session or wallet.
export const footballDemos = {
	playradar: "https://demo.playradar.com/virtual",
	goldenrace: "https://virtual-games.virtustec.com/demo/desktopV5/",
	goldenraceMobile: "https://virtual-games.virtustec.com/demo/mobileV5/",
};

// Some launchers redirect the outer frame to the studio that serves the game.
export const gameFramePolicy =
	"frame-src " +
	[
		...launchPaths.keys(),
		...Object.values(footballDemos),
		"https://endorphinademo.com",
		"https://edemo.endorphina.com",
		"https://demo.endorphina.com",
		"https://demo.endorphina.network",
		"https://assets.cdn.systems",
		"https://demogamesfree.pragmaticplay.net",
	].join(" ");

export function isGamePlayer(entry) {
	if (!entry) return false;
	try {
		const url = new URL(entry.url);
		const path = launchPaths.get(url.origin);
		return Boolean(
			path?.test(url.pathname) && !url.username && !url.password,
		);
	} catch {
		return false;
	}
}
