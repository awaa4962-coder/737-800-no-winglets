const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {setTimeout:wait}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

module.exports=async function geometry13(ctx){
  const {call,run,capture,folder,offlineViewer}=ctx;
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    const nativeGet=WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension=function(name){
      return name==='WEBGL_multi_draw'?null:nativeGet.call(this,name);
    };
    // Capture actual native EBO storage, including lazy native meshes, the
    // shadow pass and software streams warmed by this same renderer. Driver
    // residency is not exposed; BUFFER_SIZE is the WebGL allocation size.
    const nativeData=WebGL2RenderingContext.prototype.bufferData,nativeDelete=WebGL2RenderingContext.prototype.deleteBuffer;
    const allocations=new Map();
    WebGL2RenderingContext.prototype.bufferData=function(target,...args){
      const res=nativeData.call(this,target,...args);
      if(target===this.ELEMENT_ARRAY_BUFFER){
        const id=this.getParameter(this.ELEMENT_ARRAY_BUFFER_BINDING);
        if(id)allocations.set(id,this.getBufferParameter(target,this.BUFFER_SIZE));
      }
      return res;
    };
    WebGL2RenderingContext.prototype.deleteBuffer=function(buffer){allocations.delete(buffer);return nativeDelete.call(this,buffer);};
    window.nativeElementStorage=()=>({buffers:allocations.size,bytes:[...allocations.values()].reduce((n,b)=>n+b,0)});`});
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:882,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:offlineViewer+'?livery=plain&environment=studio'});await ctx.ready();
  await run('('+installCameraProbe.toString()+')()');
  await run("document.querySelector('[data-photo=baydetail]').click()");
  const until=async expression=>{for(let i=0;i<120;i++){if(await run(expression))return;await wait(100);}throw Error(expression);};
  await until('window.inspection?.scene?.userData.lessonApp?.nav.photo==="baydetail"');
  const init=await run(`(async()=>{
    const app=inspection.scene.userData.lessonApp,T=await import('three'),renderer=app.renderer;
    const cam=app.nav.camera,ell=renderer.domElement;
    for(let i=0;i<40&&app.nav.flight.active;i++)app.nav.advanceFlight(.1);
    cam.updateMatrixWorld();renderer.setPixelRatio(1);renderer.setSize(1094,828,false);
    const gl=renderer.getContext();
    function draw(mode,n){
      app.batches.setGeometryPolicy(mode);
      const times=[],pixel=new Uint8Array(4);
      for(let i=0;i<n+2;i++){
        const start=performance.now();renderer.render(app.scene,app.nav.camera);
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        if(i>=2)times.push(performance.now()-start);
      }
      const stats=app.scene.userData.batchMetrics;
      let submitted=0;
      for(const proxy of app.scene.getObjectByName('Aircraft draw batches').children)
        if(proxy.visible&&proxy.isMesh)submitted+=proxy.geometry.drawRange.count/3;
      times.sort((a,b)=>a-b);
      return {triangles:renderer.info.render.triangles,calls:renderer.info.render.calls,batched:submitted,
        medianMs:times[Math.floor(times.length/2)],p95Ms:times[Math.ceil(times.length*.95)-1],
        nativeElementStorage:window.nativeElementStorage(),
        maxSpans:stats.maxSpans,fullIndexBytes:stats.fullIndexBytes,alternateIndexBytes:stats.alternateIndexBytes,
        coarseCPUBytes:stats.coarseCPUBytes,shadowIndexBytes:stats.shadowIndexBytes,overflowBuckets:stats.overflowBuckets,
        outside:stats.outsideSlotTriangles,eye:app.nav.camera.position.toArray(),
        eyeFromCenter:app.nav.camera.position.clone().sub(app.batches.domainCenter).normalize().toArray()};
    }
    function pixels(mode){
      app.batches.setGeometryPolicy(mode);renderer.render(app.scene,app.nav.camera);
      const w=renderer.domElement.width,h=renderer.domElement.height,bytes=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes);return bytes;
    }
    const portalDiff=()=>{
      // Allow streamed variants, cached shadows and world-bounds sorting to
      // settle after changing a rig pose, before comparing the same scene.
      pixels('hardware-open');pixels('hardware');
      const submissions=()=>app.scene.getObjectByName('Aircraft draw batches').children
        .filter(o=>o.visible).map(o=>[o.id,o.geometry.index.id,o.geometry.drawRange.start,o.geometry.drawRange.count].join(':')).join('/');
      const baseline=pixels('hardware-open'),spanBefore=submissions(),out=pixels('hardware'),spanAfter=submissions();let changed=0,max=0;
      for(let i=0;i<out.length;i+=4){
        let d=0;for(let c=0;c<3;c++)d=Math.max(d,Math.abs(baseline[i+c]-out[i+c]));
        if(d){changed++;max=Math.max(max,d);}
      }
      return {changed,max,sameSubmissions:spanBefore===spanAfter};
    };
    window.geo13={app,T,draw,portalDiff};
    return {size:[ell.width,ell.height],photo:app.nav.photo};
  })()`);
  assert.deepEqual(init.size,[1094,828]);
  const initialLOD=await run(`(async()=>{
    const {app}=geo13;await app.batches.readyLOD0();
    app.batches.setGeometryPolicy('hardware');
    const all=[...app.batches.entries().values()];
    if(!all.length||!all.every(b=>b.levels[0].indices===b.staticIndices&&b.levels[0].error===0))
      throw Error('Missing exact LOD0 before asynchronous handoff');
    const exactOnly=all.filter(b=>b.levels.length===1).length;
    await app.batches.whenSettled();
    return {exactOnly,coarse:all.filter(b=>b.levels.length>1).length,
      worker:globalThis.__airframeWorkerStats.completed.batchLOD||0};
  })()`);
  assert(initialLOD.exactOnly>0&&initialLOD.coarse>0&&initialLOD.worker>0,JSON.stringify(initialLOD));
  const result={init,initialLOD,full:await run("geo13.draw('full',7)"),hardware:await run("geo13.draw('hardware',7)"),
    software:await run("geo13.draw('software',7)")};
  await capture(path.join(folder,'main-well.png'));
  const compare=await run(`(()=>{
    const {app,T}=geo13,m=app.scene.userData.batchMetrics,camera=app.nav.camera,p=camera.position.clone(),aim=app.nav.controls.target.clone();
    geo13.draw('hardware',1);
    const start=m.indexUploads,write=m.geometryWrites,g=app.root.getObjectByName('installed-fan');
    const tires=[];app.root.traverse(o=>{if(o.userData.tireLevels)tires.push(o);});
    const fingerprint=t=>[t.geometry.index.count,t.geometry.drawRange.start,t.geometry.drawRange.count,t.geometry.index.uuid||t.geometry.index.id].join('/');
    const original=tires.map(fingerprint);
    function picks(){
      return tires.map(t=>{
        const geo=t.geometry;geo.computeBoundingBox();
        const bbox=geo.boundingBox,target=new T.Vector3();bbox.getCenter(target);
        target.y+=bbox.max.y*.90;target.z=bbox.min.z;
        target.applyMatrix4(t.matrixWorld);
        const direction=new T.Vector3(0,0,1).transformDirection(t.matrixWorld);
        const ray=new T.Raycaster(target.clone().addScaledVector(direction,-1.4),direction);
        const h=ray.intersectObject(t,false)[0];return h&&[h.faceIndex,...h.uv.toArray(),h.distance];
      });
    }
    const before=picks();
    let portalChecks=[geo13.portalDiff()];
    for(let i=0;i<6;i++){camera.position.copy(p).sub(aim).applyAxisAngle(new T.Vector3(0,1,0),i*.75).add(aim);
      camera.lookAt(aim);camera.updateMatrixWorld();
      portalChecks.push(geo13.portalDiff());
    }
    const nearEye=g.localToWorld(new T.Vector3(490,0,0));
    const fanStates=[-1,1].map(s=>{
      camera.position.copy(nearEye).add(new T.Vector3(s*14,0,0));camera.lookAt(nearEye);camera.updateMatrixWorld();
      return app.batches.inletVisibility(g,camera,828).visible;
    });
    camera.position.copy(nearEye);camera.updateMatrixWorld();
    const inside=app.batches.inletVisibility(g,camera,828).visible;
    camera.position.copy(p);camera.lookAt(aim);camera.updateMatrixWorld();geo13.draw('hardware',1);
    return {tireSources:original,tireAfter:tires.map(fingerprint),wheelHits:before,afterHits:picks(),
      portalChecks,fanStates,inside,orbitUploads:m.indexUploads-start,staticWrites:m.geometryWrites-write};
  })()`);
  Object.assign(result,compare);
  result.empty=await run(`(()=>{
    const {app,T}=geo13,c=app.nav.camera,old=c.position.clone(),q=c.quaternion.clone();
    const gl=app.renderer.getContext(),write=gl.bufferSubData;
    let writes=0;
    try{
      gl.bufferSubData=function(target,...args){
        if(target===gl.ELEMENT_ARRAY_BUFFER)writes++;
        return write.call(this,target,...args);
      };
      c.position.set(3000,2400,3000);c.lookAt(4000,3400,4000);c.updateMatrixWorld();
      const frame=geo13.draw('software',1);
      return {batched:frame.batched,indexSubUploads:writes};
    }finally{
      gl.bufferSubData=write;c.position.copy(old);c.quaternion.copy(q);c.updateMatrixWorld();
      geo13.draw('hardware',1);
    }
  })()`);
  result.passages={};
  const click=selector=>run('document.querySelector('+JSON.stringify(selector)+').click()');
  const passage=async(name,pose)=>{
    if(pose)await run('inspection.pose('+pose.map(JSON.stringify).join(',')+')');
    await run('geo13.app.batches.whenSettled()');
    result.passages[name]=await run('geo13.portalDiff()');
  };
  await passage('belly',[[701,752,0],[.01,-1,.02],4.3]);
  await passage('windscreen',[[20,844,0],[-.45,.3,.8],3.1]);
  async function snapshot(region){
    return run(`(async()=>{
      const {app}=geo13;await app.batches.whenSettled();
      const changing=new Set();
      if(${JSON.stringify(region)}==='section'){
        let shell;app.root.traverse(o=>{if(o.userData.engineSide===-1&&o.getObjectByName('nacelle'))shell=o.getObjectByName('nacelle');});
        if(!shell)throw Error('Missing selected nacelle before section test');shell.traverse(o=>changing.add(o));
      }else{
        const door=app.panels.get('door-l1');
        // The published frame handle is the common fuselage group. Only this
        // leaf and its explicitly scoped jamb change during the L1 operation.
        if(!door?.leaf)throw Error('Missing L1 leaf');
        door.leaf.traverse(o=>changing.add(o));
        app.root.traverse(o=>{if(o.userData.batchScope==='panel:door-l1')o.traverse(n=>changing.add(n));});
      }
      // Freeze the expected list from the BEFORE scene and the known scope
      // of the operation. Never filter by what happens to survive afterwards.
      geo13.saved=new Map();
      for(const [key,b] of app.batches.entries()){
        if(b.slots.some(s=>changing.has(s.obj)))continue;
        geo13.saved.set(key,{proxy:b.proxy,index:b.packed,alternate:b.alternate,level:b.levels[1],
          indices:b.levels[1]?.indices,sources:new Set(b.slots.map(s=>s.obj))});
      }
      return geo13.saved.size;
    })()`);
  }
  async function retained(expected){
    const checked=await run(`(async()=>{
      const {app}=geo13;await app.batches.whenSettled();let coarse=0;
      for(const [key,old] of geo13.saved){
        const b=app.batches.entries().get(key);
        if(!b||b.proxy!==old.proxy||b.packed!==old.index||b.levels[1]!==old.level||
          b.levels[1]?.indices!==old.indices||old.alternate&&old.alternate!==b.alternate||
          b.slots.length!==old.sources.size||b.slots.some(s=>!old.sources.has(s.obj)))
          throw Error('Missing or replaced predeclared unaffected bucket: '+key);
        if(old.level)coarse++;
      }
      return {stable:geo13.saved.size,coarse};
    })()`);
    assert.equal(checked.stable,expected);assert(checked.stable>10&&checked.coarse>0);return checked;
  }
  const doorExpected=await snapshot('door');
  await run('geo13.app.panels.set("door-l1",.5,true).then(e=>e.value)');
  result.doorRetained=await retained(doorExpected);
  await passage('halfOpenDoor',[[106,818,64],[-.7,.08,1],5.5]);
  await run('geo13.app.panels.set("door-l1",0,true).then(e=>e.value)');
  await click('[data-mode=split]');await until('geo13.app.nav.separated');
  await passage('exploded');
  await click('[data-mode=whole]');await until('!geo13.app.nav.separated');
  const sectionExpected=await snapshot('section');
  await click('[data-engine-side="-1"]');await until('!!geo13.app.engineSection.active');
  result.sectionRetained=await retained(sectionExpected);await passage('section');
  await click('#engine-close');await until('!geo13.app.engineSection.active');
  await click('[data-view=iso]');await until('geo13.app.nav.view==="iso"');
  await run('geo13.app.batches.whenSettled()');
  result.overviewOrtho=await run('geo13.draw("software",1)');
  result.noMultiDraw=await run('!geo13.app.renderer.getContext().getExtension("WEBGL_multi_draw")');
  result.hwOverviewOrtho=await run('geo13.draw("hardware",1)');
  await click('[data-photo=quarter]');await until('geo13.app.nav.photo==="quarter"');
  await run('geo13.draw("hardware",1)');
  await run('inspection.pose([704,814,0],[-.83,.48,1],59)');
  result.hwOverviewPerspective=await run('geo13.draw("hardware",1)');
  result.orbit=await run(`(()=>{
    const {app,T,draw}=geo13,cam=app.nav.camera,p=cam.position.clone(),q=cam.quaternion.clone();
    const target=app.root.localToWorld(new T.Vector3(704,814,0)),frames=[];
    const metrics=app.scene.userData.batchMetrics,start=metrics.indexUploads,writes=metrics.geometryWrites;
    function visit(sample){
      for(let i=0;i<12;i++){
        const angle=(i+.37)*Math.PI/6,y=[-.34,.12,.54][i%3],r=[54,66,78][(i+1)%3];
        const dir=new T.Vector3(Math.cos(angle),y,Math.sin(angle)).normalize();
        cam.position.copy(target).addScaledVector(dir,r);cam.lookAt(target);cam.updateMatrixWorld();
        if(!sample){app.renderer.render(app.scene,cam);continue;}
        const m=draw('hardware',1);
        frames.push({angle,y,r,calls:m.calls,triangles:m.triangles,maxSpans:m.maxSpans,overflowBuckets:m.overflowBuckets});
      }
    }
    const gl=app.renderer.getContext(),data=gl.bufferData,sub=gl.bufferSubData;
    let allocations=0,updates=0,uploadedBytes=0;
    try{
      // Warm GPU object creation and VAOs. Then count real element-buffer
      // writes over the same complete orbit, independently of CPU counters.
      visit(false);
      gl.bufferData=function(target,...args){
        if(target===gl.ELEMENT_ARRAY_BUFFER){allocations++;uploadedBytes+=args[0]?.byteLength||Number(args[0])||0;}
        return data.call(this,target,...args);
      };
      gl.bufferSubData=function(target,...args){
        if(target===gl.ELEMENT_ARRAY_BUFFER){updates++;uploadedBytes+=(args[3]??args[1].length)*args[1].BYTES_PER_ELEMENT;}
        return sub.call(this,target,...args);
      };
      visit(true);
    }finally{
      gl.bufferData=data;gl.bufferSubData=sub;cam.position.copy(p);cam.quaternion.copy(q);cam.updateMatrixWorld();
    }
    return {frames,uploads:metrics.indexUploads-start,writes:metrics.geometryWrites-writes,allocations,updates,uploadedBytes};
  })()`);
  fs.writeFileSync(path.join(folder,'geometry-measured.json'),JSON.stringify(result,null,2));
  assert(result.hardware.batched<=150000,JSON.stringify(result.hardware));
  assert(result.hardware.outside<=40000,JSON.stringify(result.hardware));
  assert(result.software.triangles<=120000,JSON.stringify(result.software));
  assert.equal(result.orbitUploads,0);assert.equal(result.staticWrites,0);
  assert.deepEqual(result.empty,{batched:0,indexSubUploads:0});
  assert.deepEqual(result.tireSources,result.tireAfter);assert(result.wheelHits.length===3&&result.wheelHits.every(Boolean));assert.deepEqual(result.wheelHits,result.afterHits);
  assert.deepEqual(result.fanStates,[true,false]);assert.equal(result.inside,true);
  for(const trial of result.portalChecks)assert.equal(trial.changed,0,JSON.stringify(trial));
  for(const [name,trial] of Object.entries(result.passages)){
    // Compare the actual draw stream as well as color. If every submission
    // is identical, one-LSB lighting dithering is independent of visibility.
    assert(trial.changed===0||trial.sameSubmissions&&trial.max===1,name+' '+JSON.stringify(trial));
  }
  assert(result.noMultiDraw);
  assert(result.hardware.calls<=100,JSON.stringify(result.hardware));
  assert.equal(result.orbit.uploads,0);assert.equal(result.orbit.writes,0);
  assert.equal(result.orbit.allocations,0);assert.equal(result.orbit.updates,0);assert.equal(result.orbit.uploadedBytes,0);
  for(const frame of [result.hardware,result.hwOverviewPerspective,result.hwOverviewOrtho]){
    assert(frame.nativeElementStorage.bytes>0&&frame.nativeElementStorage.buffers>0);
    assert(frame.alternateIndexBytes<=frame.fullIndexBytes,JSON.stringify(frame));
    assert(frame.maxSpans<=3,JSON.stringify(frame));
  }
  for(const frame of result.orbit.frames)assert(frame.maxSpans<=3,JSON.stringify(frame));
  for(const m of [result.hwOverviewOrtho,result.hwOverviewPerspective,...result.orbit.frames])
    assert(m.triangles<=340000&&m.calls<=200,JSON.stringify(m));
  return result;
};
