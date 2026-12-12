import * as T from 'three';
import {createMotionClock} from './motion-clock.js';
import {photoViews as photos} from './ata-catalog.js';
import {el,pressed} from './viewer-dom.js';
import {detectHardware,installShadowKernel,setSurfaceTier,applyShadowPolicy,registerSurfaceMaterial,updateSurfaceEnvironment,useSoftwareEnvironmentSampling} from './render-policy.js';

// Bake the apron, sky and elongated light sources once in linear HDR.
// Reflections are subsequently sampled by surface normal, roughness and camera direction.
function makeDaylightReflection(pmrem){
  const studio=new T.Scene();
  const shell=new T.BoxGeometry(20,20,20);
  const light=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`varying vec3 ray;
      float panel(vec2 uv,vec2 center,vec2 extent,vec2 feather){
        vec2 edge=1.0-smoothstep(extent-feather,extent+feather,abs(uv-center));
        return edge.x*edge.y;
      }
      void main(){
        vec3 d=normalize(ray);
        vec3 ground=mix(vec3(.22,.21,.19),vec3(.095,.11,.125),smoothstep(-.62,-.04,d.y));
        vec3 sky=mix(vec3(.85,.95,1.06),vec3(.34,.52,.79),smoothstep(.03,.90,d.y));
        vec3 radiance=mix(ground,sky,smoothstep(-.035,.055,d.y));
        vec2 wall=d.xy/max(abs(d.z),.001);
        bool port=d.z>0.0;
        float bank=panel(wall,vec2(port?-.45:.55,port?.56:.39),vec2(2.4,.12),vec2(.58,.065));
        radiance+=bank*vec3(6.7,6.45,6.1);
        vec2 roof=d.xz/max(.001,d.y);
        float skylight=panel(roof,vec2(-.58,-.04),vec2(1.6,.34),vec2(.38,.13))*step(.01,d.y);
        radiance+=skylight*vec3(2.65,2.95,3.25);
        gl_FragColor=vec4(radiance,1.0);
      }`});
  studio.add(new T.Mesh(shell,light));
  const target=pmrem.fromScene(studio,0,.1,30);
  shell.dispose();light.dispose();return target;
}

export function createRenderCore(app,graphics) {
  const {viewport,params}=app;
  let started=false,dirty=true,frameRequest=0,loopTimer=0,lastFrame=0,slowFrames=0,motionPreview=false,slowSince=0,pixelMotion=false;
  let resizeWake=0,stationarySince=0;
  let idleFence=null;
  function cancelIdle(){
    clearTimeout(loopTimer);loopTimer=0;
    if(idleFence){renderer.getContext().deleteSync(idleFence);idleFence=null;}
  }
  function invalidate(){
    if(loopTimer||idleFence)cancelIdle();
    dirty=true;
    if(started&&!frameRequest&&!document.hidden)frameRequest=requestAnimationFrame(draw);
  }
  const renderer = new T.WebGLRenderer(graphics);
  const uploads=[];
  function scheduleUpload(kind,commit){
    return new Promise((resolve,reject)=>{
      uploads.push({kind,commit,resolve,reject});invalidate();
    });
  }
  function uploadOne(){
    if(!uploads.length||renderer.shadowMap.needsUpdate||app.batches?.recentWork?.())return;
    const hd=uploads.findIndex(job=>job.kind==='hd');
    const job=uploads.splice(hd<0?0:hd,1)[0];
    try{job.resolve(job.commit(metrics.frames));}catch(error){job.reject(error);}
    dirty=true;
    return true;
  }
  const hardware=detectHardware(renderer);
  // Let a software-rendered ambient frame finish before arming the next
  // wind/rotor tick. User input cancels this low-priority wait immediately.
  function scheduleAmbient(wait){
    const wake=()=>{expectedIdle=wait;loopTimer=0;invalidate();};
    if(hardware.tier!=='software'){loopTimer=setTimeout(wake,wait);return;}
    const gl=renderer.getContext();
    idleFence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if(!idleFence){loopTimer=setTimeout(wake,wait);return;}
    gl.flush();
    function poll(){
      if(!gl.isContextLost()&&gl.clientWaitSync(idleFence,0,0)===gl.TIMEOUT_EXPIRED){
        loopTimer=setTimeout(poll,24);return;
      }
      gl.deleteSync(idleFence);idleFence=null;loopTimer=setTimeout(wake,wait);
    }
    loopTimer=setTimeout(poll,24);
  }
  installShadowKernel();
  if(hardware.tier==='software')useSoftwareEnvironmentSampling();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
  renderer.localClippingEnabled=true;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.03;
  viewport.append(renderer.domElement);
  const scene = new T.Scene();
  const metrics={hardware,frames:0,shadowPasses:0,shadowTimes:[],dt:0,peakDt:0,prewarmed:0};
  scene.userData.renderMetrics=metrics;
  const shadowRender=renderer.shadowMap.render.bind(renderer.shadowMap);
  renderer.shadowMap.render=(...args)=>{
    const pending=renderer.shadowMap.enabled&&(renderer.shadowMap.needsUpdate||renderer.shadowMap.autoUpdate);
    shadowRender(...args);
    if(pending&&args[0]?.length&&args[1]===scene){
      metrics.shadowPasses++;metrics.lastShadowAt=performance.now();metrics.shadowTimes.push(metrics.lastShadowAt);
      if(metrics.shadowTimes.length>512)metrics.shadowTimes.shift();
    }
  };
  const pmrem = new T.PMREMGenerator(renderer);
  const daylight=makeDaylightReflection(pmrem);
  scene.environment=daylight.texture;scene.environmentIntensity=.78;
  pmrem.dispose();
  scene.add(new T.HemisphereLight(0xf0f5f8,0x777a7e,.55));
  const sun=new T.DirectionalLight(0xfff9ed,1.75);
  sun.position.set(-23,49,15);scene.add(sun);
  sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-26,right:26,top:24,bottom:-24,near:5,far:110});
  sun.shadow.camera.updateProjectionMatrix();sun.shadow.bias=-.0005;sun.shadow.normalBias=.025;
  const fill=new T.DirectionalLight(0xc3e0f2,.60);
  fill.position.set(12,8,-16);scene.add(fill);
  const frontFill=new T.DirectionalLight(0xfff8ef,.70);
  frontFill.position.set(-20,12,-28);scene.add(frontFill);
  const inspectionFill=new T.DirectionalLight(0xfff9ee,.52);
  inspectionFill.visible=false;
  scene.add(inspectionFill,inspectionFill.target);
  const reflectiveFinish={value:1};
  try{if(localStorage.getItem('737ng-reflections')==='off')reflectiveFinish.value=0;}catch{}
  const finishButton=el('reflections');
  finishButton.setAttribute('aria-checked',String(Boolean(reflectiveFinish.value)));
  finishButton.onclick=()=>{
    reflectiveFinish.value=1-reflectiveFinish.value;
    finishButton.setAttribute('aria-checked',String(Boolean(reflectiveFinish.value)));
    try{localStorage.setItem('737ng-reflections',reflectiveFinish.value?'on':'off');}catch{}
    invalidate();
  };
  const surfaceMaterials=new Set();
  const ground=new T.Mesh(new T.PlaneGeometry(160,160),new T.ShadowMaterial({color:0x516b66,opacity:.19,depthWrite:false}));
  // Drawing-space heights follow the fuselage datum. The apron is tangent
  // to the nose and main tire bottoms, which are at different datum heights.
  ground.rotation.order='ZXY';ground.rotation.x=-Math.PI/2;
  ground.rotation.z=Math.atan2((717-22.25)-(718.3-13.5),707-93);
  ground.position.set((707-708.5)*.0254,-.003,0);ground.receiveShadow=true;scene.add(ground);
  const grid=new T.GridHelper(56,56,0x819997,0xb5c7c2);
  grid.rotation.z=ground.rotation.z;grid.position.copy(ground.position);grid.visible=false;scene.add(grid);
  const cleanCapture=params.get('capture')==='1';
  let environment=params.get('environment');
  if(!['studio','hangar','apron'].includes(environment)){
    try{environment=localStorage.getItem('737ng-environment');}catch{}
  }
  if(cleanCapture)environment='studio';
  if(!['hangar','apron'].includes(environment))environment='studio';
  let hangar=null,loadingRoom=false,roomVisible=false;
  const sky=new T.Color(0xd2e2e6);
  const note=el('environment-note');

  app.environment=environment;
  const canvas=renderer.domElement,reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  const instantMotion=()=>Boolean(cleanCapture||reducedMotion.matches||window.__NG_VERIFY__);
  let freshClock=true,externalLarge=false,externalChanged=false,shadowWasMoving=false,lastLargeShadow=-Infinity;
  function beginMotion(){freshClock=true;motionClock.reset();invalidate();}
  function shadowMotion(active){externalLarge=active;externalChanged=true;}
  const lightingStates=new WeakMap(),finalizedPrograms=new WeakSet();
  // Both light rigs and all maintenance branches share one driver producer.
  // Only the next sample waits in line for each branch. A large baseline
  // cannot bury a newly opened accessory behind hundreds of samples.
  const graphicsJobs=new Set();
  function trackGraphics(job){
    graphicsJobs.add(job);
    const done=()=>graphicsJobs.delete(job);
    job.then(done,done);
    return job;
  }
  async function whenGraphicsIdle(){
    while(graphicsJobs.size)await Promise.all([...graphicsJobs]);
  }
  const later=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let compileTail=Promise.resolve(),compileQuietUntil=0,sliceEnd=0,sliceCount=0;
  const presentReady=Promise.resolve(window.studyModules.firstPaint).then(()=>{
    compileQuietUntil=Math.max(compileQuietUntil,performance.now()+180);
  });
  function deferCompiler(){compileQuietUntil=Math.max(compileQuietUntil,performance.now()+180);}
  for(const type of ['pointerdown','wheel','keydown','click']){
    document.addEventListener(type,deferCompiler,{capture:true,passive:true});
  }
  function blockedCompileMs(){
    const now=performance.now(),section=app.engineSection;
    if(document.hidden||app.nav?.flight?.active||section?.active&&(!section.stats?.settled||app.batches?.busy))return 64;
    return Math.max(0,Math.ceil(Math.max(compileQuietUntil,(metrics.lastViewMotion??0)+150)-now));
  }
  async function compilerTurn(){
    await presentReady;
    let wait=blockedCompileMs();
    if(!wait&&performance.now()<sliceEnd&&sliceCount<4){sliceCount++;return;}
    do{await later(Math.max(4,wait));wait=blockedCompileMs();}while(wait);
    sliceCount=1;sliceEnd=performance.now()+2.5;
  }
  function lightSetup(includeInspection){
    const target=new T.Scene();
    target.environment=scene.environment;target.environmentRotation.copy(scene.environmentRotation);
    target.environmentIntensity=scene.environmentIntensity;target.fog=scene.fog;
    scene.traverseVisible(node=>{if(node.isLight&&node!==inspectionFill)target.add(node.clone(false));});
    if(includeInspection){const lamp=inspectionFill.clone(false);lamp.visible=true;target.add(lamp);}
    return {target,variants:new Map()};
  }
  function lightingState(){
    let state=lightingStates.get(scene.environment);
    if(!state){
      state={studio:lightSetup(false),inspection:lightSetup(true),baseline:null,pending:0,ready:false};
      lightingStates.set(scene.environment,state);
    }
    return state;
  }
  const warmQuad=new T.PlaneGeometry(3,3),warmCamera=new T.PerspectiveCamera(40,1,.1,4);
  warmCamera.position.z=2;
  const primed=new WeakSet();
  function drawVariants(samples,setup,expected){
    const group=new T.Group();
    for(const sample of samples){
      const mat=sample.material,program=expected;
      if(!program||primed.has(program)||!mat.isMeshStandardMaterial)continue;
      primed.add(program);
      const quad=new T.Mesh(warmQuad,mat);quad.receiveShadow=sample.receiveShadow;group.add(quad);
    }
    if(!group.children.length)return;
    const box=renderer.getScissor(new T.Vector4()),test=renderer.getScissorTest(),old=renderer.shadowMap.needsUpdate;
    // ANGLE may defer native pipeline creation until its first real draw. A
    // one-pixel scissor primes it in the actual sRGB framebuffer and light rig.
    setup.target.add(group);
    try{
      renderer.shadowMap.needsUpdate=false;renderer.setScissor(0,0,1,1);renderer.setScissorTest(true);
      renderer.render(setup.target,warmCamera);
    }finally{
      group.removeFromParent();renderer.setScissor(box);renderer.setScissorTest(test);renderer.shadowMap.needsUpdate=old;
    }
  }
  async function compileSample(sample,setup){
    await compilerTurn();
    const group=new T.Group();group.add(sample);
    renderer.compile(group,app.nav.camera,setup.target);
    const properties=renderer.properties.get(sample.material),expected=properties.currentProgram;
    // r180 compileAsync repeatedly reads material.currentProgram. That can
    // point to a different program after a production frame or another light
    // rig. Hold the actual handles produced by this single compile instead.
    const programs=Array.from(properties.programs?.values()||[]);
    for(const program of programs){
      if(finalizedPrograms.has(program)||!program.usedTimes)continue;
      await compilerTurn();
      while(program.usedTimes&&!program.isReady()){await later(12);await compilerTurn();}
      if(!program.usedTimes)continue;
      program.getUniforms();program.getAttributes();finalizedPrograms.add(program);metrics.prewarmed++;
    }
    if(expected?.usedTimes&&!primed.has(expected)&&sample.material.isMeshStandardMaterial){
      await compilerTurn();
      drawVariants([sample],setup,expected);
    }
  }
  async function compileSamples(samples,setup){
    for(const sample of samples){
      const next=compileTail.then(()=>compileSample(sample,setup));
      compileTail=next.catch(()=>{});await next;
    }
  }
  function compileBranch(branch,setup,visibleOnly){
    const samples=[],keys=[],waits=new Set(),local=new Set();
    branch[visibleOnly?'traverseVisible':'traverse'](obj=>{
      if(!obj.isMesh&&!obj.isLine&&!obj.isPoints||!obj.material)return;
      for(const material of Array.isArray(obj.material)?obj.material:[obj.material]){
        if(!material?.visible)continue;
        if(branch===app.root&&!visibleOnly&&!material.userData.pbrKind&&!(material.transparent&&material.opacity===0))continue;
        const g=obj.geometry,variant=[material.id,material.version,obj.type,obj.isInstancedMesh,!!obj.instanceColor,
          g.attributes.color?.itemSize,g.attributes.tangent?.itemSize,g.attributes.uv?.itemSize,
          !!g.morphAttributes.position,obj.receiveShadow].join('|');
        if(local.has(variant))continue;
        local.add(variant);
        if(setup.variants.has(variant)){waits.add(setup.variants.get(variant));continue;}
        const sample=obj.isInstancedMesh?new T.InstancedMesh(g,material,0):obj.isLine?new T.LineSegments(g,material):
          obj.isPoints?new T.Points(g,material):new T.Mesh(g,material);
        if(obj.instanceColor)sample.instanceColor=obj.instanceColor;
        sample.receiveShadow=obj.receiveShadow;keys.push(variant);samples.push(sample);
      }
    });
    if(samples.length){
      const compilation=compileSamples(samples,setup);
      for(const key of keys)setup.variants.set(key,compilation);
      waits.add(compilation);
    }
    return Promise.all(waits);
  }
  function prepareInspection(){
    const state=lightingState();
    if(!state.baseline)state.baseline=trackGraphics(compilerTurn().then(()=>{
      const near=new T.Group(),clones=new Map(),short=hardware.tier==='software';
      app.root.traverseVisible(obj=>{
        if(!obj.isMesh)return;
        for(const m of [].concat(obj.material)){
          if(!m?.isMeshStandardMaterial||!m.defines?.NG_BASE_COAT&&!!m.defines?.NG_SHADOW_FOUR===short)continue;
          let alt=clones.get(m);
          if(!alt){
            alt=m.clone();alt.onBeforeCompile=m.onBeforeCompile;alt.customProgramCacheKey=m.customProgramCacheKey;
            setSurfaceTier(alt,short,false);clones.set(m,alt);
          }
          const sample=new T.Mesh(obj.geometry,alt);sample.receiveShadow=obj.receiveShadow;near.add(sample);
        }
      });
      // Retain program handles over the lifetime of this lighting setup. Geometry
      // is borrowed from loaded aircraft meshes; the samples never enter the scene.
      state.nearPrograms=clones;
      return Promise.all([compileBranch(scene,state.inspection,true),
        compileBranch(near,state.inspection,false),compileBranch(near,state.studio,false)]).then(()=>{
        state.ready=true;invalidate();
      });
    }));
    return state;
  }
  function warmup(branch){
    if(!started||!branch||!app.nav)return Promise.resolve();
    const state=prepareInspection();state.pending++;
    return trackGraphics(compilerTurn().then(()=>Promise.all([compileBranch(branch,state.inspection,false),compileBranch(branch,state.studio,false)]))
      .finally(()=>{state.pending--;invalidate();}));
  }
  function finishBranch(branch,installed) {
    branch.traverse(mesh=>{
      if(!mesh.isMesh)return;
      if(installed)applyShadowPolicy(mesh);
      for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
        if(surfaceMaterials.has(mat))continue;
        if(installed)surfaceMaterials.add(mat);
        registerSurfaceMaterial(mat,reflectiveFinish,daylight.texture);
        if(roomVisible)updateSurfaceEnvironment(mat,scene.environment,scene.environmentRotation);
      }
    });
  }
  function register(branch){app.batches?.register(branch);finishBranch(branch,true);}
  function registerWarmMaterials(branch){finishBranch(branch,false);}
  let previewRatio=.80;
  function sizeBuffer(){
    const w=viewport.clientWidth,h=viewport.clientHeight;
    if(!w || !h)return 1;
    const native=Math.min(window.devicePixelRatio||1,2);
    const still=app.nav?.walker.active?Math.min(native,hardware.tier==='software'?1:hardware.tier==='integrated'?1.5:2,Math.sqrt(3600000/(w*h))):native;
    canvas.dataset.restPixelHeight=String(Math.round(h*still));
    const ratio=motionPreview?Math.min(still*previewRatio,1.15):still;
    if(renderer.getPixelRatio()!==ratio||canvas.width!==Math.floor(w*ratio)||canvas.height!==Math.floor(h*ratio))
      renderer.setDrawingBufferSize(w,h,ratio);
    return w/h;
  }

  let tierOverride='auto',lastTier=-1,registeredCount=-1;
  function updateTiers(camera,nav){
    const span=camera.isPerspectiveCamera?2*camera.position.distanceTo(nav.controls.target)*Math.tan(T.MathUtils.degToRad(camera.fov/2)):(camera.top-camera.bottom)/camera.zoom;
    const near=nav.walker.active||span<(lastTier>=2?6:8);
    const base=tierOverride==='auto'?!near:tierOverride==='lean'||tierOverride==='base-coat';
    const shadow=tierOverride==='auto'?(hardware.tier==='software'||base):tierOverride==='lean'||tierOverride==='short-shadow';
    const tier=2*Number(base)+Number(shadow);
    if(tier===lastTier&&registeredCount===surfaceMaterials.size)return;
    for(const m of surfaceMaterials)setSurfaceTier(m,shadow,base);
    setSurfaceTier(ground.material,shadow,false);
    registeredCount=surfaceMaterials.size;lastTier=tier;
    metrics.shading={shortShadow:shadow,baseCoat:base};
  }
  function setShaderPolicy(policy='auto'){
    if(!['auto','full','lean','short-shadow','base-coat'].includes(policy))throw Error('Unknown shader quality');
    tierOverride=policy;updateTiers(app.nav.camera,app.nav);invalidate();
  }
  function syncRoom(occludersMoving=false,occludersChanged=false){
    const {nav,maintenance,engineSection}=app;
    const {walker,camera,photo:activePhoto,separated,view,selected}=nav;
    const inspected=app.training.inspected;
    updateTiers(camera,nav);
    const moving=!!metrics.viewChanging&&!instantMotion();
    if(!moving)paintMotionStart=null;
    else paintMotionStart??=performance.now();
    app.updateAdaptivePaint?.(camera,{width:viewport.clientWidth,height:viewport.clientHeight},
      {moving,lowResolution:moving&&performance.now()-paintMotionStart>=110,occludersMoving,occludersChanged,
       disabled:separated,invalidate,firstHit:app.picker.firstHit});
    const serviceView=!!(maintenance.state.cowlSide||maintenance.state.coreCowlSide||maintenance.state.fuelOpen||inspected);
    const localSpan=camera.isPerspectiveCamera?2*camera.position.distanceTo(nav.controls.target)*Math.tan(T.MathUtils.degToRad(camera.fov/2)):(camera.top-camera.bottom)/camera.zoom;
    const inspectLight=localSpan<7||walker.active||serviceView||(engineSection.active&&environment==='hangar')||photos[activePhoto]?.part==='gear'||activePhoto==='bellyPanels'||activePhoto==='outflow';
    if(inspectLight){
      camera.getWorldDirection(inspectionFill.target.position).add(camera.position);
      // Offset the inspection light over the observer's shoulder. Ribs and
      // woven hoses then cast gradients across their axes as the view turns.
      inspectionFill.position.set(.60,.42,.32).applyQuaternion(camera.quaternion).add(camera.position);
    }
    // Section only the architecture between the viewer and the aircraft. The
    // floor receives wheel shadows; an underside inspection has a clear field.
    const enabled=environment==='hangar'&&!!hangar;
    const below=camera.position.y<-.2;
    const visible=enabled&&!separated&&!below;
    if(hangar){
      hangar.room.visible=visible;
      if(visible)hangar.cutNearWalls(camera);
    }
    if(visible!==roomVisible){
      roomVisible=visible;
      const lighting=visible?hangar.reflection.texture:daylight.texture;
      scene.background=visible?sky:null;scene.environment=lighting;
      scene.environmentIntensity=visible?1.05:.78;
      // The bright doorway in the panorama sits around 5/8 of its width.
      // Align its reflected light with the building opening at world -X.
      scene.environmentRotation.y=visible?-.75*Math.PI:0;
      for(const mat of surfaceMaterials)updateSurfaceEnvironment(mat,lighting,scene.environmentRotation);
      engineSection.syncFinish();

      sun.intensity=visible?1.15:1.75;fill.intensity=visible?.36:.60;frontFill.intensity=visible?.46:.70;
      viewport.closest('.viewer').classList.toggle('in-hangar',visible);
    }
    const lightState=painted?prepareInspection():null;
    const lit=Boolean(lightState?.ready&&!lightState.pending);
    inspectionFill.visible=Boolean(inspectLight&&(instantMotion()||lightState?.ready));
    inspectionFill.intensity=environment==='hangar'?.52:.37;
    metrics.inspectionPrepared=lit;metrics.inspectionLight=inspectionFill.visible;
    grid.visible=walker.active&&!visible&&!app.apron?.active;
    ground.visible=!app.apron?.active&&!visible&&!separated&&(walker.active||view==='iso'&&(selected==='all'||!!engineSection.active));
    if(enabled){
      const message=separated?'当前构型使用净背景':below?'机腹观察使用净背景':'';
      if(note.textContent!==message)note.textContent=message;
    }
  }

  let painted=false,loadScheduled=false;
  let apronTask;
  function openApron(){
    note.textContent='正在载入停机坪与特种车…';
    if(app.nav.separated)app.nav.lookFrom([0,0,-2],[-35,34,-47],true,[0,1,0],46);
    apronTask??=window.studyModules.during('apron-gse',()=>import('./apron-controller.js')
      .then(({createApronController})=>app.apron=createApronController(app)));
    apronTask.then(apron=>{
      if(environment!=='apron')return;
      syncRoom();apron.setActive(true);viewport.dataset.activeEnvironment='apron';note.textContent='';invalidate();
    }).catch(error=>{
      apronTask=null;
      if(environment==='apron'){changeEnvironment('studio');note.textContent='停机坪载入失败，可点「机场停机坪」重试。';}
      console.warn('Apron unavailable',error);
    });
  }
  function changeEnvironment(value){
    if(painted&&value!=='studio')window.studyModules.promote(value==='apron'?'apron-gse':'hangar');
    if(value!=='apron'){app.apron?.setActive(false);viewport.dataset.activeEnvironment=value;}
    app.nav.closeSection();
    const lightChanged=environment!==value;
    if(value==='hangar')sun.position.set(-35,24,8);else sun.position.set(-23,49,15);
    if(lightChanged)renderer.shadowMap.needsUpdate=true;
    environment=value;app.environment=value;pressed('environment',value);
    note.textContent=value==='hangar'&&!hangar?'正在载入机库…':'';
    app.nav.setEnvironmentView(value);invalidate();scheduleHangar();
    if(value==='apron'&&painted)openApron();
  }
  function scheduleHangar(){
    if(!painted||environment!=='hangar'||hangar||loadingRoom||loadScheduled)return;
    loadScheduled=true;
    // Give the browser one paint after the aircraft becomes interactive before
    // parsing the glTF, compiling its materials or baking the hangar panorama.
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      loadScheduled=false;
      if(environment!=='hangar'||hangar||loadingRoom)return;
      loadHangarRoom();
    }));
  }
  function loadHangarRoom(){
    loadingRoom=true;
    const fetchRoom=()=>import('./hangar.js').then(({loadHangar})=>loadHangar(renderer,ground.rotation.z));
    const request=window.studyModules?.during?window.studyModules.during('hangar',fetchRoom):fetchRoom();
    request.then(result=>{
      hangar=result;hangar.room.visible=false;scene.add(hangar.room);
      loadingRoom=false;
      if(environment==='hangar'&&!instantMotion()&&viewport.animate){
        canvas.animate([{opacity:.55},{opacity:1}],{duration:270,easing:'ease-out'});
      }
      renderer.shadowMap.needsUpdate=true;invalidate();
    }).catch(error=>{
      console.warn('Hangar unavailable',error);loadingRoom=false;
      if(environment==='hangar'){
        changeEnvironment('studio');note.textContent='机库载入失败，可点「维修机库」重试。';
      }
    });
  }
  for(const b of document.querySelectorAll('button[data-environment]'))b.onclick=()=>{
    changeEnvironment(b.dataset.environment);
    try{localStorage.setItem('737ng-environment',environment);}catch{}
    if(params.has('environment')){
      const url=new URL(location.href);url.searchParams.set('environment',environment);
      try{history.replaceState(null,'',url);}catch{}
    }
  };

  let lastCamera=new T.Matrix4(),lastProjection=new T.Matrix4(),lastWidth=0,lastHeight=0,overload=0,expectedIdle=0,lateMs=0;
  function cameraDiffers(a,b){
    for(let i=0;i<16;i++){
      const x=a.elements[i],y=b.elements[i];
      // OrbitControls converts spherical coordinates back to Cartesian each
      // update. Disregard floating-point roundoff, not projected motion.
      if(Math.abs(x-y)>1e-10*Math.max(1,Math.abs(x),Math.abs(y)))return true;
    }
    return false;
  }
  let walkElapsedMs=0,resumeOnSimulationClock=false,paintMotionStart=null;
  const motionClock=createMotionClock({
    allowed:()=>hardware.tier==='software'&&overload>=3&&lateMs>68&&!document.hidden&&!instantMotion(),
    requestFrame:invalidate,
    advance(dt,snap,between){
      const hold=app.apron?.active&&app.apron.state.paused;
      if(hold){
        resumeOnSimulationClock=true;
        const changed=between?app.nav.advanceFlight(dt):app.nav.tick(walkElapsedMs,dt);
        return {changed,assisted:app.nav.flight.active};
      }
      // Finish the interrupted stroke on simulation time. Its wall-clock
      // anchor predates the pause and would otherwise advance a hidden step.
      const m=app.maintenance.advance(dt,snap,!between,resumeOnSimulationClock?undefined:performance.now());
      if(!m.largeMoving)resumeOnSimulationClock=false;
      const p=app.panels?.advance(dt,snap);
      m.maintenanceMoving=m.largeMoving;m.panelsMoving=p?.largeMoving;
      if(p){
        for(const flag of ['moving','active','boundsChanged','changed','largeMoving','largeChanged'])
          m[flag] ||= p[flag];
      }
      const cameraChanged=between?app.nav.advanceFlight(dt):app.nav.tick(walkElapsedMs,dt);
      return {...m,changed:!!(m.changed||cameraChanged),assisted:!!(m.moving||app.nav.flight.active)};
    }
  });
  metrics.motionClock=motionClock.metrics;
  let motionShadow=false,fullShadowTarget=null,previewShadowTarget=null;
  function selectShadowPreview(active){
    if(active===motionShadow)return;
    // Preserve the full-resolution depth target. Moving hardware uses a
    // separate depth map, then its exact settled pose is rendered into the
    // previous 2K target. Camera-only motion never touches either map.
    const shadow=sun.shadow;
    if(active){fullShadowTarget=shadow.map;shadow.map=previewShadowTarget;shadow.mapSize.setScalar(768);}
    else{previewShadowTarget=shadow.map;shadow.map=fullShadowTarget;shadow.mapSize.setScalar(2048);}
    motionShadow=active;metrics.shadowResolution=shadow.mapSize.x;
  }
  function enablePreview(ratio){
    previewRatio=ratio;motionPreview=true;metrics.previewRatio=ratio;sizeBuffer();
  }
  function draw(now){
    const {nav,surfaces,reverse,engineSection,maintenance,picker,reversers}=app;
    frameRequest=0;if(document.hidden)return;metrics.scheduledFrames=(metrics.scheduledFrames||0)+1;
    const elapsed=freshClock||!lastFrame?0:Math.max(0,now-lastFrame);
    walkElapsedMs=Math.min(elapsed,500);
    const delta=Math.min(1/30,elapsed/1000),snap=instantMotion();
    const busy=Math.max(0,elapsed-expectedIdle);expectedIdle=0;
    if(busy>0&&!snap){
      lateMs=lateMs*.80+Math.min(500,busy)*.20;
      overload=Math.max(0,Math.min(9,overload+(busy>62?1:-.45)));
    }
    freshClock=false;lastFrame=now;metrics.dt=delta;metrics.peakDt=Math.max(metrics.peakDt,delta);
    const surfaceMoving=surfaces.update(snap?10:delta);
    const software=hardware.tier==='software';
    // Resizing the default framebuffer can wait for outstanding raster work.
    // Sample the actual actuator clock after that wait, before drawing its pose.
    if(software&&!snap&&!motionPreview&&!(app.apron?.active&&app.apron.state.paused)&&
      app.panels.entries.some(panel=>panel.cowlKind&&panel.value!==panel.target))enablePreview(.48);
    const ms=motionClock.frame(delta,snap);
    // Evaluate the carried connector against this frame's head pose.
    const apronMoving=app.apron?.active&&app.apron.advance(Math.min(.25,elapsed/1000));
    if(apronMoving)dirty=true;
    if(surfaceMoving||ms.boundsChanged)picker.boundsChanged();
    if(surfaceMoving||ms.changed)dirty=true;
    const camera=nav.camera;
    const w=viewport.clientWidth,h=viewport.clientHeight;
    const flight=nav.flight?.active||cameraDiffers(camera.matrixWorld,lastCamera)||cameraDiffers(camera.projectionMatrix,lastProjection)||lastWidth!==w||lastHeight!==h;
    metrics.viewChanging=Boolean(flight);
    if(flight){metrics.lastViewMotion=performance.now();lastCamera.copy(camera.matrixWorld);lastProjection.copy(camera.projectionMatrix);lastWidth=w;lastHeight=h;dirty=true;}
    // A short camera tween never reallocates the drawing buffer. Reduce only
    // when sustained movement has missed several real presentation intervals.
    const interactive=!snap&&(flight||surfaceMoving||ms.largeMoving||externalLarge);
    if(pixelMotion&&!interactive)dirty=true;
    pixelMotion=interactive;
    // Reallocating ANGLE's default framebuffer can synchronously drain the
    // GPU. A door stroke or a single late frame is a poor reason to resize it.
    const resizeCandidate=interactive&&(software||(flight&&!ms.largeMoving&&!surfaceMoving&&!externalLarge));
    if(resizeCandidate){
      if(resizeWake){clearTimeout(resizeWake);resizeWake=0;}stationarySince=0;
      if(!slowSince)slowSince=now;
      if(busy>42)slowFrames=Math.min(12,slowFrames+1);
      else if(elapsed>0)slowFrames=Math.max(0,slowFrames-.35);
      const knownSlow=hardware.tier==='software'&&overload>=3&&lateMs>68;
      if(!motionPreview&&(knownSlow||slowFrames>=(software?3:7)&&now-slowSince>=(software?0:360)||software&&ms.largeMoving)){
        const costly=lateMs>95||ms.largeMoving;
        enablePreview(software?(costly?.48:.60):.85);
      }
    }else{slowFrames=0;slowSince=0;}
    if(motionPreview&&!interactive){
      if(!stationarySince)stationarySince=now;
      if(software||snap||now-stationarySince>=180){
        motionPreview=false;stationarySince=0;clearTimeout(resizeWake);resizeWake=0;sizeBuffer();dirty=true;
      }else if(!resizeWake)resizeWake=setTimeout(()=>{resizeWake=0;invalidate();},185);
    }
    const previousPhase=el('reverse-status').dataset.phase;
    const activeSection=engineSection.active;
    const reverseMotion=!maintenance.closingCowls&&reverse.step(delta,reversers,
      item=>activeSection?.userData.reverser===item?engineSection.route:'all',!activeSection||engineSection.playing);
    const phase=el('reverse-status').dataset.phase;
    const reverseMoving=phase==='deploying'||phase==='stowing';
    if(previousPhase!==phase||reverseMoving)picker.boundsChanged();
    const large=Boolean(surfaceMoving||ms.largeMoving||reverseMoving||externalLarge);
    const exact=(!large&&(shadowWasMoving||ms.largeChanged||externalChanged||previousPhase!==phase))||(snap&&large);
    // At the latch-release pose the closed shadow still fits the shell. Avoid
    // allocating and drawing an extra depth target on the first response frame.
    const unlocking=cowlTravel.get(maintenance.state.cowlSide);
    const firstUnlatch=!snap&&ms.largeMoving&&
      (!ms.maintenanceMoving||(unlocking?.moving&&unlocking.target===1&&unlocking.value<.12&&
        !app.maintenance.state.coreCowlSide))&&(!ms.panelsMoving||app.panels.closedShadowFits())&&
      !surfaceMoving&&!reverseMoving&&!externalLarge;
    if(exact||large&&!firstUnlatch&&now-lastLargeShadow>=110){
      selectShadowPreview(!exact&&!snap&&large&&motionPreview&&hardware.tier==='software');
      renderer.shadowMap.needsUpdate=true;lastLargeShadow=now;
    }
    externalChanged=false;shadowWasMoving=large&&!snap;
    const legend=document.querySelector('.reverse-key');
    legend.hidden=phase!=='deployed'||el('reverse-flow').getAttribute('aria-pressed')!=='true';
    legend.children[0].hidden=!!activeSection&&engineSection.route==='core';
    legend.children[1].hidden=!!activeSection&&engineSection.route==='bypass';
    const animateEngine=engineSection.update(snap?0:delta,snap?0:delta,camera);
    const hilite=picker.advance?.(delta,snap);
    let fanDelay=Infinity,fanChanged=false;
    if(!snap&&!reverse.active&&!activeSection){
      const rate=maintenance.state.lights?1.30:.37;
      fanAngle-=Math.max(0,now-fanTime)*.001*previousFanRate;
      for(const fan of fans){
        const portal=app.batches?.inletVisibility?.(fan,camera,Number(canvas.dataset.restPixelHeight)||canvas.height,nav.separated);
        if(portal&&!portal.visible)continue;
        const interval=Math.min(260,Math.max(hardware.tier==='software'?95:16,1000/Math.max(1,(portal?.radiusPx??100)*rate)));
        if(now>=(nextFan.get(fan)??-Infinity)){fan.rotation.x=fanAngle;nextFan.set(fan,now+interval);fanChanged=true;}
        fanDelay=Math.min(fanDelay,Math.max(1,nextFan.get(fan)-now));
      }
      previousFanRate=rate;
    }
    fanTime=now;
    const lampChange=maintenance.tick(now/1000,snap);
    const uploaded=uploadOne();
    if(dirty||animateEngine||reverseMotion||lampChange||fanChanged||hilite||exact){
      syncRoom(!snap&&Boolean(surfaceMoving||ms.moving||reverseMoving||apronMoving||externalLarge),
        Boolean(ms.boundsChanged||ms.largeChanged||reverseMoving||apronMoving||externalLarge));
      engineSection.beforePresent?.(flight||large||ms.largeChanged||ms.boundsChanged||apronMoving||uploaded||renderer.shadowMap.needsUpdate);
      renderer.render(scene,camera);engineSection.afterPresent?.();metrics.frames++;dirty=false;
    }
    if(uploads.length)invalidate();
    if(maintenance.state.lights&&!snap&&!frameRequest&&!lightTimer){
      const phase=now%1200,edge=[75,190,265,1200].find(t=>t>phase);
      lightTimer=setTimeout(()=>{lightTimer=0;invalidate();},Math.ceil(edge-phase)+1);
    }
    const mechanical=surfaceMoving||ms.largeMoving||ms.boundsChanged||hilite;
    if(apronMoving||mechanical||(!snap&&(animateEngine||reverseMotion)))invalidate();
    // A software rasterizer can queue expensive frames faster than they are
    // displayed. Let input and preparation tasks run between wind-only frames.
    if(interactive&&!frameRequest)invalidate();
    if(!frameRequest&&!snap&&(Number.isFinite(fanDelay)||ms.active)){
      const wait=ms.active?Math.min(fanDelay,hardware.tier==='software'?95:16):fanDelay;
      scheduleAmbient(wait);
    }
    if(!frameRequest&&!loopTimer)lastFrame=0;
  }
  let lightTimer=0,fanTime=performance.now(),fanAngle=0,previousFanRate=.37;const fans=[],nextFan=new WeakMap(),cowlTravel=new Map();

  function start(){
    if(started)return;
    started=true;
    const {nav,reverse}=app;
    app.maintenance.enableMotion?.(instantMotion);
    app.maintenance.prewarmWith(branch=>{
      app.shareMaterials(branch);
      branch.traverse(obj=>{
        if(!obj.isMesh)return;
        obj.receiveShadow=true;
        for(const m of [].concat(obj.material)){
          registerSurfaceMaterial(m,reflectiveFinish,daylight.texture);
          if(roomVisible)updateSurfaceEnvironment(m,scene.environment,scene.environmentRotation);
          setSurfaceTier(m,metrics.shading.shortShadow,metrics.shading.baseCoat);
        }
      });
      return warmup(branch);
    },()=>{
      const gl=renderer.getContext();
      if(hardware.tier!=='software'||gl.isContextLost())return;
      const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      if(!fence)return;
      gl.flush();
      return new Promise(resolve=>{
        function poll(){
          if(!gl.isContextLost()&&gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED){
            setTimeout(poll,12);return;
          }
          gl.deleteSync(fence);resolve();
        }
        poll();
      });
    });
    for(const a of app.assemblies)if(a.id==='engine'){
      fans.push(a.group.getObjectByName('installed-fan'));
      cowlTravel.set(a.group.userData.engineSide,a.group.userData.fanCowls.lift);
    }
    changeEnvironment(environment);
    if(params.has('walk'))nav.enterWalk(params.get('walk'));
    if(params.get('reverse')==='1')reverse.set(true);
    new MutationObserver(invalidate).observe(document.querySelector('main'),{subtree:true,attributes:true,attributeFilter:['aria-pressed','aria-checked']});
    document.addEventListener('visibilitychange',()=>{
      motionClock.reset();
      if(document.hidden){cancelAnimationFrame(frameRequest);clearTimeout(lightTimer);cancelIdle();lightTimer=0;frameRequest=0;lastFrame=0;freshClock=true;}
      else invalidate();
    });
    reducedMotion.addEventListener('change',()=>{motionClock.reset();freshClock=true;invalidate();});
    syncRoom();renderer.render(scene,nav.camera);metrics.frames++;canvas.dataset.ready='true';painted=true;scheduleHangar();
    if(environment==='apron')openApron();
    warmup(app.root);
    invalidate();
  }
  return {renderer,scene,ground,hardware,scheduleUpload,setSurfaceTier,setShaderPolicy,invalidate,beginMotion,instantMotion,shadowMotion,warmup,whenGraphicsIdle,register,registerWarmMaterials,sizeBuffer,start};
}
