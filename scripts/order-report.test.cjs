const test=require('node:test');
const assert=require('node:assert/strict');
const report=require('../assets/js/order-report.js');
const fs=require('node:fs');
const vm=require('node:vm');

test('delivery advance counts once and leaves only the item balance on delivery',()=>{
  const o={delivery_advance:true,total:3099,shipping_fee:200,status:'pending'};
  const amounts=()=>{const t=report.totals([o]);return [t.net,t.outstanding,t.paid]};
  assert.deepEqual(amounts(),[0,3099,0]);
  o.confirmed_at='2026-12-31'; o.status='confirmed';
  assert.deepEqual(amounts(),[200,2899,0]);
  o.paid=true;
  assert.deepEqual(amounts(),[3099,0,1]);
});

test('Confirmed orders can be returned directly without a false shipping event',()=>{
  assert.deepEqual(report.next.confirmed,['shipped','returned','cancelled']);
  assert.equal(report.next.pending.includes('returned'),false);
  assert.deepEqual(report.next.shipped,['delivered','returned']);
  assert.equal(report.next.refused,undefined);
});

test('money is separate from fulfillment and includes formerly archived orders',()=>{
  const paid={status:'delivered',paid:true,total:100,archived_at:'2026-12-12'};
  const returned={status:'returned',paid:true,total:200};
  const refunded={status:'cancelled',paid:false,total:300,refunded_at:'2026-12-15'};
  const open={status:'confirmed',paid:false,total:400};
  const t=report.totals([paid,returned,refunded,open]);
  assert.deepEqual([t.gross,t.refunds,t.net,t.due,t.outstanding],[600,300,300,200,400]);
  assert.equal(report.day('2026-12-28T19:05Z'),'2026-12-29');
});

test('campaigns stay separate by channel and missing attribution stays unassigned',()=>{
  const rows=report.groups({orders:[{campaign:'A'},{message_channel:'WhatsApp',campaign:'A'},{}],
    costs:[{channel:'Website',campaign:'A',costs:100}],
    meta:[{channel:'Messaging',campaign:'A',spend:120,chats:12,landings:0,purchases:1}]});
  assert.equal(rows.length,3);
  assert.equal(rows[0].chats,12);
  assert.equal(rows[0].orders.length,1);
  assert.equal(rows.find(r=>r.manual).channel,'Website');
});

function analytics(staff) {
  const listeners={},calls=[],events=[],storage=new Map();
  const context={crypto:require('node:crypto').webcrypto,URLSearchParams,
    navigator:{userAgent:'test'},location:{hostname:'velanzoclothing.com',pathname:'/checkout.html',search:'?buy=a&utm_campaign=Winter'},
    localStorage:{getItem:k=>k==='vz:notrack'&&staff?'1':null},
    sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    document:{addEventListener(){},referrer:''},screen:{width:400},
    addEventListener:(key,fn)=>listeners[key]=fn,setTimeout:()=>1,clearTimeout(){},console:{warn(){}},
    LUNA_SUPABASE:{url:'https://local.test',anonKey:'test'},LUNA:{track:(...a)=>events.push(a)},
    fbq:(...a)=>events.push(a),fetch:async (url,opts)=>{
      if(url.startsWith('/'))return {ok:false};
      calls.push(JSON.parse(opts.body).p_events);
      return {ok:calls.length>1};
    }};
  context.window=context;
  vm.runInNewContext(fs.readFileSync('assets/js/analytics.js','utf8'),context);
  return {L:context.LUNA,events,calls,flush:listeners.pagehide};
}
test('retry preserves IDs, Buy Now route and Purchase event ID',async()=>{
  const {L,events,calls,flush}=analytics(false);
  assert.equal(L.attribution.route,'buy');
  assert.equal(L.attribution.campaign,'Winter');
  L.track('AddToCart',{});
  await flush();
  await flush();
  assert.equal(calls[0][1].eid,calls[1][1].eid);
  assert.equal(calls[1][2].event,'analytics_retry');
  L.track('Purchase',{},{eventID:'order-id'});
  assert.equal(events.at(-1)[2].eventID,'order-id');
});
test('staff are excluded from both measurement paths',async()=>{
  const {L,events,calls,flush}=analytics(true);
  L.track('Purchase',{});
  L.logShopping('buy_now',{});
  await flush();
  assert.equal(L.attribution.exclude_meta,true);
  assert.equal(events.length+calls.length,0);
});
