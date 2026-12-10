'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {registerHooks} = require('node:module');
const {gunzipSync} = require('node:zlib');

const project = path.resolve(__dirname, '..');
const offline = process.argv[2] ? path.resolve(process.argv[2]) : path.join(project, '..', '737-800 三维研习室.html');
const output = process.argv[3] ? path.resolve(process.argv[3]) : path.join(project, '第十二阶段验收', '贴合测量.json');
const limits = {blockedRays:0, oilMinClearanceMm:0.2, portCornerCount:4,
  keepClearToFrameMm:4, oilRimMinClearanceMm:.1, clearanceFromWalkwayPaintMm:20, walkwayRotationErrorDeg:1,
  grilleBedFlatnessMm:.05, grilleVaneBedGapMm:1, grilleFaceRayToleranceMm:.05};

function installReleaseModules(html) {
  const match = /<script type="application\/octet-stream" id="offline-code">([A-Za-z0-9+/=]+)<\/script>/.exec(html);
  assert(match, 'Offline ESM payload missing');
  const modules = JSON.parse(gunzipSync(Buffer.from(match[1],'base64')).toString('utf8'));
  registerHooks({
    resolve(specifier, context, next) {
      if (Object.hasOwn(modules,specifier)) return {url:'ngrelease:'+specifier,shortCircuit:true};
      return next(specifier,context);
    },
    load(url,context,next) {
      if (url.startsWith('ngrelease:')) return {format:'module',source:modules[url.slice(10)],shortCircuit:true};
      return next(url,context);
    }
  });
}

// These tests read the release's meshes and vector painting commands, not
// raster pixels. Supply only the canvas primitives needed to construct them.
function canvasContext(canvas,overrides={}) {
  const gradient=()=>({addColorStop(){}}),blank=(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4)});
  const context={canvas,createLinearGradient:gradient,createRadialGradient:gradient,
    measureText:text=>({width:text.length*15}),getImageData:blank,createImageData:(w,h)=>blank(0,0,w,h),...overrides};
  return new Proxy(context,{get:(obj,key)=>key in obj?obj[key]:()=>{}});
}
function provideCanvas() {
  global.document={createElement(){
    const canvas={width:1,height:1},ctx=canvasContext(canvas);
    canvas.getContext=()=>ctx;
    return canvas;
  }};
  global.ImageData=class {constructor(data,width,height){Object.assign(this,{data,width,height});}};
  global.window=globalThis;global.matchMedia=()=>({matches:false});global.location=new URL('file:///');
}
function staticCorners(paintDetails,paintService) {
  const result=[];
  for(const livery of ['plain','peacock','jinbei'])for(const side of [-1,1]){
    let points=[];const elbows=[];
    const c=canvasContext({},{
      beginPath(){points=[];},moveTo(x,y){points.push([x,y]);},lineTo(x,y){points.push([x,y]);},
      stroke(){
        if(points.length!==3||!points.every(([x,y])=>x>=182&&x<=246&&y>=803&&y<=835))return;
        elbows.push(points[1]);
      }
    });
    paintDetails(c,side);paintService(c,livery,side);
    assert.equal(elbows.length,limits.portCornerCount,'Extra or missing static-port corner');
    assert.deepEqual(elbows.map(p=>p.join('/')).sort(),['186/808','186/830','242/808','242/830']);
    result.push({livery,side,corners:elbows});
  }
  return result;
}
function trianglesInBounds(T,mesh,x0,x1,y0,y1,side) {
  const pos=mesh.geometry.attributes.position,index=mesh.geometry.index?.array,faces=[];
  for(let i=0;i<(index?.length??pos.count);i+=3){
    const a=index?.[i]??i,b=index?.[i+1]??i+1,c=index?.[i+2]??i+2;
    if(side!==undefined&&(pos.getZ(a)+pos.getZ(b)+pos.getZ(c))*side<0)continue;
    const xs=[pos.getX(a),pos.getX(b),pos.getX(c)],ys=[pos.getY(a),pos.getY(b),pos.getY(c)];
    if(Math.max(...xs)<x0||Math.min(...xs)>x1||Math.max(...ys)<y0||Math.min(...ys)>y1)continue;
    faces.push([a,b,c].map(j=>new T.Vector3().fromBufferAttribute(pos,j)));
  }
  return faces;
}
function frontDepth(T,triangles,x,y,side) {
  const ray=new T.Ray(new T.Vector3(x,y,side*420),new T.Vector3(0,0,-side)),point=new T.Vector3();
  let outer=-Infinity;
  for(const [a,b,c] of triangles)
    if(ray.intersectTriangle(a,b,c,true,point))outer=Math.max(outer,point.z*side);
  return outer;
}
function grilleVaneCheck(T,frame) {
  // The first solid is the 16-corner mounting bezel and bed. Each following
  // solid is one folded six-corner vane with its own end caps.
  const faces=trianglesInBounds(T,frame,-Infinity,Infinity,-Infinity,Infinity);
  const bezelFaces=16+3*(16*2)+16, vaneFaces=4+3*(6*2)+4;
  assert.equal(faces.length,bezelFaces+9*vaneFaces,'Unexpected exhaust mounting or vane topology');
  const bed=faces.slice(bezelFaces-16,bezelFaces);
  const plane=new T.Plane().setFromCoplanarPoints(...bed[0]);
  const flatness=Math.max(...bed.flat().map(p=>Math.abs(plane.distanceToPoint(p))))*25.4;
  assert(flatness<=limits.grilleBedFlatnessMm,'Exhaust backing bows into the vane row: '+flatness);
  const minGap=[],raysPerVane=[],sampleWeights=[[1/3,1/3,1/3],[.8,.1,.1],[.1,.8,.1],[.1,.1,.8]];
  let worstRayErrorMm=0;
  const normal=plane.normal,towardBed=normal.clone().negate(),hit=new T.Vector3();
  for(let i=0;i<9;i++){
    const begin=bezelFaces+i*vaneFaces;
    // Select the two largest outward-facing triangles of the long, central
    // extrusion. Their welded diagonal is where the old dark triangles showed.
    const middle=faces.slice(begin+4+12,begin+4+24);
    const broad=middle.map(face=>{
      const tri=new T.Triangle(...face);
      return {face,projectedArea:tri.getNormal(new T.Vector3()).dot(normal)*tri.getArea()};
    }).sort((a,b)=>b.projectedArea-a.projectedArea).slice(0,2);
    assert(broad.every(f=>f.projectedArea>1),'Missing exposed broad face on vane '+(i+1));
    let gap=Infinity,count=0;
    for(const {face} of broad)for(const weights of sampleWeights){
      const p=new T.Vector3();
      face.forEach((v,k)=>p.addScaledVector(v,weights[k]));
      gap=Math.min(gap,plane.distanceToPoint(p)*25.4);
      const origin=p.clone().addScaledVector(normal,8),ray=new T.Ray(origin,towardBed);
      let first=Infinity;
      for(const [a,b,c] of faces){
        if(ray.intersectTriangle(a,b,c,true,hit))first=Math.min(first,hit.distanceTo(origin));
      }
      const error=Math.abs(first-8)*25.4;
      assert(error<=limits.grilleFaceRayToleranceMm,'Vane '+(i+1)+' face occluded by its blade, backing or bezel: '+error);
      worstRayErrorMm=Math.max(worstRayErrorMm,error);count++;
    }
    assert(gap>=limits.grilleVaneBedGapMm,'Exhaust backing intersects vane '+(i+1)+': '+gap);
    minGap.push(gap);raysPerVane.push(count);
  }
  return {bedFlatnessMm:flatness,vaneFaceRays:raysPerVane,vaneFaceToBedMinMm:minGap,maxVaneFaceRayErrorMm:worstRayErrorMm};
}
function grilleCheck(T,root,barrel,side) {
  const frame=root.getObjectByName('ram-exhaust-grille-'+side);
  const region=[519,542,778.3,782.5];
  const grille=trianglesInBounds(T,frame,...region,side),paint=trianglesInBounds(T,barrel,...region,side);
  let total=0,blocked=0,minimum=Infinity;
  for(let i=0;i<=92;i++)for(let j=0;j<20;j++){
    const x=519+i*.25,y=778.3+j*.21;
    const front=frontDepth(T,grille,x,y,side),under=frontDepth(T,paint,x,y,side);
    assert(Number.isFinite(front)&&Number.isFinite(under),'Missing painted skin or grille at '+[x,y,side]);
    const gap=(front-under)*25.4;minimum=Math.min(gap,minimum);if(gap<=0)blocked++;total++;
  }
  assert.equal(total,1860);assert.equal(blocked,limits.blockedRays,'Fuselage hides grille');
  return {side,rays:total,blocked,minDepthMm:minimum,...grilleVaneCheck(T,frame)};
}
function oilCheck(T,root,id) {
  const door=root.getObjectByName('oil-access-'+id),owner=door.parent;
  const ink=owner.children.find(o=>o.name==='nacelle-stencils');
  const oil=trianglesInBounds(T,ink,515,525,763,765);
  const paint=owner.children.filter(o=>o.name==='fan-cowl-skin')
    .flatMap(mesh=>trianglesInBounds(T,mesh,514,526,762,766));
  assert(oil.length>=4,'Oil stencil does not follow the curved paint');
  let blocked=0,total=0,minimum=Infinity;
  for(const corners of oil){
    const centroid=corners[0].clone().add(corners[1]).add(corners[2]).divideScalar(3);
    for(const p of [...corners,centroid]){
      // Oil is on the -Z face of each engine, in both installations.
      const wall=frontDepth(T,paint,p.x,p.y,-1);
      assert(Number.isFinite(wall),'Oil marking lacks underlying fan cowl');
      const clearance=(-p.z-wall)*25.4;minimum=Math.min(clearance,minimum);
      if(clearance<=0)blocked++;total++;
    }
  }
  assert.equal(blocked,limits.blockedRays);assert(minimum>=limits.oilMinClearanceMm,'Oil marking grazes cowl');
  const keepClear=trianglesInBounds(T,ink,527,535,746,752);
  assert(keepClear.length,'Missing KEEP CLEAR below warning frame');
  const gap=(749.75-Math.max(...keepClear.flat().map(p=>p.y)))*25.4;
  assert(gap>limits.keepClearToFrameMm,'KEEP CLEAR overlaps the bottom line of the hazard frame');
  const area=[511,529,741.8,762.2];
  const rim=trianglesInBounds(T,door.getObjectByName(door.name+'-rim-and-catch'),...area);
  const lid=trianglesInBounds(T,door.getObjectByName(door.name+'-paint'),...area);
  let rimMin=Infinity,rimSamples=0;
  // Rays through the inset hairline along the bottom edge and both vertical
  // edges detect local loss of the outline even if the legend still passes.
  for(let i=0;i<=20;i++){
    const t=i/20;
    for(const [x,y] of [[511.19+17.62*t,741.89],[511.09,742.0+19.9*t],[528.91,742.0+19.9*t]]){
      const line=frontDepth(T,rim,x,y,-1),surface=frontDepth(T,lid,x,y,-1);
      assert(Number.isFinite(line)&&Number.isFinite(surface),'Oil outline missing on '+id+' at '+[x,y]);
      rimMin=Math.min(rimMin,(line-surface)*25.4);rimSamples++;
    }
  }
  assert(rimMin>=limits.oilRimMinClearanceMm,'Oil outline intersects the door '+id+': '+rimMin);
  return {engine:id,samples:total,blocked,minDepthMm:minimum,keepClearToFrameMm:gap,rimSamples,rimMinDepthMm:rimMin};
}
function wingCheck(mesh) {
  const [start,count]=mesh.userData.wingDetailRanges.walk[0],g=mesh.geometry;
  const ids=new Set(g.index.array.slice(start,start+count)),p=g.attributes.position;
  let margin=Infinity;
  const points=[...ids].map(i=>[p.getX(i),Math.abs(p.getZ(i))]);
  for(const [x,s] of points){
    const inner=x<652?85+(x-586)*8/66:93+(x-652)*3/52;
    const slope=x<650?7/64:4/54,outer=x<650?121+(x-586)*slope:128+(x-650)*slope;
    const gap=Math.min((s-inner)/Math.hypot(1,x<652?8/66:3/52),(outer-s)/Math.hypot(1,slope));
    margin=Math.min(margin,(gap-.55/2)*25.4);
  }
  assert(margin>=limits.clearanceFromWalkwayPaintMm,'Warning crosses walkway boundary');
  const ends=[Math.min(...points.map(p=>p[0])),Math.max(...points.map(p=>p[0]))];
  const mid=ends.map(x=>{const end=points.filter(p=>p[0]===x).map(p=>p[1]);return (Math.max(...end)+Math.min(...end))/2;});
  const parallel=Math.atan2(mid[1]-mid[0],ends[1]-ends[0])*180/Math.PI;
  const borderY=x=>x<=650?121+(x-586)*7/64:128+(x-650)*4/54;
  const error=Math.abs(parallel-Math.atan2(borderY(ends[1])-borderY(ends[0]),ends[1]-ends[0])*180/Math.PI);
  assert(error<=limits.walkwayRotationErrorDeg,'Warning does not follow the walkway');
  return {side:mesh.userData.wingDetailProbe.sign,clearanceFromPaintMm:margin,rotationErrorDegrees:error};
}
async function main(){
  const bytes=fs.readFileSync(offline);
  installReleaseModules(bytes.toString('utf8'));provideCanvas();
  const [T,{aircraft},{paintFuselageDetails},{paintServiceMarkings}]=await Promise.all([
    import('three'),import('aircraft'),import('fuselage-exterior-details'),import('service-panels')]);
  const model=aircraft('plain',256),barrel=model.assemblies.find(a=>a.id==='airframe').group.children[0];
  const report={artifact:path.basename(offline),sha256:crypto.createHash('sha256').update(bytes).digest('hex'),
    command:'node 737-800/tools/decal-fit-check.cjs',limits,
    staticPorts:staticCorners(paintFuselageDetails,paintServiceMarkings),
    oil:['left','right'].map(id=>oilCheck(T,model.root,id)),grilles:[1,-1].map(side=>grilleCheck(T,model.root,barrel,side)),
    wings:model.root.getObjectsByProperty('name','wing-access-covers-and-surge-vent').map(wingCheck)};
  assert.equal(report.wings.length,2);
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n','utf8');
  console.log('Verified both engine stencils, both grilles, both wings and six livery/side static-port outlines. '+output);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
