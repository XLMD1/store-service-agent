const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {JSDOM}=require('jsdom');

async function page(t,info){
  const {window}=new JSDOM('<main></main>',{runScripts:'outside-only',url:'http://localhost/#devices'});
  t.after(()=>window.close());
  const $=s=>window.document.querySelector(s);
  const writes=[];
  if(info.fastTimers)window.setTimeout=callback=>setImmediate(callback);
  Object.assign(window,{
    $,esc:String,icon:()=>'',stamp:String,hasPermission:()=>true,render:()=>{},confirm:()=>true,
    field:(_,name)=>`<input name="${name}" type="password">`,
    shell:(_,sub,html)=>{$('main').innerHTML=html;},
    FormState:require('../app/web/form-state.js'),
    api:async(path,method,data)=>{
      if(method)writes.push(data);
      if(path==='/connections/share')return {qr:'sample-cert',seconds:300};
      if(path==='/devices')return {items:info.items||[]};
      if(path.startsWith('/connections?preview=true'))return info.preview?info.preview(path):{interfaces:Object.keys(info.networks),...info};
      return {days:7,mobile:info.mobile};
    }
  });
  window.eval(readFileSync(require.resolve('../app/web/connections.js'),'utf8'));
  await window.StoreLAN.page();
  return {$,writes};
}

test('证书码仅按需生成和关闭，登录码独立保留',async t=>{
  const {$,writes}=await page(t,{networks:{'192.168.1.2':'wifi'},configured:true,
    ip:'192.168.1.2',url:'https://192.168.1.2:8443',qr:'sample-login',
    certificate:{address:'192.168.1.2',restricted:true},fingerprint:'abcd'.repeat(16),expires:'2027-12-28'});
  assert.match($('.lan-scope').textContent,/部分手机或浏览器可能忽略/);
  assert.equal($('#lan-share img'),null);
  assert.equal(writes.length,0);
  await $('#lan-share-toggle').onclick();
  assert.equal(writes[0].enabled,true);
  assert.equal($('#lan-share img').getAttribute('src'),'sample-cert');
  assert.match($('.lan-proof code').textContent,/ABCD ABCD/);
  await $('#lan-share-toggle').onclick();
  assert.equal(writes[1].enabled,false);
  assert.equal($('#lan-share img'),null);
  assert.equal($('.lan-signin img').getAttribute('src'),'sample-login');
});

test('推荐 Wi-Fi，手动选择后展示与提交地址一致',async t=>{
  const {$,writes}=await page(t,{networks:{'192.168.1.2':'wifi','10.0.0.2':'ethernet'}});
  assert.equal($('#lan-config details').open,false);
  assert.match($('.lan-network strong').textContent,/Wi-Fi · 192.168.1.2/);
  assert.equal(writes.length,0);
  const picker=$('#lan-config select');
  picker.value='10.0.0.2';
  picker.onchange();
  assert.match($('.lan-network strong').textContent,/有线网络 · 10.0.0.2/);
  $('#lan-config button[value=open]').click();
  assert.equal(writes[0].ip,'10.0.0.2');
});

test('已配置有线地址时保留选择，断网仍可关闭',async t=>{
  const saved={configured:true,ip:'10.0.0.2'};
  const {$}=await page(t,{...saved,networks:{'192.168.1.2':'wifi','10.0.0.2':'ethernet'}});
  assert.equal($('#lan-config select').value,saved.ip);
  const offline=await page(t,{...saved,networks:{}});
  assert.ok(offline.$('#lan-retry'));
  assert.equal(offline.$('#lan-config button[value=open]'),null);
  offline.$('#lan-config button[value=stop]').click();
  assert.equal(offline.writes[0].ip,'');
  assert.equal(offline.writes[0].revoke_devices,false);
});

test('地址变化提示，选择网络时更新提醒，解除所有授权需勾选',async t=>{
  const {$,writes}=await page(t,{configured:true,ip:'10.0.0.1',
    networks:{'192.168.1.2':'wifi','10.0.0.2':'ethernet'},
    profiles:{'192.168.1.2':'Public','10.0.0.2':'Private'},
    certificate:{state:'expired',name:'Store LAN 10.0.0.1',expires:'2026-01-01'}});
  assert.match($('.lan-access').textContent,/原地址 10.0.0.1 已不可用/);
  assert.match($('.lan-access').textContent,/证书已过期/);
  assert.match($('.lan-remove').textContent,/Store LAN 10.0.0.1/);
  assert.equal($('#lan-share-toggle'),null);
  assert.match($('#lan-profile').textContent,/公用/);
  assert.doesNotMatch($('.lan-network').textContent,/推荐/);
  assert.doesNotMatch($('#lan-config select').textContent,/推荐/);
  const picker=$('#lan-config select');
  picker.value='10.0.0.2';
  picker.onchange();
  assert.ok($('#lan-profile').hidden);
  $('#lan-config input[name=revoke]').click();
  $('#lan-config button[value=stop]').click();
  assert.equal(writes[0].revoke_devices,true);
});

test('旧版证书不自动更换，取消确认不提交，确认换证才发起更新',async t=>{
  const {$,writes}=await page(t,{networks:{'192.168.1.2':'wifi'},
    certificate:{address:'192.168.1.2',restricted:false,name:'Store LAN 192.168.1.2'}});
  assert.match($('.lan-access').textContent,/旧版证书/);
  const button=$('#lan-config button[value=renew]');
  const win=button.ownerDocument.defaultView;
  win.confirm=message=>{assert.match(message,/Store LAN 192.168.1.2/);return false;};
  button.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(writes.length,0);
  win.confirm=()=>true;
  button.click();
  assert.equal(writes[0].renew,true);
});

test('手机管理设备时保留核对、解除与登录设置，隐藏电脑专属操作',async t=>{
  const {$}=await page(t,{mobile:true,items:[
    {id:'a',state:'pending',username:'样例',label:'手机'},
    {id:'b',state:'active',username:'老板',label:'手机',owner:true}
  ]});
  assert.ok($('.lan-pending button[value=approve]'));
  assert.equal($('.lan-active [data-device]'),null);
  assert.equal($('#lan-config'),null);
  assert.equal($('#lan-maintenance'),null);
  assert.equal($('#lan-remember').value,'7');
  assert.ok($('.lan-remove'));
});

test('网络检测期间设备与登录设置可用，结果只替换网络面板',async t=>{
  let calls=0;
  const {$}=await page(t,{preview:()=>++calls===1?{checking:true}:{interfaces:['192.168.1.2']}});
  assert.match($('.lan-access').textContent,/正在检测/);
  const days=$('#lan-remember');
  days.value='30';
  assert.ok($('#lan-refresh'));
  await new Promise(resolve=>setTimeout(resolve,600));
  assert.equal($('#lan-config select').value,'192.168.1.2');
  assert.equal($('#lan-remember'),days);
  assert.equal(days.value,'30');
});

test('网络检测超过原轮询时间后仍能显示有线网络',async t=>{
  let calls=0;
  const {$}=await page(t,{fastTimers:true,preview:()=>++calls<=25?{checking:true}:
    {interfaces:['192.168.2.23'],networks:{'192.168.2.23':'ethernet'}}});
  for(let i=0;i<30&&!$('#lan-config');i++)await new Promise(resolve=>setImmediate(resolve));
  assert.match($('.lan-network').textContent,/有线网络 · 192.168.2.23/);
});

test('查询超时与无可用网卡显示不同提示，仍可重新检测',async t=>{
  const {$}=await page(t,{networks:{},network_error:'timeout'});
  assert.match($('.lan-access').textContent,/Windows 网络检测超时/);
  assert.doesNotMatch($('.lan-access').textContent,/未检测到可用网络/);
  assert.ok($('#lan-retry'));
  assert.equal($('#lan-config button[value=open]'),null);
});
