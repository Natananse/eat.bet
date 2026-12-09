import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { gameFramePolicy } from "./shared/game-frames.mjs";
import { createApi, openDatabase } from "./server/http.mjs";

export default defineConfig(({ command, mode, isPreview }) => {
	const env = loadEnv(mode, process.cwd(), "SHOW_STUDIO_DEMOS");
	const studios =
		command === "serve" &&
		!isPreview &&
		mode === "development" &&
		env.SHOW_STUDIO_DEMOS === "true";
	return {
		publicDir: "arcade-public",
		build: { outDir: "dist/client" },
		server: { host: "127.0.0.1", allowedHosts: ["terminal.local"] },
		define: { __SHOW_STUDIO_DEMOS__: JSON.stringify(studios) },
		plugins: [
			react(),
			{
				name: "local-arcade-api",
				transformIndexHtml(html) {
					return html.replace(
						"__STUDIO_FRAME_POLICY__",
						studios ? gameFramePolicy : "frame-src 'none'",
					);
				},
				configureServer(server) {
					const db = openDatabase();
					server.middlewares.use((req, res, next) => {
						const path = new URL(req.url || "/", "http://localhost")
							.pathname;
						if (
							!studios &&
							/^\/(?:games\/(?:studio|category)|dev\/studios)(?:\/|$)/.test(
								path,
							)
						) {
							res.writeHead(404, {
								"Content-Type": "text/plain",
							});
							res.end("Page not found");
							return;
						}
						next();
					});
					server.middlewares.use(createApi(db));
					server.httpServer?.once("close", () => db.close());
				},
			},
		],
	};
});
