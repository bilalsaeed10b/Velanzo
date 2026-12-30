// Shared by Admin and the order reporting tests. Money is PKR, including delivery.
(function () {
  const next = {pending:['confirmed','cancelled'],confirmed:['shipped','cancelled'],
    shipped:['delivered','refused','returned'],delivered:['returned'],cancelled:[],returned:[],refused:[]};
  const closed = o => ['cancelled','returned','refused'].includes(o.status);
  const canArchive = o => o.status==='delivered' ? o.paid : closed(o) && !o.paid;
  const day = date => new Date(+new Date(date)+18000000).toISOString().slice(0,10);
  const time = date => new Date(date).toLocaleString('en-GB',{timeZone:'Asia/Karachi'});
  const range = days => ({period_start:day(Date.now()-(days-1)*86400000),period_end:day(Date.now())});
  const advance = o => o.delivery_advance && o.confirmed_at ? Number(o.shipping_fee) : 0;
  function totals(orders) {
    const sum = test => orders.reduce((n,o)=>n+(test(o)?Number(o.total):0),0);
    const count = test => orders.filter(test).length;
    const partial = orders.filter(o=>!o.paid && !o.refunded_at);
    const gross = sum(o=>o.paid || o.refunded_at) + partial.reduce((n,o)=>n+advance(o),0);
    const refunds = sum(o=>o.refunded_at);
    return {gross,refunds,net:gross-refunds,placed:orders.length,
      outstanding:partial.reduce((n,o)=>n+(closed(o)?0:o.total-advance(o)),0), due:sum(o=>closed(o)&&o.paid),
      confirmed:count(o=>o.confirmed_at || ['confirmed','shipped','delivered'].includes(o.status)),
      delivered:count(o=>o.status==='delivered'),paid:count(o=>o.paid),
      returns:count(o=>['returned','refused'].includes(o.status)),cancelled:count(o=>o.status==='cancelled')};
  }
  function groups({orders,costs,meta}) {
    const items = new Map();
    function group(channel,campaign) {
      const key=JSON.stringify([channel,campaign||'']);
      if (!items.has(key)) items.set(key,{channel,campaign:campaign||'',orders:[],spend:0,landings:0,purchases:0,chats:0});
      return items.get(key);
    }
    for (const row of meta) {
      const g=group(row.channel,row.campaign);
      g.spend+=Number(row.spend);
      g.landings+=Number(row.landings);
      g.chats+=Number(row.chats);
      g.purchases+=Number(row.purchases);
      g.snapshot=true;
    }
    for (const o of orders) group(o.message_channel?'Messaging':'Website',o.campaign).orders.push(o);
    for (const row of costs) group(row.channel,row.campaign).manual=row;
    return Array.from(items.values()).sort((a,b)=>b.spend-a.spend);
  }

  function mount(root,sales,{esc,money,sb,toast,refresh}) {
    const {range,health,orders,meta}=sales;
    const rows=groups(sales);
    const snapshot=meta .map(x=>x.captured_at).sort().pop();
    const name=g=>g.channel+' · '+(g.campaign||'Unattributed');
    const ratio=(a,b)=>b?money(Math.round(a/b)):'—';
    const channelRows=['Website','WhatsApp','Instagram','Messenger','Other'].map(c=>{
      const t=totals(orders.filter(o=>(o.message_channel||'Website')===c));
      return [c,t.placed,t.confirmed,t.delivered,t.cancelled,t.returns,t.paid,money(t.net),money(t.outstanding)];
    });
    const campaignRows=rows.map(g=>{
      const t=totals(g.orders);
      const spend=g.manual?.spend ?? (g.snapshot ? Math.round(g.spend*100)/100 : null);
      const chats=g.manual?.conversations ?? (g.snapshot ? g.chats : null);
      const cost=n=>spend===null?'—':ratio(spend,n);
      return [name(g),spend===null?'—':money(spend)+(g.manual?' *':''),g.snapshot?g.landings:'—',
        chats??'—',g.snapshot?g.purchases:'—',t.placed,t.confirmed,t.delivered,t.paid,
        money(t.net),cost(chats),cost(t.confirmed),cost(t.delivered),
        g.manual ? money(Math.round((t.net-t.due-spend-g.manual.costs)*100)/100) : '—'];
    });
    const table=(labels,values)=>`<div class="adm-table-wrap"><table class="adm-table adm-table--mini">
      <thead><tr>${labels.map(h=>'<th>'+h+'</th>').join('')}</tr></thead>
      <tbody>${values.map(v=>'<tr>'+v.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
    root.insertAdjacentHTML('afterbegin',`
      <div class="adm-card adm-card--wide">
        <h3>Order outcomes · ${range.period_start} to ${range.period_end}</h3>
        ${table(['Channel','Placed','Ever confirmed','Delivered','Cancelled','Refused / returned','Paid','Net received','Outstanding'],channelRows)}
        <p class="adm-hint">Orders placed in this period, including archived records. Net received includes delivery and deducts recorded refunds. Refunds due ${money(totals(orders).due)}.</p>
        <p class="adm-hint">${health.cart_events} bag additions · ${health.retries} recovered tracking retries · Meta order updates ${health.meta_enabled ? health.sent+' sent, '+health.waiting+' awaiting delivery' : 'inactive'}</p>
        <details><summary>Meta order updates</summary>
          <p class="adm-hint">Only enable after verifying which integration sends server events to Velanzo Website (1481007437569774). Save its Conversions API token as <code>velanzo_meta_outcomes_token</code> in Supabase Vault. Never paste it into an order note.</p>
          <p>Future order updates will share hashed contact details, order number, channel, value and outcome with Meta. This does not send a second website Purchase.</p>
          <button class="adm-btn adm-btn--ghost" type="button" data-outcomes>${health.meta_enabled?'Pause':'Enable'} order updates</button>
        </details>
      </div>
      <div class="adm-card adm-card--wide">
        <h3>Campaign outcomes · PKR</h3>
        <p class="adm-hint">${snapshot?'Meta snapshot taken '+time(snapshot)+' PKT. Partial days may be included. Chats count conversations started after at least seven days of inactivity.':'No Meta snapshot in this range.'} Use the exact Meta campaign name in the UTM campaign or messaging order. Linked orders use the order date, while Meta uses ad attribution dates. Missing attribution stays separate. A dash means unavailable.</p>
        ${table(['Campaign','Spend','Landings','Chats','Meta purchases','Placed','Confirmed','Delivered','Paid','Net received','Cost / chat','Cost / confirmed','Cost / delivered','Est. profit'],campaignRows)}
        <details><summary>Enter campaign totals for this period</summary>
          <form class="adm-editor__grid" data-budget>
            <label class="span2">Campaign<select name="group"><option value="">New campaign</option>${rows.map((g,i)=>'<option value="'+i+'">'+esc(name(g))+'</option>').join('')}</select></label>
            <label>Channel<select name="channel"><option>Website</option><option>Messaging</option><option>Other</option></select></label>
            <label>Exact campaign name<input name="campaign" maxlength="100" required></label>
            <label>Ad spend<input type="number" min="0" step="0.01" name="spend" required></label>
            <label>Conversations (optional)<input type="number" min="0" name="chats"></label>
            <label>Goods, courier, returns and other costs<input type="number" min="0" step="0.01" name="costs" required></label>
            <button class="adm-btn">Save period totals</button>
          </form>
        </details>
        <p class="adm-hint">* Saved totals override snapshot spend only for this exact date range. Estimated profit deducts outstanding refunds, ad spend and the costs entered from net received. Editing this report does not change ads.</p>
      </div>`);
    root.querySelector('[data-outcomes]').onclick=async e=>{
      if (!confirm(health.meta_enabled?'Pause Meta order updates?':'Have you checked for an existing integration? Enable future Meta order updates for website and messaging orders?')) return;
      const button=e.currentTarget;
      button.disabled=true;
      const {error}=await sb.rpc('set_outcome_delivery',{p_enabled:!health.meta_enabled});
      button.disabled=false;
      if (error) return toast(error.message);
      refresh();
    };
    const form=root.querySelector('[data-budget]'), f=form.elements;
    f.group.onchange=()=>{
      const g=rows[f.group.value];
      f.channel.value=g?.channel||'Website';
      f.campaign.value=g?.campaign||'';
      f.campaign.required=!g;
      f.campaign.readOnly=f.channel.disabled=!!g;
      f.spend.value=g?.manual?.spend??(g?.snapshot?g.spend.toFixed(2):'');
      f.chats.value=g?.manual?.conversations??(g?.snapshot?g.chats:'');
      f.costs.value=g?.manual?.costs??'';
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      const campaign=f.campaign.value.trim();
      if (!campaign && f.campaign.required) return toast('Enter a campaign name');
      const {error}=await sb.from('campaign_costs').upsert({...range,channel:f.channel.value,campaign,
        spend:f.spend.valueAsNumber,costs:f.costs.valueAsNumber,conversations:f.chats.value===''?null:f.chats.valueAsNumber});
      if (error) return toast(error.message);
      toast('Period totals saved');
      refresh();
    };
  }
  const api={advance,next,closed,canArchive,totals,groups,range,day,time,mount};
  if (typeof module!=='undefined') module.exports=api;
  else window.OrderReport=api;
})();
