import * as T from 'three';
import {pbr} from './surface-finishes.js';

// Plan sections of the openings, in drawing inches. The sections describe
// both the actual cuts in the outer shell and the matching bay liners.
const noseSections=[[24,8],[26,10.7],[32,12.5],[62,14.1],[93,15.2],[104,15.2],[108,12.4]];
const mainSections=[];
for(let i=0;i<=26;i++){
  const a=-Math.PI/2+(Math.asin(.83)+Math.PI/2)*i/26;
  const half=Math.max(.28,24.6*Math.cos(a));
  mainSections.push([32.6+25.4*Math.sin(a),704-half,704+half]);
}
mainSections.push([59,691.6,718.2],[69,688.6,717.5],[87,683,715.6],[106,679,715],[125,677.5,711],[131,681,708]);
const nose=noseSections.map(([x,w])=>[[x,-w],[x,w]]);
const mains=[-1,1].map(s=>mainSections.map(([z,l,r])=>[[l,s*z],[r,s*z]]));
const contours=[nose,...mains];
const v=(x,y,z)=>new T.Vector3(x,y,z);
const bounds=points=>[Math.min(...points.map(p=>p[0])),Math.max(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[1]))];
const shapes=contours.map(rows=>{
  const rim=rows.map(r=>r[0]).concat(rows.map(r=>r[1]).reverse());
  const strips=rows.slice(1).map((row,i)=>{
    const pp=[...rows[i],row[1],row[0]];
    if(T.ShapeUtils.isClockWise(pp.map(p=>new T.Vector2(...p))))pp.reverse();
    return {bounds:bounds(pp),planes:pp.map(([x,z],k)=>{
      const [xx,zz]=pp[(k+1)%4];return [z-zz,xx-x,x*zz-xx*z];
    })};
  });
  return {rim,rows,strips,bounds:bounds(rim)};
});
function overlaps(b,l,r,f,a){return b[1]>l&&b[0]<r&&b[3]>f&&b[2]<a;}
export function insideWell(x,z){
  return shapes.some(w=>overlaps(w.bounds,x,x,z,z)&&w.strips.some(s=>s.planes.every(([a,b,c])=>a*x+b*z+c>=0)));
}
// Subtract a convex strip from a triangle. Retain all exterior fragments and
// interpolate the original paint UVs and normals at new cut-edge vertices.
export function cutWells(geo,allowed,openings=shapes){
  const attr=geo.attributes.position,old=geo.index.array;
  const arrays=Object.entries(geo.attributes).map(([name,a])=>({name,n:a.itemSize,values:Array.from(a.array)}));
  const xyz=arrays.find(a=>a.name==='position').values,indices=[];
  function clip(poly,planes){
    const result=[];let inside=poly;
    for(const [a,b,c] of planes){
      const dist=inside.map(i=>a*xyz[3*i]+b*xyz[3*i+2]+c);
      if(dist.every(d=>d<=1e-7))return [poly];
      if(dist.every(d=>d>=-1e-7))continue;
      const next=[],out=[];
      for(let i=0;i<inside.length;i++){
        const j=(i+1)%inside.length,k=inside[i],m=inside[j],d=dist[i],e=dist[j];
        if(d>=-1e-7)next.push(k);if(d<=1e-7)out.push(k);
        if((d>1e-7&&e< -1e-7)||(d< -1e-7&&e>1e-7)){
          const id=xyz.length/3,t=d/(d-e);
          for(const {n,values} of arrays)for(let q=0;q<n;q++)values.push(values[k*n+q]+t*(values[m*n+q]-values[k*n+q]));
          next.push(id);out.push(id);
        }
      }
      if(out.length>=3)result.push(out);
      inside=next;
    }
    return result;
  }
  const stripBins=new Map(),step=24;
  for(const opening of openings)for(const strip of opening.strips){
    for(let bin=Math.floor(strip.bounds[0]/step);bin<=Math.floor(strip.bounds[1]/step);bin++){
      if(!stripBins.has(bin))stripBins.set(bin,[]);
      stripBins.get(bin).push(strip);
    }
  }
  const allStrips=openings.flatMap(opening=>opening.strips);
  let pieces=[],next=[];
  for(let off=0;off<old.length;off+=3){
    const i=old[off],j=old[off+1],k=old[off+2];
    const l=Math.min(attr.getX(i),attr.getX(j),attr.getX(k)),r=Math.max(attr.getX(i),attr.getX(j),attr.getX(k));
    if(!allowed(i,j,k)||!openings.some(s=>r>s.bounds[0]&&l<s.bounds[1])){indices.push(i,j,k);continue;}
    const f=Math.min(attr.getZ(i),attr.getZ(j),attr.getZ(k)),a=Math.max(attr.getZ(i),attr.getZ(j),attr.getZ(k));
    const bin=Math.floor(l/step),candidates=bin===Math.floor(r/step)?stripBins.get(bin)||[]:allStrips;
    pieces.length=0;pieces.push([i,j,k]);
    for(const strip of candidates)if(overlaps(strip.bounds,l,r,f,a)){
      next.length=0;for(const poly of pieces)next.push(...clip(poly,strip.planes));
      const swap=pieces;pieces=next;next=swap;
    }
    for(const poly of pieces)for(let n=2;n<poly.length;n++)indices.push(poly[0],poly[n-1],poly[n]);
  }
  for(const {name,n,values} of arrays)geo.setAttribute(name,new T.Float32BufferAttribute(values,n));
  geo.setIndex(indices);
}
const paint=(color,metalness=.1)=>new T.MeshStandardMaterial({color,metalness,roughness:.54,side:T.FrontSide});
const liner=paint(0x888c6e),web=paint(0x989d80),edge=paint(0xa9afaa,.39);
// The bay is an actual cut in the lower fuselage. These inward-facing
// sheets close its ceiling and walls to sunlight as well as to the camera.
for(const skin of [liner,web]){
  skin.userData.wheelBayStructure=true;
  skin.shadowSide=T.DoubleSide;
}
// Use the same finish across equipment and line supports so they batch by material.
let pipe,hose,bracket,primer,coupling,connector,bottleEnamel;
function prepareMetal(){
  if(pipe)return;
  pipe=pbr('brushed');hose=pbr('conduit');bracket=pbr('cast');primer=pbr('primer');
  coupling=pbr('blue');connector=pbr('red');bottleEnamel=pbr('cast').clone();
  bottleEnamel.name='Fire bottle enamel';bottleEnamel.color.setHex(0xb14d45);
  bottleEnamel.metalness=.32;bottleEnamel.roughness=.73;
}
function tube(parent,points,r,mat){
  // Frame rims and straight bulkhead lines need just their end rings.
  // Keep Catmull-Rom samples where a pipe actually changes direction.
  const end=points.at(-1),axis=end.clone().sub(points[0]),span=axis.length();
  if(span>.00001&&points.every(p=>p.clone().sub(points[0]).cross(axis).lengthSq()<1e-9*span*span)){
    const m=new T.Mesh(new T.CylinderGeometry(r,r,span,7,1,true),mat);
    m.quaternion.setFromUnitVectors(v(0,1,0),axis.normalize());m.position.copy(points[0]).lerp(end,.5);
    parent.add(m);return;
  }
  const curve=new T.CatmullRomCurve3(points);
  parent.add(new T.Mesh(new T.TubeGeometry(curve,Math.max(points.length*3,12),r,7,false),mat));
}
function quad(parent,a,b,c,d,mat,facing){
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute([...a.toArray(),...b.toArray(),...c.toArray(),...d.toArray()],3));
  g.setAttribute('uv',new T.Float32BufferAttribute([0,0,a.distanceTo(b)/10,0,a.distanceTo(b)/10,a.distanceTo(d)/10,0,a.distanceTo(d)/10],2));
  const n=b.clone().sub(a).cross(c.clone().sub(a));
  g.setIndex(n.dot(facing)<0?[0,2,1,0,3,2]:[0,1,2,0,2,3]);g.computeVertexNormals();parent.add(new T.Mesh(g,mat));
}
function box(parent,x,y,z,w,h,d,mat){
  const m=new T.Mesh(new T.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);parent.add(m);
}
const faces=new Map();
function instrumentFace(kind){
  if(faces.has(kind))return faces.get(kind);
  const c=document.createElement('canvas');
  const size=kind.includes('plate')||kind==='reservoir'?256:384;
  c.width=c.height=size;
  const ctx=c.getContext('2d');ctx.scale(size/256,size/256);
  if(kind==='reservoir'){
    ctx.fillStyle='#212728';ctx.fillRect(0,0,256,256);
    ctx.fillStyle='#7e9897';ctx.fillRect(69,8,62,240);ctx.fillStyle='#a87532';ctx.fillRect(70,99,60,149);
    ctx.fillStyle='#e9dec0';ctx.textAlign='left';ctx.font='bold 22px Arial';
    ctx.fillText('F',163,46);ctx.fillText('L',163,222);
    for(let i=0;i<7;i++){ctx.fillRect(122,32+30*i,i%3?14:31,3);}
  }else if(kind==='fire-plate'||kind==='hydraulic-plate'){
    ctx.fillStyle='#c7c8bc';ctx.fillRect(0,0,256,256);ctx.fillStyle='#252b2a';ctx.fillRect(6,10,244,236);
    ctx.fillStyle='#eae6d5';ctx.font='bold 34px Arial';ctx.textAlign='center';
    ctx.fillText(kind==='fire-plate'?'EXTINGUISHER':'HYDRAULIC',128,76,226);ctx.font='24px Arial';
    ctx.fillText(kind==='fire-plate'?'CONTAINER':'RESERVOIR',128,120);
    ctx.fillRect(19,139,218,2);ctx.fillRect(19,188,218,2);ctx.textAlign='left';ctx.font='17px Arial';
    ctx.fillText('PART NO.',24,164);ctx.fillText('SERIAL NO.',24,216);
  }else{
    ctx.fillStyle='#efede2';ctx.fillRect(0,0,256,256);
    ctx.translate(128,128);ctx.lineWidth=11;
    for(const [from,to,color] of [[.72,.94,'#9d4638'],[.94,1.20,'#d4a347'],[1.20,1.83,'#4c775d'],[1.83,2.20,'#b07c3b']]){
      ctx.strokeStyle=color;ctx.beginPath();ctx.arc(0,0,98,Math.PI*from,Math.PI*to);ctx.stroke();
    }
    for(let i=0;i<31;i++){
      const a=(.72+i*.05)*Math.PI,long=i%5===0;
      ctx.save();ctx.rotate(a);ctx.fillStyle='#23272b';ctx.fillRect(long?75:83,-1.2,long?23:14,long?3:2);ctx.restore();
    }
    ctx.fillStyle='#242a2c';ctx.textAlign='center';ctx.font='bold 14px Arial';
    ctx.fillText(kind==='accumulator'?'BRAKE ACCUM':'EXTINGUISHER',0,46);ctx.font='11px Arial';ctx.fillText('PRESSURE',0,64);
    ctx.rotate(-.28*Math.PI);ctx.beginPath();ctx.moveTo(-16,-4);ctx.lineTo(78,0);ctx.lineTo(-16,4);ctx.closePath();ctx.fill();
    ctx.beginPath();ctx.arc(0,0,8,0,2*Math.PI);ctx.fill();
  }
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const material=new T.MeshStandardMaterial({map,metalness:.12,roughness:.32,side:T.FrontSide});
  material.name='Wheel bay '+kind+' instrument';material.userData.skyReflection=true;faces.set(kind,material);return material;
}
function mounted(parent,geo,material,position,normal){
  const m=new T.Mesh(geo,material);m.position.copy(position);
  if(normal)m.quaternion.setFromUnitVectors(v(0,0,1),normal.clone().normalize());
  parent.add(m);return m;
}
function dial(parent,center,out,r,kind){
  const n=out.clone().normalize();
  const housing=mounted(parent,new T.CylinderGeometry(r,r*1.05,r*.38,24),pipe,center);
  housing.quaternion.setFromUnitVectors(v(0,1,0),n);
  const face=center.clone().addScaledVector(n,r*.20);
  mounted(parent,new T.CircleGeometry(r*.88,24),instrumentFace(kind),face,n);
  mounted(parent,new T.TorusGeometry(r*.92,r*.055,6,24),pipe,face,n);
}
function shellHardware(parent,sign,roof){
  const p=(x,y,z)=>v(x,y,z*sign);
  const run=(pts,r,m)=>tube(parent,pts.map(([x,y,z])=>p(x,y,z)),r,m);
  // Equipment on the visible bulkheads: staggered lines on stand-offs,
  // transverse feeds, collars and strapped vessels, as seen from below.
  for(const [x,z,s] of sign>0?[[712,29,1],[716,46,.62]]:[[712,37,.89],[690,34,.56]]){
    const center=roof(x,z)-8.7*s,r=4.6*s,h=10*s;
    const vessel=new T.Mesh(new T.CapsuleGeometry(r,h,8,32),sign>0?bottleEnamel:pipe);
    vessel.position.copy(p(x,center,z));parent.add(vessel);
    vessel.userData.inspectId=sign>0?'fire-bottle':'hydraulic-reservoir';
    for(const y of [center-h*.37,center+h*.37]){
      const band=new T.Mesh(new T.CylinderGeometry(r+.12*s,r+.12*s,.82*s,32,1,true),pipe);
      band.position.copy(p(x,y,z));parent.add(band);
      const lock=mounted(parent,new T.CylinderGeometry(.38*s,.38*s,.91*s,6),bracket,p(x+.65*r,y,z-.74*r));lock.rotation.z=Math.PI/2;
      box(parent,x+3.2*s,y,z*sign,4.5*s,.75*s,r*1.4,bracket);
    }
    const strapBase=roof(x+r,z);
    box(parent,x+r+.40,(strapBase+center)/2,z*sign,.74,strapBase-center,4.7*s,bracket);
    const normal=v(-.48,-.78,sign*.39).normalize(),lowerDome=p(x,center-h/2,z);
    if(sign>0){
      dial(parent,lowerDome.clone().addScaledVector(normal,r+.29*s),normal,1.46*s,'fire');
      const neck=mounted(parent,new T.CylinderGeometry(.87*s,.90*s,1.55*s,12),bracket,p(x,center-h*.5-r-.39*s,z));
      neck.name='bottle-valve-neck';
    }else{
      const n=v(-.64,0,sign*.77).normalize(),a=p(x,center,z).addScaledVector(n,r);
      const frame=new T.BoxGeometry(1.60*s,4.1*s,.27*s);
      mounted(parent,frame,bracket,a,n);
      mounted(parent,new T.PlaneGeometry(1.22*s,3.53*s),instrumentFace('reservoir'),a.clone().addScaledVector(n,.17*s),n);
    }
    const plateNorm=v(-.48,0,-sign*.88).normalize(),plate=p(x,center,z).addScaledVector(plateNorm,r+.070*s);
    mounted(parent,new T.PlaneGeometry(2.4*s,2.05*s),instrumentFace(sign>0?'fire-plate':'hydraulic-plate'),plate,plateNorm);
    for(const off of [-1.05,1.05]){
      const bottom=center-h/2-r;
      box(parent,x+off,bottom-.24,z*sign,.76,.84,.82,coupling);
      run([[x+off,bottom,z],[x+off,bottom-1.1,z],[x+off-1,bottom-1.7,z+1],[x-3,bottom-1.8,z+1.8],[x-4,center-2,z+3.2]],.18,pipe);
    }
  }
  for(const [n,z] of [20,30,42,50].entries()){
    const x=692+n*3.1,y=roof(x,z)-4.0,tail=sign>0?720:716;
    run([[x-2,y,z-3],[x,y-1,z],[x+4,y-1,z],[tail-3,y-1.4,z+1.2],[tail,y-3,z+2],[tail,y-8,z+2]],.27,n%2?pipe:pbr('braid'));
    parent.children.at(-1).userData.inspectId='hydraulic-lines';
    for(const xx of [x+2,tail-5])box(parent,xx,y-1.2,(z+.4)*sign,.65,.82,1.0,n%2?coupling:connector);
  }
  if(sign<0){
    // ATA 32-41: the wheel-well inspection item is the remote servicing
    // gauge/valve on the RH aft bulkhead. The accumulator vessel is behind
    // the RH aft wing-body fairing on this configuration.
    const gauge=new T.Group();gauge.name='brake-accumulator-service';
    gauge.userData.inspectId='brake-accumulator';parent.add(gauge);
    gauge.position.set(718,roof(718,32)-10,-32);gauge.rotation.y=-Math.PI/2;
    box(gauge,0,0,.12,4.9,4.4,.38,bracket);
    dial(gauge,v(-.25,.15,.47),v(0,0,1),1.65,'accumulator');
    box(gauge,1.66,-1.14,.72,.66,.62,.86,coupling);
    // Vessel lives aft of the RH wheel-well wall, with remote connections on the wheel-well side.
    const acc=mounted(parent,new T.CapsuleGeometry(3.22,10.8,6,24),pipe,v(735,roof(718,32)-9,-35));
    acc.rotation.z=Math.PI/2;
    for(const xx of [731.2,738.8]){
      const band=mounted(parent,new T.CylinderGeometry(3.31,3.31,.66,24,1,true),bracket,v(xx,acc.position.y,-35));band.rotation.z=Math.PI/2;
    }
    tube(parent,[v(725.6,acc.position.y,-35),v(723,acc.position.y,-35),v(721,acc.position.y-1,-33),v(718.1,acc.position.y-1,-32)],.23,pipe);
  }
  for(const [x,z] of [[687,35],[707,53],[700,20]]){
    const seat=roof(x,z),y=seat-5.8;
    for(const off of [-1.20,1.20])box(parent,x+off,(seat+y)/2,z*sign,.42,seat-y,3.5,bracket);
    box(parent,x,y,z*sign,3.6,2.2,3.2,bracket);
    parent.children.at(-1).userData.inspectId='gear-control';
    for(const d of [-1,1]){
      box(parent,x+d*.86,y-1.3,z*sign,.68,.64,.9,coupling);
      run([[x+d*.86,y-1.6,z],[x+d*1.0,y-2.5,z+1.1],[x+d*1.8,y-2.4,z+3.3],[x+d*2.4,y-.2,z+5.4]],.19,hose);
    }
  }
  const x=sign>0?690.2:718.8,z=sign>0?41:31,ceiling=roof(x,z),y=ceiling-4.0;
  box(parent,x,(ceiling+y)/2,z*sign,5.8,ceiling-y,8.9,liner);
  box(parent,x,y-1,z*sign,6.3,2,9.4,bracket);
  for(let j=0;j<3;j++){
    const zz=z+(j-1)*2.6;
    run([[x-2,y-2,zz],[x,y-2.2,zz],[x+2,y-2.2,zz]],.73,pipe);
    box(parent,x+1.8,y-2.4,zz*sign,.68,.94,1.2,connector);
    run([[x+2,y-2.25,zz],[x+3,y-2.25,zz],[x+4,y-2.7,zz+1],[x+4.8,y-2.4,zz+2],[x+5.3,y-1.5,zz+2.6]],.22,hose);
  }
}
export function addWells(wells,bottom,top){
  prepareMetal();
  for(const [i,{rim,rows}] of shapes.entries()){
    const parent=new T.Group();parent.name=i===0?'nose-wheel-well':'main-wheel-well';wells.add(parent);
    const noseBay=i===0,sign=i===1?-1:1;
    const ceiling=(x,z)=>noseBay?787.8+.028*(x-70):Math.min(793.5,top(x,z)-1.0);
    const floorPoint=([x,z])=>v(x,bottom(x,z),z);
    parent.userData.observationPorts=[new T.Box3().setFromPoints(rim.map(floorPoint)).expandByScalar(.5)];
    // The round cutout is the mouth of a wider cavity above the skin.
    const roofPoint=([x,z])=>{
      if(noseBay)return v(x,ceiling(x,z),z);
      const flare=1-T.MathUtils.smoothstep(Math.abs(z),47,67);
      const rx=704+(x-704)*(1+.20*flare),rz=z+(z-sign*32.6)*.12*flare;
      return v(rx,ceiling(rx,rz),rz);
    };
    // In the x/z plan the signed area sets the inward edge normal. This
    // also orients the re-entrant throat correctly on the reflected RH bay.
    const winding=Math.sign(rim.reduce((sum,[x,z],j)=>{
      const [xx,zz]=rim[(j+1)%rim.length];return sum+x*zz-xx*z;
    },0));
    for(let j=0;j<rim.length;j++){
      const a=rim[j],b=rim[(j+1)%rim.length];
      quad(parent,floorPoint(a),floorPoint(b),roofPoint(b),roofPoint(a),noseBay?liner:primer,
        v(winding*(a[1]-b[1]),0,winding*(b[0]-a[0])));
      if(!noseBay&&j%8===2){
        const low=floorPoint(a),high=roofPoint(a);
        const inset=v(704-high.x,0,32.6*sign-high.z).normalize().multiplyScalar(.38);
        const from=low.clone().lerp(high,.10).add(inset),to=high.clone().add(inset);
        tube(parent,[from,from.clone().lerp(to,.52),to],.39,primer);
      }
    }
    // Transverse strips follow the curved roof without bridging the neck.
    for(let j=1;j<rows.length;j++)quad(parent,roofPoint(rows[j-1][0]),roofPoint(rows[j-1][1]),roofPoint(rows[j][1]),roofPoint(rows[j][0]),web,v(0,-1,0));
    const loop=rim.map(floorPoint);loop.push(loop[0]);
    for(let j=1;j<loop.length;j++)tube(parent,[loop[j-1],loop[j-1].clone().lerp(loop[j],.5),loop[j]],noseBay?.33:.46,edge);
    if(noseBay){
      for(const x of [34,50,69,87,101]){
        const r=noseSections.findIndex(s=>s[0]>=x),a=noseSections[r-1],b=noseSections[r];
        const w=T.MathUtils.lerp(a[1],b[1],(x-a[0])/(b[0]-a[0])),roof=ceiling(x,0);
        box(parent,x,roof-1,0,1.1,2.0,w*2-.5,liner);
        for(const side of [-1,1]){
          const z=side*(w-.32),lo=bottom(x,z)+.60;
          box(parent,x,(lo+roof)/2,z,.8,roof-lo,.55,web);
        }
      }
      for(const side of [-1,1])for(let n=0;n<3;n++){
        const z=side*(7.6+n*1.35);
        tube(parent,[v(31,778+n,z*.81),v(42,782+n,z),v(72,782+n,z),v(86,780+n,z),v(102,776+n,z)],.24,n===1?hose:pipe);
      }
    }else{
      // Several harnesses follow the forward and aft bulkheads. Their
      // support clamps touch the wall and the lines step around the frames.
      for(const side of [0,1])for(let n=0;n<3;n++){
        const route=[];
        for(let j=4;j<rows.length-2;j+=2){
          const a=rows[j][side],low=floorPoint(a),high=roofPoint(a);
          const p=low.lerp(high,.54+.10*n);
          p.x+=side?-1.05:1.05;
          if(j===16||j===18)p.y-=1.1;
          route.push(p);
          if(j%8===4)box(parent,p.x+(side?.49:-.49),p.y,p.z,1.35,.83,.81,bracket);
        }
        tube(parent,route,.26+n*.065,n===2?hose:pipe);
      }
      for(const z of [16,28,42,54,69,88,107,123]){
        const row=rows.reduce((a,b)=>Math.abs(Math.abs(a[0][1])-z)<Math.abs(Math.abs(b[0][1])-z)?a:b);
        const [l,r]=row.map(p=>p[0]),y=ceiling((l+r)/2,z*sign);
        box(parent,(l+r)/2,y-.87,z*sign,r-l-1,1.7,1.05,primer);
        box(parent,(l+r)/2,y-1.87,z*sign,r-l-1,.27,1.94,primer);
        // Web return flange and the visible line of rivet heads below the roof.
        for(let xx=l+2;xx<r-1;xx+=4.15){
          mounted(parent,new T.CylinderGeometry(.17,.23,.13,7),edge,v(xx,y-2.07,z*sign));
        }
      }
      for(let n=0;n<6;n++){
        const x=693.1+n*2.2,z=s=>sign*s;
        tube(parent,[v(x,789,z(16)),v(x,788.8,z(29)),v(x+1,789,z(48)),v(x-2,788,z(62)),v(x-2.4,790,z(85)),v(x-3,791,z(105))],n<3?.30:.43,n===4?hose:pipe);
        for(const zz of [25,52,75])box(parent,x-(zz>60?2:0),789.1,z(zz),.83,1.7,.95,bracket);
      }
      shellHardware(parent,sign,(x,z)=>ceiling(x,z*sign));
    }
  }
}
