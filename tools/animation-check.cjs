const fs=require('node:fs');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

// Observe transforms after each real render. All transitions start through the
// same buttons as in the lesson except the controlled clearance sweep below.
async function armRecorder(){
  const T=await import('three'),q=window.inspection,app=q.scene.userData.lessonApp;
  const fans=app.root.getObjectsByProperty('name','installed-fan');
  const engines=app.assemblies.filter(a=>a.id==='engine').map(a=>a.group);
  const measure=window.motionAudit={app,frames:[],phase:null};
  const p=new T.Vector3(),pin=new T.Vector3();
  let instruments, lamps, travelling;
  function endGap(strut){
    const [shaft,barrel,a,b]=strut.children;
    if(!b||!strut.visible)return 0;
    function eyeGap(part,tip,eye){
      p.set(0,tip,0);part.localToWorld(p);eye.getWorldPosition(pin);return p.distanceTo(pin);
    }
    const base=eyeGap(barrel,-.5,a),tip=eyeGap(shaft,.5,b);
    barrel.localToWorld(p.set(0,.5,0));shaft.localToWorld(pin.set(0,-.5,0));
    return Math.max(base,tip,p.distanceTo(pin));
  }
  let phaseStart=performance.now();
  const start=measure.start=phase=>{measure.phase=phase;phaseStart=performance.now();measure.frames=[];};
  start(null);
  const prev=q.scene.onAfterRender;
  q.scene.onAfterRender=function(...args){
    prev.apply(this,args);
    if(!measure.phase)return;
    const m=app.maintenance.motion, engine=engines.find(e=>e.userData.engineSide===-1);
    const cowl=engine.userData.fanCowls;
    const progress=app.nav.flight;
    instruments??=engine.getObjectByName('fan-case-accessories');
    if(measure.phase==='fuel'&&!lamps?.length){
      lamps=new Set();app.root.getObjectByName('refuel-recess')?.traverse(o=>{
        if(o.material?.name==='Refueling valve indicator')lamps.add(o.material);
      });lamps=[...lamps];
    }
    if((measure.phase==='parked'||measure.phase==='unpark')&&!travelling?.length){
      travelling=[];app.root.traverse(o=>{if(o.userData.travelOffset)travelling.push(o);});
    }
    const outer=cowl.leaves[0].quaternion.angleTo(new T.Quaternion());
    const records=measure.frames;
    const metrics=app.scene.userData.renderMetrics,draw=q.renderer.info.render;
    const row={ms:performance.now()-phaseStart,fly:progress?.progress,flyActive:!!progress?.active,
      shadow:metrics.shadowPasses,dt:metrics.dt,calls:draw.calls,triangles:draw.triangles,buffer:q.renderer.domElement.width,
      camera:app.nav.camera.position.toArray(),cowl:m.cowls[-1],outer,angles:fans.map(f=>f.rotation.x),
      fuel:m.fuel,props:m.props.map(o=>[o.name,o.progress]),wind:m.windTime,
      accessories:!!(instruments?.visible&&instruments.parent.visible),
      lamps:measure.phase==='fuel'?lamps?.map(l=>l.emissiveIntensity):undefined,
      travel:['parked','unpark'].includes(measure.phase)?travelling?.map(o=>o.position.toArray()):undefined,
      gap:Math.max(...cowl.struts.map(endGap)),programs:q.renderer.info.programs.length};
    if(measure.phase==='overview'){
      const rendered=args[2];
      row.pose={position:rendered.position.toArray(),target:q.orbit.target.toArray(),fov:rendered.fov,
        ownsOrbit:rendered===app.nav.camera&&rendered===q.orbit.object};
    }
    records.push(row);
  };
  return true;
}
async function verifySweep(meshClearance){
  const T=await import('three'),{app}=window.motionAudit,{root,assemblies}=app;
  const {triangles,tree,clearance}=meshClearance(T,root),poses=[];
  for(const mount of assemblies.filter(a=>a.id==='engine')){
    const e=mount.group,side=e.userData.engineSide,c=e.userData.fanCowls;
    await app.maintenance.prepare('fan-cowl',side);
    const wing=assemblies.find(a=>a.id==='wing'&&Math.sign(a.offset.z)===side).group;
    const clip=new T.Box3(new T.Vector3(455,704,Math.min(side*315,side*76)),new T.Vector3(570,900,Math.max(side*315,side*76)));
    const pylon=tree(triangles(e.getObjectByName('pylon'))),skin=tree(['fixed-wing-skin','slat','krueger'].flatMap(n=>wing.getObjectsByProperty('name',n)).flatMap(p=>triangles(p,clip)));
    c.set(false,false,true);c.set(true,false,false);
    for(let i=0;i<=24;i++){
      c.advance(1/30,false);root.updateMatrixWorld(true);
      if(i%3&&i!==24)continue;
      const members=[...c.leaves,...c.struts.filter(s=>s.visible)];
      clearance(members,pylon,'Moving cowl/pylon '+[side,i]);clearance(members,skin,'Moving cowl/wing '+[side,i]);
      poses.push({side,u:c.lift.value});
    }
    if(c.lift.value!==1)throw Error('Incomplete cowl stroke');
    c.set(false,false,true);
  }
  return poses;
}
module.exports=async function animationCheck({call,run,ready,folder,offlineViewer}){
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const click=s=>run('document.querySelector('+JSON.stringify(s)+').click()');
  async function until(expr,ms=75000){
    const end=Date.now()+ms;
    do{if(await run(expr))return;await delay(50)}while(Date.now()<end);
    throw Error('Missing motion condition: '+expr);
  }
  const app='motionAudit.app',motion=app+'.maintenance.motion';
  const start=(k,button)=>run('motionAudit.start('+JSON.stringify(k)+');'+(button?'document.querySelector('+JSON.stringify(button)+').click()':''));
  const stop=()=>run('motionAudit.phase=null; motionAudit.frames');
  const snapshot=()=>run('({shadow:motionAudit.app.scene.userData.renderMetrics.shadowPasses,programs:inspection.renderer.info.programs.map(p=>p.id)})');
  async function navigateAndPresent(url){
    await call('Page.navigate',{url});
    // Startup yields to real presentation frames while inflating file://
    // resources. A headless client may leave a fresh document occluded.
    await call('Page.bringToFront');
    await call('Emulation.setFocusEmulationEnabled',{enabled:true});
    await call('Page.setWebLifecycleState',{state:'active'});
    await ready();
  }
  await navigateAndPresent(offlineViewer+'?environment=studio&photo=quarter');
  await run('('+installCameraProbe.toString()+')()');
  await click('[data-photo=wingLower]');await until('!!inspection.scene && !!inspection.orbit');
  await run('('+armRecorder.toString()+')()');
  // The assisted clock can finish a flight between presentations. The probe
  // still holds the transit camera until the destination has actually drawn.
  await until('!'+app+'.nav.flight.active && inspection.cam==='+app+'.nav.camera && inspection.cam===inspection.orbit.object');
  const expectedOverview=await run(`(async()=>{
    const T=await import('three'),app=motionAudit.app;
    const target=app.root.localToWorld(new T.Vector3(704,814,0));
    const position=target.clone().addScaledVector(new T.Vector3(-.83,.48,1).normalize(),59);
    inspection.pose([704,814,0],[-.83,.48,1],59);
    return {position:position.toArray(),target:target.toArray()};
  })()`);
  await start('overview');await until('motionAudit.frames.length>=4');
  const windmillingOverview=(await stop()).slice(-2).map(({calls,triangles,angles,buffer,pose})=>({calls,triangles,angles,buffer,pose}));
  const delta=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  assert(windmillingOverview.every(({pose})=>pose.ownsOrbit&&pose.fov===32&&delta(pose.position,expectedOverview.position)<.001&&
    delta(pose.target,expectedOverview.target)<.001),'Windmilling frames were presented from another camera: '+JSON.stringify(windmillingOverview));
  assert(windmillingOverview.every(f=>f.calls<=210&&f.triangles<=400000),'Windmilling overview exceeds the submission budget: '+JSON.stringify(windmillingOverview));
  await start('flight','[data-photo=reverser]');
  await until('motionAudit.frames.some(f=>f.fly>0 && f.fly<1)&&!'+app+'.nav.flight.active');
  const completeFlight=await stop();
  await start('interrupt','[data-photo=wingLower]');
  await until('motionAudit.frames.filter(f=>f.flyActive && f.fly>0 && f.fly<1).length>=2');
  const pt=await run("(()=>{const b=inspection.renderer.domElement.getBoundingClientRect();return {x:b.left+b.width*.78,y:b.top+b.height*.65}})()");
  await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...pt});
  const interrupted=await run(app+'.nav.flight');
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...pt});
  assert(!interrupted.active&&interrupted.progress<1,'Pointer did not interrupt the flight in its handler');
  const flight=await stop();assert(new Set(flight.map(f=>f.camera.join(','))).size>=2,'Camera position did not move');
  await click('[data-bench=training]');
  const trace=process.env.NG_MOTION_TRACE;
  if(trace){await call('Profiler.enable');await call('Profiler.start');}
  await start('opening','[data-cowl="-1"]');
  await until('motionAudit.frames.some(f=>f.cowl===1)');
  const opening=await stop();
  const simulation=await run('({...motionAudit.app.scene.userData.renderMetrics.motionClock})');
  assert(simulation.maxTimerStep<=1/30+1e-8,'Background motion step exceeded the frame budget');
  if(trace){const {profile}=await call('Profiler.stop');fs.writeFileSync(trace,JSON.stringify(profile));await call('Profiler.disable');}
  assert(opening.some(f=>f.cowl>0&&f.cowl<1&&f.outer>.01),'Cowl snapped between endpoints');
  const maxVisibleAngleStep=Math.max(...opening.slice(1).map((f,i)=>Math.abs(f.outer-opening[i].outer)));
  assert(maxVisibleAngleStep<.31,'A presented cowl frame skipped over 18 degrees: '+maxVisibleAngleStep);
  const maxStrutGapM=Math.max(...opening.map(f=>f.gap));assert(maxStrutGapM<.0002,'Hold-open rod detached: '+maxStrutGapM+' m');
  const firstMoved=opening.find(f=>f.outer>.01);
  const firstAccessory=opening.find(f=>f.accessories);assert(firstAccessory,'No visible fan case accessories');
  await start('closing','[data-cowl="-1"]');await until('motionAudit.frames.some(f=>f.cowl===0)');
  const closing=await stop();assert(closing.some(f=>f.cowl>0&&f.cowl<1),'No intermediate closing frame');
  await start('fuel','#fuel-open');await until('motionAudit.frames.some(f=>f.fuel===1)');const fuel=await stop();
  assert(fuel.some(f=>f.fuel>.1&&f.fuel<.9),'Fuel door snapped');
  // All three lens meshes share one emissive material after static batching.
  assert(fuel.some(f=>f.fuel>.1&&f.fuel<.9&&f.lamps?.length&&f.lamps.every(v=>Math.abs(v-.86*f.fuel)<.0001)),'Valve-light emission did not follow the door');
  await click('#fuel-open');await until(motion+'.fuel===0');
  await start('parked','[data-preset=parked]');
  await until('motionAudit.frames.some(f=>f.props.length>=5&&f.props.every(p=>p[1]===1))');
  const parked=await stop();
  const names=[...new Set(parked.flatMap(f=>f.props.map(p=>p[0])))];
  for(const name of names)assert(parked.some(f=>f.props.some(([n,p])=>n===name&&p>0&&p<1)),'No installation travel for '+name);
  const moved=frames=>frames.some(f=>f.travel?.some((xyz,i)=>xyz.some((v,j)=>Math.abs(v-(frames.at(-1).travel?.[i]?.[j]??v))>.01)));
  assert(moved(parked),'Ground props never moved in object space');
  await until('!'+app+'.nav.flight.active');
  // Inspect both fans from ahead of their inlet planes. An aft-facing
  // parked-equipment view need not update either hidden rotor transform.
  await run("inspection.pose([520,759,0],[-1,.04,.01],38)");
  await until("motionAudit.app.root.getObjectsByProperty('name','installed-fan').every(f=>motionAudit.app.batches.inletVisibility(f,motionAudit.app.nav.camera,inspection.renderer.domElement.height,false).visible)");
  // Sample the steady windmill and cloth loop after independent one-off
  // scratch draws have finished compiling the inspection and door variants.
  await until("['complete','save-data'].includes(studyModules.warm.status)");
  await run('motionAudit.app.batches.whenSettled()');
  await start('loop');await until('motionAudit.frames.length>4');const before=await snapshot();
  await start('loop');await until('motionAudit.frames.length>=10');
  const after=await snapshot(),loops=await stop();
  assert(before.shadow===after.shadow,'Loop regenerated directional shadow map');
  assert(after.programs.every(id=>before.programs.includes(id)),'Loop compiled a shader program');
  assert(loops.at(-1).wind>loops[0].wind,'No wind increment');
  assert(loops.at(-1).angles.every((a,i)=>a<loops[0].angles[i]),'Installed fans must rotate CCW as seen from the inlet');
  const ribbons=await run(`(()=>{const g=motionAudit.app.root.getObjectsByProperty('name','rff-streamer');
    return g.map(o=>{const m=o.getObjectByName('rff-front'),s={vertexShader:'#include <begin_vertex>',uniforms:{}};
      m.material.onBeforeCompile(s,inspection.renderer);return {wind:s.uniforms.uWindTime?.value,hinge:/smoothstep\\(0?\\.06,\\s*1(?:\\.0)?,\\s*uv\\.x\\)/.test(s.vertexShader),positionUpdate:m.geometry.attributes.position.version}})})()`);
  assert(ribbons.length===7&&ribbons.every(r=>r.hinge&&r.wind>0&&r.positionUpdate===0),'Ribbon GPU binding or anchor failed: '+JSON.stringify(ribbons));
  await start('unpark','#training-reset');await until('motionAudit.frames.some(f=>f.props.length&&f.props.every(p=>p[1]===0))');
  const unpark=await stop();assert(moved(unpark)&&unpark.some(f=>f.props.some(p=>p[1]>0&&p[1]<1)),'Ground equipment removal snapped');
  // Exercise the production visibilitychange subscriber even in headless
  // Edge, where switching targets does not consistently mark the tab hidden.
  const hiddenCheck=await run(`(async()=>{
    const app=motionAudit.app,snapshot=()=>[app.scene.userData.renderMetrics.frames,app.maintenance.motion.windTime,
      ...app.root.getObjectsByProperty('name','installed-fan').map(f=>f.rotation.x)];
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
    try{document.dispatchEvent(new Event('visibilitychange'));const before=snapshot();
      await new Promise(r=>setTimeout(r,260));return {before,after:snapshot()};
    }finally{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));}
  })()`);
  assert(JSON.stringify(hiddenCheck.before)===JSON.stringify(hiddenCheck.after),'Hidden page changed fan, streamer or frame count');
  assert(completeFlight.every(f=>f.shadow===completeFlight[0].shadow),'Camera flight regenerated shadows');
  assert(fuel.every(f=>f.shadow===fuel[0].shadow),'Fuel door regenerated shadows');
  const maxDt=Math.max(...[...completeFlight,...opening,...fuel,...parked,...loops].map(f=>f.dt));
  assert(maxDt<=1/30+1e-8,'Step cap exceeded');
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await delay(300);
  const sample=()=>run('({angles:motionAudit.app.root.getObjectsByProperty("name","installed-fan").map(f=>f.rotation.x),wind:'+motion+'.windTime})');
  const frozen=await sample();await delay(400);assert(JSON.stringify(frozen)===JSON.stringify(await sample()),'Reduced-motion loops are running');
  await click('[data-preset=parked]');
  // Keep the camera identical for both cloth photographs. Advance the actual
  // material's production wind clock in bounded steps while presentation is frozen.
  await click('[data-photo=quarter]');await until('inspection.cam===inspection.orbit.object');
  const cloth=await run(`(()=>{const q=inspection,app=motionAudit.app;
    q.pose([-11.4,817.3,35.7],[-.78,-.52,-.38],.67);const shots=[];
    for(let n=0;n<2;n++){for(let i=0;i<(n?24:1);i++)app.maintenance.advance(1/30,false);
      q.renderer.render(q.scene,q.cam);shots.push({wind:app.maintenance.motion.windTime,
        image:q.renderer.domElement.toDataURL('image/png').split(',')[1]});}return shots;
  })()`);
  assert(cloth[1].wind>cloth[0].wind&&cloth[0].image!==cloth[1].image,'No visible streamer deflection');
  for(const [i,s] of cloth.entries())fs.writeFileSync(path.join(folder,'飘带-'+(i+1)+'.png'),Buffer.from(s.image,'base64'));
  await click('#training-reset');
  const sweep=await run('('+verifySweep.toString()+')('+require('./mesh-clearance.cjs').toString()+')');
  const posed=await run(`(async()=>{
    const q=inspection,app=motionAudit.app,m=app.maintenance,imgs={};
    const frame=(name,point,dir,distance)=>{
      q.pose(point,dir,distance);q.renderer.render(q.scene,q.cam);
      imgs[name]=q.renderer.domElement.toDataURL('image/png').split(',')[1];
    };
    // Advance the production linkage at a fixed timestep for inspection.
    m.apply({cowlSide:0,fuelOpen:false},true);m.enableMotion(()=>false);
    try{
      const c=app.assemblies.find(a=>a.group.userData.engineSide===-1).group.userData.fanCowls;
      c.set(true,false,false);
      for(let i=0;i<30&&c.lift.value<.50;i++)c.advance(1/30,false);
      if(c.lift.value>=.75||c.lift.value<.4)throw Error('Cowl sampling missed midpoint');
      const pos=[517,761,-191],dir=[-1,-.1,.07];
      frame('包皮半开',pos,dir,6.6);c.set(true,false,true);frame('包皮全开',pos,dir,6.6);
      c.set(false,false,true);m.apply({fuelOpen:true});
      for(let i=0;i<25&&m.motion.fuel<.50;i++)m.advance(1/30,false);
      if(m.motion.fuel>=.75||m.motion.fuel<.4)throw Error('Fuel sampling missed midpoint');
      frame('加油门半开',[687,805,-303],[-.25,-.93,-.42],1.72);
    }finally{m.apply({fuelOpen:false,cowlSide:0},true);m.enableMotion(app.instantMotion);}
    return imgs;
  })()`);
  for(const [name,data] of Object.entries(posed))fs.writeFileSync(path.join(folder,name+'.png'),Buffer.from(data,'base64'));
  // Exercise the file URL fallback when the browser disallows constructing
  // Workers. During the actual texture build, count main-thread presentation opportunities.
  const hook=await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    Object.defineProperty(window,'Worker',{value:undefined,configurable:true});
    window.__fallbackFrames=0;
    function observe(){if(!document.querySelector('canvas[data-ready]')){window.__fallbackFrames++;requestAnimationFrame(observe)}}requestAnimationFrame(observe);
  `});
  await navigateAndPresent(offlineViewer+'?environment=studio&capture=1');
  const fallback=await run('({tasks:window.__airframeWorkerStats,framesBeforeReady:window.__fallbackFrames})');
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:hook.identifier});
  assert(fallback.tasks?.peak===0&&Object.keys(fallback.tasks.fallback).length>0&&fallback.framesBeforeReady>2,'Offline cooperative fallback failed');
  function intervals(frames){
    const values=frames.slice(1).map((f,i)=>f.ms-frames[i].ms),sorted=values.slice().sort((a,b)=>a-b);
    return {samplesMs:values,medianMs:sorted[Math.floor(sorted.length/2)],p95Ms:sorted[Math.ceil(sorted.length*.95)-1]};
  }
  return {flight,interrupted,hiddenCheck,fallback,simulation,windmillingOverview,firstCowlMotionMs:firstMoved.ms,firstCowlFrameMs:opening[0].ms,
    firstAccessoryMs:firstAccessory.ms,fullStrokeMs:opening.find(f=>f.cowl===1).ms,
    opening,closing,fuelFrames:fuel.map(f=>[f.ms,f.fuel]),propFamilies:names,loops,
    loopShadowPasses:after.shadow-before.shadow,newLoopPrograms:after.programs.filter(id=>!before.programs.includes(id)),
    ribbons,reducedMotion:frozen,maxStrutGapM,maxDt,maxVisibleAngleStep,clearance:sweep,liveFrameTiming:{flight:intervals(completeFlight),opening:intervals(opening)}};
};
