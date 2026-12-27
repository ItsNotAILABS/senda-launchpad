// Exact-message review and externally signed devnet submission primitives.
import {createHash, timingSafeEqual} from 'node:crypto';
import {Transaction, VersionedTransaction} from '@solana/web3.js';
import {SENDA_POLICY} from '../../../src/lib/senda-tokenomics.mjs';
import {NETWORKS, messageHash} from './launch.mjs';
import {open,readFile} from 'node:fs/promises';
import {dirname} from 'node:path';
const require=(v,msg)=>{if(!v)throw Error(msg)};
const integer=(v,label,min=0)=>{require(Number.isSafeInteger(v)&&v>=min,'Invalid '+label);return v};
const same=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export function manifestDigest(m){
 const key=x=>x.toBase58();
 return messageHash(Buffer.from(canonical({policy:SENDA_POLICY,network:m.network,programDataSha256:m.programDataSha256,genesisUnix:m.genesisUnix,metadataUri:m.metadataUri,treasuryThreshold:m.treasuryThreshold,payer:key(m.payer),mint:key(m.mint),program:key(m.program),beneficiaries:m.beneficiaries.map(key),signers:m.signers.map(key)})));
}
export function debit(meta,requiredCap){
 const pre=integer(meta.preBalances?.[0],'payer prebalance'),post=integer(meta.postBalances?.[0],'payer postbalance'),fee=integer(meta.fee,'fee',1),cap=integer(requiredCap,'debit cap',1);
 require(pre>=post&&pre-post>=fee&&pre-post<=cap,'Debit outside approved cap');return pre-post;
}
export async function exactQuote(c,tx,m,block,maxDebitLamports){
 const cap=integer(maxDebitLamports,'debit cap',1);
 require(await c.getGenesisHash()===NETWORKS[m.network],'RPC cluster mismatch');
 require(tx.recentBlockhash===block.blockhash&&tx.feePayer.equals(m.payer),'Wrong message');
 require(tx.signatures.every(s=>!s.signature),'Quote must be unsigned');
 const message=tx.compileMessage(),messageSha256=messageHash(tx.serializeMessage());
 const balance=await c.getBalanceAndContext(m.payer,'finalized');
 const fee=await c.getFeeForMessage(message,'finalized');
 require(fee.context.slot>=balance.context.slot&&Number.isSafeInteger(fee.value)&&fee.value>0,'Fee unavailable');
 const sim=await c.simulateTransaction(new VersionedTransaction(message),{commitment:'finalized',sigVerify:false,replaceRecentBlockhash:false,minContextSlot:balance.context.slot,accounts:{encoding:'base64',addresses:[m.payer.toBase58()]}});
 require(sim.value.err===null,'Simulation failed: '+JSON.stringify(sim.value.err));
 require(sim.context.slot===balance.context.slot&&fee.context.slot===balance.context.slot,'Quote crossed finalized slots; retry review');
 const post=sim.value.accounts?.[0];require(post,'Missing simulated payer');
 const simulatedDebitLamports=debit({preBalances:[balance.value],postBalances:[post.lamports],fee:fee.value},cap);
 require(await c.getBlockHeight('finalized')<=block.lastValidBlockHeight,'Expired reviewed blockhash');
 require((await c.isBlockhashValid(block.blockhash,{commitment:'finalized',minContextSlot:sim.context.slot})).value===true,'Invalid reviewed blockhash');
 return {manifestSha256:manifestDigest(m),messageSha256,simulationSlot:sim.context.slot,simulationUnits:sim.value.unitsConsumed??null,feeLamports:fee.value,simulatedDebitLamports,maxDebitLamports:cap};
}
function decodeWire(value){
 require(typeof value==='string'&&value.length<=1644,'Invalid transaction wire');
 const raw=Buffer.from(value,'base64');require(raw.length>0&&raw.length<=1232&&raw.toString('base64')===value,'Invalid transaction wire');
 return {raw,tx:Transaction.from(raw)};
}
export function validateSigned(review,m,expected,signedBase64){
 require(review.schema==='senda.launch.review.v2'&&review.network===m.network&&review.manifestSha256===manifestDigest(m),'Manifest mismatch');
 integer(review.feeLamports,'review fee',1);integer(review.maxDebitLamports,'debit cap',review.feeLamports);
 const unsigned=decodeWire(review.transactionBase64), signed=decodeWire(signedBase64);
 const msg=expected.serializeMessage();
 require(unsigned.tx.signatures.every(s=>!s.signature)&&same(unsigned.raw,expected.serialize({requireAllSignatures:false,verifySignatures:false})),'Unsigned review mismatch');
 require(same(msg,signed.tx.serializeMessage())&&review.messageSha256===messageHash(msg),'Signed message mismatch');
 require(signed.tx.verifySignatures()&&same(signed.raw,signed.tx.serialize()),'Invalid signatures');
 return signed;
}
export function finalizedReceipt(review,m,expected,found,status,signature){
 require(found?.meta?.err===null&&status?.err===null&&status.confirmations===null&&status.confirmationStatus==='finalized'&&status.slot===found.slot,'Not finalized success');
 require(found.version==='legacy'||found.version===undefined,'Unexpected transaction version');
 require(found.transaction.signatures[0]===signature,'Signature mismatch');
 const signed=Transaction.populate(found.transaction.message,found.transaction.signatures);
 validateSigned(review,m,expected,signed.serialize().toString('base64'));
 require(found.meta.fee===review.feeLamports,'Fee mismatch');
 return {debitLamports:debit(found.meta,review.maxDebitLamports),feeLamports:found.meta.fee,transactionSlot:found.slot};
}
export async function journalSigned(path,record){
 let f;try{f=await open(path,'wx',0o600)}catch(e){if(e.code!=='EEXIST')throw e;const old=JSON.parse(await readFile(path,'utf8'));require(canonical(old)===canonical(record),'Journal already binds different bytes');return}
 try{await f.writeFile(JSON.stringify(record,null,2)+'\n');await f.sync()}finally{await f.close()}
 const dir=await open(dirname(path),'r');try{await dir.sync()}finally{await dir.close()}
}
export const wireDigest=bytes=>createHash('sha256').update(bytes).digest('hex');
