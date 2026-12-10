import * as T from 'three';
import {fitting} from './model-geometry.js';
import {partitionSkin} from './skin-apertures.js';

const alloy=0xc2c6c4,seal=0x333938;
const arc=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n));
export function rounded(cx,cy,w,h,r,steps=5){
  r=Math.min(r,w/2,h/2);
  return Array.from({length:4},(_,k)=>arc(steps,t=>{
    const a=(k+t)*Math.PI/2;
    return [cx+(k===0||k===3?1:-1)*(w/2-r)+r*Math.cos(a),
      cy+(k<2?1:-1)*(h/2-r)+r*Math.sin(a)];
  })).flat();
}
function band(f,a,b,color){f.skin([[...a,a[0]],[...b,b[0]]],color);}
const glazing=new T.MeshPhysicalMaterial({color:0x9dbac4,transparent:true,opacity:.155,depthWrite:false,
  metalness:.10,roughness:.12,clearcoat:1,side:T.DoubleSide,forceSinglePass:true});
export const dimensions=d=>d.type==='exit'?{x:d.x,y:846.08,w:9.8,h:13.8,r:3.22}:
  {x:d.x+d.w*.01,y:d.y+d.h*.69,w:d.w*.216,h:d.w*.185,r:1.66};
export const ring=(onSide,d,c,w,h,r,depth)=>rounded(c.x,c.y,w,h,r).map(([x,y])=>{
  const p=onSide(x,y,d.side);p.z-=d.side*depth;return p;
});
export function glazeDoor(leaf,skin,d,onSide){
  const c=dimensions(d),outline=rounded(c.x,c.y,c.w,c.h,c.r);
  const cut=partitionSkin(skin,[{outline,side:d.side,plane:'xy',id:'observation-glass'}]).get('observation-glass');
  const f=fitting(leaf,'window-pressure-seal-and-exterior-bezel');
  const lip=(dw,dh,dr,depth)=>ring(onSide,d,c,c.w+dw,c.h+dh,c.r+dr,depth);
  band(f,lip(1.1,1.1,.55,.03),lip(.48,.48,.24,-.20),alloy);
  band(f,lip(.48,.48,.24,-.20),lip(-.28,-.28,-.14,-.06),seal);
  band(f,lip(-.28,-.28,-.14,-.06),lip(-.28,-.28,-.14,1.63),0x525955);
  f.build();
  // Both sheets use the actual fragment removed from the painted plug. Their
  // edge seal conceals the cut and no opaque triangle spans this aperture.
  const g=cut.geometry,p=g.attributes.position,count=p.count,xyz=[],ix=[];
  for(const depth of [.20,1.45]){
    for(let i=0;i<count;i++)xyz.push(p.getX(i),p.getY(i),p.getZ(i)-d.side*depth);
    const shift=depth>.5?count:0;
    for(const i of g.index.array)ix.push(i+shift);
  }
  const panes=new T.BufferGeometry();panes.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  panes.setIndex(ix);panes.computeVertexNormals();g.dispose();
  const glass=new T.Mesh(panes,glazing);glass.name='rounded-double-pane-observation-window';glass.renderOrder=2;
  glass.userData.paneCount=2;leaf.add(glass);
}
