const assert=require('node:assert/strict');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {drawWitness}=require('./stalls15-check.cjs');
const {installCameraProbe}=require('./inspection-views.cjs');

function attachGLProbe(){
  const gl=WebGL2RenderingContext.prototype,arrays=new WeakMap(),freed=new WeakSet(),bindings=new Map();
  const counts={compile:0,link:0},links=[];
  const wrap=(name,watch)=>{
    const fn=gl[name];
    gl[name]=function(...args){const result=fn.apply(this,args);watch(this,...args);return result;};
  };
  wrap('compileShader',()=>counts.compile++);
  wrap('linkProgram',(g,p)=>{counts.link++;links.push(p);});
  wrap('bindBuffer',(g,target,b)=>bindings.set(target,b));
  for(const method of ['bufferData','bufferSubData'])wrap(method,(g,target,...args)=>{
    const data=args[method==='bufferData'?0:1];
    if(!ArrayBuffer.isView(data))return;
    const entry=arrays.get(data)||{writes:0};
    entry.writes++;entry.buffer=bindings.get(target);arrays.set(data,entry);
  });
  wrap('deleteBuffer',(g,b)=>{if(b)freed.add(b);});
  window.sectionGL={arrays,freed,counts,links};
  if(new URLSearchParams(location.search).has('earlySection')){
    let clicked=false;
    const firstOpen=new MutationObserver(()=>{
      const vp=document.querySelector('#viewport');
      if(!clicked&&vp?.querySelector('canvas[data-ready]')&&document.querySelector('#load')?.hidden){
        clicked=true;
        window.earlySection={started:performance.now(),warmAtClick:studyModules.warm.status};
        document.querySelector('[data-engine-side="1"]').click();
      }
      if(clicked&&vp?.dataset.engineSide==='1'){
        earlySection.firstMountMs=performance.now()-earlySection.started;earlySection.warmAtMount=studyModules.warm.status;
        firstOpen.disconnect();
      }
    });
    firstOpen.observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['data-engine-side','data-ready','hidden']});
  }
}

// An independent quadrant oracle checks colour and depth texels from real
// clipping-enabled shader draws. Interior sample points avoid raster edges.
async function clippingPixels(){
  const app=window.sectionApp,r=app.renderer,T=await import('three');
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,8);
  camera.position.z=3;
  const dir=new T.DirectionalLight();dir.position.set(0,0,3);dir.castShadow=true;
  dir.shadow.mapSize.set(32,32);
  Object.assign(dir.shadow.camera,{left:-1,right:1,top:1,bottom:-1,near:.01,far:8});dir.shadow.camera.updateProjectionMatrix();
  scene.add(dir);
  const section=app.engineSection,mount=section.active,centre=section.centerWorld(new T.Vector3()),view=app.nav.camera.clone();
  const clipping=[new T.Plane(),new T.Plane()],material=new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide,
    shadowSide:T.DoubleSide,clippingPlanes:clipping,clipIntersection:true,toneMapped:false});
  const card=new T.Mesh(new T.PlaneGeometry(2,2),material);card.castShadow=true;
  const rt=new T.WebGLRenderTarget(32,32),visible=new Uint8Array(32*32*4),shadow=visible.slice(),results=[];
  const was=r.getRenderTarget(),shadowUpdate=r.shadowMap.needsUpdate;
  const clear=r.getClearColor(new T.Color()),alpha=r.getClearAlpha();
  try{
    r.setRenderTarget(rt);r.setClearColor(0x000000);r.shadowMap.needsUpdate=false;r.render(scene,camera);
    scene.add(card);
    for(const clipShadows of [false,true])for(const x of [-1,1])for(const y of [-1,1]){
      view.position.copy(centre).add(new T.Vector3(-4,-x,-y));view.lookAt(centre);view.updateMatrixWorld();
      section.open(mount,view);section.update(1,0,view);
      const surface=mount.getObjectByName('nacelle').getObjectsByProperty('isMesh',true)
        .find(o=>o.material.clippingPlanes?.length===2).material;
      const [vertical,lateral]=surface.clippingPlanes;
      if(!surface.clipShadows||!surface.clipIntersection||
          vertical.normal.y!==x||lateral.normal.z!==y)throw Error('Wrong installed quadrant or depth clipping policy');
      // Map the actual mounted Y/Z half-spaces onto the test card's X/Y axes.
      clipping[0].set(new T.Vector3(vertical.normal.y,0,0),vertical.distanceToPoint(centre));
      clipping[1].set(new T.Vector3(0,lateral.normal.z,0),lateral.distanceToPoint(centre));
      material.clipShadows=clipShadows;material.needsUpdate=true;r.shadowMap.needsUpdate=true;
      r.render(scene,camera);r.readRenderTargetPixels(rt,0,0,32,32,visible);r.readRenderTargetPixels(dir.shadow.map,0,0,32,32,shadow);
      let colourErrors=0,depthErrors=0;
      for(const ix of [7,24])for(const iy of [7,24]){
        const index=(iy*32+ix)*4,keep=x*(ix-16)>0||y*(iy-16)>0;
        if((visible[index]>100)!==keep)colourErrors++;
        const written=shadow.subarray(index,index+4).some(channel=>channel<250);
        if(written!==(keep||!clipShadows))depthErrors++;
      }
      results.push({x,y,clipShadows,colourErrors,depthErrors});
    }
  }finally{
    section.open(mount,app.nav.camera);
    r.setRenderTarget(was);r.shadowMap.needsUpdate=shadowUpdate;r.setClearColor(clear,alpha);
    card.geometry.dispose();material.dispose();dir.shadow.dispose();rt.dispose();app.invalidate();
  }
  return results;
}

module.exports=async function section15({call,run,capture,folder,ready,offlineViewer}){
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+attachGLProbe+')()'});
  const pages=[];
  await call('Page.navigate',{url:offlineViewer+'?environment=studio&livery=plain&earlySection=1'});
  await ready();
  for(let i=0;i<400&&!await run('!!window.earlySection?.firstMountMs');i++)await delay(40);
  const early=await run('window.earlySection');
  assert.ok(early?.firstMountMs>0&&early.warmAtClick!=='complete'&&early.warmAtMount!=='complete',
    'User opening before silent preparation was deferred '+JSON.stringify(early));
  require('node:fs').writeFileSync(path.join(folder,'section15-early-open.json'),JSON.stringify(early,null,2));
  for(const livery of ['plain','jinbei']){
    await call('Page.navigate',{url:offlineViewer+'?environment=studio&livery='+livery});
    await ready();
    const until=async predicate=>{
      for(let i=0;i<430;i++){if(await run(predicate))return;await delay(140);}
      throw Error('Condition timed out '+predicate+' '+JSON.stringify(await run('({warm:studyModules.warm,pass:window.sectionApp?.engineSection.warmStats})')).slice(-2800));
    };
    await run('('+installCameraProbe+')()');
    await run('document.querySelector("[data-photo=reverser]").click()');
    await until('inspection.scene && inspection.orbit && !inspection.scene.userData.lessonApp.nav.flight.active');
    await run('window.sectionApp=inspection.scene.userData.lessonApp; true');
    await until('studyModules.warm.status==="complete" && sectionApp.engineSection.warmStats?.complete');
    await run('window.drawWitness='+drawWitness.toString());
    const info=await run(`(async()=>{
      const a=sectionApp,q=a.engineSection,T=await import('three');
      await a.batches.whenSettled();
      const mounts=a.assemblies.filter(p=>p.id==='engine').map(p=>p.group),baseline=new Map(),gl=sectionGL;
      for(const mount of mounts)for(const o of mount.getObjectByName('nacelle').getObjectsByProperty('isMesh',true))baseline.set(o,o.geometry);
      const afterPrograms=new Set(),depthPrograms=new Set();let witnessedMount,productionFrame=false;
      function observe(objects){
        for(const o of objects){
          if(o.userData.sectionTestObserver)continue;
          o.userData.sectionTestObserver=true;
          for(const [name,set] of [['onAfterRender',afterPrograms],['onAfterShadow',depthPrograms]]){
            const old=o[name];o[name]=function(...args){
              old.apply(this,args);if(!productionFrame||!witnessedMount)return;
              for(let n=this;n;n=n.parent)if(n===witnessedMount){
                const m=args[name==='onAfterRender'?4:5],p=a.renderer.properties.get(m).currentProgram;
                if(p)set.add(p.id);break;
              }
            };
          }
        }
      }
      observe(baseline.keys());
      const c=a.nav.camera,center=new T.Vector3(),closedBuffers=new Map();
      window.probeCycle=async(side,n)=>{
        const mount=mounts.find(m=>m.userData.engineSide===side),begin={...gl.counts},programs=new Set(a.renderer.info.programs);
        const beginLinks=gl.links.length,newDraws=new Map(),r=a.renderer,scene=a.scene,w=drawWitness(a,'section',side);
        const nativeDraw=r.renderBufferDirect,before=scene.onBeforeRender,after=scene.onAfterRender;
        let frame=0,activeFrame=false,first=null,arrival=null,fixed=null,completion;
        let throughDrain=false,drainDraw=false;
        const started=performance.now(),stamp=flags=>({ms:performance.now()-started,frame,witness:flags,
          compile:gl.counts.compile-begin.compile,link:gl.counts.link-begin.link});
        scene.onBeforeRender=function(...args){
          activeFrame=args[2]===a.nav.camera&&r.getRenderTarget()===null;
          productionFrame=activeFrame;if(activeFrame){frame++;w.reset();}
          return before.apply(this,args);
        };
        scene.onAfterRender=function(...args){
          after.apply(this,args);
          if(!activeFrame||args[2]!==a.nav.camera||r.getRenderTarget()!==null)return;
          activeFrame=productionFrame=false;const f=w.result();
          if(f.motion&&!first)first=stamp(f.flags);
          if(f.pose&&!arrival)arrival=stamp(f.flags);
          if(f.fixed&&!fixed)fixed=stamp(f.flags);
          if(throughDrain&&q.stats.settled&&f.motion)drainDraw=true;
        };
        r.renderBufferDirect=function(camera,s,g,m,o,group){
          const isColor=activeFrame&&s===scene&&camera===a.nav.camera&&this.getRenderTarget()===null;
          const n=this.info.render.triangles,result=nativeDraw.call(this,camera,s,g,m,o,group);
          if(isColor&&this.info.render.triangles>n)w.mark(o,g,m);
          const prog=this.properties.get(m).currentProgram;
          const isDepth=activeFrame&&s===null&&camera!==a.nav.camera&&this.getRenderTarget()!==null;
          if((isColor||isDepth)&&prog&&!programs.has(prog)&&!newDraws.has(prog.id))newDraws.set(prog.id,{pass:isDepth?'depth':'color',mesh:o.name,
            name:m.name,material:m.type,attributes:Object.keys(g.attributes),instance:o.isInstancedMesh,program:prog.cacheKey});
          return result;
        };
        afterPrograms.clear();depthPrograms.clear();witnessedMount=mount;
        let colourPrograms,shadowPrograms;
        const waitUntil=async(test,label)=>{
          const deadline=performance.now()+55000;
          while(!test()){if(performance.now()>deadline)throw Error(label+' side='+side+' frame='+frame+
              ' first='+JSON.stringify(first)+' arrival='+JSON.stringify(arrival)+' fixed='+JSON.stringify(fixed));
            await new Promise(ok=>setTimeout(ok,12));}
        };
        try{
          document.querySelector('[data-engine-side="'+side+'"]').click();
          await waitUntil(()=>q.active===mount,'Selected engine did not mount');
          observe(mount.getObjectByName('engine-study-core').getObjectsByProperty('isMesh',true));
          await waitUntil(()=>first&&arrival&&fixed,'No matching production geometry submitted');
          await a.batches.whenSettled();
          throughDrain=true;a.invalidate();await waitUntil(()=>drainDraw,'No main-scene draw after batch convergence');
          const linkedHandles=new Set(gl.links.slice(beginLinks));
          const linkedKeys=a.renderer.info.programs.filter(p=>linkedHandles.has(p.program)).map(p=>p.cacheKey);
          completion={...stamp(w.result().flags),programs:[...newDraws.values()],linkedKeys};
          colourPrograms=[...afterPrograms];shadowPrograms=[...depthPrograms];
        }finally{
          productionFrame=false;witnessedMount=null;r.renderBufferDirect=nativeDraw;scene.onBeforeRender=before;scene.onAfterRender=after;
        }
        // A direct close-up with native meshes submitted guarantees resident
        // shared VBOs and private EBOs even when the normal LOD proxy won.
        a.batches.setEnabled(false);
        q.centerWorld(center);const cam=c.clone();cam.position.copy(center).add(new T.Vector3(-3,1,side*3));
        cam.lookAt(center);cam.updateProjectionMatrix();cam.updateMatrixWorld();a.renderer.render(a.scene,cam);
        const attrs=new Map(),ebo=new Set();
        for(const [o,source] of baseline){
          if(o.geometry===source)continue;
          const idx=gl.arrays.get(o.geometry.index.array);if(idx)ebo.add(idx.buffer);
          for(const attr of Object.values(source.attributes)){
            const value=gl.arrays.get(attr.array);if(value)attrs.set(attr.array,{...value});
          }
        }
        if(!attrs.size||!ebo.size)throw Error('No native buffers sampled');
        a.nav.closeSection();a.renderer.render(a.scene,cam);
        let deleted=0,reuploaded=0,released=0,reopenUploads=0;
        for(const [array,sample] of attrs){
          if(gl.freed.has(sample.buffer))deleted++;
          if(gl.arrays.get(array).writes!==sample.writes)reuploaded++;
          const previous=closedBuffers.get(array);
          if(previous&&(previous.buffer!==sample.buffer||previous.writes!==sample.writes))reopenUploads++;
          closedBuffers.set(array,sample);
        }
        for(const buffer of ebo)if(gl.freed.has(buffer))released++;
        a.batches.setEnabled(true);await a.batches.whenSettled();
        return {side,n,first,arrival,fixed,completion,borrowed:attrs.size,deleted,reuploaded,reopenUploads,privateEBO:ebo.size,released,
          geometries:a.renderer.info.memory.geometries,colourPrograms,depthPrograms:shadowPrograms};
      };
      return {renderer:a.hardware.name,warm:{...q.warmStats}};
    })()`);
    assert(info.warm.colorDraws>0&&info.warm.shadowDraws>0&&info.warm.depthPrograms>0,JSON.stringify(info));
    const cycles=[];
    for(const [n,side] of [1,-1,1,-1].entries()){
      const row=await run('probeCycle('+side+','+n+')');cycles.push(row);
      assert.equal(row.deleted,0);assert.equal(row.reuploaded,0);assert.equal(row.reopenUploads,0);assert.equal(row.released,row.privateEBO);
    }
    await run("sectionApp.nav.openSection(sectionApp.assemblies.find(p=>p.group.userData.engineSide===-1).group)");
    const quadrants=await run('('+clippingPixels+')()');
    // The quadrant oracle restores the live view by reopening the housing.
    // Photograph the fully opened real engine after that final animation.
    await until('sectionApp.engineSection.stats.settled && !sectionApp.nav.flight.active');
    await run('sectionApp.batches.whenSettled().then(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true)))))');
    await capture(path.join(folder,'section-'+livery+'.png'));
    const result={livery,...info,cycles,quadrants};pages.push(result);
    require('node:fs').writeFileSync(path.join(folder,'section15-samples.json'),JSON.stringify(pages,null,2));
    assert(quadrants.every(q=>!q.colourErrors&&!q.depthErrors),JSON.stringify(quadrants));
    assert(cycles.some(r=>r.colourPrograms.length&&r.depthPrograms.length),'Production colour/depth callbacks not reached');
    for(const row of cycles){
      assert.equal(row.first.link,0,'First production draw linked');
      assert(row.first.frame<=row.arrival.frame&&row.arrival.frame<=row.fixed.frame&&row.fixed.frame<=row.completion.frame,'Production frame order');
      assert.equal(row.first.compile,0,'First production draw compiled: '+JSON.stringify(row));
      assert.equal(row.completion.compile,0,'Arrival frame compiled: '+JSON.stringify(row));
      assert.equal(row.completion.link,0,'Production cut linked: '+JSON.stringify(row));
    }
    assert(Math.abs(cycles.at(-1).geometries-cycles[1].geometries)<=4,'Native geometries did not stabilize');
  }
  return pages;
};
