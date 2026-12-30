'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync(require.resolve('../app/web/index.html'),'utf8');
const sources=[...html.matchAll(/<script defer src="\/web\/([^"]+)"/g)].map(match=>fs.readFileSync(require.resolve('../app/web/'+match[1]),'utf8')).join('\n');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('库存趋势切换日期时停止监听已移除的图表',()=>{
  const dom=new JSDOM('<section></section>');
  const panel=dom.window.document.querySelector('section');
  let resize,disconnected=false;
  const context=vm.createContext({icon:()=>'',ResizeObserver:class {
    constructor(callback){resize=()=>callback([],this);}
    observe(){}
    disconnect(){disconnected=true;}
  }});
  vm.runInContext(fs.readFileSync(require.resolve('../app/web/business-report.js'),'utf8'),context);
  const day={start:'2026-12-01',end:'2026-12-01',inbound:1,total_out:0};
  context.renderHomeTrend(panel,{current:{...day,days:1,metrics:day},details:{stock:[],trend:[day]}});
  Object.defineProperty(panel.querySelector('.br-chart'),'clientWidth',{value:500});
  resize();
  assert.equal(disconnected,false);
  panel.textContent='正在读取趋势…';
  resize();
  assert.equal(disconnected,true);
  assert.equal(panel.textContent,'正在读取趋势…');
  dom.window.close();
});
const clone=value=>JSON.parse(JSON.stringify(value));
const quantities={on_hand:10,reserved:3,available:7};
const taskSeed=()=>({id:'task-1',text:'样例入库两台',version:2,state:'awaiting_confirmation',question:'',updated_at:'2026-11-03T10:00:00Z',created_at:'2026-11-03T10:00:00Z',budget:{model_attempts:1,max_model_attempts:3},items:[{id:'item-1',action:'inventory_inbound',state:'awaiting_confirmation',question:'',candidates:{},result:null,draft:{id:'draft-1',version:1,operation_id:'op-1',kind:'inventory_inbound',state:'ready',parameters:{warehouse_id:'w',model_id:'m',quantity:2,basis_note:'虚构到货依据',occurred:{precision:'date',date:'2026-11-03'}},preview:{warehouse:{name:'样例库'},model:{name:'样例型号'},before:quantities,after:{on_hand:12,reserved:3,available:9}}}}]});
async function harness(route='home',handler){
  const dom=new JSDOM(html,{url:'https://example.test/#'+route,runScripts:'outside-only'}),w=dom.window;const calls=[];let task=taskSeed();
  w.Date=class extends Date{constructor(...args){super(...(args.length?args:['2026-11-04T10:00:00Z']));}static now(){return new Date('2026-11-04T10:00:00Z').getTime();}};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  w.scrollTo=()=>{};w.matchMedia=()=>({matches:true});
  w.fetch=async(url,options={})=>{const path=String(url),method=options.method||'GET',body=options.body?JSON.parse(options.body):null;calls.push({path,method,body});
    const custom=await handler?.({path,method,body},task);if(custom!==undefined)return custom;
    let value;if(path==='/api/auth/me')value={username:'sample',permissions:['inventory.read','inventory.inbound']};
    else if(path==='/api/auth/csrf')value={csrf_token:'synthetic'};
    else if(path==='/api/agent/status')value={configured:false,test_double:false,model:'deepseek-flash'};
    else if((path==='/api/agent/tasks'||path.startsWith('/api/agent/tasks?'))&&method==='GET')value=[task];
    else if(path==='/api/agent/tasks'&&method==='POST')value=task;
    else if(path==='/api/operations/op-1/confirm'){task=clone(task);task.state='completed';task.items[0].state='completed';task.items[0].result={business_id:'document-1',operation_id:'op-1',balance:{on_hand:12,reserved:3,available:9}};value=task.items[0].result;}
    else if(path.startsWith('/api/agent/tasks/task-1'))value=task;
    else if(path==='/api/catalog/warehouses')value=[{id:'w',name:'样例库',enabled:true}];
    else if(path==='/api/catalog/models')value=[{id:'m',name:'样例型号',enabled:true,aliases:[]}];
    else if(path==='/api/drafts'||path==='/api/drafts?manual_only=true'||path.startsWith('/api/activity?'))value=[];
    else throw Error('Unexpected endpoint '+path);
    return new Response(JSON.stringify(value),{status:200});
  };
  vm.runInContext(sources+'\nwindow.renderForTest=render;',dom.getInternalVMContext());await tick();await tick();return {dom,w,d:w.document,calls};
}
test('首次进入业务中心时复用工作台的更新检查，日历可立即操作',async()=>{
  const pending=Promise.withResolvers();
  const h=await harness('home',({path})=>{
    if(path==='/api/auth/me')return Response.json({username:'sample',roles:['owner'],permissions:['inventory.read']});
    if(path==='/api/version')return Response.json({version:'2.0.0'});
    if(path==='/api/version/updates')return pending.promise;
    if(path==='/api/version/updates?force=true')return Response.json({status:'current'});
  });
  try{
    h.w.history.replaceState(null,'','#task-center');
    await h.w.renderForTest();await tick();
    const day=h.d.querySelector('[data-agent-date]');
    day.click();
    assert.equal(day.getAttribute('aria-pressed'),'true');
    assert.equal(h.calls.filter(c=>c.path==='/api/version/updates').length,1);
    pending.resolve(Response.json({status:'unavailable'}));
    await tick();
    assert.match(h.d.querySelector('#version-info p').textContent,/暂时无法检查/);
    h.d.querySelector('#version-info button').click();await tick();
    assert.equal(h.d.querySelector('#version-info p').textContent,'已是最新版本');
  }finally{h.dom.window.close();}
});
test('real home explains missing model and retains the same request id after lost save response',async()=>{
  let fail=true;const seen=[];
  const h=await harness('home',call=>{if(call.path==='/api/agent/tasks'&&call.method==='POST'){seen.push(call.body);if(fail){fail=false;throw Error('lost');}}});
  try{assert.match(h.d.querySelector('#main').textContent,/DeepSeek尚未配置/);const form=h.d.querySelector('#agent-task-form');form.elements.text.value='查询样例库';form.requestSubmit();await tick();await tick();assert.equal(form.elements.text.value,'查询样例库');assert.match(h.d.querySelector('#notice').textContent,/尚未核实任务保存结果/);form.requestSubmit();await tick();await tick();assert.equal(seen.length,2);assert.equal(seen[0].request_id,seen[1].request_id);assert.ok(h.calls.every(call=>call.path.startsWith('/api/')));}finally{h.dom.window.close();}
});
test('workbench keeps each task input, submits to its own mode, and filters the unified task calendar',async()=>{
  const service={id:'service-1',text:'样例售后',created_at:'2026-11-04T10:00:00Z',state:'needs_choice',done:false};
  const completed={...service,id:'service-2',text:'样例完成',state:'completed',done:true};
  const h=await harness('home',call=>{
    if(call.path==='/api/auth/me')return new Response(JSON.stringify({username:'sample',permissions:['inventory.read','service.read']}));
    if(call.path.startsWith('/api/service-agent/tasks?'))return new Response(JSON.stringify({items:call.path.includes('pending_only')?[service]:[service,completed]}));
    if(call.path==='/api/service-agent/tasks'&&call.method==='POST')return new Response(JSON.stringify(service));
  });
  try{
    let form=h.d.querySelector('#agent-task-form');
    const provider=h.d.querySelector('#workbench-provider');
    assert.ok(provider.closest('.workbench-task-heading'));
    assert.equal(form.contains(provider),false);
    assert.equal(provider.hidden,false);
    assert.equal(h.d.querySelector('.service-shortcuts a[href="#service-agent"]'),null);
    assert.equal(h.d.querySelector('.service-shortcuts a[href="#sources"], .store-nav a[href="#sources"]'),null);
    form.elements.text.value='库存未发内容';
    h.d.querySelector('[data-workbench-mode=service]').click();
    assert.equal(provider.hidden,true);
    assert.equal(form.elements.text.value,'');
    form.elements.text.value='查 13800000000 历史';
    h.d.querySelector('[data-workbench-mode=inventory]').click();
    assert.equal(provider.hidden,false);
    assert.equal(form.elements.text.value,'库存未发内容');
    h.d.querySelector('[data-workbench-mode=service]').click();
    assert.equal(form.elements.text.value,'查 13800000000 历史');
    assert.ok(h.d.querySelector('#daily-next a[href="#task-center?status=pending"]'));
    form.requestSubmit();
    await tick();
    assert.equal(h.calls.find(call=>call.method==='POST'&&call.path==='/api/service-agent/tasks').body.text,'查 13800000000 历史');
    assert.equal(h.calls.some(call=>call.method==='POST'&&call.path==='/api/agent/tasks'),false);
  }finally{h.dom.window.close();}
});
test('task preview never confirms automatically; browser checkbox gates the bound existing operation',async()=>{
  const h=await harness('task?id=task-1');
  try{assert.equal(h.d.querySelector('h1').textContent,'库存任务');assert.match(h.d.querySelector('#main').textContent,/10台/);assert.equal(h.calls.filter(c=>c.path.includes('/confirm')).length,0);const form=h.d.querySelector('[data-agent-confirm]');form.requestSubmit();await tick();assert.equal(h.calls.filter(c=>c.path.includes('/confirm')).length,0);form.elements.confirmed.checked=true;form.requestSubmit();await tick();await tick();const call=h.calls.find(c=>c.path.includes('/confirm'));assert.equal(call.body.draft_id,'draft-1');assert.equal(call.body.draft_version,1);assert.equal(call.body.parameters.quantity,2);assert.match(h.d.querySelector('#main').textContent,/document-1/);assert.equal(h.d.querySelector('[data-agent-confirm]'),null);}finally{h.dom.window.close();}
});
test('candidate picker submits explicit item, field, UUID and current task version, without auto-confirm',async()=>{
  const task=taskSeed();task.state='missing';task.items=[{id:'item-1',action:'query_inventory',state:'missing',question:'请选择库房',candidates:{warehouse:[{id:'w',label:'样例库 <script>unsafe</script>'}]},draft:null,result:null}];
  const h=await harness('task?id=task-1',call=>call.path==='/api/agent/tasks/task-1'&&call.method==='GET'?new Response(JSON.stringify(task)):undefined);
  try{const form=h.d.querySelector('[data-agent-select]');assert.ok(form.querySelector('[role=combobox]'));form.querySelector('.picker-trigger').click();form.querySelectorAll('[role=option]')[1].click();form.requestSubmit();await tick();await tick();const call=h.calls.find(c=>c.path.endsWith('/select'));assert.equal(call.body.expected_version,2);assert.equal(call.body.item_id,'item-1');assert.equal(call.body.field,'warehouse');assert.equal(call.body.value,'w');assert.equal(h.d.querySelector('#main script'),null);assert.equal(h.calls.filter(c=>c.path.includes('/confirm')).length,0);}finally{h.dom.window.close();}
});
test('late task response cannot overwrite a page the user navigated to',async()=>{
  let resolve;const pending=new Promise(r=>resolve=r);const h=await harness('home',call=>call.path==='/api/agent/tasks/task-1'&&call.method==='GET'?pending:undefined);
  try{h.w.location.hash='task?id=task-1';await tick();h.w.location.hash='inventory';await h.w.renderForTest();await tick();assert.equal(h.d.querySelector('h1').textContent,'库存中心');resolve(new Response(JSON.stringify(taskSeed())));await tick();await tick();assert.equal(h.d.querySelector('h1').textContent,'库存中心');}finally{h.dom.window.close();}
});

test('task shows the saved user followup beside the original request and escapes it',async()=>{
  const task=taskSeed();task.followups=['改为4台 <script>unsafe</script>'];
  const h=await harness('task?id=task-1',call=>call.path==='/api/agent/tasks/task-1'&&call.method==='GET'?new Response(JSON.stringify(task)):undefined);
  try{assert.match(h.d.querySelector('#main').textContent,/改为4台/);assert.equal(h.d.querySelector('#main script'),null);assert.equal(h.calls.filter(c=>c.path.includes('/confirm')).length,0);}finally{h.dom.window.close();}
});

test('initial planning and follow-up show an in-chat indicator only while the request is pending',async()=>{
  const releases=[];
  const task=taskSeed();
  const h=await harness('home',call=>{
    if(call.path==='/api/agent/tasks/task-1/run')return new Promise(resolve=>releases.push(resolve));
    if(call.path==='/api/agent/tasks/task-1')return new Response(JSON.stringify(task));
  });
  const thinking=()=>h.d.querySelector('#agent-thinking');
  try{
    const form=h.d.querySelector('#agent-task-form');
    form.elements.text.value='样例任务';
    form.requestSubmit();
    await tick();await h.w.renderForTest();
    assert.equal(thinking().hidden,false);
    assert.equal(thinking().closest('[role=status]').getAttribute('role'),'status');
    assert.equal(h.d.querySelector('#agent-reply button').disabled,true);
    task.question='请核对库存影响';
    releases.shift()(new Response(JSON.stringify(task)));
    await tick();await tick();
    assert.equal(thinking().hidden,true);
    assert.match(h.d.querySelector('.agent-conversation').textContent,/请核对库存影响/);
    const reply=h.d.querySelector('#agent-reply');
    reply.elements.reply.value='数量改为两台';
    reply.requestSubmit();
    await tick();
    assert.equal(thinking().hidden,false);
    assert.equal(reply.elements.reply.disabled,true);
    releases.shift()(new Response('{}',{status:503}));
    await tick();await tick();
    assert.equal(thinking().hidden,true);
    assert.equal(h.d.querySelector('#agent-reply button').disabled,false);
    assert.match(h.d.querySelector('#notice').textContent,/需要核验/);
  }finally{h.dom.window.close();}
});

test('a single incomplete draft uses the conversation form link while preview and multi-item details remain',async()=>{
  const task=taskSeed(),item=task.items[0],preview=item.draft.preview;
  item.action=item.draft.kind='inventory_outbound';
  task.state=item.state='missing';
  item.question='请补充实际发生日期。';
  item.draft.preview=null;
  const h=await harness('task?id=task-1',call=>call.path==='/api/agent/tasks/task-1'?new Response(JSON.stringify(task)):undefined);
  try{
    const original='#movement?draft=draft-1',link=()=>h.d.querySelector('.agent-conversation a.button').getAttribute('href');
    assert.equal(link(),original);
    assert.match(h.d.querySelector('.agent-message-assistant').textContent,/请补充实际发生日期/);
    assert.equal(h.d.querySelector('[data-agent-item]'),null);
    item.draft.preview=preview;
    task.state=item.state='awaiting_confirmation';
    await h.w.renderForTest();
    assert.ok(h.d.querySelector('[data-agent-confirm]'));
    assert.equal(h.d.querySelectorAll(`#main a[href="${original}"]`).length,1);
    task.items.push({...clone(item),id:'item-2',draft:{...clone(item.draft),id:'draft-2'}});
    await h.w.renderForTest();
    assert.equal(link(),'#inventory');
    assert.deepEqual([...h.d.querySelectorAll('[data-agent-item] a.button')].map(a=>a.getAttribute('href')),
      [original,'#movement?draft=draft-2']);
  }finally{h.dom.window.close();}
});

test('工作台展示最近业务和可直接打开的待办，智能任务与手工草稿分别计数',async()=>{
  const h=await harness('home',({path})=>{
    if(path==='/api/auth/me')return new Response(JSON.stringify({username:'样例',roles:['owner'],permissions:['inventory.read','service.read','work_fee.manage']}));
    if(path==='/api/activity?day=2026-11-04&recent=true')return new Response(JSON.stringify([
      {group:'sale',kind:'pickup',id:'abc',day:'2026-11-03',time:'15:05:00',actor:'经办人',summary:'样例型号',amount:5000}
    ]));
    if(path==='/api/tickets?summary=todo')return new Response(JSON.stringify({count:1,followup:2}));
    if(path==='/api/drafts?manual_only=true')return new Response('[{},{}]');
    if(path==='/api/agent/tasks?pending_only=true')return new Response('[{"id":"a","state":"completed"},{"id":"b","state":"missing"}]');
    if(path.includes('pending_only'))return new Response('{"items":[{"id":"c","state":"draft_saved"}]}');
  });
  try{
    assert.equal(h.d.querySelector('.recent-entry').hash,'#sales?order=abc');
    assert.match(h.d.querySelector('.recent-entry').textContent,/提货.*样例型号/s);
    assert.equal(h.d.querySelector('#daily-recent .daily-head a').hash,'#task-center?day=2026-11-03');
    assert.equal(h.d.querySelector('#daily-next [href="#tickets?status=result"] b').textContent,'2');
    assert.equal(h.d.querySelector('#daily-next [href="#tickets?status=new"] b').textContent,'1');
    assert.equal(h.d.querySelector('#daily-next [href="#pending"] b').textContent,'2');
    assert.equal(h.d.querySelector('#daily-next [href="#task-center?status=pending"] b').textContent,'2');
  }finally{h.dom.window.close();}
});

test('业务中心默认显示当天，昨天的留货与提货按原单查看，智能任务独立加载',async()=>{
  const rows=['reserve','pickup'].map(kind=>({kind,group:'sale',id:'a',day:'2026-11-03',time:'',actor:'样例',summary:'样例配件'}));
  const h=await harness('task-center',call=>call.path==='/api/activity?day=2026-11-04'?new Response(JSON.stringify(rows)):undefined);
  try{
    assert.equal(h.d.querySelectorAll('.activity-row').length,0);
    assert.deepEqual([...h.d.querySelectorAll('.center-tabs a')].map(a=>a.hash),['#task-center','#task-center?view=tasks','#pending']);
    h.d.querySelector('button[data-day="2026-11-03"]').click();
    assert.equal(h.w.location.hash,'#task-center?day=2026-11-03');
    assert.deepEqual([...h.d.querySelectorAll('.activity-info b')].map(el=>el.textContent),['留货','提货']);
    assert.equal(h.d.querySelector('.activity-row').hash,'#sales?order=a');
    assert.equal(h.d.querySelector('[data-agent-date="2026-11-03"] small').textContent,'2笔');
    assert.ok(!h.calls.some(c=>c.path.startsWith('/api/agent/tasks')));
  }finally{h.dom.window.close();}
});

test('task center calendar loads full month, selects dates, changes month and removes paste button',async()=>{
  const h=await harness('task-center?view=tasks');
  try{
    assert.equal(h.d.querySelector('#agent-paste'),null);
    assert.ok(h.calls.some(c=>c.path==='/api/agent/tasks?month=2026-11'));
    h.d.querySelector('[data-agent-date="2026-11-04"]').click();
    assert.equal(h.d.querySelector('#agent-day-tasks a'),null);
    h.d.querySelector('[data-agent-date="2026-11-03"]').click();
    assert.ok(h.d.querySelector('#agent-day-tasks a[href="#task?id=task-1"]'));
    assert.match(h.d.querySelector('.agent-calendar-head').textContent,/\u5df2\u5b8c\u6210 0/);
    assert.match(h.d.querySelector('[data-agent-date="2026-11-03"]').getAttribute('aria-label'),/0\u9879\u5df2\u5b8c\u6210/);
    h.d.querySelector('[data-agent-date="2026-11-03"]').dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
    assert.equal(h.d.activeElement.dataset.agentDate,'2026-11-04');
    h.d.querySelector('#agent-month-prev').click();await tick();await tick();
    assert.ok(h.calls.some(c=>c.path==='/api/agent/tasks?month=2026-10'));
  }finally{h.dom.window.close();}
});

test('completed tasks disappear from pending after focus refresh while history is untouched',async()=>{
  let finished=false;const completed=clone(taskSeed());completed.id='finished';completed.state='completed';
  const h=await harness('task-center?status=pending',call=>call.path==='/api/agent/tasks?pending_only=true'?new Response(JSON.stringify(finished?[completed]:[completed,taskSeed()])):undefined);
  try{
    assert.equal(h.d.querySelector('a[href="#task?id=finished"]'),null);
    assert.ok(h.d.querySelector('a[href="#task?id=task-1"]'));
    finished=true;h.w.dispatchEvent(new h.w.Event('focus'));await tick();await tick();await tick();
    assert.equal(h.d.querySelector('a[href="#task?id=task-1"]'),null);
    assert.equal(h.calls.filter(c=>c.method==='DELETE').length,0);
  }finally{h.dom.window.close();}
});

test('owner settings save and clear require explicit confirmation and never retain key',async()=>{
  const h=await harness('deepseek-settings',call=>{
    if(call.path==='/api/auth/me')return new Response(JSON.stringify({username:'owner',permissions:['inventory.read','account.manage']}));
    if(call.path==='/api/agent/settings')return new Response(JSON.stringify({configured:call.method==='POST',readable:true,source:call.method==='POST'?'local':'disabled',model:'deepseek-flash'}));
  });
  try{
    const form=h.d.querySelector('#agent-settings-form');assert.ok(form);
    form.elements.api_key.value='synthetic-ui-secret';form.requestSubmit();await tick();
    assert.equal(h.calls.filter(c=>c.path==='/api/agent/settings'&&c.method==='POST').length,0);
    form.elements.confirmed.checked=true;form.requestSubmit();await tick();await tick();
    const call=h.calls.find(c=>c.path==='/api/agent/settings'&&c.method==='POST');
    assert.deepEqual(call.body,{api_key:'synthetic-ui-secret',confirmed:true});
    assert.equal(h.d.querySelector('[name=api_key]').value,'');
    assert.ok(!h.d.querySelector('#main').textContent.includes('synthetic-ui-secret'));
    assert.equal(h.w.localStorage.length,0);
    const clear=h.d.querySelector('#agent-settings-clear');clear.requestSubmit();await tick();
    assert.equal(h.calls.filter(c=>c.method==='DELETE').length,0);
    clear.elements.confirmed.checked=true;clear.requestSubmit();await tick();await tick();
    assert.equal(h.calls.filter(c=>c.method==='DELETE').length,1);
  }finally{h.dom.window.close();}
});

test('desktop groups close on navigation and highlight the active destination',async()=>{
  const owner={username:'owner',permissions:['inventory.read','inventory.inbound','inventory.outbound','inventory.opening','inventory.correct','reservation.confirm','account.manage']};
  const h=await harness('home',call=>{
    if(call.path==='/api/auth/me')return new Response(JSON.stringify(owner));
    if(call.path==='/api/agent/settings')return new Response(JSON.stringify({configured:false,readable:true,source:'environment',model:'deepseek-flash'}));
  });
  try{
    const daily=h.d.querySelector('[data-nav-group=daily]');assert.ok(daily);
    assert.deepEqual([...daily.querySelectorAll('a')].map(a=>a.getAttribute('href')),['#home','#task-center']);
    assert.deepEqual([...h.d.querySelectorAll('[data-nav-group=stock] a')].map(a=>a.hash),['#inventory','#inbound','#movement?kind=inventory_outbound','#reservations']);
    let setup=h.d.querySelector('[data-nav-group=setup]');assert.ok(!setup.open);
    setup.querySelector('summary').click();await tick();assert.ok(setup.open);
    setup.querySelector('summary').click();await tick();assert.ok(!setup.open);
    h.w.location.hash='deepseek-settings';await h.w.renderForTest();await tick();
    setup=h.d.querySelector('[data-nav-group=setup]');assert.ok(!setup.open);
    assert.ok(setup.classList.contains('is-current'));
    assert.equal(setup.querySelector('[aria-current=page]').getAttribute('href'),'#deepseek-settings');
  }finally{h.dom.window.close();}
});

test('服务菜单按权限显示老板的客户管理和师傅的个人入口',async()=>{
  for(const [permission,title,items] of [
    ['work_fee.manage','客户与服务',['客户管理','服务工单','维修辅助','工费账本']],
    ['work_fee.report','上门服务',['我的工单','维修辅助','我的工费']]
  ]){
    const user={username:'样例',permissions:[...(permission==='work_fee.manage'?['inventory.read']:[]),'service.read','repair.answer',permission]};
    const h=await harness('home',call=>call.path==='/api/auth/me'?new Response(JSON.stringify(user)):undefined);
    try{
      const menu=h.d.querySelector('[data-nav-group=service]');
      assert.ok(h.d.querySelector('a[href="#home"]'));
      assert.ok(h.d.querySelector('a[href="#task-center"]'));
      if(permission==='work_fee.report'){
        assert.equal(h.d.querySelector('a[href="#inventory"],a[href="#reservations"],a[href="#pending"]'),null);
      }
      assert.equal(menu.querySelector('summary').textContent,title);
      assert.deepEqual([...menu.querySelectorAll('.nav-label')].map(el=>el.textContent),items);
    }finally{h.dom.window.close();}
  }
});

test('read-only navigation has no empty owner group or unauthorized write links',async()=>{
  const h=await harness('home',call=>call.path==='/api/auth/me'?new Response(JSON.stringify({username:'reader',permissions:['inventory.read']})):undefined);
  try{
    assert.equal(h.d.querySelector('[data-nav-group=setup]'),null);
    assert.equal(h.d.querySelector('.store-nav a[href="#movement?kind=inventory_outbound"]'),null);
    assert.ok(h.d.querySelector('[data-nav-group=daily] a[href="#task-center"]'));
  }finally{h.dom.window.close();}
});

test('ordinary outbound form marks note optional and highlights outbound navigation',async()=>{
  const h=await harness('movement?kind=inventory_outbound',call=>call.path==='/api/auth/me'?new Response(JSON.stringify({username:'stock',permissions:['inventory.read','inventory.outbound']})):undefined);
  try{
    assert.match(h.d.querySelector('#movement-form').textContent,/办理依据与备注（可选）/);
    assert.equal(h.d.querySelector('[name=basis_note]').required,false);
    assert.equal(h.d.querySelector('.store-nav [aria-current=page]').getAttribute('href'),'#movement?kind=inventory_outbound');
  }finally{h.dom.window.close();}
});

test('old outbound draft missing only note asks for a new preview without changing data on read',async()=>{
  const old={...taskSeed().items[0].draft,kind:'inventory_outbound',state:'missing',preview:null,operation_id:null,missing_fields:['basis_note']};old.parameters.basis_note='';
  const h=await harness('movement?draft=old-outbound',call=>{
    if(call.path==='/api/auth/me')return new Response(JSON.stringify({username:'stock',permissions:['inventory.read','inventory.outbound']}));
    if(call.path==='/api/drafts/old-outbound')return new Response(JSON.stringify(old));
  });
  try{
    assert.match(h.d.querySelector('#movement-preview').textContent,/备注现为可选.*重新保存.*预览/);
    assert.equal(h.calls.filter(c=>c.method!=='GET').length,0);
  }finally{h.dom.window.close();}
});

test('service source retains original and request id until a saved response and escapes the reading',async()=>{
  const original='  <img src="sample">\n虚构原文\n';
  const saved={id:'source-1',status:'saved',source_label:null,page_label:null,source_kind:null,submitted_at:'2026-11-11T00:00:00Z'};
  const posts=[];
  const h=await harness('sources',call=>{
    const ok=value=>new Response(JSON.stringify(value),{status:200});
    if(call.path==='/api/auth/me')return ok({username:'sample',permissions:['inventory.read','service.read','service.draft']});
    if(call.path==='/api/sources/policy')return ok({text_max_chars:12000});
    if(call.path==='/api/sources?offset=0&view=all')return ok({items:[],next_offset:null});
    if(call.path==='/api/sources'&&call.method==='POST'){
      posts.push(call.body);
      if(posts.length===1)throw new Error('simulated lost response');
      return ok(saved);
    }
    if(call.path==='/api/sources/source-1')return ok({...saved,text:original,message_time:null,note:null});
  });
  try{
    const form=h.d.querySelector('#source-form');
    form.elements.text.value=original;
    form.requestSubmit();
    await tick();await tick();
    assert.equal(form.elements.text.value,original);
    assert.match(h.d.querySelector('#notice').textContent,/尚未核实/);
    form.requestSubmit();
    await tick();await tick();
    assert.equal(posts[0].request_id,posts[1].request_id);
    assert.equal(posts[1].text,original);
    await h.w.renderForTest();
    assert.equal(h.d.querySelector('.service-source').textContent,original);
    assert.equal(h.d.querySelector('.service-source img'),null);
    assert.ok(h.d.querySelector('#source-drafts-retry'));
  }finally{h.dom.window.close();}
});
test('workbench chips preserve input and busy submissions share one pending request',async()=>{
  let release;
  const h=await harness('home',call=>{
    if(call.path==='/api/agent/tasks'&&call.method==='POST')return new Promise(resolve=>{release=resolve;});
    if(call.path.includes('pending_only'))return new Response('[]');
  });
  try{
    const form=h.d.querySelector('#agent-task-form');
    form.elements.text.value='样例库';
    form.querySelector('.prompt-chips button').click();
    assert.equal(form.elements.text.value,'样例库\n查询全量库存');
    assert.ok(h.d.querySelector('#daily-recent a[href="#task-center"]'));
    form.requestSubmit();
    form.requestSubmit();
    await tick();
    assert.equal(form.getAttribute('aria-busy'),'true');
    assert.ok(form.querySelector('#agent-start').disabled);
    assert.equal(h.calls.filter(call=>call.method==='POST').length,1);
    release(new Response('{}',{status:503}));
    await tick();
    assert.equal(form.hasAttribute('aria-busy'),false);
    assert.equal(form.querySelector('#agent-start').disabled,false);
  }finally{h.dom.window.close();}
});

test('原话与识别清单同屏，遗漏的事项不计作完成',async()=>{
  const task=taskSeed();
  task.text='一号库入样例A两台，再出样例A1一台';
  task.items[0].recognized={warehouse:'一号库',model:'样例A',quantity:2};
  const h=await harness('task?id=task-1',call=>call.path==='/api/agent/tasks/task-1'?new Response(JSON.stringify(task)):undefined);
  const list=h.d.querySelector('[aria-label="识别事项"]');
  assert.match(h.d.querySelector('.service-source').textContent,/再出样例A1一台/);
  assert.match(list.textContent,/已识别 1 项/);
  assert.match(list.querySelector('li').textContent,/入库登记 · 一号库 · 样例A · 2 台（待人工确认）/);
  h.dom.window.close();
});

test('function finder lists only visible modules and filters without a request',async()=>{
  const h=await harness('home',call=>call.path==='/api/auth/me'?new Response(JSON.stringify({
    username:'sample',roles:['owner'],permissions:['inventory.read','work_fee.manage','service.read']
  })):undefined);
  try{
    const {d,w}=h;
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    assert.ok(d.querySelector('[data-nav-group=stock] a[href="#sales"]'));
    assert.ok(d.querySelector('#daily-shortcuts a[href="#sales"]'));
    const count=h.calls.length;
    d.querySelector('[data-open-finder]').click();
    const finder=d.querySelector('#function-finder[open]');
    assert.ok(finder);
    assert.equal(finder.querySelector('a[href="#catalog"]'),null);
    const input=finder.querySelector('input');
    input.value='留货';
    input.dispatchEvent(new w.Event('input'));
    assert.ok(finder.querySelector('a[href="#reservations"]:not([hidden])'));
    assert.equal(finder.querySelector('a[href="#home"]:not([hidden])'),null);
    input.value='不存在的功能';
    input.dispatchEvent(new w.Event('input'));
    assert.equal(finder.querySelector('[role=status]').hidden,false);
    assert.equal(h.calls.length,count);
  }finally{h.w.close();}
});

test('mobile menu keeps the keyboard closed and the search shortcut focuses the field',async()=>{
  const {w,d}=await harness();
  try{
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    const field=d.querySelector('#agent-task-form textarea');
    field.value='样例未提交内容';
    w.matchMedia=()=>({matches:false});
    w.dispatchEvent(new w.Event('resize'));
    assert.equal(d.querySelector('#workspace').dataset.view,'mobile');
    d.querySelector('.mobile-primary [data-open-finder]').click();
    const dialog=d.querySelector('#function-finder');
    assert.equal(d.activeElement,dialog.querySelector('button'));
    dialog.querySelector('button').click();
    d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'k',ctrlKey:true}));
    assert.equal(d.activeElement,dialog.querySelector('input'));
    dialog.querySelector('input').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
    assert.equal(d.activeElement,dialog.querySelector('a'));
    assert.equal(d.querySelector('#agent-task-form textarea').value,'样例未提交内容');
  }finally{w.close();}
});
