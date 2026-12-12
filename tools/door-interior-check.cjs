// Runs in the viewer document on a fresh aircraft, before other panel surveys.
// All ray probes use the opened leaf's actual world transform.
module.exports=async function doorInteriorCheck(app){
  const T=await import('three'),{panels,root}=app;
  const ids=['door-l1','door-r1','door-l2','door-r2','exit-lf','exit-rf','exit-la','exit-ra','cargo-forward','cargo-aft'];
  const countInteriors=()=>root.getObjectsByProperty('name','door-inner-fittings').length;
  const check=(ok,detail)=>{if(!ok)throw Error(detail);};
  const initialInteriors=countInteriors(),windows=[],aisleSightlines=[];
  let aftCrownOcclusion;
  function pixelCheck(){
    // Reproduce the overwing-cabin capture, including the fractional CSS
    // viewport width used by the camera before the screenshot is rasterized.
    const width=1094.40625,height=828,target=root.localToWorld(new T.Vector3(644,846,0));
    const cam=new T.PerspectiveCamera(75,width/height,.03,450);
    cam.position.copy(target).addScaledVector(new T.Vector3(-1,.025,-.04).normalize(),2.14);
    cam.lookAt(target);cam.updateMatrixWorld();
    const ray=new T.Raycaster(),xy=new T.Vector2(),meshes=[];
    root.traverseVisible(o=>{if(o.isMesh&&!o.userData.renderBatch)meshes.push(o);});
    function belongs(object,test){
      for(let o=object;o;o=o.parent)if(test(o))return true;
      return false;
    }
    const surfaces={};let patchHits=0,upperEdgeHits=0,tailBehind=0,centre;
    for(let y=355;y<=372;y++)for(let x=520;x<=536;x++){
      xy.set((x+.5)/width*2-1,1-(y+.5)/height*2);ray.setFromCamera(xy,cam);
      const hits=ray.intersectObjects(meshes,false),first=hits[0];
      check(first&&belongs(first.object,o=>o.name==='continuous-passenger-cabin'),
        'Tail or sky visible above aft galley at pixel '+x+','+y);
      const name=first.object.name;surfaces[name]=(surfaces[name]||0)+1;
      const fin=hits.find(hit=>belongs(hit.object,o=>o.userData.part==='tail'));
      if(fin){check(first.distance<fin.distance,'Aft interior is behind tail geometry');tailBehind++;}
      if(y===355)upperEdgeHits++;else patchHits++;
      if(x===528&&y===364){
        check(fin,'Centre probe missed the physical dorsal fin');
        centre={first:name,interiorMetres:+first.distance.toFixed(4),tailMetres:+fin.distance.toFixed(4)};
      }
    }
    return {fov:75,patchHits,upperEdgeHits,tailBehind,centre,surfaces};
  }
  function firstCabinHit(label,start,direction,requireEnd){
    const p=new T.Vector3(...start),out=new T.Vector3(...direction);
    const origin=root.localToWorld(p.clone()),end=root.localToWorld(p.clone().add(out));
    const ray=new T.Raycaster(origin,end.sub(origin).normalize());
    const geometry=[];root.traverseVisible(o=>{if(o.isMesh&&!o.userData.renderBatch)geometry.push(o);});
    const hit=ray.intersectObjects(geometry,false)[0];
    check(hit,'Unobstructed cabin sightline: '+label);
    let owner=hit.object;
    while(owner&&!owner.name.endsWith('-cabin-cross-section'))owner=owner.parent;
    check(owner,'Exterior visible down cabin sightline '+label+' ('+hit.object.name+')');
    const station=root.worldToLocal(hit.point.clone()).x;
    if(requireEnd)check(direction[0]>0?station>1200:station<100,'Premature aisle partition at '+station+' on '+label);
    aisleSightlines.push({label,firstInterior:hit.object.name,stationInches:Number(station.toFixed(2))});
  }
  check(initialInteriors===0,'Unexpected passenger/cargo interior before first opening');
  let independentBuilds=0,hiddenOnClose=0,reusedOnReopen=0;
  const progressive=[];
  for(const id of ids){
    const e=panels.get(id);
    check(e&&e.value===0,'Door was already open: '+id);
    if(id==='door-l1'||id==='cargo-forward'){
      await panels.set(id,1,false);
      check(!e.detailReady,'Detailed geometry blocked the beginning of the motion: '+id);
      panels.advance(1/60,false);panels.advance(1/60,false);
      check(e.value>0&&e.value<.1,'First mechanical pose missing: '+id);
      const essential=root.getObjectByName(id==='cargo-forward'?'cargo-first-opening-liner':'continuous-cabin-floor-and-aisle');
      check(essential,'No opening liner during initial separation: '+id);
      await panels.set(id,0,true);
      check(e.value===0,'Stale progressive command undid immediate reversal: '+id);
      progressive.push({id,essential:essential.name,reversed:true});
    }
    await panels.set(id,1,true);root.updateWorldMatrix(true,true);
    check(e.detailReady,'Precise pose returned without all interior geometry: '+id);
    const moving=e.leaf.getObjectByName('door-inner-fittings');
    const jamb=e.fixedInterferenceMeshes().find(m=>m.name==='doorway-frame');
    check(countInteriors()===++independentBuilds&&moving?.parent.visible&&jamb?.parent.visible,'Wrong lazy ownership: '+id);
    if(!id.startsWith('cargo-')){
      const glass=e.leaf.getObjectByName('rounded-double-pane-observation-window');
      check(glass?.material.transparent&&glass.material.opacity>0&&glass.material.opacity<1,'Missing transmissive window: '+id);
      glass.geometry.computeBoundingBox();
      const c=glass.geometry.boundingBox.getCenter(new T.Vector3());
      const side=Math.sign(c.z),outside=e.leaf.localToWorld(c.clone().add(new T.Vector3(0,0,side*15)));
      const inside=e.leaf.localToWorld(c.clone().add(new T.Vector3(0,0,-side*15)));
      const ray=new T.Raycaster(outside,inside.sub(outside).normalize());
      const sheets=[];
      for(const hit of ray.intersectObject(glass,false)){
        const z=e.leaf.worldToLocal(hit.point.clone()).z;
        if(!sheets.some(previous=>Math.abs(previous-z)<.001))sheets.push(z);
      }
      const opaque=e.leaf.getObjectsByProperty('isMesh',true).filter(m=>m!==glass);
      const opaqueHits=ray.intersectObjects(opaque,false).length;
      check(sheets.length===2&&opaqueHits===0,'Uncut or single-sheet observation window: '+id);
      windows.push({id,sheets:sheets.length,spacingInches:Number(Math.abs(sheets[0]-sheets[1]).toFixed(3)),opaqueHits});
    }
    if(id==='exit-rf'){
      aftCrownOcclusion=pixelCheck();
      for(const s of [-1,1]){
        const side=s>0?'aft':'forward';
        for(const y of [826,847,865])firstCabinHit('wing-'+side+'-axis-'+y,[609,y,0],[s,0,0],true);
        for(const z of [-1,1]){
          firstCabinHit('wing-'+side+'-upper-'+z,[609,851,z*4],[s,.11,z*.078],false);
          firstCabinHit('wing-'+side+'-lower-'+z,[609,850,z*4],[s,-.09,z*.052],false);
        }
      }
    }
    if(id==='door-r2')for(const z of [.08,.16,.27]){
      firstCabinHit('aft-crew-station-'+z,[1201,839,-14],[-1,.035,z],false);
    }
    await panels.set(id,0,true);
    check(!moving.parent.visible&&!jamb.parent.visible,'Closed door detail visible: '+id);hiddenOnClose++;
    await panels.set(id,1,true);
    check(countInteriors()===independentBuilds&&e.leaf.getObjectByName('door-inner-fittings')===moving&&
      e.fixedInterferenceMeshes().includes(jamb),'Opening rebuilt an existing assembly: '+id);
    reusedOnReopen++;await panels.set(id,0,true);
  }
  await Promise.all(['door-r2','door-l2'].map(id=>panels.set(id,1,true)));
  const room=root.getObjectByName('aft-cabin-cross-section');check(room?.visible,'Missing shared aft vestibule');
  await panels.set('door-r2',0,true);check(room.visible,'Second open doorway lost its vestibule');
  await panels.set('door-l2',0,true);check(!room.visible,'Closed vestibule still visible');
  const cabin=root.getObjectsByProperty('name','continuous-passenger-cabin');
  check(cabin.length===1,'Duplicate continuous cabin assemblies');
  check(!cabin[0].parent.visible,'Continuous cabin still visible after final close');
  await panels.set('exit-rf',1,true);await panels.set('door-l1',1,true);await panels.set('exit-rf',0,true);
  check(cabin[0].parent===root.getObjectByName('forward-cabin-cross-section')&&cabin[0].parent.visible,
    'Closing the wing exit removed the continuous cabin from the open forward vestibule');
  await panels.set('door-l1',0,true);check(!cabin[0].parent.visible,'Cross-zone close left cabin visible');
  return {initialInteriors,progressive,independentBuilds,hiddenOnClose,reusedOnReopen,windows,aisleSightlines,aftCrownOcclusion,sharedRoomVisibility:true,crossZoneHandoff:true};
};
