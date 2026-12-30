'use strict';

function stockReportTabs(stock){
  return `<nav class="stock-tabs"><a href="#business-report" ${stock?'':'aria-current="page"'}>经营概览</a><a href="#business-report?view=stock" ${stock?'aria-current="page"':''}>进货分析</a></nav>`;
}

function reportSpan(p){return p.start===p.end?p.start:p.start+' 至 '+p.end;}
function reportDialog(){
  return `<dialog id="br-dialog" aria-labelledby="br-title"><form method="dialog"><h2 id="br-title"></h2><button>关闭</button></form><div id="br-lines"></div></dialog>`;
}
function showReportLines(title,lines){
  const dialog=$('#br-dialog');
  $('#br-title').textContent=title;
  $('#br-lines').innerHTML=lines.join('')||'<p>暂无对应记录</p>';
  dialog.showModal();
  dialog.scrollTop=0;
}
function stockLine(r){
  const label={inbound:'入库',outbound:'普通出库',pickup:'预留提货'}[r.kind];
  return `<p>${r.day} · ${esc(r.warehouse)} · ${esc(r.model)}<br>${label} ${r.quantity} 件　<a href="#correction?document=${r.id}">核对原单</a></p>`;
}
function stockTrendMarkup(current,empty,home=false){
  const legend='<div class="br-legend">入库　<span>出库</span> · 件</div>';
  const types=`<div class="br-types" role="group" aria-label="图表类型">
    <button type="button" data-chart="bar">${icon('chart')}柱形图</button>
    <button type="button" data-chart="line"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 3v18h18M6 15l5-6 4 4 6-8"/></svg>折线图</button></div>`;
  return `<div class="br-heading">${home?types:'<h2>库存趋势</h2>'}
    <div class="br-zoom" hidden><button aria-label="缩小" data-zoom="1">−</button><button data-zoom="all">全期</button><button aria-label="放大" data-zoom="-1">＋</button></div></div>
    <div class="br-heading">${legend}<small id="br-window" aria-live="polite"></small></div>
    ${current.metrics.inbound==null?`<p>${empty}</p>`:`<div class="br-chart"></div>
    <div class="br-pan" hidden><button aria-label="前一天">‹</button><input type="range" aria-label="移动库存趋势日期" min="0"><button aria-label="后一天">›</button></div>
    <small>点击图表查看明细${current.coverage==='partial'?' · 仅显示已覆盖的数据':''}</small>`}`;
}
function renderHomeTrend(chart,{current,details}){
  chart.innerHTML=stockTrendMarkup(current,null,true)+reportDialog();
  bindStockTrend(chart,current,details);
}
function bindStockTrend(panel,current,details){
  const span=reportSpan;
  const chart=panel.querySelector('.br-chart');
  if(!chart)return;
  const zoom=panel.querySelector('.br-zoom'),pan=panel.querySelector('.br-pan'),slider=pan.querySelector('input');
  const sizes=[1,3,7,14].filter(n=>n<current.days).concat(current.days);
  let level=sizes.findIndex(n=>n>=Math.min(current.days,chart.clientWidth<456?3:7));
  let start=current.days-sizes[level],rows;
  // Long reports group the overview. Only materialize individual dates in the visible window.
  const daily=new Map();
  for(const item of details.stock){
    const day=daily.get(item.day)||{start:item.day,end:item.day,inbound:0,total_out:0};
    day[item.kind==='inbound'?'inbound':'total_out']+=item.quantity;
    daily.set(item.day,day);
  }
  const types=panel.querySelectorAll('[data-chart]');
  for(const button of types){
    button.onclick=()=>{
      if(button.getAttribute('aria-pressed')==='true')return;
      panel.dataset.trendType=button.dataset.chart;
      draw();
    };
    button.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();
      const target=types[e.key==='ArrowLeft'?0:1];
      target.focus();
      target.click();
    };
  }
  let width=chart.clientWidth;
  function draw(){
    const size=sizes[level],all=size===current.days;
    start=Math.max(0,Math.min(start,current.days-size));
    rows=all?details.trend:Array.from({length:size},(_,i)=>{
      const date=new Date(Date.parse(current.start)+(start+i)*86400000).toISOString().slice(0,10);
      return daily.get(date)||{start:date,end:date,inbound:0,total_out:0};
    });
    const max=Math.max(1,...rows.flatMap(r=>[r.inbound,r.total_out]));
    const first=rows[0].start,last=rows[rows.length-1].end;
    const range=span({start:first,end:last});
    panel.querySelector('#br-window').textContent=range+(all&&current.days>31?' · 每 '+Math.ceil(current.days/31)+' 天一组':'');
    zoom.hidden=current.days===1;
    zoom.firstElementChild.disabled=all;
    zoom.lastElementChild.disabled=level===0;
    zoom.querySelector('[data-zoom=all]').setAttribute('aria-pressed',String(all));
    pan.hidden=all;
    slider.max=current.days-size;
    slider.value=start;
    slider.setAttribute('aria-valuetext',range);
    pan.firstElementChild.disabled=start===0;
    pan.lastElementChild.disabled=start===current.days-size;
    const line=panel.dataset.trendType==='line';
    types.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.chart===(line?'line':'bar'))));
    const stride=Math.max(1,Math.ceil(rows.length*60/Math.max(1,width-36)));
    const empty=rows.every(r=>!r.inbound&&!r.total_out)?'<small class="br-empty">暂无进出库记录</small>':'';
    chart.innerHTML=`${empty}<div class="br-axis"><small>${max}</small><small>0</small></div>`+rows.map((r,i)=>{
      const title=`${span(r)} 入库 ${r.inbound} 出库 ${r.total_out}${current.coverage==='partial'?'（仅已覆盖数据）':''}`;
      const bar=n=>`<i style="height:${100*n/max}%"></i>`;
      const segment=key=>{
        const y=100-100*r[key]/max;
        const next=rows[i+1];
        return `<svg class="br-line ${key}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          ${next?`<line x1="50" y1="${y}" x2="150" y2="${100-100*next[key]/max}" vector-effect="non-scaling-stroke"/>`:''}</svg>
          <span class="br-dot ${key}" style="top:${y}%"></span>`;
      };
      return `<button data-day="${i}" aria-label="${title}">
        ${stride===1?`<span class="br-values">${r.inbound}<em>/</em><b>${r.total_out}</b></span>`:''}
        <span class="br-bars">${line?segment('inbound')+segment('total_out'):bar(r.inbound)+bar(r.total_out)}</span>
        <span>${i%stride===Math.floor(stride/2)?r.start.slice(5).replace('-','/') :''}</span></button>`;
    }).join('');
  }
  zoom.onclick=e=>{
    const step=e.target.dataset.zoom;
    if(!step)return;
    const end=start+sizes[level];
    level=step==='all'?sizes.length-1:level+Number(step);
    start=end-sizes[level];
    draw();
  };
  slider.oninput=()=>{start=Number(slider.value);draw();};
  pan.firstElementChild.onclick=()=>{start--;draw();};
  pan.lastElementChild.onclick=()=>{start++;draw();};
  draw();
  new ResizeObserver((_,observer)=>{
    if(!chart.isConnected){
      observer.disconnect();
      return;
    }
    if(chart.clientWidth===width)return;
    width=chart.clientWidth;
    draw();
  }).observe(chart);
  chart.onclick=event=>{
    const button=event.target.closest('[data-day]');
    if(!button)return;
    const r=rows[button.dataset.day];
    showReportLines(span(r)+' · 入库 '+r.inbound+' / 出库 '+r.total_out,
      details.stock.filter(x=>x.day>=r.start&&x.day<=r.end).map(stockLine));
  };
}

async function businessReportPage(params){
  if(!state.user.roles?.includes('owner')){
    shell('经营报表','仅老板可查看','<section class="panel">当前账号无权查看经营报表。</section>');
    return;
  }
  if(params.get('view')==='stock')return statisticsPage(true);
  const periods={today:'今天',yesterday:'昨天',last7:'近 7 天',month:'本月',last_month:'上月',custom:'自定义'};
  const period=Object.hasOwn(periods,params.get('period'))?params.get('period'):'today';
  shell('经营报表','全店业务变化与工费结算',`${stockReportTabs(false)}<div class="business">
    <section class="panel br-filter">
      <div class="br-tabs">${Object.entries(periods).map(([key,label])=>`<button data-period="${key}" aria-pressed="${key===period}">${label}</button>`).join('')}</div>
      <form id="br-range" ${period==='custom'?'':'hidden'}>
        <label>开始日期<input required type="date" name="start" value="${esc(params.get('start'))}"></label>
        <label>结束日期<input required type="date" name="end" value="${esc(params.get('end'))}"></label>
        <button class="primary">查询</button>
      </form>
      <div id="br-dates" role="status">正在读取本地报表…</div>
    </section>
    <div id="br-data"></div>
    ${reportDialog()}
  </div>`,'',true);
  const range=$('#br-range'), dates=$('#br-dates'), panel=$('#br-data');
  const go=query=>{
    const hash='#business-report?'+query;
    if(location.hash===hash)render();else location.hash=hash;
  };
  for(const button of document.querySelectorAll('.br-tabs button')){
    button.onclick=()=>go('period='+button.dataset.period);
  }
  range.onsubmit=e=>{
    e.preventDefault();
    go('period=custom&'+new URLSearchParams(new FormData(range)));
  };
  const query=new URLSearchParams({period,details:'true'});
  if(period==='custom'){
    const {start,end}=range.elements;
    if(!start.value||!end.value||start.value>end.value){
      dates.textContent='请选择有效的起止日期。';
      return;
    }
    query.set('start',start.value);
    query.set('end',end.value);
  }
  let data;
  try{data=await api('/reports/business?'+query);}
  catch(error){
    dates.textContent=error.status===422?'请检查起止日期，结束日期不能晚于今天。':'暂时无法读取报表，请重新选择时间段重试。';
    return;
  }
  if(!panel.isConnected)return;
  const {current,previous,changes,snapshot,details:d}=data;
  const span=reportSpan;
  const stamp=data.queried_at.slice(0,16).replace('T',' ');
  dates.innerHTML=`<span><b>${span(current)}</b> · 对比 ${span(previous)}</span><span>截至 ${stamp}（北京时间）${current.unfinished?' · 今日尚未结束':''}</span>`;
  const labels={inbound:'入库',total_out:'总出库',outbound:'普通出库',pickup:'预留提货',net:'进出净增',
    archived:'新增档案',serviced:'实际服务',imprecise_dates:'日期待核实',installation:'安装工单',repair:'维修工单',
    charged_cents:'新增应收',received_cents:'收款含代收',refunded_cents:'已退款',due_cents:'客户还欠',advance_cents:'余额含留货预付',
    review_count:'待核对申报',confirmed_cents:'已确认工费',payable_cents:'本期工作仍待付',paid_cents:'门店已付',deducted_cents:'代收款已扣'};
  const money=v=>'¥'+(v/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const fmt=(key,v)=>v==null?'—':key.endsWith('_cents')?money(v):v.toLocaleString('zh-CN');
  const change=key=>{
    const c=changes[key];
    if(!c)return '覆盖不足';
    if(!c.delta)return '持平';
    if(previous.metrics[key]===0&&c.delta>0)return '从 0 增至 '+fmt(key,c.delta);
    return (c.delta>0?'＋':'−')+fmt(key,Math.abs(c.delta))+(c.percent==null?'':' · '+(c.delta>0?'↑':'↓')+Math.abs(c.percent)+'%');
  };
  const metric=key=>`<button class="br-stat" data-key="${key}" ${current.metrics[key]==null?'disabled':''}>
    <span>${labels[key]}</span><strong>${fmt(key,current.metrics[key])}</strong>
    <small>上期 ${fmt(key,previous.metrics[key])}</small><small class="br-change">${change(key)}</small></button>`;
  const group=(title,keys,tip)=>`<section class="panel"><h2>${title}</h2><div class="br-group">${keys.map(metric).join('')}</div><small>${tip}</small></section>`;
  const coverage={partial:'仅统计已登记库存的部分时段或库房型号',uninitialized:'尚未登记初始库存',before_t0:'早于开始记录时间'};
  const stock=snapshot.inventory;
  const ranks=(items,kind)=>items.map((r,i)=>`<button class="br-rank" data-${kind}="${i}">
    <span>${esc(r.name)}</span><b>${kind==='model'?r.quantity+' 件':r.jobs+' 单 · '+money(r.confirmed_cents)}</b>
    <i style="width:${100*(r.quantity||r.jobs)/(items[0].quantity||items[0].jobs)}%"></i></button>`).join('')||'<p>本期暂无记录</p>';
  panel.innerHTML=`
    <div class="br-grid br-intro">
    <div class="br-now panel"><b>当前库存与待付</b><button data-key="balances" ${stock?'':'disabled'}>${stock?`<span>在库 <strong>${stock.on_hand}</strong></span><span>预留 <strong>${stock.reserved}</strong></span><span>可售 <strong>${stock.available}</strong></span>`:'尚未登记初始库存'}</button>
    <button data-key="outstanding">${icon('wallet')}全部待付 <strong>${money(snapshot.payable_cents)}</strong>${icon('chevron')}</button></div>
    <section class="panel br-analysis">
      <div class="br-heading"><h2>经营分析</h2><button type="button" id="br-summary">AI 解读本期</button></div>
      <form id="br-ask"><input aria-label="询问业务变化" maxlength="200" required autocomplete="off" placeholder="例如：本月哪个型号出库最多？"><button class="primary">提问</button></form>
      <small>点击解读或提问时才调用 DeepSeek。仅发送标准意图或脱敏汇总，不发送原始问题和姓名。断网时使用本机统计。</small>
      <div id="br-answer" aria-live="polite"></div>
      <div id="br-follow" hidden><span></span><button type="button">清空追问</button></div>
    </section>
    </div>
    <div class="br-grid">
    ${data.sales?`<section class="panel sale-stats"><h2>已记应收货款</h2><div><span>库存商品<b>${money(data.sales.inventory)}</b></span><span>临时配件<b>${money(data.sales.parts)}</b></span><span>销售合计<b>${money(data.sales.total)}</b></span></div><small>按交付日统计已确认货款，含本单优惠，未扣后续减免，未计入留货报价。</small></section>`:''}
    <section class="panel sale-stats br-jobs"><h2>工单进度</h2>
      <div><span>接单 <b>${d.tickets.received} 单</b></span><span>派工 <b>${d.tickets.dispatches} 次</b></span><span>完工 <b>${d.tickets.completed} 单</b></span></div>
      <small>完工按实际完工日统计，未填写的沿用确认日。接单和派工按操作日统计，多人同行算一次派工。工作量按申报工作日统计，剔除作废档案。</small>
    </section>
    </div>
    <div class="br-heading"><h2>本期概览</h2><small>点击指标查看本期明细</small></div>
    ${group('库存 · 件',['inbound','total_out','outbound','pickup','net'],(coverage[current.coverage]||'总出库含预留提货')+'。净增不含盘点调整。')}
    <div class="br-grid">
      <section class="panel br-trend">${stockTrendMarkup(current,coverage[current.coverage])}</section>
      <section class="panel"><h2>型号出库排名</h2>${current.metrics.total_out==null?`<p>${coverage[current.coverage]}</p>`:ranks(d.models,'model')}</section>
    </div>
    ${group('售后与工作量',['archived','serviced','imprecise_dates','installation','repair'],'档案按归档日统计，实际服务按已核实的服务日统计。多人同单只计一次。')}
    ${group('客户账款',['charged_cents','received_cents','refunded_cents','due_cents','advance_cents'],'仅统计已登记账款。新增应收已扣除退货和减免金额，不含历史欠款。收款含师傅代收，退款单列。')}
    ${group('工费与结算',['confirmed_cents','payable_cents','review_count','paid_cents','deducted_cents'],'已确认工费、待付和待核对按工作日统计，已付和已扣按结算日统计。')}
    <section class="panel"><h2>师傅工作量与已确认工费</h2>${ranks(d.workers,'worker')}</section>`;
  bindStockTrend(panel,current,d);
  bindBusinessAnalysis(query,money,coverage);
  const show=showReportLines;
  const feeLine=r=>`<p>${esc(r.username)} · ${labels[r.kind]} · 工作日 ${r.worked_on}<br>
    ${feeStatuses[r.state]} ${r.confirmed_cents==null?'':money(r.state==='payable'?r.remaining_cents:r.confirmed_cents)}
    ${r.payments.map(p=>`<br>${p.day} · ${feeStatuses[p.action]} ${money(p.amount)}`).join('')}　<a href="${feeDetailLink(r.id)}">查看工费</a></p>`;
  panel.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const {key,model,worker}=button.dataset;
    if(!key&&model==null&&worker==null)return;
    if(model!=null){
      const m=d.models[model];
      return show(m.name+' · 出库',d.stock.filter(r=>r.kind!=='inbound'&&r.model_id===m.id).map(stockLine));
    }
    if(worker!=null){
      const w=d.workers[worker];
      return show(w.name+' · 参与工单',d.fees.filter(r=>r.worked&&r.worker_id===w.id).map(feeLine));
    }
    if(key==='balances')return show('当前库存',d.balances.map(r=>`<p>${esc(r.warehouse)} · ${esc(r.model)}<br>在库 ${r.on_hand}　预留 ${r.reserved}　可售 ${r.available}</p>`));
    if(key==='outstanding')return show('全部待付',d.outstanding.map(feeLine));
    if(['inbound','outbound','pickup','net','total_out'].includes(key)){
      return show(labels[key],d.stock.filter(r=>key==='net'||r.kind===key||(key==='total_out'&&r.kind!=='inbound')).map(stockLine));
    }
    if(['archived','serviced','imprecise_dates'].includes(key)){
      return show(labels[key],d.records.filter(r=>r[key]).map(r=>`<p>${esc(r.model||'型号未登记')} · 归档 ${r.day}<br>
        服务日 ${r.imprecise_dates?'待核实':esc(r.repair_date)}　<a href="${serviceHistoryLink(r.contact_id)}">查看档案</a></p>`));
    }
    if(['due_cents','advance_cents'].includes(key))return show(labels[key],d.customer_balances.filter(r=>r[key]).map(r=>
      `<p><a href="${customerLink(r.id)}">${esc(r.name)}</a> · ${money(r[key])}</p>`));
    const types={charged_cents:['goods','service','credit'],received_cents:['receipt','collection'],refunded_cents:['refund']};
    if(types[key])return show(labels[key],d.bills.filter(r=>types[key].includes(r.kind)).map(r=>
      `<p>${r.day} · ${r.reverse?'撤销 · ':''}${billKinds[r.kind]} ${money(r.kind==='credit'?-r.amount:r.amount)}　<a href="${customerLink(r.customer_id)}">查看客户账单</a></p>`));
    if(['paid_cents','deducted_cents'].includes(key))return show(labels[key],d.fees.flatMap(r=>
      r.payments.filter(p=>p.action+'_cents'===key).map(p=>`<p>${esc(r.username)} · ${p.day} · ${money(p.amount)}　<a href="${feeDetailLink(r.id)}">查看工费</a></p>`)));
    const matches={
      confirmed_cents:r=>r.worked&&r.confirmed_cents!=null,payable_cents:r=>r.worked&&r.state==='payable',
      review_count:r=>r.worked&&r.state==='review'};
    if(matches[key])return show(labels[key],d.fees.filter(matches[key]).map(feeLine));
    const jobs=new Map();
    for(const fee of d.fees.filter(r=>r.worked&&r.kind===key)){
      if(!jobs.has(fee.work_id))jobs.set(fee.work_id,[]);
      jobs.get(fee.work_id).push(feeLine(fee));
    }
    show(labels[key],Array.from(jobs.values(),(lines,i)=>'<b>工单 '+(i+1)+'</b>'+lines.join('')));
  };
}

function bindBusinessAnalysis(query,money,coverage){
  const summary=$('#br-summary'), form=$('#br-ask'), input=form.querySelector('input');
  const answer=$('#br-answer'), follow=$('#br-follow');
  const windowParams=Object.fromEntries(query);
  delete windowParams.details;
  const toolNames={get_customer_bill_report:'客户账款',get_inventory_report:'库存',get_worker_fee_report:'工费与工单',get_service_report:'售后'};
  let previous=null;
  const format=(id,n)=>id.endsWith('_cents')?money(n):n.toLocaleString('zh-CN');
  const dates=([a,b])=>a===b?a:a+' 至 '+b;
  const describe=row=>{
    const label=esc(row.name?row.label_text+' · '+row.name:row.label);
    if(row.value==null)return label+' · '+(coverage[row.coverage]||'数据不足');
    let text=label+' <b>'+format(row.id,row.value)+'</b>';
    if(row.previous!=null){
      const diff=row.value-row.previous;
      text+=' <small>上期 '+format(row.id,row.previous)+' · '+(diff===0?'持平':(diff>0?'增加 ':'减少 ')+format(row.id,Math.abs(diff)))+'</small>';
    }else if(row.coverage)text+=' <small>'+(coverage[row.coverage]||'上期覆盖不足')+'</small>';
    return text;
  };
  async function run(question){
    if(summary.disabled)return;
    const buttons=[summary,form.querySelector('button'),follow.querySelector('button')];
    buttons.forEach(button=>button.disabled=true);
    input.disabled=true;
    answer.textContent='正在核对本地数据和模型结果…';
    try{
      const result=await api('/reports/analysis','POST',{...windowParams,question,previous:question?previous:null});
      if(!answer.isConnected)return;
      if(result.source==='clarify'){
        answer.textContent=result.message;
        return;
      }
      previous=result.context;
      follow.hidden=false;
      input.value='';
      input.placeholder='继续追问，例如：上个月呢？';
      const scope=[dates(result.current),...Object.values(result.names),result.tools.map(t=>toolNames[t]).join('、')].join(' · ');
      follow.querySelector('span').textContent='追问沿用 '+scope;
      const facts=result.facts;
      const priority=facts.filter(r=>r.id==='top_model'||(r.id==='contributor'&&!result.context.ranking));
      for(const id of result.highlights)priority.push(facts.find(r=>r.id===id));
      if(!priority.length)priority.push(...facts.filter(r=>r.value).slice(0,4));
      if(!priority.length)priority.push(...facts.slice(0,3));
      const source=result.source==='local'?'本地统计 · 模型不可用或结果未通过校验':question?'DeepSeek 选择查询工具 · 本地核算':'DeepSeek 选取重点 · 本地核算';
      const reportLink='#business-report?'+new URLSearchParams(Object.entries(previous).filter(([k,v])=>['period','start','end'].includes(k)&&v));
      answer.innerHTML=`<h3>${esc(scope)}</h3><small>${source} · ${esc(result.queried_at.slice(11,16))}</small>
        <p>对比 ${dates(result.previous)}${result.unfinished?' · 今日尚未结束':''}</p>
        ${result.context.ranking&&!facts.some(r=>r.id==='top_model')?'<p>没有可排名的有效出库记录。</p>':''}
        <ul>${priority.map(r=>`<li>${describe(r)}</li>`).join('')}</ul>
        ${result.advice.length?`<b>建议核对</b><ul>${result.advice.map(s=>`<li>${esc(s)}</li>`).join('')}</ul>`:''}
        <details><summary>查看全部统计依据</summary><ul>${facts.map(r=>`<li>${describe(r)}</li>`).join('')}</ul>
        <small>工单按工作日去重，付款和抵扣按结算日统计。当前库存和全部待付不受日期限制。</small>
        <p><a href="${esc(reportLink)}">查看该时段的全店报表</a></p></details>`;
    }catch(error){
      answer.textContent=error.status===403?'当前登录无权查看，请重新登录。':'无法读取分析结果，请重试。下方报表仍可查看。';
    }finally{
      buttons.forEach(button=>button.disabled=false);
      input.disabled=false;
    }
  }
  summary.onclick=()=>run('');
  form.onsubmit=e=>{e.preventDefault();if(input.value.trim())run(input.value.trim());};
  follow.querySelector('button').onclick=()=>{
    previous=null;
    answer.textContent='';
    input.value='';
    input.placeholder='例如：本月哪个型号出库最多？';
    follow.hidden=true;
    input.focus();
  };
}
