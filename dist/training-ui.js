import * as T from 'three';
import {parts} from './aircraft.js';
import {flapStops} from './flight-surfaces.js';
import {liveries} from './liveries.js';
import {catalog,chapters,localized,photoTerms,photoViews as photos,viewChecks,registerPanelTerms} from './ata-catalog.js';
import {createPanelControls} from './panel-controls.js';
import {el,pressed} from './viewer-dom.js';
import {tagged} from './picking-highlight.js';
import {afterReleaseFrame} from './maintenance-props.js';

const V=(x,y,z)=>new T.Vector3(x,y,z);
export function createTrainingUI(app) {
  const {viewport,params,root,maintenance,overlays,surfaces,engineSection,reverse,invalidate,picker,nav}=app;
  const {lookFrom,locateComponent,componentCloseUp,selectPhoto,closeSection,endWalk,walkToStation,walker}=nav;
  const overview=el('part-info').textContent;
  let language='zh',bench='training',inspected=null,previousPaint='peacock',pendingCowl=0,pendingInspection='';
  let tour=null,hardwareRequest=0,liveryRequest=0,queuedPatch=null,fuelIntent=null,inspectionSide=1;
  let localReverse=false,inspectedNode=null;
  const accessoryIds=['fan-cowl','agb','oil-tank','idg','fan-case','hold-open-strut'];
  const mechanicalIds=[...accessoryIds,'pressure-refuel','wheel-chocks','safety-cones','pitot-cover','downlock-pin','steering-bypass-pin'];
  maintenance.enableMotion(()=>app.instantMotion());
  function flyToHardware(id,side=1){
    const shot=componentCloseUp(id,side,true)||(accessoryIds.includes(id)?componentCloseUp('fan-cowl',side,true):null);
    if(shot)lookFrom(shot.aim.toArray(),shot.offset.toArray(),true,shot.up);
    return !!shot;
  }
  const tr=(zh,en)=>localized({zh,en},language);
  registerPanelTerms(app.panels.entries);
  const cowlEntries=app.panels.entries.filter(p=>p.cowlKind),stowWaiters=new Set();
  for(const entry of cowlEntries)entry.bindOpeningGuard(()=>{
    closeSection();
    if(!reverse.active)return;
    const wait=new Promise(resolve=>stowWaiters.add(resolve));
    reverse.set(false);
    return wait;
  });
  const currentFan=()=>app.panels.get('fan-cowl-'+(inspectionSide===1?'left':'right'));
  const panelUI=createPanelControls({panels:app.panels,picker,inspect,selected:()=>inspected,tr,invalidate,
    instant:app.instantMotion,beginMotion:app.beginMotion,customSetting,
    cowlOpen:()=>Boolean(currentFan()?.target||pendingCowl===inspectionSide),
    toggleCowl:()=>panelUI.toggle(currentFan()?.id)});
  const surfaceInputs=[...document.querySelectorAll('input[data-surface]')];
  function commandSurface(input){
    const key=input.dataset.surface,n=Number(input.value);
    let label;
    if(key==='flap')label=n?String(flapStops[n]):'收上';
    else if(key==='spoiler')label=n?Math.abs(n)+'%':'收拢';
    else if(!n)label='中立';
    else label=input.dataset[n>0?'positive':'negative']+' '+Math.abs(n)+'%';
    input.nextElementSibling.value=label;input.setAttribute('aria-valuetext',label);
    app.beginMotion?.();surfaces.set(key,key==='flap'?n:n/100);invalidate();
  }
  for(const input of surfaceInputs)input.oninput=()=>commandSurface(input);
  el('neutral-surfaces').onclick=()=>{for(const input of surfaceInputs){input.value='0';commandSurface(input);}};
  function showLivery(){
    pressed('livery',app.livery);el('configuration').textContent=liveries[app.livery]+' · 平翼尖';
    el('plain-highlight').setAttribute('aria-pressed',String(app.livery==='plain'));
  }
  showLivery();
  for(const button of document.querySelectorAll('button[data-livery]'))button.onclick=async()=>{
    const version=++liveryRequest;
    const next=button.dataset.livery;
    if(app.livery===next&&button.dataset.paintReady==='true')return;
    window.studyModules.promote(next);
    if(inspected&&!app.panels.get(inspected))dismissInspection();
    for(const item of document.querySelectorAll('button[data-livery]'))delete item.dataset.paintReady;
    if(app.livery!==next){app.livery=next;app.setLivery(next);engineSection.syncFinish();showLivery();invalidate();}
    if(params.has('livery')){
      const url=new URL(location.href);url.searchParams.set('livery',app.livery);
      try{history.replaceState(null,'',url);}catch{}
    }
    try{localStorage.setItem('737ng-livery',app.livery);}catch{}
    try{
      if(next!=='plain')await app.prepareLivery(next);
      if(version!==liveryRequest||app.livery!==next)return;
      button.dataset.paintReady='true';engineSection.syncFinish();invalidate();
    }catch{if(version===liveryRequest)button.dataset.paintReady='false';}
  };
  const termControl=el('term-language'),searchBox=el('catalog-search');
  const nameMap=[...document.querySelectorAll('[data-en]')].filter(node=>!node.childElementCount).map(node=>[node,node.textContent,node.dataset.en]);
  function selectBench(key){
    bench=key;pressed('bench',key);
    for(const panel of document.querySelectorAll('.bench-pane'))panel.hidden=panel.id!=='bench-'+key;
    el('workbench').querySelector('.bench-scroll').scrollTop=0;
  }
  function showInspection(){
    const item=catalog[inspected],card=el('ata-inspect-card');
    card.hidden=!item;
    if(item){
      card.dataset.inspectId=item.id;
      el('inspect-ata').textContent='ATA '+item.ata;
      el('inspect-title').textContent=localized(item.name,language);
      el('inspect-function').textContent=localized(item.purpose,language);
      el('inspect-check').textContent=localized(item.check,language);
    }else delete card.dataset.inspectId;
    panelUI.sync();
  }
  function describePhoto(id){
    const item=photos[id],term=photoTerms[id];
    el('part-code').textContent='ATA '+term[0];
    el('part-title').textContent=tr(item.title||term[1],term[2]);
    el('part-info').textContent=language==='zh'?item.note||overview:language==='bi'&&item.note?item.note+' '+viewChecks[id]:viewChecks[id];
  }
  function dismissInspection(){inspected=null;inspectedNode=null;delete viewport.dataset.inspected;picker.mark(null);invalidate();showInspection();renderLesson(tour?.state);}
  function inspect(id,node=null,move=false,framed=false){
    const alias={'entry-door':'door-l1','service-door':'door-r1','cargo-door':'cargo-forward','overwing-exit':'exit-lf'}[id];
    if(alias&&app.panels.get(alias))id=alias;
    const item=catalog[id];if(!item)return false;
    if(id==='fan-cowl')inspectionSide=tagged(node,'engineSide')?.userData.engineSide||maintenance.state.cowlSide||1;
    const panel=app.panels.get(id)||(id==='fan-cowl'?currentFan():null);
    if(move&&mechanicalIds.includes(id)&&!maintenance.ready){
      const req=++hardwareRequest,side=maintenance.state.cowlSide||1;
      const flying=flyToHardware(id,side);
      app.loadMaintenance().then(()=>{if(req===hardwareRequest)inspect(id,node,move,flying);});
      return true;
    }
    if(move&&maintenance.ready&&!panel?.cowlKind&&!accessoryIds.includes(id))maintenance.ensure(id,maintenance.state.cowlSide||1);
    const accessories=['agb','oil-tank','idg','fan-case','hold-open-strut'];
    if(move&&pendingCowl&&(id==='fan-cowl'||accessories.includes(id))){pendingInspection=id;return;}
    if(move&&!tour.state.quizActive&&accessories.includes(id)&&!maintenance.state.cowlSide){openForInspection(1,id,framed);return true;}
    if(move&&!tour.state.quizActive){
      const prop={
        'pitot-cover':'pitotCovers','steering-bypass-pin':'bypassPin','downlock-pin':'downlockPins',
        'wheel-chocks':'chocks','safety-cones':'cones'
      }[id];
      if(prop&&!maintenance.state[prop]){customSetting();applyHardware({[prop]:true});}
    }
    const closeUp=move?(panel&&id!=='fan-cowl'?nav.panelCloseUp(panel):componentCloseUp(id)):null;
    node=panel?.leaf||node||locateComponent(id,closeUp?.aim);
    if(move&&!framed){
      const point=overlays.focus(id);
      if(closeUp)lookFrom(closeUp.aim.toArray(),closeUp.offset.toArray(),true,closeUp.up,closeUp.fov);
      else if(point)lookFrom(point.at,point.offset);
      else if(node){
        const box=new T.Box3().setFromObject(node,true),center=box.getCenter(new T.Vector3());
        const size=box.getSize(new T.Vector3()),distance=T.MathUtils.clamp(size.length()*1.55,.8,12);
        const sign=center.z<0?-1:1;
        let sight=V(-.35,.15,sign);
        const owner=tagged(node,'engineSide');
        if(owner&&['nacelle-chine','agb','oil-tank','idg','hold-open-strut','fan-case','fan-cowl'].includes(id)){
          const c=owner.userData.engineSide*192*.0254;
          sight=V(-.5,.23,center.z<c?-1:1);
        }else if(id==='apu-exhaust')sight=V(1,.15,.36);
        else if(id==='tail-skid')sight=V(.5,-.12,sign);
        lookFrom(center.toArray(),sight.normalize().multiplyScalar(distance).toArray());
      }else selectPhoto(item.photo);
    }
    inspected=id;inspectedNode=node;picker.mark(node,panel);invalidate();showInspection();renderLesson(tour?.state);
    viewport.dataset.inspected=id;return true;
  }
  function element(tag,cls,text){
    const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;return node;
  }
  function renderCatalog(){
    const key=searchBox.value.trim().toLowerCase(),container=el('catalog-groups');
    const openCodes=new Set([...container.querySelectorAll('details[open]')].map(d=>d.dataset.ataGroup));
    container.replaceChildren();
    for(const [code,zh,en] of chapters){
      const codes=code.split('/'),group=element('details','catalog-group');
      group.dataset.ataGroup=code;
      group.append(element('summary','',code+'  '+tr(zh,en)));
      const list=element('div','catalog-links');
      function append(label,pair,partCode,action,prop,value){
        if(key&&!([pair.zh,pair.en,partCode,'ata '+partCode,label].join(' ').toLowerCase().includes(key)))return;
        const button=element('button','',label);button.type='button';button.dataset[prop]=value;button.onclick=action;list.append(button);
        const panel=prop==='inspect'&&app.panels.get(value);
        if(panel){
          button.onpointerenter=button.onfocus=()=>{picker.previewPanel(panel);invalidate();};
          button.onpointerleave=button.onblur=()=>{picker.previewPanel(null);invalidate();};
        }
      }
      for(const item of Object.values(catalog))if(codes.includes(item.ata)){
        append(localized(item.name,language),item.name,item.ata,()=>inspect(item.id,null,true),'inspect',item.id);
      }
      for(const [id,[ata,cn,english]] of Object.entries(photoTerms))if(codes.includes(ata)){
        append(tr(cn,english),{zh:cn,en:english},ata,()=>{dismissInspection();selectPhoto(id);},'catalogView',id);
      }
      if(list.childElementCount){group.append(list);group.open=!!key||openCodes.has(code);container.append(group);}
    }
    if(!container.childElementCount)container.append(element('p','training-note',tr('没有相符的零件或机位。','No matching part or view.')));
  }
  function applyHardware(patch){
    if(!maintenance.ready&&(queuedPatch||patch.chocks||patch.cones||patch.downlockPins||patch.bypassPin||patch.pitotCovers||patch.fuelOpen||patch.faults?.length)){
      const waiting=!!queuedPatch;
      Object.assign(queuedPatch??={},patch);
      if(!waiting)app.loadMaintenance().then(()=>{
        const next=queuedPatch;queuedPatch=null;if(next)applyHardware(next);
      });
      return;
    }
    app.beginMotion?.();maintenance.apply(patch);picker.boundsChanged();
    panelUI.sync();
    for(const b of document.querySelectorAll('button[data-prop]'))b.setAttribute('aria-pressed',String(maintenance.state[b.dataset.prop]));
    el('fuel-open').setAttribute('aria-pressed',String(maintenance.state.fuelOpen));
    el('fuel-open').textContent=maintenance.state.fuelOpen?tr('关闭加油面板','Close refueling panel'):tr('打开加油面板','Open refueling panel');
    invalidate();
  }
  function openForInspection(side,id='fan-cowl',framed=false){
    const req=++hardwareRequest;
    window.studyModules.promote('maintenance');
    const snap=app.instantMotion();
    if(!snap&&!framed)flyToHardware(id,side);
    function open(){if(req===hardwareRequest){if(snap&&!framed)flyToHardware(id,side);if(maintenance.state.cowlSide!==side)setCowls(side);inspect(id,null,true,true);}}
    if(window.__NG_VERIFY__&&maintenance.ready&&app.instantMotion()){open();return;}
    if(!snap)setCowls(side);
    else if(!window.__NG_VERIFY__){
      const button=document.querySelector('[data-cowl="'+side+'"]');
      if(button)button.setAttribute('aria-busy','true');
    }
    (async()=>{
      try{
        if(!snap)await afterReleaseFrame();
        if(!maintenance.ready)await app.loadMaintenance();
        if(req!==hardwareRequest)return;
        if(snap)await Promise.resolve();else await maintenance.prepare(id,side);
        open();
      }finally{document.querySelector('[data-cowl="'+side+'"]')?.removeAttribute('aria-busy');}
    })();
  }
  function setCowls(side){
    pendingCowl=0;
    if(side){closeSection();if(reverse.active){pendingCowl=side;reverse.set(false);return;}}
    applyHardware({cowlSide:side});
  }
  function setSurfaceValue(key,value){
    const input=surfaceInputs.find(el=>el.dataset.surface===key);input.value=String(value);commandSurface(input);
  }
  function resetConfiguration(){
    ++hardwareRequest;queuedPatch=null;fuelIntent=null;pendingCowl=0;pendingInspection='';closeSection();if(reverse.active)reverse.set(false);
    for(const input of surfaceInputs){input.value='0';commandSurface(input);}
    maintenance.reset();panelUI.reset();applyHardware({});dismissInspection();
    pressed('preset','');
  }
  function preset(key){
    if(tour?.state.index>=0||tour?.state.quizActive){tour.stop();endWalk();}
    resetConfiguration();pressed('preset',key);
    if(key==='parked')applyHardware({chocks:true,cones:true,downlockPins:true,bypassPin:true,pitotCovers:true});
    else if(key==='powered')applyHardware({lights:true});
    else if(key==='cowl'){openForInspection(1);}
    else if(key==='flaps40'||key==='landing'){
      setSurfaceValue('flap',8);
      if(key==='landing'){setSurfaceValue('spoiler',100);reverse.set(true);}
    }
  }
  function updateLayers(){
    const note=el('overlay-note'),hazards=overlays.isOn('hazards'),service=overlays.isOn('service');
    note.hidden=!hazards&&!service;
    note.textContent=[hazards?tr('慢车进气区向唇口前延伸 3.1 m、向后 1.2 m。橙色为双发慢车、海平面标准日无风时约 56 km/h 的等速线。APU、雷达及操纵面仅示方向或行程。','Idle inlet area extends 3.1 m forward and 1.2 m aft of the lip. Orange marks the 56 km/h exhaust contour at dual-engine idle, sea level, standard day, no wind. APU, radar and control markings indicate direction or travel.'):'',
      service?tr('点击勤务标牌可拉近观察。','Select a service marker for a close view.'):''].filter(Boolean).join(' ');
  }
  function lessonContent(state){
    const fragment=document.createDocumentFragment();
    if(!state||state.index<0)return fragment;
    const station=state.station;
    fragment.append(element('div','lesson-meta',tr('第 '+(state.index+1)+' / 12 站','Station '+(state.index+1)+' / 12')+'   ·   ATA '+station.ata));
    fragment.append(element('h3','',localized(station.name,language)));
    if(state.quizActive){
      const result=element('p','lesson-description',tr('发现 '+state.score+' / 3 处隐患','Found '+state.score+' / 3 faults'));
      result.dataset.score=String(state.score);fragment.append(result);
      if(state.feedback)fragment.append(element('p','lesson-description',(state.feedback.ata?'ATA '+state.feedback.ata+'  ':'')+localized(state.feedback.text,language)));
      else fragment.append(element('p','lesson-description',tr('在模型上点选异常部件。','Select a suspect component on the aircraft.')));
    }else{
      fragment.append(element('p','lesson-description',localized(station.checks,language)),element('p','lesson-description',localized(station.limit,language)));
      const meter=element('progress');meter.max=12;meter.value=state.progress.checked;meter.setAttribute('aria-label',tr('绕机进度','Walk progress'));meter.hidden=true;fragment.append(meter);
      const track=element('div','walk-meter'),level=element('i');track.setAttribute('aria-hidden','true');
      level.style.transform='scaleX('+state.progress.checked/12+')';track.append(level);fragment.append(track);
      fragment.append(element('div','lesson-meta',tr('已查 '+state.progress.checked+' / 12','Checked '+state.progress.checked+' / 12')));
    }
    return fragment;
  }
  function renderLesson(state){
    const on=!!state&&state.index>=0,quiz=!!state?.quizActive,card=el('lesson-card');
    const prior=card.querySelector('.walk-meter i')?.style.transform;
    card.hidden=!on;card.replaceChildren(lessonContent(state));
    const next=card.querySelector('.walk-meter i');
    if(next&&prior&&next.style.transform!==prior&&!app.instantMotion())next.animate([{transform:prior},{transform:next.style.transform}],{duration:190,easing:'ease-out'});
    document.body.classList.toggle('training-walk',on&&walker.active);
    el('lesson-navigation').hidden=!on;el('quiz-navigation').hidden=!quiz;
    el('walk-start').hidden=on;el('quiz-start').hidden=quiz;
    el('walk-check').hidden=quiz;el('walk-prev').disabled=!on||state.index===0;el('walk-next').disabled=!on||state.index===11;
    el('walk-check').setAttribute('aria-pressed',String(on&&state.checks.includes(state.index)));
    el('quiz-locate').disabled=!!state?.complete;
    const projection=el('projection-card');
    projection.hidden=!document.body.classList.contains('classroom')||!!inspected;
    projection.replaceChildren();
    if(!projection.hidden){
      if(on){projection.append(lessonContent(state));
        const actions=[[tr('上一站','Previous'),'walk-prev'],[tr('下一站','Next'),'walk-next'],[quiz?tr('教员定位','Hint'):tr('已查','Checked'),quiz?'quiz-locate':'walk-check']];
        for(const [label,target] of actions){const b=element('button','',label);b.type='button';b.disabled=el(target).disabled;b.onclick=()=>el(target).click();projection.append(b);}
      }else{projection.append(element('h3','',tr('737-800 机务实训','737-800 maintenance training')),element('p','',tr('点击模型零件查看 ATA 检查卡，或开始绕机教学。','Select an aircraft component for its ATA inspection card, or begin a walk-around.')));
        const next=element('button','',tr('开始 12 站绕机','Start 12-station walk'));next.onclick=()=>el('walk-start').click();projection.append(next);}
    }
  }
  tour=app.createTour({goTo:walkToStation,setFaults:ids=>applyHardware({faults:ids}),onChange:renderLesson});
  for(const b of document.querySelectorAll('button[data-bench]'))b.onclick=()=>selectBench(b.dataset.bench);
  for(const b of document.querySelectorAll('button[data-preset]'))b.onclick=()=>preset(b.dataset.preset);
  function customSetting(){pressed('preset','');}
  for(const b of document.querySelectorAll('button[data-prop]'))b.onclick=()=>{customSetting();applyHardware({[b.dataset.prop]:!(queuedPatch?.[b.dataset.prop]??maintenance.state[b.dataset.prop])});};
  for(const button of document.querySelectorAll('button[data-cowl]')){
    const preload=()=>maintenance.prepare('fan-cowl',Number(button.dataset.cowl));
    button.addEventListener('pointerenter',preload);
    button.addEventListener('focus',preload);
  }
  for(const b of document.querySelectorAll('button[data-cowl]'))b.onclick=()=>{
    customSetting();const side=Number(b.dataset.cowl);
    if(maintenance.state.cowlSide===side||pendingCowl===side){++hardwareRequest;setCowls(0);dismissInspection();}
    else openForInspection(side);
  };
  el('fuel-open').onclick=()=>{
    customSetting();const on=!(fuelIntent??maintenance.state.fuelOpen),req=++hardwareRequest;fuelIntent=on;
    if(on)flyToHardware('pressure-refuel');
    const commit=()=>{if(req===hardwareRequest){fuelIntent=null;applyHardware({fuelOpen:on});inspect('pressure-refuel',null,true,on);}};
    if(maintenance.ready&&(app.instantMotion()||!on)){commit();return;}
    (async()=>{
      if(!maintenance.ready)await app.loadMaintenance();
      if(req===hardwareRequest&&on)await maintenance.prepare('pressure-refuel');
      commit();
    })();
  };
  for(const b of document.querySelectorAll('button[data-overlay]'))b.onclick=()=>{
    const key=b.dataset.overlay,enabled=!overlays.isOn(key);overlays.set(key,enabled);b.setAttribute('aria-pressed',String(enabled));updateLayers();invalidate();
  };
  el('plain-highlight').onclick=()=>{
    if(app.livery!=='plain'){previousPaint=app.livery;document.querySelector('button[data-livery=plain]').click();}
    else document.querySelector('button[data-livery='+previousPaint+']').click();
  };
  el('dismiss-inspect').onclick=()=>{dismissInspection();delete viewport.dataset.inspected;};
  el('inspect-near').onclick=()=>{
    if(!inspected)return;
    if(walker.active){
      el('walk-magnify').click();
      return;
    }
    inspect(inspected,inspectedNode,true);
  };
  el('walk-start').onclick=()=>{dismissInspection();tour.go(0);};
  el('walk-next').onclick=()=>{dismissInspection();tour.next();};
  el('walk-prev').onclick=()=>{dismissInspection();tour.previous();};
  el('walk-check').onclick=()=>tour.check();
  el('walk-stop').onclick=()=>{tour.stop();endWalk();};
  el('quiz-start').onclick=()=>{resetConfiguration();tour.startQuiz();};
  el('quiz-locate').onclick=()=>{dismissInspection();tour.locate();};
  searchBox.oninput=renderCatalog;
  function setLanguage(){
    language=termControl.value;document.documentElement.lang=language==='en'?'en':'zh-CN';
    for(const [node,zh,en] of nameMap){
      const compact=node.hasAttribute('data-mode')||node.hasAttribute('data-view');
      node.textContent=compact&&language==='bi'?zh:tr(zh,en);
      if(compact)node.title=tr(zh,en);
    }
    for(const b of document.querySelectorAll('button[data-part]')){
      const id=b.dataset.part,zh=id==='all'?'整机':parts[id].label,en=id==='all'?'Overview':parts[id].en;
      b.querySelector('b').textContent=language==='en'?en:zh;
      b.querySelector('span').hidden=language!=='bi';
    }
    if(nav.photo)describePhoto(nav.photo);
    // Keep the compact toolbar legible on phones; full dual-language
    // terminology stays in the inspection cards, directory and lessons.
    const headerText=(zh,en)=>language==='en'?en:zh;
    el('plain-highlight').textContent=headerText('素色高亮','Plain finish');
    el('classroom-mode').textContent=document.body.classList.contains('classroom')?headerText('退出投屏','Exit classroom'):headerText('课堂投屏','Classroom');
    for(const b of document.querySelectorAll('button[data-photo]')){
      const entry=photoTerms[b.dataset.photo];if(entry)b.textContent=tr(entry[1],entry[2]);
    }
    el('fuel-open').textContent=maintenance.state.fuelOpen?tr('关闭加油面板','Close refueling panel'):tr('打开加油面板','Open refueling panel');
    overlays.setLanguage(language);panelUI.translate();renderCatalog();showInspection();renderLesson(tour.state);updateLayers();invalidate();
  }
  termControl.onchange=setLanguage;
  el('classroom-mode').onclick=()=>{
    const enabled=document.body.classList.toggle('classroom');
    el('classroom-mode').setAttribute('aria-pressed',String(enabled));setLanguage();invalidate();
  };
  selectBench(bench);setLanguage();
  function onReverseChange(on) {
    if(on)closeMaintenanceCowls();
    document.body.classList.toggle('reversing',on);engineSection.setReverse(on);
    if(on&&!localReverse&&!engineSection.active&&!nav.photo&&!walker.active)selectPhoto('reverser');
    if(!on&&pendingCowl){
      const side=pendingCowl,id=pendingInspection;
      pendingCowl=0;pendingInspection='';applyHardware({cowlSide:side});
      if(id)inspect(id,null,true);
    }
    if(!on){for(const resolve of stowWaiters)resolve();stowWaiters.clear();}
  }
  function cancelPending(){++hardwareRequest;pendingCowl=0;pendingInspection='';}
  function closeMaintenanceCowls(){
    cancelPending();
    // Cancel outstanding requests too: a model package may finish loading
    // after the user has selected thrust reversal or the engine section.
    for(const entry of cowlEntries)app.panels.set(entry.id,0,app.instantMotion());
    if(maintenance.state.cowlSide||maintenance.state.coreCowlSide)applyHardware({cowlSide:0,coreCowlSide:0});
    panelUI.sync();
  }
  function engineCommand(command,side){
    if(command==='cowl'){panelUI.toggle('fan-cowl-'+(side===1?'left':'right'));return;}
    if(command==='reverse'){
      localReverse=true;
      try{reverse.set(el('reverse-toggle').getAttribute('aria-pressed')!=='true');}
      finally{localReverse=false;}
    }
  }
  return {tr,tour,selectBench,describePhoto,inspect,dismissInspection,applyHardware,onReverseChange,cancelPending,closeMaintenanceCowls,engineCommand,
    get inspected(){return inspected}};
}
