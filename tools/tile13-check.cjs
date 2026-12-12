const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {phase13Frames}=require('./historical-evidence.cjs');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');
const inventory=require('./performance-inventory.cjs');
const {inspectPaint}=require('./fuselage-density-check.cjs');

function traceTileUploads(){
  // Observe immutable WebGL2 storage and transfers, including the moment
  // an old name is deleted. Canvas dimensions alone don't prove a GPU upload.
  const proto=WebGL2RenderingContext.prototype,live=new Map();
  const trace=window.tileUploads={events:[],peak:0};
  const tile=(w,h)=>(w===1536&&h===1024)||(w===2048&&h===1365);
  function wrap(name,tap){
    const original=proto[name];
    proto[name]=function(...args){const result=original.apply(this,args);tap(this,args);return result;};
  }
  function allocated(gl,w,h,levels){
    if(!tile(w,h))return;
    levels=Math.trunc(levels); // GLsizei conversion at the WebGL boundary.
    const texture=gl.getParameter(gl.TEXTURE_BINDING_2D);
    if(!texture)throw Error('Missing adaptive tile binding');
    const mipBytes=[];let mw=w,mh=h;
    for(let i=0;i<levels;i++){mipBytes.push(mw*mh*4);mw=Math.max(1,mw>>1);mh=Math.max(1,mh>>1);}
    const allocation={w,h,levels,mipBytes,storageBytes:mipBytes.reduce((sum,bytes)=>sum+bytes,0)};
    live.set(texture,allocation);trace.peak=Math.max(trace.peak,live.size);
    trace.events.push({op:'allocate',...allocation,live:live.size});
  }
  wrap('texStorage2D',(gl,[target,levels,,w,h])=>{if(target===gl.TEXTURE_2D)allocated(gl,w,h,levels);});
  wrap('texSubImage2D',(gl,args)=>{
    const image=args.at(-1);
    if(args[0]!==gl.TEXTURE_2D||args[1]!==0||!tile(image?.width,image?.height))return;
    const allocation=live.get(gl.getParameter(gl.TEXTURE_BINDING_2D));
    if(!allocation||allocation.w!==image.width||allocation.h!==image.height)throw Error('Tile storage/upload mismatch');
    trace.events.push({op:'upload',...allocation,uploadBytes:image.width*image.height*4,live:live.size});
  });
  wrap('deleteTexture',(_gl,[texture])=>{const item=live.get(texture);if(live.delete(texture))trace.events.push({op:'delete',...item,live:live.size});});
}

async function harness(){
  const T=await import('three'),app=inspection.scene.userData.lessonApp;
  const clip=app.paintChart,pixel=.0254;
  const options={firstHit:app.picker.firstHit,invalidate:()=>{}};
  const view={width:1094,height:828};
  function aim(x,y,side){
    const root=app.root;
    const origin=root.localToWorld(new T.Vector3(x,y,side*180)),dir=new T.Vector3(0,0,-side).transformDirection(root.matrixWorld);
    const hit=app.picker.firstHit(new T.Raycaster(origin,dir));
    if(!hit)throw Error('No actual surface at '+[x,y,side]);
    return hit.point;
  }
  function camera(x,y,side,width,ortho){
    const at=aim(x,y,side),h=width*pixel*view.height/view.width;
    const cam=ortho?new T.OrthographicCamera(-width*pixel/2,width*pixel/2,h/2,-h/2,.01,300):
      new T.PerspectiveCamera(36,view.width/view.height,.01,300);
    cam.position.copy(at);cam.position.z+=side*(ortho?4:h/2/Math.tan(Math.PI/10));
    cam.lookAt(at);cam.updateMatrixWorld(true);
    return cam;
  }
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  // Test cameras call the production sampler/picker. Keep the ordinary viewer
  // from interleaving another camera during an asynchronous measurement.
  const sample=app.updateAdaptivePaint;
  app.updateAdaptivePaint=()=>{};
  // Coalescing requests in the current task need not create a bitmap. Change
  // the view only after a real worker has accepted this specific tile and
  // witness close() on the very ImageBitmap returned by that worker.
  function cancelDispatchedTile(start,replace){
    return new Promise((resolve,reject)=>{
      const post=Worker.prototype.postMessage,close=ImageBitmap.prototype.close;
      let worker,bitmap;
      const closed=new WeakSet();
      function verifyClose(){
        if(!bitmap||!closed.has(bitmap))return;
        const released=bitmap.width===0&&bitmap.height===0;restore();
        if(released)resolve(1);else reject(Error('Closed stale tile still has pixel storage'));
      }
      // A browser may drain the pool listener's resolved promise before
      // invoking our listener. Join the two observations by object identity.
      function receive(e){bitmap=e.data?.value?.bitmap;verifyClose();}
      function restore(){
        clearTimeout(timer);Worker.prototype.postMessage=post;ImageBitmap.prototype.close=close;
        worker?.removeEventListener('message',receive,true);
      }
      function fail(error){restore();reject(error);}
      const timer=setTimeout(()=>fail(Error('Dispatched stale tile was not closed')),6000);
      Worker.prototype.postMessage=function(message,...args){
        const result=post.call(this,message,...args);
        if(message?.kind==='liveryTile'&&!worker){
          worker=this;Worker.prototype.postMessage=post;
          worker.addEventListener('message',receive,{capture:true,once:true});
          queueMicrotask(()=>{try{replace();}catch(e){fail(e);}});
        }
        return result;
      };
      ImageBitmap.prototype.close=function(){
        const result=close.call(this);
        closed.add(this);verifyClose();
        return result;
      };
      try{start();}catch(e){fail(e);}
    });
  }
  async function waitActive(expectedSide,width,pixels){
    for(let n=0;n<190;n++){
      const q=clip.state;
      if(q.active===expectedSide&&(!width||q.committed?.width===width)&&(!pixels||q.committed.pixelWidth===pixels))return q.committed;
      if(clip.stats.error)throw Error(clip.stats.error);
      await sleep(15);
    }
    throw Error('Tile did not settle '+JSON.stringify({expectedSide,width,state:clip.state,stats:clip.stats}));
  }
  function shots(cam){app.renderer.render(app.scene,cam);}
  window.tileTest={app,clip,view,camera,waitActive,cancelDispatchedTile,draw:shots,
    sample:(cam,moving=false)=>sample(cam,view,{...options,moving}),
    restore:()=>{app.updateAdaptivePaint=sample;clip.reset();app.invalidate();}};
}
module.exports=async function({call,run,ready,offlineViewer,capture,folder}){
  const trace=await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+traceTileUploads.toString()+')()'});
  try{await call('Page.navigate',{url:offlineViewer+'?environment=studio&livery=plain'});await ready();}
  finally{await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:trace.identifier});}
  await run('('+installCameraProbe.toString()+')()');
  await run("document.querySelector('[data-photo=quarter]').click()");
  for(let i=0;i<65&&!await run('!!inspection.scene?.userData.lessonApp');i++)await delay(90);
  await run('('+harness.toString()+')()');
  const report={views:[]};
  try{
    const initial=await run('('+inventory.toString()+')()');
    report.staticBytes=initial.textureBytes;assert(report.staticBytes<=40*1048576);
    for(const [x,y,side,kind,ortho] of [[223.4,819,1,'static-ortho',true],[223.4,819,-1,'static-perspective',false],[130,863,1,'door-ortho',true],[130,863,1,'door-perspective',false]]){
      const result=await run(`(async()=>{const t=tileTest,c=t.camera(${x},${y},${side},20,${ortho});t.sample(c);await t.waitActive(${side},36);
        t.draw(c);window.tilePhoto=t.app.renderer.domElement.toDataURL('image/png');return {side:t.clip.state.active,width:t.clip.state.committed.width,density:t.clip.state.pixelsPerInch};})()`);
      assert.equal(result.width,36);assert(result.density>=56);report.views.push({kind,...result});
      fs.writeFileSync(path.join(folder,kind+'.png'),Buffer.from((await run('tilePhoto')).split(',')[1],'base64'));
    }
    report.resolutionChanges=await run(`(async()=>{
      const t=tileTest,c=t.camera(130,863,1,20,false),rows=[];
      for(const moving of [true,false]){
        const start=tileUploads.events.length,expected=moving?1536:2048;
        t.sample(c,moving);const job=await t.waitActive(1,36,expected);t.draw(c);
        const gl=t.app.renderer.getContext();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
        const sizes=await (${inventory.toString()})();
        rows.push({moving,pixelWidth:job.pixelWidth,pixelHeight:job.pixelHeight,sceneRgbaBytes:sizes.textureBytes,
          density:t.clip.state.pixelsPerInch,events:tileUploads.events.slice(start)});
      }
      return {rows,peak:tileUploads.peak};
    })()`);
    assert.equal(report.resolutionChanges.peak,1,'simultaneous detail GL storage');
    for(const row of report.resolutionChanges.rows){
      const [w,h]=row.moving?[1536,1024]:[2048,1365];
      assert.deepEqual([row.pixelWidth,row.pixelHeight],[w,h]);
      assert.equal(row.density,w/36);assert(row.sceneRgbaBytes<=52*1048576);
      assert.deepEqual(row.events.map(e=>e.op),['delete','allocate','upload']);
      assert.deepEqual(row.events.map(e=>e.live),[0,1,1]);
      const upload=row.events.at(-1);
      assert.deepEqual([upload.w,upload.h],[w,h]);
      assert.equal(upload.uploadBytes,w*h*4,'RGBA transfer payload at level zero');
      const mipBytes=Array.from({length:Math.floor(Math.log2(w))+1},(_,level)=>Math.max(1,w>>level)*Math.max(1,h>>level)*4);
      assert.deepEqual(upload.mipBytes,mipBytes);assert.equal(upload.levels,mipBytes.length);
      assert.equal(upload.storageBytes,mipBytes.reduce((sum,n)=>sum+n,0),'allocated tile bytes including mip chain');
    }
    const [moving,still]=report.resolutionChanges.rows;
    assert.equal(still.sceneRgbaBytes-moving.sceneRgbaBytes,4*(2048*1365-1536*1024),'size transition RGBA inventory');
    report.switches=await run(`(async()=>{const t=tileTest,base=t.clip.stats.localCommits;
      const levels=[];for(const w of [18,29,45,66,100,145]){
        const c=t.camera(202,820,1,w,true);t.sample(c);await t.waitActive(1);
        levels.push(t.clip.state.committed.width);
      }
      const close=t.camera(202,820,1,18,true);t.sample(close);
      const before=t.clip.state.level;await new Promise(r=>setTimeout(r,175));t.sample(close);await t.waitActive(1,36);
      const old=t.clip.stats.discarded,final=t.camera(222,818,-1,22,false);
      const staleClosed=await t.cancelDispatchedTile(()=>t.sample(t.camera(132,820,-1,25,true),true),()=>{
        for(let i=0;i<16;i++)t.sample(t.camera(132+i*3,820,i%2?1:-1,25,true),true);
        t.sample(final);
      });
      const job=await t.waitActive(-1,36);t.draw(final);
      return {levels,beforeShrink:before,staleClosed,staleDiscarded:t.clip.stats.discarded-old,last:job.side,
        mainThreadDraws:t.clip.stats.localCommits-base,stats:{...t.clip.stats},pool:globalThis.__airframeWorkerStats,workers:globalThis.__airframeWorkerStats.completed.liveryTile||0};})()`);
    assert.deepEqual(report.switches.levels,[36,54,81,120,180,240]);assert(report.switches.beforeShrink>0);
    assert(report.switches.staleClosed>0);assert(report.switches.staleDiscarded>0);assert.equal(report.switches.last,-1);assert.equal(report.switches.mainThreadDraws,0,JSON.stringify(report.switches.pool));
    assert.equal(report.switches.stats.maxInFlight,1);assert(report.switches.workers>=6);
    report.paintChanges=await run(`(async()=>{
      const t=tileTest,e=t.clip.state.epoch,d=t.clip.stats.discarded;
      let clearedOnPaint;
      await t.cancelDispatchedTile(()=>t.sample(t.camera(170,820,1,20,true)),()=>{
        document.querySelector('[data-livery=peacock]').click();
        clearedOnPaint=t.clip.state.active===0;
        t.sample(t.camera(270,820,-1,20,true));
        document.querySelector('[data-livery=plain]').click();
        t.sample(t.camera(218,820,1,21,true));
      });
      const active=await t.waitActive(1,36);
      return {livery:t.app.livery,epochChanges:t.clip.state.epoch-e,current:active.epoch===t.clip.state.epoch,
        clearedOnPaint,staleDiscarded:t.clip.stats.discarded-d,side:active.side};
    })()`);
    assert.deepEqual(report.paintChanges,{livery:'plain',epochChanges:2,current:true,clearedOnPaint:true,staleDiscarded:1,side:1});
    const stock=await run('('+inventory.toString()+')()');
    report.dynamicBytes=stock.textureBytes;
    const tiles=stock.textures.filter(t=>t.width===2048&&t.height===1365);
    assert.equal(tiles.length,1,'full-size GPU tiles');assert(stock.textureBytes<=52*1048576);
    report.gpuTiles=tiles.length;
    report.stencils=await run('('+inspectPaint.toString()+')(tileTest.app)');
    const reset=await run(`(()=>{const t=tileTest;t.sample(t.camera(207,819,1,1600,true));return t.clip.state.active})()`);
    assert.equal(reset,0);
  }finally{await run('tileTest.restore()');}
  const archived=phase13Frames('瓦片',report.views.map(v=>'before-'+v.kind+'.png'),folder);
  report.phase12Pairs=archived.map(name=>name.slice(7,-4));
  const fallback=await call('Page.addScriptToEvaluateOnNewDocument',{source:
    "Object.defineProperty(window,'Worker',{value:undefined});Object.defineProperty(window,'OffscreenCanvas',{value:undefined})"});
  try{
    await call('Page.navigate',{url:offlineViewer+'?environment=studio&livery=plain'});await ready();
    await run('('+installCameraProbe.toString()+')()');await run("document.querySelector('[data-photo=quarter]').click()");
    for(let i=0;i<65&&!await run('!!inspection.scene?.userData.lessonApp');i++)await delay(90);
    await run('('+harness.toString()+')()');
    report.fallback=await run(`(async()=>{
      const t=tileTest,initial=t.clip.stats.localCommits;
      for(let i=0;i<5;i++){
        t.sample(t.camera(180+i*5,820,1,20,true),true);
        await new Promise(r=>setTimeout(r,28));
      }
      const duringMotion=t.clip.stats.localCommits-initial;
      t.sample(t.camera(223.4,819,-1,20,true));await t.waitActive(-1,36);
      return {duringMotion,afterSettling:t.clip.stats.localCommits-initial,workers:globalThis.__airframeWorkerStats.workers};
    })()`);
    assert.deepEqual(report.fallback,{duringMotion:0,afterSettling:1,workers:0});
  }finally{
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:fallback.identifier});
  }
  return report;
};
