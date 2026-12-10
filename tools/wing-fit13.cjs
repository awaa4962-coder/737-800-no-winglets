const {wingBaseline}=require('./historical-evidence.cjs');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

// Barycentric inversion of the real atlas chart; both releases use the same
// logical UV rectangles, so photographs target identical physical locations.
async function installWingMeasurement(){
  const T=await import('three'),app=inspection.scene.userData.lessonApp;
  document.body.classList.add('capture');window.dispatchEvent(new Event('resize'));
  window.measureWebSeam=()=>{
    const wing=app.assemblies.find(a=>a.id==='wing'&&a.group.getObjectByName('wing-access-covers-and-surge-vent')?.userData.wingDetailProbe.sign===1).group;
    const webs=wing.getObjectByName('fixed-wing-skin').children.filter(m=>m.isMesh&&m.material.color?.getHex()===0x737b78);
    if(!webs.length)throw Error('Missing fixed rib faces');
    const at=app.root.localToWorld(new T.Vector3(740,811,358));
    app.nav.lookFrom(at.toArray(),[-1.3,-2.5,-1.4],true,[0,1,0],47);
    for(let i=0;i<70&&app.nav.flight.active;i++)app.nav.advanceFlight(.1);
    const renderer=app.renderer,gl=renderer.getContext(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    // In this established CAD view both intersecting rib boundaries cross
    // this test region inside the upper-left oval. Sample in backing pixels.
    const x=Math.round(w*420/1680),y=Math.round(h*(1-246/1000)),sw=Math.round(w*150/1680),sh=Math.round(h*111/1000);
    function read(){
      renderer.render(app.scene,app.nav.camera);
      const data=new Uint8Array(sw*sh*4);gl.readPixels(x,y,sw,sh,gl.RGBA,gl.UNSIGNED_BYTE,data);return data;
    }
    const normal=read(),visibility=webs.map(m=>m.visible);let without;
    try{webs.forEach(m=>m.visible=false);without=read();}
    finally{webs.forEach((m,i)=>m.visible=visibility[i]);app.invalidate();}
    let max=0,changed=0;
    for(let i=0;i<normal.length;i+=4){
      const d=Math.max(...[0,1,2].map(c=>Math.abs(normal[i+c]-without[i+c])));
      max=Math.max(max,d);if(d>1)changed++;
    }
    return {regionPixels:sw*sh,changed,max};
  };
  window.wingMeasure=(sign,part,angle)=>{
    const wing=app.assemblies.find(a=>a.id==='wing'&&a.group.getObjectByName('wing-access-covers-and-surge-vent').userData.wingDetailProbe.sign===sign).group;
    const fair=part==='fairing';
    const fairings=[];wing.traverse(m=>{if(m.name==='track-fairing-inspection-covers'&&m.parent.name==='track-fairing-fixed')fairings.push(m);});
    const mesh=fair?fairings.at(-1):wing.getObjectByName('wing-access-covers-and-surge-vent');
    const g=mesh.geometry,uv=g.attributes.uv,p=g.attributes.position,n=g.attributes.normal,ix=g.index.array;
    const [a,len]=fair?mesh.userData.wingDetailRanges['fairing-inspection'][1]:mesh.userData.wingDetailRanges.manhole[10];
    const [x,y,w,h]=fair?[4,116,155,75]:[2,2,230,108];
    function lookup(u,v){
      const q=new T.Vector2((x+1+u*(w-2))/512,1-(y+1+v*(h-2))/512);
      for(let i=a;i<a+len;i+=3){
        const ids=[ix[i],ix[i+1],ix[i+2]];
        const [a2,b,c]=ids.map(i=>new T.Vector2().fromBufferAttribute(uv,i));
        b.sub(a2);c.sub(a2);const d=q.clone().sub(a2),det=b.cross(c);
        if(Math.abs(det)<1e-12)continue;
        const j=d.cross(c)/det,k=b.cross(d)/det;
        if(j<-.0001||k<-.0001||j+k>1.0001)continue;
        const mix=attr=>ids.map(id=>new T.Vector3().fromBufferAttribute(attr,id)).reduce((sum,v,i)=>sum.addScaledVector(v,[1-j-k,j,k][i]),new T.Vector3());
        return {point:mesh.localToWorld(mix(p)),normal:mix(n).transformDirection(mesh.matrixWorld)};
      }
      throw Error('Cover UV outside mesh '+[part,sign,u,v]);
    }
    const {point,normal}=lookup(.5,.5);
    const tangent=new T.Vector3(fair?1:0,0,fair?0:sign);
    tangent.addScaledVector(normal,-tangent.dot(normal)).normalize();
    const rad=angle*Math.PI/180;
    const dir=tangent.multiplyScalar(Math.cos(rad)).addScaledVector(normal,Math.sin(rad));
    app.nav.lookFrom(point.toArray(),dir.multiplyScalar(fair?.65:1.15).toArray(),true,[0,1,0],43);
    for(let i=0;i<60&&app.nav.flight.active;i++)app.nav.advanceFlight(.1);
    const renderer=app.renderer,cam=app.nav.camera,gl=renderer.getContext();
    cam.updateMatrixWorld();mesh.updateWorldMatrix(true,false);
    function frame(){
      renderer.render(app.scene,cam);
      const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
      const out=new Uint8Array(width*height*4);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,out);
      return out;
    }
    const mat=mesh.material;
    const on=frame();let off;
    try{mat.visible=false;off=frame();}finally{mat.visible=true;app.invalidate();}
    const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
    function point2(u,v){
      const p=lookup(u,v).point.project(cam);
      return new T.Vector2((p.x+1)*width*.5,(p.y+1)*height*.5);
    }
    function sample(lo,hi){
      const poly=[[lo,lo],[hi,lo],[hi,hi],[lo,hi]].map(([u,v])=>point2(u,v));
      const xs=poly.map(p=>p.x),ys=poly.map(p=>p.y),dir=Math.sign(poly.reduce((s,p,i)=>s+p.cross(poly[(i+1)%4]),0));
      let count=0,marked=0,max=0;
      for(let py=Math.max(0,Math.ceil(Math.min(...ys)));py<Math.min(height,Math.max(...ys));py++)
        for(let px=Math.max(0,Math.ceil(Math.min(...xs)));px<Math.min(width,Math.max(...xs));px++){
          if(poly.some((a,i)=>{
            const b=poly[(i+1)%4],dx=b.x-a.x,dy=b.y-a.y;
            return dir*(dx*(py+.5-a.y)-dy*(px+.5-a.x))<Math.hypot(dx,dy);
          }))continue;
          count++;
          const at=4*(width*py+px),d=Math.max(...[0,1,2].map(c=>Math.abs(on[at+c]-off[at+c])));
          if(d>1)marked++;max=Math.max(d,max);
        }
      return {count,marked,max};
    }
    return {sign,part,angle,blank:sample(.30,.70),whole:sample(.002,.998)};
  };
}
module.exports=async function wingFit({run,call,ready,capture,folder,offlineViewer}){
  await call('Emulation.setDeviceMetricsOverride',{width:820,height:570,deviceScaleFactor:1,mobile:false});
  const {tests,screens,webSeam}=wingBaseline(folder);
  async function wait(expr){
    const until=Date.now()+60000;
    while(!await run(expr)){if(Date.now()>until)throw Error('Timed out: '+expr);await delay(100);}
  }
  const sync=()=>run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  await call('Page.navigate',{url:offlineViewer+'?environment=studio'});
  await ready();await run('('+installCameraProbe.toString()+')()');
  await run("document.querySelector('[data-photo=quarter]').click()");await wait('!!inspection.scene?.userData.lessonApp');
  await run('('+installWingMeasurement.toString()+')()');
  for(const env of ['studio','hangar']){
    await run(`document.querySelector('[data-environment="${env}"]').click()`);
    await wait(`inspection.scene.userData.lessonApp.environment==='${env}'`);
    if(env==='hangar')await wait("inspection.scene.environmentIntensity===1.05");
    for(const coat of ['plain','peacock','jinbei']){
      await run(`document.querySelector('[data-livery="${coat}"]').click()`);
      await wait(`inspection.scene.userData.lessonApp.livery==='${coat}'`);
      for(const sign of [-1,1])for(const part of ['wing','fairing'])for(const angle of [5,30,90]){
        const r=await run('wingMeasure('+[sign,JSON.stringify(part),angle].join(',')+')');
        tests.push({stage:'after',env,coat,...r});
        if(env==='studio'&&coat==='plain'&&sign===1){
          const name=['after',part,angle].join('-')+'.png';await sync();await capture(path.join(folder,name));screens.push(name);
        }
        if(!r.whole.marked||r.blank.count<4||r.blank.max>1)
          throw Error('Wing RGB ablation failed: '+JSON.stringify({env,coat,...r}));
      }
    }
  }
  await call('Emulation.setDeviceMetricsOverride',{width:1680,height:1000,deviceScaleFactor:1,mobile:false});
  await run("document.querySelector('[data-environment=studio]').click();document.querySelector('[data-livery=peacock]').click()");
  await wait("inspection.scene.userData.lessonApp.environment==='studio'&&inspection.scene.userData.lessonApp.livery==='peacock'");
  await sync();webSeam.after=await run('measureWebSeam()');
  if(webSeam.after.max>1)throw Error('Fixed rib showing through wing skin: '+JSON.stringify(webSeam.after));
  if(tests.filter(r=>r.stage==='after').length!==72)throw Error('Incomplete live wing matrix');
  return {tests,screens,webSeam};
};
