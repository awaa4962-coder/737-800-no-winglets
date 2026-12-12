const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const http=require('node:http');
const zlib=require('node:zlib');
const {setTimeout:delay}=require('node:timers/promises');

function assert(value,message){if(!value)throw Error(message);}
const actions=[
  ['maintenance','[data-cowl="-1"]',"document.querySelector('#viewport').dataset.inspected==='fan-cowl'"],
  ['hangar','[data-environment=hangar]',"document.querySelector('.viewer').classList.contains('in-hangar')"],
  ['engine-core','[data-engine-side="-1"]',"document.querySelector('#viewport').dataset.engineSide==='-1'"],
  ['jinbei','[data-livery=jinbei]',"document.querySelector('[data-livery=jinbei]').dataset.paintReady==='true'"],
  ['apron-gse','[data-environment=apron]',"document.querySelector('#viewport').dataset.activeEnvironment==='apron'"]
];

function publishedHeaders(root){
  const rules=new Map();let route;
  for(const line of fs.readFileSync(path.join(root,'_headers'),'utf8').split(/\r?\n/)){
    const s=line.trim();
    if(!s||s.startsWith('#'))continue;
    if(!/^\s/.test(line)){route=s;rules.set(route,{});continue;}
    if(!route)throw Error('A header has no asset route');
    const i=s.indexOf(':');
    if(i>0)rules.get(route)[s.slice(0,i).toLowerCase()]=s.slice(i+1).trim();
    else if(s.startsWith('! '))rules.get(route)[s.slice(2).toLowerCase()]=null;
  }
  const get=url=>{
    const headers={};
    for(const [scope,list] of rules){
      if(scope===url||(scope.endsWith('*')&&url.startsWith(scope.slice(0,-1))))Object.assign(headers,list);
    }
    return headers;
  };
  const expected=(url,values)=>{
    const directives=(get(url)['cache-control']||'').toLowerCase().split(',').map(x=>x.trim());
    assert(values.every(v=>directives.includes(v)),'Release cache policy mismatch at '+url+': '+directives);
  };
  for(const url of ['/index.html','/engine.html','/manifest.json'])expected(url,['public','max-age=0','must-revalidate']);
  expected('/packs/core.test.bin',['public','max-age=31536000','immutable']);
  assert(!get('/packs/core.test.bin')['content-encoding'],'Release asks the edge to decompress the binary packs');
  return get;
}

function checkKernel(root,manifest){
  const key='kernel/kernel-lod',item=manifest.assets[key],flag='name="geometry-kernel" content="rust-lod"';
  const page=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const engine=fs.readFileSync(path.join(root,'engine.html'),'utf8');
  assert(page.includes(flag)===!!item&&!engine.includes(flag),'Kernel marker or engine isolation mismatch');
  if(process.env.AIRFRAME_RUST_LOD!==undefined)
    assert(!!item===(process.env.AIRFRAME_RUST_LOD==='1'),'Wrong build variant for AIRFRAME_RUST_LOD');
  if(!item)return null;
  assert(item.group==='kernel'&&item.mime==='application/wasm','Wrong kernel metadata');
  const gzip=fs.readFileSync(path.join(root,item.path));
  const sha=createHash('sha256').update(gzip).digest('hex');
  assert(item.bytes===gzip.length&&item.sha256===sha&&item.path==='packs/kernel-kernel-lod.'+sha.slice(0,12)+'.bin',
    'Rust LOD pack is not the hashed original byte stream');
  const wasm=zlib.gunzipSync(gzip),mod=new WebAssembly.Module(wasm);
  const exports=new Map(WebAssembly.Module.exports(mod).map(e=>[e.name,e.kind]));
  assert(wasm.length===item.uncompressedBytes&&!WebAssembly.Module.imports(mod).length&&
    exports.get('memory')==='memory'&&exports.get('reserve')==='function'&&exports.get('reduce')==='function',
    'Invalid Rust LOD Wasm ABI');
  return {key,bytes:gzip.length,wasmBytes:wasm.length,sha256:sha};
}

async function fixture(root){
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json')));
  const kernel=checkKernel(root,manifest);
  const headersFor=publishedHeaders(root);
  const published=[...Object.values(manifest.packs),...Object.values(manifest.assets)].map(r=>r.path);
  assert(JSON.stringify(published.map(f=>path.basename(f)).sort())===JSON.stringify(fs.readdirSync(path.join(root,'packs')).sort()),'Unlisted file or missing published pack');
  assert(!fs.existsSync(path.join(root,'drawing.png'))&&!published.some(f=>/cad-drawing|drawing\.png/i.test(f)),'Removed drawing found in release');
  const files=new Set(['/','/index.html','/engine.html','/manifest.json',...published.map(f=>'/'+f)]);
  const rows=[],unexpected=[],holds=new Map(),shorten=new Set();
  const server=http.createServer(async(req,res)=>{
    const key=new URL(req.url,'http://localhost').pathname;
    if(!files.has(key)){unexpected.push(key);res.writeHead(key==='/favicon.ico'?204:404).end();return;}
    const file=path.join(root,key==='/'?'index.html':key.slice(1));
    const text=file.endsWith('.html')||file.endsWith('.json'),data=fs.readFileSync(file),bytes=text?zlib.gzipSync(data):data;
    const mime=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.json')?'application/json':'application/octet-stream';
    const headers={'content-type':mime,...(text?{'content-encoding':'gzip'}:{}),...headersFor(key==='/'?'/index.html':key)};
    for(const [name,v] of Object.entries(headers))if(v===null)delete headers[name];
    res.writeHead(200,headers);
    const row={path:key,bytes:0,size:bytes.length,encoding:text?'gzip':'identity'};rows.push(row);
    const end=shorten.delete(key)?Math.min(512,bytes.length-1):bytes.length;
    for(let pos=0;pos<end&&!res.destroyed;pos+=8192){
      const chunk=bytes.subarray(pos,Math.min(pos+8192,end));res.write(chunk);row.bytes+=chunk.length;
      if(!text){if(holds.has(key))await holds.get(key).wait;await delay(20);}
    }
    res.end();
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  return {manifest,kernel,rows,unexpected,origin:'http://127.0.0.1:'+server.address().port,
    shortenOnce(key){shorten.add(key);},
    hold(key){let release;const wait=new Promise(ok=>release=ok);holds.set(key,{wait,release});},
    release(key){holds.get(key)?.release();holds.delete(key);},
    async close(){for(const v of holds.values())v.release();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}

// Installed by CDP in the test page. The scene and readiness boundary are
// observed on the actual WebGL renderer; production has no test-only startup.
function observe(){
  const q=window.serverAudit={progress:[],readyMs:0,prompts:0,featureShown:[],requests:[],workers:{created:0,replies:0,completed:0}};
  if(new URLSearchParams(location.search).has('saveDataTest')&&navigator.connection)
    Object.defineProperty(navigator.connection,'saveData',{value:true,configurable:true});
  let scenePromise;
  document.addEventListener('study-progress',e=>{
    q.progress.push({...e.detail,ms:performance.now()});
    if(!scenePromise&&e.detail.title==='准备图形设备'){
      scenePromise=import('three').then(T=>{
        const original=T.Scene.prototype.onBeforeRender;
        T.Scene.prototype.onBeforeRender=function(r,...args){
          if(this.userData.lessonApp){q.scene=this;q.renderer=r;}
          return original.call(this,r,...args);
        };
      });
    }
  });
  q.snapshot=()=>{
    if(!q.scene)return null;
    const a=q.scene.userData.lessonApp,ids=[];q.scene.traverse(o=>{if(!o.userData.renderBatch)ids.push(o.id);});
    q.auditCamera??=a.nav.camera.clone();
    q.renderer.render(q.scene,q.auditCamera);
    const calls=q.renderer.info.render.calls;
    return {ids,calls,engine:!!a.engineSection.loaded,maintenance:!!a.overlays.root,
      apron:!!a.apron,hangar:!!q.scene.getObjectByName('hangar_floor')};
  };
  new MutationObserver(list=>{
    if(!q.readyMs&&document.querySelector('canvas[data-ready]')){q.readyMs=performance.now();q.initial=q.snapshot();}
    if(list.some(m=>m.target.id==='feature-load'&&!m.target.hidden)){
      const bar=document.querySelector('#feature-load');q.prompts++;
      q.featureShown.push({key:bar.dataset.feature,ms:performance.now()});
    }
  }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-ready','hidden']});
  const Native=window.Worker;
  window.Worker=class extends Native{constructor(...args){super(...args);q.workers.created++;
    this.addEventListener('message',e=>{q.workers.replies++;if(!e.data?.error)q.workers.completed++;});}};
  const fetch0=window.fetch;
  q.packResponses=[];
  window.fetch=async function(input,...args){
    const url=new URL(input instanceof Request?input.url:input,location.href);
    if(['http:','https:'].includes(url.protocol))q.requests.push({path:url.pathname,ms:performance.now(),priority:args[0]?.priority});
    const response=await fetch0.call(window,input,...args);
    if(url.pathname.startsWith('/packs/'))q.packResponses.push({path:url.pathname,
      encoding:response.headers.get('content-encoding'),cache:response.headers.get('cache-control')});
    return response;
  };
}

async function controls(ctx,net){
  const {call,run,errors}=ctx;
  // Exercise the release cache headers while isolating application-level promise reuse.
  await call('Network.setCacheDisabled',{cacheDisabled:true});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe.toString()+')()'});
  async function until(expr,label,ms=90000){
    const deadline=Date.now()+ms;
    while(Date.now()<deadline){if(errors.length)throw Error(errors.join('\n'));if(await run(expr))return;await delay(45);}
    throw Error('Timed out '+label+' '+JSON.stringify(await run("({title:document.title,loading:document.querySelector('#load-detail')?.textContent,warm:window.studyModules?.warm})")));
  }
  async function open(url){const result=await call('Page.navigate',{url});assert(!result.errorText,result.errorText);}
  async function progress(){
    await until("document.querySelector('#load')?.hidden===true",'main progress');
    const rows=await run('serverAudit.progress');
    assert(rows.length>4&&rows[0].percent===0&&rows.at(-1).percent===100&&rows.every((r,i)=>!i||r.percent>=rows[i-1].percent),'Startup progress did not complete monotonically');
    return rows;
  }
  async function overview(){
    await run(`(()=>{
      const a=serverAudit.scene.userData.lessonApp,select=s=>document.querySelector(s).click();
      if(a.engineSection.active)select('#engine-close');
      const side=a.maintenance.state.cowlSide;
      if(side)select('[data-cowl="'+side+'"]');
      if(a.environment!=='studio')select('[data-environment=studio]');
      if(a.livery!=='peacock')select('[data-livery=peacock]');
      select('[data-view=iso]');
    })()`);
    await until(`(()=>{
      const a=serverAudit.scene.userData.lessonApp;
      return !a.nav.flight.active&&a.nav.view==='iso'&&!a.engineSection.active&&a.environment==='studio'&&
        a.livery==='peacock'&&a.paintState.quality==='hd'&&
        Object.values(a.maintenance.motion.cowls).every(p=>p<.001)&&!a.maintenance.closingCowls;
    })()`,'same stationary overview before timed click');
    return run(`(async()=>{
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const a=serverAudit.scene.userData.lessonApp,r=a.renderer,c=a.nav.camera;
      r.getContext().finish();
      const nums=list=>list.map(x=>Math.round(x*1e5)/1e5);
      return {view:a.nav.view,environment:a.environment,livery:a.livery,paint:a.paintState.quality,
        pose:nums(c.matrixWorld.toArray()),projection:nums(c.projectionMatrix.toArray()),
        target:nums(a.nav.controls.target.toArray()),buffer:[r.domElement.width,r.domElement.height]};
    })()`);
  }
  async function clickTime(action){
    const [key,selector,visible]=action,start=net.rows.length;
    const timing=await run("(async()=>{const prompts=serverAudit.prompts,start=performance.now();let firstFeedbackMs=null;"+
      "const observer=new MutationObserver(()=>{if(firstFeedbackMs===null)firstFeedbackMs=performance.now()-start});"+
      "observer.observe(document.querySelector('main')||document.body,{attributes:true,childList:true,subtree:true});"+
      "try{document.querySelector("+JSON.stringify(selector)+").click();"+
      "while(!("+visible+")){if(performance.now()-start>90000)throw Error('Response timeout "+key+"');await new Promise(r=>setTimeout(r,20));}"+
      "const stateReadyMs=performance.now()-start;let mechanismMs=null;"+
      (key==='maintenance'?"while(!(serverAudit.scene.userData.lessonApp.maintenance.motion.cowls[-1]>=.999)){if(performance.now()-start>90000)throw Error('Cowl did not actually open');await new Promise(r=>setTimeout(r,20));}mechanismMs=performance.now()-start;":"")+
      "await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));"+
      "const transfers=performance.getEntriesByType('resource').filter(e=>e.name.startsWith(location.origin+'/')&&e.startTime>=start).map(e=>({path:new URL(e.name).pathname,duration:e.duration,encoded:e.encodedBodySize}));"+
      "return {elapsedMs:performance.now()-start,firstFeedbackMs,stateReadyMs,mechanismMs,progressShows:serverAudit.prompts-prompts,transfers};}finally{observer.disconnect();}})()");
    return {key,...timing,newRequests:net.rows.length-start,requests:net.rows.slice(start).map(r=>r.path)};
  }
  return {until,open,progress,overview,clickTime};
}

module.exports={fixture,controls,actions,assert,delay};
