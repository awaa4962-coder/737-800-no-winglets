// Exercise actual installed paint, hinge matrices and new service fittings.
// All tolerances below are expressed in the model's native CAD inches.
function checkRetiredTraces(){
  const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
  const src=fs.readFileSync(path.join(__dirname,'../dist/engine-housing.js'),'utf8');
  const retired=new Set(['2478421bb65dbd14bc1a34b9f2d54a44a6b6536534a2cdeba09e7ec36546cc3f',
    '9451caecd05e458e68e9bd2aacf000921cc6fa546fd9d475f7845a2d2207e3b5']);
  // Check the old data by numerical identity, independent of names or whitespace.
  // Only irreversible digests are retained in the regression.
  const number='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
  const point='\\[\\s*'+number+'\\s*,\\s*'+number+'\\s*\\]';
  for(const [row] of src.matchAll(new RegExp('\\[\\s*(?:'+point+'\\s*,\\s*){64,}'+point+'\\s*,?\\s*\\]','g'))){
    const coordinates=row.match(new RegExp(number,'g')),bytes=Buffer.alloc(coordinates.length*8);
    coordinates.forEach((n,i)=>bytes.writeDoubleBE(Number(n),i*8));
    if(retired.has(createHash('sha256').update(bytes).digest('hex')))throw Error('Retired nacelle tracing reintroduced');
  }
}

async function probe(T,app,makeClearance){
  const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),{triangles,tree,clearance}=makeClearance(T,app.root);
  const fail=(ok,message)=>{if(!ok)throw Error('Nacelle: '+message);};
  const result=[],installedSections=[];
  for(const side of [1,-1]){
    const engine=app.assemblies.find(a=>a.id==='engine'&&a.group.userData.engineSide===side).group;
    const shell=engine.getObjectByName('nacelle'),pylon=engine.getObjectByName('pylon'),data=engine.userData;
    const fan=data.fanCowls,core=data.coreCowls,cz=side*191.5,cy=758.5;
    const lid='oil-access-'+(side===1?'left':'right'),doors=app.panels;
    const caster=new T.Raycaster();
    function ray(from,dir,meshes){
      caster.set(engine.localToWorld(from.clone()),dir.clone().transformDirection(engine.matrixWorld));
      return caster.intersectObjects(meshes,false);
    }
    const junctions=[],fanSkins=[];
    for(const leaf of fan.leaves)leaf.traverse(m=>{if(m.name==='fan-cowl-skin')fanSkins.push(m);});
    const inlet=shell.children.find(m=>m.name==='fan-cowl-skin');
    const seal=shell.getObjectByName('fan-cowl-aft-compression-seal');
    const radial=(x,dir,ms)=>ray(vec(x,cy,cz).addScaledVector(dir,71),dir.clone().negate(),ms);
    const painted=(x,dir,ms)=>radial(x,dir,ms).some(h=>Math.abs(h.face.normal.x)<.50);
    function boundary(x,dir,meshes,ends){
      let a=x-.48,b=x+.48;
      fail(painted(a,dir,meshes)===ends&&painted(b,dir,meshes)!==ends,'cannot bracket joint '+x);
      for(let i=0;i<16;i++){
        const m=(a+b)/2;
        if(painted(m,dir,meshes)===ends)a=m;else b=m;
      }
      return (a+b)/2;
    }
    app.root.updateMatrixWorld(true);
    // Raycast the actual painted casing and inner acoustic liner. Cover the
    // entire circumference at the entrance and near the fan, including both
    // sides of the shell's closing seam. Work in the engine's local inches.
    const liner=shell.getObjectByName('inlet-liner');
    const polarRadii=(mesh,x,inside)=>{
      const radii=[];
      for(let k=0;k<48;k++){
        const angle=(k+.015)*Math.PI/24,dir=vec(0,Math.sin(angle),side*Math.cos(angle));
        const hits=inside?ray(vec(x,cy,cz),dir,[mesh]):radial(x,dir,[mesh]);
        fail(hits.length,'open section at '+[side,mesh.name,x,k]);
        const p=engine.worldToLocal(hits[0].point.clone());
        radii.push(Math.hypot(p.y-cy,p.z-cz));
      }
      return radii;
    };
    const casing=polarRadii(inlet,482,false),mouth=polarRadii(liner,471.25,true),fanPlane=polarRadii(liner,489.6,true);
    const spread=r=>Math.max(...r)-Math.min(...r);
    const waist=casing[0]+casing[24],height=casing[12]+casing[36];
    fail(waist>80&&waist<92&&waist>height+4&&casing[0]>casing[24]+.25,'lost wide asymmetric cowl barrel '+side);
    fail(Math.min(...mouth)>25&&Math.max(...mouth)<32&&spread(mouth)>1.1,'lost noncircular inlet mouth '+side);
    fail(Math.min(...fanPlane)>29.5&&Math.max(...fanPlane)<30.6&&spread(fanPlane)<.55,'liner fails to blend into round fan shroud '+side);
    const minWall=Math.min(...casing.map((r,i)=>r-mouth[i]));
    fail(minWall>5,'inlet and cowl boundaries crossed '+side);
    const sag=[];
    for(const transverse of [-1,1]){
      // At the same transverse offset the crown departs farther from its
      // tangent than the lower cowling. A round or upside-down cowl fails.
      const z=cz+side*transverse*.52*casing[transverse>0?0:24];
      const intercept=s=>{
        const hits=ray(vec(482,cy+s*70,z),vec(0,-s,0),[inlet]);
        fail(hits.length,'missing crown or keel flank '+side);
        return Math.abs(engine.worldToLocal(hits[0].point.clone()).y-cy);
      };
      const upper=casing[12]-intercept(1),lower=casing[36]-intercept(-1);
      fail(lower>.3&&upper>lower+1,'lower shoulder loses its flatter curvature '+[side,upper,lower]);
      sag.push({upper,lower});
    }
    const contour={diameterIn:{width:waist,height},flankSagIn:sag,mouthRangeIn:spread(mouth),fanPlaneRangeIn:spread(fanPlane),
      minRadialSeparationIn:minWall,radialSamples:144};
    installedSections.push([...casing,...mouth,...fanPlane]);
    for(const angle of [-.77,-.4,0,.44,.79,2.35,2.78,Math.PI,3.60,3.91]){
      const dir=vec(0,Math.sin(angle),side*Math.cos(angle));
      for(const front of [true,false]){
        const nominal=(front?493:544)-1.5*Math.sin(angle),lo=boundary(nominal,dir,front?[inlet]:fanSkins,true);
        const hi=boundary(nominal,dir,front?fanSkins:core.surfaces,false),mm=(hi-lo)*25.4;
        fail(mm>=1.5&&mm<=2.0,'measured '+(front?'front':'aft')+' seam '+mm+' mm at '+angle);
        fail(radial((lo+hi)/2,dir,[front?inlet:seal]).length,'unbacked joint '+side+'/'+angle+'/'+front);
        junctions.push({station:front?'inlet':'torque box',angle,widthMm:+mm.toFixed(3)});
      }
    }
    await doors.set(lid,1,true);app.root.updateMatrixWorld(true);
    const oil=fan.accessories.getObjectByName('oil-tank'),visible=[];
    shell.traverseVisible(m=>{if(m.isMesh&&!m.userData.renderBatch)visible.push(m);});
    const optical={};
    for(const [feature,plate] of [['cap','OIL'],['sight','Oil reservoir calibrated gauge']]){
      let artwork;oil.traverse(m=>{if(m.isMesh&&m.material.name===plate)artwork=m;});
      fail(artwork,'missing physical '+plate+' face');
      artwork.geometry.computeBoundingBox();
      const target=engine.worldToLocal(artwork.localToWorld(artwork.geometry.boundingBox.getCenter(vec())));
      let hit=false;
      for(const dx of [0,.09,-.09,.21,-.19])for(const dy of [0,.09,-.09]){
        const line=vec(dx,dy,-1).normalize(),r=ray(target.clone().addScaledVector(line,42),line.negate(),visible);
        if(r.find(h=>!h.object.material.transparent)?.object===artwork)hit=true;
      }
      fail(hit,'oil '+feature+' hidden with fan cowls closed '+side);optical[feature]=hit;
    }
    await doors.set(lid,0,true);
    for(const entry of data.lockoutEntries){
      await doors.set(entry.id,1,true);
      fail(entry.leaf.parent.getObjectByName('lockout-release-mechanism')&&Math.abs(entry.leaf.rotation.x)>1.4,
        'lockout hatch did not expose mechanism '+entry.id);
      await doors.set(entry.id,0,true);
    }
    await core.ensure();
    const fixed=tree([shell.getObjectByName('inlet-aft-structure'),...shell.children.filter(m=>m.name==='fan-cowl-skin'),seal].flatMap(m=>triangles(m)));
    const pylonFixed=tree(triangles(pylon)),reverserHardware=[];
    shell.traverse(m=>{if(m.isMesh&&(m.name==='reverser-louvre-relief-and-keel-locks'||m.name==='lockout-release-mechanism'||m.name.startsWith('tr-lockout-')))reverserHardware.push(m);});
    const clip=new T.Box3(vec(529,655,cz-125),vec(560,895,cz+125));
    const motions={};
    const bodyMeshes=leaves=>{
      const all=[];for(const leaf of leaves)leaf.traverseVisible(m=>{if(m.isMesh)all.push({name:m.name||m.parent.name,traverse:f=>f(m)});});
      return all;
    };
    for(const mode of ['fan','core','both','reverse']){
      for(let i=0;i<=40;i++){
        const u=i/40;fan.set(mode==='fan'||mode==='both'?u:0,false,true);
        await core.set(mode==='core'||mode==='both'?u:0,true);data.reverser.move(mode==='reverse'?u:0);app.root.updateMatrixWorld(true);
        if(mode==='fan')clearance(fan.leaves,fixed,side+' inlet/shoulder/seal @ '+u);
        if(!pylonFixed.box.isEmpty()){
          clearance(reverserHardware,pylonFixed,side+' moving hardware / pylon @ '+mode+u);
          if(mode==='fan')clearance(fan.leaves,pylonFixed,side+' fan door / pylon @ '+u);
        }
        const frontOfCore=tree(bodyMeshes(core.leaves).flatMap(m=>triangles(m,clip)));
        clearance(fan.leaves,frontOfCore,side+' fan / C-duct @ '+mode+u);
      }
      motions[mode]=41;
    }
    // At initial unlatch the fan and C-duct travel on different clocks. This
    // frame once drove the lower C-duct return through an apparently shut fan lid.
    data.reverser.move(0);
    for(const [forward,aft] of [[.0486,.0225],[.05,.06],[0,.15],[0,.155],[0,.16],[0,.205]]){
      fan.set(forward,false,true);await core.set(aft,true);app.root.updateMatrixWorld(true);
      const fixed=tree(bodyMeshes(core.leaves).flatMap(m=>triangles(m,clip)));
      clearance(bodyMeshes(fan.leaves),fixed,side+' lower C-duct return @ '+forward+'/'+aft);
    }
    data.reverser.move(0);fan.set(0,false,true);await core.set(0,true);
    result.push({side,contour,junctions,oilSightLines:optical,motions,triangleCrossings:0});
  }
  const mirrorError=Math.max(...installedSections[0].map((r,i)=>Math.abs(r-installedSections[1][i])));
  fail(mirrorError<.025,'left/right nacelle profile mismatch '+mirrorError+' inches');
  for(const item of result)item.contour.enginePairMirrorErrorIn=mirrorError;
  return result;
}
module.exports=async function({run,pose,shot}){
  checkRetiredTraces();
  const machines=await run('('+probe.toString()+')(phase11.T,phase11.app,'+require('./mesh-clearance.cjs').toString()+')');
  for(const [key,target,offset,fov] of [
    ['01-nacelle-seams',[518,755,-191.5],[-.32,.06,-4.05],32],
    ['02-left-nacelle',[532,754,191.5],[-.85,.12,4.48],36],
    ['03-right-nacelle',[532,754,-191.5],[-.80,.10,-4.48],36],
    ['05-reverser-louvres',[571,746,-219],[.27,-.49,-2.91],34],
    ['05b-reverser-keel-latches',[575,720.6,-191.5],[.09,-.42,-.34],71],
    ['06-pylon',[581,796,-192],[.49,.34,-3.38],34],
    ['06b-pylon-aft-shields',[646,779,-198],[.73,-.22,-1.75],38]
  ]){await pose(target,offset,fov);await shot(key);}
  for(const [side,name] of [[-1,'04-oil-service-right'],[1,'04b-oil-service-left']]){
    const id='oil-access-'+(side>0?'left':'right');
    await run('phase11.app.panels.set("'+id+'",1,true).then(()=>true)');
    await pose([520,755,side*191.5-38],[.07,-.115,-1.16],43);await shot(name);
    await run('phase11.app.panels.set("'+id+'",0,true).then(()=>true)');
  }
  await run('phase11.app.panels.set("tr-lockout-right-outboard",1,true).then(()=>true)');
  await pose([558.8,765.8,-230.8],[.08,-.16,-.78],41);await shot('05c-lockout-access');
  await run('phase11.app.panels.set("tr-lockout-right-outboard",0,true).then(()=>true)');
  return machines;
};
