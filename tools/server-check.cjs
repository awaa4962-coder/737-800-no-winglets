const path=require('node:path');
const {createHash}=require('node:crypto');
const {fixture,controls,actions,assert}=require('./preload-fixture.cjs');

module.exports=async ctx=>{
  const {call,run,ready,capture,folder,webRoot,offlineViewer,errors,remoteRequests}=ctx;
  const net=await fixture(webRoot),{manifest,rows,kernel}=net;
  try{
    for(const [entry,packages] of Object.entries(manifest.pages)){
      const startup=new Set(packages);
      for(const key of startup)for(const dependency of manifest.packs[key].requires){
        assert(startup.has(dependency),entry+' cannot initialize '+key+' without '+dependency);
      }
    }
    const {until,open,progress,overview,clickTime}=await controls(ctx,net),screenshots={};
    async function photo(name,expression){
      await until(expression,name);const file=path.join(folder,name+'.png');await capture(file);screenshots[name]=path.basename(file);
    }
    // The production loader deliberately falls back to JS on failure. A
    // completed transfer alone therefore does not establish Wasm execution.
    async function proveKernel(route){
      if(!kernel)return;
      const before=rows.length;
      const usage=await run(`(async()=>{
        const app=serverAudit.scene.userData.lessonApp,metrics=app.scene.userData.batchMetrics;
        await app.batches.whenSettled();
        const start=metrics.kernelJobs||0;
        await app.panels.set('radome',true,true);app.invalidate();
        await new Promise(requestAnimationFrame);
        await app.batches.whenSettled();
        return {jobs:(metrics.kernelJobs||0)-start,fallbacks:metrics.kernelFallbacks||0,
          arenaBytes:metrics.largestArena||0};
      })()`);
      assert(usage.jobs>0&&!usage.fallbacks&&usage.arenaBytes>0&&rows.length===before,
        route+' did not reuse the warmed Wasm kernel '+JSON.stringify(usage));
      kernel[route]=usage;
    }
    const corePaths=new Set(manifest.pages.viewer.map(key=>'/'+manifest.packs[key].path));
    const startupPaths=new Set(['/', '/index.html','/manifest.json',...corePaths]);
    await open(net.origin+'/?environment=studio&livery=peacock');
    await photo('服务器下载进度',"document.querySelector('#load')?.dataset.progress>0&&+document.querySelector('#load').dataset.progress<50");
    await photo('服务器装配进度',"document.querySelector('#load')?.dataset.progress>50&&+document.querySelector('#load').dataset.progress<100");
    await ready();
    const startupProgress=await progress();
    const cutoff=await run('serverAudit.readyMs'),early=await run('serverAudit.requests.filter(x=>x.ms<=serverAudit.readyMs)');
    assert(cutoff>0&&early.every(x=>startupPaths.has(x.path)), 'Optional request before canvas ready: '+JSON.stringify(early));
    const startup=rows.filter(r=>startupPaths.has(r.path)).map(r=>({...r})),startupBytes=startup.reduce((n,r)=>n+r.bytes,0);
    assert([...corePaths].every(p=>startup.filter(r=>r.path===p&&r.bytes===r.size).length===1),'Core bytes not transferred exactly once');
    assert(startupBytes<=512000,'First frame exceeds 500 KiB: '+startupBytes);
    const coreBytes=startup.filter(r=>corePaths.has(r.path)).reduce((n,r)=>n+r.size,0);
    const browserEntries=await run("[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')].filter(v=>v.name.startsWith(location.origin+'/')).map(v=>({path:new URL(v.name).pathname,encoded:v.encodedBodySize,transferred:v.transferSize,startMs:v.startTime}))");
    for(const r of startup)assert(browserEntries.some(b=>b.path===r.path&&b.encoded===r.bytes),'Browser/server byte mismatch '+r.path);
    assert(startupProgress.some(r=>r.title==='下载核心模型'&&r.percent>0&&r.percent<50)&&startupProgress.some(r=>r.title==='下载核心模型'&&r.percent===50),'Missing HTTP byte progress');
    const workers=await run('({...serverAudit.workers,pool:globalThis.__airframeWorkerStats})');
    assert(workers.completed>0&&workers.pool?.completed?.livery>=2,'No actual livery worker completion');
    await until("['incomplete','complete'].includes(studyModules.warm.status)",'silent background preparation');
    const preload=await run(`(()=>{
      const w=studyModules.warm,q=serverAudit,b=q.initial,a=q.snapshot();
      return {readyMs:q.readyMs,queueMs:w.readyMs,endedMs:w.endedMs,status:w.status,phases:w.steps,
        requests:q.requests,prompts:q.prompts,scene:{sameTree:!!(a&&b)&&JSON.stringify(a.ids)===JSON.stringify(b.ids),
        beforeCount:b?.ids.length,afterCount:a?.ids.length,beforeCalls:b?.calls,afterCalls:a?.calls,
        engine:a?.engine,maintenance:a?.maintenance,apron:a?.apron,hangar:a?.hangar}};
    })()`);
    assert(preload.status==='complete'&&preload.prompts===0,'Warmup failed or displayed a foreground progress panel '+JSON.stringify(preload.phases));
    assert(preload.scene.sameTree&&['engine','maintenance','apron','hangar'].every(k=>preload.scene[k]===false),'Preload mounted geometry '+JSON.stringify(preload.scene));
    const expected=['peacock','maintenance','engine-core','hangar','apron-gse','liveries-extra'];
    if(kernel)expected.push('kernel');
    assert(JSON.stringify(preload.phases.map(x=>x.key))===JSON.stringify(expected),'Queue priority');
    for(const [i,row] of preload.phases.entries())assert(row.startMs>=(i?preload.phases[i-1].endMs:preload.readyMs+345)&&row.endMs>=row.startMs,'Prefetch order/start time '+row.key);
    // Each resource must be present from this passive visit. All responses
    // use the published cache headers. CDP disables the browser cache so a
    // duplicate application request cannot hide behind disk or memory cache.
    const packs=Object.entries(manifest.packs).filter(([k])=>expected.includes(k));
    const resources=[...packs,...Object.entries(manifest.assets)];preload.downloads={};
    for(const [key,asset] of resources){
      const observed=rows.filter(r=>r.path==='/'+asset.path);
      assert(observed.length===1&&observed[0].bytes===asset.bytes,'Wrong silent transfer count: '+key);
      preload.downloads[key]={downloads:observed.length,bytes:observed[0].bytes};
    }
    assert(!Object.hasOwn(manifest.assets,'liveries/jinbei-fin'),'Empty Jinbei fin bitmap still shipped');
    const packHeaders=await run('serverAudit.packResponses');
    assert(packHeaders.length===Object.keys(manifest.packs).length+Object.keys(manifest.assets).length
      &&packHeaders.every(r=>!r.encoding&&r.cache?.includes('immutable')),'Packed binary lost immutable identity transport');
    assert(rows.filter(r=>!startupPaths.has(r.path)).length===resources.length,'Unexpected silent resource transfer');
    if(preload.requests.some(r=>!startupPaths.has(r.path)&&r.ms<cutoff+345))throw Error('Lazy request raced first paint grace period');
    const warmClicks=[];
    for(const action of actions){
      const startPose=await overview(),result=await clickTime(action);result.startPose=startPose;
      assert(result.newRequests===0&&result.progressShows===0,'Warm click triggered HTTP or download UI '+result.key);warmClicks.push(result);
    }
    const apronPath='/'+manifest.packs['apron-gse'].path;
    await run("document.querySelector('[data-environment=studio]').click()");
    await until("document.querySelector('#viewport').dataset.activeEnvironment==='studio'",'leave apron');
    const again=await clickTime(actions.at(-1));assert(again.newRequests===0,'Cached apron transfer');
    const apronDownloads=rows.filter(r=>r.path===apronPath).length;
    await run("document.querySelector('[data-environment=studio]').click()");
    await until("document.querySelector('#viewport').dataset.activeEnvironment==='studio'",'studio after apron');
    assert(await run("!document.querySelector('#cad,#cad-note,img.fallback')&&!serverAudit.scene.children.some(o=>o.visible&&o.isLineSegments&&o.renderOrder===10)"),'Drawing UI leaked into the normal view');
    await proveKernel('web');
    const engineStart=rows.length;
    await open(net.origin+'/engine.html');const engineProgress=await progress();
    await until("studyModules.warm.status==='complete'",'independent engine idle');
    const engineRequests=rows.slice(engineStart),enginePaths=new Set(['/engine.html','/manifest.json',...manifest.pages['engine-viewer'].map(k=>'/'+manifest.packs[k].path)]);
    assert(engineRequests.every(r=>enginePaths.has(r.path)),'Engine route fetched aircraft data '+JSON.stringify(engineRequests));
    const unavailable=await require('./webgl-unavailable-check.cjs')(ctx,{aircraft:net.origin+'/',engine:net.origin+'/engine.html'});
    const previous=remoteRequests.length;
    await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await open(offlineViewer+'?environment=studio&livery=peacock');
    await photo('离线装配进度',"document.querySelector('#load')?.dataset.progress>25&&+document.querySelector('#load').dataset.progress<100");
    await ready();const offlineProgress=await progress();
    await until("['complete','incomplete'].includes(studyModules.warm.status)",'offline asset and module preparation');
    const offlineWarm=await run("({status:studyModules.warm.status,steps:studyModules.warm.steps,prompts:serverAudit.prompts,apronRegistered:!!studyModules.url('apron-controller'),apronStreamConsumed:!document.getElementById('offline-apron')})");
    assert(offlineWarm.status==='complete'&&!offlineWarm.prompts&&offlineWarm.apronRegistered&&offlineWarm.apronStreamConsumed,'Offline queue '+JSON.stringify(offlineWarm));
    assert(JSON.stringify(offlineWarm.steps.map(x=>x.key))===JSON.stringify(expected),'Offline warm queue differs from web');
    const rustMarker='!!document.querySelector(\'meta[name="geometry-kernel"]\')';
    const embedded=await run("document.getElementById('kernel/kernel-lod')?.textContent||''");
    assert((await run(rustMarker))===!!kernel&&!!embedded===!!kernel,'Offline geometry kernel variant');
    if(kernel)assert(createHash('sha256').update(Buffer.from(embedded,'base64')).digest('hex')===kernel.sha256,
      'Standalone and web Wasm payloads differ');
    await proveKernel('offline');
    await open(new URL('CFM56-7B 发动机剖视.html',offlineViewer).href);const offlineEngineProgress=await progress();
    assert(!await run(rustMarker+"||!!document.getElementById('kernel/kernel-lod')"),'Kernel included in engine lesson');
    assert([offlineProgress,offlineEngineProgress].every(trace=>trace.some(r=>r.title==='解压离线模型'&&r.percent>0&&r.percent<=25)),'Missing measured offline progress');
    assert(remoteRequests.length===previous&&!errors.length,'Offline traffic or console errors');
    assert(!net.unexpected.length,'Unexpected HTTP targets: '+net.unexpected.join(', '));
    return {startupBytes,coreBytes,limit:512000,contentLengthHeader:false,packHeaders,startup,browserEntries,workers,startupProgress,preload,warmClicks,features:warmClicks,unavailable,kernel,
      apron:{path:apronPath,bytes:manifest.packs['apron-gse'].bytes,startupRequests:0,activations:2,downloads:apronDownloads,independentEngineRequests:0},
      engineRequests,engineProgress,offlineProgress,offlineEngineProgress,offlineWarm,screenshots,unexpectedRequests:net.unexpected,consoleErrors:[...errors],offlineNetworkRequests:remoteRequests.length-previous};
  }finally{await net.close();}
};
