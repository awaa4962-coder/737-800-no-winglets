// All artwork is in side elevation. Text is laid out separately for each side.
// Fuselage and fin use the same drawing datum so the peacock's feathers cross the joint.
export const liveries = {
  peacock: '东航云南 · 紫孔雀 · B-5701',
  jinbei: '日本越洋航空 · 蓝色鲸鲨 · JA05RK',
  plain: '素色外形',
};
export const paintBounds = {left:-72, right:1480, bottom:732, top:1180};

const paths=new Map();
function fixedPath(d){
  if(!paths.has(d))paths.set(d,new Path2D(d));
  return paths.get(d);
}
function fill(ctx, color, path) {
  ctx.fillStyle=color;
  ctx.fill(fixedPath(path));
}
function ellipse(ctx, x, y, rx, ry, color, rotation=0) {
  ctx.beginPath();
  ctx.ellipse(x,y,rx,ry,rotation,0,Math.PI*2);
  ctx.fillStyle=color;
  ctx.fill();
}
function lettering(ctx, side, word, x, y, width, font, color) {
  ctx.save();
  ctx.translate(x,y);
  ctx.font=font;
  const natural=ctx.measureText(word).width;
  ctx.scale(side*width/natural,1);
  ctx.textAlign='center';
  ctx.fillStyle=color;
  ctx.fillText(word,0,0);
  ctx.restore();
}

function peacock(ctx,side) {
  // Reference landmarks on B-5701: front door, forward overwing hatch and aft door.
  ctx.transform(2.03,0,0,-2.03,-338,1599.1);
  const wine='#9d095c', pink='#b21677', deep='#82004d';
  ctx.save();ctx.translate(54.48,0);ctx.scale(.86,1);
  fill(ctx,pink,'M140 396.2 C143.9 390.6 149.4 387.9 156.9 389 C172 390.1 180.4 397.8 190.8 404.5 C204.3 411.5 217.5 414.7 230 412.9 C217.3 415.3 205.1 412.9 191.2 406.6 C175.5 399.4 162.2 393.5 149.4 394.6 C148 394.6 147.1 394.9 146.7 395.1 C149.4 395.1 151.4 395.8 150.4 396.4 C148.2 398.2 142.9 398.2 140 396.2 Z');
  fill(ctx,'#55b9d9','M132 403.3 C140.8 401.1 150.8 399.8 157.7 404.1 C154.7 405.7 148.6 404.4 142.5 402.6 C146.8 406 154.7 407.7 160.4 405.1 C157.6 401.6 151.8 399.2 145.8 399.2 C155.6 397.9 161.5 401 169.7 405.9 C176.3 409.8 181.6 412.6 186.3 413.5 C197.2 415 207.9 412.9 218.5 414.7 C205.4 414.7 196.9 416 186.1 414.7 C174.5 414 164.4 413.5 154.7 411.6 C144.4 409.6 137.3 407 132 403.3 Z');
  fill(ctx,'#b63c40','M173.8 404.9 C181.6 405.7 185.5 408.2 191.3 409.8 C195.1 411.1 197.4 411.1 199.4 411.3 C194.1 412.4 190.6 411.3 185.8 409.3 C180.8 407 177.3 405.7 173.8 404.9 Z');
  ctx.restore();

  // Keep the forward edge of the peacock's neck just aft of the bare
  // static plate on B-5701. The feather train has separate registration.
  ctx.save();ctx.translate(450,0);ctx.scale(.94,1);ctx.translate(-450,0);
  const plum=ctx.createLinearGradient(0,353,0,418);
  plum.addColorStop(0,'#c12183');plum.addColorStop(.56,'#a30962');plum.addColorStop(1,deep);
  fill(ctx,plum,'M267 357 C275 357 279 361 275 370 C270 381 285 392 303 393 C326 396 342 386 356 376 C351 384 340 391 333 395 Q352 392 374 382 Q369 389 354 397 Q380 386 401 385 Q420 383 443 386 C407 386 384 396 376 405 C400 407 425 407 452 404 C473 403 507 392 533 391 C503 397 485 409 466 417 C428 434 358 434 310 421 C279 414 262 402 263 387 C263 376 274 368 270 361 Z');
  fill(ctx,'#820d42','M265 352.6 C266.4 345.9 274.6 350 278.2 348.4 Q282.5 347 279.7 344.1 C286.8 348.1 288.3 351.7 284.7 352.6 C280.4 353.8 273.8 349 268.6 350.7 Q266.2 351.1 265 352.6 Z');
  fill(ctx,'#6ebcd2','M295 384 Q301 377 305 381 Q305 385 300 385 Q303 390 309 386 C316 382 310 378 307 380 C310 373 315 375 318 377 Q322 379 324 382 Q319 382 317 385 Q310 395 302 391 Q299 390 295 384 Z');
  fill(ctx,'#8ed0df','M300 378 Q303 376 307 379 Q305 381 302 382 Z');

  ctx.restore();
  // Each train feather has its own curved shaft, eye and taper. The tips
  // above the fuselage crown are painted on the fin in the same coordinates.
  function feather(baseX,baseY,tipX,tipY,breadth,lean) {
    ctx.save();ctx.translate(tipX,tipY);ctx.transform(breadth,0,-lean,1,0,0);
    const dy=baseY-tipY, dx=(baseX-tipX+lean*dy)/breadth;
    const outline=`M${dx} ${dy} C${dx*.65} ${dy*.93} -7 46 -8 21 C-9 11 -6 1 -1 0 C7 -2 11 6 9 17 C7 33 0 45 -9 51 Q-5 49 0 45 C-12 ${dy*.72} ${dx*.53} ${dy*.96} ${dx} ${dy} Z`;
    fill(ctx,wine,outline);
    const eye='M0 -1 C.65 -1 1 -.55 1 -.13 C1 .45 .46 .85 0 1 C-.42 .74 -1 .33 -1 -.15 C-1 -.63 -.60 -1 0 -1 Z';
    for(const [x,y,w,h,color] of [
      [.1,13.6,6.4,9.9,'#72b746'],[.18,14.4,5.4,8.9,'#fffaf0'],
      [.3,14.9,4.8,7.8,'#d32a38'],[.48,16.3,4.4,6.8,'#fffdf3'],
      [.6,17.1,3.85,5.8,'#3159a0'],[.6,17.5,2.8,4.8,'#273878']
    ]){
      ctx.save();ctx.translate(x,y);ctx.scale(w,h);fill(ctx,color,eye);ctx.restore();
    }
    ctx.restore();
  }
  fill(ctx,deep,'M455 419 C565 417 677 398 706 380 C667 405 572 427 490 429 Z');
  fill(ctx,pink,'M525 421 C609 407 635 395 668 374 C662 385 651 396 627 405 C663 399 687 381 707 371 C689 394 640 411 598 419 Z');
  feather(579,416,740,343,.59,.38);
  feather(608,411,770,317,.85,.42);
  feather(623,410,804,294,.98,.53);
  fill(ctx,pink,'M659 406 C724 392 771 365 809 323 C815 315 814 328 803 340 C767 377 723 397 659 406 Z');
  fill(ctx,wine,'M578 422 C630 409 695 408 726 386 C705 410 630 421 578 422 Z');
  for(const [x,y,s,angle] of [[719,395,1.10,-.24],[773,386,.76,-.34],[795,358,.53,-.54],[797,377,.55,-.45],[681,410,.59,-.14]]) {
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(s,s);
    fill(ctx,wine,'M-65 6 C-43 5 -18 1 -7 -3 C7 -10 16 -3 12 2 C7 7 -1 6 -6 4 Q-30 9 -65 6 Z');
    ellipse(ctx,4,.6,5.7,2.45,'#7caf50');ellipse(ctx,4.18,.70,4.92,2.10,'#fff9ea');
    ellipse(ctx,4.25,.77,4.23,1.70,'#ce2a38');ellipse(ctx,4.64,.98,3.50,1.45,'#fffaf0');
    ellipse(ctx,4.82,1.09,2.82,1.18,'#304780');ctx.restore();
  }
}
// First frame and Save Data use a vector silhouette without fetching optional artwork.
function sharkPreview(ctx){
  ctx.save();ctx.transform(1.52,-.025,0,-1.52,-176,1492);
  const body='M16 424 Q110 292 332 374 Q429 396 495 396 Q511 398 550 379 Q576 365 588 395 Q591 411 622 409 L679 406 Q716 383 725 401 Q729 421 752 416 L802 413 Q830 390 853 381 Q900 369 946 373 Q863 396 865 433 Q880 461 840 449 Q822 438 804 445 L729 462 Q713 472 689 461 L482 467 Q438 480 390 470 Q375 457 361 470 Q329 484 306 466 Q122 478 16 444 Z';
  fill(ctx,'#0666ac',body);ctx.save();ctx.clip(fixedPath(body));
  for(let row=0;row<9;row++)for(let i=0;i<35;i++){
    const x=75+i*21+(row%2)*7,y=353+row*13+1.6*Math.sin(i*1.4);
    ellipse(ctx,x,y,3+(i+row)%3,3.2+(i+row)%2,'#eef4ef');
  }
  ctx.restore();
  for(let i=0;i<5;i++){ctx.save();ctx.translate(259+i*16,432);ctx.scale(1,1-i*.105);fill(ctx,'#162332','M0 0 Q25 15 0 34 Q13 16 0 0 Z');ctx.restore();}
  ellipse(ctx,124,457,8.5,7.9,'#edf6ef');ellipse(ctx,124,457,6.2,5.6,'#172635');ctx.restore();
}
function skyTeam(ctx,x,y,side){
  ctx.save();ctx.translate(x,y);ctx.scale(side,-1);ctx.strokeStyle='#3b4a61';ctx.lineWidth=.32;
  ctx.beginPath();ctx.ellipse(0,0,6.6,6.8,0,0,Math.PI*2);ctx.stroke();
  for(const offset of [-1.6,0,1.6]){
    ctx.save();ctx.translate(0,offset);ctx.beginPath();ctx.moveTo(-4.9,1.5);
    ctx.bezierCurveTo(-2.8,3.1,-2.0,-1.4,.55,-1.9);ctx.bezierCurveTo(2.1,-2.4,3.6,-1.2,4.8,-2.9);
    ctx.lineWidth=.55;ctx.stroke();ctx.restore();
  }
  ctx.textAlign='center';ctx.font='bold 1.55px Arial';ctx.fillStyle='#303e53';ctx.fillText('SKYTEAM',0,4.6);ctx.restore();
}
export function paintTitles(ctx,name,side,marks,zone='all'){
  if(name==='plain')return;
  ctx.save();ctx.scale(1,-1);
  const upright=(x,y,fn)=>{ctx.save();ctx.translate(x,-y);ctx.scale(side,1);fn();ctx.restore();};
  if(name==='peacock'){
    if(zone!=='fin'){
      upright(458,876,()=>marks?.drawAirlineTitle(ctx,side===1?'中國東方航空':'空航方東國中',0,0,181,19,'#95193c'));
      upright(933,877,()=>marks?.drawAirlineTitle(ctx,side===1?'雲南公司':'司公南雲',0,0,116,18.4,'#95193c'));
      lettering(ctx,side,'CHINA EASTERN',713,-868,200,'italic bold 21px Arial, sans-serif','#21466a');
      lettering(ctx,side,'B-5701',1066,-868,79,'italic bold 18px Arial, sans-serif','#24323c');
    }
    if(zone!=='body')upright(1359,1049,()=>marks?.drawTailMark(ctx,'peacock',0,0,side*94,98));
  }else{
    if(zone!=='fin'){
      lettering(ctx,side,'JAPAN TRANSOCEAN AIR',899,-875,359,'italic 900 20px Arial, sans-serif','#222b34');
      ellipse(ctx,899+side*189,-882,2.4,2.4,'#b82545');
      const aft=1242;
      lettering(ctx,side,'JA05RK',aft,-873,59,'bold 13.7px Arial, sans-serif','#222832');
      upright(aft,859,()=>{
        ctx.fillStyle='#178aba';ctx.fillRect(-29,-3.6,19,7.1);
        ctx.fillStyle='#fafdf5';ctx.font='bold 2.85px sans-serif';ctx.textAlign='center';ctx.fillText('沖縄美ら海',-19.4,-.4);
        ctx.font='2.05px Arial';ctx.fillText('AQUARIUM',-19.4,2.35);ctx.fillStyle='#293c4a';
        ctx.font='5.5px Arial';ctx.fillText('×',-5.7,1.8);marks?.drawTailMark(ctx,'jinbei',.3,-.4,7.5,7.5);
        ctx.fillStyle='#24303a';ctx.font='italic 900 8.4px Arial';ctx.fillText('JTA',14.7,2.7);
      });
      lettering(ctx,side,'BOEING 737-800',aft,-834,62,'italic bold 7.2px Arial','#27313a');
    }
    if(zone!=='body'){
      // Flush fasteners just ahead of the rudder hinge, in CAD inches.
      ctx.fillStyle='rgba(67,76,83,.35)';ctx.beginPath();
      for(let y=901;y<=1162;y+=2.6){
        const x=1296.54+137.67*(y-898.54)/263.27-2.1;
        ctx.moveTo(x+.21,-y);ctx.arc(x,-y,.21,0,2*Math.PI);
      }
      ctx.fill();
      upright(1348,995,()=>marks?.drawTailMark(ctx,'jinbei',0,0,107,107));
    }
  }
  ctx.restore();
  if(name==='peacock'&&zone!=='fin')skyTeam(ctx,side===1?85:76,851,side);
}
let extra,loading;
const skies=new Map();
export async function prepareLivery(name){
  if(name==='jinbei'&&!extra){
    loading??=import('./liveries-extra.js').catch(error=>{loading=null;throw error;});
    extra=await loading;
  }
}
// CPU bitmap cache; the paint set alone creates GPU textures. The loader owns the URLs.
export function prepareLiveryArt(name){
  if(name==='plain')return Promise.resolve(null);
  if(!skies.has(name)){
    const load=async part=>{
      const key='liveries/'+name+'-'+part,modules=globalThis.studyModules;
      const url=modules?.kind&&modules.kind!=='development'?await modules.assetUrl(key,'image/webp'):new URL('./'+key+'.webp',import.meta.url).href;
      const img=new Image();img.decoding='async';img.src=url;await img.decode();
      return typeof createImageBitmap==='function'?createImageBitmap(img):img;
    };
    const task=Promise.all([load('body'),name==='peacock'?load('fin'):null]).then(([body,fin])=>({body,fin})).catch(error=>{skies.delete(name);throw error;});
    skies.set(name,task);
  }
  return skies.get(name);
}
export function liveryWorkerURL(){return import.meta.url;}
export function hasFish(){return Boolean(extra);}
export function paintLivery(ctx,name,side,bodyAt,marks,zone='all'){
  ctx.save();if(name==='jinbei')sharkPreview(ctx);else if(name==='peacock')peacock(ctx,side);
  ctx.restore();paintTitles(ctx,name,side,marks,zone);
}
export function paintEngineFish(ctx){extra?.paintEngineFish(ctx);}
export function paintBellyFish(ctx){extra?.paintBellyFish(ctx);}

