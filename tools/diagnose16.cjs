'use strict';
// Reuse unchanged phase-15 trajectories and event witnesses. Neither the
// page nor the renderer is given a testing flag or a forced frame here.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

function zoom(raw){
  const final=raw.frames.find(f=>f.t===raw.end);
  assert.ok(final&&final.active&&final.key===final.desired&&final.tile===2048&&!final.inFlight);
  const uploads=raw.uploads.filter(u=>u.t>=raw.start&&u.t<=raw.end);
  const high=uploads.filter(u=>u.w===2048&&u.h===1365&&u.t>=raw.release);
  const preview=raw.frames.findLast(f=>f.t<=raw.release);
  const [side,x,y,w,epoch]=final.key.split(',').map(Number);
  const [ps,px,py,pw,pe]=(preview?.key||'').split(',').map(Number);
  const nested=!!preview?.active&&preview.tile===1536&&side===ps&&epoch===pe&&
    x>=px&&y>=py&&x+w<=px+pw&&y+w*2/3<=py+pw*2/3;
  return {
    inputCount:raw.inputs.length,settleMs:raw.end-raw.release,finalCrop:final.key,
    firstRestFrameMs:raw.frames.find(f=>!f.moving&&f.t>=raw.release)?.t-raw.release,
    nestedPreview:nested,
    previewGaps:raw.frames.filter(f=>f.t>raw.release&&f.t<=raw.end&&!f.active).length,
    motionUploads:uploads.filter(u=>u.w===1536&&u.h===1024&&u.t<raw.release).length,
    settledUploads:high.map(u=>({ms:u.t-raw.release,crop:u.tile})),
    redundantBytes:high.filter(u=>u.tile!==final.key).length*2048*1365*4,
    alreadyReady:!!raw.highAlreadyReady
  };
}

// Long Animation Frames provides script-level attribution only on some
// browsers. Avoid URLs and stack traces (they can contain local paths).
function observeDoor(){
  const data={supported:[],tasks:[],animations:[],slowGL:[],slowSubmissions:[]},flush=[];
  const renderer=window.doorStudy.renderer,gl=renderer.getContext();
  function sample(target,name,dest,threshold){
    const fn=target[name];
    target[name]=function(...args){
      const t=performance.now(),out=fn.apply(this,args),ms=performance.now()-t;
      if(ms>=threshold)dest.push({name,startMs:t-data.started,ms});
      return out;
    };
    flush.push(()=>{target[name]=fn;});
  }
  sample(renderer,'render',data.slowSubmissions,16);
  for(const name of ['compileShader','linkProgram','getProgramParameter','getShaderParameter',
      'texSubImage2D','bufferData','bufferSubData','drawElements','drawElementsInstanced','drawArrays']){
    sample(gl,name,data.slowGL,5);
  }
  for(const type of ['longtask','long-animation-frame']){
    if(!PerformanceObserver.supportedEntryTypes.includes(type))continue;
    data.supported.push(type);
    const collect=entries=>{
      for(const e of entries){
        if(e.startTime<data.started)continue;
        const row={startMs:e.startTime-data.started,ms:e.duration};
        if(type==='longtask')data.tasks.push(row);
        else data.animations.push({...row,blockingMs:e.blockingDuration,
          scripts:(e.scripts||[]).map(s=>({fn:s.sourceFunctionName,kind:s.invokerType,
            ms:s.duration,layoutMs:s.forcedStyleAndLayoutDuration,startMs:s.startTime-data.started}))});
      }
    };
    const observer=new PerformanceObserver(list=>collect(list.getEntries()));
    observer.observe({type});flush.push(()=>{collect(observer.takeRecords());observer.disconnect();});
  }
  window.finishDoorTrace=()=>{flush.forEach(f=>f());delete data.started;return data;};
  const button=document.querySelector('[data-panel-toggle="door-l1"]');
  data.started=performance.now();button.click();data.clickMs=performance.now()-data.started;
}
async function doorTrace({run,call,ready,offlineViewer}){
  async function until(expr){
    const limit=Date.now()+120000;
    do{if(await run(expr))return;await delay(45);}while(Date.now()<limit);
    throw Error('No transition for '+expr);
  }
  const url=offlineViewer+'?environment=studio&livery=plain';
  await call('Page.navigate',{url});await until('location.href==='+JSON.stringify(url));await ready();
  await run('('+installCameraProbe.toString()+')()');
  await run("document.querySelector('[data-photo=quarter]').click()");
  await until('inspection.scene&&inspection.orbit');
  await run('window.doorStudy=inspection.scene.userData.lessonApp;true');
  await until("studyModules.warm.status==='complete'&&!doorStudy.nav.flight.active");
  await run('doorStudy.batches?.whenSettled?.().then(()=>true)');await delay(200);
  await run("document.querySelector('[data-photo=entry]').click()");
  await until('!doorStudy.nav.flight.active');await delay(180);
  await run('('+observeDoor.toString()+')()');
  await until("doorStudy.panels.get('door-l1').value===1");await delay(80);
  return run('finishDoorTrace()');
}

module.exports=async ctx=>{
  const browseFolder=path.join(ctx.folder,'browse');
  const browse=await require('./browsing15-check.cjs')({...ctx,folder:browseFolder,trajectories:['zoom-stop']});
  const raw=JSON.parse(fs.readFileSync(path.join(browseFolder,'zoom-stop-raw.json'),'utf8'));
  const tile=zoom(raw);
  fs.writeFileSync(path.join(ctx.folder,'zoom.json'),JSON.stringify(tile,null,2));
  assert.ok(tile.motionUploads>0,'no moving tile sampled');
  assert.equal(tile.redundantBytes,0,'uploaded an obsolete full-resolution crop after the last wheel event');
  assert.equal(tile.settledUploads.length,tile.alreadyReady?0:1,'repeated full-size tile upload');
  if(tile.nestedPreview)assert.equal(tile.previewGaps,0,'valid moving preview dropped before rest upload');
  const door=await doorTrace(ctx);
  // A genuine launch must be measured in a fresh browser, never in the
  // process that has just painted three liveries and cached its shaders.
  // Reuse a same-release --early15 report when the runner supplies one.
  let cold=null;
  if(process.env.NG_DIAGNOSE_EARLY){
    const early=JSON.parse(fs.readFileSync(process.env.NG_DIAGNOSE_EARLY,'utf8'));
    assert.equal(early.sha256,browse.htmlSha256);
    assert.equal(early.adapter,browse.adapter);
    assert.equal(early.consoleErrors,0);assert.equal(early.httpRequests,0);
    const times=Object.fromEntries(Object.entries(early.events).map(([k,e])=>[k,e.ms]));
    const motion=early.events.motion;
    cold={times,firstGpuCompleteMs:early.motionGpuCompleteMs,firstSceneSubmitMs:motion.sceneSubmitMs,
      firstColdStepMs:motion.coldStepMs??null,maxColdStepMs:early.events.fixed.coldStepMaxMs??null,
      openCallMs:times.openReturn-times.openDispatch,
      afterOpenUntilSceneMs:times.motion-times.openReturn-motion.sceneSubmitMs,
      longTasks:early.longTasks,longAnimations:early.longAnimations};
  }
  assert.equal(ctx.errors.length,0);assert.equal(ctx.remoteRequests.length,0);
  return {sha256:browse.htmlSha256,adapter:browse.adapter,stack:browse.stack,tile,door,early:cold,
    consoleErrors:ctx.errors.length,httpRequests:ctx.remoteRequests.length};
};
module.exports.zoom=zoom;
