import * as T from 'three';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';
import {addNacelleExterior} from './exterior.js';
import {cutWells} from './wheel-wells.js';
import {batchStatic} from './landing-gear.js';
let hardware, loadingHardware, requestHardware;
export function installMaintenanceHardware(module){hardware=module;return module;}
export function configureMaintenanceLoader(load){requestHardware=load;}
function loadHardware(){
  if(hardware)return Promise.resolve(hardware);
  if(requestHardware)return requestHardware();
  return loadingHardware??=import('./maintenance-hardware.js').then(installMaintenanceHardware).catch(error=>{loadingHardware=null;throw error;});
}
export function prepareServiceHardware(build){
  return hardware ? build(hardware) : loadHardware().then(build);
}
import {travel} from './motion.js';
import {pbr} from './surface-finishes.js';
import {oilWindow,splitWindow,surfaceLocator,accessLid,fanFittings,inletFittings,nacelleLegends,latchNumbers} from './nacelle-exterior-panels.js';

// CAD inches. Longitudinal and span positions read against the scale in
// Boeing D6-58325-7 Rev C §5.4.4 p.5-22 (plain-tip 737-800); heights follow
// the model skin. The aft-body socket C completes the three principal jacks.
export const serviceLocations={
  'external-power':[34,795,-38],pneumatic:[548,750,-36],'conditioned-air':[595,745,0],
  'pressure-refuel':[687,807,-303],'potable-water':[1133,769,-13],'lavatory-service':[1068,764,28],
  'jack-left':[663,786,125],'jack-right':[663,786,-125],'jack-aft':[1265,799,0]
};
const V=(x,y,z)=>new T.Vector3(x,y,z),tau=Math.PI*2;
const mat=(color,metalness=0,roughness=.52)=>new T.MeshStandardMaterial({color,metalness,roughness,side:T.FrontSide});
const aluminium=mat(0xb1b5b3,.63),dark=mat(0x303638,.19),titanium=mat(0x827f70,.58),
  primer=mat(0xa5a27c,.26),ochre=mat(0xd0b375,.39),silver=mat(0xc4c9c9,.74,.32),
  rubber=mat(0x383737),red=mat(0xc72725),white=mat(0xe7e6dd),yellow=mat(0xdab442),olive=mat(0x756f51,.26);
function group(parent,name,id){
  const g=new T.Group();g.name=name;if(id)g.userData.inspectId=id;parent.add(g);return g;
}
function mesh(parent,geo,material,position){
  const m=new T.Mesh(geo,material);parent.add(m);if(position)m.position.copy(position);return m;
}
function box(p,pos,size,m){return mesh(p,new T.BoxGeometry(...size),m,pos)}
function rod(p,a,b,r1,r2,m,n=14){
  const d=b.clone().sub(a),o=mesh(p,new T.CylinderGeometry(r2,r1,d.length(),n),m,a.clone().lerp(b,.5));
  o.quaternion.setFromUnitVectors(V(0,1,0),d.normalize());return o;
}
function shapeGrid(samples,fn,reverse=false){
  const [nx,ny]=samples,p=[],uv=[],ix=[];
  for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
    p.push(...fn(i/nx,j/ny).toArray());uv.push(i/nx,j/ny);
    if(i&&j){const k=j*(nx+1)+i;ix.push(k-nx-2,k-nx-1,k,k-nx-2,k,k-1);}
  }
  if(reverse)ix.reverse();
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();return g;
}
const buildListeners = new WeakMap();
function built(branch){
  branch.updateWorldMatrix(true,true);
  for(let parent=branch;parent;parent=parent.parent){
    const listeners=buildListeners.get(parent);
    if(listeners)return Promise.all([...listeners].map(listener=>listener(branch)));
  }
}
function once(build){
  let complete=false,result;
  return ()=>{if(!complete){result=build();complete=true;}return result;};
}
const plates=new Map();
function artwork(key,w,h,draw){
  if(plates.has(key))return plates.get(key);
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d');draw(ctx,w,h);
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  const material=new T.MeshStandardMaterial({map,metalness:.25,roughness:.49,side:T.FrontSide});
  material.name=key;material.userData.skyReflection=.55;
  plates.set(key,material);return material;
}
function words(c,label,x,y,size,color='#f1f1e8',width=500){
  c.font='bold '+size+'px Arial';c.fillStyle=color;c.textAlign='center';c.textBaseline='middle';
  c.fillText(label,x,y,width);
}
function labelPlate(text,sub){
  return artwork(text,256,128,(c,w,h)=>{
    c.fillStyle='#272c2c';c.fillRect(0,0,w,h);c.strokeStyle='#babcb5';c.lineWidth=3;c.strokeRect(4,4,w-8,h-8);
    words(c,text,w/2,45,34,'#f0ede1',226);words(c,sub,w/2,90,22,'#d9d9cf',227);
  });
}
function plaque(parent,pos,w,h,material,xdir=V(1,0,0),ydir=V(0,1,0)){
  const n=xdir.clone().cross(ydir),m=mesh(parent,new T.PlaneGeometry(w,h),material,pos);
  m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(xdir,ydir,n));return m;
}
function pipe(p,pts,r,finish){
  const points=pts.map(v=>v.isVector3?v:V(...v));
  return mesh(p,new T.TubeGeometry(new T.CatmullRomCurve3(points),Math.max(8,points.length*4),r,8,false),finish);
}
function ring(p,at,r,t,normal,finish){
  const o=mesh(p,new T.TorusGeometry(r,t,6,32),finish,at);
  o.quaternion.setFromUnitVectors(V(0,0,1),normal.clone().normalize());return o;
}
function bolt(p,at,n,r=.31){
  const axis=n.clone().normalize();
  rod(p,at,at.clone().addScaledVector(axis,r*.20),r*1.25,r*1.25,pbr('brushed'),12);
  rod(p,at.clone().addScaledVector(axis,r*.18),at.clone().addScaledVector(axis,r*.9),r,r,pbr('chrome'),6);
}
function chain(p,points,segments,r){
  const path=new T.CatmullRomCurve3(points);
  for(let i=0;i<segments;i++){
    const u=i/(segments-1),o=ring(p,path.getPoint(u),r,.10*r,V(0,0,1),pbr('chrome'));
    const dir=path.getTangent(u).normalize(),out=Math.abs(dir.z)>.9?V(0,1,0):V(0,0,1);
    const across=out.clone().cross(dir).normalize();
    o.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(dir,across,dir.clone().cross(across)));
    if(i%2)o.rotateX(1.14);
    o.scale.set(1,.56,1);
  }
}
function jackSocket(parent,id,x,z,y){
  const g=group(parent,id,id),p=V(x,y,z),up=V(0,-1,0);
  rod(g,p,p.clone().addScaledVector(up,.25),2.7,2.7,aluminium,28);
  rod(g,p.clone().addScaledVector(up,.24),p.clone().addScaledVector(up,.42),1.18,.94,dark,24);
  const ring=mesh(g,new T.TorusGeometry(2.04,.14,6,32),yellow,p.clone().addScaledVector(up,.27));ring.rotation.x=Math.PI/2;
  batchStatic(g);
}
export function addAftJack(parent,lowerHull){
  const [x,,z]=serviceLocations['jack-aft'];jackSocket(parent,'jack-aft',x,z,lowerHull(x,z)-.02);
}
export function addWingServiceHardware(parent,sign,point,wingPaint,register){
  const surface=(x,z,upper=false)=>{
    const s=Math.abs(z),le=point(s,0,sign,upper),te=point(s,1,sign,upper);
    return point(s,(x-le.x)/(te.x-le.x),sign,upper);
  };
  const key=sign>0?'jack-left':'jack-right',[jx,,jz]=serviceLocations[key];
  jackSocket(parent,key,jx,jz,surface(jx,jz).y-.04);
  if(sign>0)return;
  const [x,,z]=serviceLocations['pressure-refuel'],width=18,span=26;
  const g=group(parent,'pressure-refuel','pressure-refuel'),floor=(xx,zz)=>surface(xx,zz).y;
  const extent=[x-width/2,x+width/2,z-span/2,z+span/2];
  const [xl,xh,zl,zh]=extent,strip={bounds:extent,planes:[[1,0,-xl],[-1,0,xh],[0,1,-zl],[0,-1,zh]]};
  const wing=parent.getObjectByName('fixed-wing-skin'),surrounding=[];
  parent.traverse(o=>{
    if(!o.isMesh||!o.geometry.index||(o.parent!==wing&&!o.userData.decal))return;
    const geom=o.geometry;geom.computeBoundingBox();
    const b=geom.boundingBox;if(b.max.x<xl||b.min.x>xh||b.max.z<zl||b.min.z>zh)return;
    const p=geom.attributes.position;
    if(o.parent===wing)surrounding.push(o);
    cutWells(geom,(a,b,c)=>{
      // Independently lofted wing strips carry a vertical closing face at each
      // span station. One such internal face crosses the MAIN 1 display.
      const minZ=Math.min(p.getZ(a),p.getZ(b),p.getZ(c)),maxZ=Math.max(p.getZ(a),p.getZ(b),p.getZ(c));
      if(maxZ-minZ<.0001&&minZ>zl&&maxZ<zh)return true;
      return [a,b,c].every(i=>p.getY(i)<surface(p.getX(i),p.getZ(i),true).y-.40);
    },[{bounds:extent,strips:[strip]}]);
  });
  const at=(u,v,h=0)=>{const xx=xl+u*width,zz=zl+v*span;return V(xx,floor(xx,zz)+h,zz)};
  const depth=5.6;
  const interior=group(g,'refuel-recess'),lamps=[];
  const buildInterior=once(()=>{
    hardware.fillFuelBay(interior,at,depth,lamps);
    return built(interior);
  });
  const hinge=at(0,.5,-.11),leaf=group(g,'refuel-access-door');
  leaf.position.copy(hinge);
  const doorPoint=(u,v,h)=>at(.005+.99*u,.005+.99*v,h).sub(hinge);
  const skin=mesh(leaf,shapeGrid([5,8],(u,v)=>doorPoint(u,v,-.095)),wingPaint);
  skin.name='refuel-wing-skin';skin.userData.inspectId='pressure-refuel';
  const liner=group(leaf,'refuel-door-liner');
  const buildLiner=once(()=>{
    const pin=at(0,.5,-.11),dir=at(0,1).sub(at(0,0)).normalize();
    const bondPin=dir.clone().multiplyScalar(at(0,.18,-.11).sub(pin).dot(dir));
    hardware.fillFuelDoor(liner,doorPoint,bondPin);
    return built(liner);
  });
  for(const k of [0,1]){
    mesh(leaf,shapeGrid([7,1],(v,h)=>doorPoint(k,v,-.095+h*.335),k===1),titanium);
    mesh(leaf,shapeGrid([5,1],(u,h)=>doorPoint(u,k,-.095+h*.335),k===0),titanium);
  }
  for(const v of [.20,.8])box(leaf,doorPoint(.89,v,-.17),[1.5,.16,2.8],titanium);
  const axis=at(0,1).sub(at(0,0)).normalize();
  leaf.userData.dynamicTransform=true;
  const door=travel(0,.45);
  function pose(){
    const p=door.value;
    leaf.quaternion.setFromAxisAngle(axis,-1.59*p);interior.visible=liner.visible=p>0;
    if(!g.apronFuelActive)for(const lens of lamps)lens.emissiveIntensity=.86*p;
    leaf.userData.openFraction=p;
  }
  g.userData.prepare=g.userData.ensure=()=>prepareServiceHardware(()=>Promise.all([buildInterior(),buildLiner()]));
  g.userData.open=(on,instant=true)=>{
    const ready=on&&g.userData.ensure();
    door.set(Number(on),instant);pose();
    if(ready?.then)return ready.then(pose);
  };
  g.userData.motion=door;
  g.userData.advance=(dt,instant)=>{const changed=door.step(dt,instant);if(changed)pose();return changed;};
  g.userData.open(false);
  const perimeter=[[0,0],[1,0],[1,1],[0,1]];
  const outline=[];
  for(let i=0;i<4;i++){
    const a=perimeter[i],b=perimeter[(i+1)%4];
    for(let j=0;j<8;j++)outline.push(doorPoint(a[0]+(b[0]-a[0])*j/8,a[1]+(b[1]-a[1])*j/8,-.095));
  }
  register?.({id:'pressure-refuel',label:'右翼压力加油盖板',en:'Pressure refueling access door',region:'wing',leaf,skin,
    frame:g,outline,frameOutline:outline.map(p=>p.clone().add(hinge)),surrounding,
    fixedInterferenceMeshes:()=>[interior],
    read:()=>door.value,target:()=>door.target,command:g.userData.open});
}

// Two upward-swinging fan doors, forward of the translating sleeves. Angles in
// the cross section are measured from the outboard horizontal towards the top.
export function buildFanCowls(parent,sign,outerSection,paint,fanCowl,shroudJoin){
  // The moving skin, its folded return and the liner stop short of the
  // stationary torque-box face. Both adjacent service hinges can now swing
  // independently without their oblique edge lips scissoring into each other.
  const first=493,seam=544,last=seam-.070,midZ=191.5*sign,cy=758.5,rows=new Map();
  const at=(x,a)=>{
    if(!rows.has(x))rows.set(x,outerSection(x));
    const row=rows.get(x),n=row.length-1,t=T.MathUtils.euclideanModulo(a/tau,1)*n,j=Math.floor(t);
    return row[j].clone().lerp(row[j+1],t-j);
  };
  const uv=x=>(x-466.8)/(609.3-466.8);
  const curved=(p,x0,x1,a0,a1,nx,na,matchRim=false)=>{
    const angles=matchRim?[a0,...Array.from({length:shroudJoin.length},(_,i)=>i*tau/(shroudJoin.length-1))
      .filter(a=>a>a0+1e-6&&a<a1-1e-6),a1]:Array.from({length:na+1},(_,j)=>a0+(a1-a0)*j/na);
    const grid=Array.from({length:nx+1},(_,i)=>angles.map(a=>at(x0+(x1-x0)*i/nx,a)));
    const [skin]=fanCowl(grid,null,paint,uv(x0),uv(x1),a0/tau,a1/tau);
    if(matchRim)for(let i=0;i<grid.length;i++)angles.forEach((a,j)=>skin.geometry.attributes.uv.setY(i*angles.length+j,a/tau));
    p.add(skin);return skin;
  };
  const inletSkin=curved(parent,466.8,first,0,tau,7,shroudJoin.length-1);
  const surface=surfaceLocator(at,sign),serviceDoors=[];
  inletFittings(parent,sign,surface);
  for(const lateral of [1,-1])nacelleLegends(parent,lateral,surface,[[484,774,'GSE',2.4]]);
  // A stationary upper bridge surrounds the pylon. Place both longitudinal
  // hinge axes along its shoulders, outside the pylon/leading-edge envelope.
  const shoulder=68*Math.PI/180;
  const bridgeSkin=curved(parent,first,seam,shoulder,Math.PI-shoulder,8,14);
  // Narrow paint returns permanently back the visible joints, including
  // before the service bay is built. Preserve the outer normals/UV charts.
  const wall=(x,a,d)=>at(x,a).add(V(0,-d*Math.sin(a),-sign*d*Math.cos(a)));
  function withReturns(skin,strips){
    const parts=[...strips,skin.geometry];skin.geometry=mergeGeometries(parts);
    for(const part of parts)part.dispose();
  }
  const returns=(nx,ny,point,reverse,map)=>{
    const geo=shapeGrid([nx,ny],point,reverse),tex=geo.attributes.uv;
    for(let i=0;i<tex.count;i++)tex.setXY(i,...map(tex.getX(i),tex.getY(i)));
    return geo;
  };
  withReturns(inletSkin,[returns(1,shroudJoin.length-1,(u,v)=>wall(first+.60*u,tau*v,.80*u),
    sign<0,(_,v)=>[uv(first),v])]);
  withReturns(bridgeSkin,[shoulder,Math.PI-shoulder].map((a,i)=>{
    const side=i===0?-1:1;
    return returns(8,1,(u,v)=>wall(first+(seam-first)*u,a+side*.016*v,.95*v),
      i===0?sign>0:sign<0,(u,v)=>[uv(first+(seam-first)*u),(a+side*.016*v)/tau]);
  }));
  const accessories=group(parent,'fan-accessory-bay'),leaves=[],struts=[],steps=[],prepareDoors=[];
  const instruments=group(accessories,'fan-case-accessories');instruments.visible=false;
  const local=(x,ang,r)=>V(x,cy+r*Math.sin(ang),midZ+r*Math.cos(ang));
  const stages=[];
  function staging(target){
    const stage=new T.Group();stage.name=target.name;
    stages.push([stage,target]);return stage;
  }
  const instrumentStage=staging(instruments),timing={linersMs:0,attachmentsMs:0,registerMs:0,shaderMs:0};
  let build,pending,complete=false,prepared=false,mounted=false,warmDetached;
  function mount(){
    if(mounted)return;
    const start=performance.now();mounted=true;
    for(const [stage,target] of stages){
      target.add(...stage.children.slice());built(target);
    }
    instruments.visible=true;timing.registerMs+=performance.now()-start;
  }
  function buildSlice(){
    if(complete)return true;
    const start=performance.now();
    build??=hardware.fillFanBay(instrumentStage,first,last,local,{at,shroudJoin,sign,seam,shoulder});
    complete=build.next().done;
    timing.attachmentsMs+=performance.now()-start;return complete;
  }
  function buildAccessories(){while(!buildSlice()){}}
  function prepare(){
    if(prepared)return Promise.resolve();
    return pending??=(async()=>{
      // Give the initial camera/unlatch frame a chance to present. Yield to
      // input and paint between CPU-heavy components without forcing an entire
      // software-rendered frame for each small bracket.
      await yieldWork();
      for(const buildDoor of prepareDoors){buildDoor();await yieldWork();}
      let start=performance.now();
      while(!buildSlice()){
        if(performance.now()-start>8){await yieldWork();start=performance.now();}
      }
      const t=performance.now();
      if(!mounted)await Promise.all(stages.map(([stage])=>warmDetached?.(stage)));
      timing.shaderMs=performance.now()-t;prepared=true;
      if(lift.target||serviceDoors.some(d=>d.aperture>0))mount();
    })().finally(()=>{pending=null;});
  }
  const bodies=[];
  // Door skins have a narrow assembly joint; the inward returns behind it
  // are joggled away from the inlet seal and from the fixed crown shoulders.
  const front=first+.070,doorShoulder=shoulder-.0015;
  for(const outward of [1,-1]){
    const sideZ=outward*sign,edge=outward===1?doorShoulder:Math.PI-doorShoulder;
    // The straight hinge pin sits on knuckles above the curved skins.
    const knuckle=V(0,.95*Math.sin(edge),sideZ*.95*Math.abs(Math.cos(edge)));
    const fore=at(front,edge).add(knuckle),aft=at(last,edge).add(knuckle),axis=aft.clone().sub(fore).normalize();
    const leaf=group(parent,'fan-cowl-door','fan-cowl'),body=group(leaf,'fan-cowl-moving-skin');
    leaf.userData.dynamicTransform=true;leaf.position.copy(fore);body.position.copy(fore).negate();leaves.push(leaf);bodies.push(body);
    const lower=outward===1?-Math.PI/2:1.5*Math.PI;
    leaf.userData.panelOutline=[];
    for(const [count,start,end,thetas] of [[32,edge,lower,true],[12,front,last,false],
      [32,lower,edge,true],[12,last,front,false]]){
      const segment=leaf.userData.panelOutline.length;
      for(let k=0;k<count;k++){
        const t=start+(end-start)*k/count;
        const p=thetas?at(segment===0?front:last,t):at(t,segment===32?lower:edge);
        leaf.userData.panelOutline.push(p.sub(fore));
      }
    }
    const intervals=outward===1?[[0,doorShoulder],[1.5*Math.PI,tau]]:[[Math.PI-doorShoulder,1.5*Math.PI]];
    const inner=(x,a)=>{
      const fromHinge=Math.min(Math.abs(a-edge),tau-Math.abs(a-edge));
      const relief=Math.max(0,1-fromHinge/.22),forward=Math.max(0,1-(x-front)/7);
      const aftRelief=Math.max(0,1-(last-x)/6);
      const p=at(x+1.14*forward-.95*aftRelief,a-outward*.055*relief);
      p.y=cy+.979*(p.y-cy);p.z=midZ+.979*(p.z-midZ);return p;
    };
    const innerTarget=group(body,'cowl-door-inside'),inside=staging(innerTarget);
    const pieces=[],surrounding=[];
    for(const [a,b] of intervals){
      const skin=curved(body,front,last,a,b,9,0,true);
      if(sideZ<0){
        const patch=splitWindow(skin,oilWindow,sign);if(patch){pieces.push(patch);surrounding.push(skin);}
      }
    }
    fanFittings(body,sign,sideZ,at,surface);
    nacelleLegends(body,sideZ,surface,sideZ<0?[[520,764,'ENGINE OIL',7.8],[532.5,750,'KEEP CLEAR',3.7],
      [536.3,775,'CAUTION',3.5],[501,782,'NO STEP',3.9]]:[[515,744,'STARTER OVERRIDE ACCESS HOLE',10.4],
      [522,742,'IDG',2],[530,774,'NO HANDHOLD',5.5],[501,782,'NO STEP',3.9]]);
    if(pieces.length){
      const door=accessLid(body,'oil-access-'+(sign===1?'left':'right'),oilWindow,surface,pieces,paint);
      door.surrounding=surrounding;
      door.ensure=()=>prepareServiceHardware(()=>prepare());
      door.changed=p=>{door.aperture=p;if(p>0&&prepared)mount();accessories.visible=p>0||lift.value>.12;};
      serviceDoors.push(door);
    }
    const buildInside=once(()=>{
      for(const [a,b] of intervals){
        const n=Math.ceil((b-a)/tau*160);
        const liner=mesh(inside,shapeGrid([14,n],(u,v)=>inner(front+(last-front)*u,a+(b-a)*v),sign>0),pbr('primer'));
        if(sideZ<0)splitWindow(liner,oilWindow,sign)?.dispose();
        for(const x of [front,last])mesh(inside,shapeGrid([n,1],(t,u)=>at(x,a+(b-a)*t).lerp(inner(x,a+(b-a)*t),u),(x===front)!==(sign===1)),pbr('brushed'));
        for(const x of [front+2.1,front+15.5,front+37.8,last-2.05]){
          mesh(inside,shapeGrid([n,4],(t,u)=>{
            const p=inner(x-.6+u*1.2,a+(b-a)*t),k=1-.012*Math.sin(Math.PI*u);
            p.y=cy+(p.y-cy)*k;p.z=midZ+(p.z-midZ)*k;return p;
          },sign<0),pbr('primer'));
          const bolts=Math.max(3,Math.ceil((b-a)*5.6));
          for(let j=0;j<bolts;j++){
            const angle=a+(b-a)*(j+.5)/bolts,normal=V(0,-Math.sin(angle),-sign*Math.cos(angle));
            bolt(inside,inner(x,angle).addScaledVector(normal,.58),normal,.19);
          }
        }
        for(let i=1;i<=3;i++){
          const angle=a+(b-a)*i/4;
          if(sideZ<0&&inner(520,angle).y>oilWindow.y0-1&&inner(520,angle).y<oilWindow.y1+1)continue;
          const pts=Array.from({length:7},(_,k)=>inner(front+.95+(last-front-1.9)*k/6,angle));
          pipe(inside,pts,.39,pbr('primer'));
        }
      }
      for(const a of [edge,1.5*Math.PI])mesh(inside,shapeGrid([18,1],(t,u)=>at(front+(last-front)*t,a).lerp(inner(front+(last-front)*t,a),u),sign!==(a===edge?outward:-outward)),pbr('brushed'));
      batchStatic(inside);
    });
    let locks,telltales;
    if(outward===1){
      latchNumbers(body,at,sign);
      locks=group(body,'hartwell-latch-row','fan-cowl');
      telltales=group(body,'unlatched-red-telltales');telltales.visible=false;
      for(const x of [507,520,534]){
        const center=at(x,1.5*Math.PI).add(V(0,-.22,sideZ*.44));
        box(locks,center.clone().add(V(0,-.085,sideZ*.24)),[2.74,.17,2.08],rubber);
        box(telltales,center.clone().add(V(.53,-.52,sideZ*.14)),[.25,.13,.88],red);
        for(const dx of [-.64,.64]){
          rod(locks,center.clone().add(V(dx,-.20,-sideZ*.97)),center.clone().add(V(dx,-.19,sideZ*.93)),
            .19,.19,pbr('brushed'),12);
        }
        const base=center.clone().add(V(0,-.35,-sideZ*1.02));
        rod(locks,base.clone().add(V(-.88,0,0)),base.clone().add(V(.88,0,0)),.22,.22,pbr('chrome'),12);
        box(locks,center.clone().add(V(0,-.28,sideZ*.14)),[.81,.27,1.72],pbr('brushed'));
      }
      batchStatic(locks);batchStatic(telltales);
      const latchAxis=at(520,1.5*Math.PI);
      locks.position.copy(latchAxis);locks.userData.dynamicTransform=true;
      for(const piece of locks.children)piece.position.sub(latchAxis);
    }
    const strut=group(accessories,'hold-open-strut','hold-open-strut');struts.push(strut);
    const strutStage=staging(strut);
    // The support spans from a stationary case lug to a lug on this door.
    const rigidEnd=V(530,cy+10,midZ+sideZ*31.3);
    const movingEnd=inner(530,outward===1?-.05:Math.PI+.05);
    let shaft,barrel,ends;
    const buildStrut=once(()=>{
      shaft=mesh(strutStage,new T.CylinderGeometry(.28,.28,1,14),pbr('chrome'));
      barrel=mesh(strutStage,new T.CylinderGeometry(.54,.54,1,16),pbr('black'));
      ends=[rigidEnd,movingEnd].map(()=>{
        const lug=group(strutStage,'strut-eye');
        const pinAxis=V(1,0,0);
        for(const xx of [-.39,.39]){
          ring(lug,V(xx,0,0),.51,.18,pinAxis,pbr('cast'));
        }
        rod(lug,V(-.72,0,0),V(.72,0,0),.27,.27,pbr('chrome'),10);
        batchStatic(lug);return lug;
      });
      for(const moving of [shaft,barrel,...ends])moving.userData.dynamicTransform=true;

    });
    prepareDoors.push(once(()=>{const t=performance.now();buildInside();buildStrut();timing.linersMs+=performance.now()-t;}));
    function segment(obj,a,b){
      const d=direction.subVectors(b,a);obj.position.copy(a).lerp(b,.5);obj.scale.y=d.length();obj.quaternion.setFromUnitVectors(up,d.normalize());
    }
    const direction=V(0,0,0),up=V(0,1,0),tip=V(0,0,0),middle=V(0,0,0);
    steps.push((angle,open,latch,presentation)=>{
      if(locks){locks.rotation.x=sideZ*.30*latch;telltales.visible=latch>.08;}
      leaf.quaternion.setFromAxisAngle(axis,-sideZ*angle);
      innerTarget.visible=open||angle>0;strut.visible=open;
      if(!open)return;

      if(!shaft)return;
      tip.copy(movingEnd).sub(fore).applyQuaternion(leaf.quaternion).add(fore);middle.copy(rigidEnd).lerp(tip,.54);
      segment(barrel,rigidEnd,middle);segment(shaft,middle,tip);
      ends[0].position.copy(rigidEnd);ends[1].position.copy(tip);
    });
  }
  addNacelleExterior(bodies[1],sign,outerSection,bodies[0]);
  const lift=travel(0,.75),fault=travel(0,.23);
  let commandAt=0,betweenSeconds=0;
  let evaluatedBetweenFrames=false;
  function pose(presentation=true){
    const p=lift.value,ajar=fault.value;
    const progress=Math.max(0,(p-.12)/.88)+Math.sin(Math.min(p/.12,1)*Math.PI/2)*.018*(1-p),unlock=Math.min(1,Math.max(p/.12,ajar));
    accessories.visible=progress>0||serviceDoors.some(d=>d.aperture>0);
    for(let i=0;i<steps.length;i++){
      const angle=T.MathUtils.degToRad(i===0?67:54)*progress+(i===0?.064*ajar*(1-progress):0);
      steps[i](angle,progress>0,unlock,presentation);leaves[i].userData.openFraction=p;
    }
  }
  function ensure(){
    if(!prepared){buildAccessories();for(const buildDoor of prepareDoors)buildDoor();prepared=true;}
    mount();
  }
  function set(open,ajar=false,instant=true){
    if(open&&(instant||prepared))ensure();
    if(!instant&&lift.target!==Number(open)){betweenSeconds=0;commandAt=performance.now();lift.set(Number(open),false);lift.step(0,false);}
    lift.set(Number(open),instant);fault.set(Number(ajar),instant);pose();
    if(open&&!instant&&!prepared){
      afterReleaseFrame().then(()=>{if(lift.target)return hardware?prepare():loadHardware().then(prepare);});
    }
  }
  function advance(dt,instant,presentation=true,frameTime){
    // Pause the original trajectory at the small loading aperture if needed.
    // Once the bay is ready, continue from the same position and velocity.
    const waiting=!instant&&lift.target===1&&!prepared&&lift.value>=.24;
    let a=false;
    if(!waiting&&commandAt&&!instant&&frameTime!==undefined){
      // Include timer samples since the prior presented pose. Two timers plus
      // a busy render must share one travel budget instead of adding three.
      const elapsed=Math.max(0,Math.min(.07,.085-betweenSeconds,(frameTime-commandAt)/1000));
      if(!presentation)betweenSeconds+=elapsed;
      commandAt=lift.moving?frameTime:0;
      for(let time=elapsed;time>.00001;time-=1/30)a=lift.step(Math.min(time,1/30),false)||a;
    }else if(!waiting)a=lift.step(dt,instant);
    if(presentation)betweenSeconds=0;
    const b=fault.step(dt,instant);
    if(a||b||presentation&&evaluatedBetweenFrames)pose(presentation);
    evaluatedBetweenFrames=!presentation&&(evaluatedBetweenFrames||a||b);
    return a||b;
  }
  set(false);return {set,advance,lift,fault,leaves,struts,accessories,ensure,prepare,serviceDoors,timing,
    get prepared(){return prepared;},setWarmup(fn){warmDetached=fn;}};
}

let finishPresentation,releasePending;
// The animation and inspector request the same maintenance pack. Let the
// renderer submit the visible release pose, then wait for GPU completion
// without blocking input, rendering or the browser's compositor.
export function afterReleaseFrame(){
  return releasePending??=new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    .then(()=>finishPresentation?.()).finally(()=>{releasePending=null;});
}
const yieldWork=()=>globalThis.scheduler?.yield?globalThis.scheduler.yield():new Promise(resolve=>setTimeout(resolve,0));
const defaultState=()=>({chocks:false,cones:false,downlockPins:false,bypassPin:false,
  pitotCovers:false,lights:false,cowlSide:0,coreCowlSide:0,cowlSides:[],coreCowlSides:[],fuelOpen:false,faults:[]});
export function buildMaintenanceProps(root){
  const state=defaultState(),all=[];root.traverse(o=>all.push(o));
  let ground;
  const getGround=()=>ground??=hardware.buildGroundGearProps(root,built);
  let instant=()=>true;
  const onClosed=new Set();
  const openCowls=()=>cowlAssemblies.some(e=>e.userData.fanCowls.lift.value>0||e.userData.coreCowls.lift.value>0);
  const listeners=new Set();buildListeners.set(root,listeners);
  const wear=[],brakeGuides=[];
  for(const mount of all.filter(o=>o.userData.part==='gear')){
    const leg=mount.children[0];
    if(leg.position.z>=0)continue;
    for(const o of leg.children){
      if(o.position.z>0)continue;
      if(o.name==='brake-wear-pin')wear.push(o);
      if(o.name==='brake-wear-guide')brakeGuides.push(o);
    }
  }
  const lamps=all.filter(o=>['dorsal-beacon','ventral-beacon','wingtip-white-strobe','tail-position-strobe'].includes(o.name));
  const names={'dorsal-beacon':'beacon','ventral-beacon':'beacon','wingtip-clear-cover':'nav-light','wingtip-navigation':'nav-light',
    'tail-position-strobe':'strobe','wingtip-white-strobe':'strobe'};
  for(const m of all){if(names[m.name])m.userData.inspectId=names[m.name];}
  const cowlAssemblies=all.filter(o=>o.userData.fanCowls),fuel=all.find(o=>o.name==='pressure-refuel'),
    skid=all.find(o=>o.name==='tail-skid'),green=all.find(o=>o.name==='skid-green-band'),
    wick=all.find(o=>o.userData.missingWick),socket=all.find(o=>o.name==='wick-socket');
  cowlAssemblies.forEach(engine=>engine.userData.coreCowls.notify(built));
  function ensure(id,side){
    if(id==='pressure-refuel')fuel?.userData.ensure();
    else if(id==='core-cowl')return cowlAssemblies.find(e=>e.userData.engineSide===(side||1))?.userData.coreCowls.ensure();
    else if(['agb','oil-tank','idg','fan-case','hold-open-strut'].includes(id)){
      const engine=cowlAssemblies.find(e=>e.userData.engineSide===(side||state.cowlSide||1));
      engine?.userData.fanCowls.ensure();
    }else if(hardware)getGround().ensure(id);
  }
  async function prepare(id,side=1){
    if(id==='core-cowl')return ensure(id,side);
    if(!hardware)await loadHardware();
    if(['fan-cowl','agb','oil-tank','idg','fan-case','hold-open-strut'].includes(id)){
      const mount=cowlAssemblies.find(o=>o.userData.engineSide===side);
      await mount?.userData.fanCowls.prepare();
    }else if(id==='pressure-refuel'){await yieldWork();await fuel?.userData.prepare();}
    else ensure(id,side);
  }
  function target(o,id,active){
    if(!o)return;
    if(active)o.userData.trainingFault=id;else delete o.userData.trainingFault;
  }
  function apply(patch={},force=false){
    const snap=force||instant();
    Object.assign(state,patch);
    for(const [key,many] of [['cowlSide','cowlSides'],['coreCowlSide','coreCowlSides']]){
      if(many in patch)state[many]=[...new Set(patch[many])].filter(s=>s===1||s===-1);
      else if(key in patch)state[many]=[-1,1].includes(patch[key])?[patch[key]]:[];
      state[key]=state[many].at(-1)||0;
    }
    state.faults=[...new Set(state.faults||[])];
    const has=id=>state.faults.includes(id);
    if(state.chocks)getGround().ensure('wheel-chocks');
    if(state.cones)getGround().ensure('safety-cones');
    if(state.downlockPins)getGround().ensure('downlock-pin');
    if(state.bypassPin||has('steering-bypass-pin'))getGround().ensure('steering-bypass-pin');
    if(state.pitotCovers||has('pitot-cover'))getGround().ensure('pitot-cover');
    const {chock,cone,covers=[],downlocks=[],bypass}=ground||{};
    const faultCover=covers.find(o=>o.parent.userData.side===1);
    if(chock)ground.set(chock,!!state.chocks,snap);
    if(cone)ground.set(cone,!!state.cones,snap);
    for(const m of downlocks)ground.set(m,!!state.downlockPins,snap);
    if(bypass){ground.set(bypass,state.bypassPin||has('steering-bypass-pin'),snap);target(bypass,'steering-bypass-pin',has('steering-bypass-pin'));}
    for(const o of covers){
      const faulty=o===faultCover&&has('pitot-cover');ground.set(o,state.pitotCovers||faulty,snap);target(o,'pitot-cover',faulty);
    }
    const worn=has('brake-wear-pin');
    for(const m of wear)m.position.z=worn?m.userData.flushZ:m.userData.normalZ;
    for(const m of [...wear,...brakeGuides])target(m,'brake-wear-pin',worn);
    if(green)green.visible=!has('tail-skid');target(skid,'tail-skid',has('tail-skid'));
    if(wick)wick.visible=!has('static-wick');target(socket,'static-wick',has('static-wick'));
    for(const e of cowlAssemblies){
      const {fanCowls,coreCowls,engineSide}=e.userData,ajar=engineSide===-1&&has('fan-cowl');
      fanCowls.set(state.cowlSides.includes(engineSide),ajar,snap);target(fanCowls.leaves[0],'fan-cowl',ajar);
      coreCowls.set(state.coreCowlSides.includes(engineSide),snap);
    }
    fuel?.userData.open(Number(state.fuelOpen),snap);
    if(!state.lights)tick(0,true);
    return state;
  }
  function tick(seconds,reducedMotion=false){
    let changed=false;
    // The powered lesson uses a slow red pulse and two brief white pulses
    // per cycle. Reduced-motion keeps lit optics steady for close inspection.
    const t=seconds%1.2;
    for(const lamp of lamps){
      const beacon=lamp.userData.inspectId==='beacon';
      const lit=beacon?t<.19:t<.075||(t>=.19&&t<.265);
      const idle=lamp.userData.apronPositionLight ? .95 : .07;
      const level=state.lights?(reducedMotion?1.1:lit?beacon?2.8:4.0:idle):.49;
      if(lamp.material.emissiveIntensity!==level){lamp.material.emissiveIntensity=level;changed=true;}
    }
    return changed;
  }
  function advance(dt,snap=instant(),presentation=true,frameTime){
    let largeMoving=false,changed=false,largeChanged=false;
    for(const mount of cowlAssemblies){
      const cowl=mount.userData.fanCowls;
      largeChanged=cowl.advance(dt,snap,presentation,frameTime)||largeChanged;
      largeMoving||=cowl.lift.moving||cowl.fault.moving;
      const core=mount.userData.coreCowls;
      largeChanged=core.advance(dt,snap)||largeChanged;
      largeMoving||=core.lift.moving;
    }
    changed=fuel?.userData.advance(dt,snap)||largeChanged;
    const props=ground?.advance(dt,snap,presentation);
    if(presentation&&onClosed.size&&!openCowls()){for(const done of onClosed)done();onClosed.clear();}
    const boundsChanged=Boolean(changed||props?.changed);
    const moving=Boolean(largeMoving||fuel?.userData.motion.moving||props?.active);
    return {moving,active:moving||Boolean(props?.wind),
      changed:Boolean(boundsChanged||props?.wind),largeMoving,boundsChanged,largeChanged};
  }
  function motion(){
    const props=ground?[ground.chock,ground.cone,ground.bypass,...ground.downlocks,...ground.covers].filter(Boolean):[];
    return {cowls:Object.fromEntries(cowlAssemblies.map(e=>[e.userData.engineSide,e.userData.fanCowls.lift.value])),
      fuel:fuel?.userData.motion.value||0,windTime:ground?.windTime||0,
      props:props.map(o=>({name:o.name,progress:o.userData.installFraction}))};
  }
  function setFuelOpening(fraction,instant){
    const position=T.MathUtils.clamp(Number(fraction),0,1);
    state.fuelOpen=position===0?false:position===1?true:position;
    fuel?.userData.open(position,instant);
  }
  function setCowlOpening(kind,side,open,snap=instant()){
    const mount=cowlAssemblies.find(e=>e.userData.engineSide===side);
    if(!mount)return;
    const isCore=kind==='core-cowl',key=isCore?'coreCowlSides':'cowlSides';
    const list=state[key].filter(s=>s!==side);if(open)list.push(side);
    state[key]=list;state[isCore?'coreCowlSide':'cowlSide']=list.at(-1)||0;
    if(isCore)mount.userData.coreCowls.set(!!open,snap);
    else mount.userData.fanCowls.set(!!open,side===-1&&state.faults.includes('fan-cowl'),snap);
  }
  apply();return {state,apply,tick,ensure,prepare,advance,
    prewarmWith(fn,afterPresent){finishPresentation=afterPresent;for(const e of cowlAssemblies)e.userData.fanCowls.setWarmup(fn);},setFuelOpening,setCowlOpening,enableMotion(predicate){instant=predicate;},get motion(){return motion();},get closingCowls(){return !state.cowlSide&&!state.coreCowlSide&&openCowls();},
    whenCowlsClosed(){return openCowls()?new Promise(resolve=>onClosed.add(resolve)):Promise.resolve();},preload:loadHardware,get ready(){return !!hardware;},onBuild(fn){listeners.add(fn);return ()=>listeners.delete(fn);},reset:()=>apply(defaultState())};
}

export {V,tau,group,mesh,box,rod,shapeGrid,artwork,words,labelPlate,plaque,pipe,ring,bolt,chain};
