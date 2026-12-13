'use strict';
// Self-contained HTTP and browser audit. Only the generated delivery files are
// served. The test never reads user profiles or accesses a remote endpoint.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createServer}=require('node:http'),{spawn}=require('node:child_process');
const {createHash}=require('node:crypto'),{gunzipSync}=require('node:zlib');
const {pathToFileURL}=require('node:url'),delay=require('node:timers/promises').setTimeout;
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'target','candidate');
const out=path.join(root,process.env.NG_QA_PHASE==='21'?'第二十一阶段验收':process.env.NG_QA_PHASE==='20'?'第二十阶段验收':process.env.NG_QA_PHASE==='19'?'第十九阶段验收':process.env.NG_QA_PHASE==='18'?'第十八阶段验收':'第十七阶段验收');
let images;
const read=name=>fs.readFileSync(path.join(dir,name));
const releaseId=read('release-id.txt').toString().trim();
const report={releaseId,files:[],pages:[],packs:[],tests:[],errors:[],ok:false};
const files=new Map(), sha=b=>createHash('sha256').update(b).digest('hex');
const offline=['737-800 三维研习室.html','CFM56-7B 发动机剖视.html'];
const pages=['index.html','engine.html'],keys=['core','engine-core'];
const reader=name=>files.get('/'+name);
const server=createServer((req,res)=>{
  const key=req.url==='/'?'/index.html':req.url;
  const b=files.get(key);
  if(!b){res.writeHead(404);res.end();return;}
  const pack=key.endsWith('.bin');
  res.writeHead(200,{
    'Content-Type':key.endsWith('.html')?'text/html; charset=utf-8':key.endsWith('.json')?'application/json':key.endsWith('.zip')?'application/zip':'application/octet-stream',
    'Content-Length':b.length,'Cache-Control':pack?'public, max-age=31536000, immutable':'public, max-age=0, must-revalidate',
    'X-Content-Type-Options':'nosniff'
  });
  res.end(b);
});
let origin;
function staticChecks(){
  for(const line of read('SHA-256.txt').toString().trim().split(/\r?\n/)){
    const [hash,key]=line.split('  ');assert.match(hash,/^[0-9a-f]{64}$/);
    assert.ok(!path.isAbsolute(key)&&!key.includes('..')&&!key.includes('\\'));
    const b=read(key);assert.equal(sha(b),hash,key);report.files.push({key,bytes:b.length,sha256:hash});
    if(key.startsWith('dist-web/'))files.set(key.slice(8),b);
  }
  const m=JSON.parse(reader('manifest.json'));assert.equal(m.releaseId,releaseId);
  const header=reader('_headers').toString();
  assert.match(header,/\/packs\/\*[\s\S]*immutable[\s\S]*! Content-Encoding/);
  assert.ok(reader('source.zip').subarray(0,2).equals(Buffer.from('PK')));
  report.unexpected=fs.readdirSync(path.join(dir,'dist-web','packs')).filter(name=>!reader('packs/'+name));
  if(report.unexpected.length)report.errors.push('Stale or unlisted files in packs/');
  for(const [key,item]of Object.entries({...m.packs,...m.assets})){
    const b=reader(item.path);
    assert.equal(b.length,item.bytes,item.path);assert.equal(sha(b),item.sha256);
    const raw=gunzipSync(b);assert.equal(raw.length,item.uncompressedBytes);
    if(m.packs[key])assert.ok(WebAssembly.validate(raw));
    report.packs.push({key,path:item.path,bytes:b.length,decoded:raw.length});
  }
  for(let i=0;i<2;i++){
    const key=keys[i],html=reader(pages[i]).toString(),b=read(offline[i]),s=b.toString();
    const unpack=id=>JSON.parse(s.match(new RegExp('id="'+id+'">([^<]+)</script>'))[1]);
    const manifest=unpack('embedded-manifest'),packs=unpack('embedded-packs');
    assert.equal(manifest.releaseId,releaseId);
    const declared={...manifest.packs,...manifest.assets};
    assert.deepEqual(Object.keys(packs).sort(),Object.keys(declared).sort());
    assert.deepEqual(Object.keys(manifest.packs),[key]);
    for(const [n,v]of Object.entries(declared)){
      const bytes=Buffer.from(packs[n],'base64');
      assert.ok(bytes.equals(reader(v.path)),n);
      assert.equal(gunzipSync(bytes).length,v.uncompressedBytes);
    }
    assert.ok(s.includes('href="'+offline[1-i]+'"'));
    assert.ok(html.includes('href="'+pages[1-i]+'"'));
    assert.ok(!html.includes('id="cad"')&&!html.includes('id="sources"'));
    assert.ok(!/https?:\/\//.test(html.match(/<body[^>]*>([\s\S]*?)<script>/)[1]));
    const startupBytes=reader(pages[i]).length+reader('manifest.json').length+m.packs[key].bytes;
    assert.ok(startupBytes<=512000);
    assert.ok(b.length<=(i===0?2936012:419430));
    report.pages.push({name:pages[i],key,startupBytes,offlineBytes:b.length,inlinedPacks:Object.keys(packs)});
  }
}
let child,socket,profile,seq=0;
const requests=new Map(),sessions=new Map();
function event(m){
  if(m.id){
    const reply=requests.get(m.id);if(!reply)return;requests.delete(m.id);
    clearTimeout(reply.timer);if(m.error)reply.reject(Error(m.error.message));else reply.resolve(m.result);return;
  }
  const s=sessions.get(m.sessionId);if(!s)return;
  const x=m.params;
  if(m.method==='Runtime.exceptionThrown')s.errors.push(x.exceptionDetails.exception?.description||x.exceptionDetails.text);
  if(m.method==='Runtime.consoleAPICalled'&&x.type==='error')s.errors.push(x.args.map(a=>a.value||a.description).join(' '));
  if(m.method==='Network.loadingFailed')s.errors.push(x.errorText);
  if(m.method==='Network.requestWillBeSent'&&/^https?:/.test(x.request.url)){
    const u=new URL(x.request.url);
    if(u.origin!==origin)s.errors.push('unexpected external request');
    s.http.push(u.pathname);
  }
  if(m.method==='Network.responseReceived'&&x.response.status>=400)s.errors.push('HTTP '+x.response.status);
}
function send(method,params={},sessionId){
  return new Promise((resolve,reject)=>{
    const id=++seq;
    const timer=setTimeout(()=>{requests.delete(id);reject(Error('Timeout: '+method));},20000);
    requests.set(id,{resolve,reject,timer});
    socket.send(JSON.stringify({id,method,params,sessionId}));
  });
}
function closed(e){for(const p of requests.values()){clearTimeout(p.timer);p.reject(e)}requests.clear();}
async function page(i,local,suite){
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  const stat={name:pages[i],local,http:[],errors:[],shots:[]};
  report.tests.push(stat);sessions.set(sessionId,stat);
  const call=(name,args)=>send(name,args,sessionId);
  const evaluate=async expression=>{
    const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  };
  const shot=async(name)=>{
    await delay(260);
    const b=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync(path.join(images,name+'.png'),Buffer.from(b.data,'base64'));stat.shots.push(name);
  };
  const resize=async(width,height,mobile)=>{
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    await call('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:2});await delay(140);
  };
  const tap=async selector=>{
    // The sheet animates its height on mobile. Wait for its final hitbox,
    // including on CPU renderers where one frame can exceed the CSS duration.
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))).then(()=>Promise.allSettled((document.getElementById("workbench")?.getAnimations()??[]).map(a=>a.finished)))');
    const p=await evaluate("(()=>{const e=document.querySelector("+JSON.stringify(selector)+");if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return r.width&&r.height&&e.contains(document.elementFromPoint(x,y))?{x,y}:null})()");
    assert.ok(p,'tap target hidden: '+selector);
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
    await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  };
  try{
    for(const api of ['Runtime.enable','Network.enable','Page.enable'])await call(api);
    await call('Network.setCacheDisabled',{cacheDisabled:true});
    if(suite){
      await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+suite.instrument.toString()+')()'});
      await resize(1152,726,false);
    }else await resize(390,844,true);
    await call('Page.navigate',{url:local?pathToFileURL(path.join(dir,offline[i])).href:origin+'/'+(i?pages[1]:'')});
    const deadline=Date.now()+20000;
    while(Date.now()<deadline&&!(await evaluate("document.getElementById('load')?.hidden"))){await delay(150);}
    const state=stat.initial=await evaluate("({ready:!!document.querySelector('#load[hidden]'),error:document.querySelector('.webgl-unavailable:not([hidden])')?.textContent??'',width:document.documentElement.scrollWidth,canvas:[model.width,model.height],duplicates:[...document.querySelectorAll('[id]')].filter(e=>document.getElementById(e.id)!==e).map(e=>e.id)})");
    if(i===0){
      assert.ok(await evaluate("!!document.querySelector('#workbench > .bench-head + .bench-scroll')"),
                'scrollable controls must be outside the heading after UI expansion');
    }
    assert.ok(state.ready);assert.equal(state.error,'');assert.deepEqual(state.duplicates,[]);assert.ok(state.canvas.every(x=>x>10));assert.ok(state.width<=(suite?1152:391),'page overflows viewport');
    if(suite)await suite.inspect({call,evaluate,shot,stat,index:i});
    else if(!local){
      await delay(680);
      await shot(i?'engine-narrow':'airframe-narrow');
      if(i===0){
        await tap('[data-bench="model"]');await tap('[data-livery="jinbei"]');
        assert.equal(await evaluate('document.querySelector("[data-livery=jinbei]").getAttribute("aria-pressed")'),'true');
        await shot('livery-mobile');
        await tap('[data-bench="training"]');await tap('#walk-start');
        assert.equal(await evaluate('document.querySelector("#walk-panel").hidden'),false);
        await shot('walk-mobile');
        await tap('#course-float [data-action="203"]');
        assert.match(await evaluate('document.querySelector("#lesson-title").textContent'),/^02\/12/);
        await tap('#course-float [data-action="205"]');
        await resize(844,390,true);await shot('airframe-landscape');
        await resize(768,1024,true);await shot('airframe-tablet');
        await resize(1280,800,false);
        stat.dom=await evaluate("({apron:!!document.getElementById('apron-workbench'),terms:document.querySelectorAll('[data-inspect]').length,doors:document.querySelectorAll('[data-panel-toggle]').length,views:document.querySelectorAll('[data-photo]').length})");
        assert.ok(stat.dom.apron&&stat.dom.terms>=78&&stat.dom.doors===82&&stat.dom.views>=33);
        await evaluate("document.querySelector('[data-environment=hangar]').click()");
        await delay(1200);await shot('hangar-web');
        await evaluate("document.querySelector('[data-environment=apron]').click()");
        await delay(620);await shot('apron-web');
        await evaluate("document.querySelector('[data-environment=studio]').click();document.querySelector('[data-overlay=zones]').click()");
        await shot('zones-web');
        assert.ok(await evaluate("document.querySelectorAll('#course-map span:not([hidden])').length>0"));
      }else{
        await tap('#next');
        assert.ok((await evaluate("document.querySelector('#status').textContent")).length>0);
      }
    }else{await delay(600);await shot(i?'engine-offline':'airframe-offline');}
    const error=await evaluate("document.querySelector('.webgl-unavailable:not([hidden])')?.textContent||''");
    assert.equal(error,'');
    if(local)assert.deepEqual(stat.http,[]);
    else assert.ok(stat.http.includes('/manifest.json')&&stat.http.includes('/'+report.packs.find(p=>p.key===keys[i]).path));
    assert.deepEqual(stat.errors,[]);
  } catch(e){stat.errors.push(String(e.message));report.errors.push(pages[i]+' '+(local?'offline':'web')+' '+e.message);}
  finally{sessions.delete(sessionId);await send('Target.closeTarget',{targetId});}
}
async function main(suite){
  staticChecks();
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  origin='http://127.0.0.1:'+server.address().port;
  for(const p of report.packs){
    const response=await fetch(origin+'/'+p.path);assert.equal(response.status,200);
    assert.equal(response.headers.get('content-encoding'),null);assert.match(response.headers.get('cache-control'),/immutable/);
    assert.equal(sha(Buffer.from(await response.arrayBuffer())),sha(reader(p.path)));
  }
  profile=fs.mkdtempSync(path.join(os.tmpdir(),'ng-server17-'));
  const binary=process.env.NG_VERIFY_BROWSER||path.join(process.env['ProgramFiles(x86)']||process.env.ProgramFiles,'Microsoft/Edge/Application/msedge.exe');
  const backend=suite&&process.platform==='win32'&&!process.env.NG_VERIFY_SOFTWARE?['--use-angle=d3d11']:['--use-angle=swiftshader','--enable-unsafe-swiftshader'];
  child=spawn(binary,['--headless=new','--no-first-run','--disable-extensions','--disable-sync','--disable-background-networking','--disable-component-update','--no-proxy-server',...backend,'--hide-scrollbars','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile],{windowsHide:true,stdio:'ignore'});
  child.on('error',e=>closed(e));
  socket=await require('../tools/cdp-loopback.cjs')(profile,event,closed);
  for(const local of suite?[true]:[false,true])for(let i=0;i<2;i++)await page(i,local,suite);
  assert.equal(read('release-id.txt').toString().trim(),releaseId,'candidate changed while testing');
}
async function run(suite){
  const name=suite?.name==='access21'?'access21':suite?.name==='openings18'?'openings18':suite?.name==='cut17'?'cut17':suite?'behavior17':'server17';
  images=path.join(out,name);fs.mkdirSync(images,{recursive:true});
  await main(suite).catch(e=>report.errors.push(String(e.message))).finally(async()=>{
  if(socket?.readyState===1){await send('Browser.close').catch(()=>{});socket.close();}else child?.kill();
  server.closeAllConnections();server.close();
  if(profile&&path.dirname(profile)===path.resolve(os.tmpdir())&&path.basename(profile).startsWith('ng-server17-')){
     // The browser acknowledges Browser.close before its GPU subprocess has
     // released the profile on Windows. A delayed OS lock must not hide the
     // actual diagnostics or leave the evidence from the previous build.
     await delay(600);
     try{fs.rmSync(profile,{force:true,recursive:true,maxRetries:6,retryDelay:200});}
     catch(error){report.cleanupWarning=error.code;console.warn('Temporary profile still locked:',error.code);}
  }
  const strip=value=>value.replaceAll(root,'<root>').replaceAll(pathToFileURL(root).href,'<root>');
  report.ok=!report.errors.length&&report.tests.length===(suite?2:4);
  fs.writeFileSync(path.join(out,name+'.json'),strip(JSON.stringify(report,null,2)));
  console.log(JSON.stringify({releaseId,ok:report.ok,errors:report.errors,pages:report.pages}));
  if(!report.ok)process.exitCode=1;
  });
}
module.exports=run;
if(require.main===module)run();
