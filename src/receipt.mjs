import { TOKEN_PROGRAM } from "./draft.mjs";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function encodeBase58(bytes) {
  const source = Buffer.from(bytes);
  let zeros = 0;
  while (zeros < source.length && source[zeros] === 0) zeros += 1;
  const digits = [0];
  for (let i = zeros; i < source.length; i += 1) {
    let carry = source[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  return "1".repeat(zeros) + digits.reverse().map((n) => ALPHABET[n]).join("");
}

export function readMintAccount(data) {
  const raw = Buffer.from(data, "base64");
  if (raw.length < 82) throw new Error("mint account is short");
  const authorityTag = raw.readUInt32LE(0);
  const supply = raw.readBigUInt64LE(36);
  const decimals = raw[44];
  const freezeTag = raw.readUInt32LE(46);
  return {
    mintAuthority: authorityTag === 0 ? null : encodeBase58(raw.subarray(4, 36)),
    supply,
    decimals,
    freezeAuthority: freezeTag === 0 ? null : encodeBase58(raw.subarray(50, 82)),
  };
}

/** A complete receipt exists only when the finalized mint matches the draft. */
export function reconcile(draft, account) {
  if (!account?.confirmed || account.err) {
    return { status: "pending", receipt: null, reason: "the mint is not finalized" };
  }
  if (account.cluster !== "mainnet-beta" || account.owner !== TOKEN_PROGRAM) {
    return { status: "rejected", receipt: null, reason: "only a mainnet token mint can complete" };
  }
  let mint;
  try {
    mint = readMintAccount(account.data);
  } catch {
    return { status: "pending", receipt: null, reason: "the mint account could not be read" };
  }
  const expected = BigInt(draft.supply) * 10n ** BigInt(draft.decimals);
  if (mint.mintAuthority !== draft.mintAuthority) {
    return { status: "rejected", receipt: null, reason: "mint authority does not match the draft" };
  }
  if (mint.freezeAuthority) {
    return { status: "rejected", receipt: null, reason: "a freeze authority was set" };
  }
  if (mint.decimals !== draft.decimals || mint.supply !== expected) {
    return { status: "rejected", receipt: null, reason: "supply or decimals do not match the draft" };
  }
  return {
    status: "complete",
    reason: null,
    receipt: {
      signature: account.signature,
      slot: account.slot,
      mint: account.mint,
      messageSha256: draft.messageSha256,
      supply: draft.supply,
      decimals: draft.decimals,
      mintAuthority: draft.mintAuthority,
      freezeAuthority: null,
    },
  };
}

export async function readMint(mint, signature, fetchImpl = fetch) {
  const call = async (method, params) => {
    const rpcUrl = (process.env.SENDA_SOLANA_RPC_URL || "").trim() || "https://api.mainnet-beta.solana.com";
    const response = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const body = await response.json();
    if (body.error) throw new Error(body.error.message || "mainnet rpc failed");
    return body.result;
  };
  const status = await call("getSignatureStatuses", [[signature], { searchTransactionHistory: true }]);
  const row = status?.value?.[0];
  const info = await call("getAccountInfo", [mint, { encoding: "base64", commitment: "finalized" }]);
  return {
    confirmed: row?.confirmationStatus === "finalized" && !row?.err,
    err: row?.err || null,
    cluster: "mainnet-beta",
    owner: info?.value?.owner || "",
    signature,
    slot: row?.slot ?? null,
    mint,
    data: info?.value?.data?.[0] || "",
  };
}
