import {buildFanAuxiliaries} from './core-interior.js';
import * as T from 'three';
import {pbr} from './pbr-materials.js';
import {batchStatic} from './landing-gear.js';
import {V,tau,group,mesh,box,rod,shapeGrid,artwork,words,labelPlate,plaque,pipe,ring,bolt,chain} from './maintenance-props.js';
import {formedPan,doorHardware,bondingStrap,countersunk} from './service-door-hardware.js';
export {buildGroundGearProps} from './ground-gear-props.js';
function flange(p,center,r,boltCount){
  const n=V(0,0,1);
  rod(p,center,center.clone().add(V(0,0,.41)),r*1.08,r,pbr('cast'),32);
  ring(p,center.clone().add(V(0,0,.44)),r*.88,.12,n,pbr('brushed'));
  for(let j=0;j<boltCount;j++){
    const a=j*tau/boltCount+.12;
    bolt(p,center.clone().add(V(Math.cos(a)*r*.79,Math.sin(a)*r*.79,.42)),n,Math.max(.20,r*.092));
  }
  rod(p,center.clone().add(V(0,0,.38)),center.clone().add(V(0,0,.73)),r*.56,r*.52,pbr('black'),24);
}
function fitting(p,from,to,r,kind){
  const d=to.clone().sub(from);
  rod(p,from,from.clone().addScaledVector(d,.45),r,r,pbr(kind),6);
  rod(p,from.clone().addScaledVector(d,.43),from.clone().addScaledVector(d,.74),r*.78,r*.78,pbr('chrome'),14);
  rod(p,from.clone().addScaledVector(d,.71),to,r*.86,r*.68,pbr(kind),12);
}
function accessoryGearbox(agb){
  const contour=new T.Shape();
  contour.moveTo(-15,-1.4);contour.bezierCurveTo(-15.5,2.7,-13.1,4.2,-10.2,3.9);
  contour.quadraticCurveTo(-8.5,6.1,-5.1,5.5);contour.quadraticCurveTo(-2.4,4.9,-1.7,3.37);
  contour.lineTo(3.2,3.4);contour.bezierCurveTo(4.9,5.44,8.1,5.1,9.0,3.02);
  contour.quadraticCurveTo(14.5,3.8,14.7,-.1);contour.quadraticCurveTo(15.3,-4.1,11.2,-4.4);
  contour.lineTo(7.8,-4.23);contour.quadraticCurveTo(4.65,-6.35,1.9,-4.98);
  contour.lineTo(-6.8,-4.33);contour.quadraticCurveTo(-12.7,-6.0,-15,-1.4);
  const g=mesh(agb,new T.ExtrudeGeometry(contour,{depth:2.7,bevelSize:.52,bevelThickness:.38,
    bevelSegments:3,curveSegments:9}),pbr('cast'),V(0,0,.30));
  // ExtrudeGeometry uses CAD inches for these UVs.
  const uv=g.geometry.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/5,uv.getY(i)/5);
  const rim=contour.getSpacedPoints(60).map(q=>V(q.x,q.y,3.31));
  for(let i=1;i<rim.length;i++)rod(agb,rim[i-1],rim[i],.12,.12,pbr('brushed'),6);
  for(const [x,y,r,num] of [[-11,.15,3.35,8],[-4.7,1.38,2.68,6],[3.47,-.9,3.02,8],[10.7,.25,2.44,6]]){
    flange(agb,V(x,y,3.36),r,num);
    rod(agb,V(x,y,4.04),V(x,y,4.66),r*.45,r*.37,pbr('cast'),18);
    bolt(agb,V(x,y,4.65),V(0,0,1),r*.15);
  }
  for(const [ax,ay,bx,by] of [[-13.7,-2.3,-6.6,-3.7],[-8.7,2.8,-5.7,4.6],[-6.1,-2.5,-2.0,-3.5],
    [-2.6,2.4,1.9,1.4],[.6,-3.7,2.9,-2.8],[5.5,1.6,7.1,3.5],[7.2,-2.5,10.6,-3.1]]){
    rod(agb,V(ax,ay,3.36),V(bx,by,3.36),.33,.21,pbr('cast'),5);
  }
  // Dog-legged exposed radial drive housing and bolted mounting foot.
  rod(agb,V(-1.7,3.45,.65),V(-.45,8.3,-1.15),1.30,1.02,pbr('cast'),18);
  rod(agb,V(-.45,8.3,-1.15),V(-.1,9.4,-2.85),1.12,.96,pbr('cast'),18);
  flange(agb,V(-1.7,3.60,2.52),1.50,6);
  plaque(agb,V(-.1,-2.75,3.47),4.55,1.73,labelPlate('ACCESSORY DRIVE','CFM56   •   AGB'));
  for(const x of [-13.2,12.5]){
    const a=V(x,2.5,3.25),b=V(x,3.2,4.82);fitting(agb,a,b,.62,x<0?'blue':'red');
    pipe(agb,[b,V(x+1.05,4.45,4.9),V(x+2.2,6.3,3.3),V(x+3.0,7.2,1.6)],.31,pbr('braid'));
  }
  batchStatic(agb);
}
function driveGenerator(idg){
  const axis=(a,b,r0,r1,m)=>rod(idg,V(a,0,1.4),V(b,0,1.4),r0,r1,pbr(m),36);
  axis(-8.05,-6.95,3.54,4.02,'cast');axis(-6.95,-4.25,3.94,3.64,'cast');
  axis(-4.25,3.7,3.67,3.48,'cast');axis(3.7,5.05,3.6,3.07,'cast');axis(5,7.8,3.09,2.75,'cast');
  for(const x of [-7.35,-5.95,-5.53,-5.13,-4.73,-3.36,-2.02,-.62,.73,2.09,3.50,4.22,6.72]){
    const r=x< -4?3.92:x<3.6?3.69:x<5?3.45:2.99;
    axis(x,x+.19,r+.18,r+.13,'brushed');
  }
  for(const a of [-1.29,-.87,-.45,.04,.45,.88,1.33]){
    const h=Math.sin(a),z=Math.cos(a);
    rod(idg,V(-4.20,3.62*h,1.40+3.62*z),V(3.32,3.56*h,1.4+3.56*z),.20,.24,pbr('cast'),6);
  }
  const filter=V(-4.6,-1.75,4.50);
  rod(idg,filter,filter.clone().add(V(4.6,0,0)),1.12,1.11,pbr('brushed'),24);
  rod(idg,filter.clone().add(V(-.44,0,0)),filter,1.18,1.18,pbr('black'),12);
  const z=5.15;
  box(idg,V(1.5,.69,z-.12),[3.4,1.60,.34],pbr('brushed'));
  const indicator=artwork('IDG fluid sight scale',256,128,(c,w,h)=>{
    c.fillStyle='#22292a';c.fillRect(0,0,w,h);words(c,'IDG OIL',128,23,31);
    ['#b95747','#56a878','#debd55'].forEach((col,i)=>{c.fillStyle=col;c.fillRect(18+i*74,49,73,36);});
    c.fillStyle='#171d1a';c.fillRect(140,45,7,45);words(c,'ADD       RUN       FULL',128,105,16);
  });
  plaque(idg,V(1.5,.69,z+.066),3.14,1.30,indicator);
  plaque(idg,V(4.25,.03,4.76),2.04,1.08,labelPlate('IDG','DRIVE / GEN'));
  const plug=V(5.73,1.85,3.12),top=plug.clone().add(V(.5,.25,1.5));
  fitting(idg,plug,top,.97,'black');
  ring(idg,top,.70,.12,V(0,0,1),pbr('chrome'));
  for(let i=0;i<5;i++){const a=tau*i/5,p=top.clone().add(V(.35*Math.cos(a),.35*Math.sin(a),.01));
    rod(idg,p,p.clone().add(V(0,0,.23)),.077,.070,pbr('brushed'),7);}
  const connected=V(6.7,-1.48,3.0);
  fitting(idg,connected,connected.clone().add(V(.5,0,1.65)),.80,'black');
  pipe(idg,[[7.2,-1.48,4.65],[8.7,-1.6,5.08],[10.6,-.4,4.77],[12.7,1.67,3.3]],.39,pbr('braid'));
  batchStatic(idg);
}
function oilReservoir(oil){
  // The readable face is on the opposite side to the AGB. Preserve physical
  // up and the text handedness when changing the radial mounting direction.
  oil.rotateZ(Math.PI);
  const shell=[[-8.2,0],[-8.2,2.25],[-8.02,3.62],[-7.3,4.65],[-6.25,5.15],[-5.6,5.3],[5.25,5.3],
    [6.1,5.10],[6.85,4.53],[7.35,3.2],[7.47,1.6],[7.47,0]];
  function barrel(profile,finish){
    const m=mesh(oil,new T.LatheGeometry(profile.map(([y,r])=>new T.Vector2(r,y)),48),finish,V(0,0,1.70));
    m.scale.set(1.08,1,.70);return m;
  }
  barrel(shell,pbr('brushed'));
  for(const y of [-4.72,4.2]){
    barrel([[y-.41,5.32],[y-.36,5.48],[y+.36,5.48],[y+.41,5.32]],pbr('chrome'));
    box(oil,V(-3.11,y,4.87),[1.42,1.06,.63],pbr('cast'));
    bolt(oil,V(-3.1,y,5.20),V(0,0,1),.37);
  }
  const filler=V(-1.17,6.40,4.90),tilt=V(0,.53,.85).normalize();
  rod(oil,filler.clone().addScaledVector(tilt,-.97),filler,1.62,1.71,pbr('cast'),28);
  rod(oil,filler,filler.clone().addScaledVector(tilt,.39),2.20,2.30,pbr('brushed'),36);
  ring(oil,filler.clone().addScaledVector(tilt,.39),2.15,.22,tilt,pbr('chrome'));
  rod(oil,filler.clone().addScaledVector(tilt,.45),filler.clone().addScaledVector(tilt,1.05),1.38,1.43,pbr('black'),24);
  const top=filler.clone().addScaledVector(tilt,1.07);
  box(oil,top.clone().add(V(0,.27,.13)),[2.58,.30,.32],pbr('chrome'));
  plaque(oil,top.clone().add(V(.05,-.21,.24)),1.54,.8,labelPlate('OIL','FILL'),V(1,0,0),V(0,.85,-.53));
  chain(oil,[top.clone().add(V(-1.24,0,0)),V(-3.25,5.6,5.56),V(-3.8,4.07,5.20),V(-4.2,5.04,4.86)],15,.24);
  const gauge=V(.48,-.12,5.32);
  box(oil,gauge,[3.25,6.71,.65],pbr('brushed'));
  const face=artwork('Oil reservoir calibrated gauge',256,512,(c,w,h)=>{
    c.fillStyle='#37403e';c.fillRect(0,0,w,h);c.strokeStyle='#b9bdb2';c.lineWidth=4;c.strokeRect(2,2,w-4,h-4);
    words(c,'OIL LEVEL',w/2,43,32);c.fillStyle='#111918';c.fillRect(22,87,69,344);
    c.fillStyle='#90998c';c.fillRect(30,96,53,325);c.fillStyle='#2c3431';c.fillRect(34,104,46,309);
    const liquid=c.createLinearGradient(34,0,80,0);liquid.addColorStop(0,'#5c350f');liquid.addColorStop(.39,'#d2a344');liquid.addColorStop(1,'#83551c');
    c.fillStyle=liquid;c.fillRect(34,169,46,244);c.fillStyle='#ead193';c.fillRect(34,169,46,4);
    ['FULL','−1 QT','−2 QT','ADD'].forEach((s,i)=>{
      const y=111+i*98; c.fillStyle='#f3efda';c.fillRect(89,y,28,3);
      words(c,s,176,y,27,'#f3efda',108);
      if(i<3)c.fillRect(90,y+49,12,2);
    });
    words(c,'US QUARTS',w/2,471,24,'#ced0bd',205);
  });
  plaque(oil,gauge.clone().add(V(0,0,.335)),2.92,6.12,face);
  // Optical cover is recessed below the screw heads.
  const glass=artwork('Sight glass reflection',128,128,(c,w,h)=>{
    c.fillStyle='#c5dbd7';c.fillRect(0,0,w,h);c.fillStyle='#f3f6f1';c.beginPath();
    c.moveTo(0,76);c.lineTo(90,0);c.lineTo(114,0);c.lineTo(0,109);c.fill();
  });
  glass.transparent=true;glass.opacity=.12;glass.depthWrite=false;glass.roughness=.17;glass.userData.skyReflection=1.05;
  plaque(oil,gauge.clone().add(V(-.79,.02,.354)),.64,4.12,glass);
  for(const dx of [-1.40,1.40])for(const dy of [-3.08,3.08])bolt(oil,gauge.clone().add(V(dx,dy,.34)),V(0,0,1),.14);
  const drain=V(1.51,-7.05,3.85);
  fitting(oil,drain,drain.clone().add(V(.56,-1.48,.1)),.71,'blue');
  pipe(oil,[drain.clone().add(V(.56,-1.48,.1)),V(3.72,-9.2,3.81),V(6.28,-6.32,2.9),V(8.2,-4.97,1.6)],.42,pbr('braid'));
  fitting(oil,V(8.2,-4.97,-.73),V(8.2,-4.97,1.6),.71,'blue');
  batchStatic(oil);
}

export {fillServiceBay,fillRamAir} from './service-bay-details.js';

export function fillFuelDoor(liner,doorPoint,bondPin){
    mesh(liner,shapeGrid([5,8],(u,v)=>doorPoint(u,v,.24),true),pbr('primer'));
    doorHardware(liner,(u,v,d)=>doorPoint(u,v,d+.05),18,26,{bondPin});
    batchStatic(liner);
}

export function fillFuelBay(interior,at,depth,lamps){
    const contour=[];
    for(let i=0;i<12;i++)contour.push(at(i/12,0));
    for(let i=0;i<12;i++)contour.push(at(1,i/12));
    for(let i=0;i<12;i++)contour.push(at(1-i/12,1));
    for(let i=0;i<12;i++)contour.push(at(0,1-i/12));
    formedPan(interior,contour,V(0,-1,0),depth);
    bondingStrap(interior,[at(0,.18,-.11),at(-.017,.17,.42),at(-.02,.16,1.17)],.26);
    mesh(interior,shapeGrid([5,8],(u,v)=>at(u,v,depth)),pbr('primer'));
    for(const k of [0,1]){
      mesh(interior,shapeGrid([8,1],(v,h)=>at(k,v,h*depth),k===0),pbr('primer'));
      mesh(interior,shapeGrid([5,1],(u,h)=>at(u,k,h*depth),k===1),pbr('primer'));
      for(const v of [.1,.3,.5,.7,.9])bolt(interior,at(k?.976:.024,v,depth-.12),V(0,-1,0),.20);
    }
    const frame=group(interior,'refuel-service-fixtures');
    frame.position.copy(at(.50,.50,depth-.36));
    const horizontal=at(.5,1,depth).sub(at(.5,0,depth)).normalize();
    const vertical=at(0,.5,depth).sub(at(1,.5,depth)).normalize();
    const faceNormal=horizontal.clone().cross(vertical).normalize();
    frame.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(horizontal,faceNormal.clone().cross(horizontal),faceNormal));
    const toward=V(0,0,1);
    const boardWidth=13.2,boardHeight=11.2,boardX=5.1,boardY=.25;
    box(frame,V(boardX,boardY,.30),[boardWidth+.35,boardHeight+.33,.67],pbr('brushed'));
    const panel=artwork('Fuel service P15 teaching face',512,256,(c,w,h)=>{
      c.fillStyle='#d7d5c8';c.fillRect(0,0,w,h);c.strokeStyle='#9b9d94';c.lineWidth=2;c.strokeRect(3,3,w-6,h-6);
      words(c,'FUEL QUANTITY  ·  LB',256,18,17,'#262a27');
      ['MAIN 1','CENTER','MAIN 2'].forEach((name,i)=>{
        const x=90+148*i;
        words(c,name,x,46,23,'#252b29');c.fillStyle='#090e10';c.fillRect(x-40,62,80,33);
        c.strokeStyle='#858a80';c.strokeRect(x-40,62,80,33);
        words(c,['3270','0000','3270'][i],x,79,25,'#b4d6b4');
        words(c,'VALVE OPEN',x,117,14,'#2c3130');words(c,'OPEN',x,178,13,'#2c3130');
        words(c,'CLOSE',x,228,13,'#2c3130');
      });
      words(c,'TEST',480,181,13,'#2c3130');
    });
    plaque(frame,V(boardX,boardY,.655),boardWidth,boardHeight,panel);
    function boardPoint(px,py,z){
      return V(boardX+(px/512-.5)*boardWidth,boardY+(.5-py/256)*boardHeight,z);
    }
    const switches=[];
    for(const i of [0,1,2]){
      const lens=pbr('blue').clone();lens.name='Refueling valve indicator';lens.emissive.setHex(0x2385ff);lens.emissiveIntensity=0;lamps.push(lens);
      const px=90+148*i,lamp=boardPoint(px,145,.72),lever=boardPoint(px,204,.72);
      rod(frame,lamp,lamp.clone().addScaledVector(toward,.23),.49,.48,pbr('chrome'),18);
      rod(frame,lamp.clone().addScaledVector(toward,.21),lamp.clone().addScaledVector(toward,.38),.39,.35,lens,18);
      const guarded=group(frame,'p15-valve-switch-'+i);
      guarded.userData.apronValve=i;
      rod(guarded,lever,lever.clone().addScaledVector(toward,.15),.37,.37,pbr('brushed'),6);
      const pivot=group(guarded,'p15-valve-toggle-'+i);
      pivot.position.copy(lever);pivot.userData.dynamicTransform=true;
      rod(pivot,V(0,0,0),V(0,-.28,.85),.13,.09,pbr('chrome'),12);
      switches.push(pivot);
      for(const side of [-1,1])pipe(guarded,[[lever.x+side*.49,lever.y-.42,.74],[lever.x+side*.49,lever.y-.32,1.35],
        [lever.x+side*.49,lever.y+.40,1.35],[lever.x+side*.49,lever.y+.49,.75]],.10,pbr('red'));
      batchStatic(guarded);
    }
    const test=boardPoint(480,209,.72);
    rod(frame,test,test.clone().add(V(0,.15,.78)),.14,.10,pbr('chrome'),10);
    for(const px of [10,503])for(const py of [13,241])countersunk(frame,boardPoint(px,py,.70),toward,.16);
    // Profile the receiver as a hollow machined annulus. The dark seal and
    // spring-loaded poppet sit below the lip between three bayonet lugs.
    const socket=V(-6.9,2.45,.24),section=[[1.58,.12],[3.27,.12],[3.27,.63],[2.87,.8],[2.86,1.34],
      [2.99,1.54],[2.99,2.12],[2.71,2.36],[2.26,2.36],[2.16,2.21],[2.09,.83],[1.58,.65],[1.58,.12]];
    const neck=mesh(frame,new T.LatheGeometry(section.map(([r,h])=>new T.Vector2(r,h)),54),pbr('brushed'),socket);
    frame.apronSocket=socket.clone().add(V(0,0,2.36));
    frame.apronFuel={lamps,board:panel,readings:null,switches};
    neck.rotation.x=Math.PI/2;
    ring(frame,socket.clone().add(V(0,0,1.50)),2.12,.17,toward,pbr('black'));
    rod(frame,socket,socket.clone().add(V(0,0,.81)),1.85,1.83,pbr('black'),32);
    rod(frame,socket.clone().add(V(0,0,.68)),socket.clone().add(V(0,0,.97)),1.45,1.22,pbr('cast'),32);
    for(let i=0;i<3;i++){
      const a=i*tau/3,p=socket.clone().add(V(3.05*Math.cos(a),3.05*Math.sin(a),1.36));
      box(frame,p,[.93,1.43,.55],pbr('chrome')).rotation.z=a;
    }
    const cap=V(-8.22,-4.0,.56);
    rod(frame,cap,cap.clone().add(V(0,0,.36)),2.36,2.25,pbr('black'),40);
    for(let i=0;i<24;i++){
      const a=i*tau/24;box(frame,cap.clone().add(V(2.3*Math.cos(a),2.3*Math.sin(a),.19)),
        [.29,.22,.38],pbr('cast')).rotation.z=a;
    }
    pipe(frame,[cap.clone().add(V(-1.36,0,.31)),cap.clone().add(V(-1.08,0,.78)),
      cap.clone().add(V(.91,0,.82)),cap.clone().add(V(1.35,0,.31))],.17,pbr('brushed'));
    for(const s of [-1,1]){
      const fitting=socket.clone().add(V(s*1.84,2.7,.09));
      rod(frame,fitting,fitting.clone().add(V(0,.48,0)),.32,.32,pbr('cast'),6);
      pipe(frame,[fitting.clone().add(V(0,.45,0)),fitting.clone().add(V(.27,1.08,.13)),
        V(-3.79+s*.24,6.94,.21),V(-1.85+s*.28,6.01,.22),V(-1.49+s*.26,4.46,.14)],.14,pbr('braid'));
    }
    chain(frame,[cap.clone().add(V(1.65,1.25,.2)),V(-4.8,-2.1,.8),V(-4.2,-.1,.7),V(-5.4,.45,.71)],12,.22);
    plaque(frame,V(5.3,-6.8,.28),7.7,1.55,labelPlate('PRESSURE REFUEL','MAX 50 PSI'));
    const earth=V(-2.9,-5.8,.25);
    ring(frame,earth,.54,.14,toward,pbr('chrome'));rod(frame,earth,earth.clone().add(V(0,0,.06)),.34,.33,pbr('black'),14);
    for(const xx of [-12,12])rod(frame,V(xx,-7.6,.1),V(xx,7.8,.1),.22,.22,pbr('primer'),8);
    batchStatic(frame);batchStatic(interior);
}
// Work from the swept CAD edge outboard and the installed circular shroud
// inboard. In particular the lower corners are not a concentric round washer.
function inletFrame(parent,first,local,{at,shroudJoin,sign,seam,shoulder}){
  const frame=group(parent,'inlet-aft-structure','fan-case');
  const n=shroudJoin.length-1,primer=pbr('primer'),alloy=pbr('brushed');
  const sheet=(name,nx,ny,point,reverse,material)=>{
    const m=mesh(frame,shapeGrid([nx,ny],point,reverse),material);m.name=name;
  };
  const inner=a=>local(first+.2,sign>0?a:Math.PI-a,31.4);
  const face=(f,a)=>inner(a).lerp(at(first,a),f);
  const wall=(x,a,depth)=>at(x,a).add(V(0,-depth*Math.sin(a),-sign*depth*Math.cos(a)));
  // u toward the perimeter and v circumferentially: mirrored CAD sampling
  // changes winding. Both aft faces must look out into their own accessory bay.
  sheet('inlet-aft-bulkhead',2,n,(u,v)=>face(u,tau*v),sign>0,primer);
  sheet('inlet-shroud-flange',1,n,(u,v)=>shroudJoin[Math.round(n*v)].clone().lerp(inner(tau*v),u),sign>0,alloy);
  // The paint and its inward-facing primer follow the same loft sections.
  sheet('inlet-barrel-back-liner',7,n,(u,v)=>wall(466.8+(first-466.8)*u,tau*v,.42),sign>0,primer);
  sheet('inlet-liner-forward-hem',1,n,(u,v)=>wall(466.8,tau*v,.42*(1-u)),sign<0,alloy);
  const bridgeAngle=(v,inset=.016)=>shoulder+inset+(Math.PI-2*(shoulder+inset))*v;
  sheet('fixed-bridge-back-liner',8,14,(u,v)=>wall(first+(seam-first)*u,bridgeAngle(v),.45),sign>0,primer);
  for(const [edge,a] of [shoulder,Math.PI-shoulder].entries()){
    const inward=edge===0?1:-1;
    sheet('fixed-bridge-shoulder-hem',8,1,(u,v)=>wall(first+(seam-first)*u,a+inward*.016*v,.45*v),
      edge===0?sign>0:sign<0,alloy);
    // Recessed seal lands under the hinged skin, backing the assembly joint.
    sheet('fixed-bridge-underlap',8,2,(u,v)=>wall(first+(seam-first)*u,a+inward*(.016-.037*v),.45+.9*v),
      edge===0?sign<0:sign>0,pbr('rubber'));
  }
  sheet('fixed-bridge-aft-hem',1,14,(u,v)=>wall(seam,bridgeAngle(v,.016*(1-u)),.45*(1-u)),sign>0,alloy);
  // A beaded seal stands proud of its alloy retainer. The fasteners sit
  // inside the seal and clear the moving forward return on each fan door.
  const bead=(name,lo,hi,height,material)=>sheet(name,4,n,(u,v)=>{
    const p=face(lo+(hi-lo)*u,tau*v);p.x+=.055+height*Math.sin(Math.PI*u);return p;
  },sign>0,material);
  bead('inlet-seal-retainer',.79,.975,.075,alloy);
  bead('inlet-cowl-seal',.865,.965,.30,pbr('rubber'));
  sheet('inlet-seal-backing-lip',1,n,(u,v)=>face(.83,tau*v).lerp(wall(first+.74,tau*v,1.18),u),
    sign>0,pbr('rubber'));
  const count=48,rivets=new T.InstancedMesh(new T.CylinderGeometry(.15,.22,.10,8),pbr('chrome'),count);
  const orient=new T.Matrix4().makeRotationZ(-Math.PI/2);
  for(let i=0;i<count;i++){
    const p=face(.745,tau*(i+.5)/count);p.x+=.045;
    rivets.setMatrixAt(i,orient.setPosition(p));
  }
  rivets.name='inlet-aft-fasteners';frame.add(rivets);
}
export function* fillFanBay(accessories,first,last,local,inlet){
    inletFrame(accessories,first,local,inlet);yield;
    // Continuous outer fan case and containment bands. The bore stays open.
    const casing=group(accessories,'fan-containment-case','fan-case');
    mesh(casing,shapeGrid([18,112],(u,v)=>local(first+.2+(last-first-.4)*u,tau*v,31.4+1.4*Math.sin(Math.PI*u))),pbr('brushed'));
    for(const x of [494.4,502,521.8,537.5,543]){
      const r=31.5+1.4*Math.sin(Math.PI*(x-first)/(last-first));
      mesh(casing,shapeGrid([4,100],(u,v)=>local(x+(u-.5)*1.05,tau*v,r+.25+.43*Math.sin(Math.PI*u))),pbr('cast'));
      if(x===502||x===537.5){
        for(let j=0;j<32;j++){
          const a=tau*(j+.5)/32;bolt(casing,local(x,a,r+.65),V(0,Math.sin(a),Math.cos(a)),.32);
        }
      }
    }
    for(const a of [.57,1.24,2.05,2.53,4.33,5.38]){
      const path=Array.from({length:7},(_,i)=>{const u=i/6;return local(first+1+49*u,a,31.8+1.4*Math.sin(Math.PI*u));});
      pipe(casing,path,.34,pbr('cast'));
    }
    for(const theta of [.50,2.15,3.81]){
      for(let k=0;k<2;k++){
        const x0=504+k*13.4;
        mesh(casing,shapeGrid([9,14],(u,v)=>{
          const x=x0+13*u,a=theta+v*.51,raised=.30+.34*Math.sin(Math.PI*u)*Math.sin(Math.PI*v);
          return local(x,a,31.7+1.4*Math.sin(Math.PI*(x-first)/(last-first))+raised);
        }),pbr('foil'));
      }
    }
    batchStatic(casing);yield;
    // ALF nine o'clock is aircraft port on BOTH installations. Do not mirror
    // mechanically identical engines about the fuselage. Pack the accessories
    // tightly against the case with their service faces looking radially out.
    function pad(id,angle,x){
      const g=group(accessories,id,id),p=local(x,angle,33.35);
      g.position.copy(p);g.rotation.x=-angle;
      return g;
    }
    accessoryGearbox(pad('agb',-.33,518));yield;
    driveGenerator(pad('idg',-.65,516));yield;
    oilReservoir(pad('oil-tank',Math.PI+.21,520));yield;
    buildFanAuxiliaries(accessories,local);yield;
    const pipes=group(accessories,'accessory-pipes');
    for(let i=0;i<8;i++){
      const a=i<5?-.81+i*.20:2.65+(i-5)*.24;
      const pts=[[496,a+.28,33.1],[500+i*.6,a+.20,34],[506,a+.11,34.45],[523,a,34.75],[531+i*.62,a+.08,34.05],[540,a+.24,33.7]]
        .map(([x,theta,r])=>local(x,theta,r));
      const radius=i%3===0?.53:.34,curve=new T.CatmullRomCurve3(pts);
      mesh(pipes,new T.TubeGeometry(curve,26,radius,8),pbr(['braid','brushed','conduit'][i%3]));
      for(const t of [.15,.82]){
        const center=curve.getPoint(t),axis=curve.getTangent(t).normalize(),normal=V(0,Math.sin(a),Math.cos(a));
        ring(pipes,center,radius+.035,.11,axis,pbr('chrome'));
        const foot=center.clone().addScaledVector(normal,-.96);
        rod(pipes,center.clone().addScaledVector(normal,-radius),foot,.18,.26,pbr('brushed'),8);
        bolt(pipes,foot.clone().addScaledVector(axis,.25),normal,.18);
      }
      const c=curve.getPoint(.69),n=curve.getTangent(.69).normalize();
      rod(pipes,c,c.clone().addScaledVector(n,.49),radius*1.12,radius*1.12,pbr(['red','blue','yellow'][i%3]),12);
    }
    batchStatic(pipes);
}
export {cabinSection} from './cabin-cross-section.js';
export {passengerDoorHardware} from './passenger-door-interior.js';
export {cargoHold} from './cargo-hold-interior.js';
