import * as T from 'three';
import {doorsForSide} from './exterior.js';
import {fitting,reverseFaces} from './model-geometry.js';
import {glazeDoor} from './door-window.js';
import {panelWork} from './panel-motion.js';
import {prepareServiceHardware} from './maintenance-props.js';

const V=(x,y,z)=>new T.Vector3(x,y,z);
const rad=T.MathUtils.degToRad,blend=(x,a,b)=>T.MathUtils.smootherstep(x,a,b);
const aluminium=0xb6bec1,steel=0x707c83,rubber=0x313737,ivory=0xe8e6de;
const linerMaterial=new T.MeshStandardMaterial({color:ivory,roughness:.64});

function roundedOutline(x,y,w,h,r){
  const loop=[];
  for(let i=0;i<4;i++){
    const cx=x+(i===0||i===3?1:-1)*(w/2-r),cy=y+h/2+(i<2?1:-1)*(h/2-r);
    for(let j=0;j<=5;j++){
      const a=(i+j/5)*Math.PI/2;loop.push([cx+r*Math.cos(a),cy+r*Math.sin(a)]);
    }
  }
  return loop;
}
export function doorId(door,side){
  const hand=side===1?'l':'r',front=door.x<610;
  if(door.type==='entry')return 'door-'+hand+(front?'1':'2');
  if(door.type==='cargo')return 'cargo-'+(front?'forward':'aft');
  return 'exit-'+hand+(front?'f':'a');
}
export function doorApertures(){
  return [1,-1].flatMap(side=>doorsForSide(side).map(d=>({...d,side,id:doorId(d,side),plane:'xy',
    outline:roundedOutline(d.x,d.y,d.w,d.h,d.type==='cargo'?3.4:d.type==='exit'?5.1:5)})));
}

// Rods telescope between two physical clevises. The closed leaf and frame
// share the aircraft CAD datum, so neither a frame-rate dependent offset nor
// a child's world matrix is needed when the aircraft is exploded.
function actuator(parent,anchor,tip,fat,thin){
  const geometry=new T.CylinderGeometry(1,1,1,10);
  const sleeve=new T.Mesh(geometry,new T.MeshStandardMaterial({color:0x708579,metalness:.55,roughness:.45}));
  const pin=new T.Mesh(geometry,new T.MeshStandardMaterial({color:0xd8dbd8,metalness:.78,roughness:.28}));
  sleeve.userData.dynamicTransform=pin.userData.dynamicTransform=true;
  sleeve.name='hold-open-cylinder';pin.name='hold-open-piston';parent.add(sleeve,pin);
  const direction=new T.Vector3(),end=new T.Vector3(),up=V(0,1,0),junction=new T.Vector3();
  const cylinder=(m,a,b,r)=>{
    direction.subVectors(b,a);const length=direction.length();
    m.position.copy(a).lerp(b,.5);m.scale.set(r,length,r);
    if(length>1e-8)m.quaternion.setFromUnitVectors(up,direction.divideScalar(length));
  };
  const barrelLength=anchor.distanceTo(tip)*.72;
  return matrix=>{
    end.copy(tip).applyMatrix4(matrix);const distance=anchor.distanceTo(end);
    junction.copy(anchor).lerp(end,Math.min(.84,barrelLength/Math.max(.001,distance)));
    cylinder(sleeve,anchor,junction,fat);cylinder(pin,junction,end,thin);
  };
}
function hingeArms(parent,anchor,tip,side){
  const iron=new T.MeshStandardMaterial({color:0x899498,metalness:.52,roughness:.43});
  const up=V(0,1,0),end=V(),along=V(),across=V(),elbow=V(),d=V();
  const length=12;
  function link(name,w){
    const m=new T.Mesh(new T.BoxGeometry(w,length,.7),iron);
    m.name=name;m.userData.dynamicTransform=true;parent.add(m);return m;
  }
  const outer=link('door-hinge-arm',1.35),inner=link('door-hinge-link',1.05);
  const pivot=new T.Mesh(new T.CylinderGeometry(.88,.88,1.8,12),iron);
  pivot.name='door-hinge-elbow';pivot.userData.dynamicTransform=true;parent.add(pivot);
  function orient(m,a,b){
    m.position.copy(a).lerp(b,.5);m.quaternion.setFromUnitVectors(up,d.subVectors(b,a).normalize());
  }
  return matrix=>{
    end.copy(tip).applyMatrix4(matrix);along.subVectors(end,anchor);const span=along.length();along.normalize();
    across.crossVectors(along,up).normalize().multiplyScalar(-side);
    elbow.copy(anchor).lerp(end,.5).addScaledVector(across,Math.sqrt(Math.max(0,length*length-span*span*.25)));
    orient(outer,anchor,elbow);orient(inner,elbow,end);pivot.position.copy(elbow);
  };
}
function hardwareFace(skin,offset){
  const g=skin.geometry.clone();g.clearGroups();
  const p=g.attributes.position,n=g.attributes.normal;
  for(let i=0;i<p.count;i++)p.setXYZ(i,p.getX(i)-offset*n.getX(i),p.getY(i)-offset*n.getY(i),p.getZ(i)-offset*n.getZ(i));
  reverseFaces(g);return new T.Mesh(g,linerMaterial);
}
function rimBand(f,outer,inner,color){
  f.skin([outer.concat(outer[0]),inner.concat(inner[0])],color);
}
function cargoMotion(p,side,turn){
  const retract=blend(p,0,1);
  return {angle:side*turn*blend(p,.07,.97),dy:2.7*Math.sin(retract*Math.PI/2),
    dz:-side*(3*blend(p,0,.17)+24*retract)};
}
function revealLine(d,onSide,outline,amount,depth){
  const {x,y,w,h,side,type}=d;
  return outline.map(p=>{
    const dx=(p.x-x)*(1+2*amount/w);
    const dy=h/2+(p.y-y-h/2)*(1+2*amount/h)+(type==='entry'?1.7*(p.y-y)/h:0);
    const v=onSide(x+dx,y+dy,side);v.z-=depth*side;
    return v;
  });
}
function* doorInternals(d,onSide,skin,interior,fixed,outline,hinge,cargoTurn,{passengerDoorHardware,cargoHold}){
  const {x,y,h,w,side,type}=d;
  const at=(dx,dy,depth)=>{const v=onSide(x+dx,y+dy,side);v.z-=depth*side;return v;};
  const door=fitting(interior,'door-inner-fittings'),jamb=fitting(fixed,'doorway-frame');
  const jambLine=(amount,depth)=>revealLine(d,onSide,outline,amount,depth);
  const rods=[];
  if(type==='cargo'){
    rimBand(door,jambLine(-.65,.29),jambLine(-.80,1.35),rubber);

    const axle=V(1,0,0);
    function posePoint(point,p){
      const {angle,dy,dz}=cargoMotion(p,side,cargoTurn);
      return point.clone().sub(hinge).applyAxisAngle(axle,angle).add(hinge).add(V(0,dy,dz));
    }
    rods.push(...(yield* cargoHold(d,onSide,at,fixed,door,hinge,posePoint)));
  }else{
    yield* passengerDoorHardware(d,onSide,interior,fixed,outline,door,jamb,at);
    const depth=type==='entry'?6.1:2.1,a=-w/2,b=w/2;
    jamb.skin([[at(a,0,1.6),at(b,0,1.6)],[at(a,0,depth),at(b,0,depth)]],aluminium);
    for(const z of [2.1,2.9,3.7,4.5].filter(z=>z<depth))jamb.pin(at(a+.5,.08,z),at(b-.5,.08,z),.064,.064,steel);
    if(type==='entry'){
      for(const dy of [h*.31,h*.70])rods.push(hingeArms(fixed,at(-w/2-1.2,dy,1.35),at(-w/2+2.2,dy,2.45),side));
    }else{
      for(const dx of [-w*.35,w*.35]){
        jamb.pin(at(dx-1.5,h,1.3),at(dx+1.5,h,1.3),.64,.64,steel);
        rods.push(actuator(fixed,at(dx,h-3.35,3.7),at(dx,h-11,1.65),.52,.27));
      }
    }
  }
  yield door.build();if(type!=='cargo')yield jamb.build();return rods;
}

// Closed ends, ceiling, floor and the opposite wall already occlude the
// hold when its plug unseats. Detailed grilles, webbing and tiedowns arrive
// a few at a time, then take over the same footprint.
function cargoFirstLiner(d,onSide,frame){
  const {x,y,w,h,side}=d,front=x<610,start=x-(front?83:90),end=x+(front?120:86);
  const low=y-.94,top=y+h+9.2;
  const at=(xx,yy,s)=>{
    const rise=front?0:.198*Math.max(0,xx-(x+w*.5-3));
    const p=onSide(xx,yy+rise*(top-yy)/(top-low),s);p.z-=s*1.78;return p;
  };
  const f=fitting(frame,'cargo-first-opening-liner');
  for(const sign of [-1,1]){
    const spans=sign===side?[[start,x-w/2-3],[x+w/2+3,end]]:[[start,end]];
    for(const [a,b] of spans)f.skin([a,(a+b)/2,b].map(xx=>
      Array.from({length:6},(_,i)=>at(xx,T.MathUtils.lerp(low,top,i/5),sign))),0xd7d5c8);
  }
  const stations=[start,x,end];
  for(const yy of [low,top])f.skin(stations.map(xx=>[at(xx,yy,-1),at(xx,yy,1)]),yy===low?0xa8a99f:0xdfded2);
  for(const xx of [start,end])f.skin(Array.from({length:6},(_,i)=>{
    const yy=T.MathUtils.lerp(low,top,i/5);return [at(xx,yy,-1),at(xx,yy,1)];
  }),0xcecec0);
  return f.build();
}

export function buildDoors(group,defs,skins,surrounding,onSide,bodyUV,register){
  const leaves=new Map(),seals=fitting(group,'door-perimeter-seals'),sections=new Map();
  for(const d of defs){
    const {id,side,type,x,y,w,h}=d,skin=skins.get(id);
    // A metal plug sits inside a compressed perimeter seal. Trimming only
    // the moving piece leaves the measured aperture and fixed skin intact.
    // Move each vertex along the local CAD tangent and keep registration UV.
    const geometry=skin.geometry,{position,normal,uv}=geometry.attributes;
    const q=new T.Vector3(),gap=.105;
    for(let i=0;i<position.count;i++){
      q.fromBufferAttribute(position,i);
      const dx=(x-q.x)*2*gap/w,dy=(y+h/2-q.y)*2*gap/h;
      q.z-=(dx*normal.getX(i)+dy*normal.getY(i))/normal.getZ(i);
      q.x+=dx;q.y+=dy;position.setXYZ(i,q.x,q.y,q.z);uv.setXY(i,...bodyUV(q));
    }
    const leaf=new T.Group();leaf.name=id;leaf.userData.inspectId=id;leaf.userData.dynamicTransform=true;
    group.add(leaf);leaf.add(skin);leaves.set(id,leaf);
    if(type!=='cargo')glazeDoor(leaf,skin,d,onSide);
    const edge=d.outline.flatMap(([x0,y0],i)=>{
      const [x1,y1]=d.outline[(i+1)%d.outline.length],count=Math.ceil(Math.hypot(x1-x0,y1-y0)/2.2);
      return Array.from({length:count},(_,j)=>onSide(T.MathUtils.lerp(x0,x1,j/count),T.MathUtils.lerp(y0,y1,j/count),side));
    });
    const sealEdge=edge.map(p=>V(p.x,p.y,p.z-side*.23));
    const sealLip=sealEdge.map(p=>V(x+(p.x-x)*(w-.66)/w,
      y+h/2+(p.y-y-h/2)*(h-.66)/h,p.z-side*.12));
    rimBand(seals,sealEdge,sealLip,rubber);
    const hinge=type==='entry'?onSide(x-w/2,y+h*.58,side):onSide(x,y+h,side);
    // The lower-lobe plug already leans inward on the curved barrel.
    // The required rotation to park parallel to the hold ceiling is the
    // measured chord inclination, not a nominal 90-degree hatch swing.
    const cargoTurn=type==='cargo'?Math.atan2(h,Math.abs(hinge.z-onSide(x,y,side).z)):0;
    const inner=new T.Group(),frame=new T.Group();inner.visible=frame.visible=false;
    leaf.add(inner);group.add(frame);let rods,leafDetails;
    inner.userData.batchScope=frame.userData.batchScope=id;
    const zone=type==='cargo'?null:type==='exit'?'overwing':x<610?'forward':'aft';
    if(zone&&!sections.has(zone))sections.set(zone,{room:null,active:new Set()});
    const section=sections.get(zone);
    const ensure=(instant,emit)=>prepareServiceHardware(hardware=>{
      const branches=[inner,frame];
      if(section&&!section.room){
        const built=hardware.cabinSection(group,zone,surrounding,onSide,defs,leaves,instant,emit);
        section.room=built.room;section.complete=built.complete;branches.push(built.room);
      }
      if(!leafDetails){
        const lip=fitting(frame,type==='cargo'?'doorway-frame':'doorway-first-reveal');
        rimBand(lip,revealLine(d,onSide,edge,.34,.13),revealLine(d,onSide,edge,1.18,2.4),aluminium);lip.build();
        const backing=hardwareFace(skin,type==='cargo'?1.35:1.55);
        backing.userData.transientLiner=type!=='cargo';inner.add(backing);
        const hold=type==='cargo'?cargoFirstLiner(d,onSide,frame):null;
        if(hold)hold.userData.transientLiner=true;
        const registered=new Set(frame.children);
        function* detail(){
          rods=yield* doorInternals(d,onSide,skin,inner,frame,edge,hinge,cargoTurn,hardware);
          if(type!=='cargo'){backing.visible=false;inner.remove(backing);backing.geometry.dispose();}
          if(hold){hold.visible=false;frame.remove(hold);hold.geometry.dispose();}
          for(const move of rods)move(leaf.matrix);
          // Publish only late links, drums and clevises. The frame and every
          // streamed fitting have already been registered with renderer/picker.
          for(const child of frame.children)if(!registered.has(child))yield child;
        }
        leafDetails=panelWork(detail(),instant,branch=>{
          if(branch.parent===frame)registered.add(branch);
          emit?.(branch);
        });
      }
      return {branches,complete:Promise.all([section?.complete,leafDetails])};
    });
    function pose(p){
      let dx=0,dy=0,dz=0,angle=0;
      if(type==='entry'){
        const inboard=blend(p,0,.12),clear=blend(p,.12,.33),swing=blend(p,.25,1);
        dz=side*(-2.6*inboard+(2.6+13)*clear);
        dy=1.05*inboard*(1-blend(p,.12,.169));dx=-2.45*swing;
        angle=-side*rad(170)*swing;leaf.rotation.set(0,angle,0);
      }else if(type==='cargo'){
        const motion=cargoMotion(p,side,cargoTurn);
        dy=motion.dy;dz=motion.dz;leaf.rotation.set(motion.angle,0,0);
      }else leaf.rotation.set(-side*rad(104)*p,0,0);
      leaf.position.copy(hinge).sub(hinge.clone().applyQuaternion(leaf.quaternion)).add(V(dx,dy,dz));
      leaf.updateMatrix();
      if(section){
        if(p>0)section.active.add(id);else section.active.delete(id);
        if(section.room)section.room.visible=section.active.size>0;
        const closedFace=section.room?.getObjectByName(id+'-closed-cabin-face');
        if(closedFace)closedFace.visible=p===0;
      }
      inner.visible=frame.visible=p>0;
      if(rods)for(const move of rods)move(leaf.matrix);
    }
    const code=id.split('-')[1].toUpperCase();
    const label=type==='entry'?code+(side>0?' 登机门':' 服务门'):
      type==='cargo'?(x<610?'前下货舱门':'后下货舱门'):(side>0?'左':'右')+(x<610?'前':'后')+'翼上应急出口';
    const en=type==='entry'?code+(side>0?' entry door':' service door'):type==='cargo'?(x<610?'Forward':'Aft')+' lower cargo door':
      (side>0?'Left':'Right')+' '+(x<610?'forward':'aft')+' overwing exit';
    register({id,region:type==='entry'?'cabin':type,label,en,ata:'52',leaf,skin,outline:edge,
      frame:group,frameOutline:edge,surrounding,pose,ensure,
      fixedInterferenceMeshes:()=>[...frame.children.filter(part=>!part.userData.dynamicTransform),
        ...(section?.room?.children||[]).filter(part=>!part.name.endsWith('-closed-cabin-face'))],
      shadowTravel:p=>type==='entry'?2.6*blend(p,0,.12)+w*rad(170)*blend(p,.25,1):
        type==='exit'?h*rad(104)*p:h*cargoTurn*blend(p,.07,.97)+27*blend(p,0,1)+3*blend(p,0,.17),
      large:true,duration:type==='entry'?1.55:1.2});
  }
  seals.build().userData.decal=true;
  return (d,side)=>leaves.get(doorId(d,side));
}

export function buildRadome(group,radome,strips,edge,register,surrounding){
  const leaf=new T.Group();leaf.name='radome-hinge';leaf.userData.dynamicTransform=true;leaf.userData.inspectId='radome';
  group.add(leaf);leaf.add(radome,strips);
  const frame=new T.Group(),inner=new T.Group();frame.visible=inner.visible=false;
  frame.userData.batchScope=inner.userData.batchScope='panel:radome';
  const top=edge.reduce((a,b)=>a.y>b.y?a:b);
  const height=top.y-Math.min(...edge.map(q=>q.y));
  let rods,staged,mounted=false,report;
  function prime(instant=false){
    return staged??=import('./radar-interior.js').then(({populateRadar})=>{
      const parts=populateRadar({frame,inner,radome,edge,hardwareFace,actuator});
      // The aperture has real pressure bulkhead, antenna face and liner
      // available before its hinge begins moving. Intent-only work stays detached.
      parts.next();
      const complete=panelWork(parts,instant,node=>{if(mounted)report?.(node);}).then(movers=>{
        rods=movers;for(const move of rods)move(leaf.matrix);
        if(mounted)report?.(frame);
      });
      return {complete};
    }).catch(error=>{staged=null;throw error;});
  }
  async function ensure(instant,emit){
    const {complete}=await prime(instant);
    report=emit;mounted=true;group.add(frame);leaf.add(inner);
    return {branches:[frame,inner],complete};
  }
  function pose(p){
    leaf.rotation.z=-rad(102)*p;
    leaf.position.copy(top).sub(top.clone().applyQuaternion(leaf.quaternion));leaf.updateMatrix();
    frame.visible=inner.visible=p>0;
    if(p>0&&rods)for(const move of rods)move(leaf.matrix);
  }
  register({id:'radome',region:'nose',label:'雷达罩',en:'Radome',ata:'53-52',leaf,skin:radome,outline:edge,
    frame:group,frameOutline:edge,surrounding,ensure,pose,intent:()=>prime(),
    shadowTravel:p=>rad(102)*p*height,
    fixedInterferenceMeshes:()=>[frame.getObjectByName('weather-radar-and-pressure-bulkhead')].filter(Boolean),
    large:true,duration:1.3});
}
