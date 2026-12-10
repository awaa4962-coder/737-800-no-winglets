import * as T from 'three';
import {exteriorHardwareFinish,fitting,sequence,TAU,vec,reverseFaces} from './model-geometry.js';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';

// Coordinates are aircraft CAD inches. The inspection apertures follow x/y
// planes through the actual loft; identical engines have an oil door on -Z.
export const oilWindow={x0:511,x1:529,y0:741.8,y1:762.2,lateral:-1};
export const lockoutWindow=lateral=>({x0:556,x1:561.6,y0:763.3,y1:767.8,lateral});

// Clip boundary triangles as well as entire cells. Original UVs and smooth
// normals interpolate through the new rim and remain on the moving lid.
export function splitWindow(mesh,w,sign){
  const g=mesh.geometry,pos=g.attributes.position,inside=[],outside=[],indices=g.index.array;
  const keys=Object.keys(g.attributes),values=Object.fromEntries(keys.map(k=>[k,Array.from(g.attributes[k].array)]));
  const coord=(i,c)=>values.position[i*3+c];
  function interp(a,b,t){
    const i=values.position.length/3;
    for(const k of keys){
      const list=values[k],n=g.attributes[k].itemSize;
      for(let j=0;j<n;j++)list.push(T.MathUtils.lerp(list[a*n+j],list[b*n+j],t));
    }
    return i;
  }
  function append(dst,list){for(let i=2;i<list.length;i++)dst.push(list[0],list[i-1],list[i]);}
  const limits=[[0,w.x0,1],[0,w.x1,-1],[1,w.y0,1],[1,w.y1,-1]];
  for(let k=0;k<indices.length;k+=3){
    let poly=[indices[k],indices[k+1],indices[k+2]];
    if((coord(poly[0],2)-sign*191.5)*w.lateral<12||limits.some(([c,v,s])=>poly.every(i=>(coord(i,c)-v)*s<0))){
      outside.push(...poly);continue;
    }
    for(const [c,v,s] of limits){
      if(!poly.length)break;
      const pass=[],fail=[];
      for(let i=0;i<poly.length;i++){
        const a=poly[i],b=poly[(i+1)%poly.length],da=(coord(a,c)-v)*s,db=(coord(b,c)-v)*s;
        (da>=0?pass:fail).push(a);
        if(da*db<0){const j=interp(a,b,da/(da-db));pass.push(j);fail.push(j);}
        else if(!da&&db<0)fail.push(a);
        else if(da<0&&!db)fail.push(b);
      }
      append(outside,fail);poly=pass;
    }
    append(inside,poly);
  }
  if(!inside.length)return null;
  function compact(tris){
    const geometry=new T.BufferGeometry(),ids=[...new Set(tris)],remap=new Map(ids.map((v,i)=>[v,i]));
    for(const k of keys){
      const n=g.attributes[k].itemSize,list=values[k],out=new Float32Array(n*ids.length);
      ids.forEach((id,i)=>{for(let j=0;j<n;j++)out[i*n+j]=list[id*n+j];});
      geometry.setAttribute(k,new T.BufferAttribute(out,n));
    }
    geometry.setIndex(tris.map(i=>remap.get(i)));return geometry;
  }
  mesh.geometry=compact(outside);const removed=compact(inside);g.dispose();return removed;
}

export function surfaceLocator(at,sign){
  return (x,y,lateral,d=0)=>{
    let lo=-1.38,hi=1.38,p;
    for(let i=0;i<13;i++){
      const e=(lo+hi)/2,a=lateral===sign?e:Math.PI-e;
      p=at(x+1.5*Math.sin(e),a);
      if(p.y<y)lo=e;else hi=e;
    }
    const n=vec(0,p.y-758.5,p.z-sign*191.5).normalize();return p.addScaledVector(n,d);
  };
}
const steel=0xa4a9a5,shadow=0x43494a,red=0xb74439;
function onPaintedFaces(meshes,area,lateral,fallback){
  const faces=[],ray=new T.Ray(vec(),vec(0,0,-lateral)),hit=vec();
  for(const mesh of meshes){
    const {attributes,index}=mesh.geometry,p=attributes.position,ix=index.array;
    for(let i=0;i<ix.length;i+=3){
      const a=ix[i],b=ix[i+1],c=ix[i+2],ax=p.getX(a),bx=p.getX(b),cx=p.getX(c);
      if(Math.max(ax,bx,cx)<area.x0||Math.min(ax,bx,cx)>area.x1)continue;
      const ay=p.getY(a),by=p.getY(b),cy=p.getY(c);
      if(Math.max(ay,by,cy)<area.y0||Math.min(ay,by,cy)>area.y1)continue;
      const A=vec().fromBufferAttribute(p,a),B=vec().fromBufferAttribute(p,b),C=vec().fromBufferAttribute(p,c);
      const n=B.clone().sub(A).cross(C.clone().sub(A)).normalize();
      if(n.z*lateral>.35)faces.push({A,B,C,n});
    }
  }
  return (x,y,lift)=>{
    const point=fallback(x,y,0);ray.origin.set(x,y,point.z+3*lateral);
    for(const {A,B,C,n} of faces)if(ray.intersectTriangle(A,B,C,false,hit))return point.copy(hit).addScaledVector(n,lift);
    return fallback(x,y,lift);
  };
}
function outwardAt(p,pylon=false){
  return vec(0,p.y-(pylon?798:758.5),p.z-Math.sign(p.z)*191.5);
}
export function nacelleFitting(owner,name,pylon=false){
  const source=fitting(owner,name);
  return {...source,skin(rows,color){
    // Different half-cowls reverse the chart's lateral axis. Wind the paint-
    // facing plate itself; the fittings' closed cylinders retain their caps.
    const n=vec(),d=vec(),p=rows[0][0];
    for(let i=0;i<rows.length-1;i++){
      for(let j=0;j<rows[i].length-1;j++){
        n.subVectors(rows[i][j+1],rows[i][j]).cross(d.subVectors(rows[i+1][j],rows[i][j]));
        if(n.lengthSq()>1e-12){
          source.skin(n.dot(outwardAt(p,pylon))<0?[...rows].reverse():rows,color);return;
        }
      }
    }
    source.skin(rows,color);
  },build(){
    const m=source.build();
    m.material=exteriorHardwareFinish;return m;
  }};
}
function border(f,point,w,h,color,segments=6){
  for(const [u,v,du,dv] of [[-1,-1,2,0],[1,-1,0,2],[1,1,-2,0],[-1,1,0,-2]]){
    f.skin(sequence(segments,t=>[0,1].map(inset=>point((u+t*du)*(w-inset*.11),(v+t*dv)*(h-inset*.11)))),color);
  }
}
export function accessLid(owner,id,w,surface,pieces,material){
  const leaf=new T.Group(),body=new T.Group(),lateral=w.lateral,cx=(w.x0+w.x1)/2;
  const at=(x,y,d=0)=>surface(x,y,lateral,d),pivot=at(cx,w.y1,.06);
  leaf.name=id;leaf.userData.inspectId=id;leaf.userData.dynamicTransform=true;
  owner.add(leaf);leaf.add(body);leaf.position.copy(pivot);body.position.copy(pivot).negate();
  const skin=new T.Mesh(mergeGeometries(pieces),material);pieces.forEach(p=>p.dispose());
  skin.name=id+'-paint';skin.userData.inspectId=id;body.add(skin);
  const corners=[[w.x0,w.y0],[w.x1,w.y0],[w.x1,w.y1],[w.x0,w.y1]];
  const frameOutline=corners.flatMap(([x,y],i)=>sequence(8,t=>{
    const [xx,yy]=corners[(i+1)%4];return at(T.MathUtils.lerp(x,xx,t),T.MathUtils.lerp(y,yy,t),.04);
  }).slice(0,-1));
  const f=nacelleFitting(body,id+'-rim-and-catch'),rim=frameOutline.concat([frameOutline[0]]);
  f.add(reverseFaces(skin.geometry.clone().translate(0,0,-lateral*.16)),0xb1b49b);
  f.skin(rim.map(p=>[p,p.clone().add(vec(0,0,-lateral*.16))]),steel);
  const h=(w.y1-w.y0)/2,b=(w.x1-w.x0)/2,cy=w.y0+h;
  if(id.startsWith('oil-access')){
    // The moving face comes from clipping the actual loft into the opening.
    // Register the hairline to that mesh, inset from its perimeter so it
    // stays wholly on the lid as the lower, curved edge swings open.
    const onLid=onPaintedFaces([skin],w,lateral,at);
    border(f,(u,v)=>onLid(cx+u,cy+v,.062),b-.035,h-.035,shadow,24);
  }else border(f,(u,v)=>at(cx+u,cy+v,.055),b,h,shadow);
  const handle=w.y0+.63;
  f.skin([-.47,.47].map(dx=>[-.25,.25].map(dy=>at(cx+dx,handle+dy,.1))),shadow);
  f.pin(at(cx-.35,handle,.16),at(cx+.35,handle,.16),.13,.13,steel);
  for(const x of [w.x0+1,w.x1-1])f.pin(at(x-.55,w.y1-.26,.12),at(x+.55,w.y1-.26,.12),.12,.12,steel);
  f.build();
  const entry={id,region:'engine',ata:id.startsWith('oil')?'79':'78',leaf,skin,frame:owner,frameOutline,
    outline:frameOutline.map(p=>p.clone().sub(pivot)),duration:.48,
    pose(fraction){leaf.rotation.x=-lateral*fraction*1.73;entry.changed?.(fraction);},
    label:id.startsWith('oil')?'滑油勤务门':'反推锁定勤务门',en:id.startsWith('oil')?'Oil servicing door':'Thrust reverser lockout access'};
  return entry;
}
function faceShape(f,point,cx,cy,b,h){
  border(f,(u,v)=>point(cx+u,cy+v,.095),b,h,shadow);
  for(const x of [-.78,.78])for(const y of [-.69,.69]){
    const q=point(cx+b*x,cy+h*y,.12);
    f.skin([-.095,.095].map(dx=>[-.095,.095].map(dy=>q.clone().add(vec(dx,dy,0)))),steel);
  }
}
function louvre(f,P,x,y,r,circular){
  const rim=sequence(circular?20:4,t=>{
    const a=t*TAU+(circular?0:Math.PI/4);
    return [P(x+r*Math.cos(a),y+.82*r*Math.sin(a),.17),P(x+r*.84*Math.cos(a),y+.68*r*Math.sin(a),.20),P(x,y,.13)];
  });
  f.skin(rim.map(row=>row.slice(0,2)),steel);f.skin(rim.map(row=>row.slice(1)),shadow);
  for(let k=-2;k<=2;k++){
    const h=k*r*.19,b=r*(circular?.79*Math.sqrt(1-(h/r)**2):.59);
    f.skin([-b,b].map(dx=>[P(x+dx,y+h-.10,.20),P(x+dx,y+h+.12,.42)]),steel);
  }
}
export function inletFittings(parent,sign,surface){
  const f=nacelleFitting(parent,'inlet-anti-ice-exhaust-and-hoist-pads');
  louvre(f,(x,y,d)=>surface(x,y,sign,d),481,734,3.6,false);
  for(const l of [-1,1]){
    const P=(x,y,d)=>surface(x,y,l,d);
    faceShape(f,P,484,776,1.2,.88);
    // Longitudinal butt joint, with paired flush rivets on the two sheets.
    f.skin(sequence(6,t=>[-.037,.037].map(dy=>P(470+22*t,749+dy,.09))),shadow);
    for(let j=0;j<9;j++)for(const dy of [-.38,.38]){
      const x=470.55+2.53*j,y=749+dy;
      f.skin([-.095,.095].map(dx=>[-.095,.095].map(yy=>P(x+dx,y+yy,.105))),steel);
    }
  }
  return f.build();
}
export function fanFittings(body,sign,lateral,at,surface){
  const f=nacelleFitting(body,'fan-pressure-relief-and-hinge-seats'),P=(x,y,d)=>surface(x,y,lateral,d);
  faceShape(f,P,533,778,3.7,2.65);
  const a=lateral===sign?1.15:Math.PI-1.15,n=vec(0,Math.sin(a),sign*Math.cos(a));
  for(const x of [499,510,524,536]){
    const q=at(x,a).addScaledVector(n,.14);
    f.pin(q.clone().add(vec(-.8,0,0)),q.clone().add(vec(.8,0,0)),.22,.22,steel);
  }
  if(lateral===1){
    const ring=sequence(20,t=>[1.2,.92,.27].map(r=>P(515+r*Math.cos(t*TAU),747+r*Math.sin(t*TAU),.13)));
    f.skin(ring.map(p=>p.slice(0,2)),steel);f.skin(ring.map(p=>p.slice(1)),shadow);
  }else{
    // Narrow pinching-hazard placard aft of the oil access, including the
    // crossed red hand visible on the reference's right fan cowl.
    const cx=531,cy=753;
    border(f,(u,v)=>P(cx+u,cy+v,.12),.95,3.25,red);
    const disk=sequence(18,t=>[.69,.54].map(r=>P(cx+r*Math.cos(t*TAU),cy+1.86+r*Math.sin(t*TAU),.15)));
    f.skin(disk,red);
    f.skin([-.50,.50].map(dx=>[-.075,.075].map(dy=>P(cx+dx,cy+1.86-dx+dy,.18))),red);
    f.skin([-.22,.23].map(dx=>[-.23,.07].map(dy=>P(cx+dx,cy+1.84+dy,.16))),shadow);
    for(let j=0;j<4;j++)f.skin([0,.064].map(dx=>[0,.24].map(dy=>P(cx-.22+.12*j+dx,cy+1.87+dy,.16))),shadow);
  }
  return f.build();
}
export function sleeveFittings(owner,sign,lateral,at,surface){
  const f=nacelleFitting(owner,'reverser-louvre-relief-and-keel-locks'),P=(x,y,d)=>surface(x,y,lateral,d);
  louvre(f,P,577,755,3.0,true);faceShape(f,P,588,767,3.8,2.6);
  const a=1.5*Math.PI+(lateral===sign?.031:-.031);
  const shoulder=lateral===sign?.984:Math.PI-.984,normal=vec(0,Math.sin(shoulder),sign*Math.cos(shoulder));
  for(const x of [550.1,571.4,585.2]){
    const h=at(x,shoulder).addScaledVector(normal,.13);
    f.pin(h.clone().add(vec(-1.35,0,0)),h.clone().add(vec(1.35,0,0)),.20,.20,steel);
  }
  for(const elev of [.86,-1.18]){
    const theta=lateral===sign?elev:Math.PI-elev,n=vec(0,Math.sin(theta),sign*Math.cos(theta));
    for(const edge of [-.009,.009]){
      f.skin(sequence(12,t=>[-.0015,.0015].map(d=>at(547+57*t,theta+edge+d).addScaledVector(n,.095))),shadow);
    }
  }
  for(const x of [549.8,565.95,582.2,599.8]){
    const q=at(x,a),pt=(dx,dz,h)=>q.clone().add(vec(dx,-h,lateral*dz));
    f.skin([-1.6,1.6].map(dx=>[-.50,.50].map(dz=>pt(dx,dz,.15))),shadow);
    f.skin([-1.24,.8].map(dx=>[-.25,.25].map(dz=>pt(dx,dz,.21))),steel);
    f.skin([.88,1.23].map(dx=>[-.25,.25].map(dz=>pt(dx,dz,.23))),red);
  }
  const q=at(596,a+(lateral===sign?.11:-.11));f.pin(q,q.clone().add(vec(1.03,-1.72,0)),.50,.34,steel);
  return f.build();
}
export function pylonFittings(parent,at,sign){
  const f=nacelleFitting(parent,'pylon-quick-release-panels-and-aft-shields',true);
  for(const lateral of [sign,-sign]){
    const pt=(x,a,h=.12)=>at(x,lateral===sign?a:Math.PI-a).add(vec(0,0,h*lateral));
    for(const [x,w,ac,ah] of [[505,5.5,.1,.29],[524,7,.03,.38],[545,8,.01,.35],[565,7.6,.12,.37],[588,7,-.12,.42],[608,5.8,-.28,.24],[628,5.5,-.25,.27]]){
      for(const [u,v,du,dv] of [[-1,-1,2,0],[1,-1,0,2],[1,1,-2,0],[-1,1,0,-2]]){
        f.skin(sequence(8,t=>[0,1].map(k=>pt(x+(w-k*.13)*(u+t*du),ac+(ah-.012*k)*(v+t*dv)))),shadow);
      }
      for(const dx of [-.86,0,.86])for(const da of [-.79,.79]){
        f.skin([-.13,.13].map(du=>[-.013,.013].map(dv=>pt(x+w*dx+du,ac+ah*da+dv,.14))),steel);
      }
    }
    for(const [i,x] of [617,628,639,650,661,672].entries()){
      f.skin(sequence(3,t=>sequence(4,u=>pt(x+10.85*t,-.99+u*.45,.14))),i%2?0x9b9e99:0xabadab);
      for(const dx of [.45,1])for(let j=0;j<6;j++)
        f.skin([-.09,.09].map(du=>[-.009,.009].map(dv=>pt(x+dx+du,-.94+j*.065+dv,.18))),shadow);
    }
    for(const x of [531,660])f.skin([-1,1].map(dx=>[-.035,.035].map(da=>pt(x+dx*2.1,-.41+da,.17))),shadow);
  }
  const tip=at(666,-.99);f.pin(tip,tip.clone().add(vec(1.6,-2.65,0)),.55,.39,steel);
  return f.build();
}

// The whale and plain liveries share one nacelle-paint map across both
// engines. Mirror neither the type nor the -Z oil servicing marks.
const inscriptions=['GSE','ENGINE OIL','KEEP CLEAR','CAUTION','NO STEP','STARTER OVERRIDE ACCESS HOLE','IDG','NO HANDHOLD',
  'T/R LOCKOUT','1','2','3'];
// Packed at double glyph resolution; short labels share rows.
const labelRects=[[40,26,70],[211,26,240],[96,68,182],[322,68,180],[74,110,138],
  [256,152,498],[184,110,64],[355,110,241],[115,195,214],[265,195,44],[334,195,44],[405,195,44]];
let legendMaterial;
const labelWidths=[];
export function nacelleLegends(owner,lateral,surface,items){
  if(!legendMaterial){
    const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=448;
    const c=canvas.getContext('2d');c.scale(2,2);c.textAlign='center';c.textBaseline='middle';
    inscriptions.forEach((s,i)=>{
      const [x,y,max]=labelRects[i];c.fillStyle=s==='KEEP CLEAR'?'#a03529':'#353a39';c.font='bold 25px Arial';c.fillText(s,x,y,max);
      labelWidths[i]=Math.min(max,c.measureText(s).width)+4;
    });
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
    legendMaterial=new T.MeshStandardMaterial({map,alphaTest:.3,depthWrite:false,roughness:.69});
  }
  const pts=[],uv=[],idx=[];
  const at=(x,y,d)=>surface(x,y,lateral,d);
  const oilFace=items.some(item=>item[2]==='ENGINE OIL')?
    onPaintedFaces(owner.children.filter(m=>m.name==='fan-cowl-skin'),{x0:515,x1:535,y0:746,y1:766},lateral,at):null;
  for(const [cx,cy,s,width] of items){
    const x=s==='KEEP CLEAR'?531:cx,y=s==='KEEP CLEAR'?748.75:cy;
    const row=inscriptions.indexOf(s),height=Math.min(.69,width/Math.max(1,s.length)*1.35);
    const fit=oilFace&&(s==='ENGINE OIL'||s==='KEEP CLEAR')?oilFace:at;
    const columns=fit===oilFace?Math.ceil(width):1,rows=fit===oilFace?2:1;
    const first=pts.length/3;
    for(let j=0;j<=rows;j++)for(let k=0;k<=columns;k++){
      const u=k/columns,v=j/rows;
      pts.push(...fit(x+lateral*(u-.5)*width,y+(v-.5)*height,fit===oilFace?.062:.15).toArray());
      uv.push((labelRects[row][0]+(u-.5)*labelWidths[row])/512,1-(labelRects[row][1]+(0.5-v)*30)/224);
    }
    for(let j=0;j<rows;j++)for(let k=0;k<columns;k++){
      const a=first+j*(columns+1)+k,b=a+1,c=a+columns+1,d=c+1;
      const p=vec().fromArray(pts,a*3),du=vec().fromArray(pts,b*3).sub(p),dv=vec().fromArray(pts,c*3).sub(p);
      if(du.cross(dv).dot(outwardAt(p))>0)idx.push(a,b,d,a,d,c);
      else idx.push(a,d,b,a,c,d);
    }
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pts,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();
  const mesh=new T.Mesh(geo,legendMaterial);mesh.name='nacelle-stencils';mesh.userData.inkHeight=.69;owner.add(mesh);
}

export function latchNumbers(parent,at,sign){
  const project=(x,h,lateral,d)=>{
    const a=1.5*Math.PI+.10+(h-720)/40,p=at(x,a);
    return p.add(vec(0,-d,sign*d*.07));
  };
  nacelleLegends(parent,1,project,[[507,720,'1',.82],[520,720,'2',.82],[534,720,'3',.82]]);
}
