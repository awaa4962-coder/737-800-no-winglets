const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');

// This hook lives in the test page only. It captures the actual viewer camera
// and orbit target so the same physical viewpoints can be revisited after edits.
async function installCameraProbe(){
  const T=await import('three'),{OrbitControls}=await import('orbit');
  const qa=window.inspection={},update=OrbitControls.prototype.update;
  OrbitControls.prototype.update=function(...args){qa.orbit=this;return update.apply(this,args)};
  T.Scene.prototype.onBeforeRender=function(renderer,scene,camera){
    if(!this.getObjectByName('installed-fan'))return;
    qa.scene=this;qa.cam=camera;qa.renderer=renderer;
  };
  qa.pose=(target,direction,distance)=>{
    const center=new T.Vector3(...target),root=qa.scene.children.find(o=>o.children.some(c=>c.userData.part));
    if(root)root.localToWorld(center);
    const cam=qa.cam;
    cam.clearViewOffset();cam.fov=32;cam.zoom=1;cam.up.set(0,1,0);
    cam.position.copy(center).addScaledVector(new T.Vector3(...direction).normalize(),distance);
    cam.updateProjectionMatrix();qa.orbit.target.copy(center);qa.orbit.update();cam.updateMatrixWorld(true);
    qa.orbit.dispatchEvent({type:'change'});
  };
  qa.core=()=>qa.scene.getObjectByName('engine-study-core');
  qa.tags=()=>Array.from(document.querySelectorAll('.flow-tag')).filter(el=>el.getClientRects().length>0).map(el=>el.dataset.stationId);
  qa.rotation=()=>{
    const core=qa.core(),host=core.parent;
    return [core.getObjectByName('low-pressure-spool'),core.getObjectByName('high-pressure-spool'),
      host.getObjectByName('installed-fan'),host.getObjectByName('last-turbine-rotor')].map(o=>o.rotation.x);
  };
}
module.exports=async function checkViews({call,run,capture,folder,offlineViewer}){
  const press=s=>run('document.querySelector('+JSON.stringify(s)+').click()');
  async function until(expr){
    const end=Date.now()+32000;
    while(Date.now()<end){
      if(await run(expr))return;
      await delay(120);
    }
    const context=await run("({probe:Object.keys(window.inspection||{}),quadrant:window.inspection?.core?.()?.userData.cutQuadrant,tags:window.inspection?.tags?.()})").catch(()=>null);
    throw Error('Timed out waiting for '+expr+' '+JSON.stringify(context));
  }
  const settle=()=>run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))).then(()=>true)');
  const snap=async name=>{await settle();await capture(path.join(folder,name+'.png'))};
  const pose=(target,direction,distance)=>run('inspection.pose('+[target,direction,distance].map(v=>JSON.stringify(v)).join(',')+')');
  const assert=(ok,message)=>{if(!ok)throw Error(message)};
  const cutData=[],aftTags={};
  await run('('+installCameraProbe.toString()+')()');
  await press('[data-photo=wingLower]');
  await press('[data-photo=reverser]');
  await until('inspection.cam && !!inspection.orbit');
  for(const side of [1,-1]){
    const center=[558,758.5,side*191.5];
    for(const q of [0,1,2,3]){
      const up=q<2?1:-1,out=q===0||q===3?1:-1;
      await pose(center,[-.26,up*.55,out],7.3);
      await press('[data-engine-side="'+side+'"]');
      await until('inspection.core()?.userData.cutQuadrant==='+q);
      await settle();
      const core=await run(`(()=>{
        const o=inspection.core();o.updateMatrix();
        return {scale:o.scale.toArray(),det:o.matrix.determinant(),
          physicalSectors:o.children.filter(n=>n.name.startsWith('case-sector')).map(s=>s.visible),
          side:o.parent.userData.engineSide};
      })()`);
      assert(core.side===side&&core.det>0&&core.scale.every(v=>v>0&&Math.abs(v*.0254-1)<1e-7),'Engine scale/handedness '+JSON.stringify(core));
      assert(core.physicalSectors.length===4&&core.physicalSectors.every((v,i)=>v===(i!==q)),'Incorrect physical casing quadrant');
      const before=await run('inspection.rotation()');
      // Capture freezes autonomous clocks. Advance the same production drive
      // that responds to play in the lesson and inspect the actual four rotors.
      await run(`(()=>{const app=inspection.scene.userData.lessonApp;
        if(app?.instantMotion())app.engineSection.update(1/30,1/30,app.nav.camera);
      })()`);
      await until('inspection.rotation()[0]<'+before[0]);
      const after=await run('inspection.rotation()');
      assert(after.every((v,i)=>v<before[i]),'Expected inlet-view CCW in every rotor');
      cutData.push({side,quadrant:q,scale:core.scale[0],determinant:core.det,frontView:'CCW'});
      if(out===side&&up>0){
        await until("inspection.tags().length>0");
        if(side===-1)await snap('01-right-cut');
        await pose(center,[1,0,0],7.8);
        await until("!inspection.tags().includes('fan')&&!inspection.tags().includes('free')&&inspection.tags().includes('hotJet')");
        aftTags[side]=await run('inspection.tags()');
        assert(aftTags[side].slice().sort().join(',')==='coldJet,hotJet','Unexpected rear station tags: '+aftTags[side]);
        if(side===-1)await snap('06-right-exhaust');
      }
      await press('#engine-close');
    }
  }
  await press('[data-photo=reverser]');
  await press('#reverse-toggle');await until("document.querySelector('#reverse-status').dataset.phase==='deployed'");
  await pose([565,777,198],[-.18,.24,1],7.6);await snap('02-reverse-side');
  // From forward of the leading edge the mounting island remains visible.
  await pose([553,778,198],[-.64,1,.45],7.7);await snap('03-reverse-top');
  await press('#reverse-toggle');await until("document.querySelector('#reverse-status').dataset.phase==='stowed'");
  await press('[data-photo=wingLower]');
  async function flap(index,name){
    await run(`(()=>{const f=document.querySelector('#surface-flap');f.value=${index};f.dispatchEvent(new Event('input'))})()`);
    const range=index===8?'angle<-.59':'angle<-.05 && angle>-.3';
    await until(`(()=>{const angle=inspection.scene.getObjectByName('track-fairing-aft').rotation.z;return ${range}})()`);
    // Wait for the settled physical aft-shell pose, even on a software GPU.
    let last;
    for(let i=0;i<90;i++){
      await settle();
      const angle=await run("inspection.scene.getObjectByName('track-fairing-aft').rotation.z");
      if(angle===last){await snap(name);return}last=angle;
    }
    throw Error('Flap failed to settle at '+index);
  }
  await flap(3,'04-flaps-5');await flap(8,'05-flaps-40');
  const lesson=new URL('CFM56-7B 发动机剖视.html',offlineViewer).href;
  await call('Page.navigate',{url:lesson});
  await until("document.querySelector('.webgl-unavailable')?.hidden===true && document.querySelector('#load')?.hidden===true && !!document.querySelector('#model')");
  await run('('+installCameraProbe.toString()+')()');await press('#reset');await until('inspection.cam && !!inspection.orbit');
  const lessonQuadrants=[];
  for(const q of [0,1,2,3]){
    await press('#cut'); // close, move around the intact casing, reopen here
    await pose([0,0,0],[-.28,q<2?.7:-.7,q===0||q===3?1:-1],6.8);
    await press('#cut');await until('inspection.core()?.userData.cutQuadrant==='+q);
    const scale=await run("inspection.scene.getObjectByName('installed-fan').parent.scale.toArray()");
    assert(scale.every(v=>Math.abs(v-.0254)<1e-9),'Standalone housing is not metric');
    lessonQuadrants.push(q);
  }
  await pose([0,0,0],[1,0,0],7.8);
  await until("!inspection.tags().includes('fan')&&!inspection.tags().includes('free')&&inspection.tags().includes('hotJet')");
  const lessonRearTags=await run('inspection.tags()');
  assert(lessonRearTags.slice().sort().join(',')==='coldJet,hotJet','Independent engine rear station tags: '+lessonRearTags);
  return {cutData,aftTags,lessonQuadrants,lessonRearTags};
};
module.exports.installCameraProbe=installCameraProbe;

