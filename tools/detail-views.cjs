const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

// Compare identical cameras, paint, buffer size and renderer. readPixels forces
// completion on the software GPU; timings include rasterization and readback.
function sampleFrames(){
  const q=window.inspection,r=q.renderer,gl=r.getContext(),times=[],submitted=[],readbacks=[];
  const pixel=new Uint8Array(4);
  for(let i=0;i<9;i++){
    const start=performance.now();r.render(q.scene,q.cam);
    const enqueued=performance.now();
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    const done=performance.now();
    if(i>=2){times.push(done-start);submitted.push(enqueued-start);readbacks.push(done-enqueued);}
  }
  const sorted=times.slice().sort((a,b)=>a-b),info=r.info.render;
  return {calls:info.calls,triangles:info.triangles,lines:info.lines,width:gl.drawingBufferWidth,
    height:gl.drawingBufferHeight,medianMs:sorted[3],samplesMs:times,
    submitMs:submitted,readbackMs:readbacks};
}

// Diagnostic only: turn off the dedicated engraved wing detail materials in
// an unmodified saved release. This measures their entire draw cost, including
// batching and fill. It does not change the ordinary acceptance sample.
function wingCost(sample){
  const {scene}=inspection,materials=new Set();
  scene.traverse(obj=>{
    if(!obj.isMesh)return;
    for(const m of [].concat(obj.material))if(m.visible&&m.customProgramCacheKey().includes('wing-access-'))materials.add(m);
  });
  if(!materials.size)throw Error('Wing engraving diagnostic found no material');
  const passes=[];
  try{
    for(const visible of [true,false,false,true]){
      for(const m of materials)m.visible=visible;
      passes.push({visible,...sample()});
    }
  }finally{for(const m of materials)m.visible=true;}
  return {materials:[...materials].map(m=>m.name),passes};
}

module.exports=async function detailViews({mode,run,capture,folder,call}){
  const press=s=>run('document.querySelector('+JSON.stringify(s)+').click()');
  async function until(expr){
    const end=Date.now()+35000;
    while(Date.now()<end){if(await run(expr))return;await delay(100)}
    throw Error('Viewer did not reach '+expr);
  }
  const settle=()=>run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  const pose=(point,dir,meters)=>run('inspection.pose('+[point,dir,meters].map(v=>JSON.stringify(v)).join(',')+')');
  const snap=async name=>{await settle();await capture(path.join(folder,name+'.png'))};
  await run('('+installCameraProbe.toString()+')()');
  await press('[data-photo=wingLower]');await press('[data-photo=reverser]');
  await until('!!inspection.cam && !!inspection.orbit');
  const center=[555,758.5,-191.5],engineDir=[-.19,.45,-1];
  if(mode==='--profile'){
    const inventory=()=>run('('+require('./performance-inventory.cjs').toString()+')()');
    const waitForBatches=()=>run('inspection.scene.userData.lessonApp.batches?.whenSettled?.().then(()=>true)');
    const timedButton=s=>run(`new Promise(resolve=>{
      const {scene,renderer}=inspection,old=scene.onAfterRender,begin=performance.now();
      const own=Object.hasOwn(scene,'onAfterRender');let handlerMs;
      scene.onAfterRender=function(...args){
        old.apply(this,args);
        const lesson=scene.userData.lessonApp;
        if(lesson){
          const m=lesson.maintenance.motion;
          if(${JSON.stringify(s)}==='#fuel-open'?m.fuel<1:m.cowls[-1]<1)return;
        }
        if(own)this.onAfterRender=old;else delete this.onAfterRender;
        queueMicrotask(()=>{
          const gl=renderer.getContext();
          gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
          resolve({handlerMs,firstDisplayedMs:performance.now()-begin});
        });
      };
      document.querySelector(${JSON.stringify(s)}).click();handlerMs=performance.now()-begin;
    })`);
    const interactive=await run("(()=>{const nav=performance.getEntriesByType('navigation')[0],ready=performance.getEntriesByName('ng-first-ready')[0];return {domInteractiveMs:nav.domInteractive,readyFromNavigationMs:ready.startTime,domToCanvasMs:ready.startTime-nav.domInteractive}})()");
    await pose([704,814,0],[-.83,.48,1],59);await waitForBatches();await settle();
    const overview=await run('('+sampleFrames.toString()+')()');
    overview.inventory=await inventory();
    if(process.env.NG_PROFILE_ABLATE_WING)overview.wingDiagnostic=await run('('+wingCost.toString()+')('+sampleFrames.toString()+')');
    await pose(center,engineDir,6.7);await press('[data-engine-side="-1"]');
    await until('!!inspection.core()');await pose(center,engineDir,6.7);
    await until('inspection.scene.userData.lessonApp.engineSection.stats?.settled ?? true');
    await waitForBatches();await settle();
    const cut=await run('('+sampleFrames.toString()+')()');
    cut.inventory=await inventory();
    if(process.env.NG_PROFILE_ABLATE_WING)cut.wingDiagnostic=await run('('+wingCost.toString()+')('+sampleFrames.toString()+')');
    await press('#engine-close');const firstCowl=await timedButton('[data-cowl="-1"]');await settle();
    await pose([517,742,-160],[.12,-.50,.85],1.10);await waitForBatches();await settle();
    const accessories=await run('('+sampleFrames.toString()+')()');
    await press('#training-reset');const firstFuel=await timedButton('#fuel-open');await settle();
    await pose([687,805,-303],[-.25,-.93,-.42],1.72);await settle();
    const fueling=await run('('+sampleFrames.toString()+')()');
    await press('#fuel-open');await press('#dismiss-inspect');
    await press('[data-photo=baydetail]');await settle();
    const wheelWell=await run('('+sampleFrames.toString()+')()');
    await press('[data-mode=walk]');await settle();
    const groundWalk=await run('('+sampleFrames.toString()+')()');
    groundWalk.inventory=await inventory();
    await press('#leave-walk');
    async function measurePick(name,point,direction,meters) {
      await press('[data-photo=quarter]');await settle();await pose(point,direction,meters);await settle();
      const screen=await run("(()=>{const r=inspection.renderer.domElement.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
      for(const type of ['mousePressed','mouseReleased'])
        await call('Input.dispatchMouseEvent',{type,...screen,button:'left',clickCount:1});
      const stats=await run("(()=>{const root=inspection.scene.children.find(o=>o.children.some(c=>c.userData.part));return root.userData.lastPickStats||null})()");
      if(stats && (!stats.candidates||!stats.triangleTests))throw Error('Physical pick missed '+name);
      return stats;
    }
    const fuselage=await measurePick('fuselage',[350,852,70],[0,.04,1],4.5);
    const tire=await measurePick('tire',[707,736,137],[.1,.03,1],3);
    if(tire && tire.winner?.materialName!=='Tire')throw Error('Tire shoulder pick hit '+JSON.stringify(tire.winner));
    return {overview,cut,accessories,fueling,wheelWell,groundWalk,interactive,firstCowl,firstFuel,picks:{fuselage,tire}};
  }
  return phaseTwoViews({press,until,settle,pose,snap,run,center,engineDir});
};

async function phaseTwoViews({press,until,pose,snap,run,center,engineDir}){
  const geometry=await run('('+require('./detail-geometry.cjs').toString()+')()');
  geometry.shaderKeys=await run(`(async()=>{
    const T=await import('three'),mats=new Set();
    for(const part of inspection.scene.getObjectsByProperty('name','installed-fan').slice(0,1)){
      const aircraft=part.parent.parent;
      aircraft.traverse(o=>{if(o.isMesh)for(const m of [].concat(o.material))if(m.isMeshStandardMaterial)mats.add(m)});
    }
    const keys=new Set([...mats].map(m=>m.customProgramCacheKey()));
    if(keys.size<3||[...keys].some(k=>!k.endsWith('|refl-v1'))||keys.has(new T.MeshStandardMaterial().customProgramCacheKey()))throw Error('Paint, glass or untreated PBR shader cache collision');
    return {wrappedMaterials:mats.size,distinctProgramKeys:keys.size};
  })()`);
  const go=async(name,point,dir,d)=>{await pose(point,dir,d);await snap(name)};
  await pose(center,engineDir,6.7);await press('[data-engine-side="-1"]');
  await until('!!inspection.core()');await press('#flow-label');
  await go('01-right-core',center,engineDir,6.85);
  await go('02-combustor',[566,758,-191],[-.04,.38,-1],2.85);
  await go('02b-bypass-exit',[604,755,-191],[1,-.16,-.12],3.5);
  await press('#flow-label');
  await pose(center,[1,0,0],6.9);
  await until("inspection.tags().slice().sort().join(',')==='coldJet,hotJet'");
  await snap('03-right-exhaust');await press('#engine-close');
  await press('[data-photo=tailControls]');
  await go('04-tail',[1295,882,-1],[.60,.09,-1],12);
  await go('05-apu',[1415,876,0],[1,.31,-.47],2.35);
  await go('06-inlet-skid',[1212,816,-15],[.19,-.25,-1],5.8);
  await go('07-fin-probe',[1237,950,-5],[-.48,.16,-1],4.4);
  await press('[data-photo=reverser]');
  // Keep the eye in the actual gap between the cowl and fuselage.
  await go('08-inboard-chine',[514,777,-151],[-.46,.81,.49],1.95);
  await go('09-drain',[522,721,-191],[-.20,-1,.28],2.85);
  await press('[data-photo=nosegear]');
  await go('10-nose-gear',[91,738,2],[-.83,.05,.55],3.8);
  await go('11-tire-chine',[93,719,9],[-.74,.16,.70],1.65);
  await press('[data-photo=windshield]');
  await go('12-windshield',[13,849,0],[-1,.55,.21],3.2);
  await press('[data-photo=flightDeck]');await snap('13-flight-deck');
  await press('[data-photo=wingUpper]');
  await run("(()=>{const s=document.querySelector('#surface-roll');s.value=100;s.dispatchEvent(new Event('input'))})()");
  await until("inspection.scene.getObjectsByProperty('name','spoiler').filter(p=>p.quaternion.w<.97).length===4");
  await go('14-roll',[735,809,-345],[.73,.85,-.45],14.0);
  await go('14b-flight-spoilers',[735,807,-287],[.62,.24,-1],8.8);
  const tip=await run(`(()=>{
    const o=inspection.scene.getObjectsByProperty('name','wingtip-navigation').find(p=>p.position.z<0);
    return o.position.toArray()
  })()`);
  await go('15-wingtip',tip,[-.58,.57,-.81],2.75);
  return geometry;
}
