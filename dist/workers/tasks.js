const tau=2*Math.PI;
function noise(x,y){
  let n=Math.imul(x+1,73856093)^Math.imul(y+1,19349663);
  n=Math.imul(n^(n>>>13),1274126177);
  return ((n^(n>>>16))>>>0)/4294967296;
}

function* pbrPixels({style,size=128}){
  const albedo=new Uint8ClampedArray(4*size*size),data=new Uint8ClampedArray(albedo.length);
  for(let y=0;y<size;y++){
    for(let x=0;x<size;x++){
      const u=x/size,v=y/size,grain=noise(x,y)-.5,row=noise(0,y)-.5;
      let h=.5,lum=235,r=180;
      if(style==='brushed'||style==='anodized'){
        h+=row*.33+grain*.12;lum=235+row*(style==='brushed'?23:8)+grain*8;r=152+row*43;
      }else if(style==='braid'||style==='canvas'){
        const wire=style==='braid';
        const a=(wire?u*6+v*5:u*16),b=(wire?u*6-v*5:v*16);
        const over=(Math.floor(a)+Math.floor(b))&1;
        const warp=.5-.5*Math.cos(tau*a),weft=.5-.5*Math.cos(tau*b);
        h=.13+.72*(over?warp*(.66+.34*weft):weft*(.66+.34*warp))+grain*.08;
        lum=(wire?165:197)+(wire?85:48)*h+grain*7;r=(wire?190:224)-h*(wire?48:18);
      }else if(style==='foil'){
        const a=Math.abs(Math.sin(tau*(u*3+v*2)+.82*Math.sin(tau*v*3)));
        const b=Math.abs(Math.sin(tau*(u-v*3)+.6*Math.sin(tau*u*2)));
        h=.25+.63*Math.min(a,b)+grain*.06;lum=199+h*49;r=147+h*56;
      }else if(style==='ribbed'||style==='conduit'||style==='prism'){
        const f=style==='ribbed'?(u+v)*5:style==='conduit'?u*14:(u+v)*24;
        h=.18+.68*(.5-.5*Math.cos(tau*f))+grain*.07;
        lum=(style==='conduit'?175:200)+42*h+grain*8;r=218-h*27;
      }else if(style==='carbon'){
        const drag=Math.sin(tau*(v*21+.4*Math.sin(tau*u*2)));
        h=.5+.38*grain+.105*drag;lum=214+46*grain+drag*9;r=220+grain*24;
      }else{
        const coarse=noise(x>>1,y>>1)-.5;
        h=.5+grain*.48+coarse*.26;lum=(style==='cast'?219:230)+grain*22+coarse*20;r=202+grain*45;
      }
      const i=4*(size*y+x);
      albedo.set([lum,lum,lum,255],i);
      const srgb=albedo[i]/255;
      const linear=srgb>.04045?Math.pow((srgb+.055)/1.055,2.4):srgb/12.92;
      data.set([h*255,r,linear*255,255],i);
    }
    if((y&7)===7)yield;
  }
  return {albedo,data};
}
function* tirePixels({pixels,width,height}){
  let seed=37;
  for(let y=0;y<height;y++){
    const edge=Math.abs(2*y/(height-1)-1),t=Math.min(1,Math.max(0,(edge-.24)/(.45-.24)));
    const contact=1-t*t*(3-2*t);
    for(let x=0;x<width;x++){
      const i=4*(y*width+x);
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const shade=39+6*contact+(pixels[i]-115)*.30+((seed>>>24)/255-.5)*5;
      pixels[i]=shade;pixels[i+1]=shade;pixels[i+2]=shade+1;
    }
    if((y&7)===7)yield;
  }
  return {pixels};
}
// Leaves keep original triangle order so draw ranges, face winding and material
// groups still use Three's public Mesh.raycast implementation on the main thread.
function* triangleBlocks({position,index}){
  const count=index?.length??position.length/3,leaves=[];
  for(let start=0;start<count;start+=96){
    const end=Math.min(count,start+96),box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for(let k=start;k<end;k++){
      const i=(index?index[k]:k)*3;
      for(let axis=0;axis<3;axis++){
        const p=position[i+axis];if(p<box[axis])box[axis]=p;if(p>box[axis+3])box[axis+3]=p;
      }
    }
    leaves.push({box,start,end});if((leaves.length&63)===0)yield;
  }
  const boxes=new Float32Array((leaves.length*2-1)*6),links=new Int32Array((leaves.length*2-1)*2);
  let next=0;
  function* split(list){
    const node=next++,offset=node*6,b=list[0].box.slice();
    for(const {box} of list)for(let a=0;a<3;a++){b[a]=Math.min(b[a],box[a]);b[a+3]=Math.max(b[a+3],box[a+3]);}
    boxes.set(b,offset);
    if(list.length===1){links[node*2]=-1-list[0].start;links[node*2+1]=list[0].end;return node;}
    let axis=0;for(let a=1;a<3;a++)if(b[a+3]-b[a]>b[axis+3]-b[axis])axis=a;
    list.sort((a,c)=>a.box[axis]+a.box[axis+3]-c.box[axis]-c.box[axis+3]);
    const h=list.length>>1;
    if((node&63)===0)yield;
    links[node*2]=yield* split(list.slice(0,h));links[node*2+1]=yield* split(list.slice(h));
    return node;
  }
  yield* split(leaves);return {boxes,links};
}
function* rows(kind,input){
  if(kind==='pbr')return yield* pbrPixels(input);
  if(kind==='tire')return yield* tirePixels(input);
  if(kind==='bvh')return yield* triangleBlocks(input);
  throw new Error('Unrecognized worker task '+kind);
}
export function runSync(kind,input){
  const iterator=rows(kind,input);let step;do{step=iterator.next();}while(!step.done);return step.value;
}
function yieldThread(){return globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0));}
function paintCanvas(width,height,read=false){
  const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(width,height):document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  return {canvas,ctx:canvas.getContext('2d',{willReadFrequently:read})};
}
// ImageBitmap ignores WebGL's UNPACK_FLIP_Y flag. Bake the GPU orientation
// here; the side underlays used for inspection crops stay in drawing space.
const finishAtlas=canvas=>typeof createImageBitmap==='function'
  ?createImageBitmap(canvas,{imageOrientation:'flipY',premultiplyAlpha:'none'}):canvas;
function cadTransform(c,w,h,left,right,bottom,top){
  const sx=w/(right-left),sy=h/(top-bottom);
  c.setTransform(sx,0,0,-sy,-left*sx,top*sy);
}
function drawnOnCAD(c,img,x,y,w,h,sourceHalf){
  if(!img)return;
  c.save();c.translate(x,y);c.scale(1,-1);
  if(sourceHalf===undefined)c.drawImage(img,0,0,w,h);
  else c.drawImage(img,0,sourceHalf*img.height/2,img.width,img.height/2,0,0,w,h);
  c.restore();
}
function characterInk(ctx,side,input,paint,marks,ink,skin,zone){
  paint.paintTitles(ctx,input.name,side,marks,zone);
  if(zone==='fin')return;
  ink.paintSkinJoints(ctx,side);
  skin.paintFuselageDetails(ctx,side,(x,y)=>({y:y-ink.bellyDrop(x,y)}));
  ink.paintServiceMarkings(ctx,input.name,side,input.power);
}
// Each hemisphere receives a constant number of texels per meridian radian,
// including at its pole. Stencils stay in the measured station/elevation datum.
async function liveryAtlas(input,cooperate){
  const [paint,marks,ink,skin]=await Promise.all([input.url,input.marks,input.ink,input.fuselage].map(url=>import(url)));
  const {width:w,height:h,part,art,table}=input,half=h/2;
  const {canvas,ctx}=paintCanvas(w,h,true);
  ctx.fillStyle='white';ctx.fillRect(0,0,w,h);
  if(art)ctx.drawImage(art,0,0,w,h);
  if(part==='fin'){
    for(const [i,side] of [[0,1],[1,-1]]){
      ctx.save();ctx.beginPath();ctx.rect(0,i*half,w,half);ctx.clip();
      ctx.translate(0,i*half);ctx.scale(w/450,-half/302);ctx.translate(-1030,-1185);
      characterInk(ctx,side,input,paint,marks,ink,skin,'fin');ctx.restore();
    }
    return {bitmap:await finishAtlas(canvas)};
  }
  const top=916,bottom=728,left=-72,right=1480;
  const sideHeight=Math.ceil(w*(top-bottom)/(right-left));
  const elevation=paintCanvas(w,sideHeight,true),plan=paintCanvas(w,sideHeight,true);
  const raw=paintCanvas(w,h,true);
  raw.ctx.drawImage(art,0,0,w,h);
  const diffuse=raw.ctx.getImageData(0,0,w,h).data;
  const color=ctx.getImageData(0,0,w,h),rgba=color.data;
  const midpoint=new Float64Array(w),radius=new Float64Array(w);
  let j=0;
  for(let x=0;x<w;x++){
    const station=left+(x+.5)*(right-left)/w;
    while(j<table.length-2&&station>table[j+1][0])j++;
    const a=table[j],b=table[j+1],t=Math.min(1,Math.max(0,(station-a[0])/(b[0]-a[0])));
    const low=a[1]+t*(b[1]-a[1]),high=a[2]+t*(b[2]-a[2]),lo=low-ink.bellyDrop(station,low);
    midpoint[x]=(lo+high)/2;radius[x]=Math.max(.05,(high-lo)/2);
  }
  const answer={};
  for(const [i,side] of [[0,1],[1,-1]]){
    const c=elevation.ctx;c.resetTransform();c.clearRect(0,0,w,sideHeight);
    cadTransform(c,w,sideHeight,left,right,bottom,top);
    characterInk(c,side,input,paint,marks,ink,skin,'body');
    const lines=c.getImageData(0,0,w,sideHeight).data;
    for(let y=0;y<half;y++){
      const cos=Math.cos(Math.PI*(y+.5)/half);
      for(let x=0,k=4*w*(y+i*half);x<w;x++,k+=4){
        const hCAD=midpoint[x]+radius[x]*cos,fy=(top-hCAD)*sideHeight/(top-bottom)-.5;
        const y0=Math.floor(fy);
        if(y0<0||y0>=sideHeight-1)continue;
        const a=4*(w*y0+x),b=a+w*4,blend=fy-y0;
        const wa=(1-blend)*lines[a+3]/255,wb=blend*lines[b+3]/255;
        if(wa+wb===0)continue;
        for(let n=0;n<3;n++)rgba[k+n]=rgba[k+n]*(1-wa-wb)+lines[a+n]*wa+lines[b+n]*wb;
      }
      if(cooperate&&(y&63)===63)await yieldThread();
    }
    // Keep only the CPU-side transparent art underlay in elevation space for
    // arbitrary 2K inspection crops; titles and service lettering are always
    // rerasterized at the resolution of the current tile.
    const pixels=plan.ctx.createImageData(w,sideHeight),dst=pixels.data;
    for(let y=0;y<sideHeight;y++){
      const elevationY=top-(y+.5)*(top-bottom)/sideHeight;
      for(let x=0,k=y*w*4;x<w;x++,k+=4){
        const n=(elevationY-midpoint[x])/radius[x];
        if(n<=-1||n>=1)continue;
        const sample=Math.max(0,Math.min(half-1,half*Math.acos(n)/Math.PI-.5));
        const iy=Math.min(half-2,Math.floor(sample)),a=4*((iy+i*half)*w+x),b=a+w*4,f=sample-iy;
        for(let channel=0;channel<4;channel++)dst[k+channel]=diffuse[a+channel]*(1-f)+diffuse[b+channel]*f;
      }
      if(cooperate&&(y&63)===63)await yieldThread();
    }
    plan.ctx.putImageData(pixels,0,0);
    if(plan.canvas.transferToImageBitmap)answer[side===1?'port':'starboard']=plan.canvas.transferToImageBitmap();
    else{
      const copy=paintCanvas(w,sideHeight);copy.ctx.drawImage(plan.canvas,0,0);
      answer[side===1?'port':'starboard']=copy.canvas;
    }
  }
  ctx.putImageData(color,0,0);answer.bitmap=await finishAtlas(canvas);return answer;
}


export async function runJob(kind,input,cooperate=false,canContinue=()=>true){
  // Without a worker the immutable full-resolution topology remains active.
  if(kind==='batchLOD')return cooperate?{}:(await import(input.url)).reduceBucket(input);
  if(kind==='liveryAtlas')return liveryAtlas(input,cooperate);
  if(kind==='livery'||kind==='liveryTile'){
    const {width,height,bounds,table,name,side,url}=input;
    const module=await import(url);
    const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(width,height):document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d'),{left,right,bottom,top}=bounds,sx=width/(right-left),sy=height/(top-bottom);
    ctx.setTransform(sx,0,0,-sy,-left*sx,top*sy);ctx.fillStyle='white';ctx.fillRect(left,bottom,right-left,top-bottom);
    const profile=x=>{
      let lo=0,hi=table.length-1;if(x<=table[0][0])return table[0];if(x>=table[hi][0])return table[hi];
      while(hi-lo>1){const m=(hi+lo)>>1;if(table[m][0]<=x)lo=m;else hi=m;}
      const a=table[lo],b=table[hi],t=(x-a[0])/(b[0]-a[0]);return a.map((v,i)=>v+(b[i]-v)*t);
    };
    if(cooperate){await yieldThread();if(!canContinue())return {aborted:true};}
    const labels=[];
    if(input.probe){
      const draw=ctx.fillText.bind(ctx);
      ctx.fillText=(word,...args)=>{
        const m=ctx.getTransform(),p=m.transformPoint({x:args[0],y:args[1]});
        if(p.x>=0&&p.y>=0&&p.x<width&&p.y<height)labels.push({word,x:p.x,y:p.y,sx:m.a,sy:m.d});
        draw(word,...args);
      };
    }
    const marks=input.marks?await import(input.marks):null;
    if(input.artwork){
      drawnOnCAD(ctx,input.artwork,-72,916,1552,188);
      drawnOnCAD(ctx,input.fin,1030,1185,450,302,side===1?0:1);
      module.paintTitles(ctx,name,side,marks);
    }else module.paintLivery(ctx,name,side,profile,marks);
    if(kind==='liveryTile'){
      const [skin,fuselage]=await Promise.all([import(input.ink),import(input.fuselage)]);
      const layers=[()=>skin.paintSkinJoints(ctx,side),()=>fuselage.paintFuselageDetails(ctx,side,(x,y)=>({y:y-skin.bellyDrop(x,y)})),
        ()=>skin.paintServiceMarkings(ctx,name,side,input.power)];
      for(const draw of layers){
        if(cooperate){await yieldThread();if(!canContinue())return {aborted:true};}
        draw();
      }
    }
    return {bitmap:canvas.transferToImageBitmap?.()??canvas,labels};
  }
  const iterator=rows(kind,input);let budget=performance.now(),step;
  do{
    step=iterator.next();
    if(cooperate&&!step.done&&performance.now()-budget>4){await yieldThread();budget=performance.now();}
  }while(!step.done);
  return step.value;
}
export const taskModuleURL=import.meta.url;
