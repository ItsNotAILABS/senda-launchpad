import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair,VersionedTransaction} from '@solana/web3.js';
import bs58 from 'bs58';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {manifest,NETWORKS,buildLaunch,review} from './launch.mjs';
import {exactQuote,validateSigned,finalizedReceipt,journalSigned,manifestDigest} from './safety.mjs';
function f(){
 const payer=Keypair.generate(),mint=Keypair.generate(),pk=()=>Keypair.generate().publicKey.toBase58();
 const raw={network:'devnet',programDataSha256:'a'.repeat(64),genesisUnix:2000000000,metadataUri:'https://example.invalid/senda.json',payer:payer.publicKey.toBase58(),mint:mint.publicKey.toBase58(),programId:pk(),treasuryThreshold:2,treasurySigners:[pk(),pk(),pk()],beneficiaries:{community:pk(),treasury:pk(),liquidity:pk(),team:pk(),builders:pk()}};
 const m=manifest(raw),block={blockhash:pk(),lastValidBlockHeight:100},tx=buildLaunch(m,block,1461600);
 const c={getGenesisHash:async()=>NETWORKS.devnet,getBalanceAndContext:async()=>({context:{slot:52},value:10000000}),getFeeForMessage:async msg=>{assert.deepEqual(msg.serialize(),tx.serializeMessage());return {context:{slot:52},value:10000}},simulateTransaction:async (v,config)=>{assert(v instanceof VersionedTransaction);assert.deepEqual(v.message.serialize(),tx.serializeMessage());assert.equal(config.replaceRecentBlockhash,false);assert.equal(config.sigVerify,false);return {context:{slot:52},value:{err:null,accounts:[{lamports:7000000}],unitsConsumed:15000}}},getBlockHeight:async()=>99,isBlockhashValid:async()=>({value:true})};
 const r={...review(tx,m,'launch',block),schema:'senda.launch.review.v2',manifestSha256:manifestDigest(m),feeLamports:10000,maxDebitLamports:3100000};
 return {payer,mint,raw,m,block,tx,c,r};
}
test('exact blockhash and capped complete payer debit, not rent alone',async()=>{const{tx,m,block,c}=f();const q=await exactQuote(c,tx,m,block,3100000);assert.equal(q.simulatedDebitLamports,3000000);assert.equal(q.feeLamports,10000);await assert.rejects(exactQuote(c,tx,m,block,2999999),/Debit/);});
test('fail closed on stale simulation, wrong chain, invalid blockhash and missing balance',async()=>{const{tx,m,block,c}=f();
 for(const [name,replacement,match] of [['getGenesisHash',async()=>NETWORKS.mainnet,/cluster/],['getBlockHeight',async()=>101,/Expired/],['isBlockhashValid',async()=>({value:false}),/Invalid reviewed/],['simulateTransaction',async()=>({context:{slot:53},value:{err:null}}),/crossed/],['simulateTransaction',async()=>({context:{slot:52},value:{err:null,accounts:[]}}),/Missing simulated/]]){
  await assert.rejects(exactQuote({...c,[name]:replacement},tx,m,block,3100000),match);
 }
});
test('signatures bind exact review and manifest, finality and actual debit',()=>{const{payer,mint,raw,m,block,tx,r}=f();const signed=buildLaunch(m,block,1461600);signed.sign(payer,mint);const wire=signed.serialize().toString('base64');assert(validateSigned(r,m,tx,wire));assert.throws(()=>validateSigned({...r,messageSha256:'0'.repeat(64)},m,tx,wire),/Signed message/);
 assert.throws(()=>validateSigned(r,manifest({...raw,metadataUri:'https://other.invalid'}),tx,wire),/Manifest/);
 const signature=bs58.encode(signed.signature),found={version:'legacy',slot:55,transaction:{message:signed.compileMessage(),signatures:signed.signatures.map(s=>bs58.encode(s.signature))},meta:{err:null,fee:10000,preBalances:[10000000],postBalances:[7000000]}},status={slot:55,err:null,confirmations:null,confirmationStatus:'finalized'};
 assert.equal(finalizedReceipt(r,m,tx,found,status,signature).debitLamports,3000000);
 assert.throws(()=>finalizedReceipt(r,m,tx,found,{...status,confirmationStatus:'confirmed'},signature),/Not finalized/);
 assert.throws(()=>finalizedReceipt(r,m,tx,{...found,meta:{...found.meta,postBalances:[1]}},status,signature),/Debit/);
 assert.throws(()=>finalizedReceipt(r,m,tx,found,status,'wrong'),/Signature mismatch/);
});
test('durable journal only accepts same signed intent after interruption',async()=>{const dir=await mkdtemp(join(tmpdir(),'senda-journal-'));try{const path=join(dir,'journal.json'),one={signature:'sig',hash:'abc'};await journalSigned(path,one);await journalSigned(path,{hash:'abc',signature:'sig'});await assert.rejects(journalSigned(path,{...one,hash:'changed'}),/different bytes/);}finally{await rm(dir,{recursive:true,force:true})}});
