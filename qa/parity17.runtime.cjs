'use strict';
// Inspect the final application at the Worker / WebGL boundary, in an offline browser.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const delay=require('node:timers/promises').setTimeout;
const root=path.resolve(__dirname,'..');
const dir=path.join(root,'第十七阶段验收','parity17'),cache=path.join(root,'.stage17-qa','parity17');
for(const d of [dir,cache])fs.mkdirSync(d,{recursive:true});

const candidate=path.resolve(process.env.AIRFRAME_CANDIDATE || path.join(root,'target','candidate'));
const file=path.join(candidate,'737-800 三维研习室.html');
const manifest=JSON.parse(fs.readFileSync(path.join(candidate,'dist-web','manifest.json')));
const sha=x=>createHash('sha256').update(x).digest('hex');
const lod=manifest.assets.lod || manifest.packs.lod;
const packed=fs.readFileSync(path.join(candidate,'dist-web',lod.path));
assert.equal(sha(packed),lod.sha256);
const wasmSHA=sha(require('node:zlib').gunzipSync(packed));
const differential=JSON.parse(fs.readFileSync(path.join(dir,'worker.json')));
assert.equal(wasmSHA,differential.wasmSHA,'Frozen traffic must be replayed on same kernel');
const profile=fs.mkdtempSync(path.join(cache,'edge-'));
const binary=process.env.NG_VERIFY_BROWSER||path.join(process.env['ProgramFiles(x86)']||process.env.ProgramFiles,'Microsoft/Edge/Application/msedge.exe');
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
 const evidence={packets:[],uploads:0,reducedDraws:0,frames:0,errors:[],started:0,last:0};
 const wrapped=new WeakSet(),views=new WeakSet();
 const post=Worker.prototype.postMessage;
 const pending=new Map(),verify=new Map();
 const header=data=>data instanceof ArrayBuffer&&data.byteLength>=36&&new DataView(data).getUint32(0)===0x4e474a42;
 const key=base=>Array.from(new Uint32Array(base,8,5)).join('-');
 const checksum=array=>{
    let hash=0;
    for(const i of array) hash=(Math.imul(hash,16777619)^i)>>>0;
    return array.length+':'+hash;
 };
 Worker.prototype.postMessage=function(data,...args){
    if(header(data)){
        const start=performance.now();
        if(!evidence.started)evidence.started=start;
        const view=new DataView(data), count=view.getUint32(40,true), vertices=view.getUint32(36,true);
        const rec={key:key(data),source:count,vertices,startMs:start-evidence.started};
        evidence.packets.push(rec);pending.set(rec.key,rec);
        if(!wrapped.has(this)){
            wrapped.add(this);
            this.addEventListener('message',({data:d})=>{
                if(!header(d)){evidence.errors.push('missing reply header');return;}
                const view=new DataView(d),id=key(d),rec=pending.get(id);
                if(!rec){evidence.errors.push('missing ticket '+id);return;}
                pending.delete(id);evidence.last=performance.now();
                rec.elapsedMs=evidence.last-evidence.started-rec.startMs;
                rec.status=view.getUint32(28,true);
                if(rec.status===0){
                    rec.error=view.getFloat64(36,true);rec.indexCount=view.getUint32(44,true);
                    const idx=new Uint32Array(d,52,rec.indexCount);
                    if(idx.some(x=>x>=rec.vertices))evidence.errors.push('out of range');
                    const id=checksum(idx);
                    if(!verify.has(id)) verify.set(id,[]);
                    verify.get(id).push(rec);
                }else if(rec.status!==1)evidence.errors.push('Worker error '+rec.status);
            });
        }
    }
    return post.call(this,data,...args);
 };
 const gl=WebGL2RenderingContext.prototype;
 const data=gl.bufferData,draw=gl.drawElements,bind=gl.bindBuffer,bindArray=gl.bindVertexArray,clear=gl.clear;
 let vao;
 gl.bindVertexArray=function(v){vao=v;return bindArray.apply(this,arguments)};
 gl.clear=function(){evidence.frames++;return clear.apply(this,arguments)};
 gl.bufferData=function(kind,bytes,...rest){
    const result=data.call(this,kind,bytes,...rest);
    if(kind===this.ELEMENT_ARRAY_BUFFER&&ArrayBuffer.isView(bytes)&&verify.size){
        const index=Array.from(verify.keys()).find(k=>+k.split(':')[0]*2===bytes.byteLength||+k.split(':')[0]*4===bytes.byteLength);
        if(index){
          const num=+index.split(':')[0],type=num*2===bytes.byteLength?Uint16Array:Uint32Array;
          const hash=checksum(new type(bytes.buffer,bytes.byteOffset,num));
          const arr=verify.get(hash);
          if(arr?.length&&vao){
             const rec=arr.shift();rec.uploaded=true;views.add(vao);evidence.uploads++;if(!arr.length)verify.delete(hash);
          }
        }
    }
    return result;
 };
 gl.drawElements=function(){if(views.has(vao))evidence.reducedDraws++;return draw.apply(this,arguments)};
 window.workerProof=evidence;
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

 const begin=Date.now();
 while(Date.now()-begin<75000){
   const ready=await run('!!window.workerProof?.last&&performance.now()-window.workerProof.last>1250&&workerProof.packets.every(x=>x.status!=null)');
   if(ready)break;await delay(150);
 }
 const proof=await run('window.workerProof');
 assert(proof?.packets.length>0,'No production Worker tasks');
 const after=proof.frames;
 await delay(900);
 proof.quietFrames=await run('workerProof.frames')-after;
 const result={releaseId:manifest.releaseId,wasmSHA,htmlSHA:sha(fs.readFileSync(file)),stack,
   submitted:proof.packets.length,reduced:proof.packets.filter(r=>r.status===0).length,
   unchanged:proof.packets.filter(r=>r.status===1).length,errors:[...proof.errors,...errors],uploads:proof.uploads,
   reducedDraws:proof.reducedDraws,framesAfterIdle:proof.quietFrames,settledMs:proof.last-proof.started};
 console.log(result);
 fs.writeFileSync(path.join(dir,'runtime-'+stack+'.json'),JSON.stringify({...result,packets:proof.packets},null,2)+'\n');
 assert.deepEqual(result.errors,[]);
 assert.equal(result.submitted,result.reduced+result.unchanged);
 assert.equal(result.reduced,result.uploads);
 assert(result.reducedDraws>0,'Reduced element buffers must actually render');
 assert.equal(result.framesAfterIdle,0);
}
const watchdog=setTimeout(()=>{browser.kill();close(Error('Parity probe timed out'));process.exitCode=1},180000);
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 clearTimeout(watchdog);
 if(socket?.readyState===1){sessionId=undefined;await send('Browser.close').catch(()=>{});socket.close();}else browser.kill();
 await delay(550);
 if(path.dirname(profile)===cache&&/^edge-[A-Za-z0-9]{6}$/.test(path.basename(profile)))fs.rmSync(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200});
});
