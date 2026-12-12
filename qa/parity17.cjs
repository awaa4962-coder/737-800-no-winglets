'use strict';
// Replay frozen batch traffic through a dedicated browser Worker. This is
// differential kernel evidence, separate from end-to-end product coverage.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const delay=require('node:timers/promises').setTimeout;
const root=path.resolve(__dirname,'..'),commit='e7238386a681e2c6022bc2b2b1481d8e83970adf';
const dir=path.join(root,'第十七阶段验收','parity17'),cache=path.join(root,'.stage17-qa','parity17');
for(const d of [dir,cache])fs.mkdirSync(d,{recursive:true});
const old=path.join(root,'.stage17-qa','frozen','737-800','第十六阶段验收');
const reference=JSON.parse(fs.readFileSync(path.join(old,'kernel16','kernel16.json')));
const file=path.join(old,'可选内核','737-800 三维研习室 Rust.html');
const sha=x=>createHash('sha256').update(x).digest('hex');
const frozenSHA=sha(fs.readFileSync(file));
assert.equal(frozenSHA,'2c35f6a6a1c7a758f6d61e4a21e77accbf22fb3b31f0075dee0bc984e16323c6');
const wasm=fs.readFileSync(process.argv[2]||path.join(root,'target','a01','wasm32-unknown-unknown','release','lod.wasm'));
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(wasm)),[]);
const source=name=>execFileSync('git',['show',commit+':'+name],{cwd:root});
const oracle=source('dist/workers/batch-lod.js'),fixtureSource=source('rust/geometry-kernel/tests/differential.cjs').toString();
const fixture=fixtureSource.slice(fixtureSource.indexOf('function fixture('),fixtureSource.indexOf('async function main('));
assert(fixture.startsWith('function fixture('));
const profile=fs.mkdtempSync(path.join(cache,'edge-'));
const binary=process.env.NG_VERIFY_BROWSER||path.join(process.env['ProgramFiles(x86)']||process.env.ProgramFiles,'Microsoft/Edge/Application/msedge.exe');
// Frozen SwiftShader intentionally schedules zero LOD jobs. Use hardware
// without overriding the old renderer's spatial/geometry policy.
const stack=process.env.NG_VERIFY_ANGLE||'d3d11';
const browser=spawn(binary,['--headless=new','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-sync','--disable-component-update','--no-proxy-server','--use-angle='+stack,stack==='swiftshader'?'--enable-unsafe-swiftshader':'--disable-software-rasterizer','--hide-scrollbars','--disable-background-timer-throttling','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile],{windowsHide:true,stdio:'ignore'});
let socket,serial=0,sessionId;
const waiting=new Map(),errors=[];
function handle(m){
 if(m.id){const cb=waiting.get(m.id);if(!cb)return;waiting.delete(m.id);if(m.error)cb.reject(Error(m.error.message));else cb.resolve(m.result);return;}
 if(m.sessionId!==sessionId)return;
 if(m.method==='Runtime.exceptionThrown'||(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error'))errors.push(m.method);
 if(m.method==='Network.requestWillBeSent'&&/^https?:/i.test(m.params.request.url))errors.push('external request');
}
const close=e=>{for(const cb of waiting.values())cb.reject(e);waiting.clear();};
const send=(method,params={})=>new Promise((resolve,reject)=>{
 const id=++serial;waiting.set(id,{resolve,reject});socket.send(JSON.stringify({method,params,id,sessionId}));
});
const run=async expression=>{
 const reply=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
 if(reply.exceptionDetails)throw Error(reply.exceptionDetails.exception?.description||reply.exceptionDetails.text);
 return reply.result.value;
};
function intercept(){
 const original=Worker.prototype.postMessage;
 window.captured=[];
 Worker.prototype.postMessage=function(data,...args){
 if(data?.kind==='batchLOD')captured.push(data.input);
 return original.call(this,data,...args);
 };
 window.__NG_VERIFY__=true;
}
async function capture(){
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 for(let i=0;i<1000&&window.studyModules?.warm?.status!=='complete';i++)await wait(100);
 if(window.studyModules?.warm?.status!=='complete')throw Error('No warm baseline');
 const app=window.__NG_TEST_APP__;await app.batches.whenSettled();
 const counts=[captured.length];
 for(const id of ['radome','door-l1','cargo-forward']){
 await app.panels.set(id,true,true);app.invalidate();await new Promise(requestAnimationFrame);
 await app.batches.whenSettled();counts.push(captured.length);
 }
 const gl=document.querySelector('canvas').getContext('webgl2');
 return {counts,gl:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL||gl.RENDERER),
 largest:captured.map(a=>a.indices.length).sort((a,b)=>b-a).slice(0,10)};
}
function worker(){
 let wasm,oracle;
 onmessage=async({data})=>{
 try{
 if(data.wasm){
 wasm=await WebAssembly.compile(Uint8Array.from(atob(data.wasm),c=>c.charCodeAt(0)));
 oracle=await import('data:text/javascript;base64,'+data.oracle);
 postMessage({ready:true});return;
 }
 const {input}=data;
 const start=performance.now(),js=oracle.reduceBucket({...input,wasm:null}),mid=performance.now();
 const result=oracle.reduceBucket({...input,wasm}),end=performance.now();
 if(!result.arenaBytes||result.kernelFailed)throw Error('Wasm unavailable or JS fallback');
 const delta=Math.abs((result.error||0)-(js.error||0));
 if(!Number.isFinite(delta)||delta>=1e-14)throw Error('Unexpected error estimate');
 for(const key of ['indices','bounds','ranges']){
 const a=js[key],b=result[key];
 if(a?.constructor!==b?.constructor||a?.length!==b?.length)throw Error('Typed array layout '+key);
 if(a)for(let j=0;j<a.length;j++)if(!Object.is(a[j],b[j]))throw Error(key+' differs at '+j);
 }
 const {positions,normals,uv,color,indices,slots,segments}=input;
 const words=typed=>new Uint32Array(typed.buffer,typed.byteOffset,typed.length);
 const src=[positions,normals,uv,color].filter(Boolean).map(words);
 src.push(Uint32Array.from(indices),Uint32Array.from(slots.flatMap(s=>[s.start,s.end])),segments);
 const extra=js.indices?[Uint32Array.from(js.indices),words(js.bounds),js.ranges]:[];
 const dimensions=[positions.length/3,indices.length,slots.length,segments.length/2,(normals?1:0)|(uv?2:0)|(color?4:0),input.colorSize||0,src.reduce((s,a)=>s+a.length,0),js.indices?js.indices.length:0xffffffff];
 const block=new Uint32Array(10+src.concat(extra).reduce((s,a)=>s+a.length,0));
 block.set(dimensions);
 new Float64Array(block.buffer,32,1)[0]=js.error||0;
 let o=10;for(const arr of src.concat(extra)){block.set(arr,o);o+=arr.length;}
 const bytes=new Uint8Array(block.buffer);let binary='';
 for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 postMessage({jsMs:mid-start,wasmMs:end-mid,error:js.error??null,delta,dimensions,
 indexBytes:indices.BYTES_PER_ELEMENT,bytes:btoa(binary)});
 }catch(e){postMessage({failure:e.message});}
 };
}
async function replay(url,wasm,oracle){
 const worker=new Worker(url);
 const ask=data=>new Promise((resolve,reject)=>{
 worker.onmessage=e=>e.data.failure?reject(Error(e.data.failure)):resolve(e.data);
 worker.onerror=e=>reject(Error(e.message));worker.postMessage(data);
 });
 await ask({wasm,oracle});
 window.testCase=async i=>{
 let input=i<115?captured[i]:fixture((i-115)>>3,(i-115)&7);
 const begin=performance.now(),res=await ask({input:{...input,wasm:null,url:null}});
 res.workerTotalMs=performance.now()-begin;
 return res;
 };
}
async function main(){
 socket=await require('../tools/cdp-loopback.cjs')(profile,handle,close);
 const {targetId}=await send('Target.createTarget',{url:'about:blank'});
 ({sessionId}=await send('Target.attachToTarget',{targetId,flatten:true}));
 for(const method of ['Page.enable','Runtime.enable','Network.enable','Page.bringToFront'])await send(method);
 await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+intercept.toString()+')()'});
 await send('Page.navigate',{url:pathToFileURL(file).href+'?environment=studio&livery=plain'});
 for(let i=0;i<300&&!await run('!!window.captured');i++)await delay(60);
 const history=await run('('+capture.toString()+')()');console.log(history);
 assert.deepEqual(history.counts,[100,107,114,115]);
 assert.deepEqual(history.largest,reference.largestIndices);
 const boot='URL.createObjectURL(new Blob(['+JSON.stringify('('+worker.toString()+')()')+'],{type:"text/javascript"}))';
 await run(fixture+'\n('+replay.toString()+')('+boot+',"'+wasm.toString('base64')+'","'+oracle.toString('base64')+'")');
 const cases=[],packets=[];
 for(let i=0;i<339;i++){
 const {bytes,...stats}=await run('testCase('+i+')');
 const block=Buffer.from(bytes,'base64'),[n,count,slots,segs,flags,colors,inputWords,out]=stats.dimensions;
 const at=(10+inputWords)*4,reduced=out!==0xffffffff;
 const indices=reduced?out:0,boxes=reduced?segs*6:0;
 assert.equal(block.length,at+4*(indices+boxes+(reduced?2*segs:0)));
 const record={case:i<115?'batch-'+i:'fixture-'+((i-115)>>3)+'-'+((i-115)&7),...stats};
 delete record.dimensions;
 Object.assign(record,{n,count,slots,segs,flags,colors,retained:!reduced,indexCount:reduced?indices:count,
 input:sha(block.subarray(0,at)),indices:reduced?sha(block.subarray(at,at+4*indices)):null,
 aabb:reduced?sha(block.subarray(at+4*indices,at+4*(indices+boxes))):null,
 ranges:reduced?sha(block.subarray(at+4*(indices+boxes))):null});
 cases.push(record);packets.push(block);
 }
 const actual=cases.slice(0,115),synthetic=cases.slice(115);
 const summary=rows=>({n:rows.length,reduced:rows.filter(c=>!c.retained).length,maxErrorDelta:Math.max(...rows.map(c=>c.delta))});
 const report={commit,frozenSHA,oracleSHA:sha(oracle),fixtureSHA:sha(fixture),wasmSHA:sha(wasm),wasmBytes:wasm.length,
 scope:'Frozen production traffic replay in a dedicated Worker, not a runtime dispatch assertion.',
 history,production:summary(actual),synthetic:summary(synthetic),errors,cases};
 assert.equal(report.production.reduced,reference.reduced);assert.equal(report.synthetic.reduced,147);
 assert.deepEqual(errors,[]);
 const packet=Buffer.concat(packets);report.packetSHA=sha(packet);
 fs.writeFileSync(path.join(cache,'packets.bin'),packet);
 fs.writeFileSync(path.join(dir,'worker.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({production:report.production,synthetic:report.synthetic,wasmSHA:report.wasmSHA,packetSHA:report.packetSHA}));
}
const watchdog=setTimeout(()=>{browser.kill();close(Error('Parity probe timed out'));process.exitCode=1},180000);
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 clearTimeout(watchdog);
 if(socket?.readyState===1){sessionId=undefined;await send('Browser.close').catch(()=>{});socket.close();}else browser.kill();
 await delay(550);
 if(path.dirname(profile)===cache&&/^edge-[A-Za-z0-9]{6}$/.test(path.basename(profile)))fs.rmSync(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200});
});
