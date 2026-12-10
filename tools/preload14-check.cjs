const {fixture,controls,actions,assert,delay}=require('./preload-fixture.cjs');

// Cold/contended cases use separate documents from the fully idle --server
// measurement. The fixture can hold a real response halfway through its body.
module.exports=async ctx=>{
  const {run,ready,call,errors}=ctx,net=await fixture(ctx.webRoot),base=net.origin+'/?environment=studio&livery=peacock';
  try{
    const {until,open,progress,overview,clickTime}=await controls(ctx,net);
    await open(base+'&saveDataTest=1');await ready();await progress();
    await until("studyModules.warm.status==='save-data'",'save-data guard');
    await delay(650);
    const opt=await run("({enabled:navigator.connection.saveData,steps:studyModules.warm.steps.length,requests:serverAudit.requests.filter(r=>r.ms>serverAudit.readyMs)})");
    assert(opt.enabled&&opt.steps===0&&opt.requests.length===0,'Save-Data still warmed '+JSON.stringify(opt));
    // Compare both interaction runs with the same actual 4K fuselage on
    // screen. Only the optional packages and accessory textures remain cold.
    const coldInitialArt=await clickTime(['peacock','[data-livery=peacock]',"document.querySelector('[data-livery=peacock]').dataset.paintReady==='true'"]);
    const coldClicks=[];
    for(const action of actions){
      const startPose=await overview(),result=await clickTime(action);result.startPose=startPose;
      assert(result.newRequests>0,'Cold operation did not transfer its resources: '+result.key);
      coldClicks.push(result);
    }
    await clickTime(['jinbei','[data-livery=jinbei]',"document.querySelector('[data-livery=jinbei]').dataset.paintReady==='true'"]);
    const rootPath='/'+net.manifest.packs.maintenance.path;
    net.hold(rootPath);const start=net.rows.length;
    await open(base);await ready();await until("studyModules.warm.route==='airframe'",'second production document');
    // Hold a real navigation key; a focusable sidebar button must not allow
    // the idle queue to start while the pilot is moving about the apron.
    await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'w',code:'KeyW',windowsVirtualKeyCode:87});
    const before=await run('studyModules.warm.steps.map(x=>x.key)');
    await delay(850);
    const held=await run('studyModules.warm.steps.map(x=>x.key)');
    assert(JSON.stringify(before)===JSON.stringify(held),'Input must pause new background work');
    await run(`(async()=>{
      const {submit}=await import('pool'),q=window.serverAudit;
      q.workerJobs=0;q.exerciseWorkers=true;
      const exercise=async()=>{while(q.exerciseWorkers){await submit('pbr',{style:'braid',size:168});q.workerJobs++;}};
      q.workDone=Promise.all(Array.from({length:globalThis.__airframeWorkerStats.limit+2},exercise));
    })()`);
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'w',code:'KeyW',windowsVirtualKeyCode:87});
    await delay(850);
    const busy=await run('({pool:__airframeWorkerStats.busy,completed:serverAudit.workerJobs,steps:studyModules.warm.steps.map(x=>x.key)})');
    assert(busy.pool&&busy.completed>0&&JSON.stringify(busy.steps)===JSON.stringify(held),'Real worker jobs did not hold the queue '+JSON.stringify(busy));
    // Continuous wheel input extends the quiet period even after the grabbed
    // key and background worker jobs have both finished.
    await run("serverAudit.wheels=[];window.addEventListener('wheel',()=>{serverAudit.exerciseWorkers=false;serverAudit.wheels.push(performance.now())},{capture:true,passive:true})");
    // Schedule on the input host, independent of the potentially slow compositor
    // acknowledgement for the previous wheel event. Judge when the browser
    // received input, not when the automation process observed the result.
    await Promise.all(Array.from({length:14},async(_,i)=>{
      await delay(i*62);
      await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:430,y:300,deltaX:0,deltaY:i%2?12:-12});
    }));
    const afterWheel=await run("({events:serverAudit.wheels,steps:studyModules.warm.steps.map(s=>({key:s.key,start:s.startMs}))})");
    assert(afterWheel.events.length>=2&&!afterWheel.steps.some(s=>afterWheel.events.some(t=>s.start>=t&&s.start<t+255)),
      'Continuous wheel input advanced background queue '+JSON.stringify(afterWheel));
    const limit=Date.now()+90000;
    while(!net.rows.slice(start).some(r=>r.path===rootPath)&&Date.now()<limit){if(errors.length)throw Error(errors.join('\n'));await delay(40);}
    const partial=net.rows.slice(start).find(r=>r.path===rootPath);
    assert(partial&&partial.bytes>0&&partial.bytes<partial.size,'Failed to hold an actual in-flight maintenance response');
    const atClickBytes=partial.bytes;
    // The foreground click attaches to the pending fetch, rather than waiting
    // for another silent queue turn or instantiating a second module loader.
    const pending=await run("(()=>{const a=studyModules.import('maintenance-hardware'),b=studyModules.import('maintenance-hardware');return a===b})()");
    const click=await run("(()=>{const t=performance.now();document.querySelector('[data-cowl=\"-1\"]').click();const b=document.querySelector('#feature-load');return {ms:t,sameTurn:!b.hidden&&b.dataset.feature==='maintenance',message:b.querySelector('span').textContent};})()");
    const requestedAt=click.ms;
    assert(click.sameTurn&&click.message.includes('8.0 /'),'The pending byte progress was not attached in the click handler '+JSON.stringify(click));
    await until("!document.querySelector('#feature-load').hidden&&document.querySelector('#feature-load').dataset.feature==='maintenance'",'foreground priority and measured progress');
    const transfer=await run("({key:document.querySelector('#feature-load').dataset.feature,detail:document.querySelector('#feature-load span').textContent,measured:document.querySelector('#feature-load').dataset.measured==='true',ms:serverAudit.featureShown.find(e=>e.key==='maintenance'&&e.ms>="+requestedAt+")?.ms})");
    assert(transfer.measured&&Number.isFinite(transfer.ms)&&pending,'Promoted request lost measured progress or promise identity');
    net.release(rootPath);await until(actions[0][2],'promoted operation completion');
    const finished=await run('performance.now()');
    const matches=net.rows.slice(start).filter(r=>r.path===rootPath);
    assert(matches.length===1&&matches[0].bytes===partial.size,'Raced download repeated');
    await until("['complete','incomplete'].includes(studyModules.warm.status)",'background resumes after foreground');
    const errorsAfterClick=await run("studyModules.warm.steps.filter(s=>s.status!=='ready')");
    assert(!errorsAfterClick.length,'Background recovery failed '+JSON.stringify(errorsAfterClick));
    // A severed but otherwise successful response (200 + truncated body)
    // cannot be left in the media/pack promise cache. The next real click
    // retries the failed package, preserving everything else already warmed.
    const failureStart=net.rows.length;
    const shell='/'+net.manifest.assets['hangar-shell'].path,light='/'+net.manifest.assets['hangar-light'].path;
    const pink='/'+net.manifest.assets['liveries/peacock-body'].path;
    const transferred=p=>net.rows.slice(failureStart).find(r=>r.path===p);
    async function waitTransfer(p,completed){
      const limit=Date.now()+90000;
      while(Date.now()<limit){const row=transferred(p);if(row&&(!completed||row.size===row.bytes))return row;await delay(40);}
      throw Error('Missing test transfer '+p);
    }
    net.shortenOnce(rootPath);
    net.hold(shell);net.hold(pink);
    assert(await run("localStorage.getItem('737ng-livery')==='jinbei'"),'Missing saved livery from preceding real selection');
    await open(net.origin+'/?environment=studio');await ready();
    await waitTransfer(shell,false);
    const savedLivery=await run("({selected:document.querySelector('[data-livery][aria-pressed=true]')?.dataset.livery,first:studyModules.warm.steps[0].key,early:serverAudit.requests.filter(r=>r.ms<serverAudit.readyMs),optional:serverAudit.requests.filter(r=>r.ms>=serverAudit.readyMs)})");
    const core=new Set(['/manifest.json',...net.manifest.pages.viewer.map(k=>'/'+net.manifest.packs[k].path)]);
    const sharkArt=new Set(Object.values(net.manifest.assets).filter(i=>i.group==='jinbei').map(i=>'/'+i.path));
    assert(savedLivery.selected==='jinbei'&&savedLivery.first==='jinbei'&&savedLivery.early.every(r=>core.has(r.path))&&sharkArt.has(savedLivery.optional[0]?.path),'Saved whale livery raced the first paint or did not warm first');
    // The background hangar is held mid-stream. The student starts a different
    // real operation (peacock artwork); its body is gated by the server too.
    // Finish the hangar download while the user request still needs the CPU:
    // the next hangar asset must not start until the foreground has finished.
    await run("document.querySelector('[data-livery=peacock]').click()");
    await waitTransfer(pink,false);net.release(shell);await waitTransfer(shell,true);await delay(450);
    const unrelated={foreground:'peacock',background:'hangar',shellReceived:transferred(shell).bytes,
      foregroundReceived:transferred(pink).bytes,foregroundTotal:transferred(pink).size,lightRequestsWhileForeground:transferred(light)?1:0};
    assert(unrelated.foregroundReceived<unrelated.foregroundTotal&&!unrelated.lightRequestsWhileForeground,'Unrelated foreground failed to pause hangar decompression/next asset');
    net.release(pink);await until("document.querySelector('[data-livery=peacock]').dataset.paintReady==='true'",'foreground livery completes');
    await until("studyModules.warm.status==='incomplete'",'background resumes after unrelated foreground and transient failure');
    unrelated.lightRequestsAfter=net.rows.slice(failureStart).filter(r=>r.path===light&&r.size===r.bytes).length;
    assert(unrelated.lightRequestsAfter===1,'Hangar assets did not resume');
    const failure=await run("studyModules.warm.steps.find(s=>s.key==='maintenance')");
    assert(failure.status==='failed'&&failure.error.includes('字节数'),'Invalid resource was treated as ready');
    const recovery=await clickTime(actions[0]);
    const repairTransfers=net.rows.slice(failureStart).filter(r=>r.path===rootPath);
    assert(repairTransfers.length===2&&repairTransfers[0].bytes<repairTransfers[0].size&&repairTransfers[1].bytes===repairTransfers[1].size,'Foreground retry did not recover the failed pack');
    assert(!errors.length,'Console errors '+errors.join('\n'));
    assert(!net.unexpected.length,'Unexpected HTTP targets: '+net.unexpected.join(', '));
    return {saveData:opt,coldInitialArt,coldClicks,savedLivery,pauses:{before,whileHeld:held,worker:busy,afterWheel,unrelated,resumed:true},recovery:{failure,click:recovery,transfers:repairTransfers},promotion:{key:'maintenance',
      samePromise:pending,downloads:matches.length,bytes:matches[0].bytes,atClickBytes,sameTurn:click.sameTurn,foreground:transfer,
      progressLatencyMs:transfer.ms-requestedAt,elapsedMs:finished-requestedAt},unexpectedRequests:net.unexpected,consoleErrors:[...errors]};
  }finally{await net.close();}
};
