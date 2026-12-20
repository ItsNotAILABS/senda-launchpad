import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, PublicKey, SystemInstruction, Transaction } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, MINT_SIZE, MintLayout, AuthorityType,
  decodeInitializeMint2Instruction, decodeMintToCheckedInstruction, decodeSetAuthorityInstruction,
} from "@solana/spl-token";
import bs58 from "bs58";
import { DEVNET_GENESIS, prepareUnsignedLaunch, reviewUnsignedLaunch, verifyFinalizedLaunch } from "../src/launch.mjs";

const key = i => Keypair.fromSeed(new Uint8Array(32).fill(i));
const payer = key(1), mint = key(2), recipient = key(3);
const input = {cluster:"devnet",payer:payer.publicKey.toBase58(),mint:mint.publicKey.toBase58(),recipient:recipient.publicKey.toBase58(),decimals:6,supplyAtoms:"100000000000000"};
const network = {genesisHash:DEVNET_GENESIS,blockhash:key(4).publicKey.toBase58(),lastValidBlockHeight:301,mintRentLamports:1461600,ataRentLamports:2039280,feeLamports:10000};
const packet = prepareUnsignedLaunch(input, network);
const walletNetwork = { ...network, currentBlockHeight: 290, blockhashValid: true, maxDebitLamports: 4000000, simulation: {err:null,messageSha256:packet.messageSha256} };
const expected = reviewUnsignedLaunch(packet, input, walletNetwork);
const slot = 444;
function finalizedFixture() {
  const tx = Transaction.from(Buffer.from(expected.unsignedTransaction,"base64"));
  tx.sign(payer,mint); // deterministic throwaway fixtures only; never transmitted
  const accountIndex = tx.compileMessage().accountKeys.findIndex(k => k.toBase58() === expected.recipientAta);
  const mintBytes = Buffer.alloc(MINT_SIZE);
  MintLayout.encode({mintAuthorityOption:0,mintAuthority:PublicKey.default,supply:BigInt(input.supplyAtoms),decimals:input.decimals,isInitialized:true,freezeAuthorityOption:0,freezeAuthority:PublicKey.default},mintBytes);
  return {signature:bs58.encode(tx.signature),genesisHash:DEVNET_GENESIS,
    status:{slot,confirmations:null,confirmationStatus:"finalized",err:null},
    transaction:{slot,version:"legacy",transaction:[tx.serialize().toString("base64"),"base64"],meta:{err:null,fee:network.feeLamports,postTokenBalances:[{accountIndex,owner:input.recipient,mint:input.mint,programId:TOKEN_PROGRAM_ID.toBase58(),uiTokenAmount:{amount:input.supplyAtoms,decimals:input.decimals}}]}},
    mintAccount:{pubkey:expected.mint,context:{slot:slot+1},value:{owner:TOKEN_PROGRAM_ID.toBase58(),executable:false,data:[mintBytes.toString("base64"),"base64"]}},
  };
}

test("builds exactly five real SPL mint instructions with explicit fixed supply and local signers",()=>{
  const tx=Transaction.from(Buffer.from(packet.unsignedTransaction,"base64"));
  assert.equal(tx.instructions.length,5);
  assert.ok(tx.signatures.every(x=>x.signature===null));
  assert.deepEqual(tx.signatures.map(x=>x.publicKey.toBase58()),[input.payer,input.mint]);
  const create=SystemInstruction.decodeCreateAccount(tx.instructions[0]);
  assert.equal(create.lamports,network.mintRentLamports);
  assert.equal(create.space,MINT_SIZE);
  assert.ok(create.programId.equals(TOKEN_PROGRAM_ID));
  const init=decodeInitializeMint2Instruction(tx.instructions[1]);
  assert.equal(init.data.freezeAuthority,null);
  assert.ok(tx.instructions[2].programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID));
  const minted=decodeMintToCheckedInstruction(tx.instructions[3]);
  assert.equal(minted.data.amount,100000000000000n);
  assert.equal(minted.keys.destination.pubkey.toBase58(),packet.recipientAta);
  const revoke=decodeSetAuthorityInstruction(tx.instructions[4]);
  assert.equal(revoke.data.authorityType,AuthorityType.MintTokens);
  assert.equal(revoke.data.newAuthority,null);
});
test("refuses wrong network, malformed integer supply, overflow, and reused signer",()=>{
  assert.throws(()=>prepareUnsignedLaunch({...input,cluster:"mainnet-beta"},network),/DEVNET_REQUIRED/);
  assert.throws(()=>prepareUnsignedLaunch(input,{...network,genesisHash:"wrong"}),/DEVNET_REQUIRED/);
  for(const supplyAtoms of ["0","-1","01","2.5","18446744073709551616",1]){
    assert.throws(()=>prepareUnsignedLaunch({...input,supplyAtoms},network),/INVALID_SUPPLY/);
  }
  assert.throws(()=>prepareUnsignedLaunch({...input,mint:input.payer},network),/MINT_MUST_BE_INDEPENDENT/);
});
test("wallet compares the whole packet against its own review intent",()=>{
  for (const bad of [
    {...packet, recipient:input.payer},
    {...packet, feeLamports:network.feeLamports+1},
    {...packet, requiredSigners:[input.mint,input.payer]},
    {...packet, unsignedTransaction:finalizedFixture().transaction.transaction[0]},
  ]) assert.throws(()=>reviewUnsignedLaunch(bad,input,walletNetwork),/PACKET_MISMATCH/);
});
test("wallet refuses stale blockhash, unrelated/failed simulation, and exceeding spend cap",()=>{
  assert.throws(()=>reviewUnsignedLaunch(packet,input,{...walletNetwork,currentBlockHeight:302}),/EXPIRED_DRAFT/);
  assert.throws(()=>reviewUnsignedLaunch(packet,input,{...walletNetwork,blockhashValid:false}),/BLOCKHASH_NOT_VERIFIED/);
  assert.throws(()=>reviewUnsignedLaunch(packet,input,{...walletNetwork,simulation:{err:null,messageSha256:"0".repeat(64)}}),/SIMULATION_NOT_VERIFIED/);
  assert.throws(()=>reviewUnsignedLaunch(packet,input,{...walletNetwork,simulation:{err:{InstructionError:[1,"bad"]},messageSha256:packet.messageSha256}}),/SIMULATION_NOT_VERIFIED/);
  assert.throws(()=>reviewUnsignedLaunch(packet,input,{...walletNetwork,maxDebitLamports:1}),/DEBIT_CAP_EXCEEDED/);
});
test("finalized receipt binds signed transaction and mint state, without network",()=>{
  const evidence=finalizedFixture();
  const receipt=verifyFinalizedLaunch(expected,evidence);
  assert.equal(receipt.signature,evidence.signature);
  assert.equal(receipt.slot,slot);
  assert.equal(receipt.mintObservedSlot,slot+1);
  assert.equal(receipt.status,"FINALIZED");
  assert.equal(receipt.supplyAtoms,input.supplyAtoms);
  assert.equal(receipt.mintAuthority,null);
  assert.equal(receipt.recipientPostBalanceAtoms,input.supplyAtoms);
});
test("pending, rejected, mismatched-slot, and altered wire cannot become success",()=>{
  const a=finalizedFixture();
  for(const status of [null,{...a.status,confirmationStatus:"confirmed"},{...a.status,err:{InstructionError:[1,"bad"]}}]) {
    assert.throws(()=>verifyFinalizedLaunch(expected,{...a,status}),/NOT_FINALIZED_SUCCESS/);
  }
  assert.throws(()=>verifyFinalizedLaunch(expected,{...a,status:{...a.status,slot:1}}),/TRANSACTION_MISMATCH/);
  const altered = Buffer.from(a.transaction.transaction[0],"base64");
  altered[1] ^= 1;
  assert.throws(()=>verifyFinalizedLaunch(expected,{...a,transaction:{...a.transaction,transaction:[altered.toString("base64"),"base64"]}}),/TRANSACTION_MISMATCH/);
});
test("receipt refuses substituted mint, stale mint read, fees, and reviewed terms",()=>{
  const a=finalizedFixture();
  assert.throws(()=>verifyFinalizedLaunch(expected,{...a,mintAccount:{...a.mintAccount,pubkey:input.recipient}}),/MINT_OBSERVATION_MISMATCH/);
  assert.throws(()=>verifyFinalizedLaunch(expected,{...a,mintAccount:{...a.mintAccount,context:{slot:slot-1}}}),/MINT_OBSERVATION_MISMATCH/);
  assert.throws(()=>verifyFinalizedLaunch(expected,{...a,transaction:{...a.transaction,meta:{...a.transaction.meta,fee:999999}}}),/FEE_MISMATCH/);
  assert.throws(()=>verifyFinalizedLaunch({...expected,supplyAtoms:"1"},a),/REVIEW_RECORD_MISMATCH/);
  const altered=Buffer.from(a.mintAccount.value.data[0],"base64");
  altered[0]=1; // mint authority re-enabled in reported state
  assert.throws(()=>verifyFinalizedLaunch(expected,{...a,mintAccount:{...a.mintAccount,value:{...a.mintAccount.value,data:[altered.toString("base64"),"base64"]}}}),/MINT_OBSERVATION_MISMATCH/);
});


test("receipt requires the exact finalized recipient ATA, owner, mint and raw post-balance",()=>{
  const a=finalizedFixture(), t=a.transaction, b=t.meta.postTokenBalances[0];
  const changes = [
    undefined, [], [b,b], [{...b,accountIndex:b.accountIndex+1}], [{...b,owner:input.payer}],
    [{...b,mint:input.recipient}], [{...b,programId:input.payer}],
    [{...b,uiTokenAmount:{...b.uiTokenAmount,amount:"9"}}],
    [{...b,uiTokenAmount:{...b.uiTokenAmount,decimals:9}}],
  ];
  for (const postTokenBalances of changes) {
    const evidence={...a,transaction:{...t,meta:{...t.meta,postTokenBalances}}};
    assert.throws(()=>verifyFinalizedLaunch(expected,evidence),/RECIPIENT_BALANCE_MISMATCH/);
  }
});
