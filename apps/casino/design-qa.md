# eat.bet browser QA

## Full catalog and demo access

On December 8, 2026, the public PlayCassa capture yielded 174 distinct game IDs. Fifteen category lists contained 144 of them. Global search supplied 30 more. The source does not expose a total for account-specific games. The Free demos view now includes 99 entries. Among those, 95 have published third-party demo options, including 26 with embedded players. Five have the local Keno option, with Fast Keno offering both. The other 75 listings open game information. Every catalog card uses its source cover. The local Keno game keeps eat.bet artwork inside the draw.

Desktop (1440 × 900) and mobile (390 × 844) checks covered all 15 category orders, search, pagination, favourites, browser Back, the Free demos view, Keno authentication, and external player access. All 174 card images decoded from the static build on a file-only server. The Node server served account and wallet requests separately.

A guest opened Gates of Olympus and Plinko from the lobby. The games loaded inside the player after the launch button was selected. Escape closed the player, removed its frame and restored focus. A BGaming Plinko round started with 1,000.00 FUN, debited 1.00 FUN, paid 0.50 FUN, and ended at 999.50 FUN. The only local API request was a session read. Other browser checks reached the BGaming FUN interfaces for Aviamasters, Rocket Dice, Mine Gems and Fortune Spin and the original InOut controls for Chicken Road Gold. Empty or inaccessible studio pages link through game details. A publisher may change access or restrict a region after capture.

The Exactplay Playson launches tested here returned HTTP 200 before redirecting to an unresolvable host. The player skips that integration for Playson. Separate distributor links expose the games on their details cards. The distributor reported a geographic restriction for Hot Coins, so the browser checks do not count the Playson launchers in Free demos.

The guest source audit opened all 77 previously unresolved PlayCassa listings using their original lobby cards. All 77 displayed the operator’s sign-in dialog, and none offered a separate guest demo. Jet-X subsequently reached SmartSoft’s studio board through SlotsLaunch, and Candy Swipe reached Coreffect Interactive’s Press to Play screen with play money through CircusFYI.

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
