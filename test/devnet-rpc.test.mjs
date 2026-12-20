import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { createDevnetLaunchRpc, DEVNET_RPC_URL } from "../src/devnet-rpc.mjs";
import { DEVNET_GENESIS } from "../src/launch.mjs";

const publicFixture=(v)=>Keypair.fromSeed(Uint8Array.from({length:32},()=>v)).publicKey.toBase58();
const input=Object.freeze({cluster:"devnet",payer:publicFixture(1),mint:publicFixture(2),recipient:publicFixture(3),decimals:2,supplyAtoms:"10000"});
const blockhash=publicFixture(4), signature=bs58.encode(Uint8Array.from({length:64},()=>5));
const ctx=(slot,value)=>({context:{slot},value});
function harness(overrides={}) {
 const calls=[];
 const defaults={
  getGenesisHash:()=>DEVNET_GENESIS,
  getLatestBlockhash:()=>ctx(100,{blockhash,lastValidBlockHeight:170}),
  getMinimumBalanceForRentExemption:()=>2000,
  getFeeForMessage:()=>ctx(101,10000),
  simulateTransaction:()=>ctx(102,{err:null,unitsConsumed:12000}),
  getBlockHeight:()=>155,
  isBlockhashValid:()=>ctx(103,true),
  getSignatureStatuses:()=>ctx(200,[null]),
 };
 const client=createDevnetLaunchRpc({fetchImpl:async(url,opts)=>{
  assert.equal(url,DEVNET_RPC_URL);
  assert.equal(opts.redirect,"error");assert.equal(opts.credentials,"omit");
  const {id,method,params}=JSON.parse(opts.body);calls.push({method,params});
  const handler=overrides[method]??defaults[method];assert.equal(typeof handler,"function",method);
  return Response.json({jsonrpc:"2.0",id,result:handler(params)});
 }});
 return {client,calls};
}
test("quotes only the exact unsigned transaction; checks network, fee and simulation slots",async()=>{
 const {client,calls}=harness();
 const out=await client.quoteLaunch(input,{maxDebitLamports:15000});
 assert.equal(out.status,"SIMULATED_UNSIGNED_NOT_SUBMITTED");
 assert.equal(out.draft.estimatedDebitLamports,14000);
 assert.equal(out.simulationSlot,102);
 const tx=Transaction.from(Buffer.from(out.draft.unsignedTransaction,"base64"));
 assert.equal(tx.signatures.length,2);
 assert.ok(tx.signatures.every(x=>x.signature===null));
 const fee=calls.find(c=>c.method==="getFeeForMessage");
 const sim=calls.find(c=>c.method==="simulateTransaction");
 assert.equal(fee.params[0],tx.serializeMessage().toString("base64"));
 assert.equal(sim.params[0],out.draft.unsignedTransaction);
 assert.deepEqual(sim.params[1],{commitment:"finalized",minContextSlot:101,encoding:"base64",sigVerify:false,replaceRecentBlockhash:false});
 assert.equal(calls.find(c=>c.method==="isBlockhashValid").params[1].minContextSlot,102);
 assert.ok(calls.every(c=>!/^send|^sign/.test(c.method)));
});
test("wrong genesis fails before any remaining RPC work",async()=>{
 const {client,calls}=harness({getGenesisHash:()=>"wrong"});
 await assert.rejects(client.quoteLaunch(input,{maxDebitLamports:20000}),/DEVNET_REQUIRED/);
 assert.deepEqual(calls.map(x=>x.method),["getGenesisHash"]);
});
test("missing fee, cap breach and stale simulation are not approvable",async()=>{
 for(const [overrides,cap,expected] of [
  [{getFeeForMessage:()=>ctx(101,null)},20000,/FEE_UNAVAILABLE/],
  [{},13000,/DEBIT_CAP_EXCEEDED/],
  [{simulateTransaction:()=>ctx(100,{err:null})},20000,/STALE_RPC_CONTEXT/],
  [{simulateTransaction:()=>ctx(102,{err:{InstructionError:[0,"failure"]}})},20000,/SIMULATION_REJECTED/],
  [{isBlockhashValid:()=>ctx(103,false)},20000,/BLOCKHASH_NOT_VERIFIED/],
  [{getBlockHeight:()=>171},20000,/EXPIRED_DRAFT/],
 ])await assert.rejects(harness(overrides).client.quoteLaunch(input,{maxDebitLamports:cap}),expected);
});
test("queries status by exact signature; unseen is not a failure or success",async()=>{
 const {client,calls}=harness();
 const {draft}=await client.quoteLaunch(input,{maxDebitLamports:20000});
 assert.deepEqual(await client.reconcileLaunch(draft,signature),{status:"NOT_FINALIZED",signature});
 assert.deepEqual(calls.at(-1).params,[[signature],{searchTransactionHistory:true}]);
 assert.ok(!calls.some(c=>c.method==="getTransaction"));
});
test("reports finalized-but-missing details without claiming a mint",async()=>{
 const {client,calls}=harness({
  getSignatureStatuses:()=>ctx(201,[{slot:200,confirmationStatus:"finalized",confirmations:null,err:null}]),
  getTransaction:()=>null,
 });
 const {draft}=await client.quoteLaunch(input,{maxDebitLamports:20000});
 assert.deepEqual(await client.reconcileLaunch(draft,signature),{status:"FINALIZED_DETAILS_NOT_AVAILABLE",signature});
 assert.ok(!calls.some(c=>c.method==="getAccountInfo"));
});
test("mismatched RPC envelope is rejected",async()=>{
 const client=createDevnetLaunchRpc({fetchImpl:async()=>Response.json({jsonrpc:"2.0",id:999,result:DEVNET_GENESIS})});
 await assert.rejects(client.verifyCluster(),/DEVNET_RPC_ERROR/);
});
