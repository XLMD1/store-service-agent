'use strict';

const feeStatuses={returned:'退回补充',cancelled:'已作废',mixed:'已结清（抵扣加付款）',free:'无需支付',assigned:'待申报',review:'待核对',payable:'待付',deducted:'已扣',paid:'已付'};
const feeKinds={installation:'安装',repair:'维修'};
const feeEvents={request_deduction:'申报自扣',confirm_deduction:'确认自扣',reject_deduction:'退回自扣',report:'提交申报',approve:'确认应付',deducted:'登记已扣',paid:'登记已付',
  return:'退回补充',cancel:'作废申报',reopen:'撤销最近一笔',correct_amount:'更正应付金额',proxy:'老板代记',backfill:'补录旧单'};
const feePath='/work-fees';
const feeDisplay=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const feeMoney=cents=>cents==null?'—':`¥${feeDisplay.format(cents/100)}`;
const feeDetailLink=id=>'#work-fee?id='+encodeURIComponent(id);

function feeCents(value){
  if(value==='')return null;
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(value))throw new Error('请输入有效金额，最多保留两位小数。');
  const [yuan,fraction='']=value.split('.');
  return Number(yuan)*100+Number(fraction.padEnd(2,'0'));
}

function feeMoneyField(label,name,value='',required=false){
  return field(label,name,value,`inputmode="decimal" maxlength="10" ${required?'required':''}`);
}

function feeSelect(label,name,entries,blank){
  return `<label class="field"><span>${label}</span><select name="${name}" ${blank?'':'required'}>
    ${blank?`<option value="">${blank}</option>`:''}
    ${entries.map(([value,text])=>`<option value="${esc(value)}">${esc(text)}</option>`).join('')}
  </select></label>`;
}

function workFields(schedule){
  return `${feeSelect('工作类型','kind',Object.entries(feeKinds))}
    ${field('地点','location','','required maxlength="500"')}
    ${field(schedule?'安排内容':'做了什么','description','','required maxlength="2000"')}
    ${schedule?field('安排日期','scheduled_on','','required','date'):''}
    <details><summary>关联单据（可选）</summary>
      ${field('售后档案编号','service_record_id','','maxlength="36"')}
      ${field('原单号','reference','','maxlength="100"')}
    </details>`;
}

function workPayload(form){
  const values=new FormData(form);
  return Object.fromEntries(['kind','location','description','scheduled_on','service_record_id','reference']
    .map(name=>[name,values.get(name)?.trim()||null]));
}

function feeCalculation(amounts,pending=0,confirmed=null,parts=[]){
  const total=amounts.reduce((sum,n)=>sum+n,0);
  const base=confirmed??total;
  const deductions=parts.filter(p=>p.action==='deducted').reduce((n,p)=>n+p.amount_cents,0);
  const paid=parts.filter(p=>p.action==='paid').reduce((n,p)=>n+p.amount_cents,0);
  const due=base-deductions-paid-pending;
  const expression=confirmed!==null&&base!==total?feeMoney(base):amounts.map(feeMoney).join(' + ');
  const minus=[deductions,paid,pending].filter(Boolean).map(n=>' − '+feeMoney(n)).join('');
  return `<div class="fee-math">
    <div><span>申报总额</span><b>${feeMoney(total)}</b></div>
    ${base!==total&&amounts.length>1?`<small>${amounts.map(feeMoney).join(' + ')} = ${feeMoney(total)}</small>`:''}
    ${base!==total?`<div><span>老板核定金额</span><b>${feeMoney(base)}</b></div>`:''}
    ${deductions?`<div><span>已确认抵扣</span><b>− ${feeMoney(deductions)}</b></div>`:''}
    ${paid?`<div><span>门店已付</span><b>− ${feeMoney(paid)}</b></div>`:''}
    ${pending?`<div><span>师傅自扣（待核对）</span><b>− ${feeMoney(pending)}</b></div>`:''}
    ${due<0?'<p>自扣金额超过可扣工费，请核对。</p>':`
      ${minus||amounts.length>1&&base===total?`<small>${expression}${minus} = ${feeMoney(due)}</small>`:''}
      <div class="fee-due"><span>${confirmed===null||pending?'预计还需支付':'还需支付'}</span><strong>${feeMoney(due)}</strong></div>`}
  </div>`;
}

function claimBreakdown(row){
  const items=row.report.items;
  const active=!['cancelled','returned'].includes(row.state);
  return `<div class="claim-breakdown">
    ${items.map(item=>`<div><span>${esc(item.name)}${item.quantity>1?` <small>数量 ${item.quantity}，已合计</small>`:''}</span><b>${feeMoney(item.amount_cents)}</b></div>`).join('')}
    ${active?feeCalculation(items.map(item=>item.amount_cents),row.report.pending_deduction?.amount_cents,
      row.confirmed_cents,row.settlement?.parts||(row.settlement?[row.settlement]:[])):
      `<div>申报总额 <b>${feeMoney(row.claimed_cents)}</b></div>`}
  </div>`;
}

function feeItemFields(item={}){
  return `<div class="reservation" data-fee-item>
    ${field('工费项目','item_name',item.name||'','required maxlength="100"')}
    <div class="grid two">${field('数量','item_quantity',item.quantity??1,'required min="1" max="10000" step="1"','number')}
    ${feeMoneyField('本项合计（元，不再乘数量）','item_amount',item.amount_cents==null?'':(item.amount_cents/100).toFixed(2),true)}</div>
    <button type="button" data-remove-fee-item>移除本项</button>
  </div>`;
}

function deductionFields(pending,standalone=false){
  return `<div class="fee-deduct">
    ${standalone?'':'<label class="check"><input type="checkbox" name="self" '+(pending?'checked':'')+'> 已自行扣取工费</label>'}
    <fieldset data-deduction ${standalone||pending?'':'hidden disabled'}>
      <div class="grid two">${feeMoneyField('已扣金额（元）','taken',pending?(pending.amount_cents/100).toFixed(2):'',true)}
      ${field('扣取日期','taken_day',pending?.occurred_on||billDay(),'required max="'+billDay()+'"','date')}</div>
      <output aria-live="polite"></output>
    </fieldset></div>${standalone?'':'<div data-fee-preview aria-live="polite"></div>'}`;
}

function bindDeduction(form,pending,remaining){
  const box=form.querySelector('[data-deduction]');
  if(!box)return;
  const f=form.elements;
  if(pending?.collection_id)box.dataset.originalCollection=pending.collection_id;
  let edited=!!pending;
  const update=e=>{
    if(e?.target.name==='confirmed')return;
    if(f.confirmed)f.confirmed.checked=false;
    box.disabled=box.hidden=!!f.self&&!f.self.checked;
    if(f.taken&&e?.target===f.taken)edited=true;
    const preview=form.querySelector('[data-fee-preview]');
    const output=box.querySelector('output');
    try{
      const amounts=[...form.querySelectorAll('[name=item_amount]')].map(input=>feeCents(input.value.trim()));
      const total=remaining??amounts.reduce((a,b)=>a+b,0);
      if(!edited&&!box.hidden)f.taken.value=total?(total/100).toFixed(2):'';
      const taken=box.hidden?0:feeCents(f.taken.value.trim());
      const invalid=!box.hidden&&(!taken||taken>total);
      output.textContent=invalid?'请核对扣取金额':preview?'':'核对通过后还需付 '+feeMoney(total-taken);
      if(preview){
        if(box.hidden||amounts.includes(null)||invalid)preview.textContent='';
        else preview.innerHTML=feeCalculation(amounts,taken);
      }
    }catch{
      if(preview)preview.textContent='';
      output.textContent='请核对扣取金额';
    }
  };
  form.addEventListener('input',update);

  update();
}

function deductionPayload(form,total){
  const f=form.elements;
  if(!f.taken||f.self&&!f.self.checked)return null;
  const amount=feeCents(f.taken.value.trim());
  if(!amount||amount>total)throw new Error('扣取金额应大于零且不能超过工费。');
  const workDate=f.worked_on||f.completed_on;
  if(workDate&&f.taken_day.value<workDate.value)throw new Error('扣取日期不能早于工作日期。');
  const original=form.querySelector('[data-deduction]').dataset.originalCollection;
  return {amount_cents:amount,occurred_on:f.taken_day.value,...(original?{collection_id:original}:{})};
}

function feeTableRow(item={}){
  const quantity=item.quantity??1;
  return `<tr data-fee-item>
    <td><input name="item_name" aria-label="收费项目" placeholder="如 安装费" maxlength="100" required value="${esc(item.name||'')}">
      ${quantity>1?`<small>原数量 ${quantity}，金额填合计</small>`:''}
      <input type="hidden" name="item_quantity" value="${quantity}"></td>
    <td><input name="item_amount" inputmode="decimal" aria-label="金额（元）" maxlength="10" placeholder="0.00" required
      value="${item.amount_cents==null?'':(item.amount_cents/100).toFixed(2)}"></td>
    <td><button type="button" data-remove-fee-item aria-label="删除本行">×</button></td>
  </tr>`;
}

function notebookFields(report,row){
  const day=billDay();
  return `${field('工作日期','worked_on',report?.worked_on||row?.claim?.completed_on||day,'required max="'+day+'"','date')}
    ${field('干了什么活','result',report?.result||row?.feedback||'','required maxlength="2000" placeholder="例如 样例小区，给张师傅装了 2 台热水器"')}
    ${feeItemSheet(report)}
    ${row?check('已核对工费明细和合计。'):''}`;
}

function feeItemSheet(report){
  return `<div class="fee-sheet">
      <table aria-label="工费明细">
        <thead><tr><th scope="col">收费项目</th><th scope="col">金额（元）</th><th aria-label="操作"></th></tr></thead>
        <tbody data-fee-items>${(report?.items||[{}]).map(feeTableRow).join('')}</tbody>
        <tfoot><tr><td colspan="3"><div><button type="button" data-add-fee-item>＋ 添加一行</button>
          <span>合计 <output data-fee-total aria-live="polite"></output></span></div></td></tr></tfoot>
      </table>
    </div>
    ${report?.reported_deduction_cents?feeMoneyField('已自行扣过的金额（元，可选）','reported_deduction',
      (report.reported_deduction_cents/100).toFixed(2)):deductionFields(report?.pending_deduction)}`;
}

function backfillReportFields(){
  return `${field('实际工作日期','worked_on',billDay(),'required','date')}
    ${field('实际情况','result','','required maxlength="2000"')}
    <div><h3>工费明细</h3><div data-fee-items>${feeItemFields()}</div>
      <div class="fee-additions"><button type="button" data-add-fee-item>添加工费项目</button></div></div>
    ${feeMoneyField('已自行扣过的金额（元，可选）','reported_deduction')}`;
}

function bindFeeItems(form){
  const list=form.querySelector('[data-fee-items]');
  if(!list)return;
  const add=form.querySelector('[data-add-fee-item]');
  const refresh=(edited=false)=>{
    const remove=[...list.querySelectorAll('[data-remove-fee-item]')];
    remove.forEach(button=>{button.hidden=list.children.length===1;});
    add.disabled=list.children.length>=20;
    if(edited)form.dispatchEvent(new Event('input',{bubbles:true}));
  };
  list.onclick=event=>{
    if(!event.target.matches('[data-remove-fee-item]')||list.children.length<2)return;
    event.target.closest('[data-fee-item]').remove();
    refresh(true);
    add.focus();
  };

  const total=form.querySelector('[data-fee-total]');
  const updateTotal=()=>{
    if(!total)return;
    try{
      const amounts=[...list.querySelectorAll('[name=item_amount]')].map(input=>feeCents(input.value.trim()));
      total.textContent=amounts.includes(null)?'待填写':feeMoney(amounts.reduce((a,b)=>a+b,0));
    }catch{total.textContent='金额有误';}
  };
  form.addEventListener('input',updateTotal);
  add.onclick=()=>{
    if(list.children.length>=20)return;
    list.insertAdjacentHTML('beforeend',total?feeTableRow():feeItemFields());
    refresh(true);
    list.lastElementChild.querySelector('[name=item_name]').focus();
  };
  refresh();
  updateTotal();
}

function reportPayload(form,result=form.elements.result.value){
  const items=[...form.querySelectorAll('[data-fee-item]')].map(row=>({
    name:row.querySelector('[name=item_name]').value.trim(),
    quantity:Number(row.querySelector('[name=item_quantity]').value),
    amount_cents:feeCents(row.querySelector('[name=item_amount]').value.trim()),
  }));
  if(items.some(item=>!item.name||item.amount_cents==null))throw new Error('请填写每行的项目和金额，或删除多余的行。');
  const pending=deductionPayload(form,items.reduce((sum,x)=>sum+x.amount_cents,0));
  return {worked_on:(form.elements.worked_on||form.elements.completed_on).value,result:result.trim(),items,
    reported_deduction_cents:feeCents(form.elements.reported_deduction?.value.trim()||''),
    ...(pending?{pending_deduction:pending}:{})};
}

function feeBookTabs(summary){
  return `<nav class="stock-tabs bill-tabs" aria-label="工费账本">
    <a href="#work-fees" ${summary?'':'aria-current="page"'}>审核与结算</a>
    <a href="#billing?view=workers" ${summary?'aria-current="page"':''}>汇总与导出</a></nav>`;
}

function feeTitle(row){
  return row.work.kind==='manual'?row.report.result:feeKinds[row.work.kind]+' · '+row.work.description;
}

function feeCard(row,manager,assigned,settled){
  const payable=row.state==='payable', review=row.state==='review';
  const pending=row.report?.pending_deduction;
  const batch=manager&&!settled&&!pending;
  const approve=batch&&review&&row.claimed_cents&&!row.report.reported_deduction_cents;
  const pay=batch&&payable&&row.remaining_cents>0;
  const action=!manager&&row.state==='assigned'?'申报工费':manager&&payable?(pending?'核对自扣':'查看结算'):manager&&review?'审核工费':'查看详情';
  return `<article class="fee-card${assigned?' fee-assigned':''}" data-state="${esc(row.state)}">
    <div class="fee-card-info">
      <div class="fee-card-title"><span>${payable?'待结算':feeStatuses[row.state]}</span><h3>${esc(feeTitle(row))}</h3></div>
      <div class="fee-card-meta"><b>${icon('people')}${esc(row.worker_name)}</b><span>${icon('calendar')}${esc(row.worked_on||row.work.scheduled_on||'日期待登记')}</span>
        ${row.work.kind!=='manual'&&row.work.location?`<span>${icon('pin')}${esc(row.work.location)}</span>`:''}</div>
      ${pending&&(review||payable)?`<p class="state warning">自扣 ${feeMoney(pending.amount_cents)} 待核对</p>`:''}
      ${settled?row.matched_payments.map(p=>`<small>${p.occurred_on} · ${feeStatuses[p.action]} ${feeMoney(p.amount_cents)}</small>`).join('<br>'):''}
    </div>
    <div class="fee-card-amount">${payable?`确认工费 ${feeMoney(row.confirmed_cents)}<strong>剩余 ${feeMoney(row.remaining_cents)}</strong>`:
      row.confirmed_cents!=null?`确认工费<strong>${feeMoney(row.confirmed_cents)}</strong>`:
      row.claimed_cents!=null?`申报金额<strong>${feeMoney(row.claimed_cents)}</strong>`:''}</div>
    ${assigned?`<button type="button" class="primary" data-claim="${esc(row.id)}" aria-expanded="false">申报工费</button>`:
      `<a class="button${manager&&(review||payable)?' primary':''}" href="${feeDetailLink(row.id)}">${action}</a>`}
    ${manager&&row.report?`<div class="fee-card-tools">
      <details class="claim-items"><summary>工费明细 · ${row.report.items.length} 项</summary>${claimBreakdown(row)}</details>
      ${approve||pay?`<label class="check"><input type="checkbox" ${approve?'data-approve':'data-pay'}="${esc(row.id)}">加入批量${approve?'核对':'付款'}</label>`:''}
    </div>`:''}
  </article>`;
}

function bindFeeWrite(form,path,method,identifier,body,onSaved){
  if(!form)return;
  const route=location.hash;
  let previous, requestId;
  form.onsubmit=async event=>{
    event.preventDefault();
    if(route!==location.hash)return;
    try{
      const data=body();
      if(identifier){
        const fingerprint=JSON.stringify(data);
        if(fingerprint!==previous){previous=fingerprint;requestId=crypto.randomUUID();}
        data[identifier]=requestId;
      }
      const result=await FormState.freezeWhile(form,()=>api(path,method,data));
      if(typeof window!=='undefined')window.StoreLAN?.onSaved(form);
      if(form.isConnected&&route===location.hash)await onSaved(result);
    }catch(error){
      if(!form.isConnected||route!==location.hash)return;
      notify(error.billingHint|| (error.status===409?'这笔记录已变化。请核对当前状态后再操作。':
        error.status===422?'请核对日期、金额、人员及必填说明。':error.message));
    }
  };
}

function feeSettlementFields(){
  return `<div data-fee-settlement>
    ${field('实际结算日期','occurred_on','','','date')}
    ${field('付款或扣款依据','note','','maxlength="2000"')}
    <div data-fee-collection>${feeMoneyField('代收金额（元，可选）','collected')}
      ${feeMoneyField('上交门店的金额（元，可选）','returned')}</div>
  </div>`;
}

function syncFeeSettlement(form,action){
  const settled=['paid','deducted'].includes(action);
  form.querySelector('[data-fee-settlement]').hidden=!settled;
  form.querySelector('[data-fee-collection]').hidden=action!=='deducted';
  form.elements.occurred_on.required=settled;
  form.elements.note.required=settled;
}

function feeSettlementPayload(form,action){
  const fields=form.elements;
  const result={action,occurred_on:fields.occurred_on.value,note:fields.note.value.trim()};
  if(action==='deducted'&&!fields.collection_id?.value){
    result.collected_cents=feeCents(fields.collected.value.trim());
    result.returned_cents=feeCents(fields.returned.value.trim());
  }
  return result;
}

function feeBackfillFields(entries){
  return `<section class="panel"><details><summary>补录已核对的旧单</summary>
    <form id="fee-backfill" class="fields">
      ${feeSelect('师傅','worker_id',entries,'请选择师傅')}
      ${field('本次补录起始日','cutoff_on','','required','date')}
      ${workFields(false)}${backfillReportFields()}
      ${feeMoneyField('核实应付金额（元）','amount','',true)}
      ${field('补录核对依据','reason','','required maxlength="2000"')}
      ${feeSelect('核实后的状态','action',[['payable','待付'],['deducted','已扣'],['paid','已付']])}
      ${feeSettlementFields()}
      ${check('我已核对补录范围、应付金额和结算情况。')}
      <button class="primary" type="submit">确认补录</button>
    </form></details></section>`;
}

async function workFeesPage(){
  const route=location.hash;
  const manager=hasPermission('work_fee.manage'), worker=hasPermission('work_fee.report');
  if(!manager&&!worker)throw new Error('当前账号无权查看工费。');
  const [{items:workers},{items:historyWorkers}]=manager?await Promise.all([
    api(feePath+'/workers'),api(feePath+'/workers?history=true')
  ]):[{items:[]},{items:[]}];
  if(route!==location.hash)return;
  const entries=workers.map(item=>[item.id,item.name]);
  shell(manager?'工费账本':'我的工费',manager?'按师傅核对申报，确认自扣或登记付款。对账单只汇总已核定的工费。':'记下每天的工作，查看核对和付款进度。',`
    ${manager?feeBookTabs(false):''}
    <section class="panel">
    ${manager&&hasPermission('account.manage')?'<div class="fee-query-heading"><h2>工费查询</h2><a class="button" href="#technicians">管理师傅账号</a></div>':''}
    <div class="stock-tabs" id="fee-fast">${[['','全部记录'],[manager?'review':'assigned',manager?'待核对':'待申报'],[manager?'payable':'review',manager?'待结算':'待核对'],...(worker?[['payable','待结算']]:[])].map(([key,label])=>`<button data-filter="${key}">${label}</button>`).join('')}</div>
    <details><summary>按日期、${manager?'师傅和':''}状态筛选</summary>
    <form class="fields" id="fee-query">
      ${manager?feeSelect('师傅','worker_id',historyWorkers.map(x=>[x.id,x.name]),'全部师傅'):''}
      ${feeSelect('按哪种日期查询','basis',[['work','工作日（待申报按安排日）'],['settled','实际结算日']])}
      <div class="grid two">${field('开始日期','from_on','','','date')}${field('到','to_on','','','date')}</div>
      ${feeSelect('结算状态','state',Object.entries(feeStatuses),'全部状态')}
      <button class="primary" type="submit">查询工费</button>
    </form></details>
    ${worker?`<div id="fee-intake" hidden>
      <details class="section-note"><summary>＋ 无工单记工</summary>
      <p class="muted">只填未派单的活。已有派工请直接在对应记录上申报。</p>
      <form id="fee-new-report" class="fields">${notebookFields()}
        <details><summary>当天另有工单或相同工作？</summary>${field('重复补报说明','repeat_reason','','maxlength="500"')}</details>
        <button class="primary" type="submit">确认提交工费</button></form>
      </details></div>`:''}
    <div id="fee-results" class="section-note" aria-live="polite"></div>
  </section>
  ${manager&&historyWorkers.length?`<section class="panel"><details><summary>代师傅记工费</summary>
    <p class="muted">仅登记无工单的工作。已有派工请在对应工费详情代记，提交后统一核对。</p>
    <form id="fee-proxy" class="fields">${feeSelect('师傅','worker_id',historyWorkers.map(x=>[x.id,x.name]),'选择师傅')}
    ${notebookFields()}${check('已核对师傅、工作内容和工费。')}<button class="primary">确认代记</button></form></details></section>`:''}
  ${manager&&workers.length?feeBackfillFields(entries):''}
`,'',true);
  const proxyForm=$('#fee-proxy');
  if(proxyForm){
    bindFeeItems(proxyForm);
    bindDeduction(proxyForm);
    bindFeeWrite(proxyForm,feePath+'/proxy','POST','operation_id',()=>{
      if(!proxyForm.elements.worker_id.value)throw new Error('请选择师傅。');
      return {worker_id:proxyForm.elements.worker_id.value,confirmed:proxyForm.elements.confirmed.checked,report:reportPayload(proxyForm)};
    },saved=>{location.hash='work-fee?id='+saved.id;});
  }
  const query=$('#fee-query'), results=$('#fee-results');
  const view=query.closest('#main')?.viewState;
  async function load(criteria,offset=0){
    for(const b of document.querySelectorAll('#fee-fast button'))b.setAttribute('aria-pressed',String(b.dataset.filter===(criteria.state||'')));
    if(criteria.worker_id||criteria.from_on||criteria.to_on||criteria.basis==='settled'||criteria.state&&!['assigned','review','payable'].includes(criteria.state))query.closest('details').open=true;
    const assigned=worker&&criteria.state==='assigned';
    if(worker)$('#fee-intake').hidden=!assigned;
    if(view)view.fees={criteria,offset};
    const params=new URLSearchParams({...criteria,offset});
    results.textContent='正在读取…';
    try{
      const data=await FormState.freezeWhile(query,()=>api(feePath+'?'+params));
      if(!query.isConnected)return;
      const summary=data.claim_summary;
      const review=summary&&criteria.state==='review';
      results.innerHTML=`${assigned?'':summary?`<div class="claim-summary">
        <span>${review?'待核对记录的申报合计':'申报工费合计'} · ${summary.count} 笔 <b>${feeMoney(summary.claimed)}</b></span>
        ${data.pending_deductions?`<span class="fee-pending-deduction">自扣待核对 <b>${feeMoney(data.pending_deductions)}</b></span>`:''}
        ${review?'':`<span>已核定合计 <b>${feeMoney(summary.confirmed)}</b></span>`}
      </div>`:''}
        ${assigned||review?'':`<small>当前筛选合计 · ${criteria.basis==='settled'?'按实际结算日':'按工作日，含分笔结算'}</small><dl class="metrics fee-totals">${['payable','deducted','paid'].map(key=>
        `<div><dt>${feeStatuses[key]}</dt><dd>${key==='payable'&&criteria.basis==='settled'?'—':feeMoney(data.totals[key])}</dd></div>`).join('')}</dl>`}
        ${manager&&criteria.basis!=='settled'?'<div id="batch-pay"></div>':''}
        ${data.items.map(row=>feeCard(row,manager,assigned,criteria.basis==='settled')).join('')||(assigned?'<p class="state">当前没有待申报的派工。如有未派单的活，可用上方「无工单记工」。</p>':'<p class="state">当前条件下没有工费记录。</p>')}
        <div class="actions">${offset?'<button type="button" data-fee-previous>上一页</button>':''}
        ${data.next_offset!=null?'<button type="button" data-fee-next>下一页</button>':''}</div>`;
      for(const button of results.querySelectorAll('[data-claim]')){
        button.onclick=async()=>{
          const article=button.closest('article');
          let form=article.querySelector('form');
          if(!form){
            button.disabled=true;
            try{
              const row=await api(feePath+'/'+encodeURIComponent(button.dataset.claim));
              if(!button.isConnected)return;
              if(row.state!=='assigned'||row.claim?.blocked||row.worker_id!==state.user.id){
                notify(row.claim?.blocked||'申报状态已变化，请重新核对。');
                return load(criteria,offset);
              }
              article.insertAdjacentHTML('beforeend',`<form class="fields fee-inline" hidden>
                ${row.claim?.days.length>1?`<small>本单共 ${row.claim.days.length} 次上门，一起申报。</small>`:''}
                ${notebookFields(null,row)}
                <button type="submit" class="primary">确认提交工费</button></form>`);
              form=article.querySelector('form');
              bindFeeItems(form);
              bindDeduction(form);
              bindFeeWrite(form,feePath+'/'+encodeURIComponent(row.id)+'/report','PUT','operation_id',
                ()=>({version:row.version,report:reportPayload(form)}),()=>{
                  notify('工费已提交，等待老板核对。',true);
                  if(results.querySelectorAll('article').length>1)article.remove();
                  else return load(criteria,Math.max(0,offset-50));
                });
            }catch(error){notify(error.message);return;}
            finally{button.disabled=false;}
          }
          form.hidden=!form.hidden;
          button.setAttribute('aria-expanded',String(!form.hidden));
          button.textContent=form.hidden?'申报工费':'收起';
        };
      }
      if(!assigned&&data.items.length&&(!manager||criteria.worker_id)){
        const print=document.createElement('button');
        print.textContent='打印本次筛选的工费明细';
        print.onclick=async()=>{
          print.disabled=true;
          try{
            const items=[];
            let next=0;
            while(next!=null){
              const page=await api(feePath+'?'+new URLSearchParams({...criteria,offset:next}));
              if(!print.isConnected)return;
              items.push(...page.items);
              next=page.next_offset;
            }
            printBill(data.items[0].worker_name+' · '+(criteria.basis==='settled'?'按实际结算日':'按工作日')+
              ' · '+(criteria.from_on||'起始')+' 至 '+(criteria.to_on||'至今')+' · '+(feeStatuses[criteria.state]||'全部状态'),
              ['工作日','单号','项目','状态','确认工费','本次筛选内结算','当前剩余'],items.map(r=>[
                r.worked_on||'—',r.id.slice(0,8),feeTitle(r),feeStatuses[r.state],feeMoney(r.confirmed_cents),
                r.matched_payments.map(p=>p.occurred_on+' '+feeStatuses[p.action]+feeMoney(p.amount_cents)).join(' / ')||'—',
                r.confirmed_cents==null?'—':feeMoney(r.remaining_cents)]));
          }catch(error){notify(error.message);}finally{print.disabled=false;}
        };
        results.append(print);
      }
      if(results.querySelector('#batch-pay'))bindBatchPay(results,data.items,()=>load(criteria,offset));
      const previous=results.querySelector('[data-fee-previous]'),next=results.querySelector('[data-fee-next]');
      if(previous)previous.onclick=()=>load(criteria,Math.max(0,offset-50));
      if(next)next.onclick=()=>load(criteria,data.next_offset);
    }catch(error){if(query.isConnected)results.textContent=error.message;}
  }
  for(const b of document.querySelectorAll('#fee-fast button'))b.onclick=()=>{
    query.elements.state.value=b.dataset.filter;
    query.elements.state.dispatchEvent(new Event('change'));
    query.elements.basis.value='work';
    query.elements.basis.dispatchEvent(new Event('change'));
    query.requestSubmit();
  };
  query.onsubmit=event=>{
    event.preventDefault();
    load(Object.fromEntries([...new FormData(query)].filter(([,value])=>value)));
  };
  const report=$('#fee-new-report');
  if(report){
    bindFeeItems(report);
    bindDeduction(report);
    bindFeeWrite(report,feePath+'/reports','POST','request_id',
      ()=>({work:{kind:"manual",description:report.elements.result.value.trim()},report:reportPayload(report),repeat_reason:report.elements.repeat_reason.value.trim()||null}),
      result=>{location.hash=feeDetailLink(result.id);});
  }
  const backfill=$('#fee-backfill');
  if(backfill){
    bindFeeItems(backfill);
    const action=backfill.elements.action;
    action.onchange=()=>syncFeeSettlement(backfill,action.value);
    action.onchange();
    bindFeeWrite(backfill,feePath+'/backfill','POST','request_id',()=>{
      const fields=backfill.elements;
      if(!fields.worker_id.value)throw new Error('请选择师傅。');
      return {
        worker_id:fields.worker_id.value,cutoff_on:fields.cutoff_on.value,work:workPayload(backfill),
        report:reportPayload(backfill),amount_cents:feeCents(fields.amount.value.trim()),
        reason:fields.reason.value.trim(),confirmed:fields.confirmed.checked,
        settlement:action.value==='payable'?null:feeSettlementPayload(backfill,action.value),
      };
    },result=>{location.hash=feeDetailLink(result.id);});
  }
  if(view?.fees){
    const {criteria,offset}=view.fees;
    for(const [name,value] of Object.entries(criteria))query.elements[name].value=value;
    return load(criteria,offset);
  }
  const filter=new URLSearchParams(route.split('?')[1]).get('state')??(worker?'assigned':'');
  if(Object.hasOwn(feeStatuses,filter)){
    query.elements.state.value=filter;
    query.elements.state.dispatchEvent(new Event('change'));
  }
  const workerId=new URLSearchParams(route.split('?')[1]).get('worker');
  if(manager&&historyWorkers.some(w=>w.id===workerId)){
    query.elements.worker_id.value=workerId;
    query.elements.worker_id.dispatchEvent(new Event('change'));
  }
  await load(Object.fromEntries([...new FormData(query)].filter(([,value])=>value)));
}

function deductionReview(row){
  const pending=row.report?.pending_deduction;
  if(!pending)return '';
  const eligible=(row.collections||[]).filter(c=>c.day<=pending.occurred_on&&c.held>=pending.amount_cents);
  const stale=pending.collection_id&&!eligible.some(c=>c.id===pending.collection_id);
  if(!eligible.length&&!stale)return `<p data-deduction-review class="muted">没有符合日期和金额的代收款。确认后按线下扣取处理，不改客户账单。</p>`;
  return `<div data-deduction-review>
    <label class="field"><span>扣款来源</span><select name="deduction_source" data-native-select required>
      <option value="">请选择客户代收款或线下扣取</option>
      ${eligible.map(c=>`<option value="${esc(c.id)}" ${c.id===pending.collection_id?'selected':''}>${esc([c.customer,c.day,c.label,'可抵 '+feeMoney(c.held),c.id.slice(0,8)].filter(Boolean).join(' · '))}</option>`).join('')}
      <option value="offline">线下扣取（不关联代收款）</option>
    </select></label>
    ${stale?'<p class="state warning">原代收款已不可用，请核实后重新选择或退回。</p>':''}
    <small>只列该师傅在扣取当天或之前、余额足够的代收款。关联已有收款不会重复记账。</small>
  </div>`;
}

function confirmedDeduction(row){
  return (row.settlement?.parts||[row.settlement]).reduce((n,p)=>n+(p?.action==='deducted'?p.amount_cents:0),0);
}

function feeIsSettled(row){
  return ['paid','deducted','mixed'].includes(row.state);
}

function feeDecisionFields(row){
  const deducted=confirmedDeduction(row);
  const payment=row.state==='payable'&&row.remaining_cents>0&&!row.report?.pending_deduction;
  if(row.state==='cancelled')return '';
  if(feeIsSettled(row)){
    return `<section class="panel fee-settled"><div class="fee-settled-info">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>
      <div><h2>工费已结清</h2><p>已结清 <strong>${feeMoney(row.confirmed_cents)}</strong>，无需再次付款。</p></div>
    </div>${row.settlement?`<details><summary>更多操作</summary>
      <button type="button" data-mode="reopen">撤销最近一笔结算</button>
    </details>`:''}</section>`;
  }
  const amount=row.confirmed_cents??row.claimed_cents;
  const actions={
    assigned:[['cancel',row.claim?'取消该师傅本单工费':'取消本次安排的工费']],
    returned:[['cancel','作废申报']],
    review:[['approve','核对应付'],['return','退回补充'],['cancel','作废申报']],
    payable:payment&&deducted>0?[['deducted','补记再次自扣']]:[],
  }[row.state]||[];
  if(row.report?.pending_deduction&&row.state==='review')actions[0]=['confirm_deduction','确认工费并扣除已取金额'];
  if(row.report?.pending_deduction&&row.state==='payable')actions.splice(0,actions.length,['confirm_deduction','确认扣取'],['reject_deduction','退回扣取申请']);
  else if(row.settlement)actions.push(['reopen','撤销最近一笔结算']);
  else if(['payable','free'].includes(row.state))actions.push(['correct_amount','更正确认金额']);
  return `<section class="panel"><h2>${payment?(row.settlement?'结算剩余工费':'结算工费'):row.state==='review'?'核对应付':'处理工费'}</h2>
    <form id="fee-decision" class="fields">
      ${payment?`<input type="hidden" name="action" value="paid">
        <div class="fee-math"><div>${deducted?'已确认自扣':'核定工费'} <b>${feeMoney(deducted||amount)}</b></div>
          <div class="fee-due">还需支付 <strong>${feeMoney(row.remaining_cents)}</strong></div></div>
        <details data-more-fees><summary>更多操作</summary><div class="actions">
          ${actions.map(([key,label])=>`<button type="button" data-mode="${key}">${label}</button>`).join('')}
        </div></details>
        <div class="state warning" data-extra-fee hidden><p></p><button type="button" data-mode="paid">返回付款</button></div>`:feeSelect('操作','action',actions)}
      ${deductionReview(row)}
      <div data-fee-decision-amount>${feeMoneyField('确认金额（元）','amount',(amount/100).toFixed(2))}</div>
      <div data-part>${feeMoneyField('本次结算金额（元）','part',(row.remaining_cents/100).toFixed(2))}
        <small>可分次登记，当前剩余 ${feeMoney(row.remaining_cents)}</small>
        <div data-proof>${field('实际抵扣少于师傅申报的金额，请说明原因','proof','','maxlength="500"')}</div>
        <div data-collection-link>${feeSelect('关联师傅代收','collection_id',(row.collections||[]).map(r=>[r.id,r.label+' · 可抵 '+feeMoney(r.held)]),'线下凭据（未在系统登记）')}</div>
      </div>
      ${feeSettlementFields()}
      <output data-review-balance class="state" hidden></output>
      <div data-fee-decision-reason>${field('调整、退回或更正原因','reason','','maxlength="2000"')}</div>
      ${check('我已核对金额和实际结算情况。')}
      <button class="primary" type="submit">确认保存</button>
    </form></section>`;
}

function reopenFee(row){
  const last=row.settlement.parts?.at(-1)||row.settlement;
  const after=feeMoney(row.remaining_cents+last.amount_cents);
  const form=billDialog('撤销最近一笔结算',`
    <p>${esc(row.worker_name)} · ${esc(last.occurred_on)} · ${last.action==='deducted'?'师傅自扣':'门店付款'} <b>${feeMoney(last.amount_cents)}</b></p>
    ${field('撤销原因（必填）','reason','','required maxlength="2000"')}
    <div class="state warning" hidden>撤销后还需支付 <b>${after}</b>。仅更改账本记录，不会自动退回实际款项。</div>`,
    feePath+'/'+encodeURIComponent(row.id)+'/decisions',
    ({reason})=>({version:row.version,decision:{action:'reopen',reason:reason.trim()}}),()=>render());
  const submit=form.querySelector('[type=submit]');
  const reason=form.elements.reason;
  submit.textContent='下一步，核对撤销';
  reason.oninput=()=>reason.setCustomValidity(reason.value.trim()?'':'请填写撤销原因');
  const save=form.onsubmit;
  form.onsubmit=event=>{
    event.preventDefault();
    if(!reason.value.trim())return;
    reason.readOnly=true;
    form.querySelector('.warning').hidden=false;
    submit.textContent='确认撤销最近一笔结算';
    form.onsubmit=save;
    form.querySelector('[type=button]').focus();
  };
}

function bindFeeDecision(form,row){
  if(!form)return;
  const controls={
    amount:form.querySelector('[data-fee-decision-amount]'),
    settlement:form.querySelector('[data-fee-settlement]'),
    reason:form.querySelector('[data-fee-decision-reason]'),
  };
  const sync=()=>{
    const action=form.elements.action.value;
    const review=form.querySelector('[data-deduction-review]');
    if(review)review.hidden=action!=='confirm_deduction';
    if(form.elements.deduction_source)form.elements.deduction_source.disabled=review.hidden;
    syncFeeSettlement(form,action);
    form.querySelector('[data-part]').hidden=controls.settlement.hidden;
    form.elements.part.required=!controls.settlement.hidden;
    const deducted=confirmedDeduction(row);
    const proof=action==='paid'&&row.report?.reported_deduction_cents>deducted;
    form.querySelector('[data-proof]').hidden=!proof;
    form.elements.proof.required=proof;
    form.querySelector('[data-collection-link]').hidden=action!=='deducted'||!row.collections?.length;
    if(form.elements.collection_id.value)form.querySelector('[data-fee-collection]').hidden=true;
    controls.amount.hidden=!['approve','correct_amount'].includes(action);
    controls.reason.hidden=!controls.settlement.hidden||action==='confirm_deduction';
    form.elements.amount.required=!controls.amount.hidden;
    const balance=form.querySelector('[data-review-balance]');
    balance.hidden=controls.amount.hidden;
    if(!balance.hidden){
      try{
        const value=feeCents(form.elements.amount.value.trim());
        balance.textContent=value==null?'请填写核定金额':'按核定金额还需支付 '+feeMoney(value);
      }catch{balance.textContent='请核对核定金额';}
    }
    form.elements.reason.required=['reject_deduction','correct_amount','reopen','return','cancel'].includes(action)||
      (action==='approve'&&(!Number(form.elements.amount.value)||Math.round(Number(form.elements.amount.value)*100)!==row.claimed_cents));
  };
  form.addEventListener('input',e=>{if(e.target.name!=='confirmed')form.elements.confirmed.checked=false;});
  form.elements.collection_id.onchange=sync;
  form.elements.amount.oninput=sync;
  form.elements.action.onchange=sync;
  const more=form.querySelector('[data-more-fees]');
  if(more){
    const extra=form.querySelector('[data-extra-fee]');
    const setMode=action=>{
      const paid=action==='paid', again=action==='deducted';
      form.reset();
      form.elements.action.value=action;
      form.elements.confirmed.checked=false;
      form.elements.part.value=paid?(row.remaining_cents/100).toFixed(2):'';
      more.open=false;
      more.hidden=!paid;
      extra.hidden=paid;
      extra.querySelector('p').textContent=again?'只填写这次新扣的金额，之前已确认的自扣不要重复填写。':'请填写更正后的工费总额和原因。更正不会登记付款。';
      form.querySelector('[data-part] .field span').textContent=again?'本次新增自扣金额（元）':'本次付款金额（元）';
      form.elements.note.closest('.field').querySelector('span').textContent=again?'扣款依据':'付款依据';
      form.querySelector('[type=submit]').textContent=paid?'确认门店已付款':again?'确认补记本次自扣':'确认更正金额';
      sync();
    };
    for(const b of form.querySelectorAll('[data-mode]:not([data-mode=reopen])'))b.onclick=()=>setMode(b.dataset.mode);
    setMode('paid');
  }else sync();
  bindFeeWrite(form,feePath+'/'+encodeURIComponent(row.id)+'/decisions','POST','operation_id',()=>{
    const fields=form.elements, action=fields.action.value;
    const decision=controls.settlement.hidden?{action}:feeSettlementPayload(form,action);
    if(action==='confirm_deduction')decision.collection_id=fields.deduction_source?.value??'offline';
    if(!controls.amount.hidden)decision.amount_cents=feeCents(fields.amount.value.trim());
    if(!controls.reason.hidden)decision.reason=fields.reason.value.trim()||null;
    if(!controls.settlement.hidden){
      decision.amount_cents=feeCents(fields.part.value.trim());
      if(!decision.amount_cents||decision.amount_cents>row.remaining_cents)throw new Error('本次金额须大于零且不超过剩余工费。');
      if(action==='paid'&&fields.proof.required)decision.deduction_review=fields.proof.value.trim();
      if(action==='deducted'&&fields.collection_id.value)decision.collection_id=fields.collection_id.value;
    }
    return {version:row.version,confirmed:fields.confirmed.checked,decision};
  },()=>render());
}

async function technicianAccountsPage(){
  if(!hasPermission('account.manage'))throw new Error('只有负责人可以管理师傅账号。');
  const route=location.hash;
  const {items}=await api('/accounts/technicians');
  if(route!==location.hash)return;
  shell('师傅账号','账号启用后可登录，并出现在安排工作的师傅列表里',`<div class="grid opening-grid">
    <section class="panel"><h2>${icon('compose')}创建维修师傅账号</h2>
      <form id="technician-create" class="fields">
        ${field('登录账号','username','','required maxlength="64" pattern="[a-zA-Z0-9_.\\-]+" autocomplete="off" aria-describedby="technician-username-help"')}
        <p class="muted" id="technician-username-help">使用英文字母、数字、点、下划线或短横线。</p>
        ${field('初始密码','password','','required minlength="12" maxlength="256" autocomplete="new-password" aria-describedby="technician-password-help"','password')}
        <p class="muted" id="technician-password-help">至少 12 个字符。</p>
        ${check('我已核对账号，并确认授予维修师傅角色。')}
        <button type="submit" class="primary">创建师傅账号</button>
      </form>
    </section>
    <section class="panel"><h2>${icon('people')}现有师傅 <small class="badge">${items.length} 人</small></h2>
      ${items.map(item=>`<details><summary>${esc(item.username)} <span class="badge">${item.enabled?'已启用':'已停用'}</span></summary>
        <form class="fields" data-technician-id="${esc(item.id)}">
          ${check(item.enabled?'我确认停用此账号。师傅将退出当前会话。':'我确认启用此账号。')}
          <button type="submit">${item.enabled?'确认停用':'确认启用'}</button>
        </form></details>`).join('')||'<p class="state">还没有师傅账号。</p>'}
    </section></div>`,'',true);
  const create=$('#technician-create');
  const save=async(form,path,method,body,success)=>{
    try{
      await FormState.freezeWhile(form,()=>api(path,method,body));
      if(route===location.hash&&form.isConnected){
        form.reset();
        await render();
        if(route===location.hash)notify(success,true);
      }
    }catch(error){
      if(route!==location.hash||!form.isConnected)return;
      if(method==='POST')form.elements.password.value='';
      notify(error.status===409&&method==='POST'?'该登录账号已存在，请核对现有师傅列表。':error.message);
    }
  };
  create.onsubmit=event=>{
    event.preventDefault();
    const {username,password,confirmed}=create.elements;
    save(create,'/accounts','POST',{username:username.value,password:password.value,
      roles:['technician'],confirmed:confirmed.checked},'师傅账号已创建。');
  };
  document.querySelectorAll('[data-technician-id]').forEach(form=>{
    const item=items.find(row=>row.id===form.dataset.technicianId);
    window.StoreLAN?.reset(form,item);
    form.onsubmit=async event=>{
      event.preventDefault();
      if(item.enabled&&window.StoreLAN&&!await window.StoreLAN.handover(form,item))return;
      save(form,'/accounts/'+encodeURIComponent(item.id),'PATCH',
        {enabled:!item.enabled,confirmed:form.elements.confirmed.checked},item.enabled?'师傅账号已停用。':'师傅账号已启用。');
    };
  });
}

async function workFeePage(params){
  const route=location.hash, id=params.get('id');
  const manager=hasPermission('work_fee.manage'), worker=hasPermission('work_fee.report');
  if(!id||(!manager&&!worker))throw new Error('请从工费账本选择一笔记录。');
  const [row,workers]=await Promise.all([api(feePath+'/'+encodeURIComponent(id)),
    manager?api(feePath+'/workers'):null]);
  if(route!==location.hash)return;
  const proxy=manager&&!row.claim?.blocked&&row.state==='assigned';
  const editable=proxy||!row.claim?.blocked&&worker&&row.worker_id===state.user.id&&['assigned','review','returned'].includes(row.state);
  const pending=row.report?.pending_deduction;
  const source=row.collections?.find(c=>c.id===pending?.collection_id);
  const manual=row.work.kind==='manual';
  const history=row.events.slice().reverse().map(event=>`<article class="fee-event" data-action="${esc(event.decision.action)}">
    <div class="fee-event-info">
      <h3>${feeEvents[event.decision.action]}</h3>
      <p><time>${stamp(event.occurred_at)}</time> · <span>${feeStatuses[event.before.state]} → ${feeStatuses[event.after.state]}</span></p>
      <p>${feeMoney(event.before.confirmed_cents)} → ${feeMoney(event.after.confirmed_cents)}</p>
    </div>
    ${event.after.settlement&&['paid','deducted','confirm_deduction','backfill'].includes(event.decision.action)?`<p class="fee-event-payment">实际结算 <time>${esc(event.after.settlement.occurred_on)}</time> · <strong>${feeMoney(event.after.settlement.amount_cents)}</strong></p>`:''}
    ${event.decision.reason||event.decision.note?`<p class="fee-event-note">${esc(event.decision.reason||event.decision.note)}</p>`:''}
    ${event.decision.action==='backfill'&&event.after.settlement?`<p class="fee-event-note">${esc(event.after.settlement.note)}</p>`:''}
  </article>`).join('');
  const settlement=row.settlement;
  const days=row.claim?.days??(row.work.scheduled_on?[row.work.scheduled_on]:[]);
  shell('工费明细',esc((manual?'个人记工':feeKinds[row.work.kind])+' · '+row.worker_name),`<section class="panel fee-overview">
    <div class="fee-overview-grid"><div class="fee-work-info">
    <div class="fee-overview-head">
      ${icon('wallet')}<h2>${esc(manual?row.report.result:row.work.description)}</h2>
      <span class="badge" data-state="${esc(row.state)}">${esc(row.claim?.blocked||feeStatuses[row.state])}</span>
    </div>
    ${!manual&&row.work.location?`<p class="fee-place">${esc(row.work.location)}</p>`:''}
    <div class="fee-dates">
      <div>工作日期<strong>${esc(row.worked_on||'待登记')}</strong></div>
      ${days.length?`<div>安排上门<strong>${days.map(day=>`<span>${esc(day)}</span>`).join('、')}</strong></div>`:''}
    </div>
    ${row.work.reference?`<p class="muted">原单 ${esc(row.work.reference)}</p>`:''}
    ${row.work.backfill_from?`<p class="muted">补录起始日 ${esc(row.work.backfill_from)}</p>`:''}
    ${row.confirmed_cents==null?'':`<p class="fee-agreed">确认工费 <strong>${feeMoney(row.confirmed_cents)}</strong>${row.state==='payable'?' · 剩余待付 '+feeMoney(row.remaining_cents):''}</p>`}
    ${row.state==='returned'?`<p class="state">退回原因 · ${esc(row.events.at(-1)?.decision.reason)}</p>`:''}
    ${row.report?.repeat_reason?`<p>再次上门说明 · ${esc(row.report.repeat_reason)}</p>`:''}
    ${row.report&&!manual?`<h3 class="section-note">实际工作</h3><p>${esc(row.report.result)}</p>`:''}
    </div>
    <div class="fee-statement">
    ${row.report?`
      ${pending&&['review','payable'].includes(row.state)?`<div class="state warning">${pending.occurred_on} · 师傅自扣 ${feeMoney(pending.amount_cents)} 待核对
        <p>${pending.collection_id?esc(source?.label||'客户代收')+' · '+pending.collection_id.slice(0,8):'待老板核对扣款来源'}</p></div>`:''}
      <h3 class="section-note">工费明细</h3>${claimBreakdown(row)}
      ${row.report.reported_deduction_cents==null?'':`<p>师傅申报已扣 ${feeMoney(row.report.reported_deduction_cents)}</p>`}`:''}
    ${(settlement?.parts||(settlement?[settlement]:[])).map(settlement=>`<div class="fee-transfer">
      <div><strong>${feeStatuses[settlement.action]} ${feeMoney(settlement.amount_cents)}</strong> · <time>${esc(settlement.occurred_on)}</time></div>
      <p>${esc(settlement.note)}</p>
      ${settlement.deduction_review?`<p>抵扣说明 · ${esc(settlement.deduction_review)}</p>`:''}
      ${settlement.collected_cents==null?'':`<p>代收 ${feeMoney(settlement.collected_cents)}</p>`}
      ${settlement.returned_cents==null?'':`<p>已上交门店 ${feeMoney(settlement.returned_cents)}</p>`}</div>`).join('')}
    </div></div>
    ${row.work.service_record_id?`<details class="fee-archive"><summary>服务档案编号</summary><code>${esc(row.work.service_record_id)}</code></details>`:''}
  </section>
  ${editable?`<section class="panel"><h2>${proxy?'代师傅记工费':row.claim?'申报本单工费':'填报实际工作'}</h2><form id="fee-report-edit" class="fields">
    ${notebookFields(row.report,manual?null:row)}<button class="primary" type="submit">${proxy?'确认代记':'提交申报'}</button>
    </form></section>`:''}
  ${worker&&row.state==='payable'&&!pending?`<section class="panel"><details><summary>补记自行扣取</summary>
    <form class="fields" id="fee-taken">${deductionFields(null,true)}
    ${check('已核对本次扣取。')}<button class="primary">提交老板核对</button></form></details></section>`:''}
  ${manager&&!row.claim?.blocked?feeDecisionFields(row):''}
  ${manager&&!feeIsSettled(row)&&!manual&&workers.items.length&&!row.work.backfill_from?`<section class="panel"><details><summary>添加同单师傅</summary>
    <form id="fee-add-worker" class="fields">${feeSelect('师傅','worker_id',workers.items.map(item=>[item.id,item.name]))}
      ${check('我已核对此人参加同一项工作。')}<button type="submit">确认添加</button>
    </form></details></section>`:''}
  ${history?`<section class="panel fee-history"><h2>核对与结算记录</h2>${history}</section>`:''}`,
  manager?'<button type="button" id="fee-refresh">刷新记录</button>':'',true);
  const report=$('#fee-report-edit'), add=$('#fee-add-worker');
  const refresh=$('#fee-refresh');
  if(refresh)refresh.onclick=render;
  if(report){
    bindFeeItems(report);
    bindDeduction(report,pending);
    if(proxy)bindFeeWrite(report,feePath+'/proxy','POST','operation_id',
      ()=>({version:row.version,worker_id:row.worker_id,fee_id:id,confirmed:report.elements.confirmed.checked,report:reportPayload(report)}),()=>render());
    else bindFeeWrite(report,feePath+'/'+encodeURIComponent(id)+'/report','PUT','operation_id',
      ()=>({version:row.version,report:reportPayload(report)}),()=>render());
  }
  const taken=$('#fee-taken');
  if(taken){
    bindDeduction(taken,null,row.remaining_cents);
    bindFeeWrite(taken,feePath+'/'+id+'/deduction','POST','operation_id',()=>({
      version:row.version,confirmed:taken.elements.confirmed.checked,deduction:deductionPayload(taken,row.remaining_cents)
    }),()=>render());
  }
  const reopen=$('#main [data-mode=reopen]');
  if(reopen)reopen.onclick=()=>reopenFee(row);
  bindFeeDecision($('#fee-decision'),row);
  bindFeeWrite(add,feePath+'/jobs/'+encodeURIComponent(row.work.id)+'/workers','POST',null,
    ()=>({worker_id:add.elements.worker_id.value,confirmed:add.elements.confirmed.checked}),
    result=>{location.hash=feeDetailLink(result.id);});
}
