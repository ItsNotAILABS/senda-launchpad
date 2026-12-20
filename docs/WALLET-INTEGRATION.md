# Senda Launchpad and Senda Wallet

Launchpad is a standalone service. Senda Wallet will expose it as a **Launch** panel. The existing Senda trading app is not a dependency for launching or signing.

## First release: isolated Solana Devnet

1. Draft basic mint terms. Display the network, token program, decimals, initial supply, mint authority, freeze authority and total estimated costs before any approval.
2. Build an unsigned transaction and simulate the exact message. A simulation is not an on-chain receipt.
3. Send that unsigned message to the Wallet panel. The wallet independently checks the cluster, program IDs, payer, instructions, authority changes and terms, then asks the owner to approve that exact message locally. Launchpad never receives seed material or a signing key.
4. Reconcile from the finalized chain transaction. An issuance receipt requires the signature, slot, mint and independently verified supply, authority configuration and recipient balance. A timeout is pending. Recover by the same signature before retrying; never report an unconfirmed mint as complete.

Raydium pools, actual liquidity locks, repository-backed claims and $SENDA issuance remain separate release gates. Do not use the existing mainnet-first LaunchLab helper as the default for this first release.

## Existing source, preserved in place

- [Senda Launch desk](https://github.com/ItsNotAILABS/Senda/blob/main/src/routes/launch.tsx) and [LaunchLab client](https://github.com/ItsNotAILABS/Senda/blob/main/src/lib/launch-market.ts). Source is present; a successful live launch was not verified for this standalone project.
- [Repository-backed launch extraction source](https://github.com/ItsNotAILABS/Senda/pull/82). This archived proposal has a public repository write-proof path; durable authorization and revocation still need work.
- [$SENDA issuance policy and offline rehearsal](https://github.com/ItsNotAILABS/Senda/pull/99). Offline tests are not evidence of a finalized mint.

## Status

This document defines the interface and acceptance gates. It does not claim a running service, funded mint, published pool, or mainnet launch.
