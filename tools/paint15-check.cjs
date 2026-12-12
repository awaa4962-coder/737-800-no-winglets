const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');
const inventory=require('./performance-inventory.cjs');

// Observe immutable GPU storage, including staged images that are not yet
// reachable through a scene material. Exclude depth and render-target storage.
function trace(){
  const gl=WebGL2RenderingContext.prototype,store=gl.texStorage2D,remove=gl.deleteTexture;
  const storage=new Map(),events=[];
  gl.texStorage2D=function(target,levels,format,w,h){
    if(target===this.TEXTURE_2D&&[this.RGBA8,this.SRGB8_ALPHA8].includes(format)){
      const map=this.getParameter(this.TEXTURE_BINDING_2D);
      storage.set(map,{w,h,levels,format});
      if((w===4096&&h===1024)||(w===1024&&h===1024))events.push({w,h,t:performance.now(),
        bodyCount:[...storage.values()].filter(a=>a.w===4096&&a.h===1024).length});
    }
    return store.apply(this,arguments);
  };
  gl.deleteTexture=function(texture){storage.delete(texture);return remove.apply(this,arguments);};
  window.textureAlloc={storage,events};
}
async function textures(){
  const app=inspection.scene.userData.lessonApp,state=app.paintState,renderer=app.renderer;
  const unique=new Map();
  app.root.traverse(n=>{for(const m of [].concat(n.material||[]))if(m.map)unique.set(m.map.uuid,m.map);});
  const result={};
  for(const key of ['body','fin']){
    const t=unique.get(state[key].uuid);
    const allocation=textureAlloc.storage.get(renderer.properties.get(t).__webglTexture);
    if(!allocation)throw Error('Missing GL storage for '+key);
    // Read mip zero of the actual resident texture. Inferring the orientation
    // from flipY and drawing the DOM source cannot catch an upload-side flip.
    const {w,h}=allocation,gl=renderer.getContext(),fb=gl.createFramebuffer();
    const previous=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),rgba=new Uint8Array(w*h*4);
    try{
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fb);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,renderer.properties.get(t).__webglTexture,0);
      if(gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Unreadable '+key+' texture');
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    }finally{gl.bindFramebuffer(gl.READ_FRAMEBUFFER,previous);gl.deleteFramebuffer(fb);}
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const ctx=c.getContext('2d'),pixels=ctx.createImageData(w,h),stride=w*4;
    for(let y=0;y<h;y++)pixels.data.set(rgba.subarray(y*stride,(y+1)*stride),(h-1-y)*stride);
    ctx.putImageData(pixels,0,0);
    result[key]={...allocation,bitmap:t.image instanceof ImageBitmap,flipY:t.flipY,
      premultiply:t.premultiplyAlpha,colorSpace:t.colorSpace,mips:t.generateMipmaps,anisotropy:t.anisotropy,
      png:c.toDataURL('image/png').split(',')[1]};
  }
  return result;
}
module.exports=async({call,run,ready,offlineViewer,folder,capture})=>{
  const baseline=process.env.NG_PHASE15_BASELINE==='1';
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+trace.toString()+')()'});
  await call('Page.navigate',{url:offlineViewer+'?environment=studio&livery=plain'});await ready();
  await run('('+installCameraProbe.toString()+')()');await run("document.querySelector('[data-photo=quarter]').click()");
  for(let i=0;i<150&&!await run('!!inspection.scene');i++)await delay(40);
  await run("window.lab=inspection.scene.userData.lessonApp;lab.loadMaintenance().then(()=>true)");
  const report={baseline,liveries:{}};
  for(const name of ['peacock','jinbei']){
    await run("document.querySelector('[data-livery="+name+"]').click()");
    for(let i=0;i<500&&!await run("lab.paintState.name==='"+name+"'&&lab.paintState.quality==='hd'");i++)await delay(80);
    assert.equal(await run('lab.paintState.quality'),'hd');
    await run('lab.renderer.render(lab.scene,lab.nav.camera)');
    const data=await run('('+textures.toString()+')()');
    for(const [role,t] of Object.entries(data)){
      fs.writeFileSync(path.join(folder,name+'-'+role+'.png'),Buffer.from(t.png,'base64'));delete t.png;
      if(!baseline){assert(t.bitmap&&!t.flipY&&!t.premultiply);assert(t.mips&&t.anisotropy===8&&t.colorSpace==='srgb');}
    }
    const uploads=await run('lab.paintState.uploads||[]');
    if(!baseline){assert.deepEqual(uploads.map(x=>x.role),['body','fin']);assert(uploads[1].frame>uploads[0].frame);}
    report.liveries[name]={...data,uploads};
  }
  await run("(async()=>{await lab.panels.set('door-l1',1,true);await lab.panels.set('cargo-forward',1,true);lab.invalidate();await lab.batches.whenSettled?.();})()");
  await run("lab.inspectPaint(202,820,1,{width:36,probe:true}).then(r=>!!r)");
  const sizes=await run('('+inventory.toString()+')()');
  report.combined={bytes:sizes.textureBytes,textures:sizes.textures,allocations:await run('textureAlloc.events'),
    doors:await run("['door-l1','cargo-forward'].map(id=>lab.panels.get(id).value)"),
    tile:await run('lab.paintChart.state.committed'),peakHDStaging:await run('lab.paintState.peakStagingBytes||0')};
  assert.deepEqual(report.combined.doors,[1,1]);assert.equal(report.combined.tile.pixelHeight,1365);
  if(!baseline){
    assert(report.combined.allocations.every(a=>a.bodyCount<=1));assert(sizes.textureBytes<=52*1048576);
    assert(sizes.textures.some(x=>x.width===1024&&x.height===480));
    report.cancel=await run(`(async()=>{
      const click=name=>document.querySelector('[data-livery='+name+']').click();
      const r=lab.renderer,upload=r.initTexture;
      click('plain');let source,buffer;
      const cancelled=new Promise((ok,fail)=>{
        const timer=setTimeout(()=>fail(Error('First staging upload missing')),30000);
        r.initTexture=function(t){
          const result=upload.call(this,t);
          if(t.image.width===4096&&!source){
            source=t.image;buffer=r.properties.get(t).__webglTexture;
            queueMicrotask(()=>{click('plain');clearTimeout(timer);ok();});
          }
          return result;
        };
      });
      try{click('peacock');await cancelled;await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
        return {state:lab.paintState.quality,closed:source.width===0,deleted:!r.getContext().isTexture(buffer),
          liveBodies:[...textureAlloc.storage.values()].filter(t=>t.w===4096&&t.h===1024).length};
      }finally{r.initTexture=upload;}
    })()`);
    assert.deepEqual(report.cancel,{state:'plain',closed:true,deleted:true,liveBodies:0});
  }
  return report;
};
