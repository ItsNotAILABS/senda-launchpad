import {ID,CONFIRM,safeKey,status,original,catalog,fund,decimal,amount,reviewResponse,result,request} from './contract.mjs';
const $=x=>document.getElementById(x);
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const money=x=>decimal(x)!==null?Number(x).toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:2}):'—';
const pct=x=>decimal(x)!==null?String(x)+'%':'—';
const dt=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))?new Date(x).toISOString().slice(0,16).replace('T',' ')+' UTC':'Time unavailable';
const signal=()=>AbortSignal.timeout(10000);
const secure=location.protocol==='https:'||(location.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(location.hostname));
const sheet=$('fund-sheet');
let publicAccount=null,publicReadState='idle',publicData=null,capability=null,owner=null,privateCatalog=null,key=null,activeFund=null,review=null,pending=null,busy=false,terminal=null,notice='';
const CLOSED='Paper subscriptions are not connected on this deployment.';
const PENDING='Outcome not verified. Check the recorded result before attempting another subscription.';
function text(id,value){$(id).textContent=value;}
function hide(id,hideIt){$(id).hidden=hideIt;}
function renderAccount(){
 const auth=owner;
 const snapshot=publicData?.account;
 const row=auth??publicAccount??(snapshot?.id===ID?snapshot:null);
 text('cash',money(row?.cash_usd));text('equity',money(row?.equity_usd));
 text('allocation',money(row?.allocation_usd));
 text('account-badge',auth?'Verified account':publicAccount?'Current public record':row?'Earlier snapshot':'Unavailable');
 text('account-date',auth?'Verified against the original Paper Arena account.':publicAccount?'Checked on Paper Arena · '+dt(publicAccount.checked_at):row?'Earlier Arena snapshot · '+dt(row.observed_at):'Original Arena balance unavailable.');
 renderPublicActivity();
 hide('positions',!auth);
 if(auth){
  const rows=auth.holdings?.map(x=>{
   const entry=node('div',undefined,'fund-row holding-row');
   const left=node('span');
   left.append(node('strong',x.name),node('small',x.shares+' shares · '+(x.redeemable?'Reported redeemable':'Locked until '+dt(x.locked_until))));
   entry.append(left,node('b',money(x.value_usd)));
   return entry;
  });
  $('holding-list').replaceChildren(...(rows?.length?rows:[node('p',auth.holdings?'No paper fund shares reported.':'Holdings not verified.','holdings-empty')]));
 }
}
function renderAccess(note){
 const available=secure&&capability?.review_enabled&&navigator.onLine;
 $('status-dot').classList.toggle('ready',Boolean(available));
 text('connection-title',owner?'Original Arena verified':available?'Connect original account':'Read only');
 text('connection-note',note??(owner?(canExecute()?'Secure subscription is available.':'Verified account. Subscription execution is locked.'):available?'Verify Fund Meridian to review a paper subscription.':CLOSED));
 hide('access-toggle',!available&&!owner);
 $('access-toggle').disabled=busy;
 $('access-toggle').textContent=owner?'Disconnect':'Connect';
 if(owner||!available){hide('access-form',true);$('access-toggle').setAttribute('aria-expanded','false');}
}
function refs(){return privateCatalog?.funds??publicData?.funds??[];}
function canReview(){return Boolean(key&&owner&&privateCatalog&&capability?.review_enabled&&secure&&navigator.onLine);}
function canExecute(){return canReview()&&Boolean(capability?.execute_enabled&&owner.execute_enabled&&privateCatalog.execute_enabled);}
function renderFunds(){
 const list=$('fund-list');
 text('catalog-date',privateCatalog?'Verified fund catalog':publicData?.catalog_observed_at?'Original Arena snapshot · '+dt(publicData.catalog_observed_at):'Original Arena catalog unavailable');
 const rows=refs().map(f=>{
  const button=node('button',undefined,'fund-row');button.type='button';
  const label=node('span');label.append(node('strong',f.name),node('small',(f.open?'Open':'Closed')+' · NAV '+f.nav+(f.id===ID?' · Your source account':'')));
  const ret=f.return_pct;
  const gain=node('b',ret===null?'—':(ret>0?'+':'')+ret.toFixed(2)+'%',ret>0?'gain':ret<0?'loss':'');
  button.append(label,gain,node('span','›','chevron'));button.lastChild.setAttribute('aria-hidden','true');
  button.addEventListener('click',()=>openFund(f));return button;
 });
 list.replaceChildren(...(rows.length?rows:[node('p','No fund data available.','minor')]));
}
function addTerms(pairs){
 $('fund-terms').replaceChildren(...pairs.map(([a,b])=>{const div=node('div');div.append(node('dt',a),node('dd',b));return div;}));
}
function renderSheet(){
 if(!activeFund)return;
 const f=activeFund;
 const settled=terminal?.state==='holding_verified';
 text('fund-title',f.name);
 text('sheet-kind',settled?'VERIFIED PAPER HOLDING':pending?'RECONCILIATION':review?'SERVER REVIEW':'PAPER FUND SHARES');
 if(settled)addTerms([['Source account','Fund Meridian'],['Verified shares',terminal.share],['Lock until',dt(terminal.locked_until)]]);
 else if(review)addTerms([['Source account','Fund Meridian'],['Subscription',money(review.amount_usd)],['Entry fee',money(review.entry_fee_usd)],
   ['Estimated shares',review.estimated_shares],['NAV',review.nav],['Lock',review.lock_hours+'h'],['Expires',dt(review.expires_at)]]);
 else addTerms([['Published NAV',f.nav],['Entry fee',pct(f.entry_fee_pct)],['Exit fee',pct(f.exit_fee_pct)],['Performance fee',pct(f.performance_fee_pct)+' of gains'],['Lock',f.lock_hours+'h']]);
 const eligible=f.open&&f.id!==ID;
 const permitted=eligible&&canReview();
 text('sheet-message',notice||(settled?'Recorded against the existing Arena account.':pending?PENDING:review?
   (canExecute()&&review.execute_enabled?'Check the amount and lock before confirming.':'Private review only. Execution is locked.'):
   !eligible?'This fund cannot take a subscription from Fund Meridian.':permitted&&canExecute()?'The server will check the cash, limits and eligibility.':permitted?'Private review is available. Execution is locked.':CLOSED));
 hide('review-form',!permitted||Boolean(review||pending||terminal));
 hide('confirm-zone',!review||Boolean(pending||terminal)||!canExecute()||!review.execute_enabled);
 hide('reconcile-button',!pending||!sameSession());
 $('review-button').disabled=busy;
 $('reconcile-button').disabled=busy||!navigator.onLine;
 $('confirm-button').disabled=busy||!review||!canExecute()||!review.execute_enabled||Date.now()>=Date.parse(review.expires_at)||!$('accept-lock').checked;
}
function sameSession(){return Boolean(key&&owner&&secure&&navigator.onLine);}
function openFund(f){
 if(busy)return;
 if(pending&&pending.fund_id!==f.id){renderAccess(PENDING);return;}
 activeFund=f;review=pending??null;terminal=null;notice='';
 $('amount').value='';$('accept-lock').checked=false;
 renderSheet();if(!sheet.open)sheet.showModal();
}
function clearSession(){
 key=null;owner=null;privateCatalog=null;
 $('access-key').value='';$('accept-lock').checked=false;
 if(!pending){review=null;terminal=null;}
 renderAccess();renderAccount();renderFunds();renderSheet();
}
$('access-toggle').addEventListener('click',()=>{
 if(owner){clearSession();if(pending)renderAccess(PENDING);return;}
 if(!capability?.review_enabled||!secure||busy)return;
 const open=$('access-form').hidden;hide('access-form',!open);
 $('access-toggle').setAttribute('aria-expanded',String(open));if(open)$('access-key').focus();
});
$('access-form').addEventListener('submit',async e=>{
 e.preventDefault();
 if(busy||!capability?.review_enabled||!secure||!navigator.onLine)return;
 const candidate=$('access-key').value.trim();$('access-key').value='';
 if(!safeKey(candidate)){renderAccess('Use an original Arena paper access key. No request was sent.');return;}
 busy=true;renderAccess('Verifying the original account…');
 try{
  const a=original(await request('account',{},candidate,signal()));
  if(!a)throw Error();
  const c=catalog(await request('catalog',{},candidate,signal()));
  if(!c)throw Error();
  key=candidate;owner=a;privateCatalog=c;
  renderAccount();renderFunds();renderAccess(pending?PENDING:undefined);
 }catch{clearSession();renderAccess('Fund Meridian was not verified. No subscription is available.');}
 finally{busy=false;$('access-toggle').disabled=false;renderSheet();}
});
$('sheet-close').addEventListener('click',()=>sheet.close());
$('accept-lock').addEventListener('change',renderSheet);
$('review-form').addEventListener('submit',async e=>{
 e.preventDefault();
 if(busy||pending||!activeFund?.open||activeFund.id===ID||!canReview())return;
 const desired=amount($('amount').value.trim());
 if(!desired||Number(desired)<Number(privateCatalog.terms.min_usd)||Number(desired)>Number(owner.cash_usd)){
  notice='Enter at least '+money(privateCatalog.terms.min_usd)+' and no more than the verified available paper cash.';renderSheet();return;
 }
 const target=activeFund.id,sessionKey=key;
 busy=true;notice='Checking fee and share terms…';renderSheet();
 try{
  const r=reviewResponse(await request('review',{fund_id:target,amount_usd:desired},sessionKey,signal()),target,desired);
  if(!r||sessionKey!==key||activeFund?.id!==target)throw Error();
  review=r;notice='';$('accept-lock').checked=false;
 }catch{notice='No valid server review. A subscription was not sent.';}
 finally{busy=false;renderSheet();}
});
async function reconcileOnly(){
 if(!pending||busy||!sameSession())return;
 const exact=pending,sessionKey=key;
 busy=true;notice='Checking the recorded outcome…';renderSheet();
 try{
  const r=result(await request('reconcile',{review_id:exact.review_id},sessionKey,signal()),exact);
  if(r?.state==='holding_verified'&&sessionKey===key){terminal=r;pending=null;notice='';await reloadOwner(sessionKey);}
  else notice=PENDING;
 }catch{notice=PENDING;}
 finally{busy=false;renderSheet();}
}
async function reloadOwner(sessionKey){
 try{
  const a=original(await request('account',{},sessionKey,signal()));
  if(a&&key===sessionKey){owner=a;renderAccount();}
 }catch{if(key===sessionKey){owner=null;renderAccount();}}
}
$('reconcile-button').addEventListener('click',reconcileOnly);
$('confirm-button').addEventListener('click',async()=>{
 if(busy||pending||!review?.execute_enabled||!canExecute()||!$('accept-lock').checked||Date.now()>=Date.parse(review.expires_at))return;
 const exact=review,sessionKey=key;
 pending=exact;busy=true;notice='Submitting the reviewed paper subscription…';renderSheet();
 try{
  const r=result(await request('confirm',{review_id:exact.review_id,confirmation:CONFIRM,accept_lock:true},sessionKey,signal()),exact);
  if(r?.state==='holding_verified'&&sessionKey===key){terminal=r;pending=null;notice='';await reloadOwner(sessionKey);}
  else notice=PENDING;
 }catch{notice=PENDING;}
 finally{busy=false;renderSheet();}
});
setInterval(()=>{if(sheet.open&&review&&!pending&&!terminal&&Date.now()>=Date.parse(review.expires_at)){
 review=null;notice='Review expired. Check fresh terms before subscribing.';renderSheet();
}},1000);
addEventListener('pagehide',()=>{key=null;owner=null;privateCatalog=null;$('access-key').value='';});
addEventListener('pageshow',e=>{if(e.persisted)clearSession();});
addEventListener('offline',()=>{renderAccess('Offline. No paper subscriptions are available.');renderSheet();});
addEventListener('online',()=>{void readPublicAccount();});
async function readStatus(){
 try{capability=secure?status(await request('status',{},null,signal())):null;}
 catch{capability=null;}
 renderAccess();renderSheet();
}
async function readPublic(){
 try{
  const r=await fetch('./public.json',{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  if(r.ok){
   const x=await r.json();
   publicData={account:x.account?.id===ID?x.account:null,funds:Array.isArray(x.funds)?x.funds.slice(0,150).map(fund).filter(Boolean):[],
    catalog_observed_at:x.catalog_observed_at};
  }
 }catch{/* display unavailable rather than inventing balances */}
 renderAccount();renderFunds();
}
function renderPublicActivity(){
 const app=$('public-activity');
 const list=$('public-receipts');
 const buttons=$('public-refresh');
 buttons.disabled=publicReadState==='loading';
 const activity=publicAccount?.activity;
 if(!activity){
   app.textContent=publicReadState==='loading'?'Checking original Arena activity…':'Current activity unavailable. No assumptions made from the earlier snapshot.';
   list.replaceChildren();
   return;
 }
 app.textContent=activity.recorded_receipts+' recorded trade events · '+activity.open_orders+' open orders · '+
   activity.non_cash_holdings+' non-cash holdings · '+activity.fund_positions+' fund positions';
 const rows=activity.receipts.map(x=>{
   const details=x.from&&x.to?' · '+x.from+' → '+x.to:'';
   return node('li',x.type.replaceAll('_',' ')+details+' · '+dt(x.t)+' · '+x.id);
 });
 if(!rows.length)rows.push(node('li',activity.recorded_receipts===0?'No recorded trades.':'No recent public receipts returned.'));
 list.replaceChildren(...rows);
}
async function readPublicAccount(){
 if(publicReadState==='loading') return;
 publicReadState='loading';publicAccount=null;renderAccount();
 try {
  const r=await fetch('/api/paper-funds/public/',{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',
    referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw new Error();
  const x=await r.json();
  const a=x.activity;
  if(x.id!==ID||!Number.isFinite(Date.parse(x.checked_at))||![x.cash_usd,x.equity_usd,x.allocation_usd].every(Number.isFinite)||
    !a||![a.recorded_receipts,a.open_orders,a.non_cash_holdings,a.fund_positions].every(v=>Number.isSafeInteger(v)&&v>=0)||
    !Array.isArray(a.receipts)||a.receipts.length>5||!a.receipts.every(v=>v&&[v.id,v.t,v.type].every(s=>typeof s==='string')))throw new Error();
  publicAccount=x;publicReadState='current';
 }catch{publicReadState='unavailable';}
 renderAccount();
}
$('public-refresh').addEventListener('click',()=>{void readPublicAccount();});
void readPublicAccount();void readPublic();
renderAccess();
