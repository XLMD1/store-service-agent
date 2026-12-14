'use strict';

const ticketLabels={new:'待安排',scheduled:'待上门',working:'处理中',parts:'待配件',done:'已完成'};
const ticketAction={scheduled:'安排上门',working:'开始处理',parts:'等待配件',result:'回填结果',done:'确认完工',callback:'登记回访',device:'核对设备标识'};
const ticketLink=id=>'#tickets?id='+encodeURIComponent(id);
const ticketCheck='<label class="check"><input type="checkbox" required name="confirmed">已核对本次内容，确认提交</label>';
const ticketDate=(label,name,value='',required=false)=>field(label,name,value,required?'required':'','date');
const ticketDevice=t=>[t.fields.model,t.device].filter(Boolean).join(' · ')||'设备待确认';

function ticketWrite(form,path,read,after){
  let last,key;
  form.addEventListener('input',e=>{
    if(e.target.name!=='confirmed')form.elements.confirmed.checked=false;
  });
  form.onsubmit=async e=>{
    e.preventDefault();
    let data;
    try{data=read(new FormData(form));}catch(error){notify(error.message);return;}
    if(!data)return;
    const value=JSON.stringify(data);
    if(last!==value){last=value;key=crypto.randomUUID();}
    try{
      const receipt=await FormState.freezeWhile(form,()=>api(path,'POST',{...data,confirmed:true,request_id:key}));
      if(form.isConnected)after(receipt);
    }catch(error){notify(error.message);}
  };
}

async function ticketIntake(params,items){
  const contact=params.get('contact'),route=location.hash;
  const c=contact?(await api('/service-records/contacts/'+encodeURIComponent(contact))).contact:null;
  if(route!==location.hash)return;
  shell('新建工单','确认建单后，可在工单详情安排师傅上门。',`<form id="intake">
    <section class="panel ticket-source">
      <label class="field">工作类型<select name="kind" data-native-select><option value="repair">维修报修</option><option value="installation">安装</option></select></label>
      <h2>${icon('compose')}客户原话 <small>选填</small></h2>
      <textarea aria-label="客户原话" name="original" maxlength="2000" rows="8" placeholder="粘贴微信消息或记录来电内容，也可以直接填写报修信息。"></textarea>
      <button type="button" id="suggest">${icon('tasks')} AI 整理报修</button>
      <details class="ticket-photo"><summary>从单条报修照片识别</summary>
        <label class="field">选择 PNG 或 JPEG<input type="file" id="ticket-file" accept="image/png,image/jpeg"></label>
        <small>原图保存到售后来源。本机识别后请核对文字，再点上方整理。多条记录请从售后来源分条归档。</small>
        <button type="button" id="read-ticket-photo">保存照片并识别</button>
        <p role="status" id="photo-status"></p>
      </details>
      <p id="draft-info" role="status"></p>
      <small id="intake-privacy">姓名、电话和地址在本机提取。仅向 AI 发送预设的设备和现象关键词。</small>
    </section>
    <section class="panel ticket-entry">
      <div class="ticket-group">
        <h2>${icon('people')}客户与地址 <small>电话或地址至少填一项</small></h2>
        ${field('客户称呼','customer_name',c?.name||'','maxlength="100" placeholder="如 王先生"')}
        ${field('联系电话','phone',c?.phone||'','maxlength="100" inputmode="tel" placeholder="输入联系电话"')}
        <div class="ticket-address">${field('服务地址','address',c?.address||'','maxlength="500" placeholder="小区、楼栋、单元及门牌号"')}
          <button type="button" id="find-contact">${icon('search')} 查找客户</button></div>
        <div id="choices" aria-live="polite"></div>
      </div>
      <div class="ticket-group">
        <h2 id="job-title"></h2>
        ${field('安装项目（必填）','install_item','','required maxlength="100" placeholder="如 壁挂炉新装、热水器换装"')}
        ${field('设备型号','model','','maxlength="100" placeholder="请输入完整型号"')}
        ${field('设备编号或位置','device','','list="devices" maxlength="100" placeholder="如 厨房壁挂炉"')}
        ${field('安装位置','install_location','','maxlength="100" placeholder="如 厨房、生活阳台"')}
        <datalist id="devices"></datalist>
        ${field('故障码','error_code','','maxlength="100" placeholder="如 E3"')}
        ${field('安装数量（台）','install_count','','min="1" step="1" placeholder="未确定可留空"','number')}
        ${ticketDate('预约上门日（可后定）','due')}
        <label class="field ticket-problem"><span>现场情况与安装要求</span><textarea name="install_notes" rows="3" maxlength="1800" placeholder="如 旧机需要拆走，客户已备好配件，下午方便上门"></textarea></label>
        <label class="field ticket-problem"><span>问题描述（必填）</span><textarea required name="problem" rows="3" maxlength="2000" placeholder="描述故障现象和客户需求"></textarea></label>
      </div>
      <div class="ticket-submit">${ticketCheck}<button class="primary">确认建单并归档</button></div>
    </section></form>`,'<a class="page-back" href="#tickets">‹ 返回工单列表</a>');
  const form=$('#intake'), f=form.elements,choices=$('#choices');
  if(params.get('from')==='task')f.original.value=state.serviceWorkbenchText||'';
  const privacy=$('#intake-privacy').textContent,repairHint=f.original.placeholder;
  function changeKind(){
    const install=f.kind.value==='installation';
    for(const name of ['error_code','problem','device','install_item','install_count','install_location','install_notes']){
      const inactive=install!==name.startsWith('install_');
      f[name].disabled=inactive;
      f[name].closest('label').hidden=inactive;
    }
    f.install_item.closest('label').classList.add('ticket-problem');
    $('#job-title').innerHTML=icon(install?'box':'wrench')+(install?'设备与安装要求':'设备与问题');
    f.original.placeholder=install?'例如 明天下午安装两台壁挂炉，型号 G24B1S。':repairHint;
    $('#suggest').innerHTML=icon('tasks')+(install?' 提取安装信息':' AI 整理报修');
    form.querySelector('.ticket-photo summary').textContent=install?'从单条安装照片识别':'从单条报修照片识别';
    $('#intake-privacy').textContent=install?'在本机提取客户、设备、数量和预约日期。请核对安装位置及要求。':privacy;
    $('#draft-info').textContent='';
    f.confirmed.checked=false;
  }
  f.kind.onchange=changeKind;
  changeKind();
  let photoId,uploadKey;
  const file=$('#ticket-file'),status=$('#photo-status'),read=$('#read-ticket-photo');
  file.onchange=()=>{uploadKey=crypto.randomUUID();status.textContent='';};
  read.onclick=async()=>{
    const image=file.files[0];
    if(!image){status.textContent='请先选择照片。';return;}
    if(f.original.value.trim()&&!confirm('识别结果将替换文字框。建单时将只保留照片作为原件，是否继续？'))return;
    try{
      await FormState.freezeWhile(form,async()=>{
        if(!photoId){
          const policy=await api('/sources/policy');
          if(!policy.photo_media_types?.includes(image.type)||image.size>policy.photo_max_bytes){
            status.textContent='请选择符合售后来源大小限制的 PNG 或 JPEG。';return;
          }
          status.textContent='正在保存原图…';
          const saved=await api('/sources/photos','POST',{request_id:uploadKey,source_label:'工单照片',image_base64:await photoBase64(image)});
          photoId=saved.id;
          f.original.value='';
          f.confirmed.checked=false;
        }
        status.textContent='原图已保存，正在本机识别…';
        const {text}=await api('/tickets/photos/'+photoId+'/preview','POST',{});
        f.original.value=text.slice(0,2000);
        status.textContent=!text.trim()?'未识别出文字，请手填。':text.length>2000?'仅显示前 2000 字，请核对原图。':'已带入文字，请核对后整理。';
      });
    }catch(error){status.textContent=(photoId?'原图已保存，可重试识别或手填。':'')+error.message;}
    if(photoId){
      file.disabled=true;
      read.textContent='重新识别已保存照片';
      status.append(' · 建单将关联此原图');
    }
  };
  let chosen;
  function choose(row){
    chosen=row?.id||'new';
    const devices=new Set(items.filter(t=>!t.voided&&t.contact_id===chosen&&t.device).map(t=>t.device));
    $('#devices').innerHTML=[...devices].map(d=>`<option value="${esc(d)}"></option>`).join('');
    if(row){
      f.customer_name.value=row.name||'';
      f.phone.value=row.phone||'';
      f.address.value=row.address||'';
    }
    choices.textContent=row?'已选地址 · '+serviceContactLine(row):'将创建新客户地址';
    f.confirmed.checked=false;
  }
  if(c)choose(c);
  function reset(){chosen=null;choices.replaceChildren();$('#devices').replaceChildren();f.confirmed.checked=false;}
  for(const k of ['customer_name','phone','address'])f[k].oninput=reset;
  async function find(){
    const q=f.phone.value.trim()||f.address.value.trim();
    if(!q){notify('请先填电话或地址。');return;}
    reset();
    try{
      const rows=await FormState.freezeWhile(form,()=>api('/service-records/search','POST',{q}));
      choices.innerHTML='<p>请选择已有地址或确认新建。'+(rows.next_offset?'仅显示前 50 项，请缩小查询范围。':'')+'</p>';
      for(const row of rows.items){
        const b=document.createElement('button');
        b.type='button';b.textContent=serviceContactTitle(row)+' · '+serviceContactLine(row);
        b.onclick=()=>choose(row);choices.append(b);
      }
      const b=document.createElement('button');
      b.type='button';b.textContent='新建客户地址';b.onclick=()=>choose(null);choices.append(b);
    }catch(error){notify(error.message);}
  }
  $('#find-contact').onclick=find;
  $('#suggest').onclick=async()=>{
    if(!f.original.value.trim()){notify('请先粘贴客户原话。');return;}
    try{
      const data=await FormState.freezeWhile(form,()=>api('/tickets/draft','POST',{text:f.original.value,kind:f.kind.value}));
      if(!form.isConnected)return;
      for(const [key,value] of Object.entries(data.fields))if(!f[key].value&&!(chosen&&['phone','address','customer_name'].includes(key)))f[key].value=value;
      f.confirmed.checked=false;
      $('#draft-info').textContent=(data.source==='deepseek'?'DeepSeek 整理了现象关键词':'已用本机规则提取')+'，请核对并补全内容。';
      if(!chosen&&(f.phone.value||f.address.value))await find();
    }catch(error){notify(error.message);}
  };
  ticketWrite(form,'/tickets',data=>{
    if(!chosen){find();notify('请先选择或新建客户地址，再确认建单。');return;}
    const body=Object.fromEntries([...data].filter(([k,v])=>k!=='confirmed'&&v.trim()));
    if(body.kind==='installation'){
      if(!body.install_item){notify('请填写安装项目。');return;}
      if(body.install_count&&!/^[1-9]\d*$/.test(body.install_count)){notify('安装数量请填写正整数。');return;}
      const {install_item,install_count,install_location,install_notes}=body;
      body.problem=[install_item.trim(),install_count&&install_count+' 台',install_notes?.trim()].filter(Boolean).join(' · ');
      if(install_location)body.device=install_location;
      for(const k of ['install_item','install_count','install_location','install_notes'])delete body[k];
    }
    if(file.files.length&&!photoId){notify('请先保存照片并识别，或清空所选文件。');return;}
    if(photoId){delete body.original;body.photo_source_id=photoId;}
    return {...body,...(chosen==='new'?{create_new:true}:{contact_id:chosen})};
  },r=>{if(params.get('from')==='task')state.serviceWorkbenchText='';location.hash=ticketLink(r.id);});
}

async function ticketsPage(params){
  const route=location.hash,owner=hasPermission('work_fee.manage');
  const {items,today}=await api('/tickets');
  if(route!==location.hash)return;
  if(owner&&params.has('new'))return ticketIntake(params,items);
  const selected=params.get('id');
  if(selected){
    const t=items.find(x=>x.id===selected);
    if(!t)throw new Error('工单不存在或未分配给当前账号。');
    return ticketDetail(t,items,today,owner);
  }
  const contact=params.get('contact'),rows=items.filter(t=>!t.voided&&(!contact||t.contact_id===contact));
  const labels={all:'全部',...ticketLabels,open:'未完工',repeat:'重复派工',overdue:'上门超期',...(owner?{calls:'待回访'}:{})};
  const matches=(t,k)=>k==='all'||(k==='open'&&t.state!=='done')||(k==='repeat'&&t.visits>1)||t.state===k||(k==='overdue'&&['scheduled','new'].includes(t.state)&&t.due&&t.due<today)||
    (k==='calls'&&t.callback&&t.callback<=today);
  const devices=[...new Set(rows.map(ticketDevice))];
  shell(contact?'设备与工单时间轴':owner?'工作工单':'我的工单',owner?'按预约日期跟进上门与回访':'仅显示当前分配给我的工单',`
    <section class="panel tickets">
    ${contact?`<div class="actions"><a href="#tickets">全部工单</a><a href="${serviceHistoryLink(contact)}">查看原档案与早期记录</a></div>
    <label class="field">设备<select id="device-filter" data-native-select><option value="">该地址全部设备</option>${devices.map(d=>`<option>${esc(d)}</option>`).join('')}</select></label>`:''}
    <div class="ticket-counts">${Object.entries(labels).map(([k,v])=>`<button data-status="${k}">${v}<strong>${rows.filter(t=>matches(t,k)).length}</strong></button>`).join('')}</div>
    <div class="ticket-tools">${field('查找工单','ticket_q','','placeholder="姓名、电话、地址、型号、问题或师傅"')}${ticketDate('预约或回访日','ticket_day')}
      <button id="reset-ticket">重置</button><button id="calendar-view">日历视图</button><a href="#service-search">客户档案</a></div>
    <div id="ticket-calendar" hidden></div><div id="ticket-rows"></div></section>`,
    owner?`<a class="button primary ticket-new" href="#tickets?new=1${contact?'&contact='+encodeURIComponent(contact):''}">＋ 新建工单</a>`:'',true);
  const q=$('[name=ticket_q]'),day=$('[name=ticket_day]'),calendar=$('#ticket-calendar'),device=$('#device-filter');
  let status='all',month=today.slice(0,7);
  function draw(){
    document.querySelectorAll('[data-status]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.status===status));
    const filtered=rows.filter(t=>matches(t,status)&&(!device?.value||ticketDevice(t)===device.value)&&
      [...Object.values(t.fields),t.kind==='installation'?'安装':'维修',t.device,...t.workers].join(' ').toLowerCase().includes(q.value.trim().toLowerCase()));
    const date=t=>t.state==='done'?t.callback:t.due;
    if(!calendar.hidden){
      const [year,m]=month.split('-').map(Number),n=new Date(year,m,0).getDate();
      const pad=(new Date(year,m-1,1).getDay()+6)%7;
      calendar.innerHTML=`<div class="actions"><button data-step="-1">上月</button><b>${month}</b><button data-step="1">下月</button></div>
        <div class="ticket-week">${[...'一二三四五六日'].map(d=>'<span>'+d+'</span>').join('')}${'<span></span>'.repeat(pad)}
        ${Array.from({length:n},(_,i)=>{
          const key=month+'-'+String(i+1).padStart(2,'0'),count=filtered.filter(t=>date(t)===key).length;
          return `<button data-date="${key}" aria-pressed="${day.value===key}">${i+1}<small>${count?count+'单':''}</small></button>`;
        }).join('')}</div>`;
      calendar.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{month=agentMonthChange(month,+b.dataset.step);day.value='';draw();});
      calendar.querySelectorAll('[data-date]').forEach(b=>b.onclick=()=>{day.value=day.value===b.dataset.date?'':b.dataset.date;draw();});
    }
    const list=filtered.filter(t=>day.value?date(t)===day.value:calendar.hidden||date(t)?.startsWith(month));
    $('#ticket-rows').innerHTML=`<div class="ticket-summary"><b>共 ${list.length} 单</b><small>${calendar.hidden?'按建单时间倒序':'仅展示已约日期的工单'} · 重复派工按同单安排至少两次统计</small></div>
      ${list.length?`<div class="ticket-columns" aria-hidden="true"><span>客户与地址</span><span>工作内容与设备</span><span>师傅</span><span>预约 / 回访</span><span>状态</span><span>建单日期</span></div>`:
        `<p class="ticket-empty">${!rows.length?(owner?'暂无工单，可从「新建工单」开始接单。':'暂无分配给你的工单。'):'没有匹配的工单，请调整筛选条件。'}</p>`}`+
      list.map(t=>`<a class="ticket-line ticket-columns" href="${ticketLink(t.id)}">
        <div><b>${esc(t.fields.customer_name||'称呼未知')}</b><small>${esc(t.fields.address||t.fields.phone)}</small></div>
        <div><b>${t.kind==='installation'?'安装':'维修'} · ${esc((t.fields.problem||'问题待补').slice(0,100))}</b><small>${esc([ticketDevice(t),t.fields.error_code].filter(Boolean).join(' · '))}</small></div>
        <span class="ticket-worker">${esc(t.workers.join('、')||(owner?'未安排':'本人'))}</span>
        <span class="ticket-appointment">${date(t)?(t.state==='done'?'回访 ':'')+date(t):'—'}
          ${matches(t,'overdue')?'<em>上门超期</em>':''}${matches(t,'calls')?'<em>待回访</em>':''}</span>
        <span class="ticket-state" data-phase="${t.state}">${ticketLabels[t.state]}</span><time>${t.created}</time></a>`).join('');
  }
  document.querySelectorAll('[data-status]').forEach(b=>b.onclick=()=>{status=b.dataset.status;day.value='';calendar.hidden=true;$('#calendar-view').textContent='日历视图';draw();});
  q.oninput=draw;day.onchange=()=>{if(day.value)month=day.value.slice(0,7);draw();};
  if(device)device.onchange=draw;
  $('#calendar-view').onclick=e=>{calendar.hidden=!calendar.hidden;e.target.textContent=calendar.hidden?'日历视图':'列表视图';draw();};
  $('#reset-ticket').onclick=()=>{q.value='';if(device)device.value='';month=today.slice(0,7);$('[data-status=all]').click();};
  draw();
}

async function ticketDetail(t,items,today,owner){
  const route=location.hash, path='/tickets/'+t.id;
  const [detail,workers]=await Promise.all([api(path),owner&&t.state!=='done'?api('/work-fees/workers'):null]);
  if(route!==location.hash)return;
  if(detail.version!==t.version)throw new Error('工单刚刚发生变化，请重新加载。');
  const f=t.fields;
  const actions=t.voided?[]:t.state==='done'?(owner?['callback']:[]):t.state==='new'?['scheduled']:[
    ...(t.state==='working'?[]:['working']),'result',...(t.state==='parts'?[]:['parts']),...(owner?['scheduled','done']:[])];
  const history=items.filter(x=>!x.voided&&x.contact_id===t.contact_id&&x.id!==t.id&&t.device&&x.device===t.device&&x.fields.model===f.model);
  if(owner&&!t.voided)actions.push('device');
  shell(t.kind==='installation'?'安装工单':'维修工单',ticketLabels[t.state]+' · '+t.created+' 建单',`
    <div class="grid service-compare tickets"><div class="grid">
    <section class="panel"><div class="actions"><a href="#tickets">‹ 工单列表</a><a href="${serviceHistoryLink(t.contact_id)}">客户档案</a></div>
      <h2>${esc(f.customer_name||'称呼未知')} · ${esc(f.phone||'电话未知')}</h2>
      <p>${esc(f.address||'地址待确认')}</p><b>${esc(ticketDevice(t))}　${esc(f.error_code)}</b>
      <p>${esc(f.problem)}</p><p>${esc(t.workers.join('、'))} ${t.due?'预约 '+t.due:''}${t.callback?'下次回访 '+t.callback:''}</p>
      ${t.voided?'档案已作废，暂停操作。':t.kind==='repair'&&hasPermission('repair.answer')?`<a class="button" href="#repair-assistant?ticket=${t.id}">带入维修辅助</a>`:''}
    </section>
    ${actions.length?`<form class="panel fields" id="ticket-change">
      <label class="field">下一步<select data-native-select name="action">${actions.map(a=>`<option value="${a}">${a==='scheduled'&&t.visits?'再次安排上门':ticketAction[a]}</option>`).join('')}</select></label>
      <div id="action-fields"></div>
      <label class="field"><span id="note-label"></span><textarea name="note" maxlength="2000" rows="3"></textarea></label>
      <div id="combined-fee"></div>
      ${ticketCheck}<button class="primary"></button></form>`:''}
    </div><div class="grid">
    <section class="panel"><h2>上门与工费</h2><small>共安排 ${t.visits} 次 · 完工不自动结清工费</small>
      ${detail.fees.map(row=>`<a class="ticket-line" href="${feeDetailLink(row.id)}"><div>${esc(row.worker)} · ${row.day||'日期待定'}<br>${esc(row.location)}<br>${esc(row.result)}</div>
        <b>${feeStatuses[row.state]} ${feeMoney(row.amount)} ›</b></a>`).join('')}</section>
    <section class="panel"><h2>跟进记录</h2>
      ${detail.events.reverse().map(e=>`<article class="ticket-event"><small>${stamp(e.at)} · ${esc(e.name)}</small>
        <p><b>${ticketAction[e.action]} ${e.day?(e.action==='scheduled'?'':' · 预约回访 ')+e.day:''}</b> ${esc(e.note)}</p></article>`).join('')}
      <small>${t.created} · ${t.kind==='installation'?'接收安装需求':'接收报修'}</small></section>
    <section class="panel"><h2>设备历史</h2>
      <p class="muted">${t.device?'同址、同型号与设备标识的其他工单，请核对是否同一台。':'未填设备标识，请在地址历史中核对。'}</p>
      ${history.map(x=>`<a class="ticket-line" href="${ticketLink(x.id)}">${x.created} · ${esc(x.fields.problem)} · ${ticketLabels[x.state]}</a>`).join('')}
      <a href="#tickets?contact=${t.contact_id}">查看该地址的工单时间轴</a></section>
    </div></div>`,'',true);
  const form=$('#ticket-change');
  if(!form)return;
  const controls=form.elements;
  const currentFee=detail.fees.find(row=>row.current);
  const latest=detail.events.find(e=>e.action==='result'||e.action==='scheduled');
  function update(){
    const action=controls.namedItem('action').value;
    $('#action-fields').innerHTML=action==='scheduled'?`
      <p>本次新增一次安排，为每位师傅各建一笔待申报工费，保留之前的记录。</p>
      ${ticketDate('上门日期','day',t.due||today,true)}${field('上门地址','location',f.address,'required maxlength="500"')}
      <fieldset><legend>选择师傅（可多选）</legend>${workers.items.map(w=>`<label class="check"><input name="workers" type="checkbox" value="${esc(w.id)}">${esc(w.name)}</label>`).join('')||'<a href="#technicians">请先创建师傅账号</a>'}</fieldset>`:
      ['callback','done'].includes(action)?ticketDate('下次回访日（留空不再提醒）','day'):'';
    const optional=['working','scheduled'].includes(action);
    $('#note-label').textContent=({scheduled:'派工说明',parts:'所需配件',done:'完工结果（将追加到档案）',result:'本次处理结果',callback:'回访结果',working:'处理备注'})[action]+(optional?'（选填）':'');
    if(action==='device')$('#note-label').textContent='设备编号或位置（仅更新本单）';
    controls.note.maxLength=action==='device'?100:2000;
    controls.note.required=!optional;controls.note.value=action==='device'?t.device||'':'';
    if(action==='done')controls.note.value=(latest?.action==='result'?latest.note:detail.fees.find(r=>r.current&&r.result)?.result)||'';
    const fees=$('#combined-fee');
    fees.innerHTML=action==='result'&&!owner&&currentFee?.state==='assigned'?
      '<label class="check"><input type="checkbox" name="with_fee">同时申报本次工费</label><div class="fields"></div>':'';
    if(controls.with_fee)controls.with_fee.onchange=()=>{
      fees.lastElementChild.innerHTML=controls.with_fee.checked?reportFields(null,false):'';
      bindFeeItems(form);
    };
    controls.confirmed.checked=false;
    form.querySelector('.primary').textContent=ticketAction[action];
  }
  controls.namedItem('action').onchange=update;
  update();
  ticketWrite(form,path+'/change',data=>{
    if(data.get('action')==='scheduled'&&!data.has('workers')){notify('请选择师傅。');return;}
    return {report:data.has('with_fee')?reportPayload(form,data.get('note')):null,version:t.version,action:data.get('action'),note:data.get('note').trim()||null,
      workers:data.getAll('workers'),location:data.get('location'),day:data.get('day')||null};
  },()=>render());
}
