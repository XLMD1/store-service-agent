const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

test('背景选择即时生效并跨页面和刷新保留，未识别的值恢复默认',()=>{
  const {JSDOM}=require('jsdom');
  const scripts=['movements','app'].map(name=>fs.readFileSync(require.resolve('../app/web/'+name+'.js'),'utf8')).join('\n');
  const render=(value,mock=false)=>{
    const w=new JSDOM('<div id="app"></div>',{url:'http://localhost/#inventory',runScripts:'outside-only'}).window;
    w.module={exports:{}};
    if(mock)w.FrontendMock={};
    w.scrollTo=()=>{};
    w.matchMedia=()=>({matches:false});
    if(value)w.localStorage.setItem('store-service-page-tone',value);
    w.eval(scripts+`\nstate.user={username:'样例',permissions:['inventory.read']};shell('库存','','<input id="draft">');window.renderAnotherPage=()=>shell('流水','','');`);
    return w;
  };
  const initial=render('unknown');
  try{
    const picker=initial.document.querySelector('#workspace-tone');
    const options=[...picker.querySelectorAll('input[type="radio"]')];
    assert.deepEqual(options.map(o=>o.value),['default','blue','green','sand','lilac']);
    assert.deepEqual(options.map(o=>o.labels[0].textContent),['青灰','雾蓝','薄荷','燕麦','藤紫']);
    assert.equal(picker.querySelector(':checked').value,'default');
    const draft=initial.document.querySelector('#draft');
    draft.value='尚未提交';
    options[1].labels[0].click();
    assert.equal(initial.document.documentElement.dataset.pageTone,'blue');
    assert.equal(initial.document.querySelector('#draft').value,'尚未提交');
    initial.renderAnotherPage();
    assert.equal(initial.document.querySelector('#workspace-tone :checked').value,'blue');
    const refreshed=render(initial.localStorage.getItem('store-service-page-tone'));
    try{
      assert.equal(refreshed.document.documentElement.dataset.pageTone,'blue');
      assert.equal(refreshed.document.querySelector('#workspace-tone :checked').value,'blue');
    }finally{refreshed.close();}
  }finally{initial.close();}
  const demo=render('green',true);
  try{
    const picker=demo.document.querySelector('select#workspace-tone');
    assert.equal(picker.value,'green');
    picker.value='sand';
    picker.dispatchEvent(new demo.Event('change'));
    assert.equal(demo.document.documentElement.dataset.pageTone,'sand');
  }finally{demo.close();}
});

test('电脑和手机切换只更新布局，不重建表单或发起请求，后续页面保留手动模式',()=>{
  let renders=0,markup='';
  const workspace={dataset:{}},desktop={setAttribute(){}},mobile={setAttribute(){}};
  const app={set innerHTML(value){markup=value;renders++;}};
  const context=vm.createContext({module:{exports:{}},history:{state:null},URLSearchParams,location:{hash:'#inventory'},window:{scrollTo(){},matchMedia:()=>({matches:true})},
    document:{querySelector:selector=>({'#app':app,'#workspace':workspace,'#view-desktop':desktop,'#view-mobile':mobile,'#logout':{}}[selector]),querySelectorAll:()=>[]},
    fetch(){throw new Error('页面模式切换不应发起请求');}});
  vm.runInContext(['movements','app'].map(name=>fs.readFileSync(require.resolve('../app/web/'+name+'.js'),'utf8')).join('\n'),context);
  vm.runInContext(`state.user={username:'样例',permissions:['inventory.read']};shell('库存','','<form>正在填写的表单</form>');`,context);
  assert.equal(typeof mobile.onclick,'function');assert.equal(workspace.dataset.view,'desktop');
  assert.doesNotMatch(markup,/href="#catalog"|href="#opening"|href="#inbound"|href="#customers"/);
  mobile.onclick();assert.equal(workspace.dataset.view,'mobile');assert.equal(renders,1);
  assert.match(markup,/正在填写的表单/);
  desktop.onclick();assert.equal(workspace.dataset.view,'desktop');assert.equal(renders,1);
  mobile.onclick();vm.runInContext(`shell('流水','','下一页');`,context);
  assert.equal(workspace.dataset.view,'mobile');assert.equal(renders,2);
});

test('演示电脑侧栏复用正式版分区，保留演示专属入口并展开当前分区',()=>{
  const {JSDOM}=require('jsdom');
  const dom=new JSDOM('<div id="app"></div>',{url:'http://localhost/mock.html#settings',runScripts:'outside-only'});
  try{
    const w=dom.window;
    w.FrontendMock={};
    w.module={exports:{}};
    w.scrollTo=()=>{};
    w.matchMedia=()=>({matches:true});
    const scripts=['movements','app'].map(name=>fs.readFileSync(require.resolve('../app/web/'+name+'.js'),'utf8')).join('\n');
    w.eval(scripts+`\nstate.user={username:'样例',permissions:['inventory.read','repair.query']};shell('资料与设置','','');`);
    const sidebar=w.document.querySelector('.desktop-sidebar.sidebar-organized');
    assert.ok(sidebar);
    assert.ok(sidebar.querySelector('[data-sidebar-group=service] a[href="#repair-assistant"]'));
    assert.ok(sidebar.querySelector('[data-sidebar-group=reports] a[href="#statistics"]'));
    assert.ok(sidebar.querySelector('[data-sidebar-group=setup][open] a[href="#settings"][aria-current=page]'));
    assert.equal(sidebar.querySelector('a[href="#work-fees"], a[href="#catalog"]'),null);
  }finally{dom.window.close();}
});
