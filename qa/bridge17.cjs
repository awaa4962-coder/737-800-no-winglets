'use strict';
// Offline fault injection. Production entries remain read-only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const delay=require('node:timers/promises').setTimeout;
const root=path.resolve(__dirname,'..');
const dir=path.join(root,'第十七阶段验收','bridge17'),cache=fs.realpathSync(require('node:os').tmpdir());
fs.mkdirSync(dir,{recursive:true});

const candidate=path.resolve(process.env.AIRFRAME_CANDIDATE || path.join(root,'target','candidate'));
const files=['737-800 三维研习室.html','CFM56-7B 发动机剖视.html'].map(f=>path.join(candidate,f));
const manifest=JSON.parse(fs.readFileSync(path.join(candidate,'dist-web','manifest.json')));
const sha=x=>createHash('sha256').update(x).digest('hex');
const profile=fs.mkdtempSync(path.join(cache,'ng-bridge17-')),identity=fs.lstatSync(profile);
const binary=process.env.NG_VERIFY_BROWSER||path.join(process.env['ProgramFiles(x86)']||process.env.ProgramFiles,'Microsoft/Edge/Application/msedge.exe');
const stack=process.env.NG_VERIFY_ANGLE||'d3d11';
const browser=spawn(binary,['--headless=new','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-sync','--disable-component-update','--no-proxy-server','--use-angle='+stack,stack==='swiftshader'?'--enable-unsafe-swiftshader':'--disable-software-rasterizer','--hide-scrollbars','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile],{windowsHide:true,stdio:'ignore'});
let closed=false,serial=0,sessionId,socket;
const waiting=new Map(),errors=[];
function handle(m){
 if(m.id){const cb=waiting.get(m.id);if(!cb)return;waiting.delete(m.id);if(m.error)cb.reject(Error(m.error.message));else cb.resolve(m.result);return;}
 if(m.sessionId!==sessionId)return;
 if(m.method==='Runtime.exceptionThrown'||(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error'))errors.push(m.method);
 if(m.method==='Network.requestWillBeSent'&&/^https?:/i.test(m.params.request.url))errors.push('external request');
}
const close=e=>{closed=true;for(const cb of waiting.values())cb.reject(e);waiting.clear();};
browser.on('error',close);
const send=(method,params={})=>new Promise((resolve,reject)=>{
 if(closed||socket?.readyState!==1)return reject(Error('Disconnected before '+method));
 const id=++serial;waiting.set(id,{resolve,reject});
 socket.send(JSON.stringify({method,params,id,sessionId}));
});
const run=async expression=>{
 const reply=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});

 if(reply.exceptionDetails)throw Error(reply.exceptionDetails.exception?.description||reply.exceptionDetails.text);
 return reply.result.value;
};

const report={releaseId:manifest.releaseId,offlineHashes:files.map(f=>sha(fs.readFileSync(f))),stack,errors,cases:[],ok:false};
const expectations=[
 ['wasm-off',/WebAssembly/],['webgl-off',/WebGL2/],['gzip-off',/gzip/],
 ['corrupt',/资源校验失败/],['truncated',/资源大小不匹配/],
 ['abi',/接口不完整.*start/],['abi-version',/接口版本不匹配/],
 ['grow',null],['worker',null]
];
function mount(test){
 const p=window.bridgeProof={draws:0,workers:0,altered:0,instances:0};
 const proto=WebGL2RenderingContext.prototype;
 const draw=proto.drawElements;
 proto.drawElements=function(){
    p.draws++;p.gl=this;return draw.apply(this,arguments);
 };
 if(test==='wasm-off'){window.WebAssembly=undefined;return}
 if(test==='gzip-off'){window.DecompressionStream=undefined;return}
 if(test==='webgl-off'){
   const real=HTMLCanvasElement.prototype.getContext;
   HTMLCanvasElement.prototype.getContext=function(type,...args){
     return type==='webgl2'?null:real.call(this,type,...args);
   };
   return;
 }
 if(test==='corrupt'||test==='truncated'){
   const atob=window.atob;
   window.atob=function(b){
     const x=atob.call(this,b);
     if(p.altered||x.length<16)return x;
     p.altered++;
     if(test==='truncated')return x.slice(0,-1);
     return x.slice(0,8)+String.fromCharCode(x.charCodeAt(8)^1)+x.slice(9);
   };
 }
 if(test==='worker')window.Worker=class{ constructor(){p.workers++;throw Error('Worker unavailable')} };
 const real=WebAssembly.instantiate;
 WebAssembly.instantiate=async function(...args){
    const out=await real.apply(this,args);
    if(!out.instance||p.instances++)return out;
    const api=out.instance.exports;
    if(test==='abi'||test==='abi-version'){
      const exports={...api};
      if(test==='abi')delete exports.start;
      else exports.abi_version=()=>-1;
      p.altered++;
      return {module:out.module,instance:{exports}};
    }
    p.grow=()=>{
      const old=api.memory.buffer;
      const bytes=old.byteLength;
      api.memory.grow(1);
      return {bytes,after:api.memory.buffer.byteLength,detached:old.byteLength===0};
    };
    return out;
 };
}
function state(){
 const p=window.bridgeProof;
 if(!p)return null;
 const el=document.querySelector('[role="alert"]:not([hidden])');
 return {draws:p.draws,instances:p.instances,workers:p.workers,altered:p.altered,loading:!document.querySelector('#load')?.hidden,
   alert:el?.textContent?.trim()||'',gl:p.gl?.getError()};
}
async function scenario(index,test,pattern){
 const {targetId}=await send('Target.createTarget',{url:'about:blank'});
 ({sessionId}=await send('Target.attachToTarget',{targetId,flatten:true}));
 const record={index,test,pass:false};report.cases.push(record);
 try{
   for(const method of ['Page.enable','Runtime.enable','Network.enable','Page.bringToFront'])await send(method);
   await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
   await send('Emulation.setDeviceMetricsOverride',{width:900,height:670,deviceScaleFactor:1,mobile:false});
   await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+mount.toString()+')('+JSON.stringify(test)+')'});
   await send('Page.navigate',{url:pathToFileURL(files[index]).href});
   const check=async condition=>{
      const deadline=Date.now()+14000;
      while(Date.now()<deadline){
        const s=await run('('+state.toString()+')()');
        if(s&&(s.alert||condition(s)))return s;
        await delay(120);
      }
      throw Error('No expected state for '+test);
   };
   const first=record.first=await check(s=>!s.loading&&s.draws>0&&(test!=='worker'||s.workers));
   assert(!first.loading,'loading mask still visible');
   if(pattern){
     assert.match(first.alert,pattern);
     assert.equal(first.draws,0);
     assert.equal(first.instances,test.startsWith('abi')?1:0);
     if(['corrupt','truncated','abi','abi-version'].includes(test))assert.equal(first.altered,1);
   }else{
     assert.equal(first.alert,'');assert.equal(first.gl,0);
     assert.equal(first.instances,1);assert(first.draws>0);
     if(test==='grow'){
       const m=record.memory=await run('bridgeProof.grow()');
       assert.equal(m.after-m.bytes,65536);assert(m.detached);
     }else assert(first.workers>0);
     await send('Emulation.setDeviceMetricsOverride',{width:930,height:685,deviceScaleFactor:1,mobile:false});
     await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:245,y:260,deltaY:-126,deltaX:0});
     await delay(550);
     const later=record.later=await check(s=>s.draws>first.draws);
     assert.equal(later.alert,'');assert.equal(later.gl,0);assert(later.draws>first.draws);
     const image=Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64');
     assert(image.length>12000);
     record.image={file:index+'-'+test+'.png',sha256:sha(image)};
     fs.writeFileSync(path.join(dir,record.image.file),image);
   }
   record.pass=true;
 }catch(e){record.failure=e.message;errors.push(index+' '+test+' '+e.message)}
 finally{
   sessionId=undefined;
   await send('Target.closeTarget',{targetId});
   console.log(index,test,record.pass?'pass':record.failure);
 }
}
const watchdog=setTimeout(()=>{browser.kill();close(Error('Bridge run timeout'));process.exitCode=1},140000);
async function main(){
 socket=await require('../tools/cdp-loopback.cjs')(profile,handle,close);
 for(const i of [0,1])for(const [test,match] of expectations){
    // The engine entry has no Worker-dependent jobs.
    if(i===1&&test==='worker')continue;
    await scenario(i,test,match);
 }
 assert.deepEqual(report.offlineHashes,files.map(f=>sha(fs.readFileSync(f))));
 assert.equal(report.cases.length,17);
 report.ok=errors.length===0&&report.cases.every(x=>x.pass);
 if(!report.ok)process.exitCode=1;
}
main().catch(e=>{errors.push(e.message);process.exitCode=1;console.error(e)}).finally(async()=>{
 clearTimeout(watchdog);
 fs.writeFileSync(path.join(dir,'..','bridge17.json'),JSON.stringify(report,null,2)+'\n');
 if(!closed&&socket?.readyState===1){sessionId=undefined;await send('Browser.close').catch(()=>{});socket.close();}
 else browser.kill();
 await delay(720);
 const final=fs.lstatSync(profile);
 if(path.dirname(profile)===cache&&/^ng-bridge17-[A-Za-z0-9]{6}$/.test(path.basename(profile))&&
  !final.isSymbolicLink()&&final.dev===identity.dev&&final.ino===identity.ino){
  fs.rmSync(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200});
 }
});
