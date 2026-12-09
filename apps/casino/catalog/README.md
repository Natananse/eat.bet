# Public game catalogue

The app reads the bundled `catalog.json` offline. The snapshot covers the category links and global title search in the English public lobby at [PlayCassa](https://www.playcassa.com/games/category/keno-and-spin). A game's ID identifies a listing across categories. Separate listings can share the same title.

- `categories` follows the source navigation order. Each entry has a `slug`, a visible `title`, and a `gameIds` array in the source's page and card order.
- `games` contains one entry per distinct source `id`, including `title`, `provider`, `artwork`, `detailsUrl`, `isNew`, source category `tags`, and `kenoId`. The five existing local Keno games have a `kenoId`. Every other listing has a null value.
- `artwork` is the public source's image reference when provided. `detailsUrl` comes from the rendered card's link. It opens the source site's game page. Embedded play requires a separate provider integration.
- `coverage` records the number of category memberships and distinct category IDs, the number of additional listings found through global search, and each search filter's validated total.
- `source` identifies the reference page, and `capturedAt` records the UTC capture time.

## Refresh

From this directory, run `npm ci` and then `npm run refresh` with Google Chrome installed. Set `CHROME_BIN` to select a different local Chromium executable. The importer uses an anonymous browser, follows every visible game category and its Next button, and reads the responses already requested by those pages. It checks each page against the rendered cards, matches category counts to upstream totals, and replaces the snapshot atomically after validation. The importer also queries the same anonymous global-search feed as the public lobby. It paginates the Latin alphabet, digits and non-Latin letters or numbers observed in titles. For each additional result, it searches the lobby for the exact title and records its rendered link and artwork. The source declines empty global searches, so it supplies per-query counts and category counts without a single global count. The runtime app does not need these importer dependencies.

The main arcade uses local original illustrations for every listing. The source image URLs are retained in the snapshot for importer checks.

The source has overlapping categories, so summing the source category totals counts some games more than once. Hidden or account-specific catalogues are outside this snapshot.

## Free demo sources

Run `node refresh-demos.mjs` after updating the catalogue. It reads [Exactplay Spin’s public catalogue](https://exactplay.com/spin), checks each provider’s paginated list and matches a unique active title to its studio. A studio can be established by the source provider, the source category or the studio credit visible in a particular game’s artwork. The small `studio-credits.json` file records the latter by source ID and title. The launcher path must name the same studio as the matched feed entry. A failed refresh keeps the previous map.

The frontend selects published game iframe and practice player URLs by source ID. When two players carry a title, the game view offers a switch. Source listings and studio landing pages are catalog references. In the main arcade, the studio Playable filter includes only mapped on-site demo players. The original games use their own routes and wallet. The public services supply demo sessions independently of the eat.bet test wallet. [Exactplay Spin terms](https://gameserver.exactplay.com/terms)

The dated `source-access.json` records source IDs that showed the PlayCassa sign-in dialog to a guest after a public lobby card click. This applies to launching the original on PlayCassa. A studio demo for the same title can have different entry requirements.

The entries in `src/provider-slotranker.json` use the iframe supplied by the game’s published Demo widget. The iframe displays the provider’s age prompt and keeps the provider session separate from the local wallet. To verify an addition, match the edition and studio to the source card, open the public demo to check the game controls, and confirm that the widget loads for that same edition inside eat.bet. [SlotRanker widgets](https://slotranker.com/widgets)
