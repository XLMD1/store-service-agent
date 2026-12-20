'use strict';

const feeStatuses={returned:'退回补充',cancelled:'已作废',mixed:'已结清（抵扣加付款）',free:'无需支付',assigned:'待申报',review:'待核对',payable:'待付',deducted:'已扣',paid:'已付'};
const feeKinds={installation:'安装',repair:'维修'};
const feeEvents={report:'提交申报',approve:'确认应付',deducted:'登记已扣',paid:'登记已付',
  return:'退回补充',cancel:'作废申报',reopen:'撤销最近一笔',correct_amount:'更正应付金额',backfill:'补录旧单'};
const feePath='/work-fees';
const feeMoney=cents=>cents==null?'—':`¥${(cents/100).toFixed(2)}`;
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

function claimBreakdown(row){
  return `<div class="claim-breakdown">
    <div><b>申报工费合计</b><strong>${feeMoney(row.claimed_cents)}</strong></div>
    ${row.report.items.map(item=>`<div><span>${esc(item.name)} <small>× ${item.quantity}</small></span><b>${feeMoney(item.amount_cents)}</b></div>`).join('')}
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

function reportFields(report,ticket=false){
  const items=report?.items||(ticket?[{name:'本单工费'}]:[{}]);
  return `${field('实际工作日期','worked_on',report?.worked_on||'','required','date')}
    ${field('实际情况','result',report?.result||'','required maxlength="2000"')}
    <div class="${ticket?'ticket-claim':''}"><h3>工费明细</h3><div data-fee-items>${items.map(feeItemFields).join('')}</div>
      <div class="fee-additions">
        ${ticket?'<button type="button" data-extra="上门费">＋ 上门费</button>':''}
        <button type="button" data-add-fee-item>${ticket?'＋ 其他费用':'添加工费项目'}</button>
      </div>${ticket?'<output class="fee-total" aria-live="polite"></output>':''}</div>
    ${feeMoneyField('已自行扣过的金额（元，可选）','reported_deduction',
      report?.reported_deduction_cents==null?'':(report.reported_deduction_cents/100).toFixed(2))}`;
}

function bindFeeItems(form){
  const list=form.querySelector('[data-fee-items]');
  if(!list)return;
  const add=form.querySelector('[data-add-fee-item]');
  const refresh=()=>{
    const remove=[...list.querySelectorAll('[data-remove-fee-item]')];
    remove.forEach(button=>{button.hidden=remove.length===1;});
    form.querySelectorAll('[data-extra],[data-add-fee-item]').forEach(b=>{b.disabled=remove.length>=20;});
    const total=form.querySelector('.fee-total');
    if(total){
      form.elements.confirmed.checked=false;
      try{
        const cents=[...list.querySelectorAll('[name=item_amount]')].reduce((sum,input)=>sum+feeCents(input.value.trim()),0);
        total.textContent='申报合计 '+feeMoney(cents);
      }catch{total.textContent='请核对各项金额';}
    }
  };
  list.onclick=event=>{
    if(!event.target.matches('[data-remove-fee-item]')||list.children.length<2)return;
    event.target.closest('[data-fee-item]').remove();
    refresh();
    add.focus();
  };
  if(form.querySelector('.fee-total'))form.addEventListener('input',e=>{if(e.target.name!=='confirmed')refresh();});
  for(const button of form.querySelectorAll('[data-extra],[data-add-fee-item]'))button.onclick=()=>{
    if(list.children.length>=20)return;
    list.insertAdjacentHTML('beforeend',feeItemFields({name:button.dataset.extra}));
    refresh();
    list.lastElementChild.querySelector(button.dataset.extra?'[name=item_amount]':'input').focus();
  };
  refresh();
}

function reportPayload(form,result=form.elements.result.value){
  return {
    worked_on:form.elements.worked_on.value,result:result.trim(),
    reported_deduction_cents:feeCents(form.elements.reported_deduction.value.trim()),
    items:[...form.querySelectorAll('[data-fee-item]')].map(row=>({
      name:row.querySelector('[name=item_name]').value.trim(),
      quantity:Number(row.querySelector('[name=item_quantity]').value),
      amount_cents:feeCents(row.querySelector('[name=item_amount]').value.trim()),
    })),
  };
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
      ${workFields(false)}${reportFields(null)}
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
  const workers=manager?(await api(feePath+'/workers')).items:[];
  if(route!==location.hash)return;
  const historyWorkers=manager?(await api(feePath+'/workers?history=true')).items:[];
  if(route!==location.hash)return;
  const entries=workers.map(item=>[item.id,item.name]);
  shell(manager?'工费台账':'我的工费',manager?'核对每位师傅的申报和结算记录':'查看本人工作和工费',`<section class="panel">
    ${manager&&hasPermission('account.manage')?'<div class="fee-query-heading"><h2>工费查询</h2><a class="button" href="#technicians">管理师傅账号</a></div>':''}
    <form class="fields" id="fee-query">
      ${manager?feeSelect('师傅','worker_id',historyWorkers.map(x=>[x.id,x.name]),'全部师傅'):''}
      ${feeSelect('按哪种日期查询','basis',[['work','工作日（待申报按安排日）'],['settled','实际结算日']])}
      <div class="grid two">${field('开始日期','from_on','','','date')}${field('到','to_on','','','date')}</div>
      ${feeSelect('结算状态','state',Object.entries(feeStatuses),'全部状态')}
      <button class="primary" type="submit">查询工费</button>
    </form>
    <div id="fee-results" class="section-note" aria-live="polite"></div>
  </section>
  ${manager?'<a class="button" href="#tickets?new=1">前往工单安排安装或维修</a>':''}
  ${manager&&workers.length?feeBackfillFields(entries):''}
  ${worker?`<section class="panel"><details><summary>补报口头安排的工作</summary>
    <p class="muted">已有售后工单请从「本单工费」申报，附加费用一起填写。</p>
    <form id="fee-new-report" class="fields">${workFields(false)}${reportFields(null)}
      ${field('同日同地点再次上门说明（按需填写）','repeat_reason','','maxlength="500"')}
      <button class="primary" type="submit">提交申报</button></form>
    </details></section>`:''}`,'',true);
  const query=$('#fee-query'), results=$('#fee-results');
  const view=query.closest('#main')?.viewState;
  async function load(criteria,offset=0){
    if(view)view.fees={criteria,offset};
    const params=new URLSearchParams({...criteria,offset});
    results.textContent='正在读取…';
    try{
      const data=await FormState.freezeWhile(query,()=>api(feePath+'?'+params));
      if(!query.isConnected)return;
      const summary=manager&&data.claim_summary;
      const review=summary&&criteria.state==='review';
      results.innerHTML=`${summary?`<div class="claim-summary">
        <span>${review?'待审核工费':'申报工费合计'} · ${summary.count} 笔 <b>${feeMoney(summary.claimed)}</b></span>
        ${review?'':`<span>已核定合计 <b>${feeMoney(summary.confirmed)}</b></span>`}
      </div>`:''}
        ${review?'':`<small>当前筛选合计 · ${criteria.basis==='settled'?'按实际结算日':'按工作日，含分笔结算'}</small><dl class="metrics fee-totals">${['payable','deducted','paid'].map(key=>
        `<div><dt>${feeStatuses[key]}</dt><dd>${key==='payable'&&criteria.basis==='settled'?'—':feeMoney(data.totals[key])}</dd></div>`).join('')}</dl>`}
        ${manager&&criteria.basis!=='settled'?'<div id="batch-pay"></div>':''}
        ${data.items.map(row=>`<article class="row"><div>
          ${manager&&row.remaining_cents>0&&row.state==='payable'&&criteria.basis!=='settled'?`<label class="check"><input type="checkbox" data-pay="${row.id}">加入批量付款</label>`:''}
          <h3>${feeKinds[row.work.kind]} · ${esc(row.work.description)}</h3>
          <p>${esc(row.worker_name)} · ${esc(row.worked_on||row.work.scheduled_on||'日期待登记')} · ${esc(row.work.location)}</p>
          <p><span class="badge">${feeStatuses[row.state]}</span>
          ${row.confirmed_cents==null?(row.claimed_cents==null?'':'申报 '+feeMoney(row.claimed_cents)):'确认工费 '+feeMoney(row.confirmed_cents)}${row.state==='payable'?' · 剩余 '+feeMoney(row.remaining_cents):''}</p>
          ${manager&&row.report?`<details class="claim-items"><summary>工费明细 · ${row.report.items.length} 项</summary>${claimBreakdown(row)}</details>`:''}
          ${criteria.basis==='settled'?row.matched_payments.map(p=>`<small>${p.occurred_on} · ${feeStatuses[p.action]} ${feeMoney(p.amount_cents)}</small>`).join('<br>'):''}
        </div><a class="button" href="${feeDetailLink(row.id)}">${manager&&row.state==='review'?'审核工费':'查看'}</a></article>`).join('')||'<p class="state">当前条件下没有工费记录。</p>'}
        <div class="actions">${offset?'<button type="button" data-fee-previous>上一页</button>':''}
        ${data.next_offset!=null?'<button type="button" data-fee-next>下一页</button>':''}</div>`;
      if(data.items.length&&(!manager||criteria.worker_id)){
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
                r.worked_on||'—',r.id.slice(0,8),feeKinds[r.work.kind],feeStatuses[r.state],feeMoney(r.confirmed_cents),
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
  query.onsubmit=event=>{
    event.preventDefault();
    load(Object.fromEntries([...new FormData(query)].filter(([,value])=>value)));
  };
  const report=$('#fee-new-report');
  if(report){
    bindFeeItems(report);
    bindFeeWrite(report,feePath+'/reports','POST','request_id',
      ()=>({work:workPayload(report),report:reportPayload(report),repeat_reason:report.elements.repeat_reason.value.trim()||null}),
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
  const filter=new URLSearchParams(route.split('?')[1]).get('state');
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

function feeDecisionFields(row){
  if(row.state==='cancelled')return '';
  const amount=row.confirmed_cents??row.claimed_cents;
  const actions={
    assigned:[['cancel',row.claim?'取消该师傅本单工费':'取消本次安排的工费']],
    returned:[['cancel','作废申报']],
    review:[['approve','核对应付'],['return','退回补充'],['cancel','作废申报']],
    payable:row.remaining_cents<=0?[]:[['paid','门店已付'],['deducted','已从代收款扣除']],
  }[row.state]||[];
  if(row.settlement)actions.push(['reopen','撤销最近一笔结算']);
  else if(['payable','free'].includes(row.state))actions.push(['correct_amount','更正确认金额']);
  return `<section class="panel"><h2>${row.state==='review'?'核对应付':'处理工费'}</h2>
    <form id="fee-decision" class="fields">
      ${feeSelect('操作','action',actions)}
      <div data-fee-decision-amount>${feeMoneyField('确认金额（元）','amount',(amount/100).toFixed(2))}</div>
      <div data-part>${feeMoneyField('本次结算金额（元）','part',(row.remaining_cents/100).toFixed(2))}
        <small>可分次登记，当前剩余 ${feeMoney(row.remaining_cents)}</small>
        <div data-proof>${field('实际抵扣少于师傅申报的金额，请说明原因','proof','','maxlength="500"')}</div>
        <div data-collection-link>${feeSelect('关联师傅代收','collection_id',(row.collections||[]).map(r=>[r.id,r.label+' · 可抵 '+feeMoney(r.held)]),'线下凭据（未在系统登记）')}</div>
      </div>
      ${feeSettlementFields()}
      <div data-fee-decision-reason>${field('调整、退回或更正原因','reason','','maxlength="2000"')}</div>
      ${check('我已核对金额和实际结算情况。')}
      <button class="primary" type="submit">确认保存</button>
    </form></section>`;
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
    syncFeeSettlement(form,action);
    form.querySelector('[data-part]').hidden=controls.settlement.hidden;
    form.elements.part.required=!controls.settlement.hidden;
    const deducted=(row.settlement?.parts||[]).reduce((n,p)=>n+(p.action==='deducted'?p.amount_cents:0),0);
    const proof=action==='paid'&&row.report?.reported_deduction_cents>deducted;
    form.querySelector('[data-proof]').hidden=!proof;
    form.elements.proof.required=proof;
    form.querySelector('[data-collection-link]').hidden=action!=='deducted'||!row.collections?.length;
    if(form.elements.collection_id.value)form.querySelector('[data-fee-collection]').hidden=true;
    controls.amount.hidden=!['approve','correct_amount'].includes(action);
    controls.reason.hidden=!controls.settlement.hidden;
    form.elements.amount.required=!controls.amount.hidden;
    form.elements.reason.required=['correct_amount','reopen','return','cancel'].includes(action)||
      (action==='approve'&&(!Number(form.elements.amount.value)||Math.round(Number(form.elements.amount.value)*100)!==row.claimed_cents));
  };
  form.elements.collection_id.onchange=sync;
  form.elements.amount.oninput=sync;
  form.elements.action.onchange=sync;
  sync();
  bindFeeWrite(form,feePath+'/'+encodeURIComponent(row.id)+'/decisions','POST','operation_id',()=>{
    const fields=form.elements, action=fields.action.value;
    const decision=controls.settlement.hidden?{action}:feeSettlementPayload(form,action);
    if(!controls.amount.hidden)decision.amount_cents=feeCents(fields.amount.value.trim());
    if(!controls.reason.hidden)decision.reason=fields.reason.value.trim()||null;
    if(!controls.settlement.hidden){
      decision.amount_cents=feeCents(fields.part.value.trim());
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
    <section class="panel"><h2>创建维修师傅账号</h2>
      <form id="technician-create" class="fields">
        ${field('登录账号','username','','required maxlength="64" pattern="[a-zA-Z0-9_.\\-]+" autocomplete="off" aria-describedby="technician-username-help"')}
        <p class="muted" id="technician-username-help">使用英文字母、数字、点、下划线或短横线。</p>
        ${field('初始密码','password','','required minlength="12" maxlength="256" autocomplete="new-password" aria-describedby="technician-password-help"','password')}
        <p class="muted" id="technician-password-help">至少 12 个字符。</p>
        ${check('我已核对账号，并确认授予维修师傅角色。')}
        <button type="submit" class="primary">创建师傅账号</button>
      </form>
    </section>
    <section class="panel"><h2>现有师傅</h2>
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
        if(route===location.hash)notify(success);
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
    form.onsubmit=event=>{
      event.preventDefault();
      save(form,'/accounts/'+encodeURIComponent(item.id),'PATCH',
        {enabled:!item.enabled,confirmed:form.elements.confirmed.checked},item.enabled?'师傅账号已停用。':'师傅账号已启用。');
    };
  });
}

async function workFeePage(params){
  const route=location.hash, id=params.get('id');
  const manager=hasPermission('work_fee.manage'), worker=hasPermission('work_fee.report');
  if(!id||(!manager&&!worker))throw new Error('请从工费台账选择一笔记录。');
  const [row,workers]=await Promise.all([api(feePath+'/'+encodeURIComponent(id)),
    manager?api(feePath+'/workers'):null]);
  if(route!==location.hash)return;
  const editable=!row.claim?.blocked&&worker&&row.worker_id===state.user.id&&['assigned','review','returned'].includes(row.state);
  const history=row.events.slice().reverse().map(event=>`<article class="row"><div>
    <h3>${feeEvents[event.decision.action]}</h3><p>${stamp(event.occurred_at)} · ${feeStatuses[event.before.state]} → ${feeStatuses[event.after.state]}</p>
    <p>${feeMoney(event.before.confirmed_cents)} → ${feeMoney(event.after.confirmed_cents)}</p>
    ${event.after.settlement&&event.decision.action!=='reopen'?`<p>实际结算 ${esc(event.after.settlement.occurred_on)} · ${feeMoney(event.after.settlement.amount_cents)}</p>`:''}
    ${event.decision.reason||event.decision.note?`<p>${esc(event.decision.reason||event.decision.note)}</p>`:''}
    ${event.decision.action==='backfill'&&event.after.settlement?`<p>${esc(event.after.settlement.note)}</p>`:''}
  </div></article>`).join('');
  const settlement=row.settlement;
  shell('工费明细',esc(feeKinds[row.work.kind]+' · '+row.worker_name),`<section class="panel">
    <h2>${esc(row.work.description)}</h2>
    <p>${esc(row.work.location)}</p>
    <p class="muted">工作日期 ${esc(row.worked_on||'待登记')}${row.work.scheduled_on?' · 安排 '+esc(row.work.scheduled_on):''}</p>
    ${row.claim?`<p>本单安排 · ${esc(row.claim.days.join('、'))}</p>`:''}
    ${row.work.reference?`<p class="muted">原单 ${esc(row.work.reference)}</p>`:''}
    ${row.work.service_record_id?`<p class="muted receipt-id">售后档案 ${esc(row.work.service_record_id)}</p>`:''}
    ${row.work.backfill_from?`<p class="muted">补录起始日 ${esc(row.work.backfill_from)}</p>`:''}
    <p class="section-note"><span class="badge">${row.claim?.blocked||feeStatuses[row.state]}</span>${row.confirmed_cents==null?'':' 确认工费 '+feeMoney(row.confirmed_cents)}${row.state==='payable'?' · 剩余待付 '+feeMoney(row.remaining_cents):''}</p>
    ${row.state==='returned'?`<p class="state">退回原因 · ${esc(row.events.at(-1)?.decision.reason)}</p>`:''}
    ${row.report?.repeat_reason?`<p>再次上门说明 · ${esc(row.report.repeat_reason)}</p>`:''}
    ${row.report?`<h3 class="section-note">实际工作</h3><p>${esc(row.report.result)}</p>
      ${claimBreakdown(row)}
      ${row.report.reported_deduction_cents==null?'':`<p>师傅申报已扣 ${feeMoney(row.report.reported_deduction_cents)}</p>`}`:''}
    ${(settlement?.parts||(settlement?[settlement]:[])).map(settlement=>`<div class="state success">${feeStatuses[settlement.action]} ${feeMoney(settlement.amount_cents)} · ${esc(settlement.occurred_on)}
      <p>${esc(settlement.note)}</p>
      ${settlement.deduction_review?`<p>抵扣说明 · ${esc(settlement.deduction_review)}</p>`:''}
      ${settlement.collected_cents==null?'':`<p>代收 ${feeMoney(settlement.collected_cents)}</p>`}
      ${settlement.returned_cents==null?'':`<p>已上交门店 ${feeMoney(settlement.returned_cents)}</p>`}</div>`).join('')}
  </section>
  ${editable?`<section class="panel"><h2>${row.claim?'申报本单工费':'填报实际工作'}</h2><form id="fee-report-edit" class="fields">
    ${reportFields(row.report||{result:row.feedback},!!row.claim)}${row.claim?check('已核对本单工费及附加费用。'):''}<button class="primary" type="submit">提交申报</button>
    </form></section>`:''}
  ${manager&&!row.claim?.blocked?feeDecisionFields(row):''}
  ${manager&&workers.items.length&&!row.work.backfill_from?`<section class="panel"><details><summary>添加同单师傅</summary>
    <form id="fee-add-worker" class="fields">${feeSelect('师傅','worker_id',workers.items.map(item=>[item.id,item.name]))}
      ${check('我已核对此人参加同一项工作。')}<button type="submit">确认添加</button>
    </form></details></section>`:''}
  ${history?`<section class="panel"><h2>核对与结算记录</h2>${history}</section>`:''}`,
  manager?'<button type="button" id="fee-refresh">刷新记录</button>':'',true);
  const report=$('#fee-report-edit'), add=$('#fee-add-worker');
  const refresh=$('#fee-refresh');
  if(refresh)refresh.onclick=render;
  if(report){
    bindFeeItems(report);
    bindFeeWrite(report,feePath+'/'+encodeURIComponent(id)+'/report','PUT','operation_id',
      ()=>({version:row.version,report:reportPayload(report)}),()=>render());
  }
  bindFeeDecision($('#fee-decision'),row);
  bindFeeWrite(add,feePath+'/jobs/'+encodeURIComponent(row.work.id)+'/workers','POST',null,
    ()=>({worker_id:add.elements.worker_id.value,confirmed:add.elements.confirmed.checked}),
    result=>{location.hash=feeDetailLink(result.id);});
}
