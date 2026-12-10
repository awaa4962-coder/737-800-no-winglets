// Node >= 22.15. Compare the actual model modules embedded in two offline
// lessons. No WebGL or browser is used; the canvas shim ignores paint only.
// node tools/exterior-rays.cjs before.html after.html results.json
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {gunzipSync} = require('node:zlib');
const {registerHooks} = require('node:module');

const sha = value => createHash('sha256').update(value).digest('hex');
function loadLesson(file) {
  const bytes = fs.readFileSync(file), html = bytes.toString('utf8');
  const packed = html.match(/<script[^>]*\bid="offline-code"[^>]*>([^<]+)<\/script>/);
  let modules;
  if (packed) modules = JSON.parse(gunzipSync(Buffer.from(packed[1],'base64')));
  else {
    const map = JSON.parse(html.match(/<script type="importmap">([^<]+)<\/script>/)[1]);
    modules = Object.fromEntries(Object.entries(map.imports).map(([name,url]) => {
      if (!url.startsWith('data:text/javascript;base64,')) throw Error('Non-embedded module: '+name);
      return [name,Buffer.from(url.split(',')[1],'base64').toString('utf8')];
    }));
  }
  const geometryModules = Object.fromEntries(['aircraft','flight-surfaces','landing-gear','cad-data',
    'model-geometry','engine-housing','wheel-wells'].filter(name => name in modules).map(name=>[name,sha(modules[name])]));
  return {modules, version:{path:path.resolve(file),bytes:bytes.length,sha256:sha(bytes),geometryModules}};
}

function useLessons(lessons) {
  registerHooks({
    resolve(specifier,context,next) {
      if (specifier.startsWith('rayqa:')) return {url:specifier,shortCircuit:true};
      if (context.parentURL?.startsWith('rayqa:')) {
        const [,version]=context.parentURL.split(':');
        if (!(specifier in lessons[version].modules)) throw Error('Unknown model dependency: '+specifier);
        return {url:'rayqa:'+version+':'+specifier,shortCircuit:true};
      }
      return next(specifier,context);
    },
    load(url,context,next) {
      if (!url.startsWith('rayqa:')) return next(url,context);
      const [,version,name]=url.split(':');
      return {format:'module',source:lessons[version].modules[name],shortCircuit:true};
    }
  });
  const noop=()=>{}, pixelBuffer=(w,h)=>({data:new Uint8ClampedArray(w*h*4),width:w,height:h});
  global.ImageData=class {constructor(data,width,height){Object.assign(this,{data,width,height});}};
  global.Path2D=class {constructor(){return new Proxy(this,{get:()=>noop});}};
  global.document={createElement:()=>{
    const canvas={width:128,height:128};
    const context={canvas,measureText:s=>({width:s.length*8}),createImageData:pixelBuffer,
      getImageData:(_,__,w,h)=>pixelBuffer(w,h),createLinearGradient:()=>({addColorStop:noop}),
      createRadialGradient:()=>({addColorStop:noop})};
    canvas.getContext=()=>new Proxy(context,{get:(target,key)=>key in target?target[key]:noop});
    return canvas;
  }};
}

function atStation(rows,x) {
  let n=1;
  while(n<rows.length-1&&rows[n][0]<x)n++;
  const a=rows[n-1],b=rows[n],t=(x-a[0])/(b[0]-a[0]);
  return a.map((v,i)=>v+(b[i]-v)*t);
}
function wingRays(rows,span,side,chords,direction) {
  return span.flatMap(z=>{
    const [,le,te]=atStation(rows,z);
    return chords.map(t=>[[le+t*(te-le),direction<0?1400:300,side*z],[0,direction,0]]);
  });
}

async function measure(version) {
  const [T,{aircraft},{default:cad}]=await Promise.all(['three','aircraft','cad-data'].map(name=>import('rayqa:'+version+':'+name)));
  const plane=aircraft('plain',2048), {root}=plane, ray=new T.Raycaster(), output=[];
  root.updateWorldMatrix(true,true);
  function collect(name,group,rays) {
    const meshes=[],materials=new Map(), o=new T.Vector3(), d=new T.Vector3();
    group.traverseVisible(obj=>{
      if (!obj.isMesh||obj.userData.decal||obj.userData.glazing||[].concat(obj.material).every(m=>m.opacity===0)) return;
      meshes.push(obj);
      if(!obj.geometry.boundingBox)obj.geometry.computeBoundingBox();
      for(const mat of [].concat(obj.material))materials.set(mat,mat.side);
    });
    function cast() {
      return rays.map(([origin,direction])=>{
        ray.set(root.localToWorld(o.fromArray(origin)),d.fromArray(direction));
        const h=ray.intersectObjects(meshes,false)[0];
        return h ? [h.distance/.0254,h.object.name||h.object.parent?.name||'skin'] : null;
      });
    }
    const front=cast();
    let double;
    try {
      for(const m of materials.keys())m.side=T.DoubleSide;
      double=cast();
    } finally { for(const [m,side] of materials)m.side=side; }
    const culled=rays.flatMap(([origin],i)=>double[i]&&(!front[i]||front[i][0]-double[i][0]>.35)
      ? [{origin,nearestWithBothSides:double[i],nearestRendered:front[i]}] : []);
    output.push({name,rays,front,culled});
  }
  const wings=plane.assemblies.filter(a=>a.id==='wing');
  const sides=[-1,1], span=[92,124,167,215,240,270,330,375,425,475,535,575,612,650,660];
  for(const wing of wings)for(const dir of sides){
    const side=Math.sign(wing.offset.z);
    collect('wing/'+side+'/'+dir,wing.group,wingRays(cad.wing,span,side,[.04,.16,.25,.45,.65,.75,.83,.94,.98],dir));
  }
  const fuselage=plane.assemblies.find(a=>a.id==='airframe').group;
  const tail=plane.assemblies.find(a=>a.id==='tail').group;
  for(const side of sides){
    const xStations=[-45,-10,16,40,70,90,130,200,280,350,420,500,590,675,710,780,850,940,1000,1070,1150,1230,1300,1350];
    collect('fuselage/'+side,fuselage,xStations.flatMap(x=>{
      const [,low,high]=atStation(cad.body,x);
      return [.12,.32,.55,.73,.90].map(f=>[[x,low+f*(high-low),side*800],[0,0,-side]]);
    }));
    collect('vertical-tail/'+side,tail,[1120,1170,1200,1240,1270,1300,1340,1370,1410]
      .flatMap(x=>[862,900,940,980,1020,1060,1100,1140].map(y=>[[x,y,side*800],[0,0,-side]])));
    for(const dir of sides)collect('horizontal-tail/'+side+'/'+dir,tail,
      wingRays(cad.stabilizer,[60,90,119,147,176,204,235,265,280],side,[.04,.15,.35,.55,.75,.87,.97],dir));
  }
  for(const engine of plane.assemblies.filter(a=>a.id==='engine')){
    const side=engine.group.userData.engineSide;
    collect('nacelle/'+side,engine.group,[469,477,488,501,514,525,541,554,569,584,598,610,620,636]
      .flatMap(x=>Array.from({length:24},(_,i)=>{
        const c=Math.cos(i*Math.PI/12),s=Math.sin(i*Math.PI/12);
        return [[x,758.5+400*c,side*191.5+400*s],[0,-c,-s]];
      })));
  }
  collect('main-well-installed',root,sides.flatMap(side=>[[705.0109167,92],[689.0492,124]]
    .map(([x,z])=>[[x,300,side*z],[0,1,0]])));

  for(const [name,value] of Object.entries({flap:8,spoiler:1,roll:.7,pitch:.8,yaw:-.6,trim:.7}))
    plane.surfaces.set(name,value);
  for(let i=0;i<60;i++)plane.surfaces.update(.1);
  root.updateWorldMatrix(true,true);
  for(const wing of wings){
    const side=Math.sign(wing.offset.z);
    for(const dir of sides)collect('deployed-wing/'+side+'/'+dir,wing.group,
      wingRays(cad.wing,[147,180,215,240,270,315,350,390,425,475,525,590,640,660],side,
        [-.10,-.05,0,.07,.12,.6,.72,.80,.88,.94,1.01,1.07,1.13,1.18,1.24],dir));
    const rays=[];
    for(let z=337;z<=362;z++)for(let x=750;x<=790;x++)rays.push([[x,1400,side*z],[0,-1,0]]);
    collect('fairing-slot/'+side,wing.group,rays);
  }
  return output;
}

function distribution(values){
  values.sort((a,b)=>a-b);
  const p95=values[Math.floor(values.length*.95)]??null;
  return {count:values.length,p95In:p95,p95Mm:p95===null?null:p95*25.4,maxIn:values.at(-1)??null};
}
function compare(before,after) {
  const overall=[],groups=before.map((a,index)=>{
    const b=after[index];
    if(a.name!==b.name||JSON.stringify(a.rays)!==JSON.stringify(b.rays))throw Error('Unmatched rays in '+a.name);
    const delta=[],lost=[],gained=[];
    for(let i=0;i<a.rays.length;i++){
      const p=a.front[i],q=b.front[i];
      if(p&&q)delta.push(Math.abs(p[0]-q[0]));
      else if(p)lost.push(a.rays[i][0]);else if(q)gained.push(a.rays[i][0]);
    }
    if(!a.name.startsWith('fairing-slot/'))overall.push(...delta);
    return {name:a.name,samples:a.rays.length,beforeHits:a.front.filter(Boolean).length,afterHits:b.front.filter(Boolean).length,
      matchedDepthDifference:distribution(delta),lost,gained,beforeCullExceptions:a.culled,afterCullExceptions:b.culled};
  });
  const exteriorRays=groups.filter(group=>!group.name.startsWith('fairing-slot/')).reduce((n,group)=>n+group.samples,0);
  return {exteriorRays,matchedExterior:distribution(overall),groups};
}
async function main(){
  const [oldFile,newFile,destination]=process.argv.slice(2);
  if(!oldFile||!newFile||!destination)throw Error('Usage: node exterior-rays.cjs before.html after.html results.json');
  const lessons={before:loadLesson(oldFile),after:loadLesson(newFile)};
  useLessons(lessons);
  const before=await measure('before'),after=await measure('after');
  const report={
    inputs:{before:lessons.before.version,after:lessons.after.version},
    units:'CAD inches. Positive X points aft, Y up, positive Z to port. World ray distances use 1 inch = 0.0254 m.',
    scope:'Exterior depth probes compare the nearest modeled surfaces in each release. Glazing tagged as such, decals and zero-opacity helpers are excluded. These are geometry checks, independent of rendered pixels.',
    tolerance:'A culling exception means the first double-sided hit has no production-sided counterpart, or is over 0.35 inches closer. The 95th percentile selects sorted zero-based index floor(0.95*n).',
    configuration:'Base and deployed samples use the clean plain aircraft. Deployed controls: flap detent index 8 (40 degrees), spoiler 1, roll 0.7, pitch 0.8, yaw -0.6, trim 0.7. Positions are fixed after 60 integration steps of 0.1 s.',
    localFairing:'Top-down ±Z mirror grids. X 750..790 and |Z| 337..362 inclusive at 1-inch spacing. This focused grid is reported separately from the aggregate exterior-depth percentile.',
    wheelWell:'Lower-wing-only probes omit the wheel well assembly. The four affected lower-wing points are repeated under main-well-installed with the complete aircraft visible.',
    ...compare(before,after)
  };
  fs.writeFileSync(destination,JSON.stringify(report,null,2)+'\n');
  if(process.argv.includes('--strict')){
    for(const group of report.groups){
      const previous=new Set(group.beforeCullExceptions.map(hit=>JSON.stringify(hit.origin)));
      const introduced=group.afterCullExceptions.filter(hit=>!previous.has(JSON.stringify(hit.origin)));
      if(group.lost.length||introduced.length)
        throw Error(group.name+': lost '+group.lost.length+' exterior hits; introduced '+introduced.length+' culling holes');
    }
    if(report.matchedExterior.p95Mm===null||report.matchedExterior.p95Mm>1)
      throw Error('95th-percentile exterior depth shift exceeds 1 mm');
  }
  console.log(JSON.stringify(report.matchedExterior));
  for(const g of report.groups.filter(row=>row.name.startsWith('fairing-slot/')))console.log(g.name,g.samples,g.afterCullExceptions.length);
}
main().catch(error=>{console.error(error);process.exitCode=1});
