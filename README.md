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

## Senda ecosystem

This repository is part of the Senda ecosystem on Solana mainnet-beta. The full map of every Senda repository, how they connect, the shared addresses, and the agent endpoints is in [ECOSYSTEM.md](./ECOSYSTEM.md), with a machine-readable copy in [senda.ecosystem.json](./senda.ecosystem.json).

- Live app: [senda.pocketnova.app](https://senda.pocketnova.app) · [senda-ai.xyz](https://senda-ai.xyz) · [senda-ai.trade](https://senda-ai.trade)
- Senda Agents (new Vercel build): [senda-next.vercel.app/agents](https://senda-next.vercel.app/agents)
- Repositories: [Senda](https://github.com/ItsNotAILABS/Senda) · [Agent Kit](https://github.com/ItsNotAILABS/senda-agent-kit) · [Agent Payments](https://github.com/ItsNotAILABS/senda-agent-payments) · [Senda Wallet](https://github.com/ItsNotAILABS/senda-wallet) · [Launchpad](https://github.com/ItsNotAILABS/senda-launchpad) · [Senda V2](https://github.com/FreddyCreates/senda-v2) · [AIFX API](https://github.com/FreddyCreates/aifx-senda-api) · [Agent Payments launch page](https://github.com/FreddyCreates/senda-agent-payments) · [Senda-AgentKit](https://github.com/FreddyCreates/Senda-AgentKit) · [sendapay](https://github.com/FreddyCreates/sendapay) · [Senda Liquify](https://github.com/FreddyCreates/Senda-Liquify-)
- X: [@senda_ai](https://x.com/senda_ai) · [@ItsnotAILabs](https://x.com/ItsnotAILabs)
- Senda preview: [senda-next.vercel.app](https://senda-next.vercel.app) · Senda V2 preview: [senda-v2.vercel.app](https://senda-v2.vercel.app)
- Agent Desk (agent trading terminal, Senda Agent Kit): [senda-agent-desk.vercel.app](https://senda-agent-desk.vercel.app)
- Ferry (cross-chain routing): [ferry.senda-ai.xyz](https://ferry.senda-ai.xyz) · Coffer: [coffer.pocketnova.app](https://coffer.pocketnova.app)
- Rules: Senda features work without API keys (keys are optional upgrades); mainnet-beta only, with devnet code in `/devnet`. See [ECOSYSTEM.md](./ECOSYSTEM.md).
