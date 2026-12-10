import * as T from 'three';

const stations={
  nose:{at:[-16.28,1.12],look:[-15.63,.67,.17],crouch:true},
  main:{at:[.65,4.83],look:[-.04,.73,3.45],crouch:true},
  tread:{at:[1.56,2.52],look:[-.04,.66,2.86],crouch:true},
  paint:{at:[-9.00,8.30],look:[-7.75,4.05,1.65]},
  fish:{at:[-15.80,3.72],look:[-16.65,3.02,1.44]},
  bay:{at:[-.27,.85],look:[.04,2.4,.83],crouch:true}
};
const motion={KeyW:'forward',ArrowUp:'forward',KeyS:'back',ArrowDown:'back',KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right'};
export function groundWalk(canvas,viewport,slope,clear,onExit,invalidate,onStation){
  const camera=new T.PerspectiveCamera(68,1,.035,150);
  const panel=document.getElementById('walk-panel'),heightButton=document.getElementById('walk-height');
  const magnifier=document.getElementById('walk-magnify');
  const status=document.getElementById('walk-status'),keys=new Set(),touch=new Map();
  const runButton=document.getElementById('walk-run'),apronStations=document.getElementById('walk-apron-stations');
  const joystick=document.getElementById('walk-joystick'),stick=document.getElementById('walk-stick');
  let active=false,low=false,eyeHeight=1.65,yaw=0,pitch=0,drag=null,changed=false;
  let toggledRun=false,fieldStations=null,limit=null;
  let finger=null,stickForward=0,stickRight=0,stickRun=false;
  const running=()=>toggledRun||stickRun||keys.has('ShiftLeft')||keys.has('ShiftRight');
  const speed=()=>running()?(low?2.2:5.8):(low?1.3:2.6);
  function showSpeed(){
    const posture=eyeHeight<.95?'低位检视':low?(running()?'蹲姿快移':'蹲姿'):running()?'跑步':'站姿';
    status.textContent=posture+' · '+speed().toFixed(1)+' m/s · 视高 '+eyeHeight.toFixed(2)+' 米';
    runButton.setAttribute('aria-pressed',String(running()));
  }
  const floor=x=>Math.tan(slope)*(x+(708.5-707)*.0254)-.003;
  function pose(){
    camera.rotation.order='YXZ';camera.rotation.set(pitch,yaw,0,'YXZ');
    camera.position.y=floor(camera.position.x)+eyeHeight;changed=true;invalidate();
  }
  function posture(crouch,eye=crouch?.95:1.65){
    if(!crouch&&!clear(camera.position.x,floor(camera.position.x)+1.65,camera.position.z)){
      status.textContent='上方净空不足，请先移到轮舱外。';return;
    }
    low=crouch;eyeHeight=eye;pose();heightButton.setAttribute('aria-pressed',String(low));
    heightButton.textContent=low?'起身':'蹲下';showSpeed();
  }
  function centerStick(){
    finger=null;stickForward=stickRight=0;stickRun=false;
    stick.style.setProperty('--stick-x','0px');stick.style.setProperty('--stick-y','0px');
    joystick.removeAttribute('data-engaged');showSpeed();
  }
  function stopMotion(){keys.clear();touch.clear();drag=null;centerStick();}
  function station(name){
    const fish=name==='paint'&&document.querySelector('[data-livery="jinbei"]').getAttribute('aria-pressed')==='true';
    const s=typeof name==='object'&&name?.at&&name?.look?name:(fieldStations?.[name]||stations[fish?'fish':name]||stations.main);
    stopMotion();camera.fov=68;camera.clearViewOffset();camera.position.set(s.at[0],0,s.at[1]);posture(Boolean(s.crouch),s.eyeHeight);
    const target=new T.Vector3(...s.look).sub(camera.position);
    yaw=Math.atan2(-target.x,-target.z);pitch=Math.atan2(target.y,Math.hypot(target.x,target.z));pose();
    viewport.focus({preventScroll:true});
  }
  function start(name){
    active=true;panel.hidden=false;viewport.closest('.viewer').classList.add('walking');station(name);
  }
  function stop(){
    active=false;toggledRun=false;stopMotion();panel.hidden=true;viewport.closest('.viewer').classList.remove('walking');
    setMagnification(false);
  }
  function setMagnification(on){
    camera.zoom=on?2.5:1;camera.updateProjectionMatrix();changed=true;invalidate();
    magnifier.setAttribute('aria-pressed',String(on));
  }
  magnifier.onclick=()=>setMagnification(camera.zoom===1);
  runButton.onclick=()=>{toggledRun=!toggledRun;showSpeed();invalidate();};
  function release(e){
    if(keys.delete(e.code)&&(e.code==='ShiftLeft'||e.code==='ShiftRight'))showSpeed();
  }
  document.addEventListener('keydown',e=>{
    if(!active||document.querySelector('dialog[open]')||e.altKey||e.ctrlKey||e.metaKey)return;
    if(document.activeElement?.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]'))return;
    if(e.code==='ShiftLeft'||e.code==='ShiftRight'){
      keys.add(e.code);if(!e.repeat)showSpeed();invalidate();return;
    }
    if(e.code==='KeyC'&&!e.repeat){posture(!low);e.preventDefault();return;}
    if(motion[e.code]){keys.add(e.code);invalidate();e.preventDefault();}
  });
  window.addEventListener('keyup',release);window.addEventListener('blur',stopMotion);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopMotion();});
  canvas.addEventListener('pointerdown',e=>{
    if(!active||e.button!==0||drag)return;
    viewport.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,y:e.clientY};
  });
  canvas.addEventListener('pointermove',e=>{
    if(!active||drag?.id!==e.pointerId)return;
    yaw-=(e.clientX-drag.x)*.004;pitch=T.MathUtils.clamp(pitch-(e.clientY-drag.y)*.004,-1.48,1.48);
    drag.x=e.clientX;drag.y=e.clientY;pose();
  });
  canvas.addEventListener('lostpointercapture',e=>{if(drag?.id===e.pointerId)drag=null;});
  function steer(e){
    if(!finger||finger.id!==e.pointerId)return;
    const x=e.clientX-finger.x,y=e.clientY-finger.y,length=Math.hypot(x,y);
    const amount=Math.min(1,length/finger.radius),scale=amount/Math.max(length,.001);
    stickRight=amount<.10?0:x*scale;stickForward=amount<.10?0:-y*scale;
    stick.style.setProperty('--stick-x',stickRight*finger.travel+'px');
    stick.style.setProperty('--stick-y',-stickForward*finger.travel+'px');
    if(stickRun!==(amount>.75)){stickRun=amount>.75;showSpeed();}
    invalidate();
  }
  joystick.addEventListener('pointerdown',e=>{
    if(!active||finger||e.button!==0)return;
    e.preventDefault();
    const box=joystick.getBoundingClientRect(),radius=Math.min(box.width,box.height)/2;
    finger={id:e.pointerId,x:box.x+box.width/2,y:box.y+box.height/2,radius,travel:Math.max(0,radius-stick.offsetWidth/2)};
    joystick.setPointerCapture(e.pointerId);joystick.dataset.engaged='true';steer(e);
  });
  joystick.addEventListener('pointermove',steer);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])joystick.addEventListener(type,e=>{
    if(e.pointerId===finger?.id){centerStick();invalidate();}
  });
  for(const b of panel.querySelectorAll('[data-step]')){
    b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);touch.set(e.pointerId,b.dataset.step);invalidate();};
    b.onlostpointercapture=e=>touch.delete(e.pointerId);
    b.onclick=e=>{if(e.detail===0){step(.20,Number(b.dataset.step==='forward')-Number(b.dataset.step==='back'),
      Number(b.dataset.step==='right')-Number(b.dataset.step==='left'));}};
  }
  for(const b of panel.querySelectorAll('[data-station]'))b.onclick=()=>(onStation||station)(b.dataset.station);
  heightButton.onclick=()=>posture(!low);document.getElementById('leave-walk').onclick=onExit;
  function step(distance,f,r){
    if(!f&&!r)return;
    const count=Math.max(1,Math.ceil(distance/.20)),scale=distance/(count*Math.hypot(f,r));
    const dx=(r*Math.cos(yaw)-f*Math.sin(yaw))*scale,dz=(-r*Math.sin(yaw)-f*Math.cos(yaw))*scale;
    const p=camera.position,eye=eyeHeight;
    for(let i=0;i<count;i++){
      const x=p.x+dx,y=floor(x)+eye;
      if(dx&&clear(x,y,p.z)&&(!limit||limit(x,y,p.z)))p.x=x;
      const z=p.z+dz,height=floor(p.x)+eye;
      if(dz&&clear(p.x,height,z)&&(!limit||limit(p.x,height,z)))p.z=z;
    }
    pose();
  }
  function tick(dt){
    if(active&&document.querySelector('dialog[open]'))stopMotion();
    if(active&&(keys.size||touch.size||stickForward||stickRight)){
      let forward=keys.has('KeyW')||keys.has('ArrowUp'),back=keys.has('KeyS')||keys.has('ArrowDown');
      let left=keys.has('KeyA')||keys.has('ArrowLeft'),right=keys.has('KeyD')||keys.has('ArrowRight');
      for(const d of touch.values()){forward||=d==='forward';back||=d==='back';left||=d==='left';right||=d==='right';}
      const f=Number(forward)-Number(back)+stickForward,r=Number(right)-Number(left)+stickRight;
      const throttle=stickRun?1:Math.min(1,Math.hypot(f,r));
      step(dt*speed()*throttle,f,r);
    }
    const moved=changed;changed=false;return moved;
  }
  function adopt(pose){
    camera.position.copy(pose.position);camera.quaternion.copy(pose.quaternion);camera.fov=pose.fov;
    camera.zoom=pose.zoom;camera.view=pose.view?{...pose.view}:null;camera.updateProjectionMatrix();
    const forward=camera.getWorldDirection(new T.Vector3());
    yaw=Math.atan2(-forward.x,-forward.z);pitch=Math.asin(T.MathUtils.clamp(forward.y,-1,1));
    changed=true;invalidate();
  }
  return {camera,adopt,start,stop,tick,get active(){return active;},get speed(){return speed();},
    setApronStations(value){fieldStations=value;apronStations.hidden=!value;},
    limitMovement(callback){limit=callback;}};
}
