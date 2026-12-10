const meshClearance = require('./mesh-clearance.cjs');

// Runs in the mounted WebGL document. The probe follows a vertex at each
// lower latch edge, measuring both halves in metres throughout actual motion.
async function surveyCoreCowls(app, makeClearance) {
  const T = await import('three');
  const {root, assemblies, maintenance} = app;
  root.updateMatrixWorld(true);
  const {toCad, tree, triangles, clearance} = makeClearance(T, root);
  const requireThat = (ok, message) => { if (!ok) throw Error(message); };
  const results = [];
  const exteriorOnly = m => ({name:m.name, traverse:fn => fn(m)});
  function shellPoints(mesh) {
    const p = mesh.geometry.attributes.position;
    return Array.from({length:p.count}, (_,i) => new T.Vector3().fromBufferAttribute(p,i));
  }
  function mountMatrix(node) {
    return node.matrixWorld.elements.slice();
  }
  const matrixError = (node, original) => Math.max(...node.matrixWorld.elements.map((v,i) => Math.abs(original[i]-v)));
  // Read actual indexed vertices in named per-material draw ranges. A blank
  // component group, duplicate names or a metadata-only count cannot pass.
  function pieces(node,label){
    const parts=[];
    node.traverse(mesh=>{
      if(!mesh.isMesh)return;
      for(const [first,count] of mesh.userData.partRanges?.[label]||[]){
        const box=new T.Box3(),p=new T.Vector3(),g=mesh.geometry;
        for(let k=first;k<first+count;k++)box.expandByPoint(p.fromBufferAttribute(g.attributes.position,g.index.getX(k)));
        requireThat(!box.isEmpty()&&box.getSize(p).length()>.09,'Empty indexed component '+label);
        parts.push({mesh,box,center:box.getCenter(new T.Vector3())});
      }
    });
    return parts;
  }
  const cadBox=part=>part.box.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(toCad,part.mesh.matrixWorld));
  const cadPin=part=>part.mesh.localToWorld(part.center.clone()).applyMatrix4(toCad);
  function requireParts(node,label,count){
    const r=pieces(node,label);
    requireThat(r.length===count,label+' count '+r.length+'; expected '+count);
    return r;
  }
  for (const {group:engine} of assemblies.filter(a => a.id === 'engine')) {
    const side = engine.userData.engineSide, cowl = engine.userData.coreCowls;
    requireThat(cowl?.leaves?.length===2, 'Missing pair of hinged C-ducts on '+side);
    await cowl.ensure();
    maintenance.setCowlOpening('core-cowl',side,false,true);
    root.updateMatrixWorld(true);
    const wing = assemblies.find(a => a.id === 'wing' && Math.sign(a.offset.z) === side).group;
    const wingParts = ['fixed-wing-skin','slat','krueger'].flatMap(name=>wing.getObjectsByProperty('name',name));
    const clip = new T.Box3(new T.Vector3(510,695,Math.min(side*300,side*75)),
                            new T.Vector3(655,875,Math.max(side*300,side*75)));
    const pylon = engine.getObjectByName('pylon'), fan = engine.getObjectByName('installed-fan');
    const turbine = engine.getObjectByName('last-turbine-rotor');
    requireThat(pylon && fan && turbine && cowl.caseGroup,
      'Missing fixed pylon, installed engine or maintenance core on '+side);
    const wingTriangles = wingParts.flatMap(m=>triangles(m,clip)), pylonTriangles=triangles(pylon,clip);
    requireThat(wingTriangles.length>0 && pylonTriangles.length>0, 'Missing fixed collision geometry on '+side);
    const fixed = tree([...pylonTriangles,...wingTriangles]);
    const coreMeshes=[];
    cowl.caseGroup.traverse(o=>{
      // These telescopic rods bridge the fixed core and the opening lid.
      if(o.isMesh && o.name!=='core-cowl-hold-open-strut')coreMeshes.push(o);
    });
    requireThat(coreMeshes.length>0,'Exposed core has no visible geometry on '+side);
    const fixedParts=[pylon,fan,turbine,cowl.caseGroup,...coreMeshes];
    const originals=fixedParts.map(mountMatrix);
    const model=cowl.caseGroup.getObjectByName('installed-core-externals');
    requireThat(model,'Missing fixed core externals');
    const bareTriangles=triangles(model),bare=tree(bareTriangles);
    const feet=cowl.caseGroup.getObjectsByProperty('name','hold-open-core-foot');
    const casing=tree([...bareTriangles,...feet.flatMap(g=>triangles(g))]);
    const cz=side*191.5;
    const rings=requireParts(model,'lpt-acc-spray-ring',5).map(cadBox);
    const stations=rings.map(box=>box.getCenter(new T.Vector3()).x);
    for(const [j,box] of rings.entries()){
      const mid=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
      requireThat(Math.abs(mid.y-758.5)<.04&&Math.abs(mid.z-cz)<.04&&size.x<.9&&
        size.y>36&&Math.abs(size.y-size.z)<.04&&(!j||mid.x-stations[j-1]>1.0),
        'LPT spray rings must be five separate coaxial pipes');
    }
    const links=requireParts(model,'vane-crank',104),nozzles=requireParts(model,'injector-feed',20);
    const manifold=requireParts(model,'annular-fuel-main',1)[0];
    const bleed=requireParts(model,'stage-bleed-takeoff',2),block=requireParts(model,'port-accessory-cover',1)[0];
    requireThat(Math.max(...links.map(p=>cadBox(p).max.x))<cadBox(manifold).min.x&&
      nozzles.every(p=>cadBox(p).max.x>cadBox(manifold).max.x)&&
      bleed.every(p=>cadBox(p).max.z<cz)&&cadBox(block).min.z>cz,
      'Incorrect station order or mirrored port/starboard external equipment');
    for(const [label,count] of [['unison-ring',4],['acc-bridge-saddle',10],['shielded-ignition-lead',2],
      ['borescope-red-cap',7],['frame-strut',18],['split-flange',7]])requireParts(model,label,count);
    const supportBases=requireParts(cowl.caseGroup,'hold-open-base-pin',2);
    const struts=engine.getObjectsByProperty('name','core-cowl-hold-open-strut');
    requireThat(struts.length===4,'Both halves require a two-piece hold-open strut');
    const skinned=cowl.leaves.map(leaf=>{
      const lining=leaf.getObjectByName('maintenance-cduct-lining');
      requireThat(lining&&!lining.visible,'C-duct lining must be cached and hidden when closed');
      for(const [label,count] of [['inner-primer',1],['aft-duct-primer',1],['stitched-heat-blanket',5],
        ['honeycomb-facing',7],['actuator-cylinder',2],['actuator-piston',2],['hinge-pintle',3],
        ['keel-latch-base',4]])requireParts(lining,label,count);
      requireThat(leaf.getObjectByName('stowed-blocker-door')&&leaf.getObjectByName('stowed-blocker-pivot-pins'),
        'Missing stowed blocker assembly on a C-duct leaf');
      const tip=requireParts(lining,'hold-open-clevis-pin',1)[0];
      const skins=[];leaf.traverse(o=>{if(o.isMesh && o.userData.coreCowlSkin)skins.push(o);});
      requireThat(skins.length>0,'C-duct has no moving exterior on '+side);
      let pick, low=Infinity;
      for(const mesh of skins)for(const local of shellPoints(mesh)){
        const y=mesh.localToWorld(local.clone()).y;
        if(y<low){low=y;pick={mesh,local};}
      }
      return {leaf,skins,lining,tip,position:()=>pick.mesh.localToWorld(pick.local.clone())};
    });
    const sleeve=engine.getObjectsByProperty('name','translating-sleeve');
    requireThat(sleeve.length===2,'Missing physical translating sleeves on '+side);
    const neutral=skinned.map(s=>s.position()), poses=[];
    function measure(checkCollisions=false) {
      root.updateMatrixWorld(true);
      requireThat(fixedParts.every((node,i)=>matrixError(node,originals[i])<1e-8),
        'Maintenance opening displaced fixed pylon or installed engine on '+side);
      requireThat(sleeve.every(m=>Math.abs(m.position.x)<.001),
        'Reverser translating sleeve under power during maintenance opening on '+side);
      const progress=cowl.lift.value,label='C-duct sweep '+side+' at '+progress.toFixed(3);
      if(checkCollisions){
        const surfaces=skinned.map(s=>s.skins.map(exteriorOnly));
        clearance(surfaces[0],tree(surfaces[1].flatMap(m=>triangles(m))),label+' / opposing leaf');
        for(const [i,{leaf,lining,tip}] of skinned.entries()){
          requireThat(lining.visible===(progress>0),'Cached liner visibility failed');
          const moving=[];
          leaf.traverseVisible(m=>{if(m.isMesh)moving.push(exteriorOnly(m));});
          requireThat(moving.length>0,'Missing installed C-duct structure in sweep');
          clearance(moving,fixed,label+' / wing and pylon');
          clearance(moving,casing,label+' / core, feet and external hardware');
          if(progress===0)continue;
          const pair=struts.slice(i*2,i*2+2),[barrel,rod]=pair;
          const end=(node,y)=>node.localToWorld(new T.Vector3(0,y,0)).applyMatrix4(toCad);
          const foot=end(barrel,-.5),upper=end(rod,.5),insert=barrel.scale.y-rod.scale.y;
          requireThat(supportBases.some(p=>cadPin(p).distanceTo(foot)<.03)&&
            cadPin(tip).distanceTo(upper)<.03&&end(barrel,.5).distanceTo(end(rod,-.5))<.03&&insert>.30,
            label+' / strut pins detached or telescopic rod pulled clear of barrel');
          clearance(pair.map(exteriorOnly),bare,label+' / support and core pipework');
          clearance(pair.map(exteriorOnly),fixed,label+' / support and wing');
          const strutBox=new T.Box3();
          for(const part of pair){
            if(!part.geometry.boundingBox)part.geometry.computeBoundingBox();
            strutBox.union(part.geometry.boundingBox.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(toCad,part.matrixWorld)));
          }
          const skinTris=moving.filter(m=>m.name==='reverser-inner-fixed-structure'||m.name.startsWith('cduct-inner-wall-'))
            .flatMap(m=>triangles(m,strutBox));
          clearance(pair.map(exteriorOnly),tree(skinTris),label+' / support and inner acoustic liner');
        }
      }
      const delta=skinned.map((s,i)=>s.position().sub(neutral[i]));
      return {progress,latchTravelM:delta.map(v=>v.toArray())};
    }
    for(const open of [true,false]){
      maintenance.setCowlOpening('core-cowl',side,open,false);
      let last=cowl.lift.value, lastSample=last, samples=0;
      poses.push(measure());
      for(let i=0;i<360;i++){
        maintenance.advance(1/60,false,true);
        const p=cowl.lift.value;
        requireThat(open?p>=last:p<=last,'C-duct reversed during uninterrupted motion');
        last=p;
        if(Math.abs(p-lastSample)>=.05 || p===Number(open)){
          poses.push(measure());samples++;lastSample=p;
        }
        if(p===Number(open))break;
      }
      requireThat(last===Number(open) && samples>5,'Incomplete C-duct stroke on '+side);
      const delta=poses.at(-1).latchTravelM;
      if(open){
        requireThat(delta.every(d=>d[1]>.12 && Math.abs(d[2])>.20) && delta[0][2]*delta[1][2]<0,
          'C-duct lower edges did not rise and separate on '+side+' '+JSON.stringify(delta));
        requireThat(cowl.caseGroup.visible,'Core engine not revealed on '+side);
      }else requireThat(delta.every(d=>Math.hypot(...d)<1e-5),'C-duct failed to reseat on '+side);
    }
    // Both animated directions above use the same rigid transforms. Sample
    // their physical range once on an evenly spaced grid, including both stops.
    const sweep=[];
    for(let i=0;i<=40;i++){
      cowl.set(i/40,true);sweep.push(measure(true).progress);
    }
    cowl.set(0,true);
    requireThat(!cowl.caseGroup.visible&&cowl.caseGroup.getObjectByName('installed-core-externals')===model,
      'Closing must hide and retain the original core assembly');
    const other=assemblies.find(a=>a.id==='engine' && a.group!==engine).group.userData.coreCowls;
    requireThat(other.lift.value===0,'Single-engine command moved the opposite engine');
    results.push({side,poses,wingTriangles:wingTriangles.length,pylonTriangles:pylonTriangles.length,
      fixedCoreMeshes:coreMeshes.length,geometrySweep:sweep,accStationsInches:stations,
      fuelBranches:nozzles.length,vsvCranks:links.length,strutPinsAndEngagement:true,intersections:0});
  }
  return results;
}

// The forward fan doors and aft reverser halves meet at the same nacelle
// station. Individual sweeps against the wing do not verify this seam.
async function surveyAdjacentCowls(app, makeClearance) {
  const T=await import('three');
  const {root,assemblies,maintenance,panels}=app;
  const engines=assemblies.filter(a=>a.id==='engine').map(a=>a.group);
  const all=panels.entries.filter(e=>e.cowlKind);
  if(all.length!==4)throw Error('Missing half pairs in maintenance preset');
  await Promise.all(all.map(e=>e.ensure()));
  const {toCad,triangles,tree,clearance}=makeClearance(T,root);
  function visibleMeshes(leaves){
    const meshes=[];
    for(const leaf of leaves)leaf.traverseVisible(m=>{if(m.isMesh)meshes.push(m);});
    if(!meshes.length)throw Error('No visible cowl structure in simultaneous sweep');
    return meshes;
  }
  const single=m=>({name:m.name || m.parent.name,traverse:fn=>fn(m)});
  function boundsOf(meshes){
    const box=new T.Box3(),matrix=new T.Matrix4();
    for(const m of meshes){
      if(!m.geometry.boundingBox)m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox.clone().applyMatrix4(matrix.multiplyMatrices(toCad,m.matrixWorld)));
    }
    return box;
  }
  function survey(engine){
    const {coreCowls:core,fanCowls:fan,engineSide:side}=engine.userData;
    const forward=visibleMeshes(fan.leaves),aft=visibleMeshes(core.leaves);
    const overlap=boundsOf(forward).intersect(boundsOf(aft));
    if(overlap.isEmpty())return;
    const fixed=tree(aft.flatMap(m=>triangles(single(m),overlap)));
    const pair='Fan/C-duct seam '+side+' ('+fan.lift.value.toFixed(4)+', '+core.lift.value.toFixed(4)+')';
    clearance(forward.map(single),fixed,pair);
  }
  for(const e of all)await panels.set(e.id,false,true);
  const frames=[];
  for(const open of [true,false]){
    await Promise.all(all.map(e=>panels.set(e.id,open,false)));
    let steps=0,arrived=false;
    for(let frame=0;frame<180;frame++){
      if(frame){maintenance.advance(1/60,false,true);panels.advance(1/60,false);}
      root.updateMatrixWorld(true);
      engines.forEach(survey);steps++;
      arrived=all.every(e=>e.value===Number(open));
      if(arrived)break;
    }
    if(!arrived || steps<40)throw Error('Regional cowl motion incomplete');
    frames.push(steps);
  }
  // Independent commands can be issued at different times or reversed. Test
  // the full product of independent poses, including one lid at either stop.
  let independentPoses=0,fanAuxiliaryPoses=0;
  for(const engine of engines){
    const {coreCowls:core,fanCowls:fan}=engine.userData;
    const auxiliary=fan.accessories.getObjectByName('fan-start-air-and-electronics');
    if(!auxiliary)throw Error('Missing starter/SAV or EEC hardware');
    const eec=auxiliary.getObjectByName('eec-harness-and-case'),starter=auxiliary.getObjectByName('starter-and-sav');
    if(!eec||!starter)throw Error('Missing fan accessory geometry');
    const generator=engine.getObjectByName('idg'),agb=engine.getObjectByName('agb');
    const oil=engine.getObjectByName('oil-tank');
    if(!generator||!agb||!oil)throw Error('Previous fan accessories missing');
    const auxTriangles=triangles(auxiliary);
    if(!auxTriangles.length)throw Error('No physical fan auxiliary collision geometry');
    const aux=tree(auxTriangles),cz=engine.userData.engineSide*191.5;
    const eecBox=tree(triangles(eec)).box,starterBox=tree(triangles(starter)).box;
    if(eecBox.max.z>=cz||starterBox.min.z<=cz||starterBox.max.x>=544)throw Error('Incorrect EEC/starter installation side or station');
    for(let i=0;i<=8;i++){
      fan.set(i/8,false,true);root.updateMatrixWorld(true);
      clearance(visibleMeshes(fan.leaves).map(single),aux,'Fan cowls and installed EEC/starter '+engine.userData.engineSide+' at '+i/8);
      fanAuxiliaryPoses++;
      for(let j=0;j<=8;j++){
        core.set(j/8,true);root.updateMatrixWorld(true);survey(engine);independentPoses++;
      }
    }
    fan.set(0,false,true);core.set(0,true);
  }
  root.updateMatrixWorld(true);
  return {framesPerEngine:{opening:frames[0],closing:frames[1]},independentPoses,fanAuxiliaryPoses,intersections:0};
}

module.exports = async function cowlMaintenanceCheck({run,click,waitFor,snap,app}) {
  const mounts=app+'.assemblies.filter(a=>a.id==="engine").map(a=>a.group)';
  const allClosed=mounts+'.every(e=>e.userData.coreCowls.lift.value===0)';
  const phase=value=>'document.querySelector("#reverse-status").dataset.phase==='+JSON.stringify(value);
  const rows=[];
  const detailCount=mount=>mount+".getObjectsByProperty('name','maintenance-cduct-lining').length";
  const identityOf=mount=>mount+".getObjectByName('installed-core-externals').uuid+'/'+"+mount+
    ".getObjectsByProperty('name','maintenance-cduct-lining').map(g=>g.uuid).join('/')";
  if(!(await run(mounts+".every(e=>!e.userData.coreCowls.caseGroup.children.length&&!e.getObjectByName('maintenance-cduct-lining')&&!e.getObjectByName('fan-start-air-and-electronics'))")))
    throw Error('Engine maintenance hardware allocated before the first cowl opening');
  const scope=await run('document.querySelector("#panel-scope").value');
  const selectScope=value=>run('(()=>{const s=document.querySelector("#panel-scope");s.value='+
    JSON.stringify(value)+';s.dispatchEvent(new Event("change",{bubbles:true}));})()');
  await click('[data-bench=training]');await selectScope('engine');
  await run(`(()=> {
    const app=${app}, mounts=${mounts}, failures=[];
    let frames=0,id;
    function sample(){
      for(const engine of mounts){
        const open=engine.userData.coreCowls.lift.value;
        if(open<.001)continue;
        const stroke=Math.max(...engine.getObjectsByProperty('name','translating-sleeve').map(n=>Math.abs(n.position.x)));
        if((stroke>.01 || app.engineSection.active) && failures.length<8){
          failures.push({side:engine.userData.engineSide,open,stroke,cut:!!app.engineSection.active});
        }
      }
      frames++;id=requestAnimationFrame(sample);
    }
    sample();window.__stopCoreCowlProbe=()=>{cancelAnimationFrame(id);return {frames,failures};};
  })()`);
  for(const side of [1,-1]){
    const id='core-cowl-'+(side===1?'left':'right'), load='[data-panel-id="'+id+'"]';
    const toggle='[data-panel-toggle="'+id+'"]';
    const open=mounts+'.some(e=>e.userData.engineSide==='+side+'&&e.userData.coreCowls.lift.value===1)';
    const mount=mounts+'.find(e=>e.userData.engineSide==='+side+')';
    await click(load);
    if(await run(detailCount(mount)))throw Error('Selecting a closed C-duct allocated its lining');
    await click(toggle);await waitFor(open);
    const identity=await run(identityOf(mount));
    if(await run(detailCount(mount))!==2)throw Error('First opening did not build both inner walls');
    if(side===1&&await run(detailCount(mounts+'.find(e=>e.userData.engineSide===-1)')))
      throw Error('Opening one engine allocated the opposite engine interior');
    await snap(id+'-maintenance-open');
    await click('#reverse-toggle');await waitFor(allClosed+'&&'+phase('deployed'));
    await click(toggle);await waitFor(open+'&&'+phase('stowed'));
    await click('[data-engine-side="'+side+'"]');await waitFor(allClosed+'&&'+app+'.engineSection.active');
    await click(toggle);await waitFor(open+'&&!'+app+'.engineSection.active');
    await click(toggle);await waitFor(allClosed);
    const cached=await run(identityOf(mount))===identity;
    if(!cached||!(await run(mount+".getObjectsByProperty('name','maintenance-cduct-lining').every(g=>!g.visible)")))
      throw Error('C-duct close/reopen did not retain and hide the cached inner walls');
    rows.push({side,firstOpenOnly:true,cached,reverseMutualExclusion:true,sectionMutualExclusion:true});
  }
  const transitionFrames=await run('(()=>{const r=window.__stopCoreCowlProbe();delete window.__stopCoreCowlProbe;return r;})()');
  if(!transitionFrames.frames || transitionFrames.failures.length)
    throw Error('Maintenance interlocks overlapped in rendered frames: '+JSON.stringify(transitionFrames));
  const geometry=await run('('+surveyCoreCowls.toString()+')('+app+','+meshClearance.toString()+')');
  const adjacent=await run('('+surveyAdjacentCowls.toString()+')('+app+','+meshClearance.toString()+')');
  await selectScope(scope);
  return {geometry,adjacent,ui:rows,transitionFrames};
};
