import * as T from 'three';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';
import {fanX,axisY,axisZ,axialScale,radialScale,studyX} from './bypass-duct.js';
import {hotExit,hotStreamRadius,exhaustAxisY} from './engine-shell.js';

// Axial positions are reconstructed within the existing installed nacelle (inches).
export const sleeveStart=544,stroke=19,doorChord=17;
const tau=2*Math.PI,origin=fanX+1.42*axialScale,up=new T.Vector3(0,1,0);
const mix=T.MathUtils.lerp;
const metal=color=>new T.MeshStandardMaterial({color,metalness:.42,roughness:.51,side:T.DoubleSide});
// Five doors and six cascade bays on each side of the upper and lower tracks.
const halfSectors=[[-Math.PI/2+.085,Math.PI/3],[2*Math.PI/3,3*Math.PI/2-.085]];

function strip(points,indices,start,end,steps,profile){
  const base=points.length/3;
  for(let i=0;i<=steps;i++){
    const pair=profile(mix(start,end,i/steps));
    for(const v of pair)points.push(v.x,v.y,v.z);
    if(i){const j=base+2*i;indices.push(j-2,j-1,j,j,j-1,j+1)}
  }
}
function gridMesh(points,indices,material){
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setIndex(indices);g.computeVertexNormals();return new T.Mesh(g,material);
}
function traces(curves,color){
  const group=new T.Group(),lines=[];
  for(const curve of curves){
    const p=curve.getSpacedPoints(48);
    for(let i=1;i<p.length;i++)lines.push(p[i-1],p[i]);
  }
  group.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(lines),
    new T.LineBasicMaterial({color,transparent:true,opacity:.83,depthWrite:false})));
  const arrows=new T.InstancedMesh(new T.ConeGeometry(.94,3.9,9),new T.MeshBasicMaterial({color}),curves.length*4);
  arrows.frustumCulled=false;group.add(arrows);group.visible=false;
  const pose=new T.Object3D(),tangent=new T.Vector3();
  return {group,tick(time){
    curves.forEach((curve,i)=>{
      for(let k=0;k<4;k++){
        const u=(time+(k+.34*(i%3))/4)%1;
        curve.getPointAt(u,pose.position);curve.getTangentAt(u,tangent);
        pose.quaternion.setFromUnitVectors(up,tangent);pose.updateMatrix();arrows.setMatrixAt(i*4+k,pose.matrix);
      }
    });
    arrows.instanceMatrix.needsUpdate=true;
  }};
}

export function buildReverser(mount,shell,moving,sample,edge,service=null){
  const sign=mount.userData.engineSide,cz=sign*axisZ;
  function duct(x,f,a){
    const v=sample(studyX(x),f,a,new T.Vector3());
    return v.set(origin+v.x*axialScale,axisY+v.y*radialScale,cz+v.z*radialScale);
  }
  // The fixed cascade pack fits between the stowed sleeve skin and its liner.
  // Its thin inclined vanes leave actual passages in the radial direction.
  function cascade(x,a,f){return duct(x,1,a).lerp(edge(x,a),f)}
  const slats=[],slatIdx=[],ribs=[],ribIdx=[];
  for(const [start,end] of halfSectors){
    // Recess the upper cascade bay where the top door hinge passes the
    // crown tracks as the translating sleeve first uncovers the vanes.
    const packStart=start>0?start+.045:start,packEnd=end<Math.PI?end-.045:end;
    for(let panel=0;panel<6;panel++){
      const a=mix(packStart,packEnd,panel/6)+.008;
      const b=mix(packStart,packEnd,(panel+1)/6)-.008;
      for(let row=0;row<8;row++){
        const x=sleeveStart+2.5+row*1.99;
        strip(slats,slatIdx,a,b,7,t=>[cascade(x+1.7,t,.42),cascade(x-.9,t,.85)]);
      }
      for(let j=0;j<=4;j++){
        const t=mix(a,b,j/4);
        strip(ribs,ribIdx,sleeveStart+.5,sleeveStart+stroke-.55,6,x=>[cascade(x,t-.009,.79),cascade(x,t+.009,.79)]);
      }
      for(const x of [sleeveStart+.65,sleeveStart+stroke-.75]){
        strip(ribs,ribIdx,a,b,8,t=>[cascade(x-.48,t,.81),cascade(x+.48,t,.81)]);
      }
    }
  }
  for(const [a,b] of [[-Math.PI/2-.078,-Math.PI/2],[-Math.PI/2,-Math.PI/2+.078],[Math.PI/2-.078,Math.PI/2+.078]])
    strip(ribs,ribIdx,sleeveStart,sleeveStart+stroke+.3,10,x=>[cascade(x,a,.91),cascade(x,b,.91)]);
  const lattice=gridMesh(slats,slatIdx,metal(0x555e61)),frame=gridMesh(ribs,ribIdx,metal(0x899497));
  lattice.name='fixed-cascade-vanes';frame.name='fixed-cascade-frames';shell.add(lattice,frame);

  const doors=[],doorMat=metal(0x68716e),rodMat=metal(0xa5afac),rodGeo=new T.CylinderGeometry(.42,.42,1,9);
  const apronPoints=[],apronIndices=[],endStation=sleeveStart+doorChord;
  // Fit the two pin locations to the reconstructed inner fixed structure
  // and local door seal. These are installation-derived, not OEM dimensions.
  function stationAtZero(low,high,offset){
    const below=offset(low)<0;
    if((offset(high)<0)===below)throw new Error('Reverser pin location outside its station interval');
    for(let i=0;i<34;i++){
      const x=(low+high)/2;
      if((offset(x)<0)===below)low=x;else high=x;
    }
    return (low+high)/2;
  }
  for(const [a,b] of halfSectors)for(let k=0;k<5;k++){
    const start=mix(a,b,k/5)+.003,end=mix(a,b,(k+1)/5)-.003,angle=(start+end)/2;
    const radial=new T.Vector3(0,Math.sin(angle),Math.cos(angle));
    const axis=new T.Vector3(0,Math.cos(angle),-Math.sin(angle));
    const tip=duct(endStation,1,angle),swing=T.MathUtils.degToRad(116);
    // A rigid curved panel turns on one straight pin axis. Recess its two
    // hinge pads into the liner so the corners do not sweep into the vanes.
    function hingeAt(x){
      const center=duct(x,1,angle);
      const recess=Math.min(...[start,angle,end].map(t=>duct(x,1,t).sub(center).dot(radial)));
      return center.addScaledVector(radial,recess*.65-.06);
    }
    function deployed(point,hinge){
      const v=point.clone().sub(hinge).applyAxisAngle(axis,swing).add(hinge);
      v.x+=stroke;return v;
    }
    const hingeStation=stationAtZero(sleeveStart,endStation,x=>{
      const v=deployed(tip,hingeAt(x));
      return v.clone().sub(duct(v.x,0,angle)).dot(radial)-.90;
    });
    const hinge=hingeAt(hingeStation),pin=hinge.clone().lerp(tip,.985);
    const openPin=deployed(pin,hinge);
    const anchorX=stationAtZero(sleeveStart-16,endStation+stroke+8,x=>{
      const p=duct(x,0,angle);
      return openPin.distanceToSquared(p)-pin.distanceToSquared(p);
    });
    const anchor=duct(anchorX,0,angle),arm=pin.clone().sub(hinge),length=anchor.distanceTo(pin);
    // The deployed tip lies on a smaller circumference. Taper its planform
    // to that seal radius; the triangular liner cheeks stay on the carrier.
    const deployedTip=deployed(tip,hinge);
    const sealRadius=Math.hypot(deployedTip.y-axisY,deployedTip.z-cz);
    const stowedRadius=Math.hypot(tip.y-axisY,tip.z-cz);
    const tipAngle=t=>angle+(t-angle)*.97*sealRadius/stowedRadius;
    const points=[],indices=[];
    const hingeRadius=(hinge.y-axisY)*radial.y+(hinge.z-cz)*radial.z;
    const hingeEdge=t=>hinge.clone().addScaledVector(axis,hingeRadius*Math.tan(t-angle));
    strip(points,indices,start,end,12,t=>[hingeEdge(t).sub(hinge),duct(endStation,1,tipAngle(t)).sub(hinge)]);
    strip(apronPoints,apronIndices,start,end,12,t=>{
      const edge=hingeEdge(t);edge.x-=.06;
      return [duct(sleeveStart,1,t),edge];
    });
    for(const t of [start,end]){
      const i=apronPoints.length/3,side=Math.sign(t-angle);
      const cheek=[hingeEdge(t).addScaledVector(axis,side*.045),duct(endStation,1,t),duct(endStation,1,tipAngle(t)+side*.0015)];
      for(const v of cheek)apronPoints.push(v.x,v.y,v.z);
      apronIndices.push(i,i+1,i+2);
    }
    const panel=gridMesh(points,indices,doorMat),link=new T.Mesh(rodGeo,rodMat);
    panel.name='blocker-door';link.name='blocker-link';shell.add(panel,link);
    panel.userData.pickup=arm;link.userData.fixedPin=anchor;link.scale.y=length;
    const radialArm=arm.dot(radial),offset=anchor.clone().sub(hinge);
    doors.push({panel,link,hinge,axis,anchor,arm,length,radialOffset:offset.dot(radial),
      pinRadius:Math.hypot(arm.x,radialArm),pinAngle:Math.atan2(radialArm,arm.x),
      crossOffset:offset.dot(axis)-arm.dot(axis)});
  }
  // Door seals fit a non-circular outline. Store their ten exact indexed
  // point sets as one instanced morph bank so rendering and collision use
  // the same individual door contour and the same hinge transform.
  const doorGeometry=doors[0].panel.geometry.clone();
  for(const key of ['position','normal'])doorGeometry.morphAttributes[key]=doors.map(d=>d.panel.geometry.attributes[key]);
  const bank=new T.InstancedMesh(doorGeometry,doorMat,doors.length);
  const rods=new T.InstancedMesh(rodGeo,rodMat,doors.length);
  bank.name='blocker-door-bank';rods.name='blocker-link-bank';rodMat.side=T.FrontSide;
  const shapeWeights=new T.Mesh(doorGeometry,doorMat);
  doors.forEach((d,i)=>{
    shapeWeights.morphTargetInfluences.fill(0);shapeWeights.morphTargetInfluences[i]=1;
    bank.setMorphAt(i,shapeWeights);
    d.panel.visible=false;d.link.visible=false;
  });
  bank.morphTexture.needsUpdate=true;
  bank.raycast=(raycaster,hits)=>{
    for(const [id,d] of doors.entries()){
      const first=hits.length;d.panel.raycast(raycaster,hits);
      for(let i=first;i<hits.length;i++){hits[i].object=bank;hits[i].instanceId=id;}
    }
  };
  shell.add(bank,rods);
  const apron=gridMesh(apronPoints,apronIndices,doorMat);
  apron.name='blocker-hinge-carrier';shell.add(apron);moving.push([apron,1]);
  const bypass=[],hot=[];
  for(const center of [0,Math.PI])for(const offset of [-.69,-.27,.18,.65]){
    const a=center+offset;
    // Follow the gap between the central two vanes from its inner to its
    // outer edge. The cold stream emerges forwards from an exposed cascade.
    const middleRow=sleeveStart+2.5+3.5*1.99;
    const entry=cascade(middleRow+1.7,a,.42),exit=cascade(middleRow-.9,a,.85);
    const radial=new T.Vector3(0,Math.sin(a),Math.cos(a));
    const outside=(dx,dr)=>exit.clone().addScaledVector(radial,dr).add(new T.Vector3(dx,0,0));
    bypass.push(new T.CatmullRomCurve3([duct(fanX, .55,a),duct(517,.55,a),duct(539,.55,a),
      duct(sleeveStart+stroke*.64,.64,a),entry,entry.clone().lerp(exit,.5),exit,outside(-9,13),outside(-28,26),outside(-52,36)]));
  }
  for(let j=0;j<6;j++){
    const a=(j+.5)*tau/6,r=hotStreamRadius(hotExit)*radialScale;
    const pt=(dx,dr)=>new T.Vector3(642.4+dx,axisY+radialScale*exhaustAxisY(hotExit)+(r+dr)*Math.sin(a),cz+(r+dr)*Math.cos(a));
    hot.push(new T.CatmullRomCurve3([pt(0,0),pt(17,.8),pt(43,2.8),pt(68,5.3)]));
  }
  const fanFlow=traces(bypass,0x118fae),hotFlow=traces(hot,0xec892d);
  fanFlow.group.name='reverse-fan-flow';hotFlow.group.name='reverse-core-flow';
  const rotor=mount.getObjectByName('installed-fan');
  mount.add(fanFlow.group,hotFlow.group);
  const joint=new T.Vector3(),direction=new T.Vector3();
  let position=-1;
  function move(p){
    if(position===p)return;position=p;
    for(const [part,units] of moving)part.position.x=p*stroke/units;
    for(const [i,d] of doors.entries()){
      d.panel.position.copy(d.hinge);d.panel.position.x+=p*stroke;
      const dx=d.anchor.x-d.panel.position.x,dr=d.radialOffset,distance=Math.hypot(dx,dr);
      // Intersect the circle swept by the door pin with the fixed drag-link
      // sphere. Follow the stowed assembly branch throughout deployment.
      const cosine=(distance*distance+d.pinRadius*d.pinRadius+d.crossOffset*d.crossOffset-d.length*d.length)/(2*distance*d.pinRadius);
      const turn=d.pinAngle-Math.atan2(dr,dx)-Math.acos(T.MathUtils.clamp(cosine,-1,1));
      d.panel.quaternion.setFromAxisAngle(d.axis,turn);
      joint.copy(d.arm).applyQuaternion(d.panel.quaternion).add(d.panel.position);
      direction.subVectors(joint,d.anchor);d.link.position.lerpVectors(joint,d.anchor,.5);
      d.link.quaternion.setFromUnitVectors(up,direction.normalize());
      d.panel.updateMatrix();d.link.updateMatrix();bank.setMatrixAt(i,d.panel.matrix);rods.setMatrixAt(i,d.link.matrix);
    }
    for(const instances of [bank,rods]){
      instances.instanceMatrix.needsUpdate=true;instances.computeBoundingSphere();
    }
  }
  for(const [part] of moving)part.userData.dynamicTransform=true;
  for(const item of [bank,rods,fanFlow.group,hotFlow.group])item.userData.dynamicTransform=true;
  move(0);
  if(service){
    const sources=[lattice,frame,apron,bank,rods],parts=[];
    function prepare(){
      for(const source of [lattice,frame,apron]){
        const geometry=source.geometry,index=geometry.index,position=geometry.attributes.position,indices=[[],[],[]];
        for(let i=0;i<index.count;i+=3){
          const tri=[index.getX(i),index.getX(i+1),index.getX(i+2)];
          const z=tri.reduce((total,j)=>total+position.getZ(j)-cz,0);
          const y=tri.reduce((total,j)=>total+position.getY(j)-axisY,0);
          const track=source===frame&&y>0&&Math.abs(z)<.09*y;
          indices[track?2:z>=0?0:1].push(...tri);
        }
        for(const [i,idx] of indices.entries()){
          if(!idx.length)continue;
          const g=new T.BufferGeometry();g.setIndex(idx);
          for(const [key,attr] of Object.entries(geometry.attributes))g.setAttribute(key,attr);
          const panel=new T.Mesh(g,source.material);panel.name='service-'+source.name;
          (i===2?shell:service.bodyFor(i===0?1:-1)).add(panel);parts.push(panel);
        }
      }
      // Build neutral service banks directly from the two physical pins.
      // Preparation may start while the powered reverse is still retracting;
      // reading its current pose would bake a deployed door into an open cowl.
      const banks=new Map();
      for(const d of doors){
        const owner=service.bodyFor(d.hinge.z-cz);
        if(!banks.has(owner))banks.set(owner,{panels:[],links:[],pins:[]});
        const group=banks.get(owner),pin=d.hinge.clone().add(d.arm),direction=pin.clone().sub(d.anchor);
        const geo=d.panel.geometry.clone();geo.translate(d.hinge.x,d.hinge.y,d.hinge.z);group.panels.push(geo);
        const rod=d.link.geometry.clone();
        rod.applyMatrix4(new T.Matrix4().compose(pin.clone().lerp(d.anchor,.5),
          new T.Quaternion().setFromUnitVectors(up,direction.normalize()),new T.Vector3(1,d.length,1)));
        group.links.push(rod);
        for(const [pt,r,half] of [[pin,.48,.82],[d.anchor,.49,.70],[d.hinge,.38,1.37]]){
          const pinGeo=new T.CylinderGeometry(r,r,2*half,10);
          pinGeo.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,d.axis));
          pinGeo.translate(pt.x,pt.y,pt.z);group.pins.push(pinGeo);
        }
      }
      for(const [owner,sets] of banks)for(const [key,geos] of Object.entries(sets)){
        const panel=new T.Mesh(mergeGeometries(geos),key==='panels'?doorMat:rodMat);
        panel.name={panels:'stowed-blocker-door',links:'stowed-blocker-link',pins:'stowed-blocker-pivot-pins'}[key];
        owner.add(panel);parts.push(panel);for(const geo of geos)geo.dispose();
      }
      parts.forEach(obj=>obj.visible=false);
    }
    service.connect({prepare,reveal(open){
      if(open)move(0);
      sources.forEach(obj=>obj.visible=!open);parts.forEach(obj=>obj.visible=open);
    }});
  }
  return {move,flow(time,visible,route){
    if(position>0&&rotor.visible)rotor.rotation.x=-time*.79;
    fanFlow.group.visible=visible&&position===1&&route!=='core';
    hotFlow.group.visible=visible&&position===1&&route!=='bypass';
    if(fanFlow.group.visible)fanFlow.tick(time*.38);
    if(hotFlow.group.visible)hotFlow.tick(time*.48);
  }};
}

// Shared state for the installed engines and the standalone cutaway. Flow is
// illustrated once the sleeves reach their stops. A second click reverses the
// mechanical travel from its current position, including halfway through.
export function reverseDemo(invalidate,onMode){
  const toggle=document.getElementById('reverse-toggle'),flows=document.getElementById('reverse-flow');
  const status=document.getElementById('reverse-status');
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const frozen=()=>motion.matches||globalThis.__NG_VERIFY__||new URLSearchParams(location.search).get('capture')==='1';
  let target=0,amount=0,active=false,showFlow=true,clock=0,phase='',starting=false;
  function state(name,text){
    if(phase===name)return;
    phase=name;status.dataset.phase=name;status.textContent=text;
  }
  function set(on){
    starting=true;target=Number(on);toggle.setAttribute('aria-pressed',String(on));toggle.textContent=on?'收起反推':'展开反推';
    if(on&&!active){active=true;onMode(true)}
    state(on?'deploying':'stowing',on?'滑套后移，挡流门向内转动':'挡流门收回，滑套前移');invalidate();
  }
  toggle.onclick=()=>set(!target);
  flows.onclick=()=>{
    showFlow=!showFlow;flows.setAttribute('aria-pressed',String(showFlow));
    flows.dispatchEvent(new Event('reverse-flow-change'));invalidate();
  };
  return {set,get active(){return active},step(dt,engines,branchOf,playing=true){
    if(!active)return false;
    const last=amount;
    if(starting){dt=0;starting=false;}
    const reduced=frozen(),step=reduced?1:Math.min(dt,.5)/2.25;
    amount=target?Math.min(1,amount+step):Math.max(0,amount-step);
    if(playing&&!reduced)clock+=Math.min(dt,.15);
    for(const item of engines){
      item.move(amount);item.flow(clock,showFlow,branchOf(item));
    }
    if(amount===1&&target)state('deployed','已展开 · 蓝绿色外涵气流斜向前，橙色核心排气向后');
    if(!amount&&!target){active=false;state('stowed','已收起');onMode(false)}
    return last!==amount||amount!==target||(active&&showFlow&&playing&&!reduced);
  }};
}
