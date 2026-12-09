# Prototype Instructions

Run the local server yourself and open the preview in the browser available to this environment. Do not give the user server-start instructions when you can run it.

Default registration and login to Ethiopia (+251) and accept local phone numbers with or without their leading zero.

The lobby includes every listing and category in the public Cassa snapshot alongside the four playable in-house originals. Preserve exact studio titles and IDs, including duplicate titles for distinct editions. Use original local artwork on every lobby tile. In-house games share play coins. Studio demos launch inside eat.bet and use the studio practice balance. Show titles without an on-site player as “Catalog only” and planned in-house games as “Coming soon”.

Before making substantial visual changes, use the Product Design plugin's `get-context` skill when the visual source is unclear or no longer matches the current goal. When the user gives durable prototype-specific design feedback, preferences, or decisions, record them in `AGENTS.md`.

When implementing from a selected generated mock, treat that image as the source of truth for layout, component anatomy, density, spacing, color, typography, visible content, and hierarchy.

Build app UI in `src/`. Keep `.openai/hosting.json`, `worker/index.js`, `scripts/prepare-sites-build.mjs`, and `tests/sites-worker.test.mjs` intact so the same local prototype can be handed to Sites. Before a Sites handoff, run `npm run build` and `npm run test:sites`; the build must leave `dist/client/index.html`, `dist/server/index.js`, and `dist/.openai/hosting.json`.
