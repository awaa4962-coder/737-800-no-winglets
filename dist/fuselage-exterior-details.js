import * as T from 'three';
import {rounded,fairingPanels,reliefs} from './workers/fuselage-ink.js';
export {paintFuselageDetails} from './workers/fuselage-ink.js';
import cad from './cad-data.js';
import {sample,exteriorHardwareFinish,exteriorEnamel,exteriorRubber} from './model-geometry.js';

// CAD inches. Port is +Z. Draw each marking in the same skin projection as
// the airline artwork so the inspection canvas scales it at close range.
const alloy=0xb6bcbc, brushed=0x8b9698, rubber=0x353939, cream=0xe0dfd6;
const TAU=Math.PI*2;
const oval=(w,h,n=16)=>Array.from({length:n},(_,i)=>[w*.5*Math.cos(i*TAU/n),h*.5*Math.sin(i*TAU/n)]);
const extraPorts=[[70,790],[203.3,818.8]];
// CAD leading-edge/skin intersection after rotating the tail around its
// measured transverse pivot. The lip and brush stop forward of the metal.
function trimEntry(degrees){
  const a=degrees*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
  let lo=18,hi=56,point;
  for(let i=0;i<18;i++){
    const span=(lo+hi)/2,[,le,,low,high]=sample(cad.stabilizer,span);
    const dx=le-1362,dy=(low+high)/2-873;
    point=[1362+dx*cos-dy*sin,873+dx*sin+dy*cos];
    const [,bottom,top,w]=sample(cad.body,point[0]);
    const breadth=w*Math.sqrt(Math.max(0,1-((2*point[1]-bottom-top)/(top-bottom))**2));
    if(span<breadth)lo=span;else hi=span;
  }
  return point;
}
const trimPath=Array.from({length:12},(_,i)=>trimEntry(-8+i*23/11));
const trimOutline=trimPath.map(([x,y],i)=>[x-(i===0||i===trimPath.length-1?4.9:6.2),y])
  .concat(trimPath.map(([x,y],i)=>[x-(i===0||i===trimPath.length-1?3.6:2.1),y]).reverse());
export function reliefApertures(){
  return [...reliefs.map(({id,x,y,w,h})=>({id,side:-1,plane:'xy',outline:rounded(w,h,h*.43,4).map(([u,v])=>[x+u,y+v])})),
    ...[1,-1].map(side=>({id:side===1?'trim-seal-port':'trim-seal-starboard',side,plane:'xy',outline:trimOutline}))];
}

const vec=(x,y,z)=>new T.Vector3(x,y,z);
const local=(surface,x,y)=>(u,v,h)=>surface(x+u,y+v,h);
function part(parent,name,inspectId,finish=exteriorHardwareFinish){
  const positions=[],colors=[],indices=[];
  function loft(surface,loops,annular=false){
    const first=loops[0].points,axis=surface(0,0,1).sub(surface(0,0,0));
    // A closed CAD polygon oriented CCW in its 2-D drawing plane can be
    // clockwise in 3-D (underside, starboard). Correct using the actual basis.
    const du=surface(.02,0,0).sub(surface(0,0,0)),dv=surface(0,.02,0).sub(surface(0,0,0));
    const area=first.reduce((sum,[x,y],i)=>sum+x*first[(i+1)%first.length][1]-y*first[(i+1)%first.length][0],0);
    const flip=du.cross(dv).dot(axis)*area<0,n=first.length;
    const face=(a,b,c)=>indices.push(a,flip?c:b,flip?b:c);
    function ring(points,h,color){
      const start=positions.length/3,tint=new T.Color(color);
      for(const [u,v] of points){positions.push(...surface(u,v,h).toArray());colors.push(tint.r,tint.g,tint.b);}
      return start;
    }
    function cap(layer,top){
      const start=ring(layer.points,layer.h,layer.color);
      // Tiny convex fasteners and flat-sided fittings need no centre vertex.
      if(n<=12){
        for(let j=1;j<n-1;j++)top?face(start,start+j,start+j+1):face(start,start+j+1,start+j);
        return;
      }
      const [cx,cy]=layer.points.reduce(([a,b],[x,y])=>[a+x/n,b+y/n],[0,0]);
      const mid=ring([[cx,cy]],layer.h,layer.color);
      for(let i=0;i<n;i++){const a=start+i,b=start+(i+1)%n;top?face(mid,a,b):face(mid,b,a);}
    }
    if(!annular)cap(loops[0],false);
    for(let k=1;k<loops.length;k++){
      const a=ring(loops[k-1].points,loops[k-1].h,loops[k].color),b=ring(loops[k].points,loops[k].h,loops[k].color);
      for(let i=0;i<n;i++){const j=(i+1)%n;face(a+i,a+j,b+j);face(a+i,b+j,b+i);}
    }
    if(!annular)cap(loops.at(-1),true);
  }
  function shell(s,p,rows){
    loft(s,rows.map(([h,scale,color,dx=0,dy=0])=>({points:p.map(([u,v])=>[dx+u*scale,dy+v*scale]),h,color})));
  }
  function mesh(){
    const g=new T.BufferGeometry();g.setIndex(indices);g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.computeVertexNormals();g.computeBoundingSphere();
    const m=new T.Mesh(g,finish);m.name=name;m.userData.inspectId=inspectId;m.userData.fuselageDetail=true;
    parent.add(m);return m;
  }
  return {loft,shell,mesh};
}
function flushPlate(p,s,profile,depth=.22){
  p.shell(s,profile,[[-.14,1,brushed],[.07,1,brushed],[depth,.91,alloy]]);
}
function button(p,s,w,h,h0,h1,color){
  p.shell(s,oval(w,h,6),[[h0,1,brushed],[h1,.88,color]]);
}
function louvers(p,s,w,h,n){
  p.shell(s,rounded(w,h,.76),[[-.14,1,brushed],[.18,1,brushed],[.19,.96,alloy],[.09,.89,0x454b4b]]);
  const pitch=(w-1.8)/n;
  // Folded sheet vanes lean aft in the exhaust direction. Their free ends
  // form a slim bright line; the darker throat is visible between vanes.
  const blade=[[-.47*pitch,.10],[-.35*pitch,.10],[.43*pitch,.82],
    [.43*pitch,.95],[.32*pitch,.95],[-.40*pitch,.31]];
  for(let i=0;i<n;i++){
    const center=-w/2+1.05+(i+.48)*pitch;
    const bladePoint=(u,d,v)=>s(center+u,v,d);
    p.shell(bladePoint,blade,[[-h*.38,.92,brushed],[-h*.34,1,0x8b9797],
      [h*.34,1,0x8b9797],[h*.38,.92,brushed]]);
  }
}
function antenna(p,s,length,width,height,taper=.28){
  const section=oval(length,width,12);
  p.shell(s,section,[[-.18,1,rubber],[.22,1,rubber],[.59,.94,cream],
    [.81,.76,cream],[height*.72,taper+.12,cream,length*.09],[height,taper,cream,length*.18]]);
}
function drain(p,s){
  const foil=oval(9.5,2.9,12);
  p.shell(s,foil,[[-.15,1,brushed],[.32,1,brushed],[.44,.85,cream],[2,.80,0x9b302d,.35],
    [3.55,.73,cream,1.1],[5.2,.60,0xae3530,1.92],[6.9,.52,cream,2.67],[8.5,.44,0xa63a33,3.7],
    [8.62,.32,rubber,3.7]]);
  // HOT is stencilled on the sloping mast skin, clear of the outlet. The
  // opposite face has its own outward-facing letter orientation.
  for(const side of [-1,1]){
    const face=(x,y,h)=>{
      const depth=4.65-y;
      const width=T.MathUtils.lerp(.73,.60,(depth-3.55)/1.65);
      const center=T.MathUtils.lerp(1.1,1.92,(depth-3.55)/1.65);
      const d=x*side,span=1.45*width*Math.sqrt(Math.max(0,1-(d/(4.75*width))**2));
      return s(center+d,side*(span+.012+h),depth);
    };
    const strokes=[[-.91,0,.09,.73],[-.51,0,.09,.73],[-.71,0,.4,.09],[-.17,0,.09,.73],
      [.17,0,.09,.73],[0,.32,.34,.09],[0,-.32,.34,.09],[.69,.32,.52,.09],[.69,-.01,.09,.7]];
    for(const [x,y,w,h] of strokes){
      const pts=[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]];
      p.shell(local(face,x,y),pts,[[0,1,cream],[.013,1,cream]]);
    }
  }
}
function staticPort(p,s,w,h){
  p.shell(s,oval(w,h,24),[[-.08,1,brushed],[.13,1,alloy],[.17,.88,0xc1c6c4]]);
  for(const x of [-.23,.23])for(const y of [-.68,0,.68]){
    button(p,local(s,x,y),.27,.29,.17,.192,0x283133);
  }
}
function frame(p,s,w,h){
  const rim=rounded(w,h,Math.min(w,h)*.11,2);
  // A narrow closed annulus follows the original painted skin in the middle.
  const outer=rim.map(([u,v])=>[u+.16*Math.sign(u),v+.16*Math.sign(v)]);
  const inner=rim.map(([u,v])=>[u-.16*Math.sign(u),v-.16*Math.sign(v)]);
  p.loft(s,[[outer,-.16],[outer,.08],[inner,.08],[inner,-.16],[outer,-.16]]
    .map(([points,h])=>({points,h,color:brushed})),true);
}
function slotSurface(at,side){
  return (x,y,h)=>{const p=at(x,y,side);p.z+=side*h;return p;};
}
function exhaustBed(barrel,side,onSide){
  // The rectangular exhaust cartridge is rigid. Following each individual
  // skin normal bends the bed through the blades. Seat its common plane on
  // the highest fairing facet; the perimeter return reaches the lowest one.
  const center=onSide(530.5,781.4,side);
  const horizontal=onSide(542.5,781.4,side).sub(onSide(518.5,781.4,side)).normalize();
  const vertical=onSide(530.5,784.6,side).sub(onSide(530.5,778.2,side));
  vertical.addScaledVector(horizontal,-vertical.dot(horizontal)).normalize();
  const normal=horizontal.clone().cross(vertical).multiplyScalar(side);
  const pos=barrel.geometry.attributes.position,indices=barrel.geometry.index.array;
  let top=-Infinity,bottom=Infinity;
  const localPoint=i=>{
    const d=vec().fromBufferAttribute(pos,i).sub(center);
    return vec(d.dot(horizontal),d.dot(vertical),d.dot(normal));
  };
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    if(side*pos.getZ(a)<40)continue;
    if(Math.max(pos.getX(a),pos.getX(b),pos.getX(c))<516||Math.min(pos.getX(a),pos.getX(b),pos.getX(c))>545)continue;
    if(Math.max(pos.getY(a),pos.getY(b),pos.getY(c))<772||Math.min(pos.getY(a),pos.getY(b),pos.getY(c))>790)continue;
    let poly=[a,b,c].map(localPoint);
    // A plane has its extrema at polygon vertices. Crop to the lip footprint
    // before measuring, otherwise tall pieces of adjacent skin lift the box.
    for(const [dim,sign,bound] of [['x',1,12],['x',-1,12],['y',1,3.2],['y',-1,3.2]]){
      const clipped=[];
      for(let j=0;j<poly.length;j++){
        const p=poly[j],q=poly[(j+1)%poly.length],dp=bound-sign*p[dim],dq=bound-sign*q[dim];
        if(dp>=0)clipped.push(p);
        if((dp>=0)!==(dq>=0))clipped.push(p.clone().lerp(q,dp/(dp-dq)));
      }
      poly=clipped;
    }
    for(const p of poly){bottom=Math.min(bottom,p.z);top=Math.max(top,p.z);}
  }
  if(!Number.isFinite(top))throw Error('Missing fairing face beneath ram-air exhaust grille');
  return (u,v,h)=>center.clone().addScaledVector(horizontal,u).addScaledVector(vertical,v)
    .addScaledVector(normal,h+(h<0?bottom:top+.035));
}
function addTrim(parent,skin,side){
  const base=trimEntry(0),s=local(skin,...base);
  const points=trimOutline.map(([x,y])=>[x-base[0],y-base[1]]);
  const p=part(parent,side===1?'trim-seal-port':'trim-seal-starboard','stabilizer',exteriorRubber);
  // The rear wall and perimeter enclose the aperture; the brush tufts occupy
  // only its forward lip. The stabilizer rotates past the aft lip.
  p.shell(s,points,[[-.94,1,0x34383a],[.09,1,brushed],[.15,.97,rubber],[-.75,.94,0x303536]]);
  for(let i=0;i<29;i++){
    const [x,y]=trimEntry(-7+i*21/28);
    p.shell(local(skin,x-4.61,y),[[-.91,-.11],[.75,.10],[.80,.19],[-.91,.03]],
      [[-.69,1,rubber],[-.28,.90,i%3===0?0x545851:0x464943]]);
  }
  p.mesh();
}
export function addRadomeLatches(parent,onSide,joint){
  for(const side of [1,-1]){
    const skin=slotSurface(onSide,side);
    for(const [i,y] of [794.5,820].entries()){
      const p=part(parent,'radome-latch-'+side+'-'+i,'radome'),s=local(skin,joint-1.88,y);
      flushPlate(p,s,rounded(3.22,1.45,.38));
      p.shell(s,rounded(2.25,.65,.19),[[.22,1,rubber],[.37,.86,alloy]]);
      p.mesh();
    }
  }
}
export function addFinHatches(parent,finPoint){
  // Place both inspection doors ahead of the rudder hinge, on the fixed fin.
  for(const side of [1,-1]){
    const p=part(parent,'fin-actuator-access-'+side,'rudder');
    const s=(x,y,h)=>{
      const [,le,te]=sample(cad.fin,y),v=finPoint(y,(x-le)/(te-le),side>0?1:0);
      v.z+=side*h;return v;
    };
    for(const [x,y] of [[1272,916],[1288,940]]){
      frame(p,local(s,x,y),10,8);
      for(const dx of [-4,4])button(p,local(s,x+dx,y-2.8),.44,.44,0,.17,brushed);
    }
    p.mesh();
  }
}
export function addFuselageDetails(parent,onSide,bodyAt,lowerHull){
  const belly=(x,z,h)=>vec(x,lowerHull(x,z)-h,z);
  const crown=(x,z,h)=>{
    const [,lo,hi,w]=bodyAt(x),r=(hi-lo)*.5;
    return vec(x,lo+r+r*Math.sqrt(Math.max(0,1-(z/w)**2))+h,z);
  };
  for(const side of [1,-1]){
    const skin=slotSurface(onSide,side);
    for(const [i,[x,y]] of extraPorts.entries()){
      const p=part(parent,'forward-static-'+side+'-'+i,'static-port');
      staticPort(p,local(skin,x,y),3.8,3.25);p.mesh();
    }
    const p=part(parent,'ram-exhaust-grille-'+side,'ram-air-exhaust');
    // Immediately aft of the scoop, below the lowest local fixed-wing skin.
    louvers(p,exhaustBed(parent.children[0],side,onSide),24,6.4,9);p.mesh();
    const clips=part(parent,'fairing-access-catches-'+side,'fairing-access');
    for(const [x,y,w,h] of fairingPanels){
      for(const dx of [-1,1])button(clips,local(skin,x+dx*(w*.5-1.2),y+h*.28),1.05,.65,-.05,.27,brushed);
    }
    for(let i=0;i<6;i++)button(clips,local(skin,443+i*2.6,769.2),1.9,.62,-.06,.29,brushed);
    clips.mesh();
    addTrim(parent,skin,side);
  }
  const right=slotSurface(onSide,-1),left=slotSurface(onSide,1);
  const ice=part(parent,'ice-detector','ice-detector');
  flushPlate(ice,local(left,53,810),oval(3.5,2.05));
  ice.shell(local(left,53,810),oval(1.05,.97,10),[[.18,1,brushed],[1.72,.82,alloy,.18],[3.8,.56,alloy,.47]]);ice.mesh();
  const oxygen=part(parent,'oxygen-blowout-disc','oxygen-blowout-disc',exteriorEnamel);
  oxygen.shell(local(right,94,779),oval(2.9,2.9,24),[[-.12,1,rubber],[.13,1,brushed],[.17,.77,0x398943]]);oxygen.mesh();
  const access=part(parent,'forward-ground-service-fittings','ee-bay-access');
  frame(access,local(belly,140,-4.2),27,22);
  for(const x of [130,150])for(const z of [-12.8,4.4])button(access,local(belly,x,z),1.3,1.1,-.10,.28,brushed);
  access.shell(local(belly,141,-12),rounded(5.2,.95,.36),[[-.08,1,rubber],[.22,.86,alloy]]);
  for(let i=0;i<4;i++)button(access,local(right,47.2+i*.98,792.1),.82,.48,-.07,.23,brushed);access.mesh();
  const bottom=part(parent,'belly-navigation-antennas','belly-antennas',exteriorEnamel);
  for(const [x,z,l,w,h] of [[310,0,5.2,1.7,3.45],[880,-1.6,5.2,1.7,3.45],
    [437,2.1,7.5,1.9,4.9],[1019,0,7.5,1.9,4.9]])antenna(bottom,local(belly,x,z),l,w,h);
  for(const x of [328,353])bottom.shell(local(belly,x,0),rounded(11.2,7.8,.85),
    [[-.12,1,brushed],[.12,1,brushed],[.18,.88,0xd2c9ae]]);
  bottom.shell(local(belly,913,0),rounded(17.2,5.8,2.7),[[-.12,1,brushed],[.15,1,brushed],[.28,.91,cream]]);bottom.mesh();
  const top=part(parent,'crown-navigation-antennas','crown-antennas',exteriorEnamel);
  top.shell(local(crown,210,0),oval(10,6.5,20),[[-.12,1,brushed],[.45,.98,cream],[1.0,.74,cream]]);
  top.shell(local(crown,322,0),rounded(15,12,2.2),[[-.13,1,brushed],[.45,1,cream],[.91,.89,cream]]);
  antenna(top,local(crown,928,0),8.6,2.4,3.9,.27);top.mesh();
  for(const [which,x,z] of [['forward',177,14],['aft',1152,-15]]){
    const p=part(parent,which+'-heated-drain-mast','drain-mast');drain(p,local(belly,x,z));p.mesh();
  }
  for(const def of reliefs){
    const p=part(parent,def.id,'pressure-relief'),s=local(right,def.x,def.y);
    p.shell(s,rounded(def.w,def.h,def.h*.43,4),
      [[-1.95,1,brushed],[.15,1.06,alloy],[.12,.88,brushed],[-1.72,.77,0x414747]]);
    p.shell(local(s,def.w*.155,0),oval(def.h*.52,def.h*.63,12),
      [[-1.72,1,brushed],[-.53,.89,0xaa9d84],[-.50,.53,0x413c36],[-.75,.32,0x312f2e]]);
    p.mesh();
  }
  const neg=part(parent,'negative-pressure-relief-door','pressure-relief');
  for(const x of [1150.8,1153.5,1156.2])button(neg,local(right,x,797.86),1.8,.65,-.13,.25,brushed);
  neg.mesh();
  const alt=part(parent,'aft-alternate-static','static-port');staticPort(alt,local(right,1167.2,791),2.85,1.85);alt.mesh();
  const apu=part(parent,'apu-oil-cooler-outlet','apu-oil-cooler');
  louvers(apu,local(right,1350,849),14.2,6.8,7);apu.mesh();
  const doors=part(parent,'tailcone-access-hardware','tailcone-access');
  frame(doors,local(belly,1350,0),21,11);
  for(const dx of [-7,7])button(doors,local(belly,1350+dx,3.8),1.5,1.05,-.1,.35,brushed);doors.mesh();
}
