// This function also runs in the mounted offline document, so its dependencies
// are explicit. Obstacles and swept parts use their actual world-space meshes.
async function surveyApronVehicles(T,app,vehicles,ports,makeClearance){
  const world=new T.Group(),probe=makeClearance(T,world),V=(x,y,z)=>new T.Vector3(x,y,z);
  const shell=m=>({name:m.name||m.parent?.name,traverse:fn=>fn(m)});
  const meshes=(n)=>{const list=[];n.traverseVisible(m=>{if(m.isMesh)list.push(shell(m));});return list;};
  const requireThat=(ok,msg)=>{if(!ok)throw Error(msg);};
  const ids=['fuel','belt','stairs'], doors=['cargo-forward','door-l1','pressure-refuel'];
  const state={vehicles:Object.fromEntries(ids.map(k=>[k,{travel:0,lift:0,rails:0,legs:0}])),baggageDirection:0};
  const clips={
    fuel:new T.Box3(V(-6,-.4,-24),V(15,4,-6)),
    belt:new T.Box3(V(-26,-.4,-19),V(-7,3,.1)),
    stairs:new T.Box3(V(-29,-.4,.1),V(-10,5.5,21))
  };
  const update=()=>{vehicles.update(state,0);vehicles.root.updateWorldMatrix(true,true);};
  function aircraftTrees(){
    app.root.updateWorldMatrix(true,true);const objects=meshes(app.root);
    return Object.fromEntries(ids.map(id=>{
      const tris=objects.flatMap(m=>probe.triangles(m,clips[id]));
      requireThat(tris.length>=100,'Missing actual airframe triangles around '+id);
      return [id,probe.tree(tris)];
    }));
  }
  function check(id,tree,stage){probe.clearance(meshes(vehicles.records[id].root),tree,id+' '+stage);}
  const doorsBefore=doors.map(k=>app.panels.get(k).value??0);
  const envelope=Object.fromEntries(ids.map(k=>[k,new T.Box3()]));let sampleCount=0,doorSamples=0;
  const pitBoxes=ports.pitHoles.map(p=>new T.Box3(V(p.x-(p.radius??p.width/2),-1,p.z-(p.radius??p.length/2)),
      V(p.x+(p.radius??p.width/2),1,p.z+(p.radius??p.length/2))));
  try{
    for(const d of doors)await app.panels.set(d,false,true);
    let obstacles=aircraftTrees();
    let wheelSamples=0,maxSteer=0;
    for(let i=0;i<=72;i++){
      for(const id of ids)state.vehicles[id].travel=i/72;
      update();
      for(const id of ids){
        const vehicle=vehicles.records[id];check(id,obstacles[id],'approach '+i+'/72');sampleCount++;
        envelope[id].union(new T.Box3().setFromObject(vehicle.root));
        requireThat(Math.abs(vehicle.assets.wheels[0].spin.rotation.z*vehicle.assets.wheels[0].r+vehicle.length*i/72)<.00001,'Wheel slip '+id);
        maxSteer=Math.max(maxSteer,Math.abs(vehicle.assets.wheels.find(w=>w.front).steer.rotation.y));wheelSamples++;
        // No tyre may drive over an energy well, including a lid that another
        // operation has already opened. Use each wheel's own swept footprint.
        for(const w of vehicle.assets.wheels){
          const footprint=new T.Box3().setFromObject(w.steer);
          for(let k=0;k<pitBoxes.length;k++)requireThat(!footprint.intersectsBox(pitBoxes[k]),id+' tyre crosses '+ports.pitHoles[k].id+' pit at '+i);
        }
      }
    }
    // Left passenger and right equipment routes, and the two distinct right
    // lanes, stay disjoint at arbitrary independent times (including return).
    for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)
      requireThat(!envelope[ids[i]].intersectsBox(envelope[ids[j]]),'GSE swept route intersection '+ids[i]+' / '+ids[j]);
    requireThat(maxSteer>.15,'Steering linkage does not respond to road curvature');
    for(const id of doors)await app.panels.set(id,true,true);
    obstacles=aircraftTrees();
    let couplingRays=0;const ray=new T.Raycaster();
    for(let i=0;i<=40;i++){
      const v=i/40;for(const id of ids)Object.assign(state.vehicles[id],{lift:v,legs:v,rails:v});
      update();for(const id of ids){check(id,obstacles[id],'deployment '+i+'/40');sampleCount++;}
      for(const {node,mesh,sign} of vehicles.records.fuel.assets.couplings){
        const normal=V(0,0,sign).transformDirection(node.matrixWorld);
        for(let k=0;k<4;k++){
          const angle=k*Math.PI/2,face=node.localToWorld(V(.083*Math.cos(angle),.083*Math.sin(angle),0));
          ray.set(face.clone().addScaledVector(normal,.040),normal.clone().negate());ray.far=.042;
          const hit=ray.intersectObject(mesh,false)[0];
          requireThat(hit&&hit.point.distanceTo(face)<.001,'No dispenser metal at hose coupling station '+i+' / '+sign);
          couplingRays++;
        }
      }
    }
    const end=vehicles.anchors(),beltGap=end.beltTip.distanceTo(ports.cargo),stairsGap=end.stairsTip.distanceTo(ports.stairs);
    requireThat(beltGap>=.018&&beltGap<.06,'Belt end gap '+beltGap);requireThat(stairsGap>=.024&&stairsGap<.082,'Boarding bridge gap '+stairsGap);
    const fuelReach=end.fuelOutlet.clone().sub(ports.fuel);
    requireThat(Math.hypot(fuelReach.x,fuelReach.z)<.75&&fuelReach.y> -1.5&&fuelReach.y<-.4,'Hydrant lift outside wing coupling reach');
    const footGeometry=vehicles.records.stairs.assets.feet;
    requireThat(footGeometry.length===4&&footGeometry.every(f=>Math.abs(f.position.y)<.001),'Stair stabilizers above apron');
    let bagSamples=0,entered=false,previous;
    const conveyor=vehicles.records.belt.assets,reference=conveyor.bags[1];
    for(const dir of [1,-1]){
      state.baggageDirection=dir;previous=null;
      for(let i=0;i<52;i++){
        vehicles.update(state,.17);vehicles.root.updateWorldMatrix(true,true);
        for(const bag of conveyor.bags.filter(b=>b.visible)){
          probe.clearance([bag],obstacles.belt,'Luggage entering/open cargo '+bag.position.x);
          if(bag.getWorldPosition(V(0,0,0)).z>ports.cargo.z+.30)entered=true;
          bagSamples++;
        }
        const x=reference.position.x;
        if(previous!==null&&Math.abs(x-previous)<1)requireThat((x-previous)*dir>0,'Baggage direction was ignored');
        previous=x;
      }
    }
    requireThat(entered&&bagSamples>50,'Baggage never transferred inside the actual cargo sill');
    state.baggageDirection=0;
    const board=app.panels.get('door-l1'),hold=app.panels.get('cargo-forward');
    // Check both door motions with a parked vehicle. Door opens before the
    // approach bridge rises and can close with the equipment fully deployed.
    for(const [id,leaf] of [['stairs',board],['belt',hold]]){
      for(const lift of [0,1]){
        Object.assign(state.vehicles[id],{lift,rails:lift});update();
        for(let i=0;i<=32;i++){
          leaf.pose(i/32);app.root.updateWorldMatrix(true,true);
          const collision=probe.tree(meshes(leaf.leaf).flatMap(m=>probe.triangles(m,clips[id])));
          check(id,collision,'door sweep '+i+'/32, platform '+lift);doorSamples++;
        }
      }
    }
    return {routeAndLiftSamples:sampleCount,doorSweepSamples:doorSamples,bagSamples,wheelSamples,couplingRays,maxSteerRad:maxSteer,
      hydrantOutletOffsetM:fuelReach.toArray(),beltSillGapM:beltGap,stairsSillGapM:stairsGap,
      disjointSweptBounds:Object.fromEntries(ids.map(k=>[k,[envelope[k].min.toArray(),envelope[k].max.toArray()]]))};
  }finally{
    for(let i=0;i<doors.length;i++)await app.panels.set(doors[i],doorsBefore[i]>.5,true);
    for(const id of ids)Object.assign(state.vehicles[id],{travel:0,lift:0,legs:0,rails:0});
    update();
  }
}
module.exports=surveyApronVehicles;
