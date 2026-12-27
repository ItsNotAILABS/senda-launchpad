# senda-launchpad

Beta v1. A local devnet desk that drafts mint terms. The owner wallet signs. This service does not hold a key, and a draft is not a receipt.

The Vercel preview from Grok is an earlier beta. This repository is the dev environment for the public beta. It is not deployed here, and it does not launch on mainnet.

```powershell
npm test
npm run dev
```

The desk listens on `http://127.0.0.1:8090`. `GET /health` returns `{ "ok": true, "service": "senda-launchpad", "beta": "v1" }`. `POST /draft` takes `name`, `symbol`, `decimals`, `supply`, and the owner `payer` public key.

Senda, the trading desk, stays at `C:\Users\Medin\Senda` and runs with `npm run dev` on port 8080. Launchpad does not import it.

Raydium pools, liquidity locks, and $SENDA issuance are not in this beta. See `docs/WALLET-INTEGRATION.md`.
