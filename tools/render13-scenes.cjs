const path=require('node:path');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');
const inventory=require('./performance-inventory.cjs');

// Finish the GPU command stream before ending each measurement. Freeze the
// page simulation within each synchronous block, including belt and fuel state.
function measure(n,cam=inspection.scene.userData.lessonApp.nav.camera){
  const {renderer,scene}=inspection,canvas=renderer.domElement;
  const gl=renderer.getContext(),pixel=new Uint8Array(4),times=[];
  const pose=()=>({projection:cam.type,world:cam.matrixWorld.toArray(),lens:cam.projectionMatrix.toArray()});
  cam.updateMatrixWorld(true);const camera=pose();
  for(let i=-2;i<n;i++){
    const start=performance.now();renderer.render(scene,cam);
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    if(i>=0)times.push(performance.now()-start);
  }
  if(JSON.stringify(pose())!==JSON.stringify(camera))throw Error('Camera moved during synchronous GPU sample');
  const sorted=[...times].sort((a,b)=>a-b);
  return {width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,calls:renderer.info.render.calls,
    triangles:renderer.info.render.triangles,medianMs:sorted[Math.floor(n/2)],p95Ms:sorted[Math.ceil(.95*n)-1],
    camera,css:[canvas.clientWidth,canvas.clientHeight],dpr:renderer.getPixelRatio(),
    shading:scene.userData.renderMetrics?.shading||null,geometry:scene.userData.batchMetrics?.geometryPolicy||null,
    memory:{...renderer.info.memory},samplesMs:times};
}
module.exports=async function({call,run,ready,capture,folder,offlineViewer}){
  const click=s=>run('document.querySelector('+JSON.stringify(s)+').click()');
  const settle=()=>run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  async function until(expr){for(let i=0;i<220;i++){if(await run(expr))return;await delay(80);}throw Error(expr);}
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:882,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:offlineViewer+'?environment=studio&livery=peacock'});await ready();
  await run('('+installCameraProbe.toString()+')()');await click('[data-photo=quarter]');await until('!!inspection.cam');
  await run('void(window.app13=inspection.scene.userData.lessonApp)');
  const scenes={},ab={},sample=(n=12)=>run('('+measure.toString()+')('+n+')');
  const device=await run(`(()=>{
    const gl=inspection.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
    return {renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
      browser:navigator.userAgent,devicePixelRatio};
  })()`);
  async function record(name){
    await run('app13.batches?.whenSettled?.()');await settle();const frame=await sample();const stock=await run('('+inventory.toString()+')()');
    const hdMaps=stock.textures.filter(t=>t.width===4096&&t.height===1024);
    const paint=await run("app13.paintState?({name:app13.paintState.name,quality:app13.paintState.quality,body:app13.paintState.body,fin:app13.paintState.fin}):null");
    if(paint)assert(paint.name==='peacock'&&paint.quality==='hd'&&hdMaps.length===1,'Unpainted performance sample '+name);
    scenes[name]={...frame,textureBytes:stock.textureBytes,hdMaps,paint};
  }
  async function pair(name,apply,settings,fixed){
    const order=[0,1,1,0],runs=[];
    // Rendering with a private camera prevents a pending orbit/walker update
    // between ABBA blocks from changing the eye, clipping planes or lens.
    await settle();
    await run('void(window.abCamera=app13.nav.camera.clone())');
    for(const i of order){
      // Apply and sample in one task, so a scheduler resize cannot undo the
      // requested DPR between the override and the synchronized readbacks.
      const measured=await run('(()=>{'+apply(settings[i])+';return ('+measure.toString()+')(10,abCamera)})()');
      runs.push({mode:settings[i],...measured});
    }
    const heldConstant=['camera','css',...fixed];
    for(const field of heldConstant)for(const sample of runs){
      assert.deepEqual(sample[field],runs[0][field],name+' changed '+field);
    }
    if(name==='geometry')assert(runs[0].triangles>runs[1].triangles,'Geometry policy failed to change submitted geometry');
    if(name==='pixels')assert(runs[0].width*runs[0].height>runs[1].width*runs[1].height,'Pixel count did not change');
    if(name.startsWith('shading'))for(const r of runs){
      assert.deepEqual(r.shading,{shortShadow:['lean','short-shadow'].includes(r.mode),baseCoat:['lean','base-coat'].includes(r.mode)});
    }
    ab[name]={order:'ABBA',warmupPerBlock:2,samplesPerBlock:10,heldConstant,runs};
    for(const i of [0,1]){
      const samples=runs.filter(r=>r.mode===settings[i]).flatMap(r=>r.samplesMs).sort((a,b)=>a-b);
      ab[name][i?'afterMs':'beforeMs']=(samples[9]+samples[10])/2;
      ab[name][i?'afterP95Ms':'beforeP95Ms']=samples[18];
    }
  }
  const isCurrent=await run("typeof app13.setShaderPolicy==='function'");
  await click('[data-view=iso]');await record('orthographic');
  await click('[data-photo=quarter]');await record('perspective');
  await click('[data-engine-side="-1"]');await until('!!app13.engineSection.active');await record('section');
  await click('#engine-close');await click('[data-cowl="-1"]');await until('app13.maintenance.motion.cowls[-1]===1');
  await run("inspection.pose([517,742,-160],[.12,-.5,.85],1.10)");await record('accessories');
  await click('#training-reset');await click('[data-photo=baydetail]');await record('wheelWell');
  if(isCurrent){
    await run("(async()=>{app13.batches.setGeometryPolicy('hardware');await app13.batches.whenSettled?.();})()");
    await pair('geometry',v=>'app13.batches.setGeometryPolicy('+JSON.stringify(v)+')',['full','hardware'],['width','height','shading']);
    await run("app13.batches.setGeometryPolicy('spatial')");
    await pair('shading',v=>'app13.setShaderPolicy('+JSON.stringify(v)+')',['full','lean'],['width','height','triangles','calls','geometry']);
    await run("app13.setShaderPolicy('auto')");
  }
  if(isCurrent){
    await click('header [data-environment=hangar]');
    await until("document.querySelector('.viewer').classList.contains('in-hangar')");
    await click('[data-photo=quarter]');await settle();
    await run('inspection.pose([555,820,40],[-.48,.13,.87],24)');await settle();
    const coverage=await run(`(async()=>{
      const T=await import('three'),app=app13,c=app.nav.camera,ray=new T.Raycaster(),ndc=new T.Vector2();
      let coat=0,skin=0,count=0;
      for(let row=0;row<7;row++)for(let col=0;col<11;col++){
        ray.setFromCamera(ndc.set((col+.5)*2/11-1,(row+.5)*2/7-1),c);
        const hit=app.picker.firstHit(ray);count++;
        if(!hit?.face)continue;
        const m=Array.isArray(hit.object.material)?hit.object.material[hit.face.materialIndex]:hit.object.material;
        if(m?.clearcoat>0&&hit.object.receiveShadow){
          coat++;
          if(/^body-livery-(port|starboard)$/.test(m.name)||m.customProgramCacheKey().includes('airframe-inspection'))skin++;
        }
      }
      const shadows=app.scene.getObjectsByProperty('isDirectionalLight',true).filter(l=>l.visible&&l.castShadow&&l.shadow.map).length;
      return {count,coat,skin,shadows};
    })()`);
    assert(coverage.skin>=8&&coverage.shadows>0,'Missing painted shadow receiver in hangar: '+JSON.stringify(coverage));
    const select=v=>'app13.setShaderPolicy('+JSON.stringify(v)+')',fixed=['width','height','triangles','calls','geometry'];
    for(const [name,to] of [['shadingHangar','lean'],['shadingShadowOnly','short-shadow'],['shadingCoatOnly','base-coat']]){
      await pair(name,select,['full',to],fixed);ab[name].coverage=coverage;
    }
    for(const setting of ['full','lean']){
      await run(select(setting));await settle();await capture(path.join(folder,'hangar-'+setting+'.png'));
    }
    await run("app13.setShaderPolicy('auto')");
    await click('header [data-environment=studio]');await until("!document.querySelector('.viewer').classList.contains('in-hangar')");
  }
  await click('[data-mode=walk]');await record('groundWalk');
  if(isCurrent){
    const dpr=await run('app13.renderer.getPixelRatio()');
    // Hold the source meshes at the same LOD and use the same CSS viewport
    // for both framebuffers. Only the number of shaded pixels changes.
    await run("app13.batches.setGeometryPolicy('full')");
    await pair('pixels',v=>'app13.renderer.setDrawingBufferSize(app13.renderer.domElement.clientWidth,app13.renderer.domElement.clientHeight,'+v+')',[1.5,dpr],['triangles','calls','geometry','shading']);
    await run('app13.renderer.setDrawingBufferSize(app13.renderer.domElement.clientWidth,app13.renderer.domElement.clientHeight,'+dpr+')');
    await run("app13.batches.setGeometryPolicy('spatial')");
  }
  await click('#leave-walk');await click('header [data-environment=apron]');await until('app13.apron?.active');
  await record('apronStandby');await run("app13.apron.action('demo')");await until('app13.apron.state.demo');
  await run(`(async()=>{
    for(let i=0;i<1500;i++){
      await app13.apron.advance(.1);app13.panels.advance(.1,false);app13.maintenance.advance(.1,false);
      if(app13.apron.state.fuel.filling&&app13.apron.state.baggageDirection===1)return true;
      if(i%8===0)await new Promise(r=>setTimeout(r,0));
    }
    throw Error('Parallel loading/refuelling not reached: '+app13.apron.state.demo);
  })()`);
  await record('apronService');scenes.apronService.demo=await run('app13.apron.state.demo');
  await click('header [data-environment=studio]');await until('!app13.apron.active');
  return {schema:3,device,scenes,ab};
};
