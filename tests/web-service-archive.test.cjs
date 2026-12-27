'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');

const archiveScript=fs.readFileSync(require.resolve('../app/web/service-archive.js'),'utf8');
const contact={id:'contact-1',name:'测试客户',phone:'0000000000',address:'样例小区 101',
  summary:{problem:'设备报错',error_code:'E3'},archived_at:'2026-12-12T01:00:00Z'};
const record={
  id:'record-1',fields:{problem:'间歇停机 <样例>',model:'样例型号',repair_date_precision:'unknown',
    treatment:'检查接线'},status:'active',archived_at:'2026-11-18T00:00:00Z',source_id:'source-1',
};

function archiveHarness(handler){
  const dom=new JSDOM('<main id="main"></main>',{url:'https://example.test/#service-search',runScripts:'outside-only'});
  dom.window.archiveRequest=handler;
  vm.runInContext(`
    const $=selector=>document.querySelector(selector);
    const state={};
    const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const shell=(title,subtitle,content,action='')=>$('#main').innerHTML=action+content;
    const field=(label,name,value)=>'<label>'+label+'<input name="'+name+'" value="'+esc(value)+'"></label>';
    const icon=name=>'<svg aria-hidden="true" data-icon="'+name+'"></svg>';
    const stamp=value=>value;
    const hasPermission=()=>true;
    const api=window.archiveRequest;
    const FormState={freezeWhile:async(form,action)=>action()};
  `+fs.readFileSync(require.resolve('../app/web/tickets.js'),'utf8')+'\n'+archiveScript+'\nObject.assign(window,{archiveSearchPage,archiveHistoryPage});',dom.getInternalVMContext());
  return {dom,w:dom.window,doc:dom.window.document};
}

const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('草稿和售后任务共用客户归属选择，同号不预选，已关联不可改绑',()=>{
  const {dom,w,doc}=archiveHarness(()=>{});
  try{
    const form=doc.createElement('form');
    doc.body.append(form);
    const rows=[{id:'a',name:contact.name},{id:'b',name:contact.name,phone:contact.phone,note:'城东'}];
    form.innerHTML=w.archiveCustomerFields({contact,ownership:{customers:rows,unlinked:[]}});
    assert.equal(form.checkValidity(),false);
    assert.equal(form.querySelector('input').value,'b');
    form.querySelector('input').click();
    assert.equal(w.archiveCustomerChoice(form).customer_id,'b');
    form.querySelector('[value=new]').click();
    assert.equal(w.archiveCustomerChoice(form).create_customer,true);
    form.innerHTML=w.archiveCustomerFields({contact,ownership:{linked:rows[1]}});
    assert.match(form.textContent,/城东/);
    assert.equal(form.querySelector('input'),null);
    form.innerHTML=w.archiveCustomerFields({contact,ownership:{customers:[],unlinked:[]}});
    assert.equal(w.archiveCustomerChoice(form).create_customer,true);
  }finally{w.close();}
});

test('同名时电话优先，其次地址，备注可区分客户，取消重复建档不写入',async()=>{
  const rows=[
    {id:'a',display_name:contact.name,note:'姓名'},
    {id:'b',display_name:'样例乙',address:'样例小区101',note:'地址'},
    {id:'c',display_name:'样例丙',phone:'000-0000000',note:'电话'},
    {id:'d',display_name:contact.name,phone:contact.phone,note:'城东'},
  ];
  const writes=[];
  const {dom,w,doc}=archiveHarness(async(path,method)=>method?writes.push(path):rows);
  try{
    const panel=doc.createElement('details');
    doc.querySelector('main').append(panel);
    await w.showStockLink(panel,contact.id,contact,true);
    assert.match(panel.querySelector('.link-warning').textContent,/同名同电话/);
    assert.deepEqual([...panel.querySelectorAll('.link-results button')].map(b=>b.textContent.match(/编号 (\w)/)[1]),['d','c','b','a']);
    const input=panel.querySelector('input');
    input.value='城东';input.oninput();
    assert.equal(panel.querySelectorAll('.link-results button').length,1);
    w.HTMLDialogElement.prototype.showModal=()=>{};
    w.confirm=()=>false;
    panel.querySelector('[data-edit-profile]').click();
    await tick();
    const form=doc.querySelector('#customer-editor');
    assert.match(form.querySelector('.customer-hint').textContent,/同名同电话/);
    await form.onsubmit({preventDefault(){}});
    assert.deepEqual(writes,[]);
  }finally{w.close();}
});

test('新增客户仅提示同电话未关联档案，换号清除勾选，不选只建档',async()=>{
  const writes=[];
  const {dom,w,doc}=archiveHarness(async(path,method,body)=>{
    if(method==='POST'){writes.push({path,body});return {id:'new'};}
    return [
      {id:null,contact_id:'first',display_name:'样例甲',address:'一号楼',phone:'13800000000'},
      {id:null,contact_id:'second',display_name:'样例乙',address:'二号楼',phone:'13800000000'},
      {id:null,contact_id:'third',display_name:'样例甲',phone:'13900000000'},
      {id:'linked',display_name:'已有客户',phone:'13800000000'},
    ];
  });
  try{
    w.HTMLDialogElement.prototype.showModal=()=>{};
    w.HTMLDialogElement.prototype.close=()=>{};
    w.customerEditor('create');
    await tick();
    const form=doc.querySelector('#customer-editor');
    const phone=value=>{form.elements.phone.value=value;form.oninput();};
    form.elements.display_name.value='样例甲';
    phone('');
    assert.ok(doc.querySelector('.history-matches').hidden);
    phone('138-0000-0000');
    assert.equal(doc.querySelectorAll('.history-matches input').length,2);
    assert.equal(doc.querySelector('.primary').textContent,'仅新增客户');
    doc.querySelector('.history-matches input').click();
    assert.match(doc.querySelector('.primary').textContent,/关联 1/);
    phone('13900000000');
    assert.equal(doc.querySelectorAll('.history-matches input:checked').length,0);
    await form.onsubmit({preventDefault(){}});
    assert.equal(writes[0].path,'/catalog/customers');
    assert.ok(!writes[0].body.contacts);
  }finally{w.close();}
});

test('旧服务地址可沿用原资料建档，相似客户需人工选择，取消不写入',async()=>{
  const writes=[];
  const {dom,w,doc}=archiveHarness(async(path,method,body)=>{
    if(method==='POST'){writes.push({path,body});return {id:'new'};}
    return [{id:'a',display_name:'样例乙',phone:contact.phone}];
  });
  try{
    const panel=doc.createElement('details');
    doc.querySelector('main').append(panel);
    await w.showStockLink(panel,contact.id,contact,true);
    assert.match(panel.querySelector('.link-results').textContent,/样例乙/);
    w.confirm=()=>false;
    panel.querySelector('.link-results button').click();
    panel.querySelector('[data-register]').click();
    assert.equal(writes.length,0);
    w.confirm=()=>true;
    panel.querySelector('[data-register]').click();
    await tick();
    assert.equal(writes.length,1);
    assert.equal(writes[0].path,'/tickets/contacts/contact-1/customer/new');
    assert.deepEqual({...writes[0].body},{confirmed:true,display_name:contact.name,phone:contact.phone,address:contact.address});
  }finally{dom.window.close();}
});

test('客户按实际业务交叉筛选，未开单地址只进全部，历史档案可关联',async()=>{
  const {dom,w,doc}=archiveHarness(async()=>[
    {id:'a',display_name:'仅登记甲',contacts:[{name:'样例联系人'}],pending:null,ticket_kinds:[]},
    {id:'b',display_name:'乙',contacts:[],pending:0,ticket_kinds:['installation','repair']},
    {id:null,display_name:'丙',contact_id:'c',contacts:[],pending:null,ticket_kinds:['repair']},
  ]);
  try{
    for(const [view,names] of [['all',['仅登记甲','乙','丙']],['stock',['乙']],['installation',['乙']],['repair',['乙','丙']]]){
      w.location.hash=view==='all'?'service-search':'service-search?view='+view;
      await w.archiveSearchPage();
      assert.equal(doc.querySelector('#create-customer').textContent.trim(),'新增客户');
      assert.equal(doc.querySelector('.customer-views [aria-current]').textContent,doc.querySelector('#customer-count').firstChild.textContent.trim());
      assert.equal(doc.querySelector('#stock-search a[href*="view=history"]'),null);
      assert.deepEqual([...doc.querySelectorAll('tbody th .directory-person strong')].map(a=>a.textContent.trim()),names);
    }
    assert.equal(doc.querySelector('tbody tr:last-child th a').hash,'#service-search?contact=c');
    assert.equal(doc.querySelector('tbody tr:last-child .directory-addresses a').hash,'#service-detail?contact=c');
    assert.equal(doc.querySelector('tbody tr:last-child a[href*="reservation"]'),null);
  }finally{dom.window.close();}
});

test('archive search keeps same-phone addresses separate in the results table and restores the query after returning',async()=>{
  const calls=[];
  const {dom,w,doc}=archiveHarness(async(path,method,body)=>{
    if(path==='/catalog/customers')return [{display_name:'库存样例',phone:contact.phone}];
    calls.push({path,method,query:body.q,offset:body.offset});
    if(body.q==='无匹配')return {items:[],next_offset:null};
    return body.offset?{items:[{...contact,id:'second-page'}],next_offset:null}
      :{items:[contact,{...contact,id:'contact-2',address:'样例小区 202'}],next_offset:50};
  });
  try{
    let filters={},offset=0;
    const draw=()=>w.ticketAddressResults(doc.querySelector('main'),filters,offset,false,(q,n)=>{filters=q;offset=n;});
    await draw();
    assert.equal(calls[0].path,'/service-records/directory');
    assert.equal(doc.querySelector('.ticket-history a'),null);
    assert.ok(doc.querySelector('details [name=model]'));
    assert.ok(doc.querySelector('details [name=error_code]'));
    assert.match(doc.querySelector('#service-history-results').textContent,/设备报错/);
    const form=doc.querySelector('form');
    form.elements.q.value=contact.phone;
    form.requestSubmit();
    await tick();
    const table=doc.querySelector('#service-history-results table');
    assert.equal(table.querySelector('a[href*="kind=installation"]').hash,'#tickets?new=1&kind=installation&contact=contact-1');
    assert.deepEqual([...table.querySelectorAll('tbody a.button')].map(link=>link.hash),
      ['#service-detail?contact=contact-1','#service-detail?contact=contact-2']);
    assert.match(table.textContent,/样例小区 202/);
    assert.equal(doc.querySelector('#stock-lookup a').hash,'#service-search?reuse=1');
    doc.querySelector('[data-history-next]').click();
    await tick();
    await draw();
    assert.equal(calls.at(-1).offset,50);
    assert.equal(calls.at(-1).query,contact.phone);
    assert.equal(calls.at(-1).method,'POST');
    assert.equal(doc.querySelector('form').elements.q.value,contact.phone);
    doc.querySelector('form').elements.q.value='无匹配';
    doc.querySelector('form').requestSubmit();
    await tick();
    assert.match(doc.querySelector('#service-history-results').textContent,/暂无符合条件的档案/);
  }finally{dom.window.close();}
});

test('history table keeps unknown dates and record controls together when a row is expanded',async()=>{
  const {dom,w,doc}=archiveHarness(()=>({contact,items:[record,{...record,id:'record-2',status:'voided',
    source_id:null,fields:{...record.fields,repair_date:'2026-10',repair_date_precision:'month'}}],next_offset:null}));
  try{
    await w.archiveHistoryPage(new w.URLSearchParams({contact:contact.id}));
    const table=doc.querySelector('table');
    assert.match(table.textContent,/维修日期未知/);
    const toggle=table.querySelector('button[aria-controls="archive-record-1"]');
    const details=doc.getElementById('archive-record-1');
    assert.equal(details.hidden,true);
    toggle.click();
    assert.equal(toggle.getAttribute('aria-expanded'),'true');
    assert.equal(details.hidden,false);
    assert.match(details.textContent,/检查接线/);
    assert.match(details.textContent,/补充处理结果/);
    assert.ok(details.querySelector('a[href="#source?id=source-1"]'));
    assert.match(table.textContent,/2026-10（仅知月份）/);
    assert.match(table.textContent,/已作废/);
    assert.equal(doc.getElementById('archive-record-2').querySelector('a[href^="#source"]'),null);
    toggle.click();
    assert.equal(details.hidden,true);
  }finally{dom.window.close();}
});
