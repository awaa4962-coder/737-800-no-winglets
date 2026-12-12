const {spawn} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {setTimeout: delay} = require('node:timers/promises');
const parent = path.resolve(__dirname, '../..');
const release=path.resolve(process.env.NG_VERIFY_RELEASE || parent);
const offlineViewer = pathToFileURL(path.join(release,'737-800 三维研习室.html')).href;
const requestedTemp=path.resolve(process.env.NG_VERIFY_TMP||os.tmpdir());
fs.mkdirSync(requestedTemp,{recursive:true});
const tempRoot=fs.realpathSync(requestedTemp);
const profile=fs.mkdtempSync(path.join(tempRoot,'ng-model-'));
const profileIdentity=fs.lstatSync(profile,{bigint:true});
const useSocket=process.env.NG_VERIFY_TRANSPORT==='socket';
const publicCheck=process.argv[2]==='--production141';
const publicBase=new URL(process.env.NG_VERIFY_PUBLIC_BASE||'https://737-800.no-winglets.workers.dev');
const protocolFlags=useSocket?['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0']:['--remote-debugging-pipe'];
const edgeRoot=process.env['ProgramFiles(x86)']||process.env.ProgramFiles;
const defaultBrowser=edgeRoot?path.join(edgeRoot,'Microsoft/Edge/Application/msedge.exe'):'chromium';
const browser = spawn(process.env.NG_VERIFY_BROWSER || defaultBrowser,
  ['--headless=new','--no-first-run','--no-default-browser-check','--disable-extensions',
   '--disable-background-networking','--disable-component-update','--disable-sync',...(publicCheck?[]:['--no-proxy-server']),
   ...(process.env.NG_VERIFY_ANGLE==='d3d11'?['--use-angle=d3d11','--disable-software-rasterizer']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']),
   '--hide-scrollbars','--disable-backgrounding-occluded-windows',
   '--disable-renderer-backgrounding','--disable-background-timer-throttling',...protocolFlags,
   '--user-data-dir='+profile],
  {stdio:['ignore','ignore',process.env.NG_VERIFY_BROWSER_LOG?'inherit':'ignore',...(useSocket?[]:['pipe','pipe'])],windowsHide:true});
const pending = new Map(), errors=[], remoteRequests=[];
const failedRequests=[],activePublicRequests=new Map();
let closed=false,shutdown,resolveClosed;
const browserClosed=new Promise(resolve=>{resolveClosed=resolve;});
// The DevTools socket can disconnect while the Windows browser still owns
// its profile. ChildProcess 'exit' and transport closure are distinct events.
const processExited=new Promise(resolve=>{
  browser.once('exit',()=>resolve(true));
  browser.once('error',()=>resolve(true));
});
function connectionClosed(error){
  if(closed)return;
  closed=true;
  for(const {reject} of pending.values())reject(error);
  pending.clear();resolveClosed(true);
}
if(!useSocket){
  browser.once('close',(code,signal)=>connectionClosed(Error('Browser connection closed (exit '+code+', signal '+signal+')')));
  browser.stdio[3].on('error',()=>{}); // A closed DevTools pipe is handled above.
}
browser.once('error',connectionClosed);
function closeBrowser(){
  if(shutdown)return shutdown;
  return shutdown=(async()=>{
    if(!closed){
      // Release WebGL pages before asking Chromium to flush its profile.
      // Otherwise a busy SwiftShader child can retain the DevTools pipe after
      // the browser parent exits, especially after an animation recording.
      const releasePages=cmd('Target.getTargets').then(({targetInfos})=>Promise.allSettled(
        targetInfos.filter(t=>t.type==='page').map(t=>cmd('Target.closeTarget',{targetId:t.targetId}))));
      await Promise.race([releasePages.catch(()=>{}),delay(5000,false,{ref:false})]);
      cmd('Browser.close').catch(()=>{});
      await Promise.race([browserClosed,delay(15000,false,{ref:false})]);
    }
    if(browser.pid&&browser.exitCode===null&&browser.signalCode===null&&
       !await Promise.race([processExited,delay(4000,false,{ref:false})])){
      if(process.platform==='win32'){
        const terminate=spawn('taskkill.exe',['/PID',String(browser.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:5000});
        await new Promise(resolve=>{terminate.once('error',resolve);terminate.once('exit',resolve);});
      }else browser.kill();
      if(!await Promise.race([processExited,delay(4000,false,{ref:false})])){
        browser.unref();
        if(!useSocket){browser.stdio[3].destroy();browser.stdio[4].destroy();}
        else socketReady.then(socket=>socket.close()).catch(()=>{});
        throw Error('Browser did not exit; its verification profile was retained: '+profile);
      }
    }
    if(!useSocket){browser.stdio[3].destroy();browser.stdio[4].destroy();}
    if(!await Promise.race([browserClosed,delay(10000,false,{ref:false})])){
      if(useSocket)socketReady.then(socket=>socket.close()).catch(()=>{});
      const error=Error('CDP did not close; its verification profile was retained: '+profile);
      connectionClosed(error);
      throw error;
    }
    const stat=await fs.promises.lstat(profile,{bigint:true});
    const resolved=await fs.promises.realpath(profile);
    if(stat.isSymbolicLink()||!stat.isDirectory()||path.dirname(resolved)!==tempRoot||
      resolved!==profile||!/^ng-model-[A-Za-z0-9]{6}$/.test(path.basename(resolved))||
      stat.dev!==profileIdentity.dev||stat.ino!==profileIdentity.ino)
      throw Error('Verification profile identity changed: '+profile);
    await fs.promises.rm(resolved,{recursive:true,force:true,maxRetries:8,retryDelay:150});
  })();
}
let id=0, buffer='',receivedResponses=0;
function handleMessage(msg){
    if(pending.has(msg.id)){
      receivedResponses++;
      const {resolve,reject}=pending.get(msg.id);pending.delete(msg.id);
      msg.error?reject(Error(msg.error.message)):resolve(msg.result);
    }else if(msg.method==='Runtime.exceptionThrown'){
      errors.push(msg.params.exceptionDetails.exception?.description||msg.params.exceptionDetails.text);
    }else if(msg.method==='Runtime.consoleAPICalled' && msg.params.type==='error'){
      errors.push(msg.params.args.map(a=>a.description||a.value).join(' ').slice(0,650));
    }else if(msg.method==='Network.requestWillBeSent' && /^https?:/.test(msg.params.request.url)){
      remoteRequests.push(msg.params.request.url);
      if(publicCheck)activePublicRequests.set(msg.params.requestId,msg.params.request.url);
    }else if(publicCheck&&msg.method==='Network.responseReceived'){
      const {status,url}=msg.params.response;
      if(/^https?:/.test(url)&&status>=400)failedRequests.push({url,status,kind:'http'});
    }else if(publicCheck&&(msg.method==='Network.loadingFailed'||msg.method==='Network.loadingFinished')){
      const url=activePublicRequests.get(msg.params.requestId);
      if(url&&msg.method==='Network.loadingFailed')failedRequests.push({url,kind:'network',error:msg.params.errorText,
        blockedReason:msg.params.blockedReason,canceled:!!msg.params.canceled});
      activePublicRequests.delete(msg.params.requestId);
    }
}
const socketReady=useSocket?require('./cdp-loopback.cjs')(profile,handleMessage,connectionClosed):null;
socketReady?.catch(connectionClosed);
if(!useSocket)browser.stdio[4].setEncoding('utf8').on('data',chunk=>{
  buffer+=chunk;
  while(buffer.includes('\0')){
    const n=buffer.indexOf('\0');handleMessage(JSON.parse(buffer.slice(0,n)));buffer=buffer.slice(n+1);
  }
});
function cmd(method,params={},sessionId){
  if(closed)return Promise.reject(Error('Browser connection closed'));
  return new Promise((resolve,reject)=>{
    pending.set(++id,{resolve,reject});
    const message=JSON.stringify({id,method,params,sessionId});
    if(useSocket)socketReady.then(socket=>socket.send(message)).catch(connectionClosed);
    else browser.stdio[3].write(message+'\0');
  });
}
// The extended inspections capture many software-rendered frames on Windows.
// Keep per-interaction deadlines inside the suites as well as this process guard.
const render13Tests={'--livery14':'livery14-check','--preload14':'preload14-check','--optics13':'optics13','--wing-fit13':'wing-fit13','--geometry13':'geometry13-check','--tile13':'tile13-check','--policy13':'policy13-check','--render13':'render13-scenes'};
Object.assign(render13Tests,{'--early15':'early15-check','--stalls15':'stalls15-check','--section15':'section15-check','--paint15':'paint15-check','--doors15':'doors15-check'});
const onlineChecks = new Set(['--server','--preload14','--production141']);
Object.assign(render13Tests,{'--diagnose16':'diagnose16','--kernel16':'kernel16-check','--pilot16':'pilot16-check'});
const extendedInspection=Object.hasOwn(render13Tests,process.argv[2])||['--details','--kinematics','--training','--maintenance-photos','--animation','--server','--frame-pacing','--panels','--interior-views','--apron','--exterior-density','--ui-ux'].includes(process.argv[2]);
// The full policy sample starts forty fresh documents and waits for both light
// rigs on each. This watchdog covers the whole process, outside measured input.
let processTimeout=extendedInspection||publicCheck?720000:300000;
if(process.argv[2]==='--policy13')processTimeout=25*60*1000;
const timer=setTimeout(()=>{console.error('Viewer verification timed out');process.exitCode=2;closeBrowser().catch(e=>console.error(e.message));},processTimeout);
let observingPage=false;
async function verify(){
  const {targetId}=await cmd('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await cmd('Target.attachToTarget',{targetId,flatten:true});
  const call=(name,args)=>cmd(name,args,sessionId);
  await call('Runtime.enable');await call('Network.enable');await call('Page.enable');await call('Page.bringToFront');
  observingPage=true;
  const mode=process.argv[2];
  const externalViewer=onlineChecks.has(mode)||process.argv.slice(2).some(arg=>/^https?:/.test(arg));
  if(!externalViewer)await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  if(!onlineChecks.has(mode)&&!['--animation','--frame-pacing','--policy13','--section15','--stalls15','--early15','--doors15','--diagnose16','--pilot16'].includes(mode))
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'window.__NG_VERIFY__=true'});
  async function evaluate(expression){
    const r=await call('Runtime.evaluate',{expression,returnByValue:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
  }
  async function ready(){
    for(let i=0;i<85;i++){
      if(await evaluate("!!document.querySelector('canvas[data-ready]') && document.querySelector('#load')?.hidden!==false")){
        // Mechanism fixtures invoke controllers synchronously. Install those
        // controllers here, after readiness, only in the suites that use them.
        if(['--details','--kinematics','--training','--maintenance-photos','--panels','--interior-views','--exterior-density','--apron','--ui-ux'].includes(mode))
          await run("window.__NG_TEST_APP__ && Promise.all([__NG_TEST_APP__.loadMaintenance(),__NG_TEST_APP__.loadSection()]).then(()=>true)");
        // A preview measurement cannot establish the 4K release's time or
        // memory budgets. Wait for the same promotion ordinary users receive.
        if(!mode||['--profile','--liveries','--render13'].includes(mode)){
          const present=await evaluate("!!window.__NG_TEST_APP__?.paintState");
          if(present){
            await run(`(async()=>{
              const app=window.__NG_TEST_APP__,start=performance.now();
              while(app.livery!=='plain'){
                const s=typeof app.paintState==='function'?app.paintState():app.paintState;
                if(s.quality==='hd'&&s.name===app.livery)break;
                if(performance.now()-start>30000)throw Error('4K paint never became visible in '+location.href);
                await new Promise(r=>setTimeout(r,40));
              }
            })()`);
            if(['--profile','--render13'].includes(mode)){
              await run(`(async()=>{
                const queue=window.studyModules?.warm,start=performance.now();
                if(!queue||navigator.connection?.saveData)return;
                while(queue.status!=='complete'){
                  if(queue.status==='incomplete'||performance.now()-start>90000)throw Error('Benchmark background queue: '+queue.status);
                  await new Promise(r=>setTimeout(r,60));
                }
              })()`);
            }
          }
        }
        return;
      }
      if(await evaluate("!!document.querySelector('.webgl-unavailable:not([hidden])')"))break;
      await delay(250);
    }
    const startup=await evaluate("({url:location.href,title:document.title,status:document.querySelector('#load')?.innerText,canvas:!!document.querySelector('canvas'),fallback:document.querySelector('.webgl-unavailable:not([hidden])')?.innerText,doc:document.readyState})");
    throw Error('WebGL did not initialize: '+JSON.stringify({startup,errors}).slice(0,1500));
  }
  async function reloadReady(){
    // Page.reload acknowledges navigation before the old document is discarded.
    await evaluate('window.__ngPendingReload=true');
    await call('Page.reload');
    for(let i=0;i<85;i++){
      if(!await evaluate('window.__ngPendingReload'))return ready();
      await delay(250);
    }
    throw Error('Reload did not replace the previous document');
  }
  async function capture(name){
    const {data}=await call('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.resolve(parent,name),Buffer.from(data,'base64'));
  }
  async function run(expression){
    const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
  }
  const acceptance=path.join(parent,'737-800','第六阶段验收');
  if(Object.hasOwn(render13Tests,mode)||publicCheck||['--server','--animation','--frame-pacing','--panels','--interior-views','--apron','--exterior-density','--ui-ux'].includes(mode)){
    const folder=process.argv[3]?path.resolve(process.argv[3]):mode==='--ui-ux'?path.join(parent,'737-800','第十二阶段验收','界面实测'):mode==='--exterior-density'?path.join(parent,'737-800','第十一阶段验收','外观特写'):mode==='--apron'?path.join(parent,'737-800','第十阶段验收','停机坪'):mode==='--panels'?path.join(parent,'737-800','第八阶段验收'):acceptance;
    fs.mkdirSync(folder,{recursive:true});
    const webRoot=path.resolve(process.env.NG_VERIFY_WEB || path.join(parent,'737-800','dist-web'));
    await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    const ctx={call,run,ready,capture,folder,webRoot,errors,remoteRequests,failedRequests,offlineViewer,publicBase:publicBase.href};
    const testFile={...render13Tests,'--production141':'production141','--server':'server-check','--animation':'animation-check','--frame-pacing':'frame-pacing','--panels':'panel-check','--interior-views':'interior-views','--apron':'apron-check','--exterior-density':'exterior-density-check','--ui-ux':'ui-ux-check'}[mode];
    const report=await require('./'+testFile+'.cjs')(ctx);
    if(publicCheck&&(failedRequests.length||remoteRequests.some(url=>new URL(url).origin!==publicBase.origin)))
      throw Error('Public release failed requests or requested another origin: '+JSON.stringify({failedRequests,origins:[...new Set(remoteRequests.map(u=>new URL(u).origin))]}));
    if(!publicCheck&&onlineChecks.has(mode)&&remoteRequests.some(url=>!['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname)))
      throw Error('Unexpected non-local network request: '+remoteRequests.join(', '));
    fs.writeFileSync(path.join(folder,mode.slice(2)+'.json'),JSON.stringify(report,null,2));
    console.log('Verified '+mode+'; evidence saved to '+folder);return;
  }
  if(mode==='--profile'){
    await call('Page.addScriptToEvaluateOnNewDocument',{source:`new MutationObserver((_,observer)=>{
      if(document.querySelector('canvas[data-ready]')){performance.mark('ng-first-ready');observer.disconnect()}
    }).observe(document,{attributes:true,attributeFilter:['data-ready'],childList:true,subtree:true})`});
  }
  if(['--kinematics','--profile','--details','--training','--maintenance-photos'].includes(mode)){
    const trainingMode=mode==='--training'||mode==='--maintenance-photos';
    const standardFolder={'--profile':'第六阶段性能','--training':'教学检查','--maintenance-photos':'第六阶段'}[mode];
    const folder=process.argv[3]?path.resolve(process.argv[3]):standardFolder?path.join(acceptance,standardFolder):fs.mkdtempSync(path.join(tempRoot,'ng-inspection-'));
    fs.mkdirSync(folder,{recursive:true});
    await call('Emulation.setDeviceMetricsOverride',{width:1440,height:mode==='--profile'?882:900,deviceScaleFactor:1,mobile:false});
    const viewer=process.argv[4]?pathToFileURL(path.resolve(process.argv[4])).href:offlineViewer;
    await call('Page.navigate',{url:viewer+(trainingMode?'?environment=studio':'?environment=studio&photo=reverser')});await ready();
    if(mode==='--maintenance-photos'){
      const report=await require('./maintenance-views.cjs')({run,call,capture,folder,viewer,errors,remoteRequests});
      console.log('Maintenance photos:',report);return;
    }
    if(mode==='--training'){
      const finishes=await require('./training-materials.cjs')({call,run,viewer,ready});
      const report=await require('./training.cjs')({call,run,capture,folder,ready,viewer,errors,remoteRequests});
      report.maintenanceDetails=finishes;
      fs.writeFileSync(path.join(folder,'training.json'),JSON.stringify(report,null,2));
      require('./training-gallery.cjs')(folder,report);
      console.log('Training:',report);return;
    }
    if(mode!=='--kinematics'){
      const report=await require('./detail-views.cjs')({mode,run,capture,folder,call,viewer});
      fs.writeFileSync(path.join(folder,mode==='--profile'?'profile.json':'details.json'),JSON.stringify(report,null,2));
      if(mode==='--profile' && !process.argv.includes('--baseline')){
        const {overview,cut,groundWalk}=report;
        const limits=[
          ['overview triangles',overview.triangles,340000],['overview draw calls',overview.calls,200],
          ['cut triangles',cut.triangles,650000],['cut draw calls',cut.calls,300],
          ['ground walk triangles',groundWalk.triangles,500000],['shadow pass',overview.inventory.shadowTriangles,150000],
          ['shadow casters',overview.inventory.casterTriangles,150000],['double-sided fraction',overview.inventory.sideShare,.12],
          ['static texture bytes',overview.inventory.textureBytes,40*1048576],
          ['texture bytes',Math.max(overview.inventory.textureBytes,groundWalk.inventory.textureBytes),52*1048576],
          ['overview ms',overview.medianMs,150],
          ['cut ms',cut.medianMs,308],['airframe bytes',fs.statSync(path.join(release,'737-800 三维研习室.html')).size,2.8*1048576],
          ['engine bytes',fs.statSync(path.join(release,'CFM56-7B 发动机剖视.html')).size,.40*1048576]];
        for(const [name,actual,limit] of limits)if(!Number.isFinite(actual)||actual<=0||actual>limit)
          throw Error(name+': '+actual+' outside (0, '+limit+']');
        for(const frame of [overview,cut]){
          const maps=frame.inventory.textures.filter(t=>t.width===4096&&t.height===1024);
          if(maps.length!==1)throw Error('Timed release scene must have exactly one resident 4096 x 1024 fuselage atlas');
        }
        // The animated fan advances between the timing batch and material
        // inventory. Compare the callbacks with their own frame's GPU counter.
        for(const frame of [overview,cut])if(frame.width!==1094||frame.height!==828||frame.inventory.measured!==frame.inventory.triangles)
          throw Error('Profile resolution or submitted triangle accounting changed');
        if(!report.picks.fuselage || !report.picks.tire)throw Error('Missing measured pick');
      }
      console.log(mode,report);return;
    }
    const mechanics=await run('('+require('./kinematics.cjs').toString()+')('+require('./mesh-clearance.cjs').toString()+')');
    console.log('Mechanisms:',mechanics);
    const views=await require('./inspection-views.cjs')({call,run,capture,folder,offlineViewer});
    fs.writeFileSync(path.join(folder,'measurements.json'),JSON.stringify({mechanics,...views,consoleErrors:errors,externalRequests:remoteRequests},null,2));
    console.log('Sections and occlusion:',views,'Screenshots:',folder);
    return;
  }
  if(process.argv[2]==='--exhaust'){
    const viewer=process.argv[3]||offlineViewer;
    await call('Page.navigate',{url:viewer});await ready();
    async function checkPassage(module){
      const T=await import('three'),{aircraft}=await import(module);
      const {root,assemblies}=aircraft('plain',256);root.updateMatrixWorld(true);
      let clear=0,struts=0;
      for(const {group:m} of assemblies.filter(a=>a.id==='engine')){
        const parts=[];
        m.traverse(o=>{if(o.isMesh&&o.visible)parts.push(o)});
        const entry=new T.Vector3(),end=new T.Vector3(),dir=new T.Vector3(),ray=new T.Raycaster();
        // Fixed CAD-inch endpoints of the original 576-ray survey. A changed
        // research-space origin or unit must not move the physical probes.
        const centerZ=m.userData.engineSide*191.5;
        for(let j=0;j<72;j++)for(const r of [11.286304,11.403059,11.519814,11.636569]){
          const a=2*Math.PI*(j+.19)/72,y=758.5-.778366+r*Math.sin(a),z=centerZ+r*Math.cos(a);
          m.localToWorld(entry.set(654.357, y,z));m.localToWorld(end.set(610.410,y,z));
          ray.far=dir.subVectors(end,entry).length();ray.set(entry,dir.normalize());
          const hits=ray.intersectObjects(parts,false);
          const obstruction=hits.find(h=>h.object.name!=='rear-frame-strut');
          if(obstruction)throw Error('Hot exhaust is obstructed at '+[m.userData.engineSide,j,r,obstruction.object.name]);
          if(hits.length)struts++;else clear++;
        }
      }
      if(struts===0||clear<450)throw Error('Unexpected rear-frame geometry');
      return {clear,struts};
    }
    const module=viewer.startsWith('file:')?'aircraft':'./aircraft.js';
    const result=await call('Runtime.evaluate',{expression:'('+checkPassage.toString()+')('+JSON.stringify(module)+')',awaitPromise:true,returnByValue:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    console.log('Hot exhaust from the exit through both rear frames:',result.result.value);return;
  }
  if(process.argv[2]==='--gear'){
    const viewer=process.argv[3]||offlineViewer;
    const press=s=>evaluate('document.querySelector('+JSON.stringify(s)+').click()');
    await call('Page.navigate',{url:viewer+'?walk=main&environment=studio'});await ready();
    async function geometryCheck(aircraftModule,gearModule){
      const T=await import('three'),{aircraft,walkClear}=await import(aircraftModule),{footprint}=await import(gearModule);
      const {root,assemblies}=aircraft('plain',256);
      root.updateMatrixWorld(true);
      const gears=assemblies.filter(a=>a.id==='gear').map(a=>a.group.children[0]);
      function assert(condition,msg){if(!condition)throw Error(msg);}
      assert(root.scale.x===.0254&&gears[0].position.x-gears[2].position.x===614,'Axle spacing');
      assert(gears[1].position.z-gears[0].position.z===225,'Main gear track');
      for(const group of gears){
        const nose=group.position.z===0,spec=nose?footprint.nose:footprint.main;
        const tire=group.children.find(p=>p.material.name==='Tire');
        tire.geometry.computeBoundingBox();const box=tire.geometry.boundingBox;
        assert(box.max.y-box.min.y===(nose?27:44.5),'Rolling diameter');
        assert(box.max.z-box.min.z-spec.width===(nose?16:34),'Dual wheel spacing');
      }
      const nose=gears.find(g=>g.position.z===0),tread=nose.children.find(m=>m.material.name==='Tire').geometry.attributes.position;
      for(const side of [-1,1]){
        let lip=0,adjacent=0,opposite=0;
        for(let i=0;i<tread.count;i++){
          const r=Math.hypot(tread.getX(i),tread.getY(i))/13.5;
          const z=side*tread.getZ(i)-8;
          if(r>.876&&r<.892)lip=Math.max(lip,z);
          if(r>.920&&r<.931&&Math.abs(z)<4){adjacent=Math.max(adjacent,z);opposite=Math.max(opposite,-z);}
        }
        assert(lip>3.84&&lip-adjacent>.55&&opposite>adjacent,'Missing outward-only tire chine '+side);
      }
      const airframe=root.children[0],hull=airframe.children[0],liners=airframe.children[1];
      const testRay=(x,z,node)=>{
        const origin=root.localToWorld(new T.Vector3(x,680,z));
        const hit=new T.Raycaster(origin,new T.Vector3(0,1,0)).intersectObject(node,true)[0];
        return hit?root.worldToLocal(hit.point).y:Infinity;
      };
      for(const [x,z] of [[64,0],[704,33],[704,-33]])
        assert(testRay(x,z,liners)+5<testRay(x,z,hull),'Blocked bay at '+[x,z]);
      assert(testRay(704,0,hull)<780&&testRay(704,0,liners)===Infinity,'Center keel');
      const hinges=nose.userData.noseDoorHinges.flat();
      assert(hinges.length===28,'Missing nose-door hinge samples');
      const gaps=hinges.map(([x,y,z])=>testRay(x,z+Math.sign(z)*.12,hull)-y);
      assert(gaps.every(v=>v>=0&&v<.15),'Nose-door hinge/hull gap '+gaps);
      console.log('Nose door hinge vertical clearance (in)',Math.min(...gaps),Math.max(...gaps));
      assert(walkClear(1.67,1.62,4.82)&&!walkClear(-.038,1.65,2.86),'Ground clearance');
    }
    const modules=viewer.startsWith('file:')?['aircraft','landing-gear']:['./aircraft.js','./landing-gear.js'];
    const result=await call('Runtime.evaluate',{expression:'('+geometryCheck.toString()+')(...'+JSON.stringify(modules)+')',awaitPromise:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    await press('[data-station=bay]');
    if(!await evaluate("document.querySelector('#walk-height').getAttribute('aria-pressed')==='true'"))throw Error('Crouched eye height');
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
    for(const id of ['nosegear','maingear','nosebay','mainbay','baydetail']){
      await press('[data-photo='+id+']');await press('[data-mode=walk]');await press('#leave-walk');
      if(!await evaluate("!document.querySelector('.viewer').classList.contains('walking') && !document.querySelector('#viewport').dataset.photo"))throw Error('Walk exit did not retain local orbit after '+id);
    }
    if(errors.length)throw Error(errors.join('\n'));console.log('Gear dimensions, three hull openings, walk clearance and camera transitions verified.');return;
  }
  if(process.argv[2]==='--hangar'){
    const folder=fs.mkdtempSync(path.join(tempRoot,'ng-hangar-qa-'));
    const viewer=process.argv[3]||offlineViewer;
    const press=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
    async function room(visible){
      for(let n=0;n<120;n++){
        if(await evaluate("document.querySelector('.viewer').classList.contains('in-hangar')")===visible)return;
        await delay(150);
      }
      throw Error('Hangar visibility: '+await evaluate("document.querySelector('#environment-note').textContent")+' '+JSON.stringify(errors));
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1440,height:860,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:viewer});await ready();await room(false);
    await press('[data-environment=hangar]');await room(true);
    await capture(path.join(folder,'hangar.png'));
    await press('[data-livery=jinbei]');await press('[data-photo=quarter]');await delay(200);await capture(path.join(folder,'hangar-quarter.png'));
    await press('#reflections');await press('[data-environment=studio]');await room(false);
    if(!await evaluate("document.querySelector('#viewport').dataset.photo==='quarter' && document.querySelector('#reflections').getAttribute('aria-checked')==='false'"))throw Error('Environment reset aircraft');
    await reloadReady();await room(false);
    if(await evaluate("document.querySelector('[data-environment=studio]').getAttribute('aria-pressed')")!=='true')throw Error('Stored environment');
    await press('[data-environment=hangar]');await room(true);
    await press('[data-view=front]');await room(true);
    if(await evaluate("!!document.querySelector('#cad,#cad-note')"))throw Error('Engineering drawing controls in hangar');
    await press('[data-mode=split]');await room(false);await press('[data-mode=whole]');await room(true);
    await press('[data-view=top]');await capture(path.join(folder,'hangar-top.png'));
    await press('[data-part=engine]');await delay(200);await capture(path.join(folder,'hangar-engine.png'));
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await press('#reset');await delay(220);await capture(path.join(folder,'hangar-mobile.png'));
    if(!await evaluate('document.body.scrollWidth<=innerWidth+1'))throw Error('Mobile width');
    if(errors.length||viewer.startsWith('file:')&&remoteRequests.length)throw Error(JSON.stringify({errors,remoteRequests}).slice(0,1000));
    console.log('Hangar, studio, persistence, front view, explosion, paint, mobile and console verified. '+folder);return;
  }
  if(process.argv[2]==='--liveries'){
    const folder=process.argv[3]?path.resolve(process.argv[3]):fs.mkdtempSync(path.join(tempRoot,'ng-paint-check-'));
    fs.mkdirSync(folder,{recursive:true});
    const file=offlineViewer;
    await call('Emulation.setDeviceMetricsOverride',{width:1440,height:820,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:file});await ready();
    await run('('+require('./inspection-views.cjs').installCameraProbe.toString()+')()');
    const press=selector=>run(`(async()=>{
      const button=document.querySelector(${JSON.stringify(selector)});button.click();
      if(button.dataset.livery){
        const deadline=performance.now()+30000;
        function applied(){
          if(button.getAttribute('aria-pressed')!=='true')return false;
          const app=window.__NG_TEST_APP__,q=typeof app?.paintState==='function'?app.paintState():app?.paintState;
          return !q || button.dataset.livery==='plain' || (q.quality==='hd'&&q.name===button.dataset.livery);
        }
        while(!applied()){
          if(performance.now()>deadline)throw Error('Paint was not committed: '+button.dataset.livery);
          await new Promise(requestAnimationFrame);
        }
      }
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`);
    const selected=type=>evaluate("document.querySelector('[data-"+type+"][aria-pressed=true]')?.dataset."+type);
    const finish=()=>evaluate("document.querySelector('#reflections').getAttribute('aria-checked')");
    if(await finish()!=='true')throw Error('First visit reflection state');
    if(await selected('livery')!=='peacock')throw Error('First visit livery');
    for(const paint of ['peacock','jinbei','plain']){
      await press('[data-view=side]');await press('[data-livery='+paint+']');await delay(180);
      if(await selected('livery')!==paint || await selected('view')!=='side')throw Error('Livery or camera changed');
      await capture(path.join(folder,paint+'-side.png'));
      await press('[data-photo=quarter]');await delay(180);await capture(path.join(folder,paint+'-quarter.png'));
      if(paint!=='plain'){
        // Calibrate the *actual* visible framebuffer. SwiftShader's MSAA
        // resolve can vary at triangle edges even in a perfectly static scene.
        // Every stable pixel must match exactly. A demonstrably unstable edge
        // is allowed one quantization step from a complete observed color.
        async function bodyPixels(mode){
          return run(`(async()=>{
            const scene=inspection.scene,app=scene.userData.lessonApp,r=app.renderer,c=app.nav.camera,gl=r.getContext();
            const canvas=r.domElement,rect=canvas.getBoundingClientRect();
            const sx=gl.drawingBufferWidth/rect.width,sy=gl.drawingBufferHeight/rect.height;
            const x=Math.round((410-rect.left)*sx),y=Math.round((rect.bottom-520)*sy);
            const w=Math.round(565*sx),h=Math.round(145*sy);
            if(x<0||y<0||x+w>canvas.width||y+h>canvas.height)throw Error('Body crop outside aircraft canvas');
            const mode=${JSON.stringify(mode)},bytes=new Uint8Array(w*h*4),pixels=new Uint32Array(bytes.buffer);
            let check=window.liveryPixels;
            if(mode==='calibrate')check=window.liveryPixels={variants:new Map(),maxDelta:0};
            function matchesEdge(observed,value){
              if(!observed)return false;
              for(const sample of observed){
                if((sample>>>24)!==(value>>>24))continue;
                let largest=0;
                for(let sh=0;sh<24;sh+=8)largest=Math.max(largest,Math.abs((sample>>>sh&255)-(value>>>sh&255)));
                if(largest<=1)return true;
              }
              return false;
            }
            const samples=mode==='calibrate'?24:mode==='restore'?4:1;
            let changed=0,unseen=0;
            for(let n=0;n<samples;n++){
              r.render(scene,c);gl.readPixels(x,y,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
              if(!check.reference){check.reference=pixels.slice();continue;}
              for(let i=0;i<pixels.length;i++){
                const expected=check.reference[i],actual=pixels[i];
                if(actual===expected)continue;
                if(mode==='calibrate'){
                  if(!check.variants.has(i))check.variants.set(i,new Set());
                  check.variants.get(i).add(actual);
                  for(let sh=0;sh<32;sh+=8)check.maxDelta=Math.max(check.maxDelta,Math.abs((expected>>>sh&255)-(actual>>>sh&255)));
                }else if(!matchesEdge(check.variants.get(i),actual)){unseen++;if(!changed)changed=i+1;}
              }
            }
            // Also measure without the MSAA resolve. Shared triangle edges
            // can still have different coverage, so calibrate this target
            // independently and compare each pixel with its own control set.
            const T=await import('three');
            if(!check.target){
              check.target=new T.WebGLRenderTarget(canvas.width,canvas.height,{samples:0});
              check.target.texture.colorSpace=r.outputColorSpace;
            }
            const oldTarget=r.getRenderTarget();
            let singleSampleChanged=0,singleUnexpected=null;
            check.singleVariants??=new Map();
            try{
              r.setRenderTarget(check.target);
              for(let n=0;n<samples;n++){
                r.render(scene,c);r.readRenderTargetPixels(check.target,x,y,w,h,bytes);
                if(!check.singleReference){check.singleReference=pixels.slice();continue;}
                for(let i=0;i<pixels.length;i++){
                  if(pixels[i]===check.singleReference[i])continue;
                  if(mode==='calibrate'){
                    if(!check.singleVariants.has(i))check.singleVariants.set(i,new Set());
                    check.singleVariants.get(i).add(pixels[i]);
                  }else if(!matchesEdge(check.singleVariants.get(i),pixels[i])){
                    singleSampleChanged++;
                    singleUnexpected??={x:i%w,y:Math.floor(i/w),before:check.singleReference[i],after:pixels[i]};
                  }
                }
              }
            }finally{r.setRenderTarget(oldTarget);}
            if(mode==='restore')check.target.dispose();
            return {width:w,height:h,samples,varyingPixels:check.variants.size,maxDelta:check.maxDelta,
              singleSampleChanged,singleUnexpected,singleVarying:check.singleVariants.size,unseen,firstUnexpected:changed?changed-1:null};
          })()`);
        }
        const glossy=await bodyPixels('calibrate');
        // At least 81,922 of the 81,925 screen pixels must be stable, with the
        // whole region independently verified again without multisampling.
        if(glossy.varyingPixels>3||glossy.singleVarying>3)throw Error('Unstable paint reference: '+JSON.stringify(glossy));
        await press('#reflections');
        const matte=await bodyPixels('matte');
        if(await finish()!=='false'||await selected('photo')!=='quarter'||Math.min(matte.unseen,matte.singleSampleChanged)<matte.width*matte.height/4)
          throw Error('Matte surface appearance or camera');
        await capture(path.join(folder,paint+'-matte.png'));
        await press('#reflections');
        const restored=await bodyPixels('restore');
        fs.writeFileSync(path.join(folder,paint+'-finish.json'),JSON.stringify({glossy,matte,restored},null,2));
        if(await finish()!=='true'||restored.unseen||restored.singleSampleChanged)throw Error('Restoring the original reflective finish: '+paint+' '+JSON.stringify(restored));
      }
      if(paint==='jinbei'){
        await press('[data-view=top]');await delay(180);await capture(path.join(folder,'jinbei-top.png'));
        await press('[data-view=side]');
        const h=await evaluate("document.querySelector('canvas').clientHeight");
        await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,x:530,y:420,clickCount:1});
        await call('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:530,y:420-h*.245});
        await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',x:530,y:420-h*.245,clickCount:1});
        await delay(1200);await capture(path.join(folder,'jinbei-belly.png'));
      }
    }
    await press('[data-mode=split]');await press('[data-livery=jinbei]');
    if(await selected('mode')!=='split')throw Error('Livery reset explosion');
    await press('[data-view=front]');await press('[data-livery=peacock]');
    if(await selected('view')!=='front'||await selected('mode')!=='split')throw Error('Livery reset current camera or exploded view');
    await press('#reflections');await press('[data-livery=jinbei]');await reloadReady();
    if(await selected('livery')!=='jinbei'||await finish()!=='false')throw Error('Stored appearance');
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await press('[data-livery=peacock]');await delay(160);
    // On a phone the controls below the sheet handle are inert until the
    // learner expands the workbench. Exercise the real keyboard path.
    await evaluate("document.querySelector('#sheet-handle').focus()");
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    if(!await evaluate("document.body.dataset.sheet==='half'"))throw Error('Keyboard did not open the mobile workbench');
    await evaluate("document.querySelector('#reflections').focus()");
    await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
    if(await finish()!=='true')throw Error('Keyboard reflection switch');
    if(!await evaluate("document.body.scrollWidth<=innerWidth+1"))throw Error('Mobile overflow');
    if(errors.length || remoteRequests.length)throw Error(JSON.stringify({errors,remoteRequests}).slice(0,1400));
    console.log('Offline paint, both viewing sides, exploded and front views, saved selection and mobile width verified. '+folder);
    return;
  }
  if(process.argv[2]==='--photos'){
    const folder=path.join('737-800','references','review');
    fs.mkdirSync(path.join(parent,folder),{recursive:true});
    const file=offlineViewer;
    for(const [name,width,height] of [['profile',1200,400],['quarter',1200,407],['wing',1521,412],['root',1200,489],['inlet',1500,1004]]){
      await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:name==='inlet'?2:1,mobile:false});
      await call('Page.navigate',{url:file+'?capture=1&photo='+name});
      await ready();
      if(!await evaluate("document.querySelector('#viewport').dataset.photo==="+JSON.stringify(name)))throw Error('Wrong view: '+name);
      await delay(200);await capture(path.join(folder,'model-'+name+'.png'));
    }
    if(errors.length)throw Error(errors.join('; '));
    console.log('Captured five WebGL photo views.');return;
  }
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:process.argv[2]||offlineViewer});
  await ready();await delay(400);
  async function waitForUI(expression,label){
    const start=Date.now();
    while(Date.now()-start<30000){
      if(errors.length)throw Error(errors.join('\n'));
      if(await evaluate(expression))return;
      await delay(60);
    }
    throw Error('Timed out waiting for '+label);
  }
  await capture('737-800 整机预览.png');
  await evaluate("document.querySelector('[data-view=front]').click()");
  await waitForUI("document.querySelector('[data-view=front]').getAttribute('aria-pressed')==='true'&&!document.querySelector('#cad,#cad-note')",'front camera');
  await capture('737-800 正视图核对.png');
  await evaluate("document.querySelector('[data-mode=split]').click();document.querySelector('[data-view=iso]').click()");
  await delay(850);
  if(!await evaluate("document.querySelector('[data-mode=split]').getAttribute('aria-pressed')==='true' && document.querySelector('[data-view=iso]').getAttribute('aria-pressed')==='true'"))throw Error('separation state');
  await evaluate("document.querySelector('[data-part=engine]').click()");
  await waitForUI("document.querySelector('#part-title').textContent==='发动机' && ['1','-1'].includes(document.querySelector('#viewport').dataset.engineSide)",'engine selection and installed quarter section');
  await delay(140);await capture('737-800 发动机核对.png');
  if(await evaluate("!!document.querySelector('#sources,#reference,#offline-review,a[href*=\"review/index\"]')"))throw Error('Archived reference UI present');
  await evaluate("document.querySelector('#reset').click()");
  for(const shot of ['profile','quarter','wing','root','inlet']){
    await evaluate("document.querySelector('button[data-photo="+shot+"]').click()");
    await waitForUI("document.querySelector('#viewport').dataset.photo==="+JSON.stringify(shot),'photo preset '+shot);
  }
  await evaluate("document.querySelector('[data-view=side]').click()");
  await waitForUI("document.querySelector('[data-view=side]').getAttribute('aria-pressed')==='true' && !document.querySelector('#viewport').dataset.photo",'side camera after nose photo');
  if(externalViewer)remoteRequests.length=0;
  await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await call('Page.navigate',{url:offlineViewer});
  await delay(200);await ready();
  const mobile=await evaluate("({width:innerWidth,body:document.body.scrollWidth,canvas:document.querySelector('canvas').clientWidth})");
  if(mobile.body>mobile.width+1 || mobile.canvas<350)throw Error('mobile layout '+JSON.stringify(mobile));
  await evaluate("document.querySelector('[data-mode=split]').click();document.querySelector('#plus').click()");
  await delay(320);
  if(await evaluate("!!document.querySelector('#sources,#reference,#offline-review')"))throw Error('Legacy mobile gallery');
  const unavailable=await require('./webgl-unavailable-check.cjs')({call,run,errors},
    {aircraft:offlineViewer,engine:new URL('CFM56-7B 发动机剖视.html',offlineViewer).href});
  if(remoteRequests.length || errors.length)throw Error(JSON.stringify({remoteRequests,errors}).slice(0,1500));
  console.log('Verified desktop WebGL, five camera presets, explosion, engine selection, offline mobile HTML and text-only fallback.',mobile,unavailable);
}
verify().then(()=>{
  if(errors.length||(!onlineChecks.has(process.argv[2])&&!process.argv.slice(2).some(arg=>/^https?:/.test(arg))&&remoteRequests.length))
    throw Error(JSON.stringify({errors,remoteRequests}).slice(0,1600));
  console.log('Console errors:',errors.length,'HTTP(S) requests:',remoteRequests.length);
}).catch(async e=>{
  // A Windows launcher may hand off to another process before it opens the
  // inherited pipes. Try the same browser on loopback before changing engines.
  // Once the first CDP response arrived, every subsequent failure is final.
  if(!receivedResponses&&closed){
    let retryEnv,message;
    if(!useSocket&&browser.exitCode===0&&!browser.signalCode&&!process.env.NG_VERIFY_TRANSPORT){
      retryEnv={NG_VERIFY_TRANSPORT:'socket'};
      message='Launcher exited before CDP startup; retrying the same browser on loopback.';
    }else if(!process.env.NG_VERIFY_BROWSER){
      const local=process.env.LOCALAPPDATA||'';
      const alternatives=[
        process.env.ProgramFiles&&path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),
        path.join(local,'Google/Chrome/Application/chrome.exe'),
        path.join(local,'Programs/Quark/quark.exe'),
      ];
      const alternate=alternatives.find(file=>file&&fs.existsSync(file));
      if(alternate){
        retryEnv={NG_VERIFY_BROWSER:alternate};
        message='Browser unavailable before CDP startup; verifying with '+alternate;
      }
    }
    if(retryEnv){
      clearTimeout(timer);
      try{await closeBrowser();}catch{return;} // The finalizer reports cleanup errors.
      console.log(message);
      const child=spawn(process.execPath,process.argv.slice(1),{stdio:'inherit',windowsHide:true,
        env:{...process.env,...retryEnv}});
      process.exitCode=await new Promise(resolve=>{
        child.once('error',()=>resolve(1));child.once('close',code=>resolve(code??1));
      });
      return;
    }
  }
  console.error(e.message);
  for(const error of errors)console.error(error);
  if(observingPage)console.log('Console errors:',errors.length,'HTTP(S) requests:',remoteRequests.length);
  process.exitCode=process.exitCode||1;
}).finally(async()=>{
  clearTimeout(timer);
  try{await closeBrowser();}catch(e){console.error(e.message);process.exitCode=process.exitCode||1;}
});
