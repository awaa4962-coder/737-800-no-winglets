import * as T from 'three';
import {submit} from './pool.js';

const levels=[36,54,81,120,180,240,320,420];
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const sameCrop=(a,b)=>a&&b&&a.side===b.side&&a.width===b.width&&a.left===b.left&&a.bottom===b.bottom&&a.epoch===b.epoch&&a.probe===b.probe;
const matching=(a,b)=>sameCrop(a,b)&&a.pixelWidth===b.pixelWidth;
function moved(a,b){
  for(let i=0;i<16;i++)if(Math.abs(a.elements[i]-b.elements[i])>1e-10*Math.max(1,Math.abs(b.elements[i])))return true;
  return false;
}

// Chart storage is owned by the paint set, not by the camera or a livery.
// Jobs carry the side, livery generation and CAD crop as one immutable value.
export function adaptiveChart({root,bounds,maxTextureSize,texture,canvas,region,enabled,materials,input,upload}){
  const world=new T.Matrix4(),projection=new T.Matrix4(),model=new T.Matrix4();
  const ray=new T.Raycaster(),ndc=new T.Vector2(),axis=new T.Vector3();
  let lastW=-1,lastH=-1,cached,dirty=true,active=0,epoch=0,desired=null,committed=null,flight=null;
  let releaseTimer=0,workTimer=0,suspended=false,cameraMoving=false;
  let explicit=false,level=-1,smallSince=0,wakeTimer=0,lastMotion=-Infinity,notify=()=>{};
  const stats={started:0,commits:0,discarded:0,localCommits:0,maxInFlight:0,fullTiles:0,samples:0};
  const pixelWidth=moving=>Math.min(moving?1536:2048,maxTextureSize);
  function show(side){
    active=side;
    enabled[0].value=+(side===1);enabled[1].value=+(side===-1);
  }
  function release(){
    clearTimeout(releaseTimer);releaseTimer=0;committed=null;
    if(canvas.width<=1)return;
    texture.dispose();canvas.width=canvas.height=1;texture.needsUpdate=true;stats.fullTiles=0;
    notify();
  }
  function clear(immediate=false){
    desired=null;level=-1;smallSince=0;cameraMoving=false;clearTimeout(wakeTimer);wakeTimer=0;
    clearTimeout(workTimer);workTimer=0;show(0);
    if(immediate)release();
    else if(!releaseTimer&&canvas.width>1)releaseTimer=setTimeout(()=>{if(!desired)release();},220);
  }
  function idleDelay(guard=140){return Math.max(0,Math.ceil(lastMotion+guard-performance.now()));}
  // After the camera stops, let workers prepare the final crop promptly.
  // Short pauses in a wheel sequence still coalesce. Main-thread fallback
  // keeps the full 140 ms guard in localReady/canContinue.
  function waitForDetail(job){return job.pixelWidth>pixelWidth(true)?idleDelay(cameraMoving?140:42):0;}
  function schedule(){
    if(workTimer||suspended||flight||!desired||matching(committed,desired))return;
    // A cancelled pool entry can resolve in a microtask. Always yield before
    // dispatch and recheck the deadline in case the camera moved again.
    workTimer=setTimeout(()=>{
      workTimer=0;
      if(desired&&waitForDetail(desired))schedule();else void process();
    },waitForDetail(desired));
  }
  async function process(){
    if(suspended||flight||!desired||matching(committed,desired))return;
    const job=flight=desired;stats.started++;stats.maxInFlight=1;
    let local=false;
    const accept=()=>!suspended&&matching(job,desired);
    try{
      const result=await submit('liveryTile',input(job,job.pixelWidth,job.pixelHeight),{
        localReady:async()=>{local=true;while(accept()&&idleDelay())await new Promise(r=>setTimeout(r,idleDelay()));},
        canContinue:()=>accept()&&!waitForDetail(job)&&(!local||!idleDelay())
      });
      if(!accept()||result.aborted||waitForDetail(job)){result.bitmap?.close?.();stats.discarded++;return;}
      // Use a regular CanvasTexture so upload uses the same flipY contract as
      // the base paint. A bitmaprenderer consumes the transferred bitmap.
      // The context type stays fixed even if a worker later falls back to 2D.
      const transfer=typeof createImageBitmap==='function'&&canvas.getContext('bitmaprenderer');
      const bitmap=transfer&&!(result.bitmap instanceof ImageBitmap)?await createImageBitmap(result.bitmap):result.bitmap;
      const commit=()=>{
        if(!accept()||waitForDetail(job)){bitmap.close?.();stats.discarded++;return;}
        if(canvas.width!==job.pixelWidth||canvas.height!==job.pixelHeight){
          // WebGL2 storage is immutable. Release the old allocation before resizing.
          texture.dispose();canvas.width=job.pixelWidth;canvas.height=job.pixelHeight;
        }
        if(transfer)transfer.transferFromImageBitmap(bitmap);
        else {canvas.getContext('2d').drawImage(bitmap,0,0);bitmap.close?.();}
        const w=bounds.right-bounds.left,h=bounds.top-bounds.bottom;
        region.value.set((job.left-bounds.left)/w,(job.bottom-bounds.bottom)/h,w/job.width,h/job.height);
        texture.needsUpdate=true;committed=job;stats.fullTiles=1;stats.commits++;
        if(local)stats.localCommits++;
        job.labels=result.labels;show(job.side);notify();
      };
      if(upload)await upload('tile',commit);else commit();
    }catch(error){
      if(accept()){desired=null;show(0);stats.error=String(error);notify();}
    }finally{
      flight=null;
      schedule();
    }
  }
  function request(cx,cy,width,side,probe=false,pixels=pixelWidth(false)){
    clearTimeout(releaseTimer);releaseTimer=0;
    const height=width*2/3,grid=width/32;
    const snap=(v,half,lo,hi)=>clamp(Math.round(v/grid)*grid,lo+half,hi-half);
    const left=snap(cx,width/2,bounds.left,bounds.right)-width/2;
    const bottom=snap(cy,height/2,bounds.bottom,bounds.top)-height/2;
    const next={side,width,height,left,bottom,epoch,probe,pixelWidth:pixels,pixelHeight:Math.round(pixels*2/3)};
    if(!matching(desired,next)){clearTimeout(workTimer);workTimer=0;}
    desired=next;
    if(matching(desired,committed))show(side);
    else {
      // Keep a valid motion preview until its nested rest tile arrives.
      // UVs still address the committed crop and no new storage is needed.
      const old=committed;
      const nested=old&&pixels>old.pixelWidth&&side===old.side&&epoch===old.epoch&&!probe&&!old.probe&&
        left>=old.left&&bottom>=old.bottom&&left+width<=old.left+old.width&&bottom+height<=old.bottom+old.height;
      show(nested||sameCrop(desired,old)?side:0);schedule();
    }
  }
  function footprint(camera,firstHit){
    // An orthographic frustum has the same physical height at every depth.
    // A wide overview cannot qualify, even when its centre ray hits the skin.
    if(camera.isOrthographicCamera&&2/camera.projectionMatrix.elements[5]>10.2)return null;
    const hits=[];
    for(const v of [-.95,0,.95])for(const u of [-.95,0,.95]){
      ndc.set(u,v);ray.setFromCamera(ndc,camera);ray.near=camera.near;ray.far=camera.far;
      const hit=firstHit(ray);stats.samples++;
      if(!hit?.uv||!hit.face)continue;
      const material=Array.isArray(hit.object.material)?hit.object.material[hit.face.materialIndex]:hit.object.material;
      const i=materials.indexOf(material);
      if(i<0||Math.abs(hit.face.normal.z)<.23)continue;
      axis.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
      if(Math.abs(axis.dot(ray.ray.direction))<.18)continue;
      hits.push({side:i%2===0?1:-1,x:bounds.left+hit.uv.x*(bounds.right-bounds.left),
        y:bounds.bottom+hit.uv.y*(bounds.top-bounds.bottom),distance:hit.distance});
    }
    if(!hits.length||hits.some(p=>p.side!==hits[0].side))return null;
    // Reject whole-aircraft views even if only a single near-centre sample
    // lands on the narrow fuselage: one isolated hit has no useful extent.
    const visibleHeight=2*(camera.isPerspectiveCamera?Math.min(...hits.map(p=>p.distance)):1)/camera.projectionMatrix.elements[5];
    if(visibleHeight>10.2||hits.length<2)return null;
    const xs=hits.map(p=>p.x),ys=hits.map(p=>p.y);
    return {x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys),side:hits[0].side};
  }
  function update(camera,viewport,options={}){
    const {moving=false,separated=false,disabled=false,occludersMoving=false,firstHit}=options;
    const now=options.now??performance.now();notify=options.invalidate??notify;
    if(explicit)return;
    if(!camera||!firstHit||separated||disabled){dirty=true;clear();return;}
    if(moving)lastMotion=performance.now();
    // The current crop is attached in skin UV space. Intermediate door,
    // blocker or cowl poses cannot move that artwork onto a different part.
    // Re-evaluate visibility at rest without raycasting every moving pose.
    if(occludersMoving){dirty=true;return;}
    const settled=cameraMoving&&!moving;
    cameraMoving=moving;
    if(settled&&workTimer){
      clearTimeout(workTimer);workTimer=0;schedule();
    }
    camera.updateWorldMatrix(true,false);root.updateWorldMatrix(true,false);
    if(dirty||options.occludersChanged||moved(camera.matrixWorld,world)||moved(camera.projectionMatrix,projection)||
      moved(root.matrixWorld,model)||lastW!==viewport.width||lastH!==viewport.height){
      world.copy(camera.matrixWorld);projection.copy(camera.projectionMatrix);model.copy(root.matrixWorld);
      lastW=viewport.width;lastH=viewport.height;cached=footprint(camera,firstHit);dirty=false;
    }
    if(!cached){clear();return;}
    const {x0,x1,y0,y1,side}=cached,s=Math.max(x1-x0,1.5*(y1-y0));
    if(s>420){clear();return;}
    let target=levels.findIndex(w=>s<=.8*w);if(target<0)target=levels.length-1;
    const shrink=target<level&&s<=.65*levels[level-1];
    // Decide the final width before promoting 1536 to 2048. Otherwise a
    // 150 ms shrink timer can immediately invalidate a full-size upload.
    if(shrink&&desired?.side===side&&!settled&&(!smallSince||now-smallSince<150)){
      if(!smallSince){smallSince=now;wakeTimer=setTimeout(()=>notify(),155);}
    }else{
      if(desired?.side!==side||target>level||shrink)level=target;
      smallSince=0;clearTimeout(wakeTimer);wakeTimer=0;
    }
    const w=levels[level],pixels=pixelWidth(options.lowResolution??moving);
    if(desired?.width===w&&desired.side===side&&x0>=desired.left+w*.1&&x1<=desired.left+w*.9&&
        y0>=desired.bottom+desired.height*.1&&y1<=desired.bottom+desired.height*.9){
      if(desired.pixelWidth!==pixels)request(desired.left+w/2,desired.bottom+desired.height/2,w,side,false,pixels);
      return;
    }
    request((x0+x1)/2,(y0+y1)/2,w,side,false,pixels);
  }
  // The explicit chart API remains available for fixed inspection crops and
  // tests. It uses exactly the same queue and texture as camera-driven paint.
  async function inspect(x,y,side,{probe=false,width=36}={}){
    explicit=Boolean(probe&&side);dirty=true;if(!side){clear();return;}
    request(x,y,width,side,probe);
    const wanted=desired;
    while(matching(desired,wanted)&&!matching(committed,wanted)){
      await new Promise(r=>setTimeout(r,10));
    }
    return matching(committed,wanted)?{chart:canvas,region:committed}:null;
  }
  return {update,inspect,suspend(){suspended=true;clearTimeout(workTimer);workTimer=0;show(0);release();},
    refine(){suspended=false;if(desired){const d=desired;epoch++;committed=null;request(d.left+d.width/2,d.bottom+d.height/2,d.width,d.side,d.probe,d.pixelWidth);}dirty=true;notify();},
    reset(){suspended=false;epoch++;explicit=false;dirty=true;clear(true);},stats,
    get state(){return {active,epoch,level,desired,committed,inFlight:!!flight,pixelsPerInch:active?committed.pixelWidth/committed.width:0};}};
}
