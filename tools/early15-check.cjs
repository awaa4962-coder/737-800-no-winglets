const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {fileURLToPath}=require('node:url');
const {drawWitness:witness}=require('./stalls15-check.cjs');
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function pageProbe(drawWitness){
  const counts={compile:0,link:0},mainCounts={compile:0,link:0};
  const data=window.earlyCut={events:{},frames:[],longTasks:[],longAnimations:[],errors:[]};
  let app,w,click,base,main=false,frameTime,frameCounts,n=0,finished=false;
  let startupFence,gl;
  function completed(fence){
    const state=gl.clientWaitSync(fence,0,0);
    if(state===gl.WAIT_FAILED)throw Error('GPU fence failed');
    return state!==gl.TIMEOUT_EXPIRED;
  }
  function followFence(fence,name){
    const poll=()=>{
      if(!completed(fence)){setTimeout(poll,8);return;}
      data[name]=performance.now()-click;gl.deleteSync(fence);
    };
    poll();
  }
  for(const [name,key] of [['compileShader','compile'],['linkProgram','link']]){
    const orig=WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name]=function(...args){
      counts[key]++;if(main)mainCounts[key]++;return orig.apply(this,args);
    };
  }
  const drains=[];
  for(const [kind,key] of [['longtask','longTasks'],['long-animation-frame','longAnimations']]){
    if(!PerformanceObserver.supportedEntryTypes.includes(kind))continue;
    const collect=entries=>{for(const e of entries){
      if(click===undefined||e.startTime+e.duration<=click)continue;
      data[key].push({startMs:e.startTime-click,ms:e.duration,
        overlapMs:Math.max(0,Math.min(e.startTime+e.duration,click+(data.events.fixed?.ms??Infinity))-Math.max(e.startTime,click))});
    }};
    const observer=new PerformanceObserver(list=>collect(list.getEntries()));
    observer.observe({type:kind});drains.push(()=>collect(observer.takeRecords()));
  }
  function cam(){return {position:app.nav.camera.position.toArray(),quaternion:app.nav.camera.quaternion.toArray(),
    fov:app.nav.camera.fov,view:app.nav.view,photo:app.nav.photo};}
  function snapshot(){return {ms:performance.now()-click,frame:n,compile:counts.compile-base.compile,link:counts.link-base.link,
    mainCompile:mainCounts.compile-base.mainCompile,mainLink:mainCounts.link-base.mainLink};}
  function mark(key,extra={}){if(!data.events[key])data.events[key]={...snapshot(),...extra};}
  function attach(){
    const r=app.renderer,scene=app.scene,mount=app.assemblies.find(a=>a.id==='engine'&&a.group.userData.engineSide===1).group;
    w=drawWitness(app,'section',1);
    gl=r.getContext();
    const fixture=new Map();
    mount.getObjectByName('nacelle').traverse(o=>{if(o.geometry)fixture.set(o,o.geometry);});
    window.closeEarlySection=()=>{
      app.engineSection.close();app.invalidate();
      const wrong=[];
      for(const [obj,original] of fixture)if(obj.geometry!==original)wrong.push(obj.name);
      const leftover=mount.getObjectsByProperty('name','animated-cut-intersections').length;
      return {originalCount:fixture.size,wrong,leftover,active:!!app.engineSection.active};
    };
    mount.addEventListener('childadded',e=>{if(click!==undefined&&e.child?.name==='engine-study-core')
      mark('mount',{source:'engine-study-core childadded'});});
    // Track dispatch and return separately from the precise scene-graph attachment.
    const open=app.engineSection.open;
    app.engineSection.open=function(...args){
      if(click!==undefined)mark('openDispatch');
      const result=open.apply(this,args);
      if(click!==undefined)mark('openReturn',{mounted:this.active===mount});
      return result;
    };
    const direct=r.renderBufferDirect,before=scene.onBeforeRender,after=scene.onAfterRender;
    r.renderBufferDirect=function(c,s,g,m,o,b){
      const watch=main&&s===scene&&c===app.nav.camera&&this.getRenderTarget()===null;
      const tri=watch?this.info.render.triangles:0;
      const result=direct.call(this,c,s,g,m,o,b);
      if(watch&&this.info.render.triangles>tri)w.mark(o,g,m);
      return result;
    };
    scene.onBeforeRender=function(...args){
      if(click!==undefined&&!finished&&args[2]===app.nav.camera&&r.getRenderTarget()===null){
        n++;main=true;frameTime=performance.now();frameCounts={...mainCounts};w.reset();
      }
      return before.apply(this,args);
    };
    scene.onAfterRender=function(...args){
      const result=after.apply(this,args);
      if(click===undefined&&args[2]===app.nav.camera&&r.getRenderTarget()===null){
        if(startupFence)gl.deleteSync(startupFence);
        startupFence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
      }
      if(main&&args[2]===app.nav.camera&&r.getRenderTarget()===null){
        main=false;const f=w.result(),row={...snapshot(),sceneSubmitMs:performance.now()-frameTime,
          coldStepMs:app.engineSection.stats?.coldStepMs??null,coldStepMaxMs:app.engineSection.stats?.coldStepMaxMs??null,
          membershipMs:scene.userData.batchMetrics?.firstFrameMembershipMs??null,
          mainFrameCompile:mainCounts.compile-frameCounts.compile,mainFrameLink:mainCounts.link-frameCounts.link,witness:f.flags};
        data.frames.push(row);
        for(const key of ['motion','inside','pose','fixed'])if(f[key]&&!data.events[key])
          data.events[key]={...row,camera:cam()};
        if(f.motion&&!data.motionFenceStarted){
          data.motionFenceStarted=true;
          const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();followFence(fence,'motionGpuCompleteMs');
        }
        if(f.fixed&&data.events.inside){finished=true;data.warmAtFixed=window.studyModules.warm.status;}
      }
      return result;
    };
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    data.adapter=gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER);
    data.vendor=gl.getParameter(ext?ext.UNMASKED_VENDOR_WEBGL:gl.VENDOR);
    data.browser=navigator.userAgent;data.witnessInstalled=true;
  }
  // Both frozen viewers already define a non-enumerable lessonApp getter.
  // Observe this one registration before readiness. Restore the built-in on
  // discovery; no verification flag, loader promotion or camera setter.
  const define=Object.defineProperty;
  Object.defineProperty=function(obj,key,descriptor){
    const value=define.apply(Object,arguments);
    if(key==='lessonApp'&&typeof descriptor.get==='function'){
      Object.defineProperty=define;app=descriptor.get.call(obj);
      queueMicrotask(()=>{try{attach();}catch(e){data.errors.push(String(e));}});
    }
    return value;
  };
  const ready=new MutationObserver(()=>{
    if(!document.querySelector('#viewport canvas[data-ready]')||!document.querySelector('#load')?.hidden)return;
    ready.disconnect();data.readyAt=performance.now();
    if(!data.witnessInstalled){data.errors.push('Missing production draw witness at first interactive task');return;}
    data.initialCamera=cam();data.livery=app.livery;data.environment=app.environment;
    data.verificationOverride=!!window.__NG_VERIFY__;data.query=location.search;
    // Reveal the normal model tab without repositioning the aircraft.
    const tab=document.querySelector('[data-bench=model]');tab.click();
    const button=document.querySelector('[data-engine-side="1"]');
    data.buttonEnabled=!button.disabled&&button.getClientRects().length>0;
    data.warmAtClick=window.studyModules.warm.status;
    data.sectionWarmAtClick=app.engineSection.warmStats?.complete??null;
    data.cameraAtClick=cam();base={...counts,mainCompile:mainCounts.compile,mainLink:mainCounts.link};
    click=performance.now();data.readyToClickMs=click-data.readyAt;
    if(startupFence){
      data.initialGpuCompleteAtClick=completed(startupFence);followFence(startupFence,'initialGpuCompleteMs');
    }
    button.click();mark('clickReturn');
  });
  ready.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','data-ready']});
  window.earlyCutFlush=()=>{drains.forEach(d=>d());return data;};
}
const source='('+pageProbe.toString()+')('+witness.toString()+')';
async function test(ctx){
  const {run,call,folder,offlineViewer}=ctx;
  const version=process.env.BROWSE_REVISION??(process.env.NG_PHASE15_BASELINE==='1'?'14.1':'15'),stack=process.env.NG_VERIFY_ANGLE||'swiftshader';
  await call('Page.addScriptToEvaluateOnNewDocument',{source});
  await call('Emulation.setDeviceMetricsOverride',{width:1094,height:828,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:offlineViewer});
  const end=Date.now()+105000;
  while(Date.now()<end){
    const status=await run('window.earlyCut && Boolean(earlyCut.errors.length || (earlyCut.events.fixed && earlyCut.events.inside && Number.isFinite(earlyCut.motionGpuCompleteMs)))');
    if(status)break;
    await new Promise(ok=>setTimeout(ok,150));
  }
  // Long-task entries arrive after the associated rAF task finishes.
  await new Promise(ok=>setTimeout(ok,150));
  const data=await run('window.earlyCutFlush?.()');
  if(!data)throw Error('New-document diagnostic unavailable');
  const report={version,stack,sha256:hash(fileURLToPath(offlineViewer)),...data,
    httpRequests:ctx.remoteRequests.length,consoleErrors:ctx.errors.length,failedRequests:ctx.failedRequests.length};
  fs.writeFileSync(path.join(folder,'sample.json'),JSON.stringify(report,null,2));
  assert.equal(data.verificationOverride,false);assert.equal(data.query,'');assert.equal(data.livery,'peacock');
  assert.deepEqual(data.errors,[]);assert.ok(data.buttonEnabled);assert.notEqual(data.warmAtClick,'complete');
  assert.notEqual(data.sectionWarmAtClick,true);
  for(const id of ['clickReturn','mount','motion','inside','pose','fixed'])assert.ok(data.events[id],id+' not witnessed');
  assert.ok(Number.isFinite(data.motionGpuCompleteMs)&&data.motionGpuCompleteMs>=data.events.motion.ms);
  assert.equal(data.initialCamera.photo,data.cameraAtClick.photo);
  assert.deepEqual(data.initialCamera.position,data.cameraAtClick.position);
  assert.deepEqual(data.initialCamera.quaternion,data.cameraAtClick.quaternion);
  if(stack==='d3d11'){assert.match(data.adapter,/Direct3D11|D3D11/i);assert.doesNotMatch(data.adapter,/swiftshader|basic render|warp/i);}
  else assert.match(data.adapter,/swiftshader/i);
  assert.equal(report.consoleErrors,0);assert.equal(report.httpRequests,0);
  await ctx.capture(path.join(folder,'初始机位剖视.png'));
  report.restore=await run('closeEarlySection()');
  assert.ok(report.restore.originalCount>0);
  assert.deepEqual(report.restore.wrong,[]);assert.equal(report.restore.leftover,0);
  assert.equal(report.restore.active,false);
  return report;
}

module.exports=test;
