'use strict';
let pendingPageVersion=0;
const canInbound = () => state.user?.permissions.includes('inventory.inbound');
const occurredText = value => value?.precision==='date' ? `${esc(value.date||'日期未填')}（仅知日期）` : `${localInboundTime(value?.at).replace('T',' ')||'时刻未填'}（北京时间）`;
const inboundMissing = key => ({review_required:'补充说明后请重新核对并预览',warehouse_id:'库房',model_id:'型号',quantity:'入库数量',occurred:'发生日期或时刻','occurred.date':'发生日期','occurred.at':'发生时刻','occurred.t0_relation':'是否发生在开始记录之后','occurred.boundary_note':'核实依据',basis_note:'到货依据与备注'}[key]||key);
function localInboundTime(value){
  if(!value)return '';
  const base=new Date(new Date(value).getTime()+8*3600000).toISOString().slice(0,19);
  const fraction=value.match(/\.\d+(?=Z|[+-]\d\d:\d\d$)/)?.[0]||'';
  return base+fraction;
}
function movementTimeFields(label,draft){
  const value=draft?.parameters.occurred||{},exact=value.precision==='datetime';
  const local=localInboundTime(value.at);
  const date=draft?(exact?local.slice(0,10):value.date||''):localInboundTime(new Date().toISOString()).slice(0,10);
  const verified=value.t0_relation==='after';
  return `${field(label,'date',date,'','date')}
    <label class="check"><input type="checkbox" name="precision" value="datetime" ${exact?'checked':''}>填写具体时间（选填）</label>
    <div id="movement-time" ${exact?'':'hidden'}>${field('具体时间（北京时间）','at',local.slice(11,23),'step="any"','time')}</div>
    <div class="state warning" id="movement-boundary" ${verified||value.boundary_note?'':'hidden'}>
      <p>这笔业务和开始记录库存是同一天。请填写具体时间，或确认业务发生在开始记录之后。原有库存已包含的数量不能重复登记。</p>
      <label class="check"><input type="checkbox" name="t0_relation" value="after" ${verified?'checked':''}>已核实发生在开始记录之后</label>
      ${field('核实依据（如送货单记录）','boundary_note',value.boundary_note||'','maxlength="1000"')}
    </div>`;
}
function bindMovementTime(form,raw){
  const fields=form.elements,boundary=form.querySelector('#movement-boundary');
  form.addEventListener('change',event=>{
    if(!['warehouse_id','model_id','date','precision'].includes(event.target.name))return;
    form.querySelector('#movement-time').hidden=!fields.precision.checked;
    boundary.hidden=true;
    fields.t0_relation.checked=false;
    fields.boundary_note.value='';
  });
  return {displayed:fields.date.value+'T'+fields.at.value,raw};
}
function showMovementBoundary(form,missing){
  if(missing.includes('occurred.t0_relation')||missing.includes('occurred.boundary_note')){
    const box=form.querySelector('#movement-boundary');
    box.hidden=false;
    box.scrollIntoView({block:'nearest'});
  }
}
function inboundParameters(form,originalAt){
  const value=new FormData(form);const precision=value.get('precision')||'date';
  const at=value.get('date')&&value.get('at')?value.get('date')+'T'+value.get('at'):null;
  return {warehouse_id:value.get('warehouse_id')||null,model_id:value.get('model_id')||null,
    quantity:value.get('quantity')===''?null:Number(value.get('quantity')),basis_note:value.get('basis_note'),
    occurred:precision==='date'?{precision,date:value.get('date')||null,t0_relation:value.get('t0_relation')||'unknown',boundary_note:value.get('boundary_note')}:
      {precision,at:at?(originalAt?.raw&&at===originalAt.displayed?originalAt.raw:at+'+08:00'):null}};
}
function purchaseSummary({purchase,quantity}){
  if(!purchase)return '';
  const unit=purchase.unit_cents;
  const cost=unit==null?'未登记单价':`${feeMoney(unit)} × ${quantity} 台 · 货款 ${feeMoney(unit*quantity)}`;
  return `<p class="state"><strong>${esc(purchase.supplier||'未登记供货方')}</strong><br>${cost}</p>`;
}

function inboundReceipt(receipt){
  return `<div class="state success"><strong>${isMockMode()?'模拟入库完成':'入库已登记'}</strong><p>${isMockMode()?'前端模拟入库':'本次实际入库'}${esc(receipt.quantity)}台，${isMockMode()?'未写入真实台账。':'以下为本次提交时的库存。最新余额请重新查询。'}</p></div><h3>${esc(receipt.balance.warehouse.name)} · ${esc(receipt.balance.model.name)}</h3>${purchaseSummary(receipt)}${metrics(receipt.balance)}<p class="muted">发生：${occurredText(receipt.occurred)}<br>登记：${stamp(receipt.registered_at)}（北京时间）</p><div class="receipt-id">原单：${esc(receipt.business_id)}<br>操作：${esc(receipt.operation_id)}<br>流水：${esc(receipt.ledger_ids.join('、'))}<br>操作者：${esc(receipt.actor_id)}</div><div class="actions"><a class="button primary" href="#inventory">查询最新库存</a>${!isMockMode()&&hasPermission('inventory.purchase')?`<a class="button" href="#billing?view=suppliers&amp;order=${esc(receipt.business_id)}">本单对账</a>`:''}<a class="button" href="#inbound">登记其他到货</a></div>`;
}
function inboundImpact(preview){
  return `<table class="impact"><thead><tr><th>数量</th><th>当前</th><th>确认后预计</th></tr></thead><tbody>${[['实物在库','on_hand'],['已预留','reserved'],['可售','available']].map(([label,key])=>`<tr><th>${label}</th><td>${esc(preview.before[key])}台</td><td>${esc(preview.after[key])}台</td></tr>`).join('')}</tbody></table>`;
}
async function inboundPage(params){
  if(!canInbound())throw new Error('当前账号没有入库权限。');
  const [item]=await Promise.all([params.get('draft')?api('/drafts/'+encodeURIComponent(params.get('draft'))):null,loadCatalog()]);
  if(item&&item.kind!=='inventory_inbound')throw new Error('此草稿属于其他业务，请从待核对列表打开。');
  const key=history.state?.storeView?.key;
  const resume=item?.state==='succeeded'?null:pageViews.get(key)?.inbound;
  const value=resume||item?.parameters||{},occurred=value.occurred||{};
  let current=item,dirty=false;
  const purchaseFields=!isMockMode()&&hasPermission('inventory.purchase')?`
    <div class="inbound-purchase"><div class="grid two">
      ${field('供货方（选填）','supplier',value.purchase?.supplier||'','maxlength="100" placeholder="厂家或经销商名称"')}
      ${feeMoneyField('进货单价（元/台，选填）','unit_price',value.purchase?.unit_cents==null?'':(value.purchase.unit_cents/100).toFixed(2))}
    </div>
    <div class="section-head"><strong id="purchase-total" aria-live="polite"></strong>
      <a href="#business-report?view=stock">查进货货款</a></div></div>`:'';
  shell('入库登记','新到货走入库；原有库存请单独登记',`<div class="grid opening-grid inbound-layout"><section class="panel"><p class="step">01 / 核对到货</p><h2>本次入库资料</h2><form id="inbound-form" class="fields"><div class="grid two">${select('库房','warehouse_id',state.warehouses,value.warehouse_id,true)}${select('型号','model_id',state.models,value.model_id,true)}</div>${field('本次入库数量','quantity',value.quantity??'','min="1" step="1"','number')}${movementTimeFields('入库日期',resume?{parameters:resume}:item)}${purchaseFields}${field('到货依据与备注（可选）','basis_note',value.basis_note||'','maxlength="1000"')}<button class="primary" type="submit">保存草稿并预览</button></form></section><aside class="panel"><p class="step">02 / 人工确认</p><h2>入库影响</h2><div id="inbound-preview"><div class="state">先保存资料，${isMockMode()?'由前端模拟':'由后端读取最新库存并计算'}预计影响；保存草稿不会增加库存。</div></div></aside></div>`,'',true);
  const view=pageViews.get(key);
  const form=$('#inbound-form'),panel=$('#inbound-preview');
  bindStockSummary(form,panel);
  const originalAt=bindMovementTime(form,occurred.at);

  if(purchaseFields){
    const updateCost=()=>{
      const quantity=Number(form.elements.quantity.value);
      const total=$('#purchase-total');
      try{
        const price=feeCents(form.elements.unit_price.value.trim());
        total.textContent=price!==null&&quantity>0?'本次货款 '+feeMoney(price*quantity):'本次货款 —';
      }catch{total.textContent='单价最多保留两位小数';}
    };
    form.addEventListener('input',updateCost);
    updateCost();
  }
  const dirtyForm=()=>{
    dirty=true;
    panel.innerHTML=current?'<div class="state warning">资料已修改，请重新保存草稿并核对预览。</div>':
      '<div class="state">保存草稿后可查看入库前后的数量，确认后才会增加库存。</div>';
  };
  form.addEventListener('input',dirtyForm);form.addEventListener('change',dirtyForm);
  async function show(){
    if(!current)return;
    if(current.state==='succeeded'){const operation=await api('/operations/'+current.operation_id);panel.innerHTML=inboundReceipt(operation.result);form.querySelectorAll('input,select,button').forEach(x=>x.disabled=true);return;}
    if(!current.preview){panel.innerHTML=`<div class="state warning"><strong>草稿已保存，尚待补齐</strong><p>${esc(current.missing_fields.map(inboundMissing).join('、'))}</p><p>尚未产生入库或可执行确认。</p></div>`;showMovementBoundary(form,current.missing_fields);return;}
    const bound=current;
    panel.innerHTML=`<div class="state">入库草稿第${bound.version}版 · 尚未提交</div><h3>${esc(state.warehouses.find(x=>x.id===bound.parameters.warehouse_id)?.name)} · ${esc(state.models.find(x=>x.id===bound.parameters.model_id)?.name)}</h3>${purchaseSummary(bound.parameters)}${inboundImpact(bound.preview)}<p class="muted">发生：${occurredText(bound.parameters.occurred)}<br>核对时库存版本：${bound.target_versions.account}</p><form id="inbound-confirm">${check('我已核对本次到货、发生时间和以上库存变化。')}<button class="primary">确认登记入库</button></form><div class="actions"><button id="inbound-verify" type="button">按原操作核验结果</button></div>`;
    $('#inbound-verify').onclick=async()=>{try{const operation=await api('/operations/'+bound.operation_id);if(!form.isConnected)return;if(operation.state==='succeeded'){current.state='succeeded';await show();}else{notify(operation.state==='pending'?'原操作尚无已提交回执，仍待确认。':'操作已失效，请重新保存并核对。');if(operation.state==='pending')$('#inbound-confirm button').disabled=false;}}catch(error){notify(error.message);}};
    $('#inbound-confirm').onsubmit=async event=>{event.preventDefault();if(dirty)return notify('资料已修改，请先重新预览。');const button=event.target.querySelector('button');button.disabled=true;try{const receipt=await FormState.freezeWhile(form,()=>api('/operations/'+bound.operation_id+'/confirm','POST',{draft_id:bound.id,draft_version:bound.version,parameters:bound.parameters}));if(!form.isConnected)return;current.state='succeeded';panel.innerHTML=inboundReceipt(receipt);form.querySelectorAll('input,select,button').forEach(x=>x.disabled=true);}catch(error){notify(error.message);button.disabled=true;}};
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    const body={parameters:inboundParameters(form,originalAt)};
    try{
      if(purchaseFields){
        const supplier=form.elements.supplier.value.trim();
        const unit_cents=feeCents(form.elements.unit_price.value.trim());
        if(supplier||unit_cents!==null)body.parameters.purchase={supplier,unit_cents};
      }
      const saved=await FormState.freezeWhile(form,()=>current?api('/drafts/'+current.id,'PATCH',{...body,expected_version:current.version}):api('/drafts','POST',{...body,kind:'inventory_inbound'}));if(!form.isConnected)return;current=saved;if(typeof window!=='undefined')window.StoreLAN?.onSaved(form);delete form.dataset.edited;history.replaceState(history.state,'','#inbound?draft='+current.id);dirty=false;await show();}
    catch(error){
      if(!form.isConnected)return;
      if(!error.needsOpening||!canOpen()||!view)return notify(error.message);
      const {warehouse_id,model_id}=body.parameters;
      const warehouse=state.warehouses.find(row=>row.id===warehouse_id);
      const model=state.models.find(row=>row.id===model_id);
      panel.innerHTML=`<div class="state warning"><strong>${esc(warehouse.name)} · ${esc(model.name)} 尚未登记初始库存</strong>
        <p>请按本次到货前的时间和库存登记，原来没货填 0 台。返回时会带回本次入库资料。</p>
        <div class="actions"><button type="button" class="primary">登记初始库存</button></div></div>`;
      const button=panel.querySelector('button');
      button.onclick=()=>{
        view.inbound=body.parameters;
        delete form.dataset.edited;
        location.hash='opening?'+new URLSearchParams({warehouse:warehouse_id,model:model_id});
      };
      button.focus();
    }
  };
  if(resume){
    delete view.inbound;
    form.dataset.edited='1';
    dirty=true;
    panel.innerHTML='<div class="state">已带回本次入库资料，请核对后保存草稿并预览。</div>';
  }else await show();
}
async function pendingPage(){
  const version=++pendingPageVersion,route=location.hash;
  const [rows]=await Promise.all([api(isMockMode()?'/drafts':'/drafts?manual_only=true'),loadCatalog()]);
  if(version!==pendingPageVersion||route!==location.hash)return;
  const inventoryContent=`<section class="panel"><h2>未完成草稿 · ${rows.length}项</h2>${rows.length?rows.map(row=>`<article class="row"><div><h3>${correctionNames[row.kind]||movementTypes[row.kind]?.name||(row.kind==='inventory_inbound'?'入库登记':'登记初始库存')} · 第${row.version}版</h3><p>${esc(row.preview?.warehouse?.name||state.warehouses.find(x=>x.id===row.parameters.warehouse_id)?.name||(row.parameters.reservation_id?'具体预留 '+row.parameters.reservation_id:'库房待补'))} · ${esc(row.preview?.model?.name||state.models.find(x=>x.id===row.parameters.model_id)?.name||(row.parameters.reservation_id?'按原预留办理':'型号待补'))}</p>${isMockMode()?`<p>保存：${stamp(row.updated_at)}</p>`:''}<span class="badge">${row.state==='missing'?'待补信息':'待人工确认'}</span></div><div class="actions"><a class="button" href="#${correctionNames[row.kind]?'correction':movementTypes[row.kind]?'movement':row.kind==='inventory_inbound'?'inbound':'opening'}?draft=${row.id}">继续核对</a><button type="button" data-delete-draft="${esc(row.id)}" data-version="${row.version}">删除草稿</button></div></article>`).join(''):`<div class="empty-records">${icon('spot-compose')}<strong>当前没有待处理草稿。</strong><small>已提交的库存事实不会因退出或关闭页面消失。</small>${isMockMode()?'':'<a class="button" href="#task-center">查看业务记录</a>'}</div>`}</section>`;
  const services=isMockMode()?servicePendingItems():[];
  const serviceContent=`<section class="panel"><h2>售后待核对 · ${services.length}项</h2>${services.map(row=>`<article class="row"><div><h3>${esc(row.title)}</h3><p>${esc(row.hint)}</p><small>保存：${stamp(row.savedAt)}</small></div><a class="button" href="${row.href}">继续核对</a></article>`).join('')||'<p class="state">没有售后待核对草稿。</p>'}</section>`;
  shell(isMockMode()?'待核对':'业务中心',isMockMode()?'售后与库存草稿 · 选择分类后继续核对':'仅显示本账号当前有权限处理的未完成草稿',`${isMockMode()?'<div class="actions" role="group" aria-label="待核对分类"><button data-pending-filter="all" aria-pressed="true">全部</button><button data-pending-filter="service" aria-pressed="false">售后</button><button data-pending-filter="inventory" aria-pressed="false">库存</button></div><div id="service-pending-list">'+serviceContent+'</div>':centerTabs('pending')}<div id="inventory-pending-list">${inventoryContent}</div>`,'',false);
  const main=$('#main');
  main.querySelectorAll('[data-delete-draft]').forEach(button=>button.onclick=async()=>{
    if(!confirm('删除这份未提交的草稿？'))return;
    button.disabled=true;
    try{
      await api('/drafts/'+encodeURIComponent(button.dataset.deleteDraft)+'?expected_version='+button.dataset.version,'DELETE');
      if(button.isConnected)await pendingPage();
    }catch(error){if(button.isConnected){button.disabled=false;notify(error.message);}}
  });
  document.querySelectorAll('[data-pending-filter]').forEach(button=>button.onclick=()=>{const type=button.dataset.pendingFilter;$('#service-pending-list').hidden=type==='inventory';$('#inventory-pending-list').hidden=type==='service';document.querySelectorAll('[data-pending-filter]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));});
}
if(typeof module!=='undefined')module.exports={inboundParameters,localInboundTime};
if(typeof window!=='undefined'){
  const refreshPending=()=>{
    const [page,query]=location.hash.split('?');
    if(page==='#pending')pendingPage().catch(error=>notify(error.message));
    if(page==='#task-center'&&new URLSearchParams(query).get('status')==='pending')
      taskCenterPage().catch(error=>notify(error.message));
  };
  window.addEventListener('focus',refreshPending);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshPending();});
}
