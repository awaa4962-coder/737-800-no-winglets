const meshClearance=require('./mesh-clearance.cjs');

async function inspectArch(makeClearance){
  const {app,T}=window.phase11;
  const assert=(ok,why)=>{if(!ok)throw Error('Upper fan case: '+why);};
  const mounts=app.assemblies.filter(a=>a.id==='engine').map(a=>a.group);
  const counts={'ignition-exciter':2,'exciter-ht-shield':2,'fire-detector-element':2,
    'dual-loop-standoff':8,'anti-ice-prsov':1,'inlet-anti-ice-duct':1,'v-band':8,
    'hydromechanical-unit':1,'hmu-pressure-tube':3};
  await app.loadMaintenance();
  const {triangles,tree,clearance}=makeClearance(T,app.root),rows=[];
  let shared;
  for(const engine of mounts){
    const fan=engine.userData.fanCowls;
    await fan.prepare();
    fan.ensure();app.root.updateMatrixWorld(true);
    const arch=fan.accessories.getObjectByName('fan-case-upper-services');
    assert(arch&&arch.children.every(m=>m.isMesh&&m.material.side===T.FrontSide),'missing solid case services');
    const labels={};
    for(const mesh of arch.children){
      const {index,attributes:{position}}=mesh.geometry;
      for(const [name,pieces] of Object.entries(mesh.userData.partRanges)){
        const list=labels[name]??=[];
        for(const [first,count] of pieces){
          const bounds=new T.Box3(),v=new T.Vector3();
          assert(count>=3&&first+count<=index.count,'invalid indexed range '+name);
          for(let i=first;i<first+count;i++)bounds.expandByPoint(v.fromBufferAttribute(position,index.getX(i)));
          assert(bounds.getSize(v).length()>.15,'empty '+name);
          list.push(bounds);
        }
      }
    }
    for(const [name,n] of Object.entries(counts))assert(labels[name]?.length===n,'inventory '+name);
    assert(labels['ignition-exciter'].every(b=>b.min.z>0)&&labels['anti-ice-prsov'][0].max.z<0,'mechanical handedness');
    const signature=arch.children.map(m=>m.geometry.uuid);
    if(shared)assert(signature.join()===shared.join(),'equipment differs between installations');
    shared=signature;
    const obstacle=tree(triangles(arch)),parts=[...fan.leaves,...fan.struts];
    for(let i=0;i<=40;i++){
      fan.set(i/40,false,true);app.root.updateMatrixWorld(true);
      const meshes=[];
      for(const p of parts){
        if(!p.visible)continue;
        p.traverseVisible(n=>{if(n.isMesh)meshes.push({name:n.name||n.parent.name,traverse:fn=>fn(n)});});
      }
      clearance(meshes,obstacle,'cowl, liner and struts / fixed upper fan case '+engine.userData.engineSide+' at '+i+'/40');
    }
    fan.set(0,false,true);
    rows.push({side:engine.userData.engineSide,counts,batchedMeshes:arch.children.length,
      indexedTriangles:arch.children.reduce((n,m)=>n+m.geometry.index.count/3,0),sampledPoses:41,intersections:0});
  }
  app.invalidate();return rows;
}
// Use the visible triangles rather than a nominal polar station: the inboard
// and outboard doors have different travel. From under an inboard door its
// outer paint can fill the entire camera even though the target is correct.
function valveCamera(fromCamera=false){
  const {app,T}=window.phase11;
  app.root.updateMatrixWorld(true);
  const engine=app.assemblies.find(a=>a.id==='engine'&&a.group.userData.engineSide===-1).group;
  const arch=engine.getObjectByName('fan-case-upper-services'), fittings=[];
  const names=['anti-ice-prsov','prsov-pilot-housing','inlet-anti-ice-duct'];
  for(const name of names){
    const mesh=arch.children.find(m=>m.userData.partRanges[name]);
    const [start,count]=mesh.userData.partRanges[name][0],g=mesh.geometry;
    const localCenters=[],v=new T.Vector3();
    if(name==='inlet-anti-ice-duct'){
      // Outside the valve body, on the two exposed lengths of pipe.
      for(const f of [.22,.74]){
        const i=start+3*Math.floor(count*f/3);
        localCenters.push(v.fromBufferAttribute(g.attributes.position,g.index.getX(i)).clone());
      }
    }else{
      const box=new T.Box3();
      for(let j=start;j<start+count;j++)box.expandByPoint(v.fromBufferAttribute(g.attributes.position,g.index.getX(j)));
      localCenters.push(box.getCenter(new T.Vector3()));
    }
    for(const center of localCenters)fittings.push({name,mesh,start,count,center:mesh.localToWorld(center)});
  }
  const caster=new T.Raycaster(),visible=[];
  caster.layers.enableAll();
  app.root.traverseVisible(m=>{
    if(m.isMesh&&!m.userData.renderBatch&&m.material?.visible!==false)visible.push(m);
  });
  function sees(eye){
    return fittings.map(({name,mesh,start,count,center})=>{
      const sight=center.clone().sub(eye);caster.set(eye,sight.clone().normalize());
      caster.far=sight.length()+.05;
      const hit=caster.intersectObjects(visible,false)[0];
      return hit&&hit.object===mesh&&hit.faceIndex*3>=start&&hit.faceIndex*3<start+count?name:null;
    });
  }
  const at=fittings[0].center.clone().lerp(fittings[1].center,.18);
  if(fromCamera){
    const hits=sees(app.nav.camera.getWorldPosition(new T.Vector3()));
    if(!hits[0]||!hits.includes('inlet-anti-ice-duct'))throw Error('PRSOV or supply pipe occluded in final camera: '+JSON.stringify(hits));
    return hits;
  }
  for(const range of [.98,.80,.65,.50])for(const y of [-.10,-.34,.10,-.52,.26])for(const x of [-.30,.23,0,.52,-.62]){
    const offset=new T.Vector3(x,y,-1).normalize().multiplyScalar(range);
    const hits=sees(at.clone().add(offset));
    if(hits[0]&&hits[1]&&hits.includes('inlet-anti-ice-duct'))
      return {anchor:app.root.worldToLocal(at.clone()).toArray(),offset:offset.toArray(),hits};
  }
  throw Error('No unobstructed camera for starboard PRSOV, spindle and duct');
}
module.exports=async function({run,pose,shot}){
  const rows=await run('('+inspectArch.toString()+')('+meshClearance.toString()+')');
  const toggle=(side,open)=>run("(()=>{const app=window.phase11.app;app.maintenance.setCowlOpening('fan-cowl',"+side+","+open+",true);app.root.updateMatrixWorld(true);app.invalidate();})()");
  await toggle(1,true);
  try{
    await pose([514,780,220],[.18,.30,1.44],46);
    await shot('fan-upper-exciters-harness');
  }finally{await toggle(1,false);}
  await toggle(-1,true);
  try{
    const camera=await run('('+valveCamera.toString()+')()');
    await pose(camera.anchor,camera.offset,44);
    const hits=await run('('+valveCamera.toString()+')(true)');
    rows.find(row=>row.side===-1).camera={...camera,hits};
    await shot('fan-upper-anti-ice');
  }finally{await toggle(-1,false);}
  return rows;
};
