import * as T from 'three';
import {travel} from './motion.js';

const V=(x,y,z)=>new T.Vector3(x,y,z);
const yAxis=V(0,1,0),cy=758.5;
let strutMaterials;
function supportFinishes(){
  if(!strutMaterials){
    strutMaterials=[new T.MeshStandardMaterial({color:0x777c6f,metalness:.58,roughness:.52}),
      new T.MeshStandardMaterial({color:0xc1c7c4,metalness:.84,roughness:.33})];
    for(const mat of strutMaterials)mat.userData.skyReflection=.78;
  }
  return strutMaterials;
}

// A maintenance hinge rotates the whole reverser half (including its inner
// fixed structure and the stowed sleeve). Translation remains a separate DOF.
// The axis is fitted to this installation's shoulder rail, in CAD inches.
export function buildCoreCowls(shell,side,edge,sleeves,ductPoint){
  const cz=191.5*side,leaves=[],axes=[],surfaces=[],lift=travel(0,1.12);
  const caseGroup=new T.Group();caseGroup.name='maintenance-core-case';caseGroup.visible=false;shell.add(caseGroup);
  for(const [i,sleeve] of sleeves.entries()){
    const lateral=i===0?side:-side,top=lateral===1?Math.PI/3:2*Math.PI/3;
    const bottom=lateral===1?-Math.PI/2:1.5*Math.PI;
    const fore=edge(544,top),aft=edge(609.3,top);
    // The hinge rail is inboard of the tapering aft shell. The forward
    // trunnion and the aft pylon clevis define one rigid pin axis.
    fore.z+=lateral*3.6;
    aft.z-=lateral*.4;
    fore.y-=2.65;aft.y-=2.65;
    const axis=aft.clone().sub(fore).normalize();
    const leaf=new T.Group();
    leaf.name='core-cowl-door';leaf.userData.inspectId='core-cowl';leaf.userData.dynamicTransform=true;
    const path=[];
    const add=(steps,fn)=>{for(let k=0;k<steps;k++)path.push(fn(k/steps));};
    add(40,t=>edge(544,T.MathUtils.lerp(top,bottom,t)));add(13,t=>edge(544+65.3*t,bottom));
    add(40,t=>edge(609.3,T.MathUtils.lerp(bottom,top,t)));add(13,t=>edge(609.3-65.3*t,top));
    leaf.userData.panelOutline=path;
    sleeve.traverse(o=>{if(o.name==='fan-cowl-skin'){o.userData.coreCowlSkin=true;surfaces.push(o);}});
    shell.add(leaf);leaf.add(sleeve);leaves.push(leaf);axes.push({fore,axis,lateral});
  }
  const routes=leaves.map(leaf=>{const g=new T.Group();leaf.add(g);return g;});
  const bodyFor=lateral=>routes[lateral*side>0?0:1];
  let assembled=false,ready=false,open=false,onBuild,pending,request=0;
  const mechanisms=[],aims=[],struts=[],linings=[];
  const offset=V(0,cy,cz);
  // Bare core, acoustic faces, blankets and all hardware are allocated only
  // when this individual installation is first inspected. Reopening reuses it.
  function assemble(module){
    const installed=module.buildCoreExterior(caseGroup);
    installed.position.copy(offset);
    const wall=(x,f,a)=>ductPoint(x,f,a).sub(offset),rim=(x,a)=>edge(x,a).sub(offset);
    for(const {lateral} of axes){
      const a=lateral>0?-.83:Math.PI+.83;
      const tip=wall(582,-.055,a).addScaledVector(V(0,Math.sin(a),Math.cos(a)),-.68);
      // Longitudinal separation allows the rod to nest in its barrel
      // at closure and still reach its far pin at full maintenance travel.
      const foot=V(546,-22.65*Math.sin(1.08),lateral*22.65*Math.cos(1.08));
      const hardware=new T.Group();hardware.name='maintenance-cduct-lining';hardware.position.copy(offset);
      hardware.visible=false;bodyFor(lateral).add(hardware);linings.push(hardware);
      const hinge=axes.find(axis=>axis.lateral===lateral);
      const hingePin=x=>hinge.fore.clone().addScaledVector(hinge.axis,(x-hinge.fore.x)/hinge.axis.x).sub(offset);
      module.buildCductInterior(hardware,lateral,wall,rim,tip,hingePin);
      const fixedFoot=new T.Group();fixedFoot.position.copy(offset);caseGroup.add(fixedFoot);
      module.buildCoreStrutFoot(fixedFoot,foot);
      const parts=supportFinishes().map((mat,j)=>{
        const radius=j===0?.52:.29;
        return new T.Mesh(new T.CylinderGeometry(radius,radius,1,12),mat);
      });
      for(const part of parts){part.userData.dynamicTransform=true;part.name='core-cowl-hold-open-strut';caseGroup.add(part);}
      const closedTip=tip.clone().add(offset),base=foot.clone().add(offset);
      const deployed=closedTip.clone().sub(hinge.fore).applyAxisAngle(hinge.axis,-lateral*T.MathUtils.degToRad(lateral===side?66:54)).add(hinge.fore);
      // Size the rigid barrel against its fully extended claw-to-pin span.
      // Leave a positive overlap while retaining space at the stowed end.
      const barrel=Math.min(base.distanceTo(closedTip)-.12,Math.max(foot.distanceTo(tip)*.96,(base.distanceTo(deployed)+.68)/2));
      aims.push({foot:base,tip:closedTip,barrel});struts.push(parts);
    }
    for(const part of mechanisms)part.prepare();
    assembled=true;
  }
  function ensure(){
    if(ready)return pending;
    return pending??=import('./core-interior.js').then(async module=>{
      if(!assembled)assemble(module);
      await Promise.all([caseGroup,...linings].map(branch=>onBuild?.(branch)));
      ready=true;
    }).catch(error=>{pending=null;throw error;});
  }
  const diff=V(0,0,0),tip=V(0,0,0),mid=V(0,0,0);
  function segment(mesh,a,b){diff.subVectors(b,a);mesh.position.copy(a).lerp(b,.5);mesh.scale.y=diff.length();mesh.quaternion.setFromUnitVectors(yAxis,diff.normalize());}
  function pose(){
    const amount=lift.value;
    caseGroup.visible=amount>0&&ready;
    for(const lining of linings)lining.visible=caseGroup.visible;
    if(open!==caseGroup.visible){open=caseGroup.visible;for(const part of mechanisms)part.reveal(open);}
    for(const [i,leaf] of leaves.entries()){
      const {fore,axis,lateral}=axes[i];
      const angle=T.MathUtils.degToRad(i===0?66:54)*amount;
      leaf.quaternion.setFromAxisAngle(axis,-lateral*angle);
      leaf.position.copy(fore).applyQuaternion(leaf.quaternion).negate().add(fore);
      leaf.userData.openFraction=amount;
      if(caseGroup.visible){
        const a=aims[i];tip.copy(a.tip).applyQuaternion(leaf.quaternion).add(leaf.position);
        mid.copy(tip).sub(a.foot).normalize().multiplyScalar(a.barrel).add(a.foot);
        segment(struts[i][0],a.foot,mid);segment(struts[i][1],mid,tip);
      }
    }
  }
  return {leaves,surfaces,caseGroup,lift,bodyFor,ensure,notify(fn){onBuild=fn;},
    connect(part){mechanisms.push(part);},set(next,instant=false){
      const ticket=++request;
      function apply(){if(ticket===request){lift.set(+next,instant);if(instant)pose();}}
      if(next>0&&!ready)return ensure().then(apply);
      apply();
    },
    advance(dt,instant=false){if(!lift.step(dt,instant))return false;pose();return true;}};
}
