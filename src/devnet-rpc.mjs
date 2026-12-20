import { Transaction, PublicKey } from "@solana/web3.js";
import { ACCOUNT_SIZE, MINT_SIZE } from "@solana/spl-token";
import bs58 from "bs58";
import { DEVNET, DEVNET_GENESIS, prepareUnsignedLaunch, reviewUnsignedLaunch, verifyFinalizedLaunch } from "./launch.mjs";

export const DEVNET_RPC_URL = "https://api.devnet.solana.com";
const allowed = new Set([
  "getGenesisHash","getLatestBlockhash","getMinimumBalanceForRentExemption",
  "getFeeForMessage","getBlockHeight","isBlockhashValid","simulateTransaction",
  "getSignatureStatuses","getTransaction","getAccountInfo",
]);
const finalized = Object.freeze({commitment:"finalized"});
const fail = (code) => { throw new Error(code); };
const integer = (v,code,min=0) => Number.isSafeInteger(v) && v>=min ? v : fail(code);
function contextual(r, min=0) {
  const slot=integer(r?.context?.slot,"INVALID_RPC_CONTEXT");
  if(slot<min || !Object.hasOwn(r,"value"))fail("STALE_RPC_CONTEXT");
  return r;
}
function messageBase64(draft) {
  return Transaction.from(Buffer.from(draft.unsignedTransaction,"base64")).serializeMessage().toString("base64");
}
function expectedMint(value) {
  if(typeof value!=="string" || value.length<32 || value.length>44)fail("INVALID_MINT");
  let key;
  try{key=new PublicKey(value);}catch{fail("INVALID_MINT");}
  if(key.toBase58()!==value)fail("INVALID_MINT");
  return value;
}
function canonicalSignature(value) {
  if(typeof value!=="string" || value.length<64 || value.length>88)fail("INVALID_SIGNATURE");
  try {
    const bytes=bs58.decode(value);
    if(bytes.length===64&&bytes.some(Boolean)&&bs58.encode(bytes)===value)return value;
  } catch {}
  return fail("INVALID_SIGNATURE");
}

/** Read-only RPC. The only POSTs are allowlisted Solana JSON-RPC queries. */
export function createDevnetLaunchRpc({ fetchImpl = globalThis.fetch, timeoutMs=9000 } = {}) {
  if(typeof fetchImpl!=="function" || !Number.isSafeInteger(timeoutMs) || timeoutMs<1 || timeoutMs>15000)fail("INVALID_RPC_TRANSPORT");
  let nextId=0;
  async function rpc(method,params=[]) {
    if(!allowed.has(method))fail("RPC_METHOD_DENIED");
    const id=++nextId;
    const response=await fetchImpl(DEVNET_RPC_URL,{
      method:"POST",redirect:"error",credentials:"omit",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({jsonrpc:"2.0",id,method,params}),
      signal:AbortSignal.timeout(timeoutMs),
    });
    if(!response?.ok)fail("DEVNET_RPC_HTTP_ERROR");
    const reader=response.body?.getReader();
    if(!reader)fail("INVALID_RPC_BODY");
    const text=new TextDecoder();let bytes=0,body="";
    try{
      for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>262144){await reader.cancel();fail("RPC_BODY_LIMIT");}body+=text.decode(value,{stream:true});}
      body+=text.decode();
    }finally{reader.releaseLock();}
    let payload;
    try{payload=JSON.parse(body);}catch{fail("INVALID_RPC_BODY");}
    if(payload?.jsonrpc!=="2.0" || payload.id!==id || payload.error || !Object.hasOwn(payload,"result"))fail("DEVNET_RPC_ERROR");
    return payload.result;
  }
  async function verifyCluster() {
    const genesisHash=await rpc("getGenesisHash");
    if(genesisHash!==DEVNET_GENESIS)fail("DEVNET_REQUIRED");
    return genesisHash;
  }
  async function quoteLaunch(input,{maxDebitLamports}={}) {
    if(input?.cluster!==DEVNET)fail("DEVNET_REQUIRED");
    integer(maxDebitLamports,"INVALID_DEBIT_CAP",1);
    const genesisHash=await verifyCluster();
    const [latest,mintRentLamports,ataRentLamports]=await Promise.all([
      rpc("getLatestBlockhash",[finalized]).then(x=>contextual(x)),
      rpc("getMinimumBalanceForRentExemption",[MINT_SIZE,finalized]),
      rpc("getMinimumBalanceForRentExemption",[ACCOUNT_SIZE,finalized]),
    ]);
    const ctx={commitment:"finalized",minContextSlot:latest.context.slot};
    const {blockhash,lastValidBlockHeight}=latest.value??{};
    const network={genesisHash,blockhash,lastValidBlockHeight,mintRentLamports,ataRentLamports};
    // The first fee is a placeholder only until the same serialized message has a real quote.
    const provisional=prepareUnsignedLaunch(input,{...network,feeLamports:1});
    const fee=contextual(await rpc("getFeeForMessage",[messageBase64(provisional),ctx]),ctx.minContextSlot);
    const feeLamports=integer(fee.value,"FEE_UNAVAILABLE_OR_EXPIRED",1);
    const draft=prepareUnsignedLaunch(input,{...network,feeLamports});
    if(draft.messageSha256!==provisional.messageSha256)fail("FEE_MESSAGE_CHANGED");
    if(draft.estimatedDebitLamports>maxDebitLamports)fail("DEBIT_CAP_EXCEEDED");
    const afterFee={commitment:"finalized",minContextSlot:fee.context.slot};
    const sim=contextual(await rpc("simulateTransaction",[
      draft.unsignedTransaction,{...afterFee,encoding:"base64",sigVerify:false,replaceRecentBlockhash:false},
    ]),afterFee.minContextSlot);
    if(sim.value?.err!==null)fail("SIMULATION_REJECTED");
    const afterSim={commitment:"finalized",minContextSlot:sim.context.slot};
    const [currentBlockHeight,valid]=await Promise.all([
      rpc("getBlockHeight",[afterSim]),
      rpc("isBlockhashValid",[blockhash,afterSim]).then(x=>contextual(x,afterSim.minContextSlot)),
    ]);
    const reviewed=reviewUnsignedLaunch(draft,input,{
      ...network,feeLamports,maxDebitLamports,currentBlockHeight,
      blockhashValid:valid.value===true,
      simulation:{err:null,messageSha256:draft.messageSha256},
    });
    return Object.freeze({status:"SIMULATED_UNSIGNED_NOT_SUBMITTED",draft:reviewed,quoteSlot:fee.context.slot,simulationSlot:sim.context.slot,unitsConsumed:sim.value.unitsConsumed??null});
  }
  async function reconcileLaunch(expectation,signature) {
    if(expectation?.cluster!==DEVNET || expectation.genesisHash!==DEVNET_GENESIS)fail("DEVNET_REQUIRED");
    canonicalSignature(signature);
    expectedMint(expectation.mint);
    const genesisHash=await verifyCluster();
    const statuses=contextual(await rpc("getSignatureStatuses",[[signature],{searchTransactionHistory:true}]));
    if(!Array.isArray(statuses.value)||statuses.value.length!==1)fail("INVALID_SIGNATURE_STATUS");
    const [status]=statuses.value;
    if(status?.err!=null)return Object.freeze({status:"TRANSACTION_REJECTED",signature});
    if(status?.confirmationStatus!=="finalized")return Object.freeze({status:"NOT_FINALIZED",signature});
    const slot=integer(status.slot,"INVALID_SLOT",1);
    if(statuses.context.slot<slot)fail("STALE_RPC_CONTEXT");
    const transaction=await rpc("getTransaction",[signature,{encoding:"base64",commitment:"finalized",maxSupportedTransactionVersion:0}]);
    if(!transaction)return Object.freeze({status:"FINALIZED_DETAILS_NOT_AVAILABLE",signature});
    const observed=await rpc("getAccountInfo",[expectation.mint,{encoding:"base64",commitment:"finalized",minContextSlot:slot}]);
    const mintAccount={...contextual(observed,slot),pubkey:expectation.mint};
    return verifyFinalizedLaunch(expectation,{signature,genesisHash,status,transaction,mintAccount});
  }
  return Object.freeze({verifyCluster,quoteLaunch,reconcileLaunch});
}
