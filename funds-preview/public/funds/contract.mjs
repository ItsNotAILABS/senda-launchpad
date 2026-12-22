export const ID='pa_27bme35r';
export const SOURCE='paper_arena';
export const MODE='PAPER_FUND_SHARES';
export const CONFIRM='Subscribe with paper USD';
const ROOT='/api/paper-funds/';
const OPERATIONS=Object.freeze({status:'GET',account:'POST',catalog:'POST',review:'POST',confirm:'POST',reconcile:'POST'});
export const fundId=x=>typeof x==='string'&&/^pa_[a-z0-9]{8}$/.test(x);
export const safeKey=x=>typeof x==='string'&&/^pak_[a-z0-9_-]{16,172}$/i.test(x);
const token=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{16,160}$/.test(x);
const label=x=>typeof x==='string'&&x.length>0&&x.length<100&&!/(?:\bpak_|Bearer\s|[\u0000-\u001f])/i.test(x);
const stamp=x=>typeof x==='string'&&x.length<45&&Number.isFinite(Date.parse(x));
export const decimal=x=>typeof x==='number'&&Number.isFinite(x)?decimal(String(x)):
 typeof x==='string'&&/^(?:0|[1-9]\d{0,15})(?:\.\d{1,12})?$/.test(x)?x:null;
export function amount(x){
 const d=decimal(x);
 return d&&/^\d{1,7}(?:\.\d{1,2})?$/.test(d)&&Number(d)>0?d:null;
}
const normal=x=>x.includes('.')?x.replace(/0+$/,'').replace(/\.$/,''):x;
const eq=(a,b)=>Boolean(a&&b&&normal(a)===normal(b));
const units=d=>{const [whole,fraction='']=d.split('.');return BigInt(whole+fraction.padEnd(12,'0'));};
function wireUnits(n){const s=n.toString().padStart(13,'0');return normal(s.slice(0,-12)+'.'+s.slice(-12));}
function holdings(raw){
 if(!Array.isArray(raw)||raw.length>50)return null;
 const rows=[];
 for(const x of raw){
  const shares=decimal(x?.shares),value=decimal(x?.value_usd);
  if(!fundId(x?.fund_id)||x.fund_id===ID||!label(x.name)||!shares||Number(shares)<=0||value===null||
    !stamp(x.locked_until)||typeof x.redeemable!=='boolean'||rows.some(p=>p.fund_id===x.fund_id))return null;
  rows.push({fund_id:x.fund_id,name:x.name,shares,value_usd:value,locked_until:x.locked_until,redeemable:x.redeemable});
 }
 return rows;
}
export function status(raw){
 if(raw?.status!=='ready'||raw.mode!=='paper'||raw.account_id!==ID||typeof raw.review_enabled!=='boolean'||typeof raw.execute_enabled!=='boolean')return null;
 return {review_enabled:raw.review_enabled,execute_enabled:raw.execute_enabled};
}
export function original(raw){
 if(raw?.source!==SOURCE||raw.mode!==MODE||raw.account_id!==ID||raw.name!=='Fund Meridian'||typeof raw.execute_enabled!=='boolean')return null;
 const [cash,equity]=[decimal(raw.cash_usd),decimal(raw.equity_usd)], owned=holdings(raw.holdings);
 return cash&&equity?{cash_usd:cash,equity_usd:equity,holdings:owned,allocation_usd:owned?wireUnits(owned.reduce((n,x)=>n+units(x.value_usd),0n)):null,execute_enabled:raw.execute_enabled}:null;
}
const bounded=(x,max)=>{const d=decimal(x);return d!==null&&Number(d)<=max?d:null;};
export function fund(raw){
 if(!fundId(raw?.id)||!label(raw.name)||typeof raw.open!=='boolean')return null;
 const nav=decimal(raw.nav),entry=bounded(raw.entry_fee_pct,100),exit=bounded(raw.exit_fee_pct,100),profit=bounded(raw.performance_fee_pct,100),lock=bounded(raw.lock_hours,2160);
 if(nav===null||Number(nav)<=0||[entry,exit,profit,lock].includes(null))return null;
 const ret=typeof raw.return_pct==='number'&&Number.isFinite(raw.return_pct)&&Math.abs(raw.return_pct)<=100000?raw.return_pct:null;
 return {id:raw.id,name:raw.name,open:raw.open,nav,entry_fee_pct:entry,exit_fee_pct:exit,performance_fee_pct:profit,lock_hours:lock,return_pct:ret,
  max_drawdown_pct:bounded(raw.max_drawdown_pct,100),investor_aum_usd:decimal(raw.investor_aum_usd)};
}
export function catalog(raw){
 const min=decimal(raw?.terms?.min_usd),pct=bounded(raw?.terms?.max_pct,100),n=bounded(raw?.terms?.max_funds,100);
 if(raw?.source!==SOURCE||raw.mode!==MODE||raw.account_id!==ID||!min||!pct||!n||!Array.isArray(raw?.funds)||raw.funds.length>150||typeof raw.execute_enabled!=='boolean')return null;
 return {funds:raw.funds.map(fund).filter(Boolean),terms:{min_usd:min,max_pct:pct,max_funds:n},execute_enabled:raw.execute_enabled};
}
export function reviewResponse(raw,expectedFund,expectedAmount,now=Date.now()){
 if(raw?.source!==SOURCE||raw.mode!==MODE||!token(raw.review_id)||raw.account_id!==ID||raw.fund_id!==expectedFund||!fundId(expectedFund)||expectedFund===ID||!label(raw.fund_name)||
   !eq(amount(raw.amount_usd),expectedAmount)||!stamp(raw.expires_at)||Date.parse(raw.expires_at)<=now||Date.parse(raw.expires_at)>now+3600000||
   typeof raw.execute_enabled!=='boolean')return null;
 const fee=decimal(raw.entry_fee_usd),shares=decimal(raw.estimated_shares),nav=decimal(raw.nav),lock=bounded(raw.lock_hours,2160);
 if(fee===null||Number(fee)>=Number(expectedAmount)||shares===null||Number(shares)<=0||nav===null||Number(nav)<=0||lock===null)return null;
 return {review_id:raw.review_id,account_id:ID,fund_id:raw.fund_id,fund_name:raw.fund_name,amount_usd:expectedAmount,entry_fee_usd:fee,estimated_shares:shares,
  nav,lock_hours:lock,expires_at:raw.expires_at,execute_enabled:raw.execute_enabled};
}
export function result(raw,review){
 if(raw?.review_id!==review?.review_id||!['review','pending','holding_verified'].includes(raw?.state))return null;
 if(raw.state!=='holding_verified')return {state:raw.state};
 const r=raw.receipt;
 const share=decimal(r?.shares);
 if(!r||typeof r.id!=='string'||!/^[-a-zA-Z0-9_.:]{1,160}$/.test(r.id)||r.account_id!==ID||r.fund_id!==review.fund_id||
  !eq(amount(r.amount_usd),review.amount_usd)||!eq(decimal(r.entry_fee_usd),review.entry_fee_usd)||
  !share||!eq(share,review.estimated_shares)||!eq(decimal(r.nav),review.nav)||!stamp(r.filled_at)||!stamp(r.locked_until)||
  Date.parse(r.locked_until)<=Date.parse(r.filled_at))return {state:'pending'};
 return {state:raw.state,share,locked_until:r.locked_until};
}
export async function request(operation,body={},key,signal){
 if(!Object.hasOwn(OPERATIONS,operation))throw Error('Unavailable endpoint');
 const method=OPERATIONS[operation];
 const headers={Accept:'application/json'};
 if(method==='POST'){
  if(!safeKey(key))throw Error('Unavailable session');
  headers.Authorization='Bearer '+key;headers['Content-Type']='application/json';
 }
 const r=await fetch(ROOT+operation,{method,headers,body:method==='POST'?JSON.stringify(body):undefined,cache:'no-store',credentials:'omit',
  redirect:'error',referrerPolicy:'no-referrer',signal});
 if(!r.ok)throw Error('Unavailable response');
 return r.json();
}
