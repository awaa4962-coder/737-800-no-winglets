import * as T from 'three';
import cad from './cad-data.js';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';
import {hoseMesh,fuelTanks} from './apron-fluid-lines.js';
import {createManualLines} from './apron-manual-lines.js';

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=v(0,1,0),axisZ=v(0,0,1);
const serviceIds={power:'external-power',pca:'conditioned-air',water:'potable-water',fuel:'pressure-refuel'};
const fixtureName={power:'external-power-equipment',pca:'conditioned-air-equipment',water:'potable-water-equipment',fuel:'refuel-service-fixtures'};
const floorOf=(entry,sill=false)=>{
  const box=new T.Box3().setFromPoints(entry.frameOutline);
  const p=box.getCenter(v());
  if(sill){
    // Use the installed sill's centre. The fuselage curves in below the door.
    const bottom=entry.frameOutline.filter(q=>q.y<box.min.y+.25);
    p.copy(bottom.reduce((sum,q)=>sum.add(q),v()).multiplyScalar(1/bottom.length));
  }
  return entry.frame.localToWorld(p);
};
export function resolveApronPorts(app){
  const ports={normals:{power:v(-.4,-.26,-.88).normalize(),pca:v(0,-1,0),water:v(0,-1,-.10).normalize(),fuel:v(0,-1,0)}};
  for(const [key,id] of Object.entries(serviceIds))ports[key]=floorOf(app.panels.get(id));
  ports.cargo=floorOf(app.panels.get('cargo-forward'),true);
  ports.stairs=floorOf(app.panels.get('door-l1'),true);
  // Right MLG chrome barrel junction: spring clamp docks to the metallic lug
  // on the outboard face, above the tires, clear of both wheel sidewalls.
  ports.bond=app.root.localToWorld(v(703.15,745.65,-121.85));
  ports.pitHoles=[
    {id:'fuel',x:-4.3,z:-15.6,radius:.35},{id:'fuel',x:-3.32,z:-15.6,radius:.35},
    {id:'power',x:ports.power.x-.36,z:ports.power.z-.40,width:.80,length:.65},
    {id:'pca',x:ports.pca.x-.23,z:ports.pca.z+.30,width:1.06,length:.89},
    {id:'water',x:ports.water.x+.30,z:ports.water.z-.35,width:.68,length:.56}
  ];
  return ports;
}
const mat=(color,m=0,r=.55)=>new T.MeshStandardMaterial({color,metalness:m,roughness:r});
function piece(parent,geo,material,x=0,y=0,z=0){
  const obj=new T.Mesh(geo,material);obj.position.set(x,y,z);parent.add(obj);return obj;
}
function box(parent,m,w,h,l,x=0,y=0,z=0){return piece(parent,new T.BoxGeometry(w,h,l),m,x,y,z);}
function tube(parent,m,rt,rb,h,x=0,y=0,z=0,n=20,open=false){
  return piece(parent,new T.CylinderGeometry(rt,rb,h,n,1,open),m,x,y,z);
}
function donut(parent,m,r,t,x=0,y=0,z=0){
  const o=piece(parent,new T.TorusGeometry(r,t,6,28),m,x,y,z);o.rotation.x=Math.PI/2;return o;
}
function group(parent,name){const g=new T.Group();g.name=name;parent.add(g);return g;}
// Merge fixed parts in local space; hinged lids, cable ends and bogies are
// separate rigid assemblies and retain their own transform.
function batch(g){
  const buckets=new Map();
  for(const child of [...g.children]){
    if(!child.isMesh)continue;
    child.updateMatrix();child.geometry.applyMatrix4(child.matrix);
    const list=buckets.get(child.material)??[];list.push(child.geometry);buckets.set(child.material,list);g.remove(child);
  }
  for(const [material,list] of buckets){
    const geometry=list.length===1?list[0]:mergeGeometries(list);
    if(list.length>1)for(const item of list)item.dispose();
    piece(g,geometry,material);
  }
}
function buildPit(parent,hole,floor,m,second){
  const {id,x,z,radius}=hole,w=hole.width??2*radius,l=hole.length??2*radius;
  const pit=group(parent,id+(second?'-standby':'-pit'));
  pit.position.set(x,floor(x),z);pit.rotation.z=Math.atan((floor(x+.25)-floor(x-.25))/.5);
  const edge=.023,height=.46;
  if(radius){
    const inner=tube(pit,m.wall,radius-.011,radius-.035,height,0,-height/2,0,36,true);
    inner.material=m.wall;
    tube(pit,m.black,radius-.022,radius-.022,.022,0,-height+.009,0,36);
    donut(pit,m.rim,radius-.001,.014,0,.008);
  }else{
    for(const side of [-1,1]){
      box(pit,m.wall,edge,height,l,side*(w-edge)/2,-height/2);
      box(pit,m.wall,w,height,edge,0,-height/2,side*(l-edge)/2);
      box(pit,m.rim,edge*1.5,.023,l+.02,side*w/2,.005);
      box(pit,m.rim,w+.03,.023,edge*1.5,0,.005,side*l/2);
    }
    box(pit,m.black,w,.026,l,0,-height);
  }
  const wellMat=id==='fuel'?m.fuel:id==='water'?m.blue:m.rim;
  tube(pit,wellMat,.10,.12,.14,0,-.26,0);
  donut(pit,m.chrome,.089,.012,0,-.182);
  if(id==='fuel'){
    for(const s of [-1,1])box(pit,m.fuel,.032,.11,.12,s*.11,-.205);
    donut(pit,m.cast,.16,.014,0,-.34);
  }
  const hinge=group(pit,'hinged-'+id+(second?'-alternate':''));
  const pivotX=w/2-.02;
  // The heavy hydrant hose pays out towards the dispenser (+X). Hinge
  // the lift-up disc on the opposite side so the standing lid stays clear.
  hinge.position.set(id==='fuel'?-pivotX:pivotX,.018,0);
  if(id==='fuel'){hinge.rotation.order='YXZ';hinge.rotation.y=Math.PI;}
  const cx=-pivotX,coverMat=radius?m.cast:m.rim;
  if(radius)tube(hinge,coverMat,radius-.02,radius-.023,.032,cx,0,0,36);
  else box(hinge,coverMat,w-.035,.032,l-.036,cx,0);
  // Shallow raised cast ribs, recessed lifting handle, hinge barrels and seals
  // remain recognisable at a grazing angle without a textured ground overlay.
  for(let j=-3;j<=3;j++){
    const ze=l*j/9,span=radius?2*Math.sqrt(Math.max(0,(radius-.042)**2-ze**2)):w-.085;
    box(hinge,m.cast,span,.009,.012,cx,.019,ze);
  }
  box(hinge,m.black,.065,.007,.12,cx-w*.29,.024);
  box(hinge,m.chrome,.015,.012,.093,cx-w*.29,.029);
  for(const s of [-1,1]){
    const barrel=tube(hinge,m.cast,.023,.023,l*.19,0,0,s*l*.28,12);barrel.rotation.x=Math.PI/2;
    box(hinge,m.chrome,.09,.016,l*.12,-.043,.018,s*l*.28);
  }
  batch(pit);batch(hinge);
  return {pit,hinge,source:pit.localToWorld(v(0,-.18,0))};
}
function connector(parent,id,m){
  const g=group(parent,'apron-nozzle-'+id);
  if(id==='power'){
    box(g,m.black,.137,.228,.082,0,-.11);box(g,m.rim,.128,.018,.077,0,-.006);
    for(const s of [-1,1])box(g,m.black,.021,.122,.024,s*.074,-.095);
    tube(g,m.black,.037,.029,.12,0,-.272);
  }else if(id==='bond'){
    for(const side of [-1,1]){
      box(g,m.chrome,.016,.085,.024,side*.011,-.034).rotation.z=side*.12;
      box(g,m.bond,.020,.082,.027,side*.019,-.102).rotation.z=-side*.18;
    }
    box(g,m.chrome,.052,.015,.020,0,-.072);
  }else{
    const r={fuel:.081,wing:.076,pca:.110,water:.026}[id]??.05;
    const oval=id==='pca';
    const n=tube(g,m.cast,r*1.06,r,.095,0,-.047);n.scale.set(oval?1.43:1,1,oval?.90:1);
    const lip=donut(g,m.chrome,r,.008,0,-.01);lip.scale.set(oval?1.43:1,oval?.90:1,1);
    for(const s of [-1,1]){
      box(g,m.cast,.018,.077,.027,s*r*(oval?1.48:1.06),-.056);
      if(id==='wing'||id==='fuel')box(g,m.black,.025,.11,.037,s*(r+.018),-.11).rotation.z=-s*.21;
    }
  }
  batch(g);g.visible=false;return g;
}
function makeSign(parent,m){
  const g=group(parent,'apron-bond-warning');
  for(const s of [-1,1])box(g,m.cast,.03,.58,.035,s*.14,.295);
  const canvas=document.createElement('canvas');canvas.width=192;canvas.height=128;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#edb91c';ctx.fillRect(0,0,192,128);
  ctx.lineWidth=6;ctx.strokeStyle='#20201d';ctx.strokeRect(5,5,182,118);
  ctx.textAlign='center';ctx.fillStyle='#27251c';ctx.font='bold 58px Arial';ctx.fillText('Ex',96,72);
  ctx.font='bold 20px Arial';ctx.fillText('BOND CONNECTED',96,106);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  const face=new T.MeshBasicMaterial({map,side:T.DoubleSide});
  piece(g,new T.PlaneGeometry(.48,.32),face,0,.57,.013);
  const reverse=piece(g,new T.PlaneGeometry(.48,.32),face,0,.57,-.013);reverse.rotation.y=Math.PI;
  box(g,m.cast,.49,.33,.019,0,.57);
  batch(g);g.visible=false;return g;
}
function roller(parent,m){
  const g=group(parent,'hydrant-hose-roller-cradle');
  box(g,m.yellow,.22,.035,.24,0,.092);
  for(const s of [-1,1]){
    box(g,m.yellow,.024,.12,.18,s*.097,.143);
    for(const end of [-1,1]){
      const wheel=tube(g,m.black,.052,.052,.032,s*.124,.052,end*.069,12);
      wheel.rotation.z=Math.PI/2;
    }
  }
  batch(g);g.visible=false;return g;
}

function fuelBoard(panel,levels,reset=false){
  // The installed P15 face is marked LB. The instructor's controls use kg.
  // Redraw only the three LCD windows and keep the original face and markings.
  const pounds=panel.cachedPounds??=new Int32Array([-1,-1,-1]);
  let dirty=false;
  for(let i=0;i<3;i++){
    const amount=reset?(i===1?0:3270):Math.round(levels[i]*2.20462262);
    if(pounds[i]!==amount){pounds[i]=amount;dirty=true;}
  }
  if(!dirty)return;
  const values=panel.readings??=['','',''];
  const map=panel.board.map,ctx=map.image.getContext('2d');
  for(let i=0;i<3;i++){
    values[i]=String(pounds[i]).padStart(4,'0');
    const x=90+148*i;ctx.fillStyle='#090e10';ctx.fillRect(x-38,64,76,29);
    ctx.fillStyle='#b4d6b4';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='bold 25px Arial';ctx.fillText(values[i],x,79,73);
  }
  map.needsUpdate=true;
}
export function createApronPits({group:parent,app,groundY,ports=resolveApronPorts(app)}){
  const root=group(parent,'apron-ground-services');
  const m={cast:mat(0x697477,.68,.47),chrome:mat(0xb5bebd,.78,.30),rim:mat(0x949e9e,.66,.52),
    wall:mat(0x55534b,.30,.78),black:mat(0x242729,.02,.84),fuel:mat(0xab3e2c,.41,.56),
    blue:mat(0x4299b6,.36,.52),bond:mat(0xf27927,.02,.66),yellow:mat(0xf6b934,.18,.54),
    canvas:mat(0xefb536,0,.87),water:mat(0x559caa,.02,.71)};
  m.wall.side=T.DoubleSide;m.canvas.vertexColors=true;
  const keyIds=Object.keys(serviceIds),lids={},pitPositions={},pitBodies={},fixtures={},orientations={};
  const previousLids={};
  for(const hole of ports.pitHoles){
    const second=Boolean(lids[hole.id]);
    const pit=buildPit(root,hole,groundY,m,second);
    if(!second){
      lids[hole.id]=pit.hinge;pitPositions[hole.id]=pit.source;pitBodies[hole.id]=pit.pit;
      pit.hinge.userData.apronPit=hole.id;
      previousLids[hole.id]=-1;
    }
  }
  const lines={
    power:hoseMesh(root,'400-Hz-black-feeder',m.black,.025),
    pca:hoseMesh(root,'PCA-corrugated-air-hose',m.canvas,.105,{ribbed:true,sides:18}),
    water:hoseMesh(root,'potable-water-hose',m.water,.018),
    fuel:hoseMesh(root,'hydrant-to-dispenser',m.black,.063),
    wing:hoseMesh(root,'dispenser-to-wing',m.black,.052),
    bond:hoseMesh(root,'dispenser-to-MLG-bond',m.bond,.007,{sides:7})
  };
  const plugs={},hoses={};
  for(const [key,line] of Object.entries(lines)){
    plugs[key]=connector(root,key,m);hoses[key]=line.mesh;
  }
  // The clip has a bare conducting post on the outboard side of the RH leg.
  const post=group(root,'right-MLG-bonding-post');post.position.copy(ports.bond);
  const nut=tube(post,m.cast,.025,.025,.025,0,0,.026,6);nut.rotation.x=Math.PI/2;
  const stud=tube(post,m.chrome,.013,.013,.071,0,0,.004);stud.rotation.x=Math.PI/2;
  batch(post);
  const dolly=roller(root,m),sign=makeSign(root,m),tanks=fuelTanks(root,app,cad.wing);
  const materialsToRestore=new Map();
  const basis=new T.Matrix4(),xx=v(),yy=v(),zz=v();
  function bind(key){
    const entry=app.panels.get(serviceIds[key]);
    if(!fixtures[key]){
      const rack=entry.frame.getObjectByName(fixtureName[key]);
      if(!rack?.apronSocket)return;
      fixtures[key]=rack;
      rack.updateWorldMatrix(true,false);
      rack.localToWorld(ports[key].copy(rack.apronSocket));
      ports.normals[key].copy(axisZ).transformDirection(rack.matrixWorld);
      xx.set(1,0,0).transformDirection(rack.matrixWorld);
      yy.copy(ports.normals[key]).negate();zz.crossVectors(xx,yy).normalize();
      orientations[key]=new T.Quaternion().setFromRotationMatrix(basis.makeBasis(xx,yy,zz));
    }
    return fixtures[key];
  }
  // All support points are outside the airframe. For a recessed socket the
  // final two points lie on its axis; the flexible body ends at the rear of
  // the rigid plug, whose front face alone enters the open recess.
  const tipSizes={power:.24,pca:.09,water:.085,fuel:.10,wing:.11,bond:.11};
  function serviceRoute(key){
    const p=lines[key].nodes,o=pitPositions[key],dest=ports[key],n=ports.normals[key];
    const d=tipSizes[key];
    if(key==='pca'){
      // Across this short pit-to-belly gap the corrugated duct climbs throughout.
      // Blend the lateral offset gradually between the vertical standpipe and
      // the socket axis. The final straight run supports the rigid oval collar.
      p[7].copy(dest).addScaledVector(n,d);
      p[6].copy(p[7]).addScaledVector(n,.10);
      const rise=p[6].y-o.y;
      for(let i=0;i<=5;i++){
        const t=i/6,u=1-t,blend=t*t*(3-2*t);
        p[i].lerpVectors(o,p[6],blend);
        p[i].y+=u*u*t*rise;
        p[i].addScaledVector(n,t*t*u*rise);
      }
      return;
    }
    p[0].copy(o);p[1].set(o.x,groundY(o.x)+.13,o.z);
    const cx=o.x-.40,cz=o.z-.40;
    p[2].set(cx,groundY(cx)+.18,cz);
    p[3].set(cx-.25,groundY(cx-.25)+.31,cz-.20);
    p[4].copy(dest).addScaledVector(n,.73);
    p[4].x-=.16;p[4].y-=.24;p[4].z-=.16;
    p[5].copy(dest).addScaledVector(n,.48);
    p[6].copy(dest).addScaledVector(n,d+.085);
    p[7].copy(dest).addScaledVector(n,d);
  }
  function hydrateRoute(endpoint){
    const p=lines.fuel.nodes,o=pitPositions.fuel;
    p[0].copy(o);p[1].set(o.x,groundY(o.x)+.26,o.z);
    p[2].set(o.x+.30,groundY(o.x+.30)+.25,o.z+.10);
    p[3].set(o.x+.67,groundY(o.x+.67)+.11,o.z+.24);
    // Route to a low cradle near the dispenser before climbing to its inlet.
    p[4].lerpVectors(p[3],endpoint,.39);p[4].z-=.14;p[4].y=groundY(p[4].x)+.19;
    p[5].lerpVectors(p[3],endpoint,.76);p[5].y=groundY(p[5].x)+.22;
    p[6].copy(endpoint);p[6].z-=.27;
    p[7].copy(endpoint);p[7].z-=tipSizes.fuel;
  }
  function wingRoute(outlet){
    const p=lines.wing.nodes,d=ports.fuel,n=ports.normals.fuel;
    p[0].copy(outlet);
    p[1].copy(outlet);p[1].z+=.43;
    p[2].lerpVectors(outlet,d,.23);p[2].y-=.23;
    p[3].lerpVectors(outlet,d,.47);p[3].x+=.22;p[3].y-=.52;
    p[4].lerpVectors(outlet,d,.69);p[4].x+=.31;p[4].y-=.68;
    p[5].copy(d).addScaledVector(n,.53);p[5].z-=.12;
    p[6].copy(d).addScaledVector(n,.25);p[7].copy(d).addScaledVector(n,tipSizes.wing);
  }
  function bondingRoute(start){
    const p=lines.bond.nodes,b=ports.bond;
    // Ground wire passes aft of the dispenser and of the right main tires,
    // then climbs the outboard face of the gear leg from its aft shoulder.
    p[0].copy(start);p[1].copy(start);p[1].x+=.63;p[1].y-=.10;
    p[2].set(Math.max(start.x+.97,b.x+1.05),groundY(b.x+1.05)+.04,start.z+.16);
    p[3].set(b.x+1.13,groundY(b.x+1.13)+.022,(b.z+start.z)*.5);
    p[4].set(b.x+1.08,groundY(b.x+1.08)+.04,b.z-.55);
    p[5].copy(b);p[5].x+=.66;p[5].y-=.42;p[5].z-=.32;
    p[6].copy(b);p[6].x+=.25;
    p[7].copy(b);p[7].x+=tipSizes.bond;
  }
  const placeDir=v();
  function payOut(key,fraction,portKey){
    const line=lines[key],plug=plugs[key],changed=line.draw(fraction);
    plug.visible=line.mesh.visible;
    if(!plug.visible||!changed)return;
    // Socket nose is the plug's local origin. The flexible line ends at its tail.
    placeDir.copy(line.direction);plug.quaternion.setFromUnitVectors(up,placeDir);
    const mating=orientations[portKey]??(key==='fuel'?hydrantMating:key==='bond'?bondMating:null);
    if(fraction>.95&&mating){
      plug.quaternion.slerp(mating,(fraction-.95)/.05);
      placeDir.copy(up).applyQuaternion(plug.quaternion);
    }
    plug.position.copy(line.tip).addScaledVector(placeDir,tipSizes[key]);
  }
  const hydrantMating=new T.Quaternion().setFromUnitVectors(up,axisZ);
  const bondMating=new T.Quaternion().setFromUnitVectors(up,v(-1,0,0));
  const defaultMating=new T.Quaternion();
  const mating=key=>key==='bond'?bondMating:key==='fuel'?hydrantMating:
    orientations[key==='wing'?'fuel':key]??defaultMating;
  function fitRoute(key,anchors){
    if(key==='fuel')hydrateRoute(anchors.fuelInlet);
    else if(key==='bond')bondingRoute(anchors.bond);
    else if(key==='wing')wingRoute(anchors.fuelOutlet);
    else serviceRoute(key);
  }
  const manual=createManualLines({root,lines,plugs,ports,pitPositions,groundY,tipSizes,fitRoute,mating,dolly});
  const displayNormal=entry=>{
    const board=fixtures.fuel?.apronFuel;if(!board)return;
    entry.frame.apronFuelActive=false;
    for(const bulb of board.lamps)bulb.emissiveIntensity=.86*entry.value;
    fuelBoard(board,[],true);
  };
  const restoreLamp=lamp=>{
    const original=materialsToRestore.get(lamp);
    if(original){lamp.color.copy(original.color);lamp.emissiveIntensity=original.intensity;}
  };
  function pilot(lamp,on){
    if(!materialsToRestore.has(lamp))materialsToRestore.set(lamp,{color:lamp.color.clone(),intensity:lamp.emissiveIntensity});
    const original=materialsToRestore.get(lamp);
    lamp.color.copy(original.color).multiplyScalar(on?1:.24);
    lamp.emissiveIntensity=on?1.40:0;
  }
  let displayElapsed=.15;
  function update(state,anchors={},dt=0){
    const handsOn=state.operationMode==='manual';
    for(const key of keyIds){
      const item=state.pits[key];
      if(previousLids[key]!==item.lid){
        lids[key].rotation.z=-item.lid*1.76;previousLids[key]=item.lid;
      }
      if(!fixtures[key]&&(item.lid>0||item.hose>0||app.panels.get(serviceIds[key]).value>0))bind(key);
      if(key==='fuel'||handsOn)continue;
      if(item.hose>.001)serviceRoute(key);
      payOut(key,item.hose,key);
    }
    if(handsOn)manual.update(state,anchors,dt);
    else{
      if(state.pits.fuel.hose>.001&&anchors.fuelInlet)hydrateRoute(anchors.fuelInlet);
      payOut('fuel',anchors.fuelInlet?state.pits.fuel.hose:0);
      dolly.visible=state.pits.fuel.hose>.62;
      if(dolly.visible&&anchors.fuelInlet){
        dolly.position.copy(lines.fuel.nodes[4]);dolly.position.y=groundY(dolly.position.x);
        dolly.rotation.y=Math.atan2(lines.fuel.nodes[5].x-dolly.position.x,lines.fuel.nodes[5].z-dolly.position.z);
      }
      if(state.wingHose>.001&&anchors.fuelOutlet)wingRoute(anchors.fuelOutlet);
      payOut('wing',anchors.fuelOutlet?state.wingHose:0,'fuel');
      if(state.bond>.001&&anchors.bond)bondingRoute(anchors.bond);
      payOut('bond',anchors.bond?state.bond:0);
    }
    sign.visible=state.bond>.97;
    if(sign.visible&&anchors.bond){
      sign.position.copy(anchors.bond);sign.position.x+=.85;sign.position.z-=.62;sign.position.y=groundY(sign.position.x);
      sign.rotation.y=-.33;
    }
    if(fixtures.power?.apronLamps){
      pilot(fixtures.power.apronLamps[0],state.connected.power);pilot(fixtures.power.apronLamps[1],!state.connected.power);
    }
    // A newly built P15 may arrive while a replay is paused. Bind the current
    // physical state on the same tick without sharing materials between lamps.
    const fuel=state.fuel,board=fixtures.fuel?.apronFuel;
    displayElapsed+=dt;
    if(board){
      app.panels.get(serviceIds.fuel).frame.apronFuelActive=true;
      for(let i=0;i<3;i++){
        pilot(board.lamps[i],state.wingHose>.99&&Boolean(fuel.valves[i]));
        board.switches[i].rotation.x=fuel.valves[i]?-.62:0;
      }
      if(!fuel.filling||!board.readings||displayElapsed>=.10){
        fuelBoard(board,fuel.levels);displayElapsed=0;
      }
    }
    for(let i=0;i<tanks.length;i++)tanks[i].set(Math.max(0,Math.min(1,fuel.levels[i]/fuel.capacities[i])),fuel.xray);
  }
  function reset(){
    manual.reset();
    for(const key of keyIds){lids[key].rotation.z=0;previousLids[key]=-1;}
    for(const [key,line] of Object.entries(lines)){line.draw(0);plugs[key].visible=false;}
    dolly.visible=sign.visible=false;
    tanks.forEach(t=>t.set(0,false));
    for(const lamp of materialsToRestore.keys())restoreLamp(lamp);
    displayNormal(app.panels.get(serviceIds.fuel));
    displayElapsed=.15;
  }
  function inspect(){
    return {root,lids,pitBodies,hoses,lines,connectors:plugs,roller:dolly,warning:sign,
      tanks:tanks.map(t=>t.mesh),ports,fuelPanel:fixtures.fuel?.apronFuel,powerLamps:fixtures.power?.apronLamps,fixtures};
  }
  return {root,update,reset,inspect,manual};
}
