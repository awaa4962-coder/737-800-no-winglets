// Executed inside the packaged viewer by verify.cjs. Distances below are CAD inches.
module.exports = async function checkKinematics(meshClearance) {
  const T = await import('three');
  const {aircraft} = await import('aircraft');
  const {root,assemblies,surfaces} = aircraft('plain',256);
  const assert = (ok,message) => { if (!ok) throw Error(message); };
  const named = (parent,name) => parent.getObjectsByProperty('name',name);
  root.updateWorldMatrix(true,true);
  const {toCad,point,xyz,triangles,tree,clearance}=meshClearance(T,root);
  const engines=assemblies.filter(a=>a.id==='engine').map(a=>a.group);
  const wings=assemblies.filter(a=>a.id==='wing');
  assert(engines.length===2 && wings.length===2,'Missing wing or engine');
  const stops=[0,1,2,5,10,15,25,30,40];
  const result={links:0,sleevePoses:0,flapPoses:0,dividerDoorPairs:0,spoilerWingPoses:0,minCowlHardwareGapIn:Infinity,maxRodChangePercent:0,maxPinErrorIn:0,maxHingeGapIn:0};
  for (const mount of engines) {
    const side=mount.userData.engineSide;
    const pylonGeometry=triangles(mount.getObjectByName('pylon'));
    assert(pylonGeometry.length>50,'Missing fixed pylon skin');
    const pylon=tree(pylonGeometry);
    const sleeves=named(mount,'translating-sleeve'),liners=named(mount,'duct-outer-sleeve');
    const doors=named(mount,'blocker-door'),links=named(mount,'blocker-link');
    const doorBank=mount.getObjectByName('blocker-door-bank'),linkBank=mount.getObjectByName('blocker-link-bank');
    assert(doorBank?.isInstancedMesh&&doorBank.count===10&&linkBank?.isInstancedMesh&&linkBank.count===10,'Missing rendered reverser instances');
    const transform=new T.Matrix4(),weights=new T.Mesh(doorBank.geometry,doorBank.material);
    const dividers=['duct-upper-bifurcation','duct-lower-bifurcation'].map(name=>{
      const wall=mount.getObjectByName(name);
      assert(wall,'Missing '+name);
      const facets=triangles(wall);
      assert(facets.length>=12,'Missing solid '+name);
      return tree(facets);
    });
    assert(sleeves.length===2&&liners.length>=2&&doors.length===10&&links.length===10,'C-duct component count');
    const baseline=[],reverser=mount.userData.reverser;
    const hardware=['nacelle-inboard-chine','fan-cowl-latches-and-drain'].map(n=>mount.getObjectByName(n));
    const hardwareEnd=Math.max(...hardware.map(m=>tree(triangles(m)).box.max.x));
    for (let step=0;step<=100;step++) {
      const p=step/100;
      reverser.move(p);
      mount.updateWorldMatrix(true,true);
      if (step%25===0) {
        for(let i=0;i<doors.length;i++){
          for(const [bank,logical] of [[doorBank,doors[i]],[linkBank,links[i]]]){
            bank.getMatrixAt(i,transform);
            assert(transform.elements.every((v,j)=>Math.abs(v-logical.matrix.elements[j])<.00004),'Rendered hinge / link drift '+[i,p]);
          }
          doorBank.getMorphAt(i,weights);
          assert(weights.morphTargetInfluences.every((w,j)=>w===(i===j?1:0))&&
            doorBank.geometry.morphAttributes.position[i]===doors[i].geometry.attributes.position,'Rendered door outline differs from collision surface');
        }
        clearance([...sleeves,...liners],pylon,'Reverse '+side+' at '+p);
        const start=Math.min(...sleeves.map(s=>new T.Box3().setFromObject(s,true).applyMatrix4(toCad).min.x));
        const hardwareGap=start-hardwareEnd;
        assert(hardwareGap>0,'Reverse sleeve hits fixed exterior hardware');
        result.minCowlHardwareGapIn=Math.min(result.minCowlHardwareGapIn,hardwareGap);
        for(const divider of dividers){
          clearance(doors,divider,'C-duct divider vs blocker doors '+[side,p]);
          result.dividerDoorPairs+=doors.length;
        }
        for (const shell of sleeves) assert(Math.abs(shell.position.x-19*p)<.001,'Translating sleeve stroke');
        result.sleevePoses++;
      }
      links.forEach((link,k)=>{
        const panel=doors[k],g=link.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        const a=point(link,new T.Vector3(0,g.boundingBox.min.y,0));
        const b=point(link,new T.Vector3(0,g.boundingBox.max.y,0));
        const fixed=point(link.parent,link.userData.fixedPin);
        const pickup=point(panel,panel.userData.pickup);
        const pinError=Math.min(Math.max(a.distanceTo(fixed),b.distanceTo(pickup)),Math.max(b.distanceTo(fixed),a.distanceTo(pickup)));
        const length=a.distanceTo(b);
        if (step===0) baseline[k]=length;
        const percent=Math.abs(length/baseline[k]-1)*100;
        assert(length>1&&pinError<.01&&percent<.001,'Disconnected or stretched blocker link '+[side,p,k,pinError,percent]);
        if(step===100)assert(panel.quaternion.angleTo(new T.Quaternion())>Math.PI/4,'Blocker door failed to deploy');
        result.maxPinErrorIn=Math.max(result.maxPinErrorIn,pinError);
        result.maxRodChangePercent=Math.max(result.maxRodChangePercent,percent);
      });
    }
    result.links+=links.length;reverser.move(0);
    const wing=wings.find(w=>Math.sign(w.offset.z)===side)?.group;
    assert(wing,'Missing corresponding wing '+side);
    const flaps=named(wing,'main-flap'),fore=named(wing,'track-fairing-fixed'),aft=named(wing,'track-fairing-aft');
    assert(flaps.length===2&&fore.length===3&&aft.length===3,'Missing flaps or fairings');
    for (const index of [...stops.keys(),0]) {
      surfaces.set('flap',index);surfaces.update(10);wing.updateWorldMatrix(true,true);
      clearance(flaps,pylon,'Flaps '+side+' at '+stops[index]);
      fore.forEach((f,k)=>{
        const fixed=f.children[0],moving=aft[k].children[0],fp=fixed.geometry.attributes.position,mp=moving.geometry.attributes.position;
        // Both seam rings use the same 48 samples and duplicated closing vertex.
        const a=point(fixed,xyz().fromBufferAttribute(fp,fp.count-49+36)),b=point(moving,xyz().fromBufferAttribute(mp,36));
        const gap=a.distanceTo(b);result.maxHingeGapIn=Math.max(result.maxHingeGapIn,gap);
        assert(gap<.02,'Fairing hinge gap '+[side,k,stops[index],gap]);
        if (index===8) assert(aft[k].rotation.z<-.3 && aft[k].rotation.z>-.8,'Fairing did not fold down at 40');
        if (index===0) assert(Math.abs(aft[k].rotation.z)<.001,'Fairing did not stow');
      });
      if(index>0) result.flapPoses++;
    }
    result.flapPoses++;
    const spoilers=named(wing,'spoiler'),skin=tree(triangles(wing.getObjectByName('fixed-wing-skin')));
    for(const [roll,brake] of [[0,0],[-1,0],[1,0],[0,.25],[0,.5],[0,1]]){
      surfaces.set('roll',roll);surfaces.set('spoiler',brake);surfaces.update(10);
      wing.updateWorldMatrix(true,true);
      clearance(spoilers,skin,'Spoilers against wing '+[side,roll,brake]);result.spoilerWingPoses++;
    }
    surfaces.set('roll',0);surfaces.set('spoiler',0);surfaces.update(10);
  }
  return result;
};

