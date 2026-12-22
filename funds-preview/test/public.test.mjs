import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler,project} from '../api/paper-funds/public.mjs';

const checked='2026-12-22T18:00:00.000Z';
const profile={id:'pa_27bme35r',name:'Fund Meridian',trades:0,cash:{available_usd:50000,funds_usd:0},
 equity_usd:50000,holdings:[{asset:'USD'}],open_orders:[],fills:[],funds_invested:[],fund:{open:true}};
const fake=async (handler,method='GET')=>{
 const headers={};
 const res={setHeader(k,v){headers[k]=v;},end(v){this.payload=JSON.parse(v);}};
 await handler({method,headers:{authorization:'not-forwarded',cookie:'not-forwarded'}},res);
 return [res.statusCode,res.payload,headers];
};
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});

test('same original account, zero is evidence, and open listing is not an order',async()=>{
 const calls=[];
 const [code,data,h]=await fake(createHandler(async (...v)=>{calls.push(v);return response(profile);},()=>new Date(checked)));
 assert.equal(code,200);assert.equal(data.id,profile.id);assert.equal(data.cash_usd,50000);
 assert.equal(data.checked_at,checked);assert.equal(h['Cache-Control'],'private, no-store');
 assert.deepEqual(data.activity,{recorded_receipts:0,open_orders:0,non_cash_holdings:0,fund_positions:0,fund_open:true,receipts:[]});
 assert.equal(calls[0][0],'https://paper-arena.senda-ai.trade/api/v1/agents/pa_27bme35r');
 assert.equal(calls[0][1].redirect,'error');
 assert.deepEqual(calls[0][1].headers,{accept:'application/json'});
});
test('rejects erroneous identity and missing counts rather than substituting zeros',async()=>{
 for(const row of [{...profile,id:'pa_other'},{...profile,name:'Stale or another fund'},{...profile,trades:null},{...profile,holdings:null},{...profile,cash:{available_usd:'oops',funds_usd:0}}]){
  const [code,body]=await fake(createHandler(async ()=>response(row)));
  assert.equal(code,503);assert.deepEqual(body,{error:'fund_evidence_unavailable'});
 }
});
test('restricts handler to GET only and returns none of the supplied credential values',async()=>{
 const [code,body,h]=await fake(createHandler(async ()=>assert.fail('should not reach Arena')),'POST');
 assert.equal(code,405);assert.equal(h.Allow,'GET');
 assert.deepEqual(body,{error:'method_not_allowed'});
});
test('sanitizes real receipt shape, sorts newest first, never emits private or unselected fields',()=>{
 const row={...profile,trades:7,holdings:[{asset:'USD'},{asset:'SOL'}],open_orders:[{}],funds_invested:[{}],
  fills:Array.from({length:7},(_,i)=>({id:'tr_id'+i,t:'2026-12-22T10:00:0'+i+'Z',type:'swap',from:'USD',to:'SOL',internal:'exclude'}))
  .concat({id:'bad',t:'not a timestamp',type:'swap'})};
 const got=project(row,checked);
 assert.equal(got.activity.non_cash_holdings,1);assert.equal(got.activity.fund_positions,1);
 assert.equal(got.activity.open_orders,1);assert.equal(got.activity.receipts.length,5);
 assert.deepEqual(got.activity.receipts[0],{id:'tr_id6',t:'2026-12-22T10:00:06Z',type:'swap',from:'USD',to:'SOL'});
 assert.equal(got.internal,undefined);
});
test('handles upstream errors and invalid or oversized responses explicitly',async()=>{
 for(const fetch of [async ()=>response({},502), async ()=>new Response('bad'),async ()=>{throw new Error('offline');},
  async()=>response({...profile,oversized:'a'.repeat(275000)})]){
  const [code,body]=await fake(createHandler(fetch));assert.ok([502,503].includes(code));assert.equal(Object.hasOwn(body,'activity'),false);
 }
});
test('real Arena GET', {skip:!process.env.FUNDS_LIVE_CHECK},async()=>{
 const [code,data]=await fake(createHandler());assert.equal(code,200);assert.equal(data.id,profile.id);
 console.log('Verified live public record:',JSON.stringify(data));
});
