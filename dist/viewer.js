import {aircraft,prepareAirframeTextures} from './aircraft.js';
import {liveries,prepareLivery,prepareLiveryArt} from './liveries.js';
import {reverseDemo} from './thrust-reverser.js';
import {photoViews} from './ata-catalog.js';
import {lessonFeatures} from './lesson-features.js';
import {createRenderCore} from './render-core.js';
import {createCameraController} from './camera-controller.js';
import {createTrainingUI} from './training-ui.js';
import {createPartPicker} from './picking-highlight.js';
import {installAirframeBatches,warmGeometryKernel} from './airframe-batches.js';
import {el} from './viewer-dom.js';
import {initUIShell} from './ui-shell.js';

const viewport=el('viewport'),params=new URLSearchParams(location.search);
async function start() {
  initUIShell();
  if(params.get('capture')==='1'&&Object.hasOwn(photoViews,params.get('photo')))document.body.classList.add('capture');
  const load=window.studyModules, progress=(f,t,d)=>load.assembly(f,t,d);
  const step=async(f,t)=>{progress(f,t);await load.nextFrame();};
  const app={viewport,params,progress};
  await step(.03,'准备图形设备');
  const graphics=load.graphicsContext(document.createElement('canvas'));
  if(!graphics){
    document.querySelectorAll('main button').forEach(button=>button.disabled=true);
    return;
  }
  const render=createRenderCore(app,graphics);
  Object.assign(app,render);
  let livery=params.get('livery');
  if(!Object.hasOwn(liveries,livery)){
    livery='peacock';
    if(params.get('capture')==='1')livery='plain';
    else {
      try{const saved=localStorage.getItem('737ng-livery');if(Object.hasOwn(liveries,saved))livery=saved;}catch{}
    }
  }
  const limit=app.renderer.capabilities.maxTextureSize;
  await step(.12,'并行绘制机身涂装');
  const prepared=await prepareAirframeTextures(livery,limit,count=>progress(.12+.22*count,'并行绘制机身涂装'));
  await step(.36,'装配机身与机翼');
  const plane=aircraft(livery,limit,prepared,render);
  Object.assign(app,plane,{livery});
  await step(.64,'建立机务检查索引');
  app.scene.add(plane.root);plane.root.updateMatrixWorld(true);
  render.register(plane.root);
  app.picker=createPartPicker(plane.root);
  app.batches=installAirframeBatches(plane.root,app.scene,render.hardware?.tier);
  plane.maintenance.onBuild(branch=>{
    render.register(branch);app.picker.register(branch);app.invalidate();
    // Mounted hardware can start moving while the second lighting rig warms.
    // Detached fan cowls have a separate preparation promise before mounting.
    render.warmup(branch);
  });
  plane.panels.onBuild(branch=>{
    // Progressive door chunks are already in the live scene. The next draw
    // compiles their visible materials; rescanning and precompiling the entire
    // growing doorway for both light rigs would compete with the animation.
    render.register(branch);app.picker.register(branch);app.invalidate();
  });
  Object.assign(app,lessonFeatures(app));
  // Declarative data remain serializable when Three clones a scene.
  Object.defineProperty(app.scene.userData,'lessonApp',{get:()=>app,enumerable:false});
  app.prepareLivery=name=>load.during(name,()=>plane.promoteLivery(name));
  if(window.__NG_VERIFY__)Object.defineProperty(window,'__NG_TEST_APP__',{value:app});
  app.reversers=plane.assemblies.filter(part=>part.id==='engine').map(part=>part.group.userData.reverser);
  app.reverse=reverseDemo(app.invalidate,on=>app.training.onReverseChange(on));
  app.nav=createCameraController(app);
  app.training=createTrainingUI(app);
  await step(.88,'准备首帧材质');
  app.nav.start();
  await app.batches.readyLOD0();
  await render.start();
  await load.finish();
  app.nav.intro?.();
  const first=app.livery,other=first==='jinbei'?'peacock':'jinbei';
  async function warmPaint(name){
    if(name==='plain')return;
    if(first==='jinbei'&&name===first)await prepareLiveryArt(name);
    await prepareLivery(name);
    if(name!==app.livery){await plane.prewarmLivery(name);return;}
    await plane.promoteLivery(name);
    if(name===app.livery){app.engineSection.syncFinish();app.invalidate();}
  }
  load.prewarm('airframe',[
    [first==='plain'?'peacock':first,()=>warmPaint(first==='plain'?'peacock':first)],
    ['maintenance',app.prepareMaintenance],
    ['engine-core',app.prepareSection],
    ['hangar',async()=>{
      await import('./hangar.js');
      await load.assetUrl('hangar-shell','model/gltf-binary');
      await load.assetUrl('hangar-light','application/octet-stream');
    }],
    ['apron-gse',()=>import('./apron-controller.js')],
    [other==='jinbei'?'liveries-extra':other,()=>warmPaint(other)],
    ...(document.querySelector('meta[name="geometry-kernel"]')?[['kernel',()=>warmGeometryKernel(load)]]:[])
  ],()=>app.nav.flight.active||performance.now()-app.scene.userData.renderMetrics.lastViewMotion<200,app.whenGraphicsIdle);
}
start().catch(error=>{
  console.error('737 viewer:',error);
  window.studyModules.fail(error);
  document.querySelectorAll('main button').forEach(b=>b.disabled=true);
});
