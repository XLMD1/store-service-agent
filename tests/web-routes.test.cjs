'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../app/web/mock.html'),'utf8');
const scripts=[...html.matchAll(/<script defer src="\/web\/([^"]+)"/g)].map(match=>fs.readFileSync(require.resolve('../app/web/'+match[1]),'utf8')).join('\n');
async function harness(){
  const dom=new JSDOM(html,{url:'https://example.test/mock.html#home',runScripts:'outside-only'}),w=dom.window;let network=0;
  w.scrollTo=()=>{};w.matchMedia=()=>({matches:true});w.structuredClone=structuredClone;w.fetch=()=>{network++;throw Error('Mock must never call fetch');};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  vm.runInContext(scripts+'\nwindow.testApp={render,state,serviceStore};',dom.getInternalVMContext());await new Promise(resolve=>setImmediate(resolve));
  return {dom,w,d:w.document,network:()=>network};
}
const routes=[['home','工作台'],['pending','待核对'],['service-draft','售后草稿核对'],['service-search','售后档案'],['service-detail?customer=demo-c1','售后档案详情'],['repair-assistant','维修辅助'],['settings','资料与设置'],['inventory','库存'],['opening','登记初始库存'],['inbound','入库登记'],['movement?kind=inventory_outbound','普通出库'],['movement?kind=reservation_create','办理留货'],['reservations','留货管理'],['ledger','库存流水'],['statistics','进货统计'],['correction','原单数量更正'],['correction?kind=inventory_adjustment','盘点调整'],['reconciliation','库存'],['catalog','库房与型号'],['customers','客户资料'],['reserved-pickup','留货管理'],['inbound-statistics','进货统计']];
test('全站返回按浏览器条目逐级回退，保留参数并隔离账号',async()=>{
  const {dom,w,d}=await harness();
  async function navigate(action){
    const changed=new Promise(resolve=>w.addEventListener('hashchange',resolve,{once:true}));
    action();
    await changed;
    await new Promise(resolve=>setImmediate(resolve));
  }
  try{
    const back=()=>d.querySelector('.top .page-back');
    await navigate(()=>{w.location.hash='service-search?q=test';});
    await navigate(()=>{w.location.hash='inventory';});
    await navigate(()=>{w.location.hash='reservations';});
    assert.equal(back().hash,'#inventory');
    await w.testApp.render();
    await navigate(()=>back().click());
    assert.equal(w.location.hash,'#inventory');
    assert.equal(back().hash,'#service-search?q=test');
    await navigate(()=>back().click());
    assert.equal(w.location.hash,'#service-search?q=test');
    assert.equal(back().hash,'#home');
    await navigate(()=>w.history.forward());
    assert.equal(back().hash,'#service-search?q=test');
    w.testApp.state.user={...w.testApp.state.user,id:'different-user'};
    await w.testApp.render();
    assert.equal(back(),null);
  }finally{dom.window.close();}
});

test('侧栏切换一级页不串联，未保存的客户资料可以取消离开',async()=>{
  const {dom,w,d}=await harness();
  try{
    async function click(selector){
      const ready=new Promise(resolve=>w.addEventListener('hashchange',resolve,{once:true}));
      d.querySelector(selector).click();
      await ready;
      await new Promise(resolve=>setImmediate(resolve));
    }
    await click('.desktop-sidebar a[href="#inventory"]');
    assert.equal(d.querySelector('.page-back'),null);
    await click('.desktop-sidebar a[href="#customers"]');
    const input=d.querySelector('#customer-form input');
    input.value='样例';
    input.dispatchEvent(new w.Event('input',{bubbles:true}));
    w.confirm=()=>false;
    d.querySelector('.page-back').click();
    assert.equal(w.location.hash,'#customers');
    assert.equal(input.value,'样例');
    w.confirm=()=>true;
    await click('.desktop-sidebar a[href="#reservations"]');
    assert.equal(d.querySelector('.page-back'),null);
    assert.ok(d.querySelector('.mobile-primary'));
  }finally{dom.window.close();}
});

test('库存总览合计在前，零可售与未登记分开，明细操作带入库房型号',async()=>{
  const {dom,w,d}=await harness();
  try{
    const panel=d.createElement('div');
    const warehouse={name:'示例库',id:'w',enabled:true};
    const totals={on_hand:8,reserved:8,available:0};
    const opened={status:'opened',model:{name:'示例型号A',id:'a',enabled:true},...totals};
    const unknown={status:'uninitialized',model:{name:'示例型号B',id:'b',enabled:true}};
    panel.innerHTML=w.inventoryResults({warehouse,totals,items:[opened,unknown]});
    assert.equal(panel.querySelector('.stock-sheet').firstElementChild.className,'stock-summary');
    assert.equal(panel.querySelectorAll('.stock-entry').length,1);
    assert.equal(panel.querySelector('.stock-empty .metrics>div:last-child dd').textContent,'0台');
    assert.match(panel.querySelector('.unknown-models').textContent,/示例型号B/);
    assert.equal(panel.querySelector('.stock-links a').hash,'#ledger?warehouse=w&model=a');
    assert.equal(panel.querySelector('.stock-links a:nth-child(2)').hash,'#reservations?warehouse=w&model=a');
    panel.innerHTML=w.inventoryResults({warehouse,items:[unknown]},true);
    assert.equal(panel.querySelector('.metrics'),null);
    assert.match(panel.querySelector('.stock-summary').textContent,/示例型号B/);
  }finally{dom.window.close();}
});
test('库存总览自动检查全店，旧链接展开异常，重查区分未登记、失败和正常',async()=>{
  const {dom,w,d}=await harness();
  try{
    const api=w.api;
    let result,calls=0;
    w.api=async(path,...args)=>{
      if(path!=='/inventory/reconciliation')return api(path,...args);
      calls++;
      if(!result)throw Error('offline');
      return {items:result,queried_at:'2026-12-26T00:00:00Z'};
    };
    result=[{warehouse:{id:'w',name:'示例库'},model:{id:'m',name:'示例型号'},consistent:false,
      on_hand:4,ledger_on_hand:3,documents_on_hand:3,reserved:1,ledger_reserved:1,documents_reserved:1,reservation_remaining:0}];
    w.history.replaceState(null,'','#reconciliation');
    await w.testApp.render();
    assert.equal(w.location.hash,'#inventory?checks=1');
    const panel=d.querySelector('#stock-health'),issues=panel.querySelector('#stock-issues');
    assert.equal(calls,1);
    assert.equal(issues.hidden,false);
    assert.match(issues.textContent,/在库数量不一致.*留货数量不一致/s);
    assert.equal(issues.querySelector('a').hash,'#ledger?warehouse=w&model=m');
    const toggle=panel.querySelector('[aria-controls]');
    toggle.click();assert.ok(issues.hidden);
    toggle.click();assert.ok(!issues.hidden);
    const refresh=panel.querySelector('[data-refresh]');
    result=[{consistent:null}];await refresh.onclick();
    assert.equal(panel.dataset.state,'empty');
    assert.ok(toggle.hidden);
    result=null;await refresh.onclick();
    assert.match(panel.textContent,/检查失败/);
    result=[{consistent:true},{consistent:null}];await refresh.onclick();
    assert.equal(panel.dataset.state,'ok');
    assert.equal(issues.childElementCount,0);
    w.testApp.state.user.permissions=['inventory.read'];
    await w.testApp.render();
    assert.equal(d.querySelector('#stock-health'),null);
    assert.equal(calls,4);
  }finally{dom.window.close();}
});
test('all listed routes mount actual mock pages, shared selectors and no network calls',async()=>{
  const {dom,w,d,network}=await harness();
  try{for(const [route,title]of routes){w.history.replaceState(null,'','#'+route);await w.testApp.render();assert.equal(d.querySelector('h1')?.textContent,title,route);const primary=['home','pending','inventory','reservations','service-search','repair-assistant','settings','statistics','ledger','correction','inbound','catalog','opening'];assert.equal(d.querySelectorAll('.page-back').length,primary.includes(route)?0:1,route);assert.equal(d.querySelector('#notice').hidden,true,route+': '+d.querySelector('#notice').textContent);assert.ok([...d.querySelectorAll('#app select:not([data-native-select])')].every(select=>select.hidden),route);}
    assert.equal(network(),0);
  }finally{dom.window.close();}
});
test('outbound modes lead to explicit pickup selection and retain independent reservation lookup',async()=>{
  const {dom,w,d,network}=await harness();
  const go=async hash=>{w.history.replaceState(null,'',hash);await w.testApp.render();};
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  try{
    await go('#movement?kind=inventory_outbound');
    const pickup=d.querySelector('.outbound-modes a[href="#movement?kind=reservation_pickup"]');
    assert.ok(pickup);
    await go(pickup.hash);
    assert.equal(d.querySelector('.outbound-modes [aria-current=page]').textContent,'预留提货');
    assert.equal(d.querySelector('#movement-form'),null);
    assert.equal(d.querySelector('#reservation-results a'),null);
    const search=d.querySelector('#reservation-search');
    assert.equal(search.elements.active_only,undefined);
    search.requestSubmit();await tick();
    const choice=d.querySelector('#reservation-results a[href*="&reservation="]');
    assert.ok(choice);
    const card=choice.closest('.sale-card');
    assert.ok(card.querySelector('.sale-products'));
    assert.match(card.querySelector('.sale-left').textContent,/待提 2 台/);
    assert.doesNotMatch(card.textContent,/¥|原价小计|单价/);
    assert.equal(card.querySelector('.hold-ledger'),null);
    assert.equal(d.querySelector('#reservation-results a[href*="reservation_cancel"]'),null);
    await go(choice.hash);
    assert.ok(d.querySelector('#movement-form a[href="#movement?kind=reservation_pickup"]'));
    assert.match(d.querySelector('#movement-form').textContent,/剩余/);
    await go('#reservations');
    const lookup=d.querySelector('#reservation-search');
    assert.ok(lookup.elements.active_only.checked);
    lookup.requestSubmit();await tick();
    assert.ok(d.querySelector('#reservation-results a[href*="reservation_cancel"]'));
    assert.deepEqual([...d.querySelectorAll('.hold-card .sale-actions a')].map(a=>a.textContent.trim()),
      ['查看流水','取消留货','办理提货']);
    assert.equal(network(),0);
  }finally{dom.window.close();}
});
test('单品提货弹窗核对后只提交一次，回执中断按原操作查询',async()=>{
  const {dom,w,d}=await harness();
  try{
    for(const name of ['work-fees','billing','sales']){
      vm.runInContext(fs.readFileSync(require.resolve('../app/web/'+name+'.js'),'utf8'),dom.getInternalVMContext());
    }
    w.HTMLElement.prototype.scrollIntoView=()=>{};
    w.testApp.state.user.permissions=['reservation.pickup','work_fee.manage'];
    const row={id:'hold',version:2,customer_id:'c',customer:{id:'c',display_name:'样例'},
      model:{name:'型号A'},warehouse:{name:'一库'},remaining_quantity:3};
    const calls=[];
    w.api=async(path,method,body)=>{
      calls.push({path,body});
      if(path==='/billing/customers/c')return {available:0,due:0};
      if(path==='/drafts')return {id:'d',version:1,operation_id:'op',parameters:body.parameters,
        preview:{reservation:row,quantity:body.parameters.quantity,after:{on_hand:4}}};
      if(path==='/sales/single/op')throw new Error('连接中断');
      if(path==='/operations/op')return {state:'succeeded',result:{quantity:1,checkout:{amount:12000,received:0}}};
      throw new Error(path);
    };
    w.render=async()=>{};
    w.pickupDialog(row);
    const tick=()=>new Promise(resolve=>setImmediate(resolve));
    await tick();
    const form=d.querySelector('.pickup-dialog form');
    form.elements.quantity.value='1';
    form.elements.unit.value='120';
    form.elements.basis_note.value='样例自提';
    form.dispatchEvent(new w.Event('input'));
    form.requestSubmit();await tick();
    assert.match(form.querySelector('[data-preview]').textContent,/本单还剩 2 台/);
    form.requestSubmit();form.requestSubmit();await tick();
    assert.equal(form.querySelector('[type=submit]').textContent,'核验原提货结果');
    form.requestSubmit();await tick();
    assert.deepEqual(calls.map(c=>c.path),['/billing/customers/c','/drafts','/sales/single/op','/operations/op']);
    assert.equal(calls[2].body.unit,12000);
    assert.equal(calls[2].body.confirmation.parameters.reservation_id,'hold');
    assert.equal(form.isConnected,false);
  }finally{dom.window.close();}
});
test('要货单与单品留货共用提货弹窗，按原价展示、优惠后抵预付，核对后才提交',async()=>{
  const {dom,w,d}=await harness();
  try{
    for(const name of ['work-fees','billing','sales']){
      vm.runInContext(fs.readFileSync(require.resolve('../app/web/'+name+'.js'),'utf8'),dom.getInternalVMContext());
    }
    w.HTMLElement.prototype.scrollIntoView=()=>{};
    w.testApp.state.user.permissions=['reservation.pickup','work_fee.manage'];
    const calls=[];
    w.api=async(path,method,body)=>{
      if(path==='/billing/customers/c')return {available:0,due:0};
      calls.push({path,body});
    };
    w.render=async()=>{};
    w.saleDelivery({id:'sample',version:1,customer:'样例',customer_id:'c',prepaid_left:2000,
      lines:[{name:'示例配件',price:5000,gross:10000,total:9000,left:2000,qty:2000,picked:0,unit:'个'}]},'pickup');
    const tick=()=>new Promise(resolve=>setImmediate(resolve));
    await tick();
    const form=d.querySelector('.pickup-dialog form');
    assert.ok(form.querySelector('.pickup-inputs input[readonly]'));
    assert.match(form.querySelector('.checkout-balance').textContent,/70.00/);
    form.requestSubmit();await tick();
    assert.equal(calls.length,0);
    assert.equal(w.pickupStep({unit:'米',left:2}),0.001);
    assert.equal(w.pickupStep({unit:'个',left:1.5}),0.001);
    form.elements.q0.stepDown();
    assert.equal(form.elements.q0.value,'1');
    form.elements.q0.dispatchEvent(new w.Event('input',{bubbles:true}));
    assert.ok(form.querySelector('[data-preview]').hidden);
    assert.match(form.querySelector('.checkout-balance').textContent,/25.00/);
    form.requestSubmit();await tick();
    assert.match(form.querySelector('[data-preview]').textContent,/本单还剩 1 个/);
    form.requestSubmit();form.requestSubmit();await tick();
    assert.equal(calls.length,1);
    assert.equal(calls[0].path,'/sales/sample');
    assert.equal(calls[0].body.quantities[0],1000);
  }finally{dom.window.close();}
});
test('reset clears both stores and toolbar values, normal scenario retains resumable operation',async()=>{
  const {dom,w,d}=await harness();
  try{w.testApp.serviceStore.createDraft('额外虚构草稿');
    const warehouses=await w.FrontendMock.request('/catalog/warehouses'),models=await w.FrontendMock.request('/catalog/models');
    const saved=await w.FrontendMock.request('/drafts','POST',{kind:'inventory_inbound',parameters:{warehouse_id:warehouses[0].id,model_id:models[0].id,quantity:1,basis_note:'虚构恢复验证',occurred:{precision:'date',date:'2026-11-03'}}});
    w.history.replaceState(null,'','#inbound?draft='+saved.id);w.FrontendMock.setScenario('conflict');
    const scenario=d.querySelector('#demo-scenario');scenario.value='normal';scenario.dispatchEvent(new w.Event('change',{bubbles:true}));await new Promise(resolve=>setImmediate(resolve));assert.equal(w.testApp.serviceStore.drafts.length,2);
    assert.equal((await w.FrontendMock.request('/drafts/'+saved.id)).operation_id,saved.operation_id);assert.equal(d.querySelector('h1').textContent,'入库登记');assert.match(d.querySelector('#inbound-preview').textContent,/尚未提交/);
    d.querySelector('#demo-reset').click();await new Promise(resolve=>setImmediate(resolve));assert.equal(w.testApp.serviceStore.drafts.length,1);assert.equal(d.querySelector('h1').textContent,'工作台');assert.equal(w.FrontendMock.getScenario(),'normal');assert.equal(d.querySelector('#demo-role').value,'owner');assert.match(d.querySelector('#notice').textContent,/已重置/);
  }finally{dom.window.close();}
});
test('role switch limits service confirmation and settings; old privileged handlers recheck permission',async()=>{
  const {dom,w,d}=await harness();
  const go=async route=>{w.history.replaceState(null,'','#'+route);await w.testApp.render();};
  const role=async value=>{w.testApp.state.user=await w.FrontendMock.request('/auth/login','POST',{username:'demo-'+value,password:'demo'});};
  try{
    await go('settings');const ownerForm=d.querySelector('[data-account="demo-owner"]');const name=ownerForm.elements.name.value;
    await role('stock_operator');ownerForm.elements.name.value='越权变更';ownerForm.dispatchEvent(new w.Event('submit',{cancelable:true}));assert.equal(w.testApp.serviceStore.accounts[0].name,name);assert.match(d.querySelector('#notice').textContent,/无权/);
    await go('service-draft');assert.equal(d.querySelector('#service-draft-form'),null);assert.match(d.querySelector('#main').textContent,/需要相应职责/);
    await go('settings');assert.equal(d.querySelector('[data-account]'),null);assert.equal(d.querySelector('[data-manual-state]'),null);
    const manual=w.testApp.serviceStore.addManual({name:'虚构角色验证手册',model:'B',version:'v2',source:'虚构资料',pages:'1'});
    await role('technician');await go('settings');assert.ok(d.querySelector('[data-manual-state="reviewed"]'));assert.equal(d.querySelector('#service-new-manual'),null);
    await go('service-draft');const form=d.querySelector('#service-draft-form');form.elements.association.value='demo-c1';form.elements.association.dispatchEvent(new w.Event('change',{bubbles:true}));form.dispatchEvent(new w.Event('submit',{cancelable:true}));assert.equal(d.querySelector('#service-confirm-form'),null);assert.match(d.querySelector('dialog').textContent,/须交由获授权/);assert.equal(manual.status,'review');assert.equal(w.testApp.serviceStore.drafts[0].status,'draft');
  }finally{dom.window.close();}
});
test('shared picker customer selection associates identity before validation and permits explicit archive',async()=>{
  const {dom,w,d}=await harness();
  try{
    w.history.replaceState(null,'','#service-draft');await w.testApp.render();
    const picker=d.querySelector('#service-draft-form .enhanced-picker');picker.querySelector('.picker-trigger').click();picker.querySelectorAll('[role=option]')[1].click();
    const form=d.querySelector('#service-draft-form');assert.equal(form.elements.association.value,'demo-c1');assert.equal(form.elements.phone.value,'13800000000');assert.equal(d.querySelector('#service-preview').disabled,false);assert.equal(form.elements.date.value,'');
    form.dispatchEvent(new w.Event('submit',{cancelable:true}));const confirm=d.querySelector('#service-confirm-form');assert.ok(confirm);confirm.elements.confirmed.checked=true;confirm.dispatchEvent(new w.Event('submit',{cancelable:true}));await new Promise(resolve=>setImmediate(resolve));assert.match(d.querySelector('h1').textContent,/模拟归档完成/);assert.equal(w.testApp.serviceStore.records.at(-1).date,'');
  }finally{dom.window.close();}
});
