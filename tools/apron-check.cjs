const path=require('node:path');
const fs=require('node:fs');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');
const survey=require('./apron-clearance.cjs');
const geometry=require('./mesh-clearance.cjs');
const placards=require('./apron-placard-check.cjs');
const assert=require('node:assert/strict');

function inspectPca(T,app,parts,clearance){
  const line=parts.lines.pca,points=line.centerline,distances=[0];
  const P=()=>new T.Vector3(),a=P(),b=P(),cross=P();
  let minRadius=Infinity,minUnrelated=Infinity,minRise=Infinity;
  for(let i=1;i<points.length;i++){
    a.subVectors(points[i],points[i-1]);minRise=Math.min(minRise,a.y);
    distances.push(distances.at(-1)+a.length());
    if(i===1)continue;
    b.subVectors(points[i-1],points[i-2]);
    const twiceArea=cross.crossVectors(a,b).length();
    if(twiceArea>1e-10)minRadius=Math.min(minRadius,a.length()*b.length()*points[i].distanceTo(points[i-2])/(2*twiceArea));
  }
  // Exclude nearby sections of the same continuous tube. All other ring
  // centres must clear two measured corrugation crests, not just a nominal ID.
  const surface=line.mesh.geometry.getAttribute('position'),stride=surface.count/points.length;
  let crest=0;
  for(let i=0;i<points.length;i++){
    crest=Math.max(crest,a.fromBufferAttribute(surface,i*stride).distanceTo(points[i]));
    for(let j=0;j<i;j++)if(distances[i]-distances[j]>=.36)
      minUnrelated=Math.min(minUnrelated,points[i].distanceTo(points[j]));
  }
  if(minRise<=0||minRadius<2*crest||minUnrelated<=2*crest)throw Error('PCA fold or collapsed bend '+JSON.stringify({minRise,minRadius,minUnrelated,crest}));
  const probe=clearance(T,new T.Group()),clip=new T.Box3().setFromPoints(points).expandByScalar(crest+.025);
  app.root.updateWorldMatrix(true,true);parts.root.parent.updateWorldMatrix(true,true);
  const door=app.panels.get('conditioned-air').leaf;
  const obstacles=[parts.pitBodies.pca,door,parts.root.parent.getObjectByName('apron-pavement-with-open-pits')];
  const nearby=[];
  // Include all visible aircraft skin at this station, plus physically swung
  // doors, the open concrete pit and the inclined slab outside the real hole.
  app.root.traverseVisible(o=>{if(o.isMesh)nearby.push(...probe.triangles({traverse:f=>f(o)},clip));});
  for(const o of obstacles)nearby.push(...probe.triangles(o,clip));
  if(!nearby.length)throw Error('No geometry at PCA inlet');
  probe.clearance([line.mesh],probe.tree(nearby),'PCA corrugated duct');
  const marking=parts.root.parent.getObjectByName('stand-centreline-stop-equipment-clearance-and-bays');
  const hole=parts.ports.pitHoles.find(h=>h.id==='pca'),ray=new T.Raycaster(),down=new T.Vector3(0,-1,0);
  let paintRays=0;
  for(const span of [-.45,-.2,0,.2,.45])for(const z of [-.085,0,.085]){
    ray.set(a.set(hole.x+span*hole.width,2,z),down);
    if(ray.intersectObject(marking,false).length)throw Error('Apron paint bridges the open PCA well at '+a.toArray());
    paintRays++;
  }
  return {rings:points.length,tubeCrestRadiusM:crest,minBendRadiusM:minRadius,minNonlocalDistanceM:minUnrelated,
    minimumRisePerRingM:minRise,routeLengthM:distances.at(-1),socketAxisCos:line.direction.dot(parts.ports.normals.pca.clone().negate()),
    nearbyObstacleTriangles:nearby.length,paintRays};
}

function sampleApronIllumination(T,app,apron){
  // Sample the actual rendered concrete under one mast and clear of both
  // beams. Both points are outside traffic lanes and painted lines.
  const target=new T.WebGLRenderTarget(12,12,{depthBuffer:true});
  target.texture.colorSpace=T.SRGBColorSpace;
  const renderer=app.renderer,previous=renderer.getRenderTarget(),camera=new T.OrthographicCamera(-.15,.15,.15,-.15,.1,12);
  const bytes=new Uint8Array(12*12*4),masts=[];
  apron.group.traverse(o=>{if(o.isSpotLight)masts.push(o);});
  const visible=masts.map(m=>m.visible);
  function pavement(x,z){
    camera.position.set(x,.65,z);camera.up.set(0,0,-1);camera.lookAt(x,-3,z);camera.updateMatrixWorld();
    renderer.render(app.scene,camera);renderer.readRenderTargetPixels(target,0,0,12,12,bytes);
    let sum=0;
    for(let i=0;i<bytes.length;i+=4)sum+=.2126*bytes[i]+.7152*bytes[i+1]+.0722*bytes[i+2];
    return sum/(bytes.length/4);
  }
  try{
    renderer.setRenderTarget(target);
    const lamp=masts[0];
    const under=pavement(lamp.target.position.x,lamp.target.position.z);
    const ambient=pavement(9,15.1);
    masts.forEach(l=>{l.visible=false;});
    return {underFlood:under,ambient,withoutFlood:pavement(lamp.target.position.x,lamp.target.position.z)};
  }finally{
    masts.forEach((l,i)=>{l.visible=visible[i];});
    renderer.setRenderTarget(previous);target.dispose();app.invalidate();
  }
}

// Compare like-for-like submitted main-scene frames, after every producer
// capable of retaining GPU resources has finished for this pose/environment.
async function settledApronResources(q,expected){
  const {app,a}=q,renderer=app.renderer,end=performance.now()+90000;
  const env=expected?'apron':'studio',desiredCamera=app.nav.camera;
  const matrix=()=>[...desiredCamera.matrixWorld.elements,...desiredCamera.projectionMatrix.elements].map(v=>+v.toFixed(8));
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let previous,stableAt=0,frames=0,gates;
  while(performance.now()<end){
    const serial=q.mainSerial;
    app.invalidate();await q.frame();
    if(q.mainSerial===serial)continue;
    const tile=app.paintChart.state,warm=app.engineSection.warmStats,metrics=app.scene.userData.renderMetrics;
    gates={environment:app.environment===env&&app.viewport.dataset.activeEnvironment===env&&a.active===expected&&a.group.visible===expected,
      view:!app.nav.flight.active&&app.nav.camera===desiredCamera,
      offline:window.studyModules.warm?.status==='complete',inspection:!!metrics.inspectionPrepared,
      scratch:!warm||(warm.complete&&!warm.pending),shadows:!renderer.shadowMap.needsUpdate,
      hd:app.paintState.name==='plain'||app.paintState.quality==='hd',
      tile:!tile.inFlight&&(tile.desired?tile.active!==0&&tile.committed&&
        ['side','epoch','left','bottom','width','pixelWidth','pixelHeight'].every(k=>tile.desired[k]===tile.committed[k]):!tile.committed),
      pose:app.panels.entries.every(p=>Math.abs(p.value-p.target)<1e-5)};
    if(Object.values(gates).some(v=>!v)){frames=0;previous=null;await pause(140);continue;}
    // The batch API resolves only after slot handoffs, after-paint callbacks
    // and worker LOD publications. Do not count scratch/preview renders.
    if(app.batches){
      let timer;
      try{
        await Promise.race([app.batches.whenSettled(),new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(Error('Apron batch queue did not settle in '+env)),Math.max(0,end-performance.now()));
        })]);
      }finally{clearTimeout(timer);}
    }
    const key=JSON.stringify([matrix(),renderer.info.memory.geometries,renderer.info.memory.textures,renderer.info.programs.length,
      app.paintChart.stats.commits,warm?.colorDraws,warm?.shadowDraws,renderer.getPixelRatio()]);
    if(key!==previous){previous=key;stableAt=performance.now();frames=0;}
    if(++frames>=3&&performance.now()-stableAt>=250){
      const sample={...q.lastMain,memory:{...renderer.info.memory},programs:renderer.info.programs.length},programs=renderer.info.programs;
      sample.environment=env;sample.mainSerial=q.mainSerial;
      sample.programKeys=programs.map(p=>{
        let hash=2166136261;
        for(let j=0;j<p.cacheKey.length;j++)hash=Math.imul(hash^p.cacheKey.charCodeAt(j),16777619);
        return {key:(hash>>>0).toString(16),name:p.name,id:p.id,uses:p.usedTimes};
      });
      return sample;
    }
  }
  throw Error('Apron round-trip did not settle in '+env+': '+JSON.stringify(gates));
}

module.exports=async function checkApron({run:cdpEvaluate,call,ready,capture,folder,offlineViewer,errors,remoteRequests}){
  // Chromium may collect the outer DevTools promise during a long in-page
  // triangle survey. Retain it until the next evaluation in this document.
  const run=expression=>cdpEvaluate('window.__apronVerificationPending=Promise.resolve().then(()=>('+expression+'))');
  const images=folder;fs.mkdirSync(images,{recursive:true});
  await call('Page.navigate',{url:offlineViewer+'?environment=studio'});
  await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
  await call('Page.setWebLifecycleState',{state:'active'});await ready();
  await run('('+installCameraProbe.toString()+')()');
  await run("document.querySelector('[data-photo=quarter]').click()");
  async function until(expression){
    for(let i=0;i<110;i++){if(await run(expression))return;await delay(160);}
    const diagnostic=await run("({environment:document.querySelector('#viewport')?.dataset.environment,note:document.querySelector('#environment-note')?.textContent,warning:window.apronWarning})");
    throw Error('Timed out waiting for '+expression+' '+JSON.stringify(diagnostic));
  }
  await until('!!window.inspection?.scene');
  await run("(()=>{const warn=console.warn;console.warn=(...args)=>{window.apronWarning=args.map(e=>e?.stack||String(e)).join(' ');warn.apply(console,args);};})()");
  await run("document.querySelector('[data-environment=apron]').click()");
  await until('inspection.scene.userData.lessonApp.apron?.active===true');
  const report={screens:[]};
  await run(`(()=>{
    const app=inspection.scene.userData.lessonApp,a=app.apron;
    const q=window.apronTest={app,a,state:a.state,ports:a.ports};
    q.parts=()=>a.pits.inspect();
    const lines=q.parts().lines;
    q.buffers=Object.fromEntries(Object.entries(lines).map(([k,l])=>[k,l.mesh.geometry.attributes.position.array]));
    q.physical=()=>{
      const p=q.parts(),f=p.fuelPanel;
      const pixelHash=(x,ctx)=>{
        const rgba=ctx.getImageData(x-36,65,72,28).data;
        let hash=2166136261;
        for(let i=1;i<rgba.length;i+=4)hash=Math.imul(hash^rgba[i],16777619);
        return hash>>>0;
      };
      return {lids:Object.fromEntries(Object.entries(p.lids).map(([k,o])=>[k,o.rotation.z])),
        deployed:Object.fromEntries(Object.entries(p.hoses).map(([k,o])=>[k,o.visible])),
        errors:Object.fromEntries(['power','pca','water','wing'].map(k=>[k,p.connectors[k].position.distanceTo(p.ports[k==='wing'?'fuel':k])])),
        reused:Object.keys(q.buffers).every(k=>q.buffers[k]===p.hoses[k].geometry.attributes.position.array),
        fuelDigits:f?.readings?.slice(),pixels:f&&[90,238,386].map(x=>pixelHash(x,f.board.map.image.getContext('2d'))),
        blue:f?.lamps.map(m=>m.emissiveIntensity),p19:p.powerLamps?.map(m=>m.emissiveIntensity),
        displays:p.tanks.map(m=>({visible:m.visible,level:m.userData.fillFraction??0,top:m.geometry.attributes.position.getY(2)})),
        actualLevels:a.state.fuel.levels.slice(),water:a.state.water,warning:p.warning.visible,roller:p.roller.visible};
    };
    q.steps=async(test,n,label)=>{
      for(let i=0;i<n;i++){
        if(test())return i;
        await a.advance(.1);app.panels.advance(.1,false);app.maintenance.advance(.1,false);
        if((i%8)===0)await new Promise(resolve=>setTimeout(resolve,0));
      }
      if(!test())throw Error(label+' timed out '+JSON.stringify(a.state).slice(0,2000));
      return n;
    };
    q.pose=(pt,offset,fov=38,up=[0,1,0])=>{
      const target=Array.isArray(pt)?pt:pt.toArray();
      app.nav.lookFrom(target,offset,true,up,fov);
      for(let i=0;i<50;i++)app.nav.advanceFlight(.1,false);
      app.root.updateWorldMatrix(true,true);app.invalidate();
    };
    q.frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const renderer=app.renderer,render=renderer.render;
    q.renderCounts=()=>{
      const info=renderer.info,{calls,triangles,lines,points,frame}=info.render;
      return {calls,triangles,lines,points,frame,memory:{...info.memory},programs:info.programs.length};
    };
    q.peak={frames:0,byCalls:null,byTriangles:null};q.mainSerial=0;
    renderer.render=function(...args){
      const out=render.apply(this,args);
      if(args[0]===app.scene&&args[1]===app.nav.camera&&renderer.getRenderTarget()===null){
        q.mainSerial++;
        if(q.measureTrips)q.lastMain=q.renderCounts();
      }
      if(a.active&&args[0]===app.scene){
        const sample=q.renderCounts(),p=q.peak;p.frames++;
        if(!p.byCalls||sample.calls>p.byCalls.calls)p.byCalls=sample;
        if(!p.byTriangles||sample.triangles>p.byTriangles.triangles)p.byTriangles=sample;
      }
      return out;
    };
    q.sampleRender=async()=>{
      const before=renderer.info.render.frame;
      for(let i=0;i<8&&before===renderer.info.render.frame;i++){app.invalidate();await q.frame();}
      const sample=q.renderCounts();
      if(before===sample.frame||!sample.calls||!sample.triangles)throw Error('No new rendered frame during apron profiling');
      return sample;
    };
    q.initialAssets={controller:a,vehicles:a.vehicles,pits:a.pits,scenery:a.scenery,root:a.group};
    q.resourceIdentity=()=>{
      const geometries=new Set(),materials=new Set(),textures=new Set();
      a.group.traverse(o=>{
        if(o.geometry)geometries.add(o.geometry.uuid);
        for(const m of [].concat(o.material??[])){
          materials.add(m.uuid);for(const val of Object.values(m))if(val?.isTexture)textures.add(val.uuid);
        }
      });
      return [geometries,materials,textures].map(ids=>[...ids].sort());
    };
    q.restoreRender=()=>{renderer.render=render;};
  })()`);
  const evalQA=expression=>run(`(async()=>{const {app,a,state,ports,parts,physical,steps,pose,frame}=apronTest;return ${expression}})()`);
  const command=(id,value)=>evalQA(`(({id,value})=>{
    if(id==='target'||id==='valve'){
      const input=document.querySelector('[data-apron-'+id+'="'+value.index+'"]');
      if(id==='target')input.value=value.value;else input.checked=value.value;
      input.dispatchEvent(new Event('change',{bubbles:true}));return;
    }
    const buttons=[...document.querySelectorAll('[data-apron-action="'+id+'"]')];
    const b=buttons.find(node=>node.dataset.value===String(value))??buttons.find(node=>!node.dataset.value);
    if(!b)throw Error('Missing apron button '+id);
    b.click();
  })(${JSON.stringify({id,value})})`);
  const stepTo=(cond,n=350)=>evalQA('await steps(()=>('+cond+'),'+n+','+JSON.stringify(cond)+')');
  async function photo(name,at,offset,fov){
    if(at)await evalQA('pose('+at+','+JSON.stringify(offset)+','+(fov??38)+')');
    await evalQA('await frame()');await capture(path.join(images,name+'.png'));report.screens.push(name+'.png');
    console.log('Apron screenshot '+name);
  }
  report.practice=await require('./apron-practice-check.cjs')({call,run,evalQA,until,stepTo,photo});
  await run("document.querySelector('[data-apron-action=mode][data-value=auto]').click()");
  await until("apronTest.state.operationMode==='auto'");
  const idle=await evalQA('physical()');
  assert(Object.values(idle.deployed).every(v=>!v),'A hose was visible at an idle ground pit.');
  assert(Object.values(idle.lids).every(v=>v===0),'Idle well not closed.');
  assert.equal(await evalQA('ports.pitHoles.length'),5,'Two circular hydrant covers and three service wells');
  await photo('01-stand-day','[-1,1.5,-.5]',[-36,32,-41],53);
  report.rendering={standby:await evalQA('await apronTest.sampleRender()')};
  for(const key of ['power','pca','water'])await command(key,true);
  await stepTo('state.connected.power&&state.connected.pca&&state.connected.water&&state.water>.01');
  const services=report.serviceConnections=await evalQA('physical()');
  for(const k of ['power','pca','water']){
    assert(services.deployed[k]&&Math.abs(services.lids[k])>1.4,k+' lid and flexible line');
    assert(services.errors[k]<.004,k+' did not physically mate to the socket: '+services.errors[k]+' m');
  }
  assert(services.p19[0]>1&&services.p19[1]===0,'P19 CONNECTED / NOT IN USE lamps');
  assert(services.reused,'Cable geometry buffers changed during payout');
  report.pcaRoute=await evalQA(`(${inspectPca.toString()})(await import('three'),app,parts(),${geometry.toString()})`);
  assert(report.pcaRoute.socketAxisCos>.995,'PCA hose misses the collar axis');
  await photo('02-utilities','ports.power.clone().multiplyScalar(.60).addScaledVector(ports.pca,.40)',[-8,5,-16],40);
  await photo('12-pca','ports.pca.clone().multiplyScalar(.64).addScaledVector(parts().pitBodies.pca.position,.36)',[-1.6,-.36,2.7],45);
  await photo('14-pca-side','ports.pca.clone().lerp(parts().pitBodies.pca.position,.50)',[-2.45,-.06,-1.69],39);
  await photo('13-water','ports.water.clone().multiplyScalar(.64).addScaledVector(parts().pitBodies.water.position,.36)',[1.9,-.2,-2.8],45);
  await command('fuel',true);
  await stepTo('state.vehicles.fuel.travel===1');
  const initialKg=await evalQA('state.fuel.levels.slice()');
  await command('start',true);
  report.interlock=await evalQA('({filling:state.fuel.filling,levels:state.fuel.levels.slice(),message:state.message})');
  assert.equal(report.interlock.filling,false,'Pump ran with bonding lead disconnected');
  assert.deepEqual(report.interlock.levels,initialKg);
  assert(report.interlock.message,'Missing instructor interlock message');
  await run("document.querySelector('[data-apron-message]').scrollIntoView({block:'center'})");
  await photo('04-refuel-interlock','a.vehicles.anchors().fuelInlet',[-6.5,3,-7.2],48);
  await command('bond',true);await stepTo('state.bond===1');
  await command('couple',true);await stepTo('state.wingHose===1&&state.pits.fuel.hose===1');
  const arming=await evalQA('physical()');
  assert(arming.warning&&arming.roller&&arming.deployed.fuel&&arming.deployed.wing&&arming.deployed.bond,'Bond clip, Ex sign or wheeled hose cradle missing');
  assert(Math.abs(arming.lids.fuel)>1.4&&arming.errors.wing<.004,'Fuel plug alignment or lid opening');
  const wrongInlet=await evalQA("parts().connectors.fuel.position.distanceTo(a.vehicles.anchors().fuelInlet)");
  assert(wrongInlet<.008,'Hydrant hose misses dispenser inlet by '+wrongInlet+' m');
  await photo('03-hydrant-pit','parts().pitBodies.fuel.position',[1.2,1.4,-2.3],42);
  report.hoseClearances=await run(`(async()=>{
    const {a,app,parts}=apronTest,props=parts(),T=await import('three'),probe=(${geometry.toString()})(T,new T.Group());
    const clone=JSON.parse(JSON.stringify(a.state)),anchors=a.vehicles.anchors();
    props.root.updateWorldMatrix(true,true);
    const keys=['fuel','power','pca','water'],obstacles=Object.fromEntries(keys.map(k=>[k,probe.tree(probe.triangles(props.lids[k]))]));
    let poses=0;
    try{
      for(let j=1;j<=20;j++){
        const f=j/20;for(const k of keys)clone.pits[k].hose=f;
        a.pits.update(clone,anchors,.10);props.root.updateWorldMatrix(true,true);
        for(const k of keys){
          props.hoses[k].geometry.computeBoundingBox();
          probe.clearance([props.hoses[k],props.connectors[k]],obstacles[k],k+' hose/hinged lid deployment='+f);
          poses++;
        }
      }
    }finally{a.pits.update(a.state,anchors,0);}
    return {intersections:0,poses};
  })()`);
  for(let i=0;i<3;i++){
    const limit=await evalQA('state.fuel.capacities['+i+']');
    await command('target',{index:i,value:Math.min(limit,initialKg[i]+800)});
    await command('valve',{index:i,value:true});
  }
  await command('xray',true);await command('start',true);
  await stepTo('state.fuel.filling&&state.fuel.levels.every((kg,i)=>kg>'+JSON.stringify(initialKg)+'[i]+6)');
  const flowing=report.flowing=await evalQA('physical()');
  assert(flowing.blue.every(i=>i>1)&&flowing.actualLevels.every((x,i)=>x>initialKg[i]),'Three physical pilot lights/flows');
  assert(flowing.pixels.every((h,i)=>h!==arming.pixels[i]),'Fuel mass changed without redrawing P15 LCD pixels');
  assert(flowing.displays.every((m,i)=>m.visible&&m.level>0&&m.level<1&&m.top>arming.displays[i].top),'Visible tank-shaped fuel surfaces did not rise');
  const lbErr=flowing.fuelDigits.map((n,i)=>Math.abs(Number(n)-flowing.actualLevels[i]*2.20462262));
  assert(lbErr.every(e=>e<18),'Physical P15 readings do not track the mass in pounds: '+lbErr);
  await command('xray',false);
  await photo('05-refuelling','ports.fuel.clone().lerp(parts().pitBodies.fuel.position,.45)',[7.3,3.2,-10.2],51);
  report.p15Sightline=await evalQA(`await (async()=>{
    const T=await import('three'),p=parts(),rack=p.fixtures.fuel,v=(x,y,z)=>new T.Vector3(x,y,z);
    app.scene.updateMatrixWorld(true);
    const at=(x,y,z)=>rack.localToWorld(v(x,y,z)),face=at(0,0,.6);
    const sight=[at(-6.9,2.45,6.8),at(-9.4,3.3,3.0),at(-6,-4,.8),
      ...[90,238,386].flatMap(x=>[79,145].map(y=>at(5.1+(x/512-.5)*13.2,.25+(.5-y/256)*11.2,.95))),
      at(10,5,.74),at(10,-4,.74)];
    const obstacles=[];a.vehicles.records.fuel.root.traverseVisible(m=>{if(m.isMesh)obstacles.push(m)});
    const dir=v(0,0,0),ray=new T.Raycaster(),upright=v(0,1,0).transformDirection(rack.matrixWorld);
    // Look for an observer position between the guardrail and the wing, with
    // a clear view of both the connected nozzle and the three physical LCDs.
    let best;
    for(const depth of [.80,.67,.95])for(const dx of [.14,-.12,.26,0])for(const dy of [.08,-.14,.22]){
      const eye=at(dx/.0254,dy/.0254,depth/.0254);
      const clear=sight.filter(target=>{
        dir.subVectors(target,eye);ray.near=0;ray.far=dir.length()-.01;
        ray.set(eye,dir.normalize());return !ray.intersectObjects(obstacles,false).length;
      }).length;
      if(!best||clear>best.clear)best={eye,clear};
    }
    if(best.clear!==sight.length)throw Error('Refuel camera obscured by platform rail '+best.clear+'/'+sight.length);
    pose(face,best.eye.sub(face).toArray(),48,upright.toArray());
    return best.clear;
  })()`);
  await photo('06-refuel-panel');
  await command('xray',true);
  await run("document.querySelector('[data-apron-target]').scrollIntoView({block:'center'})");
  await photo('07-tank-levels','[0,2.4,.2]',[-19,26,-22],43);
  await stepTo('!state.fuel.filling&&state.fuel.levels.every((kg,i)=>Math.abs(kg-state.fuel.targets[i])<.1)',4000);
  const finished=report.filled=await evalQA('physical()');
  assert(finished.blue.every(v=>v===0),'Valve lights stayed on at preset mass.');
  assert(finished.displays.every((m,i)=>m.top>flowing.displays[i].top),'Tank geometry did not follow final fuel quantities');
  await command('xray',false);
  for(const k of ['belt','stairs'])await command(k,true);
  await stepTo('state.vehicles.belt.rails===1&&state.vehicles.stairs.rails===1&&app.panels.get("door-l1").value>.99&&app.panels.get("cargo-forward").value>.99');
  await command('baggage',1);
  await photo('08-baggage','ports.cargo.clone().lerp(a.vehicles.anchors().beltTip,.5)',[-4.5,2.5,-8],50);
  const belt=await evalQA('a.vehicles.telemetry().belt');
  await command('baggage',-1);await evalQA("await steps((()=>{let n=0;return ()=>n++>12})(),25,'reverse belt')");
  const reverse=await evalQA('a.vehicles.telemetry().belt');
  assert(belt.bags.length&&reverse.bags.length&&JSON.stringify(belt.bags)!==JSON.stringify(reverse.bags),'Belt cargo did not travel');
  await photo('09-boarding','ports.stairs',[-5.6,2,8],47);
  const sampleLight=()=>evalQA(`(${sampleApronIllumination.toString()})(await import('three'),app,a)`);
  const dayLuminance=await sampleLight();
  await command('dusk',true);
  report.dusk=await evalQA('({scene:a.scenery.diagnostics(),beacons:a.vehicles.telemetry()})');
  assert(report.dusk.scene.dusk&&report.dusk.scene.floodIntensity>0&&report.dusk.scene.aircraftLights,'Dusk mast or aircraft lights');
  assert(Object.values(report.dusk.beacons).every(record=>record.beacon>0),'Amber vehicle beacons');
  report.dusk.pavementLuminance={day:dayLuminance,dusk:await sampleLight()};
  const dim=report.dusk.pavementLuminance.dusk;
  assert(dim.ambient<dayLuminance.ambient*.78,'Dusk pavement did not darken: '+JSON.stringify(report.dusk.pavementLuminance));
  assert(dim.underFlood>dim.withoutFlood+12,'Floodlight pool did not light the concrete: '+JSON.stringify(dim));
  await photo('10-dusk','[-1,1.6,0]',[26,12,31],53);
  await command('dusk',false);
  for(const k of ['water','power','pca','fuel','belt','stairs'])await command(k,false);
  await stepTo('Object.values(state.pits).every(p=>p.lid<.001&&p.hose<.001)&&Object.values(state.vehicles).every(v=>v.travel<.001)&&state.bond<.001&&state.wingHose<.001',750);
  report.withdrawn=await evalQA('physical()');assert(report.withdrawn.reused);
  assert(Object.values(report.withdrawn.deployed).every(v=>!v),'Ground line left deployed');
  for(const id of ['external-power','conditioned-air','potable-water','pressure-refuel','cargo-forward','door-l1'])
    assert((await evalQA('app.panels.get('+JSON.stringify(id)+').target'))===0,'Service leaf left open: '+id);
  await evalQA('await a.reset()');
  report.vehicleClearance=await run(`(async()=>{const {app,a,ports}=apronTest;return (${survey.toString()})(await import('three'),app,a.vehicles,ports,${geometry.toString()})})()`);
  report.placards=await run(`(${placards.toString()})(apronTest.app)`);
  await evalQA("void await app.panels.set('door-r2',true,true)");
  await evalQA(`(()=>{const e=app.panels.get('door-r2'),ink=e.leaf.getObjectByName('door-opening-and-slide-placards');
    const {uv,position}=ink.geometry.attributes,target=ports.fuel.clone().set(0,0,0),v=target.clone();let n=0;
    const map=ink.material.map,rects=['EXIT','SLIDE ARMED'].map(label=>map.userData.placardRects[label]);
    for(let i=0;i<position.count;i++){
      const x=uv.getX(i)*map.image.width,y=(1-uv.getY(i))*map.image.height;
      if(rects.some(([l,t,r,b])=>x>=l-.001&&x<=r+.001&&y>=t-.001&&y<=b+.001)){
        target.add(v.fromBufferAttribute(position,i));n++;
      }
    }
    if(!n)throw Error('No printed lettering found for the slide placard view');
    ink.localToWorld(target.multiplyScalar(1/n));
    const inward=ports.fuel.clone().set(0,0,1).transformDirection(ink.matrixWorld).multiplyScalar(.73);
    pose(target,[inward.x,inward.y,inward.z],45);})()`);
  await photo('11-slide-armed');await evalQA("void await app.panels.set('door-r2',false,true)");
  await command('demo',true);await stepTo('state.demo&&state.connected.power');
  await command('pause',true);
  const pauseSnapshot=await evalQA('JSON.stringify([state.vehicles,state.fuel.levels,state.pits])');
  await evalQA("await steps((()=>{let n=0;return ()=>n++>14})(),20,'pause')");
  assert.equal(await evalQA('JSON.stringify([state.vehicles,state.fuel.levels,state.pits])'),pauseSnapshot,'Paused exercise advanced');
  await command('pause',false);await stepTo('state.fuel.filling&&state.baggageDirection!==0&&state.vehicles.stairs.rails===1',1300);
  await evalQA('pose([-1,1.5,-.5],[-36,32,-41],53)');
  report.rendering.concurrent=await evalQA('await apronTest.sampleRender()');
  await stepTo('!state.demo&&!state.running',12000);
  report.exercise=await evalQA('({demo:state.demo,vehicles:a.vehicles.telemetry(),pits:state.pits,connected:state.connected})');
  assert(Object.values(report.exercise.vehicles).every(v=>v.travel===0),'Exercise ended before equipment withdrawal');
  await command('belt',true);await stepTo('state.vehicles.belt.travel>.40&&state.vehicles.belt.travel<.85');
  const outward=await evalQA('a.vehicles.telemetry().belt');
  await command('belt',false);await stepTo('state.vehicles.belt.travel<'+(outward.travel-.12));
  const back=await evalQA('a.vehicles.telemetry().belt');
  assert(back.spin>outward.spin&&back.travel<outward.travel,'Recalled vehicle kept spinning its wheels forward');
  await stepTo('state.vehicles.belt.travel===0');
  await command('fuel',true);await stepTo('state.vehicles.fuel.travel===1');
  await command('bond',true);await stepTo('state.bond===1');
  await command('couple',true);await stepTo('state.wingHose>.35&&state.wingHose<.9');
  const interruptedWing=await evalQA('state.wingHose');
  await command('fuel',false);
  const fuelReverse=await evalQA(`await steps(()=>{
    if(state.wingHose>.001&&app.panels.get('pressure-refuel').value<.999)throw Error('Wing door closed on the hose');
    if(state.pits.fuel.hose>.001&&state.pits.fuel.lid<.999)throw Error('Hydrant cover closed on the ground line');
    if((state.wingHose>.001||state.pits.fuel.hose>.001||state.bond>.001)&&state.vehicles.fuel.travel<.999)throw Error('Dispenser pulled away while connected');
    return state.vehicles.fuel.travel===0&&state.pits.fuel.lid===0;
  },300,'Reverse partial fuelling connection')`);
  await command('power',true);await stepTo('state.pits.power.hose>.28&&state.pits.power.hose<.88');
  await command('power',false);
  const powerReverse=await evalQA(`await steps(()=>{
    if(state.pits.power.hose>.001&&(state.pits.power.lid<.999||app.panels.get('external-power').value<.999))
      throw Error('P19 lid or door closed on a retreating connector');
    return state.pits.power.lid===0&&app.panels.get('external-power').value===0;
  },200,'Reverse partial P19 connection')`);
  await command('demo',true);await stepTo('state.pits.pca.hose>.1&&state.demo');
  await command('pause',true);await command('reset',true);
  const rested=await evalQA('({paused:state.paused,demo:state.demo,open:Object.values(state.pits).some(p=>p.lid||p.hose),lines:Object.values(physical().deployed).some(Boolean)})');
  assert.deepEqual(rested,{paused:false,demo:'',open:false,lines:false});
  await command('water',true);await command('stairs',true);
  await stepTo('state.connected.water&&state.vehicles.stairs.travel>0');
  report.interrupted={outboundWheelRad:outward.spin,retreatWheelRad:back.spin,wingFraction:interruptedWing,
    wingRetractionSteps:fuelReverse,powerRetractionSteps:powerReverse,pausedReset:rested};
  await run("document.querySelector('[data-environment=studio]').click()");
  await until('!apronTest.a.active');assert.equal(await evalQA('parts().root.parent.visible&&parts().root.visible'),false);
  assert(await evalQA("Object.values(state.pits).every(p=>!p.lid&&!p.hose)&&Object.values(state.vehicles).every(v=>!v.travel)&&app.panels.get('potable-water').target===0&&!Object.values(physical().deployed).some(Boolean)"),'Apron state survived a switch to the studio');
  await run('void (apronTest.measureTrips=true, apronTest.resourcesAt='+settledApronResources.toString()+')');
  const sameView='pose([-1,1.5,-.5],[-36,32,-41],53)';
  report.rendering.roundTrips=[];
  for(let i=0;i<4;i++){
    await run("document.querySelector('button[data-environment=apron]').click()");
    await until('apronTest.a.active');await evalQA(sameView);
    const entered=await evalQA(`await (async()=>{
      const {initialAssets:cache,resourceIdentity}=apronTest;
      if(app.apron!==cache.controller||a.group!==cache.root||a.pits!==cache.pits||a.vehicles!==cache.vehicles||a.scenery!==cache.scenery)
        throw Error('Re-entering the apron rebuilt its cached controller or scene');
      const assets=resourceIdentity(),serialized=JSON.stringify(assets);
      if(apronTest.warmAssets&&serialized!==apronTest.warmAssets)throw Error('Apron meshes or materials replaced on re-entry');
      apronTest.warmAssets=serialized;
      if(!physical().reused)throw Error('Entering the scene replaced dynamic hose buffers');
      return {resources:await apronTest.resourcesAt(apronTest,true),cached:assets.map(a=>a.length)};
    })()`);
    await run("document.querySelector('button[data-environment=studio]').click()");
    await until('!apronTest.a.active');await evalQA(sameView);
    const exited=await evalQA('await apronTest.resourcesAt(apronTest,false)');
    report.rendering.roundTrips.push({entered,exited});
  }
  // The first visit warms first-use camera/lighting variants. Subsequent
  // visits must consume exactly the same live GPU resources in both states.
  for(const field of ['entered','exited']){
    const records=report.rendering.roundTrips.slice(1).map(row=>field==='entered'?row.entered.resources:row.exited);
    for(const row of records){
      assert.deepEqual(row.memory,records[0].memory,'GPU resources changed on repeated '+field+' state');
      const first=records[0].programKeys,has=(list,key)=>list.some(p=>p.key===key);
      const added=row.programKeys.filter(p=>!has(first,p.key)),removed=first.filter(p=>!has(row.programKeys,p.key));
      assert.equal(row.programs,records[0].programs,'Shader program count changed in '+field+' state: '+JSON.stringify({added,removed}));
      assert.deepEqual(row.programKeys.map(p=>p.key).sort(),first.map(p=>p.key).sort(),'Shader program variants changed in '+field+' state');
    }
  }
  report.rendering.observedPeak=await evalQA('apronTest.peak');
  await evalQA('apronTest.restoreRender()');
  assert.deepEqual(errors,[]);assert.deepEqual(remoteRequests,[]);
  return {...report,consoleErrors:errors,httpRequests:remoteRequests};
};
