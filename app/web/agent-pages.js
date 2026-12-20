'use strict';
const agentStates={processing:'处理中',missing:'待补信息',awaiting_confirmation:'待人工确认',awaiting_verification:'待结果核验',completed:'已完成',failed:'暂未完成',cancelled:'已取消未提交部分'};
const agentActions={query_inventory:'库存查询',query_reservations:'留货管理',query_statistics:'进货统计',query_ledger:'库存流水',inventory_opening:'期初建账',inventory_inbound:'入库登记',inventory_outbound:'普通出库',reservation_create:'办理留货',reservation_pickup:'预留提货',reservation_cancel:'取消留货',inventory_adjustment:'盘点调整',inventory_correction:'原单数量更正'};
let agentPageVersion=0;
const agentRuns=new Set();

async function runAgentTask(id,payload){
  if(agentRuns.has(id))return;
  const route='#task?id='+id;
  const updateThinking=visible=>{
    const thinking=$('#agent-thinking');
    if(thinking?.dataset.taskId===id)thinking.hidden=!visible;
  };
  agentRuns.add(id);
  updateThinking(true);
  try{
    await api('/agent/tasks/'+id+'/run','POST',payload);
  }catch(error){
    if(location.hash===route)notify('任务已保存，处理结果需要核验。'+error.message);
  }finally{
    agentRuns.delete(id);
  }
  if(location.hash!==route)return;
  try{
    await agentTaskPage(new URLSearchParams({id}));
  }finally{
    updateThinking(false);
  }
}
function agentDeleteButton(task){
  return `<button type="button" data-delete-agent-task="${esc(task.id)}" data-version="${task.version}">删除任务</button>`;
}
function bindAgentDeletes(root,onDeleted){
  root.querySelectorAll('[data-delete-agent-task]').forEach(button=>button.onclick=async()=>{
    if(!confirm('删除这项库存任务及其未提交草稿？已登记的库存和回执会保留。'))return;
    button.disabled=true;
    try{
      await api('/agent/tasks/'+encodeURIComponent(button.dataset.deleteAgentTask)+'?expected_version='+button.dataset.version,'DELETE');
      if(button.isConnected)await onDeleted();
    }catch(error){if(button.isConnected){button.disabled=false;notify(error.message);}}
  });
}
function taskStatus(task){
  return {needs_choice:'待选择档案',draft_saved:'草稿待核对'}[task.state]||agentStates[task.state]||'状态待核验';
}
function agentTaskRows(tasks,{empty='尚无库存任务。',canDelete=true}={}){
  return tasks.map(task=>{
    const service=task.kind==='service';
    const status=taskStatus(task);
    const kind=task.kind?(service?'售后 · ':'库存 · '):'';
    const href=service?serviceTaskHref(task.id):'#task?id='+encodeURIComponent(task.id);
    return `<article class="row"><div><h3>${esc(task.text.length>70?task.text.slice(0,70)+'…':task.text)}</h3>
      <p>${kind}${esc(status)} · ${stamp(task.updated_at||task.created_at)}</p>
      ${task.items?.length?`<p>已完成 ${task.items.filter(item=>item.state==='completed').length} / ${task.items.length} 项</p>`:''}</div>
      <div class="actions"><a class="button" href="${href}">查看任务</a>${canDelete&&!service?agentDeleteButton(task):''}</div></article>`;
  }).join('')||`<p class="muted">${esc(empty)}</p>`;
}
function agentDateKey(value){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));}
function agentMonthChange(month,offset){const [year,number]=month.split('-').map(Number);return new Date(Date.UTC(year,number-1+offset,1)).toISOString().slice(0,7);}
function monthGrid(month,selected,counts,unit){
  const first=new Date(month+'-01T12:00:00Z'),padding=(first.getUTCDay()+6)%7;
  const [year,number]=month.split('-').map(Number),days=new Date(Date.UTC(year,number,0)).getUTCDate();
  const today=agentDateKey(new Date());
  return `<div class="agent-calendar-week" aria-hidden="true">${['一','二','三','四','五','六','日'].map(day=>`<span>${day}</span>`).join('')}</div><div class="agent-calendar-grid" role="group" aria-label="${year}年${number}月日期">${'<span aria-hidden="true"></span>'.repeat(padding)}${Array.from({length:days},(_,index)=>{const date=month+'-'+String(index+1).padStart(2,'0'),count=counts.get(date)||0;return `<button type="button" data-agent-date="${date}" aria-pressed="${date===selected}" ${date===today?'aria-current="date"':''} aria-label="${number}月${index+1}日，${count}${unit}"><span>${index+1}</span><small ${count?'data-count':''}>${count?count+unit[0]:'&nbsp;'}</small></button>`;}).join('')}</div>`;
}
function agentCalendar(month,selected,tasks){
  const [year,number]=month.split('-').map(Number);
  const completed=tasks.filter(task=>task.state==='completed');
  const counts=new Map();for(const task of completed){const key=agentDateKey(task.created_at);counts.set(key,(counts.get(key)||0)+1);}
  return `<div class="agent-calendar-head"><div><h3>${year}年${number}月</h3><p class="muted">按创建日期 · 已完成 ${completed.length}项</p></div><div class="actions"><button type="button" id="agent-month-prev" aria-label="上个月">‹</button><button type="button" id="agent-calendar-today">今天</button><button type="button" id="agent-month-next" aria-label="下个月">›</button></div></div><button id="calendar-toggle" aria-expanded="false" aria-controls="center-dates">按日期筛选</button><div class="agent-calendar-content"><div id="center-dates">${monthGrid(month,selected,counts,'项已完成')}<p class="muted agent-calendar-note">日期上显示已完成数，点击日期筛选。</p><button id="calendar-month-all">查看整月</button></div><section id="agent-day-tasks" class="agent-day-tasks" aria-live="polite"></section></div>`;
}
function bindAgentCalendar(month,selected,tasks){
  const choose=date=>{
    state.agentDay=date;
    document.querySelectorAll('[data-agent-date]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.agentDate===date)));
    const rows=date?tasks.filter(task=>agentDateKey(task.created_at)===date):tasks;
    const label=date?date.slice(5).replace('-','月')+'日':'整月';
    $('#agent-day-tasks').innerHTML=`<h3>${label} <span class="muted">共 ${rows.length} 项</span></h3>${agentTaskRows(rows,{empty:'没有符合条件的任务。'})}`;
    bindAgentDeletes($('#agent-day-tasks'),taskCenterPage);
  };
  const change=async(next,focus)=>{state.agentMonth=next;await taskCenterPage();$(focus)?.focus();};
  $('#agent-month-prev').onclick=()=>change(agentMonthChange(month,-1),'#agent-month-prev').catch(error=>notify(error.message));
  $('#agent-month-next').onclick=()=>change(agentMonthChange(month,1),'#agent-month-next').catch(error=>notify(error.message));
  $('#agent-calendar-today').onclick=()=>{const today=agentDateKey(new Date());state.agentDay=today;if(today.startsWith(month)){choose(today);$(`[data-agent-date="${today}"]`).focus();}else change(today.slice(0,7),`[data-agent-date="${today}"]`).catch(error=>notify(error.message));};
  document.querySelectorAll('[data-agent-date]').forEach(button=>{
    button.onclick=()=>choose(button.dataset.agentDate);
    button.onkeydown=async event=>{
      const offset={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];if(offset===undefined)return;
      event.preventDefault();const next=new Date(button.dataset.agentDate+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+offset);
      const date=next.toISOString().slice(0,10);state.agentDay=date;
      if(date.startsWith(month)){choose(date);$(`[data-agent-date="${date}"]`).focus();}
      else try{await change(date.slice(0,7),`[data-agent-date="${date}"]`);}catch(error){notify(error.message);}
    };
  });
  const toggle=$('#calendar-toggle');
  toggle.onclick=()=>toggle.setAttribute('aria-expanded',toggle.getAttribute('aria-expanded')!=='true');
  if(selected)toggle.setAttribute('aria-expanded','true');
  $('#calendar-month-all').onclick=()=>choose(null);
  choose(selected);
}
function dailyOverview(owner){
  const stats=$('#daily-stats'), panel=$('#daily-main'), fees=$('#daily-fees');
  const card=(label,value,note,symbol,href)=>`<a class="panel" href="${href}">
    <span>${label}</span><strong${symbol==='wallet'&&value.length>8?' class="long-amount"':''}>${value}</strong><small>${note}</small>
    ${icon('spot-'+symbol)}</a>`;
  const row=(label,n,state)=>`<a class="daily-row" href="#work-fees?state=${state}">${icon('wallet')}${label}<b>${n}</b>${icon('chevron')}</a>`;
  api('/work-fees/overview').then(data=>{
    if(!stats.isConnected)return;
    if(owner){fees.innerHTML=row('待审核工费',data.review,'review');return;}
    const jobs=data.jobs;
    stats.innerHTML=card('今日安排',jobs.length+' <i>单</i>',data.today,'tasks','#tickets')+
      card('待申报',data.assigned+' <i>单</i>','全部安排','compose','#work-fees?state=assigned')+
      card('待老板核对',data.review+' <i>单</i>','已提交申报','clock','#work-fees?state=review')+
      card('本人待付',feeMoney(data.payable),'老板已确认','wallet','#work-fees?state=payable');
    panel.innerHTML='<h2>今日安排</h2>'+(jobs.map(j=>`<a class="daily-row" href="${j.ticket_id?ticketLink(j.ticket_id):feeDetailLink(j.id)}">${icon('tasks')}
      <span>${esc(j.work.location)} · ${esc(j.work.description)}</span><b>${j.claim?.blocked||feeStatuses[j.state]}</b>${icon('chevron')}</a>`).join('')||`<div class="daily-empty">${icon('calendar')}今天暂无安排</div>`);
  }).catch(()=>{
    if(fees)fees.innerHTML='<a href="#work-fees">工费概况暂不可用，查看台账</a>';
    if(!owner){stats.textContent='暂时无法读取本人概况';panel.innerHTML='<a href="#work-fees">查看工作安排</a>';}
  });
  if(!owner)return;
  api('/reports/business?period=today').then(({current,snapshot,changes})=>{
    if(!stats.isConnected)return;
    const metric=(label,key,unit,symbol)=>{
      const c=changes[key], value=current.metrics[key];
      const note=!c?'建账覆盖不足':!c.delta?'与昨日持平':'较昨日 '+(c.delta>0?'↑ ':'↓ ')+Math.abs(c.delta)+unit;
      return card(label,value==null?'—':value+` <i>${unit}</i>`,note,symbol,'#business-report');
    };
    stats.innerHTML=metric('今日入库','inbound','件','stock')+metric('今日出库','total_out','件','box')+
      metric('新增档案','archived','条','archive')+card('当前待付',feeMoney(snapshot.payable_cents),'已确认未付工费','wallet','#work-fees?state=payable');
    panel.innerHTML=`<div class="daily-head"><h2>进出库趋势</h2><div><button data-days="7">近 7 天</button><button data-days="30">近 30 天</button></div></div>
      <div id="daily-chart" aria-live="polite"></div>`;
    const chart=$('#daily-chart'),buttons=panel.querySelectorAll('[data-days]');
    let request=0;
    async function draw(days){
      const seq=++request;
      buttons.forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.days)===days));
      chart.textContent='正在读取趋势…';
      const end=current.end;
      const start=new Date(Date.parse(end)-(days-1)*86400000).toISOString().slice(0,10);
      try{
        const data=await api('/reports/business?period=custom&details=true&start='+start+'&end='+end);
        if(seq!==request||!chart.isConnected)return;
        if(data.current.metrics.inbound==null){
          chart.innerHTML=`<div class="daily-empty">${icon('stock')}该时段暂无已建账库存。</div>`;
          return;
        }
        const trend=data.details.trend;
        const noActivity=trend.every(r=>r.inbound===0&&r.total_out===0);
        const max=Math.max(4,Math.ceil(Math.max(...trend.flatMap(r=>[r.inbound,r.total_out]))/4)*4);
        const x=i=>i*580/(days-1),y=v=>160-160*v/max;
        const line=(key,color)=>{
          const points=trend.map((r,i)=>x(i)+','+y(r[key])).join(' ');
          return `<defs><linearGradient id="trend-${key}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".14"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
            <polygon points="0,160 ${points} 580,160" fill="url(#trend-${key})"/>
            <polyline points="${points}" stroke="${color}" fill="none" stroke-linejoin="round" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
            ${days===7?trend.map((r,i)=>`<circle cx="${x(i)}" cy="${y(r[key])}" r="3" fill="white" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join(''):''}`;
        };
        chart.innerHTML=`<div class="daily-key"><span>入库</span><span>出库</span><small>单位：件 ${data.current.coverage==='partial'?'· 仅已建账部分':''}</small></div>
          <div class="daily-plot">${noActivity?'<span>暂无进出库记录</span>':''}<div>${[4,3,2,1,0].map(n=>'<small>'+n*max/4+'</small>').join('')}</div>
          <svg viewBox="0 0 580 160" preserveAspectRatio="none" role="img" aria-label="本期入库 ${data.current.metrics.inbound} 件，出库 ${data.current.metrics.total_out} 件">
          ${[0,40,80,120,160].map(v=>`<path d="M0 ${v}h580" stroke="#dce5e8" stroke-dasharray="4 4"/>`).join('')}
          ${line('inbound','#00897b')}${line('total_out','#e28a37')}
          ${trend.map((r,i)=>`<rect x="${Math.max(0,x(i-.5))}" width="${x(i===0||i===days-1 ? 0.5 : 1)}" height="160" fill="transparent"><title>${r.start} 入库 ${r.inbound} 件，出库 ${r.total_out} 件</title></rect>`).join('')}</svg>
          <div>${[0,1,2,3,4,5,6].map(n=>'<small>'+trend[Math.round(n*(days-1)/6)].start.slice(5).replace('-','/')+'</small>').join('')}</div></div>`;
      }catch{if(seq===request)chart.textContent='趋势读取失败，请重新选择时间范围。';}
    }
    buttons.forEach(b=>b.onclick=()=>draw(Number(b.dataset.days)));
    draw(7);
  }).catch(()=>{stats.textContent='经营概况暂不可用';panel.innerHTML='<a href="#business-report">前往经营报表重试</a>';});
}

function mergeWorkbenchTasks(stock,service){
  return [
    ...(stock.value||[]).map(task=>({...task,kind:'inventory'})),
    ...(service.value?.items||[]).map(task=>({...task,kind:'service'}))
  ].sort((left,right)=>Date.parse(right.created_at)-Date.parse(left.created_at)||left.id.localeCompare(right.id));
}

function pendingTasks(tasks){
  return tasks.filter(t=>!['completed','cancelled'].includes(t.state));
}

function centerTabs(current){
  const tabs=[['activity','#task-center','业务记录'],['tasks','#task-center?view=tasks','智能任务'],['pending','#pending','待处理草稿']];
  return `<nav class="center-tabs" aria-label="业务中心">${tabs.map(([id,href,label])=>
    `<a href="${href}" ${id===current?'aria-current="page"':''}>${label}</a>`).join('')}</nav>`;
}

function activityRow(row,compact=false){
  const id=encodeURIComponent(row.id);
  const links={stock:'#ledger?document='+id,sale:'#sales?order='+id,ticket:'#tickets?id='+id,
    bill:'#service-search?customer='+id+'&entry='+encodeURIComponent(row.entry),fee:'#work-fee?id='+id};
  const stock={opening:'期初建账',inbound:'入库',outbound:'出库',direct:'直接出库',reserve:'留货',pickup:'提货',
    cancel:'取消留货',adjustment:'盘点调整',correction:'原单更正'};
  let title=stock[row.kind];
  if(row.group==='ticket')title=({new:'新建工单',collection:'师傅代收',...ticketAction})[row.kind];
  if(row.group==='fee')title='工费 · '+feeEvents[row.kind];
  if(row.group==='bill')title=row.kind==='deposit'?'留货预付款':billKinds[row.kind];
  const amount=row.amount!=null?`<strong>${['sale','stock'].includes(row.group)?'货款 ':''}${feeMoney(row.amount)}</strong>`:'';
  if(compact)return `<a class="recent-entry" href="${links[row.group]}" data-category="${row.group}">
    <b>${esc(title)}</b><span>${esc(row.summary)} ${amount}</span>
    <small>${esc(row.actor)}</small><time>${row.day.slice(5).replace('-','/')} ${row.time.slice(0,5)}</time>${icon('chevron')}</a>`;
  return `<a class="activity-row" href="${links[row.group]}" data-category="${row.group}">
    <span class="activity-clock">${row.time.slice(0,5)||'仅日期'}</span>
    <span class="activity-info"><b>${esc(title||'业务记录')}</b>${amount}
      <span>${esc(row.summary)}</span><small>经办人 · ${esc(row.actor)}</small></span>${icon('chevron')}</a>`;
}

async function activityPage(params,version,route){
  const today=agentDateKey(new Date());
  const yesterday=new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
  const day=params.get('day')||today;
  const month=day.slice(0,7);
  const scope=hasPermission('work_fee.manage')?'全店业务':'我的业务';
  let rows;
  try{rows=await api('/activity?day='+encodeURIComponent(day));}
  catch(error){
    if(version!==agentPageVersion||route!==location.hash)return;
    shell('业务中心',scope,`${centerTabs('activity')}<section class="panel"><p class="state warning">业务记录读取失败。${esc(error.message)}</p>
      <button id="activity-retry">重新加载</button> <a href="#task-center">返回今天</a></section>`);
    $('#activity-retry').onclick=()=>taskCenterPage();
    return;
  }
  if(version!==agentPageVersion||route!==location.hash)return;
  const counts=new Map();
  for(const row of rows)counts.set(row.day,(counts.get(row.day)||0)+1);
  const caption=value=>value===today?'今天':value===yesterday?'昨天':'';
  shell('业务中心',`${scope} · 按业务发生日查看，时间为北京时间`,`${centerTabs('activity')}
    <div class="activity-layout">
      <section class="panel activity-calendar">
        <div id="activity-dates">
        <div class="activity-month"><button aria-label="上个月" data-month="-1">‹</button>
          <h2>${month.replace('-',' 年 ')} 月</h2><button aria-label="下个月" data-month="1">›</button></div>
        ${monthGrid(month,day,counts,'笔')}</div>
        <div class="activity-shortcuts"><button id="activity-toggle" aria-expanded="false" aria-controls="activity-dates">${icon('calendar')} 选日期</button><small>本月 ${rows.length} 笔</small><button data-day="${yesterday}">昨天</button><button data-day="${today}">今天</button></div>
      </section>
      <section class="panel" id="activity-list" aria-live="polite"></section>
    </div>`,'<button class="primary" id="center-create">＋ 新建任务</button>',true);
  $('#center-create').onclick=()=>{location.hash='home?create=1';};
  const display=date=>{
    const items=rows.filter(row=>row.day===date);
    $('#activity-list').innerHTML=`<div class="section-head"><h2>${caption(date)} ${date.slice(5).replace('-',' 月 ')} 日</h2><span class="badge">${items.length} 笔</span></div>
      ${items.map(row=>activityRow(row)).join('')||'<p class="activity-empty">当天暂无业务记录<br><small>点击日历中有笔数的日期查看</small></p>'}`;
    document.querySelectorAll('.activity-layout [data-agent-date],.activity-layout [data-day]').forEach(el=>
      el.setAttribute('aria-pressed',String((el.dataset.agentDate||el.dataset.day)===date)));
  };
  display(day);
  const toggle=$('#activity-toggle');
  const expand=open=>toggle.setAttribute('aria-expanded',String(open));
  $('.activity-calendar').onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button===toggle){expand(toggle.getAttribute('aria-expanded')!=='true');return;}
    const next=button.dataset.agentDate||button.dataset.day||agentMonthChange(month,Number(button.dataset.month))+'-01';
    const hash='#task-center?day='+next;
    history.replaceState(history.state,'',hash);
    if(next.startsWith(month)){
      display(next);
      expand(false);
      if(button.dataset.agentDate&&toggle.offsetWidth)toggle.focus({preventScroll:true});
    }else taskCenterPage().then(()=>{
      if(location.hash===hash&&button.dataset.month)$('#activity-toggle')?.setAttribute('aria-expanded','true');
    });
  };
}

async function taskCenterPage(){
  const version=++agentPageVersion,route=location.hash;
  const params=new URLSearchParams(route.split('?')[1]);
  if(!params.has('kind')&&!params.has('status')&&params.get('view')!=='tasks'){
    return activityPage(params,version,route);
  }
  const month=state.agentMonth||agentDateKey(new Date()).slice(0,7);
  const statuses={all:'全部状态',pending:'待处理',completed:'已完成',cancelled:'已取消'};
  const status=Object.hasOwn(statuses,params.get('status'))?params.get('status'):'all';
  const pending=status==='pending';
  const types={all:'全部任务'};
  if(hasPermission('inventory.read'))types.inventory='库存';
  if(hasPermission('service.read'))types.service='售后';
  const kind=Object.hasOwn(types,params.get('kind'))?params.get('kind'):'all';
  const query=pending?'?pending_only=true':'?month='+month;
  const [stock,service]=await Promise.allSettled([
    types.inventory&&kind!=='service'?api('/agent/tasks'+query):[],
    types.service&&kind!=='inventory'?api(serviceTaskPath+query):{items:[]}
  ]);
  if(version!==agentPageVersion||route!==location.hash)return;
  const failed=[stock,service].some(r=>r.status==='rejected');
  const merged=mergeWorkbenchTasks(stock,service);
  const tasks=pending?pendingTasks(merged):merged.filter(t=>status==='all'||t.state===status);
  const tabs=(key,values,active)=>`<div class="workbench-modes" role="group" aria-label="${key==='kind'?'任务类型':'任务状态'}">
    ${Object.entries(values).map(([value,label])=>`<button data-filter="${key}" value="${value}" aria-pressed="${value===active}">${label}</button>`).join('')}</div>`;
  shell('业务中心','查看并继续处理本人创建的库存和售后任务',`${centerTabs('tasks')}<section class="panel task-center">
    ${tabs('kind',types,kind)}${tabs('status',statuses,status)}
    ${failed?'<p class="state warning">部分任务读取失败，请重试。</p><button id="center-retry">重试</button>':''}
    ${pending?`<h2>全部月份 · 待处理 ${tasks.length} 项</h2>${agentTaskRows(tasks,{empty:failed?'':'暂无待处理任务。'})}`:
      `<div id="workbench-calendar">${agentCalendar(month,null,tasks)}</div>`}
    </section>`,'<button class="primary" id="center-create">＋ 新建任务</button>',true);
  $('#center-create').onclick=()=>{location.hash='home?create=1';};
  if(failed)$('#center-retry').onclick=()=>taskCenterPage().catch(e=>notify(e.message));
  document.querySelectorAll('.task-center [data-filter]').forEach(button=>button.onclick=()=>{
    params.set(button.dataset.filter,button.value);
    state.agentDay=null;
    location.hash='task-center?'+params;
  });
  if(pending)bindAgentDeletes($('.task-center'),taskCenterPage);
  else bindAgentCalendar(month,state.agentDay?.startsWith(month)?state.agentDay:null,tasks);
}

async function agentHomePage(){
  const version=++agentPageVersion,route=location.hash;
  const today=agentDateKey(new Date());
  state.agentDay=null;
  state.agentMonth=null;
  const stockAllowed=hasPermission('inventory.read'), serviceAllowed=hasPermission('service.read');
  const modes=[...(stockAllowed?['inventory']:[]),...(serviceAllowed?['service']:[])];
  const owner=state.user.roles?.includes('owner');
  const canViewTickets=serviceAllowed&&(owner||hasPermission('work_fee.report'));
  const [provider,stockPending,servicePending,drafts,tickets]=await Promise.allSettled([
    stockAllowed?api('/agent/status'):null,
    stockAllowed?api('/agent/tasks?pending_only=true'):[],
    serviceAllowed?api(serviceTaskPath+'?pending_only=true'):{items:[]},
    stockAllowed?api('/drafts?manual_only=true'):[],
    canViewTickets?api('/tickets'):null
  ]);
  if(version!==agentPageVersion||route!==location.hash)return;
  const info=provider.status==='fulfilled'?provider.value:null;
  const status=!info?'模型状态不可用':info.test_double?'模型测试模式':info.configured?'DeepSeek已配置':'DeepSeek尚未配置';
  const labels={all:'全部',inventory:'库存',service:'售后'};
  const pending=pendingTasks(mergeWorkbenchTasks(stockPending,servicePending));
  const pendingFailed=[stockPending,servicePending].some(result=>result.status==='rejected');
  const ticketState=owner?'new':'scheduled';
  const ticketCount=tickets.value?.items?.filter(t=>!t.voided&&t.state===ticketState).length;
  const todo=(link,symbol,label,count)=>`<a class="daily-row" href="${link}">${icon(symbol)}${label}<b>${count??'暂不可用'}</b>${icon('chevron')}</a>`;
  const shortcuts=[
    [hasPermission('work_fee.manage'),'sales','cart','客户要货'],
    [stockAllowed&&owner,'reservations','clock','留货管理'],
    [serviceAllowed&&owner,'service-search','people','客户管理'],
    [serviceAllowed&&(owner||hasPermission('work_fee.report')),'tickets','clipboard',owner?'售后工单':'我的工单'],
    [stockAllowed,'inventory','stock','查库存'],[stockAllowed&&canInbound(),'inbound','enter','登记入库'],
    [!!outboundEntry(),outboundEntry().slice(1),'exit','出库'],
    [hasPermission('repair.answer'),'repair-assistant','wrench','维修辅助'],
    [owner,'business-report','chart','经营报表'],
    [serviceAllowed,'sources','archive','原始资料'],
    [hasPermission('knowledge.read'),'knowledge','book','维修资料'],
    [hasPermission('work_fee.manage')||hasPermission('work_fee.report'),'work-fees','wallet',owner?'工费台账':'我的工费'],
    [stockAllowed&&!owner,'reservations','clock','留货管理'],
    [stockAllowed&&!owner,'statistics','chart','进货统计'],

  ].filter(([allowed])=>allowed);
  const shortcut=([,page,symbol,label])=>`<a href="#${page}">${icon(symbol)}<span>${label}</span></a>`;
  const day=new Date(today+'T00:00:00+08:00').toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric',weekday:'long'});
  shell('工作台',`${icon('calendar')}<time datetime="${today}" title="北京时间">${day}</time>`,`<div class="board ${owner?'owner':'worker'}">
    <div id="daily-stats" aria-live="polite">正在读取今日概况…</div>
    <section class="panel" id="daily-main"></section>
    <section class="panel" id="daily-next"><h2>待我处理</h2>
      ${owner?'<div id="daily-fees"></div><div id="stock-alert"></div>':''}
      ${canViewTickets?todo('#tickets?status='+ticketState,'clipboard',owner?'待安排工单':'待上门工单',ticketCount):''}
      ${stockAllowed?todo('#pending','compose','待处理草稿',drafts.value?.length):''}
      ${todo('#task-center?status=pending','tasks','待处理智能任务',pendingFailed?null:pending.length)}
    </section>
    <section class="panel" id="daily-recent"><div class="daily-head"><h2>最近业务</h2><a href="#task-center">查看全部${icon('chevron')}</a></div>
      <div id="recent-activity" aria-live="polite">正在读取业务记录…</div>
    </section>
    <nav class="service-shortcuts panel" aria-label="常用功能">
      <div class="daily-head"><h2>常用操作</h2>
        ${shortcuts.length>8?'<button type="button" id="shortcut-toggle" aria-expanded="false" aria-controls="daily-shortcuts">更多操作</button>':''}
      </div>
      <div class="shortcut-grid" id="daily-shortcuts">${shortcuts.slice(0,8).map(shortcut).join('')}</div>
    </nav>
    </div><dialog id="task-dialog" aria-labelledby="task-heading">
    <section class="panel service-task">
      <div class="workbench-task-heading" title="按住标题栏拖动窗口">
        <h2 id="task-heading">${icon('compose')}新建任务</h2>
        ${stockAllowed?`<p class="muted" id="workbench-provider">${esc(status)}
          ${hasPermission('account.manage')?' · <a href="#deepseek-settings" aria-label="DeepSeek 设置">设置</a>':''}</p>`:''}
        <button id="task-close" aria-label="关闭新建任务">关闭</button>
      </div>
      <form id="agent-task-form" class="fields">
        ${modes.length>1?`<div class="workbench-modes" role="group" aria-label="任务类型">${modes.map(key=>
          `<button type="button" data-workbench-mode="${key}" aria-pressed="false">${labels[key]}</button>`).join('')}</div>`:''}
        <label class="field"><span id="workbench-task-label"></span><textarea name="text" maxlength="10000" rows="4" required></textarea></label>
        <button id="home-ticket" hidden type="button">用以上内容新建工单</button>
        <div class="prompt-chips" role="group" aria-label="快捷指令"></div>
        <div class="actions"><button class="primary" id="agent-start"></button></div>
        <p class="muted">提交后打开任务详情。可在业务中心的智能任务中继续处理。</p>
      </form>
    </section>
    </dialog>`,`<div class="daily-actions">${owner?'':'<a class="button" href="#tickets">我的工单</a>'}<button id="daily-create" class="primary">${icon('plus')}新建任务</button></div>`);
  dailyOverview(owner);
  const recent=$('#recent-activity');
  api('/activity?day='+today+'&recent=true').then(rows=>{
    if(!recent.isConnected)return;
    recent.innerHTML=rows.map(row=>activityRow(row,true)).join('')||`<div class="daily-empty">${icon('calendar')}暂无业务记录</div>`;
    if(rows.length)$('#daily-recent .daily-head a').href='#task-center?day='+rows[0].day;
  }).catch(()=>{recent.innerHTML='<a href="#task-center">暂时无法读取，前往业务中心</a>';});
  if(owner)stockAlerts();
  const dialog=$('#task-dialog');
  const heading=dialog.querySelector('.workbench-task-heading');
  heading.onpointerdown=event=>{
    if(!event.isPrimary||event.button!==0||event.target.closest('a,button'))return;
    const offset=new DOMMatrix(getComputedStyle(dialog).transform);
    heading.setPointerCapture(event.pointerId);
    heading.onpointermove=move=>{
      if(move.pointerId!==event.pointerId)return;
      dialog.style.setProperty('--dx',offset.m41+move.clientX-event.clientX+'px');
      dialog.style.setProperty('--dy',offset.m42+move.clientY-event.clientY+'px');
    };
  };
  heading.onlostpointercapture=()=>{heading.onpointermove=null;};
  const toggle=$('#shortcut-toggle');
  if(toggle)toggle.onclick=()=>{
    const expand=toggle.getAttribute('aria-expanded')==='false';
    toggle.setAttribute('aria-expanded',String(expand));
    toggle.textContent=expand?'收起':'更多操作';
    $('#daily-shortcuts').innerHTML=(expand?shortcuts:shortcuts.slice(0,8)).map(shortcut).join('');
  };
  $('#task-close').onclick=()=>dialog.close();
  $('#daily-create').onclick=()=>{
    dialog.style.removeProperty('--dx');
    dialog.style.removeProperty('--dy');
    dialog.showModal();
    dialog.scrollTop=0;
    input.focus();
  };
  const form=$('#agent-task-form'), input=form.elements.text;
  let mode=modes.includes(state.workbenchTaskMode)?state.workbenchTaskMode:modes[0];
  const inputKey=kind=>kind==='service'?'serviceWorkbenchText':'agentText';
  const saveInput=()=>{state[inputKey(mode)]=input.value;};
  const showMode=kind=>{
    input.setCustomValidity('');
    mode=state.workbenchTaskMode=kind;
    const service=kind==='service';
    input.value=state[inputKey(kind)]||'';
    const prompts=service?['查询上次售后记录','整理上门维修记录']:['查询全量库存','查看未提预留','查询本月进货统计'];
    const chips=form.querySelector('.prompt-chips');
    chips.innerHTML=prompts.map(text=>`<button type="button">${text}</button>`).join('');
    for(const chip of chips.children)chip.onclick=()=>{
      const addition=(input.value.trim()?'\n':'')+chip.textContent;
      if(input.value.length+addition.length>input.maxLength){dialog.close();notify('任务文字已达到长度限制。');return;}
      input.value+=addition;
      saveInput();
      input.focus();
    };
    input.placeholder=service?'例如：查 13800000000 上次的售后记录':'例如：查一号库所有型号的库存';
    $('#workbench-task-label').textContent=labels[kind]+'任务';
    $('#agent-start').textContent=service?'查询或补录历史档案':'整理库存任务';
    $('#home-ticket').hidden=!service||!owner;
    $('#home-ticket').onclick=()=>{
      if(input.value.trim().length>2000){input.setCustomValidity('新建工单最多接收 2000 字，请精简。');input.reportValidity();return;}
      saveInput();dialog.close();location.hash='tickets?new=1&from=task';};
    if($('#workbench-provider'))$('#workbench-provider').hidden=service;
    form.querySelectorAll('[data-workbench-mode]').forEach(button=>
      button.setAttribute('aria-pressed',String(button.dataset.workbenchMode===kind)));
  };
  if(!mode){form.hidden=true;return;}
  showMode(mode);
  if(route==='#home?create=1'){
    history.replaceState(history.state,'','#home');
    $('#daily-create').click();
  }
  input.oninput=()=>{input.setCustomValidity('');saveInput();};
  form.querySelectorAll('[data-workbench-mode]').forEach(button=>button.onclick=()=>{
    saveInput();
    showMode(button.dataset.workbenchMode);
  });
  form.onsubmit=async event=>{
    event.preventDefault();
    const text=input.value.trim();
    if(!text||form.getAttribute('aria-busy')==='true')return;
    saveInput();
    const kind=mode,service=kind==='service';
    const key=service?'serviceWorkbenchRequest':'agentRequest';
    if(state[key]?.text!==text)state[key]={request_id:crypto.randomUUID(),text};
    form.setAttribute('aria-busy','true');
    const submit=$('#agent-start');
    submit.textContent='正在整理…';
    try{
      const task=await FormState.freezeWhile(form,()=>api(service?serviceTaskPath:'/agent/tasks','POST',state[key]));
      state[key]=null;
      if(state[inputKey(kind)]?.trim()===text)state[inputKey(kind)]='';
      if(!form.isConnected)return;
      location.hash=service?serviceTaskHref(task.id):'#task?id='+encodeURIComponent(task.id);
      if(!service)await runAgentTask(task.id,{expected_version:task.version});
    }catch(error){
      if(form.isConnected){dialog.close();notify('尚未核实任务保存结果，请查看业务中心的智能任务或按原请求重试。'+error.message);}
    }finally{
      form.removeAttribute('aria-busy');
      submit.textContent=service?'查询或补录历史档案':'整理库存任务';
    }
  };
}
async function agentSettingsPage(){
  if(!state.user.permissions.includes('account.manage'))throw new Error('只有负责人可管理DeepSeek密钥。');
  const route=location.hash,info=await api('/agent/settings');if(route!==location.hash)return;
  const status=!info.readable?'本机配置无法读取，请重新保存':info.configured?'DeepSeek密钥已配置':'DeepSeek尚未配置';
  shell('DeepSeek设置','由负责人管理本机服务使用的模型密钥',`<div class="grid agent-settings"><section class="panel"><h2>模型服务</h2><p class="state ${info.readable&&info.configured?'':'warning'}">${esc(status)}</p><dl class="service-facts"><div><dt>服务</dt><dd>DeepSeek</dd></div><div><dt>当前模型</dt><dd>${esc(info.model)}</dd></div><div><dt>配置来源</dt><dd>${info.source==='local'?'本机保存':info.source==='environment'?'服务环境配置':info.source==='disabled'?'已清除并停用':'需要重新保存'}</dd></div></dl><p class="muted">保存后立即用于后续任务，无需重启。配置状态不代表接口已连通；保存设置不会调用付费模型。</p></section><section class="panel"><h2>${info.configured?'更换密钥':'输入密钥'}</h2><form id="agent-settings-form" class="fields">${field('DeepSeek API密钥','api_key','','required minlength="8" maxlength="512" autocomplete="off" spellcheck="false"','password')}<p class="muted">保存在运行门店服务的本机。页面不回显已存密钥，不保存到浏览器；留空不会更换配置。</p>${check('我确认保存此密钥，供门店服务后续任务使用。')}<button class="primary" type="submit">保存密钥</button></form><details class="agent-clear-key"><summary>清除密钥并停用</summary><p class="muted">停用后保留库存任务，人工查询和表单仍可使用。重新保存密钥即可启用。</p><form id="agent-settings-clear" class="fields">${check('我确认清除当前服务的密钥配置并停用模型调用。')}<button type="submit">确认清除并停用</button></form></details></section></div>`,'',true);
  const form=$('#agent-settings-form');
  form.onsubmit=async event=>{event.preventDefault();const key=form.elements.api_key.value.trim();if(!key)return;form.elements.api_key.value='';try{await FormState.freezeWhile(form,()=>api('/agent/settings','POST',{api_key:key,confirmed:true}));if(!form.isConnected)return;await agentSettingsPage();notify('密钥已保存，后续任务使用新配置。');}catch(error){notify(error.message+' 请重新输入密钥。');}};
  const clear=$('#agent-settings-clear');clear.onsubmit=async event=>{event.preventDefault();try{await FormState.freezeWhile(clear,()=>api('/agent/settings','DELETE'));if(!clear.isConnected)return;await agentSettingsPage();notify('密钥配置已清除，模型调用已停用。');}catch(error){notify(error.message);}};
}
function agentQueryResult(action,result){
  if(action==='query_inventory')return inventoryResults(result);
  if(action==='query_statistics')return `<h3>已登记有效进货</h3><p class="task-total">${esc(result.total_quantity)} 台</p><p class="muted">查询截至：${stamp(result.queried_at)}；期初与盘点不计进货。</p>${result.coverage.map(row=>`<p>${esc(row.warehouse.name)} · ${esc(row.model.name)}：${esc(coverageNames[row.coverage_status]||'覆盖范围待核对')}</p>`).join('')}<table class="impact"><thead><tr><th>分组</th><th>有效进货</th></tr></thead><tbody>${result.groups.map(row=>`<tr><td>${esc(row.label)}</td><td>${esc(row.quantity)}台</td></tr>`).join('')}</tbody></table>`;
  if(action==='query_reservations')return result.reservations.map(row=>`<article class="reservation"><h3>${esc(row.warehouse.name)} · ${esc(row.model.name)}</h3>${reservationDetails(row)}</article>`).join('')||'<p class="state">当前查询没有匹配的未提预留。</p>';
  return result.ledger.slice(0,50).map(row=>`<article class="row"><div><h3>${esc(({opening:'期初',inbound:'入库',outbound:'出库',reserve:'留货',pickup:'提货',cancel:'取消',adjustment:'盘点',correction:'更正'})[row.kind]||'库存事件')} · 有效${esc(row.quantity)}台</h3><p>${esc(occurredText(row.occurred))}</p><p>${esc(row.basis_note)}</p><p class="receipt-id">原单：${esc(row.business_id)}</p></div></article>`).join('')||'<p class="state">当前范围没有已登记流水。</p>';
}
function agentDraftHref(draft){
  const page=correctionNames[draft.kind]?'correction':movementTypes[draft.kind]?'movement':draft.kind==='inventory_inbound'?'inbound':'opening';
  return `#${page}?draft=${encodeURIComponent(draft.id)}`;
}
function agentItemView(item,index,showForm){
  const draft=item.draft,p= draft?.parameters||{},preview=draft?.preview;
  if(!showForm&&draft&&item.state==='missing'&&!preview&&!Object.values(item.candidates||{}).some(rows=>rows.length))return '';
  const name=agentActions[item.action]||'库存事项';
  let content=item.action==='inventory_opening'&&!draft?'<a class="button" href="#opening">到期初建账表单逐笔核对</a>':'';
  if(item.state==='completed'&&item.result){const receipt=item.result;content=item.action.startsWith('query_')?agentQueryResult(item.action,receipt):`<div class="state success">已登记，以原操作回执为准。</div>${receipt.balance?metrics(receipt.balance):''}<p class="receipt-id">原单：${esc(receipt.business_id)}<br>操作：${esc(receipt.operation_id)}</p><p class="muted">这是提交时结果；最新库存请重新查询。</p>`;}
  else if(draft){const warehouse=preview?.warehouse?.name||state.warehouses.find(row=>row.id===p.warehouse_id)?.name;const model=preview?.model?.name||state.models.find(row=>row.id===p.model_id)?.name;
    content=`<p><strong>${esc(warehouse||'按原单库房')} · ${esc(model||'按原单型号')}</strong></p>${preview?.customer?`<p>客户：${esc(preview.customer.display_name)} · ${esc(preview.customer.phone||'联系方式未知')} · ${esc(preview.customer.address||'地址未知')}</p>`:''}${preview?.reservation?reservationDetails(preview.reservation):''}<p class="muted">${p.occurred?esc(occurredText(p.occurred)):p.t0?'T0：'+stamp(p.t0):'发生时间按原单保留'}</p><p>${['inventory_inbound','inventory_outbound','reservation_create'].includes(draft.kind)?'备注':'依据'}：${esc(p.basis_note||(['inventory_inbound','inventory_outbound','reservation_create'].includes(draft.kind)?'未填写（可选）':'待补'))}</p>${preview?preview.before?inboundImpact(preview):metrics(preview):'<p class="state warning">资料尚未补齐，不能确认。</p>'}`;
    if(showForm)content+=`<a class="button" href="${agentDraftHref(draft)}">改用表单核对</a>`;
    if(item.state==='awaiting_confirmation'&&draft.operation_id)content+=`<form data-agent-confirm="${item.id}" class="fields section-note">${check('我已核对本笔对象、来源依据、时间和以上数量，确认正式登记。')}<button class="primary">确认${name}</button></form>`;
  }
  const candidates=Object.entries(item.candidates||{}).map(([fieldName,rows])=>rows.length?`<form data-agent-select="${esc(item.id)}" data-field="${fieldName}" class="fields section-note">${select(({warehouse:'库房',model:'型号',customer:'客户与地址',reference:'具体预留或原单'})[fieldName],'selection',rows.map(row=>({id:row.id,name:row.label})))}<button>选定并重新预览</button></form>`:'<p class="state warning">当前没有匹配候选，请补充描述或先维护对应资料。</p>').join('');
  return `<section class="panel" data-agent-item="${item.id}"><div class="section-head"><h2>${index+1}. ${name}</h2><span class="badge">${esc(agentStates[item.state]||'待核验')}</span></div>${content}${candidates}</section>`;
}
async function agentTaskPage(params){
  const version=++agentPageVersion,route=location.hash,id=params.get('id');
  if(!id){shell('未选择库存任务','请从工作台或待核对继续','<section class="panel"><a class="button" href="#home">返回工作台</a></section>','',true);return;}
  const [task,provider]=await Promise.all([api('/agent/tasks/'+encodeURIComponent(id)),api('/agent/status').catch(()=>null),loadCatalog()]);
  if(version!==agentPageVersion||route!==location.hash)return;
  const questions=task.items.flatMap((item,index)=>item.question?[{
    text:item.question,title:task.items.length>1?`第${index+1}项 · ${agentActions[item.action]}`:''
  }]:[]);
  if(task.question)questions.unshift({text:task.question,title:''});
  const canReply=!['completed','cancelled'].includes(task.state);
  const attemptsLeft=task.budget.model_attempts<task.budget.max_model_attempts;
  const waiting=agentRuns.has(id);
  const singleItem=task.items.length===1?task.items[0]:null;
  const originalDraft=canReply&&singleItem?.state!=='completed'?singleItem?.draft:null;
  const items=task.items.map((item,index)=>agentItemView(item,index,!originalDraft)).join('');
  const conversation=`<section class="panel agent-conversation">
    <div class="section-head"><h2>任务对话</h2><span class="badge" role="status">${esc(agentStates[task.state]||'待核验')}</span></div>
    <div class="agent-message"><strong>你</strong><pre class="service-source">${esc(task.text)}</pre></div>
    ${(task.followups||[]).map(reply=>`<div class="agent-message"><strong>你的补充</strong><pre class="service-source">${esc(reply)}</pre></div>`).join('')}
    ${task.items.length?`<section aria-label="识别事项"><h3>已识别 ${task.items.length} 项</h3><ol>${task.items.map(item=>{
      const fields=item.recognized||{};
      const amount=fields.quantity??fields.on_hand??fields.new_quantity;
      const detail=[agentActions[item.action],fields.warehouse,fields.model,amount==null?'':amount+' 台'].filter(Boolean);
      return `<li>${esc(detail.join(' · '))}（${esc(agentStates[item.state]||'待核验')}）</li>`;
    }).join('')}</ol><p class="muted">请与原话逐项核对。若有遗漏，可在工作台另建库存任务，只填写漏掉的事项。</p></section>`:''}
    ${questions.length?`<div class="agent-message agent-message-assistant" role="status"><strong>库存助手</strong>
      ${questions.map(question=>`<p>${question.title?`<strong>${esc(question.title)}　</strong>`:''}${esc(question.text)}</p>`).join('')}
    </div>`:''}
    <div role="status"><div id="agent-thinking" class="agent-message agent-message-assistant agent-thinking" data-task-id="${esc(id)}" ${waiting?'':'hidden'}>
      <strong>库存助手正在整理</strong>
      <span class="agent-thinking-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    </div></div>
    ${canReply?`<form id="agent-reply" class="fields section-note"><label class="field"><span>回复库存助手</span>
      <textarea name="reply" rows="3" maxlength="5000" required ${attemptsLeft&&!waiting?'':'disabled'}></textarea></label>
      <button class="primary" ${attemptsLeft&&!waiting?'':'disabled'}>发送补充</button>
      ${attemptsLeft?'':'<p class="muted">已达到本任务的整理次数上限。可使用下方库存表单继续。</p>'}
    </form>`:''}
    <div class="actions section-note"><button id="agent-refresh">核验最新回执</button>
      ${(task.can_retry||!task.items.length)&&canReply&&attemptsLeft&&!waiting?'<button id="agent-run">重新整理</button>':''}
      <a class="button" href="${originalDraft?agentDraftHref(originalDraft):'#inventory'}">使用库存表单</a>${agentDeleteButton(task)}
    </div>
  </section>`;
  const stop=canReply?`<section class="panel"><details><summary>停止尚未提交的部分</summary>
    <form id="agent-cancel" class="fields">${check('确认停止本任务尚未提交的部分。已登记的库存和回执会保留。')}
      <button>取消未提交部分</button>
    </form></details></section>`:'';
  shell('库存任务','通过对话补齐信息，再逐笔核对和确认',`
    ${provider?.test_double?'<p class="state warning">隔离测试环境，使用模型测试替身。</p>':''}
    ${conversation}${items?`<div class="grid">${items}</div>`:''}${stop}`,'',true);
  const main=$('#main');
  bindAgentDeletes(main,()=>{location.hash='home';});
  const action=async(path,payload)=>{try{await FormState.freezeWhile(main,()=>api('/agent/tasks/'+id+'/'+path,'POST',{expected_version:task.version,...payload}));if(main.isConnected)await agentTaskPage(params);}catch(error){notify(error.message);if(main.isConnected)agentTaskPage(params).catch(reloadError=>notify(reloadError.message));}};
  const run=payload=>FormState.freezeWhile(main,()=>runAgentTask(id,{expected_version:task.version,...payload}))
    .catch(error=>notify(error.message));
  $('#agent-refresh').onclick=()=>action('refresh',{});if($('#agent-run'))$('#agent-run').onclick=()=>run({});
  if($('#agent-reply'))$('#agent-reply').onsubmit=event=>{
    event.preventDefault();
    const reply=event.target.elements.reply.value.trim();
    if(reply&&attemptsLeft)run({reply});
  };
  if($('#agent-cancel'))$('#agent-cancel').onsubmit=event=>{event.preventDefault();action('cancel',{});};
  document.querySelectorAll('[data-agent-select]').forEach(form=>form.onsubmit=event=>{event.preventDefault();const value=form.elements.selection.value;if(!value)return notify('请先从列表选定具体对象。');action('select',{item_id:form.dataset.agentSelect,field:form.dataset.field,value});});
  document.querySelectorAll('[data-agent-confirm]').forEach(form=>form.onsubmit=async event=>{event.preventDefault();const item=task.items.find(row=>row.id===form.dataset.agentConfirm),draft=item.draft;try{await FormState.freezeWhile(main,()=>api('/operations/'+draft.operation_id+'/confirm','POST',{draft_id:draft.id,draft_version:draft.version,parameters:draft.parameters}));if(main.isConnected)await agentTaskPage(params);}catch(error){notify('提交结果请按原任务核验，勿重复建立业务。'+error.message);if(main.isConnected)agentTaskPage(params).catch(reloadError=>notify(reloadError.message));}});
  if(typeof FrontendPickers!=='undefined')FrontendPickers.refresh();
}
