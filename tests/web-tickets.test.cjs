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
    {...item,id:'d',state:'done',callback:'2026-12-12',calendar_visits:[{day:'2026-12-09',state:'done',workers:['甲'],note:'安装完成'}]},
    {...item,id:'e',state:'done',callback:'2026-12-13'},
    {...item,id:'f',voided:true,due:'2026-12-10'}
  ]};
  vm.runInContext(`
    const $=s=>document.querySelector(s),esc=s=>String(s??''),hasPermission=()=>true;
    const shell=(title,subtitle,body)=>$('main').innerHTML=body;
    const field=(_,name)=>'<input name="'+name+'">';
    const api=()=>window.data;
  `+fs.readFileSync(require.resolve('../app/web/tickets.js'),'utf8'),dom.getInternalVMContext());
  try{
    await w.ticketsPage(new URLSearchParams());
    for(const [key,ids] of Object.entries({all:'abcde',new:'a',scheduled:'b',progress:'c',done:'de'})){
      const button=doc.querySelector('[data-status='+key+']');
      assert.equal(button.querySelector('strong').textContent,String(ids.length));
      button.click();
      assert.deepEqual([...doc.querySelectorAll('.ticket-line')].map(a=>a.hash),[...ids].map(id=>'#tickets?id='+id));
    }
    assert.equal(doc.querySelectorAll('.ticket-counts button').length,5);
    const more=doc.querySelector('#ticket-more');
    for(const [key,id] of Object.entries({parts:'c',overdue:'a',calls:'d'})){
      more.value=key;
      more.dispatchEvent(new w.Event('change'));
      assert.deepEqual([...doc.querySelectorAll('.ticket-line')].map(a=>a.hash),['#tickets?id='+id]);
    }
    doc.querySelector('#reset-ticket').click();
    assert.equal(doc.querySelector('.ticket-views a').hash,'#tickets?view=history');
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
  }finally{w.close();}
});
