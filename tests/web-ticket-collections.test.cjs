'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

test('工单直接显示本单有效代收，登记部分上交后原位更新三项金额',async()=>{
  const {window:w}=new JSDOM('<main id="main"><section id="ticket-billing"></section></main>',{
    url:'http://example.test/#tickets?id=ticket-one',runScripts:'outside-only'
  });
  const panel=w.document.querySelector('#ticket-billing');
  const collection={id:'collection-one',kind:'collection',source:'ticket-one',valid:true,
    actor:'样例师傅',day:'2026-12-22',amount:10000,held:5000};
  const rows=[
    collection,
    {...collection,id:'collection-two',amount:2500,held:0},
    {...collection,id:'other-ticket',source:'ticket-two'},
    {...collection,id:'voided',valid:false},
    {id:'handover-one',source:collection.id,kind:'handover',day:collection.day,amount:3000,valid:true},
    {id:'handover-two',source:'collection-two',kind:'handover',day:collection.day,amount:2500,valid:true},
    {id:'voided-handover',source:collection.id,kind:'handover',day:collection.day,amount:5000,valid:false}
  ];
  const bill={name:'样例客户',due:0,advance:0,available:0,rows,sources:[],allocations:[],unpaid:{},unallocated:{}};
  const submitted=[];
  try{
    w.module={exports:{}};
    w.testAPI=async (path,method,data)=>{
      if(path==='/tickets/contacts/contact-one/customer')return {customer_id:'customer-one'};
      assert.equal(path,'/billing/customers/customer-one');
      if(method==='POST'){
        submitted.push(data);
        collection.held-=data.amount;
        rows.push({...data,id:'new-handover',valid:true});
        return {};
      }
      return bill;
    };
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
    const scripts=['movements','form-state','work-fees','billing','app'].map(name=>
      fs.readFileSync(require.resolve('../app/web/'+name+'.js'),'utf8')).join('\n');
    w.eval(scripts+`
      api=window.testAPI;
      notify=()=>{};
      window.ticketBilling=ticketBilling;
    `);
    await w.ticketBilling(panel,{id:'ticket-one',contact_id:'contact-one'},true);
    const box=()=>panel.querySelector('.ticket-collections');
    const amounts=()=>[...box().querySelectorAll('dd')].map(node=>node.textContent);
    assert.deepEqual(amounts(),['¥125.00','¥55.00','¥50.00']);
    assert.match(box().textContent,/已抵扣工费 ¥20.00/);
    assert.equal(box().querySelectorAll('li').length,2);
    assert.equal(box().querySelectorAll('button').length,1);
    assert.equal(panel.querySelector('details').open,false);
    assert.equal(panel.querySelector('[data-row=collection-one] [data-kind=handover]'),null);
    box().querySelector('button').click();
    const form=w.document.querySelector('dialog form');
    assert.equal(form.elements.amount.value,'50.00');
    form.elements.amount.value='50.01';
    form.elements.note.value='已交现金';
    await form.onsubmit(new w.Event('submit'));
    assert.equal(submitted.length,0);
    assert.match(form.querySelector('[role=alert]').textContent,/不超过 ¥50.00/);
    form.elements.amount.value='20.00';
    await form.onsubmit(new w.Event('submit'));
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(submitted.map(({kind,source,amount,confirmed})=>[kind,source,amount,confirmed]),
      [['handover','collection-one',2000,true]]);
    assert.deepEqual(amounts(),['¥125.00','¥75.00','¥30.00']);
    assert.equal(panel.querySelector('details').open,false);
    await w.ticketBilling(panel,{id:'no-receipts',contact_id:'contact-one'},true);
    assert.equal(box(),null);
  }finally{w.close();}
});
