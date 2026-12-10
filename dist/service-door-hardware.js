import * as T from 'three';
import {pbr} from './surface-finishes.js';
import {V,mesh,rod,pipe,ring,bolt,shapeGrid} from './maintenance-props.js';

const Z=V(0,0,1),tau=2*Math.PI;
let screwFace,copper;
export function bondingCopper(){
  if(!copper){
    copper=pbr('braid').clone();copper.color.setHex(0xb78051);copper.name='Tinned copper bonding braid';
  }
  return copper;
}
// The slot is a recessed cross with a dark floor inside the metal face.
export function countersunk(g,p,normal,r){
  if(!screwFace){
    const outer=new T.Shape();outer.absarc(0,0,1,0,tau,false);
    const slot=new T.Path();
    [[-.13,.59],[.13,.59],[.13,.14],[.59,.14],[.59,-.14],[.13,-.14],
      [.13,-.59],[-.13,-.59],[-.13,-.14],[-.59,-.14],[-.59,.14],[-.13,.14]]
      .forEach(([x,y],i)=>i?slot.lineTo(x,y):slot.moveTo(x,y));
    slot.closePath();outer.holes.push(slot);
    screwFace=new T.ShapeGeometry(outer,8);
  }
  rod(g,p.clone().addScaledVector(normal,-r*.21),p,r*.80,r,pbr('black'),16);
  const face=mesh(g,screwFace.clone(),pbr('brushed'),p.clone().addScaledVector(normal,.012));
  face.quaternion.setFromUnitVectors(Z,normal);face.scale.setScalar(r);
}
function perimeter(g,outline,n,rings,material){
  const c=outline.reduce((v,p)=>v.add(p),V(0,0,0)).divideScalar(outline.length);
  const directions=outline.map(p=>{
    const a=c.clone().sub(p);return a.addScaledVector(n,-a.dot(n)).normalize();
  });
  const vertices=[],uv=[],indices=[];
  for(let i=0;i<=outline.length;i++)for(let j=0;j<rings.length;j++){
    const k=i%outline.length,[inset,d]=rings[j],index=i*rings.length+j;
    vertices.push(...outline[k].clone().addScaledVector(directions[k],inset).addScaledVector(n,-d).toArray());
    uv.push(i/outline.length*8,j*.22);
    if(i&&j)indices.push(index-rings.length-1,index-1,index,index-rings.length-1,index,index-rings.length);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geometry.setIndex(indices);geometry.computeVertexNormals();
  const firstNormal=V(0,0,0).fromBufferAttribute(geometry.attributes.normal,0);
  if(firstNormal.dot(n)<0){geometry.setIndex(indices.reverse());geometry.computeVertexNormals();}
  mesh(g,geometry,material);
}
export function formedPan(g,outline,n,depth,large=false){
  const m=large?1.5:1;
  perimeter(g,outline,n,[[.03,.32],[.26*m,.32],[.38*m,.46],[.51*m,.65],
    [.60*m,.98],[.64*m,depth-.52],[.76*m,depth-.20],[1.02*m,depth-.09]],large?pbr('primer'):pbr('brushed'));
  perimeter(g,outline,n,[[.22*m,.43],[.27*m,.31],[.36*m,.25],[.46*m,.30],[.53*m,.48]],pbr('rubber'));
}
export function bondingStrap(g,points,width){
  const curve=new T.CatmullRomCurve3(points);
  const normals=curve.computeFrenetFrames(22,false);
  const part=shapeGrid([22,8],(u,v)=>{
    const i=Math.round(u*22),t=v*tau;
    return curve.getPoint(u).addScaledVector(normals.normals[i],Math.cos(t)*width*.5)
      .addScaledVector(normals.binormals[i],Math.sin(t)*width*.13);
  },true);
  mesh(g,part,bondingCopper());
}
// p measures distance from the hinge along the door, distance along its pin,
// and physical inches inward. It follows the curved skin in all three cases.
export function doorHardware(g,p,length,span,{large=false,oval=false,bondPin}={}){
  const primer=pbr('primer'),metal=pbr('brushed'),steel=pbr('chrome'),rubber=pbr('rubber');
  const w=large?.53:.20,h=large?.78:.34;
  function hat(u,v0,v1){
    const profile=[[-1,0],[-.67,0],[-.44,h],[.44,h],[.67,0],[1,0]];
    const geo=shapeGrid([profile.length-1,10],(s,t)=>{
      const [du,d]=profile[Math.round(s*(profile.length-1))];
      return p(u+du*w*1.8/length,v0+(v1-v0)*t,.22+d);
    });
    const fn=V(0,0,0).fromBufferAttribute(geo.attributes.normal,0);
    if(fn.dot(p(u,.5,1).sub(p(u,.5,0)))<0){geo.setIndex(Array.from(geo.index.array).reverse());geo.computeVertexNormals();}
    mesh(g,geo,large?primer:metal);
    for(const f of [.12,.5,.88]){
      const v=v0+(v1-v0)*f,n=p(u,v,1).sub(p(u,v,0)).normalize();
      countersunk(g,p(u+w*1.39/length,v,.27),n,large?.18:.105);
    }
  }
  for(const u of large?[.18,.42,.66,.85]:[.26,.74])hat(u,oval?.27:.13,oval?.73:.87);
  // Interdigitated piano knuckles with a through-pin and riveted hinge leaf.
  const left=oval?.32:.13,right=1-left,hingeU=oval?.12:.068,num=large?28:12;
  const hingeAt=(t,d)=>p(hingeU,left+(right-left)*t,d);
  const pinR=large?.17:.112;
  rod(g,hingeAt(-.012,.42),hingeAt(1.012,.42),pinR*.60,pinR*.60,steel,10);
  for(let i=0;i<num;i++){
    const from=hingeAt((i+.045)/num,.42),to=hingeAt((i+.96)/num,.42);
    rod(g,from,to,pinR,pinR,i%2?metal:steel,10);
    if(i%2===0){
      const v=left+(right-left)*(i+.5)/num,pt=p(hingeU,v,.42),toe=p(hingeU+.06,v,.26);
      rod(g,pt,toe,pinR*.94,pinR*.84,metal,5);
      countersunk(g,toe,p(hingeU+.06,v,1).sub(p(hingeU+.06,v,0)).normalize(),pinR*.8);
    }
  }
  // Each trigger has a clevis, pivot and a wound return spring.
  for(const v of large?[.15,.37,.63,.83]:oval?[.36,.64]:[.23,.77]){
    const u=oval?.80:.86,r=large?.35:.20;
    const origin=p(u,v,.35),a=p(u+.01,v,.35).sub(origin).normalize();
    const b=p(u,v+.01,.35).sub(origin).normalize(),n=p(u,v,1).sub(p(u,v,0)).normalize();
    const at=(x,y,z)=>origin.clone().addScaledVector(a,x*r).addScaledVector(b,y*r).addScaledVector(n,z*r);
    for(const sign of [-1,1]){
      rod(g,at(-1.5,sign*1.58,-.30),at(.35,sign*1.58,1.4),r*.54,r*.52,metal,6);
      rod(g,at(.31,sign*1.58,1.38),at(1.95,sign*1.45,1.32),r*.41,r*.33,steel,6);
    }
    rod(g,at(.35,-2.04,1.4),at(.35,2.04,1.4),r*.33,r*.33,steel,10);
    const turns=[];
    for(let i=0;i<=36;i++){const angle=i*tau/9;turns.push(at(.35+.59*Math.cos(angle),-1.24+i*2.48/36,1.40+.59*Math.sin(angle)));}
    pipe(g,turns,r*.13,pbr('black'));
    rod(g,at(1.7,-1.48,1.36),at(1.7,1.48,1.36),r*.37,r*.37,steel,8);
  }
  const u=.51,v=.50,n=p(u,v,1).sub(p(u,v,0)).normalize(),center=p(u,v,.28),r=large?.8:.39;
  rod(g,center,center.clone().addScaledVector(n,r*.43),r*1.31,r*1.15,metal,22);
  rod(g,center.clone().addScaledVector(n,r*.43),center.clone().addScaledVector(n,r*.89),r*1.03,r*.82,rubber,20);
  const groundV=oval?.35:.18;
  const start=bondPin||p(.01,groundV,.36),lug=p(.29,groundV+.06,.48);
  bondingStrap(g,[start,p(.08,groundV+.012,.67),p(.18,groundV+.034,.98),lug],large?.55:.24);
  const groundNormal=p(.2,groundV,1).sub(p(.2,groundV,0)).normalize();
  for(const pos of [start,lug]){ring(g,pos,.20,.059,groundNormal,bondingCopper());bolt(g,pos,groundNormal,.12);}
}
