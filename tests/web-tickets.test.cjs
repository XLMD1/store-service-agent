'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');

test('工单看板按北京时间筛选预约、回访和重复派工，排除作废档案',async()=>{
  const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://example.test/#tickets'});
  const {window:w}=dom;
  const doc=w.document;
  const item={state:'new',created:'2026-12-10',workers:[],fields:{problem:'样例报修'},visits:0};
  w.data={today:'2026-12-12',items:[
    {...item,id:'a',due:'2026-12-11'},
    {...item,id:'b',state:'scheduled',due:'2026-12-12',visits:1,workers:['甲','乙']},
    {...item,id:'c',state:'parts',visits:2},
    {...item,id:'d',state:'done',callback:'2026-12-12'},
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
    for(const [key,ids] of Object.entries({all:'abcde',overdue:'a',repeat:'c',open:'abc',calls:'d'})){
      const button=doc.querySelector('[data-status='+key+']');
      assert.equal(button.querySelector('strong').textContent,String(ids.length));
      button.click();
      assert.deepEqual([...doc.querySelectorAll('.ticket-line')].map(a=>a.hash),[...ids].map(id=>'#tickets?id='+id));
    }
    doc.querySelector('#reset-ticket').click();
    doc.querySelector('#calendar-view').click();
    doc.querySelector('[data-date="2026-12-12"]').click();
    assert.equal(doc.querySelectorAll('.ticket-line').length,2);
  }finally{w.close();}
});
