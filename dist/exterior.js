import {fitting} from './model-geometry.js';
import * as T from 'three';

const vec=(x,y,z)=>new T.Vector3(x,y,z);
import {sill,doorsForSide,transverse,longitudinal} from './workers/airframe-ink.js';
export {doorsForSide,paintSkinJoints} from './workers/airframe-ink.js';

const metal=new T.MeshStandardMaterial({color:0xb9c2c5,metalness:.58,roughness:.36});
const shadow=new T.MeshStandardMaterial({color:0x45494a,roughness:.68});
const ceramic=new T.MeshStandardMaterial({color:0xe5e4df,roughness:.37});
metal.userData.skyReflection=.7;

// Side elevation from the supplied NG drawing, in CAD inches. The outer seal,
// reveal and pane sample the same curved skin as the fuselage. Batch by finish.
const cabinWindowFrame=new T.MeshStandardMaterial({vertexColors:true,roughness:.48,metalness:.18,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
const cabinWindowGlass=new T.MeshStandardMaterial({vertexColors:true,roughness:.23,metalness:.12,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
cabinWindowGlass.userData.skyReflection=.32;

function cabinWindows(group,bodyFrames,plugs,side,onSide){
  const centreY=846.08;

  function buffer(){return {positions:[],colors:[],indices:[],normals:[]}}
  const rim=buffer(),glass=buffer(),cornerSteps=5,segments=4*cornerSteps;
  function paneNormal(x,y){
    const along=onSide(x+.05,y,side).sub(onSide(x-.05,y,side));
    const up=onSide(x,y+.05,side).sub(onSide(x,y-.05,side));
    const n=along.cross(up).normalize().multiplyScalar(side);
    glass.normals.push(n.x,n.y,n.z);
  }
  function ring(data,x,w,h,r,depth,color){
    const start=data.positions.length/3;
    for(let i=0;i<segments;i++){
      const k=Math.floor(i/cornerSteps),a=(k+(i%cornerSteps)/(cornerSteps-1))*Math.PI/2;
      const dx=(k===0||k===3?1:-1)*(w/2-r)+r*Math.cos(a);
      const dy=(k<2?1:-1)*(h/2-r)+r*Math.sin(a);
      const p=onSide(x+dx,centreY+dy,side);
      data.positions.push(p.x,p.y,p.z+side*depth);
      if(data===glass)paneNormal(x+dx,centreY+dy);
      const c=typeof color==='function'?color(dy):color;
      data.colors.push(c.r,c.g,c.b);
    }
    return start;
  }
  function triangle(data,a,b,c){
    if(side>0)data.indices.push(a,b,c);else data.indices.push(a,c,b);
  }
  function join(data,outer,inner){
    for(let i=0;i<segments;i++){
      const j=(i+1)%segments;
      triangle(data,outer+i,outer+j,inner+j);triangle(data,outer+i,inner+j,inner+i);
    }
  }
  const silver=new T.Color(0xabafb0),edge=new T.Color(0x6d7476),rubber=new T.Color(0x262d31);
  const dark=new T.Color(0x1b2a39),light=new T.Color(0x455663),tone=new T.Color();
  const tint=dy=>tone.copy(light).lerp(dark,.5+dy/14);
  for(const x of bodyFrames){
    const outer=ring(rim,x,10.85,14.95,3.72,.13,edge);
    const crown=ring(rim,x,10.30,14.40,3.54,.34,silver);
    const seal=ring(rim,x,9.67,13.78,3.30,.30,rubber);
    const inner=ring(rim,x,9.17,13.26,3.04,.14,rubber);
    join(rim,outer,crown);join(rim,crown,seal);join(rim,seal,inner);
    const lip=ring(glass,x,9.17,13.26,3.04,.14,tint);
    const mid=ring(glass,x,5.0,7.2,1.60,.19,tint);join(glass,lip,mid);
    const p=onSide(x,centreY,side),centre=glass.positions.length/3,col=tint(0);
    glass.positions.push(p.x,p.y,p.z+side*.20);glass.colors.push(col.r,col.g,col.b);
    paneNormal(x,centreY);
    for(let i=0;i<segments;i++)triangle(glass,mid+i,mid+(i+1)%segments,centre);
  }
  // A painted blank leaves only a fine perimeter. Its centre is the livery itself.
  const blankEdge=new T.Color(0xb5b8b8);
  for(const x of plugs){
    const outer=ring(rim,x,10.22,14.20,3.46,.13,blankEdge);
    const inner=ring(rim,x,9.94,13.92,3.33,.14,blankEdge);join(rim,outer,inner);
  }
  function mount(data,material,name){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(data.positions,3));
    g.setAttribute('color',new T.Float32BufferAttribute(data.colors,3));
    g.setIndex(data.indices);
    if(data.normals.length)g.setAttribute('normal',new T.Float32BufferAttribute(data.normals,3));
    else g.computeVertexNormals();
    const mesh=new T.Mesh(g,material);mesh.name=name;mesh.userData.decal=true;group.add(mesh);
  }
  mount(rim,cabinWindowFrame,'cabin-window-frames');mount(glass,cabinWindowGlass,'cabin-window-panes');
}

function ellipsoid(group,position,scale,mat){
  const m=new T.Mesh(new T.SphereGeometry(1,14,7),mat);
  m.position.copy(position);m.scale.copy(scale);group.add(m);return m;
}
function tube(group,a,b,r1,r2,mat){
  const delta=b.clone().sub(a);
  const m=new T.Mesh(new T.CylinderGeometry(r2,r1,delta.length(),12),mat);
  m.position.copy(a).lerp(b,.5);m.quaternion.setFromUnitVectors(vec(0,1,0),delta.normalize());group.add(m);
}
function atSkin(group,x,y,side,onSide){
  const p=onSide(x,y,side);
  const along=onSide(x+.1,y,side).sub(p).normalize();
  const up=onSide(x,y+.1,side).sub(p);
  const out=along.clone().cross(up).normalize().multiplyScalar(side);
  // Local x is longitudinal (reversed on the starboard side), y is up, z is out.
  along.multiplyScalar(side);up.crossVectors(out,along);
  const g=new T.Group();g.position.copy(p);g.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(along,up,out));group.add(g);return g;
}
function handle(group,door,side,onSide,fixed){
  const {type,x,y,h}=door;
  if(type==='exit')return;
  const f=type==='entry'?.46:.51;
  const g=atSkin(group,x,y+h*(1-f),side,onSide);
  const width=type==='entry'?door.w*.46:7.6,height=type==='entry'?3.25:3.5;
  const face=(w,h,r,z,mat)=>{
    const s=new T.Shape(),a=-w/2,b=-h/2;
    s.moveTo(a+r,b);s.lineTo(-a-r,b);s.quadraticCurveTo(-a,b,-a,b+r);
    s.lineTo(-a,-b-r);s.quadraticCurveTo(-a,-b,-a-r,-b);s.lineTo(a+r,-b);s.quadraticCurveTo(a,-b,a,-b-r);
    s.lineTo(a,b+r);s.quadraticCurveTo(a,b,a+r,b);
    const m=new T.Mesh(new T.ExtrudeGeometry(s,{depth:.06,bevelEnabled:true,bevelSize:.05,bevelThickness:.035,bevelSegments:2,curveSegments:5}),mat);
    m.position.z=z;g.add(m);return m;
  };
  face(width,height,.79,.095,metal);
  face(width-.53,height-.51,.62,.20,shadow);
  const grip=face(width*.67,height*.48,.43,.38,metal);grip.position.x=-side*width*.075;
  const pad=face(width*.20,height*.62,.27,.36,ceramic);pad.position.x=side*width*.323;
  if(type==='entry'){
    // The small rain gutter overhangs the seal at the forward and aft ends.
    const yTop=y+h+2.15,points=[];
    for(let j=0;j<=16;j++){
      const t=j/16,p=onSide(x+(t-.5)*(door.w+5.0),yTop+.55*Math.sin(Math.PI*t),side);
      p.z+=side*.29;points.push(p);
    }
    const gutter=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points),20,.19,7,false),metal);fixed.add(gutter);
  }
}
function loopPoints(x,y,w,h,r,step){
  const path=new T.Path();
  const a=x-w/2,b=x+w/2,t=y+h;
  path.moveTo(a+r,y);path.lineTo(b-r,y);path.absarc(b-r,y+r,r,-Math.PI/2,0);
  path.lineTo(b,t-r);path.absarc(b-r,t-r,r,0,Math.PI/2);
  path.lineTo(a+r,t);path.absarc(a+r,t-r,r,Math.PI/2,Math.PI);
  path.lineTo(a,y+r);path.absarc(a+r,y+r,r,Math.PI,1.5*Math.PI);
  const count=Math.max(6,Math.round(path.getLength()/step));
  return Array.from({length:count},(_,i)=>path.getPointAt(i/count));
}

// A shallow countersink catches light on one side. Leaving the centre open
// lets the actual livery supply the painted head, even across colour boundaries.
function flushHeads(group,points,onSide){
  const xyz=[],colors=[],faces=[],segments=8;
  const rings=[[.59,.003,.37],[1,.076,.89]];
  for(const [radius,depth,tone] of rings)for(let j=0;j<=segments;j++){
    const a=j*Math.PI*2/segments;xyz.push(radius*Math.cos(a),radius*Math.sin(a),depth);
    colors.push(tone,tone,tone);
  }
  for(let row=1;row<rings.length;row++)for(let j=1;j<=segments;j++){
    const k=row*(segments+1)+j;faces.push(k-segments-2,k-1,k,k-segments-2,k,k-segments-1);
  }
  const rim=new T.BufferGeometry();rim.setAttribute('position',new T.Float32BufferAttribute(xyz,3));rim.setAttribute('color',new T.Float32BufferAttribute(colors,3));rim.setIndex(faces);rim.computeVertexNormals();
  const mat=new T.MeshStandardMaterial({color:0x878c8d,vertexColors:true,metalness:.26,roughness:.51,transparent:true,opacity:.56,depthWrite:false,side:T.FrontSide});
  mat.forceSinglePass=true;
  // Cull by fuselage section so looking at one door does not draw the
  // fasteners around every other door on both sides of the aircraft.
  const sections=new Map(),stamp=new T.Object3D(),z=vec(0,0,1),centre=vec(0,0,0);
  for(const point of points){
    const key=Math.floor(point[0]/120)*2+(point[2]>0?1:0);
    if(!sections.has(key))sections.set(key,[]);
    sections.get(key).push(point);
  }
  for(const section of sections.values()){
    const heads=new T.InstancedMesh(rim,mat,section.length);
    section.forEach(([x,y,side,r],i)=>{
      const p=onSide(x,y,side);
      const n=onSide(x+.12,y,side).sub(p).cross(onSide(x,y+.12,side).sub(p)).normalize().multiplyScalar(side);
      stamp.position.copy(p).addScaledVector(n,.11);stamp.quaternion.setFromUnitVectors(z,n);stamp.scale.setScalar(r);stamp.updateMatrix();heads.setMatrixAt(i,stamp.matrix);
    });
    heads.computeBoundingSphere();heads.computeBoundingBox();
    heads.onBeforeRender=(renderer,scene,camera)=>{
      centre.copy(heads.boundingSphere.center).applyMatrix4(heads.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const scale=heads.matrixWorld.getMaxScaleOnAxis();
      const depth=camera.isPerspectiveCamera?Math.max(camera.near,-centre.z-heads.boundingSphere.radius*scale):1;
      const canvas=renderer.domElement,restHeight=Number(canvas.dataset.restPixelHeight)||canvas.height;
      heads.count=restHeight*camera.projectionMatrix.elements[5]*scale*.30/(2*depth)>.65?section.length:0;
    };
    heads.userData.decal=true;heads.renderOrder=4;group.add(heads);
  }
}

// Cross-sections parallel to the skin. The pitot stalk sweeps forward into
// its tube, while the incidence vane has a narrow aerodynamic section.
function probeLoft(group,sections,side,mat){
  const pos=[],indices=[],segments=24;
  for(const [x,z,rx,ry] of sections)for(let i=0;i<segments;i++){
    const a=2*Math.PI*i/segments;
    pos.push((x+rx*Math.cos(a))*side,ry*Math.sin(a),z);
  }
  for(let j=1;j<sections.length;j++)for(let i=0;i<segments;i++){
    const k=(j-1)*segments+i,n=(j-1)*segments+(i+1)%segments;
    indices.push(k,n,n+segments,k,n+segments,k+segments);
  }
  const end=(sections.length-1)*segments;
  for(let i=1;i<segments-1;i++)indices.push(end,end+i,end+i+1);
  if(side<0)indices.reverse();
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setIndex(indices);geo.computeVertexNormals();group.add(new T.Mesh(geo,mat));
}
function noseSensors(group,side,onSide){
  const station=-6;
  const shoe=new T.MeshStandardMaterial({color:0xcac6bc,metalness:.32,roughness:.45});
  for(const y of side===1?[sill+15]:[sill+15,sill+3]){
    const g=atSkin(group,station,y,side,onSide);
    g.userData.inspectId='pitot-probe';g.userData.side=side;
    probeLoft(g,[[0,-.10,2.35,1.17],[0,.15,2.33,1.14],[.15,.44,2.04,.86],
      [.42,1.62,1.68,.72],[.66,3.55,1.22,.51],[.36,4.7,1.07,.40],
      [-.10,5.0,.84,.31],[-.52,5.13,.41,.24]],side,shoe);
    for(const x of [-1.82,1.82])ellipsoid(g,vec(x,0,.20),vec(.11,.11,.035),metal);
    const heel=vec(.46*side,0,4.88),tip=vec(-4.9*side,0,5.18);
    tube(g,heel,tip,.37,.21,metal);
    ellipsoid(g,tip,vec(.045,.126,.126),shadow);
  }
  const vane=atSkin(group,station,sill-6,side,onSide);
  vane.userData.inspectId='aoa-vane';
  ellipsoid(vane,vec(0,0,.055),vec(2.27,2.27,.14),metal);
  ellipsoid(vane,vec(0,0,.11),vec(2.04,2.04,.15),shadow);
  for(let i=0;i<4;i++){const a=Math.PI/4+i*Math.PI/2;ellipsoid(vane,vec(1.69*Math.cos(a),1.69*Math.sin(a),.22),vec(.095,.095,.035),metal);}
  ellipsoid(vane,vec(0,0,.26),vec(.73,.73,.27),shadow);
  probeLoft(vane,[[0,.32,.77,.17],[.02,.75,1.0,.14],[.39,2.75,.81,.098],[.87,4.52,.49,.064],[.92,4.65,.40,.04]],side,metal);
  if(side===1){
    const g=atSkin(group,70,sill+18,side,onSide);
    ellipsoid(g,vec(0,0,.12),vec(2.3,1.45,.24),metal);
    tube(g,vec(0,0,.15),vec(.75,0,3.5),.70,.53,metal);
    tube(g,vec(1.3,0,3.55),vec(-1.55,0,3.9),.61,.54,metal);
  }
}

function antenna(group,x,top,length,height,bodyAt){
  const index=top?2:1;
  const surface=bodyAt(x)[index],slope=(bodyAt(x+1)[index]-bodyAt(x-1)[index])/2;
  const base=new T.Group();base.position.set(x,surface,0);
  base.rotation.z=Math.atan(slope);if(!top)base.rotation.x=Math.PI;
  group.add(base);
  ellipsoid(base,vec(0,.06,0),vec(length*.54,.46,1.75),shadow);
  ellipsoid(base,vec(0,.35,0),vec(length*.53,.69,1.67),ceramic);
  for(const dx of [-.33,.30])for(const dz of [-1,1])ellipsoid(base,vec(dx*length,.70,dz*.90),vec(.19,.055,.19),metal);
  const positions=[],indices=[];
  const sections=[[.36,0,length*.44,1.04],[1.1,0,length*.42,.87],[height*.43,length*.07,length*.28,.63],[height*.91,length*.17,length*.15,.34],[height,length*.19,length*.11,.18]];
  for(const [y,c,rx,rz] of sections)for(let i=0;i<=24;i++){
    const t=i*Math.PI/12;positions.push(c+rx*Math.cos(t),y,rz*Math.sin(t));
  }
  for(let j=1;j<sections.length;j++)for(let i=1;i<=24;i++){
    const k=j*25+i;indices.push(k-26,k-1,k,k-26,k,k-25);
  }
  const last=(sections.length-1)*25;for(let i=1;i<23;i++)indices.push(last,last+i+1,last+i);
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();base.add(new T.Mesh(geo,ceramic));
  base.name=top?'Dorsal blade antenna':'Ventral blade antenna';
}
export function addExterior(group,onSide,bodyAt,windows,lastPortWindow,doorLeaf){
  const heads=[];
  for(const side of [1,-1]){
    const frames=windows.filter(x=>x>172&&x!==589.5&&x!==627.5&&(side<0||x!==1129));
    // The port row skips 467 and 509.5. On starboard, station 467 is glazed.
    if(side<0)frames.push(467);
    cabinWindows(group,frames,side>0?[172]:[154,172],side,onSide);
    if(side>0)cabinWindows(lastPortWindow,[1129],[],side,onSide);
    for(const door of doorsForSide(side)){
      const leaf=doorLeaf(door,side);handle(leaf,door,side,onSide,group);
      const {x,y,w,h,type}=door;
      for(const p of loopPoints(x,y-1.05,w+2.1,h+2.1,type==='exit'?4:5.4,2.05))heads.push([p.x,p.y,side,.145]);
      if(type==='cargo')flushHeads(leaf,loopPoints(x,y+1.0,w-2,h-2,2.5,2.7).map(p=>[p.x,p.y,side,.14]),onSide);
    }
    for(const [a,b,y] of longitudinal)for(let x=a;x<=b;x+=2.3){
      heads.push([x,y+.65,side,.115],[x+1.15,y-.65,side,.115]);
    }
    for(const x of transverse)for(let y=766;y<=898;y+=2.4){
      if(y<830||y>861)heads.push([x+.58,y,side,.12]);
    }
    noseSensors(group,side,onSide);
  }
  flushHeads(group,heads,onSide);
  antenna(group,242,true,17,11.0,bodyAt);
  antenna(group,380,false,16,10.2,bodyAt);
  antenna(group,950,false,16,10.2,bodyAt);
  const gps=bodyAt(190)[2];
  ellipsoid(group,vec(190,gps+.20,0),vec(5.1,.96,3.25),ceramic);
}

// Fixed fittings use a continuous vertex-colour batch per mounting assembly.
// A control's dischargers are a separate batch so they follow its real hinge.
const cover=new T.MeshPhysicalMaterial({color:0xd8edef,transparent:true,opacity:.25,
  roughness:.15,metalness:.09,clearcoat:1,depthWrite:false,side:T.FrontSide});
const signal=(color)=>new T.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.49,roughness:.22});
const portLight=signal(0xdc3430),starboardLight=signal(0x20b76e),clearLight=signal(0xeee9d8);
const samples=(count,fn)=>Array.from({length:count+1},(_,i)=>fn(i/count));
function tailRing(x,cy,ry,rz,count){
  return samples(count,t=>vec(x,cy+ry*Math.sin(2*Math.PI*t),rz*Math.cos(2*Math.PI*t)));
}

export function addTailExterior(parent,hullRim,bodyAt,lowerHull){
  // Replace the pinched last stations with a metal fairing and rolled open
  // tube. Join every sample of the last painted hull ring, with no back cap.
  const outlet=fitting(parent,'apu-exhaust');
  const hullEdges=hullRim.length-1,stride=hullEdges%4===0?4:1,n=hullEdges/stride;
  const neck=tailRing(1424.8,873.3,6.9,6.2,n),lip=tailRing(1429,873.9,5.75,5.6,n);
  const bore=tailRing(1428.82,873.9,5.34,5.19,n);
  // Match each fine edge of the body mesh. Reduce only the downstream tube
  // to 96 radial samples; its 11-inch diameter does not need hull tessellation.
  const weld=new T.BufferGeometry(),indices=[],offset=hullRim.length;
  weld.setAttribute('position',new T.Float32BufferAttribute([...hullRim,...neck].flatMap(p=>p.toArray()),3));
  for(let i=0;i<n;i++){
    for(let j=i*stride;j<(i+1)*stride;j++)indices.push(j,j+1,offset+i);
    indices.push((i+1)*stride,offset+i+1,offset+i);
  }
  weld.setIndex(indices);weld.computeVertexNormals();outlet.add(weld,0x838788);
  outlet.skin([neck,lip],0x838788);outlet.skin([lip,bore],0xb0aeaa);
  outlet.skin([bore,tailRing(1424,873.2,5.67,5.4,n),tailRing(1410,871.3,6,5.7,n)],0x383735);
  // A curved upstream wall terminates the recess well inside the fuselage.
  outlet.skin([tailRing(1410,871.3,6,5.7,n),tailRing(1402,872.3,.1,.1,n)],0x242321);
  outlet.build().userData.inspectId='apu-exhaust';

  const skid=fitting(parent,'tail-skid'),center=1186;
  function skidRing(x,drop,halfWidth){
    return samples(24,t=>{
      const a=t*2*Math.PI,z=halfWidth*Math.cos(a),y=lowerHull(x,z);
      return vec(x,y+.6+drop*(Math.sin(a)-1)/2,z);
    });
  }
  const sections=[[-20,.45,1.1],[-16,2.0,2.2],[-8,4.6,3.5],[4,7.6,3.85],[15,8.8,3.5],[21,8.0,3.0]];
  skid.skin(sections.map(([dx,d,w])=>skidRing(center+dx,d,w)),0xc3c6c4);
  const end=skidRing(center+21,8,3),middle=vec(center+21,lowerHull(center+21,0)-3.4,0);
  skid.skin([end,end.map(()=>middle)],0x989e9b);
  const heelY=lowerHull(center+18,0)-6.7;
  const y=x=>heelY+(x-center-18)*.15;
  const shoe=(x,h,w)=>samples(18,t=>vec(x,y(x)-h*.5+h*.5*Math.sin(t*2*Math.PI),w*Math.cos(t*2*Math.PI)));
  skid.skin([[center-8,.45,.6],[center-1,1.4,1.9],[center+13,3.2,3.0],[center+22,3.9,3.35],
    [center+24,2.5,2.95],[center+24.7,.2,.15]].map(args=>shoe(...args)),0x6c6964);
  // The indicator is on the trailing face of the skirt. Both bands are visible
  // with an uncrushed cartridge. They sit between the fairing and wear shoe.
  const indicatorY=lowerHull(center+21,0)-6.9;
  skid.skin([-.3,2.75].map(d=>[-1,1].map(s=>vec(center+21.15,indicatorY+d,s*2.06))),0xb52e30);
  skid.build().userData.inspectId='tail-skid';
  const flag=fitting(parent,'skid-green-band');
  flag.skin([1.4,2.75].map(d=>[-1,1].map(s=>vec(center+21.18,indicatorY+d,s*2.06))),0x3d9c60);
  flag.build().userData.inspectId='tail-skid';
  const tailLamp=ellipsoid(parent,vec(1421,bodyAt(1421)[2]+.05,0),vec(2.8,1.28,1.85),clearLight.clone());
  tailLamp.name='tail-position-strobe';
  for(const [name,x,sign] of [['dorsal-beacon',484,1],['ventral-beacon',695,-1]]){
    const y=sign>0?bodyAt(x)[2]:lowerHull(x,0);
    const base=ellipsoid(parent,vec(x,y,0),vec(4.2,.57,3.15),shadow);
    base.name=name+'-flange';
    const red=ellipsoid(parent,vec(x,y+sign*.44,0),vec(3.65,1.83,2.65),portLight.clone());
    red.name=name;
  }
}

// The fixed fan cowl ends at x=544. All three latches, the drain and the
// inboard chine are carried by that cowl and remain ahead of the moving lip.
export {addNacelleExterior} from './engine-housing.js';

function addWicks(parent,name,anchors){
  const parts=fitting(parent,name);
  for(const [p,d] of anchors){
    const forward=p.clone().addScaledVector(d,-1.75),neck=p.clone().addScaledVector(d,1.2);
    const tip=p.clone().addScaledVector(d,8.75);
    parts.pin(forward,neck,.42,.34,0x919997);
    parts.pin(neck,tip,.17,.085,0x404442);
    parts.pin(tip,tip.clone().addScaledVector(d,.6),.14,.135,0x4c504d);
  }
  const mesh=parts.build();mesh.userData.wickCount=anchors.length;
}
export function addElevatorWicks(elevator,sign,hp){
  addWicks(elevator,'elevator-static-wicks',[225,248,269].map(s=>[hp(s,.995,.5),vec(1,.018,.035*sign).normalize()]));
}
export function addFinExterior(parent,finPoint){
  const probe=fitting(parent,'elevator-feel-pitots');
  for(const side of [-1,1]){
    const foot=finPoint(949,.173,side>0?1:0);
    const shoulder=foot.clone().add(vec(-.7,.25,side*3.6)),nose=shoulder.clone().add(vec(-6.8,.15,side*.67));
    probe.pin(foot.clone().add(vec(0,0,-.1*side)),foot.clone().add(vec(0,0,.32*side)),1.65,1.45,0xa5aaa8);
    probe.pin(foot,shoulder,1.1,.67,0xa4a7a6);
    const axis=nose.clone().sub(shoulder).normalize();
    const e1=vec(0,1,0).cross(axis).normalize(),e2=axis.clone().cross(e1);
    const ring=(p,r)=>samples(16,t=>p.clone().addScaledVector(e1,r*Math.cos(t*2*Math.PI)).addScaledVector(e2,r*Math.sin(t*2*Math.PI)));
    probe.skin([ring(shoulder,.61),ring(nose,.29),ring(nose,.17)],0xb5bab9);
    probe.skin([ring(nose,.17),ring(nose.clone().addScaledVector(axis,-1.25),.15)],0x414544);
  }
  probe.build().userData.inspectId='fin-pitot';
  addWicks(parent.getObjectByName('rudder'),'rudder-static-wicks',
    [1017,1066,1112,1157].map(y=>[finPoint(y,.996,.5),vec(1,.025,0).normalize()]));
}

export function addWingtipExterior(parent,sign,wingPoint){
  const point=(s,u)=>wingPoint(s,u,sign,true).lerp(wingPoint(s,u,sign,false),.5);
  addWicks(parent.getObjectByName('aileron'),'aileron-static-wicks',
    [506,543].map(s=>[point(s,.997),vec(1,.015,.035*sign).normalize()]));
  const direction=vec(1,.018,.085*sign).normalize();
  for(const s of [617,659]){
    const anchor=point(s,.992);addWicks(parent,'wingtip-static-wicks',[[anchor,direction]]);
    const wick=parent.children.at(-1);wick.userData.inspectId='static-wick';
    if(sign<0&&s===659){
      wick.userData.missingWick=true;
      const socket=fitting(parent,'wick-socket');
      socket.pin(anchor.clone().addScaledVector(direction,-2.3),anchor.clone().addScaledVector(direction,.78),.56,.39,0x707571);
      const base=socket.build();base.userData.inspectId='static-wick';base.userData.faultTarget=true;
    }
  }
  // The plain swept tip carries both emitters behind a streamlined lens. Fit
  // the narrow enclosure tangent to the leading edge in plan, not to a winglet.
  const a=point(661,.007),b=point(668,.007),along=b.clone().sub(a).normalize();
  const out=vec(-Math.abs(along.z),0,sign*along.x).normalize(),up=vec(0,1,0);
  const centre=a.clone().lerp(b,.5).addScaledVector(out,.65);
  function pod(pos,scale,material,name){
    const g=new T.SphereGeometry(1,20,9);
    // Reflection symmetry belongs in positions; preserve normals and winding on
    // both sides by constructing a right-handed basis.
    const third=along.clone().cross(up).normalize(),second=third.clone().cross(along).normalize();
    const m=new T.Mesh(g,material);m.position.copy(pos);m.scale.copy(scale);
    m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(along,second,third));
    m.name=name;parent.add(m);return m;
  }
  pod(centre,vec(9.1,1.65,1.85),shadow,'wingtip-optics-housing');
  const lamps=centre.clone().addScaledVector(out,1.47);
  pod(lamps.clone().addScaledVector(along,-3.05),vec(3.2,1.10,1.14),sign>0?portLight:starboardLight,'wingtip-navigation');
  pod(lamps.clone().addScaledVector(along,3.5),vec(1.85,.92,.9),clearLight.clone(),'wingtip-white-strobe');
  pod(centre.clone().addScaledVector(out,.86),vec(9.18,1.71,2.43),cover,'wingtip-clear-cover');
}
