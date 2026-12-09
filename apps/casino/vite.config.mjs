import { defineConfig } from "vite";
import { gameFramePolicy } from "./shared/game-frames.mjs";
import react from "@vitejs/plugin-react";
import { createApi, openDatabase } from "./server/http.mjs";

export default defineConfig({
	// Lobby artwork is always local. Only studio player frames contact providers.
	publicDir: "arcade-public",
	build: { outDir: "dist/client" },
	server: { host: "127.0.0.1", allowedHosts: ["terminal.local"] },
	plugins: [
		react(),
		{
			name: "local-arcade-api",
			transformIndexHtml(html) {
				return html.replace("__STUDIO_FRAME_POLICY__", gameFramePolicy);
			},
			configureServer(server) {
				const db = openDatabase();
				server.middlewares.use(createApi(db));
				server.httpServer?.once("close", () => db.close());
			},
		},
	],
});
