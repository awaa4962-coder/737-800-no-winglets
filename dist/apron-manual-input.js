import * as T from 'three';

const lines={power:'400 Hz 电源插头',pca:'PCA 空调风管',water:'饮用水接头',bond:'静电搭接夹',fuel:'地井供油管',wing:'翼下加油枪'};
const ports={power:'右前外接电源插座',pca:'机腹 PCA 风口',water:'后机腹加水嘴',bond:'右主起落架搭接柱',fuel:'管线车进油口',wing:'右翼三耳压力接头'};
const doors={power:'external-power',pca:'conditioned-air',water:'potable-water',wing:'pressure-refuel'};
const ids=Object.keys(lines),pitIds=['power','pca','water','fuel'];
const pitNames={power:'电源井',pca:'空调井',water:'饮用水井',fuel:'燃油井'};
const reach=2.4;
const items={};
for(const [type,names] of Object.entries({line:ids,lid:pitIds,panel:Object.values(doors),valve:[0,1,2]})){
  items[type]=Object.fromEntries(names.map(id=>[id,{type,id}]));
}

export function createApronManualInput(app,apron){
  const {nav,renderer,viewport}=app,canvas=renderer.domElement,walker=nav.walker;
  const {manual}=apron.pits,hardware=apron.pits.inspect(),hud=document.createElement('div');
  hud.id='apron-field-hud';hud.hidden=true;
  const hint=document.createElement('span');hint.id='apron-operation-hint';hint.setAttribute('role','status');
  const interact=document.createElement('button');interact.id='apron-interact';interact.type='button';interact.textContent='操作';
  const cancel=document.createElement('button');cancel.id='apron-drop';cancel.type='button';cancel.textContent='放下收回';
  hud.append(hint,interact,cancel);const viewer=viewport.closest('.viewer'),walkPanel=document.getElementById('walk-panel');
  viewer.append(hud);
  const ray=new T.Raycaster(),ndc=new T.Vector2(),plane=new T.Plane(),cameraNormal=new T.Vector3();
  const world=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3(),hand=new T.Vector3(),localHand=new T.Vector3(.28,-.25,-.83);
  const gripFrom=new T.Vector3(),uv0=new T.Vector3(),uv1=new T.Vector3(),direction=new T.Vector3();
  const priorHand=new T.Vector3(),priorEye=new T.Vector3(),priorTarget=new T.Vector3();
  const sphere=new T.Sphere(),hits=[],targets={},pitCenters={};
  const panelKeys=new Map(Object.entries(doors).map(([key,id])=>[id,key]));
  for(const id of pitIds){
    const hole=apron.ports.pitHoles.find(h=>h.id===id);
    pitCenters[id]=new T.Vector3(hole.x,hardware.pitBodies[id].getWorldPosition(world).y+.025,hole.z);
  }
  // Exterior door positions stay valid after their moving leaves swing away.
  for(const id of panelKeys.keys()){
    const entry=app.panels.get(id);
    targets[id]=entry.frame.localToWorld(new T.Box3().setFromPoints(entry.frameOutline).getCenter(new T.Vector3()));
  }
  const stations={};
  function place(name,point,dx,dz,crouch=false){
    stations['apron-'+name]={at:[point.x+dx,point.z+dz],look:point.toArray(),crouch};
  }
  place('power',pitCenters.power,-.78,-1.0);
  place('fuel',pitCenters.fuel,-.85,-1.12);
  place('pca',pitCenters.pca,-.94,1.08,true);
  place('cargo',apron.ports.cargo,-.53,-1.72);
  let active=false,drag=null,press=null,hover=null,previousWalk=false,wasManual=false;
  let selected=false;
  const parkedHand=new T.Vector3(),touches=new Set();
  let multipleTouches=false;
  let nextHover=0,heldAtLimit=false,feedback='',feedbackUntil=0;
  let nearby=null;
  let priorHeld=null,priorDoor=-1,priorBond=-1,priorSupply=-1,priorPaused=false;
  const enabled=()=>active&&apron.state.operationMode==='manual'&&!app.training?.tour?.state.quizActive;
  const editable=()=>document.activeElement?.closest('input,select,textarea,[contenteditable="true"],[role="textbox"]');
  function feedbackMessage(message){
    feedback=message||'';feedbackUntil=performance.now()+2600;
  }
  function setRay(x,y){
    const rect=canvas.getBoundingClientRect();
    ndc.set((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2);
    nav.camera.updateMatrixWorld();ray.setFromCamera(ndc,nav.camera);
  }
  function kind(node){
    for(let o=node;o;o=o.parent){
      if(o.userData.apronValve!==undefined)return items.valve[o.userData.apronValve];
      if(o.userData.apronLine)return items.line[o.userData.apronLine];
      if(o.userData.apronPit)return items.lid[o.userData.apronPit];
      const id=o.userData.inspectId;if(panelKeys.has(id))return items.panel[id];
    }
    return null;
  }
  // The grab radius makes a real connector usable on a touch screen. Any
  // nearer aircraft surface or shut lid still wins the depth test.
  function pick(x,y){
    setRay(x,y);const max=walker.active?reach+.12:Infinity;
    let result=null,best=max;
    for(const id of ids){
      if(!manual.available(id)&&manual.phase(id)!=='locked')continue;
      sphere.center.copy(manual.tip(id));sphere.radius=id==='pca'?.175:.13;
      const hit=ray.ray.intersectSphere(sphere,world);
      if(hit){
        const d=ray.ray.origin.distanceTo(hit);
        if(d<best){result=items.line[id];best=d;}
      }
    }
    for(const id of pitIds){
      hits.length=0;ray.far=best;
      ray.intersectObject(hardware.lids[id],true,hits);
      if(hits.length){best=hits[0].distance;result=items.lid[id];}
    }
    ray.far=best;
    const aircraft=app.picker.pick(ray);
    ray.far=Infinity;
    if(aircraft)return kind(aircraft);
    return result;
  }
  function eligibleNearby(){
    const cam=nav.camera;cam.getWorldDirection(direction);
    let chosen=null,best=Infinity;
    function consider(type,id,point){
      a.copy(point).sub(cam.position);const d=a.length();
      if(d>reach||d<.01)return;
      const facing=a.dot(direction)/d;
      if(facing<.04)return;
      const score=d*.39+(1-facing)*2.45+(type==='lid'&&apron.state.pits[id].lid>.8?.44:0);
      if(score<best){chosen=items[type][id];best=score;}
    }
    for(const id of ids)if(manual.available(id)||manual.phase(id)==='locked')consider('line',id,manual.tip(id));
    for(const id of pitIds)consider('lid',id,pitCenters[id]);
    for(const id of panelKeys.keys())consider('panel',id,targets[id]);
    return chosen;
  }
  function aimPoint(id){
    // A thin panel can be edge-on when open. Its installed frame is always
    // a suitable destination for first-person proximity interaction.
    return manual.target(id);
  }
  function message(item){
    if(!item)return '';
    if(item.type==='line')return manual.phase(item.id)==='locked'
      ?'拔下收回 · '+lines[item.id]:(walker.active?'抓起 · ':'轻点拿起或拖动 · ')+lines[item.id];
    if(item.type==='lid')return (apron.state.pits[item.id].lid>.5?'合上':'掀开')+pitNames[item.id]+'盖';
    if(item.type==='valve')return '切换 '+['MAIN 1','CENTER','MAIN 2'][item.id]+' 活门';
    return (app.panels.get(item.id).target?'关闭':'打开')+app.panels.get(item.id).label;
  }
  function refresh(){
    const held=manual.held,walk=walker.active;
    let text='';
    if(enabled()){
      if(held){
        const suffix=manual.canSnap?(walk?'点击或按 E 插接锁紧':selected?'轻点'+ports[held]+'锁紧':'松手锁紧'):
          heldAtLimit||manual.taut?'软管已达最大长度':manual.targetRing.visible&&apron.state.message?apron.state.message:'目标 · '+ports[held];
        text=(walk||selected?'手持 · ':'拖动 · ')+lines[held]+'　'+suffix;
      }else if(feedback&&performance.now()<feedbackUntil)text=feedback;
      else{
        const pick=walk?(hover||nearby):hover;
        if(pick)text=(walk?'点击或按 E · ':'')+message(pick);
      }
    }
    const destination=walk?walkPanel:viewer;
    if(hud.parentNode!==destination)destination.append(hud);
    if(hint.textContent!==text)hint.textContent=text;
    const inputMode=held?(walk?'walk':selected?'selected':'drag'):'idle';
    if(hud.dataset.input!==inputMode)hud.dataset.input=inputMode;
    hud.hidden=!text;cancel.hidden=!held;
    interact.hidden=walk?!nearby&&!held:!selected||!held;
    const buttonLabel=held?'插接锁紧':walk?'E 交互':'操作';
    if(interact.textContent!==buttonLabel)interact.textContent=buttonLabel;
    interact.disabled=selected&&(!manual.canSnap||apron.state.paused);
    hud.classList.toggle('can-seat',!!held&&manual.canSnap);
    canvas.style.cursor=enabled()&&(held||hover)?held&&!walk&&!selected?'grabbing':hover?.type==='line'?'grab':hover?'pointer':'':'';
  }
  function freeProject(x,y){
    const id=manual.held;if(!id)return;
    setRay(x,y);
    // Screen progress chooses the operating plane's depth. Both endpoints
    // project to their physical world position even in a steep perspective.
    const cam=nav.camera,target=aimPoint(id);
    uv0.copy(gripFrom).project(cam);uv1.copy(target).project(cam);
    const aspect=canvas.clientWidth/canvas.clientHeight||1;
    const dx=(uv1.x-uv0.x)*aspect,dy=uv1.y-uv0.y;
    const px=(ndc.x-uv0.x)*aspect,py=ndc.y-uv0.y;
    const lengthSq=dx*dx+dy*dy;
    const nearTarget=Math.hypot((ndc.x-uv1.x)*aspect,ndc.y-uv1.y)<.045;
    const t=nearTarget?1:T.MathUtils.clamp((px*dx+py*dy)/Math.max(.0001,lengthSq),0,1);
    cam.getWorldDirection(cameraNormal);world.lerpVectors(gripFrom,target,t);
    plane.setFromNormalAndCoplanarPoint(cameraNormal,world);
    if(ray.ray.intersectPlane(plane,world)){
      let snapReach=.85;
      if(world.distanceToSquared(target)<=.85*.85){
        // Ignore the socket and its immediate mounting recess. Solid structure
        // between the viewer and the port prevents mating through the airframe.
        ray.far=Math.max(0,ray.ray.origin.distanceTo(world)-.38);
        if(app.picker.pick(ray))snapReach=0;
        ray.far=Infinity;
      }
      manual.move(world,snapReach);
    }
    app.invalidate();refresh();
  }
  function heldPose(force=false){
    const id=manual.held;
    if(!id||!walker.active)return;
    hand.copy(localHand).applyQuaternion(nav.camera.quaternion).add(nav.camera.position);
    const entry=doors[id]&&app.panels.get(doors[id]);
    const door=entry?entry.value+2*entry.target:0,target=manual.target(id),s=apron.state;
    if(!force&&id===priorHeld&&priorHand.equals(hand)&&priorEye.equals(nav.camera.position)&&
      priorTarget.equals(target)&&priorDoor===door&&priorBond===s.bond&&priorSupply===s.pits.fuel.hose&&priorPaused===s.paused)return;
    priorHeld=id;priorHand.copy(hand);priorEye.copy(nav.camera.position);priorTarget.copy(target);
    priorDoor=door;priorBond=s.bond;priorSupply=s.pits.fuel.hose;priorPaused=s.paused;
    manual.move(hand,reach,nav.camera.position);
  }
  function activate(item){
    if(!item)return false;
    let ok;
    if(item.type==='line'){
      feedback='';heldAtLimit=false;ok=manual.begin(item.id);
      if(manual.held&&walker.active)heldPose(true);
    }else if(item.type==='lid')ok=apron.action('lid',{id:item.id});
    else if(item.type==='panel')ok=apron.action('panel',{id:item.id});
    else if(item.type==='valve')ok=apron.action('valve',{index:item.id,value:!apron.state.fuel.valves[item.id]});
    if(!ok&&apron.state.message)feedbackMessage(apron.state.message);
    app.invalidate();refresh();return true;
  }
  function trySeat(item){
    const held=manual.held;if(!held)return false;
    if(item?.type==='panel'&&item.id===doors[held]&&!app.panels.get(item.id).target)return activate(item);
    if(walker.active)heldPose(true);
    manual.release();feedbackMessage(apron.state.message);
    heldAtLimit=false;hover=null;app.invalidate();refresh();return true;
  }
  // With an explicit destination the fitting stays by its reel while the
  // camera orbits. The existing magnetic-ring and interlock logic still
  // evaluates the actual receiver, just as it does for first-person reach.
  function previewSocket(){
    const id=manual.held;
    if(selected&&id)manual.move(parkedHand,.85,manual.target(id));
  }
  function selectPlug(){
    const id=manual.held;if(!id)return;
    selected=true;parkedHand.copy(manual.tip(id));parkedHand.y+=.22;
    previewSocket();app.invalidate();refresh();
  }
  function isSocketTap(x,y){
    const id=manual.held;if(!id)return false;
    setRay(x,y);
    uv1.copy(manual.target(id)).project(nav.camera);
    if(uv1.z< -1||uv1.z>1)return false;
    // A minimum touch hit area works even where the socket is almost edge-on.
    const dx=(ndc.x-uv1.x)*canvas.clientWidth/2,dy=(ndc.y-uv1.y)*canvas.clientHeight/2;
    if(Math.hypot(dx,dy)>23&&ray.ray.distanceToPoint(manual.target(id))>.185)return false;
    ray.far=Math.max(0,ray.ray.origin.distanceTo(manual.target(id))-.38);
    const blocked=app.picker.pick(ray);ray.far=Infinity;
    return !blocked;
  }
  function connectSelected(){
    if(!selected||!manual.held)return false;
    previewSocket();
    if(manual.canSnap&&!apron.state.paused){
      selected=false;return trySeat(null);
    }
    refresh();return true;
  }
  function endDrag(){
    if(!drag)return;
    const {id,restore}=drag;drag=null;
    nav.controls.enabled=walker.active?false:restore;
    if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  }
  function drop(){
    if(!manual.held&&!drag)return false;
    selected=false;manual.cancel();endDrag();hover=null;heldAtLimit=false;
    feedbackMessage(apron.state.message);app.invalidate();refresh();return true;
  }
  const consume=e=>{e.preventDefault();e.stopImmediatePropagation();};
  const listen=(type,handler)=>canvas.addEventListener(type,handler,{capture:true,passive:false});
  // Keep native OrbitControls pointer bookkeeping intact for taps which begin
  // like orbits. camera-controller ignores a release handled by this module.
  function handleOrbitTap(e){e.apronHandled=true;e.preventDefault();}
  function finishDrag(e){
    const start=drag;
    if(!start)return;
    if(!start.moved&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<=8){
      endDrag();selectPlug();
    }else{
      freeProject(e.clientX,e.clientY);endDrag();trySeat(null);
    }
  }
  function dragTo(e){
    if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>8)drag.moved=true;
    if(drag.moved)freeProject(e.clientX,e.clientY);
  }
  window.addEventListener('pointerdown',e=>{
    if(!enabled()||e.pointerType!=='touch'||e.target!==canvas)return;
    touches.add(e.pointerId);if(touches.size>1){multipleTouches=true;press=null;}
  },true);
  function endTouch(e){
    if(!touches.delete(e.pointerId))return;
    if(multipleTouches)e.apronMulti=true;
    if(!touches.size)multipleTouches=false;
  }
  window.addEventListener('pointerup',endTouch,true);
  window.addEventListener('pointercancel',endTouch,true);
  listen('pointerdown',e=>{
    if(!enabled()||!e.isPrimary||multipleTouches)return;
    if(e.button===2&&manual.held&&!selected){consume(e);drop();return;}
    if(e.button!==0)return;
    feedback='';const hit=pick(e.clientX,e.clientY);hover=hit;
    if(walker.active||selected||e.pointerType==='touch'){
      press={id:e.pointerId,x:e.clientX,y:e.clientY,item:hit,moved:false};
      return;
    }
    if(hit?.type==='line'){
      consume(e);gripFrom.copy(manual.tip(hit.id));activate(hit);
      if(manual.held){
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,restore:nav.controls.enabled};nav.controls.enabled=false;
        canvas.setPointerCapture(e.pointerId);
      }
    }else if(hit){
      consume(e);canvas.setPointerCapture(e.pointerId);press={id:e.pointerId,x:e.clientX,y:e.clientY,item:hit};
    }
  });
  listen('pointermove',e=>{
    if(!enabled()||!e.isPrimary)return;
    if(drag?.id===e.pointerId){consume(e);dragTo(e);return;}
    if(press?.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>8)press.moved=true;
    if(press||e.buttons||walker.active||e.pointerType==='touch')return;
    const now=performance.now();if(now<nextHover)return;nextHover=now+55;
    hover=pick(e.clientX,e.clientY);refresh();
  });
  listen('pointerup',e=>{
    if(!enabled()||!e.isPrimary||e.button!==0||e.apronMulti)return;
    if(drag?.id===e.pointerId){consume(e);finishDrag(e);return;}
    const start=press;press=null;
    if(!start||start.id!==e.pointerId||start.moved||Math.hypot(e.clientX-start.x,e.clientY-start.y)>8)return;
    const hit=pick(e.clientX,e.clientY);
    if(selected&&manual.held){
      handleOrbitTap(e);
      const entry=doors[manual.held]&&app.panels.get(doors[manual.held]);
      const onSocket=isSocketTap(e.clientX,e.clientY);
      if(entry&&!entry.target&&(hit?.id===entry.id||onSocket))activate(items.panel[entry.id]);
      else if(onSocket)connectSelected();
    }else if(walker.active&&manual.held){handleOrbitTap(e);trySeat(hit);}
    else if(hit){
      if(walker.active||e.pointerType==='touch')handleOrbitTap(e);else consume(e);
      activate(hit);
      if(!walker.active&&e.pointerType==='touch'&&hit.type==='line'&&manual.held)selectPlug();
    }
  });
  listen('pointercancel',()=>{press=null;if(drag)drop();});
  // Chromium can transfer capture between the canvas and the viewport while
  // the button is still down. Track the active pointer through that transfer.
  window.addEventListener('pointermove',e=>{
    if(drag?.id===e.pointerId&&e.target!==canvas){consume(e);dragTo(e);}
  },true);
  window.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId||e.target===canvas||e.button!==0)return;
    consume(e);finishDrag(e);
  },true);
  window.addEventListener('pointercancel',e=>{if(drag?.id===e.pointerId)drop();},true);
  listen('pointerleave',()=>{if(!drag){hover=null;refresh();}});
  listen('contextmenu',e=>{if(enabled()&&(manual.held||walker.active)){consume(e);if(!selected)drop();}});
  document.addEventListener('keydown',e=>{
    if(!enabled()||e.repeat||e.altKey||e.ctrlKey||e.metaKey||editable()||document.querySelector('dialog[open]'))return;
    if(e.code==='KeyR'&&manual.held){consume(e);drop();return;}
    if(e.code==='KeyE'&&selected){consume(e);connectSelected();return;}
    if(e.code==='KeyE'&&walker.active){
      consume(e);
      if(manual.held){trySeat(null);return;}
      const box=canvas.getBoundingClientRect(),hit=pick(box.x+box.width/2,box.y+box.height/2);
      activate(hit||eligibleNearby());
    }
  },true);
  walkPanel.addEventListener('click',e=>{if(e.target.closest('[data-station]')&&manual.held)drop();},true);
  interact.onclick=()=>selected?connectSelected():manual.held?trySeat(null):activate(eligibleNearby());
  cancel.onclick=drop;
  window.addEventListener('blur',()=>{if(!selected)drop();});
  function leash(x,y,z){
    const id=manual.held;if(!id)return true;
    // Allow movement back toward the anchor even when the camera has turned
    // and the hand is already outside the payout sphere.
    const source=manual.source(id),max=manual.limit(id),cam=walker.camera;
    a.copy(localHand).applyQuaternion(cam.quaternion);hand.copy(a).add(cam.position);
    b.set(x,y,z).add(a);
    const dist=b.distanceToSquared(source);heldAtLimit=dist>max*max&&dist>hand.distanceToSquared(source);
    return !heldAtLimit;
  }
  function reset(){
    if(manual.held||drag)drop();selected=false;touches.clear();multipleTouches=false;
    press=null;hover=null;nearby=null;priorHeld=null;feedback='';heldAtLimit=false;refresh();
  }
  function update(){
    if(!enabled()){
      if(wasManual){reset();wasManual=false;}return;
    }
    wasManual=true;
    if(!manual.held)selected=false;
    if(previousWalk!==walker.active){reset();previousWalk=walker.active;}
    if(walker.active){
      hover=null;
      if(!manual.held)nearby=eligibleNearby();
    }
    refresh();
  }
  function setActive(on){
    active=on;walker.setApronStations(on?stations:null);walker.limitMovement(on?leash:null);
    if(!on)reset();else update();
  }
  function beforeHoses(){
    if(!enabled()||!manual.held)return;
    if(walker.active)heldPose();else if(selected)previewSocket();
  }
  return {setActive,update,reset,beforeHoses,drop};
}
