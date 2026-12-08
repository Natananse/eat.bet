import officialLinks from "./provider-links.json";
import moreOfficialLinks from "./provider-extra.json";
import exactplayEmbeds from "./provider-embeds.json";
import igamingEmbeds from "./provider-igaming-embeds.json";
import slotRankerEmbeds from "./provider-slotranker.json";

const linksByGame = { ...officialLinks, ...moreOfficialLinks };
const embedOrigins = new Set([
	"https://gameserver.exactplay.com",
	"https://demo.i-gaming.tools",
	"https://slotranker.com",
]);

function allowedEmbed(entry) {
	if (!entry) return null;
	try {
		const url = new URL(entry.url);
		if (embedOrigins.has(url.origin) && !url.username && !url.password)
			return entry;
	} catch {}
	return null;
}

export function getProviderOffers(game) {
	const published =
		allowedEmbed(igamingEmbeds[game.id]) ||
		allowedEmbed(slotRankerEmbeds[game.id]);
	// This integration currently redirects every Playson title to an unresolvable host.
	// The separately verified distributor or studio link stays available.
	const exactplayEntry = exactplayEmbeds[game.id];
	const exactplay =
		exactplayEntry?.studio === "Playson"
			? null
			: allowedEmbed(exactplayEntry);
	return {
		offer: linksByGame[game.id],
		embed: published || exactplay,
		alternate: published && exactplay,
	};
}

export function hasFreeDemo(game) {
	const { offer, embed } = getProviderOffers(game);
	return Boolean(game.kenoId || embed || offer?.kind === "demo");
}
