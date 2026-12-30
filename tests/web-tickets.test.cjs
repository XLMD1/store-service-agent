'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');

test('工单看板按北京时间筛选上门结果及回访，日历图例可切换，排除作废档案',async()=>{
  const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://example.test/#tickets'});
  const {window:w}=dom;
  const doc=w.document;
  const item={state:'new',calendar_visits:[],created:'2026-12-10',workers:[],fields:{problem:'样例报修'},visits:0};
  w.data={today:'2026-12-12',items:[
    {...item,id:'a',due:'2026-12-11'},
    {...item,id:'b',state:'scheduled',due:'2026-12-12',visits:1,workers:['甲','乙'],calendar_visits:[{day:'2026-12-12',state:'scheduled',workers:['甲','乙']}]},
    {...item,id:'c',state:'parts',visits:2},
    {...item,id:'d',state:'done',completed_on:'2026-12-11',callback:'2026-12-12',calendar_visits:[{day:'2026-12-09',state:'done',workers:['甲'],note:'安装完成'}]},
    {...item,id:'e',state:'done',completed_on:'2026-12-12',callback:'2026-12-13'},
    {...item,id:'f',voided:true,due:'2026-12-10'}
  ]};
  vm.runInContext(`
    const $=s=>document.querySelector(s),esc=s=>String(s??''),hasPermission=()=>true;
    const shell=(title,subtitle,body)=>$('main').innerHTML=body;
    const field=(_,name)=>'<input name="'+name+'">',icon=()=>'';
    const api=()=>window.data;
    const serviceHistoryLink=id=>'#service-detail?contact='+id;
  `+fs.readFileSync(require.resolve('../app/web/tickets.js'),'utf8'),dom.getInternalVMContext());
  try{
    await w.ticketsPage(new URLSearchParams());
    for(const [key,ids] of Object.entries({all:'abcde',new:'a',scheduled:'b',progress:'c',done:'de'})){
      const button=doc.querySelector('[data-status='+key+']');
      assert.equal(button.querySelector('strong').textContent,String(ids.length));
      button.click();
      assert.deepEqual([...doc.querySelectorAll('.ticket-line')].map(a=>a.hash),[...ids].map(id=>'#tickets?id='+id));
    }
    assert.equal(doc.querySelectorAll('.ticket-counts button').length,7);
    const more=doc.querySelector('#ticket-more');
    for(const [key,id] of Object.entries({parts:'c',overdue:'a',calls:'d'})){
      more.value=key;
      more.dispatchEvent(new w.Event('change'));
      assert.deepEqual([...doc.querySelectorAll('.ticket-line')].map(a=>a.hash),['#tickets?id='+id]);
    }
    doc.querySelector('#reset-ticket').click();
    assert.equal(doc.querySelector('.ticket-views a'),null);
    assert.ok(doc.querySelector('.ticket-toolbar > a[href="#sources"]'));
    assert.equal(doc.querySelector('a[href*="view=addresses"]'),null);
    w.data.items[0].fields={address:'样例 Ａ 区',phone:'138 0000 12-34'};
    const q=doc.querySelector('[name=ticket_q]');
    for(const term of ['样例a区','1234']){
      q.value=term;
      q.oninput();
      assert.equal(doc.querySelectorAll('.ticket-line').length,1);
    }
    q.value='';
    q.oninput();
    doc.querySelector('#calendar-view').click();
    assert.equal(doc.querySelector('#calendar-view').getAttribute('aria-pressed'),'true');
    assert.ok(doc.querySelector('.ticket-counts').hidden);
    const select=k=>doc.querySelector('[data-group='+k+']').click();
    select('done');
    assert.equal(doc.querySelectorAll('.ticket-line').length,1);
    select('callback');
    assert.equal(doc.querySelectorAll('.ticket-line').length,2);
    select('callback');
    assert.equal(doc.querySelectorAll('.ticket-line').length,5);
    doc.querySelector('[data-date="2026-12-09"]').click();
    assert.equal(doc.querySelectorAll('.ticket-line').length,1);
    assert.match(doc.querySelector('.ticket-line').textContent,/安装完成/);
    doc.querySelector('[data-date="2026-12-12"]').click();
    assert.equal(doc.querySelectorAll('.ticket-line').length,2);
    w.data.history=[{record_id:'old',contact_id:'one',created:'2025-01-01',fields:{problem:'历史样例'}}];
    await w.ticketsPage(new URLSearchParams('view=history'));
    assert.equal(doc.querySelectorAll('.ticket-line').length,1);
    assert.equal(doc.querySelector('.ticket-line').hash,'#service-detail?contact=one&record=old');
    doc.querySelector('#reset-ticket').click();
    const end=doc.querySelector('[name=ticket_end]');
    end.value='2025-01-01';
    end.onchange();
    assert.equal(doc.querySelectorAll('.ticket-line').length,1);
    const start=doc.querySelector('[name=ticket_start]');
    start.value='2026-12-09';
    start.onchange();
    assert.match(doc.querySelector('#ticket-rows').textContent,/不能晚于/);
    end.value=start.value;
    const basis=doc.querySelector('#ticket-basis');
    assert.equal(basis.selectedOptions[0].textContent,'建单日 / 归档日');
    basis.value='visit';
    basis.onchange();
    assert.equal(doc.querySelector('.ticket-line').hash,'#tickets?id=d');
    assert.match(doc.querySelector('.ticket-summary').textContent,/按建单日或归档日从新到旧/);
    basis.value='completed';
    start.value='2026-12-11';end.value='2026-12-12';basis.onchange();
    const dates=()=>[...doc.querySelectorAll('.ticket-line time')].map(t=>t.textContent);
    assert.deepEqual(dates(),['2026-12-12','2026-12-11']);
    assert.match(doc.querySelector('.ticket-summary').textContent,/按完工日/);
    start.value=end.value;start.onchange();
    assert.equal(doc.querySelector('.ticket-line').hash,'#tickets?id=e');
    end.value=start.value='';end.onchange();
    assert.deepEqual(dates(),['2026-12-12','2026-12-11']);
    doc.querySelector('#reset-ticket').click();
    assert.equal(basis.value,'created');
    assert.equal(dates().length,6);
  }finally{w.close();}
});
