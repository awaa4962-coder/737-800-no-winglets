// Serialize this function into a fresh lesson document, passing its lessonApp.
module.exports = async function serviceInteriorCheck(app) {
  const T=await import('three'),api=app.panels,root=app.root;
  const expect=(condition,message)=>{if(!condition)throw Error(message);};
  const round=n=>Number(n.toFixed(3)),vec=()=>new T.Vector3();
  const close=async id=>{await api.set(id,0,true);root.updateMatrixWorld(true);};
  const open=async(id,f=1)=>{await api.set(id,f,true);root.updateMatrixWorld(true);};
  const visible=node=>{for(let p=node;p;p=p.parent)if(!p.visible)return false;return true;};
  const named=name=>root.getObjectByName(name),rack=id=>named(id+'-equipment');

  // Material batching keeps each mounting frame intact. Weld coincident
  // coordinates and recover triangle-connected islands in local CAD inches.
  function islands(owner,materialName){
    owner.updateWorldMatrix(true,true);
    const inverse=owner.matrixWorld.clone().invert(),parts=[];
    owner.traverse(mesh=>{
      if(!mesh.isMesh||mesh.material.name!==materialName)return;
      const pos=mesh.geometry.attributes.position,index=mesh.geometry.index,parents=[],unique=new Map(),points=[],ids=[];
      const matrix=new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld);
      function find(i){
        while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}
        return i;
      }
      for(let i=0;i<pos.count;i++){
        const p=vec().fromBufferAttribute(pos,i).applyMatrix4(matrix);
        const key=p.toArray().map(n=>Math.round(n*10000)).join('/');
        if(!unique.has(key)){unique.set(key,points.length);parents.push(points.length);points.push(p);}
        ids.push(unique.get(key));
      }
      for(let i=0,n=index?index.count:pos.count;i<n;i+=3){
        const a=find(ids[index?index.getX(i):i]);
        for(let j=1;j<3;j++)parents[find(ids[index?index.getX(i+j):i+j])]=a;
      }
      const groups=new Map();
      points.forEach((p,i)=>{
        const group=find(i);
        if(!groups.has(group))groups.set(group,[]);
        groups.get(group).push(p);
      });
      for(const group of groups.values()){
        const box=new T.Box3().setFromPoints(group);
        parts.push({points:group,size:box.getSize(vec()),center:box.getCenter(vec()),min:box.min,max:box.max});
      }
    });
    return parts;
  }

  const result={packs:{},inletActuators:{}};
  try{
    for(const id of ['pack-left','pack-right','external-power','pneumatic','apu-inlet'])
      expect(!rack(id),'Expected fresh unopened '+id);
    for(const id of ['ram-air-left','ram-air-right'])expect(!named(id+'-inlet-duct'),'Eager inlet '+id);
    let firstMaterials;
    for(const id of ['pack-left','pack-right']){
      await open(id);
      const equipment=rack(id);
      expect(equipment&&visible(equipment),'Missing visible PACK equipment '+id);
      if(id==='pack-left')expect(!rack('pack-right'),'First left opening also populated right PACK');
      const fins=islands(equipment,'Maintenance brushed').filter(part=>
        part.size.x>12&&part.size.x<14&&part.size.y<.27&&part.size.z>.27&&part.size.z<.46);
      const banks=[fins.filter(p=>p.center.y<0),fins.filter(p=>p.center.y>0)];
      expect(banks.every(bank=>bank.length>=20),'Missing one or both plate-fin cores '+id);
      const mats=new Set(equipment.children.filter(c=>c.isMesh).map(c=>c.material));
      if(firstMaterials)expect([...mats].filter(m=>firstMaterials.has(m)).length>=8,'PACK finishes lost sharing');
      else firstMaterials=mats;
      await close(id);
      expect(!visible(equipment),'Closed PACK is still visible '+id);
      await open(id);
      expect(rack(id)===equipment&&visible(equipment),'PACK rebuilt on repeat opening '+id);
      result.packs[id]={coreFinRows:banks.map(bank=>bank.length),materialBatches:mats.size,cached:true};
      await close(id);
    }
    await open('external-power');
    const pins=islands(rack('external-power'),'MS90362 copper contacts').sort((a,b)=>a.center.x-b.center.x);
    const main=pins.filter(p=>p.size.x>.44),control=pins.filter(p=>p.size.x<.36);
    expect(pins.length===6&&main.length===4&&control.length===2,'Wrong receptacle contact count');
    const rows=main.map(p=>p.center.y).sort((a,b)=>a-b),cols=main.map(p=>p.center.x).sort((a,b)=>a-b);
    expect(rows[2]-rows[1]>.95&&cols[2]-cols[1]>1.1,'Main copper pins lost their two rows or columns');
    expect(control.every(p=>p.center.x>cols[3]+1.2&&p.min.z>main[0].min.z-.04&&
      p.max.z<main[0].max.z-.2&&p.size.z>.3),'Auxiliary contacts lost their recessed tips');
    expect(main.every(p=>p.size.z>.65&&p.size.z<.9),'Incorrect main contact protrusion');
    const outer=named('114AR-exterior-placard');
    expect(outer?.material?.map?.image?.width>=1024,'Missing high-resolution exterior 114AR legend');
    await close('external-power');expect(visible(outer),'Closing omitted exterior power legend');
    result.p19={power:main.length,control:control.length,largeDiameter:round(main[0].size.x),
      smallDiameter:round(control[0].size.x),tipSetback:round(main[0].max.z-control[0].max.z)};

    await open('pneumatic');
    const start=rack('pneumatic'),metal=islands(start,'Maintenance brushed'),cast=islands(start,'Maintenance cast');
    const sockets=metal.filter(p=>p.size.x>3.6&&p.size.x<3.9&&Math.abs(p.size.x-p.size.y)<.05&&p.size.z>1.5);
    expect(sockets.length===1,'Expected one machined start-air coupling');
    const socket=sockets[0],radii=socket.points.filter(p=>Math.abs(p.z-socket.max.z)<.018)
      .map(p=>Math.hypot(p.x-socket.center.x,p.y-socket.center.y));
    expect(radii.length>30&&Math.min(...radii)>1.20&&Math.min(...radii)<1.33&&Math.max(...radii)>1.48,
      'Start fitting has no open bore or annular lip');
    const neck=socket.points.filter(p=>Math.abs((p.z-socket.min.z)-1.08)<.02)
      .map(p=>Math.hypot(p.x-socket.center.x,p.y-socket.center.y));
    expect(neck.length&&Math.abs(2*Math.max(...neck)-3)<.06,'Incorrect nominal 3-inch spigot');
    const lugs=cast.filter(p=>Math.abs(Math.hypot(p.center.x-socket.center.x,p.center.y-socket.center.y)-1.65)<.06&&
      Math.abs(p.size.z-.48)<.04);
    expect(lugs.length===3,'Wrong air-start bayonet lug count');
    const angles=lugs.map(p=>Math.atan2(p.center.y-socket.center.y,p.center.x-socket.center.x)).sort((a,b)=>a-b);
    const spacing=angles.map((a,i)=>T.MathUtils.radToDeg((angles[(i+1)%3]-a+Math.PI*2)%(Math.PI*2)));
    expect(spacing.every(s=>Math.abs(s-120)<1.5),'Incorrect bayonet clocking');
    expect(cast.some(p=>Math.abs(p.size.x-2.205)<.09&&p.size.z<.40),'Missing flapper plate inside receiver');
    expect(metal.some(p=>Math.abs(p.size.x-2.28)<.07&&p.size.y<.28&&p.size.z<.28),'Missing flapper hinge pin');
    result.airStart={receivers:sockets.length,spigotOD:round(2*Math.max(...neck)),boreID:round(2*Math.min(...radii)),
      lugSpacingDeg:spacing.map(round),flapper:true};
    await close('pneumatic');

    for(const id of ['apu-inlet','ram-air-left','ram-air-right']){
      await open(id,.16);
      const leaf=api.get(id).leaf,links=named(id+'-actuation'),jack=links?.getObjectByName('door-actuator-and-piston');
      expect(jack&&visible(jack),'Missing inlet door actuator '+id);
      const [body,shaft,gland,end]=jack.children,up=new T.Vector3(0,1,0);
      function measure(){
        const direction=up.clone().applyQuaternion(body.quaternion);
        const fixed=body.position.clone().addScaledVector(direction,-body.scale.y/2);
        const footOfPiston=shaft.position.clone().addScaledVector(direction,-shaft.scale.y/2);
        const eye=shaft.position.clone().addScaledVector(direction,shaft.scale.y/2);
        expect(footOfPiston.distanceTo(gland.position)<.002&&eye.distanceTo(end.position)<.002,
          'Broken actuator chain '+id);
        return {fixed,pin:leaf.worldToLocal(end.getWorldPosition(vec())),travel:shaft.scale.y,direction};
      }
      const first=measure();
      await open(id,.72);measure();await open(id);const last=measure();
      const stroke=Math.abs(last.travel-first.travel);
      expect(first.fixed.distanceTo(last.fixed)<.002&&first.pin.distanceTo(last.pin)<.002,'Drifting actuator anchor '+id);
      expect(stroke>.10&&first.direction.angleTo(last.direction)>.012,'Static inlet actuator '+id);
      result.inletActuators[id]={measuredStroke:round(stroke),anchorsAttached:true};
      await close(id);expect(!visible(jack),'Closed inlet retained visible mechanism '+id);
    }
    return result;
  }finally{
    await api.reset(true);
  }
};
