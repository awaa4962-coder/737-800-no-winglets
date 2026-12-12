'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

function monitorTextures(){
  const uploads=window.browseTextures=[];
  for(const name of ['texSubImage2D','texImage2D']){
    const original=WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name]=function(...v){
      const result=original.apply(this,v);
      const image=v.at(-1),w=image?.width??(v.length>=9?v[name==='texImage2D'?3:4]:0),
        h=image?.height??(v.length>=9?v[name==='texImage2D'?4:5]:0);
      if(v[1]===0&&((w===2048&&h===1365)||(w===1536&&h===1024)||(w===4096&&h===1024)||(w===1024&&h===1024))){
        const c=window.browseLab?.app.paintChart.state.committed;
        const tile=c&&[c.side,c.left,c.bottom,c.width,c.epoch,c.pixelWidth,c.pixelHeight].join(',');
        uploads.push({t:performance.now(),w,h,method:name,tile});
      }
      return result;
    };
  }
}

function installStudy(){
  const app=inspection.scene.userData.lessonApp,scene=app.scene,renderer=app.renderer,canvas=renderer.domElement;
  const rect=()=>{const b=canvas.getBoundingClientRect();return [Math.round(b.left+b.width*.44),Math.round(b.top+b.height*.51)]};
  let pointer,job,serial=0;const presented=scene.onAfterRender;
  canvas.addEventListener('pointerdown',e=>{if(e.isTrusted)pointer=e.pointerId;},{capture:true});
  const pose=()=>[...app.nav.camera.matrixWorld.elements,...app.nav.camera.projectionMatrix.elements];
  const tileKey=t=>t&&[t.side,t.left,t.bottom,t.width,t.epoch,t.pixelWidth,t.pixelHeight].join(',');
  scene.onAfterRender=function(...args){
    presented.apply(this,args);if(args[2]!==app.nav.camera||renderer.getRenderTarget()!==null)return;
    serial++;if(!job)return;
    const now=performance.now(),{state,stats}=app.paintChart,paint=app.paintState;
    const row={t:now,serial,input:job.inputs.length,key:tileKey(state.committed),desired:tileKey(state.desired),inFlight:state.inFlight,
      active:state.active,tile:state.committed?.pixelWidth??0,commits:stats.commits,quality:paint.quality,livery:paint.name,
      ratio:renderer.getPixelRatio(),moving:!!scene.userData.renderMetrics.viewChanging,pose:pose()};
    job.frames.push(row);if(job.id==='hd'&&job.switchAt!=null&&job.hdAt==null&&paint.name==='jinbei'&&paint.quality==='hd'&&
      browseTextures.some(u=>u.t>=job.switchAt&&u.t<=now&&u.w===4096&&u.h===1024))job.hdAt=now;
    if(job.id==='zoom-stop'&&job.release!=null&&job.end==null&&row.key&&row.key===row.desired&&!row.inFlight&&row.active&&row.tile===2048&&
      browseTextures.some(u=>u.t>job.start&&u.t<=now&&u.w===2048&&u.h===1365&&u.tile===row.key))job.end=now;
  };
  const point=rect();
  window.browseLab={app,point,waitForPointer:()=>Number.isFinite(pointer),
    async sample(id){
      const a=job={id,inputs:[],frames:[],start:null,release:null,end:null,switchAt:null,hdAt:null,
        initialPose:pose(),viewport:[canvas.clientWidth,canvas.clientHeight],point,steps:112};
      let awaiting=null;const initialUploads=browseTextures.length;
      async function play(){
        const endAt=performance.now()+120000;
        await new Promise((resolve,reject)=>{
          function next(){
            const t=performance.now();
            if(t>endAt){reject(Error(id+' timeout inputs='+a.inputs.length+' frames='+a.frames.length+' state='+
              JSON.stringify({paint:app.paintState.name,quality:app.paintState.quality,tile:app.paintChart.state,uploads:browseTextures.slice(-4)})));return;}
            if(a.end!==null){resolve();return;}
            if(awaiting!==null&&serial===awaiting){requestAnimationFrame(next);return;}
            if(a.inputs.length===a.steps||id==='hd'&&a.inputs.length>a.steps){
              if(id==='hd'&&(a.hdAt==null||a.frames.filter(r=>r.t>a.hdAt).length<30)){
                // Keep the same physical input stream running through a slow upload; never synthesize idle 'HD frames'.
              }else{
                a.release??=t;
                if(id!=='zoom-stop'){a.end=a.frames.at(-1).t;resolve();return;}
                // Once the final wheel event has produced a frame, wait for the actual final full resolution tile.
                // If it was already presented on that frame, no synthetic post-stop frame is required.
                const r=a.frames.at(-1);
                if(r.active&&r.key===r.desired&&r.tile===2048&&!r.inFlight&&
                  browseTextures.some(u=>u.t>a.start&&u.t<=r.t&&u.w===2048&&u.h===1365&&u.tile===r.key)){
                  a.end=r.t;a.highAlreadyReady=true;resolve();return;
                }
                requestAnimationFrame(next);return;
              }
            }
            const i=a.inputs.length;a.start??=t;
            if(id==='hd'&&i===36){
              a.switchAt=performance.now();document.querySelector('[data-livery=jinbei]').click();
            }
            const x=point[0]+(id==='zoom-stop'?0:49*Math.sin((i+1)*Math.PI/56));
            const y=point[1]+(id==='zoom-stop'?0:12*Math.sin((i+1)*Math.PI/34));
            // PointerEvent client coordinates may be rounded by a browser. Ensure each
            // input actually moves at least one whole CSS pixel, including wave crests.
            const dy=id==='zoom-stop'?0:(i%2?2:-2);
            a.inputs.push({i,t,x,y:y+dy});awaiting=serial;
            if(id==='zoom-stop')canvas.dispatchEvent(new WheelEvent('wheel',{clientX:x,clientY:y,deltaY:-34,deltaMode:0,bubbles:true,cancelable:true}));
            else canvas.dispatchEvent(new PointerEvent('pointermove',{pointerId:pointer,pointerType:'mouse',isPrimary:true,clientX:x,clientY:y+dy,buttons:1,bubbles:true,cancelable:true}));
            requestAnimationFrame(next);
          }
          requestAnimationFrame(next);
        });
      }
      try{await play();
        // Natural quiescence is its own observation. No rendering or invalidation is forced.
        const observeIdle=performance.now();await new Promise(r=>setTimeout(r,850));a.idleEnd=performance.now();a.observeIdle=observeIdle;
        a.uploads=browseTextures.slice(initialUploads);a.finalPose=pose();return a;
      }finally{job=null;}
    }};
}

function summary(values){
  const v=values.slice().sort((a,b)=>a-b);const q=p=>v.length?v[Math.ceil(v.length*p)-1]:null;
  return {n:v.length,p95:q(.95),p99:q(.99),max:v.at(-1)??null};
}
function analyse(a){
  const frames=a.frames.filter(r=>r.t>=a.start&&r.t<=a.end);assert.ok(frames.length>=102,a.id+' insufficient active frames '+frames.length);
  // The first input-to-submit latency is not an interframe interval.
  const intervals=frames.slice(1).map((r,i)=>({from:frames[i].t,to:r.t,ms:r.t-frames[i].t}));
  const changing=frames.filter((r,i)=>i&&r.pose.some((v,j)=>Math.abs(v-frames[i-1].pose[j])>1e-10)).length;
  assert.ok(changing>=95,a.id+' camera failed to follow inputs: '+changing);
  let parts={};
  if(a.id==='hd'){
    assert(a.hdAt>=a.switchAt&&a.switchAt>=a.start);
    parts=Object.fromEntries(Object.entries({before:r=>r.to<a.switchAt,during:r=>r.from<a.hdAt&&r.to>=a.switchAt,
      after:r=>r.from>=a.hdAt}).map(([k,f])=>[k,summary(intervals.filter(f).map(r=>r.ms))]));
    assert(parts.before.n>=25&&parts.after.n>=25&&parts.during.n>=1,'HD transition not captured');
  }else if(a.id==='zoom-stop'){
    assert(a.highAlreadyReady||a.frames.some(r=>r.t===a.end&&r.tile===2048&&r.active&&r.key===r.desired));
    parts={wheel:summary(intervals.filter(r=>r.to<=a.release).map(r=>r.ms)),
      settle:summary(intervals.filter(r=>r.to>a.release).map(r=>r.ms))};
  }
  const idle=a.frames.filter(r=>r.t>a.end&&r.t<=a.idleEnd);
  const idleIntervals=idle.map((r,i)=>r.t-(i?idle[i-1].t:a.end));
  return {frameInterval:summary(intervals.map(r=>r.ms)),startMs:a.start,firstInputToSubmitMs:frames[0].t-a.start,releaseMs:a.release,endMs:a.end,inputs:a.inputs.length,
    changedCameraFrames:changing,stages:parts,switchMs:a.switchAt,hdPresentedMs:a.hdAt,alreadyPresentedOnLastWheel:!!a.highAlreadyReady,
    idle:{observedMs:a.idleEnd-a.end,frameInterval:summary(idleIntervals),timeSinceLastSubmissionMs:a.idleEnd-(idle.at(-1)?.t??a.end)}};
}

module.exports=async({run,call,ready,offlineViewer,folder,errors,remoteRequests,trajectories=['orbit','zoom-stop','hd']})=>{
  fs.mkdirSync(folder,{recursive:true});
  const stack=process.env.NG_VERIFY_ANGLE||'swiftshader',src=x=>'('+x.toString()+')()';
  async function until(expression){
    const end=Date.now()+120000;do{if(await run(expression))return;await delay(50);}while(Date.now()<end);
    throw Error('Timed out: '+expression);
  }
  await call('Page.addScriptToEvaluateOnNewDocument',{source:src(monitorTextures)});
  await call('Emulation.setDeviceMetricsOverride',{width:1094,height:828,deviceScaleFactor:1,mobile:false});
  const {fileURLToPath}=require('node:url');
  const {createHash}=require('node:crypto');
  const htmlSha256=createHash('sha256').update(fs.readFileSync(fileURLToPath(offlineViewer))).digest('hex');
  const report={method:'browse-v2-per-submitted-frame',release:process.env.BROWSE_REVISION??(process.env.NG_PHASE15_BASELINE==='1'?'14.1':'15'),
    runId:process.env.BROWSE_RUN_ID,htmlSha256,stack,browsing:{}};
  for(const id of trajectories){
    const url=offlineViewer+'?environment=studio&livery='+ (id==='zoom-stop'?'peacock':'plain')+'&browseStudy='+id;
    await call('Page.navigate',{url});await until('location.href==='+JSON.stringify(url));await ready();
    await run(src(installCameraProbe));await run("document.querySelector('[data-photo=quarter]').click()");await until('inspection.scene&&inspection.orbit');
    await run(src(installStudy));await until("studyModules.warm.status==='complete'&&!browseLab.app.nav.flight.active");
    await run('browseLab.app.batches?.whenSettled?.().then(()=>true)');
    if(id==='zoom-stop')await until("browseLab.app.paintState.quality==='hd'");
    const settings=id==='zoom-stop'?[[354,844,76],[0,.02,1],23]:[[704,814,0],[-.83,.48,1],42];
    await run('inspection.pose(...'+JSON.stringify(settings)+')');
    await delay(280);
    const adapter=await run("(()=>{const gl=browseLab.app.renderer.getContext(),e=gl.getExtension('WEBGL_debug_renderer_info');return gl.getParameter(e?.UNMASKED_RENDERER_WEBGL??gl.RENDERER);})()");
    if(stack==='d3d11'){assert.match(adapter,/Direct3D11|D3D11/i);assert.doesNotMatch(adapter,/swiftshader|basic render|warp/i);}else assert.match(adapter,/swiftshader/i);
    report.adapter=adapter;const [x,y]=await run('browseLab.point');
    if(id!=='zoom-stop'){await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,x,y,clickCount:1});await until('browseLab.waitForPointer()');}
    let raw;
    try{raw=await run('browseLab.sample('+JSON.stringify(id)+')');}
    finally{if(id!=='zoom-stop')await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,x,y});}
    raw.camera=settings;fs.writeFileSync(path.join(folder,id+'-raw.json'),JSON.stringify(raw));
    report.browsing[id]=analyse(raw);fs.writeFileSync(path.join(folder,'browse-study.json'),JSON.stringify(report,null,2));
  }
  assert.equal(errors.length,0);assert.equal(remoteRequests.length,0);report.consoleErrors=0;report.httpRequests=0;
  fs.writeFileSync(path.join(folder,'browse-study.json'),JSON.stringify(report,null,2));
  return report;
};
module.exports.analyse=analyse;
