import * as T from 'three';
import {makeEngine} from './engine-model.js';
import {sectionWarmup} from './section-warmup.js';
import {coldSection} from './cold-section.js';
import {conditions,stations,reading,route} from './engine-flow.js';
import {flowLabels} from './flow-labels.js';
import {fanX,axisY,axisZ,axialScale,studyX} from './bypass-duct.js';

const byId=new Map(stations.map(s=>[s.id,s]));
const el=id=>document.getElementById(id);
const rounded=value=>Math.round(value/10)*10;

// At the end of the opening animation its two planes coincide with fixed
// CAD meridians. Most nacelle panels already have edges on those meridians.
// Drop triangles wholly inside the removed quadrant. Unsplit crossing faces
// retain the same GPU clipping as the animated opening and keep all their
// original vertices, UVs, normals and interpolation.
function* fixedSection(object,toMount,cy,cz,vertical,lateral){
  const source=object.geometry,positions=source.attributes.position;
  const matrix=new T.Matrix4().multiplyMatrices(toMount,object.matrixWorld).elements;
  const ys=new Float64Array(positions.count),zs=new Float64Array(positions.count);
  // Resolve round-off at shared CAD seams (less than 0.0001 mm).
  const seam=d=>Math.abs(d)<.000003?0:d;
  for(let k=0;k<positions.count;k++){
    if(k&&k%512===0)yield;
    const x=positions.getX(k),y=positions.getY(k),z=positions.getZ(k);
    ys[k]=seam(-vertical*(matrix[1]*x+matrix[5]*y+matrix[9]*z+matrix[13]-cy));
    zs[k]=seam(-lateral*(matrix[2]*x+matrix[6]*y+matrix[10]*z+matrix[14]-cz));
  }
  const original=source.index?.array,count=original?.length??positions.count,indices=[];
  let boundary=false;
  for(let i=0;i<count;i+=3){
    if(i&&i%1536===0)yield;
    const a=original?original[i]:i,b=original?original[i+1]:i+1,c=original?original[i+2]:i+2;
    const minY=Math.min(ys[a],ys[b],ys[c]),minZ=Math.min(zs[a],zs[b],zs[c]);
    if(minY<0&&minZ<0){
      if(Math.max(ys[a],ys[b],ys[c])<=0&&Math.max(zs[a],zs[b],zs[c])<=0)continue;
      boundary=true;
    }
    indices.push(a,b,c);
  }
  if(indices.length===count)return {geometry:source,boundary};
  const geometry=new T.BufferGeometry();
  // Share complete native vertex buffers with the closed nacelle. Each
  // index view has its own bounds and draw range.
  for(const [key,attr] of Object.entries(source.attributes))geometry.setAttribute(key,attr);
  geometry.setIndex(new T.BufferAttribute(positions.count>65535?new Uint32Array(indices):new Uint16Array(indices),1));
  geometry.boundingBox=source.boundingBox?.clone()??null;geometry.boundingSphere=source.boundingSphere?.clone()??null;
  return {geometry,boundary};
}

// The aircraft uses CAD inches. Register the engine study's fan plane and
// swept radius directly to the installed fan, and its tail to the nozzle plug.
export function mountedSection(viewport,invalidate,shadows,shareMaterials,app){
  let assembly=null,engine=null,playing=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  let touring=false,tourPosition=0,tourTime=0,labels=true,clock=0,opening=0,sectionPoint;
  let vertical=1,lateral=1,quadrant=0,id='fan',condition='cruise',branch='all',reverse=false;
  const clipped=new Map(),assignments=[];
  let settled=false,settling=0,revision=0,preparation,panelSamples,cold,firstPoseAt;
  const warm=sectionWarmup(app),stats={settled:false,settleSlices:0,views:0,releasedViews:0};
  const changed=obj=>app.batches?.changed(obj);
  const planes=[new T.Plane(),new T.Plane()];
  const center=new T.Vector3(),cameraWorld=new T.Vector3(),sight=new T.Vector3();
  const panel=el('engine-controls'),actions=el('engine-actions');
  const host=viewport.parentElement;
  const stationTags=flowLabels(el('flow-tags'),stationId=>{
    id=stationId;touring=false;buttons();readout();
  },{mode:host.querySelector('.mode'),zoom:host.querySelector('.zoom'),actions,walk:el('walk-panel')});
  const callouts=el('duct-callouts'),pins=[...callouts.children];
  const outerAnchor=new T.Vector3(),innerAnchor=new T.Vector3();
  function wallLabels(camera,visible){
    if(visible){
      sectionPoint(studyX(534),1,vertical*Math.PI/2,outerAnchor);
      sectionPoint(studyX(579.7),0,lateral>0?0:Math.PI,innerAnchor);
      for(const v of [outerAnchor,innerAnchor])engine.root.localToWorld(v).project(camera);
      visible=Math.abs(innerAnchor.x-outerAnchor.x)*viewport.clientWidth/2>65;
    }
    callouts.style.display=visible?'block':'none';
    if(!visible)return;
    const w=viewport.clientWidth,h=viewport.clientHeight;
    [outerAnchor,innerAnchor].forEach((v,i)=>{
      const [line,dot,caption]=pins[i].children;
      const x=(.5+.5*v.x)*w,y=(.5-.5*v.y)*h;
      const flip=(outerAnchor.y>innerAnchor.y?-1:1)*(i===0?1:-1);
      const ex=Math.max(68,Math.min(w-68,x+flip*40)),ey=Math.max(23,Math.min(h-65,y+flip*47));
      line.setAttribute('d','M '+x+' '+y+' L '+ex+' '+ey);
      dot.setAttribute('cx',x);dot.setAttribute('cy',y);
      caption.setAttribute('x',ex);caption.setAttribute('y',ey+(flip>0?16:-5));caption.setAttribute('text-anchor','middle');
      pins[i].style.display=Math.abs(v.x)<.99&&Math.abs(v.y)<.99?'':'none';
    });
  }
  const sideButtons=[...document.querySelectorAll('[data-engine-side]')];
  const show=(b,v)=>b.setAttribute('aria-pressed',String(v));
  function centerWorld(target){
    return assembly.localToWorld(target.set(558,axisY,assembly.userData.engineSide*axisZ));
  }
  function faceDirection(camera){
    if(camera.isOrthographicCamera)return camera.getWorldDirection(sight).negate();
    return camera.getWorldPosition(sight).sub(centerWorld(center)).normalize();
  }
  function restoreSurface(){
    revision++;clearTimeout(settling);settling=0;
    for(const entry of assignments){
      const {obj,original,geometry,order,section}=entry;
      obj.material=original;obj.geometry=geometry;obj.renderOrder=order;
      changed(obj);
      if(section&&section.geometry!==geometry){
        // WebGLGeometries deletes every attached GL attribute on disposal.
        // Only the fixed section's EBO is private; the shell owns all VBOs.
        const view=section.geometry;
        for(const name of Object.keys(view.attributes))view.deleteAttribute(name);
        view.dispose();stats.releasedViews++;
      }
    }
    settled=stats.settled=false;
    assignments.length=0;
  }
  function syncCut(original){
    if(original.clippingPlanes===planes)return original;
    let entry=clipped.get(original);
    if(!entry){entry={cut:original.clone(),version:-1};clipped.set(original,entry);}
    const {cut}=entry;
    if(entry.version!==original.version||cut.onBeforeCompile!==original.onBeforeCompile||cut.customProgramCacheKey!==original.customProgramCacheKey){
      cut.copy(original);cut.defines={...original.defines};
      cut.defaultAttributeValues=original.defaultAttributeValues;
      cut.onBeforeCompile=original.onBeforeCompile;cut.customProgramCacheKey=original.customProgramCacheKey;
      cut.clippingPlanes=planes;cut.clipIntersection=true;cut.clipShadows=true;
      entry.version=original.version;cut.needsUpdate=true;
    }else if(cut.map!==original.map){
      const a=cut.map,b=original.map;
      if(Boolean(a)!==Boolean(b)||a?.channel!==b?.channel||a?.colorSpace!==b?.colorSpace)cut.needsUpdate=true;
      cut.map=b;
    }
    if(original.envMap!==undefined){
      if(Boolean(cut.envMap)!==Boolean(original.envMap))cut.needsUpdate=true;
      cut.envMap=original.envMap;cut.envMapIntensity=original.envMapIntensity;
      cut.envMapRotation?.copy(original.envMapRotation);
    }
    return cut;
  }
  function clipSurface(shell,immediateGPU){
    const materials=new Map();
    shell.traverse(obj=>{
      if(!obj.material)return;
      const original=obj.material;
      if(!materials.has(original))materials.set(original,syncCut(original));
      const cut=materials.get(original);
      assignments.push({obj,original,cut,geometry:obj.geometry,order:obj.renderOrder});
      if(immediateGPU){obj.material=cut;changed(obj);}
    });
  }
  function applySection(entry){
    const {obj,original,cut,geometry,section}=entry;
    const keep=branch==='bypass'&&obj.userData.keepInBypass;
    const g=!keep&&section?section.geometry:geometry,m=keep||section&&!section.boundary?original:cut;
    if(obj.geometry!==g||obj.material!==m){obj.geometry=g;obj.material=m;changed(obj);}
  }
  function settleSection(){
    const token=revision;
    function* prepare(){
      const toMount=assembly.matrixWorld.clone().invert(),cz=assembly.userData.engineSide*axisZ;
      const visible=new Set();
      assembly.getObjectByName('nacelle').traverseVisible(o=>visible.add(o));
      for(const entry of assignments){
        const {obj,original,geometry}=entry;
        if(visible.has(obj)&&obj.isMesh&&!obj.isInstancedMesh&&!obj.isSkinnedMesh&&!obj.morphTargetInfluences&&
            !original.transparent&&!Array.isArray(original)&&geometry.drawRange.start===0&&geometry.drawRange.count===Infinity){
          entry.section=yield* fixedSection(obj,toMount,axisY,cz,vertical,lateral);
          if(entry.section.geometry!==geometry)stats.views++;
          if(obj.name==='fan-cowl-skin'||obj.name==='reverser-inner-fixed-structure'||obj.name==='inlet-liner'){
            obj.renderOrder=-2;changed(obj);
          }
        }
        applySection(entry);yield;
      }
    }
    const work=prepare();
    function slice(){
      if(token!==revision)return;
      stats.settleSlices++;
      const end=performance.now()+4;
      do{
        if(work.next().done){settled=stats.settled=true;settling=0;invalidate();return;}
      }while(performance.now()<end);
      settling=setTimeout(slice,0);
    }
    settling=setTimeout(slice,0);
  }
  function ensureEngine(){
    if(!engine){
      engine=makeEngine(shareMaterials);engine.root.userData.batchScope='section-core';
      app.register(engine.root);
    }
    return engine;
  }
  function prepareWarm(doorSamples){
    if(doorSamples&&doorSamples!==panelSamples){panelSamples=doorSamples;app.registerWarmMaterials(panelSamples);}
    // HD promotion and environment changes can call this from a presentation
    // frame. Gather the matching material/layout candidates in another task.
    if(!preparation)preparation=new Promise(resolve=>setTimeout(resolve,0)).then(()=>{
      preparation=null;
      ensureEngine();
      return Promise.all([app.picker.prepareBranch(engine.root),
        warm.prepare(app.assemblies.filter(part=>part.id==='engine').map(p=>p.group),engine.root,syncCut,panelSamples)]);
    });
    return preparation;
  }
  function syncFinish(){
    // A closed shell has no cut uniforms on screen. Refresh those pooled
    // variants in idle preparation; an open mount must track its live finish.
    if(assembly)for(const original of clipped.keys())syncCut(original);
    if(engine)prepareWarm();
  }
  function configure(){
    if(!engine)return;
    for(const [name,flow] of Object.entries(engine.flows)){
      flow.group.visible=(branch==='all'||name===branch)&&(!reverse||(name==='core'&&el('reverse-flow').getAttribute('aria-pressed')==='true'));
      flow.configure(reverse?'ground':condition);
    }
    if(!cold)for(const entry of assignments)if(entry.obj.userData.keepInBypass)applySection(entry);
    engine.select(byId.get(id));engine.beacon.visible=labels&&!reverse;
  }
  function readout(){
    const s=byId.get(id),v=reading(s,condition),value=rounded(v.kmh)+' km/h · M '+v.mach.toFixed(2);
    el('flow-value').textContent=value;
    stationTags.configure(condition,branch,id,labels&&!reverse);
    el('flow-note').textContent=s.note;
    el('flow-basis').textContent=conditions[condition].detail+' · 当地静温约 '+Math.round(v.temperature)+' K。截面流速为教学估算。';
    el('flow-station').value=id;configure();invalidate();
  }
  function buildList(){
    const ids=route[branch];if(!ids.includes(id))id=ids[2];
    el('flow-station').replaceChildren(...ids.map(k=>new Option(byId.get(k).name,k)));
  }
  function buttons(){
    el('flow-play').textContent=playing?'暂停流动':'播放流动';show(el('flow-play'),playing);
    el('flow-tour').textContent=touring?'停止演示':'逐站演示';show(el('flow-tour'),touring);
    show(el('flow-label'),labels);
    show(el('engine-bypass'),branch==='bypass');
  }
  function close(){
    if(!assembly)return;
    cold?.dispose();cold=null;stats.cold=false;
    assembly.userData.exhaust.setCut(-1);
    assembly.getObjectByName('installed-fan').visible=true;
    assembly.getObjectByName('nacelle-cut-faces').children.forEach(face=>face.visible=false);
    stationTags.setOccluders();app.picker.detachBranch(engine.root);
    engine.root.removeFromParent();restoreSurface();app.picker.boundsChanged(assembly);assembly=null;touring=false;
    actions.hidden=panel.hidden=true;stationTags.hide();
    callouts.style.display='none';
    viewport.parentElement.classList.remove('section-open');delete viewport.dataset.engineSide;
    sideButtons.forEach(b=>show(b,false));shadows();invalidate();
  }
  function open(mount,camera,requestedAt=performance.now()){
    close();assembly=mount;
    ensureEngine();
    const side=mount.userData.engineSide,dir=faceDirection(camera);
    lateral=Math.abs(dir.z)<1e-6?side:Math.sign(dir.z);
    vertical=dir.y< -1e-6?-1:1;
    engine.root.position.set(fanX+1.42*axialScale,axisY,side*axisZ);
    engine.root.scale.setScalar(axialScale);
    quadrant=vertical>0?(lateral>0?0:1):(lateral>0?3:2);
    sectionPoint=mount.userData.sampleDuct;
    engine.setCut(quadrant,sectionPoint);
    mount.add(engine.root);app.batches?.register(engine.root,true);
    app.picker.attachBranch(engine.root);app.picker.boundsChanged(mount);
    const instant=window.__NG_VERIFY__||new URLSearchParams(location.search).get('capture')==='1'||matchMedia('(prefers-reduced-motion: reduce)').matches;
    const direct=instant||warm.stats.complete;
    clipSurface(mount.getObjectByName('nacelle'),direct);
    if(!direct){cold=coldSection(assignments,engine.root,app.renderer,changed,app,warm.prime);stats.cold=true;firstPoseAt=requestedAt;}
    stationTags.setOccluders(mount);
    planes[0].normal.set(0,-vertical,0);planes[1].normal.set(0,0,-lateral);
    opening=instant?1:0;
    actions.hidden=panel.hidden=false;viewport.parentElement.classList.add('section-open');
    viewport.dataset.engineSide=String(side);
    el('engine-active').textContent=side===1?'1 号左发 · 1/4 剖面':'2 号右发 · 1/4 剖面';
    sideButtons.forEach(b=>show(b,Number(b.dataset.engineSide)===side));
    buildList();buttons();readout();shadows();
  }
  function update(delta,elapsed,camera){
    if(!assembly)return false;
    if(touring){
      tourTime+=elapsed;
      if(tourTime>=4.8){
        tourTime=0;const sequence=branch==='all'?[...route.bypass,...route.core.slice(2)]:route[branch];
        if(++tourPosition>=sequence.length){touring=false;buttons()}else{id=sequence[tourPosition];readout()}
      }
    }
    centerWorld(center);
    if(opening<1){
      if(cold&&firstPoseAt!==undefined){
        delta=Math.max(delta,Math.max(0,Math.min(1/30,(performance.now()-firstPoseAt)/1000)));
        firstPoseAt=undefined;
      }
      opening=Math.min(1,opening+delta*3.4);
      stationTags.invalidate();
      if(opening===1)shadows();
    }
    stats.opening=opening;
    if(cold){
      const t=performance.now();
      const complete=cold.step(center.y,center.z,vertical,lateral,1.30*(1-opening)**2,branch==='bypass');
      stats.coldStepMs=performance.now()-t;stats.coldStepMaxMs=Math.max(stats.coldStepMaxMs||0,stats.coldStepMs);
      if(opening===1&&complete)settled=stats.settled=true;
      if(!complete)invalidate();
    }
    const cutFaces=assembly.getObjectByName('nacelle-cut-faces').children;
    if(opening===1){
      if(!cold&&!settled&&!settling)settleSection();
      cutFaces[lateral>0?0:2].visible=true;
      cutFaces[vertical>0?1:3].visible=true;
      assembly.userData.exhaust.setCut(branch==='bypass'?-1:quadrant);
    }
    planes[0].constant=vertical*center.y;
    planes[1].constant=lateral*center.z+1.30*(1-opening)**2;
    if(playing)clock+=delta;engine.tick(clock);
    assembly.userData.lastRotor.rotation.x=-clock*.79;
    assembly.getObjectByName('installed-fan').rotation.x=-clock*.79;
    engine.root.updateWorldMatrix(true,false);
    camera.getWorldPosition(cameraWorld);
    engine.beacon.lookAt(cameraWorld);
    stationTags.update(engine,camera);
    const dir=faceDirection(camera);
    wallLabels(camera,!reverse&&labels&&branch==='bypass'&&(vertical*dir.y>0||lateral*dir.z>0));
    return playing||touring||opening<1;
  }
  el('flow-condition').onchange=e=>{condition=e.target.value;readout()};
  function chooseRoute(value){
    branch=value;touring=false;el('flow-route').value=branch;
    if(branch==='bypass')id='bypass';
    buildList();buttons();readout();viewport.dispatchEvent(new Event('flow-route-change'));
  }
  el('flow-route').onchange=e=>chooseRoute(e.target.value);
  el('engine-bypass').onclick=()=>chooseRoute(branch==='bypass'?'all':'bypass');
  el('flow-station').onchange=e=>{id=e.target.value;touring=false;buttons();readout()};
  el('engine-next').onclick=()=>{
    const ids=route[branch];id=ids[(ids.indexOf(id)+1)%ids.length];touring=false;buttons();readout();
  };
  el('flow-label').onclick=()=>{
    labels=!labels;if(!labels)callouts.style.display='none';
    buttons();readout();
  };
  el('flow-play').onclick=()=>{playing=!playing;if(!playing)touring=false;buttons();invalidate()};
  el('flow-tour').onclick=()=>{
    touring=!touring;tourTime=0;tourPosition=0;if(touring){playing=true;id=route[branch][0];readout()}buttons();invalidate();
  };
  function setReverse(on){
    reverse=on;touring=false;
    const field=el('flow-condition');field.disabled=on;
    field.querySelector('[value="ground"]').textContent=on?'地面反推':'地面静止';
    field.value=on?'ground':condition;
    if(assembly){buttons();readout()}
  }
  el('reverse-flow').addEventListener('reverse-flow-change',configure);
  function dispose(){close();warm.dispose();panelSamples?.userData.disposeSamples?.();for(const {cut} of clipped.values())cut.dispose();clipped.clear();}
  return {open,close,update,syncFinish,centerWorld,setReverse,prepareWarm,beforePresent:warm.beforePresent,afterPresent:warm.afterPresent,dispose,stats,warmStats:warm.stats,get active(){return assembly},
    get route(){return branch},get playing(){return playing},get bypassOnly(){return branch==='bypass'}};
}
