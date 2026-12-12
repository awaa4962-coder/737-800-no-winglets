import * as T from 'three';

// Real draws matter on ANGLE: compiling/linking a WebGLProgram alone does not
// prepare the D3D input layout or the depth-only pipeline for a given vertex format.
function vertexLayout(obj){
  const g=obj.geometry;
  return [obj.type,!!obj.isInstancedMesh,!!obj.instanceColor,g.index?.array.constructor.name,
    ...Object.entries(g.morphAttributes).map(([name,list])=>name+':'+list.length),
    ...Object.entries(g.attributes).map(([name,a])=>[name,a.itemSize,a.normalized,a.array.constructor.name].join('/'))].join(',');
}
function triangle(obj){
  const g=new T.BufferGeometry();
  for(const [name,a] of Object.entries(obj.geometry.attributes)){
    const b=new T.BufferAttribute(new a.array.constructor(3*a.itemSize),a.itemSize,a.normalized);
    if(name==='position'){b.setXYZ(0,-1,-1,0);b.setXYZ(1,1,-1,0);b.setXYZ(2,0,1,0);}
    if(name==='normal')for(let i=0;i<3;i++)b.setZ(i,1);
    g.setAttribute(name,b);
  }
  const index=obj.geometry.index;
  for(const [name,list] of Object.entries(obj.geometry.morphAttributes)){
    g.morphAttributes[name]=list.map(a=>new T.BufferAttribute(new a.array.constructor(3*a.itemSize),a.itemSize,a.normalized));
  }
  g.morphTargetsRelative=obj.geometry.morphTargetsRelative;
  if(index)g.setIndex(new T.BufferAttribute(new index.array.constructor([0,1,2]),1));
  return g;
}
function sampleObject(source,geometry,material){
  let mesh;
  if(source.isInstancedMesh){
    mesh=new T.InstancedMesh(geometry,material,1);
    mesh.setMatrixAt(0,new T.Matrix4());if(source.instanceColor)mesh.setColorAt(0,new T.Color(1,1,1));
    if(source.morphTexture)mesh.setMorphAt(0,new T.Mesh(geometry,material));
  }else mesh=source.isLineSegments?new T.LineSegments(geometry,material):source.isLine?new T.Line(geometry,material):
    source.isPoints?new T.Points(geometry,material):new T.Mesh(geometry,material);
  mesh.frustumCulled=false;mesh.receiveShadow=source.receiveShadow;mesh.castShadow=source.castShadow;
  return mesh;
}
function materialSignature(m,ignoreTier=false){
  const textures=[];
  for(const key of Object.keys(m)){
    const t=m[key];if(t?.isTexture)textures.push([key,t.channel,t.mapping,t.colorSpace]);
  }
  const defines=ignoreTier?Object.entries(m.defines||{}).filter(([key])=>key!=='NG_SHADOW_FOUR'&&key!=='NG_BASE_COAT'):m.defines;
  return JSON.stringify([m.type,m.customProgramCacheKey(),defines,m.side,m.shadowSide,m.transparent,m.forceSinglePass,
    m.blending,m.toneMapped,m.vertexColors,m.flatShading,m.alphaTest>0,m.alphaHash,m.clearcoat>0,m.ior,m.roughness===1,
    m.clippingPlanes?.length,m.clipIntersection,m.clipShadows,textures]);
}

export function sectionWarmup(app){
  const {renderer,scene}=app;
  const geos=new Map(),held=new Map(),seen=new Set(),shadowPrograms=new Set(),colorPrograms=new Set();
  const stats={colorDraws:0,shadowDraws:0,colorPrograms:0,depthPrograms:0,pending:0,complete:false};
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,12);camera.position.z=3;
  const viewport=new T.Vector4(),scissor=new T.Vector4();
  const rigs=new Map(),queue=[],waiters=[];
  const urgent=[],priorities=new Map();
  const clippedColor=new Set(),clippedDepth=new Set();
  const visited=new WeakSet(),pendingBranches=new Map(),catalog=new Map(),layoutCache=new WeakMap();
  const installations=new WeakMap(),software=app.hardware.tier==='software',gl=renderer.getContext();
  let queuedTick=0,catalogTick=0,updateCatalog,fence=null,drawn=false,disposed=false,markedPaint=false,fullCatalog=false,white;
  function whiteMap(){
    if(!white){
      white=new T.DataTexture(new Uint8Array([255,255,255,255]),1,1);
      white.colorSpace=T.SRGBColorSpace;white.needsUpdate=true;
    }
    return white;
  }
  const branchAdded=[false,true].map(clipped=>ev=>{
    if(ev.child.userData.sectionTemporary)return;
    pendingBranches.set(ev.child,clipped);
    if(!catalogTick)catalogTick=setTimeout(()=>{catalogTick=0;updateCatalog?.();},0);
  });
  const listening=new Map();
  function rig(includeInspection){
    const lamps=scene.children.filter(o=>o.isLight),inspection=lamps.filter(o=>o.isDirectionalLight).at(-1);
    const key=[scene.environment?.uuid,includeInspection,renderer.toneMapping,renderer.shadowMap.type,
      ...lamps.filter(o=>o===inspection?includeInspection:o.visible).map(o=>o.type+Number(o.castShadow))].join('|');
    if(rigs.has(key))return rigs.get(key);
    const scratch=new T.Scene();
    scratch.environment=scene.environment;scratch.environmentRotation.copy(scene.environmentRotation);
    scratch.environmentIntensity=scene.environmentIntensity;scratch.fog=scene.fog;
    scene.traverse(o=>{
      if(!o.isLight||o===inspection&&!includeInspection||o!==inspection&&!o.visible)return;
      for(let p=o.parent;p;p=p.parent)if(!p.visible)return;
      const l=o.clone(false);l.visible=true;
      if(l.castShadow){
        l.shadow.map=null;l.shadow.mapPass=null;l.shadow.mapSize.set(1,1);
        l.position.normalize().multiplyScalar(3);l.target.position.set(0,0,0);
        Object.assign(l.shadow.camera,{near:.01,far:12,left:-2,right:2,top:2,bottom:-2});
        l.shadow.camera.updateProjectionMatrix();
      }
      scratch.add(l);
    });
    const result={scratch,initialized:false,key};
    rigs.set(key,result);return result;
  }
  function observe(mat,programs,isShadow){
    const p=renderer.properties.get(mat).currentProgram;
    if(!p)return;
    // Record only completed draw callbacks and driver program handles.
    programs.add(p.id);
    if(mat.clippingPlanes?.length===2&&mat.clipIntersection){
      if(isShadow){clippedDepth.add(p.id);stats.clippedDepthPrograms=clippedDepth.size;}
      else{clippedColor.add(p.id);stats.clippedColorPrograms=clippedColor.size;}
    }
    if(isShadow){stats.depthPrograms=programs.size;stats.shadowDraws++;}
    else {stats.colorPrograms=programs.size;stats.colorDraws++;}
  }
  function prepare(mounts,core,syncCut,doorSamples){
    const rigsNow=[rig(false),rig(true)],rigKey=rigsNow.map(s=>s.key).join('|'),previousCount=queue.length;
    updateCatalog=()=>prepare(mounts,core,syncCut,doorSamples);
    function remember(o,clipped,optionalOnly=false){
      if(!o.geometry?.attributes.position||!o.material||o.userData.renderBatch)return;
      for(const original of [].concat(o.material)){
        const optional=original.userData.optionalLiveryMap;
        if(optionalOnly&&!optional||!optional&&!original.visible)continue;
        const flags=[o.type,!!o.isInstancedMesh,!!o.instanceColor,!!o.morphTexture,o.receiveShadow,o.castShadow].join(',');
        let keys=layoutCache.get(o.geometry);if(!keys)layoutCache.set(o.geometry,keys=new Map());
        let layout=keys.get(flags);if(!layout){layout=vertexLayout(o);keys.set(flags,layout);}
        const mat=clipped?syncCut(original):original;
        let entry=catalog.get(mat);
        if(!entry)catalog.set(mat,entry={original,mat,clipped,optional,variants:new Map(),version:-1});
        const key=flags+'|'+layout;
        if(!entry.variants.has(key)){entry.variants.set(key,{o,flags,layout});entry.newLayout=true;}
      }
    }
    function discover(root,clipped){
      if(!root||visited.has(root))return;
      root.traverse(o=>{
        if(visited.has(o)||o.userData.sectionTemporary)return;
        visited.add(o);
        if(o.isGroup||o.children.length){
          const fn=branchAdded[Number(clipped)];o.addEventListener('childadded',fn);listening.set(o,fn);
        }
        remember(o,clipped);
      });
    }
    // The underside fish are separate from the engine mounts, and their
    // material deliberately starts hidden until the Jinbei chart is resident.
    if(!markedPaint){markedPaint=true;app.root.traverse(o=>remember(o,false,true));}
    for(const mount of mounts){
      let parts=installations.get(mount);
      if(!parts){parts=[mount.getObjectByName('nacelle'),mount.getObjectByName('installed-fan')];installations.set(mount,parts);}
      discover(parts[0],true);discover(parts[1],false);
    }
    discover(core,false);discover(doorSamples,false);
    fullCatalog=true;
    for(const [branch,cut] of pendingBranches)if(branch.parent)discover(branch,cut);
    pendingBranches.clear();
    for(const entry of catalog.values()){
      const {original,mat}=entry;
      if(entry.clipped)syncCut(original);
      const dirty=entry.version!==mat.version||mat.map!==entry.map||mat.envMap!==entry.env||
        entry.shader!==mat.onBeforeCompile||entry.keyFn!==mat.customProgramCacheKey;
      if(!dirty&&!entry.newLayout&&entry.rig===rigKey)continue;
      if(dirty){
        entry.version=mat.version;entry.map=mat.map;entry.env=mat.envMap;
        entry.shader=mat.onBeforeCompile;entry.keyFn=mat.customProgramCacheKey;
        const signature=materialSignature(mat,true);
        if(signature!==entry.signature){
          entry.signature=signature;entry.rig=null;entry.list=[];
          for(const chart of entry.optional?[null,whiteMap()]:[mat.map])for(const far of [false,true]){
            const copy=mat.clone();copy.onBeforeCompile=mat.onBeforeCompile;copy.customProgramCacheKey=mat.customProgramCacheKey;
            if(entry.optional){copy.map=chart;copy.visible=true;}
            copy.defaultAttributeValues=mat.defaultAttributeValues;copy.clippingPlanes=mat.clippingPlanes;copy.defines={...mat.defines};
            app.setSurfaceTier(copy,app.hardware.tier==='software'||far,far);
            const sig=materialSignature(copy);
            if(!held.has(sig))held.set(sig,copy);else copy.dispose();
            if(!entry.list.some(e=>e.sig===sig))entry.list.push({sig,material:held.get(sig),chart:entry.optional?chart:undefined});
          }
        }
      }
      if(!entry.newLayout&&entry.rig===rigKey)continue;
      entry.newLayout=false;entry.rig=rigKey;
      for(const {o,flags,layout} of entry.variants.values())for(const {sig,material,chart} of entry.list)for(const setup of rigsNow){
        const key=[setup.key,sig,layout,flags].join('|');
        if(seen.has(key))continue;seen.add(key);
        // Bind live inputs only for actual scratch work. Bitmap replacement
        // with the same program layout requires no upload or warm draw here.
        material.map=entry.optional?chart:mat.map;material.envMap=mat.envMap;
        if(!geos.has(layout))geos.set(layout,triangle(o));
        const mesh=sampleObject(o,geos.get(layout),material);
        // Basic/line/depth keys contain the light count even though r180 only
        // invalidates lighting changes automatically on illuminated materials.
        mesh.onBeforeRender=(r,s,c,g,m)=>{m.needsUpdate=true;};
        mesh.onBeforeShadow=(r,o,c,sc,g,m)=>{m.needsUpdate=true;};
        mesh.onAfterRender=(r,s,c,g,m)=>observe(m,colorPrograms,false);
        mesh.onAfterShadow=(r,o,c,sc,g,m)=>observe(m,shadowPrograms,true);
        queue.push({setup,mesh});
      }
    }
    if(software&&queue.length!==previousCount)queue.sort((a,b)=>a.setup.scratch.id-b.setup.scratch.id);
    stats.pending=queue.length;
    if(!queue.length&&!drawn&&!fence){stats.complete=true;return Promise.resolve();}
    stats.complete=false;if(!drawn&&!fence)app.invalidate();
    return new Promise(resolve=>waiters.push(resolve));
  }
  function wake(ms){
    if(queuedTick||disposed)return;
    queuedTick=setTimeout(()=>{queuedTick=0;app.invalidate();},ms);
  }
  // First show the physical cut using resident metal programs. Afterwards
  // prime each newly requested teaching overlay (flame, stream, particles,
  // marker) in the lighting rig that the current real camera actually uses.
  function prime(obj){
    const lastDirectional=scene.children.filter(o=>o.isDirectionalLight).at(-1);
    const setup=rig(!!lastDirectional?.visible),layout=vertexLayout(obj),material=obj.material;
    const key=[setup.key,layout,materialSignature(material),obj.castShadow,obj.receiveShadow].join('|');
    const known=priorities.get(key);
    if(known)return known.ready;
    if(!geos.has(layout))geos.set(layout,triangle(obj));
    const mesh=sampleObject(obj,geos.get(layout),material);
    const job={mesh,setup,ready:false};priorities.set(key,job);
    mesh.onAfterRender=(r,s,c,g,m)=>{observe(m,colorPrograms,false);job.ready=true;};
    mesh.onAfterShadow=(r,o,c,sc,g,m)=>observe(m,shadowPrograms,true);
    // Three initiates the asynchronous link in a new task, after the visible
    // engine frame. Driver translation and its actual draw remain distinct.
    setTimeout(async()=>{
      if(disposed)return;
      if(renderer.compileAsync)await renderer.compileAsync(mesh,camera,setup.scratch);
      if(disposed)return;
      urgent.push(job);app.invalidate();
    },0);
    return false;
  }
  function next(){
    if(queue.length||urgent.length)wake(0);
    else if(fullCatalog){stats.complete=true;for(const resolve of waiters.splice(0))resolve();}
  }
  function beforePresent(foreground=false){
    const priority=urgent.length>0,jobs=priority?urgent:queue;
    if(disposed||!jobs.length||fence||drawn)return;
    const lastMotion=scene.userData.renderMetrics.lastViewMotion;
    if(!priority&&(foreground||app.nav.flight.active||performance.now()-lastMotion<150||app.engineSection.active&&!app.engineSection.stats.settled)){
      wake(160);return;
    }
    const first=jobs[0],setup=first.setup;
    const target=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
    const hadScissor=renderer.getScissorTest(),oldShadow=renderer.shadowMap.needsUpdate;
    renderer.getViewport(viewport);renderer.getScissor(scissor);
    const pixel=1/renderer.getPixelRatio(),started=performance.now();let count=0;
    try{
      renderer.setRenderTarget(null);renderer.setViewport(0,0,pixel,pixel);renderer.setScissor(0,0,pixel,pixel);renderer.setScissorTest(true);
      if(!setup.initialized){
        // Populate this scene's lighting state before Three enters its first
        // shadow pass, which consults the previous render-state light arrays.
        renderer.shadowMap.needsUpdate=false;renderer.render(setup.scratch,camera);setup.initialized=true;
      }
      // Measure each real pipeline submission, including any first-use driver
      // compilation, before admitting another sample to this presentation.
      do{
        const {mesh}=jobs.shift();setup.scratch.add(mesh);
        try{
          renderer.shadowMap.needsUpdate=mesh.castShadow;
          renderer.render(setup.scratch,camera);
        }finally{mesh.removeFromParent();if(mesh.isInstancedMesh)mesh.dispose();}
        count++;
      }while(!priority&&software&&count<4&&jobs[0]?.setup===setup&&performance.now()-started<3.5);
    }finally{
      renderer.setRenderTarget(target,face,mip);renderer.setViewport(viewport);renderer.setScissor(scissor);
      renderer.setScissorTest(hadScissor);renderer.shadowMap.needsUpdate=oldShadow;
    }
    stats.warmPresentations=(stats.warmPresentations||0)+1;
    stats.maxSamplesPerPresentation=Math.max(stats.maxSamplesPerPresentation||0,count);
    stats.pending=queue.length;
    if(software)drawn=true;else next();
  }
  function afterPresent(){
    if(!drawn||disposed)return;
    drawn=false;
    // Fence the scratch pass AND its subsequent full presentation. SwiftShader
    // must have consumed both before we ask for another full-scene paint.
    fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if(!fence){if(queue.length)wake(100);else next();return;}
    gl.flush();
    function poll(){
      queuedTick=0;if(!fence||disposed)return;
      const state=gl.clientWaitSync(fence,0,0);
      if(state===gl.TIMEOUT_EXPIRED){queuedTick=setTimeout(poll,16);return;}
      gl.deleteSync(fence);fence=null;next();
    }
    clearTimeout(queuedTick);queuedTick=setTimeout(poll,16);
  }
  function dispose(){
    disposed=true;clearTimeout(queuedTick);clearTimeout(catalogTick);queue.length=0;updateCatalog=null;
    for(const job of priorities.values())if(!job.ready&&job.mesh.isInstancedMesh)job.mesh.dispose();
    priorities.clear();urgent.length=0;
    if(fence){gl.deleteSync(fence);fence=null;}
    for(const [o,fn] of listening)o.removeEventListener('childadded',fn);listening.clear();pendingBranches.clear();catalog.clear();
    white?.dispose();for(const g of geos.values())g.dispose();
    for(const m of held.values())m.dispose();
    for(const {scratch} of rigs.values())scratch.traverse(o=>o.shadow?.dispose());
    for(const resolve of waiters.splice(0))resolve();
  }
  return {prepare,prime,beforePresent,afterPresent,dispose,stats};
}
