const path = require('node:path');
const {earlyFrames} = require('./historical-evidence.cjs');
const {setTimeout: delay} = require('node:timers/promises');
const {installCameraProbe} = require('./inspection-views.cjs');

module.exports = async function exteriorDensity(ctx) {
  const {call, run, ready, capture, offlineViewer, folder} = ctx;
  const screens = [];
  async function waitFor(expression) {
    const end = Date.now() + 45000;
    while (Date.now() < end) {
      if (await run(expression)) return;
      await delay(150);
    }
    throw Error('Exterior inspection timed out: ' + expression);
  }
  async function enter(url) {
    await call('Page.navigate', {url: url+'?environment=studio'});
    await ready();
    await run('('+installCameraProbe.toString()+')()');
    await run("document.querySelector('[data-photo=quarter]').click()");
    await waitFor('!!window.inspection?.scene?.userData.lessonApp');
    await run(`(async()=>{
      const T=await import('three'), app=inspection.scene.userData.lessonApp;
      window.phase11={app,T};
      document.body.classList.add('capture');
      window.dispatchEvent(new Event('resize'));app.invalidate();
    })()`);
    // A 4K promotion replaces the preview chart generation. Sample all three
    // close-up crops against the same finished paint that the screenshots show.
    await waitFor("!phase11.app.paintState || phase11.app.livery==='plain' || phase11.app.paintState.quality==='hd'");
  }
  await call('Emulation.setDeviceMetricsOverride',{width:1680,height:1000,deviceScaleFactor:1,mobile:false});
  async function pose(anchor,offset,fov=38) {
    await run(`(()=>{
      const {app,T}=phase11;
      const center=app.root.localToWorld(new T.Vector3(...${JSON.stringify(anchor)}));
      app.nav.lookFrom(center.toArray(),${JSON.stringify(offset)},true,[0,1,0],${fov});
      for(let i=0;i<60;i++)app.nav.advanceFlight(.1);
      app.invalidate();
    })()`);
  }
  async function shot(name) {
    if (!/^[\w-]+$/.test(name)) throw Error('Invalid evidence filename '+name);
    await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
    await capture(path.join(folder,name+'.png'));
    screens.push(name+'.png');
  }
  screens.push(...earlyFrames('seam',folder));
  const seamView = () => pose([527,765,-231],[.42,.16,-1.85],40);
  await enter(offlineViewer);await seamView();await shot('seam-after');
  const lazy = await run("!phase11.app.root.getObjectByName('fan-start-air-and-electronics')");
  if(!lazy)throw Error('Fan accessories built before maintenance access');
  const report={closedFanHardwareAbsent:lazy};
  for(const [zone,file] of Object.entries({fuselage:'fuselage',wing:'wing',nacelle:'nacelle',fanArch:'fan-arch'})){
    report[zone]=await require('./'+file+'-density-check.cjs')({...ctx,pose,shot,waitFor});
  }
  await run('phase11.app.panels.reset(true).then(()=>true)');
  report.clickableDoors=await run(`(()=>{
    const {app,T}=phase11;
    const scope=document.querySelector('#panel-scope');scope.value='engine';scope.dispatchEvent(new Event('change'));
    const entries=app.panels.entries.filter(e=>/^(oil-access|tr-lockout)-/.test(e.id));
    if(entries.length!==6)throw Error('Incorrect number of engine access doors');
    app.root.updateMatrixWorld(true);app.picker.boundsChanged();
    return entries.map(e=>{
      if(!document.querySelector('[data-panel-toggle="'+e.id+'"]'))throw Error('No workshop control for '+e.id);
      const panel=e.skin,g=panel.geometry,ix=g.index,n=new T.Vector3(),p=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
      const ray=new T.Raycaster();ray.layers.enableAll();
      for(let i=0;i<ix.count;i+=3){
        for(const [j,v] of [a,b,c].entries())panel.localToWorld(v.fromBufferAttribute(g.attributes.position,ix.getX(i+j)));
        p.copy(a).add(b).add(c).divideScalar(3);n.subVectors(b,a).cross(c.sub(a)).normalize();
        ray.set(p.addScaledVector(n,.12),n.negate());
        let hit=app.picker.pick(ray);
        while(hit){if(hit.userData.inspectId===e.id)return e.id;hit=hit.parent;}
      }
      throw Error('No pickable exterior face '+e.id);
    });
  })()`);
  for(const id of report.clickableDoors){
    for(const value of [1,0]){
      await run('document.querySelector('+JSON.stringify('[data-panel-toggle="'+id+'"]')+').click()');
      await waitFor('phase11.app.panels.get('+JSON.stringify(id)+').value==='+value);
    }
  }
  const allocations=[];
  for(let cycle=0;cycle<3;cycle++){
    for(const env of ['apron','studio']){
      await run("document.querySelector('[data-environment="+env+"]').click()");
      await waitFor('phase11.app.environment==="'+env+'" && '+(env==='apron'?'phase11.app.apron?.active':'!phase11.app.apron?.active'));
      await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    }
    allocations.push(await run('({...phase11.app.renderer.info.memory})'));
  }
  if(allocations[2].geometries>allocations[1].geometries||allocations[2].textures>allocations[1].textures)
    throw Error('Repeated studio/apron switches allocate more resources '+JSON.stringify(allocations));
  if(ctx.errors.length||ctx.remoteRequests.length)throw Error('Offline exterior errors '+JSON.stringify([ctx.errors,ctx.remoteRequests]));
  return {...report,allocations,screens,consoleErrors:0,httpRequests:0};
};
