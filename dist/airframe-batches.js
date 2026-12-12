import * as T from 'three';
import {submit} from './workers/pool.js';
import {batchLodURL} from './workers/batch-lod.js';
import {installMotionBatchShadow,warmMotionCaster} from './motion-shadow.js';

let wasm;
export async function warmGeometryKernel(load){
  if((typeof __AIRFRAME_RUST_LOD__==='undefined'||__AIRFRAME_RUST_LOD__)&&globalThis.WebAssembly&&globalThis.Worker){
    try{
      const url=await load.assetUrl('kernel/kernel-lod','application/wasm');
      const module=await WebAssembly.compile(await (await fetch(url)).arrayBuffer());
      // Probe cloning before dispatch. A blocked or incompatible optional
      // module must never cancel a queued JS reduction.
      wasm=structuredClone(module);
    }catch{wasm=null;}
  }
}

// Original nodes retain their geometry, names and local pivots for inspection,
// animation and ray casting. Render only compatible opaque surfaces together.
// Aliasing their draw material only during Three's public scene render hooks
// keeps camera layers, picking and secondary scene passes independent.
const suppressed = new T.MeshBasicMaterial({visible:false});
const v = new T.Vector3(), n = new T.Vector3(), normalMatrix = new T.Matrix3();
const relative = new T.Matrix4(), inst = new T.Matrix4();
const frustum = new T.Frustum(), projection = new T.Matrix4();
const eye=new T.Vector3(),towardCamera=new T.Vector3();

function primitive(node) {
  if (node.isLineSegments) return 'segments';
  if (node.isLineLoop) return 'loop';
  if (node.type === 'Line') return 'line';
  if (node.isMesh && !node.isSkinnedMesh && !node.isBatchedMesh && !node.morphTargetInfluences) return 'mesh';
  return null;
}
function compatible(node,kind) {
  const m=node.material,g=node.geometry;
  if (node.userData.transientLiner || !m || Array.isArray(m) || !m.visible || m.isShaderMaterial || !g?.attributes.position || g.distantRoof ||
      m.wireframe || g.drawRange.start || g.drawRange.count!==Infinity || node.onBeforeRender!==T.Object3D.prototype.onBeforeRender) return false;
  if (kind==='mesh' && (m.transparent || node.instanceColor || node.morphTexture || g.morphAttributes.position ||
      node.userData.shadowTriangles || node.count>96)) return false;
  if (node.isInstancedMesh && node.count===0) return false;
  // Dynamic projection and tangent-space assets use their own local coordinates.
  return !m.userData.paintRegion && !g.attributes.tangent && !g.attributes.skinIndex &&
    !Object.keys(g.attributes).some(k=>!['position','normal','uv','color','inspectionMask'].includes(k));
}
function* setupBucket(members,software) {
  const first=members[0], kind=primitive(first), geometry=new T.BufferGeometry();
  const shape=first.geometry.attributes,slots=[];
  let points=0,indices=0;
  for (const obj of members) {
    const g=obj.geometry,p=g.attributes.position,count=obj.isInstancedMesh?obj.count:1;
    const sourceCount=g.index?.count??p.count;
    const topology=primitive(obj);
    const indexCount=topology==='loop'?sourceCount*2:topology==='line'?Math.max(0,sourceCount-1)*2:sourceCount;
    slots.push({obj,start:points,offset:indices,indexCount,count,source:g,sourceIndex:g.index,indexVersion:g.index?.version,
      cached:new T.Matrix4(),matrixVersion:-1,valid:false});
    points+=p.count*count;indices+=indexCount*count;
  }
  for (const key of ['position','normal','uv','color']) {
    // A missing vec2 UV reads as (0,0) in an unbatched draw. Preserve that
    // default for uncharted pieces sharing a material with charted hardware.
    const attr=shape[key]||(key==='uv'&&members.find(o=>o.geometry.attributes.uv)?.geometry.attributes.uv);
    if(attr) geometry.setAttribute(key,new T.BufferAttribute(new Float32Array(points*attr.itemSize),attr.itemSize));
  }
  const Index=points>65535?Uint32Array:Uint16Array;
  geometry.setIndex(new T.BufferAttribute(new Index(indices),1));
  const proxy=kind==='mesh'?new T.Mesh(geometry,first.material):new T.LineSegments(geometry,first.material);
  proxy.name='Render batch';proxy.userData.renderBatch=true;
  proxy.frustumCulled=false;proxy.castShadow=members.some(o=>o.castShadow);proxy.receiveShadow=first.receiveShadow;
  proxy.renderOrder=first.renderOrder;proxy.matrixAutoUpdate=false;
  // Logical originals provide the authoritative hit geometry.
  proxy.raycast=()=>{};
  for(const slot of slots){
    yield;
    const {obj,start,count,source:g}=slot,p=g.attributes.position;
    for(const key of ['uv','color']){
      const dest=geometry.attributes[key],source=g.attributes[key];
      if(!dest||!source)continue;
      for(let j=0;j<count;j++)for(let i=0;i<p.count;i++){
        if(i&&!(i%4096))yield;
        const off=(start+j*p.count+i)*dest.itemSize;
        for(let c=0;c<dest.itemSize;c++)dest.array[off+c]=source.getComponent(i,c);
      }
    }
  }
  const faceFiltering=software&&kind==='mesh' && first.material.side!==T.DoubleSide &&
    !first.material.displacementMap && indices>=150;
  const batch={proxy,slots,indexCache:null,
    planes:faceFiltering?new Float32Array(indices/3*4):null,lastEye:new T.Vector3(Infinity,0,0)};
  if(software&&kind==='mesh'&&proxy.castShadow)installMotionBatchShadow(batch);
  return batch;
}
function* updateSlot(slot,geometry) {
  const {obj,source,start,count}=slot,p=source.attributes.position,normal=source.attributes.normal;
  const version=obj.instanceMatrix?.version??0;
  if(slot.valid && slot.cached.equals(obj.matrixWorld) && slot.matrixVersion===version)return false;
  slot.valid=true;slot.cached.copy(obj.matrixWorld);slot.matrixVersion=version;
  for(let j=0;j<count;j++){
    relative.copy(obj.matrixWorld);
    if(obj.isInstancedMesh){obj.getMatrixAt(j,inst);relative.multiply(inst);}
    normalMatrix.getNormalMatrix(relative);
    const m=relative.elements,nm=normalMatrix.elements,xyz=p.array,norm=normal?.array;
    const out=geometry.attributes.position.array,ns=geometry.attributes.normal?.array;
    const base=(start+j*p.count)*3;
    for(let k=0;k<xyz.length;k+=3){
      if(k&&!(k%12288))yield;
      const x=xyz[k],y=xyz[k+1],z=xyz[k+2],i=base+k;
      out[i]=m[0]*x+m[4]*y+m[8]*z+m[12];
      out[i+1]=m[1]*x+m[5]*y+m[9]*z+m[13];
      out[i+2]=m[2]*x+m[6]*y+m[10]*z+m[14];
      if(norm){
        const u=norm[k],v=norm[k+1],w=norm[k+2];
        const nx=nm[0]*u+nm[3]*v+nm[6]*w,ny=nm[1]*u+nm[4]*v+nm[7]*w,nz=nm[2]*u+nm[5]*v+nm[8]*w;
        const inv=1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1);
        ns[i]=nx*inv;ns[i+1]=ny*inv;ns[i+2]=nz*inv;
      }
    }
  }
  geometry.attributes.position.needsUpdate=true;
  if(normal)geometry.attributes.normal.needsUpdate=true;
  return true;
}
// Opaque, single-sided details have many repeated surfaces facing away from
// the eye (brake stacks, ferrules and rims). Cache their geometric face planes.
// The tolerance keeps edge-on triangles for the GPU. Shadow casters keep their
// full index buffer for the light's independent viewing direction.
function* cacheFacePlanes(batch){
  const indices=batch.staticIndices;
  const pos=batch.proxy.geometry.attributes.position.array,planes=batch.planes;
  for(let i=0,j=0;i<indices.length;i+=3,j+=4){
    if(i&&!(i%1536))yield;
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    const x=pos[a],y=pos[a+1],z=pos[a+2],ux=pos[b]-x,uy=pos[b+1]-y,uz=pos[b+2]-z;
    const vx=pos[c]-x,vy=pos[c+1]-y,vz=pos[c+2]-z;
    const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
    const length=Math.sqrt(nx*nx+ny*ny+nz*nz)||1;
    planes[j]=nx/length;planes[j+1]=ny/length;planes[j+2]=nz/length;
    planes[j+3]=-(nx*x+ny*y+nz*z)/length;
  }
}
function facingIndices(batch,cam){
  const g=batch.proxy.geometry,out=g.index.array,src=batch.staticIndices,p=batch.planes;
  const orthographic=cam.isOrthographicCamera,dir=orthographic?towardCamera:eye;
  const side=batch.proxy.material.side,sign=side===T.BackSide?-1:1;
  const x=dir.x*sign,y=dir.y*sign,z=dir.z*sign,w=orthographic?0:sign;
  let at=0;
  for(const seg of batch.segments)if(seg.visible){
    const end=seg.start+seg.count;
    for(let i=seg.start,j=i/3*4;i<end;i+=3,j+=4){
      if(side!==T.DoubleSide&&p[j]*x+p[j+1]*y+p[j+2]*z+p[j+3]*w<-.00006)continue;
      out[at++]=src[i];out[at++]=src[i+1];out[at++]=src[i+2];
    }
  }
  batch.filteredSide=side;
  uploadPrefix(g.index,at);g.setDrawRange(0,at);batch.lastEye.copy(dir);batch.ortho=orthographic;return at;
}
function uploadPrefix(attribute,count){
  if(!count)return;
  attribute.clearUpdateRanges();attribute.addUpdateRange(0,count);attribute.needsUpdate=true;
}
function writeIndices(array,at,slot){
  const {obj,source,start,count}=slot,idx=source.index,p=source.attributes.position;
  const size=idx?.count??p.count,point=i=>idx?idx.getX(i):i;
  for(let j=0;j<count;j++){
    const base=start+j*p.count;
    if(primitive(obj)==='line'||obj.isLineLoop){
      for(let i=1;i<size;i++){array[at++]=base+point(i-1);array[at++]=base+point(i);}
      // LINE_LOOP includes the closing edge, even when the first point
      // is not duplicated at the end of the source buffer.
      if(obj.isLineLoop&&size){array[at++]=base+point(size-1);array[at++]=base+point(0);}
    }else if(obj.isMesh && obj.matrixWorld.determinant()<0){
      for(let i=0;i<size;i+=3){array[at++]=base+point(i);array[at++]=base+point(i+2);array[at++]=base+point(i+1);}
    }else{for(let i=0;i<size;i++)array[at++]=base+point(i);}
  }
  return at;
}
// The two livery groups of the main barrel are independent native draws.
// In software, avoid transforming their back faces. The full index stays on
// the logical mesh for aperture picks, shadow cameras and geometry checks.
function filterBarrel(mesh,stats){
  const geometry=mesh.geometry,points=geometry.attributes.position,source=geometry.index.array;
  const inverse=new T.Matrix4(),eye=new T.Vector3(),groups=new Map();
  for(const group of geometry.groups){
    const {start,count}=group,planes=new Float32Array(count/3*4);
    const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
    for(let j=start,k=0;j<start+count;j+=3,k+=4){
      a.fromBufferAttribute(points,source[j]);b.fromBufferAttribute(points,source[j+1]).sub(a);
      c.fromBufferAttribute(points,source[j+2]).sub(a);b.cross(c).normalize();
      planes[k]=b.x;planes[k+1]=b.y;planes[k+2]=b.z;planes[k+3]=-b.dot(a);
    }
    groups.set(group,{start,count,planes,buffer:new T.BufferAttribute(new source.constructor(count),1),eye:new T.Vector3(Infinity,0,0)});
  }
  let original;
  mesh.onBeforeRender=(_renderer,_scene,camera,_geometry,material,group)=>{
    if(stats.geometryPolicy==='full'||stats.geometryPolicy.startsWith('hardware'))return;
    const p=groups.get(group);
    if(!p||!camera.isPerspectiveCamera||material.side!==T.FrontSide)return;
    inverse.copy(mesh.matrixWorld).invert();eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
    if(!p.eye.equals(eye)){
      let length=0;
      const n=p.planes,index=p.buffer.array;
      for(let j=p.start,k=0;j<p.start+p.count;j+=3,k+=4){
        if(n[k]*eye.x+n[k+1]*eye.y+n[k+2]*eye.z+n[k+3]<-.000005)continue;
        index[length++]=source[j];index[length++]=source[j+1];index[length++]=source[j+2];
      }
      p.length=length;uploadPrefix(p.buffer,length);p.eye.copy(eye);if(length)stats.skinIndexUploads++;
    }
    original=geometry.index;group.start=0;group.count=p.length;geometry.setIndex(p.buffer);
  };
  mesh.onAfterRender=(_renderer,_scene,_camera,_geometry,_material,group)=>{
    if(!original)return;
    const p=groups.get(group);
    group.start=p.start;group.count=p.count;geometry.setIndex(original);original=null;
  };
}
// Each rest-pose bucket has immutable cell-ordered indices. Native GPUs
// draw contiguous visible runs by offset, without rewriting the index when
// the camera moves. The software path additionally packs front-facing faces.
function* makeSegments(batch){
  const geo=batch.proxy.geometry,positions=geo.attributes.position,Index=geo.index.array.constructor;
  const tmp=new Index(geo.index.count),v=new T.Vector3(),segments=[];
  for(const slot of batch.slots){
    yield;yield* updateSlot(slot,geo);
    const end=writeIndices(tmp,0,slot),step=slot.obj.isMesh?3:2,cells=new Map();
    for(let i=0;i<end;i+=step){
      if(i&&!(i%(step*384)))yield;
      let key=0;
      if(end>900){
        let x=0,y=0,z=0;
        for(let j=0;j<step;j++){v.fromBufferAttribute(positions,tmp[i+j]);x+=v.x;y+=v.y;z+=v.z;}
        // Cell by triangle centroid, bound by the *whole* triangle.
        const pitch=step*1.2;
        key=Math.floor(x/pitch)+512*Math.floor(y/pitch)+262144*Math.floor(z/pitch);
      }
      let cell=cells.get(key);
      if(!cell){cell={slot,key,box:new T.Box3(),indices:[]};cells.set(key,cell);}
      for(let j=0;j<step;j++){
        const index=tmp[i+j];v.fromBufferAttribute(positions,index);cell.box.expandByPoint(v);cell.indices.push(index);
      }
    }
    segments.push(...cells.values());
  }
  segments.sort((a,b)=>a.slot.zone-b.slot.zone||a.box.min.x-b.box.min.x||a.box.min.z-b.box.min.z);
  const indices=new Index(tmp.length);
  let at=0;
  for(const s of segments){s.start=at;s.count=s.indices.length;indices.set(s.indices,at);at+=s.count;delete s.indices;}
  batch.segments=segments;batch.staticIndices=indices;
  batch.levels=[{indices,error:0}];
  if(batch.planes)yield* cacheFacePlanes(batch);
  for(const seg of segments){seg.lodStart=[seg.start];seg.lodCount=[seg.count];seg.lodOffset=[0];}
  batch.packed=geo.index; // The primary element buffer is the full-resolution atlas.
  batch.runs=[batch.proxy];
  batch.shadowIndex=new T.BufferAttribute(new Index(at),1);
  batch.shadowRange={start:0,count:0};
  const b=batch,proxy=b.proxy,oldBefore=proxy.onBeforeShadow,oldAfter=proxy.onAfterShadow;
  let priorIndex,priorRange;
  if(proxy.castShadow){
    const lightMatrix=new T.Matrix4(),prevLight=new T.Matrix4(),lightFrustum=new T.Frustum();
    let mask;
    proxy.onBeforeShadow=function(renderer,obj,camera,light,g,...rest){
      lightMatrix.multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse);
      if(mask!==b.indexCache||!prevLight.equals(lightMatrix)){
        lightFrustum.setFromProjectionMatrix(lightMatrix,T.WebGLCoordinateSystem,light.reversedDepth);
        let end=0;
        for(const seg of b.segments)if(seg.slot.on&&seg.slot.obj.castShadow&&(!seg.slot.obj.frustumCulled||lightFrustum.intersectsBox(seg.box))){
          b.shadowIndex.array.set(b.staticIndices.subarray(seg.start,seg.start+seg.count),end);
          end+=seg.count;
        }
        b.shadowRange.count=end;uploadPrefix(b.shadowIndex,end);
        prevLight.copy(lightMatrix);mask=b.indexCache;
      }
      priorIndex=g.index;priorRange=g.drawRange;
      g.setIndex(b.shadowIndex);g.drawRange=b.shadowRange;
      // The motion-shadow helper reads the caster membership of each rigid
      // slot. Main-view sections sharing this material may be non-casters.
      const mainMask=b.indexCache;b.indexCache=b.casterMask;
      try{oldBefore.call(this,renderer,obj,camera,light,g,...rest);if(g.index!==b.shadowIndex)b.motionIndex=g.index;}
      finally{b.indexCache=mainMask;}
    };
    proxy.onAfterShadow=function(renderer,obj,camera,light,g,...rest){
      oldAfter.call(this,renderer,obj,camera,light,g,...rest);
      g.setIndex(priorIndex);g.drawRange=priorRange;
    };
  }
}
const MAX_SPANS=3;
function spanProxy(batch,i){
  if(i>=MAX_SPANS)throw new RangeError("Batch span budget exceeded");
  if(i<batch.runs.length)return batch.runs[i];
  const base=batch.proxy,g=new T.BufferGeometry();
  for(const [key,a] of Object.entries(base.geometry.attributes))g.setAttribute(key,a);
  const p=base.isMesh?new T.Mesh(g,base.material):new T.LineSegments(g,base.material);
  p.frustumCulled=false;p.matrixAutoUpdate=false;p.receiveShadow=base.receiveShadow;
  p.renderOrder=base.renderOrder;p.raycast=base.raycast;p.userData.renderBatch=true;p.name=base.name;
  base.parent.add(p);batch.runs.push(p);return p;
}
const screenFrustum=new T.Frustum(),screenMatrix=new T.Matrix4(),fanEye=new T.Vector3(),fanDirection=new T.Vector3();
const inletSphere=new T.Sphere(),localInverse=new T.Matrix4(),discCenter=new T.Vector3();
// The opening bounds include the rolled inlet lip. Radius is used only for
// cadence; even an edge-on visible portal remains enabled.
function inletVisibility(fan,camera,height,forceOpen=false){
  fan.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);
  const scale=fan.matrixWorld.getMaxScaleOnAxis();
  discCenter.set(461,0,0).applyMatrix4(fan.matrixWorld);
  const radius=36*scale;
  const depth=-inletSphere.center.copy(discCenter).applyMatrix4(camera.matrixWorldInverse).z;
  const radiusPx=radius*.5*height*Math.abs(camera.projectionMatrix.elements[5])/
    (camera.isPerspectiveCamera?Math.max(camera.near,depth):1);
  const out=fan.userData.inletProjection??=( {visible:true,radiusPx:0} );
  out.radiusPx=radiusPx;out.visible=!!forceOpen;
  if(forceOpen)return out;
  for(let node=fan;node;node=node.parent)if(!node.visible)return out;
  camera.getWorldPosition(fanEye);localInverse.copy(fan.matrixWorld).invert();
  fanEye.applyMatrix4(localInverse);
  if(fanEye.x>=455&&fanEye.x<=618&&fanEye.y**2+fanEye.z**2<48**2){out.visible=true;return out;}
  screenMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  screenFrustum.setFromProjectionMatrix(screenMatrix,T.WebGLCoordinateSystem,camera.reversedDepth);
  inletSphere.set(discCenter,radius);
  if(!screenFrustum.intersectsSphere(inletSphere))return out;
  if(Math.abs(depth-camera.near)<radius){out.visible=true;return out;}
  if(camera.isOrthographicCamera){
    camera.getWorldDirection(fanDirection).transformDirection(localInverse);
    out.visible=fanDirection.x>=-.045;
  }else out.visible=fanEye.x<=466;
  return out;
}
export function installAirframeBatches(root,scene,tier='software') {
  const software=tier==='software',rest=new WeakMap();
  const stats={tier,restPoseVertices:0,rigidFallbacks:0,faceFilters:0,indexUploads:0,skinIndexUploads:0};
  scene.userData.batchMetrics=stats;
  // Keep a stationary atlas for rigid assemblies in their assembled pose.
  // A moving slot leaves the atlas; Three draws its original GPU matrix until
  // it returns to this pose. No per-frame vertex or normal baking is needed.
  function movingRoot(obj){for(let n=obj;n&&n!==root;n=n.parent)if(n.userData.dynamicTransform)return n;return null;}
  const registry=new Map(),restorable=[],cache=new Map(),formats=new WeakMap(),seen=new WeakSet(),legends=new Set();
  const groups=new Map(),dirty=new Set(),afterPaint=new Set(),changedObjects=new Map(),branches=new Map(),scopes=new WeakMap();
  const pendingLOD=new Set(),lodResults=new Map(),waiters=[];
  let membershipMs=0,preparationMs=0,blockedUntil=0,waitingFirstBind=false;
  let geometryPolicy='spatial',enabled=true,work=null,timer=0,lastWork=-Infinity,revision=0,painted=0,scan;
  Object.assign(stats,{publishedLOD0:0,publishedLOD1:0,lastCommitMs:0,lastDiscoveryMs:0,staleWorkerResults:0});
  Object.assign(stats,{geometryPolicy,spatialTriangles:0,outsideSlotTriangles:0,geometryWrites:0,uploadIndices:0});
  const batchGroup=new T.Group();batchGroup.name='Aircraft draw batches';scene.add(batchGroup);
  function mark(key,firstView=painted){
    if(key==null)return;
    const group=groups.get(key);
    if(group){group.version=++revision;group.firstView=Math.max(group.firstView||0,firstView);}
    if((group?.firstView||0)>painted){dirty.delete(key);afterPaint.add(key);}
    else dirty.add(key);
  }
  function keyFor(obj,record){
    const g=obj.geometry,m=obj.material;
    if(!compatible(obj,record.kind)||g.attributes.position.count*(obj.isInstancedMesh?obj.count:1)>28000)return null;
    let format=formats.get(g);
    if(!format){
      format=Object.keys(g.attributes).filter(k=>k!=='inspectionMask'&&!(k==='uv'&&g.attributes.uv.itemSize===2)).sort().map(k=>k+g.attributes[k].itemSize).join(',');
      formats.set(g,format);
    }
    return [record.scope,record.kind==='mesh'?'m':'l',m.id,obj.receiveShadow,obj.renderOrder,format].join('|');
  }
  function classify(obj,record,rebase=false,firstView=painted){
    if(obj.userData.inspectionHighlighted)return;
    const old=record.key,key=keyFor(obj,record);
    if(!rebase&&old===key&&record.material===obj.material&&record.geometry===obj.geometry&&record.index===obj.geometry?.index&&record.indexVersion===obj.geometry?.index?.version)return;
    record.key=key;record.material=obj.material;record.geometry=obj.geometry;record.index=obj.geometry?.index;record.indexVersion=record.index?.version;
    if(old!=null&&old!==key){groups.get(old)?.members.delete(obj);mark(old,firstView);}
    if(key!=null){
      if(!groups.has(key))groups.set(key,{members:new Set(),version:0});
      groups.get(key).members.add(obj);mark(key,firstView);
    }
  }
  function changed(obj,firstView=painted&&painted+1,measuredByScan=false){
    const r=registry.get(obj);
    if(!r||changedObjects.has(obj))return;
    const started=performance.now(),old=cache.get(r.key);
    if(r.key!=null&&(r.material!==obj.material||r.geometry!==obj.geometry||r.index!==obj.geometry?.index||r.indexVersion!==obj.geometry?.index?.version||old&&old.proxy.renderOrder!==obj.renderOrder)){
      if(old&&!old.suspended){
        old.suspended=true;
        for(const run of old.runs)run.visible=false;
      }
      mark(r.key,firstView);
    }
    changedObjects.set(obj,firstView);holdForOriginal(firstView);schedule();
    if(!measuredByScan)membershipMs+=performance.now()-started;
  }
  function register(branch,rebase=false){
    const started=performance.now();
    const firstView=painted&&painted+1;
    branches.set(branch,{rebase:!!(rebase||branches.get(branch)?.rebase),firstView});
    holdForOriginal(firstView);schedule();membershipMs+=performance.now()-started;
  }
  // Discovery itself can walk and update a large attached branch. Yield even
  // that preparation until the intact native scene has presented its first pose.
  function holdForOriginal(epoch){
    if(epoch<=painted||epoch<=blockedUntil)return;
    blockedUntil=epoch;scene.userData.lessonApp?.invalidate();
  }
  function forget(obj){
    const record=registry.get(obj);if(!record)return;
    if(record.key!=null){groups.get(record.key)?.members.delete(obj);mark(record.key);}
    registry.delete(obj);legends.delete(obj);changedObjects.delete(obj);rest.delete(obj);
  }
  function* discover(branch,rebase,base=false,firstView=painted){
    let attached=false,inherited='';
    for(let n=branch;n;n=n.parent)if(n===root){attached=true;break;}
    if(attached){
      for(let n=branch.parent;n;n=n.parent)if(n.userData.batchScope||scopes.get(n)){inherited=n.userData.batchScope||scopes.get(n);break;}
      if(!inherited&&!base)inherited=scopes.get(branch)||'added-'+(branch.isGroup?branch.id:branch.parent?.id);
      branch.updateWorldMatrix(true,true);
    }
    const stack=[[branch,inherited]];let count=0;
    while(stack.length){
      const [obj,scope]=stack.pop(),own=obj.userData.batchScope||scope;
      for(let i=obj.children.length-1;i>=0;i--)stack.push([obj.children[i],own]);
      if(++count%64===0)yield;
      if(!attached){forget(obj);continue;}
      if(!seen.has(obj)){
        seen.add(obj);scopes.set(obj,own);
        obj.addEventListener('childadded',e=>register(e.child));
        obj.addEventListener('childremoved',e=>register(e.child));
      }
      const existing=registry.get(obj);
      if(existing&&!rebase){classify(obj,existing,false,firstView);continue;}
      const kind=primitive(obj);
      if(!kind)continue;
      if(software&&obj.castShadow)warmMotionCaster(obj);
      if(obj.userData.inkHeight)legends.add(obj);
      const moving=movingRoot(obj);
      rest.set(obj,moving?{world:obj.matrixWorld.clone(),version:obj.instanceMatrix?.version??0,
        instances:obj.isInstancedMesh&&obj.userData.dynamicTransform?obj.instanceMatrix.array.slice():null}:null);
      let zone=0,portal=null;
      for(let n=obj;n&&n!==root;n=n.parent){
        if(n.userData.observationPorts)portal=n;
        if(n.userData.part||n===moving)zone=n.id;
      }
      const record=existing||{};Object.assign(record,{kind,zone,portal,scope:own});
      registry.set(obj,record);classify(obj,record,rebase,firstView);
    }
  }
  function atRest(obj,slot){
    const pose=rest.get(obj);
    if(!pose)return slot.cached.equals(obj.matrixWorld)&&(obj.instanceMatrix?.version??0)===slot.matrixVersion;
    if(!pose.world.equals(obj.matrixWorld)||!slot.cached.equals(obj.matrixWorld))return false;
    const version=obj.instanceMatrix?.version??0;
    if(pose.version===version)return true;
    if(!pose.instances||!pose.instances.every((v,i)=>v===obj.instanceMatrix.array[i]))return false;
    pose.version=version;slot.matrixVersion=version;return true;
  }
  if(software)root.traverse(mesh=>{if(mesh.userData.paintedBarrel)filterBarrel(mesh,stats);});
  for(const _ of discover(root,false,true)){}
  const roofs=[];
  root.traverse(obj=>{
    const fine=obj.geometry,level=fine?.distantRoof;
    if(!level)return;
    if(!fine.boundingSphere)fine.computeBoundingSphere();
    roofs.push({obj,fine,...level,far:false});
  });
  const roofCenter=new T.Vector3(),worldBox=new T.Box3(),portalBox=new T.Box3();
  const domainCenter=new T.Vector3();
  for(const obj of registry.keys())if(obj.userData.paintedBarrel){
    if(!obj.geometry.boundingBox)obj.geometry.computeBoundingBox();
    obj.geometry.boundingBox.getCenter(domainCenter).applyMatrix4(obj.matrixWorld);break;
  }
  const aperturePool=new WeakMap(),screenRect=new T.Vector4();
  const prevBefore=Object.hasOwn(scene,'onBeforeRender')?scene.onBeforeRender:null;
  const prevAfter=Object.hasOwn(scene,'onAfterRender')?scene.onAfterRender:null;
  function retire(id,b){
    b.retired=true;b.proxy.material.removeEventListener('dispose',b.dispose);
    // Three's geometry disposer releases the current index and all attached
    // attributes. Include inactive element buffers so replacing a material
    // retires both LODs, the software stream and the light-camera buffers.
    const g=b.proxy.geometry;
    for(const name of ['packed','alternate','softwareIndex','shadowIndex','motionIndex']){
      if(b[name]&&b[name]!==g.index)g.setAttribute(name,b[name]);
    }
    for(const mesh of b.runs||[b.proxy]){mesh.removeFromParent();mesh.geometry.dispose();}
    cache.delete(id);
  }
  function requestLOD(b){
    if(b.lodRequested||!b.proxy.isMesh||b.staticIndices.length<240||b.proxy.material.displacementMap)return;
    b.lodRequested=true;
    const version=b.version,live=()=>cache.get(b.key)===b&&groups.get(b.key)?.version===version;
    const g=b.proxy.geometry.attributes;
    const slots=b.slots.map(s=>({start:s.start,end:s.start+s.count*s.source.attributes.position.count}));
    const segments=new Uint32Array(b.segments.length*2);
    b.segments.forEach((s,i)=>{segments[2*i]=s.start;segments[2*i+1]=s.count;});
    pendingLOD.add(b);
    submit('batchLOD',{url:batchLodURL,wasm,positions:g.position.array,normals:g.normal?.array,
      uv:g.uv?.array,color:g.color?.array,colorSize:g.color?.itemSize,indices:b.staticIndices,slots,segments},
    {canContinue:live}).then(answer=>{
      if(answer.kernelFailed){wasm=null;stats.kernelFallbacks=(stats.kernelFallbacks||0)+1;}
      if(answer.arenaBytes){
        stats.kernelJobs=(stats.kernelJobs||0)+1;
        stats.largestArena=Math.max(stats.largestArena||0,answer.arenaBytes);
      }
      if(!live()||!answer.indices){if(!live())stats.staleWorkerResults++;pendingLOD.delete(b);notifyWaiters();return;}
      lodResults.set(b,()=>{
      if(!live()){stats.staleWorkerResults++;return;}
      for(let i=0;i<b.segments.length;i++){
        const seg=b.segments[i],j=i*6,q=answer.bounds;
        seg.lodStart[1]=answer.ranges[i*2];seg.lodCount[1]=answer.ranges[i*2+1];seg.lodOffset[1]=0;
        if(seg.lodCount[1]){
          seg.box.min.min(v.fromArray(q,j));seg.box.max.max(v.fromArray(q,j+3));
        }
      }
      b.lodUploadPending=true;b.offsetMask=b.altMask=null;b.levels[1]={indices:answer.indices,error:answer.error};stats.publishedLOD1++;
      lastWork=performance.now();scene.userData.lessonApp?.invalidate();
      });
      if(painted&&b.commitEpoch>=painted)holdForOriginal(b.commitEpoch+1);
      schedule();
    });
  }
  function* build(key){
    const group=groups.get(key),version=group?.version,old=cache.get(key);
    const members=group?[...group.members]:[],first=members[0];
    if(!first||members.length===1&&!(first.isMesh&&first.material.side!==T.DoubleSide&&
      (first.geometry.index?.count??first.geometry.attributes.position.count)>1800)){
      if(old)retire(key,old);if(!first)groups.delete(key);return;
    }
    // A section can restore and release a borrowed-attribute view between
    // two slices. Check the bucket generation before touching another slot.
    const live=()=>groups.get(key)===group&&group.version===version;
    function* steps(generator){
      while(live()){
        const step=generator.next();if(step.done)return step.value;
        yield;
      }
    }
    const b=yield* steps(setupBucket(members,software||geometryPolicy==='software'));
    if(!b)return;
    for(const slot of b.slots){
      const record=registry.get(slot.obj);if(!record)return;
      slot.zone=record.zone;slot.portal=record.portal;
    }
    yield* steps(makeSegments(b));
    if(groups.get(key)!==group||version!==group.version)return;
    const commitStarted=performance.now();
    if(old)retire(key,old);
    b.key=key;b.version=version;b.firstBinding=true;b.proxy.visible=false;b.commitEpoch=painted;cache.set(key,b);
    b.dispose=()=>{if(cache.get(key)===b){retire(key,b);mark(key);schedule();}};
    b.proxy.material.addEventListener('dispose',b.dispose);batchGroup.add(b.proxy);
    stats.restPoseVertices+=b.proxy.geometry.attributes.position.count;stats.publishedLOD0++;
    if(!software||geometryPolicy.startsWith('hardware'))requestLOD(b);
    if(software)b.prepareShadow?.();
    lastWork=performance.now();stats.lastCommitMs=lastWork-commitStarted;
  }
  function nextWork(){
    if(branches.size){const [branch,request]=branches.entries().next().value;branches.delete(branch);return discover(branch,request.rebase,false,request.firstView);}
    if(changedObjects.size){
      const [obj,firstView]=changedObjects.entries().next().value;changedObjects.delete(obj);
      const record=registry.get(obj);if(record)classify(obj,record,false,firstView);
      return;
    }
    if(dirty.size){const key=dirty.values().next().value;dirty.delete(key);return build(key);}
    if(painted&&lodResults.size){
      const [b,publish]=lodResults.entries().next().value;lodResults.delete(b);
      try{publish();}finally{pendingLOD.delete(b);}
    }
  }
  function hasWork(){return !!(work||dirty.size||branches.size||changedObjects.size||(painted&&lodResults.size));}
  function notifyWaiters(){
    if(hasWork()||afterPaint.size)return;
    for(let i=waiters.length-1;i>=0;i--)if(!waiters[i].lod||!pendingLOD.size)waiters.splice(i,1)[0].resolve();
  }
  function schedule(){if(!timer)timer=setTimeout(pump,0);}
  function pump(){
    timer=0;if(blockedUntil>painted)return;
    const start=performance.now(),before=stats.publishedLOD0;
    do{
      work??=nextWork();
      if(work&&work.next().done)work=null;
    }while(hasWork()&&performance.now()-start<4);
    stats.lastSliceMs=performance.now()-start;preparationMs+=stats.lastSliceMs;
    if(hasWork())schedule();
    if(painted&&(stats.publishedLOD0!==before||afterPaint.size))scene.userData.lessonApp?.invalidate();
    notifyWaiters();
  }
  function waitFor(lod){
    if(!hasWork()&&!afterPaint.size&&(!lod||!pendingLOD.size))return Promise.resolve();
    schedule();return new Promise(resolve=>waiters.push({lod,resolve}));
  }
  schedule();
  const vis=new Map(),portals=new Map(),unreadable=new Set(),runBounds=new T.Box3();
  function visible(node){
    if(node===root)return root.visible;
    if(!node||!node.visible)return false;
    if(!vis.has(node))vis.set(node,visible(node.parent));
    return vis.get(node);
  }
  function suppress(obj){
    restorable.push(obj,obj.material);obj.material=suppressed;
  }
  // All corners bound the projected convex box for parallel and perspective
  // projection. A box crossing the near plane returns an unbounded rectangle.
  function projectBox(box,out){
    const e=projection.elements;
    out.set(Infinity,Infinity,-Infinity,-Infinity);
    for(let i=0;i<8;i++){
      const x=i&1?box.max.x:box.min.x,y=i&2?box.max.y:box.min.y,z=i&4?box.max.z:box.min.z;
      const w=e[3]*x+e[7]*y+e[11]*z+e[15];
      if(w<=.001||e[2]*x+e[6]*y+e[10]*z+e[14]<-w)return out.set(-Infinity,-Infinity,Infinity,Infinity);
      const u=(e[0]*x+e[4]*y+e[8]*z+e[12])/w,v=(e[1]*x+e[5]*y+e[9]*z+e[13])/w;
      out.x=Math.min(out.x,u);out.y=Math.min(out.y,v);out.z=Math.max(out.z,u);out.w=Math.max(out.w,v);
    }
    return out;
  }
  function apertureOpen(node,bounds){
    if(!node)return true;
    if(!portals.has(node)){
      const ports=node.userData.observationPorts;
      let rects=aperturePool.get(node);
      if(!rects){rects=ports.map(()=>new T.Vector4());aperturePool.set(node,rects);}
      let count=0;worldBox.makeEmpty();
      for(const box of ports){
        portalBox.copy(box).applyMatrix4(node.matrixWorld);worldBox.union(portalBox);
        if(frustum.intersectsBox(portalBox))projectBox(portalBox,rects[count++]);
      }
      // Inside the cavity or intersecting the near plane, a ray need not
      // pass an aperture in front of the eye. Keep all candidate geometry.
      worldBox.expandByScalar(node.userData.portalDepth||2.5);
      portals.set(node,worldBox.containsPoint(eye)||worldBox.intersectsPlane(frustum.planes[5])?-1:count);
    }
    const count=portals.get(node);
    if(count<0)return true;
    if(!count)return false;
    const rects=aperturePool.get(node),s=projectBox(bounds,screenRect);
    for(let i=0;i<count;i++){
      const r=rects[i];
      if(s.x<=r.z+.002&&s.y<=r.w+.002&&s.z>=r.x-.002&&s.w>=r.y-.002)return true;
    }
    return false;
  }
  scene.onBeforeRender=function(renderer,s,camera,...args){
    (prevBefore||T.Scene.prototype.onBeforeRender).call(this,renderer,s,camera,...args);if(!enabled)return;
    const canvas=renderer?.domElement,height=+canvas?.dataset?.restPixelHeight||
      (canvas?.clientHeight||0)*Math.min(globalThis.devicePixelRatio||1,software?1:tier==='integrated'?1.5:2)||canvas?.height||828;
    const pixelsPerWorldUnit=.5*height*Math.abs(camera.projectionMatrix.elements[5]);
    const app=scene.userData.lessonApp,forceOpen=app?.nav?.separated||app?.engineSection?.active||app?.panels?.entries.some(p=>p.value>.001);
    vis.clear();portals.clear();stats.spatialTriangles=0;stats.outsideSlotTriangles=0;
    stats.maxSpans=stats.fullIndexBytes=stats.alternateIndexBytes=stats.coarseCPUBytes=stats.shadowIndexBytes=stats.overflowBuckets=0;
    // Binding notifications cover section/door transactions. Incrementally audit
    // unnotified clients as well; slot identity guards below always take effect now.
    const discoveryStart=performance.now();
    for(let i=0;i<48;i++){
      scan??=registry.entries();const entry=scan.next();
      if(entry.done){scan=null;break;}
      const [obj,r]=entry.value;
      if(!obj.userData.inspectionHighlighted&&(obj.material!==r.material||obj.geometry!==r.geometry||obj.geometry?.index!==r.index||obj.geometry?.index?.version!==r.indexVersion))changed(obj,painted+1,true);
    }
    stats.lastDiscoveryMs=performance.now()-discoveryStart;
    stats.lastBindingMs=membershipMs;membershipMs=0;
    for(const roof of roofs){
      const {obj,fine}=roof,scale=obj.matrixWorld.getMaxScaleOnAxis();
      roofCenter.copy(fine.boundingSphere.center).applyMatrix4(obj.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const distance=-roofCenter.z-fine.boundingSphere.radius*scale;
      const error=pixelsPerWorldUnit*scale*roof.maxError/(camera.isOrthographicCamera?1:Math.max(.001,distance));
      roof.far=distance>15&&error<(roof.far?.34:.27);
      if(roof.far)obj.geometry=roof.geometry;
    }
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection,T.WebGLCoordinateSystem,camera.reversedDepth);
    camera.getWorldPosition(eye);camera.getWorldDirection(towardCamera).negate();
    const cull=geometryPolicy!=='full',cpu=software&&geometryPolicy==='spatial'||geometryPolicy==='software';
    unreadable.clear();
    for(const obj of legends){
      if(!cull||!visible(obj)||!obj.material.visible||obj.userData.inspectionHighlighted)continue;
      const g=obj.geometry;if(!g.boundingSphere)g.computeBoundingSphere();
      const scale=obj.matrixWorld.getMaxScaleOnAxis();
      roofCenter.copy(g.boundingSphere.center).applyMatrix4(obj.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const distance=camera.isOrthographicCamera?1:Math.max(.001,-roofCenter.z-g.boundingSphere.radius*scale);
      if(obj.userData.inkHeight*scale*pixelsPerWorldUnit/distance<.68)unreadable.add(obj);
    }
    let invalidationMs=0;
    for(const b of cache.values()){
      if(b.suspended)continue;
      if(b.firstBinding&&blockedUntil>painted){
        // This bucket arrived after the previous render. Its sources are
        // still native; retain that representation through the new action.
        const t=performance.now();waitingFirstBind=true;
        invalidationMs+=performance.now()-t;continue;
      }
      const bucketStart=performance.now(),previousCharge=invalidationMs,restoreStart=restorable.length;
      const geo=b.proxy.geometry,slots=b.slots;
      let stateChanged=!b.indexCache,bindingChanged=b.firstBinding;

      const mask=b.mask??=new Uint8Array(slots.length);
      for(let i=0;i<slots.length;i++){
        const slot=slots[i],obj=slot.obj;
        let on=visible(obj)&&obj.material===b.proxy.material&&obj.material.visible&&!obj.userData.inspectionHighlighted&&
          obj.geometry===slot.source&&obj.geometry.index===slot.sourceIndex&&obj.geometry.index?.version===slot.indexVersion&&obj.renderOrder===b.proxy.renderOrder&&registry.get(obj)?.key===b.key;
        if(!on&&slot.on&&!obj.userData.inspectionHighlighted&&
            (obj.geometry!==slot.source||obj.material!==b.proxy.material||obj.geometry?.index!==slot.sourceIndex||
             obj.geometry?.index?.version!==slot.indexVersion||obj.renderOrder!==b.proxy.renderOrder)){
          changed(obj,painted+1,true);
          if(b.suspended){
            for(let j=restoreStart;j<restorable.length;j+=2)restorable[j].material=restorable[j+1];
            restorable.length=restoreStart;break;
          }
          bindingChanged=true;
        }
        if(on&&!atRest(obj,slot)){on=false;stats.rigidFallbacks++;}
        slot.originalOutside=on&&obj.frustumCulled&&!frustum.intersectsObject(obj);
        if(on)suppress(obj);
        slot.on=!!on;mask[i]=+on;if(!b.indexCache||mask[i]!==b.indexCache[i])stateChanged=true;
      }
      if(b.suspended){invalidationMs+=performance.now()-bucketStart;continue;}
      if(stateChanged||(!cpu&&b.previousCPU)){
        const start=bindingChanged?performance.now():0;
        let active=0;
        if(cpu){
          // Software drawing and its exact shadow each have a dedicated
          // element buffer. Do not also copy/upload a hardware-only atlas.
          for(const slot of slots)if(slot.on)active+=slot.count*slot.indexCount;
        }else{
          for(const seg of b.segments)if(seg.slot.on){
            seg.offset=active;b.packed.array.set(b.staticIndices.subarray(seg.start,seg.start+seg.count),active);active+=seg.count;
          }
          uploadPrefix(b.packed,active);
        }
        b.activeIndices=active;b.indexCache=mask.slice();
        if(b.proxy.castShadow)b.casterMask=b.indexCache.map((on,i)=>on&&Number(slots[i].obj.castShadow));
        if(active){stats.geometryWrites++;if(!cpu)stats.indexUploads++;}
        if(bindingChanged)invalidationMs+=performance.now()-start;
      }
      let runs=0,visibilityChanged=stateChanged||b.lastPolicy!==geometryPolicy,subsetChanged=false;
      let minDepth=Infinity;
      const d=camera.matrixWorldInverse.elements;
      for(const seg of b.segments){
        const slot=seg.slot;
        const inView=slot.on&&(!cull||!slot.obj.frustumCulled||frustum.intersectsBox(seg.box));
        const on=inView&&!unreadable.has(slot.obj)&&(!cull||
          (forceOpen||geometryPolicy==='hardware-open'||apertureOpen(slot.portal,seg.box)));
        if(seg.visible!==on){visibilityChanged=true;subsetChanged=true;}seg.visible=on;
        if(on&&b.proxy.isMesh){stats.spatialTriangles+=seg.count/3;if(slot.originalOutside)stats.outsideSlotTriangles+=seg.count/3;}
        if(inView&&!cpu&&camera.isPerspectiveCamera){
          const box=seg.box;
          const z=d[2]*(d[2]>0?box.max.x:box.min.x)+d[6]*(d[6]>0?box.max.y:box.min.y)+
            d[10]*(d[10]>0?box.max.z:box.min.z)+d[14];
          minDepth=Math.min(minDepth,-z);
        }
      }
      if(!cpu){
        const px=pixelsPerWorldUnit/(camera.isOrthographicCamera?1:Math.max(camera.near,minDepth));
        const level=cull&&b.levels.length>1&&b.levels[1].error*px<(b.lod?.75:.55)?1:0;
        b.lod=level;
        // Prepare the single alternate topology with its membership change,
        // independently of which level happens to be visible to this camera.
        // Ordinary level switches and orbits can then bind the resident data.
        if(b.levels?.length>1&&b.offsetMask!==b.indexCache){
          const measured=bindingChanged||b.lodUploadPending,t=measured?performance.now():0;
          const source=b.levels[1].indices;
          // Only a material with independently filtered labels/portals could
          // overflow the span limit. Reserve a full-sized fallback there.
          const capacity=slots.some(slot=>slot.portal||slot.obj.userData.inkHeight)?b.packed.count:source.length;
          b.alternate??=new T.BufferAttribute(new source.constructor(capacity),1);
          let offset=0;
          for(const seg of b.segments)if(seg.slot.on){
            const first=seg.lodStart[1],size=seg.lodCount[1];
            seg.lodOffset[1]=offset;
            b.alternate.array.set(source.subarray(first,first+size),offset);offset+=size;
          }
          uploadPrefix(b.alternate,offset);
          if(offset){stats.indexUploads++;stats.uploadIndices+=offset;}
          b.offsetMask=b.altMask=b.indexCache;b.altLevel=1;b.compacted=false;b.compactEnd=offset;
          if(measured)invalidationMs+=performance.now()-t;b.lodUploadPending=false;
        }
        const intervals=b.intervals??=[];
        let spans=0,start=0,end=0,skippedTriangles=0,bridgedTriangles=0,hardBefore=false,outsideBefore=0;
        const flush=()=>{
          if(end<=start)return;
          const span=intervals[spans]??=( {bounds:new T.Box3()} );
          span.start=start;span.end=end;span.bounds.copy(runBounds);span.hardBefore=hardBefore;span.outsideBefore=outsideBefore;spans++;
          runBounds.makeEmpty();start=end;
        };
        runBounds.makeEmpty();
        for(const seg of b.segments)if(seg.slot.on){
          const count=level?seg.lodCount[1]:seg.count;if(!count)continue;
          if(!seg.visible){
            if(frustum.intersectsBox(seg.box)){flush();skippedTriangles=Infinity;}
            else if(seg.slot.originalOutside)skippedTriangles+=count/3;
            continue;
          }
          const offset=level?seg.lodOffset[1]:seg.offset,gap=offset-end;
          if(end===start||gap>1800||skippedTriangles===Infinity){
            flush();start=offset;hardBefore=skippedTriangles===Infinity;outsideBefore=skippedTriangles;
          }
          else bridgedTriangles+=skippedTriangles;
          end=offset+count;skippedTriangles=0;runBounds.union(seg.box);
        }
        flush();
        // Eliminate the cheapest offscreen gaps first. A screen-visible gap
        // skipped by the portal or label policy is a hard interval boundary.
        while(spans>MAX_SPANS){
          let best=-1,min=Infinity;
          for(let i=1;i<spans;i++){
            const gap=intervals[i].start-intervals[i-1].end;
            if(!intervals[i].hardBefore&&gap<min){best=i;min=gap;}
          }
          if(best<0)break;
          const left=intervals[best-1],right=intervals[best];
          left.end=right.end;left.bounds.union(right.bounds);bridgedTriangles+=right.outsideBefore;
          for(let i=best;i<spans-1;i++)intervals[i]=intervals[i+1];
          intervals[--spans]=right;
        }
        const overflow=spans>MAX_SPANS;
        let buffer=b.packed;
        if(level||overflow){
          // A bucket owns at most ONE alternate element buffer. In a highly
          // fragmented frustum it holds just the visible prefix instead of
          // creating a draw object for each disjoint run. Portals stay exact.
          buffer=b.alternate??=new T.BufferAttribute(new b.packed.array.constructor(b.packed.count),1);
          const changedSubset=overflow&&subsetChanged;
          if(b.altMask!==b.indexCache||b.altLevel!==level||b.compacted!==overflow||changedSubset){
            const t=bindingChanged?performance.now():0;let at=0;
            const source=level?b.levels[1].indices:b.staticIndices;
            for(const seg of b.segments)if(overflow?seg.visible:seg.slot.on){
              const first=level?seg.lodStart[1]:seg.start,size=level?seg.lodCount[1]:seg.count;
              buffer.array.set(source.subarray(first,first+size),at);at+=size;
            }
            uploadPrefix(buffer,at);if(at){stats.indexUploads++;stats.uploadIndices+=at;}
            b.compactEnd=at;b.altMask=b.indexCache;b.altLevel=level;b.compacted=overflow;
            if(bindingChanged)invalidationMs+=performance.now()-t;
          }
        }
        if(overflow){
          const span=intervals[0];span.start=0;span.end=b.compactEnd;
          for(let i=1;i<spans;i++)span.bounds.union(intervals[i].bounds);
          spans=1;
        }else if(b.proxy.isMesh)stats.outsideSlotTriangles+=bridgedTriangles;
        for(let i=0;i<spans;i++){
          const span=intervals[i],proxy=spanProxy(b,i);
          proxy.geometry.setIndex(buffer);proxy.geometry.setDrawRange(span.start,span.end-span.start);
          span.bounds.getBoundingSphere(proxy.boundingSphere??=new T.Sphere());
          proxy.visible=true;runs++;
        }
        stats.maxSpans=Math.max(stats.maxSpans,runs);
        stats.fullIndexBytes+=b.packed.array.byteLength;
        stats.alternateIndexBytes+=b.alternate?.array.byteLength||0;
        stats.coarseCPUBytes+=b.levels?.[1]?.indices.byteLength||0;
        stats.shadowIndexBytes+=b.proxy.castShadow?b.shadowIndex.array.byteLength:0;
        stats.overflowBuckets+=Number(overflow);
      }
      else{
        const t=bindingChanged?performance.now():0;
        const g=geo;g.setIndex(b.softwareIndex??=new T.BufferAttribute(new b.packed.array.constructor(b.packed.count),1));
        if(visibilityChanged&&!b.planes){
          const dst=g.index.array;let at=0;
          for(const seg of b.segments)if(seg.visible){dst.set(b.staticIndices.subarray(seg.start,seg.start+seg.count),at);at+=seg.count;}
          uploadPrefix(g.index,at);g.setDrawRange(0,at);if(at){stats.indexUploads++;stats.uploadIndices+=at;}
        }
        if(b.planes&&(visibilityChanged||b.filteredSide!==b.proxy.material.side||b.ortho!==camera.isOrthographicCamera||!b.lastEye.equals(camera.isOrthographicCamera?towardCamera:eye))){
          const at=facingIndices(b,camera);if(at){stats.faceFilters++;stats.indexUploads++;stats.uploadIndices+=at;}
        }
        runs=g.drawRange.count>0?1:0;if(runs)b.proxy.visible=true;
        if(bindingChanged)invalidationMs+=performance.now()-t;
      }
      for(let i=runs;i<b.runs.length;i++)b.runs[i].visible=false;
      if(!runs&&b.proxy.castShadow&&b.activeIndices){
        b.proxy.visible=true;geo.setDrawRange(0,0);
      }
      if(b.firstBinding)invalidationMs=previousCharge+performance.now()-bucketStart;
      b.lastPolicy=geometryPolicy;b.previousCPU=cpu;b.firstBinding=false;
    }
    stats.lastInvalidationMs=invalidationMs;
    for(const obj of unreadable)if(obj.material!==suppressed)suppress(obj);
  };
  scene.onAfterRender=function(...args){
    for(let i=0;i<restorable.length;i+=2)restorable[i].material=restorable[i+1];
    for(const {obj,fine} of roofs)obj.geometry=fine;
    const handoffStart=performance.now();painted++;
    if(waitingFirstBind){waitingFirstBind=false;scene.userData.lessonApp?.invalidate();}
    if(afterPaint.size){
      for(const key of afterPaint)dirty.add(key);
      afterPaint.clear();schedule();
    }
    if(blockedUntil&&painted>=blockedUntil||painted===1&&lodResults.size){blockedUntil=0;if(hasWork())schedule();}
    stats.firstFrameMembershipMs=stats.lastBindingMs+stats.lastDiscoveryMs+stats.lastInvalidationMs+(performance.now()-handoffStart);
    stats.betweenFramePreparationMs=preparationMs;preparationMs=0;
    restorable.length=0;(prevAfter||T.Scene.prototype.onAfterRender).call(this,...args);
  };

  return {register,changed,inletVisibility,domainCenter,entries:()=>cache,
    readyLOD0:()=>waitFor(false),whenSettled:()=>waitFor(true),
    get busy(){return !!(hasWork()||afterPaint.size||pendingLOD.size);},recentWork:()=>performance.now()-lastWork<20,
    setEnabled(value){enabled=!!value;batchGroup.visible=enabled;},
    setGeometryPolicy(mode){
      geometryPolicy=mode;stats.geometryPolicy=mode;
      if(mode.startsWith('hardware'))for(const b of cache.values())requestLOD(b);
    }};
}
