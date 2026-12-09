# Real-money readiness review

**Keep eat.bet virtual-coin only.** This review covers the Node/SQLite arcade in `apps/casino`. The monorepo also contains a SaaS starter with separate accounts and billing.

The pre-migration baseline is commit `c7d2c6e`, dated 9 December 2026. This review also covers the implemented v2 play wallet and its regression tests. The real-money controls listed below are unimplemented planning items unless the report describes an existing virtual equivalent.

## Wallet and ledger

**Current state.** In the baseline, localStorage held the original games' shared balance and the server held their outcomes. A separate signed-in Keno ledger used single-sided test-credit entries. With v2, the server grants each new guest 100,000 minor units, or 1,000 play coins. Editing the old browser balance produces no v2 credit. [Migration walkthrough](WALLET_AND_FAIRNESS.md) · [Legacy signed-in ledger](../server/ledger.mjs)

The v2 ledger records immutable transfers with balanced postings between the guest, virtual issuance and game accounts. A unique event key identifies each opening, stake, payout and reset for a guest. The same SQLite transaction commits the engine command, round transition and corresponding transfers. An insufficient balance or a failed journal insert rolls back the command. A retry, poll or later recovery cannot pay an already settled round twice. Resets journal the adjustment and reject open rounds. [Server ledger and schema](../server/guest-wallet.mjs) · [Transaction handling](../server/sqlite-transaction.mjs) · [Failure, replay and concurrency tests](../server/guest-wallet.test.mjs)

**Missing and why it matters.** Anonymous cookies, virtual grants and resets cannot establish who legally owns funds. Local balanced postings cover the play economy. A real operator would also need evidence of custody, reconciliations to external money movements and controls over staff access, corrections and restores.

**What a regulated system would require.** Subject to counsel's determination, define separate accounts for customer liabilities, reserves, the operator and payment clearing. Record the currency, external references, approvals and reasons for financial movements. Correct approved errors with reversing entries, reconcile to provider and bank statements, investigate discrepancies and exercise backup restoration and dispute reconstruction.

## Game authority

**Current state.** The server validates game settings, scopes commands to a guest, generates outcomes, stores the round, and calculates payouts. Crash uses the server clock to decide when a flight ends. The canvas draws an estimate between server responses. At baseline a player could change their browser coins without changing the server's roll. [Mines engine](../server/original-mines.mjs) · [Crash, Dice and Plinko engines](../server/arcade-rounds.mjs)

**Missing and why it matters.** A self-hosted operator controls the database, clock and release. A proof of the outcome cannot establish when a cashout request reached the service or whether the deployed version matched a tested build.

**How to build assurance.** Assign versioned rules to each round, record request receipt and settlement times, monitor clock drift and make disconnection/recovery rules explicit. Gate releases on replay vectors, concurrency tests, independent review and rollback drills. Retain a reproducible trail for disputes.

## Provably fair RNG

**Current state.** A new cryptographic server seed is committed with SHA-256 before accepting the wager. The player provides a client seed. HMAC-SHA256 takes the game domain, client seed, nonce and block number. The terminal response reveals the seed. Verification checks the original receipt, reconstructs the outcome, and recomputes the payout. The simulator and proof tests consume the same math. [HMAC encoding](../shared/fair-rng.mjs) · [Worked proof](WALLET_AND_FAIRNESS.md)

**Missing and why it matters.** Unrevealed secrets are available to the local database process. Privileged access, early disclosure, selective cancellations or erased commitments could undermine confidence even if individual completed proofs verify.

**How to build assurance.** Protect seed material and backups with narrowly scoped keys and access logs. Design an append-only, independently checkable commitment/outcome record, including abandoned and voided rounds. Version seed encoding and payout rules. Have an independent laboratory examine entropy, mapping and the code actually deployed.

## Authentication, sessions, rate limits, admin and audit

**Current state.** The arcade supports optional Ethiopian phone/password accounts with salted scrypt hashes, opaque expiring login sessions and HttpOnly, SameSite cookies. The login/register throttle is a per-process IP map. An HttpOnly guest cookie authenticates play across all four originals independently of phone login. The public wallet ID groups browser receipts. Possession of that ID alone grants no access to the API. Round replay records provide command-level evidence. Administrative procedures in the separate SaaS starter do not confer arcade roles. [Arcade HTTP handlers](../server/http.mjs) · [Starter procedures](../../../packages/api/orpc/procedures.ts)

**Missing and why it matters.** Phone-number entry is not ownership verification. Clearing a guest cookie creates a new identity. Auth throttling does not cover all game endpoints or multiple instances. There is no complete arcade operator permission model or tamper-evident staff activity history.

**How to build it.** Use verified named accounts with secure recovery, session revocation and step-up authentication. Apply shared, bounded rate limits to identities and endpoints. Require MFA and least privilege for staff. Split adjustments, approval and audit responsibilities. Record actor, target, reason, timestamps and correlation IDs in protected audit storage. Test revocation and access denial.

## Payments, webhooks, reconciliation and fraud

**Current state.** The arcade has no bank settlement, cash withdrawal rail or payment processor. The former test-credit deposit and withdrawal endpoints now return HTTP 410, including for signed-in requests. A signed-in Keno account can still spend its own previously issued credits. Its balance stays separate from the v2 wallet. The monorepo's Polar provider handles starter purchases and subscriptions. It does not fund arcade rounds. [Route and isolation tests](../server/http.test.mjs) · [Separate starter billing provider](../../../packages/payments/provider/polar/index.ts)

**Missing and why it matters.** A browser success screen cannot prove receipt of money. Duplicate events, reversals, disputes and payouts to an unverified destination can produce losses even when the game is fair.

**How an authorized operator would approach it.** First obtain legal clearance and written provider acceptance for the product and jurisdictions. Design separate pending, confirmed, reversed and disputed states, verify signed webhooks against original order, amount and currency, and deduplicate provider event IDs. Reconcile settlement batches and bank statements to the ledger. Require verified beneficiary ownership, velocity checks, separation of duties and human review for exceptions. Keep the public play-coin app disconnected. A payment provider's authorization is distinct from the operator's. [National Bank of Ethiopia directory](https://nbe.gov.et/payment-instrument-issuers-system-operators/)

## KYC, AML and age verification

**Current state.** Signup records a self-declaration of age 21 or older. Guests can use the demo. The reviewed arcade contains no independent identity or age check, sanctions screening, transaction monitoring or case management. [Signup form](../src/Account.jsx) · [Account persistence](../server/http.mjs)

**Missing and why it matters.** A checkbox and a phone number establish neither age nor identity. Eligibility, fraud prevention and financial-crime reporting require distinct evidence and an accountable reviewer.

**How to build it.** Obtain the applicable legal/customer-diligence policy from counsel. Define checks, escalation and retention before collecting documents. Use vetted identity/age verification, risk-based enhanced review, appropriate screening and ongoing monitoring; retain decision evidence with tight access controls. Define reporting, appeal and deletion processes. [FATF Recommendations](https://www.fatf-gafi.org/en/publications/Fatfrecommendations/Fatf-recommendations.html)

## Responsible gambling

**Current state.** The games use play coins, check arithmetic stake bounds and display round history. Stake bounds protect arithmetic and available balance. They do not enforce personal loss, time or spending limits. The arcade has no account-wide exclusion or cooling-off policy.

**Missing and why it matters.** A limit applied in the UI, on one device or within one game cannot protect a player across sessions and products. Easy guest recreation also defeats identity-based exclusion.

**How to build it.** Have counsel and responsible-gambling specialists define eligibility and controls. Check exclusion, time-outs, rolling limits and concurrent reservations at the server before accepting each wager. Define delayed limit increases and immediate tightening, session reminders, accessible help, reactivation review and rejection tests across devices. The following are examples from Great Britain; local counsel must establish Ethiopian requirements. [UK Gambling Commission financial limits](https://www.gamblingcommission.gov.uk/manual/remote-gambling-and-software-technical-standards/rts-12-financial-limits) · [Remote self-exclusion](https://www.gamblingcommission.gov.uk/licensees-and-businesses/lccp/condition/3-5-3-remote-sr-code)

## Security and operations

**Current state.** The API uses parameterized SQL, origin checks on browser writes and all v2 wallet/game requests, JSON/content-type and body-size validation, owner-scoped reads and integer amount bounds. SQLite uses WAL, full synchronous writes, and application-level authorization. SQLite has no PostgreSQL-style row-level security (RLS). [HTTP boundary](../server/http.mjs) · [Round ownership checks](../server/arcade-rounds.mjs)

**Missing and why it matters.** Process access can expose both the database and unrevealed seeds. There is no demonstrated production key-management, independent restore testing, distributed abuse controls, incident response or perimeter capacity testing for this arcade.

**How to build it.** Define trust boundaries and abuse cases; test ownership enforcement for every read, mutation and replay. Use secret management, encrypted backups, rotation, monitoring and restore drills. In a managed relational deployment restrict service accounts, add deny-by-default RLS where supported, and exercise it through ordinary roles. Use per-account and network velocity limits, challenge or review suspicious play, and redact seed secrets and personal data from routine logs.

## Legal and licensing

**Current state.** The user has stated that eat.bet has no operator licence. This codebase is a virtual-coin prototype. No evidence establishes that a real-money online Mines, Crash, Dice or Plinko product may be offered to the intended Ethiopian audience.

**Missing and why it matters.** Legal permission is a prerequisite the owner must resolve with a qualified Ethiopian gambling lawyer. The Ministry of Justice describes activities reserved or permitted under the lottery framework. A permit for another activity may have a different scope. [Ethiopian Ministry of Justice overview and statutory references](https://justice.gov.et/en/article/the-legal-framework-of-lottery-operations-in-ethiopia/)

**What to do.** Give counsel the four game rules, prize model, distribution channels, target territories, proposed operators and third-party contracts. Obtain a written determination on whether each offering is permitted, which authority and licences apply, and any restrictions on advertising, data, accounting and player protection. If the activity is unavailable for licensing, the real-money launch stops there. Code cannot resolve that question.

## Testing and return to player

**Current state.** Engine tests exercise deterministic vectors, unbiased mapping, payout arithmetic, terminal proof tampering, Crash deadlines and duplicate requests. The local server tests reconcile journal postings, race two SQLite writers and inject failures during stake and payout recording. HTTP tests cover retired money routes and isolation between guests, phone accounts and v1 rounds. Client integration tests exercise local tampering, lost replies, archived proofs and legacy round recovery. Run `npm test` from the casino app. [Ledger regression suite](../server/guest-wallet.test.mjs) · [HTTP tests](../server/http.test.mjs) · [Client/server recovery tests](../server/server-wallet-client.test.mjs)

The following reproducible sample uses one million rounds **per game**, 10 play coins per wager and a fixed public test key. Nonces run from 0 through 999,999. The four games use separate HMAC domains. Alternative Plinko risk levels share the same paths, and the three Crash targets share the same flights. Results within each group are paired. The interval is a nominal sampling estimate for each individual strategy. RTP is gross returned divided by total staked. [Simulation runner](../scripts/simulate-rtp.mjs) · [Engine tests](../server/arcade-rounds.test.mjs) · [Mines tests](../server/original-mines.test.mjs)

| Game and strategy | Theoretical RTP | Observed RTP | Nominal 95% half-width, percentage points |
|---|---:|---:|---:|
| Mines, 3 mines, cash out after 3 safe | 99.9661% | 99.9538% | 0.1376 |
| Dice, roll over 63 | 99.9740% | 99.9632% | 0.2557 |
| Plinko, low | 100% | 99.9648% | 0.0591 |
| Plinko, medium | 100% | 99.9586% | 0.1932 |
| Plinko, high | 100% | 100.1253% | 0.9359 |
| Crash, auto at 1.01× | 99.0196% | 98.9972% | 0.0276 |
| Crash, auto at 2.00× | 99.5025% | 99.4402% | 0.1960 |
| Crash, auto at 10.00× | 99.9001% | 99.7550% | 0.5873 |

Run `node scripts/simulate-rtp.mjs --rounds 1000000` in the casino app. House edge is 100% minus theoretical RTP for the stated strategy and stake. High-risk Plinko has a wider sampling interval because its rare edge bins pay more. At Crash the bust wins ties. Mines and Dice truncate fractional minor units. These effects explain why a blanket 100% RTP claim would be wrong.

**Missing and why it matters.** A seeded simulation can reveal mapping or payout errors. It cannot establish production entropy, operator integrity, custody or statutory certification.

**How to build assurance.** Retain reproducible reports and independent vectors for every released ruleset; compare observed and exact returns for strategies and boundary stakes. Exercise concurrent settlement, interrupted writes, recovery, peak load and restores. Obtain required independent testing for the actual jurisdiction. [Example of a regulator's testing strategy](https://www.gamblingcommission.gov.uk/strategy/testing-strategy-for-compliance-with-remote-gambling-and-software-technical/1-summary)

## Prioritized checklist

| Priority | Done in the play app | Missing before any real-money launch |
|---|---|---|
| P0 · Legal scope | Virtual-only product scope documented | Written legal determination and applicable operator, game and supplier approvals |
| P0 · Money and eligibility | Server-authoritative outcomes, balanced virtual transfers, atomic debits and settlement, replay protection and independently checkable round proofs | Verified customer identities, enforceable player protection, regulated custody, approved payment rails and reconciled statements |
| P1 · Operations | Scoped local sessions, input bounds and idempotent round actions | Staff controls, independent audit logs, controlled reversing entries and external financial reconciliation, secret rotation, abuse controls and incident response |
| P1 · Assurance | Published math, million-round simulations and local regression tests | Independent assessment of deployed binaries, reliable timing, failover, key custody and tested recovery under load |
