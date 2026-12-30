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
      await render();notify('已重置密码。',true);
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
  const certificateWarnings={
    expiring:'证书将在 30 天内到期，请提前更换',
    key_error:'无法保护网站私钥，请检查门店电脑的文件权限后重新开启',
    expired:'证书已过期，请更换证书',
    invalid:'证书检查未通过，请核对电脑时间和地址，必要时更换证书'
  };
  function networkWarning(info,ip){
    if(!ip)return '';
    const profile=info.profiles?.[ip];
    if(profile==='Public')return 'Windows 将此网络标为公用。请先确认网络可信，勿放开公用网络防火墙。';
    return profile?'':'未识别网络类型，请确认连接的是可信的门店网络。';
  }
  const previewPath='/connections?preview=true';
  const networkMessages={
    timeout:'Windows 网络检测超时。连接正常时也可能出现，请点「重新检测」。',
    failed:'Windows 未能读取网卡信息，请点「重新检测」。'
  };
  function connection(info){
    if(info.checking)return `<section class="panel lan-access" aria-live="polite">
      <div class="lan-head"><h2>${icon('phone')}手机访问</h2><span class="lan-tag off">检测中</span></div>
      <div class="lan-network">${icon('clock')}<div><strong>正在检测门店网络…</strong><small>可先核对登录设备或查看备份信息。</small></div></div>
    </section>`;
    const current=info.configured&&info.interfaces.includes(info.ip);
    const selected=current?info.ip:info.interfaces[0];
    const cert=info.certificate,warning=certificateWarnings[cert?.state];
    const network=networkWarning(info,selected);
    const label=ip=>({wifi:'Wi-Fi',ethernet:'有线网络'}[info.networks?.[ip]]||'局域网');
    const options=info.interfaces.map((ip,i)=>`<option value="${esc(ip)}" ${ip===selected?'selected':''}>${label(ip)} · ${esc(ip)}${i===0&&info.networks?.[ip]==='wifi'&&!networkWarning(info,ip)?'（推荐）':''}</option>`).join('');
    return `<section class="panel lan-access"><div class="lan-head"><h2>${icon('phone')}手机访问</h2><span class="lan-tag ${info.url?'':info.configured?'attention':'off'}">${info.url?'已开启':info.configured?'需检查':'未开启'}</span></div>
      ${info.configured&&!current&&selected?`<p class="state warning">原地址 ${esc(info.ip)} 已不可用，路由器可能更改了地址。请核对新地址，重新开启后安装新证书。</p>`:''}
      ${warning?`<p class="state warning">${warning}。${cert.expires?'到期日 '+esc(cert.expires.slice(0,10)):''}</p>`:''}
      ${cert?.restricted===false?'<p class="state warning">旧版证书未限制签发地址。建议选择「更换证书」，原证书可继续使用至到期。</p>':''}
      ${info.url?`<p class="muted">手机连接门店 Wi-Fi。已安装本店证书的手机直接扫第 2 个码。</p>
      <section class="lan-step"><div class="lan-head"><strong><b>1</b>安装门店证书</strong><small>仅首次需要</small></div>
        <div class="lan-scope">${cert?.restricted?`<strong>证书已写入限制 · ${esc(cert.address)}</strong><p>仅用于 HTTPS 服务，限制为此 IP，排除域名。部分手机或浏览器可能忽略根证书限制。</p>`:''}
          <p>安装根证书会改变手机信任设置。扫码下载无需密码，无法核对指纹时请改用数据线。</p></div>
        <div class="lan-proof"><strong>${esc(cert?.name||'门店证书')}</strong><small>到期日 ${esc(info.expires.slice(0,10))}</small>
          <small>逐组核对 SHA-256 指纹，有一处不同就不要安装</small>
          <code>${esc(info.fingerprint.toUpperCase().match(/.{16}/g).map(row=>row.match(/.{4}/g).join(' ')).join('\n'))}</code></div>
        <div id="lan-share" aria-live="polite"></div>
        <button type="button" id="lan-share-toggle">生成证书二维码</button>
        <details><summary>安装步骤与备用下载</summary>
          <p><strong>华为鸿蒙</strong>　设置 → 隐私和安全 → 高级 → 证书与凭据 → 从存储设备安装 → CA 证书，选择 store.cer。</p>
          <p><strong>安卓</strong>　在设置中搜索「安装证书」，选择 CA 证书。</p>
          <p><strong>苹果</strong>　在设置中安装描述文件，再到通用 → 关于本机 → 证书信任设置，信任本店证书。</p>
          <p>无法扫码或核对指纹时，请在电脑上<a href="/api/connections/certificate" download>下载门店证书</a>，用数据线传到手机。设备不支持时请使用门店电脑。</p>
        </details>
      </section>
      <section class="lan-step lan-signin"><div class="lan-head"><strong><b>2</b>扫码登录</strong><small>日常使用</small></div>
        <div class="lan-scan"><img alt="手机登录二维码" src="${esc(info.qr)}"><div><strong>用手机浏览器打开</strong>
        <p>用本人账号登录，首次登录请老板核对六位码。出现证书警告请停止登录。</p><small>${esc(info.url)}</small></div></div>
      </section>`:
      `<p class="muted">${info.configured?'原连接不可用，请核对网络后重新开启。':'只在电脑上使用时，可保持关闭，无需安装证书。'}</p>`}
      <form id="lan-config" class="fields">
      ${selected?`<div class="lan-network"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/></svg><div><small>${current?'当前网络':network?'已选择':info.networks?.[selected]==='wifi'?'推荐网络':'可用网络'}</small><strong>${label(selected)} · ${esc(selected)}</strong></div></div>`:
      `<p class="state warning">${networkMessages[info.network_error]||'未检测到可用网络。请连接门店 Wi-Fi 或网线后刷新。'}</p>`}
      <p class="state warning" id="lan-profile" ${network?'':'hidden'}>${network}</p>
      <details><summary>高级设置</summary>
      <label class="field">本机局域网地址<select data-native-select name="ip" ${selected?'':'disabled'}>${options||'<option>暂无可用地址</option>'}</select></label>
      <small>仅在专用网络为本地子网放行 TCP 8443（登录）和 8442（临时下载证书），请勿设置公网转发。更换地址或证书后，手机需重新安装证书。</small>
      ${selected?'<button type="button" id="lan-retry">重新检测网络</button>':''}</details>
      ${!info.url?`<div class="lan-before">
        ${cert?.name?`<div class="lan-cert-name">${icon('file')}<div><small>现有证书</small><strong>${esc(cert.name)}</strong></div></div>`:''}
        <p>请仅在可信的门店网络开启。安装根证书会改变手机信任设置，部分浏览器可能忽略地址限制。</p>
      </div>`:''}
      ${selected||info.configured?password():''}
      ${info.configured?'<label class="lan-revoke"><input type="checkbox" name="revoke">关闭时同时解除所有手机授权，清除待核对申请</label>':''}
      <div class="lan-actions">${selected?`<button class="primary" value="open">${info.configured?'重新开启':'开启手机访问'}</button>`:'<button type="button" id="lan-retry">重新检测</button>'}
      ${cert&&selected?'<button value="renew">更换证书</button>':''}${info.configured?'<button value="stop">关闭手机访问</button>':''}</div></form></section>`;
  }
  function bindShare(){
    const box=$('#lan-share'),button=$('#lan-share-toggle');
    let expiry;
    const reset=message=>{
      box.textContent=message;
      button.textContent='生成证书二维码';
      expiry=undefined;
    };
    button.onclick=async()=>{
      button.disabled=true;
      const enabled=!expiry;
      try{
        const result=await post('/connections/share',{enabled});
        if(!box.isConnected)return;
        if(!enabled){
          clearTimeout(expiry);
          reset('证书下载已关闭。');
          return;
        }
        box.innerHTML=`<div class="lan-scan"><img alt="门店证书下载二维码" src="${esc(result.qr)}">
          <div><strong>5 分钟内扫码下载</strong><p>保存 store.cer 后，在手机设置中安装。下载时无需输入密码。</p></div></div>`;
        button.textContent='关闭证书下载';
        expiry=setTimeout(()=>reset('证书码已过期，请重新生成。'),result.seconds*1000);
      }catch(error){
        notify(enabled&&error.status===503?'无法开启证书下载，请检查 8442 端口或使用备用下载。':error.message);
      }finally{button.disabled=false;}
    };
  }
  function stale(info){
    return !info.backup||Date.now()-Date.parse(info.backup.date)>=604800000;
  }
  function upkeep(info,maintenance){
    return `<section class="panel lan-backup"><h2>${icon('archive')}备份与更新</h2>
      <p>${info.backup?'最近手动备份 '+esc(info.backup.date.slice(0,10))+' · '+(info.backup.size/1048576).toFixed(1)+' MB':'暂无手动备份记录'}</p>
      <p class="muted">在已安装的门店电脑打开 Windows 开始菜单 → 门店助手 → 导出门店备份，按提示保存到移动硬盘。备份时服务短暂停止。</p>
      <details><summary>${maintenance?'结束维护':'更新前准备'}</summary>
      <p>当前正在提交的请求 ${info.writes} 笔。请刷新核实为零后再安装。</p>
      <p>先检查版本并备份。其他设备在线时预留 3 分钟保存工作，之后暂停业务写入。请在本机核验并运行正式安装包。</p>
      <form id="lan-maintenance" class="fields">${password()}<button>${maintenance?'结束维护':'进入维护'}</button></form></details></section>`;
  }
  async function page(){
    if(!hasPermission('account.manage'))throw new Error('仅老板可管理设备。');
    const [user,{items}]=await Promise.all([api('/devices/personal'),api('/devices')]);
    const info=user.mobile?null:await api(previewPath);
    if(location.hash.split('?')[0]!=='#devices')return;
    const groups=[['pending','待核对'],['active','已授权']].map(([kind,title])=>{
      const devices=items.filter(d=>d.state===kind);
      return `<div class="lan-group lan-${kind}"><h3>${title}<b>${devices.length}</b></h3>
        ${devices.map(d=>`<details><summary><span>${esc(d.username)}<small>${esc(d.label)} · ${esc(stamp(d.created))}</small></span></summary>
        ${user.mobile&&d.owner?'请在门店电脑管理老板设备。':`<form class="fields" data-device="${esc(d.id)}">
          ${kind==='pending'?field('手机显示的六位码','code','','inputmode="numeric" pattern="[0-9]{6}" maxlength="6"'):''}${password()}
          <div class="lan-actions">${kind==='pending'?'<button class="primary" value="approve">核对并授权</button>':''}<button value="remove">${kind==='pending'?'拒绝':'解除授权'}</button></div></form>`}</details>`).join('')||`<small>${kind==='pending'?'暂无新申请':'暂无授权设备'}</small>`}</div>`;
    });
    const removal=`<section class="panel lan-remove"><details><summary>如何卸载手机证书</summary>
          <p>关闭访问或解除授权后，手机上的证书仍需手动删除。只移除本店的用户证书，不要清除全部凭据。</p>
          ${info?.certificate?.name?`<strong>本店证书 · ${esc(info.certificate.name)}</strong>`:''}
          <p>旧证书名称以「Store LAN」或「门店助手」开头。换证前请记下旧名称和指纹，核实后再移除。</p>
          <p><strong>华为鸿蒙</strong>　设置中搜索「证书与凭据」，找到用户 CA 证书，选择本店证书并卸载。</p>
          <p><strong>安卓</strong>　设置中搜索「受信任的凭据」，进入「用户」，选择本店证书并移除。</p>
          <p><strong>苹果</strong>　设置 → 通用 → VPN 与设备管理，选择本店描述文件并移除。</p>
          <p>系统版本不同，菜单名称可能不同。移除后重新打开列表，确认本店证书已消失。只删除下载文件无效。</p>
        </details></section>`;
    shell('设备与连接','手机首次登录需老板核对，换机后请及时解除旧设备。',`<div class="lan-grid ${info?'':'lan-personal'}">
      ${info?`<div>${connection(info)}${removal}</div>`:''}
      <div>
        <section class="panel lan-devices"><div class="lan-head"><h2>${icon('people')}登录设备</h2><button id="lan-refresh">刷新</button></div>
          <div class="lan-groups ${items.length?'':'lan-empty'}">${groups.join('')}</div>
          <a href="#technicians">管理师傅账号 ${icon('chevron')}</a>
        </section>
        <section class="panel lan-login"><h2>${icon('clock')}老板手机登录</h2>
        <form class="lan-actions" id="lan-days"><label for="lan-remember">免登录时间</label><select id="lan-remember" data-native-select name="days" aria-label="免登录时间">${[0,1,7,30].map(n=>`<option value="${n}" ${n===user.days?'selected':''}>${n?n+' 天':'仅当前会话'}</option>`).join('')}</select><button>保存</button></form></section>
        ${info?upkeep(info,user.maintenance):removal}
      </div>
    </div>`,'',true);
    $('#lan-refresh').onclick=render;
    submit($('#lan-days'),async data=>{await post('/devices/remember/'+data.days,{});notify('已保存，延长时长需重新登录。',true);});
    for(const form of document.querySelectorAll('form[data-device]'))submit(form,async(data,value)=>{
      if(value==='approve'&&!data.code)return notify('请填写手机显示的六位码。');
      if(!window.confirm(value==='approve'?'确认本人申请？授权师傅新手机将解除原手机。':'确认拒绝申请或解除授权？'))return;
      await post('/devices/'+form.dataset.device+'/decision',{password:data.owner_password,code:value==='approve'?data.code:null});
      await render();
    });
    if(info){
      if(info.checking)detectNetwork(false);
      else bindConnection(info);
      submit($('#lan-maintenance'),async data=>{
        if(!window.confirm(user.maintenance?'确认结束维护？':'确认进入维护并暂停业务写入？'))return;
        await post('/connections/maintenance',{password:data.owner_password,enabled:!user.maintenance});
        await render();
      });
    }
  }
  async function detectNetwork(refresh){
    const panel=$('.lan-access');
    if(refresh)panel.innerHTML=`<h2>${icon('phone')}手机访问</h2><p role="status">正在重新检测门店网络…</p>`;
    const current=()=>panel.isConnected&&location.hash.split('?')[0]==='#devices';
    try{
      for(let n=0;n<50;n++){
        if(n||!refresh)await new Promise(resolve=>setTimeout(resolve,500));
        if(!current())return;
        const info=await api(previewPath+(refresh&&!n?'&refresh=true':''));
        if(!current())return;
        if(info.checking)continue;
        panel.outerHTML=connection(info);
        bindConnection(info);
        return;
      }
    }catch(error){
      if(!current())return;
      notify(error.message);
    }
    panel.innerHTML='<h2>手机访问</h2><p role="alert">网络检测未完成，请重试。</p><button id="lan-retry">重新检测</button>';
    $('#lan-retry').onclick=()=>detectNetwork(true);
  }
  function bindConnection(info){
    if(info.url)bindShare();
    const picker=$('#lan-config select');
    picker.onchange=()=>{
      const warning=$('#lan-profile');
      warning.textContent=networkWarning(info,picker.value);
      warning.hidden=!warning.textContent;
      $('.lan-network small').textContent='已选择';
      $('.lan-network strong').textContent=picker.selectedOptions[0].textContent.replace('（推荐）','');
    };
    $('#lan-retry').onclick=()=>detectNetwork(true);
    submit($('#lan-config'),async(data,value)=>{
      const stop=value==='stop',revoke=stop&&!!data.revoke;
      const cert=info.certificate;
      const replace=!stop&&(value==='renew'||!!(cert?.address&&cert.address!==data.ip));
      const risk='安装根证书会改变手机信任设置，部分设备可能忽略限制。请确认门店网络可信。';
      const message=stop?(revoke?'所有手机将退出，重新使用需老板再次授权。确认关闭并解除全部授权？':'关闭手机访问并保留设备授权？手机上的证书需手动卸载。'):
        [networkWarning(info,data.ip),risk,replace?`确认更换证书？请记下旧证书 ${cert?.name||''}。换证后所有手机需移除旧证书并安装新证书。`:'',`确认在 ${data.ip} 开启手机访问？`].filter(Boolean).join('\n');
      if(!window.confirm(message))return;
      try{
        await post('/connections',{ip:stop?'':data.ip,renew:replace,revoke_devices:revoke,password:data.owner_password});
      }catch(error){
        if(error.status===408||error.status===502)return notify(networkMessages[error.status===408?'timeout':'failed']);
        if(error.status===503)return notify('证书准备失败，请检查电脑文件权限和磁盘空间。');
        if(error.status===409)return notify('请刷新后核对原地址，选择「更换证书」并确认。');
        throw error;
      }
      await render();
    });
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
      if(!data.mobile){
        const info=await api('/connections?backup_only=true');
        backup=stale(info)&&Number(localStorage.getItem('backup-reminder-'+uid))<Date.now();
        const warning=certificateWarnings[info.certificate?.state];
        if(info.configured&&location.hash==='#home'&&(warning||!info.url))messages.push(`<a href="#devices">${warning||'手机访问不可用，请检查门店网络和地址'} ›</a>`);
      }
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
