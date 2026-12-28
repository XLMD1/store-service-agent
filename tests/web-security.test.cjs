const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {JSDOM} = require('jsdom');

async function security(t, role, mobile) {
  const {window} = new JSDOM('<main id="workspace"><details class="workbench-preferences account-panel"><div class="lan-actions"></div></details></main>', {runScripts:'outside-only'});
  t.after(()=>window.close());
  const $ = selector=>window.document.querySelector(selector);
  window.HTMLDialogElement.prototype.showModal = function(){this.open=true;};
  window.HTMLDialogElement.prototype.close = function(){this.onclose();};
  const writes = [];
  Object.assign(window, {
    $, state:{user:{id:'sample', username:'sample', roles:[role]}},
    esc:String, icon:()=>'', FormState:require('../app/web/form-state.js'),
    field:(_,name,value,attrs,type)=>`<input name="${name}" type="${type}" ${attrs}>`,
    api:async(path,method)=>{
      if(!method)return {uid:'sample', mobile};
      writes.push(path);
      return {code:'SAMPLE-ONLY'};
    }
  });
  window.eval(readFileSync(require.resolve('../app/web/security.js'),'utf8'));
  window.AccountSecurity.bind();
  $('#account-security-open').click();
  await new Promise(resolve=>setImmediate(resolve));
  return {$,window,writes};
}

test('师傅和使用手机的老板看不到恢复码入口', async t=>{
  for(const [role,mobile] of [['technician',false],['technician',true],['owner',true]]){
    const {$}=await security(t,role,mobile);
    assert.equal($('#account-security nav').hidden,true);
    assert.equal($('#change-password').hidden,false);
  }
});

test('老板本机生成恢复码需确认，关闭后移除明文', async t=>{
  const {$,window,writes}=await security(t,'owner',false);
  assert.equal($('#account-security nav').hidden,false);
  $('#account-security nav button:last-child').click();
  const form=$('#issue-recovery');
  form.elements.current.value='sample-password';
  window.confirm=()=>false;
  form.requestSubmit();
  assert.deepEqual(writes,[]);
  window.confirm=()=>true;
  form.requestSubmit();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(writes,['/devices/recovery-code']);
  assert.equal($('#account-security code').textContent,'SAMPLE-ONLY');
  $('[data-done]').click();
  assert.equal($('#workspace').textContent.includes('SAMPLE-ONLY'),false);
});
