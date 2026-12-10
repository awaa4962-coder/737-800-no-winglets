import * as T from 'three';
import {batchStatic} from './landing-gear.js';
import {serviceLocations, prepareServiceHardware} from './maintenance-props.js';
import {pbr} from './surface-finishes.js';

// Inch coordinates in the viewer's side elevation. Relief openings and ports
// are distinct features; the former sit below the aft starboard service door.
import {staticPort,valve,apuDoor,segment,screw} from './workers/airframe-ink.js';
import {paintServiceMarkings as serviceInk} from './workers/airframe-ink.js';
export function paintServiceMarkings(c,name,side){serviceInk(c,name,side,serviceLocations['external-power']);}

function gridMesh(group,nx,ny,point,material,occupied=null,reverse=false){
  const positions=[],uv=[],index=[];
  for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
    const u=i/nx,v=j/ny;positions.push(...point(u,v).toArray());uv.push(u,1-v);
    if(i&&j&&(!occupied||occupied(i-1,j-1))){
      const d=j*(nx+1)+i,a=d-nx-2,b=a+1,e=d-1;
      index.push(a,b,d,a,d,e);
    }
  }
  if(reverse)index.reverse();
  const g=new T.BufferGeometry();g.setIndex(index);
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();
  const mesh=new T.Mesh(g,material);group.add(mesh);mesh.userData.decal=true;return mesh;
}

function bellyChart(){
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=640;
  const c=canvas.getContext('2d'),x0=497,x1=674,z0=-56,z1=56;
  c.scale(canvas.width/(x1-x0),canvas.height/(z1-z0));c.translate(-x0,-z0);
  for(const z of [-53,53])segment(c,x0,z,x1,z,'rgba(78,84,82,.61)',.18);
  for(const x of [508,557,661]){
    segment(c,x,z0,x,z1,'rgba(85,89,85,.56)',.17);
    for(let z=-53;z<=53;z+=4.5)screw(c,x+1.12,z,.16);
  }
  for(const sign of [-1,1]){

    segment(c,557,sign*13.8,661,sign*13.8,'rgba(80,86,84,.60)',.19);
  }
  // Low-pressure preconditioned air and high-pressure pneumatic air have
  // different doors. The oval door sits on centreline; the other is on RH skin.
  // Pneumatic and conditioned-air connections use pickable curved panels below.
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  return {map,x0,x1,z0,z1};
}

// Discard entire curved cells that contain only clear film. Include a pixel
// gutter for filtered edges. This is evaluated once when the aircraft is built.
function inkCells(canvas,nx,ny){
  const {width:w,height:h}=canvas;
  const rgba=canvas.getContext('2d').getImageData(0,0,w,h).data;
  return (i,j)=>{
    const x0=Math.max(0,Math.floor(i*w/nx)-2),x1=Math.min(w,Math.ceil((i+1)*w/nx)+2);
    const y0=Math.max(0,Math.floor(j*h/ny)-2),y1=Math.min(h,Math.ceil((j+1)*h/ny)+2);
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(rgba[(y*w+x)*4+3])return true;
    return false;
  };
}

const staticPortFace=new T.MeshStandardMaterial({vertexColors:true,metalness:.52,roughness:.38,side:T.FrontSide});
const staticPortBore=new T.MeshStandardMaterial({color:0x232827,roughness:.85,side:T.FrontSide});
function portPlate(group,onSide,side){
  const {x,y}=staticPort;
  const ring=[],index=[],colors=[];
  // A flush capsule, not a protruding sensor. Mesh rings supply the narrow
  // brushed rim; the bores remain dark even when reflections are enabled.
  const section=(rx,ry,d,hex)=>{
    const col=new T.Color(hex),base=ring.length/3;
    for(let i=0;i<64;i++){
      const a=i*Math.PI/32;
      const p=onSide(x+rx*Math.cos(a),y+ry*Math.sin(a),side);p.z+=side*d;
      ring.push(p.x,p.y,p.z);colors.push(col.r,col.g,col.b);
      if(base){const j=base+i,k=base+(i+1)%64;index.push(j-64,k-64,k,j-64,k,j);}
    }
  };
  section(3.65,5.15,.09,0x5e6566);section(3.47,4.94,.14,0x969b9a);
  section(3.25,4.72,.16,0xb5b8b3);section(.04,.05,.17,0xacb1ad);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(ring,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  if(side<0)index.reverse();g.setIndex(index);g.computeVertexNormals();
  const plate=new T.Mesh(g,staticPortFace);
  plate.userData.decal=true;plate.userData.inspectId='static-port';group.add(plate);
  const pos=[],idx=[];
  for(const dy of [-1.21,1.21]){
    const base=pos.length/3;
    for(let i=0;i<17;i++){
      const a=i*Math.PI/8,r=i===0?0:.23;
      const p=onSide(x+r*Math.cos(a),y+dy+r*Math.sin(a),side);p.z+=side*.195;pos.push(...p.toArray());
    }
    for(let i=1;i<=16;i++)idx.push(base,base+i,base+(i%16)+1);
  }
  if(side<0)idx.reverse();
  const holes=new T.BufferGeometry();holes.setAttribute('position',new T.Float32BufferAttribute(pos,3));holes.setIndex(idx);holes.computeVertexNormals();
  const bores=new T.Mesh(holes,staticPortBore);bores.userData.decal=true;bores.userData.inkHeight=.46;bores.userData.inspectId='static-port';group.add(bores);
}

// A single drawing contour drives the hull subtraction, door leaf, jamb,
// picking outline and reveal. Coordinates are inches from the CAD datum.
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const rad=Math.PI/180;
function roundedLoop(w,h,r){
  const loop=[];
  for(let k=0;k<4;k++){
    const cx=[1,-1,-1,1][k]*(w/2-r),cy=[1,1,-1,-1][k]*(h/2-r);
    for(let j=0;j<=5;j++){
      const a=(k+j/5)*Math.PI/2;
      loop.push([cx+r*Math.cos(a),cy+r*Math.sin(a)]);
    }
  }
  return loop;
}
const packOutline=[[-44,-16],[44,-16],[44,9],[31,9],[31,15.5],[-44,15.5]];
function specifications(){
  const entries=[];
  function item(id,label,en,region,plane,center,w,h,shape,hinge,degrees,depth,side=-1){
    entries.push({id,label,en,region,plane,center,w,h,side,hinge,degrees,depth,
      outline:shape.map(([u,v])=>[center[0]+u,center[1]+v])});
  }
  const coords=(id,plane)=>{const [x,y,z]=serviceLocations[id];return [x,plane==='xy'?y:z];};
  item('external-power','右前外接电源盖板','External power access door','nose','xy',coords('external-power','xy'),
    7.4,8.6,roundedLoop(7.4,8.6,.62),'top',103,3.2);
  for(const side of [1,-1])item(side>0?'pack-left':'pack-right',side>0?'左空调组件舱门':'右空调组件舱门',
    side>0?'Left pack bay door':'Right pack bay door','belly','xz',[610,35*side],88,32,
    packOutline.map(([x,y])=>[x,y*side]),side>0?'bottom':'top',78,18,side);
  item('conditioned-air','低压预调空调盖板','Preconditioned air access door','belly','xz',coords('conditioned-air','xz'),
    18,13,Array.from({length:40},(_,i)=>[9*Math.cos(i*Math.PI/20),6.5*Math.sin(i*Math.PI/20)]),'bottom',91,7);
  item('pneumatic','高压起动气源盖板','Pneumatic ground start access door','belly','xz',coords('pneumatic','xz'),
    15.2,8.1,roundedLoop(15.2,8.1,.67),'forward',97,5);
  item('potable-water','饮用水勤务口','Potable water service panel','tail','xz',coords('potable-water','xz'),
    12.5,8.8,roundedLoop(12.5,8.8,1.0),'top',93,4.8);
  item('lavatory-service','真空污水勤务口','Lavatory service panel','tail','xz',coords('lavatory-service','xz'),
    21,12,roundedLoop(21,12,1.05),'bottom',97,6);
  item('apu-inlet','APU 进气门','APU inlet door','tail','xy',[apuDoor.x,apuDoor.y],24.2,16.2,
    roundedLoop(24.2,16.2,2.1),'aft',-47,23);
  item('outflow-valve','后机身外流活门','Aft outflow valve','tail','xy',[valve.x,valve.y],valve.w,valve.h,
    roundedLoop(valve.w,valve.h,.55),'forward',-58,8);
  return entries;
}
export function serviceApertures(){return specifications();}
function subdivide(loop,at,pitch=2.6){
  const points=[];
  for(let i=0;i<loop.length;i++){
    const [x,y]=loop[i],[xx,yy]=loop[(i+1)%loop.length],n=Math.max(1,Math.ceil(Math.hypot(xx-x,yy-y)/pitch));
    for(let j=0;j<n;j++)points.push(at(x+(xx-x)*j/n,y+(yy-y)*j/n));
  }
  return points;
}
function hingePose(leaf,pivot,axis,angle){
  return p=>{
    leaf.quaternion.setFromAxisAngle(axis,angle*p);
    leaf.position.copy(pivot).sub(pivot.clone().applyQuaternion(leaf.quaternion));
  };
}
const stencils=new Map();
function serviceStencil(title){
  if(stencils.has(title))return stencils.get(title);
  const power=title==='EXTERNAL POWER',canvas=document.createElement('canvas');canvas.width=power?1024:256;canvas.height=power?144:48;
  const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  if(power){
    c.fillStyle='#e4e5df';c.fillRect(0,0,w,h);c.strokeStyle='#727879';c.lineWidth=4;c.strokeRect(3,3,w-6,h-6);
  }
  c.font='bold '+(power?103:32)+'px Arial';c.fillStyle=power?'#263033':'#4b5050';
  c.textAlign='center';c.textBaseline='middle';c.fillText(title,w*.5,h*.53,w*.956);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  const ink=new T.MeshStandardMaterial({map,alphaTest:.42,roughness:.52,polygonOffset:true,polygonOffsetFactor:-1});
  stencils.set(title,ink);return ink;
}
function addClosedFittings(leaf,frame,spec,at,n,pivot,axis){
  const {id,w,h,hinge,center:[cx,cy]}=spec;
  const steel=pbr('brushed'),socket=pbr('black'),leafParts=new T.Group(),stationary=new T.Group();
  leaf.add(leafParts);frame.add(stationary);
  function barrel(owner,x,span){
    const g=new T.CylinderGeometry(.15,.15,span,10),m=new T.Mesh(g,steel);
    m.position.copy(pivot).addScaledVector(axis,x).addScaledVector(n,.09);
    m.quaternion.setFromUnitVectors(V(0,1,0),axis);owner.add(m);
  }
  const centers=id.startsWith('pack-')?[-w*.30,0,w*.30]:[0];
  for(const x of centers){
    const len=Math.min(3.7,Math.min(w,h)*.46);
    barrel(leafParts,x,len*.35);
    barrel(stationary,x-len*.33,len*.28);barrel(stationary,x+len*.33,len*.28);
  }
  const along=hinge==='top'||hinge==='bottom',count=id.startsWith('pack-')?4:id==='external-power'?1:2;
  for(let j=0;j<count;j++){
    const u=along?(j-(count-1)/2)*Math.min(w*.63/Math.max(count-1,1),22):(hinge==='aft'?-1:1)*(w*.5-1.4);
    const v=along?(hinge==='top'?-1:1)*(h*.5-1.4):(j-(count-1)/2)*Math.min(h*.62,5.4);
    const p=at(cx+u,cy+v),xx=at(cx+u+.05,cy+v).sub(p).normalize(),yy=at(cx+u,cy+v+.05).sub(p).normalize();
    const normal=xx.clone().cross(yy).normalize();if(normal.dot(n)<0)normal.negate();
    const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(xx,normal.clone().cross(xx),normal));
    for(const [l,b,d,mat] of [[1.28,.58,.07,socket],[.94,.32,.13,steel]]){
      const part=new T.Mesh(new T.BoxGeometry(l,b,.065),mat);part.position.copy(p).addScaledVector(normal,d);
      part.quaternion.copy(q);leafParts.add(part);
    }
  }
  batchStatic(leafParts);batchStatic(stationary);
  if(id==='external-power'){
    const plate=gridMesh(frame,8,2,(u,v)=>at(cx+(.5-u)*7.50,cy-5.45+(.5-v)*1.08)
      .addScaledVector(n,.082),serviceStencil('EXTERNAL POWER'),null,true);
    plate.name='114AR-exterior-placard';plate.userData.inspectId=id;
  }
  const title={'potable-water':'POTABLE WATER','lavatory-service':'LAVATORY SERVICE',
    pneumatic:'PNEUMATIC','conditioned-air':'GROUND AIR'}[id];
  if(title){
    const width=w*.72,reverse=cx<700?0:cy<0?1:0;
    const m=gridMesh(leaf,7,2,(u,v)=>at(cx+((reverse?1-u:u)-.5)*width,
      cy+((reverse?v:1-v)-.5)*h*.19).addScaledVector(n,.075),serviceStencil(title),null,true);
    m.name=id+'-stencil';m.userData.inspectId=id;
  }
}
const seamFinish=new T.LineBasicMaterial({color:0x606566});
function edgeLine(group,points){
  const line=new T.LineLoop(new T.BufferGeometry().setFromPoints(points),seamFinish);
  group.add(line);return line;
}
function jamb(inside,points,n,depth,duct){
  const pos=[],uv=[],idx=[];
  const center=points.reduce((sum,p)=>sum.add(p),V(0,0,0)).multiplyScalar(1/points.length);
  const collar=duct?1.15:.22,flare=duct?.28:.025;
  for(let i=0;i<=points.length;i++){
    const p=points[i%points.length];
    const lateral=p.clone().sub(center);lateral.addScaledVector(n,-lateral.dot(n)).normalize();
    // Put the reveal behind the skin joint. The duct widens behind the lip
    // to clear the free edges of the inward-swinging APU and outflow leaves.
    for(const [d,offset] of [[.32,collar],[depth,collar+flare*depth],[depth,0]]){
      pos.push(...p.clone().addScaledVector(n,-d).addScaledVector(lateral,offset).toArray());
      uv.push(i/points.length,d/depth);
    }
    if(i)for(let row=0;row<2;row++){
      const a=(i-1)*3+row;idx.push(a,a+1,a+4,a,a+4,a+3);
    }
  }
  const g=new T.BufferGeometry();g.setIndex(idx);g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();
  // This lining is seen from inside the hole, including grazing angles.
  const finish=pbr(duct?'black':'cast').clone();finish.side=T.DoubleSide;finish.color.multiplyScalar(duct?.23:.64);
  inside.add(new T.Mesh(g,finish));
}
function splitValve(skin,leaf,frame,spec,at,paint,bodyUV,n){
  const [cx,cy]=spec.center,w=spec.w,h=spec.h,original=skin.material;
  const mat=Array.isArray(original)?paint.materials[1]:original;
  const jaws=[];
  for(const sign of [-1,1]){
    const node=sign<0?leaf:new T.Group();
    if(sign>0){frame.add(node);node.userData.inspectId=spec.id;node.userData.dynamicTransform=true;}
    const rows=28,cols=6;
    const jaw=gridMesh(node,cols,rows,(u,v)=>{
      const y=(v-.5)*h*.98,half=w*.493-Math.max(0,Math.abs(y)-h*.44)*.30;
      const x=cx+sign*(half*(1-u)+(.08+(Math.round(v*rows)%2)*.43)*u);
      return at(x,cy+y);
    },mat,null,sign===-1);
    const geo=jaw.geometry,pos=geo.attributes.position,uv=geo.attributes.uv;
    for(let i=0;i<pos.count;i++)uv.setXY(i,...bodyUV(V().fromBufferAttribute(pos,i)));
    const ax=at(cx+sign*w*.492,cy+h*.46).sub(at(cx+sign*w*.492,cy-h*.46)).normalize();
    const pivot=at(cx+sign*(w*.5+.30),cy);
    const facing=ax.clone().cross(at(cx,cy).sub(pivot)).dot(n);
    const pose=hingePose(node,pivot,ax,(sign<0?-62:48)*rad*Math.sign(facing));
    const boundary=[],perRow=cols+1;
    const edgePoint=(i,j)=>boundary.push(V().fromBufferAttribute(pos,j*perRow+i));
    for(let i=0;i<cols;i++)edgePoint(i,0);
    for(let j=0;j<rows;j++)edgePoint(cols,j);
    for(let i=cols;i>0;i--)edgePoint(i,rows);
    for(let j=rows;j>0;j--)edgePoint(0,j);
    jaws.push({node,jaw,pose,boundary});
    jaw.userData.inspectId=spec.id;jaw.name=sign<0?'outflow-forward-jaw':'outflow-aft-jaw';
  }
  // The two painted serrated leaves use the same hull UVs in every state.
  leaf.remove(skin);
  skin.geometry.dispose();
  return jaws;
}
function installServicePanel(parent,spec,onSide,lowerHull,ctx){
  const {id,w,h,plane,side,depth}=spec,[cx,cy]=spec.center;
  const frame=new T.Group(),leaf=new T.Group(),inside=new T.Group(),liner=new T.Group();
  parent.add(frame);frame.add(leaf,inside);leaf.add(liner);
  frame.name=id+'-frame';leaf.name=id+'-leaf';
  frame.userData.inspectId=leaf.userData.inspectId=id;leaf.userData.dynamicTransform=true;
  const skin=ctx.skins.get(id);
  if(!skin)throw new Error('Missing cut service skin: '+id);
  leaf.add(skin);skin.name=id==='apu-inlet'?'apu-inlet-door':id+'-skin';skin.userData.inspectId=id;
  const at=(x,y)=>plane==='xy'?onSide(x,y,side):V(x,lowerHull(x,y),y);
  const center=at(cx,cy),a=at(cx+.02,cy).sub(center).normalize(),b=at(cx,cy+.02).sub(center).normalize();
  const n=a.clone().cross(b).normalize(),out=plane==='xy'?V(0,0,side):V(0,-1,0);
  if(n.dot(out)<0)n.negate();
  const vertical=n.clone().cross(a).normalize(),points=subdivide(spec.outline,at);
  const hinge=spec.hinge,along=hinge==='top'||hinge==='bottom';
  const hu=along?0:hinge==='aft'?w/2:-w/2,hv=along?(hinge==='top'?h/2:-h/2):0;
  // The hinge pin sits on brackets beyond the skin joint. A pin run
  // directly through the bowed seam drags its middle into the fixed hull.
  const setBack=id.startsWith('pack-')?.85:.34;
  const pivot=at(cx+hu+(along?0:Math.sign(hu)*setBack),cy+hv+(along?Math.sign(hv)*setBack:0));
  const axis=along?at(cx+w*.45,cy+hv).sub(at(cx-w*.45,cy+hv)):at(cx+hu,cy+h*.45).sub(at(cx+hu,cy-h*.45));
  axis.normalize();
  const direction=Math.sign(axis.clone().cross(center.clone().sub(pivot)).dot(n));
  const move=hingePose(leaf,pivot,axis,spec.degrees*rad*direction);
  const jaws=id==='outflow-valve'?splitValve(skin,leaf,frame,spec,at,ctx.paint,ctx.bodyUV,n):null;
  const outlineLift=n.clone().multiplyScalar(.046);
  if(!jaws){
    edgeLine(leaf,points.map(p=>p.clone().add(outlineLift)));
    addClosedFittings(leaf,frame,spec,at,n,pivot,axis);
  }
  if(id==='apu-inlet'){
    const first=at(cx-5.5,cy-5.3),last=at(cx+3.4,cy-4.1),tip=at(cx+2.1,cy-4.3).addScaledVector(n,2.35);
    const geometry=new T.BufferGeometry().setFromPoints([first,tip,last,last,tip.clone().add(V(0,.15,0)),first]);
    geometry.setAttribute('uv',new T.Float32BufferAttribute([0,0,.84,1,1,0,1,0,.84,1,0,0],2));
    geometry.computeVertexNormals();leaf.add(new T.Mesh(geometry,pbr('cast')));
  }
  // The right cheek is seen from starboard: screen-right is towards the
  // nose. Keep the fitted P19 plate upright with its title above its socket.
  const interiorFrame=new T.Matrix4().makeBasis(a,vertical,n).setPosition(center);
  if(id==='external-power')interiorFrame.multiply(new T.Matrix4().makeRotationZ(Math.PI));
  let detail,loading,links;
  function ensure(){
    if(detail)return detail;
    if(loading)return loading;
    const build=hw=>{
      jamb(inside,points,n,depth,id==='apu-inlet'||id==='outflow-valve');
      if(id==='apu-inlet'){links=new T.Group();frame.add(links);links.name=id+'-actuation';links.visible=inside.visible;}
      detail=hw.fillServiceBay({id,inside,liner,links,leaf,skin,jaws,outline:points,n,w,h,depth,interiorFrame,at,spec,pivot,axis});
      return detail;
    };
    loading=prepareServiceHardware(build);
    if(loading?.catch)loading=loading.catch(error=>{loading=null;throw error;});
    return loading;
  }
  inside.visible=liner.visible=false;
  function pose(p){
    if(jaws)for(const jaw of jaws){
      jaw.pose(p);
      if(jaw.returnShell)jaw.returnShell.visible=p>.0001;
    }else move(p);
    inside.visible=liner.visible=p>.0001;
    if(links){links.visible=inside.visible;links.userData.updatePose?.();}
    leaf.userData.openFraction=p;
  }
  ctx.register({id,region:spec.region,label:spec.label,en:spec.en,leaf,frame,
    skin:jaws?jaws.map(j=>j.jaw):skin,surrounding:ctx.surrounding,
    outline:jaws?jaws[0].boundary:points,frameOutline:points,
    companionLeaf:jaws?.[1].node,companionOutline:jaws?.[1].boundary,
    fixedInterferenceMeshes:()=>[inside],
    large:id.startsWith('pack-'),duration:id.startsWith('pack-')?.9:.58,ensure,pose});
}
export function addServicePanels(group,onSide,lowerHull,ctx){
  for(const side of [1,-1])portPlate(group,onSide,side);
  for(const spec of specifications())installServicePanel(group,spec,onSide,lowerHull,ctx);
  const {map,x0,x1,z0,z1}=bellyChart();
  const mat=new T.MeshStandardMaterial({map,transparent:true,alphaTest:.008,depthWrite:false,roughness:.71,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
  const nx=68,ny=52;
  const chart=gridMesh(group,nx,ny,(u,v)=>{
    const x=x0+(x1-x0)*u,z=z0+(z1-z0)*v;
    return V(x,lowerHull(x,z)-.075,z);
  },mat,inkCells(map.image,nx,ny));chart.renderOrder=3;
}


export function registerRamAir({group,ramp,point,sign,xs,register,paint,bodyUV,surrounding}){
  const id=sign>0?'ram-air-left':'ram-air-right',frame=new T.Group(),leaf=new T.Group();
  group.add(frame);frame.add(leaf);frame.name=id+'-frame';leaf.name=id+'-leaf';
  frame.userData.inspectId=leaf.userData.inspectId=id;leaf.userData.dynamicTransform=true;
  // The original inlet already owns its rolled lips and recessed ramp. Only
  // its movable aft inlet flap is covered, retaining the fixed leading scoop.
  const stations=[467,...xs.filter(x=>x>467&&x<494),494];
  const at=(x,f)=>point(x).point(.20+.73*f,0);
  const rows=stations.map(x=>Array.from({length:5},(_,j)=>at(x,j/4)));
  const geom=new T.BufferGeometry(),pos=[],uv=[],ix=[];
  rows.forEach((row,k)=>row.forEach((p,j)=>{
    pos.push(...p.toArray());uv.push(...bodyUV(p));
    if(k&&j){const a=5*(k-1)+j-1;ix.push(a,a+5,a+6,a,a+6,a+1);}
  }));
  if(sign<0)ix.reverse();
  geom.setAttribute('position',new T.Float32BufferAttribute(pos,3));geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geom.setIndex(ix);geom.computeVertexNormals();
  const skin=new T.Mesh(geom,paint.materials[sign>0?0:1]);skin.name=id+'-skin';skin.userData.inspectId=id;leaf.add(skin);
  const points=rows.map(row=>row[0]).concat(rows.map(row=>row.at(-1)).reverse());
  const pivot=at(494,.5),axis=at(494,1).sub(at(494,0)).normalize(),out=V(0,0,sign);
  const sense=Math.sign(axis.clone().cross(at(467,.5).sub(pivot)).dot(out));
  // Rotate into the upstream catch position while leaving the recessed duct open.
  const move=hingePose(leaf,pivot,axis,sense*13*rad);
  let inside,liner,links,detail,loading,update;
  function ensure(){
    if(detail||loading)return detail||loading;
    const build=hw=>{
      inside=new T.Group();liner=new T.Group();links=new T.Group();
      inside.name=id+'-inlet-duct';liner.name=id+'-flap-liner';links.name=id+'-actuation';
      frame.add(inside,links);leaf.add(liner);
      update=hw.fillRamAir({inside,liner,links,leaf,section:point,sign,skin});
      inside.visible=liner.visible=links.visible=Boolean(leaf.userData.openFraction);
      return detail=[inside,liner,links];
    };
    loading=prepareServiceHardware(build);
    if(loading?.catch)loading=loading.catch(err=>{loading=null;throw err;});
    return loading;
  }
  register({id,label:sign>0?'左冲压空气进气门':'右冲压空气进气门',en:(sign>0?'Left':'Right')+' ram air inlet flap',
    region:'belly',leaf,skin,frame,outline:points,frameOutline:points,surrounding:[ramp,...[surrounding].flat().filter(Boolean)],duration:.55,
    ensure,fixedInterferenceMeshes:()=>inside?[inside]:[],
    pose:p=>{
      move(p);leaf.userData.openFraction=p;
      if(inside){inside.visible=liner.visible=links.visible=p>.0001;update();}
    }});
}

