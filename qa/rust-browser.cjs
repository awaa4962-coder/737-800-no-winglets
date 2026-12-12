'use strict';
// Evidence from a real WebGL2 context. No assumptions about the scene library.
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {spawn}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const delay=require('node:timers/promises').setTimeout;
const root=path.resolve(__dirname,'..'), candidate=path.join(root,'target','candidate');
const stack=process.env.NG_VERIFY_ANGLE||'swiftshader';
const perf=process.env.NG_PERF==='1';
const dir=path.join(root,'第十七阶段验收',stack);
fs.mkdirSync(dir,{recursive:true});
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'rust-airframe-'));
const binary=process.env.NG_VERIFY_BROWSER||path.join(process.env['ProgramFiles(x86)']||process.env.ProgramFiles,'Microsoft/Edge/Application/msedge.exe');
const browser=spawn(binary,['--headless=new','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-sync','--disable-component-update','--no-proxy-server','--use-angle='+stack,stack==='swiftshader'?'--enable-unsafe-swiftshader':'--disable-software-rasterizer','--hide-scrollbars','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile],{windowsHide:true,stdio:['ignore','ignore','ignore']});
let socket,serial=0;
const waiting=new Map(),records=new Map();
function handle(msg){
   if(msg.id){const p=waiting.get(msg.id); if(!p)return;waiting.delete(msg.id);msg.error?p.reject(new Error(msg.error.message)):p.resolve(msg.result);return;}
   const r=records.get(msg.sessionId);if(!r)return;
   const d=msg.params;
   if(msg.method==='Runtime.exceptionThrown')r.errors.push(d.exceptionDetails.exception?.description||d.exceptionDetails.text);
   if(msg.method==='Runtime.consoleAPICalled'&&d.type==='error')r.errors.push(d.args.map(a=>a.value??a.description).join(' '));
   if(msg.method==='Network.requestWillBeSent'&&/^https?:/i.test(d.request.url))r.requests.push(new URL(d.request.url).pathname);
   if(msg.method==='Network.loadingFailed')r.failed.push(d.errorText);
}
function send(method,params={},sessionId){
 return new Promise((resolve,reject)=>{waiting.set(++serial,{resolve,reject});socket.send(JSON.stringify({method,params,sessionId,id:serial}));});
}
const closed=e=>{for(const p of waiting.values())p.reject(e);waiting.clear();};
const watchdog=setTimeout(()=>{browser.kill();process.exitCode=2;},300000);
function observe(){
 let current=null;
 const raf=requestAnimationFrame.bind(window);
 const trace=window.trace=[];
 const snap=()=>({t:performance.now(),draws:info.frames,uploads:info.uploads,programs:info.programs,textureUploads:info.textureUploads});
 window.markAction=(id,v)=>{current={id,v,start:snap(),frames:[]};trace.push(current)};
 window.endAction=()=>{current.dispatched=snap()};
 window.requestAnimationFrame=fn=>raf(t=>{
    const s=current&&snap();
    const result=fn(t);
    if(s && info.frames!==s.draws && current.frames.length<1000)current.frames.push({...snap(),cpu:performance.now()-s.t});
    return result;
 });
 const proto=WebGL2RenderingContext.prototype;
 let framebuffer=null, bound=null;
 const bind=proto.bindFramebuffer;
 proto.bindFramebuffer=function(target,b){if(target!==this.READ_FRAMEBUFFER)framebuffer=b;return bind.apply(this,arguments)};
 const refs=new Map(),buffers=new Map();
 function sum(m){let n=0;for(const v of m.values())n+=v;return n}
 const before=new Map();
 for(const op of ['createBuffer','bufferData','bindBuffer','deleteBuffer','texStorage2D','deleteTexture','bindTexture','texImage2D','texSubImage2D']){
     const fn=proto[op];
     proto[op]=function(...args){
        const result=fn.apply(this,args);
        if(op==='createBuffer')buffers.set(result,0);
        if(op==='bindBuffer')before.set(args[0],args[1]);
        if(op==='bufferData'){buffers.set(before.get(args[0]),args[1]?.byteLength??args[1]);info.uploads++;}
        if(op==='deleteBuffer')buffers.delete(args[0]);
        if(op==='bindTexture'&&args[0]===this.TEXTURE_2D)bound=args[1];
        if(op==='texStorage2D'&&bound){refs.set(bound,4*args[3]*args[4]);info.peak=Math.max(sum(refs),info.peak);}
        if(op==='texImage2D'&&args[1]===0&&bound){
           const w=args.length===6?args[5].width:args[3],h=args.length===6?args[5].height:args[4];
           if(args[2]!==this.DEPTH_COMPONENT24&&args[2]!==this.DEPTH_COMPONENT16)refs.set(bound,w*h*(args[2]===this.RGBA16F?8:4));
           info.peak=Math.max(sum(refs),info.peak);
        }
        if(op==='deleteTexture')refs.delete(args[0]);
        if(op.startsWith('tex')&&op.endsWith('Image2D'))info.textureUploads++;
        return result;
     };
 }
 window.glStats=()=>({frame:info.frames,calls:info.calls,tris:info.tris,programs:info.programs,uploads:info.uploads,textureUploads:info.textureUploads,
    buffers:buffers.size,bytes:sum(buffers),textures:[...refs.values()],errors:info.errors});
 const info=window.actualGL={frames:0,peak:0,textureUploads:0,uploads:0,calls:0,tris:0,programs:0,framesDrawn:[],errors:[],wasm:0};
 for(const op of ['compileShader','linkProgram','drawElements','drawElementsInstanced','drawArrays','drawArraysInstanced','clear']){
   const fn=proto[op]; if(!fn) continue;
   proto[op]=function(...args){
     const r=fn.apply(this,args);
     if(op==='compileShader'&&!this.getShaderParameter(args[0],this.COMPILE_STATUS))info.errors.push(this.getShaderInfoLog(args[0]));
     if(op==='linkProgram'){info.programs++;if(!this.getProgramParameter(args[0],this.LINK_STATUS))info.errors.push(this.getProgramInfoLog(args[0]));}
     if(op==='clear' && (args[0]&this.COLOR_BUFFER_BIT)){
       if(info.calls)info.framesDrawn.push([info.calls,info.tris]);
       info.frames++;info.calls=0;info.tris=0;
     }
     if(op.startsWith('draw')&&framebuffer===null){
       info.calls++;if(args[0]===this.TRIANGLES)info.tris+=(op.startsWith('drawElements')?args[1]:args[2])*(op.endsWith('Instanced')?args.at(-1):1)/3;
     }
     return r;
   };
 }
 const instantiate=WebAssembly.instantiate;
 WebAssembly.instantiate=function(...args){info.wasm++;return instantiate.call(this,...args)};
}
function profileOnly(){
 window.rafCount=0;
 const nativeRAF=window.requestAnimationFrame.bind(window);
 window.requestAnimationFrame=cb=>nativeRAF(time=>{window.rafCount++;cb(time)});
 const orig=WebAssembly.instantiate;
 WebAssembly.instantiate=async function(...args){
    const result=await orig.apply(this,args);
    const api=(result.instance||result).exports;
    if(!api.frame)return result;
    const gl=document.getElementById('model').getContext('webgl2');
    const readback=new Uint8Array(4);
    window.bench=()=>{
       const start=[],submit=[],read=[];
       for(let i=0;i<9;i++){
          const t0=performance.now();api.frame(t0);const t1=performance.now();
          gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,readback);
          const t2=performance.now();
          if(i>=2){start.push(t2-t0);submit.push(t1-t0);read.push(t2-t1);}
       }
       return {medianMs:start.slice().sort((a,b)=>a-b)[3],samplesMs:start,submitMs:submit,readbackMs:read,width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL||gl.RENDERER),error:gl.getError()};
    };
    return result;
 };
}
async function run(file,name,online=false){
 const {targetId}=await send('Target.createTarget',{url:'about:blank'});
 const {sessionId:s}=await send('Target.attachToTarget',{targetId,flatten:true});
 const call=(method,params)=>send(method,params,s);
 const val=async expression=>{let v=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(v.exceptionDetails)throw Error(v.exceptionDetails.exception?.description||v.exceptionDetails.text);return v.result.value};
 const stat={name,requests:[],failed:[],errors:[]};records.set(s,stat);
 for(const method of ['Page.enable','Runtime.enable','Network.enable'])await call(method);
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:882,deviceScaleFactor:1,mobile:false});
 await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+(perf?profileOnly:observe).toString()+')()'});
 await call('Page.navigate',{url:online?file:pathToFileURL(file).href});
 const until=Date.now()+16000;
 while(Date.now()<until){
   await delay(150);
   if(stat.errors.length||await val(perf?'!!window.bench':'!!(window.actualGL?.calls || window.actualGL?.errors.length)'))break;
 }
 await delay(800);
 const capture=async suffix=>{
   const {data}=await call('Page.captureScreenshot',{format:'png'});
   fs.writeFileSync(path.join(dir,name+suffix+'.png'),Buffer.from(data,'base64'));
 };
 if(perf){
    const idle=async()=>{
        const start=Date.now();
        while(Date.now()-start<38000){
            const before=await val('window.rafCount');
            await delay(950);
            if(await val('window.rafCount')===before)return;
        }
        throw Error('presentation loop did not converge before timing')
    };
    await val('document.querySelector("[data-action=" + CSS.escape("1") + "]").click()');
    await delay(stack==='d3d11'?1700:5300);
    await idle();
    stat.overview=await val('bench()');
    await capture('-profile-overview');
    await val('document.querySelector("[data-action=" + CSS.escape("11") + "]").click()');
    await delay(stack==='d3d11'?1500:1200);
    await val('document.querySelector("[data-action=" + CSS.escape("12") + "]").click()');
    await delay(stack==='d3d11'?520:6700);await idle();
    stat.cut=await val('bench()');
    await capture('-profile-cut');
    stat.ok=!stat.overview.error&&!stat.cut.error&&!stat.errors.length&&!stat.requests.length&&!stat.failed.length&&[stat.overview,stat.cut].every(x=>x.width===1094&&x.height===828)&&
          (stack!=='swiftshader'||(stat.overview.medianMs<=150&&stat.cut.medianMs<=308));
    console.log(JSON.stringify(stat));await send('Target.closeTarget',{targetId});return stat;
 }
 await capture('');
 stat.first=await val('({...actualGL,framesDrawn:actualGL.framesDrawn.slice(-4),text:document.body.innerText.slice(-250),renderer:(()=>{const gl=document.querySelector("canvas")?.getContext("webgl2");return gl?.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL||gl.RENDERER)})()})');
 if(stat.first.calls){
    let move=(type,x,y,buttons)=>call('Input.dispatchMouseEvent',{type,x,y,buttons,button:'left',clickCount:1});
    await move('mousePressed',445,357,1);await move('mouseMoved',580,329,1);await move('mouseReleased',580,329,0);
    await delay(480);await capture('-rotate');
    stat.rotated=await val('actualGL.frames');
    if(stack==='d3d11'&&name==='airframe'){
      await val('markAction("orbit",0);endAction()');
      await move('mousePressed',460,381,1);
      for(let j=0;j<64;j++){await move('mouseMoved',460+j*4,381+Math.sin(j*.14)*75,1);await delay(12);}
      await move('mouseReleased',712,410,0);
      await val('markAction("zoom",0);endAction()');
      for(let j=0;j<23;j++){await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:510,y:480,deltaX:0,deltaY:-55});await delay(25);}
      await delay(650);
    }
    const action=async(i,v=null)=>{
       const ok=await val(`(()=>{const el=document.querySelector('[data-action="${i}"]'+(${v!==null}?'[data-value="${v}"]':''));
        if(!el)return false;markAction(${i},${v});el.click();endAction();return true;})()`);
       if(!ok)throw Error('Missing button '+i+' / '+v);
    };
    const record=async(label,ms=1150)=>{
       await delay(ms);
       const state=await val('({...glStats(),msg:document.querySelector("#gse-message")?.textContent,env:document.querySelector("[data-environment][aria-pressed=true]")?.dataset.environment,quiz:document.querySelector("#lesson-title")?.textContent,notice:document.querySelector(".webgl-unavailable:not([hidden])")?.textContent})');
       stat.interactions[label]=state;
       if(state.notice)stat.errors.push(state.notice);
       await capture('-'+label);
    };
    stat.interactions={};
    if(stack==='d3d11'&&process.env.NG_EXTRA!=='0'){
      if(name==='airframe'){
        await action(1);await action(40,1);await record('jinbei');
        await action(40,2);await record('plain',300);
        await action(40,0);await action(90,1);await record('hangar',1600);
        await action(90,0);
        await action(210,5);await record('deck',650);await action(1);
        for(const [i,label]of [[20,'radome'],[21,'l1'],[29,'cargo'],[70,'power'],[71,'pack'],[81,'refuel']]){
          await action(i);await record(label,1820);await action(i);
          if(i<30){await delay(1650);await action(i);await delay(1680);await action(i);}
        }
        await action(40,1);await action(21);await delay(1800);await action(29);await delay(1600);
        await action(210,24);await delay(650);
        for(let i=0;i<3;i++){await action(2);await delay(110);}
        await record('coexist',1800);
        await action(21);await action(29);await action(40,0);
        await action(1);await action(10);await record('left',1710);
        await action(11);await record('right',1740);
        await action(11);await delay(1100);
        await action(1);await action(13);await record('fan',1510);
        await action(14);await record('reverse',2550);
        await action(14);await delay(1250);
        await action(200);await record('lesson',300);
        for(let i=1;i<12;i++){await action(203);const s=await val('document.querySelector("#lesson-title").textContent');if(!s.includes(String(i+1).padStart(2,'0')+'/12'))stat.errors.push('lesson '+s);}
        await action(205);await action(201);await record('quiz',320);
        await action(205);await action(1);await action(90,2);await record('apron',700);
        await action(146);await record('interlock',280);
        await action(180);await action(110);await action(114);await record('pit',1470);
        await action(120);await record('grab',500);
        await action(106);await action(103);await action(1);await action(104);await record('dusk',1000);
        await action(90,0);await record('return',750);
      }else{
        await action(1);await action(62);await action(61);await record('fan-speed',340);
        await action(14);await record('reverse',2140);
      }
    }
    stat.last=await val('({...glStats(),error:document.getElementById("model").getContext("webgl2").getError()})');
    if(stat.last.error||stat.last.errors.length)stat.errors.push('WebGL error '+stat.last.error);
 }
 stat.trace=await val('trace');
 stat.peak=await val('actualGL.peak');
 stat.ok=!!(stat.first.calls>0&&stat.first.tris>0&&stat.first.wasm>0&&stat.rotated>stat.first.frames&&!stat.first.errors.length&&!stat.errors.length&&!stat.failed.length&&(online||!stat.requests.length));
 console.log(JSON.stringify(stat).slice(0,1100));
 await send('Target.closeTarget',{targetId});return stat;
}
(async()=>{
 socket=await require('../tools/cdp-loopback.cjs')(profile,handle,closed);
 const results=[];
 for(const [file,name] of [['737-800 三维研习室.html','airframe'],['CFM56-7B 发动机剖视.html','engine']]){
    if(perf&&name==='engine')continue;
    results.push(await run(path.join(candidate,file),name));
 }
 const releaseId=fs.readFileSync(path.join(candidate,'release-id.txt'),'utf8').trim();
 fs.writeFileSync(path.join(dir,perf?'profile17.json':'runtime17.json'),JSON.stringify({releaseId,results},null,2));
 if(!results.every(r=>r.ok))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 clearTimeout(watchdog);if(socket?.readyState===1){await send('Browser.close').catch(()=>{});socket.close();}else browser.kill();await delay(600);
 fs.rmSync(profile,{force:true,recursive:true,maxRetries:4,retryDelay:150});
});
