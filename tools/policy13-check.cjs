const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

// Observe completed frames, including rasterization. A new document per pair
// discards CPU staging and GL objects, while the browser's disk cache is shared.
function measureClick(side,animated,trace){
  const app=inspection.scene.userData.lessonApp,scene=app.scene;
  const cowl=app.assemblies.find(i=>i.group.userData.engineSide===side&&i.id==='engine').group.userData.fanCowls;
  const renderer=app.renderer,gl=renderer.getContext(),pixel=new Uint8Array(4);
  const old=scene.onAfterRender,prior=scene.onBeforeRender,start=performance.now();
  const result={side,prepared:cowl.prepared,clickMs:null,firstVisibleMs:null,fullMs:null};
  const restore=[];
  if(trace&&animated){
    result.operations=[];
    for(const [obj,key] of [[app.maintenance,'advance'],[renderer,'setDrawingBufferSize'],[app,'updateAdaptivePaint']]){
      const fn=obj[key];
      if(!fn)continue;
      obj[key]=function(...args){const at=performance.now()-start;try{return fn.apply(this,args);}
        finally{if(result.firstVisibleMs===null)result.operations.push([key,at,performance.now()-start]);}};
      restore.push(()=>{obj[key]=fn;});
    }
  }
  let pass;
  scene.onBeforeRender=function(...args){
    prior.apply(this,args);
    pass={startMs:performance.now()-start,shadowRedraw:renderer.shadowMap.needsUpdate};
    if(result.firstVisibleMs===null)(result.leadIn??=[]).push({...pass,travel:cowl.lift.value,dpr:renderer.getPixelRatio()});
  };
  const ready=new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>{scene.onAfterRender=old;scene.onBeforeRender=prior;reject(Error('Cowl did not open '+JSON.stringify(result)));},30000);
    scene.onAfterRender=function(...args){
      old.apply(this,args);
      const angle=cowl.leaves[0].quaternion.angleTo(inspection.restQuaternion);
      if(result.firstVisibleMs===null&&angle>.0001){
        result.firstSubmittedMs=performance.now()-start;gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);result.firstVisibleMs=performance.now()-start;
        result.firstFrame={...pass,dpr:renderer.getPixelRatio(),width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,
          calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,travel:cowl.lift.value};
        for(const reset of restore)reset();
      }
      if(cowl.lift.value!==1||!cowl.accessories.visible||!cowl.struts.every(s=>s.visible&&s.children.length))return;
      result.loadMs=app.maintenance.featureTiming;
      const before=performance.now();
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);result.fullMs=performance.now()-start;
      result.readbackMs=performance.now()-before;result.timing={...cowl.timing};
      scene.onAfterRender=old;scene.onBeforeRender=prior;clearTimeout(timeout);resolve(result);
    };
  });
  document.querySelector('[data-cowl="'+side+'"]').click();
  result.clickMs=performance.now()-start;return ready;
}
module.exports=async({call,run,ready,offlineViewer,folder})=>{
  const rounds=Number(process.env.NG_POLICY13_SAMPLE)||20,rows={cold:[],prepared:[],animation:[]},report={rounds,rows};
  const save=()=>fs.writeFileSync(path.join(folder,'policy13-samples.json'),JSON.stringify(report,null,2));
  const media=value=>call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value}]});
  const click=q=>run('document.querySelector('+JSON.stringify(q)+').click()');
  async function wait(expr){
    for(let i=0;i<400;i++){if(await run(expr))return;await delay(50);}
    throw Error('Timed out '+expr);
  }
  const frame=()=>run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  let trial=0;
  async function load(){
    const url=offlineViewer+'?environment=studio&livery=plain&trial='+ ++trial;
    await call('Page.navigate',{url});await wait('location.href==='+JSON.stringify(url));await ready();
    // Every trial starts with a fresh document. Earlier WebGL contexts and
    // workers have no role in the next sample or in a back navigation.
    await call('Page.resetNavigationHistory');
    await run('('+installCameraProbe.toString()+')()');await click('[data-photo=quarter]');
    await wait('!!inspection.scene?.userData.lessonApp');
    await run("void(window.policy=inspection.scene.userData.lessonApp)");
    await run("import('three').then(T=>{inspection.restQuaternion=new T.Quaternion();})");
    await wait('policy.scene.userData.renderMetrics.inspectionPrepared');
  }
  async function idle(observation=report){
    await wait("['complete','save-data'].includes(studyModules.warm.status)");
    await run('policy.batches?.whenSettled?.()');await frame();
    const frames=()=>run('policy.scene.userData.renderMetrics.frames');
    let stable=0,prev=await frames();
    for(let i=0;i<20&&stable<2;i++){
      await delay(800);const now=await frames();stable=now===prev?stable+1:0;prev=now;
    }
    const getScheduled=()=>run('policy.scene.userData.renderMetrics.scheduledFrames');
    const startCallbacks=await getScheduled();
    await run(`void(window.wakes=[],window.nativeRaf=requestAnimationFrame,window.requestAnimationFrame=(cb)=>{
      if(cb.name&&window.wakes.length<12)window.wakes.push({cb:cb.name,stack:new Error().stack?.slice(0,500)});
      return nativeRaf(cb);
    })`);
    const before=await frames();await delay(5050);const count=(await frames())-before;
    observation.wakeTrace??=[];observation.wakeTrace.push(await run('window.requestAnimationFrame=nativeRaf;wakes'));
    observation.idleScheduled??=[];observation.idleScheduled.push(await getScheduled()-startCallbacks);
    return count;
  }
  await call('Emulation.setDeviceMetricsOverride',{width:1094,height:828,deviceScaleFactor:1,mobile:false});
  await media('reduce');
  if(!process.env.NG_POLICY13_SMOKE){await load();
  await run("inspection.pose([704,814,0],[1,.04,0],55)");await media('no-preference');await frame();
  report.portal=await run("policy.root.getObjectsByProperty('name','installed-fan').map(f=>policy.batches.inletVisibility(f,policy.nav.camera,828,false).visible)");
  assert.deepEqual(report.portal,[false,false]);
  report.idleStudioFrames=await idle();
  await media('reduce');await click('header [data-environment=apron]');await wait('policy.apron?.active');
  await run("policy.apron.action('dusk',true)");report.idleDuskFrames=await idle();save();
  await run("policy.apron.action('dusk',false);document.querySelector('[data-photo=quarter]').click()");
  await frame();
  await run("inspection.pose([704,814,0],[1,.04,0],55);policy.maintenance.prepare('fan-cowl',1)");
  await media('no-preference');await frame();
  report.pausedMechanisms={};
  const pause=report.pausedMechanisms;
  pause.stopped=await run(`new Promise((resolve,reject)=>{
    const app=policy,a=app.apron,s=a.state,scene=app.scene,prior=scene.onAfterRender;
    const timer=setTimeout(()=>{scene.onAfterRender=prior;reject(Error('Did not reach an active cowl and pit lid'));},20000);
    let requested=false;
    scene.onAfterRender=function(...args){
      prior.apply(this,args);
      const cover=app.maintenance.motion.cowls[1];
      if(!requested&&cover>.005){a.action('lid',{id:'power',open:true});requested=true;return;}
      const lid=s.pits.power.lid;
      if(cover<=0||cover>=1||lid<=0||lid>=1||!s.running)return;
      const busy=s.running;clearTimeout(timer);scene.onAfterRender=prior;
      a.action('pause',true);resolve({cover,lid,busy,paused:s.paused});
    };
    app.maintenance.setCowlOpening('fan-cowl',1,true,false);app.beginMotion();
  })`);
  assert(pause.stopped.paused&&pause.stopped.busy);
  pause.frames=await idle(pause);
  pause.frozen=await run('({cover:policy.maintenance.motion.cowls[1],lid:policy.apron.state.pits.power.lid})');
  assert.equal(pause.frozen.cover,pause.stopped.cover);assert.equal(pause.frozen.lid,pause.stopped.lid);
  assert.equal(pause.frames,0);assert.deepEqual(pause.idleScheduled,[0]);
  await run("policy.apron.action('pause',false)");
  await wait("policy.maintenance.motion.cowls[1]===1&&policy.apron.state.pits.power.lid===1");
  pause.resumed=true;save();
  await media('reduce');
  await run("policy.maintenance.setCowlOpening('fan-cowl',1,false,true);policy.apron.action('reset')");
  await click('header [data-environment=studio]');await click('[data-view=side]');await frame();
  await media('no-preference');
  async function zoomTest(walk){
    const result=await run(`(async()=>{
      const app=policy,c=app.nav.camera,renderer=app.renderer,rows=[];
      for(let i=0;i<12;i++){
        if(${walk})document.querySelector('[data-step=right]').click();
        else{c.zoom*=1.008;c.updateProjectionMatrix();}
        const t=performance.now();c.updateMatrixWorld(true);app.invalidate();await new Promise(r=>requestAnimationFrame(r));
        rows.push({ms:performance.now()-t,dpr:renderer.getPixelRatio()});
      }
      // The final input can precede the final damping step. Sample the first
      // presentation whose actual view/projection has settled.
      for(let i=0;i<16;i++){
        await new Promise(r=>requestAnimationFrame(r));
        if(!app.scene.userData.renderMetrics.viewChanging)break;
      }
      if(app.scene.userData.renderMetrics.viewChanging)throw Error('Camera never settled');
      return {rows,firstStillDpr:renderer.getPixelRatio(),rest:renderer.getPixelRatio(),native:devicePixelRatio};
    })()`);
    assert(result.rows.some(row=>row.dpr<1),'The software drawing buffer did not enter motion preview');
    assert.equal(result.firstStillDpr,1);return result;
  }
  report.ortho=await zoomTest(false);
  await click('[data-mode=walk]');await frame();report.walk=await zoomTest(true);save();}
  await media('reduce');
  for(let i=0;i<rounds;i++){
    await load();
    const side=i%2?-1:1;
    async function sample(s,animated){
      // A maintenance inspection starts at the chosen closed engine. Give its
      // unchanged exterior a fully presented frame before measuring the click,
      // so work queued by navigation is not charged to the opening operation.
      await run(`(()=>{const shot=policy.nav.componentCloseUp('fan-cowl',${s},true);
        policy.nav.lookFrom(shot.aim.toArray(),shot.offset.toArray(),true,shot.up);
        for(let i=0;i<120&&policy.nav.flight.active;i++)policy.nav.advanceFlight(.1);
        policy.invalidate();})()`);
      await frame();await wait('!policy.nav.flight.active&&policy.scene.userData.renderMetrics.inspectionPrepared');
      await run(`(()=>{const gl=policy.renderer.getContext();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));})()`);
      return run('('+measureClick.toString()+')('+s+','+animated+','+Boolean(process.env.NG_POLICY13_TRACE)+')');
    }
    rows.cold.push(await sample(side,false));save();
    await click('[data-cowl="'+side+'"]');await frame();
    await run('policy.maintenance.prepare("fan-cowl",'+(-side)+')');
    const hidden=await run('policy.assemblies.find(i=>i.id==="engine"&&i.group.userData.engineSide==='+(-side)+').group.userData.fanCowls.accessories.getObjectsByProperty("isMesh",true).length');
    assert.equal(hidden,0,'Detached preparation attached geometry');
    rows.prepared.push(await sample(-side,false));save();
    await click('[data-cowl="'+(-side)+'"]');await frame();
    // Test the normal animated button from a fresh document and closed bay.
    await load();await media('no-preference');await frame();
    rows.animation.push(await sample(side,true));await media('reduce');save();
  }
  const p95=(key,field)=>rows[key].map(r=>r[field]).sort((a,b)=>a-b)[Math.ceil(rounds*.95)-1];
  report.p95={coldClick:p95('cold','clickMs'),preparedClick:p95('prepared','clickMs'),coldFull:p95('cold','fullMs'),
    preparedFull:p95('prepared','fullMs'),animationFirst:p95('animation','firstVisibleMs')};save();
  if(!process.env.NG_POLICY13_SMOKE){assert.deepEqual(report.idleScheduled,[0,0]);assert.equal(report.idleStudioFrames,0);assert.equal(report.idleDuskFrames,0);}
  assert(rows.cold.every(r=>!r.prepared)&&rows.prepared.every(r=>r.prepared));
  for(const [k,budget] of Object.entries({coldClick:50,preparedClick:50,coldFull:1000,preparedFull:500,animationFirst:400}))
    assert(report.p95[k]<=budget,k+' P95 '+report.p95[k]+' ms, budget '+budget+' ms');
  return report;
};
