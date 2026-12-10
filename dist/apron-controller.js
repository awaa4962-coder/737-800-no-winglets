import * as T from 'three';
import {resolveApronPorts,createApronPits} from './apron-pits.js';
import {createApronVehicles} from './apron-vehicles.js';
import {createApronScene} from './apron-scene.js';
import {createApronWorkbench} from './apron-workbench.js';
import {createApronManualInput} from './apron-manual-input.js';

const serviceDoors={power:'external-power',pca:'conditioned-air',water:'potable-water'};
const vehicleDoors={fuel:'pressure-refuel',belt:'cargo-forward',stairs:'door-l1'};
const panelLines={'external-power':'power','conditioned-air':'pca','potable-water':'water','pressure-refuel':'wing'};
const panelNames={power:'114AR 外接电源',pca:'PCA 空调',water:'饮用水',wing:'右翼压力加油'};
const serviceKeys=Object.keys(serviceDoors);
const pitKeys=[...serviceKeys,'fuel'];
const recoveryOrder=['wing','fuel','bond','water','pca','power'];
// Observer offsets and the docked hose span in metres. Each view shows the
// end fitting and its receiver from the same side of the occupied stand.
const serviceViews={
  power:[-2.26,.61,-2.26,2.43],pca:[1.47,.40,1.47,1.32],
  water:[-2.11,.57,-2.11,2.26],bond:[9.57,1.82,0,7.27],
  fuelRoute:[8.56,3.85,0,7.01],wing:[-1.47,.40,-1.47,1.23]
};
const unit=(v,to,step)=>v<to?Math.min(to,v+step):Math.max(to,v-step);
const initial=(operationMode='manual')=>({
  operationMode,manLids:{power:false,pca:false,water:false,fuel:false},platform:false,recovering:false,
  pits:Object.fromEntries(['power','pca','water','fuel'].map(id=>[id,{lid:0,hose:0}])),
  vehicles:Object.fromEntries(['fuel','belt','stairs'].map(id=>[id,{travel:0,lift:0,legs:0,rails:0}])),
  desired:{power:false,pca:false,water:false,fuelPit:false,fuel:false,belt:false,stairs:false,bond:false,couple:false},
  connected:{power:false,pca:false,water:false},water:0,bond:0,wingHose:0,cones:0,
  fuel:{levels:[850,300,850],targets:[1800,1500,1800],capacities:[3900,13000,3900],
    valves:[false,false,false],filling:false,completed:false,flow:0,xray:false},
  baggageDirection:0,dusk:false,paused:false,demo:'',message:'',running:false
});

export function createApronController(app){
  const group=new T.Group();group.name='apron-ground-services';group.visible=false;app.scene.add(group);
  const groundY=(x,z)=>app.ground.position.y+Math.tan(app.ground.rotation.z)*(x-app.ground.position.x);
  const ports=resolveApronPorts(app),ctx={app,group,groundY,ports};
  const vehicles=createApronVehicles(ctx),scenery=createApronScene(ctx,vehicles),pits=createApronPits(ctx);
  const state=initial(),owned=new Set(),pending=new Map(),owner=Symbol('apron');
  const handPanels=Object.keys(panelLines).map(id=>app.panels.get(id));
  let settledPanels=-1;
  let active=false,epoch=0,busy=false,clock=0,workbench,input,manual=pits.manual;
  function move(obj,key,to,dt,seconds=1){
    if(obj[key]!==to){busy=true;obj[key]=unit(obj[key],to,dt/seconds);}
    return obj[key]===to;
  }
  function door(id,open){
    const e=app.panels.get(id),to=Number(open);
    if(!owned.has(id)&&!open)return true;
    owned.add(id);
    if(pending.get(id)!==to&&(e.target!==to||pending.has(id))){
      const token=epoch;
      pending.set(id,to);
      app.panels.set(id,open,false,owner).catch(()=>{
        if(epoch===token){reset();state.message='舱门设备载入失败，请重新发起作业。';}
      }).finally(()=>{if(epoch===token&&pending.get(id)===to)pending.delete(id);app.invalidate();});
    }
    const settled=e.value===to&&!pending.has(id);
    if(!settled)busy=true;
    if(settled&&!open)owned.delete(id);
    return settled;
  }
  function service(id,dt){
    const p=state.pits[id],on=state.desired[id],panel=serviceDoors[id];
    if(on){
      if(move(p,'lid',1,dt,.75)&&door(panel,true))move(p,'hose',1,dt,1.8);
    }else if(move(p,'hose',0,dt,1.8)&&door(panel,false))move(p,'lid',0,dt,.75);
    state.connected[id]=on&&p.hose===1;
  }
  function notify(message){
    if(state.message===message)return;
    state.message=message;workbench?.sync(true);app.invalidate();
  }
  function getGate(id,operation='lock'){
    const s=state,car=s.vehicles.fuel;
    if(!active||s.operationMode!=='manual')return '请先切换到手动拉管。';
    if(s.recovering)return '设备正在撤收。';
    if(s.paused)return '请先继续实操。';
    if(operation==='unlock'){
      if(id==='wing'&&s.fuel.filling)return '请先停止注油，再拔下翼下油枪。';
      if(id==='fuel'&&manual.occupied('wing'))return '请先收回翼下压力加油软管。';
      if(id==='bond'&&(manual.occupied('fuel')||manual.occupied('wing')))return '先收回两根燃油软管，最后撤静电搭接线。';
      return '';
    }
    if(s.pits[id]&&(!s.manLids[id]||s.pits[id].lid<1))return '请先打开对应地井盖。';
    if((id==='bond'||id==='wing'||id==='fuel'&&operation!=='grab')&&(!s.desired.fuel||car.travel!==1))return '请先让管线加油车入场并停稳。';
    if(id==='wing'&&(car.lift!==1||!s.platform))return '请先升起管线车作业平台。';
    if(operation==='grab')return '';
    if(id==='wing'&&s.bond!==1)return '安全拦截：请先完成静电搭接，再插接翼下油枪。';
    if(id==='wing'&&s.pits.fuel.hose!==1)return '安全拦截：请先接通地井供油管，再插接翼下油枪。';
    const panel=serviceDoors[id]??(id==='wing'?vehicleDoors.fuel:null);
    if(panel){
      const e=app.panels.get(panel);
      if(e.value!==1||e.target!==1)return '请先打开'+panelNames[id]+'盖板（可直接点击盖板打开）。';
    }
    return '';
  }
  function onLocked(id,locked){
    const to=locked?1:0;
    if(state.pits[id])state.pits[id].hose=to;
    if(Object.hasOwn(state.connected,id))state.connected[id]=locked;
    if(id==='bond')state.bond=to;
    if(id==='wing')state.wingHose=to;
    if(!locked&&['wing','fuel','bond'].includes(id))stopPump(true);
    app.invalidate();
  }
  function panelAction(id,open){
    const line=panelLines[id];
    if(!line)return false;
    const entry=app.panels.get(id),pendingOpen=pending.get(id);
    const target=open??!(pendingOpen??entry.target);
    if(!target&&manual.occupied(line))return reject('管线正在使用，请先收回接头再合盖。');
    door(id,target);
    return true;
  }
  function manualVehicle(dt){
    const car=state.vehicles.fuel,d=state.desired;
    if(d.fuel){
      if(move(car,'travel',1,dt,7)){
        move(state,'cones',1,dt,.5);
        move(car,'lift',Number(state.platform),dt,1.5);
      }
    }else if(move(car,'lift',0,dt,1.5)&&move(state,'cones',0,dt,.5)){
      move(car,'travel',0,dt,7);
    }
  }
  function recover(){
    for(const id of recoveryOrder){
      if(manual.occupied(id)){
        manual.stow(id);busy=true;return;
      }
    }
    state.platform=false;
    state.desired.fuel=state.desired.belt=state.desired.stairs=false;
    for(const id of pitKeys)state.manLids[id]=false;
    for(const panel of Object.keys(panelLines))door(panel,false);
    if(!busy&&pitKeys.every(id=>state.pits[id].lid===0)&&
       Object.values(state.vehicles).every(v=>v.travel===0)&&!pending.size){
      state.recovering=false;state.message='全部管线与车辆已撤收。';
    }else busy=true;
  }
  function passengerOrCargo(id,dt){
    const car=state.vehicles[id],panel=vehicleDoors[id],stairs=id==='stairs';
    if(state.desired[id]){
      if(!move(car,'travel',1,dt,6))return;
      if(stairs&&!move(car,'legs',1,dt,1))return;
      if(!door(panel,true)||!move(car,'lift',1,dt,1.6))return;
      move(car,'rails',1,dt,.7);
    }else{
      if(!move(car,'rails',0,dt,.7)||!move(car,'lift',0,dt,1.6)||!door(panel,false))return;
      if(move(car,'legs',0,dt,1))move(car,'travel',0,dt,6);
    }
  }
  function stopPump(closeValves=false){
    state.fuel.filling=false;state.fuel.flow=0;
    if(closeValves)state.fuel.valves.fill(false);
  }
  function fuelService(dt){
    const d=state.desired,p=state.pits.fuel,car=state.vehicles.fuel;
    if(d.fuel&&car.travel<1)move(car,'travel',1,dt,7);
    if(d.fuel&&car.travel===1)move(state,'cones',1,dt,.5);
    if(d.fuel&&d.bond&&state.cones===1)move(state,'bond',1,dt,1.2);
    if(d.couple&&state.bond===1&&d.fuel){
      if(move(p,'lid',1,dt,.75)&&move(p,'hose',1,dt,1.6)&&door(vehicleDoors.fuel,true)&&
         move(car,'lift',1,dt,1.5))move(state,'wingHose',1,dt,1.4);
    }else{
      if(!move(state,'wingHose',0,dt,1.4)||!move(car,'lift',0,dt,1.5)||
         !door(vehicleDoors.fuel,false)||!move(p,'hose',0,dt,1.6))return;
      if(!move(p,'lid',d.fuelPit?1:0,dt,.75))return;
      if(!d.bond&&!move(state,'bond',0,dt,1.2))return;
      if(!d.fuel&&move(state,'cones',0,dt,.5))move(car,'travel',0,dt,7);
    }
  }
  function pump(dt){
    const f=state.fuel;
    if(!f.filling)return;
    if(state.bond!==1||state.pits.fuel.hose!==1||state.wingHose!==1){stopPump(true);return;}
    // A single simulated dispenser shares its throughput among the open valves.
    let count=0;
    for(const open of f.valves)count+=Number(open);
    let delivered=0;
    for(let i=0;i<3;i++){
      if(!f.valves[i])continue;
      const transfer=Math.max(0,Math.min(f.targets[i]-f.levels[i],dt*90/count));
      f.levels[i]+=transfer;delivered+=transfer;
      if(f.levels[i]>=f.targets[i])f.valves[i]=false;
    }
    f.flow=dt?delivered/dt:0;
    if(!f.valves.some(Boolean)){stopPump();f.completed=delivered>0;state.message='本次注油结束，活门已关闭。';}
    busy=true;
  }
  function reject(message){state.message=message;return false;}
  function startFuel(){
    if(state.bond!==1)return reject('安全拦截：车辆与飞机尚未完成静电搭接，禁止注油。');
    if(state.pits.fuel.hose!==1)return reject('安全拦截：请先接通地井供油管。');
    if(state.wingHose!==1)return reject('请先插接并锁紧翼下加油接头。');
    const f=state.fuel;
    f.valves.forEach((open,i)=>{if(open&&f.targets[i]<=f.levels[i])f.valves[i]=false;});
    if(!f.valves.some(Boolean))return reject('请设定高于当前油量的目标，并打开对应油箱活门。');
    f.filling=true;f.completed=false;state.message='正在按目标油量注油。';return true;
  }
  function demo(){
    const s=state,d=s.desired,c=s.vehicles;
    switch(s.demo){
      case '地面供给':
        if(s.connected.power&&s.connected.pca){d.stairs=true;s.demo='旅客登机';}break;
      case '旅客登机':
        if(c.stairs.rails===1){d.belt=d.fuel=true;s.demo='并行保障';}break;
      case '并行保障':
        if(c.belt.rails===1)s.baggageDirection=1;
        if(c.fuel.travel===1)d.bond=true;
        if(s.bond===1)d.couple=true;
        if(s.wingHose===1&&c.belt.rails===1){
          s.fuel.valves=s.fuel.targets.map((n,i)=>n>s.fuel.levels[i]);
          startFuel();s.demo='加油与装舱';
        }break;
      case '加油与装舱':
        if(!s.fuel.filling){d.fuel=d.couple=d.bond=d.fuelPit=d.belt=d.stairs=false;s.baggageDirection=0;s.demo='撤离';}break;
      case '撤离':
        if(Object.values(c).every(v=>v.travel===0)){d.power=d.pca=d.water=false;s.demo='收井';}break;
      case '收井':
        if(Object.values(s.pits).every(p=>p.lid===0)){s.demo='';s.message='演练结束。车辆已回待命区，地井已关闭。';}break;
    }
  }
  function action(id,value){
    if(!active)return false;
    const s=state,d=s.desired,f=s.fuel;let ok=true;
    if(!['pause','dusk','xray'].includes(id))s.message='';
    if(id==='reset'){reset();return true;}
    if(id==='mode'){
      if(!['manual','auto'].includes(value))return false;
      if(value!==s.operationMode){
        const {levels,targets}=s.fuel,water=s.water,dusk=s.dusk;
        reset(value);
        s.fuel.levels=levels;s.fuel.targets=targets;s.water=water;s.dusk=dusk;
      }
    }else if(id==='pause')s.paused=value??!s.paused;
    else if(id==='dusk')s.dusk=!!value;
    else if(id==='xray')f.xray=!!value;
    else if(id==='demo'){
      reset('auto');s.demo='地面供给';
      s.fuel.targets=[...s.fuel.capacities];
      s.desired.power=s.desired.pca=true;
    }else if(s.recovering)ok=reject('设备正在撤收。');
    else if(id==='stow'){
      if(s.operationMode!=='manual')return false;
      stopPump(true);s.baggageDirection=0;s.paused=false;s.recovering=true;input.reset();
    }else if(id==='lid'&&s.operationMode==='manual'){
      const key=value?.id;
      if(!Object.hasOwn(s.manLids,key))return false;
      const open=value.open??!s.manLids[key];
      if(!open&&manual.occupied(key))ok=reject('请先把管线收回井内，再合井盖。');
      else s.manLids[key]=!!open;
    }else if(id==='panel'&&s.operationMode==='manual'){
      ok=panelAction(value?.id,value?.open);
    }else if(id==='platform'&&s.operationMode==='manual'){
      const raise=value??!s.platform;
      if(raise&&(!d.fuel||s.vehicles.fuel.travel!==1))ok=reject('管线车停稳后才能升起作业平台。');
      else if(!raise&&manual.occupied('wing'))ok=reject('请先收回翼下加油软管，再降低作业平台。');
      else s.platform=raise;
    }else if(id==='start')ok=startFuel();
    else if(id==='stop')stopPump(true);
    else if(id==='target'||id==='valve'){
      const i=value?.index,n=Number(value?.value);
      if(!Number.isInteger(i)||i<0||i>2||!Number.isFinite(n))return false;
      if(id==='target')f.targets[i]=Math.max(0,Math.min(f.capacities[i],n));
      else if(value.value&&s.wingHose!==1)ok=reject('请先对接翼下加油软管，再打开油箱活门。');
      else f.valves[i]=!!value.value;
    }else if(id==='baggage'){
      if(value&&s.vehicles.belt.rails!==1)ok=reject('传送带与护栏就位后才能输送行李。');
      else s.baggageDirection=Math.sign(Number(value)||0);
    }else if(Object.hasOwn(d,id)){
      if(s.operationMode==='manual'&&['power','pca','water','fuelPit','couple','bond'].includes(id))
        ok=reject('手动实操中请亲手操作井盖与接头。');
      else if(s.operationMode==='manual'&&id==='fuel'&&!value&&['bond','fuel','wing'].some(k=>manual.occupied(k)))
        ok=reject('车辆仍有管线连接，请先收回管线再撤离。');
      else if(id==='bond'&&value&&s.vehicles.fuel.travel!==1)ok=reject('管线车停稳后才能连接静电搭接线。');
      else if(id==='couple'&&value&&s.bond!==1)ok=reject('请先完成车辆与飞机的静电搭接。');
      else if(id==='fuelPit'&&!value&&(d.couple||s.pits.fuel.hose>0))ok=reject('请先撤收地井软管。');
      else{
        d[id]=!!value;
        if(!value&&['fuel','bond','couple'].includes(id)){
          stopPump(true);d.couple=false;
          if(id==='fuel'){d.fuelPit=d.bond=false;s.platform=false;}
        }
        if(id==='belt'&&!value)s.baggageDirection=0;
      }
    }else return false;
    display(0);workbench.sync(true);app.invalidate();return ok;
  }
  function focus(id){
    const car=vehicles.focus(id);
    let pose=car;
    if(id==='overview')pose={aim:new T.Vector3(0,0,-2),offset:new T.Vector3(-35,34,-47),fov:46};
    else if(id==='panel')pose={aim:ports.fuel,offset:new T.Vector3(.18,-1.65,-.2),fov:42};
    else if(id==='tanks')pose={aim:new T.Vector3(),offset:new T.Vector3(-4,30,-14),fov:54};
    else if(Object.hasOwn(serviceViews,id)){
      const [dx,dy,dz,span]=serviceViews[id],m=pits.manual;
      const line=id==='fuelRoute'?'fuel':id;
      const target=line==='fuel'?vehicles.anchors().fuelInlet:ports[line==='wing'?'fuel':line];
      let source;
      if(state.operationMode==='manual'&&!m.occupied(line))source=m.tip(line).clone();
      else if(state.pits[line]){source=m.source(line).clone();source.y+=.085;}
      else{
        const anchors=vehicles.anchors();source=(id==='wing'?anchors.fuelOutlet:anchors.bond).clone();
        source.y+=.03;source.z+=id==='wing'?.21:-.12;
      }
      const aim=source.clone().lerp(target,.5);
      const offset=new T.Vector3(dx,dy,dz).multiplyScalar(Math.max(1,source.distanceTo(target)/span));
      offset.y=Math.max(offset.y,groundY(aim.x+offset.x)+.16-aim.y);
      const canvas=app.renderer.domElement,aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);
      const fov=2*T.MathUtils.radToDeg(Math.atan(Math.tan(T.MathUtils.degToRad(26))*Math.max(1,1.40/aspect)));
      pose={aim,offset,fov:Math.min(110,fov)};
    }else if(!pose){
      const hole=ports.pitHoles.find(h=>h.id===(id==='fuelPit'?'fuel':id));
      if(!hole)return;
      const aim=new T.Vector3(hole.x,groundY(hole.x,hole.z)+.4,hole.z);
      pose={aim,offset:new T.Vector3(-3.2,1.9,-3.0),fov:45};
    }
    app.nav.lookFrom(pose.aim.toArray(),pose.offset.toArray(),true,[0,1,0],pose.fov);
  }
  function display(dt){
    vehicles.update(state,dt);
    // The walker has already advanced for this frame. Resolve its carried
    // endpoint before writing the connector transform and hose vertex buffer.
    input?.beforeHoses();
    pits.update(state,vehicles.anchors(),dt);
    scenery.update(state,dt);input?.update();
  }
  function advance(dt){
    if(!active)return false;
    const wasRunning=state.running;
    busy=false;
    if(!state.paused){
      dt=Math.max(0,Math.min(.25,dt));
      if(state.operationMode==='auto'){
        demo();for(const id of serviceKeys)service(id,dt);fuelService(dt);
      }else{
        if(state.recovering)recover();
        for(const id of pitKeys)move(state.pits[id],'lid',Number(state.manLids[id]),dt,.75);
        manualVehicle(dt);
      }
      passengerOrCargo('stairs',dt);passengerOrCargo('belt',dt);pump(dt);
      if(state.connected.water&&state.water<1)move(state,'water',1,dt,23);
      clock+=dt;
    }
    display(state.paused?0:dt);
    state.running=!state.paused&&Boolean(busy||state.demo||state.baggageDirection||manual.busy);
    // Camera-only motion or stationary dragging needs no sidebar DOM pass.
    // A manually opened aircraft panel can finish on the independent panel clock.
    let openMask=0;
    for(let i=0;i<handPanels.length;i++)if(handPanels[i].value===1)openMask|=1<<i;
    const settled=openMask!==settledPanels||wasRunning&&!state.running;
    settledPanels=openMask;
    if(settled||state.running)workbench.sync(settled,clock);
    return state.running||busy;
  }
  function reset(mode=state.operationMode){
    workbench?.dismissConfirmation();
    input?.reset();
    epoch++;pending.clear();
    for(const id of owned)app.panels.set(id,false,true,owner);
    owned.clear();Object.assign(state,initial(mode));clock=0;
    pits.reset();if(active)display(0);
    workbench?.sync(true);app.invalidate();
  }
  function hasWork(){
    return active&&(!!state.demo||state.fuel.filling||owned.size>0||pending.size>0||
      Object.values(state.desired).some(Boolean)||Object.values(state.manLids).some(Boolean)||
      pitKeys.some(id=>state.pits[id].lid>0||state.pits[id].hose>0)||
      Object.values(state.vehicles).some(v=>v.travel>0)||manual.keys.some(id=>manual.occupied(id)));
  }
  function requestModeChange(commit){
    if(hasWork())workbench.confirmModeChange(commit);
    else commit();
  }
  function setActive(on){
    if(active===on)return;
    if(!on){input.setActive(false);reset('manual');pits.reset();}
    active=on;group.visible=on;scenery.setActive(on);vehicles.setActive(on);workbench.show(on);
    app.panels.setInterlock(on?(id,open,source)=>{
      if(source===owner)return true;
      const line=panelLines[id];
      if(state.operationMode==='manual'&&line){
        if(Number(open)<1&&manual.occupied(line)){notify('管线正在使用，请先收回接头再合盖。');return false;}
        if(open)owned.add(id);else owned.delete(id);
        return true;
      }
      if(!owned.has(id))return true;
      notify('该门盖由停机坪作业占用，请先在调度台撤收设备。');return false;
    }:null);
    if(on){input.setActive(true);display(0);focus('overview');}
    app.invalidate();
  }
  manual.configure({state,getGate,onLocked,note:notify,notify,invalidate:app.invalidate,
    changed(){workbench?.sync(true);app.invalidate();}});
  workbench=createApronWorkbench({action,focus,state,panels:app.panels});
  const controller={state,ports,group,vehicles,pits,scenery,action,advance,focus,reset,setActive,
    requestModeChange,dismissConfirmation:workbench.dismissConfirmation,note:notify,get active(){return active;}};
  input=controller.input=createApronManualInput(app,controller);
  return controller;
}
