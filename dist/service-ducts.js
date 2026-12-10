import * as T from 'three';
import {pbr} from './surface-finishes.js';
import {V,mesh,rod,pipe,ring,shapeGrid,bolt} from './maintenance-props.js';
import {batchStatic} from './landing-gear.js';

const Y=V(0,1,0),Z=V(0,0,1),tau=2*Math.PI;
let ductFinish;
function alloyDuct(){
  if(!ductFinish){
    ductFinish=pbr('brushed').clone();ductFinish.name='Inlet duct wall';ductFinish.color.setHex(0xa4aaa3);
    ductFinish.metalness=.38;ductFinish.roughness=.66;ductFinish.side=T.DoubleSide;
  }
  return ductFinish;
}
// Form a return on the actual cut skin. In particular, a valve tooth gets the
// same fold as a straight edge and a bowed hull panel retains its camber.
export function panelReturn(owner,skin,inset,cutOutline){
  const source=skin.geometry,pos=source.attributes.position,ix=source.index;
  const outer=Array.from({length:pos.count},(_,i)=>V().fromBufferAttribute(pos,i));
  const back=outer.map(p=>p.clone().add(inset)),points=back.slice(),indices=[],edges=new Map();
  const inward=inset.clone().normalize(),u=V(1,0,0).addScaledVector(inward,-inward.x).normalize();
  const v=inward.clone().cross(u);
  const uv=back.flatMap(p=>[p.dot(u)/8,p.dot(v)/8]);
  function addEdge(a,b){
    const key=a<b?a+':'+b:b+':'+a;
    if(edges.has(key))edges.delete(key);else edges.set(key,[a,b]);
  }
  for(let i=0;i<ix.count;i+=3){
    const a=ix.getX(i);let b=ix.getX(i+1),c=ix.getX(i+2);
    const cross=outer[b].clone().sub(outer[a]).cross(outer[c].clone().sub(outer[a]));
    if(cross.lengthSq()<1e-14)continue;
    if(cross.dot(inward)<0)[b,c]=[c,b];
    indices.push(a,b,c);addEdge(a,b);addEdge(b,c);addEdge(c,a);
  }
  // CAD hull clipping can split one side of an interior triangle edge at a
  // T-junction. Only edges on the original XY cutter are physical hems.
  function onCut(a,b){
    if(!cutOutline)return true;
    return cutOutline.some(([x,y],i)=>{
      const [xx,yy]=cutOutline[(i+1)%cutOutline.length],dx=xx-x,dy=yy-y,len=Math.hypot(dx,dy);
      return [a,b].every(p=>Math.abs(dx*(p.y-y)-dy*(p.x-x))<len*.0003 &&
        (p.x-x)*(p.x-xx)+(p.y-y)*(p.y-yy)<len*.0003);
    });
  }
  for(const [a,b] of edges.values()){
    if(!onCut(outer[a],outer[b]))continue;
    const j=points.length,length=outer[a].distanceTo(outer[b])/8,d=inset.length()/8;
    points.push(outer[a],outer[b],back[b],back[a]);uv.push(0,0,length,0,length,d,0,d);
    indices.push(j,j+1,j+2,j,j+2,j+3);
  }
  const g=new T.BufferGeometry().setFromPoints(points);
  g.setIndex(indices);g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();
  const shell=mesh(owner,g,pbr('brushed'));
  shell.name=skin.name+'-inner-return';shell.userData.inspectId=skin.userData.inspectId;
  return shell;
}
function actuator(owner,leaf,foot,doorPin,r,caseLength){
  const moving=new T.Group();moving.name='door-actuator-and-piston';moving.userData.dynamicTransform=true;owner.add(moving);
  const outer=mesh(moving,new T.CylinderGeometry(r,r*1.12,1,16),pbr('cast'));
  const shaft=mesh(moving,new T.CylinderGeometry(r*.51,r*.51,1,12),pbr('chrome'));
  const gland=mesh(moving,new T.CylinderGeometry(r*1.12,r*1.12,r*.51,16),pbr('brushed'));
  const distal=mesh(moving,new T.SphereGeometry(r*.87,12,8),pbr('cast'));
  const end=V(0,0,0),axis=V(0,0,0);
  for(const o of [outer,shaft,gland,distal])o.userData.dynamicTransform=true;
  function update(){
    leaf.updateMatrix();end.copy(doorPin).applyMatrix4(leaf.matrix);
    axis.copy(end).sub(foot);const length=axis.length(),barrel=Math.min(caseLength,length*.88);
    axis.normalize();outer.quaternion.setFromUnitVectors(Y,axis);
    for(const o of [shaft,gland])o.quaternion.copy(outer.quaternion);
    outer.position.copy(foot).addScaledVector(axis,barrel*.5);outer.scale.y=barrel;
    gland.position.copy(foot).addScaledVector(axis,barrel);
    shaft.position.copy(foot).addScaledVector(axis,(barrel+length)*.5);shaft.scale.y=length-barrel;
    distal.position.copy(end);
  }
  update();return update;
}
export function apuInlet(rack,liner,links,leaf,interiorFrame,outline,n,skin,cutOutline){
  const metal=pbr('brushed'),cast=pbr('cast'),seal=pbr('rubber'),wall=alloyDuct();
  panelReturn(liner,skin,n.clone().multiplyScalar(-.22),cutOutline);
  const c=outline.reduce((s,p)=>s.add(p),V(0,0,0)).divideScalar(outline.length);
  const border=outline.map(p=>{const d=p.clone().sub(c);return p.clone().addScaledVector(d.addScaledVector(n,-d.dot(n)).normalize(),1.04).addScaledVector(n,-.60);});
  for(let i=0;i<border.length;i++)rod(links,border[i],border[(i+1)%border.length],.18,.18,metal,8);
  // The forward return follows the outer envelope of the door tip. The
  // rounded leading edges of the splitter vanes are tangent to this bend.
  function curved(t,y,offset=0){
    const a=.075+t*.94,r=28.35-offset;
    return V(12.52-r*Math.cos(a),y,-r*Math.sin(a)-.13);
  }
  mesh(rack,shapeGrid([22,10],(u,v)=>curved(u,(v-.5)*16.65)),wall);
  for(const side of [-1,1]){
    const y=side*3.56;
    mesh(rack,shapeGrid([16,3],(u,v)=>curved(.08+.89*u,y+side*(.18+v*.16)*Math.sin(Math.PI*u),.12+v*.70)),wall);
    pipe(rack,Array.from({length:11},(_,i)=>curved(.08+.89*i/10,y+side*.34*Math.sin(Math.PI*i/10),.82)),.125,metal);
    for(const u of [.20,.42,.71,.88]){
      const q=curved(u,side*7.40,.12),inward=V(Math.cos(.075+u*.94),0,Math.sin(.075+u*.94));
      bolt(rack,q,inward,.17);
    }
  }
  // Past the entire inward swing envelope the broad mouth turns aft, passing
  // through a red elastomer coupling into the smaller APU inlet plenum.
  const stations=[[0,.0,-20.65,13.6,8.5,4.6],[2,.0,-22.4,12.4,7.5,3.6],
    [5.7,.1,-25.0,9.6,6.6,2.9],[8.0,.3,-28.3,6.45,5.5,2.1],[9.3,.35,-31.7,5.5,4.9,2]];
  function rim(j,t){
    const [x,y,z,rx,ry,e]=stations[j],a=t*tau,cs=Math.cos(a),sn=Math.sin(a);
    return V(x+Math.sign(cs)*Math.abs(cs)**(2/e)*rx,y+Math.sign(sn)*Math.abs(sn)**(2/e)*ry,z);
  }
  mesh(rack,shapeGrid([stations.length-1,48],(u,v)=>rim(Math.round(u*(stations.length-1)),v)),wall);
  for(const s of [-1,1]){
    mesh(rack,shapeGrid([9,1],(u,v)=>V(-11.2+u*21.0+v*1.8,s*(3.25+.68*Math.sin(u*Math.PI))+v*.88,-21.15-u*2.8-v*2.5)),wall);
    pipe(rack,Array.from({length:9},(_,i)=>V(-11.2+i*21/8,s*(3.25+.68*Math.sin(i*Math.PI/8)),-21.15-i*2.8/8)),.14,metal);
  }
  for(const [j,r,mat] of [[0,.22,metal],[3,.34,pbr('red')],[4,.20,metal]]){
    const pts=Array.from({length:49},(_,i)=>rim(j,i/48));
    for(let k=0;k<48;k++)rod(rack,pts[k],pts[k+1],r,r,mat,8);
  }
  const rear=V(9.3,.35,-32.0);
  const throat=rod(rack,rear.clone().add(V(0,0,-.35)),rear,5.6,5.6,seal,48);throat.scale.z=.91;
  const foot=V(-3.7,6.45,-21.15);
  rod(rack,foot.clone().add(V(0,-.65,-.65)),foot,.64,.53,cast);
  const inCad=p=>p.clone().applyMatrix4(interiorFrame);
  // Locate the clevis foot on the bowed CAD skin instead of the tangent
  // plane of the equipment rack. The two lugs straddle the piston eye.
  const axis=Y.clone().transformDirection(interiorFrame);
  const probe=new T.Raycaster(inCad(V(-5.3,5.45,4)),n.clone().negate());
  const sample=new T.Mesh(skin.geometry,skin.material);
  const seat=probe.intersectObject(sample,false)[0].point.addScaledVector(n,-.22);
  const anchor=seat.clone().addScaledVector(n,-.78);
  for(const s of [-1,1]){
    const offset=axis.clone().multiplyScalar(s*.41);
    rod(liner,seat.clone().add(offset).addScaledVector(n,.07),anchor.clone().add(offset),.39,.29,cast,10);
  }
  rod(liner,anchor.clone().addScaledVector(axis,-.68),anchor.clone().addScaledVector(axis,.68),.15,.15,metal,12);
  batchStatic(links);
  return actuator(links,leaf,inCad(foot),anchor,.40,5.1);
}
export function fillRamAir({inside,liner,links,leaf,section,sign,skin}){
  const metal=pbr('brushed'),cast=pbr('cast'),dark=pbr('black'),wall=alloyDuct();
  const at=(x,f,depth)=>section(x).point(f,depth);
  panelReturn(liner,skin,at(480,.5,.18).sub(at(480,.5,0)));
  const xStart=474.7,xEnd=491.2;
  // Rectangular catch duct with a rolled inlet, contracting sidewalls and
  // an aft turning vane. All four surfaces follow the fairing curvature.
  const mouth=(u,h,d)=>{
    const x=T.MathUtils.lerp(xStart,xEnd,u),f=T.MathUtils.lerp(.236+.035*u,.91-.045*u,h);
    return at(x,f,T.MathUtils.lerp(.92+.65*u,4.10-.70*u,d));
  };
  for(const side of [0,1]){
    mesh(inside,shapeGrid([14,4],(u,v)=>mouth(u,side,v)),wall);
    mesh(inside,shapeGrid([14,5],(u,v)=>mouth(u,v,side)),wall);
    pipe(inside,Array.from({length:7},(_,i)=>mouth(0,side,i/6)),.125,metal);
    pipe(inside,Array.from({length:9},(_,i)=>mouth(0,i/8,side)),.125,metal);
  }
  mesh(inside,shapeGrid([5,3],(v,d)=>mouth(1,v,d),sign>0),dark);
  for(const f of [.35,.68]){
    mesh(inside,shapeGrid([10,3],(u,v)=>mouth(.065+u*.66,f+.11*Math.sin(u*Math.PI),v)),wall);
    pipe(inside,[mouth(.065,f,0),mouth(.065,f,.5),mouth(.065,f,1)],.11,metal);
  }
  for(const f of [.075,.925]){
    pipe(inside,Array.from({length:8},(_,i)=>mouth(.035+i*.12,f,.97)),.13,metal);
    for(const u of [.11,.36,.62])bolt(inside,mouth(u,f,.92),V(0,-.42,.90*sign),.135);
  }
  for(const f of [.28,.83]){
    pipe(liner,Array.from({length:11},(_,i)=>at(468.4+i*2.34,f,.22)),.18,cast);
    for(const xx of [470.3,478.2,486.6])bolt(liner,at(xx,f,.38),V(0,.42,-.90*sign),.12);
  }
  const foot=at(478.4,.16,4.4),pin=at(470.4,.244,.39);
  rod(inside,at(478.6,.158,5.30),foot,.40,.34,cast,10);
  for(const s of [-1,1])rod(liner,at(470.7,.244+s*.020,.17),pin.clone().add(V(0,s*.10,0)),.18,.21,cast,8);
  batchStatic(inside);batchStatic(liner);
  const update=actuator(links,leaf,foot,pin,.24,4.5);
  inside.userData.ramDuct={turningVanes:2,articulatedActuators:1};
  return update;
}
