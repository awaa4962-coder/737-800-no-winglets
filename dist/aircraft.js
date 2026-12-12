import * as T from 'three';
import {addEngine} from './engine-housing.js';
export {studyHousing} from './engine-housing.js';
import {TAU,clamp,mix,vec,material,mesh,line,batchLines,skin,sample,sequence,fasteners,faceToward,reverseFaces,contourStations,createMaterialPool} from './model-geometry.js';
import {adaptiveChart} from './workers/adaptive-paint.js';
import {airframeInkURL,bellyDrop} from './workers/airframe-ink.js';
import {inkURL} from './workers/fuselage-ink.js';
import {submit} from './workers/pool.js';
import {preparePBRTextures} from './surface-finishes.js';
import cad from './cad-data.js';
import {buildSurfaces, stations, block, pivot, lineHinge, wingGrey} from './flight-surfaces.js';
import {buildFlightDeck,roofStart,roofEnd} from './cockpit.js';
import * as marks from './livery-marks.js';
import {paintBounds,paintLivery,prepareLivery,prepareLiveryArt,hasFish,liveryWorkerURL,paintEngineFish,paintBellyFish} from './liveries.js';
import {addExterior,paintSkinJoints,addTailExterior,addWingtipExterior,addFinExterior,addElevatorWicks} from './exterior.js';
import {paintFuselageDetails,addFuselageDetails,addRadomeLatches,addFinHatches,reliefApertures} from './fuselage-exterior-details.js';
import {addWingExteriorDetails,detailFairingShell} from './wing-exterior-details.js';
import {addServicePanels,serviceApertures,registerRamAir,paintServiceMarkings} from './service-panels.js';
import {buildDoors,doorApertures,buildRadome} from './airframe-doors.js';
import {partitionSkin} from './skin-apertures.js';
import {makePanelController} from './panel-motion.js';
import {cowlPanelEntries} from './cowl-panel-entries.js';
import {cutWells,addWells,insideWell} from './wheel-wells.js';
import {addLandingGear,batchStatic,footprint,noseDoorStations,prepareTireTextures} from './landing-gear.js';
import {serviceLocations,buildFanCowls,buildMaintenanceProps,addWingServiceHardware,addAftJack} from './maintenance-props.js';

const skinTone=0xe8e8e5;
function enamel(clearcoat=.9,clearcoatRoughness=.16){
  return new T.MeshPhysicalMaterial({color:skinTone,metalness:0,roughness:.36,ior:1.47,
    clearcoat,clearcoatRoughness});
}
const wingPaint=enamel(.54,.24),rim=material(0xa4b5bd,.78,.27),nozzle=material(0x796e65,.74);
const wingSeam=new T.LineBasicMaterial({color:0x7e807f,transparent:true,opacity:.45});
const leadingMetal=material(0xbfc8c9,.78,.28);
leadingMetal.userData.skyReflection=true;

function rod(parent,a,b,r1,r2,mat){
  const v=b.clone().sub(a),m=mesh(parent,new T.CylinderGeometry(r2,r1,v.length(),18),mat);
  m.position.copy(a).lerp(b,.5);m.quaternion.setFromUnitVectors(vec(0,1,0),v.normalize());return m;
}
const liveryBodySection=x=>sample(cad.body,x);
const sides=[1,-1];
export async function prepareAirframeTextures(name,maxTextureSize,progress=()=>{}){
  const width=Math.min(1024,maxTextureSize),height=Math.ceil(width*448/1552),sides={};
  let complete=0;
  const work=[preparePBRTextures(),prepareTireTextures(),...[1,-1].map(async side=>{
    const result=await submit('livery',{url:liveryWorkerURL(),marks:marks.marksURL,name,side,width,height,bounds:paintBounds,table:cad.body});
    sides[side]=result.bitmap;
  })];
  await Promise.all(work.map(job=>job.then(()=>progress(++complete/work.length))));
  return {name,sides};
}
function paintAirframe(canvas,name,side,{left,right,bottom,top}=paintBounds,bitmap){
  const c=canvas.getContext('2d'),sx=canvas.width/(right-left),sy=canvas.height/(top-bottom);
  c.setTransform(sx,0,0,-sy,-left*sx,top*sy);
  if(bitmap){c.save();c.resetTransform();c.drawImage(bitmap,0,0);c.restore();bitmap.close?.();}
  else{c.fillStyle='#ffffff';c.fillRect(left,bottom,right-left,top-bottom);paintLivery(c,name,side,liveryBodySection,marks);}
  paintSkinJoints(c,side);paintFuselageDetails(c,side,fairingPoint);paintServiceMarkings(c,name,side);
}
function sectionLookup(){
  const count=1024,rgba=new Uint8Array(count*4);
  for(let i=0;i<count;i++){
    const x=paintBounds.left+i/(count-1)*(paintBounds.right-paintBounds.left);
    const [,low,hi]=liveryBodySection(x);
    for(const [j,h] of [[0,low-bellyDrop(x,low)],[2,hi]]){
      const bits=Math.round(clamp((h-732)/448,0,1)*65535);
      rgba[4*i+j]=bits>>8;rgba[4*i+j+1]=bits&255;
    }
  }
  const tex=new T.DataTexture(rgba,count,1,T.RGBAFormat,T.UnsignedByteType);
  tex.minFilter=tex.magFilter=T.LinearFilter;tex.needsUpdate=true;tex.name='CAD hull section heights';return tex;
}
function paintSet(root,name,maxTextureSize,prepared,display) {
  const detailCanvas=document.createElement('canvas');detailCanvas.width=detailCanvas.height=1;
  const detail=new T.CanvasTexture(detailCanvas);detail.colorSpace=T.SRGBColorSpace;detail.anisotropy=8;
  const region={value:new T.Vector4()},enabled=sides.map(()=>({value:0}));
  const preview=sides.map(()=>detailTexture(Math.min(1024,maxTextureSize),Math.ceil(Math.min(1024,maxTextureSize)*448/1552),()=>{}));
  const lookup=sectionLookup(),cpu=new Map(),hd={value:0};
  let epoch=0,atlas=null,underlay=null,pending=null,staging=null;
  const state={name,quality:'preview',generation:0,disposed:0,body:null,fin:null,stagingBytes:0,peakStagingBytes:0,uploads:[]};
  const upload=(kind,fn)=>display?display.scheduleUpload(kind,fn):new Promise((resolve,reject)=>requestAnimationFrame(()=>{
    try{resolve(fn());}catch(error){reject(error);}
  }));
  function materialFor(side,fin){
    const idx=side===1?0:1,mat=enamel();mat.map=preview[idx];mat.alphaTest=.52;
    mat.name=(fin?'fin':'body')+'-livery-'+(idx?'starboard':'port');
    mat.customProgramCacheKey=()=>'aircraft-livery-arc14-'+(fin?'fin':'body');
    mat.onBeforeCompile=shader=>{
      shader.uniforms.inspectionPaint={value:detail};shader.uniforms.inspectionRegion=region;shader.uniforms.inspectionActive=enabled[idx];
      shader.uniforms.liverySheet=hd;shader.uniforms.liveryHalf={value:idx*.5};shader.uniforms.liveryProfile={value:lookup};
      // Preserve the measured CAD UV everywhere, including the moving skins.
      // Evaluate the separate HD chart at the mesh vertices, never per fragment.
      shader.vertexShader='uniform sampler2D liveryProfile;\nuniform float liverySheet,liveryHalf;\nvarying vec2 vLiveryUv;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\n'+
        (fin?`vec2 finCad=vec2(-72.0,732.0)+vMapUv*vec2(1552.0,448.0);
          vec2 unfolded=vec2((finCad.x-1030.0)/450.0,.5+.5*clamp((finCad.y-883.0)/302.0,.001,.999)-liveryHalf);`:
        `vec4 profile=texture2D(liveryProfile,vec2((clamp(vMapUv.x,0.0,1.0)*1023.0+.5)/1024.0,.5));
          vec2 weights=vec2(65280.0,255.0)/65535.0;
          float lo=dot(profile.rg,weights),hi=dot(profile.ba,weights);
          float theta=acos(clamp((2.0*vMapUv.y-lo-hi)/max(.0001,hi-lo),-1.0,1.0));
          vec2 unfolded=vec2(vMapUv.x,1.0-clamp(theta/3.141592654,.00098,.99902)*.5-liveryHalf);`)+
        '\nvLiveryUv=mix(vMapUv,unfolded,liverySheet);');
      const chunk=T.ShaderChunk.map_fragment.replace(/texture2D\( map, vMapUv \)/g,'texture2D( map, vLiveryUv )')
        .replace('diffuseColor *= sampledDiffuseColor;',`
        if (inspectionActive > .5) {
          vec2 localUv=(vMapUv-inspectionRegion.xy)*inspectionRegion.zw;
          vec2 inside=min(localUv,1.0-localUv);
          float weight=smoothstep(0.0,.055,min(inside.x,inside.y));
          sampledDiffuseColor=mix(sampledDiffuseColor,texture2D(inspectionPaint,localUv),weight);
        }
        diffuseColor *= sampledDiffuseColor;`);
      shader.fragmentShader='uniform sampler2D inspectionPaint;\nuniform vec4 inspectionRegion;\nuniform float inspectionActive;\nvarying vec2 vLiveryUv;\n'+
        shader.fragmentShader.replace('#include <map_fragment>',chunk);
    };
    return mat;
  }
  const materials=sides.map(s=>materialFor(s,false)),fin=sides.map(s=>materialFor(s,true));
  const chart=adaptiveChart({root,bounds:paintBounds,maxTextureSize,texture:detail,canvas:detailCanvas,region,enabled,upload,materials:[...materials,...fin],
    input(job,width,height){return {name,side:job.side,width,height,table:cad.body,url:liveryWorkerURL(),marks:marks.marksURL,
      bounds:{left:job.left,right:job.left+job.width,bottom:job.bottom,top:job.bottom+job.height},
      artwork:underlay?.[job.side===1?'port':'starboard'],fin:underlay?.fin,
      ink:airframeInkURL,fuselage:inkURL,power:serviceLocations['external-power'],probe:job.probe};}});
  const engine=enamel(),belly=enamel();belly.alphaTest=.3;
  engine.userData.optionalLiveryMap=belly.userData.optionalLiveryMap=true;
  belly.polygonOffset=true;belly.polygonOffsetFactor=-2;belly.polygonOffsetUnits=-2;
  function accents(next){
    if(next==='jinbei'&&hasFish()){
      if(!engine.map){
        engine.map=goldfishTexture();
        belly.map=detailTexture(1024,256,paintBellyFish);
        engine.needsUpdate=belly.needsUpdate=true;
      }
    }else if(engine.map){
      engine.map.dispose();belly.map.dispose();engine.map=belly.map=null;
      engine.needsUpdate=belly.needsUpdate=true;
    }
    belly.visible=next==='jinbei'&&Boolean(belly.map);
  }
  const info=tex=>({width:tex.image.width,height:tex.image.height,uuid:tex.uuid});
  function retire(next){
    const job=cpu.get(next);
    if(!job)return;
    cpu.delete(next);
    job.then(art=>{
      for(const image of [art.body,art.fin,art.port,art.starboard])image.close?.();
    },()=>{});
  }
  function dropStage(){
    if(!staging)return;
    for(const map of Object.values(staging))map.dispose();
    staging=null;state.stagingBytes=0;
  }
  function showPreview(next,images){
    dropStage();
    if(atlas){
      for(const map of [atlas.body,atlas.fin]){map.dispose();state.disposed++;}
      atlas=null;
    }
    hd.value=0;underlay=null;
    sides.forEach((side,i)=>{
      const map=preview[i];paintAirframe(map.image,next,side,paintBounds,images?.sides[side]);map.needsUpdate=true;
      materials[i].map=fin[i].map=map;
    });
    Object.assign(state,{name:next,quality:next==='plain'?'plain':'preview',generation:epoch,body:info(preview[0]),fin:info(preview[0])});
    accents(next);
  }
  function compose(next){
    if(next==='plain')return Promise.resolve(null);
    if(!cpu.has(next)){
      const job=Promise.all([prepareLiveryArt(next),prepareLivery(next)]).then(async ([raw])=>{
        const bake=(part,width,height)=>submit('liveryAtlas',{part,width,height,name:next,art:raw[part],table:cad.body,
          url:liveryWorkerURL(),marks:marks.marksURL,ink:airframeInkURL,fuselage:inkURL,power:serviceLocations['external-power']});
        const width=Math.min(4096,maxTextureSize),tail=Math.min(1024,maxTextureSize);
        const results=await Promise.allSettled([bake('body',width,width/4),bake('fin',tail,tail)]);
        if(results.some(r=>r.status==='rejected')){
          for(const r of results)if(r.status==='fulfilled')for(const image of Object.values(r.value))image.close?.();
          throw results.find(r=>r.status==='rejected').reason;
        }
        const [body,fin]=results.map(r=>r.value);
        return {body:body.bitmap,fin:fin.bitmap,port:body.port,starboard:body.starboard,finArt:raw.fin};
      }).catch(error=>{if(cpu.get(next)===job)cpu.delete(next);throw error;});cpu.set(next,job);
    }
    return cpu.get(next);
  }
  function promote(next){
    if(next!==name||next==='plain'||atlas)return Promise.resolve(state);
    if(pending)return pending;
    const generation=epoch;
    pending=compose(next).then(async art=>{
      if(generation!==epoch||name!==next)return state;
      const pair=staging={};state.uploads=[];chart.suspend();
      for(const role of ['body','fin']){
        await upload('hd',frame=>{
          if(staging!==pair||generation!==epoch)return;
          const image=art[role],map=pair[role]=new T.Texture(image);
          map.flipY=!(typeof ImageBitmap==='function'&&image instanceof ImageBitmap);
          map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;map.needsUpdate=true;
          display?.renderer.initTexture(map);
          state.stagingBytes+=image.width*image.height*4;
          state.peakStagingBytes=Math.max(state.peakStagingBytes,state.stagingBytes);
          state.uploads.push({role,frame,bytes:state.stagingBytes});
        });
        if(staging!==pair||generation!==epoch)return state;
      }
      atlas=pair;staging=null;state.stagingBytes=0;
      for(const m of materials)m.map=atlas.body;
      for(const m of fin)m.map=atlas.fin;
      for(const t of preview)t.dispose();
      underlay={port:art.port,starboard:art.starboard,fin:art.finArt};hd.value=1;
      accents(next);chart.refine();
      Object.assign(state,{quality:'hd',body:info(atlas.body),fin:info(atlas.fin)});
      return state;
    }).catch(error=>{if(generation===epoch){dropStage();retire(next);chart.refine();}throw error;})
      .finally(()=>{if(generation===epoch)pending=null;});
    return pending;
  }
  showPreview(name,prepared);
  return {materials,fin,engine,belly,chart,state,promote,prewarm:compose,change(next,images){
    if(next===name)return;
    retire(name);
    if(next==='plain')for(const key of cpu.keys())retire(key);
    name=next;epoch++;pending=null;chart.reset();showPreview(next,images);
  }};
}

function detailTexture(width,height,draw){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  draw(canvas.getContext('2d'));
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;return tex;
}

function goldfishTexture(){
  // The decal coordinates describe the entire 1024-square nacelle chart.
  // Only rows 608–735 carry paint; upload those at 1:1, including white
  // margins for filtering. ClampToEdge supplies the solid white remainder.
  const native=document.createElement('canvas');
  native.width=native.height=1024;
  paintEngineFish(native.getContext('2d'));
  const top=608,height=128;
  const map=detailTexture(native.width,height,ctx=>{
    ctx.drawImage(native,0,top,native.width,height,0,0,native.width,height);
  });
  map.name='Nacelle goldfish · 1024 native';
  map.userData={nativeWidth:native.width,nativeHeight:native.height,sourceTop:top};
  map.repeat.y=native.height/height;
  map.offset.y=(top+height-native.height)/height;
  return map;
}

// Retain the original vertices and normals at the crown, keel and fin edge.
// Only triangle draw order changes, assigning one readable print to each side.
function paintedSkin(parent,rows,materials,omitCell,cutBays=false){
  const surface=skin(parent,rows,materials,bodyUV,omitCell),g=surface.geometry;
  if(cutBays){
    smoothFairingNormals(g,rows);
    simplifyAxialStrips(g,rows,omitCell);
    const p=g.getAttribute('position');
    cutWells(g,(i,j,k)=>(p.getY(i)+p.getY(j)+p.getY(k))/3<802);
  }
  const index=g.getIndex().array,positions=g.getAttribute('position');
  const left=[],right=[];
  for(let i=0;i<index.length;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2];
    const side=positions.getZ(a)+positions.getZ(b)+positions.getZ(c)>=0?left:right;
    side.push(a,b,c);
  }
  g.setIndex(left.concat(right));g.addGroup(0,left.length,0);g.addGroup(left.length,right.length,1);
  surface.renderOrder=-4;
  if(cutBays)surface.userData.paintedBarrel=true;
  return surface;
}

// Scoop, windshield and wheel-well stations should not propagate their dense
// axial tessellation around the whole barrel. Keep all 144 generators and
// stitch their independently sampled, bounded-error polylines edge-to-edge.
// The registered aperture, overprinted belly and fairing triangles are kept
// intact, as are the original UVs and continuous normals of retained points.
function simplifyAxialStrips(geometry,rows,omitCell){
  const count=rows.length,columns=rows[0].length,normal=geometry.attributes.normal;
  const index=[];
  function axialRows(column){
    const kept=[0];
    function append(start,end){
      const a=rows[start][column],b=rows[end][column],length=b.x-a.x;
      const na=(start*columns+column)*3,nb=(end*columns+column)*3,n=normal.array;
      let split=-1,largest=1;
      for(let i=start+1;i<end;i++){
        const p=rows[i][column],t=(p.x-a.x)/length,nc=(i*columns+column)*3;
        const dy=p.y-mix(a.y,b.y,t),dz=p.z-mix(a.z,b.z,t);
        const nx=n[nc]-mix(n[na],n[nb],t),ny=n[nc+1]-mix(n[na+1],n[nb+1],t),nz=n[nc+2]-mix(n[na+2],n[nb+2],t);
        const error=Math.max((dy*dy+dz*dz)/.003**2,(nx*nx+ny*ny+nz*nz)/.008**2);
        if(error>largest){largest=error;split=i;}
      }
      // A perfectly straight generator may span hundreds of inches. Long
      // diagonal triangles are costly to tile in a software rasterizer.
      if(split<0&&end>start+1&&length>24)split=(start+end)>>1;
      if(split>=0){append(start,split);append(split,end);}
      else kept.push(end);
    }
    let start=0;
    for(let i=1;i<count;i++){
      const p=rows[i][column];
      if(i===count-1||p.x<126||(p.x<880&&p.y<822&&(p.x>370||p.y<795))){
        append(start,i);start=i;
      }
    }
    return kept;
  }
  let left=axialRows(0);
  for(let c=1;c<columns;c++){
    const right=axialRows(c);
    let i=0,j=0;
    while(i+1<left.length||j+1<right.length){
      const a=left[i]*columns+c-1,b=right[j]*columns+c;
      const l=left[i+1]??Infinity,r=right[j+1]??Infinity;
      if(l===r){
        if(!omitCell(l,c))index.push(a,l*columns+c-1,r*columns+c,a,r*columns+c,b);
        i++;j++;
      }else if(l<r){
        if(!omitCell(l,c))index.push(a,l*columns+c-1,b);
        i++;
      }else{
        if(!omitCell(r,c))index.push(a,r*columns+c,b);
        j++;
      }
    }
    left=right;
  }
  geometry.setIndex(index);
}

const fairingLimits=v=>[395+93*v**1.6,864-50*v];
// Lower and upper edges traced from EC-HBM photograph 66. The diagonally
// terminated ramp is re-created only as far as it can be seen from outside.
const scoopSections=[[419,763.08,763.08],[429,762.08,762.85],[443,759.64,762.07],
  [454,757.88,761.85],[461.4,756.99,761.95],[467,756.41,762.58],
  [474.4,755.79,762.90],[477,755.55,761.43],[481.4,755.33,759.75],
  [487,755.04,758.06],[493.8,754.68,756.59],[497.6,754.49,755.73],
  [499,754.55,755.25],[501,754.82,754.82]];
const scoopXs=[...new Set([...scoopSections.map(r=>r[0]),...Array.from({length:11},(_,i)=>419+82*i/10)])].sort((a,b)=>a-b);
const ringSteps=144,ringIndex=original=>Math.round(original*ringSteps/384);
const upperCut=ringIndex(247),lowerCut=ringIndex(262),fairingBlendStart=ringIndex(229),fairingBlendEnd=ringIndex(280);
// These ring vertices coincide with the aperture boundary at every x station.
function fairingRingAngle(i,mid,r,limits,blend){
  const mirror=i>ringSteps*.75, j=mirror?ringSteps*1.5-i:i;
  const angle=k=>k*TAU/ringSteps;
  if(!blend || j<=fairingBlendStart || j>=fairingBlendEnd)return angle(i);
  const upper=Math.PI+Math.asin(clamp((mid-limits[2])/r,-1,1));
  const lower=Math.PI+Math.asin(clamp((mid-limits[1])/r,-1,1));
  const knots=[[fairingBlendStart,angle(fairingBlendStart)],[upperCut,upper],[lowerCut,lower],[fairingBlendEnd,angle(fairingBlendEnd)]];
  const a=mix(angle(j),sample(knots,j)[1],blend);
  return mirror?3*Math.PI-a:a;
}
function fairingOffset(x,y){
  const v=(y-750.2)/57.4;
  if(v<=0||v>=1)return 0;
  const [start,end]=fairingLimits(v),u=(x-start)/(end-start);
  if(u<=0||u>=1)return 0;
  const rise=T.MathUtils.smootherstep(u,0,.23),fall=1-T.MathUtils.smootherstep(u,.69,1);
  const recess=1-.49*Math.exp(-(((x-526)/33)**2))*T.MathUtils.smoothstep(y,783,797);
  const section=Math.sin(Math.PI*v),keel=26*section**.67*(1-v)**2.4;
  return (24.8*section**1.35*recess+keel)*rise*fall;
}
function fairingPoint(x,y,sign){
  const [,lo,hi,w]=sample(cad.body,x);
  const z=sectionBreadth(x,(2*y-lo-hi)/(hi-lo),w);
  return vec(x,y-bellyDrop(x,y),sign*(z+fairingOffset(x,y)));
}
// The mouth inserts closely spaced, nonuniform axial stations. Area-weighted
// triangle normals then lean toward whichever adjoining ring is farther away.
// Differentiate the continuous fairing in drawing X and undeformed height;
// the section and every service opening retain their actual mesh coordinates.
function smoothFairingNormals(geometry,rows){
  const normal=geometry.attributes.normal,base=new T.Vector3(),along=new T.Vector3(),up=new T.Vector3();
  const columns=rows[0].length;
  for(let i=0;i<rows.length;i++){
    const x=rows[i][0].x;
    if(x<=383||x>=880)continue;
    for(let j=0;j<columns;j++){
      const point=rows[i][j],side=Math.sign(point.z),span=Math.abs(point.z);
      if(point.y<738||point.y>820||span<18)continue;
      let height=point.y;
      for(let n=0;n<8;n++)height=point.y+bellyDrop(x,height);
      const weight=T.MathUtils.smoothstep(x,383,398)*(1-T.MathUtils.smoothstep(x,862,880))*
        T.MathUtils.smoothstep(span,18,29)*T.MathUtils.smoothstep(height,739,750)*(1-T.MathUtils.smoothstep(height,809,820));
      if(!weight)continue;
      along.subVectors(fairingPoint(x+.35,height,side),fairingPoint(x-.35,height,side));
      up.subVectors(fairingPoint(x,height+.24,side),fairingPoint(x,height-.24,side));
      along.cross(up).normalize().multiplyScalar(side);
      const k=i*columns+j;
      base.fromBufferAttribute(normal,k).lerp(along,weight).normalize();
      normal.setXYZ(k,base.x,base.y,base.z);
    }
  }
}
const bodyUV=p=>[(p.x-paintBounds.left)/(paintBounds.right-paintBounds.left),(p.y-paintBounds.bottom)/(paintBounds.top-paintBounds.bottom)];
function sectionBreadth(x,h,w){
  const barrel=T.MathUtils.smoothstep(x,64,302)*(1-T.MathUtils.smoothstep(x,959,1270));
  return w*Math.sqrt(Math.max(0,1-h*h))*mix(1,sample(cad.barrel,h)[1],barrel);
}
function bodyRing(row){
  const [x,low,high,width]=row,mid=(high+low)/2,r=(high-low)/2;
  const limits=sample(scoopSections,x);
  const blend=T.MathUtils.smoothstep(x,403,419)*(1-T.MathUtils.smoothstep(x,501,519));
  return Array.from({length:ringSteps+1},(_,i)=>{
    const t=fairingRingAngle(i,mid,r,limits,blend),y=mid+r*Math.sin(t),sgn=Math.cos(t)>=0?1:-1;
    return vec(x,y-bellyDrop(x,y),sgn*Math.max(0,sectionBreadth(x,(y-mid)/r,width)+fairingOffset(x,y)));
  });
}
function addBody(group,paint,lastPortWindow,register){
  const apuSplice=1420;
  const stations=[...new Set([...contourStations(cad.body,.11,24).map(r=>r[0]),...sequence(18,t=>roofStart+t*(roofEnd-roofStart)),...sequence(30,t=>395+469*t),...scoopXs,...noseDoorStations,apuSplice])].filter(x=>x<=apuSplice).sort((a,b)=>a-b);
  const cut=(r,c)=>(stations[r-1]>=roofStart&&stations[r]<=roofEnd&&c<=ringSteps/2)||
    stations[r-1]>=419 && stations[r]<=501 &&
    ((c>upperCut && c<=lowerCut)||(c>ringSteps*1.5-lowerCut && c<=ringSteps*1.5-upperCut));
  const sections=new Map();
  function ringAt(x){
    if(!sections.has(x))sections.set(x,bodyRing(sample(cad.body,x)));
    return sections.get(x);
  }
  const noseJoint=stations.indexOf(roofStart);
  const hull=paintedSkin(group,stations.slice(noseJoint).map(ringAt),paint.materials,(r,c)=>cut(r+noseJoint,c),true);
  // The fixed shell and its wheel-bay liners are the first two airframe
  // children used by the existing ray-based landing-gear clearance checks.
  const wells=new T.Group();group.add(wells);
  const fixedCuts=reliefApertures();
  const doors=doorApertures(),apertures=[...doors,...serviceApertures(),...fixedCuts];
  const skins=partitionSkin(hull,apertures);
  for(const {id} of fixedCuts){skins.get(id)?.geometry.dispose();skins.delete(id);}
  const doorLeaf=buildDoors(group,doors,skins,hull,fairingPoint,bodyUV,register);
  function wingHeight(x,z,upper){
    const s=Math.abs(z);
    if(s<60)return Infinity;
    const [,le,te]=sample(cad.wing,s);
    return wingPoint(s,clamp((x-le)/(te-le),0,1),1,upper).y;
  }
  function lowerHull(x,z){
    const ring=ringAt(x);let y=wingHeight(x,z,false);const span=Math.abs(z);
    for(let i=ringSteps*.75;i<ringSteps;i++){
      const a=ring[i],b=ring[i+1];
      if(span>=Math.min(a.z,b.z)-.0001&&span<=Math.max(a.z,b.z)+.0001&&Math.abs(b.z-a.z)>.00001)
        y=Math.min(y,mix(a.y,b.y,(span-a.z)/(b.z-a.z)));
    }
    return y;
  }
  addWells(wells,lowerHull,(x,z)=>wingHeight(x,z,true));
  for(const bay of wells.children)batchStatic(bay);
  const radome=paintedSkin(group,stations.slice(0,noseJoint+1).map(ringAt),paint.materials);
  radome.name='radome';radome.userData.inspectId='radome';
  // Reuse the hull's exact stations and angular samples so the underside
  // paint follows its double curvature, including the forward fairing.
  const undersideStations=stations.filter(x=>x>=142&&x<=471);
  const from=ringIndex(253),to=ringIndex(323);
  const bellyRows=undersideStations.map(x=>ringAt(x).slice(from,to+1));
  const belly=skin(group,bellyRows,paint.belly);
  const bellyUV=[];
  for(const x of undersideStations)for(let i=from;i<=to;i++)bellyUV.push((x-142)/329,(i-from)/(to-from));
  belly.geometry.setAttribute('uv',new T.Float32BufferAttribute(bellyUV,2));
  // The belly fish is a second overprint drawn in a different UV projection.
  // Any intersecting fragment must ride the same leaf as the hull below it.
  const paintedCargo=apertures.filter(d=>d.type==='cargo'&&d.x<471);
  const bellyFragments=partitionSkin(belly,paintedCargo,false);
  for(const d of paintedCargo){
    const patch=bellyFragments.get(d.id);if(!patch)continue;
    patch.userData.decal=true;patch.renderOrder=1;
    doorLeaf(d,d.side).add(patch);
  }
  // The overlay is coplanar with the base geometry and contributes no shadow.
  belly.userData.decal=true;belly.renderOrder=1;
  buildFlightDeck(group,stations,ringAt,x=>sample(cad.body,x),paint.materials,bodyUV,rod);
  group.add(lastPortWindow);
  addExterior(group,fairingPoint,x=>sample(cad.body,x),cad.windows,lastPortWindow,doorLeaf);
  addServicePanels(group,fairingPoint,lowerHull,{skins,surrounding:hull,paint,bodyUV,register});
  addFuselageDetails(group,fairingPoint,x=>sample(cad.body,x),lowerHull);
  const radomeLine=ringAt(roofStart);
  line(group,radomeLine,new T.LineBasicMaterial({color:0x686e6e,transparent:true,opacity:.56}));
  // The raised lightning diverters end short of the nose and follow the radome skin.
  const diverter=material(0xa7aaa6,.35,.50);
  const strips=new T.Group();group.add(strips);
  for(const [angle,tip] of [[Math.PI/2,-57],[.79,-52],[Math.PI-.79,-52],[.10,-59],[Math.PI-.10,-59],[-.61,-55],[Math.PI+.61,-55]]){
    const aft=roofStart-.6;
    const rows=sequence(32,t=>{
      const x=mix(tip,aft,t),[,lo,hi,w]=sample(cad.body,x),r=(hi-lo)/2;
      const half=.135*mix(.64,1,Math.min(1,t*9))/Math.hypot(r*Math.cos(angle),w*Math.sin(angle));
      return [-1,0,1].map(s=>{
        const a=angle+s*half,bump=s===0?.063:.026;
        return vec(x,(hi+lo)/2+(r+bump)*Math.sin(a),(w+bump)*Math.cos(a));
      });
    });
    skin(strips,rows,diverter);
  }
  addRadomeLatches(strips,fairingPoint,roofStart);
  batchStatic(strips);
  buildRadome(group,radome,strips,radomeLine.slice(0,-1),register,hull);
  const mouthXs=stations.filter(x=>x>=419&&x<=501);
  for(const sign of [-1,1])addFairingMouth(group,mouthXs,sign,register,paint,hull);
  addTailExterior(group,ringAt(apuSplice),x=>sample(cad.body,x),lowerHull);
  addAftJack(group,lowerHull);
  return lowerHull;
}
function foilThickness(t){return 5*(.2969*Math.sqrt(t)-.126*t-.3516*t*t+.2843*t**3-.1036*t**4);}
function wingPoint(span,u,sign,upper){
  const [,le,te,lo,hi]=sample(cad.wing,span);
  const yc=mix(lo,hi,.47+.06*Math.sin(u*Math.PI));
  const roundNose=1+.30*Math.exp(-u/.055)*(1-T.MathUtils.smootherstep(span,112,155));
  const f=clamp(foilThickness(u)*roundNose/.5001,0,1);
  const cuff=1-T.MathUtils.smootherstep(span,60,83);
  return vec(mix(le-11*cuff,te,u),mix(yc,upper?hi+3.5*cuff:lo-3*cuff,f),span*sign);
}
const lampSpan=90.6, lampHalfSpan=8.8;
function addExitArrows(group,sign){
  // Ink on the inboard upper wing follows the airfoil and points aft,
  // leading occupants away from the two adjacent overwing hatchways.
  const positions=[],indices=[];
  for(const [x,z] of [[598,103],[666,111]]){
    const shape=[[0,-1.5],[15,-1.5],[15,-4.1],[23,0],[15,4.1],[15,1.5],[0,1.5]];
    const offset=positions.length/3;
    for(const [dx,dz] of shape){
      const span=z+dz,[,le,te]=sample(cad.wing,span);
      const p=wingPoint(span,(x+dx-le)/(te-le),sign,true);positions.push(p.x,p.y+.11,p.z);
    }
    for(const tri of T.ShapeUtils.triangulateShape(shape.map(p=>new T.Vector2(...p)),[]))
      indices.push(...(sign>0?tri.reverse():tri).map(v=>v+offset));
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();
  const arrows=mesh(group,geo,material(0x525654,0,.59));arrows.name='overwing-escape-arrows';arrows.userData.decal=true;
}
function wingNose(s,a,sign){
  return wingPoint(s,(1-Math.cos(a))/2,sign,Math.sin(a)>=0);
}
function lampAngles(q){
  const half=.303*Math.sqrt(Math.max(0,1-q*q))*(1+.19*q);
  const center=.065-.13*q;
  return [center-half,center+half];
}
// The edge of the glazing and the opening share the same section stations.
function lampEdge(t,scale,sign,depth=0){
  const q=Math.cos(t), limits=lampAngles(q);
  const angle=(Math.sin(t)>=0?limits[1]:limits[0])*scale;
  const p=wingNose(lampSpan+q*lampHalfSpan*scale,angle,sign);
  p.x+=depth;return p;
}
function addLandingLight(group,sign){
  // All rings are parameterized in the local span direction. Aim exposed
  // optical surfaces towards the lamp opening on either mirrored wing.
  const lampSkin=(owner,rows,mat,uv)=>faceToward(skin(owner,rows,mat,uv),vec(-1,0,0));
  const casing=material(0x151e27,.13,.82), seal=material(0x242a30,.11,.65);
  const reflector=material(0xa9b8c3,.91,.19), ringMat=material(0x858f91,.58,.38);
  reflector.userData.skyReflection=.78;ringMat.userData.skyReflection=true;
  const boundary=(scale,depth)=>sequence(48,t=>lampEdge(t*TAU,scale,sign,depth));
  lampSkin(group,sequence(3,k=>boundary(mix(1,1.18,k),-.06)),leadingMetal);
  line(group,boundary(1.18,-.08),new T.LineBasicMaterial({color:0x75868a,transparent:true,opacity:.54}));
  lampSkin(group,[boundary(1,-.016),boundary(.965,.02),boundary(.932,.33)],ringMat);
  lampSkin(group,[boundary(.932,.33),boundary(.907,.40),boundary(.90,1.04)],seal);
  const anchor=wingNose(lampSpan,.02,sign);
  const back=boundary(.90,0).map(p=>vec(anchor.x+12+.48*(sign*p.z-lampSpan),p.y,p.z));
  lampSkin(group,[boundary(.90,1.04),back],casing);
  lampSkin(group,[back,back.map(()=>vec(anchor.x+12,anchor.y,anchor.z))],casing);
  const opticLines=new T.LineBasicMaterial({color:0x777971,transparent:true,opacity:.63});
  const housing=material(0x222a32,.19,.61), clampMetal=material(0x757d7d,.42,.53);
  const sockets=[];
  for(const [ds,radius,slope] of [[5.02,3.96,-.24],[-3.02,2.49,.21]]){
    const s=lampSpan+ds, center=wingNose(s,.065-.13*ds/lampHalfSpan,sign);
    const at=(f,depth,a)=>{
      const z=radius*f*Math.cos(a)/Math.hypot(1,slope);
      return vec(center.x+(ds>0?7.05:5.5)+depth+slope*z,center.y+(ds<0?-.27:0)+radius*f*Math.sin(a),sign*(s+z));
    };
    const optic=(f,depth)=>sequence(36,t=>at(f,depth,t*TAU));
    sockets.push(optic(1.04,.04).slice(0,-1));
    lampSkin(group,[optic(1.04,.10),optic(1.02,-.52),optic(1,-.8)],housing);
    lampSkin(group,[optic(1,-.8),optic(.96,-.90),optic(.91,-.83),optic(.89,-.62)],ringMat);
    if(ds>0){
      const bowl=lampSkin(group,sequence(8,k=>optic(.89*(1-k),-.60+1.66*(1-(1-k)**2))),reflector);
      const bounce=[];
      for(let k=0;k<=8;k++)for(let n=0;n<=36;n++){
        const y=(1-k/8)*Math.sin(TAU*n/36);
        const light=.50-.22*y-.10*(k/8);
        bounce.push(light*.88,light*.94,light);
      }
      reflector.vertexColors=true;bowl.geometry.setAttribute('color',new T.Float32BufferAttribute(bounce,3));
      const shield=material(0x8093a6,.75,.29);shield.userData.skyReflection=.85;
      lampSkin(group,sequence(10,k=>sequence(16,t=>{
        const h=mix(-.59,-.16,k),side=(t-.5)*mix(.66,1.05,k);
        return at(Math.hypot(side,h),-.59+.44*k-.13*Math.sin(t*Math.PI),Math.atan2(h,side));
      })),shield);
      const lensMat=new T.MeshPhysicalMaterial({color:0x839fb9,roughness:.16,metalness:.13,clearcoat:1,
        clearcoatRoughness:.10,transparent:true,opacity:.24,depthWrite:false,side:T.DoubleSide});
      lensMat.userData.skyReflection=true;
      const face=lampSkin(group,sequence(5,k=>optic(.91*k,-.85-.41*(1-k*k))),lensMat);
      face.userData.glazing=true;face.renderOrder=1;
    }else{
      lampSkin(group,[optic(.89,-.62),optic(.48,-.77)],material(0xb7b4a8,.55,.37));
      for(const r of [.52,.61,.70,.79,.86])line(group,optic(r,-.79),opticLines);
      for(let j=0;j<44;j++)line(group,[at(.51,-.80,j*TAU/44),at(.87,-.8,j*TAU/44+.024)],opticLines);
      const centerGlass=material(0x607383,.57,.21);centerGlass.userData.skyReflection=true;
      lampSkin(group,sequence(5,k=>optic(.48*k,-.75-.39*(1-k*k))),centerGlass);
      for(const dy of [-.12,.13])line(group,sequence(24,k=>{
        const z=mix(-.41,.41,k),f=Math.hypot(z,dy);
        return at(f,-.78-.39*(1-(f/.48)**2),Math.atan2(dy,z));
      }),opticLines);
    }
    for(const a of [.60,2.67,4.73]){
      rod(group,at(.995,-.52,a),at(1.09,.18,a),.09,.12,clampMetal);
    }
  }
  // The two optical units share a dark faceplate. Each individual bezel
  // terminates in its own cutout, so no cylinder or support floats in the bay.
  const frame=sequence(64,t=>{
    const a=t*TAU,ds=11.0*Math.cos(a),span=lampSpan+ds;
    const p=wingNose(span,.065-.13*ds/lampHalfSpan,sign);
    p.x+=18;p.y+=5.95*Math.sin(a);return p;
  }).slice(0,-1);
  const yz=loop=>loop.map(p=>new T.Vector2(sign*p.z,p.y));
  const plate=new T.BufferGeometry().setFromPoints([...frame,...sockets.flat()]);
  plate.setIndex(T.ShapeUtils.triangulateShape(yz(frame),sockets.map(yz)).flat());
  plate.computeVertexNormals();faceToward(mesh(group,plate,casing),vec(-1,0,0));
  const cover=new T.MeshPhysicalMaterial({color:0x7f9db8,metalness:.27,roughness:.12,clearcoat:1,clearcoatRoughness:.10,
    transparent:true,opacity:.28,depthWrite:false,side:T.DoubleSide});
  cover.userData.skyReflection=true;
  const lens=lampSkin(group,sequence(5,k=>boundary(Math.max(.00001,k)*.938,.08)),cover);
  lens.renderOrder=2;lens.userData.glazing=true;
  const fastenerAngles=sequence(27,t=>(t*27/28+.012)*TAU);
  const normals=fastenerAngles.map(t=>{
    const tangent=lampEdge(t+.001,1.105,sign).sub(lampEdge(t-.001,1.105,sign));
    return tangent.cross(lampEdge(t,1.107,sign).sub(lampEdge(t,1.103,sign))).normalize();
  });
  fasteners(group,fastenerAngles.map(t=>lampEdge(t,1.105,sign,-.12)),.13,rim,normals);
}
function wingRootNose(group,sign,end,chord){
  const near=lampSpan-lampHalfSpan,far=lampSpan+lampHalfSpan;
  const lampCuts=sequence(32,t=>lampSpan-lampHalfSpan*Math.cos(t*Math.PI));
  const spans=[...cad.wing.map(s=>s[0]).filter(s=>(s<near||s>far)&&s<end),...lampCuts,end].sort((a,b)=>a-b);
  const endAngle=Math.acos(1-2*chord);
  for(const side of [1,-1]){
    for(const [from,to,mat] of [[0,.56,leadingMetal],[.56,endAngle,wingGrey]]){
      const nose=skin(group,spans.map(s=>{
        const q=(s-lampSpan)/lampHalfSpan;
        const limits=Math.abs(q)<=1.000001?lampAngles(clamp(q,-1,1)):[0,0];
        const begin=from || (side===1?limits[1]:-limits[0]);
        return sequence(10,t=>wingNose(s,side*mix(begin,to,t),sign));
      }),mat);
      if(sign!==side)reverseFaces(nose.geometry);
    }
  }
  addLandingLight(group,sign);
}
function addFairingMouth(group,xs,sign,register,paint,surrounding){
  const inner=material(0xb9b6b1,.27,.66),hemlip=material(0xc1bdb7,.53,.39);
  const returnWall=material(0x808485,.22,.69);
  function section(x){
    const [,low,high]=sample(scoopSections,x),width=high-low;
    const gain=T.MathUtils.smoothstep(x,419,471),tip=T.MathUtils.smoothstep(width,0,1.9);
    const depth=tip*(.20+6.4*gain),thick=Math.min(.42,width*.09);
    const point=(f,d)=>{
      const p=fairingPoint(x,mix(low,high,f),sign);
      p.y+=d*.42;p.z-=sign*d*.90;
      return p;
    };
    return {point,depth,thick,tip};
  }
  const mouthSkin=(rows,mat)=>{
    const panel=skin(group,rows,mat);if(sign<0)reverseFaces(panel.geometry);return panel;
  };
  const sections=xs.map(section);
  mouthSkin(sections.map(({point,thick})=>[point(0,0),point(.036,-.16*thick),
    point(.086,-.12*thick),point(.123,.50*thick),point(.15,thick*1.65)]),hemlip);
  mouthSkin(sections.map(({point,thick,depth})=>[point(.15,thick*1.65),point(.17,depth*.67),point(.20,depth)]),returnWall);
  const ramp=mouthSkin(sections.map(({point,depth})=>sequence(20,f=>{
    const camber=1-.29*f-.14*Math.sin(Math.PI*f);
    return point(mix(.20,.93,f),depth*camber);
  })),inner);
  const shades=[];
  sections.forEach(({depth},j)=>{
    const aft=T.MathUtils.smoothstep(xs[j],440,493);
    for(let k=0;k<=20;k++){
      const h=k/20;
      const light=1-(depth/8)*(.24+.18*h+.46*aft)+.07*Math.sin(Math.PI*h);
      shades.push(light,light*.993,light*.981);
    }
  });
  inner.vertexColors=true;ramp.geometry.setAttribute('color',new T.Float32BufferAttribute(shades,3));
  registerRamAir({group,ramp,point:section,sign,xs,register,paint,bodyUV,surrounding});
  mouthSkin(sections.map(({point,depth,thick})=>[point(.93,.72*depth),point(.968,thick),point(1,0)]),returnWall);
  const lap=new T.LineBasicMaterial({color:0x615e59,transparent:true,opacity:.72});
  line(group,sections.map(({point,thick})=>point(.035,-thick*.20)),lap);
  const hardware=[];
  for(let x=425;x<497;x+=3.35){
    const [,low,high]=sample(scoopSections,x);
    for(const y of [high+.61,low-.68])hardware.push(fairingPoint(x,y,sign).add(vec(0,-.028,sign*.025)));
  }
  const normals=hardware.map(p=>vec(0,-.67,sign*.74));
  fasteners(group,hardware,.11,material(0x859090,.51,.40),normals);
}
function addBodyFairing(group,sign){
  // Panel paths follow the exact same fillet as the continuous body shell.
  const surface=(u,v)=>{
    const lower=750.2, upper=807.6;
    const y=mix(lower,upper,v),[start,end]=fairingLimits(v);
    return fairingPoint(mix(start,end,u),y,sign);
  };
  function panel(points){
    line(group,points.map(p=>p.clone().add(vec(0,0,sign*.055))),new T.LineBasicMaterial({color:0x778487,transparent:true,opacity:.56}));
  }
  panel(sequence(76,t=>surface(.038+.064*t+.018*Math.sin(Math.PI*t),.236+.745*t)));
  for(const station of [.30,.54,.79])panel(sequence(50,t=>surface(station+.035*t,.14+.69*t)));
  panel(sequence(100,t=>surface(.09+.81*t,.80+.055*Math.sin(t*Math.PI))));
  panel(sequence(100,t=>surface(.19+.68*t,.222-.03*Math.sin(t*Math.PI))));
}
function trackHousing(group,rows,sign,{capStart=true,capEnd=true,omitCell}={}){
  const sections=rows.map(([x,inner,outer,bottom],i)=>{
    const s=(inner+outer)/2,[,le,te]=sample(cad.wing,s);
    const u=clamp((x-le)/(te-le),0,1);
    const underside=wingPoint(s,u,sign,false).y;
    const top=underside+1.8-Math.max(0,x-te)*.055;
    const low=bottom??(i<rows.length/2?top-.92*(outer-inner):rows[i-1][3]??top-1);
    const radius=(outer-inner)/2;
    return sequence(48,j=>{
      const a=j*TAU,c=Math.cos(a),t=(1+Math.sin(a))/2;
      return vec(x,mix(low,Math.max(low+.25,top),t),sign*(s+radius*c*(.74+.26*t)));
    });
  });
  const close=row=>row.map(()=>row[0].clone().lerp(row[24],.5));
  const rings=sections.slice();
  if(capStart)rings.unshift(close(sections[0]));
  if(capEnd)rings.push(close(sections.at(-1)));
  const shell=skin(group,rings,wingPaint,undefined,omitCell);if(sign<0)reverseFaces(shell.geometry);
  detailFairingShell(group,shell,sections,sign);
  return sections;
}
function addTail(group,materials,controls){
  const finPoint=(h,u,f)=>{
    const [,le,te]=sample(cad.fin,h),x=mix(le,te,u);
    const thickness=Math.max(0,Math.min(sample(cad.finPlan,x)[1],sample(cad.finWidth,h)[1]*foilThickness(u)*2));
    return vec(x,h,(2*f-1)*thickness);
  };
  const fin={skin,surface:finPoint}, paint={topMat:materials[0],bottomMat:materials[1],uv:bodyUV,steps:14};
  const zero=()=>0,one=()=>1;
  for(const [low,high,active] of [[887,898.54,false],[898.54,1173.3,true],[1173.3,cad.fin.at(-1)[0],false]]){
    const ss=stations(cad.fin,low,high);
    if(!active){block(fin,group,ss,zero,one,paint);continue;}
    const hinge=h=>{
      const [,le,te]=sample(cad.fin,h);
      const x=mix(1296.54,1434.21,(h-898.54)/(1161.81-898.54));
      return clamp((x-le)/(te-le),.03,.97);
    };
    block(fin,group,ss,zero,hinge,paint);
    const rudder=pivot(group,'rudder',...lineHinge(fin,ss,hinge));
    block(fin,rudder.node,ss,h=>hinge(h)+.0015,one,paint);
    controls.register(({yaw})=>rudder.move(27*yaw));
  }
  addFinExterior(group,finPoint);
  addFinHatches(group,finPoint);
  for(const sign of [-1,1]){
    const trim=pivot(group,'stabilizer-trim',vec(1362,873,0),vec(1362,873,1));
    controls.register(({trim:setting})=>trim.move(setting*(setting>=0?10:4)));
    const hp=(s,u,f)=>{
      const [,le,te,lo,hi]=sample(cad.stabilizer,s);
      return vec(mix(le,te,u),(lo+hi)/2+(2*f-1)*(hi-lo)*foilThickness(u),sign*s);
    };
    const stab={skin,surface:hp};
    // The buried end of the stabilizer stops beside the APU liner. Its
    // innermost exposed skin is farther outboard at all trim settings.
    for(const [low,high,active] of [[6.788,41,false],[41,279.7,true],[279.7,cad.stabilizer.at(-1)[0],false]]){
      const ss=stations(cad.stabilizer,low,high);
      if(!active){block(stab,trim.node,ss,zero,one,{steps:14});continue;}
      const hinge=s=>{
        const [,le,te]=sample(cad.stabilizer,s);
        return clamp((mix(1363.3,1471.2,(s-41)/238.7)-le)/(te-le),.05,.97);
      };
      block(stab,trim.node,ss,zero,hinge,{steps:14});
      const elevator=pivot(trim.node,'elevator',...lineHinge(stab,ss,hinge));
      block(stab,elevator.node,ss,s=>hinge(s)+.0015,one);batchStatic(elevator.node);
      addElevatorWicks(elevator.node,sign,hp);
      controls.register(({pitch})=>elevator.move(pitch*(pitch>=0?25:18)));
    }
    batchStatic(trim.node);
  }
}
function fitPylon(pylon,sign,cz){
  // Forward crown follows the side drawing. Behind the leading edge the
  const parent=pylon;
  // housing meets the wing skin; the lower heat shield clears the hot nozzle.
  const pyl=[[472,790.5,791.2,1.1],[491,791.4,797.7,6.4],[505,791,801,8.6],
    [535,789.8,805,10.7],[575,785,808.5,12.5],[596,777,808.4,12.7],
    [616.4,775.4,806,11.8],[642.4,769.6,805,10.7],[665,769.8,804,9.1],
    [682.1,770.2,803.7,7.2],[695,782,803.8,5],[703,792,803.8,2.4],[709,800,803.5,.15]];
  const [,wingLE,wingTE]=sample(cad.wing,cz);
  const pylonAt=(x,a)=>{
    const [,lo,hi,w]=sample(pyl,x),c=Math.cos(a),s=Math.sin(a),span=cz+w*Math.sign(c)*Math.abs(c)**.72;
    const u=clamp((x-wingLE)/(wingTE-wingLE),0,1),shoulder=wingPoint(span,u,sign,false).y+2.5;
    const top=mix(hi,shoulder,T.MathUtils.smoothstep(x,wingLE,wingLE+19));
    return vec(x,mix(lo,top,(1+Math.sign(s)*Math.abs(s)**.74)/2),sign*span);
  };
  for(const [start,end] of [[472,616.4],[616.4,pyl.at(-1)[0]]]){
    for(const [a,b] of [[-.84,Math.PI+.84],[Math.PI+.84,TAU-.84]]){
      const panel=skin(parent,sequence(28,t=>sequence(20,k=>pylonAt(mix(start,end,t),mix(a,b,k)))),
        start>616&&a>0?nozzle:wingPaint);
      if(sign<0)reverseFaces(panel.geometry);
    }
  }
  for(const x of [506,575,616.4,665,682.1])line(parent,sequence(60,k=>pylonAt(x,k*TAU)),wingSeam);
  batchLines(pylon);
  return pylonAt;
}
export const parts={
  airframe:{label:'机身',en:'FUSELAGE',ata:'53 / 56',note:'机身纵向轮廓取自侧视，中央截面取自正视。驾驶舱各块玻璃的边缘由侧视与俯视共同定位。',focus:[-9,3.5,0],size:19},
  wing:{label:'主翼',en:'WING',ata:'57 / 27',note:'沿前缘向机身看，右翼根的透明灯罩包住两只灯具。向下转动可观察翼身整流面怎样过渡到机腹。',focus:[0,2.8,7.2],size:22},
  engine:{label:'发动机',en:'POWERPLANT',ata:'71',note:'从银色进气唇向内依次可见进气道内壁、叶尖环带、风扇叶片和带螺旋标记的轮毂。选择进气口实拍视角可从右前方近看。',focus:[-4.1,1.6,4.9],size:9},
  tail:{label:'尾翼',en:'EMPENNAGE',ata:'55',note:'垂尾背鳍向前平顺接入机身，水平尾翼向后伸出尾锥。垂尾从侧视图取形，平尾用俯视图限定展长与后掠。',focus:[15.8,7,0],size:15},
  gear:{label:'起落架',en:'LANDING GEAR',ata:'32',note:'轮胎、轮辋、双轮中心距及轴距按波音轮迹图取值。剪式连杆、舱内管路和支架依据实拍重建，细部尺寸为近似值。',focus:[-.1,1.28,2.86],size:5}
};
export function aircraft(livery='plain',maxTextureSize=4096,prepared,display){
  const root=new T.Group();root.scale.setScalar(.0254);root.position.set(-708.5*.0254,-694.75*.0254,0);
  const assemblies=[],panelEntries=[];
  const register=entry=>panelEntries.push(entry);
  const paint=paintSet(root,livery,maxTextureSize,prepared,display),surfaces=buildSurfaces();
  const wingMarkings=[];
  // JA05RK's last port window is one frame forward of the CAD baseline.
  const lastPortWindow=new T.Group();
  lastPortWindow.visible=livery!=='jinbei';
  function part(id,offset,fn){
    const group=new T.Group();group.userData.part=id;group.userData.dynamicTransform=true;root.add(group);fn(group);batchLines(group);
    assemblies.push({group,id,offset});
  }
  let lowerHull;
  part('airframe',vec(0,0,0),g=>{lowerHull=addBody(g,paint,lastPortWindow,register);for(const sign of [-1,1])addBodyFairing(g,sign);});
  part('tail',vec(120,75,0),g=>addTail(g,paint.fin,surfaces));
  for(const sign of [-1,1]){
    part('wing',vec(0,30,sign*100),g=>{
      const marks=new T.Group();g.add(marks);marks.visible=livery==='peacock';wingMarkings.push(marks);
      surfaces.wing({parent:g,sign,skin,rod,point:wingPoint,addNose:wingRootNose,metal:leadingMetal,track:trackHousing,marks});
      addWingtipExterior(g,sign,wingPoint);
      addWingExteriorDetails(g,sign,wingPoint);
      addWingServiceHardware(g,sign,wingPoint,wingGrey,register);
      addExitArrows(g,sign);
    });
    part('engine',vec(-60,-39,sign*106),g=>addEngine(g,sign,paint.engine,buildFanCowls,fitPylon));
    part('gear',vec(10,-49,sign*29),g=>addLandingGear(g,false,sign));
  }
  let setNoseGearMark;
  part('gear',vec(-20,-45,0),g=>{setNoseGearMark=addLandingGear(g,true,0,lowerHull,livery);});
  surfaces.initialize();
  const surfaceIds={slat:'slat',krueger:'krueger',aileron:'aileron','main-flap':'flap','aft-flap':'flap',
    spoiler:'spoiler',rudder:'rudder',elevator:'elevator','stabilizer-trim':'stabilizer'};
  const movingNames=new Set(['installed-fan','last-turbine-rotor','translating-sleeve','blocker-door','blocker-link','track-fairing-aft','fan-cowl','flap-drive','slat-track']);
  root.traverse(node=>{
    if(Object.hasOwn(surfaceIds,node.name)){node.userData.inspectId=surfaceIds[node.name];node.userData.dynamicTransform=true;}
    if(movingNames.has(node.name))node.userData.dynamicTransform=true;
  });
  const maintenance=buildMaintenanceProps(root);
  const fuel=panelEntries.find(entry=>entry.id==='pressure-refuel');
  if(fuel){
    fuel.ensure=()=>maintenance.prepare('pressure-refuel');
    fuel.command=(value,instant)=>maintenance.setFuelOpening(value,instant);
  }
  panelEntries.push(...cowlPanelEntries(assemblies,maintenance));
  const panels=makePanelController(panelEntries);
  const independent=[...paint.materials,...paint.fin,paint.belly,paint.engine];
  root.traverse(obj=>{
    if(obj.userData.inspectId==='beacon'||obj.userData.inspectId==='strobe')independent.push(obj.material);
  });
  const shareMaterials=createMaterialPool(independent);
  shareMaterials(root);maintenance.onBuild(shareMaterials);panels.onBuild(shareMaterials);
  return {root,assemblies,surfaces,maintenance,panels,shareMaterials,paintState:paint.state,promoteLivery:paint.promote,prewarmLivery:paint.prewarm,setLivery(next,images){
    setNoseGearMark(next);
    for(const marks of wingMarkings)marks.visible=next==='peacock';
    lastPortWindow.visible=next!=='jinbei';paint.change(next,images);
  },inspectPaint:paint.chart.inspect,paintChart:paint.chart,updateAdaptivePaint:paint.chart.update};
}
// Person clearance in the same inch datum as the visible aircraft. Check the
// head against the belly and the body against equipment down to floor level.
export function walkClear(wx,wy,wz,apron=false){
  const x=wx/.0254+708.5,z=wz/.0254,y=wy/.0254+694.75,span=Math.abs(z);
  if(Math.abs(wx)>(apron?40:19.6)||Math.abs(wz)>(apron?36:23.6))return false;
  for(const gear of [footprint.nose,footprint.main]){
    if(Math.abs(x-gear.x)<gear.diameter/2+7&&Math.abs(span-gear.track/2)<gear.spacing/2+gear.width/2+6)return false;
  }
  if(((x-534)/120)**2+((span-191.5)/53)**2<1)return false;
  const [,lo,hi]=sample(cad.body,x);
  if(x>=-66&&x<1427&&y+2>=lo-bellyDrop(x,lo)&&y<hi&&!insideWell(x,z)){
    const envelope=fairingPoint(x,clamp(y+2+bellyDrop(x,lo),lo+.05,(lo+hi)/2),1);
    if(span<envelope.z+6)return false;
  }
  return true;
}
