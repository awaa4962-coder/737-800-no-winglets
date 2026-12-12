const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');

const root=path.join(__dirname,'..'),dist=path.join(root,'dist');
const url=file=>pathToFileURL(path.join(dist,file)).href;
function portableURL(file,extra={}){
  let source=fs.readFileSync(path.join(dist,file),'utf8');
  for(const [key,target] of Object.entries({'three':url('vendor/three.module.js'),...extra}))
    source=source.replaceAll("from '"+key+"'","from "+JSON.stringify(target));
  return 'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
}
async function checkOrbit(T,install,tier){
  const scene=new T.Scene(),airframe=new T.Group(),camera=new T.PerspectiveCamera(50,1,.1,100);
  const alloy=new T.MeshStandardMaterial();scene.add(airframe);
  const moving=new T.Group();moving.userData.dynamicTransform=true;airframe.add(moving);
  for(let i=0;i<12;i++){
    const mesh=new T.Mesh(new T.SphereGeometry(.6,12,8),alloy);
    mesh.position.z=i*.3-2;(i===0?moving:airframe).add(mesh);
  }
  const batches=install(airframe,scene,tier);await batches.whenSettled();
  function frame(x){
    camera.position.set(x,3,7);camera.lookAt(0,0,0);camera.updateMatrixWorld();scene.updateMatrixWorld();
    scene.onBeforeRender(null,scene,camera);scene.onAfterRender();
  }
  frame(0);
  const counts=()=>({...scene.userData.batchMetrics}),initial=counts();
  for(let i=1;i<=24;i++)frame(i/24);
  const orbit=counts();
  for(let i=1;i<=24;i++){moving.rotation.z=i/24;frame(i/24);}
  const end=counts(),orbitIndexWrites=orbit.indexUploads-initial.indexUploads,orbitFaceFilters=orbit.faceFilters-initial.faceFilters;
  const movingVerticesRebaked=end.restPoseVertices-orbit.restPoseVertices,movingGpuMatrixFrames=end.rigidFallbacks-orbit.rigidFallbacks;
  assert.equal(orbitFaceFilters,tier==='software'?24:0);
  assert.equal(orbitIndexWrites,orbitFaceFilters);assert.equal(movingVerticesRebaked,0);assert.equal(movingGpuMatrixFrames,24);
  return {tier,orbitIndexWrites,orbitFaceFilters,movingVerticesRebaked,movingGpuMatrixFrames};
}
async function comparePicks(T,policy){
  const {createPartPicker}=await import(portableURL('picking-highlight.js',{'./workers/pool.js':url('workers/pool.js'),'./render-policy.js':policy}));
  const root=new T.Group(),alloy=new T.MeshStandardMaterial();
  const ball=new T.SphereGeometry(1,40,24);
  for(let i=0;i<4;i++){
    const branch=new T.Group();branch.position.set(i-1.5,0,0);
    const mesh=new T.Mesh(i%2?ball:ball.toNonIndexed(),alloy);
    mesh.position.z=i%2;branch.add(mesh);root.add(branch);
  }
  const picker=createPartPicker(root),ray=new T.Raycaster();await picker.ready;
  let rays=0,hits=0;
  for(let y=0;y<17;y++)for(let x=0;x<47;x++){
    ray.set(new T.Vector3(x*.13-3,y*.16-1.2,6),new T.Vector3(.04,.01,-1).normalize());
    const hit=picker.pick(ray),nearest=ray.intersectObjects(root.children,true)[0]?.object;
    assert.equal(hit,nearest);hits+=Boolean(hit);rays++;
  }
  return {rays,hits,nearestIdentityMatches:rays};
}
async function compareTasks(tasks){
  const cases=['brushed','cast','anodized','braid','foil','primer','prism','canvas','ribbed','carbon','conduit'].map(style=>['pbr',{style}]);
  cases.push(['tire',{width:1024,height:256,pixels:Uint8ClampedArray.from({length:1024*256*4},(_,k)=>k%251)}]);
  const position=Float32Array.from({length:18000},(_,k)=>Math.sin(k/31)),index=Uint16Array.from({length:6000},(_,i)=>(i*13)%6000);
  cases.push(['bvh',{position,index}],['bvh',{position,index:null}]);
  const output=[];
  for(const [kind,input] of cases){
    const first=tasks.runSync(kind,structuredClone(input));
    const second=await tasks.runJob(kind,structuredClone(input),true);
    const hash=createHash('sha256');let bytes=0;
    for(const key of Object.keys(first)){
      const a=Buffer.from(first[key].buffer),b=Buffer.from(second[key].buffer);
      assert.deepEqual(a,b);hash.update(a);bytes+=a.length;
    }
    output.push({task:kind,variant:input.style??(kind==='bvh'?(input.index?'indexed':'nonindexed'):'1024x256'),identical:true,bytes,sha256:hash.digest('hex')});
  }
  return output;
}
(async()=>{
  const T=await import(url('vendor/three.module.js'));
  const policy=portableURL('render-policy.js',{'./motion-shadow.js':portableURL('motion-shadow.js')});
  const {installAirframeBatches}=await import(portableURL('airframe-batches.js',{
    './motion-shadow.js':portableURL('motion-shadow.js'),'./workers/pool.js':url('workers/pool.js'),
    './workers/batch-lod.js':url('workers/batch-lod.js')}));
  const tasks=await import(url('workers/tasks.js'));
  const result={method:'Three.js Scene hooks with 12 opaque meshes, 24 orbit poses and 24 rigid rotation poses. Explicit policy tier. This is an algorithm test; no physical GPU timing is measured.',
    tiers:await Promise.all(['software','integrated','gpu'].map(tier=>checkOrbit(T,installAirframeBatches,tier))),parity:await compareTasks(tasks),rayParity:await comparePicks(T,policy)};
  const dest=path.join(root,'第六阶段验收','硬件分档.json');
  fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result.tiers));console.log(result.parity.length+' byte-for-byte task comparisons passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
