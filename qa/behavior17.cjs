'use strict';
// Exercise the two immutable single-file deliveries. CDP only drives trusted
// pointer/keyboard events. Counters observe the native WebGL2 entry points;
// no private Wasm memory, animation clocks or application state are modified.
const assert=require('node:assert/strict');
const pause=require('node:timers/promises').setTimeout;
const run=require('./server17.cjs');

function instrument() {
  const proto=WebGL2RenderingContext.prototype, names=new WeakMap();
  const stats=window.observed={bufferWrites:0,raf:0,frames:0,last:0,clicks:0,uploads:[],events:[]};
  const now=()=>performance.now();
  const round=n=>Math.round(n*100)/100;
  let event,offscreen=false,drawn=false,hash,frameTime=0;
  const bind=proto.bindFramebuffer;
  proto.bindFramebuffer=function(t,f){if(t!==this.READ_FRAMEBUFFER)offscreen=!!f;return bind.apply(this,arguments);};
  const get=proto.getUniformLocation;
  proto.getUniformLocation=function(p,n){const l=get.apply(this,arguments);if(l)names.set(l,n);return l;};
  const set=proto.uniformMatrix4fv;
  proto.uniformMatrix4fv=function(loc,transpose,data){
    if(!offscreen&&names.get(loc)==='model'){
      for(const i of [0,1,2,4,5,8,9,10,12,13,14])hash=Math.imul(hash^(data[i]*1e6|0),16777619);
    }
    return set.apply(this,arguments);
  };
  for(const op of ['drawElements','drawArrays','drawElementsInstanced']) {
    const draw=proto[op];
    proto[op]=function(){
      if(!offscreen&&!drawn){
        if(event&&event.firstDrawMs==null)event.firstDrawMs=round(now()-event.at);
        drawn=true;
      }
      return draw.apply(this,arguments);
    };
  }
  const glPrototype=WebGL2RenderingContext.prototype,bufferData=glPrototype.bufferData;
  glPrototype.bufferData=function(...args){stats.bufferWrites++;return bufferData.apply(this,args)};
  for(const op of ['texImage2D','texSubImage2D']) {
    const upload=proto[op];
    proto[op]=function(...args){
      const src=args.at(-1);
      if(src instanceof ImageBitmap)stats.uploads.push([op,src.width,src.height]);
      return upload.apply(this,args);
    };
  }
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-action]');
    if(!el||!e.isTrusted)return;
    stats.clicks++;
    event={action:+el.dataset.action,name:el.dataset.panelToggle||el.dataset.preset||el.dataset.livery||el.id,
      at:now(),frames:0,distinctFrames:0,worstSubmitMs:0};
    stats.events.push(event);
  },true);
  const raf=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=function(f){
    return raf(function(timestamp){
      stats.raf++;drawn=false;hash=2166136261;
      const start=now();
      f(timestamp);
      if(!drawn)return;
      stats.frames++;stats.last=now();
      if(event){
        event.frames++;
        if(event.lastPose!==hash){
          if(event.lastPose!=null&&event.changedPoseMs==null)event.changedPoseMs=round(now()-event.at);
          event.distinctFrames++;
          event.lastPose=hash;
        }
        if(event.frames===1)event.firstSubmitMs=round(now()-event.at);
        event.worstSubmitMs=Math.max(event.worstSubmitMs,round(now()-start));
        event.lastFrameMs=round(now()-event.at);
        if(frameTime)event.lastGapMs=round(timestamp-frameTime);
      }
      frameTime=timestamp;
    });
  };
}

async function inspect({call,evaluate,shot,stat,index}){
  stat.renderer=await evaluate('(()=>{const g=model.getContext("webgl2");const ext=g.getExtension("WEBGL_debug_renderer_info");return g.getParameter(ext?.UNMASKED_RENDERER_WEBGL??g.RENDERER)})()');
  const wait=async (predicate,msg,budget=15000)=>{
    const until=Date.now()+budget;
    while(Date.now()<until){
      const state=await evaluate('({test:!!('+predicate+'),error:document.querySelector(".webgl-unavailable:not([hidden])")?.textContent})');
      assert.ok(!state.error,state.error);if(state.test)return;
      await pause(50);
    }
    throw Error(msg+' '+JSON.stringify(await evaluate('observed.events.at(-1)')));
  };
  const selector=a=>'[data-action="'+a+'"]';
  const attr=async(s,k='aria-pressed')=>evaluate('document.querySelector('+JSON.stringify(s)+')?.getAttribute('+JSON.stringify(k)+')');
  const text=async s=>evaluate('document.querySelector('+JSON.stringify(s)+').textContent');
  const pointer=async({x,y})=>{
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    await call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1});
  };
  const click=async s=>{
    const target=typeof s==='number'?selector(s):s;
    const xy=await evaluate('('+function(sel){
      const e=[...document.querySelectorAll(sel)].find(n=>n.offsetWidth&&n.offsetHeight&&!n.disabled);
      if(!e)return null;
      e.scrollIntoView({block:'center',behavior:'instant'});
      const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      const top=document.elementFromPoint(x,y);
      if(!e.contains(top))return {blocked:top?.id||top?.tagName};
      return {x,y,action:e.dataset.action,clicks:observed.clicks};
    }.toString()+')('+JSON.stringify(target)+')');
    assert.ok(xy&&!xy.blocked,'hidden or obstructed '+target+' '+JSON.stringify(xy));
    await pointer(xy);
    if(xy.action)await wait('observed.clicks>'+xy.clicks+' && observed.events.at(-1).action==='+xy.action,'missed trusted click '+target,3000);
  };
  const settle=async(label,quiet=170)=>{
    await wait('observed.frames>0 && performance.now()-observed.last>'+quiet,label+' did not settle');
  };
  const motion=async(label)=>{
    await wait('observed.events.at(-1)?.frames>=3 && observed.events.at(-1).distinctFrames>=3',label+' no model-matrix motion');
    await settle(label);
    const q=await evaluate('observed.events.at(-1)');
    assert.ok(q.firstDrawMs>=0&&q.firstSubmitMs>=q.firstDrawMs&&q.changedPoseMs>=q.firstDrawMs,label);
    return q;
  };
  const pressed=async(a,value=true)=>assert.equal(await attr(typeof a==='number'?selector(a):a),String(value),'pressed state '+a);
  const quiet=async()=>{
    await settle('end',400);
    const counters=()=>evaluate('({raf:observed.raf,frames:observed.frames})');
    const start=await counters();await pause(900);const end=await counters();
    stat.quiet={windowMs:900,drawn:end.frames-start.frames,raf:end.raf-start.raf};
    assert.deepEqual(start,end,'unexpected animation wake');
  };
  const restore=async()=>{
    const sample=()=>evaluate('({bufferWrites:observed.bufferWrites,frames:observed.frames,uploads:observed.uploads.length,status:document.querySelector("#status").textContent,flags:[...document.querySelectorAll("[aria-pressed=true]")].map(e=>[e.id,e.dataset.action,e.dataset.value])})');
    await settle('before context loss',450);
    const before=await sample();
    const result=await evaluate('('+function(){
      const gl=model.getContext('webgl2'), ext=gl.getExtension('WEBGL_lose_context');
      if(!ext)return {error:'WEBGL_lose_context unavailable'};
      return new Promise(resolve=>{
        const start=performance.now();
        const timeout=setTimeout(()=>resolve({error:'context not restored'}),11000);
        let lost=false;
        model.addEventListener('webglcontextlost',()=>{
          lost=gl.isContextLost();
          setTimeout(()=>ext.restoreContext(),160);
        },{once:true});
        model.addEventListener('webglcontextrestored',()=>{
          clearTimeout(timeout);
          resolve({lost,restored:!gl.isContextLost(),ms:performance.now()-start});
        },{once:true});
        ext.loseContext();
      });
    }.toString()+')()');
    stat.context=result;
    assert.ok(result.lost&&result.restored,result.error||'WebGL context loss unconfirmed');
    await wait('observed.frames>'+before.frames,'context was restored but did not draw');
    if(index===0)await wait('observed.uploads.slice('+before.uploads+').some(u=>u[1]===4096)','livery not re-uploaded');
    await settle('post-restore',460);
    const after=await sample();
    assert.deepEqual(after.flags,before.flags,'restored control state');
    if(index)assert.equal(after.status,before.status,'restored station');
    stat.context.uploads=after.uploads-before.uploads;
    stat.context.bufferWrites=after.bufferWrites-before.bufferWrites;
    assert.ok(stat.context.bufferWrites>0,'geometry was not restored');
    await shot(index?'restored-engine':'restored-hangar');
    await click(index?'#plus':'[data-action="2"]');
    await wait('observed.frames>'+after.frames,'post-restore controls did not redraw');
  };
  const choose=async a=>{
    await click(a);
    for(const b of (index?[10,13,14,43]:[10,11,13,14,43]))await pressed(b,a===b);
    if(await attr(selector(12))==='true')await click(12);
    await settle('interlock '+a);
    stat.interlocks.push(a);
  };
  stat.interlocks=[];
  try {
    if(index){
      await pressed(10);
      await click('#running');await pressed(12,false);await settle('engine pause');
      const original=await text('#status');
      assert.match(original,/km\/h/);
      stat.stations=[];
      for(let j=0;j<12;j++){await click('#next');stat.stations.push(await text('#status'));}
      assert.equal(new Set(stat.stations).size,12);
      assert.equal(await text('#status'),original);
      await click('#prev');assert.equal(await text('#status'),stat.stations[10]);
      await click('#next');
      await click('#condition');await pressed(62);
      assert.notEqual(await text('#status'),original);
      await click('#flow-label');await pressed(63,false);
      await click('#flow-label');await pressed(63);
      for(const action of [13,43,13,14,10]){
        await choose(action);
        if(action===43)await shot('core-after-fan');
        if(action===14)assert.match(await text('#condition'),/反推/);
      }
      await shot('engine-section');
      await click(65);
      await restore();
      await quiet();return;
    }
    await wait('observed.uploads.some(u=>u[1]===4096)&&observed.uploads.some(u=>u[1]===1024&&u[2]===1024)','default full-res livery');
    await wait('observed.uploads.some(u=>u[1]===1536&&u[2]===512)&&observed.uploads.some(u=>u[1]===384&&u[2]===192)&&observed.uploads.filter(u=>u[1]===1024&&u[2]===256).length>=2','wing inscriptions, nose registration and both tire sizes');
    await settle('initial');
    stat.liveries=[];
    await click('[data-bench=model]');
    for(const name of ['plain','jinbei','peacock']){
      const prefix='[data-livery='+name+']';
      const cursor=await evaluate('observed.uploads.length');
      await click(prefix);await pressed(prefix);
      const uploads='observed.uploads.slice('+cursor+')';
      await wait(uploads+'.some(u=>u[1]===4096&&u[2]===1024)','airframe skin and stencils '+name);
      if(name!=='plain'){
        await wait(uploads+'.some(u=>u[1]===1024&&u[2]===1024)&&'+uploads+'.some(u=>u[1]===384&&u[2]===192)','fin and gear door registration '+name);
      }
      await settle(name);
      stat.liveries.push([name,await text('#configuration')]);
      await shot('livery-'+name);
    }
    assert.equal(new Set(stat.liveries.map(x=>x[1])).size,3);
    await click('[data-bench=training]');
    await click('#panel-workshop>summary');
    const panelList=await evaluate('[...document.querySelectorAll("[data-panel-toggle]")].map(b=>[b.dataset.panelToggle,+b.dataset.action])');
    const panels=panelList.slice(0,23); // Original combined-open stress test.
    assert.deepEqual(panelList.slice(23).map(p=>p[1]),Array.from({length:59},(_,i)=>401+i));
    assert.deepEqual(panels.map(a=>a[1]),[20,21,22,23,24,25,26,27,28,29,30,70,71,72,73,74,75,76,77,78,79,80,81]);
    stat.open=[];
    for(const [id,a] of panels){
      const button='[data-panel-toggle="'+id+'"]';
      await pressed(button,false);await click(button);
      await pressed(button);await pressed('[data-panel-id="'+id+'"]');
      const event=await motion(id);
      assert.equal(event.action,a);
      stat.open.push(event);
      if([20,21,29,70,81].includes(a))await shot(id);
    }
    assert.equal(await evaluate('document.querySelectorAll("[data-panel-toggle][aria-pressed=true]").length'),23);
    await shot('all-engaged');
    stat.closed=[];
    for(const [id] of [...panels].reverse()){
      await click('[data-panel-toggle="'+id+'"]');
      await pressed('[data-panel-id="'+id+'"]',false);
      stat.closed.push(id);
    }
    await settle('all closed');
    assert.equal(await evaluate('document.querySelectorAll("[data-panel-toggle][aria-pressed=true]").length'),0);
    for(const action of [10,13,43,14,11])await choose(action);
    await click(11);await pressed(11,false);await settle('closed section');
    stat.presets=[];
    for(const [name,expected,flap] of [['parked',42,'0'],['powered',87,'0'],['cowl',13,'0'],['flaps40',null,'8'],['landing',14,'8'],['normal',null,'0']]){
      await click('[data-preset='+name+']');
      for(const id of [42,87,13,14])await pressed(id,id===expected);
      await pressed(16,name==='landing');
      assert.equal(await evaluate('document.querySelector("#surface-flap").value'),flap);
      stat.presets.push(name);
    }
    await settle('normal');
    await click('#desktop-mode [data-mode=walk]');
    await pressed('#desktop-mode [data-mode=walk]');
    // The nose-wheel station starts crouched. Move into open space before testing a standing sprint.
    assert.match(await text('#walk-status'),/1\.3/);
    await click('[data-station=paint]');
    assert.match(await text('#walk-status'),/2\.6/);
    await click('#walk-run');await pressed('#walk-run');
    assert.match(await text('#walk-status'),/5\.8/);
    await click('#walk-height');assert.match(await text('#walk-status'),/2\.2/);
    await click('#walk-run');assert.match(await text('#walk-status'),/1\.3/);
    await click('#walk-height');assert.match(await text('#walk-status'),/2\.6/);
    const key=async(type,code,key,n)=>call('Input.dispatchKeyEvent',{type,code,key,windowsVirtualKeyCode:n,nativeVirtualKeyCode:n});
    await key('keyDown','ShiftLeft','Shift',16);
    await key('keyDown','KeyW','w',87);
    await pause(260);assert.match(await text('#walk-status'),/5\.8/);
    await shot('walk-shift');
    await key('keyUp','KeyW','w',87);await key('keyUp','ShiftLeft','Shift',16);
    assert.match(await text('#walk-status'),/2\.6/);
    await click('#leave-walk');await pressed('#desktop-mode [data-mode=walk]',false);
    await click('#walk-start');
    stat.stops=[];
    for(let j=1;j<=12;j++){
      const title=await text('#lesson-title');
      assert.ok(title.startsWith(String(j).padStart(2,'0')+'/12')&&/ATA/.test(title));
      await click('#walk-check');
      assert.equal(await evaluate('document.querySelector("#lesson-progress").value'),j);
      stat.stops.push(title);
      if(j!==12)await click('#walk-next');
    }
    await shot('walk-all-stops');
    await click('#walk-stop');
    await click('#quiz-start');
    assert.match(await text('#lesson-score'),/0 \/ 3/);
    stat.quiz=[];
    for(let j=0;j<3;j++){
      await click('#quiz-locate');
      assert.match(await text('#lesson-feedback'),/待查区域/);
      await wait('observed.events.at(-1).frames>0','teacher view did not render');
      const title=await text('#lesson-title');
      const location=await evaluate('(()=>{const r=model.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()');
      await pointer(location);
      stat.quiz.push({title,score:await text('#lesson-score'),feedback:await text('#lesson-feedback')});
    }
    assert.equal(new Set(stat.quiz.map(q=>q.title)).size,3);
    assert.deepEqual(stat.quiz.map(q=>q.score),['已找到 1 / 3','已找到 2 / 3','已找到 3 / 3'],'3D fault target scoring');
    await shot('quiz-locate');
    await click('#training-reset');
    assert.equal(await evaluate('document.querySelector("#lesson-card").hidden&&document.querySelector("#walk-panel").hidden'),true);
    await click('#desktop-mode [data-mode=whole]');
    const beforeHangar = await evaluate('observed.uploads.length');
    await click('[data-environment=hangar]');
    await wait(`observed.uploads.slice(${beforeHangar}).some(u=>[512,256,128].includes(u[1])&&u[2]!==144)`,'hangar texture upload');
    await restore();
    await quiet();
  }finally{
    stat.inputs=await evaluate('({clicks:observed.clicks,frames:observed.frames,uploads:observed.uploads,actions:observed.events.map(e=>e.action)})');
  }
}
run({instrument,inspect});
