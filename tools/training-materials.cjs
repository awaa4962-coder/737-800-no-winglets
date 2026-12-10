const {installCameraProbe}=require('./inspection-views.cjs');

async function checkFinishes(){
  const T=await import('three'),{pbr}=await import('pbr-materials'),{batchStatic}=await import('landing-gear');
  const assert=(ok,text)=>{if(!ok)throw Error(text)};
  const kinds=['brushed','cast','black','red','blue','chrome','braid','conduit','primer','foil','canvas','rubber','carbon'];
  const sampled=new Map();
  function channelRange(texture,channel){
    assert(texture?.isTexture,'Expected procedural raster texture');
    const bitmap=texture.image;
    if(!sampled.has(bitmap)){
      let canvas=bitmap;
      if(typeof bitmap.getContext!=='function'){
        assert(bitmap instanceof ImageBitmap,'Unexpected source for generated texture');
        canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
        canvas.getContext('2d').drawImage(bitmap,0,0);
      }
      const pixels=canvas.getContext('2d').getImageData(0,0,bitmap.width,bitmap.height).data;
      const lo=[255,255,255],hi=[0,0,0];
      for(let i=0;i<pixels.length;i+=4)for(let j=0;j<3;j++){
        lo[j]=Math.min(lo[j],pixels[i+j]);hi[j]=Math.max(hi[j],pixels[i+j]);
      }
      sampled.set(bitmap,hi.map((v,j)=>v-lo[j]));
    }
    return sampled.get(bitmap)[channel];
  }
  for(const name of kinds){
    const m=pbr(name);
    assert(m===pbr(name)&&m.isMeshStandardMaterial,'Uncached or unlit finish '+name);
    for(const [slot,channel] of [['map',0],['roughnessMap',1],['bumpMap',0]]){
      const texture=m[slot];
      assert(channelRange(texture,channel)>2,'Uniform or empty '+name+' '+slot);
      assert([texture.image.width,texture.image.height].every(n=>n>=128&&n<=512),'Texture size '+name);
    }
    if(m.metalness>=.25)assert(m.userData.skyReflection,'Missing studio/hangar reflection '+name);
  }
  function validUV(mesh){
    const uv=mesh.geometry.attributes.uv,pos=mesh.geometry.attributes.position;
    assert(uv?.count===pos.count&&uv.itemSize===2,'No UV on '+(mesh.name||mesh.material.name));
    let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity;
    for(let i=0;i<uv.count;i+=Math.max(1,Math.floor(uv.count/80))){
      const u=uv.getX(i),v=uv.getY(i);
      assert(Number.isFinite(u)&&Number.isFinite(v),'Invalid mapped coordinate');
      u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,v);v1=Math.max(v1,v);
    }
    return u1>u0&&v1>v0;
  }
  // Mix a mapped CAD stamping without UVs and a standard primitive using one
  // finish. Every map slot independently needs to survive in the merged mesh.
  const batchSlots=['map','bumpMap','roughnessMap'];
  for(const slot of batchSlots){
    const mat=new T.MeshStandardMaterial({[slot]:pbr('cast')[slot]}),group=new T.Group();
    const blank=new T.PlaneGeometry(1,1);blank.deleteAttribute('uv');
    group.add(new T.Mesh(blank,mat),new T.Mesh(new T.BoxGeometry(1,1,1),mat));
    batchStatic(group);
    assert(group.children.length===1&&validUV(group.children[0]),'UV merge failed for '+slot);
    group.children[0].geometry.dispose();mat.dispose();
  }
  const scene=inspection.scene,attached=new Set(),streamers=[];
  let mappedMeshes=0;
  scene.traverse(o=>{
    if(o.name==='rff-streamer')streamers.push(o);
    if(!o.isMesh)return;
    for(const m of [].concat(o.material))if(m.userData.pbrKind){
      validUV(o);attached.add(m.userData.pbrKind);mappedMeshes++;
    }
  });
  assert(kinds.every(k=>attached.has(k)),'Missing installed maintenance finishes: '+kinds.filter(k=>!attached.has(k)));
  assert(streamers.length>=6,'Missing pitot/pin streamer pairs');
  scene.updateMatrixWorld(true);
  let faceCount=0,triangles=0;
  for(const owner of streamers){
    let firstNormal=null,print=null;
    for(const side of ['front','back']){
      const mesh=owner.getObjectByName('rff-'+side);
      assert(mesh?.userData.ribbonFace===side&&mesh.material.side===T.FrontSide,'Missing single-sided streamer '+side);
      if(print)assert(print===mesh.material.map,'Streamer reverse uses a different print');
      print=mesh.material.map;const geo=mesh.geometry,uv=geo.attributes.uv,pos=geo.attributes.position,ix=geo.index;
      const handedness=Math.sign(mesh.matrixWorld.determinant());
      const n=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
      for(let j=0;j<ix.count;j+=3){
        const i=ix.getX(j),k=ix.getX(j+1),l=ix.getX(j+2);
        const signed=(uv.getX(k)-uv.getX(i))*(uv.getY(l)-uv.getY(i))-(uv.getY(k)-uv.getY(i))*(uv.getX(l)-uv.getX(i));
        assert(signed*handedness>1e-7,'Mirrored/degenerate text UV on '+side);
        a.fromBufferAttribute(pos,i);b.fromBufferAttribute(pos,k);c.fromBufferAttribute(pos,l);
        n.add(b.sub(a).cross(c.sub(a)));triangles++;
      }
      n.normalize().transformDirection(mesh.matrixWorld);
      if(firstNormal)assert(firstNormal.dot(n)<-.98,'Both streamer faces point to the same side');else firstNormal=n;
      faceCount++;
    }
  }
  return {finishFamilies:kinds.length,uniqueCanvases:sampled.size,mappedMeshes,batchSlots,
    streamerPairs:streamers.length,printedFaces:faceCount,readableUVTriangles:triangles};
}

async function setFanCowlFault(){
  const root=inspection.scene;
  const press=id=>document.getElementById(id).click();
  let fault;
  // Use the application's own random quiz and instructor controls. Other two
  // assigned faults may vary; the physical fan cowl is the assertion target.
  for(let trial=0;trial<40&&!fault;trial++){
    press('quiz-start');
    root.traverseVisible(o=>{if(o.userData.trainingFault==='fan-cowl')fault=o;});
  }
  if(!fault)throw Error('Fan-cowl fault was not sampled');
  for(let i=0;i<3;i++){
    press('quiz-locate');
    if(document.querySelector('#walk-status').textContent.includes('低位检视'))return;
  }
  throw Error('Instructor did not move to the low latch inspection viewpoint');
}

async function checkLatchCamera(){
  const T=await import('three'),{scene,cam,renderer}=inspection;
  const proxy=scene.getObjectsByProperty('name','fan-cowl-door').find(n=>n.userData.trainingFault==='fan-cowl');
  const row=proxy?.getObjectByName('hartwell-latch-row');
  if(!row)throw Error('Unlatched cowl has no identifiable latch row');
  cam.updateMatrixWorld();scene.updateMatrixWorld();
  const bounds=new T.Box3().setFromObject(row,true),center=bounds.getCenter(new T.Vector3());
  const metres=cam.position.distanceTo(center),ndc=center.clone().project(cam);
  if(metres<1.8||metres>3.9||cam.zoom!==1||Math.abs(ndc.x)>.68||Math.abs(ndc.y)>.68)
    throw Error('Latch out of instructional framing '+[metres,ndc.x,ndc.y,cam.zoom]);
  const canvas=renderer.domElement,rect=canvas.getBoundingClientRect(),ray=new T.Raycaster(),meshes=[],latches=[];
  scene.traverseVisible(o=>{if(o.isMesh&&o.geometry&&o.material?.opacity!==0)meshes.push(o);});
  row.traverseVisible(o=>{if(o.isMesh)latches.push(o)});
  const aim=new T.Vector3(),aabb=new T.Box3();
  for(const latch of latches){
    const vertices=latch.geometry.attributes.position;
    for(let i=-1;i<30;i++){
      if(i<0)aabb.setFromObject(latch,true).getCenter(aim);
      else aim.fromBufferAttribute(vertices,Math.floor(vertices.count*i/30)).applyMatrix4(latch.matrixWorld);
      const p=aim.clone().project(cam),x=rect.left+rect.width*(1+p.x)/2,y=rect.top+rect.height*(1-p.y)/2;
      if(document.elementFromPoint(x,y)!==canvas)continue;
      ray.setFromCamera(p,cam);ray.far=metres+.9;
      if(!latches.includes(ray.intersectObjects(meshes,false)[0]?.object))continue;
      const engine=proxy.parent,engineBounds=new T.Box3().setFromObject(engine,true),ext=engineBounds.getSize(new T.Vector3());
      return {metresToLatches:metres,projectedLatch:[ndc.x,ndc.y],visibleLatchPixels:[x,y],
        engineLengthMetres:ext.x,hit:{x,y}};
    }
  }
  throw Error('Latch row is occluded from instructor camera');
}

async function highlightPass(){
  const T=await import('three'),{createPartPicker}=await import('picking-highlight');
  const {renderer:r,scene,cam}=inspection,mesh=scene.getObjectByName('radome'),picker=createPartPicker(mesh);
  const target=new T.WebGLRenderTarget(320,200),prior=r.getRenderTarget(),source=mesh.geometry,material=mesh.material;
  function frame(){
    r.setRenderTarget(target);r.render(scene,cam);
    const rgba=new Uint8Array(320*200*4);r.readRenderTargetPixels(target,0,0,320,200,rgba);return rgba;
  }
  const programs=()=>r.info.programs.map(x=>x.id);
  try{
    const base=frame(),before=programs();
    picker.mark(mesh);const selected=frame(),selectedKeys=programs();
    picker.mark(null);const restored=frame(),end=programs();
    const changes=selected.reduce((total,v,i)=>total+(v!==base[i]),0);
    const created=[...new Set([...selectedKeys,...end])].filter(id=>!before.includes(id));
    if(!changes||created.length||!restored.every((v,i)=>v===base[i])||mesh.material!==material||mesh.geometry!==source)
      throw Error('Selection render differs after clearing or required new GPU programs: '+JSON.stringify({changes,created}));
    return {changedChannels:changes,programsBefore:before.length,programsSelected:selectedKeys.length,programsCleared:end.length,newPrograms:created.length,restoredChannels:320*200*4};
  }finally{picker.mark(null);r.setRenderTarget(prior);target.dispose();}
}
module.exports=async function checkMaterials({call,run,ready,viewer}){
  const press=selector=>run('document.querySelector('+JSON.stringify(selector)+').click()');
  const frame=()=>run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
  await run('('+installCameraProbe.toString()+')()');await press('[data-photo=quarter]');await frame();
  const countHidden=()=>run("inspection.scene.getObjectsByProperty('name','fan-accessory-bay').map(group=>{let n=0;group.traverse(o=>{if(o.isMesh)n++});return n})");
  const empty=await countHidden();
  if(empty.length!==2||empty.some(Boolean))throw Error('Hidden fan accessories constructed before first opening');
  await press('[data-preset=parked]');await press('[data-cowl="1"]');await press('#fuel-open');await frame();
  const result=await run('('+checkFinishes.toString()+')()');
  await press('[data-preset=normal]');await frame();
  await press('[data-photo=quarter]');await frame();
  await run('inspection.pose([0,828,20],[-1,.09,.65],5.2)');await frame();
  result.highlight=await run('('+highlightPass.toString()+')()');
  await run('('+setFanCowlFault.toString()+')()');await frame();
  const {hit,...camera}=await run('('+checkLatchCamera.toString()+')()');
  for(const type of ['mousePressed','mouseReleased'])
    await call('Input.dispatchMouseEvent',{type,...hit,button:'left',clickCount:1});
  if(await run("Number(document.querySelector('#lesson-card [data-score]').dataset.score)")!==1)
    throw Error('Latch click did not score');
  await press('#walk-height');await press('#walk-height');
  if(!await run("document.querySelector('#walk-status').textContent.includes('0.95')"))throw Error('Regular crouch not restored');
  await call('Page.navigate',{url:viewer+'?environment=studio'});await ready();
  return {...result,unlatchedCowl:{...camera,awardedPoints:1}};
};
