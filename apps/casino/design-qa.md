# eat.bet browser QA

## Premium Blue Hour

The four original games share the same virtual wallet and stay on eat.bet. The artwork, canvas effects and audio run locally. A fresh guest has empty recent games and favourites until they play or save a game.

| Checkpoint | What the capture shows |
| --- | --- |
| [A · Theme](docs/images/premium/a-theme.webp) | Electric cyan controls and near-black navy surfaces drawn from the [theme tokens](src/originals/theme.css). |
| [B · Desktop lobby](docs/images/premium/b-lobby.webp) and [phone lobby](docs/images/premium/b-lobby-mobile.webp) | Featured Mines artwork, original game posters and clear play-coin labelling. |
| [C · Mines](docs/images/premium/c-mines.webp) | A safe reveal and a mine impact from two played rounds. |
| [D · Crash](docs/images/premium/d-crash.webp) | A live flight with its multiplier, canvas curve and rocket trail. |
| [E · Dice](docs/images/premium/e-dice.webp) | A settled roll of 100 above the selected target. A separate boundary check confirmed that a roll equal to the target loses. |
| [F · Plinko](docs/images/premium/f-plinko.webp) | The ball follows the committed path through eight contacts and lands in the 53.8× bucket. Ten coins returned 538 in this test. |
| [G · Celebration](docs/images/premium/g-celebration.webp) | A 10-coin Dice wager returned 1,000. The 100× banner shows gross payout. The session net increased by 990. |

Chromium checked the lobby and each of the four games at 1440, 390 and 320 CSS pixels. All 15 route/width combinations passed axe’s WCAG 2.0 and 2.1 A/AA checks, with zero horizontal overflow or JavaScript errors. The same-tab tests blocked external requests and watched for popup windows.

Browser checks used fresh guests and isolated test rounds. A real 25× Mines settlement produced a static payout banner and zero particles with reduced motion enabled. Enabling sound in Mines unlocked generated audio across the arcade. Muting in Crash silenced subsequent mine impacts. Reload restored the guest's history without playing an earlier celebration. Reset restored the wallet to 1,000 and preserved session net and proofs. The existing SQLite migration test finished a legacy round, granted 1,000 server coins and successfully verified its original proof after reload.

TypeScript passed. The test suites passed 41 server and wallet checks, seven browser journeys and four production packaging checks. One new browser test plays a 25× Mines result under reduced motion, reloads, and checks that the session contains exactly one round and the correct net gain.

A local production Chromium sample at 1440 × 900 on Intel UHD 620 measured 16.7 ms median frame intervals on the lobby and all four game routes, approximately 60 fps. Over the 2.4-second samples the 95th percentile varied from 16.8 ms (lobby and Mines) to 99.9 ms (Dice). In headless software-rendered Chromium, live Crash measured a 33.3 ms median. These measurements cover this machine, fresh guest rounds and short interactions. The ambient gradient now animates only a small light, and Crash builds its exhaust glow from layered strokes to limit raster cost.

The featured cavern is a 1920 × 640 WebP created with built-in ImageGen. The other four posters reuse the project's original artwork. [Featured artwork](arcade-public/originals/premium/mines-hero.webp)

<details>
<summary>Original hero artwork prompt</summary>

Wide cinematic landscape 3:1 header artwork for an original premium science-fantasy arcade game named Mines. No typography or marks. A cavern of fractured obsidian, giant translucent sharply faceted cyan aquamarine crystal clusters on the right half erupting out of black hanging rock, cyan shafts of light from above and thin mist, luminous veins reflect on wet black ground. Medium distance immersive dark game environment, photographic render, crisp bevels and specular cyan light, strong depth, almost-black quiet left third for HTML type overlay. Cinematic AAA environment art, high art direction, purposeful composition. Cyan and midnight navy palette, no purple, graphic UI, lettering, numbers, logos, gaming equipment, people or gold. Single continuous ultrawide atmospheric artwork, no border.

</details>

## Studio football cards

The Studio grid keeps the imported catalog in its original order. Two local entries appear under **Virtual football**. In the browser tests the provider pages are replaced with test responses so the checks can cover navigation, reload, favourites and wallet isolation without contacting either service.

The [football card artwork](src/originals/studio-art/football.webp) is a single WebP sheet made with built-in ImageGen. Each card uses one half of the sheet. The graphic is imported only by the development Studio library.

<details>
<summary>Football artwork brief</summary>

Create one 3:4 portrait sheet of polished 3D game art with two equal landscape panels stacked vertically, edge to edge. The upper panel shows a black and white football flying through a luminous cyan stadium under floodlights, with arcs of motion. The lower panel shows a sculpted gold trophy and a black and white football on an emerald pitch under warm stadium lights at sunset. Center the subjects and keep them readable at thumbnail size. Omit text, logos, people, borders and gaps.

</details>

## Earlier Blue Hour · 9 December 2026

**Result: passed.** Compared the chosen 1487 × 1058 concept with a production Chromium capture at the same viewport. The desktop uses the selected split, four stacked original covers, one 5 × 5 preview, one launch button and the shared header wallet. The rendered grid starts at (809, 314) versus approximately (808, 312) in the concept. The illustration and individual gem facets are original. The narrow layout moves the four selectors above the preview. [Concept on the left, implementation on the right](docs/images/blue-hour-comparison.webp) · [Phone lobby, Mines and wallet](docs/images/blue-hour-mobile.webp)

| Checked | Evidence |
|---|---|
| Selection and navigation | Keyboard selection updates the preview. All four launch, settle and verify on their local routes at 1440 and 390 px. Saved favourites persist on reload. Desktop and phone public flows made no external game requests or popups. |
| Wallet and upgrade | A historical Mines session can finish while new starts are disabled. The player receives 1,000 server coins, then reloads and verifies the earlier proof. Wallet keyboard focus stays within its dialog or browser chrome and returns to the wallet trigger after Escape. |
| Reflow and visual accessibility | Checked the lobby and wallet at 1487, 390 and 320 px, plus all four game pages at 1487 and 390 px. No horizontal overflow. Enlarged mobile favourite targets, moved the Mines preview grid into alignment, corrected the wallet and double-bet accessible names and lightened the center Plinko payout bin. |
| Automated accessibility | Axe's WCAG 2.0/2.1 A and AA checks reported zero violations in the 14 lobby, game and wallet views. The Ethiopian phone signup form was checked separately. These checks cover the tested states and browser. |
| Production boundary | The production build with the studio flag explicitly set still has one public client bundle, original artwork, blocked external frames, and a 404 for studio routes. The opted-in Vite demo player was exercised separately with a local fixture for the external frame. |

## Earlier arcade and studio catalog

The production preview on port 4173 displays four playable originals and all 174 public Cassa listings, with 69 mapped studio demos. Chromium at 1440 × 900 and 390 × 844 reached all 174 cards through pagination, confirmed 69 playable and 105 catalog-only results, and completed rounds and checked proofs in the four originals. Browser tests exercise same-tab play, cross-game balance updates, refresh recovery, category filters and sandbox restrictions.

Live checks reached the BGaming canvases for Plinko and Rocket Dice and the studio age prompt for Epic Clover 40. Each opened on a local player route and returned to the filtered lobby without a popup. Studio availability depends on the external session. Full play-throughs of all 69 studio demos are unverified.

## Earlier original arcade milestone

The first milestone had four in-house tiles. Mines was available and the other three showed Coming soon. Desktop and mobile Chromium runs exercised the game registry, commitment receipt, wallet debit, recovery after refresh, cashout, mine loss, proof verification and round history. The tests used a temporary SQLite database and fresh guest browser profiles.

## Previous provider-catalog prototype

Selecting a supported studio game opens its player in the current lobby tab. Back to games restores the category and search. Catalog entries with no supported on-site player show their availability on the card.

Desktop and mobile browser checks covered launch, return navigation, reload, blocked popups and blocked navigation to other sites. Live checks reached the BGaming game canvases for Plinko and Rocket Dice and the published age prompt for Epic Clover 40. Publisher age prompts remain part of the embedded experience. The Fazi widget checks verified the matching nested game destinations. Gameplay after age confirmation was not exercised for every title.

## Earlier catalog and external-launch checks

On December 8, 2026, the public PlayCassa capture yielded 174 distinct game IDs. Fifteen category lists contained 144 of them. Global search supplied 30 more. The source does not expose a total for account-specific games. The earlier Free demos view included 110 entries. Among those, 106 had published third-party demo options, including 33 with embedded players. Five had the local Keno option, with Fast Keno offering both. The other 64 listings opened game information. Every catalog card used its source cover. The local Keno game kept eat.bet artwork inside the draw.

Desktop (1440 × 900) and mobile (390 × 844) checks covered all 15 category orders, search, pagination, favourites, browser Back, the Free demos view, Keno authentication, and external player access. All 174 card images decoded from the static build on a file-only server. The Node server served account and wallet requests separately.

A guest opened Gates of Olympus and Plinko from the lobby. The games loaded inside the player after the launch button was selected. Escape closed the player, removed its frame and restored focus. A BGaming Plinko round started with 1,000.00 FUN, debited 1.00 FUN, paid 0.50 FUN, and ended at 999.50 FUN. The only local API request was a session read. Other browser checks reached the BGaming FUN interfaces for Aviamasters, Rocket Dice, Mine Gems and Fortune Spin and the original InOut controls for Chicken Road Gold. Empty or inaccessible studio pages link through game details. A publisher may change access or restrict a region after capture.

The Exactplay Playson launches tested here returned HTTP 200 before redirecting to an unresolvable host. The player skips that integration for Playson. Separate distributor links expose the games on their details cards. The distributor reported a geographic restriction for Hot Coins, so the browser checks do not count the Playson launchers in Free demos.

The guest source audit opened all 77 previously unresolved PlayCassa listings using their original lobby cards. All 77 displayed the operator’s sign-in dialog, and none offered a separate guest demo. Jet-X subsequently reached SmartSoft’s studio board through SlotsLaunch, and Candy Swipe reached Coreffect Interactive’s Press to Play screen with play money through CircusFYI.

The four other original editions represented by local Keno draws also opened PlayCassa’s sign-in dialog in a fresh guest session. Those editions are Core Engine’s Classic Keno, Super Keno and Insta Keno, and the listing labelled Power Keno. The link on each local card identifies that sign-in requirement.

On the SlotRanker game pages, SmartSoft’s Jet-X reached its betting board. Pragmatic Play’s High Flyer showed a live flight, two betting controls and a €100,000 demo balance. Fazi’s Coin Splash opened its reels with a 500,000.00 demo balance after Play Game. The published widgets loaded their matching title and age prompt inside eat.bet on desktop and mobile. The provider handles that confirmation. Fire Coins reached Playson’s player on two distributors and reported that play was unavailable in the test region. [Coin Splash reels](/tmp/eatbet-reference/free-audit/coin-live-reels.jpg) · [Jet-X board](/tmp/eatbet-reference/free-audit/pub-jet.jpg)

Endorphina’s Burning Hell 3000, Dazzling Crown, Fortune Chests and Joker Miner opened their matching reels after selecting the game introduction. InOut’s Chicken Coin studio demo opened with a 1,000,000 test balance. Its separately advertised iGaming Tools iframe returned HTTP 404, so eat.bet opens the studio demo in a new tab. [Joker Miner reels](/tmp/eatbet-reference/free-audit/endo-pair-joker-miner-after-click.jpg) · [Chicken Coin controls](/tmp/eatbet-reference/free-audit/chicken-actual-controls.jpg)

Fish Road and Chicken vs Zombies each reached the correct title’s playfield, difficulty selector, and 1,000,000 practice balance from the Demo Play control beside the title on InOut’s studio page. The PlayCassa listing named Chicken Road Zombies uses the same Chicken vs Zombies logo. Fazi’s Aqua Flame reached its reels and 500,000 test balance after selecting Play Aqua. Santa’s Presents also reached the reels with a 500,000 test balance after its green Play Game button was selected. [Fish Road](/tmp/eatbet-reference/free-audit/last-inout-fish-86.jpg) · [Chicken vs Zombies](/tmp/eatbet-reference/free-audit/last-inout-zombies-164.jpg) · [Aqua Flame](/tmp/eatbet-reference/free-audit/fazi-official-aqua-flame.jpg) · [Santa’s Presents](/tmp/eatbet-reference/free-audit/santa-after-1.jpg)

Hub88 distributes MEGAFAIR games including Moonie Tower and Fortune Farm. The two public MEGAFAIR pages opened their matching studio splash screens. The browser did not reach playable controls during a four-minute check. Hub88’s demo mode requires a provisioned operator ID and a signed request to issue a game session. [MEGAFAIR announcement](https://megafair.com/megafair-x-hub88-together-we-set-course-for-new-horizons/) · [Hub88 Games API](https://docs.hub88.io/developer-docs/operator-api-reference/games-api)

## Initial Keno and Spin comparison

The guest catalog, account entry points, and responsive layout passed the browser checks for the eat.bet test-credit product. The reference was the public PlayCassa Keno and Spin category. This comparison covers the visible lobby and guest interactions. The source requires an account to enter a game, so the comparison does not establish parity with its private gameplay, wallet or account services.

### Initial reference and render

The comparisons use Chromium at 1 CSS pixel per captured pixel, without browser chrome. Both pages were at the top of the same category with five visible titles, the same title order, an empty search, and no open dialog. Desktop used 1440 × 900 with the sidebar expanded. Mobile used 390 × 844. The source's full desktop capture was 1440 × 1337, cropped to the 900-pixel viewport for the comparison. Mobile and implementation captures used their native viewport dimensions. Three reference covers were still rendering in the desktop capture. The mobile reference contains all five fully loaded covers and was used for artwork comparison.

| View | Reference | eat.bet | Comparison |
| --- | --- | --- | --- |
| Desktop viewport | [Public source](/tmp/eatbet-reference/desktop/top.png) | [Local app](/tmp/eatbet-reference/qa-visual/desktop.png) | [Same-size pair](/tmp/eatbet-reference/qa-visual/desktop-full-comparison.png) |
| Mobile viewport | [Public source](/tmp/eatbet-reference/mobile/base-loaded.png) | [Local app](/tmp/eatbet-reference/qa-visual/mobile.png) | [Same-size pair](/tmp/eatbet-reference/qa-visual/mobile-full-comparison.png) |
| Catalog details | Desktop heading, art, badges and labels | Identical crop and scale for each pair | [Desktop](/tmp/eatbet-reference/qa-visual/desktop-cards-comparison.png) · [Mobile](/tmp/eatbet-reference/qa-visual/mobile-cards-comparison.png) |

The evidence files are local browser captures in the temporary directory. The app can be recaptured at `/games/category/keno-and-spin`.

### Findings from the initial five-game build

| Surface | Observed result |
| --- | --- |
| Typography | The local Jost font loaded. The desktop heading matches the 24 px, 700-weight text on a 32 px line. The mobile heading is 20 px on a 28 px line. Game names and secondary labels fit on a single line at the tested widths, with visible hierarchy between them. |
| Grid and spacing | Both desktop first covers occupy 132 × 132 px at (308, 294). The first mobile cover occupies approximately 117 × 117 px at (12, 234), matching the source. The desktop card gaps and three-column mobile layout match. The local mobile second row is about three pixels higher, with no overlaps. |
| Color and controls | Both catalogs have black backgrounds, near-white headings and gray labels. The desktop sidebar samples at #141414 in both. The category accent is #2fee8f in the source and #2bed92 in the app. The selected category is visible at both widths. |
| Images | The five original eat.bet illustrations in these captures decoded at 600 px wide. The current lobby uses the public source covers. |
| Catalog and navigation | All five titles appear in the observed order. The local categories expose games, favourites, and recent play. The sidebar and mobile action bar expose the local wallet. The footer uses eat.bet support and game information in the space where the reference also shows third-party logos, social links, and promotional claims. These are product differences. |

### Initial interaction checks

- Search reduced five titles to Power Keno, displayed the empty state for an unmatched query, and restored the full grid when cleared.
- Saving a game added it to Favourites. Browser Back restored the Keno and Spin category. The desktop sidebar collapsed and expanded.
- Selecting a game as a guest opened the login dialog, matching all five source launch captures. Switching to registration exposed password confirmation. Escape dismissed the dialog on both viewport sizes.
- The mobile wallet and login controls remained visible below the two rows of games. The page had zero horizontal overflow at 320, 360, 390, 500, 767, 768, 960, 1024, 1280, 1440, and 1680 px. The browser emitted no JavaScript errors or error-level console messages during the desktop or mobile interaction sequence.

There were no P0, P1, or P2 findings for this scope. The initial mobile comparison put the heading and first cover two pixels high and the selected category off-center. A 2 px top-padding correction and revised rail centering put the heading at y = 162 and the first cover at y = 234. The recaptured pair shows the active tab centered and fully visible. The remaining approximately 3 px difference between game rows is P3. The five titles and both rows remained visible and usable throughout the check.

final result: passed
