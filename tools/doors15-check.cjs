const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {fileURLToPath}=require('node:url');
const {setTimeout:delay}=require('node:timers/promises');

const {installCameraProbe}=require('./inspection-views.cjs');

// Instrument existing named callbacks and generator calls. No app methods are
// replaced, no clocks are advanced, and generator results are returned unchanged.
function installSlices(){
  const nativeTimer=window.setTimeout,nativeRaf=window.requestAnimationFrame;
  const prototype=Object.getPrototypeOf(Object.getPrototypeOf((function*(){})()));
  const next=prototype.next, data=window.doorSlices={rows:[],active:null};
  let current=null,depth=0,rafTime=null;
  window.requestAnimationFrame=function(cb){
    return nativeRaf.call(this,function(time){const old=rafTime;rafTime=time;try{return cb.call(this,time);}finally{rafTime=old;}});
  };
  window.setTimeout=function(callback,time,...more){
    if(typeof callback!=='function'||callback.name!=='runSlices')return nativeTimer.apply(this,arguments);
    const scheduledOnFrame=rafTime;
    return nativeTimer.call(this,function(...args){
      if(!data.active)return callback.apply(this,args);
      const slice={id:data.active.id,case:data.active.case,scheduledOnFrame,startMs:performance.now(),steps:[],slowNested:[]};
      current=slice;
      try{return callback.apply(this,args);}
      finally{
        const end=performance.now();slice.ms=end-slice.startMs;current=null;
        for(let i=0;i<slice.steps.length;i++){
          let s=slice.steps[i];s.withPublishMs=(slice.steps[i+1]?.startMs??end)-s.startMs;
          s.publishAndDispatchMs=Math.max(0,s.withPublishMs-s.generatorMs);
        }
        data.rows.push(slice);
      }
    },time,...more);
  };
  prototype.next=function(...args){
    if(!current)return next.apply(this,args);
    const started=performance.now(),level=depth++;let result;
    try{return result=next.apply(this,args);}
    finally{
      depth--;const end=performance.now(),generatorMs=end-started;
      const obj=result?.value;
      if(level===0)current.steps.push({startMs:started,generatorMs,done:!!result?.done,
        emitted:obj?.isObject3D?obj.name||obj.type:null});
      // Capture names above a slow delegated iterator only after timing it.
      if(generatorMs>6&&level>0&&current.slowNested.length<4)
        current.slowNested.push({depth:level,generatorMs,callers:new Error().stack?.split('\n').slice(2,7).map(x=>x.replace(/blob:[^ )]+/g,'bundle'))});
    }
  };
}

// The pose change commands are ordinary workbench button handlers. Observe the
// production camera submission; post its next command after Three returns.
async function testDoor(id,action){
  const app=inspection.scene.userData.lessonApp,p=app.panels.get(id);
  const button=document.querySelector('[data-panel-toggle="'+id+'"]');
  if(!button||app.instantMotion()||p.value||p.target||p.detailReady)throw Error('Expected cold animated '+id);
  const start=performance.now(),records=[],commands=[];
  const ids=()=>{
    const nodes=id==='radome'?[app.root.getObjectByName('weather-radar-and-pressure-bulkhead')]:
      [p.leaf.getObjectByName('door-inner-fittings'),p.fixedInterferenceMeshes().find(o=>o.name==='doorway-frame')];
    return nodes.map(n=>n&&({uuid:n.uuid,visible:(()=>{for(let b=n;b;b=b.parent)if(!b.visible)return false;return true;})()}));
  };
  function click(label){
    const before=p.value;button.click();commands.push({label,ms:performance.now()-start,before,value:p.value,target:p.target,detailReady:p.detailReady});
  }
  const renderer=app.renderer,render=renderer.render;
  let stage='opening',openAt,lowest,oldIds,stamp,closedAt=-1,firstCloseValue,readyAt,previousValue;
  let pending=false,nudge=0;
  const task=(fn)=>{pending=true;queueMicrotask(()=>{pending=false;try{fn();}catch(e){reject(e);}});};
  let resolve,reject;
  const completion=new Promise((res,rej)=>{resolve=res;reject=rej;});
  const timer=setTimeout(()=>reject(Error(id+' stalled in '+stage+' '+JSON.stringify({commands,last:records.at(-1)}))),60000);
  const probe=window.doorSlices;probe.active={id,case:action};
  renderer.render=function(...args){
    const out=render.apply(this,args);
    if(args[0]!==app.scene||args[1]!==app.nav.camera||renderer.getRenderTarget()!==null)return out;
    const now=performance.now()-start,v=p.value,t=p.target,detail=p.detailReady;
    const pose=p.leaf.matrix.elements.slice();
    records.push({ms:now,value:v,target:t,detailReady:detail,stage,pose});
    if(detail&&readyAt===undefined)readyAt=now;
    if(pending)return out;
    if(stage==='cancelled'){
      if(v!==0||t!==0){reject(Error(id+' stale open published after cancellation'));return out;}
      if(detail&&closedAt<0)closedAt=now;
      if(closedAt>=0&&now-closedAt>=140){
        if(ids().some(n=>!n||n.visible))reject(Error('Cancelled interior remained visible '+id));else resolve();
      }
      // The lesson may rightly sleep after a cancelled command. Request the
      // three independent audit frames without changing the pose.
      else if(!nudge)nudge=setTimeout(()=>{nudge=0;app.invalidate();},75);
    }else if(stage==='opening'&&v>.095&&v<.89){
      openAt=v;task(()=>{stage='closing';click('reverse-while-opening');});
    }else if(stage==='closing'&&v<openAt*.65&&v>0){
      lowest=v;firstCloseValue=v;task(()=>{stage='reopening';click('reverse-while-closing');});
    }else if(stage==='reopening'&&v===1&&t===1&&detail){
      oldIds=ids();
      if(oldIds.some(n=>!n?.visible)){reject(Error('Incomplete opened interior '+id));return out;}
      task(()=>{stage='closing-full';click('close-and-check-cache');});
    }else if(stage==='closing-full'&&v===0&&t===0){
      const hidden=ids();if(hidden.some((n,i)=>!n||n.uuid!==oldIds[i].uuid||n.visible)){reject(Error('Closed interior still visible or rebuilt '+id));return out;}
      task(()=>{stage='reopening-full';click('hot-reopen');});
    }else if(stage==='reopening-full'&&v===1&&t===1&&detail){
      const final=ids();if(final.some((n,i)=>!n?.visible||n.uuid!==oldIds[i].uuid))reject(Error('Cold and hot interior identities differ '+id));else resolve();
    }
    if(stamp&&stage===stamp&&previousValue!==undefined){
      if(((stage==='opening'||stage.startsWith('reopening'))&&v<previousValue-1e-6)||
        ((stage==='closing'||stage==='closing-full')&&v>previousValue+1e-6))reject(Error(id+' moved against current command'));
    }
    stamp=stage;previousValue=v;return out;
  };
  try{
    click('cold-open');
    if(action==='immediate-cancel'){
      stage='cancelled';click('cancel-pending-open');
      if(p.target!==0)throw Error('Cancellation did not change requested target');
      app.invalidate();
    }
    await completion;
    const slices=probe.rows.filter(x=>x.id===id&&x.case===action);
    if(!slices.length||!slices.every(s=>s.steps.length))throw Error('Production slice/iterator not observed for '+id);
    if(action!=='immediate-cancel'&&(!records.some(r=>r.value>0&&r.value<openAt)||!firstCloseValue||
        !records.some(r=>r.stage==='reopening'&&r.value>firstCloseValue&&r.value<1)))
      throw Error('Missing intermediate poses while reversing '+id);
    const maxStep=slices.flatMap(s=>s.steps).sort((a,b)=>b.withPublishMs-a.withPublishMs)[0];
    const frameTotals=new Map();
    for(const s of slices){
      if(s.scheduledOnFrame===null)throw Error('Unable to attribute doorway time slice to its scheduling RAF');
      frameTotals.set(s.scheduledOnFrame,(frameTotals.get(s.scheduledOnFrame)||0)+s.ms);
    }
    return {id,action,commands,openAt,lowest,readyAt,identity:oldIds??ids(),frames:records,detailSlices:slices,
      sliceStats:{count:slices.length,steps:slices.reduce((n,s)=>n+s.steps.length,0),maxSliceMs:Math.max(...slices.map(s=>s.ms)),
        over6ms:slices.filter(s=>s.ms>6).length,maxPerScheduledFrameMs:Math.max(...frameTotals.values()),
        over6msFrames:[...frameTotals.values()].filter(ms=>ms>6).length,maxIndividualGeneratorMs:Math.max(...slices.flatMap(s=>s.steps.map(x=>x.generatorMs))),
        maxIndivisibleScheduledStep:maxStep}};
  }finally{probe.active=null;renderer.render=render;clearTimeout(timer);clearTimeout(nudge);}
}

async function placardCamera(distance){
  const T=await import('three'),app=inspection.scene.userData.lessonApp,p=app.panels.get('door-l1');
  if(p.value!==1||!p.detailReady)throw Error('L1 not fully open for placard photograph');
  const ink=p.leaf.getObjectByName('door-opening-and-slide-placards'),g=ink.geometry;
  const {position,uv}=g.attributes,map=ink.material.map,labels=map.userData.placardRects;
  const samples=['EXIT','SLIDE ARMED'].map(label=>{
    const [l,t,r,b]=labels[label],vertices=[];
    for(let i=0;i<uv.count;i++){
      const x=uv.getX(i)*map.image.width,y=(1-uv.getY(i))*map.image.height;
      if(x>=l-.005&&x<=r+.005&&y>=t-.005&&y<=b+.005)vertices.push(ink.localToWorld(new T.Vector3().fromBufferAttribute(position,i)));
    }
    if(!vertices.length)throw Error('No production vertices '+label);
    return {label,vertices,centre:vertices.reduce((a,b)=>a.add(b),new T.Vector3()).multiplyScalar(1/vertices.length)};
  });
  const target=samples[0].centre.clone().lerp(samples[1].centre,.5);
  const norm=new T.Vector3(0,0,-1).transformDirection(ink.matrixWorld);
  const side=new T.Vector3(1,0,0).transformDirection(ink.matrixWorld);
  const hits=[],ray=new T.Raycaster();
  app.root.updateWorldMatrix(true,true);
  app.root.traverseVisible(o=>{if(o.isMesh&&!o.userData.renderBatch&&o!==ink&&[].concat(o.material).some(m=>m.visible&&(!m.transparent||m.opacity>.7)))hits.push(o);});
  let chosen;
  for(const vertical of [0,.18,.38,-.12])for(const along of [0,.3,-.3,.65,-.65,1,-1]){
    const offset=norm.clone().addScaledVector(side,along);offset.y+=vertical;offset.normalize().multiplyScalar(distance);
    const eye=target.clone().add(offset);
    if(eye.y<.25||chosen)continue;
    const clear=samples.every(({centre})=>{
      const direction=centre.clone().sub(eye);ray.near=.005;ray.far=direction.length()-.0005;
      ray.set(eye,direction.normalize());return !ray.intersectObjects(hits,false).length;
    });
    if(clear)chosen=offset;
  }
  if(!chosen)throw Error('No unobstructed real L1 placard view at '+distance+' m');
  app.nav.lookFrom(target.toArray(),chosen.toArray(),true,[0,1,0],42);
  for(let i=0;i<150&&app.nav.flight.active;i++)app.nav.advanceFlight(.1,false);
  app.invalidate();
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const cam=app.nav.camera,rect=app.renderer.domElement.getBoundingClientRect();
  const pixels=samples.map(({label,vertices})=>{
    const box=new T.Box2();for(const v of vertices){const a=v.clone().project(cam);box.expandByPoint(new T.Vector2(.5*(a.x+1)*rect.width,.5*(1-a.y)*rect.height));}
    const size=box.getSize(new T.Vector2());
    return {label,boundsCssPx:[box.min.toArray(),box.max.toArray()],sizeCssPx:size.toArray()};
  });
  return {distanceM:cam.position.distanceTo(target),target:target.toArray(),eye:cam.position.toArray(),pixels,atlas:[map.image.width,map.image.height]};
}

async function suite({run,call,ready,offlineViewer,folder,capture,errors,remoteRequests}){
  const report={htmlSha256:crypto.createHash('sha256').update(fs.readFileSync(fileURLToPath(offlineViewer))).digest('hex'),
    note:'Wall-clock duration of whole production timers and individual top-level generator steps including synchronous publish; GPU image submission is not compositor presentation.',
    cases:[],placards:[]};
  const save=()=>fs.writeFileSync(path.join(folder,'door-followup.json'),JSON.stringify(report,null,2));
  const evaluate=text=>run('window.heldDoorAudit=Promise.resolve().then(()=>('+text+'))');
  const until=async(expr)=>{const end=Date.now()+120000;while(Date.now()<end){if(await run(expr))return;await delay(40);}throw Error('Timed out '+expr);};
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+installSlices.toString()+')()'});
  await call('Emulation.setDeviceMetricsOverride',{width:1360,height:900,deviceScaleFactor:1,mobile:false});
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  let trial=0;
  for(const [id,view] of [['radome','probes'],['cargo-forward','cargo'],['door-l1','entry']]){
    for(const action of ['immediate-cancel','moving-reversal']){
      const url=offlineViewer+'?environment=studio&livery=plain&door-audit='+ ++trial;
      await call('Page.navigate',{url});await until('location.href==='+JSON.stringify(url));await ready();
      await evaluate('('+installCameraProbe.toString()+')()');
      await run("document.querySelector('[data-photo=quarter]').click()");
      await until('!!window.inspection?.scene?.userData.lessonApp');
      await run("document.querySelector('[data-photo="+view+"]').click()");
      await until("studyModules.warm.status==='complete'&&!inspection.scene.userData.lessonApp.nav.flight.active");
      await evaluate('inspection.scene.userData.lessonApp.batches.whenSettled()');
      const row=await evaluate('('+testDoor.toString()+')('+JSON.stringify(id)+','+JSON.stringify(action)+')');
      report.cases.push(row);save();
      console.log(id,action,JSON.stringify(row.sliceStats));
    }
  }
  for(const [name,dist] of [['near',.75],['far',4.2]]){
    const view=await evaluate('('+placardCamera.toString()+')('+dist+')');
    assert.ok(Math.abs(view.distanceM-dist)<.03);
    const file='L1-placards-'+name+'.png';await capture(path.join(folder,file));
    report.placards.push({...view,file});save();
  }
  for(const [i,row] of report.placards[1].pixels.entries()){
    assert.ok(row.sizeCssPx[0]<report.placards[0].pixels[i].sizeCssPx[0]*.3&&row.sizeCssPx[0]>2);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(remoteRequests,[]);
  report.consoleErrors=errors;report.httpRequests=remoteRequests;
  report.allSlicesAtMost6ms=report.cases.every(r=>r.sliceStats.over6msFrames===0);
  save();return report;
}

module.exports=suite;
