// Shared bootstrap. Servers deliver gzip byte streams as ordinary static files.
// Local files decode the same module sources without fetching a file:// URL.
(() => {
  const el=id=>document.getElementById(id);
  const bar=el('load'), local=el('feature-load'), range=bar.querySelector('[role=progressbar]');
  const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const pending=new Map(), sources=new Map(), packTasks=new Map(), assets=new Map();
  const work=new Map(), transfers=new Map(), moduleTasks=new Map(), transferring=new Map();
  const kib=n=>(n/1024).toFixed(1);
  let max=0, cutoff=0, localTimer, manifest, entry,signalFirstPaint;
  const firstPaint=new Promise(resolve=>{signalFirstPaint=resolve;});
  const labels={hangar:'载入维修机库','engine-core':'载入发动机剖视',maintenance:'载入机务设备',
    'liveries-extra':'载入鲸鲨涂装',peacock:'载入孔雀涂装',jinbei:'载入鲸鲨涂装','apron-gse':'载入停机坪与特种车'};
  const warm={route:null,readyMs:0,endedMs:0,status:'waiting',steps:[]};
  let readiness,activeWarm,quietUntil=0,heldPointers=0,heldKeys=new Set(),viewBusy=()=>false;
  const groupOf=key=>key==='liveries-extra'?'jinbei':key;
  const navKeys=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight']);
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const promotions=new Set();
  function opportunity(foreground,delay){
    return new Promise(resolve=>{
      const useIdle=delay===undefined&&window.requestIdleCallback;
      const awaken=()=>{if(foreground())finish();};
      const finish=()=>{
        promotions.delete(awaken);
        if(useIdle)cancelIdleCallback(handle);else clearTimeout(handle);
        resolve();
      };
      const handle=useIdle?requestIdleCallback(finish,{timeout:700}):setTimeout(finish,delay??16);
      promotions.add(awaken);
    });
  }
  function recentInput(){quietUntil=performance.now()+260;}
  function watchActivity(signal){
    const opts={capture:true,passive:true,signal};
    addEventListener('pointerdown',e=>{if(e.target.closest?.('canvas')){heldPointers++;recentInput();}},opts);
    addEventListener('pointerup',()=>{heldPointers=Math.max(0,heldPointers-1);recentInput();},opts);
    addEventListener('pointercancel',()=>{heldPointers=0;recentInput();},opts);
    addEventListener('wheel',recentInput,opts);
    addEventListener('keydown',e=>{if(navKeys.has(e.code)){heldKeys.add(e.code);recentInput();}},opts);
    addEventListener('keyup',e=>{if(heldKeys.delete(e.code))recentInput();},opts);
    addEventListener('blur',()=>{heldPointers=0;heldKeys.clear();},opts);
  }
  function unavailable(){
    return document.hidden||navigator.connection?.saveData||heldPointers||heldKeys.size||
      performance.now()<quietUntil||globalThis.__airframeWorkerStats?.busy||viewBusy();
  }
  async function yieldIdle(foreground){
    while(!foreground()){
      await opportunity(foreground);
      if(foreground()||!unavailable()&&!work.size)return;
      await opportunity(foreground,100);
    }
  }
  function needed(pack,key){
    return groupOf(pack)===key||manifest?.packs[pack]?.requires?.some(dep=>needed(dep,key));
  }
  function background(key){
    key=groupOf(key);
    if(activeWarm?.key!==key)return false;
    for(const demand of work.keys())if(needed(demand==='jinbei'?'liveries-extra':demand,key))return false;
    return true;
  }
  async function beforeBackgroundWork(key){
    if(background(key))await yieldIdle(()=>!background(key));
  }
  // Each job prepares only code, bitmap data or asset URLs. Attaching objects
  // to the scene remains the responsibility of the explicit feature action.
  function prewarm(route,steps,busy,graphicsIdle){
    if(readiness)return readiness;
    warm.route=route;warm.readyMs=performance.now();viewBusy=busy||viewBusy;
    const listeners=new AbortController();
    if(steps.length)watchActivity(listeners.signal);
    readiness=(async()=>{
      await pause(350);
      if(navigator.connection?.saveData){warm.status='save-data';return;}
      warm.status='running';
      for(const [key,run] of steps){
        await yieldIdle(()=>false);
        const item={key,startMs:performance.now()};warm.steps.push(item);
        activeWarm={key:groupOf(key),task:Promise.resolve().then(run)};
        try{await activeWarm.task;item.status='ready';}
        catch(e){item.status='failed';item.error=String(e.message||e);}
        activeWarm=null;
        item.endMs=performance.now();
      }
      if(graphicsIdle){
        const graphics=warm.graphics={startMs:performance.now()};
        try{await graphicsIdle();graphics.status='ready';}
        catch(error){graphics.status='failed';graphics.error=String(error.message||error);}
        graphics.endMs=performance.now();
      }
      warm.status=warm.steps.some(s=>s.status==='failed')||warm.graphics?.status==='failed'?'incomplete':'complete';
      warm.endedMs=performance.now();
    })().finally(()=>listeners.abort());
    return readiness;
  }
  function progress(percent,title,detail='') {
    max=Math.max(max,Math.min(100,percent));
    const rounded=Math.floor(max);
    el('load-title').textContent=title;el('load-detail').textContent=detail;
    el('load-percent').textContent=rounded+'%';
    range.setAttribute('aria-valuenow',rounded);range.firstElementChild.style.transform='scaleX('+(max/100)+')';
    bar.dataset.progress=String(rounded);
    document.dispatchEvent(new CustomEvent('study-progress',{detail:{percent:max,title,detail}}));
  }
  function feature(key,read,total) {
    clearTimeout(localTimer);pending.set(key,{read,total});
    local.hidden=false;local.style.opacity='1';
    local.querySelector('span').textContent=(labels[key]||key)+(total?' '+kib(read)+' / '+kib(total)+' KiB':'');
    local.querySelector('i').style.transform='scaleX('+(total?Math.min(1,read/total):0)+')';
    local.dataset.feature=key;local.dataset.measured=String(Boolean(total));
  }
  function finishFeature(key) {
    if(work.has(key))return;
    if(!pending.delete(key))return;
    if(pending.size){const [name,s]=[...pending].at(-1);feature(name,s.read,s.total);return;}
    localTimer=setTimeout(()=>{local.style.opacity='0';localTimer=setTimeout(()=>{local.hidden=true;},185);},120);
  }
  async function during(key,run) {
    key=groupOf(key);
    work.set(key,(work.get(key)||0)+1);
    for(const awaken of promotions)awaken();
    if(!pending.has(key)&&Array.from(transferring.values()).includes(key))showTransfer(key);
    try{return await run();}
    finally{
      const left=work.get(key)-1;
      if(left)work.set(key,left);else{work.delete(key);finishFeature(key);}
    }
  }
  // Some actions deliberately present their first moving frame before heavy
  // scene assembly. Subscribe before that frame, retaining the existing task.
  function promote(key){
    key=groupOf(key);
    if(activeWarm?.key===key&&!work.has(key)){
      const task=activeWarm.task;
      during(key,()=>task).catch(()=>{ /* explicit activation can retry */ });
    }
  }
  function assetGroup(name){
    return manifest?.assets[name]?.group||(name.startsWith('hangar-')?'hangar':name.split('/')[1]?.split('-')[0]);
  }
  function showTransfer(key){
    let read=0,total=0;
    if(manifest){
      const items=Object.entries(manifest.assets).filter(([name])=>assetGroup(name)===key);
      const pack=key==='jinbei'?'liveries-extra':key;
      if(manifest.packs[pack])items.push([pack,manifest.packs[pack]]);
      for(const [name,item] of items){total+=item.bytes;read+=transfers.get(name)||0;}
    }
    feature(key,read,total);
  }
  function received(key,name,n){
    key=groupOf(key);
    transfers.set(name,n);
    if(work.has(key))showTransfer(key);
  }
  async function transfer(key,name,run){
    key=groupOf(key);transferring.set(name,key);
    if(work.has(key))showTransfer(key);
    try{return await run();}finally{transferring.delete(name);}
  }
  async function drain(stream,report) {
    const reader=stream.getReader(),chunks=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;chunks.push(value);size+=value.byteLength;report?.(size);}
    return new Blob(chunks);
  }
  const inflate=(blob,report)=>drain(blob.stream().pipeThrough(new DecompressionStream('gzip')),report);
  function from64(encoded) {
    const binary=atob(encoded), bytes=new Uint8Array(binary.length);
    for(let n=0;n<binary.length;n++)bytes[n]=binary.charCodeAt(n);
    return new Blob([bytes]);
  }
  async function getBytes(item,report,priority) {
    const response=await fetch(item.path,{priority});
    if(!response.ok||!response.body)throw Error('下载失败 '+item.path+' ('+response.status+')');
    const blob=await drain(response.body,report);
    if(blob.size!==item.bytes)throw Error('资源字节数不符 '+item.path);
    return blob;
  }
  function register(code) {
    const imports={};
    for(const [name,src] of Object.entries(code)){
      if(sources.has(name))continue;
      const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
      sources.set(name,url);imports[name]=url;
    }
    if(Object.keys(imports).length){const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);}
  }
  function loadPack(key,onBytes) {
    if(packTasks.has(key))return packTasks.get(key);
    const item=manifest.packs[key];
    const task=(async()=>{
      if(!manifest.pages[entry].includes(key))await firstPaint;
      if(item.requires)await Promise.all(item.requires.map(name=>loadPack(name)));
      const report=onBytes||(bytes=>received(key,key,bytes));
      await beforeBackgroundWork(key);
      await transfer(key,key,async()=>{
        report(0);
        const bytes=await getBytes(item,report,background(key)?'low':'auto');
        await beforeBackgroundWork(key);
        register(JSON.parse(await (await inflate(bytes)).text()));
      });
    })().catch(error=>{packTasks.delete(key);throw error;});
    packTasks.set(key,task);
    return task;
  }
  function loadModule(name){
    if(moduleTasks.has(name))return moduleTasks.get(name);
    const task=importOne(name).catch(e=>{moduleTasks.delete(name);throw e;});
    moduleTasks.set(name,task);return task;
  }
  async function importOne(name) {
    if(!manifest&&!sources.has(name)&&name.startsWith('apron-')){
      const key='offline-apron';
      if(!packTasks.has(key))packTasks.set(key,(async()=>{
        await firstPaint;await beforeBackgroundWork('apron-gse');
        await transfer('apron-gse',key,async()=>{
          const node=el(key),raw=await inflate(from64(node.textContent));
          register(JSON.parse(await raw.text()));node.remove();
        });
      })().catch(error=>{packTasks.delete(key);throw error;}));
      await packTasks.get(key);
    }
    if(!sources.has(name))await loadPack(manifest.modules[name]);
    return import(sources.get(name));
  }
  function assetUrl(name,type){
    if(!assets.has(name)){
      const task=(async()=>{
        let encoded;
        await firstPaint;
        const group=assetGroup(name);
        await beforeBackgroundWork(group);
        return transfer(group,name,async()=>{
          if(manifest){
            const item=manifest.assets[name];
            encoded=await getBytes(item,n=>received(group,name,n),background(group)?'low':'auto');
          }else if(entry)encoded=from64(el(name).textContent);
          else{
            const relative=name==='hangar-shell'?'hangar/aircraft-hangar.glb':name==='hangar-light'?'hangar/hangar-interior.hdr':name+'.webp';
            const response=await fetch(relative);if(!response.ok)throw Error('无法读取 '+relative);
            return URL.createObjectURL(await response.blob());
          }
          await beforeBackgroundWork(group);
          const asset=await inflate(encoded);
          return URL.createObjectURL(new Blob([asset],{type}));
        });
      })().catch(error=>{assets.delete(name);throw error;});
      assets.set(name,task);
    }
    return assets.get(name);
  }
  async function boot(kind,lesson) {
    entry=lesson;cutoff=kind==='http'?50:25;
    try{
      if(kind==='http'){
        const response=await fetch('manifest.json');if(!response.ok)throw Error('无法读取 manifest.json');
        manifest=await response.json();
        const packs=manifest.pages[entry],counts=new Map(packs.map(k=>[k,0]));
        const total=packs.reduce((n,k)=>n+manifest.packs[k].bytes,0);
        await Promise.all(packs.map(k=>loadPack(k,count=>{
          counts.set(k,count);const received=[...counts.values()].reduce((a,b)=>a+b,0);
          progress(cutoff*received/total,'下载核心模型',kib(received)+' / '+kib(total)+' KiB');
        })));
      }else{
        const node=el('offline-code'),total=Number(el('offline-size').content);
        progress(0,'解压离线模型','0 / '+kib(total)+' KiB');await nextFrame();
        const raw=await inflate(from64(node.textContent),n=>progress(cutoff*n/total,'解压离线模型',kib(n)+' / '+kib(total)+' KiB'));
        register(JSON.parse(await raw.text()));node.remove();
      }
      await nextFrame();await loadModule(entry);
    }catch(error){console.error('模型载入失败',error);bar.hidden=false;progress(max,'载入失败',error.message);}
  }
  function graphicsContext(canvas){
    const options={alpha:true,antialias:true,powerPreference:'high-performance'};
    let context;
    try{context=canvas.getContext('webgl2',options);}catch{}
    if(context)return {canvas,context,...options};
    bar.hidden=true;
    document.querySelector('.webgl-unavailable').hidden=false;
    return null;
  }
  window.studyModules={graphicsContext,get kind(){return manifest?'http':entry?'offline':'development';},url:name=>sources.get(name),
    import:loadModule,assetUrl,boot,nextFrame,feature,finishFeature,during,promote,prewarm,warm,firstPaint,
    assembly(f,title,detail){progress(cutoff+(100-cutoff)*f,title,detail);},
    async finish(){
      progress(100,'装配完成');await nextFrame();bar.hidden=true;signalFirstPaint();
      if(entry==='engine-viewer')prewarm('engine',[]);
    },
    fail(error){bar.hidden=false;progress(max,'载入失败',error.message);}};
  progress(0,'准备三维研习室');
})();
