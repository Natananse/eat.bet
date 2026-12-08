import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { artwork } from "./server/artwork.mjs";
import { createApi, openDatabase } from "./server/http.mjs";

function localApi() {
	return {
		name: "eatbet-local-api",
		configureServer(server) {
			const db = openDatabase();
			server.middlewares.use(createApi(db));
			server.httpServer?.once("close", () => db.close());
		},
	};
}

export default defineConfig({
	define: {
		__EATBET_CATALOG_ART__: JSON.stringify(Object.fromEntries(artwork)),
	},
	build: { outDir: "dist/client" },
	server: { host: "127.0.0.1", allowedHosts: ["terminal.local"] },
	plugins: [react(), localApi()],
});
