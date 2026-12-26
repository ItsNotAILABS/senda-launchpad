# Launchpad — agent handoff (2026-12-25 CT)

**Purpose:** Preserve completed work so the model currently implementing Launchpad can review and integrate it without replacing, merging, or weakening its active build. This is a review-only branch; do not deploy it or use it as a new product.

## Canonical work and boundaries
- `main` was observed at `403c1d8ba390ac8e874038ec415202705e42b117`.
- `feat/devnet-launch-core` at `215e6e4101450aff19f5a096ca874aa92f103e4c`, and [`feat/devnet-rpc-preflight`](https://github.com/ItsNotAILABS/senda-launchpad/tree/feat/devnet-rpc-preflight) at `24fd6c14ba2eb902fac89c84320930c3187fad26`: standalone launch implementation and RPC preflight/reconciliation. 14 tests passed previously; the isolated Devnet mint was finalized at slot 535268071, [transaction receipt](https://explorer.solana.com/tx/4qEvXbHQfQ1w7TsWPK3f4qBGbpz5EDTBPp2du5TSegN5GzMUwWGsp3jw9eoZMDMez1BYHeffJ7cbCegvw32M6aUS?cluster=devnet). No mainnet execution.
- [`review/funds-meridian-public-receipts`](https://github.com/ItsNotAILABS/senda-launchpad/tree/review/funds-meridian-public-receipts) at `0989c65e08336c77d34c2065ebb45c7aca0d5597`: read-only funds preview and contract under `funds-preview/`. This handoff branches from that immutable commit. Existing files are byte-identical.
- [Protected Funds preview](https://senda-launchpad-funds-preview-q9itwbci1-q7qx6fvztq-9008.vercel.app/funds/) is separate from live Senda; do not redirect production. Fund Meridian is the existing paper account, not a new account; Alfredo controls subscription confirmation.
- The previous private adapter/wrapper ZIP was not recovered; its recorded SHA256 was `d5f18b9d03a591a2aea85ef76a6a72d6ff9f3c486a070b0dbb86a6aa1ce00ddd`. Do not imply the new fixture is that source.

## Preserved fault-injection work
`handoff/funds-one-shot/` contains the exact isolated fixture, tests, test result, review, and manifest. Run from that directory: `python -m unittest -v`. All 15 tests reran green on Dec 25 CT. The fixture's independent SQLite witness and loopback provider intentionally model lost acknowledgements and process loss; no credentials or real account access. It does not supply an execution backend, an exactly-once guarantee, a real subscription receipt, or a multi-purchase lifecycle. See REVIEW.md for precise limits.

## Collaboration protocol
1. The model with the functioning Launchpad owns its active branch. Identify that branch and commit before integration; this branch is evidence for selective reuse, not a competing deployment.
2. Preserve git ancestry and working product features; avoid duplicate repos, force pushes, merges to main without review, and cross-project wallet changes.
3. Use an independently checked provider receipt plus durable pending state for any actual subscription. Missing response or stale local backup must never cause a duplicate dispatch. Add the tests to the actual endpoint and certify the real receipt path before enabling.
4. Keep test credentials and account keys out of repo and agent-visible logs. Do not enable any external transaction, hosted charges, or public data access from this fixture.
5. Record each agent's branch, exact commit, changed paths, test command, verified result, and remaining deployment gate in its review. Preserve preexisting main and feature branches.
