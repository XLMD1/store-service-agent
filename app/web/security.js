window.AccountSecurity=(()=>{
  const shield='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5Z"/><path d="m8.5 11.5 2.5 2.5 4.5-5"/></svg>';
  function open(){
    const uid=state.user.id;
    const owner=state.user.roles.includes('owner');
    const dialog=document.createElement('dialog');
    dialog.id='account-security';
    dialog.setAttribute('aria-labelledby','security-title');
    dialog.innerHTML=`<header>${shield}<div><h2 id="security-title">账号安全</h2><small>${esc(state.user.username)} · ${owner?'老板':'师傅'}</small></div>
      <button type="button" aria-label="关闭" data-close>×</button></header>
      <div class="security-body">
      <nav aria-label="安全设置" hidden><button aria-pressed="true">修改密码</button><button aria-pressed="false">老板恢复码</button></nav>
      <form id="change-password" class="fields">
        ${field('原密码','current','','required maxlength="256" autocomplete="current-password"','password')}
        ${field('新密码','password','','required minlength="12" maxlength="256" autocomplete="new-password" placeholder="12 至 256 个字符"','password')}
        ${field('再次输入新密码','repeat','','required minlength="12" maxlength="256" autocomplete="new-password"','password')}
        <p>修改后所有设备都需要重新登录，已授权的手机无需再次配对。</p>
        <small role="alert"></small><button class="primary">确认修改密码</button>
      </form>
      <form id="issue-recovery" class="fields" hidden>
        <p>忘记密码时，在门店电脑用管理员权限和恢复码重置。请将恢复码单独保存在安全的地方。</p>
        ${field('老板密码','current','','required maxlength="256" autocomplete="current-password"','password')}
        <p>生成后，旧恢复码立即失效。新码只显示一次。</p>
        <small role="alert"></small><button class="primary">生成一次性恢复码</button>
      </form></div>`;
    $('#workspace').append(dialog);
    const nav=dialog.querySelector('nav');
    const forms=Array.from(dialog.querySelectorAll('form'));
    const close=()=>dialog.close();
    dialog.querySelector('[data-close]').onclick=close;
    dialog.onclose=()=>dialog.remove();
    nav.querySelectorAll('button').forEach((tab,i)=>{
      tab.onclick=()=>{
        forms.forEach((form,j)=>{
          form.reset();
          form.hidden=i!==j;
          form.querySelector('[role=alert]').textContent='';
          nav.children[j].setAttribute('aria-pressed',String(i===j));
        });
        forms[i].elements.current.focus();
      };
    });
    forms.forEach((form,i)=>{
      form.onsubmit=async event=>{
        event.preventDefault();
        const data=Object.fromEntries(new FormData(form));
        const message=form.querySelector('[role=alert]');
        message.textContent='';
        if(!i){
          if(data.password!==data.repeat){message.textContent='两次输入的新密码不同。';return;}
          if(data.password===data.current||!data.password.trim()){message.textContent='请设置与原密码不同的新密码，不能全为空格。';return;}
        }else if(!window.confirm('确定生成新恢复码？原恢复码将立即失效。'))return;
        dialog.querySelectorAll('button').forEach(b=>{b.disabled=true;});
        dialog.oncancel=e=>e.preventDefault();
        try{
          const result=await FormState.freezeWhile(form,()=>api(i?'/devices/recovery-code':'/devices/password','POST',{...data,confirmed:true}));
          if(!dialog.isConnected||state.user?.id!==uid)return;
          if(i){
            dialog.querySelector('.security-body').innerHTML=`<p>请立即抄写保存，关闭后无法再次查看。</p><code>${esc(result.code)}</code>
              <p>使用时打开 Windows 开始菜单 → 门店助手 → 恢复老板密码。</p><button class="primary" data-done>我已保存</button>`;
            dialog.querySelector('[data-done]').onclick=close;
          }else{
            close();
            history.replaceState(null,'','/#login');
            try{sessionStorage.setItem('password-updated','1');}catch{/* Login works without storage. */}
            window.location.reload();
          }
        }catch(error){
          message.textContent=error.status===403?'原密码不正确或验证次数过多，请核对后再试。':error.message;
        }finally{
          form.reset();
          dialog.oncancel=null;
          dialog.querySelectorAll('button').forEach(b=>{b.disabled=false;});
        }
      };
    });
    dialog.showModal();
    if(owner)api('/devices/personal').then(data=>{
      if(data.uid===uid&&!data.mobile)nav.hidden=false;
    }).catch(()=>{});
  }
  function bind(){
    const row=document.querySelector('.account-panel .lan-actions');
    if(!row||$('#account-security-open'))return;
    row.insertAdjacentHTML('beforebegin',`<button id="account-security-open" type="button">${shield}账号安全${icon('chevron')}</button>`);
    $('#account-security-open').onclick=()=>{
      $('.workbench-preferences').open=false;
      if(document.querySelector('#main form[data-edited]'))return notify('请先保存当前填写的内容，再进入账号安全。');
      open();
    };
  }
  return {bind};
})();
