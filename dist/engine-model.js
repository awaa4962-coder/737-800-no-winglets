import {TAU,quarter,vertex,alloy,profileInMetres,mesh,sweep,blades,flowRadius,coreCase,caseThickness,lowShaftRadius,highShaftRadius,innerCase,pitchAt,rotorDisc,sleeveShaft,shaftMetal,lastTurbineRotor} from './engine-fan-stage.js';
export {flowRadius,lastTurbineRotor};
import * as T from 'three';
import {stations,reading} from './engine-flow.js';
import {ductSampler,studyX} from './bypass-duct.js';
import {exhaustAxisY,hotExit,hotStreamRadius} from './engine-shell.js';
import {createMaterialPool} from './model-geometry.js';

const dark=alloy(0x38484f), wall=alloy(0x68777d), fanMetal=alloy(0x7b909b,.73,.31);
const coldMetal=alloy(0xb1b9b3,.68),hotMetal=alloy(0x987f64,.60),bronze=alloy(0xb49a70),joint=alloy(0x394750);
const edge=alloy(0xc47f50,.44);edge.side=T.DoubleSide;
function casing(sectors,edges,outline,thickness,mat,name='') {
  const inner=outline.map(([x,r])=>[x,r-thickness]);
  const shape=[...outline,...inner.slice().reverse(),outline[0]];
  sectors.forEach((group,q)=>{
    const a=q*quarter;
    const wall=sweep(group,shape,mat,a,quarter,12);
    wall.name=name;wall.userData.flowOccluder=true;
    if(name==='core-case'||name==='combustor-outer-liner')wall.renderOrder=-1;
    const pos=[],idx=[];
    outline.forEach(([x,r],i)=>{
      pos.push(...vertex(x,r,a),...vertex(x,inner[i][1],a));
      if(i){const b=i*2;idx.push(b-2,b,b-1,b-1,b,b+1)}
    });
    mesh(edges[q],pos,idx,edge);
  });
}
function ring(parent,x,r,w,h,mat,start=0,arc=TAU) {
  return sweep(parent,[[x,r-h],[x,r],[x+w,r],[x+w,r-h],[x,r-h]],mat,start,arc,Math.ceil(40*arc/TAU));
}
function tube(parent,points,rad,mat){
  const curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
  const m=new T.Mesh(new T.TubeGeometry(curve,Math.max(12,points.length*4),rad,7,false),mat);parent.add(m);
}
function bolts(sectors,x,r,n){
  const geo=new T.CylinderGeometry(.009,.009,.012,6),m=new T.Matrix4();
  for(let q=0;q<4;q++){
    const b=new T.InstancedMesh(geo,joint,n/4);
    for(let i=0;i<b.count;i++){
      const a=q*quarter+quarter*(i+.5)/b.count;
      m.makeRotationZ(Math.PI/2);m.setPosition(...vertex(x,r,a));b.setMatrixAt(i,m);
    }
    sectors[q].add(b);
  }
}
const corePath=profileInMetres([
 [457.2,.43],[481.9,.45],[497.8,.43],[506.1,.37],[527.9,.39],[541,.35],
 [566.2,.32],[573.9,.35],[589.4,.36],[598.2,.36],
 ...[611.5,628.2,635.5,642.4,656.3].map(x=>[x,hotStreamRadius(Math.min(hotExit,studyX(x)))])
]);
const bypassPath=profileInMetres([
 [457.2,.65],[482.8,.67],[496.4,.67],[505.6,.69],[515.8,.70],[531.8,.73],
 [545.3,.77],[568.1,.76],[579.7,.75],[589.4,.73],[598.6,.71],[609.3,.69],[623.8,.69]
]);
function stream(parent,branch,points,color,initialDuct){
  const group=new T.Group();parent.add(group);
  const bypass=branch==='bypass',trails=bypass?[.18,.61,1.06]:[.25,.68,1.12];
  const base=new T.LineBasicMaterial({color,transparent:true,opacity:bypass?.87:.51,toneMapped:false});
  const lines=trails.map(()=>new T.Line(new T.BufferGeometry(),base));group.add(...lines);
  const tip=new T.ConeGeometry(.022,.085,9);tip.rotateZ(-Math.PI/2);
  const count=36,beads=new T.InstancedMesh(bypass?tip:new T.SphereGeometry(.014,8,5),new T.MeshBasicMaterial({color,toneMapped:false}),count);
  beads.instanceMatrix.setUsage(T.DynamicDrawUsage);beads.frustumCulled=false;group.add(beads);
  const loc=new T.Vector3();
  let duct=initialDuct,quadrant=0;
  function locate(x,a,out){
    a+=quadrant*quarter;
    if(!bypass||x<studyX(496.4)){
      out.fromArray(vertex(x,flowRadius(points,x),a));if(!bypass)out.y+=exhaustAxisY(x);return out;
    }
    return duct(x,.61,a,out);
  }
  function fitDuct(sample,q=0){
    duct=sample;quadrant=q;
    for(let i=0;i<lines.length;i++){
      const line=lines[i];line.geometry.dispose();
      line.geometry=new T.BufferGeometry().setFromPoints(points.map(([x])=>locate(x,trails[i],new T.Vector3())));
    }
  }
  fitDuct(initialDuct);
  let times=[],xs=[],duration=1;const matrix=new T.Matrix4();
  function configure(key){
    const refs=stations.filter(s=>s.stream==='common'||s.stream===branch).map(s=>[s.x,reading(s,key).kmh/3.6]);
    // For static operation incoming tracers start inside the capture region, not in stationary far-field air.
    const first=key==='ground'?studyX(475.6):points[0][0],last=points.at(-1)[0];times=[0];xs=[first];
    for(let i=1;i<=160;i++){
      const x=first+(last-first)*i/160,mid=(x+xs[i-1])/2;
      let j=0;while(j<refs.length-2&&refs[j+1][0]<mid)j++;
      const [s,v]=refs[j],[e,w]=refs[j+1];const speed=T.MathUtils.lerp(v,w,T.MathUtils.clamp((mid-s)/(e-s),0,1));
      times.push(times[i-1]+(x-xs[i-1])/Math.max(1,speed));xs.push(x);
    }
    duration=times.at(-1);
  }
  function tick(t){
    if(!group.visible)return;
    for(let i=0;i<count;i++){
      const age=(t*.003+i/count*duration)%duration;
      let lo=0,hi=times.length-1;while(hi-lo>1){const m=(hi+lo)>>1;if(times[m]<=age)lo=m;else hi=m}
      const x=T.MathUtils.lerp(xs[lo],xs[hi],(age-times[lo])/(times[hi]-times[lo]));
      matrix.makeScale(bypass?1:1.75,1,1);matrix.setPosition(locate(x,trails[i%trails.length],loc));beads.setMatrixAt(i,matrix);
    }
    beads.instanceMatrix.needsUpdate=true;
  }
  return {group,configure,tick,fitDuct,locate};
}
// Circle the fixed annular dome with twenty injectors. Each plume starts at
// its own injector mouth and broadens downstream between the two liners.
function combustorInjection(root,flames){
  const rings=16;
  function loft(rows,flame=false){
    const pos=[],idx=[];
    rows.forEach(([x,r,w,h],i)=>{
      const prev=rows[Math.max(0,i-1)],next=rows[Math.min(i+1,rows.length-1)];
      const axis=new T.Vector2(next[0]-prev[0],next[1]-prev[1]).normalize();
      for(let j=0;j<=rings;j++){
        const a=j*TAU/rings,delta=h*Math.cos(a);
        // Plume sections are normal to the engine axis. The injector turns
        // from its case boss to point axially into the combustor dome.
        pos.push(x-(flame?0:axis.y)*delta,w*Math.sin(a),r+(flame?1:axis.x)*delta);
        if(i&&j){const k=i*(rings+1)+j;idx.push(k-rings-2,k-1,k,k-rings-2,k,k-rings-1)}
      }
    });
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();
    return g;
  }
  const tip=studyX(572.6),radius=.332;
  const nozzle=loft([[569.9,.455,.021],[569.9,.448,.021],[569.9,.443,.011],[570.25,.402,.011],
    [570.9,.356,.010],[571.55,.335,.012],[572,.332,.014],[572.6,radius,.014]].map(([s,r,w])=>[studyX(s),r,w,w]));
  const plume=loft([[tip,radius,.010,.010],[tip+.017,radius+.001,.015,.013],
    [studyX(575.6),.337,.030,.022],[studyX(578.7),.345,.040,.027],
    [studyX(583.1),.354,.034,.024],[studyX(587.3),.356,.013,.010],[studyX(588.4),.356,.002,.002]],true);
  const flameMat=new T.MeshBasicMaterial({color:0xffac68,transparent:true,opacity:.24,depthWrite:false,side:T.DoubleSide});
  // Both faces use identical unlit colour/alpha and never write depth.
  // Their blending therefore commutes, including where an opaque liner
  // occludes one of the two faces. Rasterise each physical triangle once.
  flameMat.forceSinglePass=true;
  for(let q=0;q<4;q++){
    const injectors=new T.InstancedMesh(nozzle,bronze,5),jets=new T.InstancedMesh(plume,flameMat,5);
    injectors.name='combustor-fuel-nozzle';jets.name='combustor-flame';
    for(let i=0;i<5;i++){
      const m=new T.Matrix4().makeRotationX(-(q*5+i+.5)*TAU/20);
      injectors.setMatrixAt(i,m);jets.setMatrixAt(i,m);
    }
    root.add(injectors);flames.add(jets);
  }
}
export function makeEngine(shareMaterials=createMaterialPool()){
  const root=new T.Group(),low=new T.Group(),high=new T.Group();
  root.name='engine-study-core';low.name='low-pressure-spool';high.name='high-pressure-spool';
  low.userData.dynamicTransform=true;high.userData.dynamicTransform=true;
  root.add(low,high);
  function quadrants(name){
    return Array.from({length:4},(_,q)=>{
      const group=new T.Group();group.name=name+'-'+q;root.add(group);return group;
    });
  }
  const sectors=quadrants('case-sector'),edges=quadrants('case-cut-edge'),flames=new T.Group();
  root.add(flames);
  const sampleDuct=ductSampler();
  // Axial stations in CAD inches; radial dimensions and blade chords in metres.
  // The front rotor (spinner, spiral and fan) is supplied by the installed nacelle.
  casing(sectors,edges,coreCase,caseThickness,wall,'core-case');
  for(const x of [521.1,544.4,566.7,587,604.9].map(studyX)){
    const r=flowRadius(coreCase,x);
    casing(sectors,edges,[[x,r+.008],[x+.018,flowRadius(coreCase,x+.018)+.008]],.012,bronze);bolts(sectors,x,r+.002,28);
  }
  sleeveShaft(low,'low-pressure-shaft',studyX(496.4),studyX(607.45),lowShaftRadius,.042,shaftMetal);
  // The LP shaft passes through this independent, hollow HP shaft (6 mm radial clearance).
  sleeveShaft(high,'high-pressure-shaft',studyX(528.4),studyX(594),highShaftRadius,.071,bronze);
  sweep(low,profileInMetres([[496.55,lowShaftRadius],[496.55,.231],[500.6,.245],[509.25,.260],
    [509.25,.248],[501,.234],[497.5,lowShaftRadius],[496.55,lowShaftRadius]]),dark);
  function stage(rotor,name,station,interval,hub,count,mat,turbine=false) {
    const x=studyX(station),spacing=pitchAt(station,interval);
    const bore=rotor===low?lowShaftRadius:highShaftRadius;
    rotorDisc(rotor,name,x,hub,spacing,bore,mat);
    // Blade tip profiles follow the actual case along their axial chord.
    // These are visible teaching clearances, not an OEM running-clearance schedule.
    const clearance=turbine?.003:.0025;
    blades(rotor,x,hub,d=>innerCase(x+d)-clearance,spacing*.47,count,mat,turbine?.048:-.048,
      turbine?-.13:-.16,turbine?.045:-.024,name+'-rotor-blades');
    const hpt=name==='hpt-1',guideX=x+spacing*(hpt?-.39:turbine?-.46:.53);
    blades(sectors,guideX,hub+.006,d=>innerCase(guideX+d)+.0003,spacing*(hpt?.32:.40),
      count+4,wall,.035,turbine?.27:.105,turbine?.063:.02,name+'-stator-vanes');
  }
  for(let i=0;i<3;i++)stage(low,'lpc-'+(i+1),509.5+i*6.1,6.1,.260+i*.014,36+i*2,coldMetal);
  for(let i=0;i<9;i++)stage(high,'hpc-'+(i+1),529.2+i*4.02,4.02,.248+.004*i,34+i*2,i%2?coldMetal:fanMetal);
  casing(sectors,edges,profileInMetres([[569.3,.329],[573.4,.402],[577.8,.431],[585.1,.425],[589.9,.402]]),.012,hotMetal,'combustor-outer-liner');
  casing(sectors,edges,profileInMetres([[569.6,.248],[574.9,.24],[584.6,.284],[589.9,.300]]),.012,hotMetal,'combustor-inner-liner');
  for(let j=0;j<5;j++)sectors.forEach((s,q)=>ring(s,studyX(574.9+j*2.5),.422,.009,.009,bronze,q*quarter,quarter));
  combustorInjection(root,flames);
  stage(high,'hpt-1',591.9,4.8,.292,50,hotMetal,true);
  const lptStations=[596.7,600.38,604.06,607.7];
  for(let i=0;i<3;i++){
    const interval=lptStations[i+1]-lptStations[i];
    stage(low,'lpt-'+(i+1),lptStations[i],interval,.30-i*.012,48+i*3,i%2?bronze:hotMetal,true);
  }
  const lastPitch=pitchAt(604.06,3.64),lastGuide=studyX(607.7)-.46*lastPitch;
  blades(sectors,lastGuide,.270,d=>innerCase(lastGuide+d)+.0003,lastPitch*.40,61,wall,.035,.27,.063,'lpt-4-stator-vanes');
  for(const a of [2.15,2.45,2.70,3.1,3.38,4.0,4.32,5.0]){
    tube(sectors[Math.floor(a/quarter)],[vertex(studyX(521.6),.58,a),vertex(studyX(530.3),.57,a+.05),vertex(studyX(551.2),.494,a+.19),vertex(studyX(566.7),.48,a+.19),vertex(studyX(572.5),.49,a+.27)],.009,bronze);
  }
  const flows={core:stream(root,'core',corePath,0xffae57),bypass:stream(root,'bypass',bypassPath,0x178ea8,sampleDuct)};
  const beacon=new T.Mesh(new T.TorusGeometry(.047,.006,8,32),new T.MeshBasicMaterial({color:0xfcf7d2,depthTest:false}));beacon.renderOrder=3;root.add(beacon);
  let cut=0;
  function setCut(q,duct){
    cut=q;root.userData.cutQuadrant=q;
    sectors.forEach((s,i)=>s.visible=i!==q);
    edges.forEach((s,i)=>s.visible=q>=0&&(i===q||i===(q+1)%4));
    const orientation=Math.max(0,q);
    flames.visible=q>=0;
    flows.bypass.fitDuct(duct,orientation);flows.core.fitDuct(null,orientation);
  }
  function stationPoint(s,out){
    if(flows[s.stream])return flows[s.stream].locate(s.x,.75,out);
    return out.set(...vertex(s.x,s.r,.75+Math.max(0,cut)*quarter));
  }
  setCut(0,sampleDuct);
  shareMaterials(root);
  return {root,beacon,flows,stationPoint,setCut,select(s){stationPoint(s,beacon.position)},
    tick(t){low.rotation.x=-t*.79;high.rotation.x=-t*1.31;Object.values(flows).forEach(f=>f.tick(t))}};
}
