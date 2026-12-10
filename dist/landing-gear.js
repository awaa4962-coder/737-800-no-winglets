import {submit,runSync} from './workers/pool.js';
import * as T from 'three';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';
import {insideWell} from './wheel-wells.js';
import {reverseFaces} from './model-geometry.js';
import {pbr} from './surface-finishes.js';

// Boeing D6-58325-7, 7.2.1. Wheel and rim diameters and spacings in inches.
export const footprint={
  nose:{x:93,y:718.3,track:0,spacing:16,diameter:27,width:7.75,rim:15},
  main:{x:707,y:717,track:225,spacing:34,diameter:44.5,width:16.5,rim:21}
};
const V=(x,y,z)=>new T.Vector3(x,y,z);
const tau=Math.PI*2;
const mat=(color,metalness,roughness)=>new T.MeshStandardMaterial({color,metalness,roughness});
const enamel=mat(0xc4c7c4,.15,.43),alloy=mat(0x92979a,.52,.46),steel=mat(0xabb5bb,.77,.25);
const bolt=mat(0x686e70,.58,.46),black=mat(0x303337,.03,.78),tire=mat(0x28292a,.02,.85);
const white=mat(0xe3e5e4,.08,.45),inside=mat(0xb6b9ac,.17,.53);
steel.userData.skyReflection=true;
tire.name='Tire';
function mesh(g,geometry,material){const obj=new T.Mesh(geometry,material);g.add(obj);return obj;}
function rod(g,a,b,r1,r2,m,segments=12){
  const dir=b.clone().sub(a),o=mesh(g,new T.CylinderGeometry(r2,r1,dir.length(),segments),m);
  o.position.copy(a).lerp(b,.5);o.quaternion.setFromUnitVectors(V(0,1,0),dir.normalize());return o;
}
function routed(g,p,r,m){
  const curve=new T.CatmullRomCurve3(p.map(a=>V(...a)));
  mesh(g,new T.TubeGeometry(curve,Math.max(10,p.length*3),r,6,false),m);
}
function disk(g,x,y,z,r,t,m,segments=16){return rod(g,V(x,y,z-t/2),V(x,y,z+t/2),r,r,m,segments);}
function revolve(g,profile,z,m,segments=64,openFaceSide=null){
  const o=mesh(g,new T.LatheGeometry(profile.map(([r,h])=>new T.Vector2(r,h)),segments),m);
  // In an axial/radial chart an outward skin traverses the outer radius
  // toward increasing axial position. Mirrored brake castings reverse that path.
  let area=0;
  for(let i=0;i<profile.length;i++){
    const a=profile[i],b=profile[(i+1)%profile.length];area+=a[0]*b[1]-b[0]*a[1];
  }
  // The concave wheel bowl is an open annulus from rim inward to axle.
  // Its exposed axial side is known, whereas closing that profile with a
  // fictitious rim-to-bearing chord reverses its signed area.
  if(openFaceSide===null?area<0:openFaceSide<0)reverseFaces(o.geometry);
  o.rotation.x=Math.PI/2;o.position.z=z;return o;
}
// The chart runs once around the circumference and from bead to bead.
// Emboss only the known tire size. The two sidewalls face in opposite directions.
const rubberBySize=new Map();
function tireChart(spec){
  const canvas=document.createElement('canvas');
  canvas.width=1024;canvas.height=256;
  const c=canvas.getContext('2d');
  c.fillStyle='#737373';c.fillRect(0,0,canvas.width,canvas.height);
  const size=spec===footprint.nose?'27 × 7.75 – 15':'H44.5 × 16.5 – 21';
  for(const sign of [-1,1]){
    c.save();c.translate(512,sign===1?32:224);c.scale(-sign,-sign);
    c.font='600 21px Arial, sans-serif';c.textAlign='center';c.fillStyle='#a8a8a8';
    c.fillText(size,0,7);
    for(const y of [-24,21]){
      c.fillStyle='#909090';c.fillRect(-1024,y,2048,2);
    }
    c.restore();
  }
  return {canvas,pixels:c.getImageData(0,0,canvas.width,canvas.height).data};
}
function finishTire(spec,canvas,pixels){
  const heightMap=new T.CanvasTexture(canvas);heightMap.wrapS=T.RepeatWrapping;heightMap.anisotropy=8;
  const colorCanvas=document.createElement('canvas');colorCanvas.width=canvas.width;colorCanvas.height=canvas.height;
  colorCanvas.getContext('2d').putImageData(new ImageData(pixels,canvas.width,canvas.height),0,0);
  const albedo=new T.CanvasTexture(colorCanvas);albedo.wrapS=T.RepeatWrapping;albedo.colorSpace=T.SRGBColorSpace;albedo.anisotropy=8;
  const rubber=tire.clone();rubber.color.set(0xffffff);rubber.map=albedo;rubber.bumpMap=heightMap;rubber.bumpScale=.0025;
  rubberBySize.set(spec,rubber);return rubber;
}
function tireInput(chart){return {width:chart.canvas.width,height:chart.canvas.height,pixels:chart.pixels};}
function moldedRubber(spec){
  if(rubberBySize.has(spec))return rubberBySize.get(spec);
  const chart=tireChart(spec);
  return finishTire(spec,chart.canvas,runSync('tire',tireInput(chart)).pixels);
}
let tirePreparation;
export function prepareTireTextures(){
  return tirePreparation??=Promise.all(Object.values(footprint).filter(spec=>!rubberBySize.has(spec)).map(async spec=>{
    const chart=tireChart(spec),{pixels}=await submit('tire',tireInput(chart));
    return finishTire(spec,chart.canvas,pixels);
  }));
}
const tireSegments=spec=>spec===footprint.nose?80:96;
// Sample the curved shoulder until the chord error is below 0.034 inches.
// Each edge of a molded groove or chine is retained separately.
function shoulderProfile(curve){
  const points=[curve.getPoint(0)];
  function append(u,v,a,b){
    const mid=(u+v)/2,m=curve.getPoint(mid);
    if(v-u>.15||m.distanceTo(a.clone().lerp(b,.5))>.034){
      append(u,mid,a,m);append(mid,v,m,b);
    }else points.push(b);
  }
  append(0,1,points[0],curve.getPoint(1));return points;
}
function tireSkin(g,spec,z,profile){
  const lengths=[0];
  for(let i=1;i<profile.length;i++)lengths.push(lengths[i-1]+Math.hypot(
    profile[i][0]-profile[i-1][0],profile[i][1]-profile[i-1][1]));
  const shell=revolve(g,profile,z,moldedRubber(spec),tireSegments(spec)),uv=shell.geometry.attributes.uv;
  for(let i=0;i<uv.count;i++){
    if(g.scale.z<0)uv.setX(i,1-uv.getX(i));
    uv.setY(i,lengths[i%profile.length]/lengths.at(-1));
  }
}
function valve(g,x,y,z,side){
  disk(g,x,y,z,.31,.19,bolt,6);
  const base=V(x,y,z),tip=V(x+.2,y+.09,z+side*.71);
  rod(g,base,tip,.15,.12,alloy,12);
  rod(g,tip,tip.clone().add(V(.075,.034,side*.25)),.15,.15,black,10);
}
// Sweep a shallow wheel cover from the valve opening out to the circular rim.
// Both circles are real boundaries, so the recessed valve is visible at grazing angles.
function mainCover(g,seat,z){
  const radius=seat-.52,hx=.63*seat,hy=.12*seat,hole=.77;
  const pos=[],idx=[],segments=80,rings=6;
  for(let i=0;i<=segments;i++){
    const a=tau*i/segments,dx=Math.cos(a),dy=Math.sin(a),dot=hx*dx+hy*dy;
    const end=-dot+Math.sqrt(radius*radius-hx*hx-hy*hy+dot*dot);
    for(let j=0;j<=rings;j++){
      const d=hole+(end-hole)*j/rings,x=hx+d*dx,y=hy+d*dy;
      const height=.22+1.02*(1-(x*x+y*y)/(radius*radius));
      pos.push(x,y,z+height);
      if(i&&j){const k=i*(rings+1)+j,l=k-rings-1;idx.push(l-1,l,k,l-1,k,k-1);}
    }
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setIndex(idx);geo.computeVertexNormals();mesh(g,geo,enamel);
  const lip=revolve(g,[[hole+.06,.83],[hole,.84],[hole-.055,.73],[hole-.055,.04]],z,alloy,48);
  lip.position.x=hx;lip.position.y=hy;
  disk(g,hx,hy,z-.16,hole,.20,black);valve(g,hx,hy,z-.43,1);
}
function wheel(g,spec,side,isNose){
  const r=spec.diameter/2,w=spec.width,z=side*spec.spacing/2,seat=spec.rim/2;
  const shoulder=new T.CatmullRomCurve3([[seat,.37*w],[seat+.45,.43*w],[r*.76,.485*w],[r*.82,w/2],[r*.89,.488*w],[r*.947,.43*w],[r*.983,.34*w],[r*.997,.275*w]].map(([x,y])=>V(x,y,0)));
  const arc=shoulderProfile(shoulder).map(p=>[p.x,Math.min(p.y,.5*w)]);
  if(isNose){
    // Keep matching shoulders at the chine inspection station, including the
    // smooth inboard tire wall opposite the lip.
    const radial=.925*r,k=arc.findIndex(([rho])=>rho>radial),a=arc[k-1],b=arc[k];
    arc.splice(k,0,[radial,T.MathUtils.lerp(a[1],b[1],(radial-a[0])/(b[0]-a[0]))]);
  }
  // The water-deflecting chine is molded into the OUTBOARD shoulder only.
  // Its projecting lip sets the maximum section width. The opposing smooth
  // shoulder and the rolling diameter retain the Boeing tire envelope.
  const chined=isNose?[[seat,.37*w],[seat+.45,.409*w],[r*.76,.426*w],
    [r*.811,.405*w],[r*.84,.396*w],[r*.852,.402*w],[r*.871,.482*w],
    [r*.877,.498*w],[r*.885,.5*w],[r*.89,.495*w],[r*.904,.416*w],
    [r*.925,.397*w],[r*.947,.41*w],[r*.983,.34*w],[r*.997,.275*w]]:arc;
  const section=(side<0?chined:arc).map(([rr,h])=>[rr,-h]);
  // Cut circumferential tread channels into the profile, including their bottoms.
  const grooves=isNose?[-.18,0,.18]:[-.245,-.084,.084,.245];
  for(const f of grooves){
    const off=f*w,half=isNose?.095:.16;
    for(const [dy,depth] of [[-half-.09,0],[-half,.09],[-half*.68,isNose?.21:.32],[half*.68,isNose?.21:.32],[half,.09],[half+.09,0]])
      section.push([r-depth,off+dy]);
  }
  section.push(...(side>0?chined:arc).slice().reverse());
  tireSkin(g,spec,z,section);
  // Rolled bead seat, recessed wheel bowl and bearing cap.
  const outer=z+side*w*.415;
  revolve(g,[[seat+.35,-.415*w],[seat+.35,.415*w],[seat-.12,.444*w],[seat-.66,.433*w],[seat-1,.35*w],[seat-1,-.35*w],[seat-.66,-.433*w],[seat-.12,-.444*w],[seat+.35,-.415*w]],z,alloy);
  if(!isNose&&side===1)mainCover(g,seat,outer);
  else{
    const face=[[seat-.58,.04],[seat-1,-.42],[seat-1.5,-.82],[seat*.49,-1.15],[seat*.28,-.12],[seat*.18,.52],[.04,.55]];
    revolve(g,face.map(([rr,h])=>[rr,side*h]),outer,isNose?alloy:enamel,64,side);
    const count=isNose?10:12;
    for(let j=0;j<count;j++){
      const a=tau*j/count,x=seat*.72*Math.cos(a),y=seat*.72*Math.sin(a);
      disk(g,x,y,outer-side*.81,.48,.24,alloy,14);
      disk(g,x,y,outer-side*.65,.37,.14,bolt,14);
      disk(g,x,y,outer-side*.48,.29,.22,steel,6);
    }
    revolve(g,[[.01,.57],[seat*.20,.57],[seat*.19,.91],[seat*.14,1.12],[seat*.06,1.21],[.01,1.21]].map(([rr,h])=>[rr,side*h]),outer,bolt,36);
    valve(g,seat*.72*Math.cos(Math.PI/count),seat*.72*Math.sin(Math.PI/count),outer-side*.78,side);
  }
  const inner=z-side*w*.39;
  if(isNose){
    disk(g,0,0,inner,seat*.90,.55,alloy);
    return;
  }
  addBrake(g,seat,inner,side);
}
function addBrake(g,seat,inner,side){
  const carbon=pbr('carbon'),cast=pbr('cast'),aluminium=pbr('brushed'),chrome=pbr('chrome');
  const faceZ=offset=>inner-side*offset;
  // Alternate keyed rotor/stator annuli. Leave a real center bore for the axle.
  for(let i=0;i<7;i++){
    const radius=seat*(i%2?.795:.84),z=faceZ(i*.38);
    const disc=revolve(g,[[3.6,-.13],[radius-.075,-.13],[radius,-.072],[radius,.072],[radius-.075,.13],[3.6,.13],[3.6,-.13]],z,carbon,50);
    const pos=disc.geometry.attributes.position,uv=disc.geometry.attributes.uv;
    // Scallop the drive-key channels directly into the annulus and wrap the
    // circumferential wear texture around it independently of the thin edge.
    for(let n=0;n<pos.count;n++){
      const column=Math.floor(n/7),s=column%5,rr=Math.hypot(pos.getX(n),pos.getZ(n));
      if(i%2===0&&rr>radius-.20&&(s===0||s===1||s===4)){
        const f=1-(s===0?.60:.42)/rr;pos.setXYZ(n,pos.getX(n)*f,pos.getY(n),pos.getZ(n)*f);
      }
      uv.setXY(n,uv.getX(n)*9,(uv.getY(n)+i*.12)*1.8);
    }
    disc.geometry.computeVertexNormals();
  }
  const profile=[[3.1,2.51],[8.58,2.51],[8.63,2.65],[8.35,2.82],[7.85,2.89],[7.6,3.08],[3.24,3.08],[3.1,2.92],[3.1,2.51]];
  revolve(g,profile.map(([r,d])=>[r,-side*d]),inner,cast,48);
  revolve(g,[[8.34,2.60],[8.62,2.60],[8.54,2.76],[8.31,2.78]].map(([r,d])=>[r,-side*d]),inner,aluminium,48);
  revolve(g,[[3.12,3.00],[4.1,3.00],[4.36,3.22],[4.22,3.51],[3.12,3.51],[3.12,3.00]].map(([r,d])=>[r,-side*d]),inner,cast,64);
  for(let j=0;j<5;j++){
    const a=tau*j/5,xx=seat*.64*Math.cos(a),yy=seat*.64*Math.sin(a);
    const bore=(r,d)=>V(r*Math.cos(a),r*Math.sin(a),faceZ(d));
    rod(g,bore(3.9,3.2),bore(seat*.62,3.2),.62,.86,cast,12);
    disk(g,xx,yy,faceZ(3.12),1.37,.90,cast,20);
    disk(g,xx,yy,faceZ(3.63),1.17,.16,aluminium,20);
    disk(g,xx,yy,faceZ(3.83),.68,.26,cast,16);
    disk(g,xx,yy,faceZ(4.01),.46,.18,chrome,6);
    for(const da of [-.055,.055]){
      const b=a+da,rx=seat*.79*Math.cos(b),ry=seat*.79*Math.sin(b);
      rod(g,bore(seat*.72,3.04),V(rx,ry,faceZ(2.83)),.16,.13,cast,7);
    }
  }
  const hoseA=V(-4.85,5.4,faceZ(3.45)),hoseB=V(-4.85,5.4,faceZ(4.3));
  rod(g,hoseA,hoseB,.60,.60,pbr('blue'),6);
  routed(g,[hoseB.toArray(),[-5.4,5.9,faceZ(4.7)],[-6.2,8.8,faceZ(4.25)],[-4.6,10.4,faceZ(3.4)],[-1,12.3,-side*5]],.29,pbr('braid'));
  rod(g,V(-1.45,12.0,-side*4.8),V(-.62,12.6,-side*5.25),.50,.50,pbr('blue'),6);
  // The pin slides axially in a guide on the inboard brake face. In the
  // worn training state its end stays flush and its guide remains pickable.
  const px=seat*.62,py=-seat*.36,face=inner-side*3.98;
  const guide=revolve(g,[[.247,-.45],[.57,-.45],[.62,-.39],[.62,.39],[.57,.45],[.247,.45],[.247,-.45]],face+side*.45,aluminium,40);
  guide.position.x=px;guide.position.y=py;
  guide.name='brake-wear-guide';guide.userData.inspectId='brake-wear-pin';
  // Axial flange, hex gland and two narrow witness marks at the guide mouth.
  disk(g,px,py,face+side*.78,.82,.19,cast,24);
  disk(g,px,py,face+side*.56,.76,.27,chrome,6);
  for(const [dist,half,r,finish] of [[.235,.095,.655,pbr('red')],[.095,.043,.646,white]]){
    const band=revolve(g,[[r,-half],[r,half]],face+side*dist,finish,32);band.position.x=px;band.position.y=py;
  }
  const pin=disk(g,px,py,face-side*.62,.23,1.26,chrome,24);
  for(const along of [.04,.30]){
    const mark=mesh(pin,new T.CylinderGeometry(.232,.232,.025,20,1,true),bolt);mark.position.y=-side*along;
  }
  pin.name='brake-wear-pin';pin.userData.inspectId='brake-wear-pin';
  pin.userData.normalZ=pin.position.z;pin.userData.flushZ=pin.position.z+side*1.25;
}
// A webbed link with a real opening through the casting, a pin and a cap on each end.
function link(g,a,b,w,t,pinAxis,m=enamel){
  const along=b.clone().sub(a).normalize();
  const width=along.clone().cross(pinAxis).normalize(),normal=width.clone().cross(along).normalize();
  const len=a.distanceTo(b),s=new T.Shape();
  s.moveTo(-w*.46,0);s.quadraticCurveTo(-w*.46,-w*.44,0,-w*.44);s.quadraticCurveTo(w*.46,-w*.44,w*.46,0);
  s.lineTo(w*.38,len);s.quadraticCurveTo(w*.38,len+w*.34,0,len+w*.34);s.quadraticCurveTo(-w*.38,len+w*.34,-w*.38,len);s.closePath();
  if(len>w*1.35){
    const opening=new T.Path();opening.moveTo(-w*.19,w*.52);opening.lineTo(-w*.11,len-w*.49);opening.lineTo(w*.11,len-w*.49);opening.lineTo(w*.19,w*.52);opening.closePath();s.holes.push(opening);
  }
  const o=mesh(g,new T.ExtrudeGeometry(s,{depth:t,bevelEnabled:true,bevelThickness:.13,bevelSize:.12,bevelSegments:1,curveSegments:5}),m);
  o.position.copy(a).addScaledVector(normal,-t/2);o.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(width,along,normal));
  for(const p of [a,b]){
    rod(g,p.clone().addScaledVector(normal,-t*.63),p.clone().addScaledVector(normal,t*.63),w*.23,w*.23,alloy);
    rod(g,p.clone().addScaledVector(normal,t*.64),p.clone().addScaledVector(normal,t*.77),w*.155,w*.155,bolt,6);
  }
}
function strut(g,nose){
  const lower=V(0,1,0),upper=nose?V(-2,66,0):V(-11,80,9);
  const at=t=>lower.clone().lerp(upper,t),r=nose?2.75:4.25;
  rod(g,at(0),at(.30),r,r,steel,32);
  rod(g,at(.26),at(.28),r*1.24,r*1.24,black);
  rod(g,at(.28),at(.325),r*1.42,r*1.42,alloy);
  rod(g,at(.325),at(.93),r*1.36,r*1.22,enamel,32);
  for(const t of [.38,.55,.83,.92])rod(g,at(t),at(t+.025),r*1.49,r*1.46,enamel);
  rod(g,at(.93),at(1),r*1.22,r*1.1,enamel);
  const axis=nose?V(0,0,1):V(1,0,0);
  rod(g,upper.clone().addScaledVector(axis,-8),upper.clone().addScaledVector(axis,8),r*1.1,r*1.1,alloy);
  const knee=nose?V(13,11,0):V(13.3,11.5,1.2);
  for(const z of [-2.4,2.4]){
    const delta=V(0,0,z);link(g,at(.31).add(V(2,0,z)),knee.clone().add(delta),nose?2.7:3.6,1.15,V(0,0,1));
    link(g,knee.clone().add(delta),V(2,3,z),nose?2.7:3.6,1.15,V(0,0,1));
  }
  if(nose){
    const pivot=V(-23,62,0),joint=V(-12,48,0),foot=at(.42);
    link(g,pivot,joint,4.1,3.3,V(0,0,1));link(g,joint,foot,3.8,3.2,V(0,0,1));
    // Forward-facing fork below the lamp, with an open throat and transverse pin.
    for(const z of [-2.45,2.45]){
      link(g,V(-1.1,10.3,z),V(-6.4,4.2,z),2.65,1.02,V(0,0,1),alloy);
      link(g,V(.10,1.1,z),V(-6.4,4.2,z),2.18,.96,V(0,0,1),alloy);
    }
    rod(g,V(-6.4,4.2,-3.45),V(-6.4,4.2,3.45),.76,.76,bolt);
    const housing=mesh(g,new T.BoxGeometry(4.5,5.7,6.7),alloy);
    housing.position.set(-1.5,20.5,0);
    for(const z of [-3.9,3.9]){
      rod(g,V(3,39,z),V(4.5,27,z*1.23),1.1,1.1,alloy);rod(g,V(4.5,27,z*1.23),V(1.8,22,z*1.42),.59,.59,steel);
      routed(g,[[2,46,z],[4,33,z*1.3],[5,24,z*1.25],[12,13,z*.70],[10,7,z*.71]],.36,black);
    }
    for(const z of [-2.2,2.2]){
      link(g,V(-3,12,z),V(-4.9,16.5,z),1.54,.66,V(0,0,1),alloy);
      rod(g,V(-3.7,20,z),V(-3.9,17,z),.67,.52,alloy);
    }
    rod(g,V(-2.8,16,0),V(-5.6,16,0),2.42,2.60,bolt);
    rod(g,V(-5.6,16,0),V(-6.0,16,0),2.55,2.53,steel);
    const lens=mat(0xc4ccce,.55,.20);lens.userData.skyReflection=true;
    rod(g,V(-6.0,16,0),V(-6.07,16,0),2.18,2.18,lens);
    for(const z of [-1.3,-.85,-.41,0,.41,.85,1.3]){
      const dy=Math.sqrt(1.74**2-z*z);
      rod(g,V(-6.10,16-dy,z),V(-6.10,16+dy,z),.055,.055,alloy,6);
    }
    rod(g,V(-6.12,16,0),V(-6.22,16,0),.45,.23,white,16);
    routed(g,[[-3,16,-2],[-2,18,-2.7],[1,21,-3.6],[2,27,-3.7]],.26,black);
  }else{
    const p=V(-4,23,1.8),elbow=V(-10,45,-21),pivot=V(-17,65,-54);
    link(g,p,elbow,6.4,4.2,V(1,0,0));link(g,elbow,pivot,6.8,4.6,V(1,0,0));
    link(g,at(.74),V(-10,50,-16),3.1,2.5,V(1,0,0));link(g,V(-10,50,-16),elbow,2.6,2.1,V(1,0,0));
    // AAIU 2020-014, figure 1 and photo 1. The actuator acts at the top
    // of the leg, cradled between the side webs of the walking beam.
    const head=at(.94),hanger=V(-13,76,-35),trunnion=V(-11,77,-24);
    for(const dx of [-2.7,2.7]){
      const off=V(dx,0,0);
      link(g,head.clone().add(off),trunnion.clone().add(off),4.8,1.2,V(1,0,0),alloy);
      link(g,trunnion.clone().add(off),hanger.clone().add(off),3.6,1.1,V(1,0,0),alloy);
    }
    const a=hanger.clone().add(V(0,-2.7,0)),b=at(.86),j=a.clone().lerp(b,.63);
    rod(g,a,j,2.15,2.15,alloy);rod(g,j,b,1.07,1.07,steel);
    link(g,V(1,11,-2),V(-16,69,-5),3.15,2.4,V(0,0,1),enamel);
    for(const z of [-1,1]){
      const end=V(-10+z*1.55,56,-10),start=V(-12+z*1.55,66,-.8),points=[];
      const springAxis=end.clone().sub(start).normalize(),perp=springAxis.clone().cross(V(1,0,0)).normalize();
      for(let i=0;i<=80;i++){
        const angle=tau*i/8;
        points.push(start.clone().lerp(end,i/80).addScaledVector(perp,.67*Math.sin(angle)).add(V(.67*Math.cos(angle),0,0)).toArray());
      }
      routed(g,points,.20,bolt);
    }
    for(const z of [-1,1]){
      const side=z*3.6;
      routed(g,[[-6,69,4+side],[-7,57,3+side],[-6,40,2+side],[-5,28,side],[0,22,side],[8.8,14,side],[8.8,6,side],[4,2,z*7.1]],.47,black);
      routed(g,[[-9,68,2+side],[-9,55,side],[-8.9,44,side],[-5.8,38,side]],.28,steel);
    }
  }
}
function doorPlate(g,points,z,thickness,side){
  const s=new T.Shape();points.forEach(([x,y],i)=>i?s.lineTo(x,y):s.moveTo(x,y));s.closePath();
  const p=mesh(g,new T.ExtrudeGeometry(s,{depth:thickness,bevelEnabled:true,bevelSize:.19,bevelThickness:.12,bevelSegments:2}),white);
  p.position.z=z-(side<0?thickness:0);
  const inner=z-side*.27;
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];rod(g,V(...a,inner),V(...b,inner),.39,.39,inside);
  }
}
export const noseDoorStations=[25,26,28,32,37,44,52,62,73,84,93,100,104,105];
function noseDoorFinish(livery){
  const canvas=document.createElement('canvas');canvas.width=384;canvas.height=192;
  const ctx=canvas.getContext('2d'),map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;map.name='Nose gear door inscriptions';
  const material=white.clone();material.map=map;
  function set(name){
    const number={peacock:'5701',jinbei:'05'}[name];
    ctx.fillStyle='white';ctx.fillRect(0,0,384,192);
    for(const [row,side] of [[0,1],[1,-1]])if(number){
      const top=row*96;
      ctx.fillStyle='#8b1c2c';ctx.fillRect(side>0?325:52,top+1,6,94);
      ctx.font='500 51px Arial, sans-serif';ctx.fillStyle='#202329';
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(number,192,top+50);
    }
    map.needsUpdate=true;
  }
  set(livery);return {material,set};
}
function noseDoor(g,side,lowerHull,finish){
  // Read the same bay aperture as the fuselage cutter; sample the mounted
  // hinge against the actual local skin rather than a plane in axle space.
  const axle=footprint.nose,sections=[];
  const lowerEdge=[[-68,29],[-65,27.2],[-60,26.2],[-31,22],[0,18.8],[10,18.7],[12,20]];
  for(const x of noseDoorStations){
    let inner=0,outer=24;
    for(let i=0;i<20;i++){
      const mid=(inner+outer)/2;
      if(insideWell(x,side*mid))inner=mid;else outer=mid;
    }
    const dx=x-axle.x,k=Math.max(1,lowerEdge.findIndex(p=>p[0]>=dx));
    const a=lowerEdge[k-1],b=lowerEdge[k],blend=(dx-a[0])/(b[0]-a[0]);
    sections.push([dx,lowerHull(x,inner*side)-axle.y-.065,T.MathUtils.lerp(a[1],b[1],blend),inner]);
  }
  (g.userData.noseDoorHinges??=[]).push(sections.map(([dx,y,,z])=>[dx+axle.x,y+axle.y,side*z]));
  const pos=(row,f,offset=0)=>{const [x,top,low,z]=row;return V(x,top+(low-top)*f,side*(z+2.1*f+offset));};
  const points=[],uv=[],indices=[],edges=[[0,0],[1,0],[1,-.72],[0,-.72]];
  for(let face=0;face<4;face++){
    const start=points.length/3;
    for(const [i,row] of sections.entries()){
      const u=(row[0]-sections[0][0])/(sections.at(-1)[0]-sections[0][0]);
      for(const [f,o] of [edges[face],edges[(face+1)%4]]){
        points.push(...pos(row,f,o).toArray());
        if(face===0)uv.push(side>0?u:1-u,1-((side>0?0:96)+1+94*f)/192);
        else uv.push(.008,.5);
      }
      if(i){const n=start+2*i;indices.push(n-2,n,n+1,n-2,n+1,n-1);}
    }
  }
  for(const [i,row] of [sections[0],sections.at(-1)].entries()){
    const start=points.length/3;
    for(const [f,o] of edges){points.push(...pos(row,f,o).toArray());uv.push(.008,.5);}
    const cap=i?[0,2,1,0,3,2]:[0,1,2,0,2,3];
    for(const c of cap)indices.push(start+c);
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(indices);
  if(side>0)reverseFaces(geo);geo.computeVertexNormals();mesh(g,geo,finish.material);
  for(const f of [.08,.91]){
    const rail=sections.map(row=>pos(row,f,-.94));
    for(let i=1;i<rail.length;i++)rod(g,rail[i-1],rail[i],.45,.45,inside);
    for(let i=1;i<rail.length;i++){
      const a=rail[i-1],b=rail[i],steps=Math.ceil(a.distanceTo(b)/3.2);
      for(let k=1;k<=steps;k++){const h=a.clone().lerp(b,k/steps);disk(g,h.x,h.y,h.z-side*.38,.16,.18,bolt,8);}
    }
  }
  for(const i of [3,7,10,12]){
    const row=sections[i];rod(g,pos(row,.14,-1),pos(row,.86,-1),.47,.47,inside);
    if(i===3||i===10)rod(g,pos(row,0,-3.3),pos(row,.23,-1),.64,.64,alloy);
  }
}
function doors(g,nose,lowerHull,finish){
  if(nose){
    for(const side of [-1,1])noseDoor(g,side,lowerHull,finish);
  }else{
    // The strut fairing covers the leg. The outboard wheel face remains exposed.
    const pts=[[-25,75],[-17,78.2],[9,76],[15,70.4],[12,54],[5.0,35],[.5,27.8],[-7.2,29.6],[-12.9,44],[-18,58]];
    doorPlate(g,pts,14.0,1.1,1);
    const arch=new T.BufferGeometry(),positions=[],indices=[];
    for(let i=0;i<=32;i++){
      const a=Math.PI*(.22+.55*i/32);
      for(const span of [13.8,23.9])positions.push(23.8*Math.cos(a)-1,24.1*Math.sin(a)+(23.9-span)*.13,span);
      if(i){const k=i*2;indices.push(k-2,k,k+1,k-2,k+1,k-1);}
    }
    arch.setAttribute('position',new T.Float32BufferAttribute(positions,3));arch.setIndex(indices);arch.computeVertexNormals();mesh(g,arch,white);
    for(const x of [-5,1])rod(g,V(x,29,14.4),V(x,24.3,19),.58,.58,inside);
    for(const [x,y,xx,yy] of [[-18,70,10,68],[-13,56,8,54],[-9,42,4,41]])
      rod(g,V(x,y,13.56),V(xx,yy,13.56),.52,.52,inside);
    for(const y of [39,65])rod(g,V(-5,y,4.5),V(-4,y+1.8,14),1.15,1.15,alloy);
  }
}
// The static metalwork has many small castings and fasteners. Batch by finish
// while retaining the parent assembly transform for exploded views.
export function batchStatic(group){
  const byMaterial=new Map();
  for(const obj of [...group.children]){
    if(!obj.isMesh||obj.isInstancedMesh||Array.isArray(obj.material)||obj.userData.inspectId||obj.userData.ribbonFace)continue;
    obj.updateMatrix();
    const textured=Boolean(obj.material.map||obj.material.bumpMap||obj.material.roughnessMap);
    const geo=obj.geometry.clone();
    if(!geo.attributes.normal)geo.computeVertexNormals();
    if(textured&&!geo.attributes.uv){
      // Form a planar chart for unwrapped legacy stamping/skin geometry.
      // All pieces in the material batch then have the same attribute set.
      geo.computeBoundingBox();
      const lo=geo.boundingBox.min,span=geo.boundingBox.getSize(new T.Vector3());
      const [s,t]=['x','y','z'].sort((a,b)=>span[b]-span[a]);
      const position=geo.attributes.position,uv=new Float32Array(position.count*2);
      const point=new T.Vector3();
      for(let i=0;i<position.count;i++){
        point.fromBufferAttribute(position,i);
        uv[2*i]=(point[s]-lo[s])/(span[s]||1);
        uv[2*i+1]=(point[t]-lo[t])/(span[t]||1);
      }
      geo.setAttribute('uv',new T.BufferAttribute(uv,2));
    }
    if(!geo.index){
      const count=geo.attributes.position.count;
      const ids=count>65535?new Uint32Array(count):new Uint16Array(count);
      for(let i=0;i<count;i++)ids[i]=i;
      geo.setIndex(new T.BufferAttribute(ids,1));
    }
    for(const name of Object.keys(geo.attributes))if(name!=='position'&&name!=='normal'&&!(textured&&name==='uv'))geo.deleteAttribute(name);
    geo.applyMatrix4(obj.matrix);
    if(!byMaterial.has(obj.material))byMaterial.set(obj.material,[]);
    byMaterial.get(obj.material).push(geo);group.remove(obj);obj.geometry.dispose();
  }
  for(const [m,geos] of byMaterial){mesh(group,mergeGeometries(geos),m);for(const geo of geos)geo.dispose();}
}
export function addLandingGear(parent,nose,sign,lowerHull,livery='plain'){
  const spec=nose?footprint.nose:footprint.main,g=new T.Group();
  g.position.set(spec.x,spec.y,sign*spec.track/2);g.scale.z=nose?1:sign;parent.add(g);
  rod(g,V(0,0,-spec.spacing/2),V(0,0,spec.spacing/2),nose?2.18:3.2,nose?2.18:3.2,alloy);
  for(const side of [-1,1])wheel(g,spec,side,nose);
  const finish=nose?noseDoorFinish(livery):null;
  strut(g,nose);doors(g,nose,lowerHull,finish);batchStatic(g);
  const tires=g.children.find(child=>child.material.name==='Tire');
  installTireLevels(tires,spec);
  return finish?.set;
}

// All levels share the molded vertices and their original UV chart. Only the
// renderer borrows a coarser index during its draw. Picks, BVHs, measurement
// tools and independent light passes always start from the original surface.
function installTireLevels(tires,spec){
  const geo=tires.geometry,full=geo.index,vertices=geo.attributes.position;
  const segments=tireSegments(spec),stride=vertices.count/(2*(segments+1));
  const levels=[{index:full,error:0}];
  for(const [step,tolerance] of [[2,spec.diameter/640],[4,spec.diameter/240]]){
    const indices=[];
    let meridianError=0;
    for(let wheel=0;wheel<2;wheel++){
      const offset=wheel*(segments+1)*stride;
      const profile=Array.from({length:stride},(_,i)=>new T.Vector2(
        Math.hypot(vertices.getX(offset+i),vertices.getY(offset+i)),vertices.getZ(offset+i)));
      const keep=[0];
      function simplify(first,last){
        const a=profile[first],dx=profile[last].x-a.x,dy=profile[last].y-a.y,len=dx*dx+dy*dy;
        let farthest=0,split=first;
        for(let j=first+1;j<last;j++){
          const x=profile[j].x-a.x,y=profile[j].y-a.y,t=T.MathUtils.clamp((x*dx+y*dy)/(len||1),0,1);
          const distance=(x-t*dx)**2+(y-t*dy)**2;
          if(distance>farthest){farthest=distance;split=j;}
        }
        if(farthest>tolerance**2){simplify(first,split);simplify(split,last);}
        else{keep.push(last);meridianError=Math.max(meridianError,Math.sqrt(farthest));}
      }
      simplify(0,stride-1);
      for(let i=0;i<segments;i+=step)for(let j=1;j<keep.length;j++){
        const a=offset+i*stride+keep[j-1],b=offset+i*stride+keep[j],jump=step*stride;
        indices.push(a,a+jump,b,b+jump,b,a+jump);
      }
    }
    const sagitta=spec.diameter*.5*(1-Math.cos(Math.PI*step/segments));
    levels.push({index:new T.BufferAttribute(new full.array.constructor(indices),1),error:meridianError+sagitta});
  }
  tires.userData.tireLevels=levels.map(level=>({triangles:level.index.count/3,error:level.error}));
  const center=new T.Vector3();geo.computeBoundingSphere();let level=0;
  tires.onBeforeRender=(renderer,scene,camera)=>{
    const scale=tires.matrixWorld.getMaxScaleOnAxis(),canvas=renderer.domElement;
    center.copy(geo.boundingSphere.center).applyMatrix4(tires.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    const depth=camera.isPerspectiveCamera?Math.max(camera.near,-center.z-geo.boundingSphere.radius*scale):1;
    const height=+canvas.dataset.restPixelHeight||canvas.clientHeight*Math.min(devicePixelRatio||1,2)||canvas.height;
    const px=height*Math.abs(camera.projectionMatrix.elements[5])*scale/(2*depth);
    if(scene.userData.batchMetrics?.geometryPolicy==='full')level=0;
    else{
      while(level>0&&levels[level].error*px>=.75)level--;
      while(level+1<levels.length&&levels[level+1].error*px<.5)level++;
    }
    tires.userData.renderTireLevel=level;
    geo.setIndex(levels[level].index);
  };
  tires.onAfterRender=()=>geo.setIndex(full);
  tires.raycast=function(ray,hits){
    const renderIndex=geo.index;
    try{geo.setIndex(full);T.Mesh.prototype.raycast.call(this,ray,hits);}
    finally{geo.setIndex(renderIndex);}
  };
}
