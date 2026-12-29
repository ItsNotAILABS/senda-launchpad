# Changelog

## 2026-12-29

- Added the shared Senda ecosystem map (ECOSYSTEM.md, senda.ecosystem.json, and senda.ecosystem.env.example) and a Senda ecosystem section in the README, linking every Senda repository and all Senda domains: senda.pocketnova.app, senda-ai.xyz, senda-ai.trade, and the Senda Agents build at senda-next.vercel.app.
- Receipt checks read the mainnet RPC from the shared SENDA_SOLANA_RPC_URL when it is set, and default to https://api.mainnet-beta.solana.com. The package description now says mainnet launch drafts.
- Updated the shared ecosystem map (ECOSYSTEM.md, senda.ecosystem.json, and the README ecosystem section) with the current products: the Senda main app and its preview at senda-next.vercel.app, the Senda V2 preview at senda-v2.vercel.app, the Senda Agent Kit and its Agent Desk at senda-agent-desk.vercel.app, Ferry at ferry.senda-ai.xyz with its QA repo ItsNotAILABS/ferry-qa, and Coffer at coffer.pocketnova.app.
- Documented how Senda main and the Agent Desk fit together: the Desk is the agent trading terminal and is planned to become the face of Senda's agent chat, Senda main covers everything beyond trading, and both run on one shared engine.
- Recorded two product rules: Senda features work without API keys, with keys as optional upgrades, and Senda targets Solana mainnet-beta, with devnet code in /devnet.
- Documentation only. Nothing was merged or deployed by this change.
