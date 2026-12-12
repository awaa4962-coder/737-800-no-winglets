import * as T from 'three';

// Only the reduced software motion target uses these indices. The 2K
// settled depth map, the visible surfaces and all raycasts keep their mesh.
const meshes=new WeakMap();
const thinEdges=new Set(['fixed-wing-skin','slat','krueger','spoiler','aileron','main-flap','aft-flap','stabilizer-trim','elevator','rudder']);
function previewTarget(renderer,camera){
  return camera.isOrthographicCamera&&renderer.getRenderTarget()?.width===768;
}
function simplify(mesh,g,group,base){
  const xyz=g.attributes.position,array=base?.array??g.index?.array;
  const start=base?0:(group||g.drawRange).start;
  const count=base?base.count:Math.min((group||g.drawRange).count,(array?.length??xyz.count)-start);
  if(count<480 || mesh.isInstancedMesh)return null;
  // The 52 m directional-light frustum covers 768 samples. Quantize in
  // world metres so a tiny hinge and the 39 m fuselage have the same error
  // budget, independently of their local geometry units and radial scale.
  let edge=false;
  for(let p=mesh;p&&!p.userData.part;p=p.parent)if(thinEdges.has(p.name)){edge=true;break;}
  const spacing=52/768*(edge?.58:1.35),m=mesh.matrixWorld.elements;
  const qx=Math.hypot(m[0],m[1],m[2])/spacing;
  const qy=Math.hypot(m[4],m[5],m[6])/spacing;
  const qz=Math.hypot(m[8],m[9],m[10])/spacing;
  const lo=g.boundingBox.min,hi=g.boundingBox.max,ny=Math.ceil((hi.y-lo.y)*qy)+1,nz=Math.ceil((hi.z-lo.z)*qz)+1;
  const bins=new Map(),cell=new Int32Array(xyz.count);cell.fill(-1);
  for(let j=start;j<start+count;j++){
    const v=array?array[j]:j;if(cell[v]!==-1)continue;
    const x=xyz.getX(v),y=xyz.getY(v),z=xyz.getZ(v);
    const ix=Math.round((x-lo.x)*qx),iy=Math.round((y-lo.y)*qy),iz=Math.round((z-lo.z)*qz);
    const key=(ix*ny+iy)*nz+iz;cell[v]=key;
    const d=((x-lo.x)*qx-ix)**2+((y-lo.y)*qy-iy)**2+((z-lo.z)*qz-iz)**2;
    if(!bins.has(key)||d<bins.get(key).d)bins.set(key,{v,d});
  }
  const out=[];
  for(let j=start;j<start+count;j+=3){
    const a=bins.get(cell[array?array[j]:j]).v,b=bins.get(cell[array?array[j+1]:j+1]).v,c=bins.get(cell[array?array[j+2]:j+2]).v;
    if(a!==b&&b!==c&&c!==a)out.push(a,b,c);
  }
  if(out.length<36||out.length>count*.92)return null;
  return xyz.count>65535?new T.Uint32BufferAttribute(out,1):new T.Uint16BufferAttribute(out,1);
}
// Preparing a 768px motion shadow must never run inside a depth draw. Native
// sources remain the exact fallback until an asynchronous reduction is ready.
const pending=[],warmers=new WeakMap();let jobTimer=0;
function enqueue(fn){
  pending.push(fn);if(!jobTimer)jobTimer=setTimeout(drain,0);
}
function drain(){
  jobTimer=0;const start=performance.now();
  while(pending.length&&performance.now()-start<4)pending.shift()();
  if(pending.length)jobTimer=setTimeout(drain,0);
}
function indices(mesh,g,group,base){
  let geometries=meshes.get(mesh);
  if(!geometries){geometries=new WeakMap();meshes.set(mesh,geometries);}
  let byGroup=geometries.get(g);
  if(!byGroup){byGroup=new Map();geometries.set(g,byGroup);}
  if(!byGroup.has(group)){
    byGroup.set(group,null);enqueue(()=>{
      if(g.attributes.position&&mesh.geometry===g)byGroup.set(group,simplify(mesh,g,group,base));
    });
  }
  return byGroup.get(group);
}
export function warmMotionCaster(mesh){warmers.get(mesh)?.();}
export function installMotionCaster(mesh,fullRanges){
  const range={start:0,count:0};
  let savedIndex,savedRange,groupStart,groupCount;
  warmers.set(mesh,()=>{
    const g=mesh.geometry;
    if(Array.isArray(mesh.material)){
      for(const group of g.groups)indices(mesh,g,group,fullRanges?.get(group));
    }else indices(mesh,g,null,null);
  });
  mesh.onBeforeShadow=(renderer,_obj,_camera,shadowCamera,g,_mat,group)=>{
    const full=fullRanges?.get(group);
    const index=previewTarget(renderer,shadowCamera)?indices(mesh,g,group,full)||full:full;
    if(!index)return;
    savedIndex=g.index;savedRange=g.drawRange;g.setIndex(index);range.count=index.count;g.drawRange=range;
    if(group){groupStart=group.start;groupCount=group.count;group.start=0;group.count=index.count;}
  };
  mesh.onAfterShadow=(_renderer,_obj,_camera,_light,g,_mat,group)=>{
    if(!savedRange)return;
    g.setIndex(savedIndex);g.drawRange=savedRange;savedRange=null;
    if(group){group.start=groupStart;group.count=groupCount;}
  };
}
export function installMotionBatchShadow(batch){
  const {proxy,slots}=batch;
  let sourceMask,sections,index,oldIndex,oldRange;
  const range={start:0,count:0};
  batch.prepareShadow=()=>{
    const g=proxy.geometry;
    for(const {obj,source} of slots)indices(obj,source,null,null);
    enqueue(()=>{
      // A closing section detaches borrowed vertex attributes before the
      // asynchronous batch replacement completes. Dense source membership
      // is one unit here: keep the full shadow until its new bucket is ready.
      if(batch.retired||slots.some(s=>s.obj.geometry!==s.source||!s.source.attributes.position))return;
      sections=slots.map(({obj,source,start,count})=>{
        const a=indices(obj,source,null,null)?.array??source.index?.array;
        const vertices=source.attributes.position.count,n=a?.length??vertices;
        const to=new g.index.array.constructor(n*count),mirrored=obj.matrixWorld.determinant()<0;
        for(let k=0;k<count;k++)for(let i=0;i<n;i+=3){
          const offset=start+k*vertices,j=k*n+i;
          to[j]=offset+(a?a[i]:i);to[j+1]=offset+(a?a[i+(mirrored?2:1)]:i+(mirrored?2:1));
          to[j+2]=offset+(a?a[i+(mirrored?1:2)]:i+(mirrored?1:2));
        }
        return to;
      });
      index=new T.BufferAttribute(new g.index.array.constructor(sections.reduce((n,a)=>n+a.length,0)),1);
    });
  };
  proxy.onBeforeShadow=(renderer,_obj,_camera,light,g)=>{
    if(!previewTarget(renderer,light)||!sections)return;
    if(sourceMask!==batch.indexCache&&(!sourceMask||sourceMask.some((on,i)=>on!==batch.indexCache[i]))){
      let n=0;for(let i=0;i<sections.length;i++)if(batch.indexCache[i]){index.array.set(sections[i],n);n+=sections[i].length;}
      range.count=n;index.needsUpdate=true;
    }
    sourceMask=batch.indexCache;
    oldIndex=g.index;oldRange=g.drawRange;g.setIndex(index);g.drawRange=range;
  };
  proxy.onAfterShadow=(_renderer,_obj,_camera,_light,g)=>{
    if(oldRange){g.setIndex(oldIndex);g.drawRange=oldRange;oldRange=null;}
  };
}
