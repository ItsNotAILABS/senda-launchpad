import assert from "node:assert/strict";
import test from "node:test";
import { draftLaunch } from "../src/draft.mjs";
import { encodeBase58, reconcile } from "../src/receipt.mjs";

const payerBytes = Buffer.alloc(32, 3);
const payer = encodeBase58(payerBytes);

function mintData({ supply, decimals, freeze = false }) {
  const raw = Buffer.alloc(82);
  raw.writeUInt32LE(1, 0);
  payerBytes.copy(raw, 4);
  raw.writeBigUInt64LE(BigInt(supply) * 10n ** BigInt(decimals), 36);
  raw[44] = decimals;
  raw[45] = 1;
  raw.writeUInt32LE(freeze ? 1 : 0, 46);
  if (freeze) payerBytes.copy(raw, 50);
  return raw.toString("base64");
}

function account(data, extra = {}) {
  return {
    confirmed: true,
    cluster: "mainnet-beta",
    owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    signature: "sig",
    slot: 10,
    mint: payer,
    data,
    ...extra,
  };
}

test("a matching finalized mint becomes a receipt", () => {
  const draft = draftLaunch({ name: "North", symbol: "NORTH", decimals: 6, supply: 1000, payer });
  const result = reconcile(draft, account(mintData({ supply: 1000, decimals: 6 })));
  assert.equal(result.status, "complete");
  assert.equal(result.receipt.freezeAuthority, null);
  assert.equal(result.receipt.messageSha256, draft.messageSha256);
});

test("an unfinalized or frozen mint is not complete", () => {
  const draft = draftLaunch({ name: "North", symbol: "NORTH", decimals: 6, supply: 1000, payer });
  assert.equal(reconcile(draft, account(mintData({ supply: 1000, decimals: 6 }), { confirmed: false })).status, "pending");
  assert.equal(reconcile(draft, account(mintData({ supply: 1000, decimals: 6, freeze: true }))).status, "rejected");
  assert.equal(reconcile(draft, account(mintData({ supply: 1000, decimals: 9 }))).status, "rejected");
});
