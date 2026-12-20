# Read-only Devnet adapter

`createDevnetLaunchRpc()` pins the official Devnet endpoint. `quoteLaunch` checks the genesis, reads rent and an exact message fee, simulates the same unsigned transaction without replacing its blockhash, then checks expiry and the total debit cap. The returned status is not a mint receipt. The wallet must review again and require local, explicit approval.

`reconcileLaunch` pulls status by the exact submitted signature, then reads the finalized transaction and mint with a slot floor. Pending and missing details remain unresolved. The verifier must independently match the receipt to the approved unsigned transaction, mint constraints and recipient balance. No sign, submit or generic RPC method is exposed.

Evidence: 14 local tests with fixture transports. The official RPC returned the expected Devnet genesis on a live read; no live funded simulation, submitted transaction or final on-chain mint was exercised.
