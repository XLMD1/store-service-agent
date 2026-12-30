'use strict';

const billKinds={release:'预付款转余额',goods:'应收货款',service:'售后收费',receipt:'客户收款',opening:'历史欠款',quote:'留货报价',
  credit:'退货或减免金额',refund:'退款',reverse:'撤销错账',collection:'师傅代收',handover:'师傅上交代收款'};
const billMethods={cash:'现金',wechat:'微信',bank:'转账',other:'其他'};
const billCategories={visit:'上门费',material:'材料费',install:'安装费',repair:'维修费',warranty:'保内免收'};
const billDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
const billDate=(label='实际日期')=>field(label,'day',billDay(),'required max="'+billDay()+'"','date');
const billSelect=(label,name,items)=>`<label class="field">${label}<select name="${name}" required data-native-select>
  ${items.map(([key,text])=>`<option value="${esc(key)}">${esc(text)}</option>`).join('')}</select></label>`;

function openBillForm(title,fields){
  const dialog=document.createElement('dialog');
  dialog.className='customer-editor bill-dialog';
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML=`<form class="fields"><h2>${esc(title)}</h2>${fields}
    <p role="alert"></p><div class="customer-tools"><button type="button">取消</button>
    <button class="primary" type="submit">确认登记</button></div></form>`;
  $('#main').append(dialog);
  const f=dialog.querySelector('form');
  f.querySelector('.customer-tools [type=button]').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
  return f;
}
function billDialog(title,fields,path,body,done){
  const f=openBillForm(title,fields),dialog=f.closest('dialog');
  let previous,id;
  f.onsubmit=async e=>{
    e.preventDefault();
    try{
      const data=body(Object.fromEntries(new FormData(f)));
      if(previous!==JSON.stringify(data)){previous=JSON.stringify(data);id=crypto.randomUUID();}
      dialog.oncancel=event=>event.preventDefault();
      const response=await FormState.freezeWhile(f,()=>api(path,'POST',{...data,operation_id:id,confirmed:true}));
      if(!dialog.isConnected)return;
      dialog.close();
      done(response);
    }catch(error){dialog.oncancel=null;f.querySelector('[role=alert]').textContent=error.message;}
  };
  return f;
}

function bindBatchPay(panel,rows,refresh){
  const box=panel.querySelector('#batch-pay');
  panel.onchange=()=>{
    const reviews=[...panel.querySelectorAll('[data-approve]:checked')].map(c=>rows.find(r=>r.id===c.dataset.approve));
    if(reviews.length){
      if(panel.querySelector('[data-pay]:checked')||new Set(reviews.map(r=>r.worker_id)).size!==1){
        box.textContent='请分开核对与付款，每次选择一位师傅。';return;
      }
      const title=reviews[0].worker_name+' · '+reviews.length+' 笔 · '+feeMoney(reviews.reduce((n,r)=>n+r.claimed_cents,0));
      box.innerHTML=`<button class="primary">核对申报 · ${esc(title)}</button>`;
      box.querySelector('button').onclick=()=>billDialog('批量核对工费',
        `<b>${esc(title)}</b><small>按申报金额确认，确认后仍需登记付款。</small>${reviews.map(r=>`<p>${r.worked_on} · ${esc(r.report.result)} · ${feeMoney(r.claimed_cents)}</p>`).join('')}`,
        feePath+'/batch',()=>({action:'approve',items:reviews.map(r=>({fee_id:r.id,version:r.version,confirmed:true}))}),refresh);
      return;
    }
    const selected=[...panel.querySelectorAll('[data-pay]:checked')].map(c=>rows.find(r=>r.id===c.dataset.pay));
    if(!selected.length){box.replaceChildren();return;}
    if(new Set(selected.map(r=>r.worker_id)).size!==1){box.textContent='请一次选择同一位师傅。';return;}
    const title=selected[0].worker_name+' · '+selected.length+' 笔 · '+feeMoney(selected.reduce((n,r)=>n+r.remaining_cents,0));
    box.innerHTML=`<button class="primary">登记已付 · ${esc(title)}</button>`;
    box.querySelector('button').onclick=()=>billDialog('批量登记门店已付',
      `<b>${esc(title)}</b><small>仅登记已在线下支付的剩余工费，不发起转账。涉及未核实抵扣请逐单办理。</small>
       ${billDate()}${field('付款依据','note','','required maxlength="500"')}`,
      feePath+'/batch',v=>({items:selected.map(r=>({fee_id:r.id,version:r.version,confirmed:true})),
        payment:{action:'paid',occurred_on:v.day,note:v.note}}),refresh);
  };
}

function billEntry(kind,cid,bill,refresh,source){
  const sales=kind==='goods', service=kind==='service',reverse=kind==='reverse';
  const money=['receipt','refund','collection'].includes(kind);
  const choices=bill.sources.filter(s=>s.kind===kind);
  const choose=['goods','service','quote'].includes(kind)&&!source;
  if(choose&&!choices.length){notify(sales?'这位客户没有待记货款的单据。只显示该客户的提货单和已选该客户的普通出库单。':'暂无可选原单，请核对客户关联、出库记录或已有账目。');return;}
  const target=bill.rows.find(r=>r.id===source);
  const form=billDialog(billKinds[kind]+' · '+bill.name,`
    ${target?`<strong>${target.day} · ${billKinds[target.kind]} · ${feeMoney(target.amount)}</strong>`:''}
    ${kind==='handover'?`<small>${esc(target.actor||'师傅')} · 还需上交 ${feeMoney(target.held)}</small>`:''}
    ${choose?billSelect(sales?'选择该客户的出库或提货单':'选择原单','source',[['','请选择'],...choices.map(s=>[s.id,s.label])]):''}
    ${sales?feeMoneyField('成交单价（元）','unit','',true)+feeMoneyField('本单优惠（元）','discount','0',true)+'<b data-total></b>':''}
    ${service?billSelect('收费项目','category',Object.entries(billCategories)):''}
    ${sales||reverse?'':feeMoneyField(kind==='quote'?'约定单价（元，不算欠款）':kind==='handover'?'本次上交金额（元）':'金额（元）','amount',kind==='handover'?(target.held/100).toFixed(2):'',true)}
    ${money?billSelect('收付款方式','method',[['','请选择'],...Object.entries(billMethods)]):''}
    ${billDate()}${field(reverse?'撤销原因':'依据或备注','note','','required maxlength="500"')}
    <small>${({credit:'只减少客户应付金额。退货入库、退钱给客户都要另行登记。',receipt:'先抵扣最早的欠款，剩下的钱留在客户余额里。',
      reverse:'仅用于记错账。撤销后保留原记录，重新计算余额，不会退钱给客户。',refund:'仅登记已经退回的款项。',goods:'按整张出库单登记，不再次扣减库存。',
      collection:'仅登记实际代收款，上交门店或抵扣工费的金额由老板核对。',
      handover:'登记师傅实际交给门店的钱，可以分次上交。这笔客户付款已经入账。'})[kind]||'请核对原单与金额后确认。'}</small>`,
    kind==='collection'?'/billing/collect/'+source:'/billing/customers/'+cid,v=>{
      const unit=sales?feeCents(v.unit):null,discount=sales?feeCents(v.discount):0;
      const amount=sales?choices.find(s=>s.id===v.source).quantity*unit-discount:reverse?0:feeCents(v.amount);
      if(sales&&amount<=0)throw new Error('请核对成交金额和优惠。');
      if(kind==='handover'&&(amount==null||amount<=0||amount>target.held))throw new Error('请填写大于零且不超过 '+feeMoney(target.held)+' 的上交金额。');
      return {kind,day:v.day,amount,unit,discount,note:v.note.trim(),source:source||v.source||null,
        source_version:choices.find(s=>s.id===(source||v.source))?.version??null,category:v.category||null,method:v.method||null};
    },refresh);
  if(reverse)form.querySelector('[type=submit]').textContent='确认撤销这笔记录';
  const f=form.elements;
  if(service)f.category.onchange=()=>{
    f.amount.readOnly=f.category.value==='warranty';
    f.amount.value=f.amount.readOnly?'0':'';
  };
  if(sales){
    f.day.readOnly=true;
    const preview=()=>{
      const item=choices.find(s=>s.id===f.source.value);
      form.querySelector('[data-total]').textContent=item?'应收货款 '+feeMoney(Math.round(Number(f.unit.value)*100)*item.quantity-Math.round(Number(f.discount.value)*100)):'';
    };
    f.source.onchange=()=>{
      const item=choices.find(s=>s.id===f.source.value);
      const quote=bill.rows.find(r=>r.valid&&r.kind==='quote'&&r.source===item?.reservation);
      f.unit.readOnly=f.discount.readOnly=!!item?.fixed;
      f.discount.value='0';
      f.discount.closest('label').hidden=!!item?.fixed;
      if(item?.fixed&&!f.note.value)f.note.value='要货单交付';
      f.unit.closest('label').querySelector('span').textContent=item?.fixed?'本次交付金额（已优惠）':'成交单价（元）';
      f.unit.value=item?.fixed?(item.fixed/100).toFixed(2):quote?(quote.amount/100).toFixed(2):'';
      f.day.value=item?.day||billDay();
      preview();
    };
    if(choices.length===1){f.source.value=choices[0].id;f.source.onchange();}
    form.oninput=preview;
  }
}

function printBill(title,headers,rows){
  const page=document.createElement('section');
  page.className='bill-print';
  const line=(row,tag)=>'<tr>'+row.map(v=>'<'+tag+'>'+esc(v)+'</'+tag+'>').join('')+'</tr>';
  page.innerHTML=`<h2>${esc(title)}</h2><table><thead>${line(headers,'th')}</thead>
    <tbody>${rows.map(row=>line(row,'td')).join('')}</tbody></table>`;
  document.body.append(page);
  try{window.print();}finally{page.remove();}
}

function exportBill(name,rows){
  const cell=v=>'"'+String(v??'').replace(/^[\s]*[=+@-]/,m=>"'"+m).replaceAll('"','""')+'"';
  const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');
  a.href=url;a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function ticketCollections(rows,ticket,action){
  const collected=rows.filter(row=>row.valid&&row.kind==='collection'&&row.source===ticket);
  if(!collected.length)return '';
  const handovers=new Map();
  for(const row of rows){
    if(row.valid&&row.kind==='handover')handovers.set(row.source,(handovers.get(row.source)||0)+row.amount);
  }
  const totals=collected.reduce((sum,row)=>({
    amount:sum.amount+row.amount, paid:sum.paid+(handovers.get(row.id)||0), held:sum.held+row.held
  }),{amount:0,paid:0,held:0});
  const deducted=totals.amount-totals.paid-totals.held;
  return `<section class="ticket-collections" aria-labelledby="ticket-collections-title">
    <h3 id="ticket-collections-title" tabindex="-1">本单师傅代收</h3>
    <dl class="ticket-collection-totals">${[['代收金额',totals.amount],['已上交',totals.paid],['还需上交',totals.held]].map(([label,value])=>
      `<div><dt>${label}</dt><dd>${feeMoney(value)}</dd></div>`).join('')}</dl>
    ${deducted>0?`<p class="muted">已抵扣工费 ${feeMoney(deducted)}</p>`:''}
    <ul>${collected.map(row=>{
      const paid=handovers.get(row.id)||0, used=row.amount-paid-row.held;
      return `<li><div><strong>${esc(row.actor||'师傅')} <span>${esc(row.day)}</span></strong>
        ${collected.length>1?`<small>代收 ${feeMoney(row.amount)} · 已上交 ${feeMoney(paid)} · 还需上交 ${feeMoney(row.held)}${used>0?` · 已抵工费 ${feeMoney(used)}`:''}</small>`:''}</div>
        ${row.held>0?action('handover',row.id,'登记上交'):''}</li>`;
    }).join('')}</ul>
  </section>`;
}

async function customerBill(panel,cid,ticket=null,expanded=false){
  try{
    const bill=await api('/billing/customers/'+cid);
    if(!panel.isConnected)return;
    const rows=bill.rows.slice().reverse();
    const shipments=ticket?null:$('#customer-shipments');
    if(shipments){
      const legacy=bill.shipments.filter(s=>!s.order_id);
      shipments.innerHTML=legacy.length?`<h3>单品出库与提货 · ${legacy.length} 单</h3>
        ${legacy.map(s=>`<article class="service-row">${esc(s.label)}
          <small class="directory-note">${s.billed?'已记货款':'待记货款'}</small></article>`).join('')}`:'';
    }
    const refresh=async(quickHandover)=>{
      const keepOpen=!quickHandover||panel.querySelector(':scope > details')?.open;
      if(!ticket&&panel.isConnected){
        const customer=await api('/tickets/customers/'+cid);
        if(panel.isConnected)customerLifecycle(customer);
      }
      await customerBill(panel,cid,ticket,keepOpen);
      if(quickHandover&&panel.isConnected){
        notify('已登记师傅上交代收款。',true);
        panel.querySelector('#ticket-collections-title')?.focus({preventScroll:true});
      }
    };
    const action=(kind,id='',title=billKinds[kind])=>bill.archived?'':`<button type="button" data-kind="${kind}" data-id="${id}">${title}</button>`;
    const label=r=>[r.prepaid_order?'留货预付款':r.prepaid_refund?'留货退款':billKinds[r.kind],billCategories[r.category],billMethods[r.method]].filter(Boolean).join(' · ');
    const pending=bill.sources.filter(s=>s.kind==='goods').length;
    panel.innerHTML=`<div class="customer-head"><h2>客户账单</h2><div class="customer-tools">
      ${ticket?action('service',ticket,'本单应收费'):action('goods','','记应收货款')}${action('receipt','','记收款')}</div></div>
      <div class="bill-balances"><span>客户还欠 <b>${feeMoney(bill.due)}</b></span><span>${bill.advance>bill.available?'可用余额':'客户余额'} <b>${feeMoney(bill.available)}</b></span>
        ${bill.advance>bill.available?`<span>留货预付款 <b>${feeMoney(bill.advance-bill.available)}</b></span>`:''}</div>
      ${ticket?ticketCollections(rows,ticket,action):''}
      ${pending?`<p class="state">${pending} 张出库或提货单还没记货款，暂未计入账单。</p>`:''}
      <details ${expanded?'open':''}><summary>账单明细与更多操作 · ${rows.length} 笔</summary>
        <div class="customer-tools">${['service','quote','opening'].map(k=>action(k)).join('')}<button data-export>导出全部</button><button data-print>打印筛选明细</button></div>
        ${rows.length?`<div class="grid two"><label class="field">账目范围<select data-range data-native-select><option value="all">全部记录</option><option value="due">还没收齐的账单</option><option value="goods">商品与报价</option><option value="service">售后收费</option><option value="cash">收付款与代收</option></select></label>
          <label class="field">日期或原单<input type="search" placeholder="如 2026-12 或单号" data-search></label></div>`:''}
        <small>留货预付款只抵对应要货单，取消时可退款或转余额。普通收款先抵最早的欠款。退款、上交代收款或撤销错账，请找到对应记录再操作。</small>
        ${rows.map(r=>`<article class="service-row" data-row="${r.id}"><strong>${r.day} · ${label(r)}　${feeMoney(r.amount)} ${!r.valid&&r.kind!=='reverse'?'（已撤销）':''}</strong>
          <small>${r.id.slice(0,8)}　${bill.unpaid[r.id]?`未收 ${feeMoney(bill.unpaid[r.id])} · `:''}${esc(r.label?.replace(/^[a-z]+(?= · )/,k=>billKinds[k]||k)||'')} · ${esc(r.note)} · ${esc(r.actor)}${r.kind==='collection'&&r.valid?' · 还需上交 '+feeMoney(r.held):''}</small>
          ${bill.allocations.filter(a=>a.receipt===r.id).map(a=>`<small>抵扣欠款 · 单号 ${a.charge.slice(0,8)} · ${feeMoney(a.amount)}</small>`).join('')}
          ${r.prepaid_order?`<small>本单可抵 ${feeMoney(bill.reserved[r.prepaid_order])} · <a href="#sales?customer=${cid}&order=${r.prepaid_order}">查看要货单</a></small>`:''}
          ${r.valid&&!r.prepaid_order&&!r.prepaid_refund?`<div class="bill-row-actions">${['opening','service','goods'].includes(r.kind)?action('credit',r.id):''}
          ${(['receipt','collection','release'].includes(r.kind)&&bill.available)||(r.prepaid_used&&bill.unallocated[r.id])?action('refund',r.id):''}
          ${r.held&&(!ticket||r.source!==ticket)?action('handover',r.id):''}${r.kind==='release'||r.prepaid_used?'':action('reverse',r.id)}</div>`:''}</article>`).join('')}
      </details>`;
    if(rows.length){
      const range=panel.querySelector('[data-range]'), search=panel.querySelector('[data-search]');
      const articles=[...panel.querySelectorAll('[data-row]')];
      range.onchange=search.oninput=()=>rows.forEach((r,i)=>{
        const match={all:true,due:bill.unpaid[r.id]>0,goods:['quote','goods'].includes(r.kind),
          service:r.kind==='service',cash:['release','receipt','refund','handover','collection'].includes(r.kind)};
        articles[i].hidden=!match[range.value]||![r.day,r.id,r.source,r.label,r.order_id].some(v=>v?.includes(search.value.trim()));
      });
    }
    panel.querySelectorAll('[data-kind]').forEach(b=>{
      b.onclick=()=>billEntry(b.dataset.kind,cid,bill,()=>refresh(!!b.closest('.ticket-collections')),b.dataset.id);
    });
    panel.querySelector('[data-print]').onclick=()=>{
      const visible=new Set([...panel.querySelectorAll('[data-row]:not([hidden])')].map(a=>a.dataset.row));
      printBill(bill.name+' · 客户对账单（筛选明细）　客户还欠 '+feeMoney(bill.due)+' · 可用余额 '+feeMoney(bill.available)+' · 留货预付款 '+feeMoney(bill.advance-bill.available),
        ['日期','单号','项目','金额','状态'],rows.filter(r=>visible.has(r.id)&&!['handover','reverse'].includes(r.kind))
        .map(r=>[r.day,r.id.slice(0,8),label(r),feeMoney(r.amount),r.valid?'有效':'已撤销']));
    };
    panel.querySelector('[data-export]').onclick=()=>exportBill('客户对账单',[
      [bill.name,'客户还欠',(bill.due/100).toFixed(2),'可用余额',(bill.available/100).toFixed(2),'留货预付款',((bill.advance-bill.available)/100).toFixed(2)],
      ['日期','项目','金额（元）','单号','原单','状态'],...rows.filter(r=>!['handover','reverse'].includes(r.kind))
        .map(r=>[r.day,label(r),(r.amount/100).toFixed(2),r.id,r.source,r.valid?'有效':'已撤销'])]);
  }catch(error){panel.textContent=error.message;}
}


function billCustomerOrders(groups,events,start){
  const byId=new Map(events.map(e=>[e.id,e]));
  const keys=new Set(groups.map(g=>g.id));
  return groups.map(g=>{
    const entries=g.ids.map(id=>byId.get(id)).reverse();
    const title=g.title.replace(/^\d{4}-\d{2}-\d{2} · /,'').replace(/ · [a-f0-9]{8}$/i,'');
    const status=g.voided?'已撤销':g.quote?'仅报价':g.due?(g.applied?'部分收款':'待收款'):
      g.reserved?'已预付':g.available?'有余额':g.has_charge?'已结清':g.refunded?'已退款':'已分配';
    const metrics=g.has_charge?[['原应收',g.gross],['退货或减免',g.credit],['已抵账',g.applied],['客户还欠',g.due]]:
      [['收款',g.received],['已退款',g.refunded],['留货预付',g.reserved],['可用余额',g.available]];
    return `<details class="bill-fee bill-customer" data-order="${esc(g.id)}">
      <summary><span class="bill-fee-title"><strong>${esc(title)}</strong>
        <span class="bill-fee-state ${g.due?'pending':''}">${status}</span>
        <small>${g.day<start?'往期 · ':''}${g.day} · 单号 ${g.id.slice(0,8)} · ${entries.length?entries.length+' 笔明细':'往期关联单'}</small></span>
        ${metrics.map(([label,value])=>`<span><small>${label}</small>${feeMoney(value)}</span>`).join('')}
      </summary>
      ${!entries.length&&g.has_charge&&g.previous_due!==g.due?`<small>本期收款分配有变化，原单欠款从 ${feeMoney(g.previous_due)} 变为 ${feeMoney(g.due)}。</small>`:''}
      ${!entries.length&&g.previous_due===g.due?'<small>本期没有新记录，欠款从此前结转。</small>':''}
      ${entries.map(e=>`<div class="bill-fee-line"><time>${e.day}</time><strong>${esc(e.label)}</strong>
        <span>${esc([e.method,e.context!==g.title?e.context:'',e.note].filter(Boolean).join(' · '))}<small>账目 ${e.id.slice(0,8)}</small></span>
        <b>${feeMoney(e.amount)}</b></div>`).join('')}
      ${g.links.map(link=>{
        const label=`${link.label==='抵入'?'来自':'用于'}单号 ${link.ref.slice(0,8)} · 抵账 ${feeMoney(link.amount)}`;
        return keys.has(link.ref)?`<button type="button" class="bill-allocation" data-related="${esc(link.ref)}">${label} →</button>`:`<small>${label}</small>`;
      }).join('')}
    </details>`;
  });
}

function billFeeOrders(events){
  const orders=new Map();
  for(const event of events){
    if(!orders.has(event.id))orders.set(event.id,[]);
    orders.get(event.id).push(event);
  }
  return [...orders.values()].map(entries=>{
    const work=entries.find(e=>e.label==='确认工费');
    const info=work||entries[0];
    const sum=label=>entries.reduce((n,e)=>n+(e.label===label?e.amount:0),0);
    const amount=work?work.amount:info.opening_due;
    const paid=sum('支付工费'),deducted=sum('抵扣工费'),due=amount-paid-deducted;
    const metrics=[[work?'确认工费':'此前未付',amount],['本期自扣',deducted],['门店本期已付',paid],['还需支付',due]];
    return `<details class="bill-fee">
      <summary><span class="bill-fee-title"><strong>${esc(info.actual_work||info.context)}</strong>
        <span class="bill-fee-state ${due?'pending':''}">${due?(paid||deducted?'部分结算':'未结算'):'已结清'}</span>
        <small>${work?work.day:'往期 · '+info.worked_on} · ${entries.length} 笔明细</small></span>
        ${metrics.map(([label,value])=>`<span><small>${label}</small>${feeMoney(value)}</span>`).join('')}
      </summary>
      ${info.actual_work&&info.context!==info.actual_work?`<small>原工单 · ${esc(info.context)}</small>`:''}
      ${entries.map(e=>`<div class="bill-fee-line"><time>${e.day}</time><strong>${e.label==='抵扣工费'?'师傅自扣':e.label==='支付工费'?'门店付款':'确认工费'}</strong>
        <span>${e===work?'':esc(e.note)}</span><b>${feeMoney(e.amount)}</b></div>`).join('')}
      <a href="${feeDetailLink(info.id)}">查看工费详情 →</a>
    </details>`;
  });
}

function billMetric(key,label,amount){
  const symbol={due:'wallet',charged_cents:'file',received_cents:'enter',advance:'book',confirmed:'check',
    paid:'exit',deducted:'clipboard',applied_net:'enter',opening:'history',total:'cart',credit:'history'};
  return `<div data-metric="${key}"${amount?'':' class="bill-zero"'}><small>${icon(symbol[key])}${label}</small><b>${feeMoney(amount)}</b></div>`;
}

function billGroupSummary({scope,name,id,count,flow,dueLabel,due,credit}){
  const symbol={customers:'people',workers:'wrench',suppliers:'box'};
  return `<summary class="sp-heading" data-scope="${scope}">
    <span class="sp-who">${icon(symbol[scope])}<span><strong>${esc(name)}</strong>
      <small>${id?esc(id.slice(0,6))+' · ':''}${count} 笔</small></span></span>
    ${flow.map(([label,amount])=>`<span class="sp-flow"><small>${label}</small><b>${feeMoney(amount)}</b></span>`).join('')}
    <span class="sp-balance"><small>${dueLabel}</small><b class="${due>0?'bill-outstanding':''}">${feeMoney(due)}</b>
      ${credit?`<small class="sp-credit">待退回 ${feeMoney(credit)}</small>`:''}</span>
  </summary>`;
}

async function billingPage(){
  const params=new URLSearchParams(location.hash.split('?')[1]);
  const views={customers:'客户对账',workers:'工费对账',suppliers:'供货商对账'};
  const scope=['suppliers','workers'].includes(params.get('view'))?params.get('view'):'customers';
  const tabs=`<nav class="stock-tabs bill-tabs">${Object.entries(views).map(([k,label])=>
    `<a data-scope="${k}" href="#billing?view=${k}" ${scope===k?'aria-current="page"':''}>${label}</a>`).join('')}</nav>`;
  if(scope==='suppliers')return supplierPage(tabs);
  const customer=scope==='customers',today=billDay(),first=today.slice(0,8)+'01';
  const dates=`required max="${today}"`;
  const businesses={all:'全部业务',goods:'要货货款',installation:'安装收费',repair:'维修收费'};
  const selectedBusiness=Object.hasOwn(businesses,params.get('business'))?params.get('business'):'all';
  const who=customer?'客户':'师傅',selected=params.get('person_id');
  const people=await api('/billing/people?scope='+scope);
  if(selected&&!people.some(p=>p.id===selected))throw new Error('未找到该账单，请从账务对账重新选择。');
  shell(customer?views[scope]:'工费账本','起止日期均计入，按北京时间统计。选择已结束的完整月份可保存核对结果。',`<div class="bill-navigation">${tabs}${customer?'':feeBookTabs(true)}</div>
    <section class="panel"><form id="bill-period">
      ${customer?`<div class="bill-business" role="group" aria-label="业务类型">
        ${Object.entries(businesses).map(([key,label])=>`<button type="button" data-business="${key}" aria-pressed="${key===selectedBusiness}">${label}</button>`).join('')}
      </div>`:''}
      <div class="field bill-person"><span>${who}</span><select name="person_id" aria-label="${who}">
        <option value="">全部${who}</option>
        ${people.map(p=>`<option value="${p.id}" ${p.id===selected?'selected':''}>${esc([p.name,p.phone,p.id.slice(0,8)].filter(Boolean).join(' · '))}</option>`).join('')}
      </select></div>
      ${field('开始日期','start',params.get('start')||first,dates,'date')}
      ${field('结束日期','end',params.get('end')||today,dates,'date')}
      <div class="customer-tools"><button class="primary">查询</button>
        <button type="button" data-range="current">本月</button><button type="button" data-range="last">上月</button></div>
      ${customer?'<a href="#service-search">客户管理</a>':''}
    </form></section>
    <div id="bill-period-view" class="grid" role="status"></div>`);
  const form=$('#bill-period'),root=$('#bill-period-view');
  const columns={
    customers:{opening:'此前客户欠款',charged_cents:'新增账款',received_cents:'已收金额',refunded_cents:'退款',due:'客户还欠',advance:'客户余额（含预付款）'},
    workers:{opening:'此前欠师傅',confirmed:'已确认工费',paid:'已付工费',deducted:'已抵扣工费',due:'还需付给师傅'}
  };
  let revision=0;
  async function load(){
    const request=++revision;
    const start=form.elements.start.value,end=form.elements.end.value;
    if(!form.checkValidity()||start>end){root.textContent='请选择有效日期，开始日期不能晚于结束日期。';return;}
    const range=`&start=${start}&end=${end}`;
    const person=form.elements.person_id.value;
    const business=customer?form.querySelector('[data-business][aria-pressed=true]').dataset.business:'all';
    const filtered=business!=='all';
    const typeQuery=filtered?'&business='+business:'';
    const filter=typeQuery+(person?'&person_id='+encodeURIComponent(person):'');
    const download=id=>`/api/billing/period?scope=${scope}${range}${typeQuery}&person_id=${id}&excel=true`;
    for(const link of document.querySelectorAll('.bill-tabs a[data-scope]:not([data-scope=suppliers])')){
      link.href='#billing?view='+link.dataset.scope+range+(link.dataset.scope===scope?filter:'');
    }
    if(request>1)history.replaceState(history.state,'','#billing?view='+scope+range+filter);
    root.textContent='正在核对…';
    try{
      const data=await api('/billing/period?scope='+scope+range+filter);
      if(!root.isConnected||request!==revision)return;
      function table(key,rows){
        const labels=columns[key];
        return `<div class="bill-table" tabindex="0"><table><thead><tr><th>${key==='customers'?'客户':'师傅'}</th>
          ${Object.values(labels).map(v=>`<th>${v}</th>`).join('')}</tr></thead><tbody>
          ${rows.map(row=>`<tr><th><a href="${key==='customers'?customerLink(row.id):'#work-fees?worker='+row.id}">${esc(row.name)} · ${row.id.slice(0,6)}</a></th>
            ${Object.keys(labels).map(k=>`<td data-title="${labels[k]}">${feeMoney(row[k])}</td>`).join('')}</tr>`).join('')}
          <tr><th>合计</th>${Object.keys(labels).map(k=>`<td data-title="${labels[k]}">${feeMoney(rows.reduce((n,r)=>n+r[k],0))}</td>`).join('')}</tr></tbody></table></div>`;
      }
      const title=views[scope],period=start+' 至 '+end;
      const status=data.changed?'与上次核对有差异':data.previous?'已核对':data.complete?'待核对':'';
      const labels=filtered?{opening:'此前客户欠款',charged_cents:'新增账款',applied_net:'本期净抵账',due:'客户还欠'}:columns[scope],keys=Object.keys(labels);
      const cutoff=new Date(Date.parse(start)-86400000).toISOString().slice(0,10);
      const openingNote=start==='0001-01-01'?'查询开始日前无历史记录':
        `截至 ${cutoff} ${customer?'的未结款项':'未结清的工费'}`;
      const flowKeys=customer?['charged_cents',filtered?'applied_net':'received_cents']:['confirmed','paid'];
      const cards=['due',...flowKeys,filtered?'opening':customer?'advance':'deducted'];
      const extraKeys=keys.filter(k=>k!=='due'&&!flowKeys.includes(k));
      const totals=Object.fromEntries(keys.map(k=>[k,data.rows.reduce((n,r)=>n+r[k],0)]));
      const rows=[...data.rows].sort((a,b)=>b.due-a.due||(data.details[b.id]?.length||0)-(data.details[a.id]?.length||0));
      const count=rows.reduce((n,r)=>n+(data.details[r.id]?.length||0),0);
      function group(row,i){
        const events=data.details[row.id]||[];
        const orders=customer?billCustomerOrders(data.orders[row.id],events,start):billFeeOrders(events);
        const link=customer?customerLink(row.id):'#work-fees?worker='+row.id;
        return `<details class="sp-group" ${i===0?'open':''}>
          ${billGroupSummary({scope,name:row.name,id:row.id,count:events.length,flow:flowKeys.map(k=>[labels[k],row[k]]),dueLabel:labels.due,due:row.due})}
          <div class="bill-breakdown">
            ${extraKeys.map(k=>`<div><small>${labels[k]}</small><b>${feeMoney(row[k])}</b>${k==='opening'?`<small>${openingNote}</small>`:''}</div>`).join('')}
            <div class="customer-tools"><a href="${link}">${customer?'客户详情':'工费账本'}</a>
              ${!person?`<a class="button" download href="${esc(download(row.id))}">单独导出</a>`:''}</div></div>
          <div class="sp-order">
            <div class="sp-detail-title"><strong>逐单明细 · ${orders.length} ${customer?'组':'单'} · ${events.length} 笔</strong>
            ${customer&&orders.length?`<small>按原单归集，截至 ${end}。展开查看所选期间的记录，抵账金额按实际分配计算。</small>`:''}
            </div>
            ${orders.join('')||'<small>所选日期内没有新记录，余额沿用之前的金额。</small>'}
          </div></details>`;
      }
      root.innerHTML=`<section class="panel sp-summary">${cards.map(k=>billMetric(k,labels[k],totals[k])).join('')}</section>
        ${data.alerts?.length?`<details class="panel"><summary>所选期间工费需留意 · ${data.alerts.length} 笔</summary>
          ${data.alerts.map(a=>`<p><a href="${feeDetailLink(a.id)}">${esc(a.worker)} · ${a.day}</a>　${a.flags.join('、')}</p>`).join('')}</details>`:''}
        <section class="panel sp-list"><div class="section-head"><div><h2>${filtered?businesses[business]:customer?'客户往来':'师傅工费'} · ${rows.length} 位 · ${count} 笔</h2>
        <small>${period} ${status} ${data.saved_at?' · 上次核对 '+stamp(data.saved_at):''}</small></div>
        <div class="customer-tools">${!person||rows.length?`<a class="button" id="bill-export" download href="${esc(person?download(person):'/api/billing/period?scope='+scope+range+typeQuery+'&excel=true')}">${person?'导出个人账单':'导出 Excel'}</a>`:''}
        ${data.complete&&(!data.previous||data.changed)?`<button class="primary" id="bill-save">确认本月${title}</button>`:''}</div></div>
        <small>${filtered?'本期净抵账包含分到这类业务的收款、余额抵扣和撤销。全部收付款和未分配余额请看「全部业务」。':
          customer?`${labels.opening} ${feeMoney(totals.opening)} · 期间退款 ${feeMoney(totals.refunded_cents)}<br>${openingNote}，含本期补录的历史欠款。负数表示客户有余额。新增账款已扣除退货和减免。欠款和余额算到结束日。`:
          `${labels.opening} ${feeMoney(totals.opening)}<br>${openingNote}。工费按工作日统计，付款和抵扣按实际日期统计，未付金额算到结束日。`}</small>
        ${rows.map(group).join('')||'<p class="state">截至所选日期暂无账目。</p>'}
        ${data.changed?`<details><summary>查看上次核对</summary>${table(scope,data.previous)}</details>`:''}</section>`;
      for(const button of root.querySelectorAll('[data-related]')){
        button.onclick=()=>{
          const target=button.closest('.sp-order').querySelector(`[data-order="${button.dataset.related}"]`);
          target.open=true;
          target.querySelector('summary').focus({preventScroll:true});
          target.scrollIntoView({block:'center'});
        };
      }
      const save=root.querySelector('#bill-save');
      if(save)save.onclick=()=>billDialog('确认 '+start.slice(0,7)+' '+title,'<p>仅保存本页的核对结果。后续金额变化可与上次结果对比。</p>',
        '/billing/period',()=>({scope,first:start,revision:data.revision}),load);
    }catch(error){if(request===revision)root.textContent=error.message;}
  }
  form.onsubmit=e=>{e.preventDefault();load();};
  form.oninput=e=>{
    revision++;
    if(e.target===form.elements.person_id){load();return;}
    root.textContent='条件已修改，请选定'+who+'或点击查询。';
  };
  const businessButtons=form.querySelectorAll('[data-business]');
  for(const button of businessButtons)button.onclick=()=>{
    for(const option of businessButtons)option.setAttribute('aria-pressed',String(option===button));
    load();
  };
  for(const button of form.querySelectorAll('[data-range]'))button.onclick=()=>{
    const last=new Date(Date.parse(first)-86400000).toISOString().slice(0,10);
    const previous=button.dataset.range==='last';
    form.elements.start.value=previous?last.slice(0,8)+'01':first;
    form.elements.end.value=previous?last:today;
    load();
  };
  await load();
}

async function ticketBilling(panel,t,owner){
  if(!owner){
    let rows;
    try{rows=await api('/billing/collect/'+t.id);}catch(error){panel.textContent=error.message;return;}
    panel.innerHTML='<button type="button">登记本人代收</button>'+rows.map(r=>
      `<p>${r.day} · 代收 ${feeMoney(r.amount)} · 还需上交 ${feeMoney(r.held)}</p>`).join('');
    panel.firstChild.onclick=()=>billEntry('collection',null,{name:'本次上门',rows:[],sources:[]},
      ()=>ticketBilling(panel,t,false),t.id);
    return;
  }
  try{
    const link=await api('/tickets/contacts/'+t.contact_id+'/customer');
    if(link.customer_id)return customerBill(panel,link.customer_id,t.id);
    panel.innerHTML=`<a href="${serviceHistoryLink(t.contact_id)}&link=1">关联客户后登记收费</a>`;
  }catch(error){panel.textContent=error.message;}
}

const supplierStates={all:'全部',due:'待付款',refund:'待退回',missing:'待补资料',settled:'已结清'};
const supplierActions={price:'修改进货资料',pay:'登记付款',refund:'登记收到退款',cancel:'撤销错账'};

function supplierDialog(row,kind,source,refresh){
  const edit=kind==='price',undo=kind==='cancel',limit=kind==='pay'?row.due:row.credit;
  const entry=row.entries.find(e=>e.operation_id===source);
  const title=edit&&row.status==='missing'?'补全进货资料':supplierActions[kind];
  const info=`<div class="sp-context"><strong>${esc(row.supplier||'未登记供货商')} · ${esc(row.model)} × ${row.quantity} 台</strong>
    <small>${row.day} · ${esc(row.warehouse)} · 单号 ${row.id.slice(0,8)}</small></div>`;
  let fields;
  if(edit){
    fields=field('供货商','supplier',row.supplier,'required maxlength="100"'+(row.paid?' readonly':''))+
      feeMoneyField('进货单价（元/台）','unit',row.unit==null?'':(row.unit/100).toFixed(2),true)+
      '<strong id="sp-estimate"></strong><small>同步更新进货分析，保留修改记录。已有付款时不能更换供货商。</small>';
  }else if(undo){
    fields=`<strong>${entry.day} · ${supplierActions[entry.kind]} ${feeMoney(entry.amount)}</strong>
      <small>仅撤销错误记录，保留原明细。不会实际转账。</small>`;
  }else{
    fields=`<strong>${kind==='pay'?'本单还需付':'本单待退回'} ${feeMoney(limit)}</strong>`+
      field(kind==='pay'?'实际付款（元）':'实际收到退款（元）','amount',(limit/100).toFixed(2),'required inputmode="decimal" maxlength="15"')+
      billSelect('方式','method',[['','请选择'],...Object.entries(billMethods)])+billDate()+
      '<small>仅登记已发生的款项，可分次填写，不会实际转账。</small>';
  }
  const form=billDialog(title,info+fields+field(undo?'撤销原因':'备注（选填）','note','','maxlength="500"'+(undo?' required':'')),
    '/inventory/suppliers/'+row.id,v=>{
      const base={kind,version:row.version,sequence:row.sequence,note:v.note.trim()};
      if(undo){
        if(!base.note)throw new Error('请填写撤销原因。');
        return {...base,source};
      }
      if(edit){
        const supplier=v.supplier.trim(),unit_cents=feeCents(v.unit.trim());
        if(!supplier||unit_cents==null)throw new Error('请填写供货商和单价。');
        return {...base,purchase:{supplier,unit_cents}};
      }
      if(!/^\d{1,12}(\.\d{1,2})?$/.test(v.amount.trim()))throw new Error('请输入金额，最多两位小数。');
      const amount=Math.round(Number(v.amount)*100);
      if(amount<=0||amount>limit)throw new Error('金额须大于零且不能超过 '+feeMoney(limit));
      return {...base,day:v.day,amount,method:v.method};
    },refresh);
  form.querySelector('[type=submit]').textContent=undo?'确认撤销':edit?'确认保存':'确认登记';
  if(edit){
    const input=form.elements.unit,estimate=form.querySelector('#sp-estimate');
    input.oninput=()=>{
      try{
        const cents=feeCents(input.value.trim());
        estimate.textContent=cents==null?'':'本单货款 '+feeMoney(cents*row.quantity);
      }catch{estimate.textContent='请填写有效单价';}
    };
    input.oninput();
  }
}

function supplierOrder(r){
  const button=(action,label,source='')=>`<button type="button" data-action="${action}" data-source="${source}" class="${!source&&action!=='price'?'primary':''}">${label}</button>`;
  const cancelled=new Set(r.entries.map(e=>e.source));
  const history=r.entries.slice().reverse().map(e=>{
    const voided=cancelled.has(e.operation_id),cash=['pay','refund'].includes(e.kind);
    const detail=cash?feeMoney(e.amount)+' · '+billMethods[e.method]:e.purchase?
      esc(e.purchase.supplier)+' · 单价 '+feeMoney(e.purchase.unit_cents):'原记录 '+e.source.slice(0,8);
    return `<div class="sp-event"><div><b>${e.day||e.at.slice(0,10)} · ${supplierActions[e.kind]} ${detail} ${voided?'（已撤销）':''}</b>
      <small>${esc(e.actor)} · ${e.at.slice(0,16).replace('T',' ')} 登记 · ${e.operation_id.slice(0,8)} ${esc(e.note)}</small></div>
      ${cash&&!voided?button('cancel','撤销错账',e.operation_id):''}</div>`;
  }).join('');
  const missing=r.status==='missing';
  return `<article class="sp-order" data-order="${r.id}"><div class="sp-line">
    <div><strong>${esc(r.model)} × ${r.quantity} 台</strong><small>${r.day} · ${esc(r.warehouse)} · ${r.id.slice(0,8)}</small></div>
    <div><small>本单货款</small><b>${r.total==null?'待填单价':feeMoney(r.total)}</b></div>
    <div><small>已付净额</small><b>${feeMoney(r.paid)}</b></div>
    <div class="sp-${r.status}"><small>${r.status==='settled'?'还需付':supplierStates[r.status]}</small><b>${missing?(!r.supplier?'缺供货商':'缺单价'):feeMoney(r.due||r.credit)}</b></div>
    ${missing?button('price','补全资料'):r.due?button('pay','登记付款'):r.credit?button('refund','收到退款'):'<span class="sp-ok">已结清</span>'}
    </div><details><summary>单据与往来记录 · ${r.entries.length}</summary>
      <div class="sp-event"><div>进货单价 ${r.unit==null?'未登记':feeMoney(r.unit)} · ${esc(r.note||'无到货备注')}<small>入库单号 ${r.id}</small></div>
      ${missing?'':button('price','修改资料')}</div>${history}</details></article>`;
}

async function supplierPage(tabs){
  shell('供货商对账','按入库日查单，付款和退款统计至当前。选择开始日期可查看此前欠款。',`${tabs}
    <section class="panel"><form id="sp-query">
      <div class="field sp-supplier"><span>供货商</span><select name="exact_supplier" aria-label="供货商"><option value="">全部供货商</option></select></div>
      ${field('入库日期从','start','','','date')}${field('入库日期至','end','','','date')}
      ${billSelect('对账状态','status',Object.entries(supplierStates))}
      <button class="primary">查询</button><button type="reset">重置</button>
    </form></section><div id="sp-results" class="grid" aria-live="polite"></div>`);
  const form=$('#sp-query'),root=$('#sp-results');
  let revision=0;
  const picker=form.elements.exact_supplier;
  async function load(query,focus,success=false,refreshNames=false){
    const request=++revision;
    root.textContent='正在核对货款…';
    try{
      const url='/inventory/suppliers?';
      const filters=new URLSearchParams(query);
      const selected=filters.get('exact_supplier');
      const all=!selected&&!filters.has('start')&&!filters.has('end')&&filters.get('status')==='all';
      const [{groups,cutoff},directory]=await Promise.all([api(url+query),!all&&refreshNames?api(url):null]);
      const choices=all?groups:directory?.groups;
      if(!root.isConnected||revision!==request)return;
      if(choices){
        const names=choices.map(g=>g.name).filter(Boolean).sort((a,b)=>a.localeCompare(b,'zh-CN'));
        if(selected&&!names.includes(selected))names.push(selected);
        picker.innerHTML=`<option value="">全部供货商</option>${names.map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('')}`;
        picker.value=selected||'';
      }
      function download(name){
        const params=new URLSearchParams(query);
        if(name)params.set('exact_supplier',name);
        params.set('excel','true');
        return esc('/api'+url+params.toString());
      }
      const sum=k=>groups.reduce((n,g)=>n+g[k],0);
      const dueLabel=cutoff?'本期入库还需付':'还需付';
      const opening=value=>`<div class="sp-opening">此前欠供货商 <b>${feeMoney(value)}</b><small>截至 ${cutoff} 的未付货款</small></div>`;
      const cards=[['due',dueLabel],['total','已登记货款'],['paid','已付净额'],['credit','待退回']];
      root.innerHTML=`${success?'<div class="state success" role="status">已保存，以下为当前筛选结果。</div>':''}<section class="panel sp-summary">${cards.map(([k,label])=>billMetric(k,label,sum(k))).join('')}</section>
        <section class="panel sp-list"><div class="section-head"><h2>进货对账 · ${groups.reduce((n,g)=>n+g.orders.length,0)} 笔</h2>
          <div class="customer-tools"><a href="#business-report?view=stock">进货分析</a>
          ${groups.length?`<a download class="button" href="${download(selected)}">${selected?'导出该供货商账单':'导出 Excel'}</a>`:''}</div></div>
        ${cutoff?`<div class="sp-opening-line">${opening(sum('opening'))}<small>此前欠款按当时的有效付款和退款计算，不计入本期入库还需付。<br>对账状态只筛选本期入库单。</small></div>`:''}
        <small>已付净额已扣除退款。${sum('missing')?`${sum('missing')} 笔资料不全，缺单价的暂不计货款。`:''}</small>
        ${groups.map((g,i)=>`<details class="sp-group" ${focus?g.orders.some(r=>r.id===focus)?'open':'':i===0?'open':''}>
          ${billGroupSummary({scope:'suppliers',name:g.name||'未登记供货商',count:g.orders.length,
            flow:[['货款',g.total],['已付净额',g.paid]],dueLabel,due:g.due,credit:g.credit})}
          ${cutoff||(!selected&&g.name)?`<div class="customer-tools sp-export">
            ${cutoff?opening(g.opening):`<strong>入库明细 · ${g.orders.length} 笔</strong>`}
            ${!selected&&g.name?`<a download class="button" href="${download(g.name)}">单独导出</a>`:''}</div>`:''}
          ${!g.orders.length?'<small class="sp-order">本期没有新入库单。清空入库日期后可查看原单和最新付款情况。</small>':''}
          ${g.orders.map(supplierOrder).join('')}</details>`).join('')||'<p class="state">没有符合条件的入库单。可重置筛选，或前往 <a href="#inbound">入库登记</a>。</p>'}</section>`;
      if(focus){
        const target=[...root.querySelectorAll('[data-order]')].find(el=>el.dataset.order===focus);
        target?.scrollIntoView({block:'nearest'});
      }
      root.onclick=e=>{
        const btn=e.target.closest('button[data-action]');
        if(!btn)return;
        const row=groups.flatMap(g=>g.orders).find(r=>r.id===btn.closest('[data-order]').dataset.order);
        supplierDialog(row,btn.dataset.action,btn.dataset.source,()=>{
          load(query,row.id,true,btn.dataset.action==='price');
        });
      };
    }catch(error){if(request===revision)root.textContent=error.message;}
  }
  const search=focus=>{
    const query=new URLSearchParams(new FormData(form));
    for(const key of ['start','end','exact_supplier'])if(!query.get(key))query.delete(key);
    return load(query.toString(),focus);
  };
  form.onsubmit=e=>{e.preventDefault();search();};
  form.oninput=e=>{
    revision++;
    if(e.target===picker&&form.checkValidity()){search();return;}
    root.textContent='条件已修改，请选定供货商或点击查询。';
  };
  form.onreset=()=>setTimeout(search,0);
  await search(new URLSearchParams(location.hash.split('?')[1]).get('order'));
}
