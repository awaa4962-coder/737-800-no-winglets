const path = require('node:path');
const fs = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const {installCameraProbe} = require('./inspection-views.cjs');
const meshClearance = require('./mesh-clearance.cjs');

const expected = [
  'radome', 'external-power', 'pressure-refuel', 'pack-left', 'pack-right',
  'conditioned-air', 'pneumatic', 'potable-water', 'lavatory-service',
  'apu-inlet', 'outflow-valve', 'ram-air-left', 'ram-air-right',
  'door-l1', 'door-r1', 'door-l2', 'door-r2', 'cargo-forward', 'cargo-aft',
  'exit-lf', 'exit-la', 'exit-rf', 'exit-ra'
];

// Runs inside the offline document, against the same mounted scene the learner
// sees. Points are in world metres; the shared collision routine uses CAD inches.
async function survey(ids, makeClearance) {
  const T = await import('three'), {paintBounds} = await import('liveries');
  const {scene} = inspection, app = scene.userData.lessonApp, api = app.panels;
  const vector = () => new T.Vector3(), rows = [];
  const {triangles, tree, clearance} = makeClearance(T, app.root);
  const meshes = obj => (Array.isArray(obj) ? obj : [obj]).filter(Boolean);
  const mean = points => points.reduce((v,p) => v.add(p), vector()).divideScalar(points.length);
  const ring = e => e.outline.map(p => e.leaf.localToWorld(p.clone()));
  const unique = points => points.filter((p,i) => !i || p.distanceToSquared(points[0]) > 1e-14);
  const check = (ok, detail) => { if (!ok) throw Error(detail); };
  const materialList = objects => new Set(objects.flatMap(m => meshes(m.material)));
  let barrel;
  app.root.traverse(n => {if (n.userData.paintedBarrel) barrel=n;});
  check(barrel,'No reference fuselage skin');
  const bodyPaint = materialList([barrel]);
  const shellOnly = m => ({name:m.name,traverse(fn) { fn(m); }});
  const sample = (p,n,objects) => {
    const ray = new T.Raycaster(p.clone().addScaledVector(n,.25),n.clone().negate(),0,.6);
    return ray.intersectObjects(objects,false);
  };
  await api.reset(true);
  for (const id of ids) {
    const e = api.get(id);
    check(e && e.leaf && e.outline?.length >= 3,'Missing curved boundary '+id);
    const skin = meshes(e.skin), surrounding = meshes(e.surrounding);
    check(skin.length && surrounding.length && skin.every(m=>m.isMesh && m.geometry) &&
      surrounding.every(m=>m.isMesh && m.geometry), 'Missing physical shell or aperture '+id);
    app.root.updateMatrixWorld(true);
    const before = unique(ring(e)), center = mean(before);
    const localCenter = app.root.worldToLocal(center.clone());
    const outside = id==='radome' ? new T.Vector3(-1,0,0) :
      id==='pressure-refuel' ? new T.Vector3(0,-1,0) :
      Math.abs(localCenter.z)>44 ? new T.Vector3(0,0,Math.sign(localCenter.z)) :
      new T.Vector3(0,-1,Math.sign(localCenter.z)*.23).normalize();
    let maxUVError = 0;
    const seamMaterials=materialList(surrounding);
    for (const m of skin) {
      for (const mat of meshes(m.material)) {
        check(id==='pressure-refuel' ? seamMaterials.has(mat) : bodyPaint.has(mat), 'Foreign outer paint '+id+' '+mat.name);
      }
      if (id==='pressure-refuel') continue;
      const {position,uv} = m.geometry.attributes;
      check(uv?.count===position.count,'Missing skin UV '+id);
      for (let i=0;i<position.count;i+=Math.max(1,Math.floor(position.count/130))) {
        const p = app.root.worldToLocal(m.localToWorld(vector().fromBufferAttribute(position,i)));
        const u=(p.x-paintBounds.left)/(paintBounds.right-paintBounds.left);
        const v=(p.y-paintBounds.bottom)/(paintBounds.top-paintBounds.bottom);
        maxUVError=Math.max(maxUVError,Math.abs(u-uv.getX(i)),Math.abs(v-uv.getY(i)));
      }
      check(maxUVError<.00008,'Discontinuous livery UV '+id+' '+maxUVError);
    }
    // Ray through an actual face well inside the rim. Test at the closed
    // leaf's depth, so equipment legitimately located inside the bay is allowed.
    let probes=0, blocked=0;
    for (const m of skin) {
      const g=m.geometry, pos=g.attributes.position, ix=g.index, count=(ix?.count??pos.count)/3;
      for (let i=0;i<count;i+=Math.max(1,Math.floor(count/23))) {
        const face=[0,1,2].map(j=>m.localToWorld(vector().fromBufferAttribute(pos,ix?ix.getX(i*3+j):i*3+j)));
        const p=mean(face), n=vector().subVectors(face[1],face[0]).cross(vector().subVectors(face[2],face[0]));
        if(n.lengthSq()<1e-17)continue;
        n.normalize();
        if(n.dot(outside)<0)n.negate();
        probes++;if(sample(p,n,surrounding).some(h=>h.point.distanceTo(p)<.0012))blocked++;
      }
    }
    check(probes>0 && !blocked,'Fixed skin seals opening '+id+': '+blocked+'/'+probes);
    const initial=skin.map(m=>m.matrixWorld.clone());
    const cadBox=new T.Box3().setFromPoints(before.map(p=>app.root.worldToLocal(p.clone())));
    const pad=Math.max(5,cadBox.getSize(vector()).length());
    const clip=cadBox.expandByScalar(pad);
    await api.set(id,true,false);
    app.root.updateMatrixWorld(true);
    const obstacles=e.fixedInterferenceMeshes?.()||[];
    const fixed=tree([...surrounding.flatMap(m=>triangles(shellOnly(m),clip)),
      ...obstacles.flatMap(m=>triangles(m,clip))]);
    const poses=[];let last=-1, tested=-1, maxOut=-Infinity;
    for(let tick=0;tick<250;tick++){
      api.advance(1/60,false);
      if(e.command)app.maintenance.advance(1/60,false,true);
      const u=e.value;
      check(Number.isFinite(u)&&u>=last-1e-7&&u<=1,'Non-monotonic motion '+id);
      last=u;
      if(u-tested>=.055||u===1){
        app.root.updateMatrixWorld(true);
        const now=unique(ring(e)),c=mean(now),delta=c.clone().sub(center);
        const radius=Math.max(...before.map(p=>p.distanceTo(center)));
        const rigidError=Math.max(...now.map((p,i)=>Math.abs(p.distanceTo(c)-before[i].distanceTo(center))));
        check(rigidError<.0003+radius*1e-5,'Stretching door leaf '+id);
        const moving=[];
        if (id==='radome'||/^(cargo-|door-|exit-)/.test(id))e.leaf.traverseVisible(m=>{if(m.isMesh)moving.push(shellOnly(m));});
        else moving.push(...skin.map(shellOnly));
        clearance(moving,fixed,id+' at '+u.toFixed(3));
        if(id==='outflow-valve')clearance([shellOnly(skin[0])],tree(triangles(shellOnly(skin[1]))),'Outflow jaw pair at '+u.toFixed(3));
        maxOut=Math.max(maxOut,delta.dot(outside));
        poses.push({u,center:c.toArray(),outward:delta.dot(outside),up:delta.y});
        tested=u;
      }
      if(u===1)break;
    }
    check(last===1&&poses.length>4,'No intermediate poses or no end stop '+id);
    const end=poses.at(-1);
    if(id.startsWith('cargo-'))check(end.up>.10 && end.outward<-.10 && maxOut<.035,'Cargo plug left its inward track '+id);
    if(id.startsWith('exit-'))check(end.up>.10 && end.outward>.10,'Overwing hatch did not rise outward '+id);
    if(id.startsWith('door-'))check(end.center[0]<center.x-.30 && end.outward>0,'Passenger door did not park forward outside '+id);
    check(Math.max(...skin.map((m,i)=>Math.max(...m.matrixWorld.elements.map((v,j)=>Math.abs(v-initial[i].elements[j])))))>.00001,
      'Geometry stationary during stroke '+id);
    await api.set(id,false,true);
    app.root.updateMatrixWorld(true);
    const restored=unique(ring(e));
    check(restored.every((p,i)=>p.distanceTo(before[i])<.0001),'Panel did not reseat '+id);
    rows.push({id,probes,maxUVError,poses,interiorObstacles:obstacles.map(m=>m.name),fullySeated:true});
  }
  // Intersect neighbouring moving skins as well as the structure surrounding
  // each opening. This catches a pair which passes alone but collides when
  // the learner uses the region or whole-aircraft button.
  await Promise.all(ids.map(id=>api.set(id,true,false)));
  let pairBoundsTests=0,overlappingPairsTested=0;
  for(let i=0;i<130;i++){
    app.maintenance.advance(1/60,false,true);api.advance(1/60,false);
    if(i%5 && i<129)continue;
    app.root.updateMatrixWorld(true);
    const leaves=ids.map(id=>{
      const parts=meshes(api.get(id).skin);
      const bounds=new T.Box3();
      for(const part of parts){
        part.geometry.computeBoundingBox();
        bounds.union(part.geometry.boundingBox.clone().applyMatrix4(part.matrixWorld));
      }
      return {id,parts,bounds};
    });
    for(let a=0;a<leaves.length;a++)for(let b=a+1;b<leaves.length;b++){
      const one=leaves[a],two=leaves[b];
      pairBoundsTests++;
      if(!one.bounds.intersectsBox(two.bounds))continue;
      const second=tree(two.parts.flatMap(p=>triangles(shellOnly(p))));
      for(const m of one.parts)clearance([shellOnly(m)],second,one.id+'/'+two.id+' simultaneous opening');
      overlappingPairsTested++;
    }
  }
  await api.reset(true);
  return {rows,pairBoundsTests,overlappingPairsTested};
}

module.exports=async function panelCheck({call,run,ready,capture,folder,offlineViewer}) {
  const click = selector => run('document.querySelector('+JSON.stringify(selector)+').click()');
  async function waitFor(expression) {
    for(let i=0;i<170;i++){if(await run('Boolean('+expression+')'))return;await delay(120);}
    throw Error('Panel control timeout: '+expression);
  }
  const settle=()=>run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  await call('Page.navigate',{url:offlineViewer+'?environment=studio'});await ready();
  await run('('+installCameraProbe.toString()+')()');await click('[data-photo=quarter]');
  await waitFor('window.inspection?.scene && inspection.orbit');
  const q='inspection.scene.userData.lessonApp';
  const windowsAndRooms=await run('('+require('./door-interior-check.cjs').toString()+')('+q+')');
  const serviceInteriors=await run('('+require('./service-interior-check.cjs').toString()+')('+q+')');
  const radarInterior=await run(`(async()=>{
    const T=await import('three'),app=${q},panel=app.panels.get('radome'),name='weather-radar-and-pressure-bulkhead';
    if(app.root.getObjectByName(name))throw Error('Radar geometry allocated with radome closed');
    const staged=await panel.intent();await staged.complete;
    if(app.root.getObjectByName(name))throw Error('Pointer intent mounted the radar inside a closed aircraft');
    await app.panels.set('radome',1,true);
    const hardware=app.root.getObjectByName(name),drive=hardware?.getObjectByName('weather-radar-antenna-and-two-axis-drive');
    const box=new T.Box3();
    for(const mesh of drive?.children||[]){mesh.geometry.computeBoundingBox();box.union(mesh.geometry.boundingBox);}
    if(box.isEmpty()||box.max.x-box.min.x<14||box.max.z-box.min.z<24)throw Error('Radar is a flat plate without projecting drive');
    const materials=new Set(drive.children.map(m=>m.material));
    if(materials.size<5||!drive.children.every(m=>m.geometry.attributes.position?.count>0))throw Error('Missing radar drive finishes');
    await app.panels.set('radome',0,true);
    let shown=true;for(let n=drive;n;n=n.parent)shown=shown&&n.visible;
    if(shown)throw Error('Hidden radar keeps rendering');
    await app.panels.set('radome',1,true);
    if(hardware!==app.root.getObjectByName(name))throw Error('Radar rebuilt during reopening');
    await app.panels.set('radome',0,true);return {driveSpanInches:box.getSize(new T.Vector3()).toArray(),finishes:materials.size,cached:true};
  })()`);
  const mechanics=await run('('+survey.toString()+')('+JSON.stringify(expected)+','+meshClearance.toString()+')');
  const screenshots=[];
  async function snap(name) {
    await settle();await capture(path.join(folder,name+'.png'));screenshots.push(name+'.png');
  }
  const testParts=expected;
  let valveAtForty;
  await click('[data-bench=training]');
  await run("document.querySelector('#panel-workshop').open=true");
  await run("document.querySelector('[data-panel-id=radome]').dispatchEvent(new PointerEvent('pointerenter'))");
  await waitFor(q+".root.getObjectByName('panel-perimeter-highlight')?.userData.panelId==='radome'");
  await run("document.querySelector('[data-panel-id=radome]').dispatchEvent(new PointerEvent('pointerleave'))");
  for(const id of testParts){
    await click('[data-panel-id="'+id+'"]');
    await waitFor('document.querySelector("#viewport").dataset.inspected==='+JSON.stringify(id));
    const outline=await run(`(()=>{
      const app=${q},entry=app.panels.get(${JSON.stringify(id)}),line=app.scene.getObjectByName('panel-perimeter-highlight');
      const twin=app.scene.getObjectByName('panel-companion-perimeter');
      const both=!entry.companionLeaf||(twin?.isLineLoop&&twin.parent===entry.companionLeaf&&twin.material.depthTest);
      return both && !!line?.isLineLoop && line.parent===entry.leaf && line.userData.panelId===entry.id && line.material.depthTest;
    })()`);
    if(!outline)throw Error('Selection did not use moving boundary '+id);
    if(id==='outflow-valve'){
      await run("(()=>{const s=document.querySelector('#outflow-opening');s.value=40;s.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor(q+".panels.get('outflow-valve').value===.4&&document.querySelector('#outflow-percent').value==='40%'");
      valveAtForty=await run(`(()=>{const p=${q}.panels.get('outflow-valve');return p.skin.map(m=>m.parent.quaternion.angleTo(new m.parent.quaternion.constructor())*180/Math.PI);})()`);
      if(valveAtForty.some(a=>a<10||a>40))throw Error('40% command did not move both valve plates '+valveAtForty);
      await snap('outflow-valve-40-percent');
      await click('#outflow-fully-open');await waitFor(q+".panels.get('outflow-valve').value===1");
      await click('#inspect-toggle');await waitFor(q+".panels.get('outflow-valve').value===0");
    }
    if(['radome','door-l1','cargo-forward','exit-rf','pack-right','outflow-valve'].includes(id)){
      await run(`(async()=>{const app=${q};await app.panels.set(${JSON.stringify(id)},.5,true);app.invalidate();})()`);
      await snap(id+'-half');
      await run(`(async()=>{const app=${q};await app.panels.set(${JSON.stringify(id)},false,true);app.invalidate();})()`);
    }
    await click('#inspect-toggle');await waitFor(q+'.panels.get('+JSON.stringify(id)+').value===1');
    await snap(id+'-open');
    await click('#inspect-toggle');await waitFor(q+'.panels.get('+JSON.stringify(id)+').value===0');
  }
  const paintSamples={};
  for(const livery of ['jinbei','peacock','plain']){
    await click('[data-livery="'+livery+'"]');await waitFor(q+'.livery==='+JSON.stringify(livery));
    await click('[data-panel-id="door-r1"]');await snap('closed-'+livery);
    paintSamples[livery]=await run(`(()=>{
      const s=${q}.panels.get('door-r1').skin,m=Array.isArray(s)?s[0]:s;
      const mat=Array.isArray(m.material)?m.material[0]:m.material,c=mat.map.image;
      const canvas=document.createElement('canvas');canvas.width=64;canvas.height=32;
      const ctx=canvas.getContext('2d');ctx.drawImage(c,0,0,64,32);
      return ctx.getImageData(0,0,64,32).data.reduce((h,v)=>Math.imul(h^v,16777619)>>>0,2166136261);
    })()`);
  }
  if(new Set(Object.values(paintSamples)).size!==3)throw Error('Closed door retained old livery texture');
  await run("document.querySelector('#panel-scope').value='cargo';document.querySelector('#panel-scope').dispatchEvent(new Event('change',{bubbles:true}))");
  await run("(()=>{const d=document.querySelector('#panel-workshop'); d.open=true;d.scrollIntoView({block:'center'});})()");
  await click('#panels-open');await waitFor(q+".panels.get('cargo-forward').value===1&&"+q+".panels.get('cargo-aft').value===1");
  if(await run(q+".panels.get('door-r1').value!==0"))throw Error('Cargo regional button opened passenger door');
  await click('[data-panel-id="cargo-forward"]');
  await run("document.querySelector('#panel-workshop').scrollIntoView({block:'center'})");
  await snap('workshop-cargo');
  await click('#panels-close');await waitFor(q+".panels.get('cargo-forward').value===0&&"+q+".panels.get('cargo-aft').value===0");
  const labelSamples=await run(`(async()=>{
    const T=await import('three'),app=${q},r=inspection.renderer;
    await app.loadMaintenance();app.overlays.set('service',true);
    let tag,leader;
    app.overlays.root.traverse(o=>{
      if(o.userData.serviceId==='external-power')tag=o;
      if(o.userData.serviceLeader==='external-power')leader=o;
    });
    if(!tag||!leader)throw Error('Missing service label and line');
    const anchor=leader.localToWorld(new T.Vector3().fromBufferAttribute(leader.geometry.attributes.position,0));
    // Look along the callout direction so the far/mid caption stays inside
    // the viewport. This isolates distance fading from off-screen culling.
    const sight=tag.getWorldPosition(new T.Vector3()).sub(anchor).normalize();
    const cam=new T.PerspectiveCamera(55,inspection.cam.aspect,.01,100),samples=[];
    for(const distance of [5,3.9,3.0]){
      cam.position.copy(anchor).addScaledVector(sight,distance);
      cam.lookAt(anchor);cam.updateMatrixWorld(true);r.render(app.scene,cam);
      samples.push({distance,text:tag.material.opacity,line:leader.material.opacity});
    }
    app.overlays.set('service',false);app.invalidate();
    if(!(samples[0].text>samples[1].text&&samples[1].text>0&&samples[2].text===0&&
         samples[0].line>samples[1].line&&samples[1].line>0&&samples[2].line===0))throw Error('Close service overlay still visible '+JSON.stringify(samples));
    return samples;
  })()`);
  const pointerHit=await run(`(async()=>{
    const T=await import('three'),app=${q},e=app.panels.get('door-r1');
    const panel=Array.isArray(e.skin)?e.skin[0]:e.skin;
    const pts=panel.geometry.attributes.position,v=new T.Vector3(),caster=new T.Raycaster();
    app.root.updateMatrixWorld(true);app.picker.boundsChanged();
    for(let i=0;i<pts.count;i+=Math.max(1,Math.floor(pts.count/60))){
      v.fromBufferAttribute(pts,i);panel.localToWorld(v);
      caster.set(v.clone().add(new T.Vector3(0,0,-.24)),new T.Vector3(0,0,1));
      let hit=app.picker.pick(caster);
      while(hit){
        if(hit===e.leaf||hit.userData.inspectId===e.id)return e.id;
        hit=hit.parent;
      }
    }
    throw Error('3D picking missed actual painted service door');
  })()`);
  const oldProxy=await run(`(()=>{
    const hits=[];${q}.root.traverse(o=>{if(o.isMesh&&o.userData.inspectId&&o.material?.transparent&&o.material.opacity===0)hits.push(o.name);});
    ${q}.overlays.root?.traverse(o=>{if(o.geometry?.type==='OctahedronGeometry')hits.push(o.name);});return hits;
  })()`);
  if(oldProxy.length)throw Error('Occluding service proxies remain: '+oldProxy);
  if(await run("!!document.querySelector('#sources,#reference,#offline-review')"))throw Error('Archived photos in lesson');
  await run("document.querySelector('#panel-scope').value='engine';document.querySelector('#panel-scope').dispatchEvent(new Event('change',{bubbles:true}))");
  const cowls=await require('./cowl-maint-check.cjs')({run,click,waitFor,snap,app:q});
  await run(`(async()=>{
    const app=${q};
    await app.panels.reset(true);
    const style=document.createElement('style');
    style.textContent='.viewer>:not(#viewport), #viewport>:not(canvas){visibility:hidden!important}';
    document.head.append(style);
  })()`);
  async function reverseView(name){
    await settle();
    const clip=await run(`(()=>{
      const r=document.querySelector('#viewport canvas').getBoundingClientRect();
      return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1};
    })()`);
    const {data}=await call('Page.captureScreenshot',{format:'png',clip});
    const file=name+'.png';
    fs.writeFileSync(path.join(folder,file),Buffer.from(data,'base64'));
    screenshots.push(file);
  }
  const reverseContext={run,snap:reverseView,app:q};
  const inletBackfaces=await require('./inlet-backfaces.cjs')(reverseContext);
  const hatchBackfaces=await require('./hatch-backfaces.cjs')(reverseContext);
  return {...mechanics,cowls,inletBackfaces,hatchBackfaces,windowsAndRooms,serviceInteriors,radarInterior,expected,screenshots,paintSamples,labelSamples,valveAtForty,pointerHit,occludingProxies:oldProxy};
};
