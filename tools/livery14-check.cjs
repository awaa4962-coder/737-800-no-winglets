const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {fileURLToPath} = require('node:url');
const {setTimeout: delay} = require('node:timers/promises');
const {installCameraProbe} = require('./inspection-views.cjs');
const inventory = require('./performance-inventory.cjs');

// CAD coordinates, local (inch) sight lines, vertical size and stand-off (m).
// Render both releases through the normal RAF, camera, materials and environment.
const views = [
  ['peacock-port', 'peacock', [706,918,0], [0,.045,1], 21.3, 42],
  ['peacock-starboard', 'peacock', [706,918,0], [0,.045,-1], 21.3, 42],
  ['peacock-titles', 'peacock', [665,855,-66], [0,.08,-1], 15.7, 28],
  ['peacock-nose', 'peacock', [100,817,48], [-.06,.045,1], 4.55, 10],
  ['peacock-gear-id', 'peacock', [100,754,15], [.06,-.05,1], 2.7, 5],
  ['peacock-tail', 'peacock', [1252,1011,8], [.02,.05,1], 10.8, 19],
  ['peacock-keel', 'peacock', [291,763,32], [-.02,-.96,.45], 4.1, 1.8],
  ['jinbei-port', 'jinbei', [706,918,0], [0,.10,1], 21.3, 42],
  ['jinbei-starboard', 'jinbei', [706,918,0], [0,.045,-1], 21.3, 42],
  ['jinbei-gills', 'jinbei', [246,807,62], [-.20,.15,1], 6.9, 12],
  ['jinbei-gear-id', 'jinbei', [100,754,15], [.06,-.05,1], 2.7, 5],
  ['jinbei-aft', 'jinbei', [1150,984,4], [.015,.07,-1], 12.8, 23],
  ['jinbei-crown', 'jinbei', [290,884,0], [-.12,1,.12], 4.65, 7.5],
  ['jinbei-remoras', 'jinbei', [303,746,0], [.002,-1,.045], 5.2, 1.8],
  ['jinbei-goldfish', 'jinbei', [509,789,164], [0,.39,-1], 2.02, 1.65],
  ['pfd', 'plain', [22.47,836.4,26], [1,.23,0], .216, .085],
  ['nd', 'plain', [19.07,837.47,15], [1,.23,0], .216, .085]
];

function traceGPU() {
  // Across cameras/liveries, GL names follow the real texture lifetime, including
  // texture caches which continue to exist after a mesh drops its map.
  const proto=WebGL2RenderingContext.prototype, allocations=new WeakMap(), deleted=new WeakSet();
  let liveBodies=0, peakBodies=0;
  const storage=proto.texStorage2D, remove=proto.deleteTexture;
  proto.texStorage2D=function(target,levels,internalFormat,w,h){
    const result=storage.apply(this,arguments);
    if(target===this.TEXTURE_2D){
      const tex=this.getParameter(this.TEXTURE_BINDING_2D);
      allocations.set(tex,{w,h,levels:Math.trunc(levels),internalFormat});
      if(w===4096&&h===1024){liveBodies++;peakBodies=Math.max(peakBodies,liveBodies);}
    }
    return result;
  };
  proto.deleteTexture=function(tex){
    if(tex&&!deleted.has(tex)){
      const desc=allocations.get(tex);
      if(desc?.w===4096&&desc.h===1024)liveBodies--;
      deleted.add(tex);
    }
    return remove.apply(this,arguments);
  };
  window.liveryGPU={allocations,deleted,previous:[],get peak(){return peakBodies;},get live(){return liveBodies;}};
}

async function positionCamera(view) {
  const T=await import('three'), app=inspection.scene.userData.lessonApp;
  const {root,nav,renderer}=app, [, ,point,dir,height,distance]=view;
  const at=root.localToWorld(new T.Vector3(...point)),sight=new T.Vector3(...dir).normalize();
  document.querySelector('[data-view=side]').click();
  for(let n=0;n<80&&nav.flight.active;n++)nav.advanceFlight(.1);
  const cam=nav.camera;
  if(!cam.isOrthographicCamera)throw Error('Orthographic camera was not selected');
  nav.controls.minDistance=.035;
  cam.clearViewOffset();
  const aspect=renderer.domElement.clientWidth/renderer.domElement.clientHeight;
  Object.assign(cam,{top:height/2,bottom:-height/2,left:-height*aspect/2,right:height*aspect/2,zoom:1,near:.002});
  cam.position.copy(at).addScaledVector(sight,distance);
  cam.up.set(0,1,0);nav.controls.target.copy(at);
  cam.lookAt(at);cam.updateProjectionMatrix();nav.controls.update();cam.updateMatrixWorld(true);app.invalidate();
}

async function inspectHD(expectedName) {
  const app=inspection.scene.userData.lessonApp,r=app.renderer,gl=r.getContext(),aq=window.liveryGPU;
  const state=typeof app.paintState==='function'?app.paintState():app.paintState;
  if(state?.quality!=='hd'||state.name!==expectedName)throw Error('Unexpected selected paint '+JSON.stringify(state));
  r.render(app.scene,app.nav.camera);
  const maps=new Map();
  app.root.traverse(o=>{for(const m of [].concat(o.material||[]))if(m.map)maps.set(m.map.uuid,m.map);});
  const data={name:expectedName,live:aq.live,peak:aq.peak,disposed:aq.previous.map(({raw})=>aq.deleted.has(raw)),textures:{}};
  aq.previous=[];
  for(const [role,descriptor] of [['body',state.body],['fin',state.fin]]){
    const tex=maps.get(descriptor?.uuid), im=tex?.image;
    if(!im)throw Error(role+' GPU map not assigned to a real aircraft material');
    const handle=r.properties.get(tex).__webglTexture, allocation=handle&&aq.allocations.get(handle);
    if(!allocation||!gl.isTexture(handle))throw Error('No real GL texture for '+role);
    const preview=document.createElement('canvas');preview.width=256;preview.height=128;
    const ctx=preview.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,0,0,256,128);
    const pixels=ctx.getImageData(0,0,256,128).data;
    const colors=new Set();let colored=0,transparent=0,craneRed=0;
    for(let i=0;i<pixels.length;i+=4){
      const rgb=[pixels[i],pixels[i+1],pixels[i+2]];
      if(pixels[i+3]<16){transparent++;continue;}
      colors.add((rgb[0]<<16)|(rgb[1]<<8)|rgb[2]);
      if(Math.max(...rgb)-Math.min(...rgb)>35)colored++;
      if(rgb[0]>1.7*rgb[1]&&rgb[0]>1.4*rgb[2])craneRed++;
    }
    data.textures[role]={...allocation,uuid:tex.uuid,colored,transparent,craneRed,colors:colors.size};
    aq.previous.push({role,raw:handle});
  }
  return data;
}

async function inspectGoldfish(){
  const app=inspection.scene.userData.lessonApp,seen=new Map();
  app.root.traverse(o=>{for(const m of [].concat(o.material||[])){
    if(m.map?.name==='Nacelle goldfish · 1024 native')seen.set(m.map.uuid,m.map);
  }});
  if(seen.size!==1)throw Error('Expected one shared nacelle fish texture');
  const [map]=seen.values(),raw=app.renderer.properties.get(map).__webglTexture;
  const store=window.liveryGPU.allocations.get(raw);
  if(!store||store.w!==1024||store.h!==map.image.height)throw Error('Native fish texture missing in WebGL');
  const canvas=(w,h)=>{
    const c=document.createElement('canvas');c.width=w;c.height=h;
    return c.getContext('2d');
  };
  const {paintEngineFish}=await import('liveries-extra');
  const native=canvas(1024,1024),old=canvas(512,512),enlarged=canvas(1024,1024);
  paintEngineFish(native);old.scale(.5,.5);paintEngineFish(old);
  enlarged.drawImage(old.canvas,0,0,1024,1024);
  const top=map.userData.sourceTop??0;
  const pix=c=>c.getImageData(0,0,1024,1024).data;
  const desired=pix(native),lower=pix(enlarged);
  const actual=new Uint8ClampedArray(desired.length).fill(255);
  actual.set(map.image.getContext('2d').getImageData(0,0,store.w,store.h).data,top*1024*4);
  let mismatched=0,oldMismatched=0,pigment=0;
  for(let i=0;i<desired.length;i+=4){
    if(desired[i+2]<200)pigment++;
    if(desired[i]!==actual[i]||desired[i+1]!==actual[i+1]||desired[i+2]!==actual[i+2]||actual[i+3]!==255)mismatched++;
    if(Math.max(Math.abs(lower[i]-desired[i]),Math.abs(lower[i+1]-desired[i+1]),Math.abs(lower[i+2]-desired[i+2]))>8)oldMismatched++;
  }
  if(mismatched||oldMismatched<500||pigment<1000)throw Error('Goldfish ink fidelity '+JSON.stringify({mismatched,oldMismatched,pigment}));
  if(store.h!==1024){
    const scale=1024/store.h, offset=-(1024-top-store.h)/store.h;
    if(Math.abs(map.repeat.y-scale)>1e-6||Math.abs(map.offset.y-offset)>1e-6)throw Error('Nacelle UV registration lost');
  }
  window.liveryGPU.fish=raw;
  return {width:1024,height:1024,uploaded:[store.w,store.h],top,mismatched,oldMismatched,pigment};
}

function doorInscriptions(){
  const root=inspection.scene.userData.lessonApp.root;let tex;
  root.traverse(o=>{for(const m of [].concat(o.material||[]))if(m.map?.name==='Nose gear door inscriptions')tex=m.map;});
  if(!tex)throw Error('Missing applied outer door numbering atlas');
  const im=tex.image,ctx=im.getContext('2d'),rows=[];
  for(const y of [0,96]){
    const pixels=ctx.getImageData(0,y,384,96).data;let dark=0,red=0;
    for(let k=0;k<pixels.length;k+=4){
      if(Math.max(pixels[k],pixels[k+1],pixels[k+2])<110)dark++;
      if(pixels[k]>pixels[k+1]+35&&pixels[k]>pixels[k+2]+25)red++;
    }
    rows.push({dark,red});
  }
  return {width:im.width,height:im.height,rows};
}

async function until(run,expression,label){
  for(let n=0;n<280;n++){if(await run(expression))return;await delay(100);}
  throw Error('Timed out waiting for '+label);
}
module.exports=async function({call,run,ready,capture,folder,offlineViewer}) {
  const baseline=process.env.NG_LIVERY14_BASELINE==='1';
  const sha=buffer=>createHash('sha256').update(buffer).digest('hex');
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+traceGPU.toString()+')()'});
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:700,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:offlineViewer+'?capture=1&environment=studio&livery=peacock'});
  await ready();
  await run('('+installCameraProbe.toString()+')()');
  await run("document.querySelector('[data-photo=quarter]').click();document.body.classList.add('capture');dispatchEvent(new Event('resize'))");
  await until(run,'!!window.inspection?.scene?.userData.lessonApp','airframe camera');
  const issues=[];
  async function measured(name,fn){
    try{return await fn();}catch(error){issues.push(name+': '+error.message);return null;}
  }
  const report={releaseSha256:sha(fs.readFileSync(fileURLToPath(offlineViewer))),baseline,shots:{},textures:[],residentBytes:{},gearNumbers:{}};
  let selected;
  for(const view of views){
    const [id,name]=view;
    if(name!==selected){
      await run("document.querySelector('[data-livery="+name+"]').click()");
      await until(run,"inspection.scene.userData.lessonApp.livery==='"+name+"'","applied "+name);
      if(!baseline&&name!=='plain'){
        await until(run,"(()=>{const a=inspection.scene.userData.lessonApp,s=typeof a.paintState==='function'?a.paintState():a.paintState;return s?.quality==='hd'&&s.name==='"+name+"'})()","production promotion of "+name);
        const paint=await run('('+inspectHD.toString()+')('+JSON.stringify(name)+')');
        assert.equal(paint.live,1);assert.equal(paint.peak,1);
        assert.deepEqual(paint.disposed,selected?[true,true]:[]);
        assert.equal(paint.textures.body.w,4096);assert(paint.textures.body.h>=768);
        assert.equal(paint.textures.fin.w,1024);assert.equal(paint.textures.fin.h,1024);
        if(name==='jinbei')assert(paint.textures.fin.craneRed>250,'Missing vector crane on the finished vertical tail');
        for(const tex of Object.values(paint.textures))assert(tex.colors>180&&tex.colored>80,JSON.stringify(tex));
        report.textures.push(paint);
      }
      selected=name;
    }
    await run('('+positionCamera.toString()+')('+JSON.stringify(view)+')');
    await delay(600);
    const shot=await run('(()=>{const a=inspection.scene.userData.lessonApp,c=a.nav.camera;return {world:c.matrixWorld.toArray(),lens:c.projectionMatrix.toArray(),tile:a.paintChart.state?.committed?.width||null}})()');
    if(!baseline&&(id.endsWith('gear-id')||id==='pfd')){
      const number=await run('('+doorInscriptions.toString()+')()');
      assert.deepEqual([number.width,number.height],[384,192]);
      assert(number.rows.every(row=>name==='plain'?row.dark===0&&row.red===0:row.dark>50&&row.red>30));
      report.gearNumbers[name]=number;
    }
    const out=path.join(folder,id+'.png');
    await capture(out);const png=fs.readFileSync(out);
    report.shots[id]={...shot,livery:name,width:png.readUInt32BE(16),height:png.readUInt32BE(20),sha256:sha(png)};
    if(id==='jinbei-crown')report.surfaceArt=await measured('Rendered spot field',()=>require('./livery14-surface-check.cjs')({run},baseline));
    if(!baseline&&id==='jinbei-goldfish')report.goldfish=await run('('+inspectGoldfish.toString()+')()');
    if(!baseline&&id===name+'-port'){
      const stock=()=>run('('+inventory.toString()+')()');
      const a=await stock();
      if(a.textureBytes>40*1048576)issues.push('4K static inventory '+name+': '+a.textureBytes+' B '+JSON.stringify(a.textures.slice(0,6)));
      assert(a.textures.some(t=>t.width===4096&&t.height>=768),'4K not present in inventory');
      const close=await run(`(async()=>{const app=inspection.scene.userData.lessonApp;
        const old=app.updateAdaptivePaint;
        window.restoreLiveryProbe=()=>{app.updateAdaptivePaint=old;app.paintChart.reset();app.invalidate();};
        app.updateAdaptivePaint=()=>{};
        const tile=await app.inspectPaint(218,819,1,{probe:true});return tile?.region?.pixelWidth||tile?.chart.width;
      })()`);
      let b;
      try{assert.equal(close,2048);b=await stock();}finally{await run('restoreLiveryProbe()');}
      if(b.textureBytes>52*1048576||b.textureBytes<=a.textureBytes)issues.push('4K plus adaptive inventory '+name+': '+b.textureBytes+' B');
      report.residentBytes[name]={static:a.textureBytes,dynamic:b.textureBytes,staticInventory:a.textures,dynamicInventory:b.textures};
      if(name==='jinbei'){
        report.surfaceUv=await measured('Skin arc coordinates',()=>run('('+require('./livery14-uv.cjs').toString()+')()'));
      }
    }
  }
  if(!baseline){
    const dispose=await run("({all:liveryGPU.previous.every(e=>liveryGPU.deleted.has(e.raw)),live:liveryGPU.live,peak:liveryGPU.peak})");
    assert.deepEqual(dispose,{all:true,live:0,peak:1});report.returnToPlain=dispose;
    report.goldfish.disposed=await run('liveryGPU.deleted.has(liveryGPU.fish)');
    assert(report.goldfish.disposed,'The nacelle fish remained resident after switching to plain paint');
  }
  if(issues.length){
    fs.writeFileSync(path.join(folder,'livery14-failed.json'),JSON.stringify({...report,issues},null,2));
    throw Error(issues.join('\n'));
  }
  return report;
};
