import * as T from 'three';
import {pbr} from './surface-finishes.js';
import {batchStatic} from './landing-gear.js';
import {V,mesh,box,rod,ring,pipe,chain,shapeGrid,artwork,words,plaque,bolt} from './maintenance-props.js';
import {buildPack} from './pack-hardware.js';
import {doorHardware,formedPan,countersunk,bondingCopper,bondingStrap} from './service-door-hardware.js';
import {apuInlet,panelReturn} from './service-ducts.js';
export {fillRamAir} from './service-ducts.js';

const Z=V(0,0,1),tau=2*Math.PI;
const lenses=new Map();
let contacts;
function lens(color){
  if(!lenses.has(color))lenses.set(color,new T.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.25,roughness:.24}));
  return lenses.get(color);
}
function label(g,x,y,z,w,h,title,sub){
  const material=artwork('Service placard '+title,512,sub?128:80,(c,cw,ch)=>{
    c.fillStyle='#253030';c.fillRect(0,0,cw,ch);c.strokeStyle='#cbd0c1';c.lineWidth=3;c.strokeRect(3,3,cw-6,ch-6);
    words(c,title,cw*.5,sub?40:ch*.51,sub?50:49,'#f0efe5',cw-26);
    if(sub)words(c,sub,cw*.5,92,26,'#e5e5d8',cw-26);
  });
  return plaque(g,V(x,y,z),w,h,material);
}
function disc(g,x,y,z,r,d,mat,n=32){
  return rod(g,V(x,y,z),V(x,y,z+d),r,r,mat,n);
}
function turned(g,p,profile,mat,n=36){
  const part=mesh(g,new T.LatheGeometry(profile.map(([radius,height])=>new T.Vector2(radius,height)),n),mat,p);
  part.rotation.x=Math.PI/2;return part;
}
function roundRectShape(w,h,r){
  const s=new T.Shape(),x=w/2,y=h/2;
  s.moveTo(-x+r,-y);s.lineTo(x-r,-y);s.quadraticCurveTo(x,-y,x,-y+r);s.lineTo(x,y-r);
  s.quadraticCurveTo(x,y,x-r,y);s.lineTo(-x+r,y);s.quadraticCurveTo(-x,y,-x,y-r);
  s.lineTo(-x,-y+r);s.quadraticCurveTo(-x,-y,-x+r,-y);s.closePath();return s;
}
function rim(g,p,w,h,r,border,depth,mat){
  const s=roundRectShape(w,h,r),hole=roundRectShape(w-border*2,h-border*2,Math.max(.08,r-border));
  s.holes.push(new T.Path(hole.getPoints(7).reverse()));
  return mesh(g,new T.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelThickness:.045,bevelSize:.045,bevelSegments:2,curveSegments:7}),mat,p);
}
function backplate(g,w,h,z){
  const panel=mesh(g,new T.ExtrudeGeometry(roundRectShape(w,h,Math.min(.46,h*.12)),
    {depth:.16,bevelSize:.055,bevelThickness:.055,bevelSegments:2,curveSegments:8}),pbr('brushed'),V(0,0,z-.20));
  for(const sx of [-1,1])for(const sy of [-1,1])countersunk(g,V(sx*(w*.5-.28),sy*(h*.5-.26),z+.030),Z,.145);
  return panel;
}
function power(g){
  const mat=pbr('black'),rubber=pbr('rubber'),z=-2.88;
  backplate(g,6.50,7.80,z);
  const base=V(0,-.71,z+.05);
  box(g,base.clone().add(V(0,0,.14)),[4.92,2.29,.24],mat);
  rim(g,base,5.40,2.84,.51,.29,.66,rubber);
  rim(g,base.clone().add(V(0,0,.12)),4.95,2.36,.35,.12,.43,mat);
  if(!contacts){contacts=pbr('brushed').clone();contacts.color.setHex(0xc79a58);contacts.metalness=.85;contacts.name='MS90362 copper contacts';}
  for(const row of [-1,1])for(let col=0;col<3;col++){
    const control=col===2,p=base.clone().add(V(control?1.51:-1.38+col*1.38,(control?.43:.60)*row,.27));
    const r=control?.145:.245,h=control?.43:.75;
    ring(g,p,r+.065,.065,Z,rubber);
    turned(g,p,[[r*1.05,0],[r*1.05,.17],[r*.9,.23],[r*.88,h-.07],[r*.72,h],[0,h]],contacts,20);
  }
  label(g,0,2.94,z+.075,5.87,.82,'EXTERNAL POWER');
  const pilotLamps=[];
  for(const [x,color,text] of [[-1.50,0xd99539,'CONNECTED'],[1.50,0xf0eee2,'NOT IN USE']]){
    ring(g,V(x,1.23,z+.17),.39,.076,Z,pbr('chrome'));
    const glass=lens(color).clone();
    pilotLamps.push(glass);
    turned(g,V(x,1.23,z+.05),[[.34,0],[.35,.14],[.32,.25],[.23,.32],[.04,.35],[0,.35]],glass,24);
    label(g,x,1.99,z+.075,2.72,.51,text);
  }
  label(g,0,-2.92,z+.075,4.93,.80,'115 V AC   400 Hz','GROUND SUPPLY');
  g.userData.powerReceptacle={type:'114AR / MS90362',powerContacts:4,controlContacts:2};
  g.apronSocket=base.clone().add(V(0,0,.70));
  g.apronLamps=pilotLamps;
}
function quickConnect(g,x,y,z,r,{cap=false,flapper=false}={}){
  const p=V(x,y,z),metal=pbr('brushed'),cast=pbr('cast'),rubber=pbr('rubber');
  // Turned outer wall, lip, internal seal groove and recessed check-valve seat.
  turned(g,p,[[r*.65,0],[r*1.25,0],[r*1.25,.22*r],[r*1.06,.30*r],[r*.99,.72*r],
    [r*1.08,.81*r],[r*1.08,1.01*r],[r*1.01,1.08*r],[r*.84,1.08*r],
    [r*.80,1.0*r],[r*.85,.88*r],[r*.80,.75*r],[r*.75,.23*r],[r*.65,.18*r],[r*.65,0]],metal);
  ring(g,p.clone().add(V(0,0,r*.91)),r*.827,.071*r,Z,rubber);
  disc(g,x,y,z+.15*r,r*.79,.065*r,rubber);
  for(let i=0;i<3;i++){
    const a=tau*i/3+.14,cs=Math.cos(a),sn=Math.sin(a);
    const ear=box(g,p.clone().add(V(1.10*r*cs,1.10*r*sn,.62*r)),[r*.34,r*.52,r*.32],cast);ear.rotation.z=a;
    const face=box(g,p.clone().add(V(1.10*r*cs,1.10*r*sn,.82*r)),[r*.36,r*.44,r*.09],metal);face.rotation.z=a;
  }
  if(flapper){
    const discFace=disc(g,x,y,z+.35*r,r*.735,.082*r,cast);discFace.rotation.x+=.045;
    rod(g,p.clone().add(V(-.76*r,.16*r,.52*r)),p.clone().add(V(.76*r,.16*r,.52*r)),r*.072,r*.072,metal,14);
    const turns=[];
    for(let j=0;j<=48;j++){
      const a=j*tau/8;turns.push(p.clone().add(V((-.27+j*.54/48)*r,(.16+.103*Math.cos(a))*r,(.52+.103*Math.sin(a))*r)));
    }
    pipe(g,turns,.027*r,pbr('black'));
    for(const s of [-1,1])rod(g,p.clone().add(V(s*.25*r,.23*r,.52*r)),p.clone().add(V(s*.28*r,(s>0?.54:-.28)*r,.46*r)),.036*r,.036*r,metal,8);
  }else{
    turned(g,p,[[.02*r,.25*r],[.58*r,.25*r],[.55*r,.37*r],[.38*r,.42*r],[0,.42*r]],cast,24);
  }
  if(cap){
    turned(g,p,[[.86*r,1.05*r],[1.04*r,1.07*r],[1.06*r,1.23*r],[.91*r,1.37*r],[.58*r,1.41*r],[.02,1.41*r]],rubber);
    pipe(g,[[-.60,0,1.38],[-.50,0,1.59],[0,0,1.65],[.50,0,1.59],[.60,0,1.38]].map(([a,b,c])=>p.clone().add(V(a*r,b*r,c*r))),.10*r,metal);
  }
}
function tether(g,coords,r){
  const pts=coords.map(p=>V(...p)),path=new T.CatmullRomCurve3(pts);
  chain(g,pts,Math.max(9,Math.round(path.getLength()/(r*1.36))),r);
  for(const p of [pts[0],pts.at(-1)]){ring(g,p,r*1.15,r*.20,Z,pbr('chrome'));bolt(g,p,Z,r*.55);}
}
function plumbing(g,id,depth,w,h){
  const metal=pbr('brushed'),cast=pbr('cast'),rubber=pbr('rubber');
  const z=1.10-depth;
  if(id==='conditioned-air'){
    // A roll-formed oval flange leads into an eccentric transition plenum.
    // Its mouth remains open, with the blanked end behind the first bend.
    const mount=-2.45;
    g.apronSocket=V(0,0,mount+.89);
    const collar=turned(g,V(0,0,mount),[[4.21,0],[4.53,.18],[4.65,.46],[4.60,.77],[4.31,.98],
      [4.06,.96],[3.89,.77],[3.73,-.28],[3.62,-.71]],metal,48);
    collar.scale.x=1.43;collar.scale.z=.90;
    const seal=ring(g,V(0,0,mount+.80),4.04,.18,Z,rubber);seal.scale.set(1.43,.90,1);
    const chamber=shapeGrid([12,48],(u,v)=>{
      const a=tau*v,r=3.62-1.50*u;
      return V(u*u*3.25+Math.cos(a)*1.43*r,Math.sin(a)*.90*r,-3.16-u*6.65);
    },true);
    mesh(g,chamber,cast);
    const end=disc(g,3.25,0,-9.94,2.12,.14,rubber,40);end.scale.set(1.43,1,.90);
    const skirt=shapeGrid([5,48],(u,v)=>{
      const a=tau*v;
      return V(Math.cos(a)*T.MathUtils.lerp(6.35,8.77,u),Math.sin(a)*T.MathUtils.lerp(3.79,6.37,u),
        T.MathUtils.lerp(mount+.12,-6.55,u));
    });
    mesh(g,skirt,metal);
    for(const s of [-1,1]){
      const x=s*6.46;box(g,V(x,0,mount+.24),[.67,2.23,.50],cast);
      rod(g,V(x,-.65,mount+.60),V(x,.65,mount+.60),.18,.18,metal);
    }
    label(g,0,5.20,-4.22,6.70,.77,'PRECONDITIONED AIR');
    return;
  }
  backplate(g,w-1.68,h-1.55,z);
  if(id==='pneumatic'){
    quickConnect(g,-1.02,-.05,z+.05,1.50,{flapper:true});
    label(g,-.3,2.46,z+.078,7.7,.82,'GROUND START AIR');
    const cap=V(3.62,-.37,z+.05);
    turned(g,cap,[[.10,0],[1.28,0],[1.36,.24],[1.25,.48],[.88,.61],[.02,.61]],cast);
    pipe(g,[cap.clone().add(V(-.64,0,.49)),cap.clone().add(V(-.38,0,.82)),cap.clone().add(V(.48,0,.81)),cap.clone().add(V(.68,0,.51))],.107,metal);
    tether(g,[[2.45,-.63,z+.39],[2.19,-1.61,z+.32],[.97,-1.91,z+.27],[.39,-1.28,z+.34]],.14);
    label(g,3.70,-2.40,z+.078,3.35,.59,'DUST CAP');
    g.userData.groundStartConnector={diameterInches:3,flapper:1,bayonetLugs:3};
  }else if(id==='potable-water'){
    quickConnect(g,-2.20,.42,z+.04,1.0);
    g.apronSocket=V(-2.20,.42,z+.04+1.08);
    const cap=V(-3.55,-1.70,z+.12);
    disc(g,cap.x,cap.y,cap.z,.70,.22,cast);
    box(g,cap.clone().add(V(0,0,.34)),[.90,.19,.15],metal);
    tether(g,[[-3.01,-1.32,z+.32],[-4.32,-1.03,z+.19],[-4.18,.11,z+.25],[-3.32,.43,z+.39]],.12);
    const spindle=V(1.75,.68,z+.06);disc(g,spindle.x,spindle.y,spindle.z,.62,.54,cast);
    box(g,spindle.clone().add(V(0,0,.62)),[2.79,.42,.30],pbr('blue')).rotation.z=.19;
    quickConnect(g,3.08,-1.34,z+.05,.45);label(g,3.00,-2.41,z+.08,2.67,.54,'DRAIN');
    label(g,1.64,2.12,z+.08,5.52,.80,'FILL / OVERFLOW');
    label(g,-1.65,-2.72,z+.08,4.21,.60,'POTABLE WATER');
  }else{
    quickConnect(g,-4.33,.33,z+.06,2,{cap:true});
    tether(g,[[-5.95,.99,z+2.51],[-7.37,.69,z+1.04],[-8.17,-1.55,z+.40],[-7.69,-2.54,z+.28]],.18);
    quickConnect(g,2.02,1.40,z+.05,.88,{cap:true});
    tether(g,[[2.78,1.12,z+1.12],[3.43,.90,z+.59],[3.83,.08,z+.36],[4.32,.43,z+.25]],.12);
    const valve=V(6.0,-.73,z+.05);disc(g,valve.x,valve.y,valve.z,.60,.27,cast);
    disc(g,valve.x,valve.y,valve.z+.26,.24,1.05,metal);
    rod(g,valve.clone().add(V(-1.48,0,1.32)),valve.clone().add(V(1.48,0,1.32)),.24,.24,pbr('black'));
    label(g,2.0,3.39,z+.08,3.45,.65,'RINSE');label(g,-4.53,-3.11,z+.08,5.18,.76,'WASTE DRAIN');
    label(g,5.96,-2.46,z+.08,4.38,.67,'PULL TO DRAIN');
  }
}
function closingPlate(points,n,depth,material,inward=false){
  const orig=points[0],axis=points.find(p=>p.distanceTo(orig)>.01).clone().sub(orig).normalize(),up=n.clone().cross(axis).normalize();
  const path=points.map(p=>new T.Vector2(p.clone().sub(orig).dot(axis),p.clone().sub(orig).dot(up)));
  const ix=T.ShapeUtils.triangulateShape(path,[]).flat();
  const geom=new T.BufferGeometry().setFromPoints(points.map(p=>p.clone().addScaledVector(n,-depth)));
  geom.setAttribute('uv',new T.Float32BufferAttribute(path.flatMap(p=>[p.x/12,p.y/12]),2));geom.setIndex(ix);geom.computeVertexNormals();
  if((V(0,0,0).fromBufferAttribute(geom.attributes.normal,ix[0]).dot(n)<0)!==inward){geom.setIndex(ix.reverse());geom.computeVertexNormals();}
  return new T.Mesh(geom,material);
}
export function fillServiceBay({id,inside,liner,links,leaf,skin,jaws,outline,n,w,h,depth,interiorFrame,at,spec,pivot,axis}){
  const primer=pbr('primer'),shell=id==='apu-inlet'||id==='outflow-valve',large=id.startsWith('pack-');
  const rack=new T.Group();rack.name=id+'-equipment';rack.applyMatrix4(interiorFrame);inside.add(rack);
  if(id!=='apu-inlet'&&id!=='conditioned-air')inside.add(closingPlate(outline,n,depth,shell?pbr('black'):large?primer:pbr('brushed')));
  if(!shell){
    formedPan(inside,outline,n,depth,large);
    liner.add(closingPlate(outline,n,.19,large?primer:pbr('brushed'),true));
    const [cx,cy]=spec.center,along=spec.hinge==='top'||spec.hinge==='bottom',s=spec.hinge==='top'||spec.hinge==='aft'?1:-1;
    const p=(u,v,d)=>at(cx+(along?v-.5:s*(.5-u))*w,cy+(along?s*(.5-u):v-.5)*h).addScaledVector(n,-d);
    const oval=id==='conditioned-air',edge=p(0,oval?.35:.18,0);
    const bondPin=pivot.clone().addScaledVector(axis,edge.sub(pivot).dot(axis));
    doorHardware(liner,p,along?h:w,along?w:h,{large,oval,bondPin});
    const ground=p(-.055,oval?.35:.18,1.05);
    bondingStrap(inside,[bondPin,p(-.043,oval?.35:.18,.40),ground],large?.48:.21);
    ring(inside,ground,.20,.06,n,bondingCopper());bolt(inside,ground,n,.12);
  }
  if(id==='external-power')power(rack);
  else if(large)buildPack(rack,spec.side);
  else if(id==='apu-inlet')links.userData.updatePose=apuInlet(rack,liner,links,leaf,interiorFrame,outline,n,skin,spec.outline);
  else if(id==='outflow-valve'){
    for(const jaw of jaws){
      jaw.returnShell=panelReturn(jaw.node,jaw.jaw,n.clone().multiplyScalar(-.10));
      jaw.returnShell.visible=inside.visible;
    }
    for(const s of [-1,1])box(rack,V(0,s*h*.41,-depth*.94),[w*.79,.30,.45],pbr('brushed'));
    rod(rack,V(0,-h*.47,-depth*.94),V(0,h*.47,-depth*.94),.32,.32,pbr('brushed'));
  }else plumbing(rack,id,depth,w,h);
  batchStatic(rack);batchStatic(liner);batchStatic(inside);
  return links?[inside,liner,links]:[inside,liner];
}
