// Actual motion draws, measured on the two separately built HTML files.
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {pathToFileURL,fileURLToPath}=require('node:url');
const {createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const {installCameraProbe}=require('./inspection-views.cjs');
const {drawWitness,motionProbe:{instrument,watch}}=require('./stalls15-check.cjs');
module.exports=async({run,call,ready,offlineViewer,folder})=>{
  const report={samples:[],sha256:{},rounds:10};
  const urls={B:pathToFileURL(path.resolve(process.env.NG_JS_CONTROL)).href,C:offlineViewer};
  for(const [k,u] of Object.entries(urls))
    report.sha256[k]=createHash('sha256').update(fs.readFileSync(fileURLToPath(u))).digest('hex');
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+instrument.toString()+')()'});
  await call('Emulation.setDeviceMetricsOverride',{width:1094,height:828,deviceScaleFactor:1,mobile:false});
  async function until(expr){
    for(let i=0;i<1000;i++){if(await run(expr))return;await delay(40);}
    throw Error(expr);
  }
  for(let i=0;i<report.rounds;i++)for(const variant of i%2?'CB':'BC'){
    const url=urls[variant]+'?environment=studio&livery=plain&trial='+i;
    await call('Page.navigate',{url});await until('location.href==='+JSON.stringify(url));await ready();
    await run('('+installCameraProbe.toString()+')()');
    await run("document.querySelector('[data-photo=quarter]').click()");
    await until('inspection.scene&&inspection.orbit');
    await run('window.drawWitness='+drawWitness.toString());
    await run('('+watch.toString()+')()');
    await until("studyModules.warm.status==='complete'&&!lab.nav.flight.active");
    const adapter=await run("(()=>{const gl=lab.renderer.getContext();return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)})()");
    if(!report.adapter)report.adapter=adapter;
    assert.equal(report.adapter,adapter);
    for(const [id,view] of [['radome','probes'],['door-l1','entry'],['cargo-forward','cargo']]){
      await run(`document.querySelector('[data-photo=${view}]').click()`);
      await until('!lab.nav.flight.active');await run('lab.batches.whenSettled().then(()=>true)');await delay(160);
      await run(`(()=>{
        const button=document.querySelector('[data-panel-toggle="${id}"]');
        window.priorKernelJobs=lab.scene.userData.batchMetrics.kernelJobs||0;
        frameTrace.begin('${id}',0);const t=performance.now();
        button.click();frameTrace.samples.click=performance.now()-t;
      })()`);
      await until('frameTrace.samples.arrived&&frameTrace.samples.interior');
      await run('lab.batches.whenSettled().then(()=>true)');await delay(70);
      const row=await run('({...frameTrace.end(),jobs:(lab.scene.userData.batchMetrics.kernelJobs||0)-priorKernelJobs})');
      assert(row.firstPresentedMs>0&&row.interiorPresentedMs>0);
      if(variant==='B')assert.equal(row.jobs,0);
      report.samples.push({i,variant,id,...row});
      fs.writeFileSync(path.join(folder,'pairs.json'),JSON.stringify(report));
    }
  }
  assert.ok(report.samples.some(s=>s.variant==='C'&&s.jobs>0));
  report.medians={};
  for(const id of new Set(report.samples.map(s=>s.id)))for(const variant of 'BC'){
    const sub=report.samples.filter(s=>s.id===id&&s.variant===variant);
    function median(f){const xs=sub.map(f).sort((a,b)=>a-b);return +((xs[4]+xs[5])/2).toFixed(2);}
    report.medians[id+'-'+variant]={first:median(s=>s.firstPresentedMs),inside:median(s=>s.interiorPresentedMs),
      arrival:median(s=>s.arrivalMs),maxGap:median(s=>s.frameInterval.max),rustJobs:median(s=>s.jobs)};
  }
  return report;
};
