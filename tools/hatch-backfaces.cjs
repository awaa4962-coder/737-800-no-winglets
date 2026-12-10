// Probes originate behind each moving leaf and halfway through its rim.
// World-space intersections honour the renderer's actual material sidedness.
async function checkLeaf(app,id,index,makeClearance) {
  const T=await import('three'),api=app.panels,e=api.get(id),V=()=>new T.Vector3();
  const check=(ok,msg)=>{if(!ok)throw Error(id+'['+index+'] '+msg);};
  const visible=o=>{for(;o;o=o.parent)if(!o.visible)return false;return true;};
  const skin=[e.skin].flat()[index],ix=skin.geometry.index,pos=skin.geometry.attributes.position;
  const shellName=skin.name+'-inner-return',samples=[],edgeMap=new Map(),poses=[];
  const local=Array.from({length:pos.count},(_,i)=>V().fromBufferAttribute(pos,i));
  const ram=id.startsWith('ram-air'),apu=id==='apu-inlet',right=id.endsWith('right');
  const inwardHint=ram?new T.Vector3(0,.42,right?.9:-.9):new T.Vector3(0,0,1);
  const key=p=>p.toArray().map(x=>Math.round(x*100000)).join(',');
  for(let i=0;i<ix.count;i+=3){
    const tri=[0,1,2].map(j=>local[ix.getX(i+j)]);
    const n=V().subVectors(tri[1],tri[0]).cross(V().subVectors(tri[2],tri[0]));
    if(n.lengthSq()<1e-11)continue;
    const area=n.length()*.5;
    n.normalize();if(n.dot(inwardHint)<0)n.negate();
    if(area>.004)samples.push({c:tri[0].clone().add(tri[1]).add(tri[2]).multiplyScalar(1/3),n});
    tri.forEach((a,j)=>{
      const b=tri[(j+1)%3],edgeKey=[key(a),key(b)].sort().join('/');
      if(edgeMap.has(edgeKey))edgeMap.delete(edgeKey);
      else edgeMap.set(edgeKey,{a,b,third:tri[(j+2)%3],n});
    });
  }
  function onAperture(a,b){
    if(!apu)return true;
    const m=a.clone().lerp(b,.5);
    return e.frameOutline.some((p,i)=>{
      const q=e.frameOutline[(i+1)%e.frameOutline.length],dx=q.x-p.x,dy=q.y-p.y,len=Math.hypot(dx,dy);
      return len>1e-5&&Math.abs(dx*(m.y-p.y)-dy*(m.x-p.x))<len*.0003&&
        (m.x-p.x)*(m.x-q.x)+(m.y-p.y)*(m.y-q.y)<len*.0003&&
        Math.abs(dx*(a.y-b.y)-dy*(a.x-b.x))<len*.0006;
    });
  }
  const edges=[...edgeMap.values()].filter(({a,b})=>a.distanceTo(b)>.035&&onAperture(a,b));
  check(edges.length>=8,'unable to recover physical perimeter');
  const thickness=apu?.22:ram?.18*Math.hypot(.42,.90):.10;
  const shapes=makeClearance(T,app.root),clip=new T.Box3().setFromPoints(local).expandByScalar(45);
  let fixed,view,shell;
  for(const fraction of [.4,.7,1]){
    await api.set(id,fraction,true);app.root.updateMatrixWorld(true);
    shell=app.root.getObjectByName(shellName);
    check(shell&&visible(shell)&&shell.material.side===T.FrontSide,'missing single-sided physical lining');
    const inset=V().fromBufferAttribute(shell.geometry.attributes.position,0).sub(local[0]);
    check(Math.abs(inset.length()-thickness)<.001&&inset.dot(inwardHint)>0,'invalid physical wall setback');
    const toWorld=p=>skin.localToWorld(p.clone()),dirWorld=p=>p.clone().transformDirection(skin.matrixWorld);
    const ray=new T.Raycaster();
    const depths=[];
    // Oblique as well as normal views, distributed over the entire CAD skin.
    for(let i=0;i<samples.length;i+=Math.max(1,Math.floor(samples.length/48))){
      const {c,n}=samples[i],inside=dirWorld(n),front=toWorld(c),focus=toWorld(c.clone().add(inset)),axis=dirWorld(new T.Vector3(1,0,0));
      for(const angle of [-.35,.35]){
        const sight=inside.clone().addScaledVector(axis,angle).normalize();
        ray.set(focus.clone().addScaledVector(sight,.07),sight.clone().negate());
        const hit=ray.intersectObjects([skin,shell],false)[0];
        check(hit?.object===shell,'inner ray escaped at '+fraction+' CAD '+c.toArray().join(','));
        const depth=inside.dot(hit.point.clone().sub(front))/.0254;
        check(hit.point.distanceTo(focus)<.00010&&depth>thickness*.61&&depth<thickness*1.04,'invalid skin separation '+depth+' CAD '+c.toArray().join(','));
        depths.push(depth);
      }
    }
    for(const {a,b,third,n} of edges){
      const mid=a.clone().lerp(b,.5),t=b.clone().sub(a).normalize(),out=t.clone().cross(n).normalize();
      if(out.dot(mid.clone().sub(third))<0)out.negate();
      const target=toWorld(mid.clone().addScaledVector(inset,.5)),side=dirWorld(out);
      ray.set(target.clone().addScaledVector(side,.0015),side.clone().negate());
      const hit=ray.intersectObject(shell,false)[0];
      check(hit&&hit.distance<.0035,'open hem at '+fraction+' CAD '+mid.toArray().join(','));
    }
    if(!fixed){
      const shellOnly=m=>({traverse:fn=>fn(m)});
      const obs=[...[e.surrounding].flat().filter(Boolean).map(shellOnly),...(e.fixedInterferenceMeshes?.()||[])];
      fixed=shapes.tree(obs.flatMap(m=>shapes.triangles(m,clip)));
    }
    shapes.clearance([shell],fixed,id+' back/hem at '+fraction);
    if(id==='outflow-valve'){
      const mate=[e.skin].flat()[1-index],other=app.root.getObjectByName(mate.name+'-inner-return');
      shapes.clearance([shell],shapes.tree([mate,other].flatMap(m=>shapes.triangles(m,clip))),'outflow moving returns');
    }
    poses.push({fraction,backRays:depths.length,edgeRays:edges.length,
      minThicknessIn:Math.min(...depths),maxThicknessIn:Math.max(...depths)});
  }
  // Select an inspection position inside the air passage with a clear line
  // of sight to the lining. Obstructions are the actual visible aircraft.
  const box=new T.Box3().setFromPoints(local),middle=box.getCenter(V());
  const central=samples.slice().sort((a,b)=>a.c.distanceToSquared(middle)-b.c.distanceToSquared(middle))[0];
  const subject=skin.localToWorld(central.c.clone()),normal=central.n.clone().transformDirection(skin.matrixWorld);
  const lateral=new T.Vector3(1,0,0).transformDirection(skin.matrixWorld);
  lateral.addScaledVector(normal,-lateral.dot(normal)).normalize();
  const up=normal.clone().cross(lateral).normalize(),objects=[];
  app.root.traverseVisible(o=>{if(o.isMesh&&o.material&&!o.userData.decal)objects.push(o);});
  const ray=new T.Raycaster(),width=box.getSize(V()).length()*.0254;
  // The ram-air scoop is only inches deep. An unrestricted distant camera
  // behind the moving flap would look through the rest of the aircraft.
  const maxRange=Math.min(ram?.30:.88,width*.95);
  findView:for(const scale of [1,.78,.58,.44,.32,.23,.17]) {
    for(const x of (ram?[-3,-1.7,-.65,.65]:[.55,-.55,1.3,-1.3,0]))for(const y of [.22,-.4,.72]){
      const direction=normal.clone().addScaledVector(lateral,x).addScaledVector(up,y).normalize();
      const range=maxRange*scale;
      ray.set(subject.clone().addScaledVector(direction,range),direction.clone().negate());ray.far=range+.001;
      if(ray.intersectObjects(objects,false)[0]?.object!==shell)continue;
      view={target:app.root.worldToLocal(subject.clone()).toArray(),direction:direction.toArray(),range};
      break findView;
    }
  }
  check(view,'no clear reverse camera line of sight to '+shellName);
  inspection.orbit.minDistance=.025;
  inspection.pose(view.target,view.direction,view.range);
  inspection.cam.fov=74;inspection.cam.updateProjectionMatrix();
  app.invalidate();
  return {skin:skin.name,poses,camera:view};
}

module.exports=async function hatchBackfaces({run,snap,app}){
  const clearance=require('./mesh-clearance.cjs');
  const records=[];
  const minDistance=await run('inspection.orbit.minDistance');
  try{
    await run(app+'.panels.reset(true).then(()=>true)');
    for(const [id,index,name] of [
      ['outflow-valve',0,'reverse-outflow-forward'],['outflow-valve',1,'reverse-outflow-aft'],
      ['apu-inlet',0,'reverse-apu'],['ram-air-left',0,'reverse-ram-left'],['ram-air-right',0,'reverse-ram-right']
    ]){
      const result=await run('('+checkLeaf.toString()+')('+app+','+JSON.stringify(id)+','+index+','+clearance.toString()+')');
      await snap(name);records.push({...result,screenshot:name+'.png'});
      await run(app+'.panels.set('+JSON.stringify(id)+',0,true).then(()=>true)');
    }
    return records;
  }finally{
    await run('inspection.orbit.minDistance='+minDistance+';'+app+'.panels.reset(true).then(()=>true)');
  }
};
