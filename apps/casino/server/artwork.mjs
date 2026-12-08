import { createHash } from "node:crypto";
import catalog from "../catalog/catalog.json" with { type: "json" };
export const artwork = new Map(
	catalog.games
		.filter((game) => game.artwork)
		.map((game) => {
			const digest = createHash("sha256")
				.update(game.artwork)
				.digest("hex");
			return [game.id, "/catalog-art/" + digest + ".webp"];
		}),
);

export function sendCatalogArtwork(req, res, encodedId) {
	if (!["GET", "HEAD"].includes(req.method)) {
		res.writeHead(405, { Allow: "GET, HEAD" }).end();
		return;
	}
	let id;
	try {
		id = decodeURIComponent(encodedId);
	} catch {
		res.writeHead(400).end();
		return;
	}
	const location = artwork.get(id);
	if (!location) {
		res.writeHead(404).end();
		return;
	}
	res.writeHead(302, {
		Location: location,
		"Cache-Control": "public, max-age=300",
	}).end();
}
