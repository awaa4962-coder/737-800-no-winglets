// A local surface-error hierarchy, independent of observer direction. Each
// collapse is between original vertices in the same connected component.
// At an open edge its in-plane normal is an extra constraint: planar face
// interiors can simplify freely, but thin rims and silhouettes stay put.
const lodPitch=.31,lodTolerance=.013;
export const batchLodURL=import.meta.url;
export function reduceBucket({positions:p,normals:norm,uv,color,colorSize,indices:src,slots,segments}){
  const Index=src.constructor, bounds=new Float32Array(segments.length*3),ranges=new Uint32Array(segments.length);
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
  for(const slot of slots){
    const duplicates=new Map(),groups=[],last=slot.end;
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
    if(color&&(Math.abs(color[v*colorSize+0]-color[h*colorSize+0])>.03||Math.abs(color[v*colorSize+1]-color[h*colorSize+1])>.03||Math.abs(color[v*colorSize+2]-color[h*colorSize+2])>.03))return Infinity;
    return norm?Math.max(Math.abs(norm[k]*dx+norm[k+1]*dy+norm[k+2]*dz),
      Math.abs(norm[j]*dx+norm[j+1]*dy+norm[j+2]*dz),edgeError(v,dx,dy,dz),edgeError(h,dx,dy,dz)):Math.sqrt(d2);
  }
  const remap=new Int32Array(size);
  {
    const pitch=lodPitch,tolerance=lodTolerance;
    const reduced=new Index(src.length);let length=0,maxError=0;
    const cellKey=k=>Math.floor(p[k]/pitch)+32768*Math.floor(p[k+1]/pitch)+1073741824*Math.floor(p[k+2]/pitch);
    for(const slot of slots){
      const seamGrid=new Map(),grid=new Map(),first=slot.start,last=slot.end;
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
    for(let seg=0;seg<segments.length;seg+=2){
      const end=segments[seg]+segments[seg+1],bi=seg*3;
      bounds.set([Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity],bi);
      const start=length;
      for(let i=segments[seg];i<end;i+=3){
        const a=remap[src[i]],j=remap[src[i+1]],k=remap[src[i+2]];
        if(a===j||a===k||j===k)continue;
        reduced[length++]=a;reduced[length++]=j;reduced[length++]=k;
        for(const h of [a,j,k]){
          for(let axis=0;axis<3;axis++){
            const value=p[h*3+axis],j=bi+axis;
            bounds[j]=Math.min(bounds[j],value);bounds[j+3]=Math.max(bounds[j+3],value);
          }
        }
      }
      ranges[seg]=start;ranges[seg+1]=length-start;
    }
    // Store a second topology only for a measurable reduction. The main
    // and shadow passes keep direct access to the original mesh.
    return length<src.length*.90?{indices:reduced.slice(0,length),error:maxError,bounds,ranges}:{};
  }

}
