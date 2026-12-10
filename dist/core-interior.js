import * as T from 'three';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';
import {pbr} from './pbr-materials.js';

// Reconstructed installed coordinates in CAD inches. Engine port is +Z on
// BOTH installations. A second mount translates the core without mirroring it.
const V=(x,y,z)=>new T.Vector3(x,y,z),turn=2*Math.PI, mix=T.MathUtils.lerp;
const P=(x,r,a)=>V(x,r*Math.sin(a),r*Math.cos(a));
const N=a=>V(0,Math.sin(a),Math.cos(a));
const A=V(1,0,0),Y=V(0,1,0),Z=V(0,0,1);
const center=(a,b)=>a.clone().lerp(b,.5);
const shifted=(p,d,n)=>p.clone().addScaledVector(d,n);
const grey=0xa9aaa1,bright=0xc9ceca,steel=0x888c8a,cast=0x777a70,
  warm=0xa48d70,oxide=0x665e55,black=0x393e3c,olive=0x97a275,red=0xb44e43;
const materials=new Map();
function finish(kind){
  if(materials.has(kind))return materials.get(kind);
  let m;
  if(kind==='foil'||kind==='braid')m=pbr(kind);
  else if(kind==='casting'){
    m=pbr('cast').clone();m.color.setHex(0xffffff);m.vertexColors=true;
    m.side=T.DoubleSide;m.name='CFM56 cast case and fittings';
  }
  else{
    const properties={metal:[.72,.40],casting:[.49,.67],paint:[.23,.60],seal:[.08,.79],acoustic:[.37,.69]};
    const [metalness,roughness]=properties[kind];
    m=new T.MeshStandardMaterial({vertexColors:true,metalness,roughness,side:T.DoubleSide});
    m.name='CFM56 '+kind;m.userData.skyReflection=.76;
    if(kind==='acoustic'){
      // A hexagonal acoustic facing: tiny drilled centres over metal cell walls.
      const c=document.createElement('canvas');c.width=64;c.height=112;
      const ctx=c.getContext('2d');ctx.fillStyle='#e0e3d8';ctx.fillRect(0,0,64,112);
      for(let j=-1;j<=5;j++)for(let i=-1;i<=2;i++){
        const x=i*32+(j%2)*16,y=j*28;
        ctx.beginPath();for(let k=0;k<6;k++){const a=k*turn/6+Math.PI/2;ctx.lineTo(x+18.4*Math.cos(a),y+18.4*Math.sin(a));}
        ctx.closePath();ctx.strokeStyle='#afb4a8';ctx.lineWidth=1.6;ctx.stroke();
        ctx.beginPath();ctx.arc(x,y,3.7,0,turn);ctx.fillStyle='#788176';ctx.fill();
      }
      const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.wrapS=tex.wrapT=T.RepeatWrapping;
      tex.anisotropy=4;m.map=tex;m.bumpMap=tex;m.bumpScale=.016;
    }
  }
  materials.set(kind,m);return m;
}

// Each subsystem is a handful of indexed meshes. Ranges retain real source
// component names for geometry inspection without one draw per nut or clip.
function batch(parent,name){
  const group=new T.Group();group.name=name;parent.add(group);
  const buckets=new Map(),colour=new T.Color();
  function add(label,g,color,kind='metal',matrix){
    if(matrix)g.applyMatrix4(matrix);
    if(!buckets.has(kind))buckets.set(kind,{geos:[],ranges:{},indices:0});
    const b=buckets.get(kind);
    const tint=new Float32Array(g.attributes.position.count*3);
    colour.set(color);for(let i=0;i<tint.length;i+=3)colour.toArray(tint,i);
    g.setAttribute('color',new T.BufferAttribute(tint,3));
    (b.ranges[label]??=[]).push([b.indices,g.index.count]);b.indices+=g.index.count;b.geos.push(g);
  }
  const pose=(p,q)=>new T.Matrix4().compose(p,q,V(1,1,1));
  function rod(label,a,b,r0,r1,col,kind='metal',faces=10){
    const d=b.clone().sub(a),length=d.length();
    if(length<.001)throw Error('Degenerate '+label);
    add(label,new T.CylinderGeometry(r1,r0,length,faces),col,kind,pose(center(a,b),new T.Quaternion().setFromUnitVectors(Y,d.normalize())));
  }
  function box(label,p,size,col,ang=0,kind='casting'){
    add(label,new T.BoxGeometry(...size),col,kind,pose(p,new T.Quaternion().setFromAxisAngle(A,-ang)));
  }
  function torus(label,p,n,r,t,col,kind='metal',sectors=40){
    add(label,new T.TorusGeometry(r,t,6,sectors),col,kind,pose(p,new T.Quaternion().setFromUnitVectors(Z,n)));
  }
  function pipe(label,points,r,col,kind='metal',segments=points.length*4){
    const path=new T.CatmullRomCurve3(points);
    add(label,new T.TubeGeometry(path,segments,r,r>.7?12:7,false),col,kind);return path;
  }
  function grid(label,nu,nv,point,col,kind='metal',us=1,vs=1){
    const pos=[],uv=[],idx=[];
    for(let i=0;i<=nu;i++)for(let j=0;j<=nv;j++){
      const u=i/nu,v=j/nv;pos.push(...point(u,v).toArray());uv.push(u*us,v*vs);
      if(i&&j){const k=i*(nv+1)+j;idx.push(k-nv-2,k-1,k,k-nv-2,k,k-nv-1);}
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();add(label,g,col,kind);
  }
  function lathe(label,profile,col,kind='metal'){
    add(label,new T.LatheGeometry(profile.map(([x,r])=>new T.Vector2(r,x)),64),col,kind,
      new T.Matrix4().makeRotationZ(-Math.PI/2));
  }
  function done(){
    for(const [kind,{geos,ranges}] of buckets){
      const g=mergeGeometries(geos),m=new T.Mesh(g,finish(kind));m.name=name+'-'+kind;
      m.userData.partRanges=ranges;group.add(m);for(const geo of geos)geo.dispose();
    }
    return group;
  }
  return {group,rod,box,torus,pipe,grid,lathe,done};
}
const caseProfile=[[540,17.1],[544,17.75],[546,17.6],[550,17.3],[554,16.85],
  [560.6,16.35],[563.8,16.35],[566.8,16.9],[569.3,17.38],[573.7,17.75],
  [576.8,18.38],[578.5,18.55],[585.4,18.28],[588.3,17.95],[592,17.1]];
function radius(x){
  let j=1;while(j<caseProfile.length-1&&x>caseProfile[j][0])j++;
  const [a,r]=caseProfile[j-1],[b,s]=caseProfile[j];return mix(r,s,T.MathUtils.clamp((x-a)/(b-a),0,1));
}
function bolt(p,label,pt,n,r,col=bright){
  p.rod(label,pt,shifted(pt,n,.16),r*1.16,r*1.16,steel,'metal',9);
  p.rod(label,shifted(pt,n,.12),shifted(pt,n,.12+r*.67),r,r,col,'metal',6);
}
function boss(p,label,x,a,r,reach,col=grey){
  const n=N(a),base=P(x,radius(x)-.10,a),top=shifted(base,n,reach);
  p.rod(label,base,shifted(base,n,reach*.52),r*1.25,r*1.11,col,'casting',14);
  p.rod(label,shifted(base,n,reach*.48),top,r,r,col,'metal',6);return top;
}
// Clamps are normal to the actual curved pipe tangent. Each collar has a
// conical V-section plus two raised ears joined by a transverse draw bolt.
function vband(p,curve,u,r){
  const q=curve.getPoint(u),d=curve.getTangent(u).normalize();
  const normal=V(0,q.y,q.z).normalize();normal.addScaledVector(d,-normal.dot(d)).normalize();
  const cross=d.clone().cross(normal).normalize(),top=shifted(q,normal,r+.18);
  p.rod('v-band',shifted(q,d,-.34),q,r+.12,r+.31,grey);
  p.rod('v-band',q,shifted(q,d,.34),r+.31,r+.12,bright);
  for(const s of [-1,1])p.rod('clamp-ear',shifted(top,cross,s*.38),shifted(shifted(top,cross,s*.38),normal,.35),.2,.23,warm);
  const head=shifted(top,normal,.21);p.rod('clamp-tension-bolt',shifted(head,cross,-.61),shifted(head,cross,.61),.13,.13,bright,'metal',6);
}
function buildCasing(root){
  const p=batch(root,'core-castings-and-frames');
  p.lathe('forward-compressor-case',caseProfile.slice(0,8),0x85897d,'casting');
  p.lathe('combustor-shell',caseProfile.slice(7,11),0x877d6c,'casting');
  p.lathe('turbine-case',caseProfile.slice(10),0x6d6c65,'casting');
  for(const x of [544.0,552.6,562.6,566.8,575.9,578.1,586.8]){
    const r=radius(x);
    p.lathe('split-flange',[[x-.46,r-.11],[x-.34,r+.60],[x-.18,r+.79],[x+.23,r+.78],[x+.36,r+.14]],grey);
    for(let j=0;j<30;j++)bolt(p,'flange-stud',P(x+.24,r+.48,(j+.2)*turn/30),A,.23);
  }
  // The visible ends of the front frame terminate at the upstream fixed
  // fairing. Fan-exit guide vanes themselves are already present at X509.
  p.lathe('fan-frame-outer-rim',[[540.3,24.85],[540.3,25.52],[543.15,25.52],[543.3,25.12],[542.5,24.78]],0x818776,'casting');
  p.lathe('frame-hub',[[540.2,18.1],[542,18.45],[543.27,18.1]],cast,'casting');
  p.grid('frame-recess',1,64,(u,v)=>P(540.34,mix(17.9,25.05,u),v*turn),0x4f544b,'casting');
  for(let j=0;j<18;j++){
    const a=turn*j/18;
    p.grid('frame-strut',4,8,(u,v)=>{const t=turn*v,h=(1-Math.cos(t))*.5;
      return P(540.37+2.55*h+.55*u,18.0+7.1*u,a+.045*u+.030*h+.012*Math.sin(t));},0x9b9d8d);
    if(j%3===0)for(let k=0;k<4;k++){
      const aa=a+.083+k*.040;
      p.grid('ogv-frame-louver',2,2,(u,v)=>P(540.41+.52*v,mix(21.3,24.1,u),aa+.019*v),grey);
    }
  }
  for(const a of [.13,Math.PI-.04]){
    p.box('split-case-land',P(553.6,17.25,a),[16.7,1.17,.64],grey,a);
    for(let i=0;i<7;i++){const x=546.3+i*2.23;bolt(p,'case-split-nut',P(x,Math.max(17.59,radius(x)+.12),a),N(a),.27);}
  }
  p.done();
}
function buildVsv(root){
  const p=batch(root,'hpc-vsv-unison-rings');
  for(const [row,x] of [546.8,549.65,552.0,554.6].entries()){
    const r=radius(x);
    p.lathe('unison-ring',[[x-.23,r+.80],[x-.21,r+1.34],[x+.19,r+1.36],[x+.22,r+.81]],row%2?0x999987:0xaea796);
    for(let k=0;k<26;k++){
      const a=turn*(k+.12*row)/26,n=N(a),pivot=P(x+1.02,r+.18,a-.045),eye=P(x,r+1.31,a+.025);
      p.rod('stator-spindle',shifted(pivot,n,-.45),shifted(pivot,n,.38),.30,.34,warm,'metal',8);
      p.rod('vane-crank',shifted(pivot,n,.29),eye,.21,.18,grey,'metal',6);
      p.rod('crank-pin',eye,shifted(eye,n,.21),.25,.22,bright,'metal',6);
    }
  }
  const a=.28,d=N(a);
  for(const x of [546.8,549.65,552,554.6]){
    const rootPin=P(x,radius(x)+1.24,a),outer=P(x,19.05,a+.10);
    p.rod('drive-arm',rootPin,outer,.43,.31,warm,'casting',8);
    bolt(p,'drive-pin',outer,d,.35);
  }
  const route=[P(546.8,19.06,.38),P(551.4,19.06,.38),P(555.1,19.06,.38),P(560.2,18.64,.43)];
  p.pipe('master-link',route,.27,bright);
  const foot=boss(p,'servo-mount',562.25,.49,1.05,1.64),tip=P(556.1,19.2,.39);
  p.rod('vsv-servo-cylinder',foot,tip,.74,.64,steel,'casting',14);
  p.rod('servo-piston',tip,P(554.4,19.03,.37),.32,.26,bright);
  p.done();
}
function buildFuel(root){
  const p=batch(root,'combustor-fuel-manifold'),x=566.2,r=19.0;
  p.torus('annular-fuel-main',P(x,0,0),A,r,.43,warm,'metal',72);
  for(let j=0;j<20;j++){
    const a=turn*(j+.25)/20,n=N(a),start=P(x,r,a),end=boss(p,'injector-boss',570.9,a+.073,.55,1.19,warm);
    const branch=p.pipe('injector-feed',[start,P(567.05,19.23,a+.004),P(568.7,19.53,a+.054),
      shifted(end,n,.41),end],.235,bright);
    const q=branch.getPoint(.16),d=branch.getTangent(.16);
    p.rod('fuel-union',shifted(q,d,-.32),shifted(q,d,.32),.38,.38,grey,'metal',6);
    if(j%2===0)p.rod('manifold-standoff',P(x,radius(x)-.04,a),shifted(start,n,-.34),.26,.30,cast,'casting');
  }
  const feed=[P(544.0,19.6,-.83),P(550.4,20.7,-.89),P(559.7,20.9,-.81),P(563.5,20.2,-.72),P(x,r,-.63)];
  p.pipe('fuel-supply-to-header',feed,.51,warm);p.done();
}
function buildBleed(root){
  const p=batch(root,'hpc-bleed-and-regulator');
  // On the starboard side the two takeoffs merge into a wide longitudinal
  // run. The aft support saddles carry it clear of the turbine spray tubes.
  const join=P(563.9,21.25,Math.PI+.26);
  for(const [x,a,mid,r] of [[556.8,Math.PI+.42,560.3,1.07],[563.6,Math.PI-.08,565.0,1.18]]){
    const n=N(a),end=boss(p,'bleed-port',x,a,r*1.22,1.18);
    const c=p.pipe('stage-bleed-takeoff',[end,shifted(end,n,1.25),P(mid,21.10,a),join],r,grey);
    vband(p,c,.32,r);vband(p,c,.76,r);
  }
  const main=p.pipe('bleed-trunk',[join,P(569.1,21.6,3.41),P(575.1,21.5,3.43),
    P(580.4,21.0,3.39),P(583.6,20.85,3.27),P(584.4,20.9,3.04)],1.18,bright);
  for(const u of [.10,.45,.81])vband(p,main,u,1.18);
  const tail=P(584.4,20.9,3.04);
  p.pipe('circumferential-bleed-feed',[tail,P(584.3,20.94,2.73),P(584.2,21.10,2.42),
    P(582.4,20.62,2.22),P(580.15,20.15,2.16)],1.05,grey);
  const valve=P(573.3,21.43,3.43),stem=N(3.02);
  p.rod('bleed-butterfly-body',shifted(valve,A,-1.09),shifted(valve,A,1.09),1.52,1.52,steel,'casting',16);
  const cover=shifted(valve,stem,.89).add(V(.15,1.42,0));
  p.box('regulator-cover',cover,[3.5,2.3,1.38],0x828d83,Math.PI-.05);
  for(const dx of [-1.37,1.37])for(const dy of [-.80,.80]){
    bolt(p,'regulator-fastener',cover.clone().add(V(dx,dy,-.70)),V(0,0,-1),.18);
  }
  p.pipe('regulator-sense-line',[shifted(cover,A,1.6),P(576.4,22.2,3.28),P(576.5,21.33,3.09),P(575.3,18.51,3.01)],.18,warm);
  p.done();
}
function buildAcc(root){
  const p=batch(root,'lpt-clearance-control');
  for(const [j,x] of [578.7,580.15,581.62,583.12,584.65].entries()){
    const r=radius(x)+.81;
    p.torus('lpt-acc-spray-ring',P(x,0,0),A,r,.36,j%2?0x94958c:grey,'metal',80);
  }
  for(let k=0;k<10;k++){
    const a=turn*(k+.33)/10;
    p.grid('acc-bridge-saddle',8,2,(u,v)=>{const x=mix(578.0,585.47,u);
      return P(x,radius(x)+1.20+.18*Math.sin(Math.PI*u),a+(v-.5)*.054);},grey);
    for(const x of [578.0,585.47]){
      const n=N(a),q=P(x,radius(x)+1.23,a);
      p.rod('bridge-foot',P(x,radius(x)-.05,a),q,.32,.28,cast,'casting');
      bolt(p,'saddle-bolt',q,n,.26);
    }
  }
  const header=p.pipe('acc-header',[P(579.0,19.51,2.08),P(580.15,20.15,2.16),P(582.0,20.10,2.16),P(585,19.26,2.12)],.65,steel);
  vband(p,header,.22,.65);p.done();
}
function buildIgnition(root){
  const p=batch(root,'ignition-and-inspection-ports');
  for(const [a,start,x] of [[-.19,-.02,571.9],[Math.PI+.88,Math.PI+.65,572.9]]){
    const foot=boss(p,'igniter-plug',x,a,.65,1.5),n=N(a),elbow=shifted(foot,n,.79);
    p.rod('igniter-ferrule',foot,elbow,.72,.52,bright,'metal',12);
    const path=p.pipe('shielded-ignition-lead',[P(543.5,20.0,start),P(549.6,20.12,start+.06),
      P(555.2,19.68,a+.15),P(560.7,19.56,a+.23),P(568.2,19.99,a+.17),elbow],.32,bright,'braid',37);
    for(const u of [.25,.57,.8]){
      const q=path.getPoint(u),d=path.getTangent(u),a=Math.atan2(q.y,q.z);
      p.rod('lead-collar',shifted(q,d,-.23),shifted(q,d,.23),.41,.41,grey);
      p.rod('ignition-lead-clip',P(q.x,radius(q.x),a),shifted(q,N(a),-.27),.19,.16,cast);
    }
  }
  for(const [x,a] of [[559.2,-.22],[565.1,.81],[572.3,.82],[576.9,-.53],[587.65,-.22],[587.65,2.16],[587.65,3.79]]){
    const q=boss(p,'borescope-boss',x,a,.57,1.04),n=N(a);
    p.rod('borescope-red-cap',q,shifted(q,n,.31),.63,.57,red,'paint',8);
    p.box('cap-turn-tab',shifted(q,n,.41),[1.09,.25,.21],red,a,'paint');
  }
  // Port-side cast accessory block and separate hardlines; their number,
  // attachment points and direction differ from the opposite bleed assembly.
  const a=-.57,block=P(557.8,18.1,a);
  p.box('port-accessory-base',block,[4.9,3.55,1.62],cast,a);
  p.box('port-accessory-cover',shifted(block,N(a),.93),[4.45,2.91,.49],0x858c82,a);
  for(let j=0;j<3;j++){
    const b=a-.10+j*.095,end=boss(p,'hardline-adapter',572+j*.79,-.91+j*.13,.40,.97);
    const q=P(559.84,18.97,b);
    p.pipe('port-control-hardline',[q,P(562.1,19.34,b),P(564.42,19.22,b-.24),
      P(567.7,19.77,b-.27),P(570.4,19.73,b-.29),end],.19+j*.03,j===1?warm:bright);
  }
  p.done();
}
function buildServiceRuns(root){
  const p=batch(root,'case-valves-and-service-runs');
  // Feed unions are captive in the annular forward frame. The pipe centre
  // already lands on the hex coupling, including the two ignition harnesses.
  for(const [a,x,r,outer] of [[-.83,544,19.6,.66],[-.02,543.5,20.0,.48],
    [Math.PI+.65,543.5,20,.48],[.42,544.1,20.7,.73],[2.82,544.1,20.6,.69]]){
    const q=P(x,r,a);
    p.rod('bulkhead-union',shifted(q,A,-3.7),shifted(q,A,-.32),outer*.84,outer*.84,steel);
    p.rod('frame-union-nut',shifted(q,A,-1.15),shifted(q,A,-.43),outer*1.4,outer*1.4,warm,'metal',6);
    p.rod('forward-line-ferrule',shifted(q,A,-.51),shifted(q,A,.22),outer,outer*.8,bright);
  }
  // Port has a compact cast valve fed by a looped line. Starboard has
  // the long axial bleed tee and a separately mounted pressure-control box.
  const a=.18,n=N(a),base=boss(p,'port-valve-pad',559.65,a,1.47,1.48),face=shifted(base,n,1.55);
  p.rod('port-control-valve',base,face,1.45,1.23,steel,'casting',16);
  p.rod('valve-bonnet',face,shifted(face,n,.34),1.51,1.51,grey,'casting',14);
  const side=V(0,Math.cos(a),-Math.sin(a));
  for(let j=0;j<6;j++){
    const q=shifted(shifted(shifted(face,n,.34),A,1.17*Math.cos(j*turn/6)),side,1.17*Math.sin(j*turn/6));
    bolt(p,'bonnet-bolt',q,n,.19);
  }
  const port=p.pipe('port-valve-feed',[P(544.1,20.7,.42),P(548.35,21.15,.48),P(551.1,21.57,.43),
    P(553.3,21.60,.21),P(554.41,21.1,.09),P(557.21,20.55,.125),shifted(face,A,-.65)],.74,0xa69e85);
  const drain=boss(p,'return-union',574.05,.13,.69,.99);
  const scavenge=p.pipe('port-valve-return',[shifted(face,A,.63),P(561.38,20.19,.34),P(563.12,20.81,.40),
    P(566.52,20.62,.39),P(568.33,20.52,.27),P(571.76,20.23,.18),drain],.52,0xb9ae97);
  for(const [pipe,r] of [[port,.74],[scavenge,.52]]){
    vband(p,pipe,.31,r);vband(p,pipe,.81,r);
  }
  const aa=2.86,nn=N(aa),saddle=P(559.3,17.33,aa),lid=shifted(saddle,nn,1.35);
  p.box('starboard-regulator-base',saddle,[5.32,3.56,1.72],0x777d73,aa);
  p.box('starboard-regulator-lid',lid,[5.03,3.34,1.03],0x989d91,aa);
  for(const x of [-2.17,2.17])for(const y of [-1.31,1.31]){
    const q=shifted(shifted(shifted(lid,nn,.53),A,x),V(0,Math.cos(aa),-Math.sin(aa)),y);
    bolt(p,'regulator-lid-bolt',q,nn,.21);
  }
  const right=p.pipe('starboard-regulator-feed',[P(544.1,20.6,2.82),P(549.17,20.77,2.78),P(551.51,20.45,2.89),
    P(552.14,20.25,3.04),P(554.08,19.91,3.08),P(556.06,19.63,3.02),shifted(lid,A,-2.11)],.61,0xa6a69a);
  vband(p,right,.19,.61);vband(p,right,.75,.61);
  for(let j=0;j<3;j++){
    const angle=aa+.07*(j-1),q=P(561.49,18.68,angle);
    const end=boss(p,'regulator-sense-union',573.12+j*.72,2.44+j*.13,.39,1.03);
    const line=p.pipe('starboard-rigid-sense-line',[q,P(563.87,19.58,angle),P(565.12,20.33,angle-.13),
      P(568.94,20.12,angle-.18),P(570.93,19.82,angle-.13),end],.21+j*.04,j===1?warm:bright);
    const u=.58,clamp=line.getPoint(u),d=line.getTangent(u);
    p.rod('hardline-saddle',shifted(clamp,d,-.17),shifted(clamp,d,.17),.35,.35,steel);
  }
  // A clamped, twin-run loom descends on the port side. It is anchored
  // to the compressor case; each visible end has a gland or junction.
  for(let j=0;j<2;j++){
    const angle=-.24-.08*j,first=boss(p,'loom-feedthrough',545.5,angle,.45,.89);
    const end=boss(p,'loom-junction',574.73,-.10-.11*j,.45,.98);
    const line=p.pipe('port-electrical-loom',[first,P(548.18,20.12,angle),P(552.61,20.08,angle+.06),
      P(555.88,19.60,angle+.07),P(559.53,19.65,angle-.04),P(566.57,20.28,angle-.05),
      P(569.82,20.34,angle+.03),P(573.04,19.52,angle+.08),end],.23,j?steel:black,j?'braid':'seal',38);
    for(const u of [.23,.54,.79]){
      const q=line.getPoint(u),d=line.getTangent(u),theta=Math.atan2(q.y,q.z);
      p.rod('loom-clamp',shifted(q,d,-.21),shifted(q,d,.21),.33,.33,grey);
      p.rod('loom-standoff',P(q.x,radius(q.x),theta),shifted(q,N(theta),-.20),.14,.16,cast);
    }
  }
  p.done();
}
let coreTemplate;
export function buildCoreExterior(owner){
  if(!coreTemplate){
    coreTemplate=new T.Group();coreTemplate.name='installed-core-externals';
    buildCasing(coreTemplate);buildVsv(coreTemplate);buildFuel(coreTemplate);buildBleed(coreTemplate);
    buildAcc(coreTemplate);buildIgnition(coreTemplate);buildServiceRuns(coreTemplate);
  }
  const model=coreTemplate.clone();owner.add(model);return model;
}
function fork(p,label,q,a,w=1){
  const n=N(a),t=V(0,Math.cos(a),-Math.sin(a));
  for(const s of [-1,1]){
    const ear=shifted(q,A,s*w*.58);
    p.rod(label+'-ear',shifted(ear,n,.64),shifted(ear,n,-.16),.45,.35,grey,'casting',8);
  }
  p.rod(label+'-pin',shifted(q,A,-w),shifted(q,A,w),.24,.24,bright);
  p.rod(label+'-retainer',shifted(shifted(q,A,w),t,-.29),shifted(shifted(q,A,w),t,.30),.07,.07,warm);
}
// Returned frame uses the same exact duct sampler as the cold-flow passage.
// The inner structure stops at X589 at the edge of the fixed nozzle fairing.
export function buildCductInterior(owner,lateral,wall,edge,tip,hingePin){
  const p=batch(owner,'cduct-inner-wall'),h=batch(owner,'cduct-hinge-and-latch-hardware');
  const high=lateral>0?Math.PI/3:2*Math.PI/3,low=lateral>0?-Math.PI/2:3*Math.PI/2;
  const angle=v=>mix(high,low,v);
  const inner=(x,a,inset=0)=>shifted(wall(x,-.055,a),N(a),-inset);
  const outer=(x,a,inset=0)=>shifted(wall(x,1,a),N(a),-inset);
  function patch(label,x0,x1,v0,v1,at,col,kind='paint',nu=6,nv=12){
    // Foil is one-sided, with its normal facing the maintenance opening.
    const [a,b]=lateral>0?[v0,v1]:[v1,v0];
    p.grid(label,nu,nv,(u,v)=>at(mix(x0,x1,u),angle(mix(a,b,v)),u,v),col,kind,(x1-x0)*.48,Math.abs(b-a)*19);
  }
  patch('inner-primer',544.36,588.84,.007,.993,(x,a)=>inner(x,a,.13),olive,'paint',11,34);
  // Rings and longitudinal channels separate bolted acoustic panels from the
  // heat blankets. Their relief and the turned edges remain visible edge-on.
  for(const station of [545.25,558.15,572.60,587.49]){
    patch('hat-section-frame',station-.59,station+.59,.014,.986,
      (x,a,u)=>inner(x,a,.19+.34*Math.sin(Math.PI*u)**.62),0x87956a,'paint',4,28);
  }
  for(let i=0;i<4;i++){
    const v=.095+i*.221;
    patch('inner-longeron',545.2,587.8,v-.007,v+.007,
      (x,a,u,t)=>inner(x,a,.27+.37*Math.sin(Math.PI*t)),0x828d64,'paint',8,4);
  }
  for(const [column,x0,x1] of [[0,546.08,557.26],[1,559.13,571.60],[2,573.55,586.52]]){
    for(let row=0;row<4;row++){
      const va=.110+row*.220,vb=va+.189;
      // Leave the latch and hinge beams exposed. Insulation is concentrated
      // near the turbine and upper pylon, with a small overlap at each seam.
      const blanket=column===2||column===1&&row===0;
      if(blanket){
        patch('stitched-heat-blanket',x0,x1,va,vb,(x,a,u,v)=>{
          const puff=.17*Math.sin(Math.PI*u)*Math.sin(Math.PI*v);
          const crimp=.055*Math.sin(24*u+9*v)*Math.sin(14*v-4*u);
          return inner(x,a,.27+puff+crimp);},0xb7b8ab,'foil',12,12);
        for(const v of [va,vb]){
          const pts=Array.from({length:7},(_,j)=>inner(mix(x0,x1,j/6),angle(v),.30));
          p.pipe('blanket-wire-hem',pts,.082,grey);
        }
      }else{
        patch('honeycomb-facing',x0,x1,va,vb,(x,a)=>inner(x,a,.23),
          (column+row)%2?0xaab1a2:0xa0a79b,'acoustic');
      }
      for(const x of [x0+.47,x1-.47])for(const v of [va+.011,vb-.011]){
        const a=angle(v);bolt(p,'panel-quarter-turn',inner(x,a,.29),N(a).negate(),.17);
      }
    }
  }
  // Primer on the axial return of the cold nozzle is seen through the open
  // duct, aft of the inner fixed structure. Keep the aft lip itself untouched.
  patch('aft-duct-primer',589.55,608.72,.014,.986,(x,a)=>outer(x,a,.20),0x969f7f,'paint',7,30);
  for(const x of [591.0,600.4,607.0]){
    patch('aft-liner-splice',x-.21,x+.21,.017,.983,(x,a)=>outer(x,a,.28),0x9caa91,'paint',1,24);
  }
  // Sleeve hydraulic jacks sit on the exposed side of the two longitudinal
  // beams; this does not place additional devices inside the normal gas path.
  for(const v of [.047,.948]){
    const a=angle(v),q0=wall(546.12,.42,a),q1=wall(573.9,.45,a),d=q1.clone().sub(q0).normalize();
    const start=shifted(q0,d,.7),barrel=shifted(q0,d,18.2);
    h.rod('actuator-cylinder',start,barrel,.85,.81,0x9a9c86,'casting',16);
    for(const t of [1.3,2.1,16.8,17.6])h.rod('cylinder-gland',shifted(q0,d,t),shifted(q0,d,t+.32),.98,.98,grey);
    h.rod('actuator-piston',barrel,shifted(q1,d,-.61),.40,.40,bright);
    for(const q of [q0,q1]){
      const base=wall(q.x,0,a);
      h.rod('actuator-beam-foot',base,q,.46,.39,cast,'casting');
      fork(h,'actuator-clevis',q,a,.8);
    }
    for(let i=0;i<2;i++){
      const q=shifted(q0,d,2.95+i*11.6);
      const end=wall(546.8,.23,angle(v+(v>.5?-.025:.025)));
      h.pipe('actuator-hydraulic-feed',[q,shifted(q,N(a),.84),wall(q.x+1.27,.29,angle(v+.010)),
        wall(552.5+i,.22,angle(v+.013)),end],.17,i?bright:warm);
    }
  }
  for(const x of [550.1,571.4,585.2]){
    const a=angle(.025),q=edge(x,a),n=N(a),base=shifted(q,n,-1.2);
    h.box('top-hinge-foot',shifted(base,n,-.45),[4.5,1.58,.64],0x8e9974,a,'paint');
    for(const dx of [-1.17,1.17]){
      const c=hingePin(x+dx);
      h.rod('hinge-lug',shifted(base,A,dx),c,.52,.41,olive,'casting',10);
      h.rod('hinge-knuckle',hingePin(x+dx-.52),hingePin(x+dx+.52),.56,.56,grey,'casting',14);
    }
    h.rod('hinge-pintle',hingePin(x-1.94),hingePin(x+1.94),.24,.24,bright);
  }
  for(const x of [549.8,565.95,582.2,599.8]){
    const a=angle(.978),q=wall(x,.63,a);
    h.box('keel-latch-base',q,[3.39,.82,1.05],olive,a,'paint');
    const y=shifted(q,N(a),-.65),k=shifted(y,A,.58);
    if(lateral>0){
      h.rod('overcenter-lever',shifted(y,A,-1.25),k,.27,.24,grey,'metal',8);
      h.pipe('latch-hook',[k,shifted(k,N(a),-.53),shifted(shifted(k,A,.63),N(a),-.53),shifted(k,A,.92)],.22,warm);
    }else{
      for(const dx of [-.66,.66])h.rod('keeper-foot',shifted(q,A,dx),shifted(y,A,dx),.28,.23,grey);
      h.rod('keeper-crosspin',shifted(y,A,-.81),shifted(y,A,.81),.25,.25,bright);
    }
  }
  const tipAngle=Math.atan2(tip.y,tip.z);
  fork(h,'hold-open-clevis',tip,tipAngle,1.0);
  p.done();h.done();
}
export function buildCoreStrutFoot(owner,q){
  const p=batch(owner,'hold-open-core-foot'),a=Math.atan2(q.y,q.z),n=N(a);
  const base=P(q.x,radius(q.x)-.08,a);
  p.rod('foot-standoff',base,shifted(q,n,-.16),.81,.57,cast,'casting');
  fork(p,'hold-open-base',q,a+.02,1.0);p.done();
}
// Fixed engine coordinates. The fuel control stays beside the accessory drive;
// its delivery lines and the two independent detector elements rise over the case.
function upperFanEquipment(owner){
  const h=batch(owner,'fan-case-upper-services');
  const rCase=x=>31.4+1.4*Math.sin(Math.PI*T.MathUtils.clamp((x-493)/50.93,0,1));
  const seat=(label,x,a,end)=>{
    const n=N(a),base=P(x,rCase(x),a);
    h.rod(label,base,end,.35,.28,steel,'metal',8);
    h.rod('bracket-foot',base,shifted(base,n,.17),.60,.55,grey,'metal',10);
  };
  const collar=(label,curve,u,r,colour=steel)=>{
    const p=curve.getPoint(u),d=curve.getTangent(u);
    h.rod(label,shifted(p,d,-.28),shifted(p,d,.28),r,r,colour,'metal',10);
  };

  // The channel bodies have separate bases, connector nuts and braided HT
  // output leads. They lie on the port shoulder forward of the AGB drive.
  for(const [i,x] of [504.4,514.5].entries()){
    const a=.70-.10*i,n=N(a),q=P(x,34.43,a);
    h.box('exciter-mount',shifted(q,n,-.77),[8.5,4.0,.38],steel,a,'metal');
    h.box('ignition-exciter',q,[7.8,3.55,1.46],0x858a82,a);
    h.box('exciter-cover',shifted(q,n,.79),[7.53,3.36,.19],grey,a,'metal');
    for(const dx of [-3.2,3.2]){
      const at=shifted(q,A,dx);
      seat('exciter-standoff',at.x,a,shifted(at,n,-.70));
      for(const dy of [-1.28,1.28]){
        bolt(h,'exciter-cover-screw',shifted(shifted(at,n,.88),V(0,Math.cos(a),-Math.sin(a)),dy),n,.12);
      }
    }
    const tail=shifted(q,A,3.82),plug=shifted(tail,A,1.0);
    h.rod('exciter-output-union',tail,plug,.63,.51,bright,'metal',6);
    const end=P(540.3,33.4,.80+i*.11);
    const cable=h.pipe('exciter-ht-shield',[plug,shifted(plug,A,1.3),
      P(x+6.3,35.17,.79+i*.11),P(529.5+i,34.65,.81+i*.11),end],.24,bright,'braid',24);
    for(const u of [.36,.79])collar('shielded-lead-ferrule',cable,u,.33);
    h.rod('ignition-bulkhead-union',shifted(end,A,-.21),shifted(end,A,.47),.44,.44,grey,'metal',6);
  }

  // Two separately terminated detector runs span both shoulders. Their clips
  // stand off the case and capture the two elements in adjacent rubber seats.
  for(let i=0;i<2;i++){
    const x=527.0+i*.92,r=34.15+i*.15;
    const pts=Array.from({length:18},(_,j)=>P(x,r,-.03+j*3.18/17));
    h.pipe('fire-detector-element',pts,.105,i?0xb2a18c:0x96866f,'metal',46);
    for(const a of [-.03,3.15]){
      const q=P(x,r,a),d=V(0,Math.cos(a),-Math.sin(a));
      h.rod('detector-terminal',shifted(q,d,-.30),shifted(q,d,.30),.25,.25,steel);
    }
  }
  for(const a of [.13,.53,.97,1.41,1.88,2.32,2.76,3.06]){
    const base=P(527.46,33.74,a);
    seat('dual-loop-standoff',527.46,a,base);
    h.box('detector-saddle',base,[1.85,.53,.22],steel,a,'metal');
    for(let i=0;i<2;i++){
      const q=P(527+i*.92,34.15+i*.15,a),t=V(0,Math.cos(a),-Math.sin(a));
      h.rod('detector-clip',shifted(q,t,-.17),shifted(q,t,.17),.23,.23,black,'seal',8);
    }
  }

  // Nacelle anti-ice duct to the inlet bulkhead, with an in-line butterfly
  // valve body, transverse spindle and pilot housing on the starboard side.
  const bleed=h.pipe('inlet-anti-ice-duct',[P(494.1,34.0,2.19),P(500,35.18,2.16),
    P(509,35.72,2.12),P(519,35.66,2.08),P(526,35.43,2.00),P(535.0,34.53,1.95),
    P(540.7,33.7,1.90)],.89,0xb1aba1,'metal',32);
  for(const u of [.06,.34,.52,.93])vband(h,bleed,u,.89);
  const v=bleed.getPoint(.43),d=bleed.getTangent(.43),a=Math.atan2(v.y,v.z),t=V(0,Math.cos(a),-Math.sin(a));
  h.rod('anti-ice-prsov',shifted(v,d,-1.55),shifted(v,d,1.55),1.30,1.30,cast,'casting',18);
  h.rod('prsov-spindle',shifted(v,t,.85),shifted(v,t,2.11),.47,.47,steel);
  h.box('prsov-pilot-housing',shifted(v,t,2.39),[2.87,1.23,1.34],0x63716d,a);
  for(const u of [.20,.74]){
    const q=bleed.getPoint(u),a=Math.atan2(q.y,q.z);
    seat('anti-ice-duct-bracket',q.x,a,shifted(q,N(a),-.86));
    collar('anti-ice-support-band',bleed,u,.97);
  }

  const ha=.09,n=N(ha),hq=P(506.8,34.68,ha);
  h.box('hmu-drive-pad',shifted(hq,n,-.72),[6.1,4.52,.62],steel,ha,'metal');
  h.box('hydromechanical-unit',hq,[5.8,4.13,1.45],0x888277,ha);
  const cap=shifted(hq,n,.72);
  h.rod('hmu-metering-cover',cap,shifted(cap,n,.80),1.68,1.53,grey,'casting',14);
  for(let i=0;i<3;i++){
    const a=.036+i*.042,q=P(509.6,34.85,a),tip=shifted(q,A,.75);
    h.rod('hmu-fuel-union',q,tip,.43,.40,warm,'metal',6);
    const line=h.pipe('hmu-pressure-tube',[tip,P(513+i,35.29,a),
      P(521+i,35.32,a+.33),P(526+i,35.05,a+.51),P(531+i,34.62,a+.55),P(540.3,33.82,a+.57)],.16+i*.025,bright,'metal',24);
    for(const u of [.38,.85])collar('hmu-line-clamp',line,u,.27+i*.025);
  }
  const group=h.done();
  // These fittings are solid. Keep the closed primitive front faces for
  // both installed engines without changing the existing section materials.
  for(const m of group.children)m.material=solidArchMaterial(m.material);
}
const archMaterials=new Map();
function solidArchMaterial(source){
  if(!archMaterials.has(source)){
    const m=source.clone();m.side=T.FrontSide;archMaterials.set(source,m);
  }
  return archMaterials.get(source);
}
let fanTemplate;
export function buildFanAuxiliaries(owner,local){
  if(!fanTemplate){
    fanTemplate=new T.Group();fanTemplate.name='fan-start-air-and-electronics';
    const s=batch(fanTemplate,'starter-and-sav');
    // The turbine attaches to an aft drive pad of the port-side AGB. Its
    // feed elbow rises beside the fan case, as seen looking into photo 08.
    const a=-.70,flange=P(528.1,34.2,a),out=P(535.7,34.92,a);
    s.rod('drive-spigot',shifted(flange,A,-1.75),flange,1.63,2.20,cast,'casting',20);
    s.rod('starter-mount-flange',shifted(flange,A,-.24),shifted(flange,A,.32),2.86,2.86,grey,'metal',24);
    for(let i=0;i<8;i++){
      const t=turn*i/8,q=flange.clone().add(V(.30,2.43*Math.sin(t),2.43*Math.cos(t)));bolt(s,'starter-flange-bolt',q,A,.22);
    }
    s.rod('air-turbine-starter',shifted(flange,A,.28),out,2.39,1.91,grey,'casting',24);
    s.rod('starter-rear-head',out,shifted(out,A,.92),1.94,1.43,steel,'casting',20);
    for(let i=0;i<9;i++){
      const t=i*turn/9,n=N(t);
      s.rod('starter-casting-rib',shifted(shifted(flange,A,.63),n,2.33),shifted(shifted(out,A,-.45),n,1.92),.15,.12,grey,'casting',7);
    }
    const feed=s.pipe('starter-air-elbow',[shifted(out,N(a),.97),P(535.68,36.35,-.60),P(535.85,36.76,-.41),
      P(536.21,36.955,-.20),P(537.48,36.9,.024),P(540.17,35.62,.205),P(541.14,34.16,.38)],1.16,bright,'metal',38);
    for(const u of [.15,.47,.76,.91])vband(s,feed,u,1.16);
    const q=feed.getPoint(.64),d=feed.getTangent(.64);
    s.rod('starter-air-valve',shifted(q,d,-.97),shifted(q,d,1.0),1.49,1.49,cast,'casting',18);
    s.box('sav-actuator',shifted(q,A,-1.57),[2.45,2.21,2.10],0x818a82);
    s.pipe('sav-pilot-line',[shifted(q,A,-2.58),P(532.64,37.6,-.012),P(531.8,36.5,.17),P(531.44,34.1,.24)],.21,warm);
    s.done();
    const e=batch(fanTemplate,'eec-harness-and-case'),ea=Math.PI-.53,base=P(514.8,34.32,ea),n=N(ea);
    e.box('eec-isolator-frame',base,[15.65,8.42,1.47],cast,ea);
    const face=shifted(base,n,1.03);
    e.box('eec-enclosure',face,[15.05,7.93,1.54],0x999f99,ea);
    e.box('eec-cover',shifted(face,n,.84),[14.53,7.47,.19],0xb4b6ae,ea);
    for(const dx of [-6.72,0,6.72])for(const dy of [-3.23,3.23]){
      const v=shifted(shifted(shifted(face,n,.97),A,dx),V(0,Math.cos(ea),-Math.sin(ea)),dy);
      bolt(e,'eec-cover-screw',v,n,.19);
    }
    for(let j=0;j<4;j++){
      const d=V(0,-Math.cos(ea),Math.sin(ea)),plug=shifted(shifted(face,A,-4.95+j*3.12),d,3.87);
      e.rod('circular-harness-connector',plug,shifted(plug,d,1.07),.62,.51,steel,'metal',14);
      const tip=shifted(plug,d,1.21),end=P(529.8+j*.53,33.4,Math.PI-.19+j*.105);
      e.pipe('eec-loom',[tip,shifted(tip,d,1.74),P(512+j*2.32,36.41,ea+.25),
        P(523.7+j*.56,36.12,ea+.29),end],.21+j*.025,j%2?black:grey,j%2?'seal':'braid');
    }
    e.done();
    upperFanEquipment(fanTemplate);
  }
  const m=fanTemplate.clone();m.position.copy(local(0,0,0));owner.add(m);return m;
}
