import * as T from 'three';
import {freshPanelSlice} from './panel-motion.js';
import {fitting} from './model-geometry.js';
import {V,arc,box,oval,path,rounded,band,fill,lining,vinyl,finish,placards} from './doorway-hardware.js';

const floor=808.50,silver=0xc3c7c4,edge=0x879093,shadow=0x40494c,white=0xdaD9cf;
const up=V(0,1,0);
// Width runs to the observer's right on every monument face. Fixtures are
// positioned in inches relative to the front skin; their cases extend behind it.
function monument(x,z,nx,nz){
  const n=V(nx,0,nz),right=V(nz,0,-nx),p=(u,y,v=0)=>V(x+u*nz+v*nx,floor+y,z-u*nx+v*nz);
  function panel(f,u,y,v,w,h,d,color){box(f,p(u,y,v),nx?d:w,h,nx?w:d,color);}
  function soft(f,u,y,w,h,r,shallow,deep,col){
    const shape=(sw,sh,sr,depth)=>rounded(u,y,sw,sh,sr,3).map(([a,b])=>p(a,b,depth));
    const back=shape(w,h,r,shallow),face=shape(w-1,h-1,r*.84,deep);
    band(f,back,face,col);fill(f,face,p(u,y,deep+.17),col);
  }
  return {n,right,p,panel,soft};
}
function* galley(f,signs,M,width,bays){
  const {p,panel,right}=M,h=63,cell=(width-1.5)/bays;
  panel(f,0,h/2+.2,-6,width,h,12,0xa6aaa6);
  panel(f,0,31.7,.06,width-.6,59,.35,shadow);
  panel(f,0,2.05,.36,width-.65,3.4,.56,0x606769);
  for(let i=0;i<=bays;i++){
    const u=(i-bays*.5)*cell;panel(f,u,32,.4,.61,60,1.04,silver);
  }
  for(const y of [3.7,29.4,45.5,61.5])panel(f,0,y,.48,width-.4,.64,.95,silver);
  panel(f,0,29.0,1.2,width+1.2,.77,3.4,0xd2d2c8);
  for(let i=0;i<bays;i++){
    yield;
    const u=(i+.5-bays*.5)*cell;
    // Standard-width carts sit in the lower wells. Their separate toe
    // cutouts expose the wheels and the red/green brake pedals.
    panel(f,u,16.45,.42,cell-1.65,20.8,.72,0x75818a);
    panel(f,u,16.9,.91,cell-2.35,18.65,.31,0xa2a9a8);
    for(const s of [-1,1]){
      panel(f,u+s*(cell*.5-1.15),16.6,1.13,.39,20,.41,silver);
      const axle=p(u+s*cell*.28,4.9,.55);
      f.pin(axle.clone().addScaledVector(right,-.60),axle.clone().addScaledVector(right,.60),1.07,1.07,0x444845);
      panel(f,u+s*cell*.19,6.0,1.08,1.0,.49,1.0,s<0?0x973c32:0x588164);
    }
    panel(f,u,24.3,1.24,cell*.61,1.05,.91,shadow);
    f.pin(p(u-cell*.23,24.42,1.86),p(u+cell*.23,24.42,1.86),.29,.29,silver);
    const lock=p(u+cell*.30,27.4,1.34);oval(f,lock,.51,.62,.44,edge);
    path(f,[p(u+cell*.30,27.4,1.50),p(u+cell*.30-1.9,26.7,1.63)],.30,0xb23a32);
    panel(f,u,37.6,.45,cell-1.35,14.13,.70,0xc9ccc4);
    panel(f,u-cell*.24,37.7,.95,2.66,2.02,.29,shadow);
    panel(f,u-cell*.23,37.8,1.19,1.96,.45,.45,silver);
    signs.add('STOW & LATCH',p(u,42.1,.86),right,up,cell*.49,1.02);
    yield;
    // Alternate oven fronts and lidded dry stores across the upper bank.
    if(i%2===0){
      panel(f,u,53.4,.56,cell-1.45,14.45,.85,0x788185);
      panel(f,u,53.0,1.08,cell-2.50,8.9,.32,0x566368);
      panel(f,u,53.0,1.30,cell-3.65,6.96,.19,0x323e42);
      for(let j=0;j<6;j++)panel(f,u,50.36+j*.39,1.45,cell-4.65,.15,.13,edge);
      path(f,[p(u-cell*.23,56.9,1.35),p(u-cell*.20,57.0,2.12),p(u+cell*.21,57.0,2.12),p(u+cell*.24,56.9,1.35)],.30,silver);
      signs.add(i?'OVEN 2':'OVEN 1',p(u,59.3,1.06),right,up,4.5,.96);
      for(const s of [-1,1])panel(f,u+s*cell*.30,47.66,1.22,1.0,.66,.49,s<0?0xb74839:0xd1ab60);
    }else{
      panel(f,u,53.5,.46,cell-1.45,14.6,.85,0xc0c5c0);
      oval(f,p(u,54.5,1.04),1.64,1.59,1.64,shadow);
      oval(f,p(u,54.5,1.15),1.18,1.22,1.18,0xb9c5c5);
      panel(f,u,49.6,1.14,4.1,.48,.54,edge);
    }
    for(const s of [-1,1]){
      const u0=u+s*cell*.35;f.pin(p(u0,45.98,1.05),p(u0-.38,44.35,1.27),.20,.30,0xb64739);
    }
  }
}
function lavatory(f,signs,M,width){
  const {p,panel,soft,right}=M;
  panel(f,0,32,-3,width,64,6,0xbcbeb7);
  soft(f,0,32,width-.7,63,1.4,.04,.26,shadow);
  soft(f,0,32,width-1.55,62.1,1.1,.29,.43,0xd2d2c7);
  panel(f,-width*.07,32,.65,.23,59,.20,0xa2a79e);
  signs.add('LAVATORY',p(0,49,.68),right,up,9.85,1.84);
  panel(f,width*.27,30,.76,3.62,2.03,.42,edge);
  f.pin(p(width*.27-1.15,30.14,1.05),p(width*.27+1.04,30.06,1.45),.23,.35,shadow);
  panel(f,width*.26,33.65,.73,2.5,.89,.32,0x708871);
  for(const y of [8,32,56])panel(f,-width*.44,y,.73,.51,2.65,.53,edge);
}
function* jumpseat(f,seats,signs,M,width){
  const {p,panel,soft,right}=M;
  panel(f,0,30,-1.72,width+1.3,60,3.45,0xb8bdb8);
  panel(f,0,24,.23,width-.35,40,.71,shadow);
  const n=width>23?2:1,cell=width/n;
  for(let i=0;i<n;i++){
    yield;
    const u=(i+.5-n*.5)*cell;
    soft(seats,u,30,cell-1.02,16.6,1.70,.55,2.29,0x687580);
    soft(seats,u,43.1,cell-2.02,9.48,2.2,.50,2.65,0x6c7981);
    soft(seats,u,16.7,cell-.77,12.7,1.55,.61,3.60,0x515e65);
    for(const s of [-1,1]){
      const strap=arc(5,t=>p(u+s*(cell*.26-t*cell*.17),39.1-12.4*t,2.78+.23*t));
      seats.skin([strap.map(pt=>pt.clone().addScaledVector(right,-.43)),strap.map(pt=>pt.clone().addScaledVector(right,.43))],0x343e45);
      panel(f,u+s*cell*.37,12.0,2.56,.80,2.65,1.19,silver);
    }
    panel(f,u,26.15,3.12,1.65,1.45,.52,silver);
  }
  panel(f,0,52.65,.43,width-.65,7.72,.95,0xd7d5c6);
  signs.add('LIFE VESTS',p(0,53,1.01),right,up,6.9,1.3);
  panel(f,0,49.84,1.05,3,.44,.62,edge);
}
function flightDeck(f,signs,M){
  const {p,soft,panel,right}=M;
  panel(f,0,32,-1.4,35.4,64,2.8,0xb0b4aa);
  soft(f,0,31.5,26.4,62,1.75,.07,.33,shadow);
  soft(f,0,31.55,25,60.9,1.40,.35,.56,0x9b9f94);
  panel(f,-9,29,.79,1.65,4.45,.30,edge);
  f.pin(p(-9.2,29.6,1.11),p(-6.46,29.41,1.63),.29,.36,silver);
  oval(f,p(0,44.8,.93),.58,.58,.58,shadow);
  signs.add('FLIGHT DECK',p(0,48,.83),right,up,8.5,1.55);
  panel(f,15.24,36,.44,2.2,5.1,.66,shadow);
  for(let y=0;y<4;y++)for(let i=0;i<3;i++)panel(f,14.73+i*.48,34.74+y*.61,.87,.31,.35,.16,0xb9c3ba);
}
// The galley has hundreds of small non-indexed, vertex-tinted fittings. Copy
// their final attributes in bounded spans while detached; publish the same
// single mesh, with identical attribute and triangle order, after the last span.
function* mergeCabinet(parts,fitting){
  const merged=new T.BufferGeometry(),stride=3;
  const count=parts.reduce((n,part)=>n+part.attributes.position.count,0);
  for(const attr of ['position','normal','color']){
    const values=new Float32Array(count*stride);
    merged.setAttribute(attr,new T.BufferAttribute(values,stride));
    let offset=0,lastYield=0;
    for(const part of parts){
      const array=part.attributes[attr].array;
      for(let i=0;i<array.length;){
        const end=Math.min(i+3072-(offset-lastYield),array.length);
        values.set(array.subarray(i,end),offset);offset+=end-i;i=end;
        if(offset-lastYield===3072){lastYield=offset;yield;}
      }
    }
    yield;
  }
  for(let i=0;i<parts.length;i++){
    parts[i].dispose();
    if((i+1)%32===0)yield;
  }
  parts.length=0;
  yield freshPanelSlice;
  return fitting.build(merged);
}
export function* vestibule(group,zone){
  const parts=[],f=fitting(group,'galley-carts-ovens-latches-lavatory-and-crew-station',parts);
  const seats=fitting(group,'folded-jumpseat-upholstery-and-restraints');
  const signs=placards(group,'vestibule-equipment-and-flight-deck-signs');
  if(zone==='forward'){
    yield;flightDeck(f,signs,monument(88.7,0,1,0));
    yield;lavatory(f,signs,monument(102.3,31,1,0),23);
    yield;yield* galley(f,signs,monument(92.6,-23.3,1,0),24,2);
    // The compact return galley faces the port door from across the aisle.
    yield;yield* galley(f,signs,monument(141.2,-18.5,0,1),28.4,2);
    yield;yield* jumpseat(f,seats,signs,monument(154.6,30,-1,0),24);
  }else{
    yield;yield* galley(f,signs,monument(1212.6,0,-1,0),51,3);
    yield;yield* galley(f,signs,monument(1206.0,-27.5,0,1),18,1);
    yield;yield* galley(f,signs,monument(1200.9,25.5,0,-1),19.6,1);
    yield;lavatory(f,signs,monument(1161.7,34,1,0),22);
    yield;yield* jumpseat(f,seats,signs,monument(1165.5,-29,1,0),25.8);
    yield;lavatory(f,signs,monument(1170.3,14.5,0,1),27);
  }
  yield;
  yield (yield* mergeCabinet(parts,f));yield finish(seats,vinyl);yield signs.build();
}
