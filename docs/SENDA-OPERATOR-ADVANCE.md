# SENDA operator advancement

Status: PARTIAL / locally verified. No mint, deployed vesting program, funded
treasury, submitted signature, mainnet release, or liquidity is asserted.

## Boundaries

- Original 100M / five-allocation proposed policy and Rust vesting program
  imported from Senda review commit 3a3dd553a08a67c344f5080456d024d947c46648.
- Classic SPL mint, immutable metadata, no mint/freeze authority, fully
  funded program escrow, threshold treasury. All issuance instructions
  are in one transaction; treasury initialization is separate.
- The operator accepts public keys and externally signed transaction bytes;
  it does not load any key or pay automatically.
- Mainnet may be reviewed but CLI submission cannot target it.
- Review v2 requires exact-message fee, original blockhash, same finalized
  balance/fee/simulation slot, verified blockhash and explicit payer debit
  cap. A quote crossing slots fails closed. Do not reduce the cap to
  the mint-account rent alone: metadata, escrow, campaign, fee also cost SOL.
- Reconciliation requires finalized success, exact message and signatures,
  matching transaction slot, actual debit within the approved ceiling,
  and current program/treasury/mint/escrow state. The receipt is not an
  independent RPC attestation; rely on a trusted endpoint.
- Submission uses the exact signed bytes only. Journal is written and
  fsynced before sending. Preserve one journal path per reviewed signature;
  after timeout query the original signature, never substitute a fresh mint.
  A repeated signature is not an instruction to mint another token.
- Local files and review are not a wallet integration. Trust the separately
  reviewed manifest and wallet UI; do not sign a downloaded blob blindly.

## Run
```sh
npm ci
cd chain/treasury/operator
npm ci
npm test
export SENDA_LAUNCH_RPC='https://api.devnet.solana.com'
export SENDA_MAX_DEBIT_LAMPORTS=YOUR_APPROVED_INTEGER_CAP
node cli.mjs treasury manifest.json treasury-review.json
# Independent wallet verifies the manifest, amount, accounts, fee and exact
# transaction; exports complete signed transaction as canonical base64 text.
node cli.mjs submit-devnet manifest.json treasury-journal.json treasury-review.json signed-treasury.b64
node cli.mjs verify manifest.json treasury-receipt.json treasury-review.json ORIGINAL_SIGNATURE
# Once immutable approved vesting program and treasury are verified:
node cli.mjs launch manifest.json launch-review.json
```
Replace placeholders with independently verified parameters. The commands
above were not executed on a chain. The same submit/verify sequence applies
to launch, claims and treasury spends. Never fund a test address from
production keys. Review v1 is not accepted by the new submit/verify path.

## Release gates
1. Independent Rust/SBF build, program integration and economic invariant tests.
2. Verify deployed immutable program address and exact program byte digest.
3. Owner-approved beneficiaries, quorum, metadata, genesis timestamp, SOL cap.
4. Dedicated funded Devnet wallet and external signatures; verify treasury,
   full issuance, and eligible claims against actual finalized state.
5. Wallet UI with independently rendered exact terms, security audit, legal
   and owner review prior to any mainnet activation.

Local JS: 30 passing tests (including four new operator safety cases).
Rust/SBF build not verified in this environment.
