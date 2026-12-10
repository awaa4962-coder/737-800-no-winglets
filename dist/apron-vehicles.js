import * as T from 'three';
import {hydrantTruck,baggageLoader,boardingStairs,fuelSafety} from './apron-vehicle-hardware.js';

const V=(x,y,z)=>new T.Vector3(x,y,z);
const U=T.MathUtils.clamp;
const tmpPoint=new T.Vector3(),ahead=new T.Vector3(),behind=new T.Vector3(),forward=new T.Vector3(),up=new T.Vector3(),side=new T.Vector3(),basis=new T.Matrix4();
function contactShadow(){
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=64;
  const ctx=canvas.getContext('2d');ctx.scale(2,1);
  const gradient=ctx.createRadialGradient(32,32,7,32,32,32);
  gradient.addColorStop(0,'rgba(19,26,33,.48)');gradient.addColorStop(.55,'rgba(21,28,35,.36)');
  gradient.addColorStop(1,'rgba(26,31,36,0)');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,64,64);
  return new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
}
function route(points){
  const result=new T.CatmullRomCurve3(points.map(([x,z])=>V(x,0,z)),false,'centripetal');
  result.arcLengthDivisions=450;return result;
}
function pose(curve,t,groundY,group){
  curve.getPointAt(t,tmpPoint);curve.getTangentAt(t,forward);
  const {x,z}=tmpPoint,y=groundY(x,z);
  const gx=(groundY(x+.25,z)-groundY(x-.25,z))*2,gz=(groundY(x,z+.25)-groundY(x,z-.25))*2;
  forward.y=forward.x*gx+forward.z*gz;forward.normalize();up.set(-gx,1,-gz).normalize();
  side.crossVectors(forward,up).normalize();up.crossVectors(side,forward);
  group.position.set(x,y,z);group.quaternion.setFromRotationMatrix(basis.makeBasis(forward,up,side));
}
export function createApronVehicles({group,groundY,ports}){
  const root=new T.Group();root.name='apron mobile GSE';group.add(root);
  // Compensate for the apron crossfall: an elevated docking bridge sits
  // several centimetres downhill of the chassis centre when seen from above.
  const dockingX=port=>port.x+(groundY(port.x+.5,port.z)-groundY(port.x-.5,port.z))*(port.y-groundY(port.x,port.z));
  const beltDock=[dockingX(ports.cargo),ports.cargo.z-3.92],stairsDock=[dockingX(ports.stairs),ports.stairs.z+3.33];
  const definitions={
    fuel:[hydrantTruck,[[10,-21.5],[8.2,-21.5],[6.55,-20.75],[5.8,-18.5],[5.55,-16.1],[4.95,-13.4],[3.75,-10.85],[1.65,-9.26],[.38,-9.05],[-1.25,-9.05]]],
    belt:[baggageLoader,[[-20.6,-16.5],[-18.95,-16.5],[-15.9,-15.7],[-13.0,-13.6],[beltDock[0]-.45,-10.55],[beltDock[0],-8.7],[beltDock[0],-7.15],beltDock]],
    stairs:[boardingStairs,[[-23.6,17],[-21.95,17],[-19.1,16.5],[-16.55,14.8],[stairsDock[0]+.02,11.6],[stairsDock[0],9.0],[stairsDock[0],7.0],stairsDock]]
  };
  const records={},anchors={},out=new T.Vector3(),shadow=contactShadow();
  const coneGroup=new T.Group();coneGroup.name='hydrant safety cones';root.add(coneGroup);const cones=fuelSafety(coneGroup);
  for(const [x,z] of [[-4.65,-9.08],[2.15,-10.28],[3.7,-17.96],[6.05,-17.97]])cones.cone(x,z,groundY(x,z));cones.build();
  for(const [key,[build,coords]] of Object.entries(definitions)){
    const n=new T.Group();n.name='apron-'+key;root.add(n);
    const contact=new T.Mesh(new T.PlaneGeometry(key==='fuel'?7.24:6.15,key==='belt'?2.18:2.72),shadow);
    contact.rotation.x=-Math.PI/2;contact.position.y=.007;contact.name='underbody contact shadow';n.add(contact);
    const assets=build(n),curve=route(coords),length=curve.getLength();pose(curve,1,groundY,n);n.updateWorldMatrix(true,false);
    let dock=V(0,0,0);
    if(key!=='fuel'){
      const port=key==='belt'?ports.cargo:ports.stairs;
      dock=port.clone();dock.z+=(key==='belt'?-.035:.047);
      dock.y+=key==='stairs'?-.045:.005;n.worldToLocal(dock);
    }
    assets.chassis.geometry.computeBoundingBox();
    const footprint=assets.chassis.geometry.boundingBox.clone().expandByScalar(.13);
    records[key]={root:n,assets,curve,length,dock,footprint,worldToChassis:new T.Matrix4(),travel:-1,lift:-1,legs:-1,rails:-1};
  }
  const fuel=records.fuel.assets,attachmentNodes={fuelInlet:fuel.inlet,fuelOutlet:fuel.outlet,bond:fuel.bond,beltTip:records.belt.assets.tip,stairsTip:records.stairs.assets.tip};
  for(const key in attachmentNodes)anchors[key]=new T.Vector3();
  let elapsed=0;
  function update(state,dt=0){
    if(!state.paused)elapsed+=dt;
    for(const [key,rec] of Object.entries(records)){
      const s=state.vehicles?.[key]??{},travel=U(s.travel??0,0,1),lift=U(s.lift??0,0,1),legs=U(s.legs??0,0,1),rails=U(s.rails??0,0,1);
      const {assets,curve,root:n,dock,length}=rec;
      if(travel!==rec.travel){
        pose(curve,travel,groundY,n);
        n.updateWorldMatrix(true,false);rec.worldToChassis.copy(n.matrixWorld).invert();
        const delta=.22/length,t0=Math.max(0,travel-delta),t1=Math.min(1,travel+delta);
        curve.getTangentAt(t0,behind);curve.getTangentAt(t1,ahead);
        const headingDelta=Math.atan2(behind.z*ahead.x-behind.x*ahead.z,behind.dot(ahead));
        const curvature=headingDelta/Math.max(.001,(t1-t0)*length);
        for(const w of assets.wheels){
          w.steer.rotation.y=w.front?U(Math.atan2(assets.axle*curvature,1+w.lateral*curvature),-.66,.66):0;
          w.spin.rotation.z=-length*travel/w.r;
        }
      }
      if(key==='belt'||lift!==rec.lift||legs!==rec.legs||rails!==rec.rails)assets.update({lift,legs,rails},dt,state,dock);
      if(assets.meter)assets.meter(state);
      const phase=(elapsed*1.9+(key==='fuel'?0:key==='belt'?.33:.72))%1;
      assets.beacon.material.emissiveIntensity=state.dusk ? .35+2.3*Math.max(0,1-Math.abs(phase-.5)*5) : 0;
      Object.assign(rec,{travel,lift,rails,legs});
    }
    coneGroup.visible=(state.cones??0)>.01;
    for(const [id,node] of Object.entries(attachmentNodes))node.getWorldPosition(anchors[id]);
  }
  function focus(key){
    const r=records[key];if(!r)return null;
    r.root.getWorldPosition(out);const aim=out.clone();aim.y+=key==='belt'?1.04:1.52;
    return {aim,offset:V(key==='stairs'?-5.8:-5.5,3.5,key==='stairs'?7.8:-6.7),fov:38};
  }
  function telemetry(){
    return Object.fromEntries(Object.entries(records).map(([key,r])=>[key,{travel:r.travel,lift:r.lift,legs:r.legs,rails:r.rails,axle:r.assets.axle,
      wheelRadius:r.assets.wheels[0].r,steer:r.assets.wheels.find(w=>w.front).steer.rotation.y,spin:r.assets.wheels[0].spin.rotation.z,
      length:r.length,position:r.root.position.toArray(),beacon:r.assets.beacon.material.emissiveIntensity,
      bags:r.assets.bags?.filter(b=>b.visible).map(b=>b.position.x)??[]}]));
  }
  update({},0);
  const localStep=new T.Vector3(),localStart=new T.Vector3();
  function penetration(box,p){
    return Math.min(p.x-box.min.x,box.max.x-p.x,p.z-box.min.z,box.max.z-p.z);
  }
  function walkClear(x,y,z,previous){
    for(const id in records){
      const {footprint,worldToChassis}=records[id];
      localStep.set(x,y,z).applyMatrix4(worldToChassis);
      const overlap=penetration(footprint,localStep);
      if(overlap<=0)continue;
      // A vehicle may approach an observer who was already in its lane.
      // Always let that observer step back out of the chassis footprint.
      localStart.copy(previous).applyMatrix4(worldToChassis);
      if(penetration(footprint,localStart)<=overlap)return false;
    }
    return true;
  }
  return {root,records,update,focus,walkClear,anchors:()=>anchors,telemetry,setActive(active){root.visible=active;}};
}
