import { createHash } from "node:crypto";

export const BETA = "v1";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const PUBKEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export class DraftError extends Error {
  constructor(message) {
    super(message);
    this.name = "DraftError";
  }
}

function text(value, label, max) {
  const out = String(value ?? "").trim();
  if (!out || out.length > max) throw new DraftError(`${label} is required`);
  return out;
}

/** Draft mint terms for beta v1. No key, no signature, no receipt. */
export function draftLaunch(input = {}) {
  for (const key of ["secret", "seed", "privateKey", "mnemonic"]) {
    if (input[key]) throw new DraftError("launchpad does not accept a signing secret");
  }
  if (String(input.cluster || "mainnet-beta") !== "mainnet-beta") {
    throw new DraftError("launchpad drafts Solana mainnet only");
  }
  const name = text(input.name, "name", 32);
  const symbol = text(input.symbol, "symbol", 10).toUpperCase();
  if (!/^[A-Z][A-Z0-9]{1,9}$/.test(symbol)) throw new DraftError("symbol must be 2-10 letters or digits");
  const decimals = Number(input.decimals);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 9) throw new DraftError("decimals must be 0-9");
  const supply = Number(input.supply);
  if (!Number.isSafeInteger(supply) || supply < 1 || supply > 1_000_000_000_000) {
    throw new DraftError("supply must be a whole number from 1 to 1 trillion");
  }
  const payer = text(input.payer, "payer", 44);
  if (!PUBKEY.test(payer)) throw new DraftError("payer must be the owner public key");
  if (input.freezeAuthority) throw new DraftError("beta v1 does not set a freeze authority");
  if (input.mintAuthority && input.mintAuthority !== payer) {
    throw new DraftError("mint authority must be the paying owner");
  }

  const terms = {
    beta: BETA,
    cluster: "mainnet-beta",
    tokenProgram: TOKEN_PROGRAM,
    name,
    symbol,
    decimals,
    supply,
    mintAuthority: payer,
    freezeAuthority: null,
    payer,
    estimatedLamports: { rent: 1_461_600, signatures: 10_000 },
    note: "Estimate only. A simulation is not a receipt. The wallet must build and sign the mint.",
  };
  const message = JSON.stringify(terms);
  return {
    ...terms,
    unsigned: true,
    receipt: null,
    messageSha256: createHash("sha256").update(message).digest("hex"),
  };
}
