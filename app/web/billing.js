'use strict';

const billKinds={release:'预付款转余额',goods:'应收货款',service:'售后收费',receipt:'客户收款',opening:'历史欠款',quote:'留货报价',
  credit:'退货或减免金额',refund:'退款',reverse:'撤销错账',collection:'师傅代收',handover:'师傅上交代收款'};
const billMethods={cash:'现金',wechat:'微信',bank:'转账',other:'其他'};
const billCategories={visit:'上门费',material:'材料费',install:'安装费',repair:'维修费',warranty:'保内免收'};
const billDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
const billDate=(label='实际日期')=>field(label,'day',billDay(),'required max="'+billDay()+'"','date');
const billSelect=(label,name,items)=>`<label class="field">${label}<select name="${name}" required data-native-select>
  ${items.map(([key,text])=>`<option value="${esc(key)}">${esc(text)}</option>`).join('')}</select></label>`;

function billDialog(title,fields,path,body,done){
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
  dialog.showModal();
  return f;
}

function bindBatchPay(panel,rows,refresh){
  const box=panel.querySelector('#batch-pay');
  panel.onchange=()=>{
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
    ${choose?billSelect(sales?'选择该客户的出库或提货单':'选择原单','source',[['','请选择'],...choices.map(s=>[s.id,s.label])]):''}
    ${sales?feeMoneyField('成交单价（元）','unit','',true)+feeMoneyField('本单优惠（元）','discount','0',true)+'<b data-total></b>':''}
    ${service?billSelect('收费项目','category',Object.entries(billCategories)):''}
    ${sales||reverse?'':feeMoneyField(kind==='quote'?'约定单价（元，不算欠款）':'金额（元）','amount',kind==='handover'?(target.held/100).toFixed(2):'',true)}
    ${money?billSelect('收付款方式','method',[['','请选择'],...Object.entries(billMethods)]):''}
    ${billDate()}${field(reverse?'撤销原因':'依据或备注','note','','required maxlength="500"')}
    <small>${({credit:'只减少客户应付金额。退货入库、退钱给客户都要另行登记。',receipt:'先抵扣最早的欠款，剩下的钱留在客户余额里。',
      reverse:'仅用于记错账。撤销后保留原记录，重新计算余额，不会退钱给客户。',refund:'仅登记已经退回的款项。',goods:'按整张出库单登记，不再次扣减库存。',
      collection:'仅登记实际代收款，上交门店或抵扣工费的金额由老板核对。'})[kind]||'请核对原单与金额后确认。'}</small>`,
    kind==='collection'?'/billing/collect/'+source:'/billing/customers/'+cid,v=>{
      const unit=sales?feeCents(v.unit):null,discount=sales?feeCents(v.discount):0;
      const amount=sales?choices.find(s=>s.id===v.source).quantity*unit-discount:reverse?0:feeCents(v.amount);
      if(sales&&amount<=0)throw new Error('请核对成交金额和优惠。');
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
    const remove=$('#delete-profile');
    if(rows.length&&remove){
      remove.disabled=true;
      remove.closest('section').querySelector('small').textContent='已有账务记录，需保留客户和账单。';
    }
    const refresh=()=>customerBill(panel,cid,ticket,true);
    const act=(kind,id)=>billEntry(kind,cid,bill,refresh,id);
    const action=(kind,id='',title=billKinds[kind])=>`<button type="button" data-kind="${kind}" data-id="${id}">${title}</button>`;
    const label=r=>[r.prepaid_order?'留货预付款':r.prepaid_refund?'留货退款':billKinds[r.kind],billCategories[r.category],billMethods[r.method]].filter(Boolean).join(' · ');
    const pending=bill.sources.filter(s=>s.kind==='goods').length;
    panel.innerHTML=`<div class="customer-head"><h2>客户账单</h2><div class="customer-tools">
      ${ticket?action('service',ticket,'本单收费'):action('goods','','记应收货款')}${action('receipt','','记收款')}</div></div>
      <div class="bill-balances"><span>客户还欠 <b>${feeMoney(bill.due)}</b></span><span>${bill.advance>bill.available?'可用余额':'客户余额'} <b>${feeMoney(bill.available)}</b></span>
        ${bill.advance>bill.available?`<span>留货预付款 <b>${feeMoney(bill.advance-bill.available)}</b></span>`:''}</div>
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
          ${r.held?action('handover',r.id):''}${r.kind==='release'||r.prepaid_used?'':action('reverse',r.id)}</div>`:''}</article>`).join('')}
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
    panel.querySelectorAll('[data-kind]').forEach(b=>{b.onclick=()=>act(b.dataset.kind,b.dataset.id);});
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


async function billingPage(){
  const month=billDay().slice(0,7);
  shell('账务对账','按北京时间核对客户往来和师傅工费，每月结束后可保存对账结果',`
    <section class="panel customer-head"><label>对账月份 <input type="month" id="bill-month" value="${month}" max="${month}"></label>
      <div class="customer-tools"><a href="#service-search">客户管理</a><a href="#work-fees">工费台账</a></div></section>
    <div id="bill-month-view" class="grid" role="status"></div>`);
  const picker=$('#bill-month'),root=$('#bill-month-view');
  const columns={
    customers:{opening:'月初欠款',charged_cents:'本月新增应收',received_cents:'已收',refunded_cents:'退款',due:'客户还欠',advance:'余额含留货预付'},
    workers:{opening:'月初待付',confirmed:'确认工费',paid:'已付',deducted:'已扣',due:'剩余待付'}
  };
  async function load(){
    const first=picker.value+'-01';
    if(!picker.value||!picker.validity.valid){root.textContent='请选择有效月份。';return;}
    root.textContent='正在核对…';
    try{
      const data=await api('/billing/month?first='+first);
      if(!root.isConnected||first!==picker.value+'-01')return;
      function table(key,rows){
        const labels=columns[key];
        return `<div class="bill-table" tabindex="0"><table><thead><tr><th>${key==='customers'?'客户':'师傅'}</th>
          ${Object.values(labels).map(v=>`<th>${v}</th>`).join('')}</tr></thead><tbody>
          ${rows.map(row=>`<tr><th><a href="${key==='customers'?customerLink(row.id):'#work-fees?worker='+row.id}">${esc(row.name)} · ${row.id.slice(0,6)}</a></th>
            ${Object.keys(labels).map(k=>`<td data-title="${labels[k]}">${feeMoney(row[k])}</td>`).join('')}</tr>`).join('')}
          <tr><th>合计</th>${Object.keys(labels).map(k=>`<td data-title="${labels[k]}">${feeMoney(rows.reduce((n,r)=>n+r[k],0))}</td>`).join('')}</tr></tbody></table></div>`;
      }
      root.innerHTML=`<section class="panel customer-head"><div><b>${data.changed?'与上次核对有差异':data.previous?'已核对':data.complete?'待核对':'本月进行中'}</b>
        <small class="directory-note">${data.saved_at?'上次核对 '+stamp(data.saved_at):'按有效单据计算，未登记金额不计入'}</small></div>
        <div class="customer-tools"><button id="bill-export">导出本月</button>
        ${data.complete&&(!data.previous||data.changed)?'<button class="primary" id="bill-save">确认月度对账</button>':''}</div></section>
        ${data.alerts.length?`<details class="panel"><summary>当前工费需留意 · ${data.alerts.length} 笔（不限月份）</summary>
          ${data.alerts.map(a=>`<p><a href="${feeDetailLink(a.id)}">${esc(a.worker)} · ${a.day||'日期未定'}</a>　${a.flags.join('、')}</p>`).join('')}</details>`:''}
        ${['customers','workers'].map(k=>`<section class="panel"><h2>${k==='customers'?'客户往来':'师傅工费'}</h2>
          <small>${k==='customers'?'月初欠款为负数，表示客户还有余额。新增应收已减去退货和减免金额。师傅代收的钱上交时不重复计算。':'工费按工作日期统计，付款和抵扣按实际日期统计。尚未确认的申报不计入。'}</small>
          ${table(k,data[k])}${data.changed?`<details><summary>查看上次核对</summary>${table(k,data.previous[k])}</details>`:''}</section>`).join('')}`;
      root.querySelector('#bill-export').onclick=()=>exportBill('内部对账-'+picker.value,
        Object.keys(columns).flatMap(k=>[[k==='customers'?'客户':'师傅','编号',...Object.values(columns[k])],
          ...data[k].map(r=>[r.name,r.id,...Object.keys(columns[k]).map(c=>(r[c]/100).toFixed(2))])]));
      const save=root.querySelector('#bill-save');
      if(save)save.onclick=()=>billDialog('确认 '+picker.value+' 对账','<p>保存后仍可记账。金额有变化时，可以和上次结果对比。</p>',
        '/billing/month',()=>({first,revision:data.revision}),load);
    }catch(error){root.textContent=error.message;}
  }
  const view=picker.closest('#main')?.viewState;
  if(view?.month)picker.value=view.month;
  picker.onchange=()=>{if(view)view.month=picker.value;load();};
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
