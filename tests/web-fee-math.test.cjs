'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const context=vm.createContext({esc:String});
vm.runInContext(fs.readFileSync(require.resolve('../app/web/work-fees.js'),'utf8'),context);
const report={items:[{name:'基础工费',quantity:2,amount_cents:60000},
  {name:'上门费',quantity:1,amount_cents:5000},{name:'高空作业费',quantity:1,amount_cents:10000}]};

test('金额展示分组并保留两位小数，表单仍按原始小数解析为分',()=>{
  const display=vm.runInContext('feeMoney',context);
  assert.equal(display(null),'—');
  assert.equal(display(0),'¥0.00');
  assert.equal(display(1234567),'¥12,345.67');
  assert.equal(context.feeCents('12345.67'),1234567);
  assert.throws(()=>context.feeCents('12,345.67'));
});

test('基础工费和附加费按分项合计，不再乘数量，自扣仅抵一次',()=>{
  const pending=context.claimBreakdown({state:'review',report:{...report,pending_deduction:{amount_cents:20000}}});
  assert.ok(pending.includes('¥600.00 + ¥50.00 + ¥100.00 − ¥200.00 = ¥550.00'));
  assert.ok(pending.includes('预计还需支付'));
  const confirmed=context.claimBreakdown({state:'payable',report,confirmed_cents:75000,
    settlement:{parts:[{action:'deducted',amount_cents:20000}]}});
  assert.ok(confirmed.includes('已确认抵扣'));
  assert.ok(confirmed.includes('¥550.00'));
  assert.ok(!confirmed.includes('待核对'));
});

test('老板调整核定金额后按实付与抵扣分笔计算，作废不展示待付',()=>{
  const html=context.claimBreakdown({state:'payable',report,confirmed_cents:70000,
    settlement:{parts:[{action:'deducted',amount_cents:20000},{action:'paid',amount_cents:13000},
      {action:'paid',amount_cents:7000}]}});
  assert.ok(html.includes('¥700.00 − ¥200.00 − ¥200.00 = ¥300.00'));
  assert.ok(html.includes('¥750.00'));
  assert.ok(!context.claimBreakdown({state:'cancelled',report}).includes('还需支付'));
});

test('工费表保留旧数量，增删自填项目后重新合计，空金额不提交',()=>{
  const {JSDOM}=require('jsdom');
  const {window}=new JSDOM('<form><table><tbody data-fee-items></tbody></table><button type="button" data-add-fee-item></button><output data-fee-total></output><input name="worked_on"></form>');
  context.Event=window.Event;
  const form=window.document.querySelector('form');
  form.querySelector('tbody').innerHTML=context.feeTableRow(report.items[0]);
  // The page uses bubbling input events to mark editable forms as unsaved.
  let edits=0;
  window.document.body.addEventListener('input',()=>{edits++;});
  context.bindFeeItems(form);
  const total=form.querySelector('output');
  assert.equal(total.textContent,'¥600.00');
  assert.equal(edits,0);
  form.querySelector('[data-add-fee-item]').click();
  assert.equal(edits,1);
  assert.equal(total.textContent,'待填写');
  assert.throws(()=>context.reportPayload(form,'样例'),/项目和金额/);
  form.elements.item_name[1].value='自填项目';
  form.elements.item_amount[1].value='10.25';
  form.elements.item_amount[1].dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(total.textContent,'¥610.25');
  assert.equal(edits,2);
  const payload=context.reportPayload(form,'样例');
  assert.equal(payload.items[0].quantity,2);
  assert.equal(payload.items[1].name,'自填项目');
  form.querySelectorAll('[data-remove-fee-item]')[1].click();
  assert.equal(total.textContent,'¥600.00');
  assert.equal(edits,3);
  window.close();
});

test('打开我的工费可以直接返回，编辑无工单记工后才提示',async()=>{
  const {JSDOM}=require('jsdom');
  const {window:w}=new JSDOM('<div id="app"></div>',{
    url:'http://localhost/#work-fees?state=assigned',runScripts:'outside-only'
  });
  try{
    w.module={exports:{}};
    w.scrollTo=()=>{};
    w.matchMedia=()=>({matches:false});
    let prompts=0;
    w.confirm=()=>{prompts++;return false;};
    const scripts=['movements','form-state','billing','work-fees','app'].map(name=>
      fs.readFileSync(require.resolve('../app/web/'+name+'.js'),'utf8')).join('\n');
    await w.eval(scripts+`
      state.user={username:'样例师傅',roles:['technician'],permissions:['work_fee.report']};
      api=async path=>path==='/version'?{version:'test'}:{items:[]};
      render=()=>{};
      document.addEventListener('click',followLink,true);
      workFeesPage();
    `);
    const back=w.document.querySelector('.page-back');
    const form=w.document.querySelector('#fee-new-report');
    assert.ok(form);
    const original=w.location.hash;
    back.click();
    assert.equal(prompts,0);
    assert.equal(w.location.hash,'#home');
    w.history.replaceState(null,'',original);
    form.querySelector('[data-add-fee-item]').click();
    back.click();
    assert.equal(prompts,1);
    assert.equal(w.location.hash,original);
  }finally{w.close();}
});

test('部分自扣后默认登记余款，补记自扣时清空金额和确认，未核对的申请优先',()=>{
  const {JSDOM}=require('jsdom');
  const row={state:'payable',confirmed_cents:8000,remaining_cents:4000,report,
    settlement:{parts:[{action:'deducted',amount_cents:4000}]}};
  const scope=vm.createContext({esc:String,location:{hash:'#work-fee'},
    field:(label,name,value)=>`<label class="field"><span>${label}</span><input name="${name}" value="${value}"></label>`,
    check:()=>'<input type="checkbox" name="confirmed">'});
  vm.runInContext(fs.readFileSync(require.resolve('../app/web/work-fees.js'),'utf8'),scope);
  const {window}=new JSDOM(scope.feeDecisionFields(row));
  const form=window.document.querySelector('form');
  scope.bindFeeDecision(form,row);
  assert.equal(form.elements.action.value,'paid');
  assert.equal(form.elements.part.value,'40.00');
  assert.equal(form.querySelector('[data-more-fees]').open,false);
  const unpaid=scope.feeDecisionFields({...row,settlement:null,remaining_cents:8000});
  assert.doesNotMatch(unpaid,/已确认自扣|补记再次自扣|师傅已自行扣取工费|data-mode="deducted"/);
  assert.match(unpaid,/data-mode="correct_amount"/);
  assert.match(unpaid,/还需支付 <strong>¥80.00/);
  const partPaid=scope.feeDecisionFields({...row,settlement:{action:'paid',amount_cents:4000}});
  assert.match(partPaid,/data-mode="reopen"/);
  assert.doesNotMatch(partPaid,/data-mode="deducted"|data-mode="correct_amount"/);
  form.elements.confirmed.checked=true;
  form.querySelector('[data-mode=deducted]').click();
  assert.equal(form.elements.action.value,'deducted');
  assert.equal(form.elements.part.value,'');
  assert.equal(form.elements.confirmed.checked,false);
  form.querySelector('[data-mode=paid]').click();
  assert.equal(form.elements.part.value,'40.00');
  assert.match(scope.feeDecisionFields({...row,report:{...report,pending_deduction:{amount_cents:1000}}}),/确认扣取/);
  assert.doesNotMatch(scope.feeDecisionFields({...row,state:'deducted',remaining_cents:0}),/补记再次自扣|确认门店已付款/);
  window.close();
});

test('已付、已扣和混合结清只显示结清提示和折叠撤销入口',()=>{
  for(const state of ['paid','deducted','mixed']){
    const html=context.feeDecisionFields({state,remaining_cents:0,confirmed_cents:8000,
      settlement:{action:'paid',amount_cents:4000}});
    assert.match(html,/工费已结清/);
    assert.match(html,/更多操作[\s\S]*撤销最近一笔结算/);
    assert.doesNotMatch(html,/<form|<details[^>]* open|处理工费/);
  }
});
