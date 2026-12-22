const ID = 'pa_27bme35r';
const URL = 'https://paper-arena.senda-ai.trade/api/v1/agents/' + ID;
const NAME = 'Fund Meridian';
const usd = n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : null;
const count = n => Number.isSafeInteger(n) && n >= 0;
const isText = (x, max=48) => typeof x === 'string' && x.length <= max && /^[a-zA-Z0-9_.:-]+$/.test(x);
const MAX_BYTES=256*1024;

export function project(row, checkedAt) {
  if (row?.id !== ID || row.name !== NAME || !count(row.trades) ||
      ![row.holdings,row.open_orders,row.fills,row.funds_invested].every(Array.isArray) ||
      typeof row.fund?.open !== 'boolean') throw new Error('Unrecognized account evidence');
  const [cash_usd,equity_usd,allocation_usd]=[row.cash?.available_usd,row.equity_usd,row.cash?.funds_usd].map(usd);
  if ([cash_usd,equity_usd,allocation_usd].includes(null)) throw new Error('Invalid balances');
  const receipts = row.fills.filter(x => isText(x?.id) && isText(x.type) && isText(x.t,40) && Number.isFinite(Date.parse(x.t)))
    .sort((a,b)=>Date.parse(b.t)-Date.parse(a.t)).slice(0,5)
    .map(x=>({id:x.id,t:x.t,type:x.type,from:isText(x.from)?x.from:null,to:isText(x.to)?x.to:null}));
  return {id:ID,name:NAME,cash_usd,equity_usd,allocation_usd,checked_at:checkedAt,
    activity:{recorded_receipts:row.trades,open_orders:row.open_orders.length,
      non_cash_holdings:row.holdings.filter(x=>x?.asset !== 'USD' && x?.symbol !== 'USD').length,
      fund_positions:row.funds_invested.length, fund_open:row.fund.open, receipts}};
}
async function readBounded(response) {
  const reader=response.body?.getReader();
  if (!reader) throw new Error('No response body');
  let bytes=0;
  let data='';
  const decode=new TextDecoder('utf-8',{fatal:true});
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      bytes+=value.byteLength;
      if(bytes>MAX_BYTES){await reader.cancel();throw new Error('Response too large');}
      data+=decode.decode(value,{stream:true});
    }
    return JSON.parse(data+decode.decode());
  } finally { reader.releaseLock(); }
}
export function createHandler(fetchImpl=globalThis.fetch, now=()=>new Date()) {
  return async (req,res)=>{
    const send=(code,data)=>{res.statusCode=code;res.end(JSON.stringify(data));};
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,{error:'method_not_allowed'});}
    try {
      const r=await fetchImpl(URL,{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',
        headers:{accept:'application/json'},signal:AbortSignal.timeout(6000)});
      if(!r.ok || !r.headers.get('content-type')?.toLowerCase().includes('application/json')) return send(502,{error:'source_unavailable'});
      const body=await readBounded(r);
      return send(200,project(body,now().toISOString()));
    } catch {
      return send(503,{error:'fund_evidence_unavailable'});
    }
  };
}
export default createHandler();
