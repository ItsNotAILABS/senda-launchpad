# senda-launchpad

Beta v1. A mainnet desk that drafts mint terms. The owner wallet signs. This service does not hold a key, and a draft is not a receipt. Devnet is refused.

The Vercel preview from Grok is an earlier beta. This repository is the dev environment for the public beta. It drafts mainnet terms. It does not hold a key or submit the mint.

```powershell
npm test
npm run dev
```

The desk listens on `http://127.0.0.1:8090`. `GET /health` returns `{ "ok": true, "service": "senda-launchpad", "beta": "v1" }`. `POST /draft` takes `name`, `symbol`, `decimals`, `supply`, and the owner `payer` public key. `POST /receipt` reads the mint from Solana mainnet and returns `complete` only when that account matches the draft.

Pump.fun and Raydium LaunchLab show a market as soon as the buy lands, and the curve can keep a freeze or migration authority. This desk does not. A receipt stays pending until the finalized mainnet mint has the owner's authority, no freeze authority, and the drafted supply and decimals. That is the difference. It is not a larger pool, and it does not move a market cap.

Senda, the trading desk, stays at `C:\Users\Medin\Senda` and runs with `npm run dev` on port 8080. Launchpad does not import it. Senda Wallet reviews the same draft with `{"op":"launch","draft":...}` and does not sign it. Cyber DEX stays the Ethereum quote rail. It is not this launcher.

Raydium pools, liquidity locks, and $SENDA issuance are not in this beta. See `docs/WALLET-INTEGRATION.md`.
