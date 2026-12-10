import * as T from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';
import {makeEngine} from './engine-model.js';
import {studyHousing} from './engine-housing.js';
import {createMaterialPool} from './model-geometry.js';
import {flowLabels} from './flow-labels.js';
import {conditions,stations,reading,route} from './engine-flow.js';
import {reverseDemo} from './thrust-reverser.js';

import {initUIShell} from './ui-shell.js';

initUIShell();
const el=id=>document.getElementById(id),pressed=(b,state)=>b.setAttribute('aria-pressed',String(state));
const rounded=v=>String(Math.round(v/10)*10);
const keyForId=new Map(stations.map(s=>[s.id,s]));
let key='cruise',branch='all',selected='fan',cut=true,cutQuadrant=0,labels=true;
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const still=()=>Boolean(reducedMotion.matches||window.__NG_VERIFY__||new URLSearchParams(location.search).get('capture')==='1');
let playing=!still(),touring=false,tourIndex=0,tourTime=0,time=0,dirty=true;
let renderer,scene,camera,engine,housing,orbit,environment,sceneWidth=0,sceneHeight=0,frameId=0,lastFrame=0;
const housingOutline=[];
const stationTags=flowLabels(el('flow-tags'),id=>{stopTour();selectStation(id)});
const reverse=reverseDemo(invalidate,on=>{
  document.body.classList.toggle('reversing',on);el('condition').disabled=on;el('condition').value=on?'ground':key;
  el('condition').querySelector('[value="ground"]').textContent=on?'地面反推':'地面静止';
  stopTour();updateReadout();
});
function invalidate(){dirty=true;if(!document.hidden&&!frameId)frameId=requestAnimationFrame(frame)}
function station(){return keyForId.get(selected)}
function currentRoute(){return route[branch]}
function tourRoute(){return branch==='all'?[...route.bypass,...route.core.slice(2)]:currentRoute()}
function configureScene(){
  if(!engine)return;
  const quadrant=cut?cutQuadrant:-1;
  if(engine.root.userData.cutQuadrant!==quadrant)engine.setCut(quadrant,housing.sample);
  engine.select(station());housing.setSection(cut,branch==='bypass',cutQuadrant);
  for(const [name,flow] of Object.entries(engine.flows)){
    flow.group.visible=cut&&(branch==='all'||branch===name)&&(!reverse.active||(name==='core'&&el('reverse-flow').getAttribute('aria-pressed')==='true'));
    flow.configure(reverse.active?'ground':key);
  }
  engine.beacon.visible=!reverse.active&&labels&&(cut||selected==='free');
  stationTags.configure(key,branch,selected,!reverse.active&&labels&&(cut||selected==='free'),!cut);
  invalidate();
}
function drawRows(){
  const items=currentRoute().map(id=>{
    const s=keyForId.get(id),data=reading(s,key);
    const b=document.createElement('button');b.type='button';b.className='row';b.dataset.id=id;
    b.setAttribute('aria-current',String(id===selected));
    const name=document.createElement('span'),speed=document.createElement('b'),mach=document.createElement('em');
    name.textContent=s.name;speed.textContent=rounded(data.kmh);mach.textContent=data.mach.toFixed(2);
    b.setAttribute('aria-label',s.name+'，约 '+speed.textContent+' 千米每小时，马赫 '+mach.textContent);
    b.append(name,speed,mach);return b;
  });
  el('rows').replaceChildren(...items);
}
function updateReadout(){
  const s=station(),v=reading(s,key);
  const stream={common:'共同进气段',core:'内涵 · 核心流',bypass:'外涵 · 旁通流'}[s.stream];
  el('station-line').textContent=stream+' / '+conditions[key].name;
  el('station-name').textContent=s.name;el('station-note').textContent=s.note;
  el('velocity').textContent=rounded(v.kmh);el('mach').textContent='M '+v.mach.toFixed(2);
  el('temperature').textContent=Math.round(v.temperature);el('sonic').textContent='声速约 '+rounded(v.soundSpeed*3.6)+' km/h';
  el('ambient').textContent=reverse.active?'地面反推 · 流线为方向示意':conditions[key].detail;
  const total=s[key][1]??conditions[key].ambient*(1+.2*conditions[key].flightMach**2);
  el('station-input').textContent=s.name+'　'+conditions[key].name+'　M '+v.mach.toFixed(2)+'　总温 '+total.toFixed(1)+' K　γ '+(s.gas?'1.33':'1.40');
  for(const row of el('rows').children)row.setAttribute('aria-current',String(row.dataset.id===selected));
  configureScene();
}
function selectStation(id){selected=id;tourTime=0;updateReadout()}
function advance(delta){
  const ids=currentRoute();selectStation(ids[(ids.indexOf(selected)+ids.length+delta)%ids.length]);
}
function syncPlayback(){
  pressed(el('running'),playing);el('running').textContent=still()?'单步观察':playing?'暂停流动':'播放流动';
  pressed(el('tour'),touring);el('tour').textContent=still()?'下一测站':touring?'停止逐站演示':'逐站演示';invalidate();
}
function stopTour(){touring=false;tourTime=0;syncPlayback()}
el('condition').addEventListener('change',e=>{key=e.target.value;drawRows();updateReadout()});
el('rows').addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(b){stopTour();selectStation(b.dataset.id)}});
el('routes').addEventListener('click',e=>{
  const b=e.target.closest('[data-route]');if(!b)return;branch=b.dataset.route;
  el('routes').querySelectorAll('button').forEach(v=>pressed(v,v===b));
  if(!currentRoute().includes(selected))selected=branch==='bypass'?'bypass':'booster';
  stopTour();drawRows();updateReadout();
});
function openingQuadrant(){
  if(!camera)return 0;
  return camera.position.y>=0?(camera.position.z>=0?0:1):(camera.position.z>=0?3:2);
}
el('cut').onclick=()=>{
  cut=!cut;if(cut)cutQuadrant=openingQuadrant();
  pressed(el('cut'),cut);configureScene();
};
el('reverse-flow').addEventListener('reverse-flow-change',configureScene);
el('labels').onclick=()=>{labels=!labels;pressed(el('labels'),labels);configureScene()};
el('running').onclick=()=>{lastFrame=0;if(still()){time+=1/30;invalidate();return;}playing=!playing;if(!playing)touring=false;syncPlayback()};
el('prev').onclick=()=>{stopTour();advance(-1)};
el('next').onclick=()=>{stopTour();advance(1)};
el('tour').onclick=()=>{lastFrame=0;if(still()){advance(1);return;}touring=!touring;tourTime=0;tourIndex=0;if(touring){if(!cut)cutQuadrant=openingQuadrant();cut=true;pressed(el('cut'),true);playing=true;selectStation(tourRoute()[0])}syncPlayback()};
function studioMap(){
  const w=96,h=48,data=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x/w,v=y/h;
    const light=(u>.13&&u<.36&&v>.48&&v<.78)||(u>.68&&u<.78&&v>.35&&v<.77);
    const level=light?238:30+52*v;const i=(y*w+x)*4;
    data.set([level*.93,level*.97,level,255],i);
  }
  const tx=new T.DataTexture(data,w,h,T.RGBAFormat);tx.mapping=T.EquirectangularReflectionMapping;tx.colorSpace=T.SRGBColorSpace;tx.needsUpdate=true;return tx;
}
function resetCamera(){
  if(!camera||!housing)return;
  const aspect=sceneWidth/Math.max(1,sceneHeight);
  const base=new T.Vector3(-3.6,2.24,6.2).normalize();
  // Fit the actual lip, cowl and plug in perspective. The corners of a box
  // around the long nacelle would leave the section too small for inspection.
  if(!housingOutline.length){
    housing.root.updateWorldMatrix(true,true);
    housing.root.traverse(mesh=>{
      if(!['fan-cowl-skin','inlet-liner','exhaust-plug'].includes(mesh.name))return;
      const pos=mesh.geometry.attributes.position;
      for(let i=0;i<pos.count;i+=3)housingOutline.push(new T.Vector3().fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld));
    });
  }
  new T.Box3().setFromPoints(housingOutline).getCenter(orbit.target);
  const right=new T.Vector3().crossVectors(camera.up,base).normalize(),up=new T.Vector3().crossVectors(base,right);
  const tan=Math.tan(T.MathUtils.degToRad(camera.fov/2)),corner=new T.Vector3();
  let distance=orbit.minDistance;
  for(const point of housingOutline){
    corner.copy(point).sub(orbit.target);
    const clearance=Math.max(Math.abs(corner.dot(right))/(tan*aspect),Math.abs(corner.dot(up))/tan);
    distance=Math.max(distance,corner.dot(base)+clearance*1.10);
  }
  camera.position.copy(base).multiplyScalar(distance).add(orbit.target);
  camera.updateProjectionMatrix();orbit.update();invalidate();
}
el('reset').onclick=resetCamera;
function resize(){
  const {width,height}=el('stage').getBoundingClientRect();if(!width||!height)return;
  const first=sceneWidth===0,previousAspect=sceneWidth/Math.max(1,sceneHeight);
  sceneWidth=width;sceneHeight=height;
  renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();
  if(first||Math.abs(Math.log(camera.aspect/previousAspect))>.55)resetCamera();
  invalidate();
}
function frame(now){
  frameId=0;if(document.hidden)return;
  const dt=lastFrame?Math.min(1/30,Math.max(0,(now-lastFrame)/1000)):0;lastFrame=now;
  if(playing)time+=dt;
  if(touring){
    tourTime+=dt;
    if(tourTime>=4.8){
      const ids=tourRoute();tourIndex++;
      if(tourIndex===ids.length)stopTour();else selectStation(ids[tourIndex]);
    }
  }
  const moving=housing&&reverse.step(dt,[housing.reverser],()=>branch,playing);
  if(engine&&(dirty||playing||moving)){
    engine.tick(time);housing.frontRotor.rotation.x=housing.rotor.rotation.x=-time*.79;engine.beacon.quaternion.copy(camera.quaternion);
    if(dirty)stationTags.update(engine,camera);
    renderer.render(scene,camera);dirty=false;
  }
  if((moving||playing&&(engine||touring))&&!frameId)frameId=requestAnimationFrame(frame);
  if(!frameId)lastFrame=0;
}
reducedMotion.addEventListener('change',()=>{lastFrame=0;if(still()){playing=false;touring=false;}syncPlayback();});
document.addEventListener('visibilitychange',()=>{lastFrame=0;if(document.hidden){cancelAnimationFrame(frameId);frameId=0}else invalidate()});
drawRows();updateReadout();syncPlayback();
const load=window.studyModules;
async function startEngine(){
  load.assembly(.05,'准备发动机图形设备');await load.nextFrame();
  const graphics=load.graphicsContext(el('model'));
  if(!graphics){
    for(const id of ['cut','reset','labels','reverse-toggle','reverse-flow','running'])el(id).disabled=true;
    stationTags.hide();
    return;
  }
  renderer=new T.WebGLRenderer(graphics);
  renderer.localClippingEnabled=true;renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
  renderer.setClearColor(0,0);
  scene=new T.Scene();const generator=new T.PMREMGenerator(renderer),map=studioMap();
  environment=generator.fromEquirectangular(map);scene.environment=environment.texture;generator.dispose();map.dispose();
  camera=new T.PerspectiveCamera(27,1,.025,60);
  orbit=new OrbitControls(camera,el('model'));orbit.enablePan=false;orbit.minDistance=1.8;orbit.maxDistance=20;
  orbit.addEventListener('change',invalidate);
  const fill=new T.HemisphereLight(0xe5f5ff,0x756e65,1.65);scene.add(fill);
  for(const [pos,intensity,color] of [[[-3,5,3],2.6,0xffffff],[[2,1,-4],2.1,0xa6ddff],[[2,-1,3],.9,0xffcb9b]]){
    const light=new T.DirectionalLight(color,intensity);light.position.set(...pos);scene.add(light);
  }
  const shareMaterials=createMaterialPool();
  load.assembly(.30,'装配进气口与外壳');await load.nextFrame();
  housing=studyHousing(shareMaterials);
  load.assembly(.59,'装配核心机与气流测站');await load.nextFrame();
  engine=makeEngine(shareMaterials);engine.setCut(0,housing.sample);
  stationTags.setOccluders(housing.root,engine.root);
  scene.add(housing.root,engine.root);configureScene();
  load.assembly(.88,'准备首帧材质');await load.nextFrame();
  new ResizeObserver(resize).observe(el('stage'));resize();renderer.render(scene,camera);
  await load.finish();
}
startEngine().catch(err=>{
  load.fail(err);console.error(err);stationTags.hide();
  for(const id of ['cut','reset','labels','reverse-toggle','reverse-flow'])el(id).disabled=true;
});
