'use strict';
const correctionNames={inventory_adjustment:'盘点调整',inventory_correction:'原单数量更正'};
const documentNames={inbound:'入库',outbound:'普通出库',pickup:'预留提货'};
function correctionParameters(form,kind,selected,originalAt){
  const values=new FormData(form);
  if(kind==='inventory_correction')return {document_id:selected?.id||null,new_quantity:values.get('new_quantity')===''?null:Number(values.get('new_quantity')),basis_note:values.get('basis_note')};
  const value=inboundParameters(form,originalAt);
  return {warehouse_id:value.warehouse_id,model_id:value.model_id,on_hand:value.quantity,occurred:value.occurred,basis_note:value.basis_note};
}
function correctionReceipt(receipt){return `<div class="state success"><strong>${isMockMode()?'模拟完成：':''}${correctionNames[receipt.kind]}${isMockMode()?'':'已登记'}</strong><p>${isMockMode()?'以下为前端模拟回执，未写入真实台账。':'以下为后端保存的实际回执，数量为提交时状态。'}</p></div><h3>${esc(receipt.balance.warehouse.name)} · ${esc(receipt.balance.model.name)}</h3>${metrics(receipt.balance)}${receipt.reservation?reservationDetails(receipt.reservation):''}<p class="muted">登记：${stamp(receipt.registered_at)}</p><p class="receipt-id">本次单据：${esc(receipt.business_id)}${receipt.original_document_id?'<br>关联原单：'+esc(receipt.original_document_id):''}<br>操作：${esc(receipt.operation_id)}<br>流水：${esc(receipt.ledger_ids.join('、'))}</p><div class="actions"><a class="button primary" href="#inventory">查看库存总览</a></div>`;}
async function correctionPage(params=new URLSearchParams()){
  if(!hasPermission('inventory.correct'))throw new Error('只有获授权负责人可办理库存更正。');
  let current=params.get('draft')?await api('/drafts/'+encodeURIComponent(params.get('draft'))):null;
  const kind=current?.kind||params.get('kind')||'inventory_correction',title=correctionNames[kind];
  if(!title)throw new Error('此草稿不属于库存更正，请从待核对列表打开。');
  const [documents]=await Promise.all([kind==='inventory_correction'?api('/inventory/documents'):[],loadCatalog()]);
  const value=current?.parameters||{};let selected=null;
  if(kind==='inventory_correction'){
    const id=value.document_id||params.get('document');
    selected=documents.find(row=>row.id===id);
    if(id&&!selected)throw new Error('未找到可更正原单，请重新选定。');
    if(!selected){
      shell(title,'先核实具体原单及实物，再预览更正影响',`<section class="panel"><h2>选择具体原单</h2><form id="document-select" class="fields"><label class="field"><span>已登记原单</span><select name="document_id" required><option value="">请选择原单</option>${documents.map(row=>`<option value="${esc(row.id)}">${esc(row.warehouse.name)} · ${esc(row.model.name)} · ${documentNames[row.kind]} · 当前有效${row.effective_quantity}台 · ${esc(row.id)}</option>`).join('')}</select></label><p class="muted">仅更正经核实的录入错误；退货、换货不使用此流程。原单和历次更正始终保留。</p><button class="primary">核对此原单</button></form>${documents.length?'':'<p class="state">当前没有可更正的入库、普通出库或预留提货原单。</p>'}</section>`,'',true);
      $('#document-select').onsubmit=event=>{event.preventDefault();location.hash='correction?document='+encodeURIComponent(event.target.elements.document_id.value);};return;
    }
  }
  const objectFields=selected?`<div class="state">${esc(selected.warehouse.name)} · ${esc(selected.model.name)}<br>${documentNames[selected.kind]} · 原登记${selected.original_quantity}台 · 当前有效${selected.effective_quantity}台</div><p class="receipt-id">原单：${esc(selected.id)}</p><p class="muted">原发生时间：${occurredText(selected.occurred)}</p>${field('核实后的原单有效数量','new_quantity',value.new_quantity??'','min="0" max="2147483647" step="1"','number')}`:`<div class="grid two">${select('库房','warehouse_id',state.warehouses,value.warehouse_id,true)}${select('型号','model_id',state.models,value.model_id,true)}</div>${field('核实的实物在库目标数（含预留）','quantity',value.on_hand??'','min="0" max="2147483647" step="1"','number')}${movementTimeFields('盘点日期',current)}`;
  shell(title,kind==='inventory_adjustment'?'按核实后的实物目标调整，不能低于客户预留':'只修正所选原单有效量，保留关联与更正历史',`<div class="grid opening-grid"><section class="panel"><p class="step">01 / 核对依据</p><h2>${title}资料</h2><form id="correction-form" class="fields">${objectFields}${field('核实原因与依据','basis_note',value.basis_note||'','maxlength="1000"')}<p class="muted">库房、型号或日期录错时，先将错误原单有效量更正为0，再另行核对正确资料并登记；两次分别确认。无法合法冲正时停止并核实关联业务。</p><button class="primary">保存草稿并预览</button></form></section><aside class="panel"><p class="step">02 / 人工确认</p><h2>本次数量影响</h2><div id="correction-preview"><div class="state">保存草稿后${isMockMode()?'由前端模拟':'由后端计算'}影响，预览不会修改台账。</div></div></aside></div>`,'',true);
  const form=$('#correction-form'),panel=$('#correction-preview');let dirty=false;
  const originalAt=kind==='inventory_adjustment'?bindMovementTime(form,value.occurred?.at):null;


  function markDirty(){dirty=true;panel.innerHTML='<div class="state warning">内容已修改，请重新保存草稿并核对影响。</div>';}
  form.addEventListener('input',markDirty);form.addEventListener('change',markDirty);
  async function show(){
    if(!current)return;
    if(current.state==='succeeded'){const result=await api('/operations/'+current.operation_id);if(!form.isConnected)return;panel.innerHTML=correctionReceipt(result.result);form.querySelectorAll('input,select,button').forEach(x=>x.disabled=true);return;}
    if(!current.preview){const labels={on_hand:'盘点目标数',new_quantity:'核实后的有效量',document_id:'具体原单',basis_note:'核实依据'};panel.innerHTML=`<div class="state warning">草稿已保存，尚缺：${esc(current.missing_fields.map(x=>labels[x]||inboundMissing(x)).join('、'))}。尚未修改台账。</div>`;if(kind==='inventory_adjustment')showMovementBoundary(form,current.missing_fields);return;}
    const bound=current,preview=bound.preview;
    panel.innerHTML=`<div class="state">草稿第${bound.version}版 · 尚未提交</div><h3>${esc(preview.warehouse.name)} · ${esc(preview.model.name)}</h3>${preview.original_document?`<p>原单当前有效${preview.original_document.effective_quantity}台 → 核实目标${preview.quantity}台</p>`:`<p>核实实物目标${preview.quantity}台</p>`}${inboundImpact(preview)}${preview.reservation?'<h3>当前预留关联</h3>'+reservationDetails(preview.reservation):''}<p class="muted">${esc(bound.parameters.basis_note)}<br>只有点击确认后才登记本次更正。</p><form id="correction-confirm">${check('我已核实实物、具体原单、预留关联和以上变化。')}<button class="primary">确认${title}</button></form><div class="actions"><button id="correction-verify" type="button">按原操作核验结果</button></div>`;
    $('#correction-verify').onclick=async()=>{try{const result=await api('/operations/'+bound.operation_id);if(!form.isConnected)return;if(result.state==='succeeded'){current.state='succeeded';await show();}else{notify(result.state==='pending'?'原操作尚待确认，没有已提交回执。':'旧操作已失效，请重新保存并核对。');if(result.state==='pending')$('#correction-confirm button').disabled=false;}}catch(error){notify(error.message);}};
    $('#correction-confirm').onsubmit=async event=>{event.preventDefault();if(dirty)return notify('请先重新保存并核对草稿。');const button=event.target.querySelector('button');button.disabled=true;try{const receipt=await FormState.freezeWhile(form,()=>api('/operations/'+bound.operation_id+'/confirm','POST',{draft_id:bound.id,draft_version:bound.version,parameters:bound.parameters}));if(!form.isConnected)return;current.state='succeeded';panel.innerHTML=correctionReceipt(receipt);form.querySelectorAll('input,select,button').forEach(x=>x.disabled=true);}catch(error){notify(error.message);button.disabled=true;}};
  }
  form.onsubmit=async event=>{event.preventDefault();try{const body={parameters:correctionParameters(form,kind,selected,originalAt)};const saved=await FormState.freezeWhile(form,()=>current?api('/drafts/'+current.id,'PATCH',{...body,expected_version:current.version}):api('/drafts','POST',{...body,kind}));if(!form.isConnected)return;current=saved;dirty=false;delete form.dataset.edited;history.replaceState(history.state,'','#correction?draft='+current.id);await show();}catch(error){notify(error.message);}};
  await show();
}
const coverageNames={covered:'所选日期在开始记录后，仍仅代表已登记记录',partial:'部分日期早于开始记录时间或晚于查询截至时刻，不能视为完整历史',before_t0:'所选日期在开始记录前，本账期未覆盖',future:'所选日期尚未发生，不能视为零进货',uninitialized:'未登记初始库存，登记范围未知'};
function purchaseTotals(result,query){
  if(result.total_cents==null)return '';
  const exportQuery=new URLSearchParams(query);
  exportQuery.set('excel','true');
  return `<section class="panel">
    <div class="section-head"><h2>进货货款</h2>
      <div class="customer-tools"><a class="button" href="#billing?view=suppliers">供货商对账</a>
      <a class="button primary" download href="/api/inventory/statistics?${esc(exportQuery.toString())}">导出 Excel</a></div>
    </div>
    <dl class="metrics">
      <div><dt>已登记货款</dt><dd>${feeMoney(result.total_cents)}</dd></div>
      <div><dt>有效入库量</dt><dd>${result.total_quantity}<small>台</small></dd></div>
      <div><dt>未填单价</dt><dd>${result.unpriced}<small>笔</small></dd></div>
    </dl>
    ${result.unpriced?'<p class="state warning">未填单价的入库单只计数量，未计入货款。</p>':''}
  </section>`;
}

async function statisticsPage(inReport=false){
  const costs=!isMockMode()&&hasPermission('inventory.purchase');
  await loadCatalog();shell(inReport?'经营报表':'进货统计','按北京时间发生日期统计有效入库，不重复累计更正记录',`${inReport?stockReportTabs(true):''}<section class="panel"><h2>选择统计范围</h2><form id="statistics-form" class="fields"><div class="grid two">${field('发生日期起','start','','required','date')}${field('发生日期止','end','','required','date')}</div><div class="grid two">${select('库房（可留空）','warehouse_id',state.warehouses)}${select('型号（可留空）','model_id',state.models)}</div><div class="grid two">${costs?field('供货方（选填）','supplier','','maxlength="100" placeholder="输入名称或关键词"'):''}<label class="field"><span>分组方式</span><select name="group_by"><option value="date">按发生日期</option><option value="warehouse">按库房</option><option value="model">按型号</option>${costs?'<option value="supplier">按供货方</option>':''}</select></label></div><p class="muted">包含起止日期。原有库存、盘点、出库和提货不计进货；数量更正反映在原入库单有效量。</p><button class="primary">查询进货</button></form></section><div id="statistics-results" class="grid"><section class="panel"><div class="empty-records">${icon('spot-stock')}<strong>选择日期后查询已登记的有效进货。</strong></div></section></div>`,'',true);
  const form=$('#statistics-form'),panel=$('#statistics-results');
  if(inReport){
    const today=new Date(Date.now()+28800000).toISOString().slice(0,10);
    const saved=new URLSearchParams(location.hash.split('?')[1]);
    form.elements.start.value=saved.get('start')||today.slice(0,8)+'01';
    form.elements.end.value=saved.get('end')||today;
    for(const key of ['warehouse_id','model_id','group_by','supplier'])if(form.elements[key]&&saved.has(key))form.elements[key].value=saved.get(key);
  }
  form.addEventListener('input',()=>{panel.innerHTML='<section class="panel state">条件已修改，请重新查询。</section>';});
  form.onsubmit=async event=>{event.preventDefault();const query=new URLSearchParams();for(const[key,value]of new FormData(form))if(value)query.set(key,value);if(inReport)history.replaceState(history.state,'','#business-report?view=stock&'+query);
    if(costs)query.set('purchases','true');
    try{
      const result=await FormState.freezeWhile(form,()=>api('/inventory/statistics?'+query));
      if(!form.isConnected)return;
      panel.innerHTML=`${purchaseTotals(result,query)}
        <section class="panel">${costs?'':`<h2>已登记有效进货合计</h2><dl class="metrics"><div><dt>有效入库量</dt><dd>${esc(result.total_quantity)}<small>台</small></dd></div></dl>`}<p class="muted">查询截至：${stamp(result.queried_at)} · 北京时间</p><details><summary>库存登记情况与统计范围</summary>${result.coverage.map(row=>`<div class="row"><div><strong>${esc(row.warehouse.name)} · ${esc(row.model.name)}</strong><p>开始记录时间：${stamp(row.t0)}<br>${coverageNames[row.coverage_status]||'覆盖范围待核对'}</p></div></div>`).join('')||'<p class="state warning">尚无匹配库房或型号，无法确认登记覆盖范围。</p>'}</details></section>
        <section class="panel"><h2>分组明细</h2><table class="impact"><thead><tr><th>分组</th><th>有效进货量</th>${costs?'<th>已登记货款</th>':''}</tr></thead><tbody>${result.groups.map(row=>`<tr><td>${esc(row.label)}</td><td>${esc(row.quantity)}台</td>${costs?`<td>${feeMoney(row.amount_cents)}${row.unpriced?`<br><small>${row.unpriced} 笔未填单价</small>`:''}</td>`:''}</tr>`).join('')||'<tr><td colspan="3">本次查询未找到有效入库记录；未覆盖范围不能按零历史理解。</td></tr>'}</tbody></table></section><section class="panel"><details><summary>对应入库原单 · ${result.documents.length}笔</summary>${result.documents.map(row=>`<article class="reservation"><h3>${esc(row.warehouse.name)} · ${esc(row.model.name)}</h3>${costs?`<p><strong>${esc(row.supplier||'未登记供货方')}</strong> · ${row.unit_cents==null?'单价未登记':`单价 ${feeMoney(row.unit_cents)} · 货款 ${feeMoney(row.amount_cents)}`}</p>`:''}<p>原登记${row.original_quantity}台 · 当前有效${row.effective_quantity}台</p><p class="muted">发生：${occurredText(row.occurred)}</p><p class="receipt-id">原单：${esc(row.id)}</p>${row.corrections.map(change=>`<p class="muted">${stamp(change.registered_at)} · ${change.old_quantity} → ${change.new_quantity}台 · ${esc(change.basis_note)}</p>`).join('')}${hasPermission('inventory.correct')?`<a class="button" href="#correction?document=${row.id}">核实并更正此单</a>`:''}</article>`).join('')}</details></section>`;}catch(error){notify(error.message);}};
  if(inReport)form.requestSubmit();
}
function stockIssue(row){
  const query=new URLSearchParams({warehouse:row.warehouse.id,model:row.model.id});
  const stock=[row.on_hand,row.ledger_on_hand,row.documents_on_hand];
  const held=[row.reserved,row.ledger_reserved,row.documents_reserved,row.reservation_remaining];
  const compare=(label,values)=>new Set(values).size===1?'':`<p><b>${label}不一致</b>　${values.map((n,i)=>['账面','流水','原单','客户留货剩余'][i]+' '+esc(n)+' 台').join(' · ')}</p>`;
  return `<article class="stock-check">
    <strong>${esc(row.warehouse.name)} · ${esc(row.model.name)}</strong>
    ${compare('在库数量',stock)}${compare('留货数量',held)}
    <div class="stock-buttons"><a href="#ledger?${query}">查看流水与原单 →</a><a href="#reservations?${query}">查看留货 →</a></div>
  </article>`;
}

function bindStockHealth(panel,expand){
  panel.innerHTML=`<div class="health-head">
    <div role="status">正在检查库存数据…</div>
    <div class="health-actions"><button type="button" aria-controls="stock-issues" aria-expanded="false" hidden>查看异常明细</button>
    <button type="button" data-refresh>重新检查</button></div>
  </div><div id="stock-issues" hidden></div>`;
  const status=panel.querySelector('[role=status]'),toggle=panel.querySelector('[aria-controls]');
  const refresh=panel.querySelector('[data-refresh]'),issues=panel.querySelector('#stock-issues');
  function show(open){
    issues.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    toggle.textContent=open?'收起明细':'查看异常明细';
  }
  toggle.onclick=()=>show(issues.hidden);
  let timer;
  async function checkStock(){
    if(!panel.isConnected||refresh.disabled)return;
    clearTimeout(timer);
    refresh.disabled=true;
    refresh.textContent='检查中…';
    try{
      const {items,queried_at}=await api('/inventory/reconciliation');
      if(!panel.isConnected)return;
      const bad=items.filter(x=>x.consistent===false);
      const checked=items.filter(x=>x.consistent!=null).length;
      const title=bad.length?`发现 ${bad.length} 项库存异常`:checked?'库存账面一致':'暂无已登记库存';
      panel.dataset.state=bad.length?'bad':checked?'ok':'empty';
      status.innerHTML=`${icon(bad.length?'warning':checked?'check':'box')}<div><strong>${title}</strong>
        <small>全部库房 · 已检查 ${checked} 项${items.length>checked?' · 未登记 '+(items.length-checked)+' 项未检查':''} · ${stamp(queried_at)}</small></div>`;
      toggle.hidden=!bad.length;
      issues.innerHTML=bad.map(stockIssue).join('');
      show(!!bad.length&&(expand||!issues.hidden));
      expand=false;
    }catch{
      panel.dataset.state='bad';
      status.innerHTML=`${icon('warning')}<strong>库存检查失败，请重新检查</strong>`;
      toggle.hidden=true;
      issues.replaceChildren();
      show(false);
    }finally{
      refresh.disabled=false;
      refresh.textContent='重新检查';
      if(panel.isConnected&&!isMockMode())timer=setTimeout(checkStock,300000);
    }
  }
  refresh.onclick=checkStock;
  return checkStock();
}
if(typeof module!=='undefined')module.exports={correctionParameters};
