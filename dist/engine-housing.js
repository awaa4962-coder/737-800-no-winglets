import * as T from 'three';
import {fanX,axialScale,radialScale,studyX,outerWallXs,ductSampler,ductSector,ductBifurcations,sectionFace} from './bypass-duct.js';
import {fanCowl,exhaustAssembly} from './engine-shell.js';
import {buildReverser,sleeveStart,doorChord} from './thrust-reverser.js';
import {lastTurbineRotor} from './engine-fan-stage.js';
import {buildCoreCowls} from './core-cowls.js';
import {accessLid,splitWindow,lockoutWindow,surfaceLocator,sleeveFittings,pylonFittings,nacelleLegends} from './nacelle-exterior-panels.js';
import {TAU,clamp,mix,vec,material,mesh,line,batchLines,skin,sample,sequence,fasteners,fitting,reverseFaces,faceToward,createMaterialPool} from './model-geometry.js';

// Polar sections around the fan shaft, in inches. A superellipse preserves the
// specified station dimensions while giving the lower cowling a wider, flatter keel.
function frontSection(segments, outboard, inboard, crown, keel, lowerExponent){
  return Array.from({length:segments+1},(_,i)=>{
    const angle=TAU*(i%segments)/segments,c=Math.cos(angle),s=Math.sin(angle);
    const below=Math.max(0,-s),blend=below*below*(3-2*below);
    const power=mix(2,lowerExponent,blend);
    const width=c>=0?outboard:inboard,height=s>=0?crown:keel;
    return (Math.abs(c/width)**power+Math.abs(s/height)**power)**(-1/power);
  });
}

export function addNacelleExterior(parent,sign,outerSection,keelOwner=parent){
  const cache=new Map();
  function at(x,a){
    if(!cache.has(x))cache.set(x,outerSection(x));
    const row=cache.get(x),index=T.MathUtils.euclideanModulo(a/(Math.PI*2),1)*(row.length-1);
    const k=Math.floor(index);return row[k].clone().lerp(row[k+1],index-k);
  }
  const chine=fitting(parent,'nacelle-inboard-chine');
  const sections=[[493.55,.15,.025],[498,3,.46],[505,6.1,.76],[515,8.35,.8],[524.5,8.8,.71],[532.2,7.7,.52]];
  const rows=sections.map(([x,reach,h])=>{
    const root=at(x,Math.PI*.833); // inner shoulder, thirty degrees above the lateral axis
    const tip=root.clone().add(vec(reach*.44,.29*reach,-sign*reach));
    root.z+=sign*.28;
    return [root.clone().add(vec(0,h,0)),tip.clone().add(vec(0,h*.26,0)),
      tip.clone().add(vec(.03,-h*.26,-.03*sign)),root.clone().add(vec(0,-h,0)),root.clone().add(vec(0,h,0))];
  });
  chine.skin(rows,0xb7bfc0);
  const end=rows.at(-1);chine.skin([end.slice(0,2),[end[3],end[2]]],0x9ca6a7);
  chine.build().userData.inspectId='nacelle-chine';
  const locks=fitting(keelOwner,'fan-cowl-latches-and-drain');
  const keel=(x,z,depth)=>{
    const p=at(x,1.5*Math.PI+z/42);
    p.y-=depth;return p;
  };
  locks.skin(sequence(18,t=>[-.13,.13].map(z=>keel(502+38*t,z,.07))),0x686f6d);
  for(const x of [507,520,534]){
    const plate=(len,w,d)=>[-1,1].map(i=>[-1,1].map(j=>keel(x+i*len,j*w,d)));
    locks.skin(plate(1.55,1.0,.11),0x565d5f);locks.skin(plate(1.27,.71,.17),0xb6b7b5);
    locks.skin(plate(.75,.24,.21),0x67706f);
  }
  const base=keel(533,4.4,.04),tip=base.clone().add(vec(1.5,-3.75,0));
  // The flattened drain has a dark, recessed discharge mouth.
  const drainRing=(p,rx,rz)=>sequence(16,t=>p.clone().add(vec(rx*Math.cos(t*Math.PI*2),0,rz*Math.sin(t*Math.PI*2))));
  const mouth=drainRing(tip,1.08,.58),inside=drainRing(tip,.82,.35);
  locks.skin([drainRing(base,2.2,.88),mouth,inside],0xbabbb4);
  locks.skin([inside,drainRing(tip.clone().add(vec(-.25,1.1,0)),.65,.22)],0x484c4c);
  locks.build().userData.inspectId='fan-cowl';
}

let inletFinishes;
function inletMaterials(){
  if(inletFinishes)return inletFinishes;
  const lipMetal=material(0xc9cdd0,.89,.29);
  lipMetal.userData.skyReflection=true;
  const finish=document.createElement('canvas');finish.width=256;finish.height=128;
  const brush=finish.getContext('2d'),pixels=brush.createImageData(finish.width,finish.height);
  for(let j=0;j<finish.height;j++)for(let i=0;i<finish.width;i++){
    const k=(j*finish.width+i)*4,wave=Math.sin(j*2.61+.43*Math.sin(i*TAU/256));
    const grey=218+Math.round(8*wave+3*Math.cos(j*.89+i*TAU/256*4));
    pixels.data.set([grey,grey,grey,255],k);
  }
  brush.putImageData(pixels,0,0);
  const brushing=new T.CanvasTexture(finish);brushing.wrapS=T.RepeatWrapping;brushing.repeat.x=4;brushing.anisotropy=8;
  lipMetal.roughnessMap=brushing;
  const liner=material(0x95959b,.18,.77);liner.vertexColors=true;
  const grain=document.createElement('canvas');grain.width=grain.height=64;
  const ctx=grain.getContext('2d');ctx.fillStyle='#eeeeee';ctx.fillRect(0,0,64,64);ctx.fillStyle='#bfc2c3';
  for(let i=0;i<8;i++)for(let j=0;j<8;j++){ctx.beginPath();ctx.arc(i*8+(j%2)*4,j*8,1.45,0,TAU);ctx.fill();}
  const perforations=new T.CanvasTexture(grain);perforations.wrapS=perforations.wrapT=T.RepeatWrapping;
  perforations.repeat.set(57,9);perforations.colorSpace=T.SRGBColorSpace;perforations.anisotropy=8;liner.map=perforations;
  return inletFinishes={lipMetal,liner};
}
const housingFinishes=new Map();
function finish(color,metalness,roughness){
  const key=[color,metalness,roughness].join('/');
  if(!housingFinishes.has(key))housingFinishes.set(key,material(color,metalness,roughness));
  return housingFinishes.get(key);
}
export function addEngine(mount,sign,cowlingPaint,buildFanCowls,fitPylon){
  const study=!buildFanCowls;
  const shellGroup=new T.Group(),originalRotor=new T.Group(),pylon=new T.Group();
  mount.add(shellGroup,originalRotor,pylon);
  mount.userData.engineSide=sign;
  shellGroup.name='nacelle';originalRotor.name='installed-fan';pylon.name='pylon';
  let parent=shellGroup;
  const cy=758.5,cz=191.5,segments=96;
  // The acoustic throat is closer to circular than the outer accessory cowl.
  const shell=frontSection(segments,45.5,44,42,39,3.15);
  const hole=frontSection(segments,29.25,29.25,28,26.75,2.65);
  function ring(x,f,outline,drop=0){
    return outline.map((r,i)=>{const a=TAU*i/segments;return vec(x,cy+drop+f*r*Math.sin(a),sign*(cz+f*r*Math.cos(a)));});
  }
  const fanR=30.15,shroudR=fanR+.085;
  function latheUV(surface,nRows){
    const uv=new Float32Array((nRows+1)*(segments+1)*2);let offset=0;
    for(let j=0;j<=nRows;j++)for(let k=0;k<=segments;k++){uv[offset++]=k/segments;uv[offset++]=j/nRows;}
    surface.geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
  }
  // The highlight sits on a rolled edge. The maximum flattened cowl
  // section is farther aft; using it at the lip creates a flat metal washer.
  const inletPoint=(x,i,r)=>{
    const a=TAU*i/segments;
    return vec(x-1.5*Math.sin(a),cy+r*Math.sin(a),sign*(cz+r*Math.cos(a)));
  };
  const inletRow=(x,radial)=>hole.map((throat,i)=>inletPoint(x,i,radial(throat,shell[i])));
  const profile=[
    [466.8,.66],[465,.64],[463.2,.60],[461.6,.54],[460.1,.46],
    [458.9,.37],[458.2,.28],[457.9,.20],[458.1,.135],[458.75,.081],
    [460.1,.034],[462.1,.009],[464,0]
  ];
  const lipRows=profile.map(([x,t])=>inletRow(x,(r,b)=>mix(r,b,t)));
  const {lipMetal,liner}=inletMaterials();
  const rolledLip=skin(parent,lipRows,lipMetal);latheUV(rolledLip,lipRows.length-1);if(sign===1)reverseFaces(rolledLip.geometry);
  // Installed crown, keel and lateral dimensions at successive axial stations
  // constrain the loft through the fan cowl and contracting aft barrel.
  const cowlStations=[
    [473,797.1,722.5,41.3,39.9],[483,799.0,721.4,43.4,42.5],
    [500,800.3,720.4,45.4,44.0],[521,798.0,719.8,45.8,43.9],
    [546,795.8,719.6,43.7,41.3],[571,792.7,719.9,40.3,37.1],
    [581,790.7,719.8,38.7,35.3],[589,788.8,720.0,37.4,33.6],
    [601,786.2,722.1,35.0,30.8],[609.3,784.8,725.9,33.4,29.0]
  ];
  function outerSection(x){
    const [,top,bottom,outboard,inboard]=sample(cowlStations,x);
    const blend=clamp((x-466.8)/(473-466.8),0,1),tilt=1.5+.55*clamp((x-575)/34.3,0,1);
    return shell.map((r,i)=>{
      const a=TAU*i/segments,s=Math.sin(a),c=Math.cos(a);
      const lip=mix(hole[i],r,.66);
      const vertical=s>=0?(top-cy)/shell[segments/4]:(cy-bottom)/shell[3*segments/4];
      const lateral=c>=0?outboard/shell[0]:inboard/shell[segments/2];
      return vec(x-tilt*s,cy+s*mix(lip,r*vertical,blend),sign*(cz+c*mix(lip,r*lateral,blend)));
    });
  }
  const foreRows=sequence(16,k=>outerSection(mix(466.8,sleeveStart,k)));
  const aftRows=sequence(12,k=>outerSection(mix(sleeveStart,609.3,k)));
  const coldLip=aftRows.at(-1).map(p=>vec(p.x,cy+(p.y-cy)*.976,sign*cz+(p.z-sign*cz)*.976));
  const splitUV=(sleeveStart-466.8)/(609.3-466.8),moving=[];
  // The rear inlet frame terminates on the same open bore as the wear band.
  const shroudJoin=ring(495.2,1,Array(segments+1).fill(shroudR+.09));
  if(study)parent.add(...fanCowl(foreRows,null,cowlingPaint,0,splitUV));
  else mount.userData.fanCowls=buildFanCowls(shellGroup,sign,outerSection,cowlingPaint,fanCowl,shroudJoin);
  const sleeves=[new T.Group(),new T.Group()];
  for(const half of sleeves){half.name='translating-sleeve';parent.add(half);moving.push([half,1]);}
  // The upper bifurcation is fixed to the pylon. Each C-duct translates
  // alongside it; its upper track and the cut edges are separate surfaces.
  const crown=new T.Group();crown.name='fixed-cowl-crown';parent.add(crown);
  const crownStart=Math.PI/3,crownEnd=2*Math.PI/3;
  const patches=[[0,crownStart,sleeves[0]],[crownStart,crownEnd,crown],
    [crownEnd,Math.PI,sleeves[1]],[Math.PI,1.5*Math.PI,sleeves[1]],[1.5*Math.PI,TAU,sleeves[0]]];
  const physicalAngle=a=>sign===1?a:Math.PI-a;
  const shellCache=new Map(),sampleSkin=(x,a)=>{
    if(!shellCache.has(x))shellCache.set(x,outerSection(x));
    const row=shellCache.get(x),t=T.MathUtils.euclideanModulo(a/TAU,1)*segments,k=Math.floor(t);
    return row[k].clone().lerp(row[k+1],t-k);
  };
  const serviceSurface=surfaceLocator(sampleSkin,sign),lockoutEntries=[];
  function arcRow(row,a,b){
    return sequence(Math.max(2,Math.round((b-a)*segments/TAU)),t=>meridian(row,physicalAngle(mix(a,b,t))));
  }
  for(const [a,b,owner] of patches){
    owner.add(...fanCowl(aftRows.map(row=>arcRow(row,a,b)),arcRow(coldLip,a,b),cowlingPaint,splitUV,1,a/TAU,b/TAU));
  }
  if(!study)for(const [i,owner] of sleeves.entries()){
    const lateral=i===0?sign:-sign,w=lockoutWindow(lateral),pieces=[],surrounding=[];
    for(const skin of owner.children.filter(s=>s.name==='fan-cowl-skin')){
      const clipped=splitWindow(skin,w,sign);if(clipped){pieces.push(clipped);surrounding.push(skin);}
    }
    const id='tr-lockout-'+(sign===1?'left':'right')+'-'+(i===0?'outboard':'inboard');
    const entry=accessLid(owner,id,w,serviceSurface,pieces,cowlingPaint);
    entry.surrounding=surrounding;
    let built,well;
    entry.ensure=()=>built??=import('./nacelle-access-bays.js').then(module=>{
      well=module.buildLockoutBay(owner,w,serviceSurface);well.visible=false;return well;
    }).catch(error=>{built=null;throw error;});
    entry.changed=fraction=>{if(well)well.visible=fraction>0;};
    lockoutEntries.push(entry);
    sleeveFittings(owner,sign,lateral,sampleSkin,serviceSurface);
    nacelleLegends(owner,lateral,serviceSurface,[[558.8,769,'T/R LOCKOUT',5.5],[584,764,'CAUTION',3.3]]);
  }
  mount.userData.lockoutEntries=lockoutEntries;
  const lipSeam=new T.LineBasicMaterial({color:0x727c80,transparent:true,opacity:.55});
  for(const x of study?[466.85,501,sleeveStart]:[466.85])line(parent,outerSection(x),lipSeam);
  for(const x of [571.8,609.1]){
    const row=outerSection(x);
    for(const [a,b,owner] of patches)line(owner,arcRow(row,a,b),lipSeam);
  }
  for(const j of [13,76,109,173])line(parent,lipRows.map(row=>row[Math.round(j*segments/192)]),lipSeam);
  const rivetRow=outerSection(468.1);
  const rivets=rivetRow.filter((_,i)=>i<segments && i%2===0);
  fasteners(parent,rivets,.14,finish(0xa0a6a8,.65,.39),rivets.map(p=>vec(-.14,(p.y-cy)/38,(p.z-sign*cz)/38)));
  const wear=finish(0x6b6858,.36,.68);
  const ductRadius=(t,r)=>mix(r,shroudR,t*t*(3-2*t));
  const ductAt=t=>inletRow(464+28*t,r=>ductRadius(t,r));
  const linerStart=.143,linerLength=1-linerStart;
  const silverReturn=skin(parent,sequence(10,k=>ductAt(linerStart*k)),lipMetal);latheUV(silverReturn,10);if(sign===1)reverseFaces(silverReturn.geometry);
  const ductRows=sequence(16,k=>ductAt(linerStart+linerLength*k)),duct=skin(parent,ductRows,liner);
  duct.name='inlet-liner';
  latheUV(duct,ductRows.length-1);if(sign===1)reverseFaces(duct.geometry);
  const colors=[];
  ductRows.forEach((row,j)=>row.forEach((p,k)=>{
    const t=j/(ductRows.length-1),angle=TAU*k/segments;
    // Indirect daylight falls off toward the fan and under the upper lip.
    const light=(1-.48*t**.78)*(.96-.10*Math.sin(angle));
    colors.push(light*.99,light,light*1.025);
  }));
  duct.geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  function liningPoint(t,j,offset=.047){
    const slot=(j+segments)%segments,i=Math.floor(slot),r=mix(hole[i],hole[i+1],slot-i);
    return inletPoint(464+28*t,j,ductRadius(t,r)-offset);
  }
  const joint=finish(0x7b7c80,.19,.73);joint.side=T.DoubleSide;
  for(const j of [0,segments/4,segments/2,3*segments/4]){
    skin(parent,sequence(38,k=>[-.36,0,.36].map(dj=>liningPoint(linerStart+linerLength*k,j+dj))),joint);
    line(parent,sequence(38,k=>liningPoint(linerStart+linerLength*k,j,.065)),lipSeam);
  }
  for(const t of [linerStart,.66,.965]){
    skin(parent,[t-.008,t+.008].map(k=>sequence(segments,a=>liningPoint(k,Math.round(a*segments)))),joint);
  }
  const point=(x,r,a)=>vec(x,cy+r*Math.sin(a),sign*cz+r*Math.cos(a));
  const circle=(x,r)=>sequence(segments,t=>point(x,r,TAU*t));
  const shroud=(x,r)=>ring(x,1,Array(segments+1).fill(r));
  const shroudBand=skin(parent,[ductAt(1),shroudJoin,shroud(497,shroudR),shroud(505,shroudR)],wear);if(sign===1)reverseFaces(shroudBand.geometry);
  function buildFrontRotor(parent){
  const fanMetal=finish(0x48484b,.43,.63);
  const edge=new T.LineBasicMaterial({color:0x878689,transparent:true,opacity:.64});
  {
    const blade=(f,v,back)=>{
      const r=mix(8.65,fanR,f);
      // The measured leading edge is stationary in this blade frame. Aft
      // along the chord, stagger opposes the fan's tangential velocity.
      const a=.135*f-.038*f*f-(.487-.123*f)*v;
      const camber=Math.sin(Math.PI*v);
      const thickness=(.86-.48*f)*Math.sqrt(v)*(1-v);
      const x=496.4+.57*f+(5.65-2.05*f)*v-(1.29-.42*f)*camber+(back?1:-1)*thickness;
      return vec(x,r*Math.sin(a),r*Math.cos(a));
    };
    const rows=sequence(8,f=>sequence(18,t=>blade(f,(1-Math.cos(TAU*t))/2,t>.5?1:0)));
    const foil=skin(parent,rows,fanMetal),tone=[];
    reverseFaces(foil.geometry);
    for(let j=0;j<=8;j++)for(let k=0;k<=18;k++){
      const chord=(1-Math.cos(TAU*k/18))/2;
      const light=.48+.24*(j/8)+.34*(1-chord)**1.7;
      tone.push(light,light*.985,light*.978);
    }
    fanMetal.vertexColors=true;foil.geometry.setAttribute('color',new T.Float32BufferAttribute(tone,3));
    // All blades are rotations of the same casting. Keep the measured profile
    // and vertex colours in one buffer shared by the 24 instances.
    parent.remove(foil);
    const fan=new T.InstancedMesh(foil.geometry,fanMetal,24),rotation=new T.Matrix4();
    const leadingEdge=sequence(32,f=>blade(f,.005,0).add(vec(-.023,0,0)));
    fan.position.set(0,cy,sign*cz);
    for(let i=0;i<fan.count;i++){
      rotation.makeRotationX(-TAU*i/fan.count);fan.setMatrixAt(i,rotation);
      line(parent,leadingEdge.map(p=>p.clone().applyMatrix4(rotation).add(fan.position)),edge);
    }
    parent.add(fan);
  }
  // Circular removable nose cap, domed spinner and the photograph's painted spiral.
  const hubX=r=>sample([[0,486.3],[3.4,486.4],[5.85,486.65],[6.2,486.9],[7.7,488.5],[8.8,492.7],[9.4,496.8]],r)[1];
  skin(parent,[0,1.5,3.4,4.8,5.85,6.2,6.9,7.7,8.25,8.8,9.4].map(r=>circle(hubX(r),r)),finish(0x292c2d,.25,.57));
  skin(parent,[circle(hubX(6.03)-.035,6.03),circle(hubX(6.23)-.035,6.23)],finish(0x25282a,0,.87));
  skin(parent,[circle(hubX(8.95)-.065,8.95),circle(hubX(9.31)-.06,9.31)],finish(0x4a4b4c,.45,.56));
  const paint=finish(0xe7e6dc,.02,.49);
  const spiral=new T.Shape();
  spiral.moveTo(158,199);spiral.lineTo(185,207);
  spiral.bezierCurveTo(197,242,219,272,248,278);
  spiral.bezierCurveTo(277,283,296,261,294,237);
  spiral.bezierCurveTo(293,217,276,203,271,216);
  spiral.bezierCurveTo(267,224,273,230,279,227);
  spiral.bezierCurveTo(293,220,294,242,278,247);
  spiral.bezierCurveTo(254,253,239,231,247,209);
  spiral.bezierCurveTo(258,179,294,196,300,225);
  spiral.bezierCurveTo(309,258,287,298,247,298);
  spiral.bezierCurveTo(198,299,170,254,158,199);
  const outline=spiral.getPoints(16).slice(0,-1);
  const ink=new T.BufferGeometry().setFromPoints(outline.map(p=>{
    const z=(p.x-206)*6.1/120,y=(237-p.y)*6.1/135;
    return vec(hubX(Math.hypot(y,z))-.12,cy+y,sign*cz+z);
  }));
  ink.setIndex(T.ShapeUtils.triangulateShape(outline,[]).flat());ink.computeVertexNormals();faceToward(mesh(parent,ink,paint),vec(-1,0,0));
  fasteners(parent,sequence(17,t=>point(hubX(5.65)-.06,5.65,t*TAU*17/18)),.13,wear);
  fasteners(parent,sequence(31,t=>point(hubX(9.12)-.12,9.12,t*TAU*31/32)),.12,wear);
  }
  const blades=new T.Group();buildFrontRotor(blades);batchLines(blades);
  originalRotor.position.set(0,cy,sign*cz);blades.position.copy(originalRotor.position).negate();originalRotor.add(blades);
  // The bypass duct, core nozzle and plug end at three separate stations.
  parent=shellGroup;
  const engineOrigin=fanX+1.42*axialScale, sectionCache=new Map();
  // Intersect the actual non-circular skin contour with an axial cut plane.
  function meridian(row,a){
    const s=Math.sin(a),c=Math.cos(a),n=row.length-1;
    const approx=Math.round((sign===1?a:Math.PI-a)*n/TAU);
    for(let step=0;step<n;step++){
      const j=T.MathUtils.euclideanModulo(approx+(step%2?-(step+1)/2:step/2),n);
      const v=row[j],w=row[j+1];
      const dy=v.y-cy,dz=v.z-sign*cz,first=dy*c-dz*s;
      const last=(w.y-cy)*c-(w.z-sign*cz)*s;
      if(dy*s+dz*c>0&&first*last<=0&&first!==last)return v.clone().lerp(w,first/(first-last));
    }
    throw new Error('Missing nacelle meridian');
  }
  const sampleDuct=ductSampler((x,a,fit,out)=>{
    const cadX=engineOrigin+x*axialScale;
    if(!sectionCache.has(x))sectionCache.set(x,outerSection(cadX));
    const edge=meridian(sectionCache.get(x),a);
    const y=(edge.y-cy)*.976/radialScale,z=(edge.z-sign*cz)*.976/radialScale;
    const limit=Math.hypot(y,z),r=Math.min(Math.hypot(out.y,out.z),limit-.02);
    out.set(mix(x,studyX(edge.x),fit),mix(r*Math.sin(a),y,fit),mix(r*Math.cos(a),z,fit));
  });
  mount.userData.sampleDuct=sampleDuct;
  if(study)addNacelleExterior(shellGroup,sign,outerSection);
  const fromStudy=p=>vec(engineOrigin+p.x*axialScale,cy+p.y*radialScale,sign*cz+p.z*radialScale);
  const seamInner=foreRows.at(-1).map(v=>fromStudy(sampleDuct(studyX(sleeveStart),1,Math.atan2(v.y-cy,v.z-sign*cz),new T.Vector3())));
  const torqueFace=skin(parent,[foreRows.at(-1),seamInner],joint);
  torqueFace.name='fixed-reverser-torque-box-face';
  if(!study){
    const seal=skin(parent,[[-.18,.29],[-.06,.075],[0,.05]].map(([dx,inset])=>outerSection(sleeveStart+dx).map(p=>{
      const inward=vec(0,cy-p.y,sign*cz-p.z).normalize();return p.addScaledVector(inward,inset);
    })),joint);
    if(sign<0)reverseFaces(seal.geometry);
    seal.name='fan-cowl-aft-compression-seal';
  }
  for(const [a,b,owner] of patches){
    skin(owner,[arcRow(aftRows[0],a,b),arcRow(seamInner,a,b)],joint).position.x=.04;
  }
  const linerAt=(x,a)=>fromStudy(sampleDuct(studyX(x),1,a,new T.Vector3()));
  for(const [theta,sideA,sideB] of [[crownStart,sleeves[0],crown],[crownEnd,crown,sleeves[1]],
    [1.5*Math.PI,sleeves[1],sleeves[0]]]){
    const a=physicalAngle(theta);
    const trackWall=aftRows.map((row,j)=>[meridian(row,a),linerAt(mix(sleeveStart,609.3,j/(aftRows.length-1)),a)]);
    // A narrow seal separates the two cut faces at the stowed position.
    for(const [owner,toward] of [[sideA,-1],[sideB,1]]){
      const wall=skin(owner,trackWall,joint);wall.name='cowl-joint-return';
      wall.position.set(0,.025*toward*Math.cos(theta),-.025*toward*sign*Math.sin(theta));
    }
  }
  const coreCowls=study?null:buildCoreCowls(parent,sign,(x,a)=>meridian(outerSection(x),a),sleeves,
    (x,f,a)=>fromStudy(sampleDuct(studyX(x),f,a,new T.Vector3())));
  if(coreCowls)mount.userData.coreCowls=coreCowls;
  const splice=studyX(sleeveStart),doorEnd=studyX(sleeveStart+doorChord);
  const ductAngles=[0,crownStart,Math.PI/2,crownEnd,Math.PI,1.5*Math.PI,TAU];
  for(let i=1;i<ductAngles.length;i++){
    const a=ductAngles[i-1],b=ductAngles[i],fixedCrown=a>=crownStart&&b<=crownEnd;
    const hinged=coreCowls&&!fixedCrown;
    const duct=ductSector(sampleDuct,a,b-a,splice,doorEnd,hinged?splice:null);
    const linerPanel=duct.getObjectByName('duct-outer-sleeve');
    if(fixedCrown)linerPanel.name='duct-outer-crown';
    else moving.push([linerPanel,axialScale]);
    duct.scale.setScalar(radialScale);
    duct.position.set(engineOrigin,cy,sign*cz);parent.add(duct);
    if(hinged){
      const carrier=new T.Group();carrier.position.copy(duct.position);carrier.scale.copy(duct.scale);
      coreCowls.bodyFor(Math.cos((a+b)*.5)).add(carrier);
      carrier.add(linerPanel,duct.getObjectByName('reverser-inner-fixed-structure'));
    }
  }
  // Flow-side skin between the two blocker banks belongs to the fixed beams.
  const dividers=ductBifurcations(sampleDuct);
  dividers.scale.setScalar(radialScale);
  dividers.position.set(engineOrigin,cy,sign*cz);parent.add(dividers);
  if(coreCowls)coreCowls.connect({
    prepare(){
      this.original=dividers.getObjectByName('duct-lower-bifurcation');
      this.parts=['fore','positive','negative'].map(portion=>{
        const beam=ductBifurcations(sampleDuct,portion);
        beam.position.copy(dividers.position);beam.scale.copy(dividers.scale);
        const owner=portion==='fore'?parent:coreCowls.bodyFor(portion==='positive'?1:-1);
        owner.add(beam);beam.visible=false;return beam;
      });
    },
    reveal(open){this.original.visible=!open;this.parts.forEach(o=>o.visible=open);}
  });
  const bottom=1.5*Math.PI;
  for(const [a,b,owner] of [[crownStart,crownEnd,parent],[bottom-.085,bottom,coreCowls?.bodyFor(-1)||parent],
    [bottom,bottom+.085,coreCowls?.bodyFor(1)||parent]]){
    skin(owner,sequence(6,t=>sequence(12,u=>linerAt(mix(sleeveStart,sleeveStart+doorChord,t),mix(a,b,u)))),joint);
  }
  const faces=new T.Group();faces.name='nacelle-cut-faces';mount.add(faces);
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2;
    const splice=studyX(sleeveStart),liner=x=>fromStudy(sampleDuct(x,1,a,new T.Vector3()));
    const inlet=[...sequence(18,k=>ductAt(k)),shroud(495.2,shroudR+.09),shroud(497,shroudR)];
    const edge=row=>meridian(row,a);
    const fore=[...foreRows.map(edge),liner(splice),...outerWallXs.filter(x=>x<splice).reverse().map(liner),
      ...inlet.reverse().map(edge),...lipRows.slice().reverse().map(edge)];
    const aft=[...aftRows.map(edge),...outerWallXs.filter(x=>x>splice).reverse().map(liner),liner(splice)];
    const pair=new T.Group(),aftEdge=sectionFace(aft,a);pair.add(sectionFace(fore,a),aftEdge);
    if(i!==1)moving.push([aftEdge,1]);
    pair.visible=false;faces.add(pair);
  }
  const edgeRows=new Map();
  mount.userData.reverser=buildReverser(mount,parent,moving,sampleDuct,(x,a)=>{
    if(!edgeRows.has(x))edgeRows.set(x,outerSection(x));
    return meridian(edgeRows.get(x),a);
  },coreCowls);
  const exhaust=exhaustAssembly(),rotor=lastTurbineRotor();
  for(const part of [exhaust.root,rotor]){
    part.scale.setScalar(radialScale);
    part.position.set(engineOrigin,cy,sign*cz);mount.add(part);
  }
  mount.userData.exhaust=exhaust;mount.userData.lastRotor=rotor;
  if(study){batchLines(shellGroup);return}

  const pylonSurface=fitPylon?.(pylon,sign,cz);
  if(pylonSurface)pylonFittings(pylon,pylonSurface,sign);
  batchLines(shellGroup);batchLines(originalRotor);
}
// The standalone lesson uses the very same installation, normalized to the
// study axis. No alternative cowl, plug or nozzle is generated for that view.
export function studyHousing(shareMaterials=createMaterialPool()){
  const root=new T.Group(),mount=new T.Group();root.add(mount);
  mount.scale.setScalar(1/radialScale);
  mount.position.set(-fanX/axialScale-1.42,-758.5/radialScale,-191.5/radialScale);
  addEngine(mount,1,new T.MeshPhysicalMaterial({color:0xe8e8e5,roughness:.36,clearcoat:.9,clearcoatRoughness:.16,side:T.FrontSide}));
  shareMaterials(root);
  const planes=[new T.Plane(vec(0,-1,0),0),new T.Plane(vec(0,0,-1),0)],materials=new Map(),meshes=[];
  mount.getObjectByName('nacelle').traverse(o=>{
    if(!o.material)return;
    const original=o.material;
    if(!materials.has(original)){
      const cut=original.clone();cut.clippingPlanes=planes;cut.clipIntersection=true;materials.set(original,cut);
    }
    meshes.push([o,original,materials.get(original)]);
  });
  return {root,sample:mount.userData.sampleDuct,frontRotor:mount.getObjectByName('installed-fan'),rotor:mount.userData.lastRotor,reverser:mount.userData.reverser,setSection(open,bypass,q=0){
    planes[0].normal.y=q<2?-1:1;
    planes[1].normal.z=q===0||q===3?-1:1;
    for(const [o,full,cut] of meshes)o.material=open&&!(bypass&&o.userData.keepInBypass)?cut:full;
    mount.getObjectByName('nacelle-cut-faces').children.forEach((f,i)=>f.visible=open&&(i===q||i===(q+1)%4));
    mount.userData.exhaust.setCut(open&&!bypass?q:-1);
  }};
}
