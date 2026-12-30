'use strict';
const movementTypes={
  inventory_outbound:{name:'普通出库',permission:'inventory.outbound',hint:'仅使用可售库存；客户提走已预留的货请走预留提货。'},
  reservation_create:{name:'办理留货',permission:'reservation.confirm',hint:'留货只减少可售数量，提货时再扣减实物库存。'},
  reservation_cancel:{name:'取消留货',permission:'reservation.cancel',hint:'只释放所选单尚未提走的数量，不增加实物，不自动取消其他客户留货。'},
  reservation_pickup:{name:'预留提货',permission:'reservation.pickup',hint:'选择具体预留，提货同时减少实物和该单剩余，不重复扣可售。'}
};
const hasPermission=permission=>state.user?.permissions.includes(permission);
const movementLink=(kind,id)=>`#movement?kind=${kind}${id?'&reservation='+id:''}`;
function outboundEntry(){
  if(hasPermission('inventory.outbound'))return movementLink('inventory_outbound');
  if(hasPermission('reservation.pickup'))return movementLink('reservation_pickup');
  return '';
}
function outboundModes(current){
  const kinds=['inventory_outbound','reservation_pickup'].filter(kind=>hasPermission(movementTypes[kind].permission));
  if(kinds.length<2)return '';
  return `<nav class="outbound-modes" aria-label="出库方式">${kinds.map(kind=>
    `<a class="button" href="${movementLink(kind)}"${current===kind?' aria-current="page"':''}>${movementTypes[kind].name}</a>`
  ).join('')}</nav>`;
}
function movementParameters(form,kind,selected,originalAt,legacyBasis=null){
  const value=inboundParameters(form,originalAt),fields=new FormData(form);
  if(kind==='reservation_cancel'||kind==='reservation_pickup')return {
    reservation_id:selected?.id||null,quantity:value.quantity,occurred:value.occurred,basis_note:value.basis_note};
  if(kind==='inventory_outbound'&&fields.get('customer_id'))return {...value,customer_id:fields.get('customer_id')};
  if(kind==='reservation_create')return {...value,customer_id:fields.get('customer_id')||null,basis_kind:legacyBasis};
  return value;
}
const basisLabel=value=>({oral:'口头',deposit:'定金',paid:'全款'}[value]||'');
function reservationDetails(row){return `<h3>${esc(row.customer.display_name)}</h3><p class="muted">${esc(row.customer.phone||'联系方式未知')}${row.customer.address?' · '+esc(row.customer.address):''}<br>登记${row.registered_quantity} · 已提${row.picked_quantity} · 已取消${row.cancelled_quantity} · 剩余${row.remaining_quantity}<br>${[row.is_opening?'登记量为开始记录时还没提走的数量':basisLabel(row.basis_kind),row.status==='active'?'进行中':'已结束'].filter(Boolean).join(' · ')}</p><p class="receipt-id">预留：${esc(row.id)}</p><p class="muted">${esc(row.basis_note)}</p>`;}
function movementReceipt(receipt){const type=movementTypes[receipt.kind];return `<div class="state success"><strong>${isMockMode()?'模拟完成：':''}${type.name}${isMockMode()?'':'已登记'}</strong><p>${isMockMode()?'前端模拟数量':'本次实际'}${receipt.quantity}台；${receipt.checkout?'货款 '+feeMoney(receipt.checkout.amount)+' · 实收 '+feeMoney(receipt.checkout.received)+'。':''}${isMockMode()?'未写入真实台账。':'以下为提交时库存，最新数据请重新查询。'}</p></div><h3>${esc(receipt.balance.warehouse.name)} · ${esc(receipt.balance.model.name)}</h3>${metrics(receipt.balance)}${receipt.customer?`<p>要货客户 · <a href="${customerLink(receipt.customer.id)}">${esc(receipt.customer.display_name)} · 查看客户账单</a></p>`:''}${receipt.reservation?reservationDetails(receipt.reservation):''}<p class="muted">发生：${occurredText(receipt.occurred)}<br>登记：${stamp(receipt.registered_at)}</p><div class="receipt-id">原单：${esc(receipt.business_id)}<br>操作：${esc(receipt.operation_id)}<br>流水：${esc(receipt.ledger_ids.join('、'))}<br>操作者：${esc(receipt.actor_id)}</div><div class="actions"><a class="button primary" href="#inventory">查询库存</a><a class="button" href="#reservations">留货管理</a></div>`;}

async function movementPage(params){
  const route=location.hash;
  let current=params.get('draft')?await api('/drafts/'+encodeURIComponent(params.get('draft'))):null;
  const kind=current?.kind||params.get('kind'),type=movementTypes[kind];
  if(!type||!hasPermission(type.permission))throw new Error('当前账号无权办理此操作。');
  if(!current&&!params.has('single')&&!isMockMode()&&hasPermission('work_fee.manage')&&
    (kind==='reservation_create'||(kind==='inventory_outbound'&&params.has('customer'))))return salesPage(params);
  const id=current?.parameters.reservation_id||params.get('reservation');
  const pickup=kind==='reservation_pickup';
  if(pickup&&!id&&!current)return reservationsPage(params,true);
  const pickupSearch=pickup&&params.get('from')==='outbound';
  const reservationList=pickupSearch?movementLink('reservation_pickup'):'#reservations';
  const noteOptional=['inventory_outbound','reservation_create'].includes(kind);
  const value=current?.parameters||{},isSelected=['reservation_cancel','reservation_pickup'].includes(kind);
  const outboundCustomer=kind==='inventory_outbound'&&!isMockMode()&&hasPermission('reservation.confirm');
  const [rows,customers]=await Promise.all([
    id?api('/inventory/reservations?active_only=false&q='+encodeURIComponent(id)):[],
    kind==='reservation_create'||outboundCustomer?api('/catalog/customers'):[],loadCatalog()
  ]);
  const selected=id?rows.find(row=>row.id===id):null;
  if(id&&!selected)throw new Error('未找到指定预留，请返回列表人工选择。');
  if(route!==location.hash)return;
  const objectFields=isSelected?`<a href="${reservationList}">查看预留列表</a><div class="state">${selected?`${esc(selected.warehouse.name)} · ${esc(selected.model.name)}`:'尚未选择具体预留'}</div>${selected?reservationDetails(selected):''}`:`<div class="grid two">${select('库房','warehouse_id',state.warehouses,value.warehouse_id,true)}${select('型号','model_id',state.models,value.model_id,true)}</div>`;
  const customerOptions=customers.map(row=>({id:row.id,name:[row.display_name,row.phone,row.address,row.note,'编号 '+row.id].filter(Boolean).join(' · ')}));
  const selectedCustomer=current?value.customer_id:params.get('customer');
  const customerFields=outboundCustomer?`${select('要货客户（选填）','customer_id',customerOptions,selectedCustomer)}
    <small>给客户出货时请选择客户，确认出库时填写单价并自动记账。不选客户的单据不会出现在客户账单中。</small>`:
    kind==='reservation_create'?`${select('客户','customer_id',customerOptions,selectedCustomer)}<a href="#customers">登记或核对客户资料</a><div class="muted">${value.basis_kind?'原单标记：'+basisLabel(value.basis_kind)+'。':''}留货不记账，提货时填写单价并记账。需要预收款时请用「客户要货」开单。</div>`:'';
  const outbound=kind==='inventory_outbound'||pickup;
  const modes=outbound?outboundModes(kind):'';
  shell(type.name,type.hint,`${modes}${!current&&!params.has('single')&&!isMockMode()&&hasPermission('work_fee.manage')&&kind==='inventory_outbound'?`<div class="sale-launch"><b>客户要货</b><span>多型号 · 配件 · 统一计价</span><a class="button primary" href="#sales?kind=${kind}">＋ 新建要货单</a></div>`:''}<div class="grid opening-grid${outbound?' outbound-layout':''}"><section class="panel"><p class="step">01 / 核对资料</p><h2>本次${type.name}</h2><form id="movement-form" class="fields">${objectFields}${customerFields}${field('本次数量','quantity',value.quantity??'','min="1" step="1"','number')}${movementTimeFields({inventory_outbound:'出库日期',reservation_create:'留货日期',reservation_pickup:'提货日期',reservation_cancel:'取消留货日期'}[kind],current)}${field(noteOptional?'办理依据与备注（可选）':'办理依据与备注','basis_note',value.basis_note||'','maxlength="1000"')}<button class="primary">保存草稿并预览</button></form></section><aside class="panel"><p class="step">02 / 人工确认</p><h2>数量影响</h2><div id="movement-preview"><div class="state">先保存草稿，${isMockMode()?'由前端模拟':'由后端计算'}影响。未确认不会改变库存或预留。</div></div></aside></div>`,'',true);
  const form=$('#movement-form'),panel=$('#movement-preview');let dirty=false;
  bindStockSummary(form,panel);
  const originalAt=bindMovementTime(form,value.occurred?.at);

  function markDirty(){
    dirty=true;
    panel.innerHTML=current?'<div class="state warning">资料已修改，请重新保存并预览。</div>':
      '<div class="state">保存草稿后可查看数量变化，确认后才会更新库存或留货。</div>';
  }
  form.addEventListener('input',markDirty);form.addEventListener('change',markDirty);
  async function show(){
    if(!current)return;
    if(current.state==='succeeded'){const operation=await api('/operations/'+current.operation_id);panel.innerHTML=movementReceipt(operation.result);form.querySelectorAll('input,select,button').forEach(x=>x.disabled=true);return;}
    if(!current.preview){
      const missing=current.missing_fields.filter(key=>!noteOptional||key!=='basis_note');
      const labels={...Object.fromEntries(missing.map(x=>[x,inboundMissing(x)])),customer_id:'具体客户',reservation_id:'具体预留'};
      panel.innerHTML=`<div class="state warning">${missing.length?'草稿已保存，尚待补齐：'+esc(missing.map(x=>labels[x]).join('、'))+'。没有可执行操作。':'备注现为可选，请重新保存草稿并预览，核对当前库存。'}</div>`;
      showMovementBoundary(form,missing);return;
    }
    const bound=current,preview=bound.preview;
    const customerId=pickup?preview.reservation?.customer_id:outboundCustomer?preview.customer?.id:null;
    const priced=customerId&&!isMockMode()&&hasPermission('work_fee.manage');
    panel.innerHTML=`<div class="state">${type.name}草稿第${bound.version}版 · 尚未提交</div><h3>${esc(preview.warehouse.name)} · ${esc(preview.model.name)}</h3>${preview.reservation?reservationDetails(preview.reservation):preview.customer?`<p>客户：${esc(preview.customer.display_name)}</p><p class="receipt-id">客户编号：${esc(preview.customer.id)}</p>`:''}${inboundImpact(preview)}<p class="muted">发生：${occurredText(bound.parameters.occurred)}<br>账户版本${bound.target_versions.account}${bound.target_versions.reservation?' · 预留版本'+bound.target_versions.reservation:''}</p><form id="movement-confirm">${priced?feeMoneyField('单价（元）','unit','',true)+checkoutFields():''}${check('我已核对操作类型、具体对象、客户及以上数量变化。')}<button type="submit" class="primary">确认${type.name}${priced?'并记账':''}</button></form><div class="actions"><button type="button" id="movement-verify">按原操作核验结果</button></div>`;
    const confirmForm=$('#movement-confirm');
    const payment=priced?bindCheckout(confirmForm,customerId,()=>{
      const unit=feeCents(confirmForm.elements.unit.value);
      return unit===null?NaN:unit*bound.parameters.quantity;
    }):null;
    $('#movement-verify').onclick=async()=>{try{const result=await api('/operations/'+bound.operation_id);if(!form.isConnected)return;if(result.state==='succeeded'){current.state='succeeded';await show();}else{notify(result.state==='pending'?'原操作尚待确认，无已提交回执。':'操作已失效，请重新预览。');if(result.state==='pending')$('#movement-confirm [type=submit]').disabled=false;}}catch(error){notify(error.message);}};
    confirmForm.onsubmit=async event=>{
      event.preventDefault();
      if(dirty)return notify('请先重新保存草稿。');
      const button=confirmForm.querySelector('[type=submit]');
      try{
        const checkout=priced?{unit:feeCents(confirmForm.elements.unit.value),...payment()}:null;
        button.disabled=true;
        const receipt=await FormState.freezeWhile(form,()=>FormState.freezeWhile(confirmForm,()=>confirmMovement(bound,checkout)));
        if(!form.isConnected)return;
        current.state='succeeded';panel.innerHTML=movementReceipt(receipt);
        form.querySelectorAll('input,select,button').forEach(x=>x.disabled=true);
      }catch(error){notify(error.message);}
    };
  }
  form.onsubmit=async event=>{event.preventDefault();const payload={parameters:movementParameters(form,kind,selected,originalAt,value.basis_kind)};try{const saved=await FormState.freezeWhile(form,()=>current?api('/drafts/'+current.id,'PATCH',{...payload,expected_version:current.version}):api('/drafts','POST',{...payload,kind}));if(!form.isConnected)return;current=saved;if(typeof window!=='undefined')window.StoreLAN?.onSaved(form);delete form.dataset.edited;history.replaceState(history.state,'','#movement?draft='+current.id+(pickupSearch?'&from=outbound':''));dirty=false;await show();}catch(error){notify(error.message);}};
  await show();
}
function confirmMovement(bound,checkout){
  const confirmation={draft_id:bound.id,draft_version:bound.version,parameters:bound.parameters};
  return checkout?api('/sales/single/'+bound.operation_id,'POST',{confirmation,...checkout,confirmed:true}):
    api('/operations/'+bound.operation_id+'/confirm','POST',confirmation);
}

function pickupStep(line){
  if(line.model_id)return 1;
  return /^(个|件|台|套|只|根|支|把|块|张|颗|枚|对)$/.test(line.unit.trim())&&Number.isInteger(line.left)?1:0.001;
}

function pickupDialog(row){
  const order=!!row.lines,priced=hasPermission('work_fee.manage');
  const customer=order?row.customer:row.customer.display_name;
  const items=order?row.lines.map((l,i)=>({...l,key:'q'+i,left:l.left/1000})).filter(l=>l.left):
    [{name:row.model.name,warehouse:row.warehouse.name,key:'quantity',left:row.remaining_quantity,unit:'台'}];
  const content=`
    <small>单号 ${esc(row.id.slice(0,8))} · ${items.length} 项待提${items.length>1?' · 暂不提的商品填 0':''}</small>
    <div class="pickup-items">${items.map(l=>`<div class="pickup-item">
      <div class="pickup-name"><strong>${esc(l.name)}</strong><small>${esc(l.warehouse||'临时配件')} · 待提 ${l.left} ${esc(l.unit)}</small></div>
      <div class="pickup-inputs">
        ${field('本次提货（'+esc(l.unit)+'）',l.key,l.left,`required min="${items.length>1?0:pickupStep(l)}" max="${l.left}" step="${pickupStep(l)}"`,'number')}
        ${!priced?'':order?field('原单价（元）','price_'+l.key,(l.price/100).toFixed(2),'readonly'):feeMoneyField('单价（元）','unit','',true)}
      </div></div>`).join('')}</div>
    <details class="pickup-info"><summary>提货日期与依据</summary>
      ${order?`<p>按确认时的北京时间登记 · ${esc(row.note||'客户要货单')}</p>`:
        movementTimeFields('提货日期')+field('提货依据与备注','basis_note','留货单 '+row.id.slice(0,8),'required maxlength="1000"')}
    </details>
    ${order&&row.lines.some(l=>l.gross>l.total)?'<small>本次货款已按整单优惠计算。</small>':''}
    ${priced?checkoutFields():''}
    <div class="state" data-preview hidden></div>`;
  const title='办理提货 · '+customer;
  const quantities=()=>row.lines.map((l,i)=>Math.round(Number(form.elements['q'+i]?.value||0)*1000));
  const form=order?billDialog(title,content,'/sales/'+row.id,()=>({
    ...payment(),version:row.version,mode:'pickup',quantities:quantities()
  }),()=>render()):openBillForm(title,content);
  const submitOrder=form.onsubmit;
  const dialog=form.closest('dialog'),submit=form.querySelector('[type=submit]');
  dialog.classList.add('pickup-dialog');
  const preview=form.querySelector('[data-preview]'),error=form.querySelector('[role=alert]');
  const fields=form.elements,originalAt=order?null:bindMovementTime(form);
  const payment=priced?bindCheckout(form,order?row.customer_id:row.customer.id,()=>{
    if(order)return saleDeliveryAmount(row.lines,quantities(),true);
    const unit=feeCents(fields.unit.value);
    return unit===null?NaN:unit*Number(fields.quantity.value);
  },false,false,order?row.prepaid_left:0):null;
  let draft,ready=false,verify=false;
  function resetPreview(){
    if(verify)return;
    ready=false;
    preview.hidden=true;
    error.textContent='';
    submit.textContent='核对提货';
  }
  resetPreview();
  form.addEventListener('input',resetPreview);
  form.querySelector('[data-full]')?.addEventListener('click',resetPreview);
  async function finish(receipt){
    if(!dialog.isConnected)return;
    dialog.close();
    await render();
    notify(`已提货 ${receipt.quantity} 台${receipt.checkout?' · 货款 '+feeMoney(receipt.checkout.amount)+' · 实收 '+feeMoney(receipt.checkout.received):''}`);
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    if(submit.disabled)return;
    error.textContent='';
    if(order&&ready)return submitOrder(event);
    dialog.oncancel=e=>e.preventDefault();
    try{
      if(verify){
        const result=await FormState.freezeWhile(form,()=>api('/operations/'+draft.operation_id));
        if(result.state==='succeeded')return finish(result.result);
        if(result.state!=='pending')throw new Error('原操作已失效，请刷新后重新办理。');
        verify=submit.formNoValidate=false;
        resetPreview();
        error.textContent='原操作尚未完成，请重新核对。';
        return;
      }
      let stockAfter;
      if(order){
        if(!quantities().some(Boolean))throw new Error('请至少选择一项商品提货。');
        payment();
      }else if(!ready){
        if(priced)payment();
        const parameters=movementParameters(form,'reservation_pickup',row,originalAt);
        draft=await FormState.freezeWhile(form,()=>draft?
          api('/drafts/'+draft.id,'PATCH',{parameters,expected_version:draft.version}):
          api('/drafts','POST',{parameters,kind:'reservation_pickup'}));
        if(!draft.preview){
          form.querySelector('.pickup-info').open=true;
          showMovementBoundary(form,draft.missing_fields);
          throw new Error('请补充'+draft.missing_fields.map(key=>key==='basis_note'?'提货依据':inboundMissing(key)).join('、'));
        }
        const {reservation,after}=draft.preview;
        if(reservation.version!==row.version||reservation.customer_id!==row.customer.id)throw new Error('留货记录已变化，请刷新列表后重新办理。');
        stockAfter=after.on_hand;
      }
      if(!ready){
        preview.textContent=items.filter(l=>Number(fields[l.key].value)).map(l=>{
          const qty=Number(fields[l.key].value),left=Math.round((l.left-qty)*1000)/1000;
          return `${l.name} · 本次提 ${qty} ${l.unit} · 本单还剩 ${left} ${l.unit}`;
        }).join('\n');
        if(stockAfter!=null)preview.textContent+=`\n提货后在库 ${stockAfter} 台`;
        preview.hidden=false;
        ready=true;
        submit.textContent=priced?'确认提货并记账':'确认提货';
        submit.scrollIntoView({block:'nearest'});
        return;
      }
      const checkout=priced?{unit:feeCents(fields.unit.value),...payment()}:null;
      const receipt=await FormState.freezeWhile(form,()=>confirmMovement(draft,checkout));
      await finish(receipt);
    }catch(e){
      if(ready&&(!e.status||e.status>=500)){
        verify=submit.formNoValidate=true;
        submit.textContent='核验原提货结果';
      }
      error.textContent=e.message;
    }finally{dialog.oncancel=null;}
  };
}

function reservationHeader(customer,contact,status,pending,date,id,count){
  return `<header>
    <div><div class="sale-identity"><strong>${esc(customer)}</strong><span class="sale-status ${pending?'waiting':''}">${status}</span></div>
      ${contact?`<small>${esc(contact)}</small>`:''}</div>
    <div class="sale-ref">${esc(date)} · ${count} 项商品<small>单号 ${esc(id.slice(0,8))}</small></div>
  </header>`;
}

function reservationProducts(lines,priced){
  const pending=lines.some(line=>line.left);
  return `<div class="sale-products">
    <div class="sale-product sale-head"><span>商品 / 库房</span><span>${priced?'单价 × 数量':'原留货'}</span><span>${priced?'原价小计':'已取消'}</span><span>已提</span><span>待提</span></div>
    ${lines.map(l=>{
      const unit=esc(l.unit);
      return `<div class="sale-product">
        <div class="sale-name">${icon(l.warehouse?'box':'wrench')}<div><b>${esc(l.name)}</b><small>${esc(l.warehouse||'临时配件')}</small></div></div>
        ${priced?`<span class="sale-unit">${feeMoney(l.price)} × ${l.qty/1000} ${unit}</span>
          <b class="sale-subtotal"><span>原价小计 </span>${feeMoney(l.gross)}</b>`:
          `<div class="sale-unit"><span>原留货 </span>${l.qty} ${unit}</div>
          <div class="sale-subtotal"><span>已取消 </span>${l.cancelled} ${unit}</div>`}
        <div class="sale-picked"><span>已提 </span>${priced?l.picked/1000:l.picked} ${unit}
          ${pending&&(l.picked||l.left)?`<progress aria-hidden="true" value="${l.picked}" max="${l.qty}" title="已提 ${priced?l.picked/1000:l.picked} / 原留货 ${priced?l.qty/1000:l.qty} ${unit}"></progress>`:''}
          ${priced&&l.qty>l.left+l.picked?`<small>已取消 ${(l.qty-l.left-l.picked)/1000} ${unit}</small>`:''}</div>
        <div class="sale-left"><b class="${l.left?'waiting':''}"><span>待提 </span>${priced?l.left/1000:l.left} ${unit}</b></div>
      </div>`;
    }).join('')}
  </div>`;
}

function reservationLedger(warehouse,model,reservation,label='查看流水'){
  return `<a class="button hold-ledger" href="#ledger?warehouse=${warehouse}&model=${model}&reservation=${reservation}">${icon('file')}${esc(label)}</a>`;
}

function renderReservations(results,rows,pickup,scoped=false){
  results.innerHTML=rows.length?rows.map((row,index)=>{
    const pickupHref=movementLink('reservation_pickup',encodeURIComponent(row.id))+(pickup?'&from=outbound':'');
    const pickupButton=!row.sale_id&&hasPermission('reservation.pickup')?
      (isMockMode()?`<a class="button primary" href="${pickupHref}">办理提货</a>`:`<button class="primary" data-pickup="${index}">办理提货</button>`):'';
    const cancelButton=!row.sale_id&&!pickup&&hasPermission('reservation.cancel')?`<a class="button" href="${movementLink('reservation_cancel',row.id)}">取消留货</a>`:'';
    const actions=row.remaining_quantity?cancelButton+pickupButton:'';
    const ledger=pickup?'':reservationLedger(row.warehouse.id,row.model.id,row.id);
    const left=row.remaining_quantity, picked=row.picked_quantity, cancelled=row.cancelled_quantity;
    const status=left?(picked?'部分已提':'待提货'):cancelled?(picked?'余货已取消':'已取消'):'已提完';
    const date=row.is_opening?'原有留货':row.reserved_on||'留货日期未记录';
    const note=(row.basis_note||'').trim();
    const contact=scoped?'':[row.customer.phone,row.customer.address].filter(Boolean).join(' · ');
    const line={name:row.model.name,warehouse:row.warehouse.name,unit:'台',qty:row.registered_quantity,picked,left,cancelled};
    return `<article class="sale-card hold-card">
      ${reservationHeader(row.customer.display_name,contact,status,left,date,row.id,1)}
      ${reservationProducts([line],false)}
      <div class="sale-bottom">
        ${note&&!/^口头(?:约定|留货)?[。.]?$/.test(note)?`<p class="sale-note">备注 · ${esc(note)}</p>`:''}
        ${ledger||actions?`<div class="sale-actions">${ledger}${actions}</div>`:''}
      </div>
    </article>`;
  }).join(''):scoped?'<div class="state">当前条件下没有留货记录。</div>':pickup?'<div class="state">没有匹配的待提预留，请核对查询条件。</div>':'<div class="state">当前登记范围内没有匹配预留，请核对条件。不能据此认定客户从未留货。</div>';
  results.querySelectorAll('[data-pickup]').forEach(button=>{
    button.onclick=()=>pickupDialog(rows[button.dataset.pickup]);
  });
}

async function customerReservations(customer){
  const route=location.hash;
  const [all,sales]=await Promise.all([api('/inventory/reservations?customer_id='+encodeURIComponent(customer)+'&active_only=false'),isMockMode()?[]:saleOrders(customer)]);
  const orders=sales.filter(o=>o.mode==='reserve'),rows=all.filter(r=>!r.sale_id||!hasPermission('work_fee.manage'));
  let person=rows[0]?.customer;
  if(!person&&hasPermission('reservation.confirm'))person=(await api('/catalog/customers')).find(x=>x.id===customer);
  if(route!==location.hash)return;
  const isOpen=o=>o.lines.some(l=>l.left);
  orders.sort((a,b)=>Number(isOpen(b))-Number(isOpen(a)));
  const count=rows.filter(r=>r.remaining_quantity>0).length+orders.filter(isOpen).length;
  const size=rows.length+orders.length;
  const filters=[['all','全部',size],['open','待提货',count],['ended','已结束',size-count]];
  const choices=(key,title)=>{
    const items=new Map(rows.map(r=>[r[key].id,r[key].name]));
    for(const o of orders)for(const l of o.lines)if(l.model_id)items.set(l[key+'_id'],key==='model'?l.name:l.warehouse);
    if(items.size<2)return '';
    return `<select data-native-select aria-label="${title}" name="${key}"><option value="">全部${title}</option>
      ${[...items].map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select>`;
  };
  shell('留货记录','待提货的单据排在前面。',`
    <section class="panel hold-profile">
      <div class="hold-person"><div><h2>${esc(person?.display_name||'所选客户')}</h2>
        <span>${esc([person?.phone,person?.address].filter(Boolean).join(' · '))}</span></div>
        <a href="#reservations">查询其他客户</a></div>
      <div class="hold-toolbar"><div role="group" aria-label="留货状态">
        ${filters.map(([key,name,n])=>`<button type="button" data-hold="${key}">${name} <b>${n}</b></button>`).join('')}
      </div>${choices('warehouse','库房')}${choices('model','型号')}</div>
    </section><section class="panel" id="reservation-results" aria-live="polite"></section>`,'',true);
  const panel=$('.hold-profile'),results=$('#reservation-results');
  const view=panel.closest('#main').viewState;
  const saved=view?.holds?.customer===customer?view.holds:{};
  let tab=saved.tab||'all';
  const buttons=panel.querySelectorAll('[data-hold]'), selects=panel.querySelectorAll('select');
  rows.sort((a,b)=>Number(!!b.remaining_quantity)-Number(!!a.remaining_quantity));
  function draw(){
    const selection={customer,tab};
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.hold===tab)));
    selects.forEach(el=>{selection[el.name]=el.value;});
    if(view)view.holds=selection;
    const visible=orders.filter(o=>(tab==='all'||(tab==='open')===isOpen(o))&&
      o.lines.some(l=>(!selection.warehouse||selection.warehouse===l.warehouse_id)&&(!selection.model||selection.model===l.model_id)));
    renderReservations(results,rows.filter(r=>(tab==='all'||(tab==='open')===!!r.remaining_quantity)&&
      (!selection.warehouse||selection.warehouse===r.warehouse.id)&&(!selection.model||selection.model===r.model.id)),false,true);
    showSales(results,visible);
  }
  buttons.forEach(b=>{b.onclick=()=>{tab=b.dataset.hold;draw();};});
  selects.forEach(el=>{el.value=saved[el.name]||'';if(el.selectedIndex<0)el.selectedIndex=0;el.onchange=draw;});
  draw();
}

function showSales(results,orders,pickup=false){
  if(!orders.length)return;
  if(!results.querySelector('.hold-card'))results.innerHTML='';
  const panel=document.createElement('div');
  results.prepend(panel);
  saleCards(panel,orders,!pickup);
}

async function reservationsPage(params=new URLSearchParams(),pickup=false){
  const route=location.hash;
  const customer=pickup?null:params.get('customer');
  if(customer)return customerReservations(customer);
  await loadCatalog();
  if(route!==location.hash)return;
  const searchKey=pickup?'pickupSearch':'reservationSearch';
  let saved=state[searchKey]?.actor===state.user.id?state[searchKey]:null;
  if(params.get('warehouse'))saved={q:'',warehouse_id:params.get('warehouse'),model_id:params.get('model')||'',active_only:true};
  const filter=pickup?'':'<label class="check"><input name="active_only" type="checkbox" checked><span>仅显示尚未提走、未取消的留货</span></label>';
  const title=pickup?movementTypes.reservation_pickup.name:'留货管理';
  const subtitle=pickup?'先找到客户的预留单，再办理本次提货。':'按客户、电话、地址或预留编号查找；同名多单请人工选定';
  shell(title,subtitle,`${pickup?outboundModes('reservation_pickup'):''}
    <section class="panel"><h2>${pickup?'查找待提预留':'查找留货记录'}</h2>
      <form id="reservation-search" class="fields">
        ${field('客户、电话、地址或预留编号','q','','maxlength="100"')}
        <div class="grid two">${select('库房','warehouse_id',state.warehouses)}${select('型号','model_id',state.models)}</div>
        ${filter}<button class="primary">${pickup?'查询待提预留':'查询留货'}</button>
      </form>
    </section>
    <section class="panel" id="reservation-results"><div class="state">填写条件后查询；也可不填条件查看当前预留。</div></section>`,'',true);
  const search=$('#reservation-search'),results=$('#reservation-results');
  let queryVersion=0;
  if(saved){
    for(const key of ['q','warehouse_id','model_id'])search.elements[key].value=saved[key];
    if(!pickup)search.elements.active_only.checked=saved.active_only;
  }
  search.onsubmit=async event=>{
    event.preventDefault();
    const version=++queryVersion;
    const values=new FormData(search),query=new URLSearchParams();
    for(const key of ['q','warehouse_id','model_id'])if(values.get(key))query.set(key,values.get(key));
    const activeOnly=pickup||search.elements.active_only.checked;
    query.set('active_only',String(activeOnly));
    state[searchKey]={actor:state.user.id,...Object.fromEntries(values),active_only:activeOnly};
    try{
      const [rows,orders]=await Promise.all([api('/inventory/reservations?'+query),isMockMode()?[]:saleOrders()]);
      if(!results.isConnected||version!==queryVersion)return;
      renderReservations(results,rows.filter(r=>!r.sale_id||!hasPermission('work_fee.manage')),pickup);
      const q=(query.get('q')||'').trim().toLowerCase();
      showSales(results,orders.filter(o=>[o.customer,o.phone,o.address,o.id,...o.lines.map(l=>l.name)].some(v=>v&&v.toLowerCase().includes(q))&&
        o.lines.some(l=>(!activeOnly||l.left)&&(!query.has('warehouse_id')||query.get('warehouse_id')===l.warehouse_id)&&
          (!query.has('model_id')||query.get('model_id')===l.model_id))),pickup);
    }catch(error){if(results.isConnected&&version===queryVersion)notify(error.message);}
  };
  if(saved||(!isMockMode()&&hasPermission('work_fee.manage')))search.requestSubmit();
}
async function customerPage(){
  const rows=await api('/catalog/customers');
  shell('客户资料','只登记已知资料，选择明确客户；不自动合并同号或同名对象',`<section class="panel"><h2>登记要货客户</h2><form id="customer-form" class="fields">${field('客户称呼','display_name','','required maxlength="100"')}${field('已知联系方式（未知留空）','phone','','maxlength="64"')}${field('已知地址（未知留空）','address','','maxlength="500"')}${check('我已核对，确认登记此客户资料。')}<button class="primary">确认登记客户</button></form></section><section class="panel"><h2>已有客户</h2>${rows.map(row=>`<article class="row"><div><h3>${esc(row.display_name)}</h3><p>${esc(row.phone||'联系方式未知')} · ${esc(row.address||'地址未知')}</p><p class="receipt-id">${esc(row.id)}</p></div><a class="button" href="${movementLink('reservation_create')}&customer=${encodeURIComponent(row.id)}">办理留货</a></article>`).join('')||'<p class="muted">尚未登记客户资料。</p>'}</section>`,'',true);
  $('#customer-form').onsubmit=async event=>{event.preventDefault();const form=event.target,values=Object.fromEntries(new FormData(form));values.confirmed=true;values.phone=values.phone||null;values.address=values.address||null;try{await FormState.freezeWhile(form,()=>api('/catalog/customers','POST',values));if(typeof window!=='undefined')window.StoreLAN?.onSaved(form);await render();notify('客户资料已登记，请人工选定后办理留货。',true);}catch(error){notify(error.message);}};
}
async function ledgerPage(params){
  const [customers]=await Promise.all([hasPermission('reservation.confirm')?api('/catalog/customers'):[],loadCatalog()]);
  const names={opening:'登记初始库存',inbound:'入库',outbound:'普通出库',reserve:'留货',cancel:'取消留货',pickup:'预留提货',adjustment:'盘点调整',correction:'原单更正'};
  const reservation=params.get('reservation'),documentId=params.get('document');
  shell('库存流水','按登记先后追溯每笔变动，余额为登记后数量',`${stockTabs('ledger')}
    <section class="panel"><form id="ledger-form" class="fields">
    ${documentId?'<div class="state">仅显示这笔原单 · <a href="#ledger">查看全部流水</a></div>':''}
    ${reservation?'<div class="state">仅显示这笔预留的流水 · <a href="#ledger">查看全部流水</a></div>':''}
    <div class="stock-filters">${select('库房','warehouse_id',state.warehouses,params.get('warehouse'))}
    ${select('型号','model_id',state.models,params.get('model'))}
    ${customers.length?select('客户','customer_id',customers,params.get('customer')):''}
    <label class="field"><span>操作类型</span><select name="kind"><option value="">全部类型</option>${Object.entries(names).map(([k,n])=>`<option value="${k}" ${params.get('kind')===k?'selected':''}>${n}</option>`).join('')}</select></label></div>
    <div class="stock-range">${field('发生日期从','start',params.get('start')||'','','date')}${field('至','end',params.get('end')||'','','date')}
    <div class="stock-buttons"><button type="button" data-range="1">今天</button><button type="button" data-range="7">近 7 天</button><button type="button" data-range="0">本月</button><a href="#ledger" id="ledger-clear">重置</a></div>
    <button class="primary">查询流水</button></div></form></section>
    <section class="panel" id="ledger-results" aria-live="polite"></section>`,'',true);
  const form=$('#ledger-form'),panel=$('#ledger-results');
  const signed=n=>n>0?'+'+n:String(n);
  function card(row){
    const source=row.original_document_id||row.business_id;
    const editable=!row.sale_id&&hasPermission('inventory.correct')&&(['pickup','outbound','inbound'].includes(row.kind)||row.original_document_id);
    return `<article class="stock-event">
      <div><strong>${esc(names[row.kind]||row.kind)}</strong> · ${esc(row.model||'')} <span class="muted">${esc(row.warehouse||'')}</span>
      <p>${row.customer?esc(row.customer)+' · ':''}${esc(row.actor_name)} · 发生于 ${occurredText(row.occurred)}</p>
      ${row.old_quantity!=null?`<p>${row.old_quantity} → ${row.new_quantity} 台</p>`:''}</div>
      ${[['在库',row.on_hand_delta,row.on_hand_after],['预留',row.reserved_delta,row.reserved_after]].map(([label,delta,after])=>`<div>${label}变化 <b class="${delta>0?'stock-gain':delta<0?'stock-loss':''}">${signed(delta)}</b><p>变动后 ${after??'—'} 台</p></div>`).join('')}
      <details ${documentId?'open':''}><summary>查看原单</summary><p>登记于 ${stamp(row.registered_at)} · ${esc(row.basis_note||'无备注')}</p>
      ${['inbound','outbound','pickup'].includes(row.kind)?`<p>原登记 ${row.original_quantity??row.quantity} 台 · 当前有效 ${row.quantity} 台</p>`:''}
      <p>原单 ${esc(source)}<br>流水 ${esc(row.id)}${row.reservation_id?'<br>预留 '+esc(row.reservation_id):''}</p>
      ${editable?`<a class="button" href="#correction?document=${source}">更正数量</a>`:''}</details></article>`;
  }
  let serial=0;
  async function search(offset=0){
    const request=++serial,query=new URLSearchParams(),route=new URLSearchParams();
    for(const [key,value] of new FormData(form))if(value){
      query.set(key,value);route.set(key.replace('_id',''),value);
    }
    if(documentId){query.set('document_id',documentId);route.set('document',documentId);}
    if(reservation){query.set('reservation_id',reservation);route.set('reservation',reservation);}
    if(offset)route.set('offset',offset);
    history.replaceState(history.state,'','#ledger'+(route.size?'?'+route:''));
    query.set('offset',offset);query.set('limit',51);
    panel.innerHTML='正在查询…';
    try{
      const rows=await api('/inventory/ledger?'+query);
      if(request!==serial||!panel.isConnected)return;
      panel.innerHTML=`<h2>${params.get('kind')==='adjustment'&&query.get('kind')==='adjustment'?'盘点历史':'变动明细'}</h2>`+
        (rows.length?rows.slice(0,50).map(card).join(''):'<div class="state">没有匹配流水，开始记录前的记录未覆盖。</div>')+
        `<div class="stock-buttons">${offset?'<button data-page="-50">上一页</button>':''}${rows.length>50?'<button data-page="50">下一页</button>':''}</div>`;
      panel.querySelectorAll('[data-page]').forEach(btn=>btn.onclick=()=>search(offset+Number(btn.dataset.page)));
    }catch(error){if(request===serial)panel.textContent=error.message;}
  }
  form.onsubmit=e=>{e.preventDefault();search();};
  form.oninput=()=>{serial++;panel.textContent='条件已修改，请查询流水。';};
  $('#ledger-clear').onclick=e=>{if(!reservation){e.preventDefault();form.querySelectorAll('select,input').forEach(el=>{el.value='';el.dispatchEvent(new Event('change'));});search();}};
  form.querySelectorAll('[data-range]').forEach(btn=>btn.onclick=()=>{
    const today=new Date(Date.now()+8*3600000),days=Number(btn.dataset.range);
    form.elements.end.value=today.toISOString().slice(0,10);
    today.setUTCDate(days?today.getUTCDate()-days+1:1);
    form.elements.start.value=today.toISOString().slice(0,10);
    search();
  });
  await search(Math.max(0,Number(params.get('offset'))||0));
}
if(typeof module!=='undefined')module.exports={movementParameters};
