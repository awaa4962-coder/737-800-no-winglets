import * as T from 'three';
import {travel} from './motion.js';
import {OrbitControls} from './vendor/OrbitControls.js';
import {parts, walkClear} from './aircraft.js';
import {groundWalk} from './walk.js';
import {photoViews as photos} from './ata-catalog.js';
import {el,pressed,isVisible} from './viewer-dom.js';
import {tagged} from './picking-highlight.js';
import {closeShellPopup} from './ui-shell.js';

const V = (x,y,z) => new T.Vector3(x,y,z);
const directions = {iso:V(-.98,.51,1.18), side:V(0,0,1), front:V(-1,0,0), top:V(0,1,0)};

// Keep the initial silhouette for framing even when assemblies subsequently
// move apart. A box which cannot beat the current extremum needs no vertex
// samples. Sample the remaining meshes to estimate the projected bounds.
function framingSupport(root) {
  const meshes=[],point=new T.Vector3(),cache=new Map();
  root.traverseVisible(mesh=>{
    if(!mesh.isMesh||mesh.isInstancedMesh)return;
    const geometry=mesh.geometry;
    if(!geometry.boundingBox)geometry.computeBoundingBox();
    meshes.push({positions:geometry.attributes.position,box:geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld),
      transform:mesh.matrixWorld.clone()});
  });
  return function maximum(axis){
    const key=axis.toArray().join(',');
    if(cache.has(key))return cache.get(key);
    const {x,y,z}=axis;
    let highest=-Infinity;
    for(const {positions,box,transform} of meshes){
      const limit=x*(x>=0?box.max.x:box.min.x)+y*(y>=0?box.max.y:box.min.y)+z*(z>=0?box.max.z:box.min.z);
      if(limit<=highest)continue;
      const step=Math.max(1,Math.floor(positions.count/1200));
      for(let i=0;i<positions.count;i+=step){
        point.fromBufferAttribute(positions,i).applyMatrix4(transform);
        highest=Math.max(highest,point.dot(axis));
      }
    }
    // Aspect-dependent perspectives during continuous browser resizes must
    // not retain an unbounded collection of obsolete camera directions.
    if(cache.size>=64)cache.clear();
    cache.set(key,highest);
    return highest;
  };
}

export function createCameraController(app) {
  const {viewport,params,root,assemblies,renderer,ground,maintenance,engineSection,picker,invalidate}=app;
  const overview=el('part-info').textContent;
  const tr=(zh,en)=>app.training.tr(zh,en);
  const orthographic=new T.OrthographicCamera(-20,20,15,-15,.1,250);
  const perspective=new T.PerspectiveCamera(35,1,.045,300);
  const roomCamera=new T.PerspectiveCamera(62,1,.08,300);
  let camera=orthographic,activePhoto=null;
  const controls=new OrbitControls(camera,renderer.domElement);
  const walker=groundWalk(renderer.domElement,viewport,ground.rotation.z,
    (x,y,z)=>walkClear(x,y,z,app.apron?.active)&&(!app.apron?.active||
      app.apron.vehicles.walkClear(x,y,z,walker.camera.position)),endWalk,invalidate,name=>enterWalk(name));
  controls.minDistance=.45;
  controls.enableDamping=true; controls.dampingFactor=.12;controls.minZoom=.38;controls.maxZoom=16;
  const support=framingSupport(root);
  let view='iso', selected='all', separated=false, fraction=0, verticalSpan=30, aspect=1;
  const engineMounts=assemblies.filter(part=>part.id==='engine').map(part=>part.group);
  let previousPart=null,nearReturn=null,viewingDuct=false,registeredCore=null;
  const transit=new T.PerspectiveCamera(45,1,.03,400);
  const flightGoal=V(0,0,0),axis=V(0,0,0),orientation=new T.Quaternion();
  let ready=false,routing=false,flight=null,lastFlight={active:false,progress:1,reason:'initial'},sectionRequest=0;
  const instant=()=>!ready||app.instantMotion?.();
  function snapshot(c){
    c.updateMatrixWorld();
    const at=c===walker.camera?c.getWorldDirection(V(0,0,0)).multiplyScalar(2).add(c.position):controls.target.clone();
    const radius=Math.max(.03,at.distanceTo(c.position));
    const height=c.isOrthographicCamera?(c.top-c.bottom)/c.zoom:2*radius*Math.tan(T.MathUtils.degToRad(c.fov/2))/c.zoom;
    const v=c.view?.enabled?c.view:null;
    return {at,radius,height,rotation:c.quaternion.clone(),up:c.up.clone(),
      x:v?v.offsetX/v.fullWidth:0,y:v?v.offsetY/v.fullHeight:0};
  }
  function applyFlight(){
    const {from,to,tween}=flight,t=tween.value;
    flightGoal.lerpVectors(from.at,to.at,t);
    orientation.slerpQuaternions(from.rotation,to.rotation,t);
    axis.set(0,0,1).applyQuaternion(orientation);
    const radius=Math.exp(T.MathUtils.lerp(Math.log(from.radius),Math.log(to.radius),t));
    const height=Math.exp(T.MathUtils.lerp(Math.log(from.height),Math.log(to.height),t));
    transit.position.copy(flightGoal).addScaledVector(axis,radius);
    transit.quaternion.copy(orientation);transit.up.set(0,1,0).applyQuaternion(orientation);
    transit.fov=T.MathUtils.radToDeg(2*Math.atan(height/(2*radius)));transit.aspect=aspect;
    const x=T.MathUtils.lerp(from.x,to.x,t),y=T.MathUtils.lerp(from.y,to.y,t);
    if(x||y)transit.setViewOffset(aspect,1,x*aspect,y,aspect,1);
    else if(transit.view?.enabled)transit.clearViewOffset();
    transit.updateProjectionMatrix();transit.updateMatrixWorld();controls.target.copy(flightGoal);
  }
  function finishFlight(){
    if(!flight)return;
    const end=flight;
    flight=null;camera=end.destination;controls.object=camera;controls.target.copy(end.to.at);
    if(!walker.active)controls.update();
    lastFlight={active:false,progress:1,reason:end.reason};
  }
  function interrupt(){
    if(!flight)return;
    const {reason,tween}=flight;flight=null;
    if(walker.active){walker.adopt(transit);camera=walker.camera;controls.object=camera;}
    else{
      // Keep the displayed intermediate projection and angular scale as the
      // new orbit pose, so releasing a scripted view never snaps to its goal.
      perspective.copy(transit);camera=perspective;controls.object=camera;
      controls.target.copy(flightGoal);controls.update();
      view='free';activePhoto=null;pressed('view','');pressed('photo','');delete viewport.dataset.photo;
    }
    lastFlight={active:false,progress:tween.value,reason:'interrupted-'+reason};invalidate();
  }
  function transition(reason,action,duration=.62){
    if(routing||instant()){if(flight)finishFlight();action();return;}
    const from=snapshot(camera);
    if(flight)finishFlight();
    routing=true;try{action();}finally{routing=false;}
    const to=snapshot(camera);
    if(from.at.distanceToSquared(to.at)<1e-10&&Math.abs(from.height-to.height)<1e-6&&
       from.rotation.angleTo(to.rotation)<1e-6&&Math.abs(from.radius-to.radius)<1e-6)return;
    const tween=travel(0,duration);tween.set(1);
    flight={from,to,tween,reason,destination:camera};camera=transit;controls.object=transit;
    applyFlight();app.beginMotion?.();invalidate();
  }
  function intro(){
    ready=true;
    if(instant()||walker.active||activePhoto||flight)return;
    const c=camera,base=c.position.clone(),size=c.zoom;
    c.position.lerp(controls.target,-.025);c.zoom*=.978;c.updateProjectionMatrix();
    transition('intro',()=>{c.position.copy(base);c.zoom=size;c.updateProjectionMatrix();controls.update();},.45);
  }
  for(const event of ['pointerdown','wheel','touchstart'])renderer.domElement.addEventListener(event,interrupt,{capture:true,passive:true});
  document.addEventListener('keydown',e=>{if(['KeyW','KeyA','KeyS','KeyD','KeyC','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))interrupt();},true);
  function nearCaption(){
    el('engine-near').textContent=engineSection.bypassOnly&&!viewingDuct?'侧看外涵道':nearReturn?'返回原视角':'近看这台';
  }
  viewport.addEventListener('flow-route-change',nearCaption);
  function restoreNear(){transition('restoreNear',()=>restoreNearNow());}
  function restoreNearNow(){
    if(!nearReturn)return;
    const prior=nearReturn;nearReturn=null;viewingDuct=false;
    camera=prior.camera;camera.copy(prior.pose);controls.object=camera;controls.target.copy(prior.target);
    verticalSpan=prior.span;view=prior.view;activePhoto=prior.photo;
    if(activePhoto)viewport.dataset.photo=activePhoto;else delete viewport.dataset.photo;
    pressed('view',view);pressed('photo',activePhoto);frustum();controls.update();
    nearCaption();
  }
  function closeSection(){
    ++sectionRequest;
    if(!engineSection.active)return;
    engineSection.close();picker.boundsChanged();restoreNear();
    updatePart(previousPart.id);el('part-title').textContent=previousPart.title;el('part-info').textContent=previousPart.note;
    previousPart=null;invalidate();
  }
  function openSection(mount){
    const request=++sectionRequest;
    if(app.engineSection.loaded===false){app.loadSection().then(()=>{if(request===sectionRequest)openSection(mount);});return;}

    app.training.closeMaintenanceCowls();
    if(maintenance.closingCowls){
      maintenance.whenCowlsClosed().then(()=>{if(request===sectionRequest)openSection(mount);});return;
    }
    app.training.selectBench('model');
    if(engineSection.active===mount){closeSection();return}
    if(!engineSection.active){
      previousPart={id:selected,title:el('part-title').textContent,note:el('part-info').textContent};
    }else restoreNear();
    engineSection.open(mount,camera);
    const core=mount.getObjectByName('engine-study-core');
    if(core){
      if(registeredCore!==core){app.register(core);registeredCore=core;}
      else app.batches?.register(core,true);
      picker.register(core);
    }
    picker.boundsChanged();updatePart('engine');
    nearCaption();
    el('part-info').textContent='剖面位于选中的翼下发动机。选取测站查看流速，或点「近看这台」观察叶排与内外涵。';
  }
  el('engine-close').onclick=closeSection;
  function retreat(){
    if(closeShellPopup()||app.apron?.dismissConfirmation())return true;
    if(app.training.inspected)app.training.dismissInspection();
    else if(contextMount)hideEngineMenu();
    else if(app.apron?.input.drop())return true;
    else if(engineSection.active)closeSection();
    else if(walker.active)endWalk();
    else return false;
    return true;
  }
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing)return;
    if(e.repeat){e.preventDefault();return;}
    if(retreat()){e.preventDefault();e.stopImmediatePropagation();}
  },true);
  for(const b of document.querySelectorAll('button[data-engine-side]'))b.onclick=()=>{
    openSection(engineMounts.find(m=>m.userData.engineSide===Number(b.dataset.engineSide)));
  };
  el('engine-near').onclick=()=>transition('engine-near',()=>{
    if(!engineSection.active||walker.active)return;
    const sideLook=engineSection.bypassOnly;
    if(nearReturn&&(!sideLook||viewingDuct)){restoreNear();invalidate();return}
    if(!nearReturn)nearReturn={camera,pose:camera.clone(),target:controls.target.clone(),span:verticalSpan,view,photo:activePhoto};
    const target=engineSection.centerWorld(new T.Vector3());
    const dir=camera.isOrthographicCamera?camera.getWorldDirection(new T.Vector3()).negate():camera.position.clone().sub(target).normalize();
    if(sideLook)dir.set(.23,-.22,engineSection.active.userData.engineSide).normalize();
    camera=roomCamera;controls.object=camera;camera.zoom=1;camera.up.set(0,1,0);
    const halfWidth=sideLook?2.75:3.45;
    const distance=Math.max(sideLook?3.6:6.1,halfWidth/(Math.tan(T.MathUtils.degToRad(camera.fov/2))*aspect));
    camera.position.copy(target).addScaledVector(dir,distance);controls.target.copy(target);view='free';activePhoto=null;
    delete viewport.dataset.photo;pressed('view','');pressed('photo','');frustum();controls.update();
    if(sideLook)engineSection.open(engineSection.active,camera);
    viewingDuct=sideLook;nearCaption();invalidate();
  });
  function frustum(){
    if(camera.isPerspectiveCamera){camera.aspect=aspect;camera.updateProjectionMatrix();return;}
    camera.left=-verticalSpan*aspect/2; camera.right=-camera.left;
    camera.top=verticalSpan/2;camera.bottom=-camera.top;camera.updateProjectionMatrix();
  }
  function frame(){
    const direction=(view==='iso'&&selected==='engine'?V(-1.4,.26,.93):camera===roomCamera?V(-1.26,.095,-1.05):directions[view] || directions.iso).clone().normalize();
    const up=view==='top'?V(0,0,-1):V(0,1,0);
    const right=up.clone().cross(direction).normalize(), vertical=direction.clone().cross(right);
    let center;
    if(selected==='all'){
      const l=-support(right.clone().negate()),r=support(right);
      const b=-support(vertical.clone().negate()),t=support(vertical);
      verticalSpan=Math.max((r-l)/(.86*aspect),(t-b)/.68)*(separated?1.19:1);
      center=right.clone().multiplyScalar((l+r)/2).addScaledVector(vertical,(b+t)/2+.025*verticalSpan);
    }else{
      const part=parts[selected]; center=new T.Vector3(...part.focus);
      verticalSpan=part.size/Math.min(aspect,1.5);
    }
    const tangent=Math.tan(T.MathUtils.degToRad(roomCamera.fov/2));
    let distance=camera===roomCamera?verticalSpan/(2*tangent)*1.12:83;
    if(camera===roomCamera&&selected==='all'){
      // Fit the near nose and wingtip in perspective, including their depth
      // relative to the target, on both narrow and wide screens.
      distance=0;
      for(const [axis,limit] of [[right,.86*aspect],[vertical,.70]]){
        for(const sign of [-1,1]){
          const normal=direction.clone().addScaledVector(axis,sign/(limit*tangent));
          distance=Math.max(distance,support(normal)-center.dot(normal));
        }
      }
    }
    camera.zoom=1;camera.up.copy(up);camera.position.copy(center).addScaledVector(direction,distance);
    controls.target.copy(center);frustum();controls.update();
  }
  function photoFrame(id){
    const shot=photos[id], anchor=root.localToWorld(V(...shot.anchor)), localHeight=shot.height*Math.max(1,shot.aspect/aspect);
    camera=perspective;controls.object=camera;camera.zoom=1;camera.up.set(0,1,0);
    camera.fov=T.MathUtils.radToDeg(2*Math.atan(localHeight/(2*shot.distance)));
    const w=viewport.clientWidth,h=viewport.clientHeight,scale=h*shot.height/localHeight;
    camera.setViewOffset(w,h,(.5-shot.at[0])*shot.aspect*scale,(.5-shot.at[1])*scale,w,h);
    const direction=V(...shot.direction).normalize();
    camera.up.applyAxisAngle(direction,T.MathUtils.degToRad(shot.roll||0));
    camera.position.copy(anchor).addScaledVector(direction,shot.distance*.0254);
    controls.target.copy(anchor);controls.update();
  }
  function selectPhoto(id){transition('selectPhoto',()=>selectPhotoNow(id));}
  function selectPhotoNow(id){
    hideEngineMenu();
    closeSection();
    stopWalk();
    separated=false;fraction=0;place(0);pressed('mode','whole');
    updatePart(photos[id].part);activePhoto=id;view='free';
    app.training.describePhoto(id);
    pressed('photo',id);pressed('view','');updateGroundVisibility();photoFrame(id);
    viewport.dataset.photo=id;
  }
  function updateGroundVisibility(){
    ground.visible=!separated&&view==='iso'&&(selected==='all'||!!engineSection.active);
  }
  function updatePart(id){
    document.body.classList.toggle('surface-inspection',id==='wing'||id==='tail');
    selected=id;pressed('part',id);
    document.querySelector('.viewer-heading').hidden=id!=='all';
    describePart(id);
  }
  function describePart(id){
    el('part-code').textContent=id==='all'?'737 NG':'ATA '+parts[id].ata+' · '+parts[id].en;
    el('part-title').textContent=id==='all'?tr('整机外形','Aircraft exterior'):tr(parts[id].label,parts[id].en);
    el('part-info').textContent=id==='all'?overview:parts[id].note;
  }
  let placedFraction=0;
  function place(f,animation=false){
    if(f===placedFraction)return;
    for(const {group,offset} of assemblies)group.position.copy(offset).multiplyScalar(f);
    placedFraction=f;picker.boundsChanged();if(!animation)app.shadowMotion?.(false);
  }
  function stopWalk(){
    if(!walker.active)return;
    walker.stop();sizeBuffer();controls.enabled=true;delete viewport.dataset.mode;document.body.classList.remove('training-walk');
  }
  function enterWalk(station){transition('enterWalk',()=>enterWalkNow(station));}
  function enterWalkNow(station){
    closeSection();
    hideEngineMenu();
    separated=false;fraction=0;place(0);view='free';activePhoto=null;
    delete viewport.dataset.photo;pressed('photo','');pressed('view','');pressed('mode','walk');
    updatePart('gear');updateGroundVisibility();camera=walker.camera;frustum();
    controls.enabled=false;walker.start(station);sizeBuffer();viewport.dataset.mode='walk';
    el('part-title').textContent='地面漫游';
    el('part-info').textContent='从轮边走近机身，再蹲下抬头观察轮舱。可直接切换站位。';
    invalidate();
  }
  function endWalk(){
    if(!walker.active)return;
    if(app.training.tour?.state.index>=0)app.training.tour.stop();
    closeSection();
    transition('leaveWalk',()=>{
      const eye=walker.camera.position.clone(),direction=walker.camera.getWorldDirection(V(0,0,0));
      const target=eye.clone().addScaledVector(direction,3.5),probe=eye.clone();
      stopWalk();pressed('mode','whole');updatePart('all');view='free';
      camera=perspective;controls.object=camera;controls.target.copy(target);
      camera.clearViewOffset();camera.zoom=1;camera.fov=58;camera.up.set(0,1,0);
      camera.position.copy(eye);
      for(let distance=.2;distance<=1.81;distance+=.2){
        probe.copy(eye).addScaledVector(direction,-distance);
        probe.y=Math.max(probe.y,Math.tan(ground.rotation.z)*probe.x+.18);
        if(!walkClear(probe.x,probe.y,probe.z,app.apron?.active)||
          (app.apron?.active&&!app.apron.vehicles.walkClear(probe.x,probe.y,probe.z,camera.position)))break;
        camera.position.copy(probe);
      }
      updateGroundVisibility();frustum();controls.update();invalidate();
    },.42);
  }
  function snap(v){transition('snap',()=>snapNow(v));}
  function snapNow(v){stopWalk();activePhoto=null;delete viewport.dataset.photo;pressed('photo','');camera=v==='iso'&&app.environment==='hangar'&&!separated?roomCamera:orthographic;controls.object=camera;view=v;pressed('view',v);updateGroundVisibility();frame();}
  function focus(id){
    closeSection();
    separated=false;pressed('mode','whole');updatePart(id);snap('iso');
  }
  for(const b of document.querySelectorAll('button[data-part]'))b.onclick=()=>{
    hideEngineMenu();
    if(b.dataset.part!=='engine'){focus(b.dataset.part);return}
    const near=engineMounts.find(m=>m.userData.engineSide===(camera.position.z>=0?1:-1));
    openSection(engineSection.active||near);
  };
  for(const b of document.querySelectorAll('button[data-photo]'))b.onclick=()=>selectPhoto(b.dataset.photo);
  for(const b of document.querySelectorAll('button[data-view]'))b.onclick=()=>{
    hideEngineMenu();
    closeSection();
    if(walker.active)pressed('mode','whole');
    updatePart('all');snap(b.dataset.view);
  };
  function changeMode(mode){
    hideEngineMenu();
    if(mode==='split'&&app.apron?.active)document.querySelector('[data-environment="studio"]').click();
    closeSection();
    if(mode==='walk'){enterWalk(app.apron?.active?'apron-power':'main');return;}
    if(mode==='whole'&&walker.active){endWalk();return;}
    separated=mode==='split';pressed('mode',mode);
    updatePart('all');snap(view==='free'?'iso':view);
  }
  for(const b of document.querySelectorAll('button[data-mode]'))b.onclick=()=>{
    const mode=b.dataset.mode;
    if(mode==='split'&&app.apron?.active)app.apron.requestModeChange(()=>changeMode(mode));
    else changeMode(mode);
  };
  function zoom(scale){
    interrupt();
    if(walker.active)return;
    if(camera.isPerspectiveCamera){
      const offset=camera.position.clone().sub(controls.target);
      const distance=T.MathUtils.clamp(offset.length()/scale,controls.minDistance,Math.min(controls.maxDistance,camera.far*.85));
      camera.position.copy(controls.target).add(offset.setLength(distance));controls.update();
    }else camera.zoom=T.MathUtils.clamp(camera.zoom*scale,controls.minZoom,controls.maxZoom);
    camera.updateProjectionMatrix();invalidate();
  }
  el('plus').onclick=()=>zoom(1.28);el('minus').onclick=()=>zoom(1/1.28);el('reset').onclick=()=>focus('all');
  const canvas=renderer.domElement,ray=new T.Raycaster(),pointer=new T.Vector2();
  const engineMenu=el('engine-context');
  let contextMount=null,down=null,lastPart=null,hoverTimer=0,hoverPanel=null,mouseX=0,mouseY=0;
  function hideEngineMenu(){contextMount=null;engineMenu.hidden=true;}
  function showEngineMenu(mount){
    contextMount=mount;
    const fan=app.panels.get('fan-cowl-'+(mount.userData.engineSide===1?'left':'right'));
    const open=fan?.target>0,reversing=el('reverse-toggle').getAttribute('aria-pressed')==='true';
    engineMenu.querySelector('[data-engine-command="cowl"]').textContent=open?tr('关闭风扇包皮','Close fan cowl'):tr('打开风扇包皮','Open fan cowl');
    engineMenu.querySelector('[data-engine-command="section"]').textContent=engineSection.active===mount?tr('收起剖视','Close section'):tr('1/4 剖视','Quarter section');
    engineMenu.querySelector('[data-engine-command="reverse"]').textContent=reversing?tr('收起反推','Stow reverser'):tr('展开反推','Deploy reverser');
    engineMenu.dataset.contextSide=String(mount.userData.engineSide);engineMenu.hidden=false;
  }
  engineMenu.addEventListener('click',e=>{
    const command=e.target.closest('[data-engine-command]')?.dataset.engineCommand,mount=contextMount;
    if(!command||!mount)return;
    hideEngineMenu();
    if(command==='section')openSection(mount);
    else app.training.engineCommand(command,mount.userData.engineSide);
  });
  function screenRay(x,y){
    const box=canvas.getBoundingClientRect();
    pointer.set((x-box.left)/box.width*2-1,1-(y-box.top)/box.height*2);
    ray.setFromCamera(pointer,camera);
  }
  function hover(entry){
    if(hoverPanel===entry)return;
    hoverPanel=entry;picker.previewPanel(entry);invalidate();
  }
  function pickedPanel(id,node){
    if(id==='fan-cowl'||id==='core-cowl'){
      const side=tagged(node,'engineSide')?.userData.engineSide;
      if(side)id+='-'+(side===1?'left':'right');
    }
    return app.panels?.get(id);
  }
  function cancelHover(){clearTimeout(hoverTimer);hoverTimer=0;hover(null);}
  // Observe at the window before OrbitControls or the apron captures events.
  // The remaining finger of a pinch is never the start of a fresh click.
  const contacts=new Set(),multiReleases=new WeakSet();
  let wasMulti=false;
  window.addEventListener('pointerdown',e=>{
    if(e.target!==canvas)return;
    contacts.add(e.pointerId);
    if(contacts.size>1){wasMulti=true;down=null;lastPart=null;cancelHover();}
  },true);
  function finishContact(e){
    if(!contacts.delete(e.pointerId))return;
    if(wasMulti)multiReleases.add(e);
    if(!contacts.size)wasMulti=false;
  }
  window.addEventListener('pointerup',finishContact,true);
  window.addEventListener('pointercancel',finishContact,true);
  window.addEventListener('blur',()=>{contacts.clear();wasMulti=false;down=null;lastPart=null;cancelHover();});
  canvas.addEventListener('pointerdown',e=>{
    cancelHover();down=!wasMulti&&e.isPrimary&&e.button===0?[e.clientX,e.clientY]:null;
  });
  canvas.addEventListener('pointermove',e=>{
    if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)down[2]=true;
    if(down||e.buttons||e.pointerType!=='mouse'||flight||app.training?.tour.state.quizActive)return;
    mouseX=e.clientX;mouseY=e.clientY;
    if(!hoverTimer)hoverTimer=setTimeout(()=>{
      hoverTimer=0;screenRay(mouseX,mouseY);
      const marker=app.overlays.pick(ray);
      const node=marker?null:picker.pick(ray);
      hover(pickedPanel(marker||tagged(node,'inspectId')?.userData.inspectId,node)||null);
    },90);
  });
  canvas.addEventListener('pointerleave',cancelHover);
  canvas.addEventListener('pointercancel',()=>{cancelHover();down=null;});
  canvas.addEventListener('pointerup',e=>{
    if(multiReleases.has(e)||e.apronHandled||e.defaultPrevented){down=null;lastPart=null;return;}
    if(!down || !e.isPrimary)return;
    const dragged=down[2]||Math.hypot(e.clientX-down[0],e.clientY-down[1])>4;down=null;
    lastPart=null;
    if(dragged){if(!walker.active){view='free';pressed('view','free');activePhoto=null;delete viewport.dataset.photo;pressed('photo','');}return;}
    hideEngineMenu();
    screenRay(e.clientX,e.clientY);
    const serviceId=app.overlays.pick(ray);
    if(serviceId&&!app.training.tour?.state.quizActive){app.training.inspect(serviceId,null,!walker.active);return;}
    const node=picker.pick(ray);
    const component=tagged(node,'inspectId');
    if(app.training.tour?.state.quizActive){
      const fault=tagged(node,'trainingFault');
      app.training.tour.report(fault?.userData.trainingFault||'normal');
      if(component){picker.mark(component);invalidate();}
      return;
    }
    const part=tagged(node,'part'),id=component?.userData.inspectId;
    const engineShell=part?.userData.part==='engine'&&(!id||id==='fan-cowl'||id==='core-cowl');
    if(component&&!engineShell&&app.training.inspect(pickedPanel(id,component)?.id||id,component))return;
    app.training.dismissInspection();
    if(engineShell){showEngineMenu(part);return;}
    if(part){lastPart=part;describePart(part.userData.part);}
  });
  canvas.addEventListener('dblclick',e=>{
    if(!lastPart||walker.active||e.button!==0||app.training.tour.state.quizActive)return;
    focus(lastPart.userData.part);lastPart=null;
  });
  function resize(){
    if(flight){sizeBuffer();return;}
    sizeBuffer();
    if(activePhoto)photoFrame(activePhoto);else if(view==='free'||engineSection.active)frustum();else frame();
    invalidate();
  }
  function lookFrom(at,offset,closeUp=false,up=[0,1,0],fov=32){transition('lookFrom',()=>lookFromNow(at,offset,closeUp,up,fov));}
  function lookFromNow(at,offset,closeUp=false,up=[0,1,0],fov=32){
    stopWalk();closeSection();separated=false;fraction=0;place(0);pressed('mode','whole');
    activePhoto=null;delete viewport.dataset.photo;pressed('photo','');pressed('view','');
    view='free';camera=closeUp?perspective:roomCamera;controls.object=camera;camera.up.fromArray(up);camera.zoom=1;
    if(closeUp){camera.clearViewOffset();camera.fov=fov;}
    controls.target.fromArray(at);camera.position.copy(controls.target).add(V(...offset));
    document.querySelector('.viewer-heading').hidden=true;updateGroundVisibility();frustum();controls.update();invalidate();
  }
  function locateComponent(id,aim){
    let best,bestDistance=Infinity;
    root.traverse(node=>{
      if(node.userData.inspectId!==id||!isVisible(node))return;
      if(aim){
        const center=new T.Box3().setFromObject(node,true).getCenter(new T.Vector3());
        const distance=center.distanceToSquared(aim);
        if(distance<bestDistance){best=node;bestDistance=distance;}
        return;
      }
      const owner=tagged(node,'engineSide');
      if(!best||owner?.userData.engineSide===maintenance.state.cowlSide)best=node;
    });
    return best;
  }
  function panelCloseUp(entry){
    if(entry.cowlKind){
      const side=entry.engineSide,core=entry.cowlKind==='core-cowl';
      if(core){
        // Stand below the free lower edge. At shoulder height the raised
        // C-duct hides the compressor case behind its own outer skin.
        const aim=root.localToWorld(V(570,756,191.5*side));
        const offset=V(-.26,-.60,.68*side).normalize().multiplyScalar(2.18);
        return {aim,offset,fov:74};
      }
      const aim=root.localToWorld(V(518,763,191.5*side));
      return {aim,offset:V(-.56,-.08,side).normalize().multiplyScalar(5.35),fov:39};
    }
    const owner=entry.frameOutline?.length&&entry.frame?entry.frame:entry.leaf;
    const points=owner===entry.frame?entry.frameOutline:entry.outline;
    if(!owner||!points?.length)return null;
    owner.updateWorldMatrix(true,false);
    const world=points.map(point=>point.clone().applyMatrix4(owner.matrixWorld));
    const box=new T.Box3().setFromPoints(world),aim=box.getCenter(V()),size=box.getSize(V());
    const sign=Math.sign(aim.z)||1,id=entry.id;
    // On the belly there is less than a camera length of ground clearance.
    // Fit the aperture in a wider lens from the available height. Moving a
    // long-lens camera sideways here would aim into the open leaf or sill.
    if(id.startsWith('ram-air-')){
      const eye=V(-.943,-.194,.269*sign);
      return {aim:root.localToWorld(V(476.5,755.85,51.52*sign)),offset:eye.multiplyScalar(1.18),fov:48};
    }
    if(entry.region==='belly'||['lavatory-service','potable-water'].includes(id)){
      const pack=id.startsWith('pack-');
      const direction=id==='lavatory-service'?V(0,-.912,.410):
        id==='potable-water'?V(.282,-.941,-.188):V(pack ? .025 : .10,-1,sign*(pack ? .14 : .20)).normalize();
      // Both sets of placards read in the forward-to-aft direction.
      // A spanwise up-vector also keeps long PACK apertures horizontal.
      const up=[0,0,1];
      const slope=Math.tan(ground.rotation.z),floor=ground.position.y+slope*(aim.x-ground.position.x);
      const clearance=(aim.y-floor-.075)/(-direction.y+slope*direction.x);
      const distance=Math.min(clearance,Math.max(.70,size.length()*.72));
      const offset=direction.clone().multiplyScalar(distance),eye=aim.clone().add(offset);
      const right=V(...up).cross(direction).normalize(),vertical=direction.clone().cross(right);
      let tangent=0;
      for(const point of world){
        const relative=point.clone().sub(eye),depth=-relative.dot(direction);
        if(depth>0)tangent=Math.max(tangent,Math.abs(relative.dot(right))/(depth*aspect*.86),Math.abs(relative.dot(vertical))/(depth*.67));
      }
      const fov=T.MathUtils.clamp(T.MathUtils.radToDeg(2*Math.atan(tangent)),38,112);
      return {aim,offset,up,fov};
    }
    let direction=V(-.22,-.10,sign),span=size.length(),up;
    if(id==='radome'){direction.set(-.8,.06,.72);aim.y+=span*.11;span*=1.32;}
    else if(id.startsWith('door-')){direction.set(-.18,.03,sign);aim.x-=size.x*.32;span*=1.30;}
    else if(id.startsWith('exit-')){direction.set(.14,.38,sign);aim.y+=size.y*.30;span*=1.22;}
    else if(id==='pressure-refuel'){direction.set(-.05,-1,.02);up=[-1,0,0];}
    else if(id.startsWith('cargo-'))direction.set(-.32,.065,sign);
    else if(id==='apu-inlet'){
      // The inward-opening door is hinged at its aft edge. Sight along
      // the forward lip to see both the ramp and the shaded inlet throat.
      return {aim:root.localToWorld(V(1227.56,828.26,-46.49)),offset:V(.781,-.423,-.459).multiplyScalar(1.34),fov:40};
    }
    else if(id==='outflow-valve')direction.set(.13,-.48,sign);
    const fov=32*Math.PI/180;
    const distance=Math.max(.82,.66*span/(Math.tan(fov/2)*Math.min(1,aspect)));
    const offset=direction.normalize().multiplyScalar(distance);
    const floor=ground.position.y+Math.tan(ground.rotation.z)*(aim.x+offset.x-ground.position.x);
    const dy=Math.max(offset.y,floor+.20-aim.y);
    if(dy!==offset.y){
      // A shallow oblique ray preserves framing where a straight-down view
      // would require an eye below the apron.
      const ratio=Math.sqrt(Math.max(0,distance*distance-dy*dy))/(Math.hypot(offset.x,offset.z)||1);
      offset.x*=ratio;offset.z*=ratio;offset.y=dy;
    }
    return {aim,offset,up};
  }
  function componentCloseUp(id,requestedSide=maintenance.state.cowlSide,requestedFuel=maintenance.state.fuelOpen){
    const cowlAxis=191.5*requestedSide;
    let at,dir,distance,up;
    switch(id){
      case 'brake-wear-pin': {
        const side=maintenance.state.faults.includes(id)?-1:(camera.position.z>0?1:-1);
        at=[713.5,713.2,106.5*side];dir=[1,-.12,.30*side];distance=.52;break;
      }
      case 'steering-bypass-pin': at=[92.1,742.5,9.3];dir=[.87,-.32,-.50];distance=1;break;
      case 'pitot-cover': at=[-10.3,825,35.3];dir=[-.20,.12,1];distance=1.05;break;
      case 'pressure-refuel':
        if(!requestedFuel)return null;
        at=[687,807,-303];dir=[-.05,-1,.02];up=[-1,0,0];distance=1.40;break;
      case 'fan-cowl':
        if(!requestedSide)return null;
        at=[517,761,cowlAxis];dir=[-1,-.10,-requestedSide*.07];distance=6.6;break;
      // Both engines carry identical accessories: translate their centerline,
      // retaining the same physical side and local viewing direction.
      case 'agb':
      case 'idg': at=[517,742,cowlAxis+31.5];dir=[.12,-.50,.85];distance=1.10;break;
      case 'oil-tank': at=[521,751.5,cowlAxis-37.4];dir=[.1,-.55,-.83];distance=1.10;break;
      default: return null;
    }
    return {aim:root.localToWorld(V(...at)),offset:V(...dir).normalize().multiplyScalar(distance),up};
  }
  function walkToStation(pose,hintId){
    if(hintId&&!pose.featureTarget){
      let fitting;
      root.traverse(node=>{if(!fitting&&node.userData.trainingFault===hintId&&isVisible(node))fitting=node;});
      if(fitting){
        const box=new T.Box3().setFromObject(fitting,true);
        if(!box.isEmpty())pose={...pose,look:box.getCenter(new T.Vector3()).toArray()};
      }
    }
    if(hintId&&walker.camera.zoom!==1)el('walk-magnify').click();
    enterWalk(pose);
  }

  function setEnvironmentView(value){transition('setEnvironmentView',()=>setEnvironmentViewNow(value));}
  function setEnvironmentViewNow(value){
    if(view==='iso')snap('iso');
    else if(!walker.active&&view==='free'&&!activePhoto&&!separated&&camera!==perspective){
      const next=value==='hangar'?roomCamera:orthographic;
      if(camera!==next){
        const dir=camera.position.clone().sub(controls.target).normalize();
        const tangent=Math.tan(T.MathUtils.degToRad(roomCamera.fov/2));
        const height=camera.isPerspectiveCamera?2*tangent*camera.position.distanceTo(controls.target)/camera.zoom:verticalSpan/camera.zoom;
        next.up.copy(camera.up);next.zoom=1;verticalSpan=height;
        next.position.copy(controls.target).addScaledVector(dir,next===roomCamera?height/(2*tangent):83);
        camera=next;controls.object=camera;frustum();controls.update();
      }
    }
  }
  function sizeBuffer(){
    aspect=app.sizeBuffer();
  }
  function advanceFlight(dt){
    if(!flight)return false;
    flight.tween.step(dt,instant());applyFlight();
    if(!flight.tween.moving)finishFlight();else invalidate();
    return true;
  }
  function tick(elapsed,delta) {
    let changed=false;
    const goal=separated?1:0;
    if(fraction!==goal){
      // Keep assembly transforms on the same bounded clock as their shadows.
      fraction=instant()?goal:T.MathUtils.damp(fraction,goal,8,Math.min(delta,1/30));
      if(Math.abs(goal-fraction)<.0002)fraction=goal;
      place(fraction,true);app.shadowMotion?.(fraction!==goal);invalidate();
    }
    if(advanceFlight(delta))changed=true;
    else if(walker.active){if(walker.tick(elapsed/1000))changed=true;}else controls.update();
    // Long-lens inspections still need to resolve millimetres between the
    // glazing and the skin. Restore a short near clip as the observer moves in.
    if(camera===perspective){
      const near=T.MathUtils.clamp(camera.position.distanceTo(controls.target)*.012,.03,1.25);
      if(Math.abs(camera.near-near)>.002){camera.near=near;camera.updateProjectionMatrix();changed=true;}
    }
    return changed;
  }
  function start() {
    new ResizeObserver(resize).observe(viewport);
    resize();
    if(Object.hasOwn(photos,params.get('photo')))selectPhoto(params.get('photo'));
    if(['wingUpper','wingLower','tailControls'].includes(activePhoto)&&innerWidth>640){
      document.querySelector('.flight-controls').scrollIntoView({block:'nearest'});
    }
    if(activePhoto==='reverser'&&innerWidth>640)document.querySelector('.engine-lab').scrollIntoView({block:'center'});
    controls.addEventListener('change',invalidate);
  }
  return {
    start,intro,tick,advanceFlight,selectPhoto,get flight(){return flight?{active:true,progress:flight.tween.value,reason:flight.reason}:lastFlight;},lookFrom,locateComponent,componentCloseUp,panelCloseUp,enterWalk,endWalk,walkToStation,
    setEnvironmentView,closeSection,openSection,walker,controls,
    get camera(){return camera},get photo(){return activePhoto},get view(){return view},
    get selected(){return selected},get separated(){return separated}
  };
}
