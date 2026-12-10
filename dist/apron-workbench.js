const trucks={fuel:'管线加油车',belt:'行李传送带车',stairs:'旅客客梯车'};
const services={power:'400 Hz 地面电源',pca:'预调空调',water:'饮用水',fuelPit:'燃油地井'};
const sockets={power:['external-power','114AR'],pca:['conditioned-air','PCA'],water:['potable-water','饮用水'],fuel:['pressure-refuel','压力加油']};
const tanks=['MAIN 1','CENTER','MAIN 2'];
export function createApronWorkbench({state:s,action,focus,panels}){
  const el=document.getElementById('apron-workbench');
  const act=(id,name,value='')=>`<button type="button" data-apron-action="${id}" data-value="${value}">${name}</button>`;
  const view=(id,label)=>`<button type="button" data-apron-focus="${id}" aria-label="定位${label}">定位</button>`;
  function row(id,name,isCar){
    const on=isCar?'入场':id==='fuelPit'?'掀盖':'接通',off=isCar?'撤离':id==='fuelPit'?'合盖':'断开';
    return `<div class="apron-row"><span><strong>${name}</strong><small data-apron-status="${id}"></small></span><div>${act(id,on,true)}${act(id,off,false)}${view(id,name)}</div></div>`;
  }
  function handRow(id,title){
    const key=id==='fuelPit'?'fuel':id,[panel,label]=sockets[key];
    return `<div class="apron-row"><span><strong>${title}</strong><small data-hand-status="${key}"></small></span><div>
      <button type="button" data-apron-lid="${key}" aria-label="${title}井盖">掀井盖</button>
      <button type="button" data-apron-panel="${panel}" aria-label="${label}盖板">开机盖</button>${view(id,title)}</div></div>`;
  }
  el.innerHTML=`<h3>机场停机坪与过站保障</h3>
    <div class="apron-tools apron-mode" role="group" aria-label="实操模式">${act('mode','手动拉管','manual')}${act('mode','自动演示','auto')}</div>
    <div class="apron-tools">${act('dusk','白天',false)}${act('dusk','黄昏',true)}<button data-apron-focus="overview">208 机位全景</button></div>
    <div class="apron-tools">${act('demo','一键过站保障演练')}<span data-apron-auto>${act('pause','暂停')}</span><span data-apron-manual>${act('stow','一键收回')}</span>${act('reset','复位')}</div>
    <p class="apron-progress" data-apron-summary></p><p role="status" data-apron-message></p>
    <div data-apron-manual><p class="apron-instructions">轻点接头，再点绿环锁紧。也可直接拖到接口。漫游时按 E 操作，R 放回。</p>
      <div role="group" aria-label="实操进度" class="apron-tools">${['井盖','机盖','勤务接头','静电搭接','燃油回路','注油'].map((label,i)=>`<small data-hand-step="${i}">${label}</small>`).join('')}</div>
      <details open><summary>井盖与飞机接口</summary>${Object.entries(services).map(([id,n])=>handRow(id,n)).join('')}</details></div>
    <details open data-apron-auto><summary>地下勤务接口</summary>${Object.entries(services).map(([id,n])=>row(id,n,false)).join('')}</details>
    <details open><summary>特种车辆</summary>${Object.entries(trucks).map(([id,n])=>row(id,n,true)).join('')}
    <div class="apron-tools">${act('baggage','装货',1)}${act('baggage','卸货',-1)}${act('baggage','停止传送',0)}</div></details>
    <details open><summary>管线注油</summary>
    <div data-apron-auto><div class="apron-tools">${act('bond','连接静电搭接线',true)}${act('couple','对接油管',true)}${act('couple','收管',false)}${act('bond','撤搭接线',false)}</div></div>
    <div data-apron-manual><div class="apron-tools">${act('platform','升平台',true)}${act('platform','降平台',false)}</div>
      <div class="apron-tools"><button data-apron-focus="bond">静电搭接</button><button data-apron-focus="fuelRoute">地井供油管</button><button data-apron-focus="wing">翼下油枪</button></div></div>
    <p>目标与实际油量（kg）</p>
    <div class="apron-tanks">${tanks.map((n,i)=>`<div><label>${n}<input type="number" min="0" max="${s.fuel.capacities[i]}" step="1" data-apron-target="${i}" value="${s.fuel.targets[i]}"></label><output data-apron-level="${i}"></output><label><input type="checkbox" data-apron-valve="${i}">活门</label></div>`).join('')}</div>
    <p data-apron-flow></p><div class="apron-tools">${act('start','开始注油')}${act('stop','停止注油')}${act('xray','机翼油箱透视')}<button data-apron-focus="panel">翼下油表</button><button data-apron-focus="tanks">三油箱全景</button></div></details>`;
  const single=q=>el.querySelector(q),buttons=[...el.querySelectorAll('[data-apron-action]')];
  const confirmBar=document.createElement('section');
  confirmBar.id='apron-switch-confirm';confirmBar.hidden=true;
  confirmBar.setAttribute('role','alertdialog');confirmBar.setAttribute('aria-labelledby','apron-switch-warning');
  confirmBar.innerHTML='<p id="apron-switch-warning">当前停机坪作业未收拢，切换将重置机位。</p><div><button type="button" id="apron-switch-stay">继续留在此处</button><button type="button" id="apron-switch-accept">确认切换</button></div>';
  document.querySelector('.viewer').append(confirmBar);
  const stay=confirmBar.querySelector('#apron-switch-stay'),accept=confirmBar.querySelector('#apron-switch-accept');
  let pendingSwitch=null,switchOrigin=null;
  function dismissConfirmation(){
    if(!pendingSwitch)return false;
    pendingSwitch=null;confirmBar.hidden=true;
    if(switchOrigin?.isConnected)switchOrigin.focus({preventScroll:true});
    switchOrigin=null;return true;
  }
  function confirmModeChange(commit){
    if(!pendingSwitch)switchOrigin=document.activeElement;
    pendingSwitch=commit;confirmBar.hidden=false;stay.focus({preventScroll:true});
  }
  stay.onclick=dismissConfirmation;
  accept.onclick=()=>{
    const commit=pendingSwitch;
    if(dismissConfirmation())commit();
  };
  const info=single('[data-apron-message]'),summary=single('[data-apron-summary]'),flow=single('[data-apron-flow]');
  const labels=new Map([...el.querySelectorAll('[data-apron-status]')].map(n=>[n.dataset.apronStatus,n]));
  const handRows=Object.entries(sockets).map(([id,[panel]])=>({id,entry:panels.get(panel),
    lid:single('[data-apron-lid="'+id+'"]'),panelButton:single('[data-apron-panel="'+panel+'"]'),status:single('[data-hand-status="'+id+'"]')}));
  const steps=[...el.querySelectorAll('[data-hand-step]')],manualBlocks=[...el.querySelectorAll('[data-apron-manual]')],
    autoBlocks=[...el.querySelectorAll('[data-apron-auto]')];
  const fields=[...el.querySelectorAll('[data-apron-target]')],levels=[...el.querySelectorAll('[data-apron-level]')],valves=[...el.querySelectorAll('[data-apron-valve]')];
  const write=(e,t)=>{if(e.textContent!==t)e.textContent=t;};
  el.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.apronFocus){focus(b.dataset.apronFocus);return;}
    if(b.dataset.apronLid){action('lid',{id:b.dataset.apronLid});return;}
    if(b.dataset.apronPanel){action('panel',{id:b.dataset.apronPanel});return;}
    const id=b.dataset.apronAction,v=b.dataset.value;
    action(id,id==='mode'?v:id==='baggage'?Number(v):id==='xray'?!s.fuel.xray:v===''?undefined:v==='true');
  });
  el.addEventListener('change',e=>{
    if(e.target.hasAttribute('data-apron-target'))action('target',{index:Number(e.target.dataset.apronTarget),value:e.target.valueAsNumber});
    if(e.target.hasAttribute('data-apron-valve'))action('valve',{index:Number(e.target.dataset.apronValve),value:e.target.checked});
    sync(true);
  });
  let last=-1,previousMode;
  function sync(immediate,time=last){
    if(!immediate&&time>=last&&time-last<.12)return;last=time;
    const hand=s.operationMode==='manual';
    if(previousMode!==s.operationMode){
      for(const node of manualBlocks)node.hidden=!hand;
      for(const node of autoBlocks)node.hidden=hand;
      previousMode=s.operationMode;
    }
    for(const [id,label] of labels){
      const car=s.vehicles[id],p=s.pits[id==='fuelPit'?'fuel':id];let value;
      if(car)value=car.travel===0?'待命':car.travel<1?(s.desired[id]?'驶入':'撤回'):car.lift===1?'作业位':'停靠';
      else if(id==='fuelPit')value=p.hose===1?'油管已接':p.lid===1?'井盖开启':p.lid===0?'关闭':'井盖动作中';
      else value=s.connected[id]?(id==='water'?`注水 ${Math.round(s.water*100)}%`:id==='pca'?'送风中':'已供电'):p.lid||p.hose?'连接作业中':'收妥';
      write(label,value);
    }
    if(hand){
      let opened=0,covers=0,locked=0;
      for(const {id,entry,lid,panelButton,status} of handRows){
        const p=s.pits[id];opened+=Number(p.lid===1);covers+=Number(entry.value===1);
        if(id!=='fuel')locked+=Number(s.connected[id]);
        write(lid,s.manLids[id]?'合井盖':'掀井盖');write(panelButton,entry.target?'关机盖':'开机盖');
        write(status,s.connected[id]?(id==='water'?('注水 '+Math.round(s.water*100)+'%'):id==='pca'?'送风中':'已供电'):
          id==='fuel'&&p.hose===1?'供油管已锁紧':p.lid===1?'井盖开启':p.lid===0?'井盖关闭':'井盖动作中');
      }
      const counts=[[opened,4],[covers,4],[locked,3],[Number(s.bond===1),1],[Number(s.pits.fuel.hose===1)+Number(s.wingHose===1),2],[Number(s.fuel.completed),1]];
      const names=['井盖','机盖','勤务接头','静电搭接','燃油回路','注油'];
      counts.forEach(([n,max],i)=>write(steps[i],(n===max?'✓ ':'')+names[i]+' '+n+'/'+max));
    }
    write(summary,s.paused?'演练已暂停':s.recovering?'正在撤收管线与车辆':s.demo?'自动演练 · '+s.demo:hand?'':'教员调度');
    write(info,s.message);info.hidden=!s.message;
    write(flow,`总油量 ${Math.round(s.fuel.levels.reduce((a,b)=>a+b,0)).toLocaleString()} kg · 流量 ${Math.round(s.fuel.flow)} kg/s`);
    for(let i=0;i<3;i++){
      write(levels[i],Math.round(s.fuel.levels[i]).toLocaleString()+' kg');
      valves[i].checked=s.fuel.valves[i];if(document.activeElement!==fields[i])fields[i].value=s.fuel.targets[i];
    }
    for(const b of buttons){
      const id=b.dataset.apronAction,v=b.dataset.value;let pressed;
      if(id==='pause'){pressed=s.paused;write(b,s.paused?'继续':'暂停');}
      else if(id==='mode')pressed=s.operationMode===v;
      else if(id==='platform')pressed=s.platform===(v==='true');
      else if(id==='xray')pressed=s.fuel.xray;
      else if(id==='dusk')pressed=s.dusk===(v==='true');
      else if(id==='baggage')pressed=s.baggageDirection===Number(v);
      else if(Object.hasOwn(s.desired,id))pressed=s.desired[id]===(v==='true');
      if(pressed!==undefined&&b.getAttribute('aria-pressed')!==String(pressed))b.setAttribute('aria-pressed',pressed);
    }
  }
  function show(on){
    el.hidden=!on;
    if(!on){dismissConfirmation();return;}
    const training=document.querySelector('[data-bench="training"]');
    if(training.getAttribute('aria-pressed')!=='true')training.click();
    sync(true);
    if(!matchMedia('(max-width:640px)').matches)el.scrollIntoView({block:'nearest'});
  }
  return {sync,show,confirmModeChange,dismissConfirmation};
}
