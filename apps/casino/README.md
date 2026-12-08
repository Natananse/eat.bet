# eat.bet

The lobby at `/` includes games from PlayCassa’s public categories and global search. Open **Free demos** for games with a published demo or an eat.bet test-credit draw. Each card identifies its source provider. Duplicate names retain separate source IDs, covers and launch options.

## Run locally

Use Node 22.13 or later. From this directory run the following commands.

```sh
npm ci
npm run dev
```

For the built app, run `npm run build` followed by `npm start`. The Node server serves the frontend and account API at `http://127.0.0.1:4173`. Set `PORT` to use another port.

## Play

- **Studio demos** open with the publisher’s play balance. Some titles play inside the app through iGaming Tools or Exactplay Spin. Others open a studio or distributor page in a new tab. The player loads third-party content after a guest chooses to launch it. Availability depends on the publisher, location and browser.
- **Game details** opens the studio page when one is available and includes the original PlayCassa listing. The source site can require its own account to launch a game.
- **Original eat.bet Keno** uses one local ruleset across five Keno entries. Create a local account, add test credits, choose 1–10 numbers and select **Play draw**. The server draws 20 distinct numbers from 1–80. **Rules and payouts** shows the gross return for each match count. The phone number identifies the local account. Registration does not send an SMS.
- **Wallet** shows the local balance and history. Deposit and withdrawal record nonredeemable test credits inside SQLite. External game sessions have their own balances. Cash deposits, withdrawals and wagering require separate integrations.

## Data and tests

The catalog and locally bundled covers are available offline. See the [catalog refresh guide](catalog/README.md) for the capture method, coverage and provider matching. The Node server stores local account and wallet data in `$XDG_STATE_HOME/eat-bet/test-wallet.sqlite` or `~/.local/state/eat-bet/test-wallet.sqlite`. Set `EATBET_DB` to use another database. Account-scoped request IDs and database transactions prevent the same local round or transfer from being settled twice.

```sh
npm test
npm run build
npm run test:sites
```

The Node tests cover authentication, session isolation, wallet concurrency, round settlement, recovery, catalog integrity, local artwork and provider URLs. Sites packaging includes the static frontend. The full local wallet runs on the Node server.
