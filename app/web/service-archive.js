'use strict';

const serviceContactTitle=contact=>contact.name||'客户称呼未知';
const serviceContactLine=contact=>[contact.phone||'手机号未知',contact.address||'地址未知'].join(' · ');
const serviceHistoryLink=id=>'#service-detail?contact='+encodeURIComponent(id);
const partialDateLabel={year:'（仅知年份）',month:'（仅知月份）'};
const serviceRecordLabels={
  problem:'问题描述',customer_name:'客户称呼',phone:'手机号',address:'服务地址',
  repair_date:'维修日期',model:'设备型号',error_code:'故障码',
  treatment:'处理方法',parts:'更换配件',result:'实际结果',
};

function serviceRecordFacts(fields,names=Object.keys(serviceRecordLabels),resultLabel=serviceRecordLabels.result){
  return `<dl class="service-facts">${names.map(name=>`<div><dt>${name==='result'?resultLabel:serviceRecordLabels[name]}</dt>
    <dd>${esc(fields[name]||'未知')}${fields.uncertain_fields?.includes(name)?'（待核对）':''}</dd></div>`).join('')}</dl>`;
}

function archiveTable(label,columns,rows){
  return `<div class="archive-table-wrap"><table class="archive-table" role="table" aria-label="${label}"><thead role="rowgroup"><tr role="row">
    ${columns.map(column=>`<th scope="col" role="columnheader">${column}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">${rows}</tbody></table></div>`;
}

const archiveCellLabel=label=>`<small class="archive-cell-label" aria-hidden="true">${label}</small>`;

const customerCategories={all:'全部客户',stock:'要货客户',installation:'安装客户',repair:'维修客户',other:'其他客户',archived:'已归档客户'};

function customerViews(view){
  return `<nav class="customer-views" aria-label="客户业务">${Object.entries(customerCategories).map(([key,label])=>
    `<a href="#service-search${key==='all'?'':'?view='+key}" ${view===key?'aria-current="page"':''}>${label}</a>`).join('')}</nav>`;
}

function customerAvatar(name){
  const initial=Array.from(name||'')[0];
  return `<span class="directory-avatar" aria-hidden="true" data-tint="${initial?initial.codePointAt(0)%3:0}">${initial?esc(initial.toUpperCase()):icon('people')}</span>`;
}

function orderLinks(key,id){
  const target=key+'='+encodeURIComponent(id);
  return `<a href="#tickets?new=1&kind=installation&${target}">开安装单</a>
    <a href="#tickets?new=1&kind=repair&${target}">开维修单</a>`;
}

function reservationLinks(id,pending=null,parts=false){
  const customer=encodeURIComponent(id);
  const create=`<a href="#movement?kind=reservation_create&customer=${customer}">新增留货</a>`;
  if(pending==null&&!parts)return create;
  return create+`<a href="#reservations?customer=${customer}"${pending>0||parts?' class="pickup-due"':''}>${parts?(pending?'待提货 · 含配件':'配件待提'):pending>0?`待提货 ${esc(pending)} 台`:'留货记录'}</a>`;
}

const customerLink=id=>'#service-search?customer='+encodeURIComponent(id);

const customerKey=value=>(value||'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
function customerPhone(value){
  const digits=customerKey(value).replace(/[()-]/g,'').replace(/^\+/,'');
  return /^\d{7,15}$/.test(digits)?digits:'';
}

function customerCandidates(profile,rows){
  const name=customerKey(profile.display_name||profile.customer_name),phone=customerPhone(profile.phone);
  const address=customerKey(profile.address);
  const score=x=>(phone&&phone===customerPhone(x.phone)?4:0)+
    (address&&address===customerKey(x.address)?2:0)+(name&&name===customerKey(x.display_name||x.name)?1:0);
  return rows.map(row=>{
    const scores=[score(row),...(row.contacts||[]).map(score)];
    return {row,score:Math.max(...scores),sameName:scores.some(s=>s&1),samePersonHint:scores.some(s=>s===5||s===7)};
  })
    .sort((a,b)=>b.score-a.score);
}

function customerLabel(x){
  return [x.display_name||x.name,x.phone,x.address,x.note,x.id&&'编号 '+x.id.slice(0,8)].filter(Boolean).join(' · ');
}

function customerWarning(matches){
  if(matches.some(x=>x.samePersonHint))return '已有同名同电话的记录，请先核对，避免重复建档。';
  if(matches.some(x=>x.sameName))return '有同名记录，请核对电话、地址和备注。';
  return matches.length?'有相似客户，请先核对，避免重复建档。':'';
}

function customerEditor(mode,customer={},contact=null){
  const adding=mode==='address',deleting=mode==='delete'||mode==='remove';
  const lifecycle=mode==='archive'||mode==='restore';
  const title={archive:'归档客户',restore:'恢复客户',create:'新增客户',register:'核对建档资料',edit:'编辑客户资料',address:'新增服务地址',delete:'删除客户',remove:'移除服务地址'}[mode];
  const subject=contact||customer;
  const dialog=document.createElement('dialog');
  dialog.className='customer-editor';
  dialog.setAttribute('aria-labelledby','customer-editor-title');
  const summary=[subject.name||subject.display_name,subject.phone,subject.address].filter(Boolean).join(' · ');
  dialog.innerHTML=`<form class="fields" id="customer-editor">
    <h2 id="customer-editor-title">${title}</h2>
    ${mode==='register'?'<small>已带入原资料，只需修改有误或缺失的内容。建档后关联原服务地址和历史工单，不改写原档案。</small>':''}
    ${lifecycle?`<p><strong>${esc(summary)}</strong></p>
      <p>${mode==='archive'?'归档后，日常列表和新开单时将隐藏此客户。账单、工单和要货记录全部保留，可在“已归档客户”中恢复。':'恢复后可继续为此客户开单、留货和记账，原有记录保持不变。'}</p>`:deleting?`<p>${esc(summary)}</p><p>确认后无法撤销，系统会保留操作审计记录。</p>`:`
      ${adding?`<p>所属客户 · ${esc(customer.display_name)}。保存后可直接为此地址开单。</p>`:''}
      ${field(adding?'联系人（必填）':'客户称呼（必填）',adding?'name':'display_name',customer.display_name||'','required maxlength="100"')}
      ${field(adding?'联系电话（选填）':'联系方式（选填）','phone',customer.phone||'','maxlength="64"','tel')}
      ${field(adding?'服务地址（必填）':'登记地址（选填）','address',adding?'':customer.address||'',(adding?'required ':'')+'maxlength="500"')}
      ${adding?'':field('客户备注（选填）','note',customer.note||'','maxlength="200" placeholder="如 城东经销商"')+'<div class="customer-hint" aria-live="polite" hidden></div>'}
      ${mode==='create'?'<section class="history-matches" aria-live="polite" hidden></section>':''}
      ${mode==='edit'?'<small>清空后保存可移除联系方式或登记地址。已关联的服务地址和原工单保持不变。</small>':''}`}
    <p role="alert"></p>
    <div class="customer-tools"><button type="button" data-close>取消</button>
      <button class="${deleting?'customer-danger':'primary'}">${deleting||lifecycle?'确认'+title:adding?'保存服务地址':mode==='edit'?'保存修改':mode==='register'?'确认建档并关联':'确认新增'}</button></div>
  </form>`;
  $('#main').append(dialog);
  const form=dialog.querySelector('form'),warning=form.querySelector('[role=alert]');
  form.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
  const hint=form.querySelector('.customer-hint');
  const historyMatches=form.querySelector('.history-matches');
  let duplicates=[],candidates=[];
  const selectedHistory=()=>historyMatches?Array.from(historyMatches.querySelectorAll('input:checked'),box=>candidates[Number(box.value)]):[];
  if(hint){
    const submit=form.querySelector('.primary');
    submit.disabled=true;
    api(historyMatches?'/catalog/customer-directory':'/catalog/customers').then(rows=>{
      const others=rows.filter(x=>x.id&&x.id!==customer.id);
      const unlinked=rows.filter(x=>!x.id&&x.contact_id);
      let previousPhone='';
      function matchHistory(){
        const phone=customerPhone(form.elements.phone.value);
        if(phone!==previousPhone){
          previousPhone=phone;
          candidates=phone?unlinked.filter(x=>customerPhone(x.phone)===phone)
            .map(x=>({id:x.contact_id,name:x.display_name,phone:x.phone,address:x.address})):[];
          historyMatches.hidden=!candidates.length;
          historyMatches.innerHTML=candidates.length?`<strong>同电话的历史服务档案 · ${candidates.length} 份</strong>
            <p>勾选属于本人的地址，历史工单将一起关联。都不选可仅新增客户。</p>
            ${candidates.map((x,i)=>`<label class="check"><input type="checkbox" value="${i}"><span>${esc(x.name||'称呼未知')} · ${esc(x.phone)}
              <small>${esc(x.address||'地址未知')} · 编号 ${esc(x.id.slice(0,8))}</small></span></label>`).join('')}`:'';
        }
        const count=selectedHistory().length;
        submit.textContent=count?'新增并关联 '+count+' 份档案':candidates.length?'仅新增客户':'确认新增';
      }
      form.oninput=()=>{
        if(historyMatches)matchHistory();
        duplicates=customerCandidates(Object.fromEntries(new FormData(form)),others).filter(x=>x.score);
        hint.hidden=!duplicates.length;
        hint.textContent=customerWarning(duplicates);
        for(const {row} of duplicates){
          const line=document.createElement('div');
          line.textContent=customerLabel(row);
          hint.append(line);
        }
      };
      form.oninput();
      submit.disabled=false;
    }).catch(()=>{warning.textContent='无法核对已有客户，请关闭后重试。';});
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    if(hint){
      if(!form.oninput)return;
      form.oninput();
      if(duplicates.some(x=>x.samePersonHint)&&!confirm(customerWarning(duplicates)+'确认是不同客户，继续保存？'))return;
    }
    const values=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()||null]));
    if(!deleting&&!lifecycle&&!values.name&&!values.display_name){warning.textContent='请填写称呼。';return;}
    if(adding&&!values.address){warning.textContent='请填写服务地址。';return;}
    if(adding&&values.phone&&!/^\d{7,15}$/.test(values.phone.normalize('NFKC').replace(/[\s()-]/g,'').replace(/^\+/,''))){
      warning.textContent='联系电话请填写 7 至 15 位数字，未知可留空。';return;
    }
    const selected=selectedHistory();
    const path=selected.length?'/tickets/customers/from-history':mode==='register'?'/tickets/contacts/'+customer.contactId+'/customer/new':
      adding||contact?'/tickets/customers/'+customer.id+'/addresses'+(contact?'/'+contact.id:''):
      '/catalog/customers'+(customer.id?'/'+customer.id:'')+(lifecycle?'/'+mode:'');
    try{
      const result=await FormState.freezeWhile(form,()=>api(path,deleting?'DELETE':mode==='edit'?'PATCH':'POST',
        selected.length?{customer:{...values,confirmed:true},contacts:selected}:{...values,confirmed:true,revision:customer.revision}));
      if(!dialog.isConnected)return;
      dialog.close();
      if(mode==='register'&&$('#customer-unlinked'))location.replace(customerLink(result.id));
      else if(mode==='create'||mode==='register')location.hash=customerLink(result.id);
      else if(mode==='delete'){
        if(history.state?.storeView?.from?.hash?.startsWith('#service-search'))history.back();
        else{history.replaceState(null,'','#service-search');await render();}
      }else await render();
    }catch(error){
      warning.textContent=!lifecycle&&error.status===409?'资料已变化或正在使用，请关闭并刷新核对。':error.message;
    }
  };
}

function customerLifecycle(customer){
  const panel=$('#customer-lifecycle');
  if(!panel)return;
  panel.innerHTML=`<div><b>客户资料管理</b>
      <small class="directory-note">${customer.archive_blockers.length?'暂不能归档 · '+esc(customer.archive_blockers.join('、')):customer.delete_blocker?'已有业务记录，归档后保留历史，可随时恢复。':'归档可恢复，删除后无法找回。'}</small></div>
      <div class="customer-tools"><button id="archive-profile" ${customer.archive_blockers.length?'disabled':''}>归档客户</button>
      ${customer.delete_blocker?'':'<button id="delete-profile" class="customer-danger">删除客户</button>'}</div>`;
  $('#archive-profile').onclick=()=>customerEditor('archive',customer);
  if($('#delete-profile'))$('#delete-profile').onclick=()=>customerEditor('delete',customer);
}

async function customerOverview(id,contactId,link){
  const route=location.hash;
  let customer,rows=[],orders=[];
  if(id){
    [customer,rows,orders]=await Promise.all([
      api('/tickets/customers/'+encodeURIComponent(id)),
      api('/inventory/reservations?active_only=false&customer_id='+encodeURIComponent(id)),
      saleOrders(id),
    ]);
  }else{
    const data=await api('/tickets/contacts/'+encodeURIComponent(contactId)+'/overview');
    if(route!==location.hash)return;
    if(data.customer_id)return location.replace(customerLink(data.customer_id));
    customer={display_name:serviceContactTitle(data.contact),phone:data.contact.phone,contacts:[data.contact]};
  }
  if(route!==location.hash)return;
  const total=key=>rows.reduce((sum,row)=>sum+row[key],0);
  const contacts=customer.contacts;
  const holds=orders.filter(o=>o.mode==='reserve');
  const pendingStock=total('remaining_quantity');
  rows=rows.filter(r=>!r.sale_id);
  const reservations=rows.sort((a,b)=>b.remaining_quantity-a.remaining_quantity).map(row=>
    `<article class="service-row"><strong>${esc(row.model.name)} · ${esc(row.warehouse.name)}</strong>
      <small>留货 ${row.registered_quantity} 台 · 已提 ${row.picked_quantity} 台 · 取消 ${row.cancelled_quantity} 台 · 待提 ${row.remaining_quantity} 台</small>
      <a href="#ledger?warehouse=${row.warehouse.id}&model=${row.model.id}&reservation=${row.id}">查看该单流水</a></article>`).join('');
  const addresses=contacts.map(c=>`<article class="service-row">
    <div class="customer-head"><h3>${esc(c.address||'地址待补充')}</h3>
      ${c.removable&&!customer.archived?`<button type="button" data-remove-address="${esc(c.id)}">移除地址</button>`:''}</div>
    <small>${esc(serviceContactTitle(c))} · ${esc(c.phone||'电话未知')}</small>
    <div class="query-links">${c.removable?'':`<a href="${serviceHistoryLink(c.id)}">完整档案</a>`}${customer.archived?'':orderLinks('contact',c.id)}</div>
    ${c.tickets.map(t=>`<a class="customer-visit" href="${ticketLink(t.id)}">
      <strong>${t.kind==='installation'?'安装':'维修'} · ${esc(ticketDevice(t))}</strong>
      <small>${esc(t.created)} · ${esc(ticketLabels[t.state])}</small>
      <span>${esc(t.fields.problem?.slice(0,80))}</span></a>`).join('')||(c.removable?'':'<p class="muted">暂无有效工单，可查看完整档案。</p>')}
    </article>`).join('');
  shell('客户详情','客户资料、账单、要货记录与上门服务',`
    <section class="panel customer-profile"><div class="customer-head"><div class="profile-person">
      ${customerAvatar(customer.display_name)}<div><h2>${esc(customer.display_name)}</h2>${customer.note?`<span class="directory-note">备注 · ${esc(customer.note)}</span>`:''}
      <span class="directory-note">${icon('phone')}${esc(customer.phone||'电话未知')}</span>
      <span class="directory-note">${icon('pin')}${id?esc(customer.address||'登记地址未知'):'服务档案待关联'}</span></div></div>
      ${customer.archived?`<div class="customer-tools"><span class="badge">已归档</span><button class="primary" id="restore-profile">恢复客户</button></div></div>
      <p class="muted">历史记录可查阅，恢复后可继续办理业务。</p>`:id?`
      <div class="customer-tools"><button id="edit-profile">编辑资料</button><button class="primary" id="add-address">＋ 新增服务地址</button></div></div>
      <div class="query-links">
        <div role="group" aria-label="要货">${icon('cart')}${reservationLinks(customer.id,rows.length||holds.length?pendingStock:null,holds.some(o=>o.lines.some(l=>!l.model_id&&l.left)))}
          ${hasPermission('inventory.outbound')? `<a href="#movement?kind=inventory_outbound&customer=${encodeURIComponent(customer.id)}">普通出库</a>`:''}</div>
        <div role="group" aria-label="服务">${icon('clipboard')}${contacts.length?`<a href="#tickets?new=1&customer=${encodeURIComponent(customer.id)}">为其他地址开单</a>`:orderLinks('customer',customer.id)}</div>
      </div>`:`
        <strong id="customer-unlinked">${esc(contacts[0].address||'地址未知')}</strong></div>
        <p>可直接查看工单或为此地址开单。办理留货、记账前，请先为本人建档或关联已有客户。</p>
        <details id="stock-link" ${link?'open':''}><summary>将此服务地址归到客户名下</summary></details>`}
    </section>
    <section class="panel" id="customer-bill">${id?'正在读取客户账单…':'<h2>客户账单</h2><p class="muted">待关联客户，暂无法查看账单。</p>'}</section>
    <div class="grid opening-grid">
      <section class="panel customer-locations"><h2>服务地址与工单 · ${contacts.length} 个地址</h2>
        ${addresses||(customer.archived?'<p class="state">暂无服务地址。</p>':'<p class="state">还没有服务地址。可先新增地址，也可在建单时关联。</p>')}
      </section>
      <section class="panel"><h2>要货记录</h2>
        ${id?`<div id="sale-history"></div><div id="customer-shipments"></div>${rows.length?'<h3>单品留货</h3>':''}
        ${rows.length?`<p>待提 ${total('remaining_quantity')} 台 · 已提 ${total('picked_quantity')} 台</p>${reservations}`:orders.length?'':'<p class="state">暂无预留记录。</p>'}`:'<p class="muted">待关联客户，暂无法查看预留、提货和出库记录。</p>'}
      </section>
    </div>
    ${id&&!customer.archived?'<section class="panel customer-head" id="customer-lifecycle"></section>':''}`);
  if(!id)return showStockLink($('#stock-link'),contactId,contacts[0],true);
  if(orders.length)saleCards($('#sale-history'),orders);
  const entry=new URLSearchParams(location.hash.split('?')[1]).get('entry');
  const panel=$('#customer-bill');
  customerBill(panel,customer.id,null,!!entry).then(()=>{
    if(!entry||!panel.isConnected)return;
    const row=[...panel.querySelectorAll('[data-row]')].find(el=>el.dataset.row===entry);
    if(row){row.classList.add('activity-match');row.scrollIntoView({block:'center'});}
  });
  if(customer.archived){
    $('#restore-profile').onclick=()=>customerEditor('restore',customer);
    return;
  }
  $('#edit-profile').onclick=()=>customerEditor('edit',customer);
  customerLifecycle(customer);
  $('#add-address').onclick=()=>customerEditor('address',customer);
  document.querySelectorAll('[data-remove-address]').forEach(button=>{
    button.onclick=()=>customerEditor('remove',customer,contacts.find(c=>c.id===button.dataset.removeAddress));
  });
}

async function customerDirectory(view,reuseQuery){
  const archived=view==='archived';
  const saved=archived!==(state.stockDirectoryQuery?.view==='archived')?null:reuseQuery?{q:state.serviceArchiveQuery?.query.q}:state.stockDirectoryQuery;
  const inventory=view==='all'||view==='stock';
  shell('客户管理','按业务记录自动分类，同一客户可同时出现在多个分类',`<section class="panel customer-directory">
    ${customerViews(view)}
    <form class="fields archive-query" id="stock-search">
      <label class="directory-search">${icon('search')}<input name="q" type="search" aria-label="客户称呼、电话、地址或备注" placeholder="搜索客户称呼、电话、地址或备注" value="${esc(saved?.q||'')}"></label>
      <div class="actions"><button class="primary">查询客户</button><button type="reset">重置</button></div>
      ${inventory?`<label class="check"><input type="checkbox" name="pending" ${saved?.pending?'checked':''}>仅看待提货客户</label>`:''}
    </form>
    <div class="customer-head directory-summary"><h2 id="customer-count">${customerCategories[view]}</h2>
    ${view==='stock'?'<a href="#reservations">全部预留</a>':''}</div>
    <div id="stock-contacts" role="status">正在查询…</div></section>`,archived?'':`<button class="primary" id="create-customer">${icon('plus')}新增客户</button>`);
  if(!archived)$('#create-customer').onclick=()=>customerEditor('create');
  const form=$('#stock-search'),panel=$('#stock-contacts');
  let customers;
  try{customers=await api('/catalog/customer-directory'+(archived?'?archived=true':''));}
  catch(error){panel.textContent=error.message;return;}
  if(!panel.isConnected)return;
  const nameCounts=new Map(),phoneCounts=new Map();
  for(const x of customers){
    const name=customerKey(x.display_name),phone=customerPhone(x.phone);
    if(name)nameCounts.set(name,(nameCounts.get(name)||0)+1);
    if(name&&phone)phoneCounts.set(name+'|'+phone,(phoneCounts.get(name+'|'+phone)||0)+1);
  }
  function draw(offset=0){
    const q=form.elements.q.value.trim().toLowerCase();
    const pending=!!form.elements.pending?.checked;
    state.stockDirectoryQuery={q:form.elements.q.value,pending,offset,view};
    const rows=customers.filter(x=>(archived||view==='all'||(view==='stock'?x.pending!=null:x.ticket_kinds.includes(view)))&&
      (!pending||x.pending>0||x.pending_parts)&&[x.display_name,x.phone,x.address,x.note,...x.contacts.flatMap(c=>[c.name,c.phone,c.address])]
        .some(v=>!q||v?.toLowerCase().includes(q)));
    if(offset&&offset>=rows.length)return draw();
    const title=customerCategories[view];
    $('#customer-count').innerHTML=`${title} <span>${rows.length}</span>`;
    panel.innerHTML=rows.length?archiveTable(title,['客户 / 电话','登记地址','业务记录','服务地址','操作'],
      rows.slice(offset,offset+50).map(x=>{
        const target=x.id?customerLink(x.id):'#service-search?contact='+encodeURIComponent(x.contact_id);
        const labels=[x.pending!=null?'要货':'',...x.ticket_kinds.map(k=>archiveKinds[k])].filter(Boolean);
        const name=x.display_name||'称呼未知',key=customerKey(x.display_name);
        const duplicate=phoneCounts.get(key+'|'+customerPhone(x.phone))>1?'同名同电话':nameCounts.get(key)>1?'同名':'';
        return `<tr role="row">
          <th scope="row" role="rowheader" class="archive-wide"><a class="directory-person" href="${target}" title="查看客户详情">
            ${customerAvatar(x.display_name)}
            <span><strong>${esc(name)} ${icon('chevron')}</strong><small class="directory-note">${esc(x.phone||'电话未知')}</small>
              ${duplicate?`<small class="customer-duplicate">${duplicate} · ${esc((x.id||x.contact_id).slice(0,8))}</small>`:''}
              ${x.note?`<small class="directory-note">${esc(x.note)}</small>`:''}</span></a></th>
          <td role="cell" class="archive-wide">${archiveCellLabel('登记地址')}${x.id?esc(x.address||'地址未知'):'待关联客户'}</td>
          <td role="cell" class="archive-wide">${archiveCellLabel('业务记录')}<div class="directory-tags">
            ${labels.map(label=>`<span data-kind="${label}">${label}</span>`).join('')||(x.id?'仅登记':'历史档案')}
          </div></td>
          <td role="cell" class="archive-wide">${archiveCellLabel('服务地址')}<div class="directory-addresses">${x.id?x.contacts.map(c=>
            `<a href="${serviceHistoryLink(c.id)}">${esc(c.address||'地址未知')}</a>`).join('')||'—':`<a href="${serviceHistoryLink(x.contact_id)}">${esc(x.address||'地址未知')}</a>`}</div></td>
          <td role="cell" class="archive-row-action"><div class="customer-actions">${archived?`<a href="${target}">查看与恢复</a>`:`${x.id?reservationLinks(x.id,x.has_reservations?x.pending:null,x.pending_parts):`<a href="${target}&link=1">关联客户</a>`}
            ${orderLinks(x.id?'customer':'contact',x.id||x.contact_id)}`}</div></td></tr>`;
      }).join('')):archived?'<p class="state">未找到已归档客户。</p>':'<p class="state">暂无匹配客户，请重置筛选或查看全部客户。</p>';
    if(offset||rows.length>offset+50){
      panel.insertAdjacentHTML('beforeend',`<div class="archive-pagination"><button ${offset?'':'disabled'}>上一页</button><button ${rows.length>offset+50?'':'disabled'}>下一页</button></div>`);
      panel.querySelectorAll('button').forEach((b,i)=>{b.onclick=()=>draw(offset+(i?50:-50));});
    }
  }
  form.onsubmit=event=>{event.preventDefault();draw();};
  if(inventory)form.elements.pending.onchange=()=>draw();
  form.onreset=event=>{event.preventDefault();form.elements.q.value='';if(inventory)form.elements.pending.checked=false;draw();};
  draw(saved?.view===view?saved.offset:0);
}

async function archiveSearchPage(){
  if(!hasPermission('service.read'))throw new Error('当前账号无权查询售后档案。');
  const manager=hasPermission('work_fee.manage');
  const stock=hasPermission('reservation.confirm');
  const view=new URLSearchParams(location.hash.split('?')[1]);
  if(stock&&manager&&(view.get('customer')||view.get('contact')))return customerOverview(view.get('customer'),view.get('contact'),view.get('link')==='1');
  if(stock&&manager){
    const key=view.get('view');
    return customerDirectory(Object.hasOwn(customerCategories,key)?key:'all',view.has('reuse'));
  }
  location.hash='tickets?view=addresses';
}

async function ticketAddressResults(panel,filters,offset,voided,onFilter){
  const manager=hasPermission('work_fee.manage'),stock=hasPermission('reservation.confirm');
  panel.innerHTML=`<section class="ticket-history">
    <form id="service-history-search" class="fields archive-query">
      ${field('查找工单','q',filters.q||'','maxlength="500" placeholder="姓名、电话或后四位、地址、型号、故障码、问题"')}
      <label class="field">工单类型<select name="kind" data-native-select><option value="">全部类型</option>
        <option value="installation" ${filters.kind==='installation'?'selected':''}>安装</option>
        <option value="repair" ${filters.kind==='repair'?'selected':''}>维修</option>
        <option value="other" ${filters.kind==='other'?'selected':''}>其他</option></select></label>

      <details class="directory-filters" ${filters.model||filters.error_code||filters.repair_date||filters.worker_name||filters.mine?'open':''}>
        <summary>精确筛选</summary>
        <div class="grid two">
          ${field('设备型号','model',filters.model||'','maxlength="100" placeholder="可输入部分型号"')}
          ${field('故障码','error_code',filters.error_code||'','maxlength="100" placeholder="完整故障码，如 E3"')}
          ${field('维修日期（仅精确到日）','repair_date',filters.repair_date||'','','date')}
          ${manager?field('已关联师傅账号','worker_name',filters.worker_name||'','maxlength="100" placeholder="填写完整账号"'):
            hasPermission('work_fee.report')?`<label class="check"><input type="checkbox" name="mine" ${filters.mine?'checked':''}>仅看关联我的工作</label>`:''}
        </div>
      </details>
      <div class="actions"><button class="primary" type="submit">查询</button><button type="button" id="directory-clear">重置</button></div>
    </form>

  </section><section aria-labelledby="service-history-results-title">
    <div class="archive-results-heading"><h2 id="service-history-results-title" tabindex="-1">查询结果</h2>
      <p id="service-history-status" class="muted" role="status"></p></div>
    <div id="service-history-results"></div>
    <div id="stock-lookup"></div>
  </section>`;

  const form=$('#service-history-search'), results=$('#service-history-results');
  const status=$('#service-history-status');
  async function search(query,offset=0,pageChange=false){
    onFilter(query,offset);
    status.textContent='正在查询…';
    results.replaceChildren();
    try{
      const rows=await FormState.freezeWhile(form,()=>api('/service-records/directory','POST',{...query,offset,voided}));
      if(!form.isConnected)return;
      state.serviceArchiveQuery={query,offset};
      $('#stock-lookup').innerHTML=stock&&query.q?'<a href="#service-search?reuse=1">用同一关键词查全部客户 →</a>':'';
      $('#service-history-results-title').textContent=voided?'已作废 · 按客户与地址汇总':'按客户与地址汇总';
      status.textContent=rows.items.length?`本页 ${rows.items.length} 个服务地址`:'';
      if(rows.items.length){
        results.innerHTML=archiveTable('客户与服务地址',['客户 / 电话','服务地址','最近匹配记录','归档时间','操作'],rows.items.map(row=>`<tr role="row">
          <th scope="row" role="rowheader" class="archive-wide">${esc(serviceContactTitle(row))}<small class="directory-note">${esc(row.phone||'手机号未知')}</small><small class="directory-note">${row.ticket_kinds?.map(k=>archiveKinds[k]).join(' · ')||'无有效工单'}</small></th>
          <td role="cell" class="archive-wide" id="archive-address-${esc(row.id)}">${archiveCellLabel('服务地址')}${esc(row.address||'地址未知')}</td>
          <td role="cell" class="archive-wide">${row.voided?'<span class="badge warning">已作废</span>':''}
            ${esc(row.summary.problem?.slice(0,70))}${row.summary.problem?.length>70?'…':''}
            <small class="directory-note">${esc([row.summary.model,row.summary.error_code,row.summary.uncertain_fields?.length?'有待核对字段':''].filter(Boolean).join(' · '))}</small></td>
          <td role="cell">${archiveCellLabel('归档时间')}${stamp(row.archived_at)}</td>
          <td role="cell" class="archive-row-action"><a class="button" href="${serviceHistoryLink(row.id)}"
            aria-describedby="archive-address-${esc(row.id)}">查看历史</a>${manager?`<div class="customer-actions">${orderLinks('contact',row.id)}</div>`:''}</td>
        </tr>`).join(''));
      }else results.innerHTML='<p class="state" role="status">暂无符合条件的档案。可重置筛选。</p>';
      if(offset||rows.next_offset!=null)results.insertAdjacentHTML('beforeend',`<div class="archive-pagination">
        ${offset?'<button type="button" data-history-previous>上一页</button>':''}
        ${rows.next_offset!=null?'<button type="button" data-history-next>下一页</button>':''}</div>`);
      const previous=results.querySelector('[data-history-previous]'), next=results.querySelector('[data-history-next]');
      if(previous)previous.onclick=()=>search(query,Math.max(0,offset-50),true);
      if(next)next.onclick=()=>search(query,rows.next_offset,true);
      if(pageChange)$('#service-history-results-title').focus();
    }catch(error){
      if(form.isConnected)status.textContent=error.message;
    }
  }
  form.onsubmit=event=>{
    event.preventDefault();
    const query=Object.fromEntries([...new FormData(form)].filter(([,v])=>v.trim()));
    if(query.mine)query.mine=true;
    search(query);
  };
  form.elements.kind.onchange=()=>form.requestSubmit();
  $('#directory-clear').onclick=()=>{
    for(const input of form.querySelectorAll('input')){
      if(input.type==='checkbox')input.checked=false;
      else input.value='';
    }
    form.elements.kind.value='';
    form.querySelector('details').open=false;
    search({});
  };
  await search(filters,offset);
}

function setArchiveRecordExpanded(button,expanded){
  button.setAttribute('aria-expanded',String(expanded));
  button.textContent=expanded?'收起详情':'查看详情';
  document.getElementById(button.getAttribute('aria-controls')).hidden=!expanded;
}

async function showStockLink(panel,id,contact,overview=false){
  const path='/tickets/contacts/'+encodeURIComponent(id)+'/customer';
  const label=customerLabel;
  const show=(message,customerId)=>{
    const result=document.createElement('section');
    result.className='panel';
    result.id=panel.id;
    result.textContent=message;
    if(customerId)result.insertAdjacentHTML('beforeend',`<div class="query-links"><a href="${customerLink(customerId)}">查看客户详情</a>${reservationLinks(customerId)}</div>`);
    panel.replaceWith(result);
  };
  try{
    const [{customer_id},customers]=await Promise.all([overview?{}:api(path),api('/catalog/customers')]);
    if(!panel.isConnected)return;
    if(customer_id){
      const linked=customers.find(x=>x.id===customer_id);
      show('已关联客户 · '+(linked?label(linked):'请刷新核对'),linked?.id);
      return;
    }
    const profile={display_name:contact.name,phone:contact.phone,address:contact.address};
    const ready=!!contact.name?.trim()&&(contact.phone||'').length<=64;
    const key=value=>(value||'').normalize('NFKC').replace(/[\s()+-]/g,'').toLowerCase();
    const ranked=customerCandidates(profile,customers);
    const similar=ranked.filter(x=>x.score);
    const warning=customerWarning(similar);
    const source=label(profile)||'当前服务档案';
    panel.innerHTML=`<summary>将此服务地址归到客户名下</summary>
      <div class="link-options">
        <section><h3>本人还没建档</h3>
          <p>直接沿用这份服务档案，保留原工单。</p>
          <strong>${esc(source)}</strong>
          ${warning?`<p class="link-warning">${warning}</p>`:''}
          <div class="customer-tools">
            ${ready?'<button type="button" class="primary" data-register>用以上资料建档并关联</button>':''}
            <button type="button" data-edit-profile>${ready?'修改后建档':'补全资料并建档'}</button>
          </div>
        </section>
        <section><h3>本人已有客户档案</h3>
          <p>将此地址和历史工单添加到已有客户名下，保留原登记资料。</p>
          ${customers.length?`<input type="search" aria-label="搜索已有客户" placeholder="按姓名、电话、地址或备注搜索">
          <div class="link-results" aria-live="polite"></div>`:'<small>暂无已登记客户。</small>'}
        </section>
      </div>`;
    panel.querySelector('[data-edit-profile]').onclick=()=>customerEditor('register',{contactId:id,...profile});
    async function save(target){
      const prompt=target?`将「${source}」及历史工单关联到「${label(target)}」？`:
        `${warning}确认用「${source}」新建客户并关联此地址及历史工单？`;
      if(!confirm(prompt+'关联后不能直接改绑，原有账目保持不变。'))return;
      try{
        const result=await FormState.freezeWhile(panel,()=>target
          ?api(path,'POST',{confirmed:true,customer_id:target.id})
          :api(path+'/new','POST',{confirmed:true,...profile}));
        if(panel.isConnected)location.replace(customerLink(target?.id||result.id));
      }catch(error){notify(error.status===409?'该地址已关联，请刷新核对。':error.message);}
    }
    if(ready)panel.querySelector('[data-register]').onclick=()=>save(null);
    if(!customers.length)return;
    const input=panel.querySelector('input'),results=panel.querySelector('.link-results');
    input.oninput=()=>{
      const q=key(input.value);
      const rows=(q?ranked.filter(x=>key(label(x.row)).includes(q)):similar).map(x=>x.row);
      results.textContent=q?(rows.length?'请选择客户':'没有找到对应客户，请核对关键词。'):
        (rows.length?'可能是同一位客户，请核对':'输入关键词查找已有客户');
      for(const row of rows){
        const button=document.createElement('button');
        button.type='button';
        button.textContent=label(row)+' · 关联到此客户';
        button.onclick=()=>save(row);
        results.append(button);
      }
    };
    input.oninput();
  }catch{show('已登记客户暂时无法加载');}
}

async function archiveHistoryPage(params){
  if(!hasPermission('service.read'))throw new Error('当前账号无权查询售后档案。');
  const id=params.get('contact');
  if(!id)throw new Error('请先查询并选择客户与服务地址。');
  const route=location.hash, offset=Math.max(0,Number.parseInt(params.get('offset'),10)||0);
  const record=params.get('record');
  const [data,related]=await Promise.all([
    api('/service-records/contacts/'+encodeURIComponent(id)+'?offset='+offset+(record?'&record_id='+encodeURIComponent(record):'')),
    hasPermission('work_fee.manage')&&typeof ticketLink==='function'?api('/tickets?contact_id='+encodeURIComponent(id)):null
  ]);
  const tickets=related?.items.filter(x=>x.contact_id===id&&!x.voided)||[];
  if(route!==location.hash)return;
  const link=serviceHistoryLink(data.contact.id)+'&amp;offset=';
  const entries=data.items.map(row=>`<tr role="row">
    <td role="cell">${esc(row.fields.repair_date||'维修日期未知')}${partialDateLabel[row.fields.repair_date_precision]||''}${row.fields.uncertain_fields?.includes('repair_date')?'（待核对）':''}</td>
    <th scope="row" role="rowheader" class="archive-wide" id="archive-problem-${esc(row.id)}">${esc(row.fields.problem)}</th>
    <td role="cell">${archiveCellLabel('设备型号 / 故障码')}${esc([row.fields.model,row.fields.error_code].filter(Boolean).join(' · ')||'未知')}</td>
    <td role="cell" class="archive-record-status"><span class="badge${row.status==='voided'?' warning':''}">${row.status==='voided'?'已作废':'已归档'}</span></td>
    <td role="cell" class="archive-row-action"><button type="button" data-archive-toggle aria-expanded="false"
      aria-controls="archive-${esc(row.id)}" aria-describedby="archive-problem-${esc(row.id)}">查看详情</button></td>
  </tr><tr role="row" class="archive-record-detail" id="archive-${esc(row.id)}" hidden>
    <td role="cell" colspan="5"><section class="archive-detail-content" aria-labelledby="archive-title-${esc(row.id)}">
    <h3 id="archive-title-${esc(row.id)}">${esc(row.fields.problem)}</h3>
    ${hasPermission('work_fee.manage')&&row.status==='active'&&!tickets.some(t=>t.record_id===row.id)?
      `<button data-order="${esc(row.id)}" data-version="${row.version}" data-kind="${row.fields.work_kind==='installation'?'installation':'repair'}">从此档案发起${row.fields.work_kind==='installation'?'安装':'维修'}工单</button>`:''}
    <p class="muted">${row.fields.work_kind?archiveKinds[row.fields.work_kind]+' · ':''}归档于 ${stamp(row.archived_at)}${row.status==='voided'?' · 已作废，保留历史供查阅':''}</p>
    ${serviceRecordFacts(row.fields,['treatment','parts','result','model','error_code',
      ...['customer_name','phone','address'].filter(name=>row.fields[name]
        &&row.fields[name]!==data.contact[name==='customer_name'?'name':name])],'档案结果')}
    <div data-latest-result ${row.latest_result?'':'hidden'}><h3>最新补充结果</h3>
      <p class="service-source">${esc(row.latest_result)}</p></div>
    ${row.source_id?`<a class="button" href="#source?id=${encodeURIComponent(row.source_id)}">查看原件</a>`
      :'<p class="muted">当前账号无权查看原件。</p>'}
    <details class="section-note" data-service-supplement="${esc(row.id)}">
      <summary>${hasPermission('service.confirm')&&row.status!=='voided'?'补充处理结果':'查看补充结果'}</summary>
      <div data-supplement-content></div>
    </details>
    <details class="section-note" data-record-revisions="${esc(row.id)}">
      <summary>档案更正与作废记录</summary>
      <div data-revision-content></div>
    </details>
  </section></td></tr>`).join('');
  shell(record?'历史记录':'服务历史',esc(serviceContactTitle(data.contact)),`<section class="panel"><h2>客户与服务地址</h2>
    <p class="archive-contact-line">${esc(serviceContactLine(data.contact))}</p>
    ${hasPermission('work_fee.manage')?`<div class="actions"><a class="button primary" href="#tickets?new=1&contact=${encodeURIComponent(id)}">为此地址报修</a><a class="button" href="#tickets?contact=${encodeURIComponent(id)}">设备与工单时间轴</a></div>`:''}</section>
    ${hasPermission('work_fee.manage')&&hasPermission('reservation.confirm')&&typeof ticketLink==='function'?'<details class="panel" id="stock-link"><summary>正在核对已登记客户…</summary></details>':''}
    ${!record&&tickets.length?`<section class="panel"><h2>设备与工单</h2>${tickets.map(t=>
      `<a class="ticket-line" href="${ticketLink(t.id)}">${t.created} · ${esc(ticketDevice(t))} · ${esc(t.fields.problem)}<b>${ticketLabels[t.state]}</b></a>`).join('')}</section>`:''}
    <section class="panel"><h2>维修记录</h2>
      ${entries?archiveTable('维修记录',['维修日期','问题描述','设备型号 / 故障码','状态','操作'],entries)
        :'<p class="state">这一页没有维修记录。</p>'}
      ${offset||data.next_offset!=null?`<div class="archive-pagination">
        ${offset?`<a class="button" href="${link+Math.max(0,offset-50)}">上一页</a>`:''}
        ${data.next_offset!=null?`<a class="button" href="${link+esc(data.next_offset)}">下一页</a>`:''}</div>`:''}
    </section>`,'',true);
  if(record){
    const button=document.querySelector('[data-archive-toggle]');
    if(button)setArchiveRecordExpanded(button,true);
  }
  const stockLink=$('#stock-link');
  if(stockLink){
    stockLink.open=params.get('link')==='1';
    showStockLink(stockLink,id,data.contact);
  }
  document.querySelectorAll('[data-order]').forEach(button=>button.onclick=async()=>{
    if(stockLink?.isConnected&&stockLink.querySelector('.link-options')){
      stockLink.open=true;
      stockLink.scrollIntoView({block:'center'});
      notify('请先确认此历史服务地址属于哪位客户，关联后即可开单。');
      return;
    }
    if(!confirm('确认为该档案创建待安排的'+archiveKinds[button.dataset.kind]+'工单？已有工单将直接打开。'))return;
    try{
      const r=await api('/tickets/archive/'+button.dataset.order,'POST',{confirmed:true,version:Number(button.dataset.version),kind:button.dataset.kind});
      if(button.isConnected)location.hash=ticketLink(r.id);
    }catch(error){notify(error.message);}
  });
  document.querySelectorAll('[data-archive-toggle]').forEach(button=>{
    button.onclick=()=>setArchiveRecordExpanded(button,button.getAttribute('aria-expanded')==='false');
  });
  document.querySelectorAll('[data-service-supplement]').forEach((detail,index)=>{
    detail.ontoggle=()=>{
      if(detail.open&&!detail.querySelector('[data-supplement-list]'))bindServiceSupplement(detail,data.items[index]);
    };
  });
  document.querySelectorAll('[data-record-revisions]').forEach((detail,index)=>{
    detail.ontoggle=()=>{
      if(detail.open&&!detail.querySelector('[data-revision-list]'))bindServiceRevisions(detail,data.items[index]);
    };
  });
}

function bindServiceRevisions(detail,row){
  const path='/service-records/'+encodeURIComponent(row.id)+'/revisions';
  const panel=detail.querySelector('[data-revision-content]');
  const names=['problem','model','error_code','repair_date','treatment','parts','result'];
  panel.innerHTML=`<div data-revision-list class="section-note"></div>
    ${hasPermission('service.confirm')&&row.status!=='voided'?`<form class="fields" data-revision-form hidden>
      <label class="field"><span>更正项目</span><select name="field" required>
        <option value="">请选择</option>
        ${names.map(name=>`<option value="${name}">${serviceRecordLabels[name]}</option>`).join('')}
        ${hasPermission('account.manage')?'<option value="void">作废整条档案</option>':''}
      </select></label>
      <div data-revision-value hidden><label class="field"><span>更正后内容</span>
        <textarea name="value" maxlength="4000" rows="2"></textarea></label>
        <p class="muted" data-date-hint hidden>日期可填 YYYY、YYYY-MM 或 YYYY-MM-DD。留空表示未知。</p></div>
      ${field('原因','reason','','required maxlength="500"')}
      <button type="submit" class="primary">预览变更</button>
    </form><div class="section-note" data-revision-preview></div><p data-revision-status role="status"></p>`:''}`;
  const list=panel.querySelector('[data-revision-list]');
  const form=panel.querySelector('[data-revision-form]');
  let current;
  const display=value=>Array.isArray(value)?value.map(key=>serviceRecordLabels[key]||key).join('、')
    :value==='active'?'有效':value==='voided'?'已作废':value||'未知';
  const label=key=>({status:'档案状态',repair_date_precision:'日期精度',uncertain_fields:'待核对字段'}[key]
    ||serviceRecordLabels[key]||key);
  const compare=(before,after)=>Object.keys(before).map(key=>`<p>${esc(label(key))}<br>
    ${esc(display(before[key]))} → ${esc(display(after[key]))}</p>`).join('');
  async function load(offset=0){
    try{
      const result=await api(path+'?offset='+offset);
      if(!panel.isConnected)return;
      if(offset===0){
        current=result;
        if(form)form.hidden=result.status==='voided';
      }
      list.innerHTML=result.items.length?result.items.map(entry=>`<article class="service-row">
        <h3>${entry.kind==='void'?'作废':'字段更正'}</h3><p class="muted">第 ${esc(entry.version)} 版 · ${esc(entry.actor)} · ${stamp(entry.created_at)}</p>
        <p>${esc(entry.reason)}</p>${compare(entry.before,entry.after)}</article>`).join('')
        :'<p class="muted">暂无更正或作废记录。</p>';
      if(offset)list.insertAdjacentHTML('beforeend',`<button type="button" data-revision-offset="${Math.max(0,offset-50)}">上一页</button>`);
      if(result.next_offset!=null)list.insertAdjacentHTML('beforeend',`<button type="button" data-revision-offset="${esc(result.next_offset)}">下一页</button>`);
    }catch(error){
      if(panel.isConnected)list.innerHTML=`<p role="status">${esc(error.message)}</p><button type="button" data-revision-offset="${offset}">重试</button>`;
    }
  }
  list.onclick=event=>{if(event.target.dataset.revisionOffset!=null)load(Number(event.target.dataset.revisionOffset));};
  load();
  if(!form)return;
  const preview=panel.querySelector('[data-revision-preview]'),status=panel.querySelector('[data-revision-status]');
  const target=form.elements.field, value=form.elements.value;
  target.onchange=()=>{
    const key=target.value;
    panel.querySelector('[data-revision-value]').hidden=!key||key==='void';
    panel.querySelector('[data-date-hint]').hidden=key!=='repair_date';
    value.value=current?.fields[key]||'';
  };
  form.oninput=()=>{preview.replaceChildren();status.textContent='';};
  form.onsubmit=event=>{
    event.preventDefault();
    if(!current||current.status!=='active')return;
    const key=target.value, reason=form.elements.reason.value.trim(), after=value.value.trim()||null;
    if(!reason){status.textContent='请填写原因。';return;}
    const isVoid=key==='void',changes=isVoid?{}:{[key]:after};
    if(key==='repair_date')changes.repair_date_precision=after?({4:'year',7:'month',10:'day'}[after.length]||'unknown'):'unknown';
    const payload={kind:isVoid?'void':'correct',reason,changes,version:current.version,
      operation_id:crypto.randomUUID(),confirmed:true};
    preview.innerHTML=`<section class="state"><h3>${isVoid?'核对作废':'核对更正'}</h3>
      <p>档案编号 ${esc(row.id)} · 第 ${esc(current.version)} 版</p>
      ${isVoid?compare({status:'active'},{status:'voided'}):compare({[key]:current.fields[key]},{[key]:after})}
      <p>原因 ${esc(reason)}</p><form data-revision-confirm>${check('我已核对档案和本次变更。')}
      <button class="primary">确认${isVoid?'作废':'更正'}</button></form></section>`;
    preview.querySelector('form').onsubmit=async confirmation=>{
      confirmation.preventDefault();
      try{
        await FormState.freezeWhile(panel,()=>api(path,'POST',payload));
        if(!panel.isConnected)return;
        await render();
        const updated=document.querySelector('[data-record-revisions="'+row.id+'"]');
        if(updated){
          const button=document.querySelector('[aria-controls="archive-'+row.id+'"]');
          setArchiveRecordExpanded(button,true);
          updated.open=true;
          updated.querySelector('summary').focus();
        }
        notify(isVoid?'档案已作废，历史保留。':'更正已保存。',true);
      }catch(error){
        if(!panel.isConnected)return;
        if(error.status===409){
          preview.replaceChildren();
          current=null;
          await load();
          status.textContent='档案已更新，请核对最新版本。你的输入已保留。';
        }else status.textContent=error.status===422?'请核对更正内容和格式。':error.message;
      }
    };
  };
}

function bindServiceSupplement(detail,row){
  const path='/service-records/'+encodeURIComponent(row.id)+'/supplements';
  const panel=detail.querySelector('[data-supplement-content]');
  panel.innerHTML=`<div class="section-note" data-supplement-list></div>
    ${hasPermission('service.confirm')&&row.status!=='voided'?`<form class="fields section-note" data-supplement-form hidden>
      <label class="field"><span>后续处理与结果</span><textarea name="result" rows="3" maxlength="4000" required></textarea></label>
      <label class="field"><span>本次来源</span><select name="source" required><option value="">请选择自己保存的原件</option></select></label>
      <div class="actions"><a href="#sources" target="_blank" rel="noopener">在新窗口保存来源</a>
        <button type="button" data-supplement-sources>刷新来源</button>
        <button type="button" data-supplement-more hidden>加载更多来源</button></div>
      <p data-supplement-source-status role="status"></p>
      <button type="submit" class="primary">预览补充</button>
    </form>
    <div class="section-note" data-supplement-preview></div>
    <p data-supplement-status role="status"></p>`:''}`;
  const list=panel.querySelector('[data-supplement-list]'), form=panel.querySelector('[data-supplement-form]');
  const latestResult=detail.parentElement.querySelector('[data-latest-result]');
  let version, latest;
  async function load(offset=0){
    try{
      const data=await api(path+'?offset='+offset);
      if(!panel.isConnected)return;
      if(offset===0){
        version=data.version;
        latest=data.items[0]?.result;
        latestResult.hidden=!latest;
        latestResult.querySelector('p').textContent=latest||'';
        if(form)form.hidden=false;
      }
      list.innerHTML=data.items.length?`<h3>补充记录</h3>${data.items.map(item=>`<article class="service-row">
        <small>第 ${esc(item.version)} 版 · ${esc(item.actor)} · ${stamp(item.created_at)}</small>
        <p class="service-source">${esc(item.result)}</p>
        ${item.source_id?`<a href="#source?id=${encodeURIComponent(item.source_id)}">查看本次来源</a>`
          :'<p class="muted">本次来源由提交者查阅。</p>'}</article>`).join('')}
        <div class="actions">${offset?`<button type="button" data-supplement-offset="${Math.max(0,offset-50)}">上一页</button>`:''}
        ${data.next_offset!=null?`<button type="button" data-supplement-offset="${esc(data.next_offset)}">下一页</button>`:''}</div>`
        :'<p class="muted">暂无补充记录。</p>';
    }catch(error){
      if(!panel.isConnected)return;
      list.innerHTML=`<p role="status">${esc(error.message)}</p><button type="button" data-supplement-offset="${offset}">重试读取</button>`;
    }
  }
  list.onclick=event=>{
    const button=event.target.closest('[data-supplement-offset]');
    if(button)load(Number(button.dataset.supplementOffset));
  };
  load();
  if(!form)return;
  const source=form.elements.source, preview=panel.querySelector('[data-supplement-preview]'),
    status=panel.querySelector('[data-supplement-status]'), sourceStatus=panel.querySelector('[data-supplement-source-status]'),
    more=panel.querySelector('[data-supplement-more]');
  async function loadSources(offset=0){
    try{
      const data=await FormState.freezeWhile(form,()=>api('/sources?offset='+offset));
      if(!form.isConnected)return;
      const selected=source.value;
      if(!offset)while(source.options.length>1)source.remove(1);
      for(const item of data.items){
        if(item.id===row.source_id||Array.from(source.options).some(option=>option.value===item.id))continue;
        const name=item.source_label||'未命名来源';
        const option=document.createElement('option');
        option.value=item.id;
        option.textContent=[name,item.material_type==='photo'?'照片':'文字',stamp(item.submitted_at),item.id.slice(0,8)].join(' · ');
        source.append(option);
      }
      if(Array.from(source.options).some(option=>option.value===selected))source.value=selected;
      else preview.replaceChildren();
      more.hidden=data.next_offset==null;
      more.onclick=()=>loadSources(data.next_offset);
      sourceStatus.textContent=source.options.length>1?'':'暂无可选来源。请先保存本次原文或照片。';
    }catch(error){
      if(form.isConnected)sourceStatus.textContent=error.message;
    }
  }
  panel.querySelector('[data-supplement-sources]').onclick=()=>loadSources();
  loadSources();
  form.oninput=()=>{preview.replaceChildren();status.textContent='';};
  form.onsubmit=event=>{
    event.preventDefault();
    const result=form.elements.result.value.trim();
    if(!result||!source.value||!version){status.textContent='请填写结果并选择本次来源。';return;}
    const payload={operation_id:crypto.randomUUID(),version,result,source_id:source.value,confirmed:true};
    preview.innerHTML=`<section class="state"><h3>核对补充内容</h3>
      <p>档案编号 ${esc(row.id)} · 第 ${esc(version)} 版</p>
      ${serviceRecordFacts({result:latest||row.fields.result},['result'],'本次补充前的结果')}
      <h4>本次补充</h4><p class="service-source">${esc(result)}</p>
      <p><a href="#source?id=${encodeURIComponent(source.value)}" target="_blank" rel="noopener">查看本次来源</a></p>
      <form data-supplement-confirm>${check('我已核对档案、本次结果和来源。')}
        <button type="submit" class="primary">确认补充</button></form></section>`;
    preview.querySelector('form').onsubmit=async confirmEvent=>{
      confirmEvent.preventDefault();
      status.textContent='正在确认补充…';
      try{
        const receipt=await FormState.freezeWhile(panel,()=>api(path,'POST',payload));
        if(!form.isConnected)return;
        form.reset();
        preview.replaceChildren();
        await load();
        status.textContent='补充已保存 · 第 '+receipt.version+' 版';
      }catch(error){
        if(!form.isConnected)return;
        if(error.status===409){
          preview.replaceChildren();
          version=null;
          await load();
          status.textContent='档案已更新。请核对最新记录，你的输入已保留，可重新预览。';
        }else status.textContent=error.message;
      }
    };
    status.textContent='';
  };
}

function archiveCustomerFields(preview){
  const info=preview.ownership;
  if(!info)return '';
  if(info.linked)return `<p>归入已有客户 · ${esc(customerLabel(info.linked))}</p>`;
  const matches=customerCandidates({display_name:preview.contact.name,...preview.contact},info.customers);
  const name=esc(preview.contact.name||'称呼未知');
  const old=info.unlinked.length?`<p class="muted">另有 ${info.unlinked.length} 份相似的未关联档案。若是原服务地址，请在归档草稿中选择该地址。</p>`:'';
  if(!matches.length&&!old)return `<p>确认后同步新增客户「${name}」，关联${preview.contact.id?'此地址和历史工单':'本次服务地址'}。</p><input type="hidden" name="customer" value="new">`;
  return `<fieldset class="archive-customer"><legend>选择客户归属</legend>
    ${preview.contact.id?'<p>此地址尚未关联，确认后该地址的历史工单也将归入所选客户。</p>':''}
    ${matches.length?`<p>${customerWarning(matches)}</p>`:''}${old}
    ${matches.map(({row})=>`<label class="check"><input type="radio" name="customer" value="${esc(row.id)}" required>
      <span>${esc(customerLabel(row))}</span></label>`).join('')}
    ${preview.work_kind&&preview.exact_ids?.length?'<p class="muted">已有相同的客户资料，请核对后选择已有客户。</p>':
      `<label class="check"><input type="radio" name="customer" value="new" required>单独新增客户「${name}」</label>`}
  </fieldset>`;
}

function archiveCustomerChoice(form){
  const value=form.elements.customer?.value;
  return value==='new'?{create_customer:true}:value?{customer_id:value}:{};
}

function renderArchiveControls(panel,source,draft,editForm){
  panel.replaceChildren();
  panel.hidden=!draft||(!draft.archive&&!hasPermission('service.confirm'));
  if(panel.hidden)return;
  if(draft.archive){
    panel.innerHTML=`<div class="state success" role="status"><strong>已归档${draft.archive.work_kind?' · '+archiveKinds[draft.archive.work_kind]:''}</strong>
      <p>档案编号 ${esc(draft.archive.id)}</p></div>
      <div class="actions"><a class="button primary" href="${serviceHistoryLink(draft.archive.contact_id)}">查看档案与发起工单</a></div>`;
    return;
  }
  const path='/sources/'+encodeURIComponent(source.id)+'/drafts/'+encodeURIComponent(draft.id);
  const uncertain=draft.fields.uncertain_fields||[];
  const initial=(!uncertain.includes('phone')&&draft.fields.phone)||(!uncertain.includes('address')&&draft.fields.address)||'';
  panel.innerHTML=`<h2>核对客户与服务地址</h2>
    <form id="service-contact-search" class="fields">
      ${field('手机号或地址','q',initial||'','required maxlength="500"')}
      <button type="submit">查找已有客户与地址</button>
    </form>
    <p class="section-note muted" id="service-contact-status" role="status"></p>
    <button type="button" id="service-contact-next" hidden>下一页候选</button>
    <form id="service-archive-preview-form" class="fields section-note">
      <label class="field"><span>工作类型</span><select name="work_kind" required data-native-select>
        <option value="">请选择工作类型</option>
        ${Object.entries(archiveKinds).map(([k,label])=>`<option value="${k}">${label}</option>`).join('')}
      </select></label>
      <label class="field"><span>服务地址</span><select name="contact" required data-native-select>
        <option value="">请选择</option><option value="new">使用草稿中的新地址，预览时核对客户</option>
      </select></label>
      <button type="submit">预览归档</button>
    </form>
    <div id="service-archive-confirmation" class="section-note"></div>
    <p id="service-archive-status" role="status"></p>`;
  const contactForm=panel.querySelector('#service-contact-search');
  const next=panel.querySelector('#service-contact-next');
  const contactStatus=panel.querySelector('#service-contact-status');
  const previewForm=panel.querySelector('#service-archive-preview-form');
  const confirmation=panel.querySelector('#service-archive-confirmation');
  const status=panel.querySelector('#service-archive-status');
  const choices=previewForm.elements.contact;
  function clearPreview(){
    confirmation.replaceChildren();
    status.textContent='';
  }
  async function findContacts(query,offset=0){
    clearPreview();
    choices.selectedIndex=0;
    while(choices.options.length>2)choices.remove(2);
    next.hidden=true;
    contactStatus.textContent='正在查找…';
    try{
      const result=await FormState.freezeWhile(panel,()=>api('/service-records/search','POST',{q:query,offset}));
      if(!contactForm.isConnected)return;
      for(const item of result.items){
        const option=document.createElement('option');
        option.value=item.id;
        option.textContent=serviceContactTitle(item)+' · '+serviceContactLine(item)+' · '+item.id.slice(0,8);
        choices.append(option);
      }
      contactStatus.textContent=result.items.length?'请按地址核对并选择。':'当前已归档范围内未找到。';
      next.hidden=result.next_offset==null;
      if(!offset&&!result.items.length&&next.hidden)choices.value='new';
      next.onclick=()=>findContacts(query,result.next_offset);
    }catch(error){
      if(contactForm.isConnected)contactStatus.textContent=error.message;
    }
  }
  contactForm.onsubmit=event=>{
    event.preventDefault();
    const query=contactForm.elements.q.value.trim();
    if(query)findContacts(query);
  };
  if(initial)findContacts(initial);
  choices.onchange=clearPreview;
  previewForm.elements.work_kind.onchange=clearPreview;
  previewForm.onsubmit=async event=>{
    event.preventDefault();
    clearPreview();
    const association=choices.value==='new'?{create_new:true}:{contact_id:choices.value};
    try{
      const preview=await FormState.freezeWhile(panel,()=>api(path+'/archive-preview','POST',{version:draft.version,work_kind:previewForm.elements.work_kind.value,...association}));
      if(!previewForm.isConnected)return;
      confirmation.innerHTML=`<section class="state">
        <h3>确认归档 · ${archiveKinds[preview.work_kind]}</h3><p>归档后更新客户分类，不派工、不记账。</p><p>${esc(serviceContactTitle(preview.contact))} · ${esc(serviceContactLine(preview.contact))}</p>
        <a href="#source?id=${encodeURIComponent(preview.source_id)}">查看对应来源</a>
        ${serviceRecordFacts(preview.fields,Object.keys(serviceRecordLabels).filter(key=>preview.fields[key]||preview.fields.uncertain_fields?.includes(key)))}
        <form id="service-archive-confirm-form" class="fields">
          ${archiveCustomerFields(preview)}
          ${check('我已核对客户、地址、字段及来源。')}
          <button class="primary" type="submit">确认归档</button>
        </form></section>`;
      confirmation.querySelector('form').onsubmit=async confirmEvent=>{
        confirmEvent.preventDefault();
        const choice=archiveCustomerChoice(confirmEvent.currentTarget);
        status.textContent='正在确认归档…';
        try{
          await FormState.freezeWhile(editForm,()=>FormState.freezeWhile(panel,()=>
            api(path+'/archive-confirm','POST',{operation_id:preview.operation_id,confirmed:true,...choice})));
          if(confirmation.isConnected)await render();
        }catch(error){
          if(!confirmation.isConnected)return;
          if(error.status===409)clearPreview();
          status.textContent=error.status===409?'归档预览已变化，请重新读取草稿并预览。'
            :'归档结果尚未核实。请重试同一次确认，或重新打开草稿核验。';
        }
      };
    }catch(error){
      if(!previewForm.isConnected)return;
      status.textContent=error.status===422?'请先核对问题描述，并确认可识别的手机号或地址。':error.message;
    }
  };
}
