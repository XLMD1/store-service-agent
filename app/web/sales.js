'use strict';

async function saleOrders(customer){
  if(isMockMode()||!hasPermission('work_fee.manage'))return [];
  return api('/sales'+(customer?'?customer_id='+encodeURIComponent(customer):''));
}

function saleCharge(order,event){
  const amount=event.amount;
  billDialog('确认应收货款 · '+order.customer,`<div>${saleEventLines(order,event)}</div>
    <h3>本次应收 ${feeMoney(amount)}</h3><small>已扣本次优惠。登记应收后，实际收款请在客户账单中登记。</small>`,
    '/billing/customers/'+order.customer_id,()=>({kind:'goods',source:event.id,source_version:1,
      unit:amount,amount,day:event.day,note:'要货单交付 · '+order.id.slice(0,8)}),()=>render());
}

function saleEventLines(order,event){
  return event.items.map(item=>{
    const line=order.lines[item.index];
    const ledger=line.model_id?`<a href="#ledger?warehouse=${line.warehouse_id}&model=${line.model_id}${line.reservation?'&reservation='+line.reservation:''}">流水</a>`:'';
    return `<p>${esc(line.name)} × ${item.qty/1000} ${esc(line.unit)}　${event.mode==='cancel'?'':feeMoney(item.amount)} ${ledger}</p>`;
  }).join('');
}

function checkoutFields(reserve=false){
  return `<section class="sale-checkout">
    <div class="checkout-summary"><span>本次货款</span><strong data-charge-total></strong>
      <small data-credit></small></div>
    <div class="checkout-cash">${feeMoneyField(reserve?'本次预收款（元）':'本次实收（元）','received','0',true)}
      <button type="button" data-full>${reserve?'全额预收':'全部收清'}</button></div>
    <div data-method hidden>${billSelect('收款方式','method',[['','请选择'],...Object.entries(billMethods)])}</div>
    <div data-gift hidden>${check('确认零元商品为赠送','gift')}</div>
    <div class="checkout-balance" aria-live="polite">正在核对客户余额…</div>
  </section>`;
}

function bindCheckout(form,cid,total,hasGift=false,reserve=false,locked=0){
  const el=key=>form.querySelector(key);
  const {received,method,gift}=form.elements;
  const status=el('.checkout-balance');
  let account=reserve?{}:null;
  function calculate(){
    const amount=total(),paid=feeCents(received.value)??0;
    if(!Number.isSafeInteger(amount)||amount<0||amount>100000000)throw new Error('请核对单价和数量。');
    const prepaid=Math.min(amount,locked);
    const credit=reserve?0:Math.min(amount-prepaid,account.available);
    return {amount,paid,credit,prepaid,remaining:amount-prepaid-credit};
  }
  function update(){
    if(!account)return;
    try{
      const {amount,paid,credit,prepaid,remaining}=calculate();
      el('[data-charge-total]').textContent=feeMoney(amount);
      el('[data-credit]').textContent=reserve?(account.available==null?'留货时不抵扣客户余额。':'已有可用余额 '+feeMoney(account.available)+'，提货时再抵扣。'):
        [locked?'本单预付抵扣 '+feeMoney(prepaid):'',account.available?'余额抵扣 '+feeMoney(credit):''].filter(Boolean).join(' · ');
      el('[data-method]').hidden=method.disabled=!paid;
      el('[data-gift]').hidden=gift.disabled=!(hasGift||amount===0);
      el('[data-full]').disabled=!remaining;
      if(reserve){
        status.textContent=paid>amount?'预收款不能超过本单货款。':'本单尚未支付 '+feeMoney(amount-paid)+' · 预收款仅抵本单，留货不产生欠款。';
        el('[type=submit]').textContent=paid?'确认留货并收款':'确认留货';
        return;
      }
      status.textContent=paid>remaining?'实收超过本次应收，其他收款请在客户账单登记。':
        '本次新增欠款 '+feeMoney(remaining-paid)+' · 累计欠款 '+feeMoney(account.due+remaining-paid);
    }catch(error){el('[data-charge-total]').textContent='—';status.textContent=error.message;}
  }
  method.disabled=gift.disabled=el('[data-full]').disabled=true;
  form.addEventListener('input',update);
  el('[data-full]').onclick=()=>{
    try{received.value=(calculate().remaining/100).toFixed(2);update();method.focus();}
    catch(error){status.textContent=error.message;}
  };
  update();
  api('/billing/customers/'+cid).then(data=>{
    account=data;
    if(!el('[type=submit]').disabled)update();
  }).catch(()=>{if(!reserve)status.textContent='余额读取失败，请重新打开核对。';});
  return ()=>{
    if(!account)throw new Error('请等待余额核对完成。');
    const {paid,remaining}=calculate();
    if(paid>remaining)throw new Error('实收超过抵扣后的货款。');
    return {received:paid,method:paid?method.value:null,expected_balance:reserve?null:account.due-account.available,gift:!gift.disabled&&gift.checked};
  };
}

function saleDeliveryAmount(lines,quantities,pickup){
  return lines.reduce((sum,l,i)=>{
    const qty=quantities[i];
    if(!Number.isSafeInteger(qty)||qty<0||qty>l.left)throw new Error('请核对提货数量。');
    return sum+saleShare(l.total,l.picked+(pickup?qty:l.left-qty),l.qty)-saleShare(l.total,l.picked,l.qty);
  },0);
}

function saleDelivery(order,mode){
  if(mode==='pickup')return pickupDialog(order);
  const lines=order.lines;
  const form=billDialog('取消留货 · '+order.customer,
    `<small>默认全部办理，不办理的商品填 0。已交付部分不受影响。</small>
    ${lines.map((l,i)=>l.left?field(l.name+' · 剩余 '+l.left/1000+l.unit,'q'+i,l.left/1000,
      `required min="0" max="${l.left/1000}" step="${l.model_id?1:0.001}"`,'number'):'').join('')}
    ${order.prepaid_left?`<section class="sale-checkout">
      <div class="checkout-summary">本单剩余预付款<strong>${feeMoney(order.prepaid_left)}</strong><small data-return></small></div>
      <div data-options>${billSelect('多出的预付款怎么处理','disposition',[['','请选择'],['refund','退还客户'],['balance','转为客户余额']])}</div>
      <div data-refund>${billSelect('实际退款方式','method',[['','请选择'],...Object.entries(billMethods)])}
        ${check('我已实际退款，系统只登记退款记录','refunded')}</div>
      <small data-transfer>转入后会先抵扣该客户已有欠款。</small></section>`:'取消后释放对应库存商品的预留。'}`,'/sales/'+order.id,values=>({
      ...payment(),version:order.version,mode,quantities:lines.map((l,i)=>Math.round(Number(values['q'+i]||0)*1000))
    }),()=>render());
  const amount=()=>saleDeliveryAmount(lines,lines.map((l,i)=>Math.round(Number(form.elements['q'+i]?.value||0)*1000)),false);
  const payment=order.prepaid_left?bindCancellation(form,order.prepaid_left,amount):()=>({});
  if(!order.prepaid_left)form.querySelector('[type=submit]').textContent='确认取消所选数量';
}

function bindCancellation(form,locked,remaining){
  const {disposition,method,refunded}=form.elements;
  function update(){
    const excess=Math.max(0,locked-remaining());
    const refund=excess&&disposition.value==='refund';
    form.querySelector('[data-return]').textContent='保留给剩余商品 '+feeMoney(locked-excess)+' · 需处理 '+feeMoney(excess);
    form.querySelector('[data-options]').hidden=disposition.disabled=!excess;
    form.querySelector('[data-refund]').hidden=method.disabled=refunded.disabled=!refund;
    form.querySelector('[data-transfer]').hidden=!excess||disposition.value!=='balance';
    form.querySelector('[type=submit]').textContent=refund?'确认取消并登记退款':excess&&disposition.value==='balance'?'确认取消并转余额':'确认取消所选数量';
  }
  form.oninput=e=>{
    if(e.target!==refunded)refunded.checked=false;
    try{update();}catch(error){form.querySelector('[data-return]').textContent=error.message;}
  };
  update();
  return ()=>{
    update();
    if(!refunded.disabled&&!refunded.checked)throw new Error('请确认已经实际退款。');
    return {disposition:disposition.disabled?null:disposition.value,method:method.disabled?null:method.value};
  };
}

function saleShare(total,qty,base){
  return Number(BigInt(total)*BigInt(qty)/BigInt(base));
}

function saleCards(panel,orders,showLedger=false){
  panel.innerHTML=orders.map((o,i)=>{
    const pending=o.lines.some(l=>l.left);
    const total=o.lines.reduce((sum,l)=>sum+l.total,0);
    const discount=o.lines.reduce((sum,l)=>sum+l.gross-l.total,0);
    const status=pending?(o.lines.some(l=>l.picked)?'部分已提':'待提货'):o.mode==='direct'?'直接出库':'已结束';
    const stock=showLedger?o.lines.filter(l=>l.reservation):[];
    const ledger=stock.map(l=>reservationLedger(l.warehouse_id,l.model_id,l.reservation,
      stock.length===1?'查看流水':l.name+' · '+l.warehouse+' 流水')).join('');
    return `<article class="sale-card" data-order="${i}">
      ${reservationHeader(o.customer,[o.phone,o.address].filter(Boolean).join(' · '),status,pending,o.day,o.id,o.lines.length)}
      ${reservationProducts(o.lines,true)}
      ${o.note?`<p class="sale-note">备注 · ${esc(o.note)}</p>`:''}
      <div class="sale-bottom">
        <div class="sale-amounts">
          ${discount?`<div><small>商品总价</small><b>${feeMoney(total+discount)}</b></div>
          <div><small>整单优惠</small><b>−${feeMoney(discount)}</b></div>`:''}
          <div class="sale-quote"><small>${discount?'优惠后总价':'商品总价'}</small><b>${feeMoney(total)}</b></div>
          ${o.prepaid?`<div><small>已预收</small><b>${feeMoney(o.prepaid)}</b></div>
          <div class="sale-credit"><small>本单可抵</small><b>${feeMoney(o.prepaid_left)}</b></div>`:''}
        </div>
        ${pending||ledger?`<div class="sale-actions">${ledger}${pending?'<button data-action="cancel">取消留货</button><button class="primary" data-action="pickup">办理提货</button>':''}</div>`:''}
      </div>
      ${o.events.map((e,j)=>`<div class="sale-item"><details><summary>${e.day} · ${e.mode==='cancel'?'取消留货':'交付 '+feeMoney(e.amount)}</summary>${saleEventLines(o,e)}</details>
      ${e.prepaid_used?`<small>预付款抵扣 ${feeMoney(e.prepaid_used)}</small>`:''}
      ${e.returned?`<small>${e.disposition==='refund'?'已退款':'已转余额'} ${feeMoney(e.returned)}</small>`:''}
      ${e.amount?e.billed?'<span class="badge">已记货款</span>':`<button data-charge="${j}">补记应收货款</button>`:''}</div>`).join('')}
      </article>`;
  }).join('');
  panel.querySelectorAll('[data-order]').forEach(card=>{
    const order=orders[card.dataset.order];
    card.querySelectorAll('[data-action]').forEach(btn=>btn.onclick=()=>saleDelivery(order,btn.dataset.action));
    card.querySelectorAll('[data-charge]').forEach(btn=>btn.onclick=()=>saleCharge(order,order.events[btn.dataset.charge]));
  });
}

async function salesPage(params){
  if(!hasPermission('work_fee.manage'))throw new Error('仅老板可办理要货单。');
  const cid=params.get('customer');
  if(params.has('order')){
    const orders=await saleOrders(cid);
    const order=orders.find(o=>o.id===params.get('order'));
    if(!order)throw new Error('未找到要货单。');
    shell('要货单详情','提货自动记账，后续收款可在客户账单登记。',`<section class="panel"><div id="sale-detail"></div>
      <div class="sale-actions"><a class="button" href="${customerLink(order.customer_id)}">客户账单</a><a class="button" href="#sales?customer=${order.customer_id}">再开一单</a></div></section>`,'',true);
    saleCards($('#sale-detail'),[order]);
    return;
  }
  const [customers,parts]=await Promise.all([api('/catalog/customers'),api('/sales/parts'),loadCatalog()]);
  for(const c of customers){
    c.name=[c.display_name,c.note].filter(Boolean).join(' · ');
  }
  const direct=params.get('kind')==='inventory_outbound';
  const legacy=`#movement?kind=${direct?'inventory_outbound':'reservation_create'}&single=1${cid?'&customer='+encodeURIComponent(cid):''}`;
  shell('客户要货','可同时添加库存商品与临时配件',`<form id="sale-form" class="sale-layout">
    <section class="panel fields">
      <div class="section-head"><h2>商品清单</h2><a href="${legacy}">单品补录</a></div>
      ${select('要货客户','customer',customers,cid)}
      <div class="sale-actions"><button type="button" data-add="stock">${icon('box')}＋ 库存商品</button><button type="button" data-add="part">${icon('wrench')}＋ 手动添加配件</button></div>
      <datalist id="part-names">${parts.map(p=>`<option value="${esc(p.name)}">${feeMoney(p.price)} / ${esc(p.unit)}</option>`).join('')}</datalist>
      <div class="sale-lines-empty">${icon('spot-box')}先添加商品，也可以只开配件。</div>
      <div id="sale-lines"></div>
      <p class="muted">临时配件不扣库存。选择历史配件可带入上次单价，修改只对本单生效。</p>
    </section>
    <aside class="panel fields"><h2>本单合计</h2><div class="sale-item"><span data-items></span><b data-gross></b></div>
      ${feeMoneyField('整单优惠（元）','discount','0',true)}
      ${field('备注（选填）','note','','maxlength="500" placeholder="例如 周五下午提货"')}
      <div class="sale-net">优惠后金额<strong data-net></strong></div>
      <small>留货可预收款，提货时优先抵扣本单预付款。直接出库立即记应收。</small>
      <button class="${direct?'':'primary'}" value="reserve">确认留货</button>
      <button class="${direct?'primary':''}" value="direct">直接出库</button>
    </aside></form>`,'',true);
  const form=$('#sale-form'),list=$('#sale-lines');
  const updateSafely=()=>{try{update();}catch{form.querySelector('[data-net]').textContent='请核对金额';}};
  async function available(row){
    const warehouse=row.querySelector('[data-key=warehouse]').value,model=row.querySelector('[data-key=model]').value;
    const info=row.querySelector('footer span');
    const key=warehouse+model;
    info.dataset.key=key;
    info.textContent='选择库房和型号查看可售数量';
    if(!warehouse||!model)return;
    try{
      const data=await api('/inventory/overview?warehouse_id='+warehouse+'&model_id='+model);
      if(info.dataset.key===key)info.textContent=data.items[0].available==null?'尚未登记初始库存':'当前可售 '+data.items[0].available+' 台';
    }catch{if(info.dataset.key===key)info.textContent='可售数量暂不可用';}
  }
  function collect(){
    const rows=[...list.children];
    return rows.map(row=>{
      const get=key=>row.querySelector('[data-key="'+key+'"]').value;
      const qty=Math.round(Number(get('qty'))*1000),price=feeCents(get('price'));
      return {qty,price,...(row.dataset.part==='yes'?{name:get('name').trim(),unit:get('unit').trim()}:
        {model_id:get('model'),warehouse_id:get('warehouse')})};
    });
  }
  function update(){
    const lines=collect();
    form.querySelectorAll('aside button').forEach(b=>b.disabled=!lines.length);
    let gross=0;
    lines.forEach((line,i)=>{
      const amount=Math.round(line.qty*line.price/1000);
      list.children[i].querySelector('[data-index]').textContent=i+1;
      gross+=amount;
      list.children[i].querySelector('output').textContent=feeMoney(amount);
    });
    form.querySelector('[data-items]').textContent=lines.length+' 项商品';
    form.querySelector('[data-gross]').textContent=feeMoney(gross);
    const net=gross-feeCents(form.elements.discount.value);
    form.querySelector('[data-net]').textContent=feeMoney(net);
    return net;
  }
  function add(part){
    const row=document.createElement('article');
    row.className='sale-line';
    row.dataset.part=part?'yes':'no';
    const control=(label,key,attrs,value='')=>`<label>${label}<input required value="${value}" data-key="${key}" ${attrs}></label>`;
    row.innerHTML=`<header><b>${part?'临时配件':'库存商品'} · <span data-index></span></b><button type="button">移除</button></header>
      <div class="sale-fields" data-native-select>${part?control('配件名称','name','maxlength="100" list="part-names" placeholder="输入或选择配件"')+control('单位','unit','maxlength="10"','个'):
      `<label>库房<select required data-key="warehouse">${options(state.warehouses,'','选择库房',true)}</select></label>
      <label>型号<select required data-key="model">${options(state.models,'','选择型号',true)}</select></label>`}
      ${control(part?'数量':'数量（台）','qty',`type="number" min="${part?'0.001':'1'}" step="${part?'0.001':'1'}" max="100000"`,'1')}
      ${control('单价（元）','price','type="number" min="0" max="1000000" step="0.01" placeholder="0.00"')}
      </div><footer><span class="muted">${part?'不扣库存':'按库房扣减'}</span>小计 <output></output></footer>`;
    row.querySelector('button').onclick=()=>{row.remove();updateSafely();};
    if(part)row.querySelector('[data-key=name]').oninput=e=>{
      const last=parts.find(p=>p.name===e.target.value);
      if(last){row.querySelector('[data-key=unit]').value=last.unit;row.querySelector('[data-key=price]').value=(last.price/100).toFixed(2);}
    };
    if(!part){
      const warehouse=row.querySelector('[data-key=warehouse]');
      const previous=list.querySelector('[data-key=warehouse]');
      if(previous)warehouse.value=previous.value;
      else if(warehouse.options.length===2)warehouse.selectedIndex=1;
      row.onchange=()=>available(row);
    }
    list.append(row);
    updateSafely();
    row.querySelector('input,select').focus();
  }
  form.oninput=updateSafely;
  form.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>add(b.dataset.add==='part'));
  update();
  form.onsubmit=e=>{
    e.preventDefault();
    try{
      const customer=form.elements.customer.value,lines=collect(),net=update(),mode=e.submitter.value;
      if(!customer||!lines.length||net<0||net>100000000||lines.some(l=>l.price===null||l.qty<1))return notify('请选择客户、添加商品并核对优惠和金额。');
      const title=mode==='reserve'?'确认留货':'确认直接出库';
      const summary=lines.map(l=>`<p>${esc(l.name||state.models.find(x=>x.id===l.model_id).name)}
        ${l.warehouse_id?' · '+esc(state.warehouses.find(w=>w.id===l.warehouse_id).name):' · 临时配件'}<br>
        ${feeMoney(l.price)} × ${l.qty/1000} ${esc(l.unit||'台')}　${feeMoney(Math.round(l.qty*l.price/1000))}</p>`).join('');
      const hasGift=!net||lines.some(l=>Math.round(l.price*l.qty/1000)===0);
      const dialog=billDialog(title,`<b>${esc(form.elements.customer.selectedOptions[0].textContent)}</b>${summary}<small>本单优惠 ${feeMoney(feeCents(form.elements.discount.value))}</small>${checkoutFields(mode==='reserve')}`,
        '/sales',()=>({...payment(),customer_id:customer,mode,lines,discount:feeCents(form.elements.discount.value),note:form.elements.note.value}),
        result=>{if(typeof window!=='undefined')window.StoreLAN?.onSaved(form);location.replace(`#sales?customer=${customer}&order=${result.id}`);});
      const payment=bindCheckout(dialog,customer,()=>net,hasGift,mode==='reserve');
      dialog.querySelector('[type=submit]').textContent=mode==='direct'?'确认出库并记账':title;
    }catch(error){notify(error.message);}
  };
}
