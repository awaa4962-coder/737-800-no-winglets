// Run against the ESM embedded in the offline viewer, not the source tree.
module.exports=async function checkDetailGeometry(){
  const T=await import('three'),{makeEngine,lastTurbineRotor}=await import('engine-model');
  const {aircraft}=await import('aircraft');
  const assert=(condition,msg)=>{if(!condition)throw Error(msg)};
  const find=(root,name)=>root.getObjectsByProperty('name',name);
  const meshBounds=m=>{m.geometry.computeBoundingBox();return m.geometry.boundingBox.clone()};
  const range=(mesh,axis)=>{
    const b=meshBounds(mesh);
    if(mesh.isInstancedMesh){const m=new T.Matrix4();mesh.getMatrixAt(0,m);b.applyMatrix4(m)}
    return [b.min[axis],b.max[axis]];
  };
  const radii=m=>{
    const p=m.geometry.attributes.position;let lo=Infinity,hi=0;
    for(let i=0;i<p.count;i++){const r=Math.hypot(p.getY(i),p.getZ(i));lo=Math.min(lo,r);hi=Math.max(hi,r)}
    return [lo,hi];
  };
  const lesson=makeEngine(),core=lesson.root;
  core.add(lastTurbineRotor());core.updateMatrixWorld(true);
  const shaftNames=['low-pressure-shaft','high-pressure-shaft','low-pressure-shaft-aft'];
  const shafts=shaftNames.map(n=>core.getObjectByName(n));
  const shaftR=shafts.map(radii),shaftX=shafts.map(m=>range(m,'x'));
  assert(shaftR[1][0]>shaftR[0][1],'LP/HP coaxial shaft interference');
  const intervals=[],pitch={},rows={};
  let discError=0;
  for(const [kind,count] of [['lpc',3],['hpc',9],['hpt',1],['lpt',4]]){
    const starts=[];
    for(let j=1;j<=count;j++){
      const n=kind+'-'+j,disc=core.getObjectByName(n+'-disc');
      const s=kind==='lpt'&&j===4?2:kind.startsWith('h')?1:0;
      assert(disc&&disc.parent===shafts[s].parent,'Incorrect rotor assembly '+n);
      const bore=radii(disc)[0],p=disc.geometry.attributes.position;
      for(let i=0;i<p.count;i++){
        if(Math.abs(Math.hypot(p.getY(i),p.getZ(i))-bore)>.00001)continue;
        assert(p.getX(i)>shaftX[s][0]&&p.getX(i)<shaftX[s][1],'Disc mounting collar outside shaft span '+n);
      }
      discError=Math.max(discError,Math.abs(bore-shaftR[s][1])*1000);
      for(const type of ['rotor-blades','stator-vanes']){
        const mesh=core.getObjectByName(n+'-'+type),limits=range(mesh,'x');
        intervals.push(limits);
        if(type==='rotor-blades'){starts.push(limits[0]);rows[n]=limits[1]-limits[0]}
      }
    }
    pitch[kind]=starts.slice(1).map((x,i)=>1000*(x-starts[i]));
  }
  intervals.sort((a,b)=>a[0]-b[0]);
  const minRowGap=1000*Math.min(...intervals.slice(1).map((v,i)=>v[0]-intervals[i][1]));
  assert(discError<.005&&minRowGap>0,'Shaft fit or blade row overlap');
  for(const [k,p] of Object.entries(pitch))for(const [i,d] of p.entries())
    assert(rows[k+'-'+(i+1)]*1000/d>.44&&rows[k+'-'+(i+1)]*1000/d<.52,'Axial chord/pitch of '+k);
  const lpc=core.getObjectByName('lpc-3-rotor-blades'),blade=lpc.geometry.attributes.position;
  const transform=new T.Matrix4();lpc.getMatrixAt(0,transform);
  const casing=find(core,'core-case'),ray=new T.Raycaster(),tipClearances=[];
  for(let i=blade.count-17;i<blade.count;i++){
    const v=new T.Vector3().fromBufferAttribute(blade,i).applyMatrix4(transform);
    ray.set(v,new T.Vector3(0,v.y,v.z).normalize());
    const hit=ray.intersectObjects(casing,false)[0];
    assert(hit,'LPC3 tip outside case');tipClearances.push(hit.distance*1000);
  }
  const tipMin=Math.min(...tipClearances);
  const tipMax=Math.max(...tipClearances);
  assert(tipMin>0&&tipMax<4,'LPC3 tip clearance '+[tipMin,tipMax]);
  const jets=find(core,'combustor-flame'),injectors=find(core,'combustor-fuel-nozzle');
  assert(jets.length===4&&injectors.length===4,'Combustor quadrants');
  const angles=[];
  injectors.forEach((nozzle,q)=>{
    assert(nozzle.count===5&&jets[q].count===5,'Expected five injectors per quadrant');
    const [a,b]=range(nozzle,'x'),[c,d]=range(jets[q],'x');
    assert(a<b && Math.abs(b-c)<.001&&d>c,'Detached or reversed burner flame');
    for(let i=0;i<5;i++){
      const jet=new T.Matrix4();nozzle.getMatrixAt(i,transform);jets[q].getMatrixAt(i,jet);
      assert(transform.equals(jet),'Injection axis alignment');angles.push(Math.atan2(jet.elements[9],jet.elements[10]));
    }
  });
  assert(new Set(angles.map(v=>v.toFixed(4))).size===20,'Duplicated injector positions');
  const {root,assemblies,surfaces}=aircraft('plain',256);
  const byPart=id=>assemblies.filter(p=>p.id===id);
  const angle=n=>T.MathUtils.radToDeg(n.quaternion.angleTo(new T.Quaternion()));
  const pose=(k,v)=>{surfaces.set(k,v);surfaces.update(10)};
  function near(a,b){return Math.abs(a-b)<.001}
  for(const roll of [-1,-.5,0,.5,1]){
    pose('roll',roll);
    for(const wing of byPart('wing')){
      const panels=find(wing.group,'spoiler'),flight=panels.filter(p=>p.userData.spoilerRole==='flight');
      assert(panels.length===6&&flight.length===4,'Wing spoiler identification');
      const raised=roll*wing.offset.z<0;
      for(const panel of panels){
        const deflection=angle(panel);
        if(panel.userData.spoilerRole==='ground'||!raised)assert(near(deflection,0),'Opposite or ground spoiler deployed with roll');
        else assert(deflection>0&&deflection<=32.001&&(!near(Math.abs(roll),1)||near(deflection,32)),'Flight spoiler roll mixing');
      }
    }
  }
  pose('spoiler',1);
  assert(find(root,'spoiler').every(p=>near(angle(p),48)),'Full speed brake/roll combination');
  const trim=[];
  for(const input of [-1,1]){
    pose('trim',input);const a=find(root,'stabilizer-trim').map(s=>T.MathUtils.radToDeg(s.rotation.z));
    assert(a.length===2&&a.every(d=>near(d,input===1?10:-4)),'Stabilizer trim direction/range');trim.push(a[0]);
  }
  const wicks={};
  for(const [name,parent,count] of [['aileron-static-wicks','aileron',4],['elevator-static-wicks','elevator',6],['rudder-static-wicks','rudder',4],['wingtip-static-wicks','',4]]){
    const groups=find(root,name);
    wicks[name]=groups.reduce((s,p)=>s+p.userData.wickCount,0);
    assert(wicks[name]===count && groups.every(p=>(!parent||p.parent.name===parent)&&p.geometry.attributes.position.count>12),'Static discharger '+name);
  }
  const expectedParts={'apu-inlet-door':1,'apu-exhaust':1,'tail-skid':1,'elevator-feel-pitots':1,'dorsal-beacon':1,'ventral-beacon':1,
    'tail-position-strobe':1,'wingtip-clear-cover':2,'wingtip-white-strobe':2,'flight-deck-yoke':2,'flight-deck-displays':1};
  for(const [n,count] of Object.entries(expectedParts))assert(find(root,n).length===count,'Missing '+n);
  const intake=root.getObjectByName('apu-inlet-door');assert(meshBounds(intake).max.z<0,'APU inlet on wrong side');
  const apu=root.getObjectByName('apu-exhaust');root.updateMatrixWorld(true);root.updateWorldMatrix(true,true);
  const origin=root.localToWorld(new T.Vector3(1431,873.9,0));
  ray.set(origin,new T.Vector3(-1,0,0));
  const outletHits=ray.intersectObject(apu);
  assert(outletHits.length>0 && outletHits[0].distance/.0254>10,'APU outlet capped near lip');
  const tail=byPart('tail')[0].group;
  const tailMeshes=[];tail.traverse(o=>{if(o.isMesh)tailMeshes.push(o)});
  let apuSamples=0;
  for(const setting of [-1,0,1]){
    pose('trim',setting);root.updateMatrixWorld(true);
    for(let j=0;j<24;j++)for(const radius of [1.6,3.9,4.9]){
      const a=(j+.37)*Math.PI/12,eye=root.localToWorld(new T.Vector3(1431,873.9+radius*Math.sin(a),radius*Math.cos(a)));
      ray.set(eye,new T.Vector3(-1,0,0));const wall=ray.intersectObject(apu)[0];
      assert(wall,'Missing APU inner-wall sample '+[setting,j,radius]);
      const stabilizer=ray.intersectObjects(tailMeshes,false)[0];
      assert(!stabilizer||stabilizer.distance>=wall.distance-.00001,'Tailplane projects into APU bore '+[setting,j,radius]);
      apuSamples++;
    }
  }
  for(const e of byPart('engine')){
    const side=e.group.userData.engineSide,chine=e.group.getObjectByName('nacelle-inboard-chine'),b=meshBounds(chine);
    const drain=e.group.getObjectByName('fan-cowl-latches-and-drain');
    assert(side*b.getCenter(new T.Vector3()).z<191.5&&b.max.x<544&&meshBounds(drain).max.x<544,'Inboard chine or reverse clearance');
  }
  for(const wing of byPart('wing')){
    const c=wing.group.getObjectByName('wingtip-navigation').material.color;
    assert(wing.offset.z>0?c.r>c.g:c.g>c.r,'Port red/starboard green');
  }
  assert(root.getObjectByName('flight-deck-displays').geometry.attributes.position.count===24,'Six cockpit displays');
  return {rotorDiscs:17,bladeRows:intervals.length,stagePitchMm:pitch,minBladeRowGapMm:minRowGap,
    maxDiscShaftErrorMm:discError,lpToHpRadialGapMm:1000*(shaftR[1][0]-shaftR[0][1]),lpc3TipClearanceMm:[tipMin,tipMax],
    nozzles:angles.length,flames:20,trimDegrees:trim,staticWicks:wicks,apuBoreRays:apuSamples,apuVisibleBoreDepthIn:outletHits[0].distance/.0254-2};
};
