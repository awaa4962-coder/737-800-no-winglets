const assert=require('node:assert/strict');

// Run once per line, when its connector is ready to pick up, before moving
// the camera for the drag. Use the same workbench focus button as the pupil.
module.exports=async function checkApronFocus({evalQA},id){
  const view=id==='fuel'?'fuelRoute':id;
  const result=await evalQA(`(async()=>{
    const T=await import('three'),manual=a.pits.manual,hardware=parts();
    const button=document.querySelector('[data-apron-focus="'+${JSON.stringify(view)}+'"]');
    if(!button)throw Error('Missing apron focus button');
    button.click();
    for(let i=0;i<60;i++)app.nav.advanceFlight(.1,false);
    const cam=app.nav.camera;
    cam.updateMatrixWorld(true);app.root.updateWorldMatrix(true,true);a.group.updateWorldMatrix(true,true);
    const ray=new T.Raycaster(),direction=new T.Vector3();
    const solids=[a.group.getObjectByName('apron-fuel'),a.group.getObjectByName('apron-pavement-with-open-pits'),
      ...Object.values(hardware.pitBodies)];
    function measure(point,tipClearance){
      const n=point.clone().project(cam);
      const d=cam.position.distanceTo(point);
      ray.set(cam.position,direction.subVectors(point,cam.position).normalize());
      ray.far=Math.max(0,d-tipClearance);
      const aircraft=app.picker.pick(ray),hits=[];
      for(const group of solids)group.traverseVisible(o=>{if(o.isMesh)o.raycast(ray,hits);});
      hits.sort((a,b)=>a.distance-b.distance);
      const hit=hits[0],node=aircraft||hit?.object;
      return {ndc:[n.x,n.y,n.z],blocker:node?(node.name||node.parent?.name||node.type):null,
        equipmentLeadM:hit?d-hit.distance:null};
    }
    const id=${JSON.stringify(id)},from=manual.tip(id),to=manual.target(id);
    return {pickup:measure(from,.13),socket:measure(to,.38),spanM:from.distanceTo(to),limitM:manual.limit(id)};
  })()`);
  for(const [name,end] of [['pickup',result.pickup],['socket',result.socket]]){
    assert(end.ndc.slice(0,2).every(x=>Math.abs(x)<.97)&&Math.abs(end.ndc[2])<1,
      `${id} ${name} outside its workbench view: ${JSON.stringify(end)}`);
    assert(!end.blocker,`${id} ${name} obstructed in its workbench view: ${JSON.stringify(end)}`);
  }
  assert(result.spanM<result.limitM,`${id} target beyond maximum line length`);
  return result;
};
