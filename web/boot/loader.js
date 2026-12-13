// Platform-only bridge. The aircraft, camera, mechanisms and UI state live in Wasm.
(async function () {
  'use strict';
  const lookup = id => document.getElementById(id);
  const canvas = lookup('model')||lookup('viewport');
  const loading = lookup('load');
  const progress = lookup('boot-progress');
  const status = lookup('status');
  const controller = new AbortController();
  const listen = (target, type, callback, options) =>
    target.addEventListener(type, callback, {...options, signal: controller.signal});
  function fail(message) {
    if (loading) loading.hidden = true;
    const el = document.querySelector('.webgl-unavailable') || status ||
      document.body.appendChild(document.createElement('p'));
    el.hidden = false;
    el.textContent = String(message);
    el.setAttribute('role', 'alert');
  }

  try {
    if (!globalThis.WebAssembly) throw Error('浏览器未启用 WebAssembly，请启用后重新加载。');
    if (!globalThis.DecompressionStream) throw Error('浏览器不支持 gzip 解压，请更新后重试。');
    if (!canvas) throw Error('缺少三维画布。');
    const gl = canvas.getContext('webgl2',{alpha:true, antialias:true, powerPreference:'high-performance'});
    if (!gl) throw Error('无法启动 WebGL2。请开启浏览器硬件加速或更换支持 WebGL2 的设备。');
    const offline = lookup('embedded-packs');
    const expected = '%%MANIFEST_SHA%%';
    const main = '%%ENTRY%%';
    const decoder = new TextDecoder();
    const toBytes = base64 => Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    async function expand(packed) {
      // Match xtask::ui_payload. Only markup/styles use this alphabet.
      const alphabet=[];
      for(let c=33;c<=126;c++)if(![34,38,39,60,62].includes(c))alphabet.push(c);
      const start=packed.indexOf('.')+1, bytes=new Uint8Array(+packed.slice(0,start-1));
      for(let i=start,j=0;i<packed.length;i+=5){
        let n=0;
        for(let k=4;k>=0;k--)n=n*85+alphabet.indexOf(packed.charCodeAt(i+k));
        for(let k=0;k<4&&j<bytes.length;k++)bytes[j++]=n>>>(8*k);
      }
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).text();
    }
    const style=lookup('ui-style');
    if(style?.dataset.gzip) {
      const [css,markup]=await Promise.all([expand(style.dataset.gzip),expand(style.dataset.controls)]);
      const blocks=markup.split('\0'), slots=document.querySelectorAll('template[data-ui]');
      if(blocks.length!==slots.length) throw Error('工作台组件数量不匹配');
      const parser=new DOMParser();
      slots.forEach((slot,i)=>slot.replaceWith(...parser.parseFromString(blocks[i],'text/html').body.childNodes));
      delete style.dataset.controls;
      style.textContent=css;
      delete style.dataset.gzip;
    }
    async function verify(bytes, sha256) {
      if (!globalThis.crypto?.subtle) throw Error('资源校验需要 HTTPS、localhost 或本地离线版。');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const actual = Array.from(digest, x=>x.toString(16).padStart(2,'0')).join('');
      if (actual !== sha256) throw Error('资源校验失败，请刷新页面后重试。');
      return bytes;
    }
    async function receive(path, total, report, priority) {
      const response = await fetch(path, {signal:controller.signal, priority});
      if (!response.ok || !response.body) throw Error('资源请求失败 '+response.status);
      if (!total) return new Uint8Array(await response.arrayBuffer());
      if (response.headers.get('Content-Encoding')?.includes('gzip'))
        throw Error('分包被重复解压，请检查服务器配置。');
      const bytes = new Uint8Array(total);
      const reader = response.body.getReader();
      let n = 0;
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        if (value.length > total - n) {
          await reader.cancel();
          throw Error('收到超长的资源分包。');
        }
        bytes.set(value,n);
        n += value.length;
        report?.(n,total);
      }
      if (n !== total) throw Error('下载的分包不完整。');
      return bytes;
    }
    const raw = offline ? new TextEncoder().encode(lookup('embedded-manifest').textContent) :
      await receive('manifest.json');
    const manifest = JSON.parse(decoder.decode(await verify(raw, expected)));
    if (manifest.format !== 2) throw Error('资源清单版本不匹配。');
    const embedded = offline ? JSON.parse(offline.textContent) : null;
    offline?.remove();
    lookup('embedded-manifest')?.remove();
    const pending = new Map();
    // release_asset frees decoded bytes after upload. The preload queue must
    // remember prior successes independently without retaining their buffers.
    const delivered = new Set();
    let foreground=0;
    async function inflate(bytes, item) {
      if (bytes.length !== item.bytes) throw Error('资源大小不匹配。');
      await verify(bytes,item.sha256);
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      const body = new Uint8Array(await new Response(stream).arrayBuffer());
      if (body.length !== item.uncompressedBytes) throw Error('解压后的资源不完整。');
      return body;
    }
    function load(name, report, priority='auto') {
      if (!pending.has(name)) {
        const promise = (async()=>{
          const item = manifest.packs[name] || manifest.assets[name];
          if (!item) throw Error('缺少资源 '+name);
          if(embedded)return inflate(toBytes(embedded[name]),item);
          const urgent=priority!=='low';
          if(urgent)foreground++;
          try{
            for(let attempt=0;;attempt++){
              try{
                const body=await inflate(await receive(item.path,item.bytes,report,priority),item);
                delivered.add(name);
                return body;
              }
              catch(error){
                if(controller.signal.aborted||attempt||!urgent)throw error;
                await new Promise(resolve=>setTimeout(resolve,180));
              }
            }
          }finally{if(urgent)foreground--;}
        })().catch(error=>{pending.delete(name); throw error;});
        pending.set(name,promise);
      }
      const job=pending.get(name);
      // An interactive request arriving during a low-priority read joins it.
      // If that speculative read fails, allow one new foreground request.
      if(priority!=='low'&&job?.background)return job.catch(error=>{
        if(controller.signal.aborted)throw error;
        return load(name,report,priority);
      });
      return job;
    }
    const wasm = await load(main, (n, total)=>{
      if (progress) {progress.max=total;progress.value=n;}
      if (loading&&total) {
        const pct=Math.min(99,Math.floor(n*100/total)),bar=loading.querySelector('.load-track');
        if(bar){
          bar.setAttribute('aria-valuenow',pct);
          bar.querySelector('i').style.transform='scaleX('+(pct/100)+')';
          lookup('load-percent').textContent=pct+'%';
        }
      }
    });
    pending.delete(main);
    if (embedded) delete embedded[main];
    let api, raf=0, failed=false, suspended=false, stopped=false;
    const memory = () => api.memory;
    const device = graphics(gl,memory);
    const text = (address, length) => decoder.decode(new Uint8Array(memory().buffer, address, length));
    function wake() {
      if (!raf && !stopped && !failed && !suspended && !document.hidden) {
        raf=requestAnimationFrame(now=>{
          raf=0;
          try {
            if(api.frame(now)) wake();
          } catch (error) {failed=true;fail(error);}
        });
      }
    }
    // Speculative downloads are declared by the build recipe. They never
    // instantiate a module or allocate a GPU object, and never trigger RAF.
    function preload(queue){
      if(embedded||!queue?.length||navigator.connection?.saveData)return;
      let last=performance.now(),held=0,timer=0;
      const input=e=>{
        if(e.type==='pointerdown')held++;
        if(e.type==='pointerup'||e.type==='pointercancel')held=Math.max(0,held-1);
        if(e.type==='blur')held=0;
        last=performance.now();
      };
      const watch=['pointerdown','pointerup','pointercancel','wheel','keydown','keyup','blur'];
      const finish=()=>{
        clearTimeout(timer);
        for(const type of watch)window.removeEventListener(type,input,true);
      };
      for(const type of watch)listen(window,type,input,{capture:true,passive:true});
      controller.signal.addEventListener('abort',finish,{once:true});
      let i=0;
      const step=async()=>{
        const conn=navigator.connection;
        if(stopped||failed||conn?.saveData||i>=queue.length){finish();return;}
        const slow=['slow-2g','2g','3g'].includes(conn?.effectiveType);
        if(document.hidden||suspended||held||foreground||performance.now()-last<350){
          timer=setTimeout(step,document.hidden?1200:260);return;
        }
        const key=queue[i++];
        if(!pending.has(key)&&!delivered.has(key)){
          const job=load(key,null,'low');
          job.background=true;
          try{await job;}catch{/* A later explicit request can retry. */}
        }
        if(!stopped)timer=setTimeout(step,slow?1400:95);
      };
      timer=setTimeout(step,360);
    }
    // Canvas bindings consume drawing operations from the Rust paint crate.
    // No application data, path coordinates or paint recipes live in this host.
    async function rasterize({width,height,commands,source,key}, cache) {
      const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(width,height):document.createElement('canvas');
      canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d');
      const lines=commands.split('\n');
      if(lines[0]==='transparent')lines.shift();
      else {ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);}
      // Optional source rectangle in the same pixel space as the vector
      // instructions. Crop *before* compositing so fine type stays vector.
      const box=lines[0]?.startsWith('crop\t')?lines.shift().split('\t').slice(1).map(Number):null;
      const [left,top,sw,sh]=box||[0,0,width,height], ux=width/sw, uy=height/sh;
      if(source) {
        const cached=cache&&box;
        const image=cached&&cache.key===key?cache.image:await createImageBitmap(source);
        if(cached&&cache.image!==image){
          cache.image?.close();cache.key=key;cache.image=image;
        }
        try {
          ctx.imageSmoothingQuality='high';
          if(box)ctx.drawImage(image,left,top,sw,sh,0,0,width,height);
          else ctx.drawImage(image,0,0,width,height);
        } finally {if(!cached)image.close();}
      }
      for(const line of lines) {
        if(!line)continue;
        const [op,color,x,y,sx,sy,value,extra]=line.split('\t');
        ctx.setTransform(sx*ux,0,0,sy*uy,(x-left)*ux,(y-top)*uy);
        ctx.fillStyle=color;
        if(op==='path')ctx.fill(new Path2D(value),'evenodd');
        else if(op==='clip'){ctx.save();ctx.clip(new Path2D(value));}
        else if(op==='restore')ctx.restore();
        else if(op==='rect')ctx.fillRect(0,0,1,1);
        else if(op==='label') {
          ctx.font=extra;ctx.textAlign='center';ctx.textBaseline='middle';
          ctx.fillText(value,0,0,1390);
        } else if(op==='text') {
          ctx.font=extra;ctx.textAlign='center';ctx.textBaseline='alphabetic';
          ctx.scale(1/Math.max(.001,ctx.measureText(value).width),1);
          ctx.fillText(value,0,0);
        } else if(op==='fasteners'){
          ctx.save();ctx.lineCap='round';ctx.setLineDash([.04,4.7]);ctx.strokeStyle=color;
          ctx.lineWidth=+extra;ctx.stroke(new Path2D(value));ctx.restore();
        } else if(op==='stroke'){
          ctx.strokeStyle=color;ctx.lineWidth=+extra;ctx.stroke(new Path2D(value));
        } else throw Error('Invalid raster instruction');
      }
      return createImageBitmap(canvas,{imageOrientation:'flipY',premultiplyAlpha:'none'});
    }
    let painter,idlePainter;
    function paint(args) {
      if(typeof OffscreenCanvas==='undefined'||typeof Worker==='undefined')return rasterize(args);
      return new Promise((resolve,reject)=>{
        let url;
        clearTimeout(idlePainter);
        const fallback=()=>{
          painter?.terminate();
          painter=null;
          if(!stopped)requestAnimationFrame(()=>rasterize(args).then(resolve,reject));
          else resolve(null);
        };
        try {
          // One promise chain serializes these jobs. Reuse the worker and a
          // single decoded source during camera motion, release both on idle.
          if(!painter){
            const source='const rasterize=('+rasterize.toString()+');\nconst cache={};self.onmessage=async({data})=>{try{const bitmap=await rasterize(data,cache);self.postMessage(bitmap,[bitmap]);}catch{self.postMessage(null)}}';
            url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
            painter=new Worker(url);
          }
          painter.onerror=e=>{e.preventDefault();fallback();};
          painter.onmessage=({data})=>{
            if(!data){fallback();return;}
            painter.onmessage=painter.onerror=null;
            idlePainter=setTimeout(()=>{painter?.terminate();painter=null;},1800);
            resolve(data);
          };
          painter.postMessage(args);
        } catch { fallback(); }
        finally { if(url)URL.revokeObjectURL(url); }
      });
    }
    // Let the first model frame be presented before optional paint traffic.
    let painting=new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    let generation=0, detailController, detail;
    function createJobs(){
      detailController=new AbortController();
      detail=typeof detailWorker==='function'?detailWorker(()=>api,()=>load('lod'),wake,detailController.signal):undefined;
    }
    const expired=g=>stopped||suspended||generation!==g;
    createJobs();
    let bayModule,bayLoading;
    function loadBays(){
      if(bayModule||bayLoading||stopped)return;
      bayLoading=load('bays').then(data=>WebAssembly.instantiate(data)).then(({instance})=>{
        bayModule=instance.exports;
        pending.delete('bays');
        if(!stopped)wake();
      }).catch(()=>{
        pending.delete('bays');
        if(!stopped && status)status.textContent='检修舱资源未就绪，请重新点选。';
      }).finally(()=>{bayLoading=null;});
    }
    const host = {
      bay(index,out,size){
        if(!bayModule){loadBays();return 0;}
        if(!out)return bayModule.bay_build(index);
        new Uint8Array(memory().buffer,out,size).set(new Uint8Array(bayModule.memory.buffer,bayModule.bay_data(),size));
        return size;
      },
      dispatch_detail:(p,n)=>stopped||suspended?0:(detail?.(p,n)??0),
      field(p,n,out,capacity) {
        const value=document.querySelector(text(p,n))?.value||'';
        return new TextEncoder().encodeInto(value,new Uint8Array(memory().buffer,out,capacity)).written;
      },
      dom(p,n,k,m,v,b) {
        const field=text(k,m),value=text(v,b);
        for(const node of document.querySelectorAll(text(p,n))) {
          if(field==='anchor'){
            const anchor=document.querySelector('button[data-action="'+value+'"]')?.parentElement;
            node.hidden=!anchor||value==='78';
            if(!node.hidden&&anchor.nextElementSibling!==node)anchor.after(node);
          }
          else if(field==='lead'){
            if(!node.lead){
              const s=node.parentNode.firstElementChild;
              const make=(p,t)=>p.appendChild(document.createElementNS(s.namespaceURI,t));
              const g=node.lead=make(s,'g');
              g.setAttribute('class',node.classList[1]);
              make(g,'path');
              make(g,'circle').setAttribute('r',2.6);
            }
            const [x,y]=value.split(' ');
            const g=node.lead;
            g.firstChild.setAttribute('d','M'+value);
            g.lastChild.setAttribute('cx',x);
            g.lastChild.setAttribute('cy',y);
          }
          else if(field==='text') node.textContent=value;
          else if(field.startsWith('class.')) node.classList.toggle(field.slice(6),value==='true');
          else if(['checked','hidden','disabled','open'].includes(field))node[field]=value==='true';
          else if(field==='value')node.value=value;
          else if(!field.startsWith('on')) node.setAttribute(field,value);
          if(field==='hidden'&&node.lead)node.lead.style.display=node.hidden?'none':'';
        }
      },
      status(p,n){if (status) status.textContent=text(p,n);},
      error(p,n){failed=true;fail(text(p,n));},
      now_ms(){return performance.now();},
      save_data(){return +!!navigator.connection?.saveData;},
      async request_asset(p,n,ticket,foreground) {
        const g=generation,key=text(p,n);
        let body;
        try {body=await load(key,null,foreground?'high':'low');}
        catch {body=null;}
        if (expired(g) || !api) return;
        try {
          let dest=0;
          if(body) {
            dest=api.asset_alloc(body.length);
            // asset_alloc may have grown Wasm memory. Never retain a stale view.
            if(dest)new Uint8Array(memory().buffer,dest,body.length).set(body);
          }
          api.asset_done(ticket,dest,dest?body.length:0);
          wake();
        } catch (error) {failed=true;fail(error);}
      },
      release_asset(p,n){pending.delete(text(p,n));},
      request_image(p,n,ticket) {
        const g=generation;
        const blob=new Blob([new Uint8Array(memory().buffer,p,n)],{type:'image/webp'});
        painting=painting.then(async()=>{
          if(expired(g))return;
          let bitmap,handle;
          try{bitmap=await createImageBitmap(blob,{premultiplyAlpha:'none'});}catch{bitmap=null;}
          await new Promise(resolve=>requestAnimationFrame(resolve));
          try{
            if(expired(g))return;
            handle=bitmap?device.bitmap(bitmap):0;
            api.bitmap_ready(ticket,handle,bitmap?.width||0,bitmap?.height||0);
            wake();
          }finally{
            if(handle)device.forget(handle);
            bitmap?.close();
          }
        }).catch(error=>{failed=true;fail(error);});
      },
      request_bitmap(p,n,q,len,width,height,ticket) {
        const g=generation,key=text(p,n),commands=text(q,len);
        // Bind a fresh frame for each GPU handoff. No intermediate 4K DOM canvas.
        painting=painting.then(async()=>{
          if(expired(g))return;
          let bitmap,handle;
          try {
            const source=key?new Blob([await load(key)],{type:manifest.assets[key].mime}):null;
            if(expired(g))return;
            bitmap=await paint({width,height,commands,source,key});
          } catch {bitmap=null;}
          await new Promise(resolve=>requestAnimationFrame(resolve));
          try {
            if(expired(g))return;
            handle=bitmap?device.bitmap(bitmap):0;
            api.bitmap_ready(ticket,handle,bitmap?.width||0,bitmap?.height||0);
            wake();
          } finally {
            if(handle)device.forget(handle);
            bitmap?.close();
          }
        }).catch(error=>{failed=true;fail(error);});
      },
    };
    const result=await WebAssembly.instantiate(wasm,{host,gfx:device});
    api=result?.instance?.exports;
    const required=['start','resize','input','frame','destroy','context_lost','context_restored','abi_version'];
    if(main==='core')required.push('bitmap_ready','asset_alloc','asset_done','detail_alloc','detail_done');
    const missing=!(api?.memory instanceof WebAssembly.Memory)?'memory':
      required.find(name=>typeof api[name]!=='function');
    if(missing)throw Error('WebAssembly 接口不完整，缺少 '+missing+'，请刷新页面。');
    if(api.abi_version!=null){
      const abi=typeof api.abi_version==='function'?api.abi_version():api.abi_version.value;
      if(abi!==manifest.format)throw Error('WebAssembly 接口版本不匹配，请刷新页面。');
    }
    // Keep DOM projection and picking in native display pixels. Only the
    // render target is supersampled; a zoom gesture must not change speed.
    const quality=document.querySelector('[data-quality]');
    let viewWidth=0,viewHeight=0,extreme=false;
    const maxBuffer=gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    const viewport=gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    function size() {
      const {width,height}=canvas.getBoundingClientRect();
      lookup('flow-tags').value=String(Math.round(width));
      const w=Math.max(1, Math.round(width*devicePixelRatio));
      const h=Math.max(1, Math.round(height*devicePixelRatio));
      const next=quality?.value==='1';
      const scale=Math.min(next?2:1,maxBuffer/w,maxBuffer/h,viewport[0]/w,viewport[1]/h);
      const rw=Math.max(1,Math.floor(w*scale)),rh=Math.max(1,Math.floor(h*scale));
      const changed=viewWidth!==w||viewHeight!==h||next!==extreme||canvas.width!==rw||canvas.height!==rh;
      if(canvas.width!==rw)canvas.width=rw;
      if(canvas.height!==rh)canvas.height=rh;
      viewWidth=w;viewHeight=h;extreme=next;
      return changed;
    }
    function resize() {
      if(!suspended&&size()){
        api.resize(viewWidth,viewHeight);
        input(14,+extreme,gl.drawingBufferWidth,gl.drawingBufferHeight);
      }
    }
    function input(kind,a=0,b=0,c=0,d=0) {
      if(!stopped&&!failed&&!suspended){api.input(kind,a,b,c,d);wake();}
    }
    size();
    api.start(viewWidth,viewHeight);
    if(failed)return;
    if(quality){
      if(extreme)input(14,1,gl.drawingBufferWidth,gl.drawingBufferHeight);
      listen(quality,'change',resize);
    }
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    if(reduced.matches)input(13,1);
    listen(reduced,'change',e=>input(13,+e.matches));
    if(loading)loading.hidden=true;
    if(main==='core' && (offline||!navigator.connection?.saveData))
      requestAnimationFrame(()=>requestAnimationFrame(loadBays));
    if(!offline)requestAnimationFrame(()=>requestAnimationFrame(()=>preload(manifest.preload?.[main])));
    const observer=new ResizeObserver(resize);
    observer.observe(canvas);
    listen(window,'resize',resize);
    for (const [name,kind] of [['pointerdown',1],['pointermove',2],['pointerup',3],['pointercancel',4]]) {
      listen(canvas,name,event=>{
        if(kind===1)canvas.setPointerCapture(event.pointerId);
        const r=canvas.getBoundingClientRect();
        if(r.width&&r.height)input(kind,(event.clientX-r.left)*viewWidth/r.width,
          (event.clientY-r.top)*viewHeight/r.height,event.button,event.pointerId);
      });
    }
    listen(canvas,'wheel',event=>{
      event.preventDefault();
      input(5,event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?innerHeight:1));
    },{passive:false});
    listen(canvas,'contextmenu',event=>event.preventDefault());
    for(const [name,kind] of [['keydown',6],['keyup',7]])listen(window,name,event=>{
      if (kind===6 && (event.target.isContentEditable||event.target.matches?.('input,textarea,select')))return;
      if(event.repeat)return;
      if(document.body.classList.contains('walking')&&[37,38,39,40].includes(event.keyCode))event.preventDefault();
      input(kind,event.keyCode,+event.shiftKey,+event.ctrlKey,+event.altKey);
    });
    function action(event) {
      const el=event.target.closest?.('[data-action]');
      if(!el||el.disabled)return;
      const field=el.matches('input,select,textarea');
      if(field===(event.type==='click'))return;
      input(8,+el.dataset.action,+ (el.dataset.values?.split(',')[el.value]??el.dataset.value??(el.type==='checkbox'?el.checked:el.value))||0);
    }
    for(const event of ['pointerover','pointerout','focusin','focusout'])listen(document,event,e=>{
      const el=e.target.closest?.('[data-action]');
      if(el && !el.contains(e.relatedTarget))input(12,+el.dataset.action,+(event==='pointerover'||event==='focusin'));
    });
    listen(document,'click',action);
    listen(document,'input',action);
    const handle=lookup('sheet-handle');
    if(handle){
      let grip;
      listen(handle,'pointerdown',event=>{
        if(grip)return;
        handle.setPointerCapture(event.pointerId);
        grip={id:event.pointerId,y:event.clientY,height:lookup('workbench').getBoundingClientRect().height};
        input(11,1,0,innerHeight,grip.height);
      });
      for(const [type,stage] of [['pointermove',2],['pointerup',3],['pointercancel',4],['lostpointercapture',4]]){
        listen(handle,type,event=>{
          if(event.pointerId!==grip?.id)return;
          input(11,stage,event.clientY-grip.y,innerHeight,grip.height);
          if(stage!==2)grip=null;
        });
      }
    }
    const stick=lookup('walk-joystick'),thumb=lookup('walk-stick');
    if(stick&&thumb){
      let pointer;
      const track=e=>{
        if(pointer!==e.pointerId)return;
        const box=stick.getBoundingClientRect(),radius=box.width*.31;
        const x=(e.clientX-box.x-box.width/2)/radius, y=(e.clientY-box.y-box.height/2)/radius;
        const scale=Math.max(1,Math.hypot(x,y));
        thumb.style.setProperty('--stick-x',x*radius/scale+'px');
        thumb.style.setProperty('--stick-y',y*radius/scale+'px');
        input(10,x/scale,-y/scale,+(scale>1.35));
      };
      listen(stick,'pointerdown',e=>{
        if(pointer!=null)return;
        pointer=e.pointerId;
        stick.setPointerCapture(pointer);
        track(e);
      });
      listen(stick,'pointermove',track);
      listen(stick,'lostpointercapture',e=>{
        if(pointer!==e.pointerId)return;
        pointer=null;
        thumb.removeAttribute('style');
        input(10);
      });
    }
    listen(window,'blur',()=>input(9));
    listen(document,'visibilitychange',()=>{
      if(suspended)return;
      if(document.hidden){input(9);api.suspend?.();}else{api.resume?.();wake();}
    });
    listen(canvas,'webglcontextlost',event=>{
      event.preventDefault();suspended=true;
      generation++;
      detailController.abort();
      if(raf)cancelAnimationFrame(raf);
      raf=0;
      api.context_lost?.();
    });
    listen(canvas,'webglcontextrestored',()=>{
      if(!api.context_restored){fail('图形上下文已重置，请重新加载。');return;}
      createJobs();suspended=false;
      try{
        api.context_restored();
        resize();
        wake();
      }catch(error){failed=true;fail(error);}
    });
    listen(window,'pagehide',e=>{
      if(e.persisted)return;
      stopped=true;
      if(raf)cancelAnimationFrame(raf);
      observer.disconnect();
      clearTimeout(idlePainter);
      painter?.terminate();
      detailController.abort();
      controller.abort();
      delivered.clear();
      pending.clear();
      api.destroy?.();
    });
    wake();
  } catch (error) {fail(error.message||error);}
})();
