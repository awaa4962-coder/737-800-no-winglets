// Run in the loaded viewer, using front-face-only GPU winding and the original
// installed paint geometry as the independent outer envelope for each ray.
async function survey(app,side,makeClearance) {
  const T=await import('three');
  const engine=app.assemblies.find(x=>x.id==='engine'&&x.group.userData.engineSide===side).group;
  const shell=engine.getObjectByName('nacelle'),frame=shell.getObjectByName('inlet-aft-structure');
  const expect=(ok,msg)=>{if(!ok)throw Error('Inlet '+side+': '+msg);};
  expect(frame&&engine.userData.fanCowls.accessories.visible,'open fan doors did not reveal inlet frame');
  const get=name=>{
    const mesh=frame.getObjectByName(name);
    expect(mesh?.isMesh&&mesh.material.side===T.FrontSide,name+' needs a wound, opaque solid face');
    expect(!mesh.material.transparent&&mesh.material.opacity===1,name+' is transparent');
    return mesh;
  };
  const outer=shell.children.find(m=>m.name==='fan-cowl-skin');
  const face=get('inlet-aft-bulkhead'),flange=get('inlet-shroud-flange');
  const liner=get('inlet-barrel-back-liner'),bridge=get('fixed-bridge-back-liner');
  expect(outer?.geometry&&get('inlet-aft-fasteners').count>20&&get('inlet-cowl-seal'),'missing seal, retainer or fasteners');
  const shellCoat=outer.geometry.attributes.position,TAU=2*Math.PI;
  const vec=(x,y,z)=>new T.Vector3(x,y,z),axis=vec(1,0,0),toWorld=engine.matrixWorld;
  const centerZ=side*191.5,cy=758.5,probe=new T.Raycaster();
  probe.layers.enableAll();
  const cast=(origin,dir,objects)=>{
    probe.set(origin.clone().applyMatrix4(toWorld),dir.clone().transformDirection(toWorld));
    return probe.intersectObjects(objects,false)[0];
  };
  const fixedSkins=shell.children.filter(m=>m.name==='fan-cowl-skin');
  const axial=[],radial=[],samples=96;
  for(let j=0;j<samples;j++){
    // Mid-edge samples avoid a ray landing exactly on two touching facets.
    const k=shellCoat.count-samples-1+j;
    const edge=vec().fromBufferAttribute(shellCoat,k).lerp(vec().fromBufferAttribute(shellCoat,k+1),.5);
    const dir=vec(0,edge.y-cy,edge.z-centerZ).normalize();
    const bore=vec(495.2,cy,centerZ).addScaledVector(dir,30.325);
    // A normal exterior sightline through the narrow stowed joint must hit
    // its permanent formed return, even without the lazily opened hardware.
    const jointEye=edge.clone().addScaledVector(dir,5);jointEye.x+=.09;
    expect(cast(jointEye,dir.clone().negate(),[outer]),'forward paint seam has no backing at sector '+j);
    for(const fraction of [.025,.09,.24,.51,.74,.972]){
      const eye=bore.clone().lerp(edge,fraction);eye.x=509;
      const hit=cast(eye,vec(-1,0,0),[face,flange]);
      expect(hit&&hit.face.normal.dot(axis)>.05,'rear frame leak or reversed normal at sector '+j+' radius '+fraction);
      const target=engine.worldToLocal(hit.point.clone());
      expect(target.x>491.45&&target.x<495.23,'ray hit a different station at '+target.x);
      axial.push(hit.face.normal.x);
    }
    const airflow=vec(509,cy,centerZ).addScaledVector(dir,29.9);
    expect(!cast(airflow,vec(-1,0,0),[face,flange]),'new geometry blocks the fan bore');
  }
  // Compare the inside/outer surfaces from opposite directions in CAD inches.
  // A coincident second face or a normal simply forced to DoubleSide fails.
  for(const [wall,xs,angles] of [[liner,[471,479,488],Array.from({length:28},(_,j)=>TAU*(j+.31)/28)],
    [bridge,[500,514,536],[1.24,1.38,1.55,1.72,1.88]]]){
    for(const x of xs)for(const a of angles){
      const center=vec(x,cy,centerZ),dir=vec(0,Math.sin(a),side*Math.cos(a));
      const inside=cast(center,dir,[wall]),outside=cast(center.clone().addScaledVector(dir,80),dir.clone().negate(),fixedSkins);
      expect(inside&&outside&&inside.face.normal.dot(dir)<-.72,'missing inward-facing '+wall.name+' at '+x+'/'+a);
      const thickness=engine.worldToLocal(inside.point.clone()).distanceTo(engine.worldToLocal(outside.point.clone()));
      expect(thickness>.23&&thickness<.65,'incorrect '+wall.name+' thickness '+thickness);
      radial.push(thickness);
    }
  }
  const {triangles,tree,clearance}=makeClearance(T,app.root);
  const fixed=tree([frame,...fixedSkins].flatMap(part=>triangles(part)));
  const cowl=engine.userData.fanCowls,stroke=[];
  try{
    for(let i=0;i<=40;i++){
      const p=i/40;
      cowl.set(p,false,true);app.root.updateMatrixWorld(true);
      // Include the paint, folded returns, all door-side ribs/latches and
      // fairings, even where a closed door suppresses its interior draw.
      clearance(cowl.leaves,fixed,'Fan door / inlet frame and hinge shoulders '+side+' at '+p);
      stroke.push(cowl.lift.value);
    }
  }finally{
    cowl.set(1,false,true);app.root.updateMatrixWorld(true);
  }
  return {side,annulusRays:axial.length,minAftNormalX:+Math.min(...axial).toFixed(4),
    openBoreRays:samples,backedForwardJointRays:samples,linerAndBridgeRays:radial.length,
    doorSweep:stroke,triangleCrossings:0,
    minSkinGapInches:+Math.min(...radial).toFixed(3),maxSkinGapInches:+Math.max(...radial).toFixed(3)};
}

module.exports=async function inletBackfaces({run,snap,app}) {
  const engines=[],screenshots=[];
  for(const [side,suffix] of [[1,'left'],[-1,'right']]){
    const id='fan-cowl-'+suffix;
    await run(app+'.panels.set('+JSON.stringify(id)+',1,true).then(()=>true)');
    try{
      await run(app+'.root.updateMatrixWorld(true);true');
      engines.push(await run('('+survey.toString()+')('+app+','+side+','+require('./mesh-clearance.cjs').toString()+')'));
      const shot=async(name,target,direction,dist,fov,expected)=>{
        await run('inspection.pose('+[target,direction,dist].map(v=>JSON.stringify(v)).join(',')+');'+
          'inspection.cam.fov='+fov+';inspection.cam.updateProjectionMatrix();'+app+'.invalidate();true');
        const center=await run(`(async()=>{
          const T=await import('three'),app=${app},cam=inspection.cam,probe=new T.Raycaster(),meshes=[];
          app.root.traverseVisible(m=>{if(m.isMesh)meshes.push(m);});
          probe.setFromCamera(new T.Vector2(0,0),cam);
          return probe.intersectObjects(meshes,false)[0]?.object.name;
        })()`);
        if(center!==expected)throw Error(name+' camera target obscured by '+center);
        await snap(name);screenshots.push(name+'.png');
      };
      await shot('reverse-inlet-'+suffix,[493,776.4,side*224.4],[1,.10,side*.62],.69,65,'inlet-aft-bulkhead');
      if(side===1)await shot('reverse-inlet-bridge',[502,798,196],[1,-.23,.10],.57,74,'fixed-bridge-back-liner');
    }finally{
      await run(app+'.panels.set('+JSON.stringify(id)+',0,true).then(()=>true)');
    }
  }
  return {engines,screenshots};
};
