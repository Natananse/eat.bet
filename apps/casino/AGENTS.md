# Prototype Instructions

Run the local server yourself and open the preview in the browser available to this environment. Do not give the user server-start instructions when you can run it.

Default registration and login to Ethiopia (+251) and accept local phone numbers with or without their leading zero.

The public lobby uses the selected Blue Hour design, four original games and play coins. Keep theme roles in src/originals/theme.css. Preserve the studio registry behind the explicit development-only SHOW_STUDIO_DEMOS flag (default false). Public assets, names and game routes must belong to the originals. Keep real money, payments and withdrawals out of this arcade.

Retain the pre-football Mines hero and the original Studio grid. Virtual football belongs in the Studio category menu and standard game cards. Keep the lobby tab labelled “Studio” and the two demo providers separate from the play-coin wallet.

Before making substantial visual changes, use the Product Design plugin's `get-context` skill when the visual source is unclear or no longer matches the current goal. When the user gives durable prototype-specific design feedback, preferences, or decisions, record them in `AGENTS.md`.

The premium arcade direction uses near-black Blue Hour navy, electric cyan, and gold for verified wins. Keep the hero full-width, game cards interactive, and motion optional. Session displays use only actual play. Presentation effects must never determine an outcome or change wallet/server logic.

When implementing from a selected generated mock, treat that image as the source of truth for layout, component anatomy, density, spacing, color, typography, visible content, and hierarchy.

Build app UI in `src/`. Keep `.openai/hosting.json`, `worker/index.js`, `scripts/prepare-sites-build.mjs`, and `tests/sites-worker.test.mjs` intact so the same local prototype can be handed to Sites. Before a Sites handoff, run `npm run build` and `npm run test:sites`; the build must leave `dist/client/index.html`, `dist/server/index.js`, and `dist/.openai/hosting.json`.
