import { createHash, timingSafeEqual } from "node:crypto";
import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  AuthorityType, MINT_SIZE, MintLayout, TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction, createInitializeMint2Instruction,
  createMintToCheckedInstruction, createSetAuthorityInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import bs58 from "bs58";

export const DEVNET = "devnet";
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const U64_MAX = 18446744073709551615n;
const WIRE_LIMIT = 1232;
const REVIEW_VERSION = 1;

const fail = (code) => { throw new Error(code); };
function natural(x, label, min = 0) {
  if (typeof x !== "number" || !Number.isSafeInteger(x) || x < min) fail(label);
  return x;
}
function pubkey(x, code, signer = false) {
  if (typeof x !== "string" || x.length < 32 || x.length > 44) fail(code);
  let k;
  try { k = new PublicKey(x); } catch { fail(code); }
  if (k.toBase58() !== x || (signer && !PublicKey.isOnCurve(k.toBytes()))) fail(code);
  return k;
}
function signatureBytes(x) {
  if (typeof x !== "string" || x.length < 64 || x.length > 88) fail("INVALID_SIGNATURE");
  let b;
  try { b = Buffer.from(bs58.decode(x)); } catch { fail("INVALID_SIGNATURE"); }
  if (b.length !== 64 || !b.some(Boolean) || bs58.encode(b) !== x) fail("INVALID_SIGNATURE");
  return b;
}
function wireBytes(b64, cap = WIRE_LIMIT) {
  if (typeof b64 !== "string" || !b64.length || b64.length > Math.ceil(cap/3)*4) fail("INVALID_WIRE");
  const b = Buffer.from(b64, "base64");
  if (!b.length || b.length > cap || b.toString("base64") !== b64) fail("INVALID_WIRE");
  return b;
}
const equal = (a,b) => a.length === b.length && timingSafeEqual(a,b);
const hash = (x) => createHash("sha256").update(x).digest("hex");

/** Prepare a single standard SPL Devnet transaction; no signing, RPC, upload or broadcast. */
export function prepareUnsignedLaunch(input, network) {
  if (input?.cluster !== DEVNET || network?.genesisHash !== DEVNET_GENESIS) fail("DEVNET_REQUIRED");
  const payer = pubkey(input.payer, "INVALID_PAYER", true);
  const newMint = pubkey(input.mint, "INVALID_MINT", true);
  const recipient = pubkey(input.recipient, "INVALID_RECIPIENT", true);
  if (newMint.equals(payer) || newMint.equals(recipient)) fail("MINT_MUST_BE_INDEPENDENT");
  if (!Number.isInteger(input.decimals) || input.decimals < 0 || input.decimals > 9) fail("INVALID_DECIMALS");
  if (typeof input.supplyAtoms !== "string" || !/^[1-9][0-9]{0,19}$/.test(input.supplyAtoms)) fail("INVALID_SUPPLY");
  const supply = BigInt(input.supplyAtoms);
  if (supply > U64_MAX) fail("INVALID_SUPPLY");
  const blockhash = pubkey(network.blockhash, "INVALID_BLOCKHASH");
  const lastValidBlockHeight = natural(network.lastValidBlockHeight, "INVALID_EXPIRY", 1);
  const mintRentLamports = natural(network.mintRentLamports, "INVALID_MINT_RENT", 1);
  const ataRentLamports = natural(network.ataRentLamports, "INVALID_ATA_RENT", 1);
  const feeLamports = natural(network.feeLamports, "INVALID_FEE", 1);
  const estimatedDebitLamports = natural(mintRentLamports + ataRentLamports + feeLamports, "INVALID_ESTIMATED_DEBIT", 1);
  const recipientAta = getAssociatedTokenAddressSync(newMint, recipient);
  const tx = new Transaction({feePayer: payer, blockhash: blockhash.toBase58(), lastValidBlockHeight}).add(
    SystemProgram.createAccount({
      fromPubkey: payer, newAccountPubkey: newMint,
      space: MINT_SIZE, lamports: mintRentLamports, programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeMint2Instruction(newMint, input.decimals, payer, null),
    createAssociatedTokenAccountInstruction(payer, recipientAta, recipient, newMint),
    createMintToCheckedInstruction(newMint, recipientAta, payer, supply, input.decimals),
    createSetAuthorityInstruction(newMint, payer, AuthorityType.MintTokens, null),
  );
  const wire = tx.serialize({requireAllSignatures:false, verifySignatures:false});
  if (wire.length > WIRE_LIMIT) fail("INVALID_WIRE");
  return Object.freeze({
    version: REVIEW_VERSION, cluster: DEVNET, genesisHash: DEVNET_GENESIS,
    payer: payer.toBase58(), mint: newMint.toBase58(), recipient: recipient.toBase58(),
    recipientAta: recipientAta.toBase58(), tokenProgram: TOKEN_PROGRAM_ID.toBase58(),
    decimals: input.decimals, supplyAtoms: input.supplyAtoms,
    mintAuthorityAfter: null, freezeAuthorityAfter: null,
    requiredSigners: Object.freeze([payer.toBase58(), newMint.toBase58()]),
    blockhash: blockhash.toBase58(), lastValidBlockHeight,
    mintRentLamports, ataRentLamports, feeLamports, estimatedDebitLamports,
    messageSha256: hash(tx.serializeMessage()),
    unsignedTransaction: wire.toString("base64"),
  });
}

/** The Wallet must independently rebuild from its own inputs and fresh network facts. */
export function reviewUnsignedLaunch(packet, approvedInput, walletNetwork) {
  const expected = prepareUnsignedLaunch(approvedInput, walletNetwork);
  if (natural(walletNetwork.currentBlockHeight, "INVALID_BLOCK_HEIGHT") > expected.lastValidBlockHeight) fail("EXPIRED_DRAFT");
  if (walletNetwork.blockhashValid !== true) fail("BLOCKHASH_NOT_VERIFIED");
  if (walletNetwork.simulation?.err !== null || walletNetwork.simulation?.messageSha256 !== expected.messageSha256) fail("SIMULATION_NOT_VERIFIED");
  if (expected.estimatedDebitLamports > natural(walletNetwork.maxDebitLamports, "INVALID_DEBIT_CAP", 1)) fail("DEBIT_CAP_EXCEEDED");
  if (!packet || typeof packet !== "object" || Array.isArray(packet) ||
      Object.keys(packet).length !== Object.keys(expected).length) fail("PACKET_MISMATCH");
  for (const key of Object.keys(expected)) {
    if (key === "requiredSigners") {
      if (!Array.isArray(packet[key]) || packet[key].length !== 2 || packet[key].some((x,i) => x !== expected[key][i])) fail("PACKET_MISMATCH");
    } else if (packet[key] !== expected[key]) fail("PACKET_MISMATCH");
  }
  return expected;
}

/**
 * Verify JSON-RPC RESULT values read for this signature and mint at finalized.
 * Caller must obtain them from a trusted independent Devnet RPC; fixture inputs
 * are not external or on-chain evidence. This function never calls RPC.
 */
export function verifyFinalizedLaunch(expectation, {signature, genesisHash, status, transaction, mintAccount} = {}) {
  if (expectation?.version !== REVIEW_VERSION || expectation?.cluster !== DEVNET ||
      expectation?.genesisHash !== DEVNET_GENESIS || genesisHash !== DEVNET_GENESIS) fail("DEVNET_REQUIRED");
  const reconstructed = prepareUnsignedLaunch(expectation, expectation);
  for (const key of ["messageSha256", "unsignedTransaction", "recipientAta", "tokenProgram", "estimatedDebitLamports"]) {
    if (reconstructed[key] !== expectation[key]) fail("REVIEW_RECORD_MISMATCH");
  }
  const signatureRaw = signatureBytes(signature);
  if (!status || status.confirmationStatus !== "finalized" || status.confirmations !== null || status.err !== null ||
      !transaction || transaction.meta?.err !== null) fail("NOT_FINALIZED_SUCCESS");
  const slot = natural(transaction.slot, "INVALID_SLOT", 1);
  if (status.slot !== slot || (transaction.version !== undefined && transaction.version !== "legacy")) fail("TRANSACTION_MISMATCH");
  if (!Array.isArray(transaction.transaction) || transaction.transaction.length !== 2 || transaction.transaction[1] !== "base64") fail("INVALID_WIRE");
  const raw = wireBytes(transaction.transaction[0]);
  const expectedRaw = wireBytes(expectation.unsignedTransaction);
  let tx, expectedTx;
  try { tx = Transaction.from(raw); expectedTx = Transaction.from(expectedRaw); } catch { fail("INVALID_WIRE"); }
  if (!equal(tx.serializeMessage(), expectedTx.serializeMessage()) ||
      hash(tx.serializeMessage()) !== expectation.messageSha256 ||
      tx.feePayer?.toBase58() !== expectation.payer || tx.signatures.length !== 2 ||
      tx.signatures[0].publicKey.toBase58() !== expectation.payer ||
      tx.signatures[1].publicKey.toBase58() !== expectation.mint ||
      !tx.signature || !equal(tx.signature, signatureRaw) || !tx.verifySignatures() ||
      !equal(raw, tx.serialize())) fail("TRANSACTION_MISMATCH");
  const ataIndex = tx.compileMessage().accountKeys.findIndex(k => k.toBase58() === expectation.recipientAta);
  const tokenBalances = transaction.meta.postTokenBalances;
  if (ataIndex < 0 || !Array.isArray(tokenBalances)) fail("RECIPIENT_BALANCE_MISMATCH");
  const ataBalances = tokenBalances.filter(row => row?.accountIndex === ataIndex);
  if (ataBalances.length !== 1) fail("RECIPIENT_BALANCE_MISMATCH");
  const recipientBalance = ataBalances[0];
  if (recipientBalance.mint !== expectation.mint || recipientBalance.owner !== expectation.recipient ||
      recipientBalance.programId !== TOKEN_PROGRAM_ID.toBase58() ||
      recipientBalance.uiTokenAmount?.amount !== expectation.supplyAtoms ||
      recipientBalance.uiTokenAmount?.decimals !== expectation.decimals) fail("RECIPIENT_BALANCE_MISMATCH");
  const feeLamports = natural(transaction.meta.fee, "INVALID_FEE", 1);
  if (feeLamports !== expectation.feeLamports) fail("FEE_MISMATCH");
  if (mintAccount?.pubkey !== expectation.mint || !mintAccount.value ||
      mintAccount.value.owner !== TOKEN_PROGRAM_ID.toBase58() || mintAccount.value.executable !== false ||
      natural(mintAccount.context?.slot, "INVALID_MINT_SLOT", 1) < slot ||
      !Array.isArray(mintAccount.value.data) || mintAccount.value.data[1] !== "base64") fail("MINT_OBSERVATION_MISMATCH");
  const mintRaw = wireBytes(mintAccount.value.data[0], MINT_SIZE);
  if (mintRaw.length !== MINT_SIZE) fail("MINT_OBSERVATION_MISMATCH");
  const mint = MintLayout.decode(mintRaw);
  if (!mint.isInitialized || mint.mintAuthorityOption !== 0 || mint.freezeAuthorityOption !== 0 ||
      mint.decimals !== expectation.decimals || mint.supply.toString() !== expectation.supplyAtoms) fail("MINT_OBSERVATION_MISMATCH");
  return Object.freeze({
    version: REVIEW_VERSION, cluster: DEVNET, genesisHash, status: "FINALIZED", signature, slot,
    mintObservedSlot: mintAccount.context.slot, messageSha256: expectation.messageSha256,
    payer: expectation.payer, mint: expectation.mint, recipient: expectation.recipient, recipientAta: expectation.recipientAta,
    decimals: expectation.decimals, supplyAtoms: expectation.supplyAtoms,
    feeLamports, recipientPostBalanceAtoms: recipientBalance.uiTokenAmount.amount, mintAuthority: null, freezeAuthority: null,
  });
}
