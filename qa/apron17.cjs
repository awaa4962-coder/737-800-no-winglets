'use strict';
// Offline GSE exercise with actual trusted mouse and keyboard events. No application hooks.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const delay=require('node:timers/promises').setTimeout;
const root=path.resolve(__dirname,'..');
const dir=path.join(root,'第十七阶段验收','apron17'),cache=fs.realpathSync(require('node:os').tmpdir());
fs.mkdirSync(dir,{recursive:true});

const candidate=path.resolve(process.env.AIRFRAME_CANDIDATE || path.join(root,'target','candidate'));
const file=path.join(candidate,'737-800 三维研习室.html');
const manifest=JSON.parse(fs.readFileSync(path.join(candidate,'dist-web','manifest.json')));
const sha=x=>createHash('sha256').update(x).digest('hex');
const profile=fs.mkdtempSync(path.join(cache,'ng-apron17-')),identity=fs.lstatSync(profile);
const binary=process.env.NG_VERIFY_BROWSER||path.join(process.env['ProgramFiles(x86)']||process.env.ProgramFiles,'Microsoft/Edge/Application/msedge.exe');
const stack=process.env.NG_VERIFY_ANGLE||'d3d11';
const browser=spawn(binary,['--headless=new','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-sync','--disable-component-update','--no-proxy-server','--use-angle='+stack,stack==='swiftshader'?'--enable-unsafe-swiftshader':'--disable-software-rasterizer','--hide-scrollbars','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile],{windowsHide:true,stdio:'ignore'});
let closed=false,serial=0,sessionId,socket,targetId,attached=0;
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


const full=process.argv.includes('--full');
const report={releaseId:manifest.releaseId,htmlSHA:sha(fs.readFileSync(file)),stack,full,events:[],views:{},speeds:[],errors,ok:false};
const time=()=>Math.round(performance.now());
const write=()=>fs.writeFileSync(path.join(dir,(full?'full-':'exercise-')+stack+'.json'),JSON.stringify(report,null,2)+'\n');
// Refresh the isolated browser session on long exercises. Attach the new
// observer before retiring the previous one, preserving the page and its GL
// context. Some loopback proxies close a single connection after 60 s.
async function attach(){
 const previous=socket;
 const next=await require('../tools/cdp-loopback.cjs')(profile,handle,e=>{if(socket===next)close(e)});
 socket=next;
 sessionId=undefined;
 if(!targetId)({targetId}=await send('Target.createTarget',{url:'about:blank'}));
 ({sessionId}=await send('Target.attachToTarget',{targetId,flatten:true}));
 for(const method of ['Page.enable','Runtime.enable','Network.enable','Page.bringToFront'])await send(method);
 await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await send('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
 if(previous){
    await run('if(!window.proof?.draws)throw Error("Page changed during observation")');
    previous.close();
 }
 attached=time();
}
function intercept(){
 const proof=window.proof={events:[],eye:[],updates:0,draws:0};
 for(const type of ['click','keydown','keyup'])window.addEventListener(type,e=>{
   const b=e.target.closest?.('[data-action]');
   proof.events.push({type,code:e.code,action:b?.dataset.action,value:b?.dataset.value,trusted:e.isTrusted});
 },true);
 const proto=WebGL2RenderingContext.prototype,locations=new WeakSet();
 const uniform=proto.getUniformLocation,vec=proto.uniform3fv,upload=proto.bufferSubData,draw=proto.drawElements;
 proto.getUniformLocation=function(program,name){
   const x=uniform.apply(this,arguments);
   if(x&&name==='eye')locations.add(x);
   return x;
 };
 proto.uniform3fv=function(l,v){
   if(locations.has(l)){
     const t=document.timeline.currentTime,prev=proof.eye.at(-1);
     if(!prev||prev[0]!==t)proof.eye.push([t,v[0],v[1],v[2]]);
   }
   return vec.apply(this,arguments);
 };
 proto.bufferSubData=function(){proof.updates++;return upload.apply(this,arguments)};
 proto.drawElements=function(){proof.draws++;return draw.apply(this,arguments)};
}
function ui(){
 const text=id=>document.getElementById(id)?.textContent.trim();
 const on=Array.from(document.querySelectorAll('#apron-workbench [data-action][aria-pressed=true]'),b=>+b.dataset.action);
 return {time:Math.round(performance.now()),on,env:document.querySelector('[data-environment][aria-pressed=true]')?.dataset.environment,
  visible:!!document.querySelector('#apron-workbench:not([hidden])'),message:text('gse-message'),eyes:proof.eye.length,
  lines:Array.from({length:6},(_,i)=>text('gse-line-'+i)),walk:!document.getElementById('walk-panel').hidden,speed:text('walk-status'),
  levels:[0,1,2].map(i=>+text('gse-level-'+i)),
  targets:[140,141,142].map(i=>+document.querySelector('#apron-workbench input[data-action="'+i+'"]').value),
  fuel:text('gse-total'),count:proof.events.length,updates:proof.updates,draws:proof.draws};
}
async function state(){return run('('+ui.toString()+')()')}
async function until(check,name,ms=6500){
 const start=time();
 let s;
 while(time()-start<ms){
   if(time()-attached>38000)await attach();
   s=await state();if(check(s))return s;
   await delay(ms>120000?500:100);
 }
 throw Error('Timed out: '+name+' '+JSON.stringify(s));
}
function position(action,value,scroll){
 const el=[...document.querySelectorAll('[data-action="'+action+'"]')].find(el=>el.getClientRects().length&&
    !el.disabled&&(value===null||String(value)===el.dataset.value));
 if(!el)return null;
 if(scroll)el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
 const b=el.getBoundingClientRect(),x=Math.floor(b.left+b.width/2),y=Math.floor(b.top+b.height/2);
 return {x,y,clear:el.contains(document.elementFromPoint(x,y)),name:el.innerText};
}
async function mouse(action,value=null){
 const expr=s=>'('+position.toString()+')('+action+','+value+','+s+')';
 await run(expr(true));await delay(90);
 const p=await run(expr(false));
 if(!p?.clear)throw Error('Action obscured or missing '+action+' '+JSON.stringify(p));
 const {x,y}=p;
 const event=(type,buttons)=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,clickCount:1});
 await event('mouseMoved',0);await event('mousePressed',1);await event('mouseReleased',0);
 await delay(70);
 const last=await run('proof.events.at(-1)');
 assert(last?.trusted&&+last.action===action,'Trusted click missed '+action+' '+JSON.stringify(last));
 report.events.push({at:time(),action,value,x,y});
}
async function key(code,down=true,shift=false){
 const key=code.startsWith('Shift')?'Shift':code.slice(-1).toLowerCase();
 const k=key==='Shift'?16:key.toUpperCase().charCodeAt(0);
 await send('Input.dispatchKeyEvent',{type:down?'rawKeyDown':'keyUp',key,code,modifiers:shift?8:0,windowsVirtualKeyCode:k,nativeVirtualKeyCode:k});
 await delay(65);
 const last=await run('proof.events.at(-1)');
 assert(last?.trusted&&last.code===code,'Trusted key missed '+code);
 report.events.push({at:time(),code,down});
}
async function tap(code){await key(code);await key(code,false)}
async function shot(name){
 const s=await state();
 const img=Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64');
 assert(img.length>15000,'empty frame '+name);
 const pathName=(full?'full-':'')+stack+'-'+name+'.png';
 fs.writeFileSync(path.join(dir,pathName),img);
 report.views[name]={...s,png:pathName,sha256:sha(img)};write();
 console.log(name,s.message,s.lines.join(','),s.speed,s.fuel);
}
async function release(i){
 await mouse(120+i);
 await until(s=>s.lines[i]==='抓取','unplug '+i);
}
async function two(i){
 await mouse(120+i);
 await until(s=>s.lines[i]==='锁紧','hold '+i);
 await shot('hold-'+i);
 await mouse(120+i);
 await until(s=>s.lines[i]==='拔下'&&s.message.includes('正在锁紧'),'lock '+i);
 await delay(900);
}
async function motion(label,speed){
 const n=await run('proof.eye.length');
 await key('KeyS',true,speed===5.8&&label==='shift');await delay(470);
 await shot('walk-'+label);
 await key('KeyS',false,speed===5.8&&label==='shift');
 const rows=await run('proof.eye.slice('+n+')'),rates=[];
 for(let i=1;i<rows.length;i++){
    const [t,x,,z]=rows[i],[t0,x0,,z0]=rows[i-1];
    const d=Math.hypot(x-x0,z-z0),dt=(t-t0)/1000;
    if(dt>0&&dt<.05&&d>.0002)rates.push(d/dt);
 }
 rates.sort((x,y)=>x-y);
 const measured=rates[rates.length>>1],status=report.views['walk-'+label].speed;
 report.speeds.push({label,speed,status,measured,n:rates.length,start:rows[0],end:rows.at(-1)});
 console.log('Motion',report.speeds.at(-1));
 assert(status.includes(speed.toFixed(1)+' m/s'));
 assert(rates.length>=4&&Math.abs(measured-speed)<.05,'Unexpected actual eye speed '+measured);
}
async function manual(){
 await mouse(146);
 let s=await until(s=>s.message.includes('尚未完成静电搭接'),'bonding interlock');
 assert.deepEqual(s.targets,[1800,1500,1800]);
 assert.deepEqual(s.levels,[850,300,850]);assert(!s.on.includes(146));
 await mouse(180);await shot('blocked-bond');
 await mouse(120);await until(s=>s.message.includes('打开对应地井盖'),'closed pit');
 await mouse(110);await delay(1130);
 await mouse(120);await until(s=>s.lines[0]==='锁紧','grab without hatch');
 await mouse(120);await until(s=>s.lines[0]==='抓取'&&s.message.includes('打开对应机身盖板'),'closed hatch interlock');
 await shot('blocked-hatch');
 await mouse(114);await delay(1480);
 await two(0);
 await mouse(110);await until(s=>s.message.includes('先收好管线'),'occupied pit');
 await mouse(114);await until(s=>s.message.includes('正在使用'),'occupied hatch');
 await shot('connected-power');
 await release(0);
 await mouse(44);await until(s=>s.walk,'walk');
 if(!await run("!!document.querySelector('[data-action=\\\"190\\\"]')?.offsetWidth"))await mouse(58);
 await mouse(190);await delay(340);
 await tap('KeyE');
 if((await state()).lines[0]!=='锁紧'){
    await key('KeyW');await delay(120);await key('KeyW',false);await tap('KeyE');
 }
 await until(s=>s.lines[0]==='锁紧','carry power');
 await key('KeyW');await delay(95);await key('KeyW',false);
 await shot('carry-e');
 await tap('KeyE');await until(s=>s.lines[0]==='拔下','E lock');
 await delay(810);await shot('connected-e');
 await motion('normal',2.6);await key('ShiftLeft',true,true);await motion('shift',5.8);await key('ShiftLeft',false);
 await mouse(48);await motion('button',5.8);await mouse(48);
 await tap('KeyC');await motion('crouch',1.3);await tap('KeyC');
 await mouse(45);await release(0);
 for(const i of [1,2]){
   await mouse(180+i);await mouse(110+i);await mouse(114+i);await delay(1570);
   await two(i);await shot('connected-'+i);
   if(i===2)assert(!/清水 0%/.test((await state()).fuel));
   await release(i);
 }
 await mouse(113);await delay(1130);await mouse(124);
 await until(s=>s.lines[4]==='锁紧','supply hose before dispenser');
 await mouse(124);await until(s=>s.message.includes('停稳')&&s.lines[4]==='抓取','dispenser interlock');
 await mouse(103);await until(s=>!s.on.includes(100)&&!s.on.includes(101),'reset manual');
 await mouse(1);
}
async function demo(){
 await mouse(100);
 await until(s=>s.on.includes(100)&&s.lines[0]==='拔下'&&s.lines[1]==='拔下','demo supplies',18000);
 await mouse(102);await delay(200);
 const paused=await state();assert(paused.on.includes(102));await delay(800);const end=await state();
 assert.deepEqual(paused.levels,end.levels);assert.deepEqual(paused.lines,end.lines);
 await shot('demo-pause');
 await mouse(102);await until(s=>s.on.includes(132),'boarding',8000);
 await until(s=>s.on.includes(130)&&s.on.includes(131),'parallel vehicles',28000);
 await mouse(188);await delay(430);await shot('demo-boarding');
 await until(s=>s.on.includes(133)&&s.lines[3]==='拔下'&&s.lines[4]==='拔下','platform',27000);
 await mouse(186);await delay(430);await shot('demo-dispenser');
 await until(s=>s.on.includes(146)&&s.levels[0]>850&&s.levels[1]>300&&s.levels[2]>850,'triple filling',21000);
 await mouse(185);await delay(380);await shot('demo-fill');
 const fuel=await state();
 assert.deepEqual(fuel.targets,[3900,13000,3900]);
 assert([143,144,145,146].every(a=>fuel.on.includes(a))&&fuel.fuel.includes('90 kg/s'));
 await mouse(187);await delay(400);await shot('demo-conveyor');
 await mouse(105);await mouse(1);await delay(300);await shot('demo-xray');
 await mouse(104);await delay(330);await shot('demo-dusk');
 await mouse(104);await mouse(105);
 if(full){
    await until(s=>s.levels.join(',')==='3900,13000,3900'&&!s.on.includes(146),'automatic fuel stop',410000);
    await shot('full-stop');
 }else await mouse(101);
 const done=await until(s=>!s.on.includes(100)&&s.message.includes('待命区'),'return to parking',39000);
 assert(done.lines.every(x=>x==='抓取')&&done.on.length===0,'GSE remains active');
 await shot('demo-return');
 await mouse(103);
 await until(s=>s.targets.join(',')==='1800,1500,1800'&&s.levels.join(',')==='850,300,850','tank reset');
}
async function main(){
 await attach();
 await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+intercept.toString()+')()'});
 await send('Page.navigate',{url:pathToFileURL(file).href+'?environment=studio&livery=plain'});


 const deadline=time()+50000;
 while(time()<deadline&&!await run('window.proof?.draws>0'))await delay(150);
 await delay(1900);await mouse(90,2);
 await until(s=>s.visible&&s.env==='apron'&&s.eyes>0,'apron initialized');await delay(900);
 await shot('apron-entry');
 report.renderer=await run('(()=>{const gl=document.querySelector("#model").getContext("webgl2");return gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL||gl.RENDERER)})()');
 await manual();
 await demo();
 report.glError=await run('document.querySelector("#model").getContext("webgl2").getError()');
 assert.equal(report.glError,0);assert.deepEqual(errors,[]);
 assert.equal(sha(fs.readFileSync(file)),report.htmlSHA,'Candidate changed during measurement');
 report.ok=true;write();
}
const watchdog=setTimeout(()=>{browser.kill();close(Error('Apron run timed out'));process.exitCode=1},650000);
main().catch(async e=>{report.failure=e.message;console.error(e);process.exitCode=1;
 try{await shot('failure')}catch{}write()}).finally(async()=>{
 clearTimeout(watchdog);
 if(!closed&&socket?.readyState===1){sessionId=undefined;await send('Browser.close').catch(()=>{});socket.close();}
 else browser.kill();
 await delay(720);
 const final=fs.lstatSync(profile);
 if(path.dirname(profile)===cache&&/^ng-apron17-[A-Za-z0-9]{6}$/.test(path.basename(profile))&&
  !final.isSymbolicLink()&&final.dev===identity.dev&&final.ino===identity.ino){
  fs.rmSync(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200});
 }
});
