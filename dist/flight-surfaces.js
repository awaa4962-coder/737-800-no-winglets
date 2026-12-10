import * as T from 'three';
import {contourStations,faceToward,reverseFaces} from './model-geometry.js';
import cad from './cad-data.js';
import {batchStatic} from './landing-gear.js';
import {cutWells} from './wheel-wells.js';

const mix=T.MathUtils.lerp, clamp=T.MathUtils.clamp, rad=T.MathUtils.degToRad;
const V=(x,y,z)=>new T.Vector3(x,y,z);
const fixed=v=>()=>v;
const ranges=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n));
const stops=[0,1,2,5,10,15,25,30,40];
export {stops as flapStops};
const smooth=(a,b,t)=>T.MathUtils.smoothstep(t,a,b);
const lining=new T.MeshStandardMaterial({color:0x737b78,metalness:.36,roughness:.61});
// The internal end ribs meet the underside skin exactly. Bias only their
// raster depth inward so edge samples do not shine through the enamel.
const fixedRibLining=lining.clone();
fixedRibLining.polygonOffset=true;fixedRibLining.polygonOffsetFactor=1;fixedRibLining.polygonOffsetUnits=3;
// The free edge of this sheet is visible through the clevis slot from both sides.
const lapSkin=lining.clone();lapSkin.side=T.DoubleSide;
const linkage=new T.MeshStandardMaterial({color:0x8c9897,metalness:.68,roughness:.34});
const piston=new T.MeshStandardMaterial({color:0xc3cbca,metalness:.78,roughness:.27});
const sealLine=new T.LineBasicMaterial({color:0x606d70,transparent:true,opacity:.46});
const wingGrey=new T.MeshStandardMaterial({color:0xd7d9d8,metalness:.09,roughness:.44});

const profiles=new WeakMap();
function stations(table,a,b){
  if(!profiles.has(table))profiles.set(table,contourStations(table,.09,18));
  return [a,...profiles.get(table).map(row=>row[0]).filter(s=>s>a+.001&&s<b-.001),b];
}
function group(parent,name){
  const g=new T.Group();g.name=name;parent.add(g);return g;
}
// Vertices retain their CAD coordinates. This rigid transform rotates around
// the surveyed hinge and then applies independent track travel in the parent.
function pivot(parent,name,p,q){
  const node=group(parent,name),axis=q.clone().sub(p).normalize();
  node.userData.dynamicTransform=true;
  return {node,move(angle,x=0,y=0,z=0){
    node.quaternion.setFromAxisAngle(axis,rad(angle));
    node.position.copy(p).applyQuaternion(node.quaternion).negate().add(p);
    node.position.x+=x;node.position.y+=y;node.position.z+=z;
  }};
}

// Closed slices of the original loft. A cut contains its end ribs and the
// two mating faces, so opening a surface exposes a real recess.
function block(ctx,parent,ss,left,right,opts={}){
  const {surface,skin}=ctx, {bottom=0,top=1,mat=wingGrey,edge=lining,steps=8,uv}=opts;
  const p=(s,t,h)=>surface(s,mix(left(s),right(s),t),h);
  const middle=(ss[0]+ss.at(-1))*.5,midH=(bottom+top)*.5;
  const across=p(middle,.5,top).sub(p(middle,.5,bottom)),aft=p(middle,1,midH).sub(p(middle,0,midH));
  const outboard=p(ss.at(-1),.5,midH).sub(p(ss[0],.5,midH));
  const rows=(h,reverse)=>ss.map(s=>ranges(steps,i=>p(s,reverse?1-i:i,h)));
  const lower=faceToward(skin(parent,rows(bottom,true),opts.bottomMat||mat,uv),across.clone().negate());
  faceToward(skin(parent,rows(top,false),opts.topMat||mat,uv),across);
  if(opts.well)cutWells(lower.geometry,()=>true);
  if(opts.nose){
    // A Fowler flap carries a rounded nose inside the shroud. As it translates
    // aft the previously hidden chord fills most of the apparent opening.
    const noseRow=s=>ranges(10,t=>{
      const angle=Math.PI*t;
      const v=p(s,0,mix(bottom,top,(1-Math.cos(angle))/2));
      v.x-=opts.nose(s)*Math.sin(angle);
      return v;
    });
    faceToward(skin(parent,ss.map(noseRow),opts.noseMat||mat),aft.clone().negate());
    for(const s of [ss[0],ss.at(-1)]){
      const nose=noseRow(s);
      faceToward(skin(parent,[nose,nose.map(v=>new T.Vector3(p(s,0,.5).x,v.y,v.z))],edge),outboard.clone().multiplyScalar(s===ss[0]?-1:1));
    }
  }else faceToward(skin(parent,ss.map(s=>[p(s,0,bottom),p(s,0,top)]),edge),aft.clone().negate());
  faceToward(skin(parent,ss.map(s=>[p(s,1,bottom),p(s,1,top)]),edge),aft);
  for(const s of [ss[0],ss.at(-1)]){
    faceToward(skin(parent,[ranges(steps,t=>p(s,t,bottom)),ranges(steps,t=>p(s,t,top))],edge),outboard.clone().multiplyScalar(s===ss[0]?-1:1));
  }
  if(opts.outline){
    const inset=(s,t)=>{
      const v=p(s,t,top),normal=p(s,t,1).sub(p(s,t,0)).normalize();
      return v.addScaledVector(normal,.045);
    };
    const path=[...ss.map(s=>inset(s,0)),...ranges(10,t=>inset(ss.at(-1),t)),
      ...ss.slice().reverse().map(s=>inset(s,1)),...ranges(10,t=>inset(ss[0],1-t))];
    parent.add(new T.Line(new T.BufferGeometry().setFromPoints(path),sealLine));
  }
}
function lineHinge(ctx,ss,chord,depth=.5){
  const a=ctx.surface(ss[0],chord(ss[0]),depth),b=ctx.surface(ss.at(-1),chord(ss.at(-1)),depth);
  return b.z<a.z?[b,a]:[a,b];
}
function addStrip(ctx,fixedPart,ss,lower,upper,opts){
  block(ctx,fixedPart,ss,fixed(lower),fixed(upper),opts);
}

function telescopicLink(parent,rod,register,frame,a,b,radius){
  const delta=new T.Vector3(),end=new T.Vector3(),up=V(0,1,0);
  const initial=a.distanceTo(b);
  const sleeve=rod(parent,a,b,radius,radius,linkage);
  const shaft=rod(parent,a,b,radius*.62,radius*.62,piston);
  register(()=>{
    end.copy(b).applyQuaternion(frame.quaternion).add(frame.position);
    delta.subVectors(end,a);
    const length=delta.length(),sleeveLen=Math.min(initial*.7,length*.84);
    delta.normalize();sleeve.quaternion.setFromUnitVectors(up,delta);shaft.quaternion.copy(sleeve.quaternion);
    sleeve.scale.y=sleeveLen/initial;shaft.scale.y=(length-sleeveLen)/initial;
    sleeve.position.copy(a).addScaledVector(delta,sleeveLen/2);
    shaft.position.copy(end).addScaledVector(delta,-(length-sleeveLen)/2);
  });
}

function articulatedTrack(rows,sign,api,flapH,foil,main){
  const {parent,track,skin,rod,register}=api;
  const span=(rows[0][1]+rows[0][2])/2;
  const splitX=foil(span,flapH(span),.5).x;
  const split=rows.findIndex(row=>row[0]>=splitX);
  if(split<=0||split===rows.length-1){track(parent,rows,sign);return;}

  const fixedShell=group(parent,'track-fairing-fixed');
  const fore=track(fixedShell,contourStations(rows.slice(0,split+1),.05,9),sign,{capEnd:false});
  const ring=fore.at(-1),bottom=ring.reduce((a,b)=>a.y<b.y?a:b);
  const crown=ring.reduce((a,b)=>a.y>b.y?a:b);
  const depth=crown.y-bottom.y,axis=V(0,0,1);
  const fairing=pivot(parent,'track-fairing-aft',bottom,bottom.clone().add(axis));
  const afterRows=contourStations(rows.slice(split),.05,9);
  // The fork reaches its flap bracket through the crown of the afterbody.
  const crownCell=c=>Math.abs((c-.5)*2*Math.PI/(ring.length-1)-Math.PI/2)<Math.PI/6;
  const crownSlot=(r,c)=>afterRows[r]?.[0]<bottom.x+depth*1.5&&crownCell(c);
  const aft=track(fairing.node,afterRows,sign,{capStart:false,omitCell:crownSlot});

  // An inset circular nose slides inside the forward shell. Its centre is the
  // lower hinge axis, so the exterior stays covered as the afterbody folds.
  const lap=ranges(7,t=>ring.map(point=>{
    const v=point.clone().sub(bottom);
    v.y=v.y*(.973-.08*t)+.18;v.z*=.93-.30*t;
    return v.applyAxisAngle(axis,rad(48*t)).add(bottom);
  }));
  const fairingLap=skin(fairing.node,lap,lapSkin,undefined,(r,c)=>crownCell(c));
  // The lap grows forward from its hinge, opposite the aft shell loft.
  if(sign>0)reverseFaces(fairingLap.geometry);
  // The clevis slot opens into the moving fairing. Line the visible side and
  // floor of that short bay so the inside wall receives light from the slot.
  const end=afterRows.findIndex(row=>row[0]>bottom.x+depth*1.7);
  const inner=aft.slice(0,end<0?aft.length:Math.max(2,end+1)).map(row=>{
    const mid=row[0].clone().lerp(row[(row.length-1)/2],.5);
    return row.slice((row.length-1)/2).map(p=>p.clone().lerp(mid,.022));
  });
  const liningFloor=skin(fairing.node,inner,lining);
  if(sign>0)reverseFaces(liningFloor.geometry);
  liningFloor.name='track-fairing-inner-liner';

  const fairPin=bottom.clone().add(V(depth*.94,depth*.33,0));
  const flapPin=crown.clone().add(V(5,-3.2,0));
  // Pin the lower clevis to the actual CAD floor. The upper clevis attaches
  // to the flap underside and passes through the cutout as the carriage moves.
  const near=aft.findIndex(row=>row[0].x>=fairPin.x);
  const fraction=(fairPin.x-aft[near-1][0].x)/(aft[near][0].x-aft[near-1][0].x);
  for(const side of [-1,1]){
    const k=ring.indexOf(bottom)+side*2;
    const foot=aft[near-1][k].clone().lerp(aft[near][k],fraction);
    foot.y+=.5;
    const cheek=V(0,0,side*sign*1.05);
    rod(fairing.node,foot,fairPin.clone().add(cheek),.65,.48,lining);
    const eye=flapPin.clone().add(cheek);
    rod(main,eye,eye.clone().add(V(0,1.65,0)),.44,.62,lining);
  }
  for(const [part,pin] of [[fairing.node,fairPin],[main,flapPin]]){
    rod(part,pin.clone().add(V(0,0,-1.48)),pin.clone().add(V(0,0,1.48)),.38,.38,piston);
  }
  const reach=fairPin.clone().sub(bottom),restLength=fairPin.distanceTo(flapPin);
  const arm=Math.hypot(reach.x,reach.y),restAngle=Math.atan2(reach.y,reach.x);
  const link=rod(parent,fairPin,flapPin,.58,.58,linkage);
  link.name='track-fairing-link';
  const ball=V(),movingPin=V(),direction=V(),up=V(0,1,0);
  register(()=>{
    ball.copy(flapPin).applyQuaternion(main.quaternion).add(main.position);
    const dx=ball.x-bottom.x,dy=ball.y-bottom.y,dz=ball.z-fairPin.z;
    const dist=Math.hypot(dx,dy);
    // Intersect the fairing pin's circular sweep with the sphere centred
    // on the flap pin. Include the spanwise displacement of the swept flap.
    const cosine=(arm*arm+dist*dist+dz*dz-restLength*restLength)/(2*arm*dist);
    const angle=Math.atan2(dy,dx)-Math.acos(clamp(cosine,-1,1))-restAngle;
    fairing.move(T.MathUtils.radToDeg(angle));
    movingPin.copy(fairPin).applyQuaternion(fairing.node.quaternion).add(fairing.node.position);
    link.position.copy(movingPin).lerp(ball,.5);
    link.quaternion.setFromUnitVectors(up,direction.subVectors(ball,movingPin).normalize());
  });
}

const markMaterials=new Map();
function inscription(word){
  if(markMaterials.has(word))return markMaterials.get(word);
  const cn=document.createElement('canvas');cn.width=1536;cn.height=256;
  const g=cn.getContext('2d');g.fillStyle='#28323b';g.textAlign='center';g.textBaseline='middle';
  g.font='600 202px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';g.fillText(word,768,135,1390);
  const map=new T.CanvasTexture(cn);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  const mat=new T.MeshStandardMaterial({map,transparent:true,alphaTest:.18,depthWrite:false,
    roughness:.5,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,side:T.DoubleSide});
  markMaterials.set(word,mat);return mat;
}
function wingMark(groupNode,ctx,sign,upper,word){
  const mat=inscription(word);
  const ss=stations(cad.wing,287,478);
  const pts=ss.map(s=>ranges(7,t=>{
    const width=ctx.surface(s,1,1).x-ctx.surface(s,0,1).x;
    const p=ctx.surface(s,.41+(t-.5)*25/width,upper?1:0);p.y+=upper?.085:-.085;return p;
  }));
  const ink=ctx.skin(groupNode,pts,mat);
  const uv=[];
  for(const s of ss)for(let j=0;j<=7;j++){
    const v=(s-287)/191;uv.push((upper?sign<0:sign>0)?v:1-v,1-j/7);
  }
  ink.geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));ink.userData.decal=true;
}
function buildWing(api){
  const {parent,sign,skin,rod,point,addNose,metal,track,marks,register}=api;
  const wing=group(parent,'fixed-wing-skin');
  const ctx={skin,surface:(s,u,h)=>{
    const a=point(s,u,sign,false),b=point(s,u,sign,true);
    return a.lerp(b,h);
  }};
  const foil=ctx.surface, noseEnd=.15;
  const atX=(s,x)=>{const a=foil(s,0,.5).x,b=foil(s,1,.5).x;return clamp((x-a)/(b-a),.04,.98);};
  // The inboard landing light, its cutout and the rolled metal edge use the
  // original perimeter samples. Moving devices begin beyond its outboard jamb.
  addNose(parent,sign,103,noseEnd);
  const leadIntervals=[[103,143,'krueger'],[143,182,'krueger'],[182,212,'fixed'],
    [212,325,'slat'],[325,433,'slat'],[433,542,'slat'],[542,650,'slat'],[650,cad.wing.at(-1)[0],'fixed']];
  for(const [a,b,type] of leadIntervals){
    const ss=stations(cad.wing,a,b);
    if(type==='krueger'){
      addStrip(ctx,wing,ss,0,.025,{mat:metal});
      addStrip(ctx,wing,ss,.025,noseEnd,{bottom:.18});
      const moving=pivot(parent,type,...lineHinge(ctx,ss,fixed(.025),.10));
      addStrip(ctx,moving.node,ss,.025,noseEnd,{top:.18,mat:wingGrey});
      register(({leading})=>moving.move(-122*leading));
      batchStatic(moving.node);
    }else{
      const slat=type==='slat'?pivot(parent,type,...lineHinge(ctx,ss,fixed(.09))):null;
      const owner=slat?.node||wing;
      addStrip(ctx,owner,ss,0,.077,{mat:metal,steps:12});
      addStrip(ctx,owner,ss,.077,noseEnd,{steps:10,outline:!!slat});
      if(slat){
        batchStatic(owner);
        register(({slatTravel:t})=>slat.move(19*t,-9.2*t,-4.2*t,0));
        for(const f of [.24,.78]){
          const s=mix(a,b,f),p=foil(s,.129,.46),q=foil(s,.25,.52);
          const rail=rod(parent,p,q,.64,.75,linkage),length=p.distanceTo(q);
          const end=new T.Vector3(),axis=new T.Vector3(),up=V(0,1,0);
          register(({slatTravel:t})=>{
            rail.visible=t>0;
            if(!rail.visible)return;
            end.copy(p).applyQuaternion(slat.node.quaternion).add(slat.node.position);
            axis.subVectors(q,end);rail.scale.y=axis.length()/length;
            rail.quaternion.setFromUnitVectors(up,axis.normalize());
            rail.position.copy(end).lerp(q,.5);
          });
        }
      }
    }
  }
  const flapH=s=>s<=198?atX(s,mix(720.6,720.3,clamp((s-84)/114,0,1))):
    atX(s,mix(715.3,788.9,clamp((s-198)/214,0,1)));
  const ailH=s=>atX(s,mix(810,858.5,clamp((s-417)/139,0,1)));
  const aftCuts=[60,79,198,412,417,556,cad.wing.at(-1)[0]];
  const spoilerCuts=[86,132,179,222,264,311,359,409];
  const sections=[...new Set([...aftCuts,...spoilerCuts])].sort((a,b)=>a-b);
  for(let j=1;j<sections.length;j++){
    const a=sections[j-1],b=sections[j],mid=(a+b)/2,ss=stations(cad.wing,a,b);
    const flap=mid>79&&mid<412,ail=mid>417&&mid<556;
    const aft=flap?flapH:ail?ailH:fixed(1);
    const bay=spoilerCuts.findIndex((n,i)=>a>=n&&b<=spoilerCuts[i+1]);
    const spoiler=bay>=0&&bay!==2;
    // Leave the thin trailing edge of the fixed upper shroud ahead of each flap.
    const lip=s=>Math.min(.91,aft(s)+.026);
    const start=s=>aft(s)-Math.min(.115,(aft(s)-noseEnd)*.25);
    if(spoiler){
      block(ctx,wing,ss,fixed(noseEnd),start,{well:a<120});
      block(ctx,wing,ss,start,aft,{top:.78,well:a<120});
      // A thin panel lifts off a recessed ledge. Give adjacent panel ends
      // independent clearance and place the hinge just below the top skin.
      const panelSpan=stations(cad.wing,a+(bay===3?.58:.19),b-.19);
      const chord=s=>foil(s,1,1).x-foil(s,0,1).x;
      const panelNose=s=>start(s)+.24/chord(s);
      // Slightly inset the hinge behind the roundover: its forward edge
      // travels down into the pocket as the trailing edge rises.
      const hinge=s=>panelNose(s)+.82/chord(s);
      const panel=pivot(parent,'spoiler',...lineHinge(ctx,panelSpan,hinge,.995));
      // The gap at bay 2 clears the pylon. Only the four intermediate
      // panels supplement the up-going aileron during a roll command.
      const flightPanel=bay>0&&bay<spoilerCuts.length-2;
      panel.node.userData.spoilerRole=flightPanel?'flight':'ground';
      block(ctx,panel.node,panelSpan,panelNose,lip,{bottom:.90,outline:true});
      batchStatic(panel.node);
      register(({spoiler:t,roll})=>{
        const assist=flightPanel?32*smooth(0,1,-sign*roll):0;
        panel.move(Math.max(48*t,assist));
      });
      const s=mid;
      telescopicLink(parent,rod,register,panel.node,foil(s,start(s)+.01,.54),foil(s,aft(s)-.017,.91),.91);
    }else{
      block(ctx,wing,ss,fixed(noseEnd),aft,{well:a<120,steps:28});
      if(flap)block(ctx,wing,ss,aft,lip,{bottom:.8,steps:3});
    }
  }
  const flaps=[];
  for(const [a,b] of [[79,198],[198,412]]){
    const ss=stations(cad.wing,a,b), gap=.001;
    const front=s=>flapH(s)+gap, split=s=>mix(front(s),1,.63);
    const main=pivot(parent,'main-flap',...lineHinge(ctx,ss,front,.46));
    const aft=pivot(main.node,'aft-flap',...lineHinge(ctx,ss,split,.50));
    // The fore lip tucks below the fixed upper shroud when stowed.
    const hiddenChord=s=>{
      const normal=Math.min(15.5,(foil(s,1,.5).x-foil(s,front(s),.5).x)*.34);
      const outsidePylon=smooth(9,24,Math.abs(s-191.5));
      return mix(Math.min(7.5,normal),normal,outsidePylon);
    };
    block(ctx,main.node,ss,front,split,{top:.76,nose:hiddenChord});
    block(ctx,main.node,ss,s=>front(s)+.030,split,{bottom:.76});
    block(ctx,aft.node,ss,s=>split(s)+gap,fixed(1),{steps:9,nose:s=>hiddenChord(s)*.22,outline:true});
    batchStatic(main.node);batchStatic(aft.node);
    const travel=t=>12*Math.sqrt(t)+8*t;
    register(({flap:t})=>{
      main.move(-30*t,travel(t),-3.2*t);
      aft.move(-10*t,4.6*t,-1.7*t);
    });
    flaps.push(main);
    for(const f of [.21,.77]){
      const s=mix(a,b,f);
      telescopicLink(main.node,rod,register,aft.node,foil(s,split(s)-.034,.34),foil(s,split(s)+.027,.36),.71);
    }
  }
  const ss=stations(cad.wing,417,556),ail=pivot(parent,'aileron',...lineHinge(ctx,ss,ailH,.49));
  block(ctx,ail.node,ss,s=>ailH(s)+.001,fixed(1),{outline:true});batchStatic(ail.node);
  register(({roll})=>ail.move(-sign*roll*(roll*sign>0?15:20)));
  for(const rows of cad.tracks){
    const span=(rows[0][1]+rows[0][2])/2;
    articulatedTrack(rows,sign,api,flapH,foil,flaps[span<198?0:1].node);
  }
  batchStatic(wing);
  for(const panel of wing.children)if(panel.material===lining)panel.material=fixedRibLining;
  for(const upper of [false,true]){
    const reg=upper?sign<0:sign>0;
    wingMark(marks,ctx,sign,upper,reg?'B-5701':'中国东方航空');
  }
}

export function buildSurfaces(){
  const drivers=[],targets={flap:0,roll:0,pitch:0,yaw:0,spoiler:0,trim:0},value={...targets};
  const register=fn=>drivers.push(fn);
  function apply(){
    const f=value.flap;
    const i=Math.min(7,Math.floor(f)),lever=mix(stops[i],stops[i+1],f-i);
    const leading=smooth(0,1,f),slatTravel=.54*leading+.46*smooth(3,4,f);
    const pose={...value,flap:lever/40,leading,slatTravel};
    for(const fn of drivers)fn(pose);
  }
  return {wing:args=>buildWing({...args,register}),register,
    set(key,v){if(Object.hasOwn(targets,key))targets[key]=clamp(v,key==='flap'||key==='spoiler'?0:-1,key==='flap'?8:1);},
    update(dt){
      let changed=false;
      for(const key of Object.keys(value)){
        const diff=targets[key]-value[key];if(!diff)continue;
        const step=dt*(key==='flap'?2.3:2.8);
        value[key]+=Math.sign(diff)*Math.min(step,Math.abs(diff));changed=true;
      }
      if(changed)apply();return changed;
    },
    initialize:apply,
  };
}
export {stations,block,lineHinge,pivot,wingGrey};

