import * as T from 'three';
import {freshPanelSlice} from './panel-motion.js';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';
import {pbr} from './pbr-materials.js';

// Coordinates are drawing inches, looking aft at the pressure bulkhead.
// All the brackets, rivets and array slots are collected by finish before
// mounting. The airframe only requests this module on the first opening.
const V=(x,y,z)=>new T.Vector3(x,y,z);
const TAU=Math.PI*2;
const basic=(color,metalness,roughness)=>new T.MeshStandardMaterial({color,metalness,roughness,side:T.DoubleSide});
const primer=basic(0xb5a563,.23,.66), web=basic(0x827944,.36,.55);
const gasket=basic(0x383531,.07,.81), antenna=basic(0xc6ae80,.49,.54);
const loc=basic(0xd9d6c5,.11,.52), slots=basic(0x604e32,.40,.64);

function batch(root) {
  const buckets=new Map(),up=V(0,1,0);
  function add(material,g){
    if(!g.index)g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i));
    if(!g.attributes.uv)g.setAttribute('uv',new T.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
    if(!buckets.has(material))buckets.set(material,[]);
    buckets.get(material).push(g);
  }
  function box(m,x,y,z,dx,dy,dz){
    add(m,new T.BoxGeometry(dx,dy,dz).translate(x,y,z));
  }
  function shaft(m,a,b,r,s=r,n=14){
    const v=b.clone().sub(a),c=a.clone().lerp(b,.5);
    if(v.lengthSq()<1e-8)return;
    add(m,new T.CylinderGeometry(s,r,v.length(),n).applyQuaternion(new T.Quaternion().setFromUnitVectors(up,v.normalize())).translate(c.x,c.y,c.z));
  }
  function beam(m,a,b,thick,wide){
    const d=b.clone().sub(a),c=a.clone().lerp(b,.5);
    add(m,new T.BoxGeometry(thick,d.length(),wide).applyQuaternion(new T.Quaternion().setFromUnitVectors(up,d.normalize())).translate(c.x,c.y,c.z));
  }
  function route(m,points,r){
    const path=new T.CatmullRomCurve3(points,false,'centripetal');
    add(m,new T.TubeGeometry(path,points.length*4,r,7,false));
  }
  function* finish(){
    for(const [material,list] of buckets){
      const g=list.length===1?list[0]:mergeGeometries(list);
      if(list.length>1)for(const part of list)part.dispose();
      const m=new T.Mesh(g,material);root.add(m);yield m;
    }
  }
  return {add,box,shaft,beam,route,finish};
}

function* antennaDrive(f,a,h,brushed,cast,black,chrome){
  // Azimuth bearings support the turntable, and the two ends of the fork
  // share the elevation shaft. Both drives sit behind the radiating face.
  f.box(cast,-2,0,0,3.5,12,14);
  f.box(black,-3.9,-4,0,1.2,2,13);
  for(const y of [-3,3])f.shaft(brushed,V(-5,y-.45,0),V(-5,y+.45,0),3.1);
  f.shaft(cast,V(-5,-3.4,0),V(-5,3.5,0),2.15);
  f.box(cast,-6,.9,0,4.2,4.4,7);
  for(const side of [-1,1]){
    const u=side*5.7;
    f.beam(cast,V(-6,-1,side*2.3),V(-11,-.7,u),1.5,1.35);
    f.beam(cast,V(-9.6,-.8,u),V(-14,1.4,u),1.4,1.42);
    f.shaft(brushed,V(-14,1.4,u-1.1),V(-14,1.4,u+1.1),1.43);
    f.shaft(chrome,V(-14,1.4,u-1.22),V(-14,1.4,u+1.22),.68);
    f.beam(brushed,V(-14,1.4,u),V(a+1,2,side*3.3),1.3,1.1);
  }
  f.shaft(cast,V(-8,-1.6,6.6),V(-8,-1.6,10.1),1.8);
  f.shaft(black,V(-8,-1.6,10.1),V(-8,-1.6,11.2),1.23);
  f.shaft(cast,V(-4,-5.2,-4),V(-4,-5.2,-10),1.45);
  // Rectangular, flanged waveguide with rolled elbows to the rotary joint.
  const duct=[V(-.8,-10,7.7),V(-3.8,-10,7.7),V(-4.6,-9,7.7),V(-4.6,-3.6,7.7),
    V(-5.3,-2.8,7.7),V(-9.8,-2.8,7.7),V(-11,-2.0,6.4)];
  for(let i=1;i<duct.length;i++)f.beam(brushed,duct[i-1],duct[i],.82,1.6);
  for(const [x,y,z] of [[-.95,-10,7.7],[-8.2,-2.8,7.7]]){
    f.box(cast,x,y,z,.35,1.58,2.45);
    for(const v of [-.54,.54])for(const w of [-.92,.92])f.shaft(chrome,V(x-.22,y+v,z+w),V(x-.38,y+v,z+w),.13,.13,6);
  }
  const faceX=a-.44,ry=h*.395,rz=h*.44;

  f.shaft(cast,V(a+.4,1.4,0),V(a+2.6,1.4,0),3.0,2.1);
  for(let i=0;i<16;i++){
    const t=i*TAU/16,c=Math.cos(t),s=Math.sin(t);
    f.beam(brushed,V(a+1.45,1.4+2.5*s,2.5*c),V(a+.7,1.4+.95*ry*s,.95*rz*c),.48,.24);
  }
  // Every waveguide slot has the same bevel-free aperture. Stamp its
  // contiguous vertex/index arrays instead of merging hundreds of BoxGeometry objects.
  const aperture=new T.BoxGeometry(.035,.12,.87),centres=[];
  for(let row=-11;row<=11;row++){
    const y=ry*row/12,limit=rz*Math.sqrt(1-(row/12)**2)-.9;
    for(let z=(Math.abs(row)%2)*.83-Math.ceil(rz/1.66)*1.66;z<limit;z+=1.66)
      if(z>=-limit)centres.push([faceX-.012,1.4+y,z]);
  }
  const array=new T.BufferGeometry(),base=aperture.attributes;
  for(const [name,attr] of Object.entries(base)){
    const source=attr.array,dst=new Float32Array(centres.length*source.length);
    for(let n=0;n<centres.length;n++){
      const start=n*source.length;dst.set(source,start);
      if(name==='position'){
        const [x,y,z]=centres[n];
        for(let j=start;j<start+source.length;j+=3){dst[j]+=x;dst[j+1]+=y;dst[j+2]+=z;}
      }
    }
    array.setAttribute(name,new T.BufferAttribute(dst,attr.itemSize));
    yield;
  }
  const src=aperture.index.array,ix=new Uint16Array(src.length*centres.length);
  for(let n=0;n<centres.length;n++){
    const first=n*base.position.count,start=n*src.length;
    for(let j=0;j<src.length;j++)ix[start+j]=first+src[j];
  }
  array.setIndex(new T.BufferAttribute(ix,1));f.add(slots,array);aperture.dispose();
  for(const i of [-1,0,1]){
    const u=i*.37;f.route(black,[V(-1,-7,-10+u),V(-4,-8,-11+u),V(-8,-6,-10+u),V(-10,0,-8+u),V(-14,2,-4+u)],.13);
  }
}

export function* populateRadar({frame,inner,radome,edge,hardwareFace,actuator}){
  const top=edge.reduce((a,b)=>a.y>b.y?a:b),bottom=edge.reduce((a,b)=>a.y<b.y?a:b);
  const x=top.x,y=(top.y+bottom.y)/2,w=Math.max(...edge.map(p=>p.z)),h=(top.y-bottom.y)/2;
  const fixed=new T.Group();fixed.name='weather-radar-and-pressure-bulkhead';fixed.position.set(x,y,0);frame.add(fixed);
  const f=batch(fixed);
  const outline=edge.map(p=>new T.Vector2(p.z,p.y-y));
  const plate=new T.ShapeGeometry(new T.Shape(outline)).rotateY(-Math.PI/2).translate(.42,0,0);
  fixed.add(new T.Mesh(plate,primer));
  const drive=new T.Group();drive.name='weather-radar-antenna-and-two-axis-drive';fixed.add(drive);
  const face=new T.CylinderGeometry(1,1,.88,64).rotateZ(Math.PI/2).scale(1,h*.395,h*.44).translate(-16,1.4,0);
  drive.add(new T.Mesh(face,antenna));
  const liner=hardwareFace(radome,.4);
  liner.name='radome-glass-fibre-liner';inner.add(liner);
  yield;
  const brushed=pbr('brushed'),cast=pbr('cast'),black=pbr('black'),chrome=pbr('chrome');
  const mechanics=batch(drive);
  yield* antennaDrive(mechanics,-16,h,brushed,cast,black,chrome);yield* mechanics.finish();
  // Material depth and strips on either side of each web form the visible
  // I-section. Rows end at the curved edge of the actual airframe bulkhead.
  for(const frac of [-.72,-.42,-.12,.18,.48,.72]){
    yield;
    const z=frac*w,len=h*Math.sqrt(1-frac*frac)*1.76;
    f.box(web,-.13,0,z,.94,len,.38);f.box(primer,-.69,0,z,.27,len,1.28);
    for(let u=-len/2+1;u<len/2-.75;u+=2.1)f.shaft(brushed,V(-.82,u,z),V(-1,u,z),.18,.15,7);
  }
  for(const frac of [-.72,-.43,-.12,.23,.55,.76]){
    yield;
    const yy=frac*h,len=w*Math.sqrt(1-frac*frac)*1.70;
    f.box(web,-.85,yy,0,.73,.38,len);f.box(primer,-1.24,yy,0,.18,1.08,len);
    for(let z=-len/2+1;z<len/2-.75;z+=2.24)f.shaft(cast,V(-1.35,yy,z),V(-1.49,yy,z),.17,.14,7);
  }
  for(let i=0;i<edge.length;i++){
    if(i%16===0)yield;
    const p=edge[i].clone().sub(V(x,y,0)),q=edge[(i+1)%edge.length].clone().sub(V(x,y,0));
    p.multiplyScalar(.963);q.multiplyScalar(.963);p.x=q.x=.27;
    f.shaft(web,p,q,.36);if(i%5)continue;
    // Keep the latch shoes inside the continuous compression seal. The two
    // upper hinge stations have a moving gooseneck instead of a latch shoe.
    const c=p.clone().multiplyScalar(.944);
    if(c.y>h*.77&&Math.abs(Math.abs(c.z)-w*.24)<2.5)continue;
    f.box(brushed,-.05,c.y,c.z,.7,1.4,1.4);
    f.shaft(black,V(-.45,c.y,c.z),V(-.82,c.y,c.z),.27);
  }

  const receiverY=-h*.61;
  f.box(cast,-2.4,receiverY,0,3.8,2.6,10.2);
  for(const side of [-1,1]){
    f.shaft(black,V(-3.2,receiverY,side*4.5),V(-3.2,receiverY,side*5.7),1.1);
    f.shaft(loc,V(-3.2,receiverY,side*5.4),V(-3.2,receiverY,side*13),1.02,.52);
    const zz=side*w*.44;
    f.shaft(cast,V(.15,-5,zz),V(-1.4,-5,zz),.86,.86,6);
    f.shaft(black,V(-1.4,-5,zz),V(-2.65,-5,zz),.6);
    f.route(pbr('braid'),[V(-2.6,-5,zz),V(-2.85,-13,zz+side),V(-3.1,receiverY-1,side*8),V(-2.2,receiverY,side*4)],.22);
  }
  yield freshPanelSlice;
  yield* f.finish();
  const composite=basic(0xbdae91,.08,.85);
  const uv=liner.geometry.attributes.uv,pos=liner.geometry.attributes.position;
  for(let i=0;i<pos.count;i++)uv.setXY(i,pos.getX(i)/4,pos.getZ(i)/4);
  const cloth=pbr('canvas');composite.bumpMap=cloth.bumpMap;composite.bumpScale=.032;
  liner.material=composite;yield liner;
  const shell=new T.Group();shell.position.set(x,y,0);shell.name='radome-seal-and-hinge-fittings';inner.add(shell);
  const s=batch(shell);
  for(let i=0;i<edge.length;i++){
    if(i%16===0)yield;
    const a=edge[i].clone().sub(V(x,y,0)).multiplyScalar(.978),b=edge[(i+1)%edge.length].clone().sub(V(x,y,0)).multiplyScalar(.978);
    a.x=b.x=-.4;s.shaft(gasket,a,b,.39);
  }
  for(const hand of [-1,1]){
    const z=hand*w*.24,high=h*.91;
    s.beam(cast,V(-.9,high,z),V(-2.4,high-2.4,z),.9,1.3);
    s.beam(cast,V(-2.4,high-2.4,z),V(-6,high-3.2,z),.85,1.3);
    s.shaft(chrome,V(-1,high,z-1.1),V(-1,high,z+1.1),.52);
    const end=V(-11,h*.22,hand*w*.71);
    for(const v of [-.62,.62])s.box(cast,end.x,end.y,end.z+v,2.1,1.4,.34);
    s.shaft(brushed,end.clone().add(V(0,0,-.95)),end.clone().add(V(0,0,.95)),.33);
  }
  yield freshPanelSlice;
  yield* s.finish();
  return [-1,1].map(hand=>actuator(frame,V(x+.42,y-h*.38,hand*w*.78),V(x-11,y+h*.22,hand*w*.71),.52,.33));
}
