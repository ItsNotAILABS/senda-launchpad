# Senda Launchpad

A separate Solana issuance project for the **Launch** panel in Senda Wallet. It does not run or modify the live Senda trading app. The wallet retains signing authority; the Launchpad receives public details only.

**Current status: offline Devnet-oriented core.** It builds a real unsigned SPL transaction and verifies supplied transaction and mint evidence. Tests sign with deterministic throwaway keys and fabricate RPC-shaped fixtures to exercise the verifier. No actual Devnet submission, hosted API, wallet integration, or live mint has been verified. Do not use real keys, submit transactions with this release, or fund the test addresses.

## What works locally

- Builds one classic SPL transaction: create mint account, initialize without freeze authority, create recipient ATA, issue the exact integer supply, and revoke mint authority. No transfer, priority fee instruction, registry, liquidity pool, optional rebalance, or follow-up transaction.
- Requires an independent Wallet review against locally confirmed payer, mint, recipient, decimals, amount and transaction bytes. Allows only Devnet, a valid unexpired blockhash, exact-message successful simulation evidence, and a bounded estimated debit.
- Checks a finalized status against the exact serialized transaction, both required signatures and fee, and requires exact finalized recipient ATA post-balance metadata (owner, mint, program, amount and decimals). Separately checks the classic SPL mint account's owner, mint address, slot, supply, decimals and revoked mint/freeze authorities. A sent signature, pending status, or local hash cannot become a receipt.
- Accepts only whole positive u64 atom strings. Token names, symbols, metadata and repository terms are **not** written by this builder.

## Local checks

```sh
npm ci
npm test
```

Node 22+. No account, environment variables, secrets, faucet, network call, or real signing is needed for tests after dependency installation.

## Wallet / Launchpad boundary

The initial pilot is designed as a developer review flow, not an autonomous launch:

1. The user enters recipient, exact supply and decimals. Wallet locally reserves a fresh mint **public address** and keeps the temporary mint signer private; neither keypair leaves the signing device. Distinct payer and mint signatures are required.
2. Prepare an unsigned, fixed-instruction packet from trusted **Devnet** network facts. Pin the genesis hash and use the same observed mint/ATA rent, blockhash, fee and expiry in review. Obtain the fee for the exact message; simulation must be performed on the original blockhash, must not claim signature verification, and must not substitute a different message. A hash in the simulation evidence must be computed from those exact local packet bytes. No demo data from the Launchpad counts as RPC evidence.
3. Wallet independently rebuilds against the values the user sees and a locally enforced debit cap. Keep the canonical review privately and let the user decline or re-review after expiry. Future signing must approve the specific reviewed message and never blindly sign an uploaded transaction.
4. Submission is not implemented here. Before adding it, journal the exact reviewed bytes and signature with replay-safe identity, use scoped trusted Devnet transport, and reconcile that signature rather than rebuilding or reminting after an unknown response.
5. Receipt verification consumes results of `getSignatureStatuses` (for the requested transaction ID), `getTransaction` with finalized/base64 configuration, and `getAccountInfo` with finalized/base64 configuration and a mint observation at least as recent as the transaction. `mintAccount.pubkey` must be attached by the trusted reader from the *requested address*; it is not a field the endpoint returns. Pass the independently pinned genesis hash. Verify against the review stored in the Wallet, not a server response substituted for it. Missing evidence remains pending. If the current supply has already changed since the issuance (for example by a later burn), this V1 verifier returns no receipt; it does not infer what changed.

The Devnet genesis identifier matches the [Solana SDK cluster definition](https://github.com/solana-labs/solana/blob/master/sdk/src/genesis_config.rs).

Relevant interfaces are the official Solana [getTransaction](https://solana.com/developers/docs/rpc/http/gettransaction), [getSignatureStatuses](https://solana.com/developers/docs/rpc/http/getsignaturestatuses), and [getAccountInfo](https://solana.com/developers/docs/rpc/http/getaccountinfo) result formats. This Node package has no RPC client or signer and is not a browser extension or Wallet Standard integration.

## Before any Devnet pilot

Add trusted read/submit clients, authenticate creator and bind the repo key/terms if offering repository assets, implement durable journaling and release-safe verification. Exercise refusal, timeout/retry/recovery and an explicitly approved funded Devnet round trip with a dedicated test payer. Add independently reviewed browser/mobile transaction rendering before wiring the Wallet panel.

Live issuance, metadata registration, repository/Kiln authorization, custody and vesting, liquidity/LaunchLab, and the proposed **$SENDA** policy are separate work. No project token rights or fundraising terms are implied by minting a token. Prior work lives in [Senda’s archived Ventures extraction](https://github.com/ItsNotAILABS/Senda/pull/82) and [proposed $SENDA policy](https://github.com/ItsNotAILABS/Senda/pull/99); do not merge those onto the trading app by importing this repository.

## $SENDA fixed-issuance operator (separate from the generic launchpad pilot)

Imported the original proposed policy and immutable vesting program from
Senda's dedicated review branch, without changing the trading application.
See [tokenomics](docs/SENDA_TOKENOMICS.md) and
[operator workflow](chain/treasury/README.md). This is a proposed fixed
100,000,000 SENDA supply (6 decimals), deposited into vesting custody at
issuance, with 10 million initially eligible and 90 million time-locked.
Eligibility is not circulating supply.

The separate operator now enforces exact-blockhash simulation, a payer
lamport debit ceiling, external wallet signatures, a durable submission journal,
and strict finalized transaction reconciliation. The generic pilot remains
read-only; the new submission path is explicitly Devnet only. See
[release gates](docs/SENDA-OPERATOR-ADVANCE.md).
