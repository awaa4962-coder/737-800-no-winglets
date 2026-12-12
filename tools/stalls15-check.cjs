const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

// Record JS callback duration separately from the interval between presented
// scenes. A delayed frame alone does not identify a main-thread stall.
function instrument(){
  const q=window.frameTrace={samples:null,compile:0,link:0,observers:[]};
  for(const [method,key] of [['compileShader','compile'],['linkProgram','link']]){
    const original=WebGL2RenderingContext.prototype[method];
    WebGL2RenderingContext.prototype[method]=function(...args){q[key]++;return original.apply(this,args);};
  }
  for(const type of ['longtask','long-animation-frame']){
    if(!PerformanceObserver.supportedEntryTypes.includes(type))continue;
    const accept=entries=>{const a=q.samples;if(a)for(const e of entries){
      if(e.startTime+e.duration<=a.start)continue;
      if(type==='longtask')a.long.push({start:e.startTime-a.start,ms:e.duration});
      else a.loaf.push({start:e.startTime-a.start,ms:e.duration,blockingMs:e.blockingDuration});
    }};
    const obs=new PerformanceObserver(list=>accept(list.getEntries()));obs.observe({type});q.observers.push(()=>accept(obs.takeRecords()));
  }
  const raf=requestAnimationFrame;
  window.requestAnimationFrame=fn=>raf(t=>{
    const a=q.samples,at=performance.now(),token={};q.callback=token;
    try{return fn(t);}finally{q.callback=null;if(a){
      const duration=performance.now()-at;a.cpu.push(duration);
      if(a.firstToken===token)a.firstCallback=duration;
    }}
  });
}

// Main-scene submission observer. Shadow draws, scratch passes, invisible
// objects and zero-sized proxy draws do not advance the production milestones.
function drawWitness(app,id,side){
  const p=app.panels.get(id),mount=id==='section'?app.assemblies.find(a=>a.id==='engine'&&a.group.userData.engineSide===side)?.group:null;
  const skin=p?.skin,leaf=p?.leaf,nacelle=mount?.getObjectByName('nacelle'),faces=mount?.getObjectByName('nacelle-cut-faces');
  const base=new WeakMap();nacelle?.traverse(o=>{if(o.isMesh)base.set(o,o.geometry);});
  let flags=0,inner,core,cuts,started=false;
  const centre=mount?app.nav.camera.position.clone():null;
  const proxyBuckets=new WeakMap(),eligible=new Map();
  let legacyFixed=false,roleCache=new WeakMap();
  function logical(o,g,m){
    if(!o.isMesh)return 0;
    let flags=0;
    if(leaf){
      if(o===skin)flags|=1;
      for(let n=o;n;n=n.parent){
        if(n===inner){flags|=3;break;}
        if(n===leaf){flags|=1;break;}
        if(n.name==='weather-radar-and-pressure-bulkhead'&&id==='radome'||n.userData.batchScope===id||n.userData.batchScope==='panel:'+id){flags|=2;break;}
      }
    }else if(mount){
      if(m.clippingPlanes===cuts&&cuts)flags|=1;
      const original=base.get(o);
      if(original&&original!==g){
        const nativeCount=original.index?.count??original.attributes.position.count;
        if(!app.engineSection.stats?.cold||g.drawRange.count<nativeCount)flags|=9;
      }
      for(let n=o;n;n=n.parent){
        if(n===core){
          let physical=!app.engineSection.stats?.cold;
          for(let part=o;!physical&&part&&part!==core;part=part.parent){
            if(/pressure-spool|case-sector|case-cut-edge/.test(part.name))physical=true;
          }
          if(physical)flags|=3;
          break;
        }
        if(n===faces){flags|=5;break;}
      }
    }
    return flags;
  }
  function mark(o,g,m){
    if(!o.userData.renderBatch){flags|=logical(o,g,m);return;}
    // Both revisions assign the selected shell's private clipping material.
    // A legacy merge has no slot API; uniform material/order can prove
    // fixed geometry only if every eligible source for that pair is fixed.
    if(cuts&&m.clippingPlanes===cuts){
      flags|=1;if(eligible.get(m)?.get(o.renderOrder)===true)flags|=8;
    }
    if(!app.batches?.entries)return;
    const positions=g.attributes.position;
    let b=proxyBuckets.get(positions);
    if(b===undefined){
      for(const bucket of app.batches.entries().values())if(bucket.proxy.geometry.attributes.position===positions){b=bucket;break;}
      proxyBuckets.set(positions,b||null);
    }
    if(!b?.slots?.length)return;
    const all=leaf?3:15;
    if(flags===all)return;
    const index=g.index?.array;if(!index)return;
    const first=g.drawRange.start,end=Math.min(index.length,first+g.drawRange.count);
    for(const slot of b.slots){
      if(!slot.on)continue;
      let role=roleCache.get(slot);
      if(role===undefined){role=logical(slot.obj,slot.source,m);roleCache.set(slot,role);}
      const bits=role&~flags;
      if(!bits)continue;
      const lo=slot.start,hi=lo+slot.source.attributes.position.count*slot.count;
      // A visible bucket alone is insufficient. Inspect indices submitted
      // for this particular proxy/splice and validate a vertex in its slot.
      for(let i=first;i<end;i+=3)if(index[i]>=lo&&index[i]<hi){flags|=bits;break;}
    }
  }
  return {
    reset(){
      flags=0;
      if(p){const next=leaf.children.find(o=>o.isGroup&&o.visible&&o.children.length&&(!o.name||o.userData.batchScope));
        if(next!==inner){inner=next;roleCache=new WeakMap();}}
      if(mount&&app.engineSection.active===mount){
        if(!core){core=mount.getObjectByName('engine-study-core');roleCache=new WeakMap();}
        if(!cuts){const stack=nacelle.children.slice();while(stack.length){
          const o=stack.pop();if(o.material?.clippingPlanes?.length===2){cuts=o.material.clippingPlanes;break;}stack.push(...o.children);
        }}
        if(!started&&cuts){app.engineSection.centerWorld(centre);started=cuts[1].distanceToPoint(centre)<1.30-1e-7;}
        if(!app.batches?.entries&&cuts&&!legacyFixed&&faces.children.some(o=>o.visible)){
          legacyFixed=true;nacelle.traverse(o=>{
            if(!o.isMesh||o.material.clippingPlanes!==cuts)return;
            let orders=eligible.get(o.material);if(!orders)eligible.set(o.material,orders=new Map());
            orders.set(o.renderOrder,(orders.get(o.renderOrder)??true)&&o.geometry!==base.get(o));
          });
        }
      }
    },
    mark,
    result(){const active=mount&&app.engineSection.active===mount;
      const pose=p?p.value===1:active&&faces.children.some(o=>o.visible);
      return {motion:Boolean((p?p.value>0:active&&(started||pose||app.engineSection.stats?.cold&&app.engineSection.stats.opening>0&&(flags&8)))&&(flags&1)),inside:!!(flags&2)&&(p?p.value>0:!!active),pose:!!pose&&!!(flags&1),
        fixed:!!pose&&(app.engineSection.stats?.settled??true)&&!!(flags&8),flags};}
  };
}

function watch(){
  const app=inspection.scene.userData.lessonApp,scene=app.scene,q=frameTrace,r=app.renderer;
  window.lab=app;
  const before=scene.onBeforeRender,after=scene.onAfterRender,direct=r.renderBufferDirect;
  r.renderBufferDirect=function(c,s,g,m,o,b){
    const w=q.frameWitness,active=w&&s===scene&&c===app.nav.camera&&this.getRenderTarget()===null;
    const triangles=active?this.info.render.triangles:0;
    const result=direct.call(this,c,s,g,m,o,b);
    if(active&&this.info.render.triangles>triangles)w.mark(o,g,m);
    return result;
  };
  scene.onBeforeRender=function(...args){
    const a=q.samples,main=args[2]===app.nav.camera&&r.getRenderTarget()===null;
    q.frameWitness=main?a?.w:null;q.frameWitness?.reset();
    const t=performance.now();before.apply(this,args);
    if(a&&main){a.frameHook=performance.now()-t;a.bucket.push(a.frameHook);}
  };
  scene.onAfterRender=function(...args){
    after.apply(this,args);
    const a=q.samples;if(!a||args[2]!==app.nav.camera||r.getRenderTarget()!==null)return;
    q.frameWitness=null;
    const now=performance.now(),batch=scene.userData.batchMetrics,member=batch?.firstFrameMembershipMs??null;
    if(a.last!==null)a.frames.push(now-a.last);a.last=now;
    if(member!==null)a.membership.push(member);
    const f=a.w?.result();if(!f)return;
    const snapshot=()=>({ms:now-a.start,compile:q.compile-a.compile,link:q.link-a.link,
      frame:a.bucket.length,hookMs:a.frameHook,membershipMs:member,invalidationMs:batch?.lastInvalidationMs??null,
      betweenFramePreparationMs:batch?.betweenFramePreparationMs??null,witness:f.flags});
    if(f.motion&&!a.first){a.first=snapshot();a.firstToken=q.callback;a.leadMax=a.membership.length?Math.max(...a.membership):null;}
    if(f.inside&&!a.interior)a.interior=snapshot();
    if(f.pose&&!a.arrived)a.arrived=snapshot();
    if(f.fixed&&!a.fixed)a.fixed=snapshot();
  };
  q.begin=(id,side)=>{const w=id==='browse'?null:drawWitness(app,id,side),now=performance.now();
    q.samples={start:now,prewarm:{silent:window.studyModules.warm?.status,section:app.engineSection.warmStats?.complete??null},last:null,frames:[],cpu:[],bucket:[],membership:[],long:[],loaf:[],w,compile:q.compile,link:q.link};};
  q.end=()=>{const a=q.samples;q.observers.forEach(drain=>drain());q.samples=null;
    const distribution=v=>{v.sort((x,y)=>x-y);return {n:v.length,p95:v[Math.ceil(.95*v.length)-1],p99:v[Math.ceil(.99*v.length)-1],max:v.at(-1)};};
    const raf=distribution(a.cpu),max=Math.max(raf.max||0,a.click||0,...a.long.map(t=>t.ms));
    return {prewarmAtClick:a.prewarm,clickMs:a.click,firstPresentedMs:a.first?.ms,interiorPresentedMs:a.interior?.ms,arrivalMs:a.arrived?.ms,fixedPresentedMs:a.fixed?.ms,
      firstDraw:a.first,interiorDraw:a.interior,arrivalDraw:a.arrived,fixedDraw:a.fixed,
      frameInterval:distribution(a.frames),rafCpu:raf,mainThread:{...raf,max},longTasks:a.long,longAnimationFrames:a.loaf,firstMotionCallbackMs:a.firstCallback,
      batchFirstMs:a.first?.hookMs,firstMembershipMs:a.first?.membershipMs??null,maxMembershipMsThroughFirst:a.leadMax??null,
      batchHook:distribution(a.bucket),compile:q.compile-a.compile,link:q.link-a.link};};
}
module.exports=async(context)=>{
  const {run,call,ready,offlineViewer,folder,capture}=context;
  const stack=process.env.NG_VERIFY_ANGLE||'swiftshader';
  const report={stack,measurement:'Production default-framebuffer GPU submissions, not compositor presentation. mainThread.max includes RAF, click and observed 50 ms+ tasks.',mechanisms:[],browsing:{}};
  const save=()=>fs.writeFileSync(path.join(folder,'samples.json'),JSON.stringify(report,null,2));
  async function until(expr,timeout=65000){
    const start=Date.now();while(Date.now()-start<timeout){if(await run(expr))return;await delay(35);}
    throw Error('No transition observed for '+expr);
  }
  async function click(q){await run('document.querySelector('+JSON.stringify(q)+').click()');}
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+instrument.toString()+')()'});
  await call('Emulation.setDeviceMetricsOverride',{width:1094,height:828,deviceScaleFactor:1,mobile:false});
  let trial=0;
  async function load(){
    const u=offlineViewer+'?environment=studio&livery=plain&trial='+ ++trial;
    await call('Page.navigate',{url:u});await until('location.href==='+JSON.stringify(u));await ready();
    await run('('+installCameraProbe.toString()+')()');await click('[data-photo=quarter]');await until('inspection.scene && inspection.orbit');
    await run('window.drawWitness='+drawWitness.toString());
    await run('('+watch.toString()+')()');
    await until("studyModules.warm.status==='complete' && !lab.nav.flight.active",120000);
    await run('lab.batches?.whenSettled?.().then(()=>true)');await delay(200);
    const adapter=await run("(()=>{const gl=lab.renderer.getContext(),e=gl.getExtension('WEBGL_debug_renderer_info');return e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)})()");
    report.adapter=adapter;save();
    if(stack==='d3d11'){assert.match(adapter,/Direct3D11|D3D11/i);assert.doesNotMatch(adapter,/swiftshader|basic render|warp/i);}
    else assert.match(adapter,/swiftshader/i);
  }
  async function measure(id,side,kind,selector){
    await run('(()=>{const button=document.querySelector('+JSON.stringify(selector)+');frameTrace.begin('+JSON.stringify(id)+','+side+
      ');const t=performance.now();button.click();frameTrace.samples.click=performance.now()-t;})()');
    await until('frameTrace.samples.arrived && frameTrace.samples.interior'+(id==='section'?' && frameTrace.samples.fixed':''));
    await delay(65);
    const row=await run('frameTrace.end()');assert.ok(row.firstPresentedMs&&row.arrivalMs&&row.frameInterval.n);
    report.mechanisms.push({id,side,kind,...row});save();
    if(kind==='cold')await capture(path.join(folder,id+'.png'));
  }
  for(const [id,view] of [['radome','probes'],['door-l1','entry'],['cargo-forward','cargo']]){
    await load();await click('[data-photo='+view+']');await until('!lab.nav.flight.active');await delay(180);
    const selector='[data-panel-toggle="'+id+'"]';
    await measure(id,0,'cold',selector);
    await click(selector);await until("lab.panels.get('"+id+"').value===0");
    await measure(id,0,'hot',selector);
  }
  await load();await click('[data-photo=reverser]');await until('!lab.nav.flight.active');await delay(180);
  await measure('section',1,'cold','[data-engine-side="1"]');
  await run('lab.engineSection.close();lab.invalidate()');
  await measure('section',1,'hot','[data-engine-side="1"]');
  await measure('section',-1,'switch','[data-engine-side="-1"]');
  await run('lab.engineSection.close();lab.invalidate()');
  const browse=await require('./browsing15-check.cjs')({...context,folder:path.join(folder,'browse-v2')});
  assert.equal(report.adapter,browse.adapter);
  report.browsing=browse.browsing;report.browseMethod=browse.method;
  report.browseHtmlSha256=browse.htmlSha256;report.browseEvidence='browse-v2/';
  save();
  return report;
};

module.exports.drawWitness=drawWitness;
module.exports.motionProbe={instrument,watch};
