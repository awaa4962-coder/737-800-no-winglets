import * as T from 'three';
import {freshPanelSlice} from './panel-motion.js';
import {fitting} from './model-geometry.js';
import {V,arc,box,oval,path,lining,light,vinyl,finish,placards} from './doorway-hardware.js';

const alloy=0xbac2c2,track=0x75838a,seam=0xa7aa9c,red=0xa73a30;
function tieRing(f,p,r=.75){
  const points=arc(12,t=>p.clone().add(V(r*Math.cos(t*Math.PI*2),.22+r*.46*Math.sin(t*Math.PI*2),r*.64*Math.sin(t*Math.PI*2))));
  path(f,points,.13,alloy);
}
export function* cargoHold(d,onSide,at,frame,door,hinge,posePoint){
  const {x,y,w,h,side}=d,a=-w/2,b=w/2,top=y+h+9.2,floor=y-.94;
  const front=x<610,start=x-(front?83:90),end=x+(front?120:86);
  const f=fitting(frame,'curved-fire-liner-and-decompression-grilles');
  const floorParts=fitting(frame,'cargo-floor-threshold-tracks-and-tiedowns');
  const web=fitting(frame,'nylon-restraint-webbing-hooks-and-tensioners');
  const lamps=fitting(frame,'recessed-cargo-lamp-diffusers');
  const signs=placards(frame,'two-inch-fire-clearance-and-bulkhead-stencils');
  // The aft lower lobe rises towards the taper. Section-relative coordinates
  // retain the ceiling datum while the floor, fire lining and tiedowns rise together.
  const lift=xx=>front?0:.198*Math.max(0,xx-(x+w*.5-3));
  const wall=(xx,yy,s,inset=1.85)=>{
    const p=onSide(xx,yy+lift(xx)*(top-yy)/(top-floor),s);p.z-=s*inset;return p;
  };
  const long=arc(12,t=>T.MathUtils.lerp(start,end,t)),cross=(x,s)=>arc(9,t=>wall(x,T.MathUtils.lerp(floor,top,t),s));
  const thresholdA=x+a-3.0,thresholdB=x+b+3.0;
  const printHeight=top-2; // CAD inches, measured from the underside of the ceiling panel
  const up=V(0,1,0),redStrip=(xx,s,yy)=>[wall(xx,yy-.48,s,2.0),wall(xx,yy+.48,s,2.0)];
  for(const s of [-1,1]){
    const ribs=s===side?[[start,thresholdA],[thresholdB,end]]:[[start,end]];
    for(const [x0,x1] of ribs){
      const xs=arc(Math.max(3,Math.ceil((x1-x0)/15)),t=>T.MathUtils.lerp(x0,x1,t));
      f.skin(xs.map(xx=>cross(xx,s)),0xd7d5c8);
      for(let j=0;j<xs.length-1;j+=2){
        yield;
        const xx=xs[j]+.45;
        f.skin([cross(xx-.25,s),cross(xx+.25,s)],seam);
        for(const yy of [floor+3, floor+13,top-11,top-4]){
          const p=wall(xx,yy,s,1.99);oval(f,p,.23,.23,.13,0x8b8e85);
        }
      }
      for(const yy of [floor+5.0,top-12.2]){
        f.skin(xs.map(xx=>[wall(xx,yy-.22,s,2.00),wall(xx,yy+.22,s,2.00)]),seam);
      }
      f.skin(xs.map(xx=>redStrip(xx,s,printHeight)),red);
    }
    // A lintel carries the stripe past the clear door opening, above the two guides.
    if(s===side){
      const xs=arc(5,t=>T.MathUtils.lerp(thresholdA,thresholdB,t));
      f.skin(xs.map(xx=>[wall(xx,top-3.55,s),wall(xx,top,s)]),0xd9d6c7);
      f.skin(xs.map(xx=>redStrip(xx,s,printHeight)),red);
    }
    for(const offset of s===side?[-47,53]:[-47,4,57]){
      const xx=x+offset,yy=floor+11.5,atVent=(dx,dy,inset)=>wall(xx+dx,yy+dy,s,inset);
      f.skin([[-7,7].map(dx=>atVent(dx,-2.85,2.0)),[-7,7].map(dx=>atVent(dx,2.85,2.0))],0x969d98);
      f.skin([[-6.55,6.55].map(dx=>atVent(dx,-2.45,2.16)),[-6.55,6.55].map(dx=>atVent(dx,2.45,2.16))],0x555e5c);
      for(let j=0;j<7;j++){
        const dy=-2.0+j*.64;
        f.skin([[atVent(-6.35,dy-.11,2.26),atVent(6.35,dy-.11,2.26)],
          [atVent(-6.35,dy+.11,2.32),atVent(6.35,dy+.11,2.32)]],0xa1a69c);
      }
      yield;
      for(let j=-5.7;j<6;j+=1.4)path(f,[atVent(j,-2.26,2.35),atVent(j,2.26,2.35)],.075,0x838e88);
    }
    const loc=wall(x,printHeight,s,2.17);
    signs.add('MAX LOAD HEIGHT  /  NO STOWAGE ABOVE THIS LINE',loc,V(-s,0,0),up,33,.87);
    signs.add('2 IN FIRE CLEARANCE',wall(x+46,printHeight,s,2.17),V(-s,0,0),up,15,.87);
  }
  f.skin(long.map(xx=>[wall(xx,top,-1),wall(xx,top,1)]),0xdfded2);
  floorParts.skin(long.map(xx=>[wall(xx,floor,-1),wall(xx,floor,1)]),0xa8a99f);
  for(const xx of [start,end]){
    f.skin(arc(9,t=>{const yy=T.MathUtils.lerp(floor,top,t);return [wall(xx,yy,-1),wall(xx,yy,1)];}),0xcecec0);
    const bottom=floor+lift(xx);
    for(const z of [-15,0,15])box(f,V(xx,bottom+(top-bottom)*.53,z),.22,(top-bottom)*.91,.39,seam);
    signs.add(front?'FWD BHD':'AFT BHD',V(xx+(xx===start?.3:-.3),top-9,0),V(0,0,xx===start?-1:1),up,8.4,2.2);
  }
  for(const z of [-14,14]){
    floorParts.skin(long.map(xx=>[V(xx,floor+lift(xx)+.09,z-.56),V(xx,floor+lift(xx)+.09,z+.56)]),0x626c6d);
    for(const dz of [-.55,.55])floorParts.skin(long.map(xx=>[V(xx,floor+lift(xx)+.17,z+dz-.10),V(xx,floor+lift(xx)+.17,z+dz+.10)]),alloy);
    for(let xx=start+8;xx<end-2;xx+=14){
      yield;
      box(floorParts,V(xx,floor+lift(xx)+.16,z),1.9,.17,1.14,track);
      tieRing(floorParts,V(xx,floor+lift(xx)+.24,z),.56);
    }
  }
  for(const xx of long.filter((_,i)=>i%2===1)){
    yield;
    const left=wall(xx,top,-1),right=wall(xx,top,1);
    box(f,V(xx,top-.10,0),.24,.16,right.z-left.z,seam);
    const z=xx>x+32?9:-9;
    f.pin(V(xx,top-.05,z),V(xx,top-.45,z),2.0,1.8,0x8b8d82);
    lamps.pin(V(xx,top-.44,z),V(xx,top-.52,z),1.43,1.43,0xffe9bc);
    for(const dz of [-.60,.60])f.pin(V(xx-1.37,top-.58,z+dz),V(xx+1.37,top-.58,z+dz),.075,.075,track);
  }
  for(const xx of [x-45,x+49]){
    const z=17;f.pin(V(xx,top,z),V(xx,top-.57,z),1.12,.92,0x898d87);
    f.pin(V(xx,top-.57,z),V(xx,top-1.01,z),.64,.46,0xa7ada6);
    for(const dz of [-.30,.30])oval(f,V(xx,top-1.01,z+dz),.18,.10,.13,0x45504e);
    const detector=V(xx+6,top-.3,z);
    f.pin(detector,detector.clone().add(V(0,-.64,0)),1.55,1.20,0xcacabe);
    for(let i=0;i<9;i++){
      if(i===4)yield;
      const a=i*2*Math.PI/9;
      oval(f,detector.clone().add(V(.96*Math.cos(a),-.58,.96*Math.sin(a))),.19,.16,.19,0x686e68);
    }
  }
  // Roller pins rotate about the longitudinal axle. The guide channel
  // follows the same plug transform as its roller at every opening fraction.
  const guide=fitting(frame,'curved-c-channel-and-counterbalance-brackets');
  for(const sense of [-1,1]){
    yield;
    const dx=sense*(w/2+1.72),roller=at(dx,h-.69,3.48);
    const locus=arc(24,t=>posePoint(roller,t));
    const rail=(inward,height)=>locus.map(p=>p.clone().add(V(sense*inward,height,0)));
    for(const y0 of [-.85,.85]){
      guide.skin([rail(-.62,y0),rail(.88,y0)],track);
      guide.skin([rail(-.64,y0),rail(-.64,y0+Math.sign(y0)*.2)],alloy);
    }
    guide.skin([rail(.88,-.86),rail(.88,.86)],0x92a0a4);
    for(const t of [0,.32,.66,1]){
      yield;
      const p=posePoint(roller,t).add(V(sense*1.23,0,0));
      box(guide,p,1.35,2.30,1.2,track);oval(guide,p.clone().add(V(sense*.69,0,0)),.19,.48,.48,alloy);
    }
    door.pin(roller.clone().add(V(-sense*3.36,0,0)),roller,.32,.32,track);
    door.pin(roller.clone().add(V(-.47,0,0)),roller.clone().add(V(.47,0,0)),.65,.65,0xe1dac3);
    box(door,at(dx-sense*3.0,h-1.7,1.52),1.44,3.0,1.65,track);
  }
  const rodZ=hinge.z-side*16.0,rodY=top-2.4;
  guide.pin(V(x+a-2.8,rodY,rodZ),V(x+b+2.8,rodY,rodZ),.50,.50,track);
  for(const sense of [-1,1]){
    const xx=x+sense*(w*.32);
    yield;
    const coil=arc(56,t=>{
      const a=t*14*Math.PI;return V(xx+(t-.5)*6.9,rodY+.83*Math.sin(a),rodZ+.83*Math.cos(a));
    });
    for(let i=1;i<coil.length;i+=8){
      path(guide,coil.slice(i-1,i+8),.18,0x8c7967);yield;
    }
    box(guide,V(x+sense*(w/2+2.6),rodY+1.2,rodZ),1.1,2.7,2.5,alloy);
  }
  // Threshold rails are inset into the floor. Only the roller crowns project.
  for(const dx of [-w*.31,w*.31]){
    const startZ=wall(x+dx,floor,side,2.4).z,endZ=side*5;
    for(const dd of [-1.17,1.17])box(floorParts,V(x+dx+dd,floor+.15,(startZ+endZ)/2),.27,.29,Math.abs(startZ-endZ),track);
    for(let j=1;j<9;j++){
      const z=T.MathUtils.lerp(startZ,endZ,j/9);
      floorParts.pin(V(x+dx-1.04,floor+.12,z),V(x+dx+1.04,floor+.12,z),.39,.39,alloy);
    }
  }
  // Flat woven strips alternate front/back at the crossings. Each end
  // feeds a real wrap, snap hook and anchor, instead of a crossed solid bar.
  const nx=11,ny=7,netZ=-side*(front?26.0:17.4);
  const point=(u,v)=>V(x+(u-.5)*(w+3.3),floor+2.05+v*(h-8.0)-1.05*Math.sin(Math.PI*u)*(1-.38*v),
    netZ+side*(.62*Math.sin(Math.PI*u)*Math.sin(Math.PI*v)));
  function tape(points,offset,color){
    web.skin([points.map(p=>p.clone().sub(offset)),points.map(p=>p.clone().add(offset))],color);
    const selvedge=offset.clone().multiplyScalar(.78);
    web.skin([points.map(p=>p.clone().add(selvedge).add(V(0,0,side*.018))),
      points.map(p=>p.clone().add(offset).add(V(0,0,side*.018)))],0xc48d51);
  }
  for(let i=0;i<=nx;i++)tape(arc(ny*2,t=>point(i/nx,t).add(V(0,0,side*.12*Math.cos(t*ny*Math.PI+i*Math.PI)))),
    V(i===0||i===nx?.42:.25,0,0),i%2?0x916638:0x9d7040);
  for(let j=0;j<=ny;j++)tape(arc(nx*2,t=>point(t,j/ny).add(V(0,0,-side*.12*Math.cos(t*nx*Math.PI+j*Math.PI)))),
    V(0,j===0||j===ny?.44:.26,0),0xa67943);
  for(const u of [0,1]){
    const s=u===0?-1:1;
    for(const v of [.02,.48,.97]){
      yield;
      const p=point(u,v);
      const lug=p.clone().add(V(s*3.2,-.35,0));
      box(guide,lug.clone().add(V(s*.85,0,0)),1.1,2.1,1.8,track);
      path(guide,arc(9,t=>lug.clone().add(V(s*.72*Math.cos(t*4.7),.72*Math.sin(t*4.7),0))),.16,alloy);
      path(guide,[p,p.clone().add(V(s*.7,.42,0)),lug.clone().add(V(-s*.32,.60,0)),lug],.18,alloy);
      const buckle=p.clone().add(V(-s*.82,.02,side*.19));
      const outline=[[-.7,-.62],[.7,-.62],[.7,.62],[-.7,.62],[-.7,-.62]];
      path(guide,outline.map(([dx,dy])=>buckle.clone().add(V(dx,dy,0))),.13,alloy);
    }
  }
  // Longitudinal ceiling and floor anchors support both vertical net edges.
  for(const s of [-1,1]){
    const xx=x+s*(w*.5+5.75);
    guide.pin(V(xx,floor+.1,netZ),V(xx,top-.2,netZ),.52,.52,track);
  }
  for(const u of [.18,.50,.82]){
    const p=point(u,0);tieRing(floorParts,V(p.x,floor+.29,p.z),.70);
    path(guide,[p,p.clone().add(V(.38,-.55,0)),V(p.x+.19,floor+.62,p.z)],.18,alloy);
  }
  // The stowed door still shows its formed inner ribs, latch cranks and lower stops.
  for(const dx of [-w*.32,0,w*.32]){
    const spine=arc(8,t=>at(dx,h*(.12+.76*t),2.13));
    door.skin([spine.map(p=>p.clone().add(V(-.66,0,0))),spine.map(p=>p.clone().add(V(.66,0,-side*.55)))],0xb4b9ac);
  }
  for(const dx of [-w*.40,w*.40]){
    box(door,at(dx,3,1.82),2.1,3.4,1.08,track);
    door.pin(at(dx,3.4,2.65),at(dx+(dx<0?2:-2),4.55,2.94),.32,.44,alloy);
  }
  yield freshPanelSlice;
  yield finish(f,lining);yield floorParts.build();yield guide.build();yield finish(web,vinyl);yield finish(lamps,light);yield signs.build();
  // Cable from each balance drum to the door clevis winds in as the plug parks.
  const cableMat=new T.MeshStandardMaterial({color:0x6d7475,metalness:.70,roughness:.48});
  return [-1,1].map(s=>{
    const tip=at(s*(w*.5-.9),h-4.4,2),anchor=V(x+s*(w/2+1.9),rodY,rodZ);
    const windingRadius=1.12,assembly=fitting(frame,'counterbalance-winding-drum');
    assembly.pin(V(-.80,0,0),V(.80,0,0),windingRadius,windingRadius,0x697678);
    for(const end of [-1,1]){
      assembly.pin(V(end*.7,0,0),V(end*.89,0,0),1.42,1.42,alloy);
      assembly.pin(V(end*.91,0,0),V(end*.91,.98,.42),.115,.115,0x836d4a);
    }
    const drum=assembly.build();drum.position.copy(anchor);drum.userData.dynamicTransform=true;
    const cable=new T.Mesh(new T.CylinderGeometry(.135,.135,1,6),cableMat);
    cable.name='counterbalance-cable';cable.userData.dynamicTransform=true;frame.add(cable);
    const to=V(),axis=V(),contact=V();
    let seatedLength;
    return matrix=>{
      to.copy(tip).applyMatrix4(matrix);
      const dy=to.y-anchor.y,dz=to.z-anchor.z,rr=windingRadius*windingRadius,span=dy*dy+dz*dz;
      const tangent=windingRadius*Math.sqrt(Math.max(0,span-rr));
      contact.copy(anchor);contact.y+=(rr*dy-side*tangent*dz)/span;contact.z+=(rr*dz+side*tangent*dy)/span;
      axis.subVectors(to,contact);const length=axis.length();seatedLength??=length;
      drum.rotation.x=side*(seatedLength-length)/windingRadius;
      cable.scale.y=length;cable.position.copy(contact).lerp(to,.5);
      cable.quaternion.setFromUnitVectors(up,axis.normalize());
    };
  });
}
