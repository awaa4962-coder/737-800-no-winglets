import * as T from 'three';
import {pbr} from './surface-finishes.js';
import {V,mesh,box,rod,pipe,ring,bolt,plaque,labelPlate,shapeGrid} from './maintenance-props.js';

const X=V(1,0,0),Y=V(0,1,0),Z=V(0,0,1),tau=2*Math.PI;
const coatings=new Map();
function coating(name,base,color,metalness,roughness){
  if(!coatings.has(name)){
    const m=pbr(base).clone();m.name=name;m.color.setHex(color);m.metalness=metalness;m.roughness=roughness;
    coatings.set(name,m);
  }
  return coatings.get(name);
}
function housing(g,origin,axis,profile,finish,n=36){
  const part=mesh(g,new T.LatheGeometry(profile.map(([s,r])=>new T.Vector2(r,s)),n),finish,origin);
  part.quaternion.setFromUnitVectors(Y,axis);
  return part;
}
function band(g,at,axis,r){
  // Rolled V section with two closure lugs, clamp bolt and captive nut.
  housing(g,at,axis,[[-.33,r-.12],[-.28,r+.04],[-.13,r+.21],[.13,r+.21],[.28,r+.04],[.33,r-.12]],pbr('chrome'));
  const radial=Z.clone().addScaledVector(axis,-axis.dot(Z)).normalize(),cross=radial.clone().cross(axis);
  const top=at.clone().addScaledVector(radial,r+.22);
  for(const side of [-1,1]){
    const lug=top.clone().addScaledVector(cross,side*.41);
    rod(g,lug.clone().addScaledVector(axis,-.34),lug.clone().addScaledVector(axis,.34),.24,.24,pbr('cast'),8);
  }
  rod(g,top.clone().addScaledVector(cross,-.76),top.clone().addScaledVector(cross,.78),.12,.12,pbr('brushed'),10);
  rod(g,top.clone().addScaledVector(cross,.48),top.clone().addScaledVector(cross,.70),.22,.22,pbr('chrome'),6);
}
function sleeve(g,p,axis,r){
  const orange=coating('Orange silicone pressure sleeve','rubber',0xc05f34,.06,.60);
  housing(g,p,axis,[[-1.68,r-.05],[-1.60,r+.18],[-1.33,r+.26],[-1.05,r+.15],
    [0,r+.23],[1.05,r+.15],[1.33,r+.26],[1.60,r+.18],[1.68,r-.05]],orange);
  for(const s of [-1.28,1.28])band(g,p.clone().addScaledVector(axis,s),axis,r+.22);
}
function bellows(g,p,axis,r,length){
  const section=[[-length/2-.20,r-.12]];
  for(let j=0;j<=10;j++){
    const s=length*(j/10-.5);
    section.push([s,r+.03]);
    if(j<10)section.push([s+length*.025,r+.16],[s+length*.05,r+.35],[s+length*.075,r+.17]);
  }
  section.push([length/2+.20,r-.12]);
  housing(g,p,axis,section,pbr('brushed'));
  for(const d of [-1,1])band(g,p.clone().addScaledVector(axis,d*(length/2+.14)),axis,r+.09);
}
function exchanger(g,x,y,width,height,side){
  const alloy=pbr('brushed'),cast=pbr('cast'),paint=coating('PACK plenum enamel','primer',0xaaa277,.39,.55);
  const back=-12.7,front=-5.95;
  box(g,V(x,y,(front+back)/2),[width,height,front-back],cast);
  box(g,V(x,y,front+.05),[width-.7,height-.58,.13],pbr('black'));
  const finCount=Math.floor(height/.31);
  for(let i=1;i<finCount;i++){
    const fin=box(g,V(x,y+(i/finCount-.5)*(height-.6),front+.13),[width-.84,.085,.34],alloy);
    fin.rotation.x=-.21;
  }
  for(const f of [-.47,-.17,.17,.47])box(g,V(x+width*f,y,front+.19),[.17,height-.16,.25],alloy);
  for(const s of [-1,1]){
    box(g,V(x,y+s*height*.49,front+.15),[width+.18,.32,.56],alloy);
    for(const sx of [-.43,.43])bolt(g,V(x+width*sx,y+s*height*.48,front+.45),Z,.16);
  }
  // Sheet-metal transition from the rectangular core to a round pipe.
  for(const dir of [-1,1]){
    const start=x+dir*width*.48,end=x+dir*(width*.5+2.5),cy=y+side*.45;
    const duct=shapeGrid([4,32],(u,v)=>{
      const a=v*tau,c=Math.cos(a),s=Math.sin(a),reach=1/Math.max(Math.abs(c),Math.abs(s));
      const ht=T.MathUtils.lerp(height*.47*reach,2.05,u),dp=T.MathUtils.lerp(3.25*reach,2.05,u);
      return V(T.MathUtils.lerp(start,end,u),y+side*.45*u+ht*c,-9.27+dp*s);
    },dir>0);
    mesh(g,duct,paint);
    band(g,V(end,cy,-9.27),X,2.05);
  }
}
function volute(g,x,y,z,r,turn){
  const cast=pbr('cast'),c=V(x,y,z);
  housing(g,c,Z,[[-3.05,2.15],[-2.50,3.25],[-1.20,r*.81],[.35,r*.83],
    [1.58,r*.71],[2.28,r*.46],[2.67,r*.33],[2.67,.02]],cast);
  const loop=shapeGrid([38,12],(s,v)=>{
    const a=turn+s*tau,b=v*tau,rad=r*(.55+.17*s),thick=r*(.18+.12*s);
    return V(x+(rad+thick*Math.cos(b))*Math.cos(a),y+(rad+thick*Math.cos(b))*Math.sin(a),z+.32+thick*Math.sin(b));
  });
  mesh(g,loop,cast);
  ring(g,c.clone().add(V(0,0,2.32)),r*.40,.15,Z,pbr('brushed'));
  for(let i=0;i<7;i++){
    const a=i*tau/7;
    const root=V(x+r*.40*Math.cos(a),y+r*.40*Math.sin(a),z+2.20);
    const end=V(x+r*.72*Math.cos(a+.14),y+r*.72*Math.sin(a+.14),z+1.07);
    rod(g,root,end,.18,.29,cast,5);
    bolt(g,end,Z,.20);
  }
  const end=V(x+r*.72*Math.cos(turn),y+r*.72*Math.sin(turn),z+.32);
  return [end,end.clone().add(V(-Math.sin(turn)*2.4,Math.cos(turn)*2.4,0))];
}
export function buildPack(g,side){
  const alloy=pbr('brushed'),cast=pbr('cast'),green=pbr('primer'),braid=pbr('braid');
  const vessel=coating('Water separator resin shell','cast',0x584035,.17,.56);
  // Stamped frames, mounting saddles and clipped pneumatic sensing lines.
  for(const x of [-39,-22,-6,10,25,39]){
    box(g,V(x,0,-16.1),[.52,27,2.2],green);
    box(g,V(x,0,-14.94),[1.6,27,.23],green);
    for(const yy of [-12,11])bolt(g,V(x,yy,-14.8),Z,.24);
  }
  for(const y of [-11.8,11.8])box(g,V(0,y,-15.4),[82,.80,.70],green);
  const sx=-28,sy=-.4,sz=-9.0;
  housing(g,V(sx,sy,sz),X,[[-11.6,.15],[-11.4,2.0],[-10.4,3.45],[-8.6,4.55],
    [-7.7,4.78],[5,4.78],[6.9,4.68],[8.5,4.08],[10.7,2.55],[12.0,2.12]],vessel);
  for(const x of [-36.6,-21.8])band(g,V(x,sy,sz),X,4.82);
  housing(g,V(sx,sy,sz),X,[[-11.6,.12],[-11.5,2.14],[-10.5,3.64],[-9.0,4.52],[-8.55,4.68]],alloy);
  for(const x of [-34,-23,-8,1.5,17,31]){
    for(const sign of [-1,1]){
      const foot=V(x,sign*(x< -14?5.7:4.7),-14.6);
      box(g,foot,[1.8,1.3,.5],green);bolt(g,foot.clone().add(V(.42,.1,.24)),Z,.22);
      rod(g,foot,V(x,sign*2.85,-10.1),.40,.58,cast,8);
    }
  }
  plaque(g,V(-28.5,sy+.2,-4.08),5.6,1.58,labelPlate('WATER SEPARATOR','DRAIN   ↓'));
  rod(g,V(-30,-4.44,-9),V(-30,-5.83,-9),.60,.43,alloy,6);
  pipe(g,[[-30,-5.65,-9],[-30,-7.45,-9],[-31.9,-8.9,-9.6],[-36.6,-9.2,-11.5],[-37.9,-12,-14.3]],.39,braid);
  // Both volutes share the bearing housing. Their tangential outlet ports
  // continue into the manifolds instead of stopping at the casting surface.
  rod(g,V(-16.2,0,-9.1),V(2.5,0,-9.1),2.10,2.03,cast,32);
  sleeve(g,V(-15.2,0,-9.05),X,2.03);
  const low=volute(g,-7.4,.1,-9.2,5.2,Math.PI*.83),high=volute(g,.7,1.6,-9.45,4.70,-Math.PI*.21);
  for(const yy of [-5.8,5.85])exchanger(g,22,yy,14.0,8.2,Math.sign(yy));
  pipe(g,[...low,V(-11.9,-4.5,-8.96),V(-10.0,-8.1,-9.2),V(-4.0,-8.3,-9.30),
    V(3.5,-8.3,-9.30),V(8.4,-7.6,-9.3),V(12.6,-6.25,-9.27)],1.53,alloy);
  bellows(g,V(-2.9,-8.3,-9.3),X,1.54,4.15);
  pipe(g,[...high,V(5.9,6.7,-9.2),V(8.0,7.4,-9.27),V(10.0,6.75,-9.27),V(12.6,6.30,-9.27)],1.92,alloy);
  sleeve(g,V(10.32,6.71,-9.27),V(.98,-.18,0).normalize(),1.91);
  pipe(g,[[31.4,6.3,-9.27],[34,6.3,-9.25],[37,4.2,-9.32],[37.8,.5,-9.4],
    [37.2,-3.95,-9.4],[34.7,-6.1,-9.27],[31.4,-6.25,-9.27]],2.03,alloy);
  band(g,V(37.73,.50,-9.40),Y,2.08);
  pipe(g,[[-38.8,0,-9.1],[-40.0,2.9,-9.1],[-37.4,7.6,-9.1],[-33.5,8.5,-9.1],
    [-24,8.5,-9.1],[-17.8,8.3,-9.1],[-12.9,6.9,-9.2],[-8.7,3.4,-9.2]],1.40,alloy);
  sleeve(g,V(-32.7,8.48,-9.1),X,1.42);bellows(g,V(-23.2,8.5,-9.1),X,1.4,3.15);
  // Butterfly-valve servo, clevis and protected small-bore reference lines.
  const servo=V(36.9,.6,-6.67);
  housing(g,servo,Z,[[0,1.37],[.29,1.60],[1.04,1.54],[1.42,1.13],[1.5,.01]],cast);
  const bearing=servo.clone().add(V(-2.8,-1.2,1.2));
  rod(g,servo.clone().add(V(0,0,1.55)),bearing,.31,.22,alloy,8);
  bolt(g,bearing,Z,.25);
  pipe(g,[bearing,V(32.4,-1.7,-5.3),V(32.15,-3.9,-6.8)],.19,alloy);
  for(const j of [0,1]){
    const y=(side>0?10.8:-11.0)+j*.68;
    pipe(g,[[-6+j,3.4,-6.0],[-8,5.5,-7.3],[-11,y,-11.9],[-16,y,-12],
      [-29,y,-12],[-33,y,-12],[-35,y*.77,-10.6]],.16,j?braid:alloy);
    for(const x of [-16,-29]){ring(g,V(x,y,-12),.21,.09,X,alloy);rod(g,V(x,y,-12.28),V(x,y,-15.4),.16,.21,green,6);}
  }
  g.userData.packEquipment={heatExchangers:2,acmVolutes:2,waterSeparators:1,bellows:2,siliconeSleeves:3};
}
