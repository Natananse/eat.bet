import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createApi, openDatabase } from "./http.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../dist/client");
await stat(resolve(root, "index.html"));
const db = openDatabase();
const handle = createApi(db);
const mime = {
	".html": "text/html",
	".js": "text/javascript",
	".css": "text/css",
	".woff2": "font/woff2",
	".svg": "image/svg+xml",
	".webp": "image/webp",
	".avif": "image/avif",
	".png": "image/png",
	".txt": "text/plain",
};
// Public demo launchers may redirect their frame to the game studio’s regional HTTPS host.
// The UI restricts initial frame URLs to its verified catalog and sandboxes remote gameplay.
const server = createServer((req, res) =>
	handle(req, res, async () => {
		if (!["HEAD", "GET"].includes(req.method)) {
			res.writeHead(405);
			res.end();
			return;
		}
		try {
			const path = decodeURIComponent(
				new URL(req.url, "http://localhost").pathname,
			);
			const target = resolve(root, "." + path);
			if (target !== root && !target.startsWith(root + sep))
				throw new Error("Invalid path");
			const isPage =
				path === "/" || /^\/games\/category\/[a-z-]+\/?$/.test(path);
			const file = isPage ? resolve(root, "index.html") : target;
			const content = await readFile(file);
			res.writeHead(200, {
				"Content-Type":
					mime[extname(file)] || "application/octet-stream",
				"X-Content-Type-Options": "nosniff",
				"Referrer-Policy": "same-origin",
				"Content-Security-Policy":
					"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src https:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
			});
			res.end(req.method === "HEAD" ? undefined : content);
		} catch {
			res.writeHead(404);
			res.end("Page not found");
		}
	}),
);
server.on("close", () => db.close());
server.listen(
	Number(process.env.PORT || 4173),
	process.env.HOST || "127.0.0.1",
	() => console.log("eat.bet test server listening on", server.address()),
);
