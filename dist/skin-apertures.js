import * as T from 'three';

// Partition the *existing* CAD surface in its two-dimensional drawing plane.
// Each new point inherits barycentrically interpolated attributes, including
// the continuous hull normal and livery UV. No overlapping cover polygons.
const tolerance=1e-7;
function cutter(def){
  const raw=def.outline.map(p=>new T.Vector2(...p));
  const loop=raw.filter((p,i)=>p.distanceToSquared(raw[(i+1)%raw.length])>1e-12);
  if(T.ShapeUtils.isClockWise(loop))loop.reverse();
  const convex=loop.every((p,i)=>{
    const b=loop[(i+1)%loop.length],c=loop[(i+2)%loop.length];
    return (b.x-p.x)*(c.y-b.y)-(b.y-p.y)*(c.x-b.x)>=-tolerance;
  });
  const polygons=convex?[loop]:T.ShapeUtils.triangulateShape(loop,[]).map(indices=>indices.map(i=>loop[i]));
  return {def,axis:def.plane==='xz'?2:1,box:new T.Box2().setFromPoints(loop),polygons,tris:[]};
}

export function partitionSkin(mesh,definitions,requireEveryCut=true){
  const cuts=partitionSkinSteps(mesh,definitions,requireEveryCut);
  let step;
  do{step=cuts.next();}while(!step.done);
  return step.value;
}
export function* partitionSkinSteps(mesh,definitions,requireEveryCut=true,{makeSkins=true,commitBoundary}={}){
  // A cabin liner needs the pierced host only. Other callers retain the
  // individual exterior plug meshes and their exact interpolated livery UVs.
  const cuts=definitions.map(cutter),g=mesh.geometry,src=g.index.array;
  const attrs=Object.entries(g.attributes).map(([key,a])=>({key,n:a.itemSize,src:a.array,extra:[]}));
  const channels=attrs.find(a=>a.key==='position');
  const get=(a,i)=>i<a.src.length?a.src[i]:a.extra[i-a.src.length];
  const coord=(i,k)=>get(channels,i*3+k),sides=[[],[]];
  const split=Array.isArray(mesh.material);
  const sideOf=(a,b,c)=>coord(a,2)+coord(b,2)+coord(c,2)>=0?0:1;
  function intersection(a,b,t){
    if(t<1e-8)return a;
    if(t>1-1e-8)return b;
    const i=(channels.src.length+channels.extra.length)/3;
    for(const attr of attrs)for(let j=0;j<attr.n;j++)
      attr.extra.push(T.MathUtils.lerp(get(attr,a*attr.n+j),get(attr,b*attr.n+j),t));
    return i;
  }
  function divide(subject,shape,axis){
    let inside=subject;
    const outside=[];
    for(let k=0;k<shape.length&&inside.length>=3;k++){
      const start=shape[k],end=shape[(k+1)%shape.length],dx=end.x-start.x,dy=end.y-start.y;
      const dist=i=>dx*(coord(i,axis)-start.y)-dy*(coord(i,0)-start.x);
      const yes=[],no=[];
      let a=inside.at(-1),da=dist(a);
      for(const b of inside){
        const db=dist(b);
        if((da>tolerance&&db< -tolerance)||(da< -tolerance&&db>tolerance)){
          const at=intersection(a,b,da/(da-db));yes.push(at);no.push(at);
        }
        if(db>=-tolerance)yes.push(b);
        if(db<=tolerance)no.push(b);
        a=b;da=db;
      }
      if(no.length>=3)outside.push(no);
      inside=yes;
    }
    return inside.length>=3?{inside,outside}:null;
  }
  function append(target,poly){
    for(let j=1;j+1<poly.length;j++){
      const a=poly[0],b=poly[j],c=poly[j+1];
      if(a!==b&&b!==c&&a!==c)target.push(a,b,c);
    }
  }
  // Index aperture bounds by fuselage station. The vast majority of triangles
  // can go straight to the original livery group without allocating a polygon.
  const step=48,cells=new Map();
  for(const cut of cuts)for(let j=Math.floor(cut.box.min.x/step);j<=Math.floor(cut.box.max.x/step);j++){
    if(!cells.has(j))cells.set(j,[]);
    cells.get(j).push(cut);
  }
  for(let i=0;i<src.length;i+=3){
    if(i&&i%900===0)yield;
    const a=src[i],b=src[i+1],c=src[i+2],side=sideOf(a,b,c),skin=sides[split?side:0];
    const x=coord(a,0),y=coord(b,0),z=coord(c,0),lo=Math.min(x,y,z),hi=Math.max(x,y,z);
    const bin=Math.floor(lo/step),end=Math.floor(hi/step);
    let pieces=null;
    for(const cut of (bin===end?cells.get(bin)||[]:cuts)){
      const {def,axis,box,polygons}=cut;
      if(lo>=box.max.x||hi<=box.min.x)continue;
      if(axis===1?(side?-1:1)!==def.side:Math.min(coord(a,1),coord(b,1),coord(c,1))>810)continue;
      const u=coord(a,axis),v=coord(b,axis),w=coord(c,axis);
      if(Math.max(u,v,w)<=box.min.y||Math.min(u,v,w)>=box.max.y)continue;
      if(!pieces)pieces=[[a,b,c]];
      for(const shape of polygons){
        const next=[];
        for(const piece of pieces){
          const result=divide(piece,shape,axis);
          if(result){
            if(makeSkins||requireEveryCut)append(cut.tris,result.inside);
            next.push(...result.outside);
          }
          else next.push(piece);
        }
        pieces=next;
      }
    }
    if(pieces)for(const poly of pieces){
      for(let j=1;j<poly.length-1;j++){
        const a=poly[0],b=poly[j],c=poly[j+1];
        if(a!==b&&b!==c&&a!==c)sides[split?sideOf(a,b,c):0].push(a,b,c);
      }
    }else skin.push(a,b,c);
  }
  function assignGroups(target,parts){
    target.clearGroups();target.setIndex(parts[0].concat(parts[1]));
    const both=split&&parts.every(side=>side.length);
    if(both){target.addGroup(0,parts[0].length,0);target.addGroup(parts[0].length,parts[1].length,1);}
    return both?mesh.material:split?mesh.material[parts[0].length?0:1]:mesh.material;
  }
  if(commitBoundary)yield commitBoundary;
  assignGroups(g,sides);
  for(const {key,n,src,extra} of attrs){
    if(!extra.length)continue;
    const output=new Float32Array(src.length+extra.length);output.set(src);output.set(extra,src.length);
    g.setAttribute(key,new T.BufferAttribute(output,n));
  }
  function writePatch(target,triangles){
    const parts=[[],[]],vertices=new Map();
    for(let j=0;j<triangles.length;j+=3){
      const arr=parts[split?sideOf(triangles[j],triangles[j+1],triangles[j+2]):0];
      for(let k=j;k<j+3;k++){
        const original=triangles[k];
        if(!vertices.has(original))vertices.set(original,vertices.size);
        arr.push(vertices.get(original));
      }
    }
    for(const a of attrs){
      const output=new Float32Array(vertices.size*a.n);
      for(const [old,i] of vertices)for(let j=0;j<a.n;j++)output[i*a.n+j]=get(a,old*a.n+j);
      target.setAttribute(a.key,new T.BufferAttribute(output,a.n));
    }
    return assignGroups(target,parts);
  }
  const skins=new Map();
  for(const cut of cuts){
    if(!cut.tris.length){
      if(requireEveryCut)throw Error('Empty fuselage aperture '+cut.def.id);
      continue;
    }
    if(!makeSkins)continue;
    const geometry=new T.BufferGeometry(),material=writePatch(geometry,cut.tris);
    const shell=new T.Mesh(geometry,material);shell.name=cut.def.id+'-skin';
    shell.userData.inspectId=cut.def.id;shell.renderOrder=mesh.renderOrder;
    skins.set(cut.def.id,shell);
  }
  return skins;
}
