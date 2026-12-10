import * as T from 'three';

const keys=['power','pca','water','bond','fuel','wing'];
export const manualLineNames={power:'400 Hz 电源插头',pca:'PCA 空调风管',water:'饮用水接头',
  bond:'静电搭接夹',fuel:'地井供油接头',wing:'翼下压力加油接头'};
// Available reel length in the teaching stand (metres).
const lengths={power:9,pca:5,water:8,bond:14,fuel:15,wing:8};
const radii={power:.025,pca:.113,water:.018,bond:.007,fuel:.063,wing:.052};
const up=new T.Vector3(0,1,0),zAxis=new T.Vector3(0,0,1);
const vector=()=>new T.Vector3();

export function createManualLines({root,lines,plugs,ports,pitPositions,groundY,tipSizes,fitRoute,mating,dolly}){
  const amber=new T.MeshBasicMaterial({color:0xffc05a,toneMapped:false});
  const green=new T.MeshBasicMaterial({color:0x31ea89,toneMapped:false});
  const torus=new T.TorusGeometry(1,.075,7,40),grips={},items={};
  function ring(name,material){
    const item=new T.Mesh(torus,material);item.name=name;root.add(item);item.visible=false;return item;
  }
  for(const id of keys){
    const grip=grips[id]=ring('grab-ring-'+id,amber);
    grip.scale.setScalar(Math.max(.091,radii[id]+.055));
    grip.userData.apronLine=plugs[id].userData.apronLine=id;
    // Keep the grab affordance readable from above and at standing eye height.
    grip.onBeforeRender=(_renderer,_scene,camera)=>{
      grip.quaternion.copy(camera.quaternion);grip.updateMatrixWorld();
    };
    const s=items[id]={phase:'stowed',source:vector(),target:vector(),park:vector(),tip:vector(),
      from:vector(),fromQ:new T.Quaternion(),initialNodes:lines[id].nodes.map(vector),t:0};
    // A cubic can dip below grade between two guide points that both sit on
    // grade. Apply contact at the sampled hose rings, leaving the pit open.
    s.floorContact=p=>{
      const dx=p.x-s.source.x,dz=p.z-s.source.z;
      if(!pitPositions[id]||dx*dx+dz*dz>.20*.20)p.y=Math.max(p.y,groundY(p.x,p.z)+radii[id]+.002);
    };
  }
  const targetRing=ring('apron-magnetic-socket-ring',green);
  targetRing.scale.setScalar(.18);
  const offset=vector(),normal=vector(),pointsTemp=vector(),fairlead=vector(),previousTip=vector();
  let hooks,state,anchors,held=null,near=false,canSnap=false,taut=false,previousHint='';
  function changed(){hooks?.changed?.();hooks?.invalidate?.();}
  function hint(message){if(message!==previousHint){previousHint=message;(hooks?.notify??hooks?.note)?.(message);}}
  function sourceReady(id){
    if(!state)return false;
    if(Object.hasOwn(pitPositions,id))return state.pits[id].lid>=.995;
    const car=state.vehicles.fuel;
    return car.travel>=.999&&(id!=='wing'||car.lift>=.995);
  }
  function syncEnds(id,s){
    const vehicleEnd=id==='wing'?anchors.fuelOutlet:anchors.bond;
    s.source.copy(pitPositions[id]??vehicleEnd);
    s.target.copy(id==='fuel'?anchors.fuelInlet:ports[id==='wing'?'fuel':id]);
    s.park.copy(s.source);
    if(pitPositions[id]){
      // Stored below the rim; lifting the lid exposes the upward-facing nose.
      s.park.y+=.085;
    }else{
      // The parked dispenser faces -X; its platform outlet faces the wing.
      s.park.z+=id==='wing'?.21:-.12;s.park.y+=.03;
    }
  }
  const critical=op=>(hooks?.getGate?.(held,op)||'');
  function snapshot(id,s){
    // A pointer move and its release can arrive between two rendered frames.
    if(s.phase==='held')drawHeld(id,s);
    s.from.copy(plugs[id].position);s.fromQ.copy(plugs[id].quaternion);
    const nodes=lines[id].nodes;
    for(let j=0;j<nodes.length;j++)s.initialNodes[j].copy(nodes[j]);
    s.t=0;
  }
  function returning(id){
    const s=items[id];
    if(s.phase==='returning'||s.phase==='ready'||s.phase==='stowed')return false;
    if(s.phase==='locked')hooks?.onLocked?.(id,false);
    snapshot(id,s);s.phase='returning';
    if(held===id){held=null;canSnap=near=taut=false;targetRing.visible=false;}
    changed();return true;
  }
  function occupied(id){
    const s=items[id];
    return Boolean(s&&s.phase!=='ready'&&s.phase!=='stowed');
  }
  function begin(id){
    const s=items[id];
    if(!s||state?.operationMode!=='manual'||held||state.paused)return false;
    if(s.phase==='locked'){
      const why=hooks?.getGate?.(id,'unlock');
      if(why){hint(why);return false;}
      returning(id);hint('正在收回'+manualLineNames[id]);return true;
    }
    const why=hooks?.getGate?.(id,'grab');
    if(why){hint(why);return false;}
    if(s.phase!=='ready')return false;
    held=id;s.phase='held';s.tip.copy(s.park);
    previousHint='';canSnap=near=taut=false;changed();return true;
  }
  function move(position,reach=.85,eye=null){
    if(!held||!position||state.paused)return false;
    const s=items[held],limit=lengths[held],rad=radii[held];
    previousTip.copy(s.tip);
    const wasNear=near,wasValid=canSnap,wasTaut=taut;
    s.tip.copy(position);
    // While coming out of the pit allow the plug to pass through its opening.
    if(!pitPositions[held]||Math.hypot(s.tip.x-s.source.x,s.tip.z-s.source.z)>.17)
      s.tip.y=Math.max(s.tip.y,groundY(s.tip.x,s.tip.z)+rad+.055);
    fairlead.copy(s.source);
    if(pitPositions[held]&&Math.hypot(s.tip.x-s.source.x,s.tip.z-s.source.z)>.17)
      fairlead.y=groundY(fairlead.x,fairlead.z)+rad+.06;
    // The part of the hose inside the pit is already paid out when the hand
    // crosses its rim. Do not let a long pull draw it through the concrete.
    const remaining=limit-fairlead.distanceTo(s.source);
    offset.subVectors(s.tip,fairlead);const distance=offset.length();
    taut=distance>=remaining;
    if(taut)s.tip.copy(fairlead).addScaledVector(offset,remaining/distance);
    near=(eye??s.tip).distanceToSquared(s.target)<=reach*reach&&s.source.distanceToSquared(s.target)<=limit*limit;
    const why=near?critical('lock'):'';
    canSnap=near&&!why;
    targetRing.visible=near;
    targetRing.material=canSnap?green:amber;
    targetRing.scale.setScalar(Math.max(.115,rad+.083));
    normal.copy(up).applyQuaternion(mating(held)).negate();
    targetRing.position.copy(s.target).addScaledVector(normal,.018);
    targetRing.quaternion.setFromUnitVectors(zAxis,normal);
    if(taut)hint('软管已达最大长度');
    else if(why)hint(why);
    else if(canSnap)hint(eye?'点击或按 E 插接锁紧':'松手锁紧');
    else if(previousHint)hint('');
    if(wasNear!==near||wasValid!==canSnap||wasTaut!==taut||previousTip.distanceToSquared(s.tip)>1e-12)
      hooks?.invalidate?.();
    return true;
  }
  function release(){
    if(!held||state.paused)return false;
    const id=held,s=items[id],why=critical('lock');
    if(!canSnap||why){
      const reason=near&&why?why:taut?'软管已达最大长度，接头收回。':'未对准该管线的接口，接头收回。';
      returning(id);hint(reason);return false;
    }
    snapshot(id,s);s.phase='snapping';held=null;canSnap=near=taut=false;
    targetRing.visible=false;hint('正在锁紧'+manualLineNames[id]);changed();return true;
  }
  // Fit a hanging span between the source fairlead and the hand. At long
  // reaches progressively take up slack; near the ground the hose rests on
  // its jacket radius. Eight permanent spline handles feed one indexed mesh.
  function looseRoute(id,s){
    const p=lines[id].nodes,src=s.source,tip=s.tip,r=radii[id],pit=pitPositions[id];
    const straight=src.distanceTo(tip),free=Math.max(0,lengths[id]-straight);
    const slack=Math.min(.8,straight*.16,free*.27);
    p[0].copy(src);
    // A standpipe rises inside its own hole before the hose bends sideways.
    // Below the pavement, keep a short stowed stub instead of a surface loop.
    let start=1;
    if(pit){
      const floor=groundY(src.x,src.z);
      const horizontal=Math.hypot(tip.x-src.x,tip.z-src.z);
      p[1].copy(src);
      p[1].y=horizontal>.17?floor+r+.06:src.y+Math.max(.008,(tip.y-src.y)*.42);
      // A near-rim guide controls the exit tangent even with a fully paid
      // out 15 m hydrant hose. Its outer surface stays above the concrete.
      p[2].lerpVectors(p[1],tip,Math.min(.20,.18/Math.max(.01,horizontal)));
      start=2;
    }else p[1].lerpVectors(src,tip,.11);
    for(let i=start+1;i<=7;i++){
      const u=(i-start)/(7-start);
      p[i].lerpVectors(p[start],tip,u);
      p[i].y-=4*u*(1-u)*slack;
      if(!pit||Math.hypot(p[i].x-src.x,p[i].z-src.z)>.18)
        p[i].y=Math.max(p[i].y,groundY(p[i].x,p[i].z)+r+.008);
    }
    // The rigid plug's origin is its mating face. End the flexible cable at
    // the strain relief and orient the plug along its final free segment.
    offset.subVectors(p[7],p[5]);
    if(offset.lengthSq()<1e-8)offset.copy(up);else offset.normalize();
    const tail=Math.min(tipSizes[id],straight*.22);
    p[6].addScaledVector(offset,-tail*.7);p[7].addScaledVector(offset,-tail);
    plugs[id].quaternion.setFromUnitVectors(up,offset);
  }
  function drawHeld(id,s){
    looseRoute(id,s);lines[id].draw(1,s.floorContact);
    plugs[id].position.copy(s.tip);plugs[id].visible=true;
  }
  function drawTransition(id,s,dt){
    const locking=s.phase==='snapping',line=lines[id];
    s.t=Math.min(1,s.t+dt/(locking?.24:.48));const mix=s.t*s.t*(3-2*s.t);
    if(locking){
      const why=hooks?.getGate?.(id,'lock');
      if(why){returning(id);hint(why);return;}
      fitRoute(id,anchors);
      for(let j=0;j<8;j++)line.nodes[j].lerp(s.initialNodes[j],1-mix);
      s.tip.lerpVectors(s.from,s.target,mix);plugs[id].quaternion.slerpQuaternions(s.fromQ,mating(id),mix);
      line.draw(1,s.floorContact);plugs[id].position.copy(s.tip);
    }else{
      // Retract by reeving along the actual last curve, not a straight
      // interpolation through landing gear or closed equipment.
      for(let j=0;j<8;j++)line.nodes[j].copy(s.initialNodes[j]);
      line.draw(Math.max(.002,1-mix),s.floorContact);
      plugs[id].quaternion.setFromUnitVectors(up,line.direction);
      // Keep the plug on the strain relief until it enters the storage well.
      // Only the final few centimetres settle into its ready-to-grab seat.
      s.tip.copy(line.tip).addScaledVector(line.direction,Math.min(tipSizes[id],line.tip.distanceTo(s.source)*.8));
      if(mix>.97)s.tip.lerp(s.park,(mix-.97)/.03);
      plugs[id].position.copy(s.tip);
    }
    if(s.t===1){
      s.phase=locking?'locked':sourceReady(id)?'ready':'stowed';
      if(locking){hooks?.onLocked?.(id,true);hint(manualLineNames[id]+'已锁紧');}
      changed();
    }
  }
  function update(shared,ends,dt){
    state=shared;anchors=ends;
    for(const id of keys){
      const s=items[id],line=lines[id],plug=plugs[id],grip=grips[id];
      syncEnds(id,s);
      if(!occupied(id))s.phase=sourceReady(id)?'ready':'stowed';
      switch(s.phase){
        case 'stowed':case 'ready':
          line.draw(0);plug.visible=s.phase==='ready';s.tip.copy(s.park);
          plug.position.copy(s.park);plug.quaternion.identity();break;
        case 'held': drawHeld(id,s);break;
        case 'snapping':case 'returning':drawTransition(id,s,dt);break;
        case 'locked':
          fitRoute(id,anchors);line.draw(1);s.tip.copy(s.target);
          plug.visible=true;plug.position.copy(s.target);plug.quaternion.copy(mating(id));break;
      }
      grip.visible=(!held||held===id)&&(s.phase==='ready'||s.phase==='held'||s.phase==='locked');
      if(grip.visible)grip.position.copy(plug.position);
    }
    const fuel=items.fuel;
    dolly.visible=occupied('fuel')&&fuel.tip.distanceToSquared(fuel.source)>1;
    if(dolly.visible){
      const samples=lines.fuel.centerline;
      pointsTemp.copy(samples[Math.floor(samples.length*.50)]);
      dolly.position.set(pointsTemp.x,groundY(pointsTemp.x,pointsTemp.z),pointsTemp.z);
      offset.subVectors(samples[Math.floor(samples.length*.53)],pointsTemp);
      dolly.rotation.y=Math.atan2(offset.x,offset.z);
    }
  }
  function reset(){
    held=null;canSnap=taut=near=false;previousHint='';targetRing.visible=false;
    for(const id of keys){
      items[id].phase='stowed';items[id].t=0;
      grips[id].visible=plugs[id].visible=false;lines[id].draw(0);
    }
  }
  return {keys,grips,targetRing,configure(options){hooks=options;state=options.state;},
    source:id=>items[id].source,target:id=>items[id].target,tip:id=>items[id].tip,
    limit:id=>lengths[id],phase:id=>items[id].phase,occupied,engaged:occupied,
    available:id=>items[id]?.phase==='ready'||items[id]?.phase==='locked',
    get held(){return held;},get canSnap(){return canSnap;},get taut(){return taut;},
    get busy(){
      for(const id of keys)if(items[id].phase==='snapping'||items[id].phase==='returning')return true;
      return false;
    },
    begin,move,release,stow:returning,cancel(){if(!held)return false;const id=held;returning(id);hint(manualLineNames[id]+'收回');return true;},
    update,reset};
}
