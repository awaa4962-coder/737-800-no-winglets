// Run in the offline document against the same aircraft factory as the viewer.
module.exports=async function trainingGeometry(meshClearance){
  const T=await import('three');
  const {aircraft}=await import('aircraft');
  const {serviceLocations}=await import('maintenance-props');
  const {root,assemblies,maintenance}=aircraft('plain',256);
  const assert=(value,message)=>{if(!value)throw Error(message)};
  root.updateMatrixWorld(true);
  const {toCad,triangles,tree,clearance}=meshClearance(T,root);
  const bounds=node=>new T.Box3().setFromObject(node,true).applyMatrix4(toCad);
  const nodes=id=>{const found=[];root.traverse(o=>{if(o.userData.inspectId===id)found.push(o)});return found};
  const ids=['radome','pressure-refuel','potable-water','lavatory-service','jack-aft','jack-left','jack-right',
    'brake-wear-pin','aileron','flap','slat','krueger','spoiler','rudder','elevator','stabilizer'];
  for(const id of ids)assert(nodes(id).length,'No selectable aircraft geometry for '+id);
  const locationSigns={'pressure-refuel':-1,'potable-water':-1,'lavatory-service':1,'jack-right':-1,'jack-left':1};
  for(const [id,side] of Object.entries(locationSigns)){
    assert(side*serviceLocations[id][2]>0&&nodes(id).some(n=>bounds(n).getCenter(new T.Vector3()).z*side>0),'Wrong service side '+id);
  }
  assert(serviceLocations['jack-aft'][0]>1100,'Main fuselage jack is not aft');

  const wall=root.getObjectByName('flight-deck-aft-bulkhead');
  assert(wall&&bounds(wall).min.x>70,'Flight deck rear bulkhead too far forward');
  const panes=[];root.traverse(o=>{if(o.isMesh&&o.userData.glazing)panes.push(o)});
  const rays=new T.Raycaster();let cabinRays=0;
  for(const side of [-1,1]){
    const third=panes.filter(o=>bounds(o).getCenter(new T.Vector3()).z*side>0&&bounds(o).max.x<78)
      .sort((a,b)=>bounds(b).max.x-bounds(a).max.x)[0];
    assert(third,'No aft glazing on side '+side);
    const p=third.geometry.attributes.position,center=bounds(third).getCenter(new T.Vector3());
    const vertices=Array.from({length:p.count},(_,i)=>new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(third.matrixWorld).applyMatrix4(toCad));
    vertices.sort((a,b)=>(b.x+.7*b.y)-(a.x+.7*a.y));
    assert(bounds(wall).min.x>vertices[0].x,'Bulkhead does not cover the aft corner');
    for(const inset of [.08,.23,.42]){
      const origin=root.localToWorld(vertices[0].clone().lerp(center,inset));
      rays.set(origin,new T.Vector3(1,0,-side*.35).normalize());
      assert(rays.intersectObject(wall,true).length,'View past partition at aft pane '+side);
      cabinRays++;
    }
  }
  const cowlPoses=[];let supportStruts=0;
  for(const {group:engine} of assemblies.filter(a=>a.id==='engine')){
    const side=engine.userData.engineSide,cowls=engine.userData.fanCowls;
    const leaves=cowls.leaves;
    assert(leaves.length===2,'Cowl door count');
    const closed=leaves.map(leaf=>leaf.quaternion.clone());
    maintenance.apply({cowlSide:side});
    root.updateMatrixWorld(true);
    const opened=leaves.map(leaf=>leaf.quaternion.clone());
    assert(opened.every((q,i)=>q.angleTo(closed[i])>Math.PI/5),'Cowl did not open on '+side);
    const pylon=tree(triangles(engine.getObjectByName('pylon')));
    const wing=assemblies.find(a=>a.id==='wing'&&Math.sign(a.offset.z)===side).group;
    const area=new T.Box3(new T.Vector3(455,704,Math.min(side*315,side*76)),new T.Vector3(570,900,Math.max(side*315,side*76)));
    const wingParts=['fixed-wing-skin','slat','krueger'].flatMap(n=>wing.getObjectsByProperty('name',n));
    const wingMesh=tree(wingParts.flatMap(part=>triangles(part,area)));
    for(const fraction of [0,.25,.5,.75,1]){
      leaves.forEach((leaf,i)=>leaf.quaternion.slerpQuaternions(closed[i],opened[i],fraction));
      root.updateMatrixWorld(true);
      clearance(leaves,pylon,'Fan cowl to pylon '+[side,fraction]);
      clearance(leaves,wingMesh,'Fan cowl to wing '+[side,fraction]);
      cowlPoses.push([side,fraction]);
    }
    assert(cowls.struts.length===2&&cowls.struts.every(s=>s.visible&&s.children.length>=2),'Cowl support struts not extended');
    clearance(cowls.struts,pylon,'Hold-open strut to pylon '+side);
    clearance(cowls.struts,wingMesh,'Hold-open strut to wing '+side);
    supportStruts+=cowls.struts.length;
    maintenance.apply({cowlSide:0});
  }
  const faultIds=['pitot-cover','steering-bypass-pin','tail-skid','brake-wear-pin','static-wick','fan-cowl'];
  for(const id of faultIds){
    maintenance.apply({faults:[id]});
    const targets=[];root.traverse(o=>{if(o.userData.trainingFault===id)targets.push(o)});
    assert(targets.some(o=>{while(o&&o.visible)o=o.parent;return !o}),'No visible physical fault target for '+id);
    maintenance.apply({faults:[]});
    assert(targets.every(o=>o.userData.trainingFault!==id||!o.visible||!o.parent?.visible),'Fault target not cleared '+id);
  }
  return {cabinRays,cowlPoses,supportStruts,faultTypes:faultIds,servicePositions:serviceLocations};
};
