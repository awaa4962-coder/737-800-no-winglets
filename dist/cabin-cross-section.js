import * as T from 'three';
import {fitting} from './model-geometry.js';
import {partitionSkinSteps} from './skin-apertures.js';
import {panelWork,freshPanelSlice} from './panel-motion.js';
import {arc,rounded,band,fill,path,finish,vinyl,light,placards} from './doorway-hardware.js';
import {vestibule} from './vestibule-interior.js';
import {dimensions,ring as windowRing} from './door-window.js';
import cad from './cad-data.js';

const V=(x,y,z)=>new T.Vector3(x,y,z);
const floor=808.5;
const rooms={
  forward:{start:74,end:225,rows:[178,208],windows:[191,210]},
  overwing:{start:530,end:687,rows:[548,591,629,669],windows:[548,568.5,651.375,670]},
  aft:{start:1062,end:1252,rows:[1078,1109,1142],windows:[1072,1090,1110,1129,1150]}
};
const trim=new T.MeshStandardMaterial({color:0xc6c3b9,roughness:.78});
const sharedCabins=new WeakMap();
const crownShoulder=x=>881.3+2*T.MathUtils.smoothstep(x,95,205);
// The dorsal-fin foot starts at station 1045 with a horizontal bottom at
// 887 inches. The cabin crown finishes its transition ahead of that station.
const aftCrownDrop=x=>3.7*T.MathUtils.smootherstep(x,962,1038);
function overheadPoint(onSide,x,y,side,inset){
  const p=onSide(x,y,side);p.z-=side*inset;
  if(x>962&&y>870){
    const span=Math.abs(onSide(x,crownShoulder(x),1).z)-.98;
    const crownWeight=Math.max(0,1-(p.z/span)**2);
    p.y-=aftCrownDrop(x)*crownWeight*T.MathUtils.smoothstep(y,870,883);
  }
  return p;
}
const box=(f,p,w,h,d,col)=>f.add(new T.BoxGeometry(w,h,d).translate(p.x,p.y,p.z),col);
function softBox(cache,f,p,w,h,d,corner,color,lean=0){
  const key=[w,h,d,corner,lean].join('|');
  if(cache.has(key)){f.add(cache.get(key).clone().translate(p.x,p.y,p.z),color);return;}
  const r=Math.min(corner,w/2,d/2),shape=new T.Shape(),x=-w/2,y=-d/2;
  shape.moveTo(x+r,y);shape.lineTo(-x-r,y);shape.quadraticCurveTo(-x,y,-x,y+r);
  shape.lineTo(-x,-y-r);shape.quadraticCurveTo(-x,-y,-x-r,-y);shape.lineTo(x+r,-y);
  shape.quadraticCurveTo(x,-y,x,-y-r);shape.lineTo(x,y+r);shape.quadraticCurveTo(x,y,x+r,y);
  const g=new T.ExtrudeGeometry(shape,{depth:h,curveSegments:3,bevelEnabled:true,bevelSegments:2,bevelSize:.45,bevelThickness:.38});
  g.translate(0,0,-h/2).rotateX(-Math.PI/2).rotateZ(lean);
  cache.set(key,g);f.add(g.clone().translate(p.x,p.y,p.z),color);
}
// The visible liner is derived from the inside of the actual cut barrel.
// All adjacent and opposing door openings remain genuine holes here as well.
function* liner(group,shell,start,end,doors){
  const source=shell.geometry,{position,normal}=source.attributes,ix=source.index;
  const xyz=[],normals=[],indices=[],mapped=new Map();
  function vertex(i){
    if(mapped.has(i))return mapped.get(i);
    const n=new T.Vector3().fromBufferAttribute(normal,i),p=new T.Vector3().fromBufferAttribute(position,i).addScaledVector(n,-1.12);
    const j=xyz.length/3;xyz.push(...p.toArray());normals.push(-n.x,-n.y,-n.z);mapped.set(i,j);return j;
  }
  for(let i=0;i<ix.count;i+=3){
    if(i&&i%1800===0)yield;
    const a=ix.getX(i),b=ix.getX(i+1),c=ix.getX(i+2);
    const cx=(position.getX(a)+position.getX(b)+position.getX(c))/3;
    if(cx<start||cx>end||[a,b,c].every(k=>position.getY(k)<floor-1))continue;
    indices.push(vertex(a),vertex(c),vertex(b));
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));g.setIndex(indices);
  const m=new T.Mesh(g,trim);m.name='cabin-curved-sidewall-liner';
  // A pressure plug unseats inside the structural aperture. The removable
  // cabin sidewall has a larger, flared reveal so that its top corner does
  // not catch the trim during that brief lift.
  const reveals=doors.filter(d=>d.x>=start&&d.x<=end&&d.type!=='cargo').map(d=>({...d,
    outline:d.outline.map(([x,y])=>[d.x+(x-d.x)*(1+4/d.w),d.y-1+(y-d.y)*(1+4.5/d.h)])}));
  yield* partitionSkinSteps(m,reveals,false,{makeSkins:false,commitBoundary:freshPanelSlice});
  group.add(m);return m;
}
// Intermediate rows stay visible down the aisle. Every cushion, bin and
// reveal in a distant section is batched, with a lighter profile than the
// detailed fixtures at an opened doorway.
function* distantRows(parent,onSide,start,end,rows,windows){
  const f=fitting(parent,'cabin-seat-rows-bins-and-window-reveals');
  const sample=(x,y,side,inset)=>overheadPoint(onSide,x,y,side,inset);
  for(const side of [-1,1]){
    for(const x of rows){
      const breadth=Math.abs(onSide(x,floor+15,side).z)-5.8,pitch=(breadth-10.8)/3;
      for(let i=0;i<3;i++){
        const z=side*(10.8+(i+.50)*pitch),sw=(pitch-1.85)*.5;
        const contour=(y,w,depth)=>[V(x+depth,floor+y,z-w),V(x+depth,floor+y,z+w)];
        f.skin([contour(12.4,sw-.75,-7.9),contour(15.15,sw,-8),
          contour(16.0,sw-.24,6.9)],0x596c7c);
        const back=(y,w,offset)=>contour(y,w,6.7+(y-23)*.11+offset);
        const front=[back(15.3,sw-1,-.81),back(23.9,sw,-1.17),back(32.7,sw-.42,-1.14),back(35.3,sw-1.55,-.54)];
        const rear=[back(15.3,sw-1,1.87),back(23.9,sw,2.11),back(32.7,sw-.42,2.10),back(35.3,sw-1.55,1.58)];
        f.skin(front,0x526779);f.skin(rear,0x6b7b80);f.skin([front[3],rear[3]],0x8b9ea0);
        for(const k of [0,1])f.skin(front.map((pair,j)=>[pair[k],rear[j][k]]),0x60737c);
        f.skin([back(29.9,sw*.65,-1.38),back(34.3,sw*.65,-1.25)],0x91a6aa);
        box(f,V(x,floor+20.7,z+side*(pitch*.5-.60)),12.3,1.16,1.24,0x727e7e);
        box(f,V(x+2,floor+7.1,z),2.7,12.7,3.0,0x687477);
      }
      yield;
    }
    const stations=arc(Math.ceil((end-start)/35),t=>T.MathUtils.lerp(start,end,t));
    const shape=xx=>[[862.4,4],[862.2,11],[863.1,17],[867.2,23.1],[871.5,24.8],[877.1,24.15],[884.8,17.9]]
      .map(([y,depth])=>sample(xx,y,side,depth));
    for(let i=1;i<stations.length;i++){
      const a=stations[i-1],b=stations[i],binEnds=[shape(a+.18),shape(b-.18)];
      f.skin(binEnds,0xd9d8cb);
      f.skin([shape(b-.18),shape(b+.13)],0x949b91);
      f.skin([a,b].map(xx=>[sample(xx,883.24,side,23.35),sample(xx,883.84,side,23.37)]),0xffeac3);
      if(i%3===0)yield;
    }
    for(const x of windows){
      const r=(w,h,rad,depth)=>rounded(x,846.08,w,h,rad,2).map(([xx,yy])=>sample(xx,yy,side,depth));
      const lip=r(9.05,13,3.1,2.32);
      band(f,r(11.95,16.5,4.0,2.82),lip,0xc5cabf);fill(f,lip,sample(x,846.08,side,2.19),0x71848b);
      yield;
    }
  }
  yield freshPanelSlice;
  yield f.build();
}
function fullLengthCabin(shell,onSide,doors,instant,emit){
  const group=new T.Group();group.name='continuous-passenger-cabin';
  const x0=86.5,x1=1226.4;
  const sections=arc(50,t=>T.MathUtils.lerp(x0,x1,t));
  const at=(x,y,s,depth=1.16)=>{const p=onSide(x,y,s);p.z-=s*depth;return p;};
  group.userData.batchScope='cabin:continuous';
  // Reuse the barrel's genuine apertures for the first opening. The
  // reverse face has zero extra vertex storage and occludes the aisle
  // until the recessed lining and its flared reveals replace it.
  const facing=new T.MeshStandardMaterial({color:trim.color,roughness:trim.roughness,side:T.BackSide});
  const backing=new T.Mesh(shell.geometry,facing);
  backing.name='cabin-sidewall-first-opening';backing.userData.transientLiner=true;backing.scale.z=.996;group.add(backing);
  const floorBatch=fitting(group,'continuous-cabin-floor-and-aisle');
  floorBatch.skin(sections.map(xx=>[at(xx,floor,1),at(xx,floor,-1)]),0x858880);
  floorBatch.skin(sections.map(xx=>[V(xx,floor+.08,11.8),V(xx,floor+.08,-11.8)]),0x535e64);
  for(const s of [-1,1])floorBatch.skin(sections.map(xx=>[
    V(xx,floor+.11,s*11.4-.13),V(xx,floor+.11,s*11.4+.13)]),0xb1b8ad);
  floorBatch.build();
  const roof=fitting(group,'continuous-vaulted-cabin-ceiling');
  // The forward cabin crown tapers over the flight-deck bulkhead. Its
  // raised centre joins the upper edges of the bin coves on both sides.
  const roofLine=xx=>{
    const shoulder=crownShoulder(xx);
    const width=Math.abs(at(xx,shoulder,1,.98).z);
    return arc(12,t=>{
      const v=2*t-1;
      return V(xx,shoulder+(6.6-aftCrownDrop(xx))*(1-v*v),v*width);
    });
  };
  roof.skin(sections.map(roofLine),0xd9d9ce);
  roof.build();
  const ends=fitting(group,'flight-deck-and-aft-galley-end-bulkheads');
  for(const xx of [x0,x1]){
    const top=roofLine(xx),shoulder=top[0].y;
    // These transverse partitions stand behind the actual flight-deck door
    // and rear galley. Their edges follow the shell and the finished crown.
    ends.skin(arc(16,t=>{const y=T.MathUtils.lerp(floor,shoulder,t);return [at(xx,y,-1,.80),at(xx,y,1,.80)];}),0xc9cdc2);
    ends.skin([top.map(p=>V(xx,shoulder,p.z)),top],0xd3d3c7);
  }
  ends.build();
  const coarse={};
  const distances=[
    ['forward',164,225,rooms.forward.rows],['between-front-and-wing',225,530,arc(9,t=>236+272*t)],
    ['overwing',530,687,rooms.overwing.rows],['between-wing-and-aft',687,1062,arc(11,t=>702+340*t)],
    ['aft',1062,1157,rooms.aft.rows]
  ];
  for(const [name] of distances){
    const block=new T.Group();block.name=name+'-distant-cabin';group.add(block);coarse[name]=block;
  }
  function* details(){
    const fitted=yield* liner(group,shell,74,1252,doors);
    backing.visible=false;group.remove(backing);facing.dispose();yield fitted;
    yield* endFurniture();
    for(const [name,from,to,rows] of distances){
      yield* distantRows(coarse[name],onSide,from,to,rows,cad.windows.filter(x=>x>=from&&x<to&&x!==589.5&&x!==627.5));
    }
  }
  // At a distance, show the real end monuments in relief. The cabinetry and
  // hardware at those same stations take their place when a vestibule opens.
  function* endFurniture(){
    const fore=fitting(coarse.forward,'distant-flight-deck-door');
    box(fore,V(87.7,floor+31.5,0),2.3,63,29,0xa3aaa1);
    box(fore,V(89.0,floor+31.6,0),.52,60,25,0x81908b);
    box(fore,V(89.45,floor+28.9,-8.5),.48,.61,2.9,0xcbd0c7);yield fore.build();
    const aft=fitting(coarse.aft,'distant-aft-galley-cabinets');
    box(aft,V(1219,floor+31.6,0),12.7,63,51,0x818c89);
    for(const z of [-16.6,0,16.6])for(const [y,h] of [[15,23],[37.4,14.2],[53,14.6]]){
      box(aft,V(1212.42,floor+y,z),.70,h,15.2,y>45?0x899793:0xb9c1b7);
      box(aft,V(1211.9,floor+y+h*.28,z),.45,.64,5.45,0x5b6968);
    }
    yield aft.build();
  }
  return {group,coarse,rooms:new Map(),complete:panelWork(details(),instant,emit)};
}
function joinCabin(parent,room,zone,shell,onSide,doors,instant,emit){
  let shared=sharedCabins.get(parent);
  if(!shared){shared=fullLengthCabin(shell,onSide,doors,instant,emit);sharedCabins.set(parent,shared);room.add(shared.group);}
  shared.rooms.set(zone,room);
  // Keep one renderable cabin attached to an active doorway. A door's
  // visibility changes only when its zone first opens or finally closes.
  let shown=false;
  Object.defineProperty(room,'visible',{enumerable:true,configurable:true,get:()=>shown,set(value){
    if(shown===value)return;
    shown=value;shared.coarse[zone].visible=!value;
    if(!shared.group.parent.visible){
      const next=Array.from(shared.rooms.values()).find(s=>s.visible);
      if(next)next.add(shared.group);
    }
  }});
  return shared.complete;
}
export function cabinSection(parent,zone,shell,onSide,doors,leaves,instant,emit){
  const group=new T.Group();group.name=zone+'-cabin-cross-section';group.visible=false;group.userData.batchScope='cabin:'+zone;parent.add(group);
  const {start,end,rows,windows}=rooms[zone],f=fitting(group,'cabin-floor-seats-and-overhead-bins');
  const psu=fitting(group,'overhead-psu-reading-lights-and-gaspers');
  const lights=fitting(group,'cabin-light-strip'),signs=placards(group,'cabin-exit-signs');
  const continuous=joinCabin(parent,group,zone,shell,onSide,doors,instant,emit);
  function sideAt(x,y,sign,depth=0){const p=onSide(x,y,sign);p.z-=depth*sign;return p;}
  // A closed opposing door presents its enamel backing across the vestibule.
  // The inexpensive reverse-face view reuses the cut plug and its glazing
  // aperture until that individual door is asked to open.
  const reverse=new T.MeshStandardMaterial({color:0xdeddd2,roughness:.62,side:T.BackSide});
  const opposing=[];
  for(const d of doors.filter(d=>d.type!=='cargo'&&d.x>=start&&d.x<=end)){
    const leaf=leaves.get(d.id),skin=leaf?.getObjectByName(d.id+'-skin');if(!skin)continue;
    const closed=new T.Group();closed.name=d.id+'-closed-cabin-face';group.add(closed);
    closed.add(new T.Mesh(skin.geometry,reverse));
    if(d.type==='entry')opposing.push([d,closed]);
  }
  function* opposingFittings(){
    for(const [d,closed] of opposing){
      // Across the aisle the closed plug presents its projecting bustle,
      // window reveal and lever. The detailed mechanism stays on its own leaf.
      const proxy=fitting(closed,'closed-door-facing-the-cross-aisle'),sig=placards(closed,'closed-door-signs');
      const at=(dx,dy,depth)=>sideAt(d.x+dx,d.y+dy,d.side,depth),c=dimensions(d);
      const ring=(cw,ch,r,z)=>windowRing(onSide,d,c,cw,ch,r,z);
      band(proxy,ring(c.w+2.6,c.h+2.4,c.r+1.08,1.70),ring(c.w-.30,c.h-.30,c.r-.15,1.59),0xcdcfc3);
      const width=d.w*.77,height=d.h*.34,cy=d.h*.25;
      const shell=(inset,depth)=>rounded(0,cy,width-inset,height-inset,2.6,3).map(([xx,yy])=>at(xx,yy,depth));
      const front=shell(1.65,6.5);
      band(proxy,shell(0,1.5),front,0xccc8b5);fill(proxy,front,at(0,cy,6.95),0xe0dac4);
      const hy=d.h*.495;
      path(proxy,[at(-d.w*.19,hy,1.02),at(-d.w*.15,hy+.36,2.68),
        at(d.w*.15,hy+.54,2.82),at(d.w*.2,hy+.1,1.88)],.69,0xafb9b9);
      for(const s of [-1,1])path(proxy,arc(9,t=>at(s*d.w*.27*Math.cos(.17+1.05*t),
        hy+1.7+d.h*.157*Math.sin(.17+1.05*t),1.04)),.26,0xae392b);
      sig.add('EXIT',at(0,d.h*.87,1.15),V(-d.side,0,0),V(0,1,0),6.0,1.6);
      sig.add('SLIDE ARMED',at(0,d.h*.69+c.h*.5+2.75,1.25),V(-d.side,0,0),V(0,1,0),d.w*.33,.87);
      const gx=-d.side*d.w*.25;
      proxy.add(new T.SphereGeometry(1,10,5).scale(1.12,1.42,.24).translate(...at(gx,cy+height*.27,6.97).toArray()),0xe0bd59);
      yield freshPanelSlice;
      yield proxy.build();yield sig.build();
    }
  }
  function* detailedRoom(){
    yield* opposingFittings();
    if(zone!=='overwing')yield* vestibule(group,zone);
    for(const x of rows){
      const cushions=new Map();
      const frames=fitting(group,'cabin-seat-frame');
      const fabric=fitting(group,'contoured-seat-cushions-and-headrest-covers');
      for(const side of [-1,1]){
        const extent=Math.abs(onSide(x,floor+15,side).z)-(zone==='overwing'?5.8:3),step=(extent-10.8)/3;
        for(let i=0;i<3;i++){
          const z=side*(10.8+(i+.50)*step),cushionWidth=Math.min(step-1.65,16.15);
          box(frames,V(x+2.8,floor+7,z),3.02,10.2,3.64,0x69777c);
          frames.pin(V(x-6.9,floor+1.3,z),V(x+2.8,floor+10.2,z),.62,.79,0x9ca7a8);
          box(frames,V(x,floor+1.05,z),14.8,.64,1.22,0x787f7d);
          softBox(cushions,fabric,V(x,floor+14.1,z),15.9,3.46,cushionWidth,2.05,0x536577);
          // The backrest is dished in front. Bolsters, headrest slip and tray
          // retain their silhouettes from an oblique view through the hatch.
          const back=(u,v,depth)=>V(x+6.65+(v-23)*.11+depth,floor+v,z+u);
          const loop=(width,height,cy,r,depth)=>rounded(0,cy,width,height,r,3).map(([u,v])=>back(u,v,depth));
          const rear=loop(cushionWidth,21.7,24.1,2.30,2.33);
          const shoulder=loop(cushionWidth+.25,22.4,24.35,2.95,.31);
          const pad=loop(cushionWidth-2.5,20.1,24.0,2.35,-1.28);
          band(fabric,rear,shoulder,0x45596b);band(fabric,shoulder,pad,0x5b6d7a);
          fill(fabric,pad,back(0,23,-.97),0x566a7b);fill(frames,rear,back(0,24,2.42),0x6c7a7d);
          for(const s of [-1,1]){
            const u=s*(cushionWidth*.5-.79);
            path(fabric,arc(6,t=>back(u*(.82+.17*Math.sin(t*Math.PI)),18.1+t*14.8,-.40)),.135,0x899399);
          }
          softBox(cushions,fabric,V(x+7.86,floor+33.9,z),3.56,4.96,cushionWidth-1.7,1.9,0x687d87,-.09);
          const cover=loop(cushionWidth*.67,6.05,32.32,1.05,-1.65);
          fill(fabric,cover,back(0,32.32,-1.82),0x829ca4);
          const tray=loop(cushionWidth*.81,8.9,24.35,.96,2.62);
          fill(frames,tray,back(0,24.35,2.75),0x8a9593);
          box(frames,back(0,29.24,2.89),.35,.69,1.55,0x48555a);
          const armZ=z+side*(step*.5-.5);
          box(frames,V(x+4.5,floor+18.7,armZ),1.65,6.5,1.13,0x99a29f);
          softBox(cushions,frames,V(x-.48,floor+20.8,armZ),12.8,1.28,1.5,.52,0x667276);
          yield;
        }
      }
      for(const geometry of cushions.values())geometry.dispose();
      yield frames.build();yield finish(fabric,vinyl);
    }
    for(const side of [-1,1]){
      yield freshPanelSlice;
      const [from,to]=zone==='overwing'?[start,end]:zone==='forward'?[164,end]:[start,1157];
      const overhead=(x,y,side,depth)=>overheadPoint(onSide,x,y+6.7,side,depth);
      const n=Math.ceil((to-from)/37),bounds=arc(n,t=>T.MathUtils.lerp(from,to,t));
      for(let i=0;i<n;i++){
        const x0=bounds[i]+.24,x1=bounds[i+1]-.24;
        const profile=[[856.1,3.2],[855.55,8],[855.76,13],[856.62,17.0],[858.5,20.65],[861.6,23.6],
          [865.5,24.8],[870.4,24.15],[875.2,21.4],[878.15,17.9]];
        const xp=arc(4,t=>T.MathUtils.lerp(x0,x1,t));
        const section=(xx,length)=>profile.slice(0,length).map(([yy,depth])=>overhead(xx,yy,side,depth));
        f.skin(xp.map(xx=>section(xx,profile.length)),0xd9d8cb);
        for(const xx of [x0,x1]){
          const endCap=section(xx,profile.length);
          f.skin([endCap,endCap.map(p=>p.clone().add(V(0,0,side*2.2)))],0xb0b1a5);
        }
        const x=(x0+x1)/2;
        f.skin(xp.map(xx=>[overhead(xx,857.36,side,18.75),overhead(xx,857.69,side,19.36)]),0x9ba197);
        path(f,[overhead(x-2.22,860.27,side,22.94),overhead(x-1.68,860.02,side,23.32),
          overhead(x+1.68,860.02,side,23.32),overhead(x+2.22,860.27,side,22.94)],.27,0x79817c);
        yield;
        // Passenger service units have a row of orientable gaspers and
        // recessed reading lamps, each with its own black reveal and switch.
        psu.skin(xp.map(xx=>[overhead(xx,855.50,side,6.20),overhead(xx,855.35,side,13.4)]),0xc4c7bb);
        for(let j=0;j<3;j++){
          const xx=x+(j-1)*3.55;
          for(const [depth,lamp] of [[8.15,false],[11.3,true]]){
            const pivot=overhead(xx,855.30,side,depth);
            psu.pin(pivot,pivot.clone().add(V(0,-.24,0)),1.07,.94,0x838a80);
            psu.pin(pivot.clone().add(V(0,-.25,0)),pivot.clone().add(V(0,-.43,side*.14)),.65,.54,lamp?0xece1b9:0x545d57);
          }
        }
        lights.skin(xp.map(xx=>[overhead(xx,876.55,side,23.35),overhead(xx,877.14,side,23.37)]),0xffe8b7);
        lights.skin(xp.map(xx=>[overhead(xx,852.96,side,3.0),overhead(xx,853.42,side,3.06)]),0xffebc8);
        yield;
      }
      for(const x of windows){
        const ring=(w,h,r,depth)=>rounded(x,846.08,w,h,r,4).map(([xx,yy])=>sideAt(xx,yy,side,depth));
        const reveal=ring(12.1,16.6,4.0,2.75),lip=ring(10.42,14.55,3.55,3.31),inner=ring(9.07,12.97,2.98,2.35);
        band(f,reveal,lip,0xd2d2c9);band(f,lip,inner,0xb3b9b2);
        fill(f,inner,sideAt(x,846.08,side,2.27),0x667b84);
        yield;
      }
    }
    const sx=zone==='overwing'?609:zone==='forward'?164:1154;
    box(f,V(sx,873.5,0),1.12,3.2,11.4,0xbfc3b9);
    for(const dir of [-1,1])signs.add('EXIT',V(sx+dir*.58,873.5,0),V(0,0,-dir),V(0,1,0),6.0,1.92);


    yield freshPanelSlice;
    yield f.build();yield psu.build();yield finish(lights,light);yield signs.build();
  }
  const local=panelWork(detailedRoom(),instant,emit);
  return {room:group,complete:Promise.all([continuous,local])};
}
