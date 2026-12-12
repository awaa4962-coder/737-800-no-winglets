'use strict';
// Only actual GL commands in the delivered pages are observed. No app hooks,
// Wasm memory, animation overrides or direct application commands are used.
const assert = require('node:assert/strict');
const pause = require('node:timers/promises').setTimeout;
const run = require('./server17.cjs');

function instrument() {
  const proto = WebGL2RenderingContext.prototype;
  const objects = new WeakMap(), names = new WeakMap(), uniforms = new WeakMap();
  const topology = new Map(), retained = new Set(), views = [], faults = [];
  const probe = window.cutAudit = {
    frame:0, at:0, click:0, action:null, compiled:0, linked:0,
    liveObjects:{Buffer:0,VertexArray:0,Texture:0,Framebuffer:0,Program:0},
    warm:{color:0,depth:0,productionDepthDraws:0,scissorReset:false,viewportReset:false,matchedPrograms:[]}
  };
  const warm=probe.warm, primed=new Set(), used=new Set();
  let scissor=false, pixel=false, tiny=false, viewport=null;
  let serial=0, current, bound, program, fbo, sectors, drawn=0;
  const hook = (name, watch) => {
    const real=proto[name];
    proto[name]=function(...args) {
      const result=real.apply(this,args);
      watch.call(this,result,...args);
      return result;
    };
  };
  function resource(handle) {
    const a={id:++serial,writes:0,deletes:0};
    objects.set(handle,a);
    return a;
  }
  // Identify quarter-cut views by their actual EBO contents. Unlike a
  // lifetime or buffer-size heuristic, this excludes unrelated worker LOD,
  // even when a worker uploads an alternate EBO during a side change.
  function matches(p,src,dst,q) {
    const y=q<2?1:-1, z=(q===0||q===3)?1:-1;
    const eps=Math.fround(0.000003*0.0254);
    let n=0;
    for(let i=0;i<src.length;i+=3) {
      // A triangle is wholly retained if it lies entirely outside the
      // removed halfspace along either axis. Mixed faces are split off.
      const a=src[i]*3,b=src[i+1]*3,c=src[i+2]*3;
      if(Math.max(y*p[a+1],y*p[b+1],y*p[c+1])>eps &&
         Math.max(z*p[a+2],z*p[b+2],z*p[c+2])>eps)continue;
      for(let j=0;j<3;j++)if(dst[n++]!==src[i+j])return false;
    }
    return n===dst.length;
  }
  function register(v) {
    const [pos]=v.attributes;
    if(!pos||!v.index||!v.index.static||!pos.static||v.attributes.length<3)return;
    let src=topology.get(pos.id);
    if(!src){
      topology.set(pos.id,v);
      return;
    }
    if(src===v||src.index===v.index||src.index.bytes<=v.index.bytes)return;
    const p=new Float32Array(pos.copy);
    const Index=p.length/3<=65535?Uint16Array:Uint32Array;
    const old=new Index(src.index.copy), next=new Index(v.index.copy);
    if(old.length%3||next.length%3)return;
    const valid=[0,1,2,3].filter(q=>matches(p,old,next,q));
    if(!valid.length)return;
    if(src.attributes.length!==v.attributes.length||src.attributes.some((a,j)=>a!==v.attributes[j])) {
      faults.push('index view changed normal/UV streams');
    }
    for(const a of src.attributes)retained.add(a);
    v.quads=valid;
    v.parent=src;
    views.push(v);
  }
  for(const kind of Object.keys(probe.liveObjects)) {
    hook('create'+kind,h=>{if(h)probe.liveObjects[kind]++});
    hook('delete'+kind,(_,h)=>{if(h)probe.liveObjects[kind]--});
  }
  hook('compileShader',()=>probe.compiled++);
  hook('linkProgram',()=>probe.linked++);
  hook('createBuffer',resource);
  hook('createVertexArray',h=>{resource(h).attributes=[]});
  hook('bindVertexArray',(_,h)=>{current=objects.get(h)});
  hook('bindBuffer',function(_,target,h){
    if(target===this.ARRAY_BUFFER)bound=objects.get(h);
    else if(target===this.ELEMENT_ARRAY_BUFFER&&current)current.index=objects.get(h);
  });
  hook('vertexAttribPointer',(_,i)=>{if(current)current.attributes[i]=bound});
  hook('bufferData',function(_,target,bytes,usage) {
    const element=target===this.ELEMENT_ARRAY_BUFFER;
    const b=element?current?.index:bound;
    if(!b)return;
    b.writes++;
    b.static=usage===this.STATIC_DRAW;
    b.bytes=bytes.byteLength;
    if(b.static) {
      // Detach from the transient Wasm-backed views passed to WebGL.
      b.copy=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+b.bytes);
      if(element)register(current);
    }
  });
  hook('bufferSubData',function(_,target){
    const b=target===this.ELEMENT_ARRAY_BUFFER?current?.index:bound;
    if(b)b.writes++;
  });
  hook('deleteVertexArray',(_,h)=>{if(h)objects.get(h).deletes++});
  hook('deleteBuffer',(_,h)=>{
    if(!h)return;
    const b=objects.get(h);
    b.deletes++;
    if(b.deletes>1)faults.push('duplicate buffer deletion '+b.id);
    topology.delete(b.id);
    b.copy=null;
  });
  hook('getUniformLocation',(l,p,n)=>{if(l)names.set(l,n)});
  hook('useProgram',(_,p)=>{
    if(!p)return;
    if(!uniforms.has(p))uniforms.set(p,{q:null,side:0});
    program=uniforms.get(p);
  });
  hook('uniform4fv',(_,loc,d)=>{
    if(names.get(loc)==='planes[0]'){
      program.q=!d[1]||!d[6]?null:(d[1]<0?(d[6]<0?0:1):(d[6]<0?3:2));
    }
  });
  hook('uniformMatrix4fv',(_,loc,t,d)=>{
    if(names.get(loc)==='model')program.side=Math.abs(d[14])<0.0001?0:Math.sign(d[14]);
  });
  hook('bindFramebuffer',function(_,target,h){if(target!==this.READ_FRAMEBUFFER)fbo=h});
  hook('viewport',(_,x,y,w,h)=>{
    tiny=!!fbo&&w===1&&h===1;
    viewport=[x,y,w,h];
  });
  hook('enable',function(_,v){if(v===this.SCISSOR_TEST)scissor=true});
  hook('disable',function(_,v){if(v===this.SCISSOR_TEST)scissor=false});
  hook('scissor',(_,x,y,w,h)=>{pixel=x===0&&y===0&&w===1&&h===1});
  hook('clear',function(_,mask){
    if(!fbo&&!scissor&&(mask&this.COLOR_BUFFER_BIT)){
      if(!probe.frame){
        warm.scissorReset=!this.isEnabled(this.SCISSOR_TEST);
        warm.viewportReset=viewport?.join(',')===[0,0,this.drawingBufferWidth,this.drawingBufferHeight].join(',');
      }
      probe.frame++;
      probe.at=performance.now();
      sectors=new Set();
      drawn=0;
    }
  });
  hook('drawElements',function(_,mode,count,type,offset) {
    if(!current||mode!==this.TRIANGLES)return;
    if(fbo&&!tiny)warm.productionDepthDraws++;
    if(program.q!=null){
      if(tiny||(!fbo&&scissor&&pixel)){
        if(tiny)warm.depth++;else warm.color++;
        primed.add(program);
      }else if(primed.has(program)&&!used.has(program)){
        used.add(program);
        warm.matchedPrograms.push(fbo?'depth':'color');
      }
    }
    if(fbo||scissor)return;
    if(current.deletes||current.index?.deletes||current.attributes.some(a=>a?.deletes))faults.push('draw with retired stream');
    if(program.q!=null)sectors.add(program.q);
    if(!current.parent)return;
    const bytes=type===this.UNSIGNED_SHORT?2:4;
    if(offset||bytes*count!==current.index.bytes)faults.push('incomplete cut draw '+current.id);
    current.frame=probe.frame;
    current.side=program.side;
    drawn+=count/3;
  });
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-action]');
    if(b&&e.isTrusted){probe.click++;probe.action=+b.dataset.action;}
  },true);
  probe.read=()=>{
    const live=views.filter(v=>!v.deletes||!v.index.deletes);
    const shown=live.filter(v=>v.frame===probe.frame);
    const gl=document.getElementById('model').getContext('webgl2');
    const sources=[...retained];
    return {
      frame:probe.frame, glError:gl.getError(), faults:faults.slice(0,8),
      objectCount:probe.liveObjects,
      clippedByShader:[...sectors], submittedTriangles:drawn,
      created:views.length, deletedEBO:views.filter(v=>v.index.deletes===1).length,
      deletedVAO:views.filter(v=>v.deletes===1).length,
      deletedVBO:sources.filter(a=>a.deletes).length,
      reuploads:sources.reduce((n,a)=>n+a.writes-1,0),
      protectedStreams:sources.length, protectedBytes:sources.reduce((n,a)=>n+a.bytes,0),
      live:live.map(v=>v.id), shared:live.map(v=>v.attributes[0].id).sort((a,b)=>a-b),
      unique:shown.filter(v=>v.quads.length===1).length,
      quads:[...new Set(shown.flatMap(v=>v.quads))],
      sides:[...new Set(shown.map(v=>v.side))],
      shaderCompiles:probe.compiled, programLinks:probe.linked
    };
  };
}

async function inspect({call,evaluate,shot,stat,index}){
  const wait=async predicate=>{
    const deadline=Date.now()+30000;
    while(Date.now()<deadline){
      if(await evaluate(predicate))return;
      await pause(75);
    }
    throw Error('timeout '+predicate+' '+JSON.stringify(await evaluate('cutAudit.read()')));
  };
  stat.renderer=await evaluate('(()=>{const gl=document.getElementById("model").getContext("webgl2");const x=gl.getExtension("WEBGL_debug_renderer_info");return gl.getParameter(x?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)})()');
  if(process.platform==='win32'&&!process.env.NG_VERIFY_SOFTWARE)assert.match(stat.renderer,/Direct3D11|D3D11/i,'native ANGLE D3D11 unavailable');
  stat.before=await evaluate('({compiles:cutAudit.compiled,links:cutAudit.linked,objects:cutAudit.liveObjects})');
  const click=async action=>{
    const p=await evaluate('('+function(id) {
      const el=document.querySelector('[data-action="'+id+'"]');
      if(!el||!el.offsetWidth||!el.offsetHeight||el.disabled)return null;
      el.scrollIntoView({block:'center',behavior:'instant'});
      const r=el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))return null;
      return {x,y,click:cutAudit.click};
    }.toString()+')('+action+')');
    assert.ok(p,'button missing or occluded '+action);
    for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{
      type,x:p.x,y:p.y,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1
    });
    await wait('cutAudit.click>' + p.click + '&&cutAudit.action===' + action);
  };
  const pressed=action=>evaluate('document.querySelector(\'[data-action="'+action+'"]\').getAttribute("aria-pressed")==="true"');
  const settle=async(frame,rapid)=>{
    if(await pressed(12))await click(12);
    if(rapid)return wait('cutAudit.frame>'+frame+' && performance.now()-cutAudit.at>120');
    await wait('cutAudit.frame>'+frame+' && performance.now()-cutAudit.at>420');
    const n=await evaluate('cutAudit.frame');
    await pause(170);
    await wait('cutAudit.frame>='+n+' && performance.now()-cutAudit.at>570');
  };
  const observed=new Map(), previous=new Set();
  // A fully occluded inboard cut can still submit a perfectly valid
  // draw list. Inspect the central crop of the actual composed frame as
  // well; exclude UI chips so their white text cannot pass this guard.
  const viewportSample=async()=>{
    const crop=await evaluate('('+function(){
      const r=document.getElementById('model').getBoundingClientRect();
      return {x:Math.ceil(r.x+r.width*.2),y:Math.ceil(r.y+r.height*.28),width:Math.floor(r.width*.6),height:Math.floor(r.height*.44),scale:1};
    }.toString()+')()');
    const png=await call('Page.captureScreenshot',{format:'png',clip:crop});
    return evaluate('('+async function(base64,c){
      const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),ch=>ch.charCodeAt(0))],{type:'image/png'}));
      const canvas=new OffscreenCanvas(c.width,c.height),ctx=canvas.getContext('2d');
      ctx.drawImage(bitmap,0,0);bitmap.close();
      for(const item of document.querySelectorAll('button:not([hidden]),[role="status"]')){
        const r=item.getBoundingClientRect();
        if(r.width&&r.height)ctx.clearRect(r.x-c.x-6,r.y-c.y-6,r.width+12,r.height+12);
      }
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      let total=0,neutral=0,sum=0,sq=0;
      for(let i=0;i<pixels.length;i+=4){
        if(!pixels[i+3])continue;
        const r=pixels[i],g=pixels[i+1],b=pixels[i+2],l=(r+g+b)/3;
        total++;sum+=l;sq+=l*l;
        if(l>28&&l<220&&Math.max(r,g,b)-Math.min(r,g,b)<52)neutral++;
      }
      return {samples:total,neutralFraction:neutral/total,luminanceStd:Math.sqrt(sq/total-(sum/total)**2)};
    }.toString()+')('+JSON.stringify(png.data)+','+JSON.stringify(crop)+')');
  };
  stat.steps=[];
  const sample=async(action,label,q,side,capture)=>{
    const frame=action?await evaluate('cutAudit.frame'):0;
    if(action)await click(action);
    await settle(frame,label.startsWith('repeat-'));
    const result=await evaluate('cutAudit.read()');
    const {shared,live,...info}=result;
    stat.steps.push({label,expectedQuadrant:q,expectedSide:side,activeViews:live.length,...info});
    assert.deepEqual(info.faults,[]);
    assert.equal(info.shaderCompiles,stat.before.compiles,label+' new shader compilation');
    assert.equal(info.programLinks,stat.before.links,label+' new program link');
    assert.equal(info.glError,0,label+' GL error');
    assert.equal(info.deletedVBO,0,label+' shared VBO deleted');
    assert.equal(info.reuploads,0,label+' shared VBO overwritten');
    assert.equal(info.deletedVAO+live.length,info.created,label+' VAO leak');
    assert.equal(info.deletedEBO+live.length,info.created,label+' EBO leak');
    assert.ok(!live.some(x=>previous.has(x)),label+' stale index view retained');
    previous.clear();
    for(const id of live)previous.add(id);
    assert.equal(await pressed(10),q!==null&&side!==-1,label+' left selection');
    if(!index)assert.equal(await pressed(11),q!==null&&side===-1,label+' right selection');
    if(q===null){
      assert.deepEqual(live,[],label+' leaked temporary VAO/EBO');
      assert.deepEqual(info.clippedByShader,[],label+' stale GPU clipping');
      return;
    }
    assert.ok(info.unique>=4&&info.submittedTriangles>1000,label+' no settled cut geometry');
    assert.deepEqual(info.quads,[q],label+' wrong retained EBO geometry');
    assert.deepEqual(info.sides,[side],label+' mirrored or incorrect installation');
    assert.deepEqual(info.clippedByShader,[q],label+' wrong two-plane GPU clipping');
    const key=side+'/'+q;
    if(observed.has(key))assert.deepEqual(shared,observed.get(key),label+' source buffers changed across re-open');
    observed.set(key,shared);
    if(capture){
      await shot(label);
      const v=stat.steps.at(-1).pixels=await viewportSample();
      assert.ok(v.samples>5000&&v.neutralFraction>.08&&v.luminanceStd>18,label+' engine obscured in viewport');
    }
  };
  const prefix=index?'standalone':'left', side=index?0:1;
  await sample(index?null:10,prefix+'-q0',0,side,true);
  for(let q=1;q<4;q++)await sample(65,prefix+'-q'+q,q,side,true);
  if(!index){
    for(const q of [1,2,3,0])await sample(q===1?11:65,'right-q'+q,q,-1,true);
    await sample(10,'swap-left',0,1);
    await sample(11,'swap-right',1,-1);
    await sample(11,'right-closed',null,0);
    await sample(11,'right-reopened',1,-1);
    await sample(11,'right-closed-again',null,0);
    await sample(10,'left-reopened',0,1);
    // Repeat both directions with a live quarter cut. Verify that all
    // resource classes (including edge meshes and flow geometry) plateau.
    const plateau={};
    stat.swapCycles=process.argv.includes('--quick')?0:30;
    for(let i=1;i<=stat.swapCycles;i++)for(const a of [11,10]) {
      await sample(a,'repeat-'+i+'-'+a,a===11?1:0,a===11?-1:1);
      const counts=stat.steps.at(-1).objectCount;
      if(!plateau[a])plateau[a]=counts;
      else assert.deepEqual(counts,plateau[a],'live resources changed at swap cycle '+i);
    }
  }
  await sample(10,prefix+'-closed',null,0);
  await sample(10,prefix+'-again',0,side);
  await sample(10,prefix+'-closed-again',null,0);
  assert.equal(observed.size,index?4:8);
  stat.warm=await evaluate('cutAudit.warm');
  assert.ok(stat.warm.color&&stat.warm.depth,'two-plane warmup missing');
  assert.ok(stat.warm.scissorReset&&stat.warm.viewportReset,'warmup leaked render state');
  // The stand-alone engine has no receiving floor or production shadow
  // pass. Both shaders must be warmed, but only the colour pass runs there.
  assert.equal(stat.warm.productionDepthDraws>0,!index);
  assert.deepEqual(stat.warm.matchedPrograms.sort(),index?['color']:['color','depth']);
}

run({name:'cut17',instrument,inspect});
