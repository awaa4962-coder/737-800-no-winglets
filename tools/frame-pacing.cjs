// Run exactly the same camera excursion on the fifth and sixth offline builds.
// Phase five has no intermediate cowl poses. The accessory comparison therefore
// measures the exposed bay in both editions. Live motion is sampled separately.
const {installCameraProbe}=require('./inspection-views.cjs');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
async function samplePath(target,direction,distance){
  const q=window.inspection, r=q.renderer, gl=r.getContext(), pixel=new Uint8Array(4);
  const samples=[],calls=[],triangles=[];
  function draw(i){
    const angle=.24*Math.sin(i*Math.PI/12);
    const dx=direction[0]*Math.cos(angle)-direction[2]*Math.sin(angle);
    const dz=direction[0]*Math.sin(angle)+direction[2]*Math.cos(angle);
    q.pose(target,[dx,direction[1],dz],distance);
    r.render(q.scene,q.cam);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
  }
  for(let i=0;i<4;i++)draw(i);
  for(let i=0;i<24;i++){
    const t=performance.now();draw(i);
    samples.push(performance.now()-t);calls.push(r.info.render.calls);triangles.push(r.info.render.triangles);
  }
  const sorted=samples.slice().sort((a,b)=>a-b);
  return {samplesMs:samples,medianMs:(sorted[11]+sorted[12])/2,p95Ms:sorted[22],calls,triangles,
    width:gl.drawingBufferWidth,height:gl.drawingBufferHeight};
}
async function measureLesson({call,run,ready},offlineViewer){
  // Use ordinary UI and the same reduced-motion setting. This fixes the
  // camera and lets the harness replay a common path without fighting input.
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await call('Page.navigate',{url:offlineViewer+'?environment=studio&photo=quarter'});
  await ready();
  await run('('+installCameraProbe.toString()+')()');
  const press=s=>run('document.querySelector('+JSON.stringify(s)+').click()');
  const frames=()=>run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  async function wait(expr){
    for(let i=0;i<120;i++){if(await run(expr))return;await frames()}
    throw Error('Missing scene condition: '+expr);
  }
  await press('[data-photo=reverser]');await press('[data-photo=quarter]');await wait('!!inspection.cam && !!inspection.orbit');
  const shadersReady='inspection.scene.userData.renderMetrics?.inspectionPrepared!==false';
  await wait(shadersReady);
  const measure=(target,dir,dist)=>run('('+samplePath.toString()+')('+[target,dir,dist].map(v=>JSON.stringify(v)).join(',')+')');
  const flight=await measure([704,814,0],[-.83,.48,1],59);
  await press('[data-cowl="-1"]');
  await wait("inspection.scene.getObjectsByProperty('name','hold-open-strut').some(s=>s.visible&&s.children.length)");
  await frames();
  await wait(shadersReady);
  const exposedCowl=await measure([517,761,-191],[-1,-.1,.07],6.6);
  return {method:'24 matched poses after 4 warmups; camera update + render + synchronous WebGL readback in Edge SwiftShader. Both editions at fixed reduced motion.',flight,exposedCowl};
}

function combine(runs){
  const result={method:runs[0].method+' Two runs per edition, counterbalanced A–B–B–A in one browser. Reported percentiles use all 48 samples per view.',runs};
  for(const view of ['flight','exposedCowl']){
    const frames=runs.map(r=>r[view]),samplesMs=frames.flatMap(f=>f.samplesMs);
    const sorted=samplesMs.slice().sort((a,b)=>a-b),n=sorted.length;
    const {width,height}=frames[0];
    if(frames.some(f=>f.width!==width||f.height!==height))throw Error('Frame buffer dimensions changed');
    result[view]={width,height,samplesMs,medianMs:(sorted[n/2-1]+sorted[n/2])/2,
      p95Ms:sorted[Math.ceil(.95*n)-1],calls:frames.flatMap(f=>f.calls),triangles:frames.flatMap(f=>f.triangles)};
  }
  return result;
}
module.exports=async function framePacing(ctx){
  const reference=process.env.NG_FRAME_REFERENCE;
  if(!reference)return measureLesson(ctx,ctx.offlineViewer);
  const before=pathToFileURL(path.resolve(reference)).href,runs=[[],[]];
  for(const edition of [0,1,1,0])
    runs[edition].push(await measureLesson(ctx,edition?ctx.offlineViewer:before));
  const report=path.resolve(process.env.NG_FRAME_REFERENCE_REPORT||path.join(ctx.folder,'reference-frame-pacing.json'));
  fs.writeFileSync(report,JSON.stringify(combine(runs[0]),null,2));
  return combine(runs[1]);
};
