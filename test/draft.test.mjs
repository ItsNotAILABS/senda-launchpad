import assert from "node:assert/strict";
import test from "node:test";
import { draftLaunch } from "../src/draft.mjs";
import { createApp } from "../src/server.mjs";

const payer = "11111111111111111111111111111111";

test("a mainnet draft has no receipt and no freeze authority", () => {
  const draft = draftLaunch({ name: "North", symbol: "north", decimals: 6, supply: 1000, payer });
  assert.equal(draft.beta, "v1");
  assert.equal(draft.cluster, "mainnet-beta");
  assert.equal(draft.freezeAuthority, null);
  assert.equal(draft.mintAuthority, payer);
  assert.equal(draft.receipt, null);
  assert.equal(draft.unsigned, true);
  assert.equal(draft.messageSha256.length, 64);
});

test("devnet and secrets are refused", () => {
  assert.throws(() => draftLaunch({ name: "North", symbol: "NORTH", decimals: 6, supply: 1, payer, cluster: "devnet" }), /mainnet/);
  assert.throws(() => draftLaunch({ name: "North", symbol: "NORTH", decimals: 6, supply: 1, payer, seed: "no" }), /secret/);
  assert.throws(() => draftLaunch({ name: "North", symbol: "NORTH", decimals: 6, supply: 1, payer, freezeAuthority: payer }), /freeze/);
});

test("health answers beta v1", async () => {
  const server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/health`);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, "senda-launchpad");
    assert.equal(body.beta, "v1");
    assert.equal(body.cluster, "mainnet-beta");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
