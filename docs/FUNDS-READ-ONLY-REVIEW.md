# Launchpad Funds: review build

The original [Funds preview](https://senda-launchpad-funds-preview.vercel.app/funds/) is a static deployment. Its snapshot is dated December 20, 2026, and its private status endpoint returned HTTP 404. This review restores that preview's source into the standalone repo and adds only a server-side public read. Funds activity belongs to **Fund Meridian `pa_27bme35r`**; no replacement account is created.

- Current public cash, equity, allocation, order count and receipts come from the pinned public Paper Arena account endpoint. The fetch timestamp is not a market-price timestamp or runner heartbeat.
- The public catalog stays separately dated. HTTP errors, invalid profiles and mismatched identities make current activity unavailable; the explicitly dated balance snapshot is fallback only. A zero count is displayed only if verified by Paper Arena.
- Private access, review, subscribe, redeem, runner execution and any real-money action are not served by this review build. No headers or credentials supplied by the browser are sent to Arena. Do not infer account access from a public profile or an open listing.
- Deployment is not applied here. For isolated preview review, the Vercel root is `funds-preview` with framework preset Other. Run `npm test` there. Leave production and the token launcher untouched.

Unlocking subscriptions is a separate release: verify account ownership through a secure backend, verify a paper allocation receipt against the original Arena account, and prove duplicate-safe reconciliation after ambiguous timeouts before enabling writes.
