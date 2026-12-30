'use strict';

const archiveKinds={installation:'安装',repair:'维修',other:'其他'};


const ticketLabels={new:'待安排',scheduled:'待上门',working:'处理中',parts:'待配件',result:'待确认完工',returned:'待补充',done:'已完成'};
const ticketAction={scheduled:'安排上门',working:'开始处理',progress:'未完成',parts:'等待配件',result:'提交完工结果',returned:'退回补充',done:'确认完工',correct_completion:'更正完工日期',callback:'登记回访',device:'核对设备标识'};
const ticketLink=id=>'#tickets?id='+encodeURIComponent(id);
const ticketCheck='<label class="check"><input type="checkbox" required name="confirmed">已核对本次内容，确认提交</label>';
const ticketDate=(label,name,value='',required=false)=>field(label,name,value,required?'required':'','date');
const ticketDevice=t=>[t.fields.model,t.device].filter(Boolean).join(' · ')||'设备待确认';
const ticketOverdue=(t,today)=>['scheduled','new'].includes(t.state)&&t.due&&t.due<today;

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
      if(typeof window!=='undefined')window.StoreLAN?.onSaved(form);
      if(form.isConnected)after(receipt);
    }catch(error){notify(error.message);}
  };
}

async function ticketIntake(params,items){
  const contact=params.get('contact'),route=location.hash;
  const c=contact?(await api('/service-records/contacts/'+encodeURIComponent(contact))).contact:null;
  const customer=params.get('customer');
  const stock=!contact&&customer?await api('/tickets/customers/'+encodeURIComponent(customer)):null;
  if(stock?.archived)throw new Error('客户已归档，请先恢复客户。');
  if(route!==location.hash)return;
  shell('新建工单','确认建单后，可在工单详情安排师傅上门。',`<form id="intake">
    <section class="panel ticket-source">
      <label class="field">工作类型<select name="kind" data-native-select><option value="repair">维修报修</option><option value="installation">安装</option></select></label>
      <h2>${icon('compose')}客户原话 <small>选填</small></h2>
      <textarea aria-label="客户原话" name="original" maxlength="2000" rows="8" placeholder="粘贴微信消息或记录来电内容，也可以直接填写报修信息。"></textarea>
      <button type="button" id="suggest">${icon('tasks')} AI 整理报修</button>
      <details class="ticket-photo"><summary>从单条报修照片识别</summary>
        <label class="field">选择 PNG 或 JPEG<input type="file" id="ticket-file" accept="image/png,image/jpeg"></label>
        <small>原图会随工单保留。识别后请核对文字，再点上方整理。多条记录请在工单列表的「更多操作」中导入。</small>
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
          <button type="button" id="find-contact">${icon('search')} 重新匹配</button></div>
        <div id="choices" aria-live="polite"></div>
      </div>
      <div class="ticket-group">
        <h2 id="job-title"></h2>
        ${field('安装项目（必填）','install_item','','required maxlength="100" placeholder="如 壁挂炉新装、热水器换装"')}
        ${field('设备型号（选填）','model','','maxlength="100" placeholder="请输入完整型号"')}
        ${field('设备类型（选填）','device','','list="devices" maxlength="100" placeholder="如 壁挂炉、热水器"')}
        ${field('安装位置','install_location','','maxlength="100" placeholder="如 厨房、生活阳台"')}
        <datalist id="devices"></datalist>
        ${field('故障码（选填）','error_code','','maxlength="100" placeholder="如 E3"')}
        ${field('安装数量（台）','install_count','','min="1" step="1" placeholder="未确定可留空"','number')}
        ${ticketDate('预约上门日（选填）','due')}
        <label class="field ticket-problem"><span>现场情况与安装要求</span><textarea name="install_notes" rows="3" maxlength="1800" placeholder="如 旧机需要拆走，客户已备好配件，下午方便上门"></textarea></label>
        <label class="field ticket-problem"><span>问题描述（必填）</span><textarea required name="problem" rows="3" maxlength="2000" placeholder="描述故障现象和客户需求"></textarea></label>
      </div>
      <div class="ticket-submit">${ticketCheck}<button class="primary">确认建单并归档</button></div>
    </section></form>`);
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
  if(params.get('kind')==='installation')f.kind.value='installation';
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
            status.textContent='请选择符合上传大小限制的 PNG 或 JPEG。';return;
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
  let chosen,account,review,timer,sequence=0;
  const label=customerLabel;
  function option(text,action){
    const b=document.createElement('button');
    b.type='button';b.textContent=text;b.onclick=action;choices.append(b);
  }
  function reset(){
    clearTimeout(timer);sequence++;
    chosen=account=review=null;
    choices.replaceChildren();$('#devices').replaceChildren();f.confirmed.checked=false;
  }
  function useAddress(row){
    f.customer_name.value=row.name||'';
    f.phone.value=row.phone||'';
    f.address.value=row.address||'';
  }
  function choose(customer,row,token){
    reset();
    chosen=row?.id||'new';
    account=customer?.id;review=token;
    if(row)useAddress(row);
    else if(customer){
      if(!f.customer_name.value.trim())f.customer_name.value=customer.name||'';
      if(!f.phone.value.trim())f.phone.value=customer.phone||'';
      if(!f.address.value.trim()&&!customer.contacts.length)f.address.value=customer.address||'';
    }
    const devices=new Set(items.filter(t=>!t.voided&&t.contact_id===chosen&&t.device).map(t=>t.device));
    $('#devices').innerHTML=[...devices].map(d=>`<option value="${esc(d)}"></option>`).join('');
    choices.textContent=customer?'客户 · '+label(customer):'确认建单时同步新增客户 · '+(f.customer_name.value.trim()||'称呼未知');
    choices.append(row?(customer?.contacts.some(x=>x.id===row.id)?'（已关联地址）':'，同时关联此地址及原有服务记录。'):'，登记本次服务地址。');
  }
  async function find(fixed=null){
    reset();
    const request=sequence;
    const fields=Object.fromEntries(['customer_name','phone','address'].map(k=>[k,f[k].value.trim()||null]));
    if(!fields.phone&&!fields.address&&!fields.customer_name){choices.textContent='请填写客户称呼、电话或地址。';return;}
    choices.textContent='正在核对客户…';
    try{
      const result=await api('/tickets/customer-matches','POST',fields);
      if(!form.isConnected||request!==sequence)return;
      const customers=result.customers,old=fixed?[]:result.unlinked;
      if(fixed){
        const linked=customers.find(x=>x.contacts.some(a=>a.id===fixed.id));
        if(linked)return choose(linked,fixed);
      }
      if(!customers.length&&!old.length){
        if(!fields.phone&&!fields.address){choices.textContent='请继续填写电话或服务地址。';return;}
        return choose(null,fixed,result.review);
      }
      const matches=customerCandidates(fields,[...customers,...old]);
      choices.textContent=customerWarning(matches)+'请选择对应档案。';
      for(const {row:x} of matches){
        if(!x.contacts){
          option('历史服务档案 · '+label(x),()=>{useAddress(x);find(x);});
          continue;
        }
        const title=label(x);
        if(!fixed)for(const {row:a} of customerCandidates(fields,x.contacts)){
          option(title+' ｜ 已有地址 · '+(a.address||a.phone||'地址未知'),()=>choose(x,a));
        }
        option(title+(fixed?' ｜ 关联此服务档案':x.contacts.length?' ｜ 使用新地址':' ｜ 选择客户'),()=>choose(x,fixed));
      }

      option('都不是，同步新增客户',()=>{
        if(matches.some(x=>x.samePersonHint)&&!confirm('已有同名同电话的记录，确认是不同客户，仍要新增？'))return;
        choose(null,fixed,result.review);
      });
    }catch(error){
      if(request===sequence)choices.textContent='客户匹配失败，请重新匹配。'+error.message;
    }
  }
  for(const k of ['customer_name','phone','address'])f[k].oninput=()=>{
    reset();
    timer=setTimeout(()=>find(),300);
  };
  $('#find-contact').onclick=()=>find(c&&f.customer_name.value===(c.name||'')&&f.phone.value===(c.phone||'')&&f.address.value===(c.address||'')?c:null);
  if(c)await find(c);
  if(stock){
    const selected={...stock,name:stock.display_name};
    useAddress(selected);
    if(!stock.contacts.length)choose(selected,null);
    else{
      choices.textContent='已选客户 · '+stock.display_name+'，请选择服务地址。';
      for(const a of stock.contacts)option(label(a),()=>choose(selected,a));
      option('使用新地址',()=>choose(selected,null));
    }
  }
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
    if(!chosen){notify('请先核对客户匹配结果，再确认建单。');choices.scrollIntoView({block:'nearest'});return;}
    if(!f.phone.value.trim()&&!f.address.value.trim()){notify('请填写电话或服务地址。');return;}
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
    if(account)body.link_customer={customer_id:account,confirmed:true};
    else body.new_customer_review=review;
    return {...body,...(chosen==='new'?{create_new:true}:{contact_id:chosen})};
  },r=>{
    if(params.get('from')==='task')state.serviceWorkbenchText='';
    delete form.dataset.edited;
    history.replaceState(history.state,'',ticketLink(r.id));
    render();
  });

}

function ticketViews(){
  return `<div class="ticket-toolbar"><nav class="ticket-views" aria-label="工单视图">
    <button id="list-view" type="button" aria-pressed="true">工单列表</button>
    <button id="calendar-view" type="button" aria-pressed="false">日历视图</button>
  </nav><a class="button" href="#sources">导入历史资料</a></div>`;
}

const visitLabels={...ticketLabels,progress:'未完成',rescheduled:'已改派',callback:'待回访'};
function calendarRows(t){
  const visits=[...t.calendar_visits];
  if(t.state==='new'&&t.due)visits.push({day:t.due,state:'new',workers:[]});
  if(t.callback)visits.push({day:t.callback,state:'callback',workers:[]});
  return visits.map(v=>({...t,visit:v,workers:v.workers}));
}

async function ticketsPage(params){
  const route=location.hash,owner=hasPermission('work_fee.manage');
  const unified=owner&&!params.has('new')&&!params.has('id');
  const selected=params.get('id');
  const query=owner&&params.has('new')?'?summary=devices':selected?'?related_to='+encodeURIComponent(selected):unified?'?include_history=true':'';
  const {items,today,history:archives=[]}=await api('/tickets'+query);
  if(route!==location.hash)return;
  if(owner&&params.has('new'))return ticketIntake(params,items);
  if(selected){
    const t=items.find(x=>x.id===selected);
    if(!t)throw new Error('工单不存在或未分配给当前账号。');
    return ticketDetail(t,items,today,owner);
  }
  const contact=params.get('contact'),rows=items.filter(t=>!t.voided&&(!contact||t.contact_id===contact));
  for(const a of archives){
    if(!contact||a.contact_id===contact)rows.push({...a,state:'archive',workers:[],calendar_visits:[]});
  }
  if(archives.length)rows.sort((a,b)=>b.created.localeCompare(a.created));
  const labels={all:'全部',new:'待安排',scheduled:'待上门',progress:'未完成',result:ticketLabels.result,returned:ticketLabels.returned,done:'已完成'};
  const moreLabels={parts:'等待配件',overdue:'上门超期',...(owner?{calls:'待回访',archive:'历史记录'}:{})};
  const group=s=>['new','scheduled'].includes(s)?'scheduled':['result','returned','done','callback'].includes(s)?s:'progress';
  const matches=(t,k)=>k==='all'||t.state===k||(k==='progress'&&['working','parts'].includes(t.state))||
    (k==='overdue'&&ticketOverdue(t,today))||(k==='calls'&&t.callback&&t.callback<=today);
  const devices=[...new Set(rows.map(ticketDevice))];
  shell(contact?'设备与工单时间轴':owner?'服务工单':'我的工单',owner?'工单默认按建单日查询，历史记录按归档日查询。':'仅显示当前分配给我的工单',`
    <section class="panel tickets">
    ${ticketViews()}
    ${contact?`<div class="actions"><a href="#tickets">全部工单</a><a href="${serviceHistoryLink(contact)}">查看原档案与早期记录</a></div>
    <label class="field">设备<select id="device-filter" data-native-select><option value="">该地址全部设备</option>${devices.map(d=>`<option>${esc(d)}</option>`).join('')}</select></label>`:''}
    <div class="ticket-counts">${Object.entries(labels).map(([k,v])=>`<button data-status="${k}">${v}<strong>${rows.filter(t=>matches(t,k)).length}</strong></button>`).join('')}
      <select id="ticket-more" data-native-select aria-label="更多筛选"><option value="">更多筛选</option>
      ${Object.entries(moreLabels).map(([k,v])=>`<option value="${k}">${v} ${rows.filter(t=>matches(t,k)).length}</option>`).join('')}
      ${contact?'':'<option value="addresses">按地址汇总</option><option value="voided">已作废</option>'}</select></div>
    <div id="ticket-addresses" hidden></div>
    <div class="ticket-tools" role="search" aria-label="筛选工单">
      <label class="field ticket-keyword"><span>查找工单</span>${icon('search')}<input type="search" name="ticket_q" placeholder="姓名、电话、地址等" title="姓名、电话或后四位、地址、型号、故障码或师傅"></label>
      <label class="field"><span>工作类型</span><select id="ticket-kind" data-native-select>
        <option value="">全部类型</option><option value="installation">安装</option><option value="repair">维修</option>${owner?'<option value="other">其他</option>':''}</select></label>
      <div class="ticket-range"><label class="field"><span>按什么日期查</span><select id="ticket-basis" data-native-select>
        <option value="created">${owner?'建单日 / 归档日':'建单日'}</option><option value="visit">预约日 / 回访日</option><option value="completed">完工日期</option></select></label>${ticketDate('开始日期','ticket_start')}${ticketDate('结束日期','ticket_end')}</div>
      <div class="ticket-day">${ticketDate('预约或回访日','ticket_day')}</div>
      <button id="reset-ticket">重置</button></div>
    <div id="ticket-calendar" hidden></div><div id="ticket-rows"></div></section>`,
    owner?`<a class="button primary ticket-new" href="#tickets?new=1${contact?'&contact='+encodeURIComponent(contact):''}">＋ 新建工单</a>`:'',true);
  const q=$('[name=ticket_q]'),day=$('[name=ticket_day]'),calendar=$('#ticket-calendar'),device=$('#device-filter');
  if(window.innerWidth>700)q.placeholder=q.title;
  const view=document.querySelector('#main')?.viewState;
  const start=$('[name=ticket_start]'),end=$('[name=ticket_end]'),kind=$('#ticket-kind'),basis=$('#ticket-basis');
  const saved=view?.ticketFilters;
  const addressPanel=$('#ticket-addresses');
  const byAddress=()=>!contact&&['addresses','voided'].includes(status);
  const requested=owner&&params.get('view')==='history'?'archive':params.get('status');
  let status=saved?.status||(Object.hasOwn({...labels,...moreLabels},requested)?requested:'all'),month=saved?.month||today.slice(0,7);
  if(!saved&&params.get('view')==='addresses')status='addresses';
  if(saved){
    basis.value=saved.basis||'created';
    start.value=saved.start||'';
    end.value=saved.end||'';
    kind.value=saved.kind||'';
    q.value=saved.q;
    day.value=saved.day;
    if(device)device.value=devices.includes(saved.device)?saved.device:'';
    calendar.hidden=!saved.calendar;
  }else if(params.get('view')==='calendar'){
    calendar.hidden=false;
  }
  let addressFilters=saved?.addressFilters||{},addressOffset=saved?.addressOffset||0;
  function draw(){
    const grouped=calendar.hidden&&byAddress();
    $('.ticket-tools').hidden=grouped;
    $('#ticket-rows').hidden=grouped;
    addressPanel.hidden=!grouped;
    addressPanel.replaceChildren();
    $('#list-view').setAttribute('aria-pressed',String(calendar.hidden));
    $('#calendar-view').setAttribute('aria-pressed',String(!calendar.hidden));
    if(view)view.ticketFilters={status,month,addressFilters,addressOffset,basis:basis.value,start:start.value,end:end.value,kind:kind.value,q:q.value,day:day.value,device:device?.value,calendar:!calendar.hidden};

    $('.ticket-counts').hidden=!calendar.hidden;
    $('.ticket-range').hidden=!calendar.hidden;
    $('.ticket-day').hidden=calendar.hidden;
    $('#ticket-more').value=status in moreLabels||grouped?status:'';
    document.querySelectorAll('[data-status]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.status===status)));
    if(grouped){
      const filters={...addressFilters};
      if(q.value.trim())filters.q=q.value.trim();else delete filters.q;
      if(kind.value)filters.kind=kind.value;else delete filters.kind;
      return ticketAddressResults(addressPanel,filters,addressOffset,status==='voided',(query,offset)=>{
        addressFilters=query;
        addressOffset=offset;
        q.value=query.q||'';
        kind.value=query.kind||'';
        if(view)Object.assign(view.ticketFilters,{addressFilters,addressOffset,q:q.value,kind:kind.value});
      });
    }
    const invalid=calendar.hidden&&start.value&&end.value&&start.value>end.value;
    const within=d=>(!start.value||d>=start.value)&&(!end.value||d<=end.value);
    const completed=calendar.hidden&&basis.value==='completed';
    const inRange=t=>{
      if(completed)return t.completed_on&&within(t.completed_on);
      if(basis.value==='visit')return calendarRows(t).some(r=>within(r.visit.day));
      return within(t.created);
    };
    const scope=calendar.hidden?rows.filter(t=>matches(t,status)&&inRange(t)):
      rows.flatMap(calendarRows).filter(t=>t.visit.day.startsWith(month)&&(status==='all'||group(t.visit.state)===status));
    const term=q.value.normalize('NFKC').trim().toLowerCase();
    const compact=term.replace(/\s/g,'');
    const digits=term.replace(/[\s()+-]/g,'');
    const filtered=scope.filter(t=>(!kind.value||t.kind===kind.value)&&(!device?.value||ticketDevice(t)===device.value)&&
      ((t.fields.address||'').normalize('NFKC').toLowerCase().replace(/\s/g,'').includes(compact)||
      (/^\d{4}$/.test(digits)&&(t.fields.phone||'').normalize('NFKC').replace(/\D/g,'').endsWith(digits))||
      [...Object.values(t.fields),t.state==='archive'?'历史记录':'',archiveKinds[t.kind],t.device,...t.workers].join(' ').normalize('NFKC').toLowerCase().includes(term)));
    const date=t=>t.visit?.day||(t.state==='done'?t.callback:t.due);
    if(!calendar.hidden){
      const [year,m]=month.split('-').map(Number),n=new Date(year,m,0).getDate();
      const pad=(new Date(year,m-1,1).getDay()+6)%7;
      const days=new Map();
      for(const t of filtered){
        const key=date(t);
        if(!days.has(key))days.set(key,[]);
        days.get(key).push(t.visit.state);
      }
      calendar.innerHTML=`<div class="visit-month"><button data-step="-1">上月</button><b>${month}</b><button data-step="1">下月</button></div>
        <div class="visit-legend">${['all','scheduled','progress','result','returned','done',...(owner?['callback']:[])].map(k=>`<button data-group="${k}" aria-pressed="${status===k}">${k==='all'?'全部':`<i data-visit="${k}"></i>${visitLabels[k]}`}</button>`).join('')}</div>
        <div class="ticket-week">${[...'一二三四五六日'].map(d=>'<span>'+d+'</span>').join('')}${'<span></span>'.repeat(pad)}
        ${Array.from({length:n},(_,i)=>{
          const key=month+'-'+String(i+1).padStart(2,'0'),states=days.get(key)||[];
          const groups=new Set(states.map(group));
          return `<button data-date="${key}" aria-pressed="${day.value===key}">${i+1}<small>${states.length?states.length+'条':''}</small><span class="visit-dots">${[...groups].map(g=>`<i data-visit="${g}"></i>`).join('')}</span></button>`;
        }).join('')}</div>`;
      calendar.querySelectorAll('[data-group]').forEach(b=>b.onclick=e=>{
        status=status===b.dataset.group?'all':b.dataset.group;
        draw();
        if(!e.detail)calendar.querySelector(`[data-group="${b.dataset.group}"]`).focus({preventScroll:true});
      });
      calendar.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{month=agentMonthChange(month,+b.dataset.step);day.value='';draw();});
      calendar.querySelectorAll('[data-date]').forEach(b=>b.onclick=()=>{day.value=day.value===b.dataset.date?'':b.dataset.date;draw();});
    }
    const list=filtered.filter(t=>!day.value||(calendar.hidden?calendarRows(t).some(r=>date(r)===day.value):date(t)===day.value));

    if(!calendar.hidden)list.sort((a,b)=>date(a).localeCompare(date(b)));
    if(completed)list.sort((a,b)=>b.completed_on.localeCompare(a.completed_on));
    if(invalid){
      $('#ticket-rows').innerHTML='<p class="state warning">开始日期不能晚于结束日期。</p>';
      return;
    }
    const order=completed?'按完工日从新到旧':owner?'按建单日或归档日从新到旧':'按建单日从新到旧';
    $('#ticket-rows').innerHTML=`<div class="ticket-summary"><b>${calendar.hidden?`共 ${list.length} 条`:`${day.value||month} · ${list.length} 条安排`}</b><small>${calendar.hidden?order:'按预约日保留每次派工，回访单独显示'}</small></div>
      ${list.length?`<div class="ticket-columns" aria-hidden="true"><span>客户与地址</span><span>工作内容与设备</span><span>师傅</span><span>预约 / 回访</span><span>状态</span><span>${completed?'完工日期':owner?'建单 / 归档':'建单日期'}</span></div>`:
        `<p class="ticket-empty empty-records">${icon('spot-compose')}${!rows.length?(owner?'暂无工单，可从「新建工单」开始接单。':'暂无分配给你的工单。'):'没有匹配的工单，请调整筛选条件。'}</p>`}`+
      list.map(t=>`<a class="ticket-line ticket-columns" href="${t.state==='archive'?serviceHistoryLink(t.contact_id)+'&amp;record='+encodeURIComponent(t.record_id):ticketLink(t.id)}">
        <div><b>${esc(t.fields.customer_name||'称呼未知')}</b><small>${esc(t.fields.address||t.fields.phone)}</small></div>
        <div><b>${archiveKinds[t.kind]?archiveKinds[t.kind]+' · ':''}${esc((t.fields.problem||'问题待补').slice(0,100))}</b><small>${esc([ticketDevice(t),t.fields.error_code].filter(Boolean).join(' · '))}</small>${t.visit?.note?`<small>处理记录 · ${esc(t.visit.note.slice(0,100))}</small>`:''}</div>
        <span class="ticket-worker">${t.workers.length?icon('people'):''}${esc(t.workers.join('、')||(t.state==='archive'||t.visit?.state==='callback'?'—':owner?'未安排':'本人'))}</span>
        <span class="ticket-appointment">${date(t)?`<span>${icon('calendar')}${(t.visit?t.visit.state==='callback':t.state==='done')?'回访 ':''}${date(t)}</span>`:'—'}
          ${(!t.visit||['scheduled','new'].includes(t.visit.state))&&matches(t,'overdue')?'<em class="ticket-overdue">上门超期</em>':''}${!t.visit&&matches(t,'calls')?'<em>待回访</em>':''}</span>
        <span class="ticket-state" data-phase="${t.visit?.state||t.state}">${t.state==='archive'?'历史记录':visitLabels[t.visit?.state||t.state]}</span><time data-label="${completed?'完工':t.state==='archive'?'归档':'建单'}">${completed?t.completed_on:t.created}${completed&&t.completion_estimated?'<small>按确认日</small>':''}</time></a>`).join('');
  }
  document.querySelectorAll('[data-status]').forEach(b=>b.onclick=()=>{status=b.dataset.status;day.value='';draw();});
  basis.onchange=start.onchange=end.onchange=kind.onchange=()=>{
    if(status==='archive'&&(kind.value||basis.value!=='created'))status='all';
    draw();
  };
  q.oninput=draw;day.onchange=()=>{if(day.value)month=day.value.slice(0,7);draw();};
  if(device)device.onchange=draw;
  $('#ticket-more').onchange=e=>{addressFilters={};addressOffset=0;status=e.target.value||'all';if(status==='archive'){kind.value='';basis.value='created';}day.value='';draw();};
  function switchView(showCalendar){
    if(calendar.hidden===showCalendar)status='all';
    calendar.hidden=!showCalendar;
    day.value='';
    if(!contact)history.replaceState(history.state,'',showCalendar?'#tickets?view=calendar':'#tickets');
    draw();
  }
  $('#list-view').onclick=()=>switchView(false);
  $('#calendar-view').onclick=()=>switchView(true);
  $('#reset-ticket').onclick=()=>{basis.value='created';q.value=start.value=end.value=kind.value='';if(device)device.value='';month=today.slice(0,7);$('[data-status=all]').click();};
  await draw();
}

async function ticketDetail(t,items,today,owner){
  const route=location.hash, path='/tickets/'+t.id;
  const [detail,workers]=await Promise.all([api(path),owner&&t.state!=='done'?api('/work-fees/workers'):null]);
  if(route!==location.hash)return;
  if(detail.version!==t.version)throw new Error('工单刚刚发生变化，请重新加载。');
  const f=t.fields;
  const reviewing=!t.voided&&t.state==='result';
  const returned=!t.voided&&t.state==='returned';
  const active=!t.voided&&!reviewing&&!['new','done'].includes(t.state);
  const single=reviewing?'done':t.state==='new'?'scheduled':'callback';
  const history=items.filter(x=>!x.voided&&x.contact_id===t.contact_id&&x.id!==t.id);
  const possibleMatch=x=>t.device&&f.model&&x.device===t.device&&x.fields.model===f.model;
  const editable=owner&&!t.voided;
  const events=detail.events.reverse();
  const latest=events.find(e=>e.action!=='device');
  const report=reviewing?latest:returned?events.find(e=>e.action==='result'):null;
  const reportedDay=report?.completed_on;
  const pending=detail.pending_report;
  const actualDate=(value,label='实际完工日期')=>field(label,'completed_on',value,`required max="${today}"`,'date');
  const finish=owner?'done':'result';
  const installation=t.kind==='installation';
  const phone=(f.phone||'').replace(/[\s()-]/g,'');
  const callback=t.state==='done'&&editable;
  const changeForm=active||editable?`<form class="fields${callback?'':' panel'}" id="ticket-change" ${callback?'hidden':''}>
      ${reviewing?`<div class="ticket-steps" role="group" aria-label="核对完工结果">
        <button type="button" data-step="done">核对完工</button>
        <button type="button" data-step="returned">退回补充</button>
      </div>`:callback?'':`<h2>${active?'本次上门完成了吗？':ticketAction[single]}</h2>`}
      <input type="hidden" name="action">
      ${active?`<div class="ticket-steps" role="group" aria-label="上门结果">
        <button type="button" data-step="${finish}" aria-pressed="false">已完成</button>
        <button type="button" data-step="progress" aria-pressed="false">未完成</button>
      </div>`:''}
      <div id="ticket-decision" class="fields" hidden>
        <div id="ticket-inputs" class="fields"></div>
        ${ticketCheck}<button class="primary"></button>
      </div></form>`:'';
  shell(installation?'安装工单':'维修工单',t.created+' 建单',`
    <div class="grid service-compare tickets ticket-detail"><div class="grid">
    <section class="panel ticket-brief">
      <div class="ticket-contact"><h2>${esc(f.customer_name||'称呼未知')}</h2>
        ${/^\+?\d{3,20}$/.test(phone)?`<a href="tel:${phone}">${esc(f.phone)}</a>`:esc(f.phone||'电话未知')}
        <span class="ticket-state" data-phase="${t.voided?'voided':t.state}">${t.voided?'已作废':ticketLabels[t.state]}</span>
      </div>
      <p class="ticket-location">${icon('pin')}${esc(f.address||'地址待确认')}</p>
      <dl class="ticket-plan">
        ${(reviewing||returned)&&reportedDay?`<div><dt>${icon('calendar')}师傅填报完工日</dt><dd>${esc(reportedDay)}</dd></div>`:t.state==='done'&&!owner?'':`<div><dt>${icon('calendar')}${callback?'下次回访':'预约上门'}</dt><dd>${callback?t.callback||'未设置':t.due||(active?'暂无新预约':'日期待定')}${!t.voided&&ticketOverdue(t,today)?'<em class="ticket-overdue">上门超期</em>':''}</dd></div>`}
        <div><dt>${icon('people')}上门师傅</dt><dd>${esc(t.workers.join('、')||(owner?'未安排':'本人'))}</dd></div>
      </dl>
      ${t.completed_on?`<div class="ticket-completion">
        <div><small>${t.completion_estimated?'完工日期（沿用确认日）':'实际完工日期'}</small><strong>${t.completed_on}</strong></div>
        ${editable?`<details><summary>更正日期</summary>
          <form id="ticket-completion-form" class="fields">
            ${actualDate(t.completed_on)}
            ${field('更正原因','note','','required maxlength="2000"')}
            <small>将更新工单查询和完工统计，已申报的工费保持不变。</small>
            ${ticketCheck}<button class="primary">保存更正</button>
          </form></details>`:''}</div>`:''}
      <div class="ticket-equipment"><div class="ticket-model"><b>${esc(ticketDevice(t))}</b>
        ${editable?'<button type="button" id="edit-device" aria-expanded="false" aria-controls="ticket-device-form" aria-label="修改设备标识">编辑标识</button>':''}</div>
        ${f.error_code?`<span>故障码 ${esc(f.error_code)}</span>`:''}
        ${!t.voided&&!installation&&hasPermission('repair.answer')?`<a class="button" href="#repair-assistant?ticket=${t.id}">带入维修辅助</a>`:''}
      </div>
      ${editable?`<form id="ticket-device-form" class="fields" hidden>
        ${field(installation?'安装位置（仅更新本单）':'设备类型（仅更新本单）','note',t.device||'','required maxlength="100"')}
        ${ticketCheck}<button>保存设备标识</button></form>`:''}
      <p class="ticket-description"><span>${installation?'安装需求':'问题描述'}</span>${esc(f.problem||'未填写')}</p>
      ${detail.source_id?`<details id="ticket-original" class="ticket-related"><summary>原始资料</summary>
        <section aria-live="polite"></section></details>`:''}
      ${history.length?`<details class="ticket-related"><summary>历史服务记录 · 同地址 ${history.length} 单</summary>
        <div>${history.map(x=>`<a href="${ticketLink(x.id)}">
          <small>${x.created} · ${x.kind==='installation'?'安装':'维修'} · ${ticketLabels[x.state]}</small>
          <b>${esc(ticketDevice(x))}</b>${possibleMatch(x)?'<em>可能是同一台</em>':''}
          <p>${esc((x.fields.problem||'').slice(0,100))}</p></a>`).join('')}</div>
        <a href="#tickets?contact=${t.contact_id}">查看该地址全部工单 ›</a></details>`:''}
    </section>
    ${reviewing||returned?`<section class="panel ticket-review" data-phase="${t.state}">
      <strong>${returned?'退回原因':owner?'师傅已提交完工结果':'已提交，等待老板确认完工'}</strong>
      <div>${esc(latest.note)}</div>
      ${reviewing&&pending?`<div class="ticket-fee-summary">
        <strong>${esc(report.name)} · 随单工费 <b>${feeMoney(pending.items.reduce((sum,i)=>sum+i.amount_cents,0))}</b></strong>
        ${pending.items.map(i=>`<span>${esc(i.name)}<b>${feeMoney(i.amount_cents)}</b></span>`).join('')}
        ${pending.pending_deduction?`<span>申报自扣 · ${esc(pending.pending_deduction.occurred_on)}<b>${feeMoney(pending.pending_deduction.amount_cents)}</b></span>`:''}
        <small>确认完工后按实际完工日进入待核对，工费另行审核。</small>
      </div>`:''}
    </section>`:''}
    ${callback?'':changeForm}
    <section class="panel ticket-trail">
      <div class="ticket-trail-head"><h2>跟进记录</h2>
        ${callback?'<button type="button" id="toggle-callback" aria-controls="ticket-change" aria-expanded="false">登记回访</button>':''}
      </div>
      ${callback?changeForm:''}
      ${events.map(e=>`<article class="ticket-event"><small>${stamp(e.at)} · ${esc(e.name)}</small>
        <p><b>${ticketAction[e.action]}${e.completed_on?' · 完工日 '+esc(e.completed_on):''} ${e.day?(e.action==='scheduled'?'':' · 预约回访 ')+e.day:''}</b> ${esc(e.note)}</p></article>`).join('')}
      <small>${t.created} · ${t.kind==='installation'?'接收安装需求':'接收报修'}</small></section>
    </div><div class="grid">
    ${t.voided?'':'<section class="panel" id="ticket-billing"></section>'}
    <section class="panel ticket-fees"><h2>本单工费</h2>
      <small>已安排上门 ${t.visits} 次 · ${t.state==='done'?'每位师傅合并申报，可添加上门费等明细':reviewing&&pending?'随单工费待确认完工，无需重复申报':'可随完工结果申报，也可确认完工后单独申报'}</small>
      ${detail.claims.map(row=>{
        const label=owner?({assigned:'等待师傅申报',review:'审核工费'})[row.state]:({assigned:'申报工费',returned:'补充申报',review:'等待审核'})[row.state];
        const amount=row.amount??row.claimed;
        return `<a class="ticket-line" href="${feeDetailLink(row.id)}"><div><b>${esc(row.worker)}</b>
          <small>${row.days?'安排日期 · '+esc(row.days.join('、')):esc(row.location)}</small></div>
          <b>${amount==null?'':feeMoney(amount)+' · '}${label||feeStatuses[row.state]} ›</b></a>`;
      }).join('')}
      ${detail.fees.length?`<details><summary>查看上门安排</summary>${detail.fees.map(row=>`<p>${esc(row.worker)} · ${row.day||'日期待定'} · ${esc(row.location)}</p>`).join('')}</details>`:''}</section>
    </div></div>`,'',true);
  const original=$('#ticket-original');
  if(original)original.ontoggle=async()=>{
    const panel=original.querySelector('section');
    if(!original.open||panel.childElementCount)return;
    panel.innerHTML='<p class="muted">正在读取原件…</p>';
    try{
      const row=await api('/sources/'+encodeURIComponent(detail.source_id));
      if(!panel.isConnected||route!==location.hash)return;
      panel.innerHTML=sourceMaterial(row);
      bindSourcePhoto(row);
    }catch{
      panel.innerHTML='<p class="muted">暂时无法读取原件，请核对权限或连接。</p><button type="button">重试</button>';
      panel.querySelector('button').onclick=()=>{panel.replaceChildren();original.ontoggle();};
    }
  };
  if(!t.voided)ticketBilling($('#ticket-billing'),t,owner);
  const device=$('#ticket-device-form');
  if(device)$('#edit-device').onclick=()=>{
    device.hidden=!device.hidden;
    $('#edit-device').setAttribute('aria-expanded',String(!device.hidden));
    $('#edit-device').textContent=device.hidden?'编辑标识':'收起';
    device.elements.confirmed.checked=false;
    if(!device.hidden)device.elements.note.focus();
  };
  if(device)ticketWrite(device,path+'/change',data=>{
    const note=data.get('note').trim();
    if(!note){notify('请填写设备标识。');return;}
    return {action:'device',version:t.version,note};
  },()=>render());
  const correction=$('#ticket-completion-form');
  if(correction)ticketWrite(correction,path+'/change',data=>{
    const completed_on=data.get('completed_on'),note=data.get('note').trim();
    if(!note){notify('请填写更正原因。');return;}
    if(completed_on===t.completed_on&&!t.completion_estimated){notify('实际完工日期未变化。');return;}
    return {action:'correct_completion',version:t.version,completed_on,note};
  },()=>render());
  const form=$('#ticket-change');
  if(!form)return;
  const controls=form.elements;
  const toggle=$('#toggle-callback');
  if(toggle)toggle.onclick=()=>{
    form.hidden=!form.hidden;
    toggle.setAttribute('aria-expanded',String(!form.hidden));
    toggle.textContent=form.hidden?'登记回访':'收起回访';
    controls.confirmed.checked=false;
    if(!form.hidden)controls.note.focus();
  };
  const currentFee=detail.fees.find(row=>row.current);

  const submit=form.querySelector('button.primary');
  const dispatchFields=()=>`
      <p>同一师傅多次上门，完工后合并申报一次。</p>
      ${ticketDate('上门日期','day',t.due||today,true)}${field('上门地址','location',f.address,'required maxlength="500"')}
      <fieldset><legend>选择师傅（可多选）</legend>${workers.items.map(w=>`<label class="check"><input name="workers" type="checkbox" value="${esc(w.id)}">${esc(w.name)}</label>`).join('')||'<a href="#technicians">请先创建师傅账号</a>'}</fieldset>`;
  function setLabel(){
    const action=controls.followup?.value||selected.value;
    submit.textContent=action==='result'&&controls.include_fee?.checked?'提交完工结果和工费':
      action==='scheduled'&&active?'确认再次安排上门':
      ({progress:'记录未完成',parts:'登记等待配件',result:'提交完工结果'})[action]||ticketAction[action];
  }
  const drafts=new Map(),inputs=$('#ticket-inputs'),selected=controls.namedItem('action');
  const buttons=form.querySelectorAll('[data-step]');
  function update(action){
    if(selected.value===action)return;
    if(selected.value)drafts.set(selected.value,[...inputs.children]);
    selected.value=action;
    $('#ticket-decision').hidden=false;
    for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.step===action));
    controls.confirmed.checked=false;

    if(drafts.has(action)){
      inputs.replaceChildren(...drafts.get(action));
      setLabel();
      return;
    }
    const labels={returned:'退回原因（师傅可见）',scheduled:'派工说明（选填）',done:'完工结果（将追加到档案）',result:'完工结果（提交后由老板确认）',progress:'未完成原因',callback:'回访结果'};
    inputs.innerHTML=`${action==='scheduled'?dispatchFields():''}
      ${['result','done'].includes(action)?actualDate(reportedDay||today,reportedDay&&owner?'实际完工日期（师傅填写，可修改）':'实际完工日期'):''}
      ${action==='progress'?`<label class="field">后续安排<select name="followup" data-native-select>
        <option value="progress">仅记录原因</option><option value="parts">等待配件</option>
        ${owner?'<option value="scheduled">再次安排上门</option>':''}</select></label>`:''}
      <label class="field"><span id="ticket-note-label">${labels[action]}</span><textarea name="note" maxlength="2000" rows="3"></textarea></label>
      ${action==='result'&&currentFee?.state==='assigned'?`<div class="ticket-claim">
        <label class="check"><input type="checkbox" name="include_fee" aria-controls="ticket-fee-items" ${pending?'checked':''}>一起申报工费（选填）</label>
        <small>沿用完工日期和结果。也可以等老板确认后再单独申报。</small>
        <fieldset id="ticket-fee-items" class="fields" disabled hidden>${feeItemSheet(pending)}</fieldset>
      </div>`:''}
      ${action==='progress'?'<div id="redispatch" class="fields"></div>':''}
      ${action==='done'?`<details><summary>设置回访提醒（选填）</summary>${ticketDate('下次回访日','day')}</details>`:''}
      ${action==='callback'?ticketDate('下次回访日（留空不再提醒）','day'):''}
      `;
    if(controls.include_fee){
      const sheet=inputs.querySelector('#ticket-fee-items');
      const toggleFee=()=>{
        sheet.hidden=sheet.disabled=!controls.include_fee.checked;
        setLabel();
      };
      controls.include_fee.onchange=toggleFee;
      toggleFee();
      bindFeeItems(sheet);
      bindDeduction(sheet,pending?.pending_deduction);
    }
    controls.note.required=action!=='scheduled';
    if(action==='done'||action==='result')controls.note.value=(report?report.note:latest?.action==='scheduled'?currentFee?.result:'')||'';
    if(controls.followup){
      if(t.state==='parts')controls.followup.value='parts';
      function updateFollowup(){
        const parts=controls.followup.value==='parts';
        $('#ticket-note-label').textContent=parts?'配件说明（选填）':labels.progress;
        controls.note.required=!parts;
        controls.note.placeholder=parts?'可填写配件名称、数量或到货时间':'';
        $('#redispatch').innerHTML=controls.followup.value==='scheduled'?dispatchFields():'';
        setLabel();
      }
      controls.followup.onchange=updateFollowup;
      updateFollowup();
    }else setLabel();
  }
  for(const button of buttons)button.onclick=()=>update(button.dataset.step);
  if(!active)update(single);
  else if(returned&&!owner)update('result');
  ticketWrite(form,path+'/change',data=>{
    const action=data.get('followup')||data.get('action');
    if(!action)return;
    if(action==='scheduled'&&!data.has('workers')){notify('请选择师傅。');return;}
    return {version:t.version,action,note:data.get('note').trim()||null,
      workers:data.getAll('workers'),location:data.get('location'),day:data.get('day')||null,
      completed_on:data.get('completed_on'),
      ...(action==='result'&&data.has('include_fee')?{report:reportPayload(form,data.get('note'))}:{})};
  },()=>render());
}
