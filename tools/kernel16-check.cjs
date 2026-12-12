// Run against the optional Wasm build. Replay production Worker input in
// a separate Worker so validation cannot replace a renderer-owned buffer.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');

async function compare(reference) {
  const app=window.__NG_TEST_APP__,wait=ms=>new Promise(r=>setTimeout(r,ms));
  for(let i=0;i<900&&studyModules.warm.status!=='complete';i++)await wait(100);
  if(studyModules.warm.status!=='complete')throw Error(JSON.stringify(studyModules.warm));
  if(!document.querySelector('meta[name="geometry-kernel"]'))throw Error('Build with AIRFRAME_RUST_LOD=1 first');
  await app.batches.whenSettled();
  const openings=[];
  for(const id of ['radome','door-l1','cargo-forward']){
    const t=performance.now(),before=window.lodSamples.length;
    await app.panels.set(id,true,true);app.invalidate();
    await new Promise(requestAnimationFrame);
    await app.batches.whenSettled();
    openings.push({id,settleMs:performance.now()-t,jobs:window.lodSamples.length-before});
  }
  const all=window.lodSamples,production=all.filter(a=>a.wasm);
  const report={openings,buckets:all.length,rustDispatched:production.length,
    rustCompleted:app.scene.userData.batchMetrics.kernelJobs||0,
    fallbacks:app.scene.userData.batchMetrics.kernelFallbacks||0,
    largestArena:app.scene.userData.batchMetrics.largestArena||0};
  if(!production.length||report.rustCompleted!==production.length||report.fallbacks)throw Error(JSON.stringify(report));
  const wasm=production[0].wasm;
  const old=reference?'data:text/javascript;base64,'+reference:null;
  const boot=URL.createObjectURL(new Blob([`onmessage=async({data:{url,input}})=>{
    try{
      const mod=await import(url),t=performance.now(),out=mod.reduceBucket(input);
      postMessage({out,ms:performance.now()-t},Object.values(out).filter(ArrayBuffer.isView).map(a=>a.buffer));
    }catch(e){postMessage({error:e.message})}
  }`],{type:'text/javascript'}));
  const worker=new Worker(boot);
  const replay=(a,mode,mod=wasm)=>new Promise((resolve,reject)=>{
    const message={url:mode==='A'?old:a.url,input:{...a,wasm:mode==='C'?mod:null}};
    worker.onmessage=({data})=>{
      if(data.error)return reject(Error(data.error));
      resolve({...data,total:performance.now()-start});
    };
    worker.onerror=e=>reject(Error(e.message));
    const start=performance.now();worker.postMessage(message);
  });
  const same=(a,b,tag)=>{
    for(const k of ['indices','bounds','ranges']){
      if(a[k]?.constructor!==b[k]?.constructor||a[k]?.length!==b[k]?.length)throw Error(tag+' '+k+' length/type');
      if(a[k])for(let i=0;i<a[k].length;i++)if(a[k][i]!==b[k][i])throw Error(tag+' '+k+' differs at '+i);
    }
    if(Math.abs((a.error||0)-(b.error||0))>1e-12)throw Error(tag+' error estimate');
  };
  try{
    const ordered=[...all].sort((a,b)=>b.indices.length-a.indices.length);
    const modes=old?['A','B','C']:['B','C'];
    let accepted=0;
    for(const [i,a] of ordered.entries()){
      const b=await replay(a,'B'),c=await replay(a,'C');
      if(!c.out.arenaBytes||c.out.kernelFailed)throw Error('Unexpected JS fallback at '+i);
      if(i===0)report.firstReplayMs={B:b.total,C:c.total};
      same(b.out,c.out,'B/C '+i);
      if(old)same((await replay(a,'A')).out,b.out,'A/B '+i);
      if(c.out.indices)accepted++;
    }
    report.exact=ordered.length;report.reduced=accepted;
    const large=ordered.slice(0,10),samples=Object.fromEntries(modes.map(k=>[k,[]]));
    report.largestIndices=large.map(a=>a.indices.length);
    for(let i=0;i<12;i++)for(const [j,a] of large.entries()){
      for(let k=0;k<modes.length;k++){
        const label=modes[(i+j+k)%modes.length],r=await replay(a,label);
        if(label==='C'&&!r.out.arenaBytes)throw Error('Wasm not executed');
        samples[label].push([r.total,r.ms]);
      }
    }
    const stats=(s,k)=>{
      const t=s.map(a=>a[k]).sort((a,b)=>a-b),at=p=>+t[Math.ceil(t.length*p)-1].toFixed(3);
      return {n:t.length,p50:at(.5),p95:at(.95),max:at(1)};
    };
    report.replay={};
    for(const label of modes)report.replay[label]={roundTrip:stats(samples[label],0),compute:stats(samples[label],1)};
    report.samples=samples;
    // A fresh Worker gets an invalid module before any instance is cached.
    worker.terminate();
    const invalid=new Worker(boot);
    try{
      const a=large[0],info=await new Promise((res,rej)=>{
        invalid.onmessage=e=>res(e.data);invalid.onerror=e=>rej(Error(e.message));
        invalid.postMessage({url:a.url,input:{...a,wasm:{}}});
      });
      if(!info.out?.kernelFailed)throw Error('Missing fallback on invalid module');
      const baseline=await new Promise((res,rej)=>{
        invalid.onmessage=e=>res(e.data.out);invalid.onerror=e=>rej(Error(e.message));
        invalid.postMessage({url:a.url,input:{...a,wasm:null}});
      });
      same(baseline,info.out,'fallback');report.faultRecovery=true;
    }finally{invalid.terminate();}
    return report;
  }finally{worker.terminate();URL.revokeObjectURL(boot);}
}

module.exports=async function kernel16({call,run,ready,offlineViewer}){
  const baseline=process.env.NG_LOD_BASELINE;
  const source=baseline?fs.readFileSync(path.resolve(baseline)).toString('base64'):null;
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.lodSamples=[];
    const original=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(data,...opts){
      if(data?.kind==='batchLOD')window.lodSamples.push(data.input);
      return original.call(this,data,...opts);
    };`});
  await call('Page.navigate',{url:offlineViewer+'?environment=studio&livery=plain'});
  await ready();
  const report=await run('('+compare.toString()+')('+JSON.stringify(source)+')');
  assert.ok(report.exact>0&&report.reduced>0&&report.faultRecovery);
  return report;
};
