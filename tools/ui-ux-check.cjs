const assert = require('node:assert/strict');
const path = require('node:path');
const {earlyFrames} = require('./historical-evidence.cjs');
const {setTimeout: delay} = require('node:timers/promises');
const {installCameraProbe} = require('./inspection-views.cjs');

// Inspect through the production camera and picker. Input is dispatched through
// Chromium so HUD hit testing, pointer capture and OrbitControls all participate.
async function installHelpers() {
  const T = await import('three'), app = inspection.scene.userData.lessonApp;
  const canvas = app.renderer.domElement, $ = s => document.querySelector(s);
  const visible = e => !!e && e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}) && e.getBoundingClientRect().width > 0;
  function project(world) {
    const p = world.clone().project(app.nav.camera), b = canvas.getBoundingClientRect();
    return {x:b.left+(p.x+1)*b.width/2,y:b.top+(1-p.y)*b.height/2};
  }
  function pose(at, offset, fov=42) {
    app.nav.lookFrom(at,offset,true,[0,1,0],fov);
    for(let i=0;i<60 && app.nav.flight.active;i++)app.nav.advanceFlight(.1);
    app.nav.camera.updateMatrixWorld(true);app.invalidate();
  }
  function findHit(kind) {
    const r=canvas.getBoundingClientRect(), ray=new T.Raycaster(), uv=new T.Vector2();
    app.nav.camera.updateMatrixWorld(true);
    const offsets=[0];for(let i=1;i<=12;i++)offsets.push(-i/26,i/26);
    for(const v of offsets)for(const u of offsets){
      const x=r.left+r.width*(.5+u),y=r.top+r.height*(.5+v);
      if(document.elementFromPoint(x,y)!==canvas)continue;
      uv.set(2*u,-2*v);ray.setFromCamera(uv,app.nav.camera);
      const hit=app.picker.pick(ray);
      let part='',inspect='';
      for(let n=hit;n;n=n.parent){part||=n.userData.part;inspect||=n.userData.inspectId;}
      if(kind==='empty'?!hit:kind===inspect||(!inspect&&kind===part))return {x,y};
    }
    throw Error('No physically pickable '+kind+' in this view; final pick '+JSON.stringify(app.root.userData.lastPickStats?.winner));
  }
  function clearArea(){
    // Hit testing includes the drawer, touch targets and all intercepting
    // layers. Also include visible non-interactive captions with painted text.
    const captions=[...document.querySelectorAll('.viewer-heading,.gesture,#walk-status,#apron-operation-hint,.flow-tag')]
      .filter(e=>visible(e)&&e.textContent.trim()).map(e=>e.getBoundingClientRect());
    let clear=0,total=0;
    for(let y=2;y<innerHeight;y+=4)for(let x=2;x<innerWidth;x+=4){
      if(document.elementFromPoint(x,y)===canvas&&!captions.some(b=>b.left<=x&&b.right>x&&b.top<=y&&b.bottom>y))clear++;
      total++;
    }
    return clear/total;
  }
  function luminance(color) {
    return color.map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((v,c,i)=>v+c*[.2126,.7152,.0722][i],0);
  }
  function contrast(selector) {
    const el=$(selector),parse=s=>s.match(/[\d.]+/g).map(Number);
    let bg=[255,255,255];
    const chain=[];for(let e=el;e;e=e.parentElement)chain.unshift(e);
    for(const e of chain){
      const [r,g,b,a=1]=parse(getComputedStyle(e).backgroundColor);
      bg=[r,g,b].map((v,i)=>v*a+bg[i]*(1-a));
    }
    const fg=luminance(parse(getComputedStyle(el).color).slice(0,3)),back=luminance(bg);
    return (Math.max(fg,back)+.05)/(Math.min(fg,back)+.05);
  }
  const touchTrace=[];
  for(const name of ['touchstart','touchend','touchcancel','pointerdown','pointerup','click','contextmenu','scroll'])
    document.addEventListener(name,e=>{
      const target=e.target.closest?.('button')||e.target;
      const row={type:name,target:target.dataset?.environment||target.id||target.nodeName,
        time:Math.round(e.timeStamp),trusted:e.isTrusted,prevented:e.defaultPrevented};
      touchTrace.push(row);
      if(touchTrace.length>20)touchTrace.shift();
      // Capture the final cancellation state, after the target and bubble handlers.
      setTimeout(()=>row.prevented=e.defaultPrevented,0);
    },{capture:true,passive:true});
  window.ux={T,app,canvas,$,visible,pose,project,findHit,clearArea,contrast,touchTrace,
    local:(p,offset,fov)=>pose(app.root.localToWorld(new T.Vector3(...p)).toArray(),offset,fov),
    shotState:()=>({p:app.nav.camera.position.toArray(),q:app.nav.camera.quaternion.toArray(),at:app.nav.controls.target.toArray(),walk:app.nav.walker.active,photo:app.nav.photo}),
    box:sel=>{const r=$(sel).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};}};
}
module.exports=async function uiUx(ctx){
  const {run,call,capture,folder,offlineViewer}=ctx, screens=[],report={screens};
  const check=s=>run(s), q=JSON.stringify;
  const click=s=>run('document.querySelector('+q(s)+').click()');
  const sync=()=>run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  async function until(expr){
    const end=Date.now()+45000;
    while(Date.now()<end){if(await check(expr))return;await delay(100);}
    await capture(path.join(folder,'state-timeout.png'));
    const details=await run(`window.ux && ({environment:ux.app.environment,note:document.querySelector('#environment-note')?.textContent,
      sheet:document.body.dataset.sheet,scale:visualViewport.scale,touches:ux.touchTrace,
      selected:document.querySelector('header [data-environment][aria-pressed="true"]')?.dataset.environment})`);
    throw Error('UI state timed out: '+expr+' '+JSON.stringify(details));
  }
  const screen=async name=>{await sync();await capture(path.join(folder,name+'.png'));screens.push(name);};
  const metrics=async(w,h,mobile)=>{
    await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile});
    await call('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:5});
  };
  async function enter(file){
    await call('Page.navigate',{url:file+'?environment=studio'});await ctx.ready();
    await run('('+installCameraProbe.toString()+')()');
    await click('[data-photo=quarter]');await until('!!inspection.scene?.userData.lessonApp');
    await run('('+installHelpers.toString()+')()');await click('#reset');await sync();
  }
  async function press(key,code=key){
    for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,code});
  }
  const mouse=async(p)=>{for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...p,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});};
  const touches=(type,points)=>call('Input.dispatchTouchEvent',{type,touchPoints:points.map((p,i)=>({...p,id:i+1,radiusX:3,radiusY:3}))});
  async function tap(p){
    // SwiftShader may hold a touchStart acknowledgement for longer than the
    // OS long-press threshold. Dispatch a real touch release on a driver-side
    // clock: an acknowledgement does not describe how long the finger was down.
    const timestamp=Date.now()/1000,holdMs=85;
    await Promise.all([
      call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...p,id:1,radiusX:3,radiusY:3}],timestamp}),
      delay(holdMs).then(()=>call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[],timestamp:timestamp+holdMs/1000}))
    ]);
  }
  async function drag(a,b){await touches('touchStart',[a]);for(let i=1;i<=5;i++)await touches('touchMove',[{x:a.x+(b.x-a.x)*i/5,y:a.y+(b.y-a.y)*i/5}]);await touches('touchEnd',[]);}
  async function center(s){
    // A new data-sheet value precedes its actual CSS transition. Picking a
    // moving handle can send a legitimate touch to the scrolling list instead.
    return run(`(async()=>{const el=ux.$(${q(s)}),end=performance.now()+10000;let prev;
      while(performance.now()<end){
        await new Promise(requestAnimationFrame);
        const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
        if(prev&&Math.abs(x-prev.x)<.25&&Math.abs(y-prev.y)<.25&&el.contains(document.elementFromPoint(x,y)))return {x,y};
        prev={x,y};
      }
      throw Error('Touch target is covered or moving: '+${q(s)});
    })()`);
  }
  const realTap=async s=>tap(await center(s));
  async function touchEnvironment(target){
    const selector='header [data-environment='+target+']';
    await run('ux.touchTrace.length=0');
    await realTap(selector);
    await until(target==='apron'?'ux.app.apron?.active':('ux.app.environment==='+q(target)+' && !ux.app.apron?.active'));
    const events=await run('ux.touchTrace.filter(e=>e.target==='+q(target)+')');
    const downs=events.filter(e=>e.type==='touchstart'),ups=events.filter(e=>e.type==='touchend');
    assert.equal(downs.length,1,'Expected one physical press of '+target);
    assert.equal(ups.length,1,'Expected one physical release of '+target);
    assert(downs[0].trusted&&ups[0].trusted,target+' was not operated by trusted touch input');
    assert.equal(events.filter(e=>e.type==='click').length,1,'Expected one activation of '+target);
    (report.mobile.environmentTaps??=[]).push({target,heldMs:ups[0].time-downs[0].time,events});
  }
  const frame=()=>run('ux.shotState()');
  const near=(a,b,eps=.0001)=>Math.hypot(...a.map((v,i)=>v-b[i]))<=eps;
  const sameCam=(a,b)=>near(a.p,b.p)&&near(a.at,b.at)&&near(a.q,b.q);
  const shotFit=async(file,stage)=>{
    await enter(file);
    await run("document.body.classList.add('capture');dispatchEvent(new Event('resize'))");await sync();
    for(const [id,at,offset,fov] of [
      ['oil',[524,754,-231],[.025,.02,-1.06],45],
      ['static',[212,819,72],[.21,.08,1.5],44],
      ['grille',[530.5,780.58,89.09],[-.22,-.20,.57],53],
      ['walkway',[647,807,111],[.08,1.92,1.02],56]
    ]){
      await run('ux.local('+[at,offset,fov].map(q).join(',')+')');await screen(stage+'-'+id);
    }
  };
  const historicalViews=()=>screens.push(...earlyFrames('fit',folder).map(name=>name.slice(0,-4)));
  if(process.argv.includes('--baseline-photos')){
    historicalViews();
    return {screens,baselineOnly:true};
  }
  if(process.argv.includes('--fit-photos')){
    await metrics(1440,900,false);await shotFit(offlineViewer,'after');
    return {screens,fitOnly:true};
  }
  await metrics(1440,900,false);await enter(offlineViewer);
  assert.equal(await check("document.documentElement.dataset.theme"),'light');
  await screen('desktop-light');
  report.contrast={};
  for(const theme of ['light','dark']){
    if(theme==='dark')await click('#theme-toggle');
    assert.equal(await check('document.documentElement.dataset.theme'),theme);
    report.contrast[theme]=await run("['[data-environment][aria-pressed=true]','[data-bench][aria-pressed=true]'].map(ux.contrast)");
    assert(Math.min(...report.contrast[theme])>=4.5,'Selected labels contrast '+JSON.stringify(report.contrast));
  }
  await screen('desktop-dark');await enter(offlineViewer);
  assert.equal(await check('document.documentElement.dataset.theme'),'dark','Saved theme');
  await click('#theme-toggle');await click('#bench-collapse');
  await until("document.body.classList.contains('bench-collapsed')");await sync();
  await press('h','KeyH');await until("document.body.classList.contains('clean-view')");await screen('desktop-clean');
  await press('h','KeyH');await click('#bench-collapse');
  assert.equal(await run("document.querySelectorAll('header [data-environment]').length"),3);
  await click('header [data-environment=hangar]');await until('ux.app.environment==="hangar"');
  await click('header [data-environment=studio]');await until('ux.app.environment==="studio"');
  await run('ux.local([350,850,70],[.1,.04,4.5])');
  let before=await frame();await mouse(await run("ux.findHit('airframe')"));
  assert(sameCam(before,await frame()),'Single click on fuselage moved the camera');
  const bodyPoint=await run("ux.findHit('airframe')");
  for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...bodyPoint,button:'left',buttons:type==='mousePressed'?1:0,clickCount:2});
  assert.equal(await run('ux.app.nav.selected'),'airframe','Double click did not focus the fuselage');
  await run('ux.local([516,758,-191.5],[-1.5,.1,-3.9])');
  const activeBench=()=>run("document.querySelector('[data-bench][aria-pressed=true]').dataset.bench");
  const bench=await activeBench();await mouse(await run("ux.findHit('engine')"));
  await until("ux.visible(ux.$('#engine-context'))");
  assert.equal(await activeBench(),bench);assert.equal(await run('!!ux.app.engineSection.active'),false);
  await screen('engine-actions');await press('Escape');
  await run('ux.app.training.inspect("door-l1",null,true)');await sync();
  before=await frame();await mouse(await run("ux.findHit('door-l1')"));
  assert(sameCam(before,await frame()),'Model door pick moved the camera');
  await until("ux.visible(ux.$('#ata-inspect-card'))");
  // Open an actual section underneath the inspection layer.
  await click('button[data-engine-side="-1"]');await until('!!ux.app.engineSection.active');
  await run('ux.app.training.inspect("radome",null,false)');
  await press('Escape');assert.equal(await run('!!ux.app.engineSection.active'),true);
  assert.equal(await run("ux.visible(ux.$('#ata-inspect-card'))"),false);
  await press('Escape');await until('!ux.app.engineSection.active');
  await click('#reset');await run('ux.app.training.inspect("radome",null,false)');
  before=await frame();await mouse(await run("ux.findHit('empty')"));
  assert(sameCam(before,await frame()));assert.equal(await run("ux.visible(ux.$('#ata-inspect-card'))"),false);
  await run('ux.local([350,850,70],[.1,.04,4.5])');
  const distance=()=>run('ux.app.nav.camera.position.distanceTo(ux.app.nav.controls.target)');
  const initial=await distance();await click('#plus');assert((await distance())<initial);
  assert.equal(await run('ux.app.nav.camera.zoom'),1);await click('#minus');assert(Math.abs(await distance()-initial)<.01);
  report.walkPanelPicks=[];
  for(const id of ['door-l1','oil-access-right']){
    await run(`(()=>{const app=ux.app,p=app.panels.get(${q(id)}),aim=app.nav.panelCloseUp(p).aim;
      app.nav.enterWalk({at:[aim.x,aim.z+Math.sign(aim.z)*1.7],look:aim.toArray(),crouch:false})})()`);
    const pose=await frame();await mouse(await run('ux.findHit('+q(id)+')'));
    assert.equal(await run('ux.app.training.inspected'),id);
    assert((await frame()).walk&&sameCam(pose,await frame()),id+' pick changed ground pose');
    await click('#inspect-toggle');await until('ux.app.panels.get('+q(id)+').value===1');
    assert((await frame()).walk&&sameCam(pose,await frame()),id+' opening changed ground pose');
    await click('#inspect-toggle');await until('ux.app.panels.get('+q(id)+').value===0');
    await press('Escape');assert((await frame()).walk,id+' dismissal exited walk');
    report.walkPanelPicks.push(id);
  }
  // Use a ground-level station beside the radome, then hit the actual mesh.
  await run(`(()=>{const {app,T}=ux;const at=app.root.localToWorld(new T.Vector3(-33,824,15));
    app.nav.enterWalk({at:[at.x-1.8,at.z+1.4],look:at.toArray(),crouch:false})})()`);
  before=await frame();await mouse(await run("ux.findHit('radome')"));assert(sameCam(before,await frame()));
  assert.equal((await frame()).walk,true);await press('Escape');assert.equal((await frame()).walk,true);
  const predicted=await run('ux.app.nav.walker.camera.getWorldDirection(new ux.T.Vector3()).multiplyScalar(3.5).add(ux.app.nav.walker.camera.position).toArray()');
  await press('Escape');assert.equal((await frame()).walk,false);assert(near((await frame()).at,predicted,.02),'Orbit target after leaving walk');
  console.log('Desktop camera, theme, selection and Escape verified');
  await metrics(390,844,true);await enter(offlineViewer);
  await until("document.body.dataset.sheet==='peek'");
  const headerControls=await run(`[...document.querySelectorAll('header button,header .brand,header select')].filter(ux.visible)
    .map(e=>({id:e.id||e.textContent.trim(),...Object.fromEntries(['left','right','top','bottom'].map(k=>[k,e.getBoundingClientRect()[k]]))}))
    .filter(b=>b.top<55&&b.bottom>0)`);
  for(let i=0;i<headerControls.length;i++)for(let j=0;j<i;j++){
    const a=headerControls[i],b=headerControls[j];
    assert(Math.min(a.right,b.right)-Math.max(a.left,b.left)<1||Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<1,
      'Colliding top controls '+a.id+'/'+b.id);
  }
  report.mobile={width:390,height:844,headerControls:headerControls.map(b=>b.id),peekClear:await run('ux.clearArea()')};
  assert(report.mobile.peekClear>=.82,'Peek useful canvas fraction '+report.mobile.peekClear);
  await screen('mobile-peek');
  const pinch=[{x:150,y:390},{x:255,y:425}];
  await touches('touchStart',pinch);await touches('touchMove',[{x:135,y:380},{x:275,y:438}]);await touches('touchEnd',[]);
  assert.equal(await run("ux.visible(ux.$('#ata-inspect-card'))||ux.visible(ux.$('#engine-context'))"),false,'Pinch generated a pick');
  await realTap('[data-bench=catalog]');
  await until("document.body.dataset.sheet==='half'");await screen('mobile-half');
  let handle=await center('#sheet-handle');await drag(handle,{x:handle.x,y:handle.y-230});
  await until("document.body.dataset.sheet==='full'");await screen('mobile-full');await delay(320);
  handle=await center('#sheet-handle');await drag(handle,{x:handle.x,y:780});
  await until("document.body.dataset.sheet==='peek'");await delay(320);
  await touchEnvironment('apron');
  await click('[data-mode=walk]');await until('ux.app.nav.walker.active');
  // An unobstructed, standing position at the edge of the stand leaves the
  // nose, wing and surrounding pavement visible while the learner runs.
  await run('ux.app.nav.enterWalk({at:[38.8,35],look:[3,3.2,-1],crouch:false})');await sync();
  report.mobile.walkClear=await run('ux.clearArea()');
  assert(report.mobile.walkClear>=.80,'Walk useful canvas fraction '+report.mobile.walkClear);
  await screen('mobile-walk');const stick=await center('#walk-joystick'),box=await run("ux.box('#walk-joystick')");
  before=await frame();
  await touches('touchStart',[stick]);await touches('touchMove',[{x:stick.x,y:stick.y-box.h*.19}]);
  await until('ux.app.nav.walker.speed===2.6');await delay(550);
  const walking=await frame();assert(!near(walking.p,before.p,.01),'Joystick did not move the walker');
  await touches('touchMove',[{x:stick.x,y:stick.y-box.h*.49}]);await until('ux.app.nav.walker.speed===5.8');
  await screen('mobile-run');await touches('touchEnd',[]);await until('ux.app.nav.walker.speed===2.6');
  await realTap('#walk-teleport');await realTap('[data-station=nose]');
  assert(!near((await frame()).p,walking.p,1),'Teleport did not move the walker');await click('#leave-walk');
  await touchEnvironment('studio');
  await click('[data-inspect=radome]');await until("ux.visible(ux.$('#ata-inspect-card'))");
  await realTap('#dismiss-inspect');await until("!ux.visible(ux.$('#ata-inspect-card'))");
  await tap(await run("ux.findHit('radome')"));
  await until("ux.visible(ux.$('#ata-inspect-card')) && ux.app.training.inspected==='radome'");await sync();
  const card=()=>run("ux.box('#ata-inspect-card').h");
  report.mobile.cardHeight=await card();assert(report.mobile.cardHeight<=64,'Collapsed inspection card '+report.mobile.cardHeight);
  await screen('mobile-card');await realTap('#inspect-expand');await sync();
  assert(await card()>report.mobile.cardHeight+25,'Expanded ATA description');
  await press('Escape');
  await touchEnvironment('apron');
  await click('[data-apron-lid=power]');await until('ux.app.apron.pits.manual.available("power")');
  await click('[data-mode=split]');await until("ux.visible(ux.$('#apron-switch-confirm'))");
  await screen('apron-confirm');await click('#apron-switch-stay');
  assert.equal(await run('ux.app.apron.pits.manual.available("power")'),true);
  await click('[data-mode=split]');await until("ux.visible(ux.$('#apron-switch-confirm'))");await press('Escape');
  assert.equal(await run('ux.app.apron.active&&!ux.app.nav.separated&&!ux.$("#cad")'),true);
  await run(`(()=>{const a=ux.app.apron,m=a.pits.manual,tip=m.tip('power'),port=m.target('power');
    const mid=tip.clone().lerp(port,.5);
    ux.pose(mid.toArray(),[-2.3,1.25,-4.8],52);
  })()`);await sync();
  const point=key=>run("ux.project(ux.app.apron.pits.manual."+key+"('power'))");
  await tap(await point('tip'));await until("ux.$('#apron-field-hud').dataset.input==='selected'");
  assert.equal(await run('ux.app.nav.controls.enabled'),true);
  await screen('mobile-plug-selected');
  before=await frame();await drag({x:75,y:240},{x:105,y:250});await sync();
  assert(!sameCam(before,await frame()),'Orbit blocked with selected plug');
  assert.equal(await run('ux.app.apron.pits.manual.held'),'power');
  await click('#apron-interact');assert.equal(await run('ux.app.apron.pits.manual.held'),'power','Closed panel allowed connection or lost selection');
  await tap(await point('target'));await until("ux.app.panels.get('external-power').value===1");
  await screen('mobile-plug-ready');await tap(await point('target'));
  await until("ux.app.apron.pits.manual.phase('power')==='locked'");await screen('mobile-plug-locked');
  await click('[data-mode=split]');await until("ux.visible(ux.$('#apron-switch-confirm'))");
  await click('#apron-switch-accept');await until('ux.app.nav.separated && !ux.app.apron.active');
  report.mobile.twoStepPower=true;
  await metrics(1440,900,false);
  await call('Page.navigate',{url:new URL('CFM56-7B 发动机剖视.html',offlineViewer).href});
  await until("!!document.querySelector('#stage canvas') && document.querySelector('#load')?.hidden!==false");
  await click('#theme-toggle');await screen('engine-dark');await click('#theme-toggle');await screen('engine-light');
  historicalViews();
  await shotFit(offlineViewer,'after');
  assert.equal(ctx.errors.length,0,ctx.errors.join('\n'));assert.equal(ctx.remoteRequests.length,0);
  return report;
};
