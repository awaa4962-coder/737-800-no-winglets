const meshClearance=require('./mesh-clearance.cjs');

function inspectFuselage(intersections){
  const {app,T}=window.phase11;
  const assert=(ok,msg)=>{if(!ok)throw Error('Fuselage density: '+msg);};
  const root=app.root,body=app.assemblies.find(a=>a.id==='airframe').group;
  const tail=app.assemblies.find(a=>a.id==='tail').group,barrel=body.children[0];
  root.updateWorldMatrix(true,true);
  const {tree,triangles,clearance}=intersections(T,root);
  const one=name=>{
    const node=root.getObjectByName(name);
    assert(node?.isMesh&&node.geometry.index?.count>=24&&node.material.side===T.FrontSide&&!node.material.transparent,'missing opaque solid '+name);
    return node;
  };
  let hardware=0,rawTriangles=0;
  root.traverse(m=>{
    if(!m.userData.fuselageDetail)return;
    assert(m.material.side===T.FrontSide&&!m.material.transparent&&m.isMesh,'non-solid detail '+m.name);
    hardware++;rawTriangles+=m.geometry.index.count/3;
  });
  const ray=new T.Raycaster();ray.layers.enableAll();
  function sideHit(x,y,side,objects){
    ray.set(new T.Vector3(x,y,side*160).applyMatrix4(root.matrixWorld),new T.Vector3(0,0,-side).transformDirection(root.matrixWorld));
    return ray.intersectObjects(objects,false)[0];
  }
  function cadZ(hit){
    assert(hit,'missing skin for comparison ray');
    return root.worldToLocal(hit.point.clone()).z;
  }
  const staticPorts=[],reliefDepth=[],poses=[];
  const meshes=[];root.traverseVisible(m=>{if(m.isMesh&&!m.userData.renderBatch)meshes.push(m);});
  const grille=one('ram-exhaust-grille-1');
  grille.geometry.computeBoundingBox();
  const grilleCenter=grille.geometry.boundingBox.getCenter(new T.Vector3());
  const grilleOffset=[-.36,-.32,.87];
  const eye=grille.localToWorld(grilleCenter.clone()).add(new T.Vector3(...grilleOffset));
  for(const u of [-9,0,9])for(const v of [-1.6,0,1.6]){
    const p=grille.localToWorld(grilleCenter.clone().add(new T.Vector3(u,v,0)));
    ray.set(eye,p.sub(eye).normalize());
    assert(ray.intersectObjects(meshes,false)[0]?.object===grille,'wing or nacelle hides grille from the acceptance camera');
  }
  for(const side of [-1,1]){
    for(const [i,[x,y]] of [[70,790],[203.3,818.8]].entries()){
      const m=one('forward-static-'+side+'-'+i);
      assert(m.userData.inspectId==='static-port'&&sideHit(x,y,side,[barrel,m])?.object===m,'unpickable static port '+[x,y,side]);
      staticPorts.push([x,y,side]);
    }
    const existing=body.children.filter(o=>o.isMesh&&o.userData.inspectId==='static-port');
    const original=sideHit(215,819,side,[barrel,...existing]);
    assert(original?.object.userData.inspectId==='static-port','existing central static port hidden');
    staticPorts.push([214,819,side]);
    for(let i=0;i<2;i++){
      const latch=one('radome-latch-'+side+'-'+i);
      let node=latch;while(node&&node.name!=='radome-hinge')node=node.parent;
      assert(node,'radome latch does not move with leaf');
    }
    for(const id of ['ram-exhaust-grille-','fairing-access-catches-','fin-actuator-access-'])one(id+side);
  }
  for(const id of ['oxygen-blowout-disc','ice-detector','forward-ground-service-fittings','belly-navigation-antennas',
    'crown-navigation-antennas','forward-heated-drain-mast','aft-heated-drain-mast','aft-alternate-static',
    'apu-oil-cooler-outlet','tailcone-access-hardware','negative-pressure-relief-door'])one(id);
  assert(sideHit(94,779,-1,[one('oxygen-blowout-disc'),barrel])?.object.name==='oxygen-blowout-disc','oxygen disc obscured');
  for(const [suffix,x,y,w] of [['upper',1184,798.8,7.4],['lower',1186,783.1,6.1]]){
    const valve=one('positive-relief-'+suffix);
    const bowl=sideHit(x-.8,y,-1,[barrel,valve]);
    assert(bowl?.object===valve,'hull still caps positive relief '+suffix);
    const outer=(cadZ(sideHit(x-w*.7,y,-1,[barrel]))+cadZ(sideHit(x+w*.7,y,-1,[barrel])))/2;
    const depth=cadZ(bowl)-outer,coreX=x+w*.155,plug=cadZ(sideHit(coreX,y,-1,[valve]));
    const h=suffix==='upper'?2.9:1.4;
    const floorAtCore=(cadZ(sideHit(coreX,y-h*.33,-1,[valve]))+cadZ(sideHit(coreX,y+h*.33,-1,[valve])))*.5;
    assert(depth>.45&&depth<2.6&&plug<floorAtCore-.2,'shallow relief well or hidden poppet '+[suffix,depth,floorAtCore-plug]);
    reliefDepth.push({valve:suffix,depthIn:+depth.toFixed(3),poppetProudIn:+(floorAtCore-plug).toFixed(3)});
  }
  const trims=tail.getObjectsByProperty('name','stabilizer-trim');
  assert(trims.length===2,'stabilizer pivot count');
  const seals=['trim-seal-port','trim-seal-starboard'].map(id=>one(id));
  const trees=seals.map(s=>tree(triangles(s)));
  try{
    for(const setting of [-1,0,1]){
      app.surfaces.set('trim',setting);app.surfaces.update(20);root.updateWorldMatrix(true,true);
      for(const obstacle of trees)clearance(trims,obstacle,'Trim slot at '+setting);
      const degrees=T.MathUtils.radToDeg(trims[0].rotation.z);
      assert(Math.abs(degrees-setting*(setting<0?4:10))<.001,'trim did not reach required incidence');
      poses.push(+degrees.toFixed(2));
    }
  }finally{app.surfaces.set('trim',0);app.surfaces.update(20);root.updateWorldMatrix(true,true);app.invalidate();}
  return {hardware,rawTriangles,forwardStaticPorts:staticPorts,radomeLatches:4,reliefDepth,trimIncidenceDeg:poses,trimIntersections:0,
    grilleCamera:{center:grilleCenter.toArray(),offset:grilleOffset,unobstructedSamples:9}};
}

async function inspectPaint(app){
  const labels=new Set(),tileOwners=[];
  try{
    let trim;
    for(const [x,y,side] of [[70,790,1],[94,779,-1],[1283,879,1]]){
      const tile=await app.inspectPaint(x,y,side,{probe:true});
      if(!tile)throw Error('Expected committed chart at '+[x,y,side]);
      if(tile.region.side!==side||!tile.region.probe||tile.region.epoch!==app.paintChart.state.epoch)
        throw Error('Diagnostic text belongs to a stale chart at '+[x,y,side]);
      tileOwners.push(tile.region.side);
      for(const {word} of tile.region.labels)labels.add(word);
      if(x===1283)trim=tile;
    }
    for(const id of ['DO NOT PAINT','KEEP CLEAN','OXYGEN','STAB TRIM'])
      if(!labels.has(id))throw Error('Missing high-resolution marking '+id);
    // Read the real committed texture, using the transform recorded by fillText
    // in the worker. The green ticks are immediately below this label.
    const {chart,region}=trim,m=region.labels.find(l=>l.word==='STAB TRIM');
    const read=document.createElement('canvas');read.width=chart.width;read.height=chart.height;
    const c=read.getContext('2d');c.drawImage(chart,0,0);
    const pixels=c.getImageData(Math.floor(m.x+2*m.sx),Math.floor(m.y+4*m.sy),Math.ceil(12*m.sx),Math.ceil(20*m.sy)).data;
    let green=0;
    for(let i=0;i<pixels.length;i+=4)if(pixels[i+1]>pixels[i]*1.55&&pixels[i+1]>pixels[i+2]*1.22)green++;
    if(green<8)throw Error('No rendered green STAB TRIM tick marks in the close-up crop: '+green);
    return {greenScalePixels:green,staticStencils:true,oxygenMarking:true,tileOwners,labels:[...labels]};
  }finally{await app.inspectPaint(0,0,0);}
}
module.exports=async function({run,pose,shot}){
  const result=await run('('+inspectFuselage.toString()+')('+meshClearance.toString()+')');
  result.paint=await run('('+inspectPaint.toString()+')(phase11.app)');
  for(const [id,at,delta,fov] of [
    ['nose-radome-static', [59,813,46],[-3.05,-.25,5.8],47],
    ['nose-oxygen-disc',[94,780,-48],[-.55,-.60,-1.20],41],
    ['forward-static-ports',[207,819,70],[.38,.22,1.48],42],
    ['belly-antenna-array',[344,748.3,0],[.13,-1.05,.62],56],
    ['belly-fairing-exhaust',result.grilleCamera.center,result.grilleCamera.offset,42],
    ['tail-trim-brush-scale',[1284,870,40],[-1.12,.24,2.04],47],
    ['tail-pressure-relief',[1185,792,-46],[.24,-.67,-1.18],43]
  ]){await pose(at,delta,fov);await shot(id);}
  return result;
};
module.exports.inspectPaint=inspectPaint;
