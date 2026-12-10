import * as T from 'three';
import {installMotionBatchShadow} from './render-policy.js';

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
  if (!m || Array.isArray(m) || !m.visible || m.isShaderMaterial || !g?.attributes.position || g.distantRoof ||
      m.wireframe || g.drawRange.start || g.drawRange.count!==Infinity || node.onBeforeRender!==T.Object3D.prototype.onBeforeRender) return false;
  if (kind==='mesh' && (m.transparent || node.instanceColor || node.morphTexture || g.morphAttributes.position ||
      node.userData.shadowTriangles || node.count>96)) return false;
  if (node.isInstancedMesh && node.count===0) return false;
  // Dynamic projection and tangent-space assets use their own local coordinates.
  return !m.userData.paintRegion && !g.attributes.tangent && !g.attributes.skinIndex &&
    !Object.keys(g.attributes).some(k=>!['position','normal','uv','color','inspectionMask'].includes(k));
}
function setupBucket(members,software) {
  const first=members[0], kind=primitive(first), geometry=new T.BufferGeometry();
  const shape=first.geometry.attributes,slots=[];
  let points=0,indices=0;
  for (const obj of members) {
    const g=obj.geometry,p=g.attributes.position,count=obj.isInstancedMesh?obj.count:1;
    const sourceCount=g.index?.count??p.count;
    const topology=primitive(obj);
    const indexCount=topology==='loop'?sourceCount*2:topology==='line'?Math.max(0,sourceCount-1)*2:sourceCount;
    slots.push({obj,start:points,offset:indices,indexCount,count,source:g,indexVersion:g.index?.version,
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
    const {obj,start,count}=slot,g=obj.geometry,p=g.attributes.position;
    for(const key of ['uv','color']){
      const dest=geometry.attributes[key],source=g.attributes[key];
      if(!dest||!source)continue;
      for(let j=0;j<count;j++)for(let i=0;i<p.count;i++){
        const off=(start+j*p.count+i)*dest.itemSize;
        for(let c=0;c<dest.itemSize;c++)dest.array[off+c]=source.getComponent(i,c);
      }
    }
  }
  const faceFiltering=software&&kind==='mesh' && first.material.side!==T.DoubleSide &&
    !first.material.displacementMap && indices>=150;
  const batch={proxy,slots,indexCache:null,baseIndices:faceFiltering?new Index(indices):null,
    planes:faceFiltering?new Float32Array(indices/3*4):null,lastEye:new T.Vector3(Infinity,0,0)};
  if(software&&kind==='mesh'&&proxy.castShadow)installMotionBatchShadow(batch);
  return batch;
}
function updateSlot(slot,geometry) {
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
function cacheFacePlanes(batch,indices,count){
  const pos=batch.proxy.geometry.attributes.position.array,planes=batch.planes;
  const sign=batch.proxy.material.side===T.BackSide?-1:1;
  for(let i=0,j=0;i<count;i+=3,j+=4){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    const x=pos[a],y=pos[a+1],z=pos[a+2],ux=pos[b]-x,uy=pos[b+1]-y,uz=pos[b+2]-z;
    const vx=pos[c]-x,vy=pos[c+1]-y,vz=pos[c+2]-z;
    const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
    // Inside liners use Three's back-face material and should only submit
    // triangles facing into the cabin. Mirror the cached plane normal once.
    const length=(Math.sqrt(nx*nx+ny*ny+nz*nz)||1)*sign;
    planes[j]=nx/length;planes[j+1]=ny/length;planes[j+2]=nz/length;
    planes[j+3]=-(nx*x+ny*y+nz*z)/length;
  }
  batch.total=count;
}
function facingIndices(batch,cam){
  const g=batch.proxy.geometry,out=g.index.array,src=batch.baseIndices,p=batch.planes;
  const orthographic=cam.isOrthographicCamera,dir=orthographic?towardCamera:eye;
  let at=0;
  for(let i=0,j=0;i<batch.total;i+=3,j+=4){
    if(p[j]*dir.x+p[j+1]*dir.y+p[j+2]*dir.z+(orthographic?0:p[j+3])<-.00006)continue;
    out[at++]=src[i];out[at++]=src[i+1];out[at++]=src[i+2];
  }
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
function makeSegments(batch){
  const geo=batch.proxy.geometry,positions=geo.attributes.position,Index=geo.index.array.constructor;
  const tmp=new Index(geo.index.count),v=new T.Vector3(),segments=[];
  for(const slot of batch.slots){
    updateSlot(slot,geo);
    const end=writeIndices(tmp,0,slot),step=slot.obj.isMesh?3:2,cells=new Map();
    for(let i=0;i<end;i+=step){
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
// A local surface-error hierarchy, independent of observer direction. Each
// collapse is between original vertices in the same connected component.
// At an open edge its in-plane normal is an extra constraint: planar face
// interiors can simplify freely, but thin rims and silhouettes stay put.
const lodPitch=.31,lodTolerance=.013;
function prepareLevels(b){
  const g=b.proxy.geometry,p=g.attributes.position.array,norm=g.attributes.normal?.array;
  const uv=g.attributes.uv?.array,color=g.attributes.color,src=b.staticIndices,Index=src.constructor;
  b.levels=[{indices:src,error:0}];
  for(const s of b.segments){s.lodStart=[s.start];s.lodCount=[s.count];s.lodOffset=[0];}
  if(!b.proxy.isMesh||src.length<240||b.proxy.material.displacementMap)return;
  const size=p.length/3,parent=Int32Array.from({length:size},(_,i)=>i),boundary=new Map(),edges=new Map();
  const component=i=>{while(i!==parent[i]){parent[i]=parent[parent[i]];i=parent[i];}return i;};
  function edge(a,j,k){
    const key=Math.min(a,j)*size+Math.max(a,j);
    if(edges.has(key)){edges.set(key,null);return;}
    edges.set(key,[a,j,k]);
  }
  for(let i=0;i<src.length;i+=3){
    const a=src[i],j=src[i+1],k=src[i+2],h=component(a);
    parent[component(j)]=h;parent[component(k)]=h;
    edge(a,j,k);edge(j,k,a);edge(k,a,j);
  }
  for(const e of edges.values())if(e){
    const [a,j,k]=e,u=a*3,v=j*3,w=k*3;
    const x=p[v]-p[u],y=p[v+1]-p[u+1],z=p[v+2]-p[u+2];
    const sx=p[w]-p[u],sy=p[w+1]-p[u+1],sz=p[w+2]-p[u+2];
    const along=(x*sx+y*sy+z*sz)/(x*x+y*y+z*z||1);
    const nx=sx-along*x,ny=sy-along*y,nz=sz-along*z,len=Math.hypot(nx,ny,nz)||1;
    for(const h of [a,j]){
      if(!boundary.has(h))boundary.set(h,[]);
      boundary.get(h).push(nx/len,ny/len,nz/len);
    }
  }
  edges.clear();
  // Match duplicate boundary positions as a group. Each UV chart keeps its
  // own original representative at the common point, even at a hard rim.
  const seam=new Array(size),seamsBySlot=new Map();
  for(const slot of b.slots){
    const duplicates=new Map(),groups=[],last=slot.start+slot.count*slot.source.attributes.position.count;
    for(let i=slot.start;i<last;i++)if(boundary.has(i)){
      const key=p[i*3]+','+p[i*3+1]+','+p[i*3+2],prior=duplicates.get(key);
      if(prior===undefined)duplicates.set(key,i);
      else if(typeof prior==='number'){
        const group=[prior,i];duplicates.set(key,group);groups.push(group);seam[prior]=seam[i]=group;
      }else{prior.push(i);seam[i]=prior;}
    }
    seamsBySlot.set(slot,groups);
  }
  function edgeError(i,dx,dy,dz){
    const n=boundary.get(i);let error=0;
    if(n)for(let k=0;k<n.length;k+=3)error=Math.max(error,Math.abs(n[k]*dx+n[k+1]*dy+n[k+2]*dz));
    return error;
  }
  function lossAt(v,h,dx,dy,dz,d2){
    const k=v*3,j=h*3;
    if(component(v)!==component(h)||boundary.has(v)!==boundary.has(h))return Infinity;
    if(norm&&norm[k]*norm[j]+norm[k+1]*norm[j+1]+norm[k+2]*norm[j+2]<.72)return Infinity;
    if(uv&&(Math.abs(uv[v*2]-uv[h*2])>.38||Math.abs(uv[v*2+1]-uv[h*2+1])>.38))return Infinity;
    if(color&&(Math.abs(color.getX(v)-color.getX(h))>.03||Math.abs(color.getY(v)-color.getY(h))>.03||Math.abs(color.getZ(v)-color.getZ(h))>.03))return Infinity;
    return norm?Math.max(Math.abs(norm[k]*dx+norm[k+1]*dy+norm[k+2]*dz),
      Math.abs(norm[j]*dx+norm[j+1]*dy+norm[j+2]*dz),edgeError(v,dx,dy,dz),edgeError(h,dx,dy,dz)):Math.sqrt(d2);
  }
  const remap=new Int32Array(size);
  {
    const pitch=lodPitch,tolerance=lodTolerance;
    const reduced=new Index(src.length);let length=0,maxError=0;
    const cellKey=k=>Math.floor(p[k]/pitch)+32768*Math.floor(p[k+1]/pitch)+1073741824*Math.floor(p[k+2]/pitch);
    for(const slot of b.slots){
      const seamGrid=new Map(),grid=new Map(),first=slot.start,last=first+slot.count*slot.source.attributes.position.count;
      for(const group of seamsBySlot.get(slot)){
        const k=group[0]*3,key=cellKey(k);
        let anchors=seamGrid.get(key);if(!anchors){anchors=[];seamGrid.set(key,anchors);}
        let matched=false;
        for(const prior of anchors){
          if(group.length!==prior.length)continue;
          const j=prior[0]*3,dx=p[k]-p[j],dy=p[k+1]-p[j+1],dz=p[k+2]-p[j+2],d2=dx*dx+dy*dy+dz*dz;
          if(d2>pitch*pitch)continue;
          const picked=[];let error=0;
          for(const v of group){
            let best=Infinity,anchor;
            for(const h of prior)if(!picked.includes(h)){
              const d=lossAt(v,h,dx,dy,dz,d2);if(d<best){best=d;anchor=h;}
            }
            if(best>tolerance)break;
            picked.push(anchor);error=Math.max(error,best);
          }
          if(picked.length===group.length){
            group.forEach((v,i)=>remap[v]=picked[i]);maxError=Math.max(maxError,error);matched=true;break;
          }
        }
        if(!matched){anchors.push(group);for(const v of group)remap[v]=v;}
      }
      for(let v=first;v<last;v++){
        const k=v*3,x=p[k],y=p[k+1],z=p[k+2],key=cellKey(k);
        if(seam[v])continue;
        let heads=grid.get(key);
        if(!heads){grid.set(key,[v]);remap[v]=v;continue;}
        let match=-1,best=pitch*pitch,loss=0;
        for(const h of heads){
          const j=h*3,dx=x-p[j],dy=y-p[j+1],dz=z-p[j+2],d2=dx*dx+dy*dy+dz*dz;
          if(d2>best)continue;
          const error=lossAt(v,h,dx,dy,dz,d2);
          if(error>tolerance)continue;
          best=d2;match=h;loss=error;
        }
        if(match<0){heads.push(v);remap[v]=v;}else{remap[v]=match;maxError=Math.max(maxError,loss);}
      }
    }
    // Never substitute an inverted face. All vertices of a physical
    // face return to their source positions; repeat until its neighbours agree.
    let repaired;
    do{repaired=false;
    for(let i=0;i<src.length;i+=3){
      const a=src[i],j=src[i+1],k=src[i+2],v=remap[a],w=remap[j],u=remap[k];
      if(v===w||w===u||v===u||a===v&&j===w&&k===u)continue;
      const aa=3*a,jj=3*j,kk=3*k,vv=3*v,ww=3*w,uu=3*u;
      const x=p[jj]-p[aa],y=p[jj+1]-p[aa+1],z=p[jj+2]-p[aa+2];
      const l=p[kk]-p[aa],m=p[kk+1]-p[aa+1],n=p[kk+2]-p[aa+2];
      const X=p[ww]-p[vv],Y=p[ww+1]-p[vv+1],Z=p[ww+2]-p[vv+2];
      const L=p[uu]-p[vv],M=p[uu+1]-p[vv+1],N=p[uu+2]-p[vv+2];
      if((y*n-z*m)*(Y*N-Z*M)+(z*l-x*n)*(Z*L-X*N)+(x*m-y*l)*(X*M-Y*L)<-1e-18){
        for(const i of [a,j,k]){if(seam[i])for(const h of seam[i])remap[h]=h;else remap[i]=i;}
        repaired=true;
      }
    }
    }while(repaired);
    for(const s of b.segments){
      const start=length;
      for(let i=s.start;i<s.start+s.count;i+=3){
        const a=remap[src[i]],j=remap[src[i+1]],k=remap[src[i+2]];
        if(a===j||a===k||j===k)continue;
        reduced[length++]=a;reduced[length++]=j;reduced[length++]=k;
        for(const h of [a,j,k]){
          const x=p[h*3],y=p[h*3+1],z=p[h*3+2],lo=s.box.min,hi=s.box.max;
          lo.x=Math.min(lo.x,x);lo.y=Math.min(lo.y,y);lo.z=Math.min(lo.z,z);
          hi.x=Math.max(hi.x,x);hi.y=Math.max(hi.y,y);hi.z=Math.max(hi.z,z);
        }
      }
      s.lodStart.push(start);s.lodCount.push(length-start);s.lodOffset.push(0);
    }
    // Store a second topology only for a measurable reduction. The main
    // and shadow passes keep direct access to the original mesh.
    if(length<src.length*.90)b.levels.push({indices:reduced.slice(0,length),error:maxError});
  }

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
  let dirtyLayout=true,lists=new Map(),geometryPolicy='spatial',enabled=true;
  Object.assign(stats,{geometryPolicy,spatialTriangles:0,outsideSlotTriangles:0,geometryWrites:0,uploadIndices:0});
  const batchGroup=new T.Group();batchGroup.name='Aircraft draw batches';scene.add(batchGroup);
  function register(branch,rebase=false){
    branch.updateWorldMatrix(true,true);
    branch.traverse(obj=>{
      if(!seen.has(obj)){
        seen.add(obj);obj.addEventListener('childadded',e=>register(e.child));
      }
      const kind=primitive(obj);
      if(!kind||(!rebase&&registry.has(obj)))return;
      if(obj.userData.inkHeight)legends.add(obj);
      const moving=movingRoot(obj);
      rest.set(obj,moving?{world:obj.matrixWorld.clone(),version:obj.instanceMatrix?.version??0,
        instances:obj.isInstancedMesh&&obj.userData.dynamicTransform?obj.instanceMatrix.array.slice():null}:null);
      let zone=0,portal=null;
      for(let n=obj;n&&n!==root;n=n.parent){
        if(n.userData.observationPorts)portal=n;
        if(n.userData.part)zone=n.id;
        if(n===moving)zone=n.id;
      }
      registry.set(obj,{kind,zone,portal,material:obj.material,geometry:obj.geometry});
      dirtyLayout=true;
    });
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
  register(root);
  if(software)root.traverse(mesh=>{if(mesh.userData.paintedBarrel)filterBarrel(mesh,stats);});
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
    b.proxy.material.removeEventListener('dispose',b.dispose);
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
  function rebuildLayout(){
    const groups=new Map();
    for(const [obj,record] of registry){
      if(obj.userData.inspectionHighlighted)continue;
      const {kind}=record,g=obj.geometry,m=obj.material;
      record.material=m;record.geometry=g;
      if(!compatible(obj,kind)||g.attributes.position.count*(obj.isInstancedMesh?obj.count:1)>28000)continue;
      let format=formats.get(g);
      if(!format){
        format=Object.keys(g.attributes).filter(k=>k!=='inspectionMask'&&!(k==='uv'&&g.attributes.uv.itemSize===2)).sort().map(k=>k+g.attributes[k].itemSize).join(',');
        formats.set(g,format);
      }
      const key=[kind==='mesh'?'m':'l',m.id,obj.receiveShadow,obj.renderOrder,format].join('|');
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(obj);
    }
    for(const [id,b] of cache){
      const group=groups.get(id);
      if(!group||b.slots.length!==group.length||b.slots.some((s,i)=>s.obj!==group[i]||s.source!==group[i].geometry))retire(id,b);
    }
    for(const [key,members] of groups)if(!cache.has(key)&&(members.length>1||
        members[0].isMesh&&members[0].material.side!==T.DoubleSide&&
        (members[0].geometry.index?.count??members[0].geometry.attributes.position.count)>1800)){
      const b=setupBucket(members,software||geometryPolicy==='software');cache.set(key,b);batchGroup.add(b.proxy);
      for(const slot of b.slots)Object.assign(slot,{zone:registry.get(slot.obj).zone,portal:registry.get(slot.obj).portal});
      b.dispose=()=>{retire(key,b);dirtyLayout=true;};b.proxy.material.addEventListener('dispose',b.dispose);
      makeSegments(b);stats.restPoseVertices+=b.proxy.geometry.attributes.position.count;
    }
    lists=groups;dirtyLayout=false;
  }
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
    for(const [obj,record] of registry)if(!obj.userData.inspectionHighlighted&&
      (record.material!==obj.material||record.geometry!==obj.geometry)){dirtyLayout=true;break;}
    if(dirtyLayout)rebuildLayout();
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
    for(const b of cache.values()){
      const geo=b.proxy.geometry,slots=b.slots;
      let stateChanged=!b.indexCache;
      const freshLevels=cull&&!cpu&&!b.levels;
      if(freshLevels)prepareLevels(b);
      const mask=b.mask??=new Uint8Array(slots.length);
      for(let i=0;i<slots.length;i++){
        const slot=slots[i],obj=slot.obj;
        let on=visible(obj)&&obj.material.visible&&!obj.userData.inspectionHighlighted&&obj.geometry===slot.source;
        if(on&&!atRest(obj,slot)){on=false;stats.rigidFallbacks++;}
        slot.originalOutside=on&&obj.frustumCulled&&!frustum.intersectsObject(obj);
        if(on)suppress(obj);
        slot.on=!!on;mask[i]=+on;if(!b.indexCache||mask[i]!==b.indexCache[i])stateChanged=true;
      }
      if(stateChanged){
        let active=0;
        for(const seg of b.segments)if(seg.slot.on){
          seg.offset=active;b.packed.array.set(b.staticIndices.subarray(seg.start,seg.start+seg.count),active);active+=seg.count;
        }
        uploadPrefix(b.packed,active);
        b.activeIndices=active;b.indexCache=mask.slice();
        if(b.proxy.castShadow)b.casterMask=b.indexCache.map((on,i)=>on&&Number(slots[i].obj.castShadow));
        if(active){stats.geometryWrites++;if(!cpu||!b.planes)stats.indexUploads++;}
      }
      let runs=0,changed=stateChanged||b.lastPolicy!==geometryPolicy,subsetChanged=false;
      let minDepth=Infinity;
      const d=camera.matrixWorldInverse.elements;
      for(const seg of b.segments){
        const slot=seg.slot;
        const inView=slot.on&&(!cull||!slot.obj.frustumCulled||frustum.intersectsBox(seg.box));
        const on=inView&&!unreadable.has(slot.obj)&&(!cull||
          (forceOpen||geometryPolicy==='hardware-open'||apertureOpen(slot.portal,seg.box)));
        if(seg.visible!==on){changed=true;subsetChanged=true;}seg.visible=on;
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
            let at=0;
            const source=level?b.levels[1].indices:b.staticIndices;
            for(const seg of b.segments)if(overflow?seg.visible:seg.slot.on){
              const first=level?seg.lodStart[1]:seg.start,size=level?seg.lodCount[1]:seg.count;
              buffer.array.set(source.subarray(first,first+size),at);at+=size;
            }
            uploadPrefix(buffer,at);if(at){stats.indexUploads++;stats.uploadIndices+=at;}
            b.compactEnd=at;b.altMask=b.indexCache;b.altLevel=level;b.compacted=overflow;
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
        const g=geo;g.setIndex(b.softwareIndex??=new T.BufferAttribute(new b.packed.array.constructor(b.packed.count),1));
        if(changed){
          const dst=b.baseIndices||g.index.array;let at=0;
          for(const seg of b.segments)if(seg.visible){dst.set(b.staticIndices.subarray(seg.start,seg.start+seg.count),at);at+=seg.count;}
          b.total=at;
          if(b.planes)cacheFacePlanes(b,dst,at);
          else{uploadPrefix(g.index,at);g.setDrawRange(0,at);if(at)stats.uploadIndices+=at;}
        }
        if(b.planes&&(changed||b.ortho!==camera.isOrthographicCamera||!b.lastEye.equals(camera.isOrthographicCamera?towardCamera:eye))){
          const at=facingIndices(b,camera);if(at){stats.faceFilters++;stats.indexUploads++;stats.uploadIndices+=at;}
        }
        runs=g.drawRange.count>0?1:0;if(runs)b.proxy.visible=true;
      }
      for(let i=runs;i<b.runs.length;i++)b.runs[i].visible=false;
      if(!runs&&b.proxy.castShadow&&b.activeIndices){
        b.proxy.visible=true;geo.setDrawRange(0,0);
      }
      b.lastPolicy=geometryPolicy;
    }
    for(const obj of unreadable)if(obj.material!==suppressed)suppress(obj);
  };
  scene.onAfterRender=function(...args){
    for(let i=0;i<restorable.length;i+=2)restorable[i].material=restorable[i+1];
    for(const {obj,fine} of roofs)obj.geometry=fine;
    restorable.length=0;(prevAfter||T.Scene.prototype.onAfterRender).call(this,...args);
  };
  return {register,inletVisibility,domainCenter,setEnabled(value){enabled=!!value;batchGroup.visible=enabled;},
    setGeometryPolicy(mode){geometryPolicy=mode;stats.geometryPolicy=mode;}};
}


