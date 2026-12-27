// Dedicated operator review workflow; never signs, funds, deploys or broadcasts.
import bs58 from 'bs58';
const encodeBase58=b=>bs58.encode(b);
import {readFile,open} from 'node:fs/promises';
import {Connection} from '@solana/web3.js';
import {MINT_SIZE,MULTISIG_SIZE,getAccount,getAssociatedTokenAddressSync} from '@solana/spl-token';
import {manifest,NETWORKS,checkProgram,buildTreasury,buildLaunch,buildClaim,buildSpend,verifyTreasury,verifyState,review,messageHash} from './launch.mjs';
import {exactQuote, finalizedReceipt, validateSigned, journalSigned, wireDigest} from './safety.mjs';
const [op,file,out,arg,signature]=process.argv.slice(2);if(!['treasury','launch','claim','spend','verify','submit-devnet'].includes(op)||!file||!out||!process.env.SENDA_LAUNCH_RPC)throw Error('Usage: SENDA_LAUNCH_RPC=... node cli.mjs treasury|launch|claim|spend|verify|submit-devnet MANIFEST.json NEW_OUTPUT [index|spend.json|review.json] [signature]');
const raw=JSON.parse(await readFile(file,'utf8')),m=manifest(raw),c=new Connection(process.env.SENDA_LAUNCH_RPC,'finalized');if(await c.getGenesisHash()!==NETWORKS[m.network])throw Error('Wrong cluster');
const write=async data=>{const f=await open(out,'wx',0o600);try{await f.writeFile(JSON.stringify(data,null,2)+'\n');await f.sync()}finally{await f.close()}console.log(JSON.stringify(data,null,2))};
const snapshot=async()=>{const{context,value}=await c.getMultipleAccountsInfoAndContext([m.state,m.mint,m.escrow,m.treasury,m.metadata],{commitment:'finalized'});const now=await c.getBlockTime(context.slot);if(now===null)throw Error('Missing finalized clock');const[campaign,mint,escrow,treasury,metadata]=value;return{...verifyState({campaign,mint,escrow,treasury,metadata,now},m),slot:context.slot,chainTime:now}};
const reconstruct=(kind,block,data)=>kind==='treasury'?buildTreasury(m,block,data.rentLamports):kind==='launch'?buildLaunch(m,block,data.rentLamports):kind==='claim'?buildClaim(m,block,data.index):buildSpend(m,block,data.spend);
if(op==='submit-devnet'){
 if(m.network!=='devnet')throw Error('Submission is devnet-only');
 const r=JSON.parse(await readFile(arg,'utf8'));
 if(!['treasury','launch','claim','spend'].includes(r.kind)||r.network!==m.network)throw Error('Review mismatch');
 const block={blockhash:r.blockhash,lastValidBlockHeight:r.lastValidBlockHeight};
 const expected=reconstruct(r.kind,block,r);
 const localCap=Number(process.env.SENDA_MAX_DEBIT_LAMPORTS);if(!Number.isSafeInteger(localCap)||localCap<1||r.maxDebitLamports>localCap)throw Error('Review exceeds independent operator debit cap');
 const signed=validateSigned(r,m,expected,(await readFile(signature,'utf8')).trim());
 // Derive the signature from the exact external wallet bytes, never create another transaction.
 const sig=signed.tx.signature;const lookup=(await c.getSignatureStatuses([encodeBase58(sig)],{searchTransactionHistory:true})).value[0];
 const id=encodeBase58(sig);const record={schema:'senda.launch.submission.v1',network:'devnet',signature:id,messageSha256:r.messageSha256,manifestSha256:r.manifestSha256,signedWireSha256:wireDigest(signed.raw),signedTransaction:signed.raw.toString('base64')};
 if(lookup){await journalSigned(out,record);console.log(JSON.stringify({signature:id,status:lookup.confirmationStatus,error:lookup.err}));}
 else{
  if(r.kind!=='treasury'){await checkProgram(c,m);verifyTreasury(await c.getAccountInfo(m.treasury,'finalized'),m);}
  const fresh=await exactQuote(c,expected,m,block,r.maxDebitLamports);
  if(fresh.feeLamports!==r.feeLamports)throw Error('Fee changed; do not replace existing signature');
  await journalSigned(out,record);
  const sent=await c.sendRawTransaction(signed.raw,{skipPreflight:false,preflightCommitment:'finalized',maxRetries:0,minContextSlot:fresh.simulationSlot});
  if(sent!==id)throw Error('RPC signature mismatch; reconcile journal');
  console.log(JSON.stringify({signature:id,status:'SUBMITTED_NOT_FINALIZED'}));
 }
}else if(op==='verify'){
 const r=JSON.parse(await readFile(arg,'utf8'));if(!['treasury','launch','claim','spend'].includes(r.kind)||r.network!==m.network||r.mint!==m.mint.toBase58()||r.program!==m.program.toBase58())throw Error('Review mismatch');if(r.kind!=='treasury')await checkProgram(c,m);
 const found=await c.getTransaction(signature,{commitment:'finalized',maxSupportedTransactionVersion:0});if(!found||!found.meta||found.meta.err!==null)throw Error('Successful finalized transaction not found; reconcile original signature');
 const expected=reconstruct(r.kind,{blockhash:r.blockhash,lastValidBlockHeight:r.lastValidBlockHeight},r);const status=(await c.getSignatureStatuses([signature],{searchTransactionHistory:true})).value[0];const verified=finalizedReceipt(r,m,expected,found,status,signature);
 let s;if(r.kind==='treasury'){const{context,value}=await c.getAccountInfoAndContext(m.treasury,{commitment:'finalized',minContextSlot:found.slot});verifyTreasury(value,m);s={status:'FINALIZED_TREASURY',slot:context.slot,treasury:m.treasury.toBase58()}}else{s=await snapshot();if(s.slot<found.slot)throw Error('Stale state')}
 await write({...s,schema:'senda.launch.finalized.v1',kind:r.kind,network:m.network,mint:m.mint.toBase58(),signature,...verified,messageSha256:r.messageSha256});
}else{
 const block=await c.getLatestBlockhash('finalized');let data={};
 if(op==='treasury'){if(await c.getAccountInfo(m.treasury,'finalized'))throw Error('Treasury exists');data.rentLamports=await c.getMinimumBalanceForRentExemption(MULTISIG_SIZE)}else{
 await checkProgram(c,m);verifyTreasury(await c.getAccountInfo(m.treasury,'finalized'),m);
 if(op==='launch'){const[mint,campaign]=await c.getMultipleAccountsInfo([m.mint,m.state],'finalized');if(mint||campaign?.data.length)throw Error('Existing mint or campaign: reconcile');const now=await c.getBlockTime(await c.getSlot('finalized'));if(now===null||m.genesisUnix<now||m.genesisUnix>now+2592000)throw Error('Genesis outside next 30 days');data.rentLamports=await c.getMinimumBalanceForRentExemption(MINT_SIZE)}
 else{const s=await snapshot();if(op==='claim'){data.index=Number(arg);if(!Number.isInteger(data.index)||!s.allocations[data.index]||BigInt(s.allocations[data.index].claimableAtoms)===0n)throw Error('Nothing claimable')}else{data.spend=JSON.parse(await readFile(arg,'utf8'));const balance=await getAccount(c,getAssociatedTokenAddressSync(m.mint,m.treasury,true),'finalized');if(BigInt(data.spend.amountAtoms)>balance.amount)throw Error('Insufficient vested treasury funds')}}}
 const transaction=reconstruct(op,block,data);const quote=await exactQuote(c,transaction,m,block,Number(process.env.SENDA_MAX_DEBIT_LAMPORTS));await write({...review(transaction,m,op,block),...data,...quote,schema:'senda.launch.review.v2',manifest:raw});
}
