'use strict';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const icon = name => `<svg class="icon" aria-hidden="true"><use href="/web/assets/icons.svg#${name}"></use></svg>`;
const state = {user:null, warehouses:[], models:[], customers:[], draft:null};
// Navigation rebuilds the menu. Share only the in-flight check for this login.
const versionChecks=new WeakMap();
async function bindVersionMenu(){
  const panel=$('#version-info');
  if(!panel)return;
  const user=state.user;
  const owner=user.roles?.includes('owner');
  const result=panel.querySelector('p');
  const button=panel.querySelector('button');
  button.hidden=!owner;
  async function check(force){
    button.disabled=true;
    try{
      if(!versionChecks.has(user)){
        versionChecks.set(user,api('/version/updates'+(force?'?force=true':''))
          .finally(()=>versionChecks.delete(user)));
      }
      const data=await versionChecks.get(user);
      if(!panel.isConnected)return;
      result.textContent=data.status==='current'?'已是最新版本':data.status==='available'?
        `新版 v${data.latest.version} · ${data.latest.date} · ${data.latest.notes} `:
        '暂时无法检查'+(data.last_success?`，上次成功检查于 ${stamp(data.last_success)}`:'');
      const summary=panel.closest('details').querySelector('summary');
      summary.querySelector('.update-badge')?.remove();
      if(data.status==='available'){
        const link=document.createElement('a');
        link.href=data.latest.url;link.textContent='下载安装包';result.append(link);
        if(window.StoreLAN&&location.protocol==='http:')window.StoreLAN.verifyUpdate(result,data.latest);
        const badge=document.createElement('span');
        badge.className='update-badge';badge.textContent='有新版';summary.append(badge);
      }
    }catch{result.textContent='暂时无法检查';}
    finally{button.disabled=false;}
  }
  button.onclick=()=>check(true);
  try{
    const data=await api('/version');
    panel.querySelector('small').textContent='当前版本 v'+data.version;
    if(owner && panel.isConnected)await check(false);
  }catch{result.textContent='暂时无法读取版本';}
}
let lastView=null,navTarget=null;
const pageViews=new Map();
const editForms='#fee-proxy,#sale-form,#intake,#ticket-change,#ticket-completion-form,#customer-form,#movement-form,#inbound-form,#opening-form,#correction-form,#fee-new-report,#fee-report-edit,#fee-backfill,#source-form,#source-review-form,form[data-create],form[data-edit],#service-review-form,#knowledge-import';
function hasEdits(){
  return document.querySelector('#main form[data-edited]');
}
function followLink(event){
  const link=event.target.closest('a[href^="#"]');
  if(!link||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||
    link.target||!link.hash||link.hash===location.hash||link.classList.contains('skip'))return;
  if(hasEdits()&&!window.confirm('当前有未保存的内容，确定放弃并离开吗？')){
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if(link.closest('.customer-views')){
    event.preventDefault();
    if(lastView)lastView.y=0;
    history.replaceState(history.state,'',link.hash);
    render();
    return;
  }
  if(lastView)lastView.y=window.scrollY;
  navTarget=link.closest('.desktop-sidebar,.mobile-primary,.store-bar,#function-finder')?link.hash:null;
}
function clearSignedInTaskInputs(){
  pageViews.clear();
  Object.assign(state,{warehouses:[],models:[],customers:[],draft:null});
  navTarget=null;
  lastView=null;
  for(const key of ['agentText','agentRequest','serviceWorkbenchText','serviceWorkbenchRequest','workbenchTaskMode','workbenchHistory']){
    delete state[key];
  }
}
let renderVersion = 0;
const isMockMode=()=>typeof FrontendMock!=='undefined';
const canOpen = () => state.user?.permissions.includes('inventory.opening');
const storeTimeFormat = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'medium',timeStyle:'short'});
const stamp = value => value ? storeTimeFormat.format(new Date(value)) : '未知';
const localTime = value => value ? new Date(new Date(value).getTime()+8*3600000).toISOString().slice(0,16) : '';
function notify(message,success=false){
  const notice=$('#notice');
  notice.classList.toggle('saved',success);
  notice.setAttribute('role',success?'status':'alert');
  notice.innerHTML=`<button type="button" id="dismiss">关闭</button>${icon(success?'check':'warning')}<span>${esc(isMockMode()?'演示：'+message:message)}</span>`;
  notice.hidden=false;
  $('#dismiss').onclick=()=>notice.hidden=true;
}
async function api(path, method='GET', body){
  if(isMockMode())return FrontendMock.request(path,method,body);
  const headers={};
  if(method!=='GET'){
    if(state.user?.id)headers['X-Store-User']=state.user.id;
    const csrf=await fetch('/api/auth/csrf',{cache:'no-store',credentials:'same-origin'});
    if(!csrf.ok) throw new Error('暂时无法取得确认凭据，请稍后重试。');
    headers['X-CSRF-Token']=(await csrf.json()).csrf_token; headers['Content-Type']='application/json';
  }
  let response;
  try { response=await fetch('/api'+path,{method,headers,credentials:'same-origin',cache:'no-store',...(body!==undefined?{body:JSON.stringify(body)}:{})}); }
  catch { throw new Error('连接中断，提交结果尚未核验。请保留当前页面并按原操作核验。'); }
  let data=null;
  if(response.status!==204){
    try{data=await response.json();}
    catch{throw new Error('响应不完整，提交结果尚未核验。请按原操作核验，勿重新建立操作。');}
  }
  if(!response.ok){
    if(response.status===401) {state.user=null; delete state.serviceArchiveQuery;delete state.stockDirectoryQuery; clearSignedInTaskInputs(); location.hash='login';}
    const messages={503:'门店正在维护，请保留输入，稍后核对再提交。',401:'登录已失效或账号密码不正确，请重新登录。',403:'当前账号无权操作，或确认凭据已失效。',409:'数据或草稿已变化，请重新查询、预览并确认。',422:'输入不符合要求，请核对数量、时间、资料状态及留货依据。',429:'登录尝试过多，请在5分钟后重试。',404:'未找到对应资料或草稿。'};
    if(response.status===409&&data?.detail==='Account changed')messages[409]='登录账号已切换，请刷新页面。';
    if(response.status===409&&data?.detail==='Address already linked')messages[409]='该服务地址已关联另一位客户。本次未保存，请核对客户和地址。';
    if(response.status===409&&data?.detail==='Customer matches changed')messages[409]='客户资料已变化，本次未建单。请点击「重新匹配」后核对。';
    const needsOpening=response.status===422&&data?.detail==='Open this warehouse/model before recording stock events';
    if(needsOpening){
      messages[422]='该库房的这个型号尚未登记初始库存，请先到库存中心登记。';
    }
    if(path.startsWith('/sales')&&response.status===422){
      messages[422]=data.detail==='Quantity exceeds available stock'?'可售库存不足，请核对单内各型号的合计数量。':'请核对商品、数量、单价和库存登记情况。';
    }
    const billingHint=/^\/(billing|catalog\/customers|inventory\/suppliers|work-fees|stock-count|operations|sales)\b/.test(path)&&typeof data?.detail==='string'&&/[\u4e00-\u9fff]/.test(data.detail)?data.detail:null;
    throw Object.assign(new Error(billingHint||messages[response.status]||'服务暂时不可用，请按原操作核验。'),{status:response.status,billingHint,needsOpening});
  }
  return data;
}
const field=(label,name,value='',attrs='',type='text')=>`<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
const check=(text,name='confirmed')=>`<label class="check"><input type="checkbox" name="${name}" required><span>${text}</span></label>`;
function options(rows, selected, blank='请选择', enabledOnly=false){return `<option value="">${blank}</option>`+rows.filter(x=>!enabledOnly||x.enabled).map(x=>`<option value="${x.id}" ${x.id===selected?'selected':''}>${esc(x.name||x.display_name)}${x.code&&rows.filter(row=>row.name===x.name).length>1?' · 区分编号 '+esc(x.code):''}${x.enabled===false?'（已停用）':''}${x.phone?' · '+esc(x.phone):''}${x.address?' · '+esc(x.address):''}</option>`).join('');}
const select=(label,name,rows,selected='',enabledOnly=false)=>`<label class="field"><span>${label}</span><select name="${name}">${options(rows,selected,'请选择'+label,enabledOnly)}</select></label>`;
function metrics(value){return `<dl class="metrics">${[['实物在库','on_hand'],['已预留','reserved'],['可售','available']].map(([label,key])=>`<div><dt>${label}</dt><dd>${esc(value[key])}<small>台</small></dd></div>`).join('')}</dl>`;}
function bindStockSummary(form,preview){
  const fields=form.elements;
  if(isMockMode()||!fields.warehouse_id)return;
  const rows=[
    ['库房',fields.warehouse_id],['型号',fields.model_id],
    fields.on_hand?['原有库存',fields.on_hand]:['本次数量',fields.quantity],
    fields.t0?['开始记录时间',fields.t0]:['业务日期',fields.date]
  ];
  preview.insertAdjacentHTML('afterend',`<div class="draft-readback">
    <h3>${icon('clipboard')}当前填写</h3>
    <dl>${rows.map(([label])=>`<div><dt>${label}</dt><dd></dd></div>`).join('')}</dl>
  </div>`);
  const values=preview.nextElementSibling.querySelectorAll('dd');
  const sync=()=>rows.forEach(([,field],i)=>{
    const value=field.selectedOptions?field.selectedOptions[0]?.textContent:field.value.replace('T',' ');
    values[i].textContent=field.value?value:field.selectedOptions?'待选择':'待填写';
    values[i].classList.toggle('muted',!field.value);
  });
  form.addEventListener('input',sync);
  form.addEventListener('change',sync);
  sync();
}
function updateWorkspaceView(){
  const workspace=$('#workspace');
  if(!workspace)return;
  const mode=state.viewMode||(window.matchMedia('(min-width: 1000px)').matches?'desktop':'mobile');
  if(workspace.dataset.view!==mode){
    closeMenus();
    workspace.dataset.view=mode;
    $('#view-desktop').setAttribute('aria-pressed',String(mode==='desktop'));
    $('#view-mobile').setAttribute('aria-pressed',String(mode==='mobile'));
  }
  keepSidebarCurrentVisible();
}
function keepSidebarCurrentVisible(){
  const nav=$('.sidebar-organized>nav'),active=nav?.querySelector('[aria-current=page]');
  if(!active||!active.getClientRects().length)return;
  const container=nav.getBoundingClientRect(),link=active.getBoundingClientRect();
  if(link.bottom>container.bottom)nav.scrollTop+=link.bottom-container.bottom;
  else if(link.top<container.top)nav.scrollTop-=container.top-link.top;
}
function businessNavigation(navigation,current,title){
  const outbound=outboundEntry().slice(1);
  const active=current==='task'?'task-center':current==='movement'&&title==='客户要货'?'sales':!isMockMode()&&['ledger','count','correction'].includes(current)?'inventory':!isMockMode()&&current==='pending'?'task-center':current==='movement'?(['出库','普通出库','预留提货'].includes(title)?outbound:'reservations'):['sources','source','service-draft','service-detail','service-agent','service-task'].includes(current)&&!isMockMode()?'tickets':current==='work-fee'?'work-fees':current;
  const navIcons={home:'dashboard',pending:'tasks','service-search':'people','work-fees':'wallet',
    inventory:'stock',sales:'cart',inbound:'enter',[outbound]:'exit',reservations:'clock',statistics:'chart',knowledge:'book',ledger:'tasks',customers:'people'};
  const link=([page,label,symbol,permission,shortLabel])=>`<a href="#${page}" title="${label}" aria-label="${label}" ${active===page?'aria-current="page"':''}>${icon(navIcons[page]||symbol)}<span class="nav-label">${label}</span><span class="nav-short" aria-hidden="true">${shortLabel}</span></a>`;
  const groups=[{id:'daily',label:'日常工作',short:'日常',pages:['home','task-center','pending']},
    {id:'service',label:isMockMode()?'售后管理':hasPermission('work_fee.manage')?'客户与服务':'上门服务',short:'售后',
      pages:['service-search','tickets','repair-assistant','work-fees']},
    {id:'stock',label:'库存管理',short:'库存',pages:['inventory','inbound','sales',outbound,'reservations']},
    {id:'reports',label:'统计与核对',short:'统计',pages:['billing','business-report','statistics','ledger','correction']},
    {id:'setup',label:'资料与设置',short:'资料',pages:['knowledge','technicians','devices','catalog','customers','opening','deepseek-settings','settings']}];
  return groups.map(group=>{
    const rows=group.pages.map(page=>navigation.find(row=>row[0]===page)).filter(Boolean);
    if(!rows.length)return '';
    if(!isMockMode()){
      const items=rows.map(link).join('');
      if(group.id==='daily')return `<div data-nav-group="daily">${items}</div>`;
      return `<details data-nav-group="${group.id}" class="${group.pages.includes(active)?'is-current':''}">
        <summary>${group.label}${icon('chevron')}</summary><div class="nav-menu">${items}</div></details>`;
    }
    const caption=`<span class="nav-group-label">${group.label}</span><span class="nav-group-short" aria-hidden="true">${group.short}</span>`;
    const open=rows.some(row=>row[0]===active)||(state.sidebarOpen?.[group.id]??group.id!=='setup');
    return `<details class="sidebar-group" data-sidebar-group="${group.id}" ${open?'open':''}><summary>${caption}<span class="sidebar-caret" aria-hidden="true">›</span></summary>${rows.map(link).join('')}</details>`;
  }).join('');
}
function storeBar(links,preferences){
  const user=esc(state.user.username),initial=esc(Array.from(state.user.username)[0].toUpperCase());
  return `<div class="store-bar"><div class="store-bar-inner">
    <a href="#home" class="store-logo">${icon('shop')}门店助手</a>
    <nav class="store-nav" aria-label="业务导航">${links}</nav>
    <button type="button" class="store-search" data-open-finder aria-label="搜索功能" aria-haspopup="dialog">
      ${icon('search')}<span>搜索功能</span><kbd>Ctrl K</kbd></button>
    <details class="workbench-preferences">
      <summary aria-label="账户与显示"><span class="account-initial" aria-hidden="true">${initial}</span><span class="account-name">${user}</span>${icon('chevron')}</summary>
      <div class="account-panel">
        <div class="identity"><span class="account-initial" aria-hidden="true">${initial}</span>
          <div><strong>${user}</strong><small>当前已登录</small></div><button id="logout" type="button">退出登录</button>
        </div>
        ${preferences}
        <section id="version-info"><strong>版本与更新</strong><small></small><p aria-live="polite"></p><button type="button" hidden>检查更新</button></section>
      </div>
    </details>
  </div></div>
  <dialog id="function-finder" aria-labelledby="finder-title">
    <div class="finder-heading"><h2 id="finder-title">全部功能</h2><button aria-label="关闭" type="button">${icon('close')}</button></div>
    <label>${icon('search')}<input type="search" autocomplete="off" aria-label="搜索功能" placeholder="搜索功能，如留货、工费"></label>
    <div class="finder-list"></div><p role="status" hidden>没有找到匹配的功能，试试更短的关键词。</p>
  </dialog>`;
}

function closeMenus(except=null){
  document.querySelectorAll('.store-bar details[open]').forEach(menu=>{
    if(!menu.contains(except))menu.open=false;
  });
}

function bindStoreBar(){
  const finder=$('#function-finder');
  if(!finder)return;
  const input=finder.querySelector('input'),list=finder.querySelector('.finder-list');
  const visible=()=>[...list.querySelectorAll('a:not([hidden])')];
  input.oninput=()=>{
    const key=input.value.trim().toLowerCase();
    for(const section of list.children){
      section.querySelectorAll('a').forEach(a=>{
        a.hidden=!(section.firstElementChild.textContent+a.title).toLowerCase().includes(key);
      });
      section.hidden=!section.querySelector('a:not([hidden])');
    }
    finder.querySelector('[role=status]').hidden=!!visible().length;
    list.scrollTop=0;
  };
  function open(event){
    closeMenus();
    input.value='';
    list.replaceChildren();
    for(const group of document.querySelectorAll('.store-nav [data-nav-group]')){
      const section=document.createElement('section'),title=document.createElement('h3');
      title.textContent=group.querySelector('summary')?.textContent||'日常工作';
      section.append(title);
      group.querySelectorAll('a').forEach(link=>section.append(link.cloneNode(true)));
      list.append(section);
    }
    input.oninput();
    finder.showModal();
    if(event.currentTarget.classList.contains('store-search'))input.focus();
    else finder.querySelector('button').focus();
    finder.scrollTop=0;
    list.scrollTop=0;
  }
  document.querySelectorAll('[data-open-finder]').forEach(btn=>btn.onclick=open);
  finder.onclick=e=>{
    if(e.target.closest('button')||(!e.defaultPrevented&&e.target.closest('a')))finder.close();
  };
  finder.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Enter'&&e.target===input){e.preventDefault();visible()[0]?.click();return;}
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();
    const links=[input,...visible()];
    links[(links.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)+links.length)%links.length].focus();
  };
}

function storeKeydown(event){
  if(event.defaultPrevented||event.isComposing||document.querySelector('dialog[open]'))return;
  if((event.ctrlKey||event.metaKey)&&event.key?.toLowerCase()==='k'&&$('.store-search')){
    event.preventDefault();$('.store-search').click();return;
  }
  if(event.key==='Escape'){
    const menu=$('.store-bar details[open]');
    if(menu){menu.open=false;menu.querySelector('summary').focus();}
  }
}

const pageTones={default:'青灰',blue:'雾蓝',green:'薄荷',sand:'燕麦',lilac:'藤紫'};

const pageToneKey='store-service-page-tone';
function savedPageTone(){
  try{
    const tone=window.localStorage.getItem(pageToneKey);
    if(Object.hasOwn(pageTones,tone))return tone;
  }catch{}
  return 'default';
}
function bindPageTone(){
  const picker=$('#workspace-tone');
  if(!picker)return;
  const saved=savedPageTone();
  if(picker.tagName==='SELECT')picker.value=saved;
  else picker.querySelector(`input[value="${saved}"]`).checked=true;
  document.documentElement.dataset.pageTone=saved;
  picker.onchange=event=>{
    const tone=event.target.value;
    document.documentElement.dataset.pageTone=tone;
    try{window.localStorage.setItem(pageToneKey,tone);}catch{}
  };
}

// Native history entries keep their parent across back, forward and refresh.
function trackPage(event){
  const actor=state.user.id;
  const saved=history.state?.storeView;
  if(!saved||saved.actor!==actor){
    const old=event?.oldURL&&new URL(event.oldURL);
    const from=location.hash!==navTarget&&old&&lastView&&lastView.actor===actor&&old.origin===location.origin&&
      old.pathname===location.pathname&&old.hash!=='#login'
      ?{hash:old.hash||'#home',label:lastView.label}:null;
    history.replaceState({storeView:{actor,from,key:crypto.randomUUID()}},'');
  }
  navTarget=null;
  // A manual page change keeps the existing viewer and does not call shell again.
  if(lastView?.actor!==actor)lastView=null;
}

function sectionScene(page,params){
  if(page==='home')return '<span class="section-scene home" aria-hidden="true"></span>';
  const scene={
    'task-center':'activity',task:'activity','service-task':'activity',pending:'activity',
    'service-search':'customers','service-detail':'customers',tickets:'service',
    'repair-assistant':'service',knowledge:'service','work-fees':'fees','work-fee':'fees',
    billing:params.get('view')==='workers'?'fees':'report','business-report':'report',
    'inbound-statistics':'report',statistics:'report',catalog:'settings',technicians:'settings',
    'deepseek-settings':'settings',devices:'settings',sources:'settings',source:'settings','service-draft':'service'
  };
  const name=Object.hasOwn(scene,page)?scene[page]:'stock';
  return `<svg class="section-scene" aria-hidden="true" viewBox="0 0 310 80" preserveAspectRatio="xMaxYMid meet"><use href="/web/assets/section-scenes.svg#${name}"/></svg>`;
}
function shell(title,subtitle,content,action='',secondary=false){
  const permissions=state.user.permissions,current=location.hash.slice(1).split('?')[0]||'home';
  const workspacePermission=hasPermission('inventory.read')?'inventory.read':'service.read';
  const navigation=[...(!isMockMode()&&permissions.some(item=>['work_fee.manage','work_fee.report'].includes(item))?[['work-fees',hasPermission('work_fee.manage')?'工费账本':'我的工费','clipboard',hasPermission('work_fee.manage')?'work_fee.manage':'work_fee.report','工费']]:[]),...(!isMockMode()?[['billing','账务对账','wallet','work_fee.manage','对账'],['home','工作台','home',workspacePermission,'工作'],['deepseek-settings','DeepSeek设置','settings','account.manage','模型'],['service-search','客户管理','file','work_fee.manage','客户'],['repair-assistant','维修辅助','wrench','repair.answer','维修']]:[]),...(isMockMode()?[['home','工作台','home',workspacePermission,'工作'],['service-search','售后档案','file','service.read','售后'],['repair-assistant','维修辅助','wrench','repair.query','维修'],['settings','资料与设置','settings','inventory.read','设置']]:[]),['inventory',isMockMode()?'库存查询':'库存中心','box','inventory.read','库存'],['reservations','留货管理','box','inventory.read','留货'],['ledger','库存流水','file','inventory.read','流水'],['pending','待核对草稿','clipboard',permissions.find(x=>['inventory.inbound','inventory.outbound','reservation.confirm','reservation.cancel','reservation.pickup','inventory.opening',...(isMockMode()?['service.draft']:['inventory.read'])].includes(x)),'草稿'],['statistics','进货统计','file','inventory.read','统计'],['correction','原单更正','settings','inventory.correct','更正'],['inbound','登记入库','plus','inventory.inbound','入库'],...(!isMockMode()&&outboundEntry()?[ [outboundEntry().slice(1),'出库','box',hasPermission('inventory.outbound')?'inventory.outbound':'reservation.pickup','出库'] ]:[]),['customers','客户资料','file','reservation.confirm','客户'],['catalog','库房与型号','settings','inventory.opening','资料'],['opening','登记初始库存','settings','inventory.opening','初始库存']].filter(row=>permissions.includes(row[3])&&(isMockMode()||!['pending','customers','ledger','correction'].includes(row[0])&&!(row[0]==='statistics'&&state.user.roles?.includes('owner'))));
  if(!isMockMode()&&hasPermission('work_fee.manage'))navigation.push(['sales','客户要货','clipboard','work_fee.manage','要货']);
  if(!isMockMode()&&hasPermission('account.manage'))navigation.push(['devices','设备与连接','settings','account.manage','设备'],['technicians','师傅账号','people','account.manage','师傅']);
  if(!isMockMode()&&permissions.includes(workspacePermission))navigation.push(['task-center','业务中心','tasks',workspacePermission,'业务']);
  if(!isMockMode()&&permissions.includes('service.read')&&permissions.some(p=>['work_fee.manage','work_fee.report'].includes(p)))
    navigation.push(['tickets',hasPermission('work_fee.manage')?'服务工单':'我的工单','clipboard','service.read','工单']);
  if(!isMockMode()&&permissions.includes('knowledge.read'))navigation.push(['knowledge','维修知识库','file','knowledge.read','资料']);
  if(!isMockMode()&&state.user.roles?.includes('owner'))navigation.push(['business-report','经营报表','chart','work_fee.manage','经营']);
  const params=new URLSearchParams(location.hash.split('?')[1]);
  const draftSource=current==='service-draft'&&!isMockMode()?params.get('source'):null;
  const returnTargets={
    tickets:location.hash.includes('?')?['tickets','工单列表']:['home','工作台'],
    inventory:['home','工作台'],customers:['service-search','全部客户'],
    'service-search':(params.has('customer')||params.has('contact'))?['service-search','全部客户']:['home','工作台'],
    knowledge:params.has('id')?['knowledge','资料版本']:['home','工作台'],
    source:['sources','我的来源'],sources:['tickets','工单列表'],
    'service-draft':isMockMode()?['pending','待核对']:draftSource?['source?id='+encodeURIComponent(draftSource),'来源原件']:['sources','我的来源'],
    'service-detail':['tickets','工单列表'],'service-agent':['home','工作台'],'service-task':['task-center?kind=service','业务中心'],'work-fee':['work-fees',hasPermission('work_fee.manage')?'工费账本':'我的工费'],'work-fees':['home','工作台'],technicians:['work-fees','工费账本'],
    'repair-assistant':['home','工作台'],settings:['home','工作台'],
    'task-center':['home','工作台'],task:['home','工作台'],'deepseek-settings':['home','工作台'],billing:['home','工作台'],'business-report':['home','工作台'],
  };
  const [returnPath,returnLabel]=Object.hasOwn(returnTargets,current)?returnTargets[current]:['inventory','库存'];
  const from=history.state?.storeView?.from;
  const label=title;
  const key=history.state?.storeView?.key;
  const view=pageViews.get(key)||{actor:state.user.id,label,y:0};
  if(key){
    pageViews.set(key,view);
    if(pageViews.size>40)pageViews.delete(pageViews.keys().next().value);
  }
  lastView=view;
  view.label=label;
  const primary=current==='home'||(current==='service-search'&&!params.has('customer')&&!params.has('contact')&&params.get('view')!=='history')||
    (!location.hash.includes('?')&&navigation.some(row=>row[0]===current)&&current!=='customers');
  const showBack=current!=='home'&&(!primary||!!from);
  const returnLink=`<a class="page-back" href="${esc(from?.hash||'#'+returnPath)}">${icon('back')}返回${esc(from?.label||returnLabel)}</a>`;
  const mobileLinks=isMockMode()?[['pending','待核对','clipboard'],['service-search','售后','file'],...(hasPermission('inventory.read')?[['inventory','库存','box']]:[])]:
    state.user.roles?.includes('owner')?[['tickets','服务工单','clipboard'],['work-fees','工费账本','wallet'],['business-report','经营报表','chart']]:
    [['tickets','我的工单','tasks'],['repair-assistant','维修辅助','wrench'],['work-fees','我的工费','wallet']];
  const formal=!isMockMode();
  const mobileNav=secondary&&!primary?'':`<nav class="mobile-primary" aria-label="手机主导航">${[['home','工作台','home'],...mobileLinks].map(([route,label,symbol])=>`<a href="#${route}" ${current===route?'aria-current="page"':''}>${icon(symbol)}<span>${label}</span></a>`).join('')}${formal?`<button type="button" data-open-finder aria-haspopup="dialog">${icon('grid')}<span>全部</span></button>`:''}</nav>`;
  const identity=`<div class="identity"><small>${esc(state.user.username)} · 当前已登录</small><button id="logout" type="button">退出登录</button></div>`;
  const tonePicker=formal?`<fieldset id="workspace-tone"><legend>页面背景</legend>
    <div>${Object.entries(pageTones).map(([value,label])=>`<label><input type="radio" name="page-tone" value="${value}"><span>${label}</span></label>`).join('')}</div>
  </fieldset>`:`<label class="workspace-tone"><span>背景</span><select id="workspace-tone" data-native-select>${Object.entries(pageTones).map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label>`;
  const preferences=`${tonePicker}${formal?'<strong class="mode-title" aria-hidden="true">页面模式</strong>':''}<div class="view-switch" role="group" aria-label="页面模式"><button id="view-desktop" type="button">电脑端</button><button id="view-mobile" type="button">手机端</button></div>`;
  const links=businessNavigation(navigation,current,title);
  const sidebar=formal?'':`<aside class="desktop-sidebar material-ink sidebar-organized" aria-label="电脑端导航"><a class="workspace-brand" href="#home">门店助手<small>售后与库存协作</small></a><p class="sidebar-label">门店工作区</p><nav aria-label="业务导航">${links}</nav><div class="sidebar-foot"><strong>${esc(state.user.username)}</strong><span>本机审核环境</span></div></aside>`;
  const home=formal&&current==='home';
  const toolbar=formal?storeBar(links,preferences):`<div class="workspace-toolbar"><span class="workspace-location">门店工作区 / ${esc(title)}</span>${preferences}</div>`;
  $('#app').innerHTML=`<div class="workspace${formal?' store-shell':''}" id="workspace">${sidebar}<div class="shell">${toolbar}
    <header class="top material-ink"><div class="bar"><div>${showBack?returnLink:''}<h1>${title}</h1>${home?`<p>${subtitle}</p>`:''}</div>${formal?sectionScene(current,params):''}${action}</div>${home?'':`<p>${subtitle}</p>`}${formal?'':identity}</header>
    <main id="main" class="content">${content}</main>${mobileNav}
    <footer class="page-footer">${isMockMode()?'前端演示 · 全部虚构数据 · 不写入真实台账':'本机开发验证 · 请使用明确标注的样例，不录入真实客户资料'}</footer></div></div>`;
  if(formal)bindStoreBar();
  const main=$('#main');
  if(main){
    main.viewState=view;
    main.addEventListener('reset',event=>{delete event.target.dataset.edited;});
    main.addEventListener('input',event=>{
      const form=event.target.closest(editForms);
      if(form&&event.target.name!=='confirmed')form.dataset.edited='1';
    });
  }
  const back=$('.top .page-back');
  if(back)back.onclick=event=>{
    if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    if(from){
      history.go(-1-(history.state?.manualSteps||0));
    }else{
      history.replaceState(null,'',back.hash);
      render();
    }
  };
  bindPageTone();
  document.querySelectorAll('details[data-sidebar-group]').forEach(group=>{group.ontoggle=()=>{state.sidebarOpen||={};state.sidebarOpen[group.dataset.sidebarGroup]=group.open;};});
  updateWorkspaceView();
  $('#view-desktop').onclick=()=>{state.viewMode='desktop';updateWorkspaceView();};
  $('#view-mobile').onclick=()=>{state.viewMode='mobile';updateWorkspaceView();};

  window.scrollTo(0,0);
  bindVersionMenu();
  $('#logout').onclick=async()=>{try{await api('/auth/logout','POST');state.user=null;delete state.serviceArchiveQuery;delete state.stockDirectoryQuery;clearSignedInTaskInputs();location.hash='login';}catch(error){notify(error.message);}};
}
function loginPage(){
  document.documentElement.dataset.pageTone=savedPageTone();
  $('#app').innerHTML=`<main class="login" id="main">
    <header class="top material-ink">
      <p>门店内部协作</p><h1>${icon('shop')}门店助手</h1><p>登录后，核对每一笔库存起点。</p>
      ${icon('login-store')}
    </header>
    <section class="panel"><h2>登录</h2>
      <form id="login-form" class="fields">
        ${field('账号','username','','required autocomplete="username" maxlength="64"')}
        ${field('密码','password','','required autocomplete="current-password" maxlength="256"','password')}
        <button class="primary" type="submit">登录门店助手${icon('arrow')}</button>
        <p class="muted">${isMockMode()?'仅演示：账号demo-owner，口令demo。请勿输入真实密码。':'每人使用独立账号。首次负责人由本机初始化，当前没有默认密码。'}</p>
      </form>
    </section>
  </main>`;
  if(!isMockMode()){
    $('#login-form').insertAdjacentHTML('afterend',`<details class="security-help"><summary>忘记密码？</summary>
      <p>师傅请联系老板，在「师傅账号」中重置。</p>
      <p>老板请在已安装的门店电脑打开 Windows 开始菜单 → 门店助手 → 恢复老板密码，使用管理员权限和预先保存的恢复码。</p></details>`);
    try{
      if(sessionStorage.getItem('password-updated')){
        sessionStorage.removeItem('password-updated');
        $('#login-form').insertAdjacentHTML('beforebegin','<p class="state" role="status">密码已修改，请用新密码重新登录。</p>');
      }
    }catch{/* Login works without storage. */}
    window.StoreLAN?.profiles();
  }
  $('#login-form').onsubmit=async event=>{event.preventDefault();const form=event.target;const button=form.querySelector('button');button.disabled=true;try{const result=await api('/auth/login','POST',Object.fromEntries(new FormData(form)));form.reset();state.user=result.pairing?await window.StoreLAN.pair(result.pairing):result;location.hash='home';}catch(error){notify(error.message);}finally{button.disabled=false;}};
}
async function loadCatalog(){[state.warehouses,state.models]=await Promise.all([api('/catalog/warehouses'),api('/catalog/models')]);}
function reservationRow(row={}){return `<div class="reservation">${select('客户','customer_id',state.customers,row.customer_id)}${field('还没提走的数量','remaining_quantity',row.remaining_quantity??'','min="1" step="1" required','number')}${field('留货依据','reservation_basis',row.basis_note||'','required maxlength="1000"')}<button type="button" data-remove>移除此项</button></div>`;}
function openingParams(form){const values=new FormData(form);return {warehouse_id:values.get('warehouse_id')||null,model_id:values.get('model_id')||null,t0:values.get('t0')?values.get('t0')+':00+08:00':null,on_hand:values.get('on_hand')===''?null:Number(values.get('on_hand')),basis_note:values.get('basis_note'),opening_reservations:[...form.querySelectorAll('.reservation')].map(row=>({customer_id:row.querySelector('[name=customer_id]').value,remaining_quantity:Number(row.querySelector('[name=remaining_quantity]').value),basis_note:row.querySelector('[name=reservation_basis]').value}))};}
function receiptPanel(receipt){
  const resume=history.state?.storeView?.from?.hash?.split('?')[0]==='#inbound';
  return `<div class="state success"><strong>${isMockMode()?'模拟登记完成':'初始库存已登记'}</strong><p>${isMockMode()?'前端模拟回执，未写入真实台账。':'这是后端保存的正式回执。'}原有库存不计入进货统计。</p></div>${metrics(receipt.balance)}<p class="muted">开始记录时间：${stamp(receipt.t0)}（北京时间）<br>登记时间：${stamp(receipt.registered_at)}</p><div class="receipt-id">原单：${esc(receipt.business_id)}<br>操作：${esc(receipt.operation_id)}<br>操作者：${esc(receipt.actor_id)}</div><div class="actions">${resume?'<button class="primary" type="button" id="resume-inbound">继续本次入库</button>':'<a href="#inventory" class="button primary">查询库存</a>'}<a href="#opening" class="button">继续登记</a></div>`;}
async function openingPage(params){
  if(!canOpen())throw new Error('只有获授权负责人可登记初始库存。');
  const route=location.hash;
  const [customers,draft]=await Promise.all([api('/catalog/customers'),
    params.get('draft')?api('/drafts/'+encodeURIComponent(params.get('draft'))):null,loadCatalog()]);
  if(route!==location.hash)return;
  state.customers=customers;state.draft=draft;
  const item=state.draft;const value=item?.parameters||{warehouse_id:params.get('warehouse'),model_id:params.get('model')};
  shell('登记初始库存','每个库房和型号分别登记，原有库存不计入进货统计',`<div class="grid opening-grid"><section class="panel"><p class="step">01 / 核对库存</p><h2>原有库存与留货</h2><form id="opening-form" class="fields"><div class="grid two">${select('库房','warehouse_id',state.warehouses,value.warehouse_id,true)}${select('型号','model_id',state.models,value.model_id,true)}</div>${field('开始记录时间（北京时间，补录时可修改）','t0',localTime(item ? value.t0 : new Date()),'','datetime-local')}${field('原有库存（含留给客户但未提走的货）','on_hand',value.on_hand??'','min="0" step="1"','number')}${field('盘点依据与备注（选填）','basis_note',value.basis_note||'','maxlength="1000"')}<div><div class="section-head"><h3>已给客户留货</h3><button type="button" id="add-reservation">${icon('plus')}添加</button></div><p class="muted">只填开始记录时客户还没提走的数量。</p><div id="reservations">${(value.opening_reservations||[]).map(reservationRow).join('')}</div><a href="#customers">登记或核对客户资料</a></div><button class="primary" id="save-draft">保存草稿并预览</button></form></section><aside class="panel"><p class="step">02 / 人工确认</p><h2>库存预览</h2><div id="preview"><div class="state">填写并保存草稿后，${isMockMode()?'由前端模拟':'由后端计算'}在库、预留和可售。预览不会锁定库存。</div></div></aside></div>`,'',true);
  const form=$('#opening-form');let dirty=false;
  bindStockSummary(form,$('#preview'));
  $('#preview').addEventListener('click',event=>{
    if(event.target.closest('#resume-inbound'))history.back();
  });
  const markDirty=()=>{
    dirty=true;
    if(state.draft)$('#preview').innerHTML='<div class="state warning">内容已修改，请重新保存并核对预览。旧版确认不能使用。</div>';
  };
  form.addEventListener('input',markDirty);form.addEventListener('change',markDirty);
  $('#add-reservation').onclick=()=>{$('#reservations').insertAdjacentHTML('beforeend',reservationRow());markDirty();};
  $('#reservations').onclick=event=>{if(event.target.closest('[data-remove]')){event.target.closest('.reservation').remove();markDirty();}};
  const showPreview=async()=>{
    const row=state.draft;if(!row)return;
    if(row.state==='succeeded'){const operation=await api('/operations/'+row.operation_id);$('#preview').innerHTML=receiptPanel(operation.result);form.querySelectorAll('input,select,button').forEach(x=>x.disabled=true);return;}
    if(!row.preview){
      const labels={review_required:'补充说明后重新核对',warehouse_id:'库房',model_id:'型号',t0:'开始记录时间',on_hand:'实物数量'};
      const missing=row.missing_fields.filter(key=>key!=='basis_note').map(key=>labels[key]||key);
      const message=missing.length?'草稿已保存，尚缺：'+missing.join('、')+'。补齐后重新预览。':'备注可留空，请点击「保存草稿并预览」重新核对库存。';
      $('#preview').innerHTML='<div class="state warning">'+esc(message)+'</div>';
      return;
    }
    $('#preview').innerHTML=`<div class="state">草稿第${row.version}版 · 尚未登记初始库存</div>${metrics(row.preview)}<p><strong>${esc(state.warehouses.find(x=>x.id===row.parameters.warehouse_id)?.name)} · ${esc(state.models.find(x=>x.id===row.parameters.model_id)?.name)}</strong></p><p class="muted">开始记录时间：${stamp(row.parameters.t0)}（北京时间）<br>留货${row.parameters.opening_reservations.length}笔，原有库存不计入进货统计。</p><form id="confirm-form">${check('我已核对开始记录时间、原有库存和客户留货。')}<button class="primary" type="submit">确认登记初始库存</button></form><div class="actions"><button type="button" id="verify-operation">按原操作核验结果</button></div>`;
    const verify=async()=>{const result=await api('/operations/'+row.operation_id);if(result.state==='succeeded'){state.draft.state='succeeded';await showPreview();}else {notify(result.state==='pending'?'此操作仍待人工确认，尚无已提交回执。':'旧操作已失效，请重新保存并预览。'); if(result.state==='pending')$('#confirm-form button').disabled=false;}};
    $('#verify-operation').onclick=()=>verify().catch(error=>notify(error.message));
    $('#confirm-form').onsubmit=async event=>{event.preventDefault();if(dirty)return notify('内容有修改，请重新保存草稿。');const button=event.target.querySelector('button');button.disabled=true;try{const result=await FormState.freezeWhile(form,()=>api('/operations/'+row.operation_id+'/confirm','POST',{draft_id:row.id,draft_version:row.version,parameters:row.parameters}));if(!form.isConnected)return;state.draft.state='succeeded';$('#preview').innerHTML=receiptPanel(result);form.querySelectorAll('input,select,button').forEach(x=>x.disabled=true);}catch(error){notify(error.message);button.disabled=true;}};
  };
  form.onsubmit=async event=>{event.preventDefault();const button=$('#save-draft');button.disabled=true;try{const body={parameters:openingParams(form)};const saved=await FormState.freezeWhile(form,()=>state.draft?api('/drafts/'+state.draft.id,'PATCH',{...body,expected_version:state.draft.version}):api('/drafts','POST',{...body,kind:'inventory_opening'}));if(!form.isConnected)return;state.draft=saved;if(typeof window!=='undefined')window.StoreLAN?.onSaved(form);delete form.dataset.edited;history.replaceState(history.state,'','#opening?draft='+state.draft.id);dirty=false;await showPreview();}catch(error){notify(error.message);}finally{button.disabled=false;}};
  await showPreview();
}
async function catalogPage(){
  if(!canOpen())throw new Error('只有获授权负责人可维护基础资料。');
  await loadCatalog();
  const build=(kind,title,rows)=>`<section class="panel"><h2>${icon(kind==='warehouses'?'stock':'box')}${title}</h2><form data-create="${kind}" class="fields">${field(kind==='warehouses'?'库房名称':'型号名称','name','','required maxlength="100"')}${kind==='models'?field('经核实别名（用逗号分隔）','aliases'):''}${check('我已核对资料，确认登记。')}<button class="primary">登记${title}</button></form><h3 class="section-note">已登记${title}<small>启用 <strong>${rows.filter(row=>row.enabled).length}</strong> / 共 ${rows.length}</small></h3>${rows.map(row=>`<details><summary>${esc(row.name)}${kind==='warehouses'&&rows.filter(other=>other.name===row.name).length>1?'<span class="receipt-id">区分编号：'+esc(row.code)+'</span>':''} <span class="badge">${row.enabled?'启用':'停用'} · V${row.version}</span></summary><form data-edit="${kind}" data-id="${row.id}" data-version="${row.version}" class="fields">${field(kind==='warehouses'?'库房名称':'型号名称','name',row.name,'required maxlength="100"')}${kind==='models'?field('经核实别名','aliases',row.aliases.join(', ')):''}<label class="check"><input type="checkbox" name="enabled" ${row.enabled?'checked':''}><span>启用（停用后保留已有台账）</span></label>${check('我已核对，确认保存此次变更。')}<button>确认保存</button></form></details>`).join('')||'<p class="muted">尚未登记。</p>'}</section>`;
  shell('库房与型号','库房只需填写一个名称；同一库房可存放多个型号',`<div class="state">先登记库房和型号，再分别核对各型号的库存起点。客户统一在此登记：<a class="button" href="#customers">客户资料</a></div><div class="grid catalog-grid">${build('warehouses','库房',state.warehouses)}${build('models','型号',state.models)}</div>`,'',true);
  document.querySelectorAll('[data-create],[data-edit]').forEach(form=>form.onsubmit=async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(form));data.confirmed=true;if('aliases'in data)data.aliases=data.aliases.split(/[,，]/).map(x=>x.trim()).filter(Boolean);if(form.dataset.edit){data.enabled=form.elements.enabled.checked;data.expected_version=Number(form.dataset.version);}try{await FormState.freezeWhile(form,()=>api('/catalog/'+(form.dataset.create||form.dataset.edit)+(form.dataset.id?'/'+form.dataset.id:''),form.dataset.edit?'PATCH':'POST',data));await render();notify(isMockMode()?'模拟资料已保存，修订仅在当前页面内存保留。':'资料已保存，修订记录由后端保留。');}catch(error){notify(error.message);}});
}
async function render(event){
  const version=++renderVersion;$('#notice').hidden=true;
  // 快速切换不闪烁，较慢的请求保留导航栏，避免继续点击旧页面。
  const previous=event?.type==='hashchange'&&!isMockMode()&&$('#main');
  let loading;
  const delay=previous&&setTimeout(()=>{
    if(version!==renderVersion||!previous.isConnected)return;
    loading=document.createElement('div');
    loading.className='route-loading';
    loading.setAttribute('role','status');
    loading.innerHTML='<div>正在加载…<i></i><i></i><i></i></div>';
    previous.after(loading);
  },200);
  try{
    if(!state.user){try{state.user=await api('/auth/me');}catch{loginPage();return;}}
    if(version!==renderVersion)return;
    if(location.hash.split('?')[0]==='#reconciliation')history.replaceState(history.state,'','#inventory?checks=1');
    trackPage(event);
    const [page,query='']=location.hash.slice(1).split('?');
    if(page==='login'){history.replaceState(null,'','#home');return render();}
    if(!isMockMode()&&page==='service-search'&&(new URLSearchParams(query).get('view')==='history'||hasPermission('work_fee.report')&&!hasPermission('work_fee.manage'))){
      history.replaceState(history.state,'','#tickets?view=history');
      return render();
    }
    if(!isMockMode()&&page==='customers'){history.replaceState(history.state,'','#service-search');return render();}
    if(!isMockMode()&&page==='service-agent')location.replace('#task-center?kind=service');
    else if(!isMockMode()&&page==='service-task')await serviceTaskPage(new URLSearchParams(query));
    else if(!isMockMode()&&page==='knowledge')await knowledgePage(new URLSearchParams(query),event?.type==='hashchange');
    else if(!isMockMode()&&page==='repair-assistant')await repairAssistantPage();
    else if(!isMockMode()&&page==='task-center')await taskCenterPage();
    else if(!isMockMode()&&page==='tickets')await ticketsPage(new URLSearchParams(query));
    else if(!isMockMode()&&page==='business-report')await businessReportPage(new URLSearchParams(query));
    else if(!isMockMode()&&page==='billing')await billingPage();
    else if(!isMockMode()&&page==='devices')await window.StoreLAN.page();
    else if(!isMockMode()&&page==='sources')await sourcesPage(new URLSearchParams(query));else if(!isMockMode()&&page==='source')await sourcePage(new URLSearchParams(query));else if(!isMockMode()&&page==='service-draft')await sourceDraftReviewPage(new URLSearchParams(query));else if(!isMockMode()&&page==='service-search')await archiveSearchPage();else if(!isMockMode()&&page==='service-detail')await archiveHistoryPage(new URLSearchParams(query));else if(!isMockMode()&&page==='work-fees')await workFeesPage();else if(!isMockMode()&&page==='technicians')await technicianAccountsPage();else if(!isMockMode()&&page==='work-fee')await workFeePage(new URLSearchParams(query));else if(!isMockMode()&&page==='deepseek-settings')await agentSettingsPage();else if(!isMockMode()&&page==='task'&&hasPermission('inventory.read'))await agentTaskPage(new URLSearchParams(query));else if(!isMockMode()&&(!page||page==='home'))await agentHomePage();else if(isMockMode()&&(!page||page==='home'))await homePage();else if(isMockMode()&&page==='service-draft')await serviceDraftPage(new URLSearchParams(query));else if(isMockMode()&&page==='service-search')await serviceSearchPage(new URLSearchParams(query));else if(isMockMode()&&page==='service-detail')await serviceDetailPage(new URLSearchParams(query));else if(isMockMode()&&page==='repair-assistant')await repairPage(new URLSearchParams(query));else if(isMockMode()&&page==='settings')await settingsPage();else if(!hasPermission('inventory.read')&&!(isMockMode()&&page==='pending')){
      history.replaceState(history.state,'','#home');
      return render();
    }else if(page==='reserved-pickup')await reservationsPage(new URLSearchParams(query));else if(page==='inbound-statistics')await statisticsPage();else if(page==='statistics')await statisticsPage(!isMockMode()&&state.user.roles?.includes('owner'));else if(page==='correction')await correctionPage(new URLSearchParams(query));else if(page==='opening')await openingPage(new URLSearchParams(query));else if(page==='catalog')await catalogPage();else if(page==='inbound')await inboundPage(new URLSearchParams(query));else if(page==='pending')await pendingPage();else if(page==='sales'&&!isMockMode())await salesPage(new URLSearchParams(query));else if(page==='movement')await movementPage(new URLSearchParams(query));else if(page==='reservations')await reservationsPage(new URLSearchParams(query));else if(page==='customers')await customerPage();else if(page==='count')await stockCountPage(new URLSearchParams(query));else if(page==='ledger')await ledgerPage(new URLSearchParams(query));else await inventoryPage();
  }catch(error){if(state.user){shell('页面暂时不可用',isMockMode()?'请核对权限或演示场景':'请核对权限或服务连接',`<section class="panel"><p>${esc(error.message)}</p><div class="actions"><button id="retry-page">重试当前页面</button><a class="button" href="#home">回工作台</a></div></section>`,'',true);$('#retry-page').onclick=render;}notify(error.message);}
  finally{
    if(delay)clearTimeout(delay);
    loading?.remove();
  }
  if(version!==renderVersion)return;
  if(typeof FrontendPickers!=='undefined')FrontendPickers.refresh();
  if(!isMockMode())window.StoreLAN?.visit();
  if(lastView?.y)window.scrollTo(0,lastView.y);
}
if(typeof module!=='undefined')module.exports={api};
else {
  document.addEventListener('click',followLink,true);
  document.addEventListener('click',event=>{
    if(lastView&&event.target.closest('#main button'))lastView.y=window.scrollY;
  },true);
  // 有些手机浏览器弹出键盘时只缩小可视区域，布局高度保持原值。
  window.visualViewport?.addEventListener('resize',()=>{
    const viewport=window.visualViewport,root=document.documentElement;
    const inset=window.innerHeight-viewport.height;
    const keyboard=viewport.scale===1&&inset>120;
    root.classList.toggle('keyboard-open',keyboard);
    if(keyboard)root.style.setProperty('--keyboard-inset',Math.round(inset)+'px');
    else root.style.removeProperty('--keyboard-inset');
  });
  document.addEventListener('click',event=>closeMenus(event.target.closest('a')?null:event.target));
  document.addEventListener('focusin',event=>closeMenus(event.target));
  document.addEventListener('keydown',storeKeydown);
  window.addEventListener('beforeunload',event=>{
    if(hasEdits()){event.preventDefault();event.returnValue=true;}
  });
  $('.skip').onclick=event=>{event.preventDefault();const main=$('#main');if(main){main.setAttribute('tabindex','-1');main.focus();}};
  window.addEventListener('hashchange',render);window.addEventListener('resize',updateWorkspaceView);render();
}
