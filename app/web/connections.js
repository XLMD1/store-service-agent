window.StoreLAN=(()=>{
  const password=()=>field('老板密码','owner_password','','required autocomplete="current-password"','password');
  const post=(path,data)=>api(path,'POST',{...data,confirmed:true});
  let timer,active;
  async function profiles(){
    clearInterval(timer);
    active=null;
    const form=$('#login-form');
    try{
      const {names}=await api('/devices/profiles');
      if(!form.isConnected||!names.length||form.elements.username.value)return;
      const list=document.createElement('div');
      list.className='lan-profiles';
      for(const name of names){
        const button=document.createElement('button');
        button.type='button';
        button.innerHTML=`<span>${esc(name[0].toUpperCase())}</span>${esc(name)}`;
        button.onclick=()=>{form.elements.username.value=name;form.elements.password.value='';form.elements.password.focus();};
        list.append(button);
      }
      form.before(list);
      const locked=sessionStorage.getItem('lan-locked');
      sessionStorage.removeItem('lan-locked');
      if(locked&&names.includes(locked)){
        list.hidden=true;
        form.elements.username.value=locked;
        form.elements.username.readOnly=true;
        form.elements.password.focus();
        form.querySelector('button').textContent='解锁';
        const change=document.createElement('button');
        change.type='button';
        change.textContent='切换账号';
        change.onclick=()=>location.reload();
        form.append(change);
      }else if(names.length===1)form.elements.username.value=names[0];
    }catch{/* Login still works without suggestions. */}
  }
  async function pair(code){
    const form=$('#login-form');
    const box=document.createElement('div');
    box.className='lan-pair';
    box.innerHTML=`<strong>请老板核对设备</strong><b>${esc(code)}</b>五分钟内请老板在「设备与连接」输入此码，批准后自动进入。<button type="button">取消</button>`;
    form.hidden=true;
    form.before(box);
    box.querySelector('button').onclick=()=>box.remove();
    try{
      while(box.isConnected){
        await new Promise(resolve=>setTimeout(resolve,2200));
        if(!box.isConnected)break;
        const result=await api('/devices/finish','POST',{});
        if(!result.waiting)return result;
      }
      throw new Error('已取消登录。');
    }catch(error){
      if(error.status===410)throw new Error('申请已过期或被拒绝，请重新登录。');
      throw error;
    }finally{form.hidden=false;box.remove();}
  }
  function submit(form,action){
    form.onsubmit=async event=>{
      event.preventDefault();
      const data=Object.fromEntries(new FormData(form));
      try{
        await FormState.freezeWhile(form,()=>action(data,event.submitter?.value));
      }catch(error){notify(error.message);}
      finally{form.querySelectorAll('input[type=password]').forEach(el=>{el.value='';});}
    };
  }
  function reset(form,item){
    form.insertAdjacentHTML('afterend',`<details><summary>重置密码</summary>
      <form class="fields">${field('新密码','password','','required minlength="12" maxlength="256" autocomplete="new-password"','password')}
      ${password()}<label class="check"><input checked type="checkbox" name="revoke">同时解除手机授权</label>
      <button>确认重置</button></form></details>`);
    submit(form.nextElementSibling.querySelector('form'),async data=>{
      if(!window.confirm('重置 '+item.username+' 的密码并退出该账号的所有登录？'))return;
      await post('/devices/reset/'+item.id,{owner_password:data.owner_password,password:data.password,revoke_devices:!!data.revoke});
      await render();notify('已重置密码。');
    });
  }
  async function handover(form,item){
    try{
      const {items}=await api('/accounts/'+item.id+'/handover');
      form.querySelector('.lan-transfer')?.remove();
      if(!items.length)return true;
      form.insertAdjacentHTML('afterbegin',`<div class="lan-transfer state warning">请先打开以下工单，重新安排师傅或核实完工。${items.map(t=>`<a href="#tickets?id=${esc(t.id)}">${esc(t.address)} · ${esc(t.description)} ›</a>`).join('')}</div>`);
    }catch(error){notify(error.message);}
    return false;
  }
  function connection(info){
    return `<section class="panel"><h2>门店 Wi-Fi <span class="lan-tag">${info.url?'已开启':info.configured?'连接异常':'未开启'}</span></h2>
      ${info.url?`<div class="lan-pair"><img alt="手机访问二维码" src="${esc(info.qr)}"><strong>${esc(info.url)}</strong>连接门店 Wi-Fi，安装证书后扫码登录</div>
      <details><summary>手机首次连接 · 证书与使用说明</summary><ol>
      <li>从本机<a href="/api/connections/certificate" download>下载门店证书</a>，用数据线传到手机。核对 SHA-256 指纹，仅信任本店证书。<code>${esc(info.fingerprint)}</code></li>
      <li>安卓或鸿蒙在系统设置搜索「安装证书」，选择 CA 证书。苹果在设置安装描述文件，再到「关于本机」的证书信任设置开启信任。设备不支持时请使用门店电脑。</li>
      <li>扫码后使用自己的账号登录，请老板核对验证码。可在浏览器菜单添加到主屏幕。出现证书警告请停止登录。</li></ol>
      <p>证书到期日 ${esc(info.expires.slice(0,10))}，更换地址或证书后需重新安装并移除旧证书。</p></details>`:
      `<p class="muted">${info.configured?'请检查电脑地址、证书和 8443 端口，再重新开启。':'电脑照常使用。需要手机登录时，请先在门店电脑开启连接。'}</p>`}
      <details ${info.url?'':'open'}><summary>连接设置</summary>
      <form id="lan-config" class="fields"><label class="field">本机局域网地址<select data-native-select name="ip">${info.interfaces.map(ip=>`<option ${ip===info.ip?'selected':''}>${esc(ip)}</option>`).join('')}</select></label>
      <small>${info.interfaces.length?'选择门店网络的 IPv4 地址。仅在专用网络为本地子网放行 TCP 8443，请勿设置公网转发。':'未检测到可用地址，请检查网络。'}</small>
      ${password()}<div class="lan-actions"><button class="primary" value="open" ${info.interfaces.length?'':'disabled'}>${info.url?'重新开启':'开启手机连接'}</button>
      ${info.url?'<button value="renew">更换证书</button>':''}${info.configured?'<button value="stop">关闭手机连接</button>':''}</div></form></details></section>`;
  }
  function stale(info){
    return !info.backup||Date.now()-Date.parse(info.backup.date)>=604800000;
  }
  function upkeep(info,maintenance){
    return `<section class="panel"><h2>备份与更新</h2>
      <p>${info.backup?'最近手动备份 '+esc(info.backup.date.slice(0,10))+' · '+(info.backup.size/1048576).toFixed(1)+' MB':'暂无手动备份记录'}</p>
      <p class="muted">在已安装的门店电脑打开 Windows 开始菜单 → 门店助手 → 导出门店备份，按提示保存到移动硬盘。备份时服务短暂停止。</p>
      <details><summary>${maintenance?'结束维护':'更新前准备'}</summary>
      <p>当前正在提交的请求 ${info.writes} 笔。请刷新核实为零后再安装。</p>
      <p>先检查版本并备份。其他设备在线时预留 3 分钟保存工作，之后暂停业务写入。请在本机核验并运行正式安装包。</p>
      <form id="lan-maintenance" class="fields">${password()}<button>${maintenance?'结束维护':'进入维护'}</button></form></details></section>`;
  }
  async function page(){
    if(!hasPermission('account.manage'))throw new Error('仅老板可管理设备。');
    const user=await api('/devices/personal');
    const info=user.mobile?null:await api('/connections');
    const {items}=await api('/devices');
    if(location.hash.split('?')[0]!=='#devices')return;
    shell('设备与连接','手机首次登录需老板核对，换机后请及时解除旧设备。',`<div class="lan-grid">
      <div>${info?connection(info):''}<section class="panel"><h2>老板手机登录</h2>
        <form class="lan-actions" id="lan-days"><select data-native-select name="days" aria-label="免登录时间">${[0,1,7,30].map(n=>`<option value="${n}" ${n===user.days?'selected':''}>${n?n+' 天':'仅当前会话'}</option>`).join('')}</select><button>保存</button></form></section>
        ${info?upkeep(info,user.maintenance):''}</div>
      <section class="panel"><div class="lan-head"><h2>登录设备 · ${items.length}</h2><button id="lan-refresh">刷新</button></div>
      ${['pending','active'].map(kind=>`<h3>${kind==='pending'?'待核对':'已授权'}</h3>${items.filter(d=>d.state===kind).map(d=>`<details><summary>${esc(d.username)} · ${esc(d.label)} <small>${esc(stamp(d.created))}</small></summary>
        ${user.mobile&&d.owner?'请在门店电脑管理老板设备。':`<form class="fields" data-device="${esc(d.id)}">
          ${kind==='pending'?field('手机显示的六位码','code','','inputmode="numeric" pattern="[0-9]{6}" maxlength="6"'):''}${password()}
          <div class="lan-actions">${kind==='pending'?'<button class="primary" value="approve">核对并授权</button>':''}<button value="remove">${kind==='pending'?'拒绝':'解除授权'}</button></div></form>`}</details>`).join('')||'<p class="muted">暂无设备</p>'}`).join('')}
      <a href="#technicians">管理师傅账号 ›</a></section></div>`,'',true);
    $('#lan-refresh').onclick=render;
    submit($('#lan-days'),async data=>{await post('/devices/remember/'+data.days,{});notify('已保存，延长时长需重新登录。');});
    for(const form of document.querySelectorAll('form[data-device]'))submit(form,async(data,value)=>{
      if(value==='approve'&&!data.code)return notify('请填写手机显示的六位码。');
      if(!window.confirm(value==='approve'?'确认本人申请？授权师傅新手机将解除原手机。':'确认拒绝申请或解除授权？'))return;
      await post('/devices/'+form.dataset.device+'/decision',{password:data.owner_password,code:value==='approve'?data.code:null});
      await render();
    });
    if(info){
      submit($('#lan-config'),async(data,value)=>{
        if(!window.confirm(value==='stop'?'确认关闭所有手机连接？':'确认启用此地址？更换地址或证书需要重新配置手机。'))return;
        await post('/connections',{ip:value==='stop'?'':data.ip,renew:value==='renew',password:data.owner_password});
        await render();
      });
      submit($('#lan-maintenance'),async data=>{
        if(!window.confirm(user.maintenance?'确认结束维护？':'确认进入维护并暂停业务写入？'))return;
        await post('/connections/maintenance',{password:data.owner_password,enabled:!user.maintenance});
        await render();
      });
    }
  }
  const drafts='#intake,#ticket-change,#fee-new-report,#fee-report-edit,#fee-proxy,#inbound-form,#movement-form,#opening-form,#customer-form,#sale-form';
  const sequence=new Map();
  function saleLines(form){
    return Array.from(form.querySelectorAll('.sale-line'),row=>({
      part:row.dataset.part==='yes',
      values:Array.from(row.querySelectorAll('[data-key]'),el=>[el.dataset.key,el.value]),
    }));
  }
  function restoreLines(form,lines){
    if(!lines.length)return;
    form.querySelectorAll('.sale-line header button').forEach(button=>button.click());
    for(const line of lines){
      form.querySelector(line.part?'[data-add=part]':'[data-add=stock]').click();
      const row=form.querySelector('.sale-line:last-child');
      for(const [key,value] of line.values){
        const control=row.querySelector('[data-key="'+key+'"]');
        if(!control)continue;
        control.value=value;
        control.dispatchEvent(new Event(control.type==='select-one'?'change':'input',{bubbles:true}));
      }
    }
  }
  const fields=form=>Array.from(form.elements).filter(el=>el.name&&!el.disabled&&['text','textarea','date','datetime-local','number','tel'].includes(el.type));
  const slot=form=>'store-v2:'+state.user.id+':'+location.hash+':'+form.id;
  function discard(key){
    sequence.set(key,(sequence.get(key)||0)+1);
    localStorage.removeItem(key);
  }
  async function save(form){
    if(!active||active.uid!==state.user?.id||!form.matches(drafts))return;
    const key=slot(form), seq=(sequence.get(key)||0)+1;
    sequence.set(key,seq);
    const values=fields(form).map(el=>[el.name,el.value]);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new window.TextEncoder().encode(key)},active.key,new window.TextEncoder().encode(JSON.stringify({values,lines:saleLines(form)})));
    if(sequence.get(key)===seq)localStorage.setItem(key,JSON.stringify({time:Date.now(),iv:[...iv],data:[...new Uint8Array(body)]}));
  }
  async function restore(form){
    const key=slot(form),raw=localStorage.getItem(key);
    if(!raw||form.querySelector('.lan-restore'))return;
    const record=JSON.parse(raw);
    if(Date.now()-record.time>604800000)return discard(key);
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(record.iv),additionalData:new window.TextEncoder().encode(key)},active.key,new Uint8Array(record.data));
    if(!form.isConnected||form.dataset.edited||form.querySelector('.lan-restore')||localStorage.getItem(key)!==raw)return;
    const {values,lines}=JSON.parse(new window.TextDecoder().decode(bytes));
    const bar=document.createElement('div');
    bar.className='lan-restore state';
    bar.innerHTML='有暂存输入。先查原单避免重复，选择项和确认项请重新核对。<button type="button">恢复填写</button><button type="button">丢弃</button>';
    form.prepend(bar);
    bar.lastElementChild.onclick=()=>{discard(key);bar.remove();};
    bar.firstElementChild.onclick=()=>{
      restoreLines(form,lines);
      const count=values.filter(([name])=>name==='item_name').length;
      const add=form.querySelector('[data-add-fee-item]');
      if(add)for(let n=form.querySelectorAll('[data-fee-item]').length;n<count;n++)add.click();
      const controls=fields(form);
      for(const [name,value] of values){
        const index=controls.findIndex(el=>el.name===name);
        if(index<0)continue;
        const el=controls.splice(index,1)[0];
        el.value=value;
        el.dispatchEvent(new Event('input',{bubbles:true}));
      }
      bar.remove();
    };
  }
  function warn(){notify('当前浏览器无法暂存，请保持页面打开。');}
  document.addEventListener('input',e=>{
    const form=e.target.form;
    if(form?.matches(drafts)){
      form.querySelector('.lan-restore')?.remove();
      save(form).catch(warn);
    }
  });
  document.addEventListener('reset',e=>onSaved(e.target));
  function onSaved(form){
    if(!state.user||!form.isConnected||!form.matches(drafts))return;
    try{discard(slot(form));}catch{/* Local storage unavailable. */}
  }
  async function poll(){
    const uid=state.user?.id;
    if(!uid||isMockMode())return;
    const data=await api('/devices/personal');
    if(state.user?.id!==uid)return;
    if(data.uid!==uid){location.reload();return;}
    if(data.mobile)$('#lan-switch')?.setAttribute('hidden','');
    const messages=[];
    if(data.maintenance)messages.push(Date.now()<data.maintenance*1000?'即将维护，请保存工作。开始时间 '+new Date(data.maintenance*1000).toLocaleTimeString():'正在维护，业务提交暂停。');
    let backup=false;
    if(hasPermission('account.manage')&&location.hash==='#home'){
      const {items}=await api('/devices');
      const count=items.filter(d=>d.state==='pending').length;
      if(count)messages.push(`<a href="#devices">${count} 台设备等待核对 ›</a>`);
      backup=!data.mobile&&stale(await api('/connections'))&&Number(localStorage.getItem('backup-reminder-'+uid))<Date.now();
    }
    if(state.user?.id!==uid)return;
    if(!backup||location.hash!=='#home')$('#backup-notice')?.remove();
    else if(!$('#backup-notice')){
      $('#main').insertAdjacentHTML('afterbegin',`<aside id="backup-notice" aria-label="备份提醒">
        <span class="backup-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <ellipse cx="10" cy="5" rx="7" ry="3"/><path d="M3 5v12c0 1.7 3.1 3 7 3M17 5v5M3 11c0 1.7 3.1 3 7 3h1M17 21v-8m-4 4 4-4 4 4"/>
        </svg></span>
        <div class="backup-copy"><strong>备份提醒</strong><span>近 7 天没有手动备份记录</span></div>
        <div class="backup-actions"><a href="#devices">查看备份方式${icon('chevron')}</a><button type="button" id="lan-later">明天提醒</button></div>
      </aside>`);
      $('#lan-later').onclick=()=>{
        localStorage.setItem('backup-reminder-'+uid,String(Date.now()+86400000));
        $('#backup-notice').remove();
      };
    }
    $('#lan-notice')?.remove();
    if(messages.length)$('#main')?.insertAdjacentHTML('afterbegin',`<aside id="lan-notice" class="state warning">${messages.join('　')}</aside>`);
    if(active?.uid!==uid){
      if(!crypto.subtle)return;
      const key=await crypto.subtle.importKey('raw',new Uint8Array(data.key.match(/../g).map(v=>parseInt(v,16))),'AES-GCM',false,['encrypt','decrypt']);
      if(state.user?.id!==uid)return;
      active={uid,key};
      try{
        for(const key of Object.keys(localStorage).filter(k=>k.startsWith('store-v2:'))){
          if(Date.now()-JSON.parse(localStorage.getItem(key)).time>604800000)discard(key);
        }
      }catch{warn();}
    }
    for(const form of document.querySelectorAll(drafts))restore(form).catch(warn);
  }
  function visit(){
    clearInterval(timer);
    const logout=$('#logout');
    if(logout&&!$('#lan-lock')){
      logout.parentElement.insertAdjacentHTML('afterend','<div class="lan-actions"><button id="lan-lock">锁定</button><button id="lan-switch">切换账号</button></div>');
      $('#lan-lock').onclick=()=>{sessionStorage.setItem('lan-locked',state.user.username);logout.click();};
      $('#lan-switch').onclick=()=>logout.click();
    }
    window.AccountSecurity?.bind();
    const refresh=()=>poll().catch(()=>{if(state.user&&!$('#lan-notice'))$('#main')?.insertAdjacentHTML('afterbegin','<p class="state warning" id="lan-notice">连接中断，请保留页面，恢复后核对提交结果。</p>');});
    refresh();
    timer=setInterval(refresh,25000);
  }
  function verifyUpdate(result,release){
    const picker=document.createElement('input');
    picker.type='file';
    picker.accept='.exe';
    const label=document.createElement('label');
    label.textContent='选择已下载的安装包，核对文件完整性';
    const feedback=document.createElement('small');
    picker.onchange=async()=>{
      const file=picker.files[0];
      if(!file)return;
      feedback.textContent='核对中…';
      try{
        const sum=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        const hex=Array.from(new Uint8Array(sum),n=>n.toString(16).padStart(2,'0')).join('');
        feedback.textContent=hex===release.sha256?'与发布清单一致。请核实来源，完成备份后再安装。':'校验不一致，请勿安装。';
      }catch{feedback.textContent='无法校验，请勿安装。';}
    };
    label.append(picker,feedback);
    result.append(label);
  }
  return {profiles,pair,page,reset,handover,visit,onSaved,verifyUpdate};
})();
