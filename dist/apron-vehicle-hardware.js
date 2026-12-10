import * as T from 'three';
import {fitting} from './model-geometry.js';

const white=0xe9eae0, blue=0x246b91, black=0x252d30, silver=0xb3bfc1, steel=0x67767a, red=0xb8302a, yellow=0xf1ad16, glass=0x364d59;
const V=(x,y,z)=>new T.Vector3(x,y,z);
const tr=(x,y,z)=>new T.Matrix4().makeTranslation(x,y,z);
function box(b,x,y,z,l,h,w,col=white,angle=0){
  const m=new T.Matrix4().makeRotationZ(angle).setPosition(x,y,z);
  b.add(new T.BoxGeometry(l,h,w),col,m);
}
function pin(b,a,c,r,col=silver,r2=r){b.pin(V(...a),V(...c),r,r2,col);}
function profile(b,xy,z,width,col){
  const path=new T.Shape();xy.forEach(([x,y],i)=>i?path.lineTo(x,y):path.moveTo(x,y));path.closePath();
  b.add(new T.ExtrudeGeometry(path,{depth:width,bevelEnabled:false}),col,tr(0,0,z-width/2));
}
function node(p,name){const n=new T.Group();n.name=name;p.add(n);return n;}
function at(p,x,y,z){const n=node(p,'attachment');n.position.set(x,y,z);return n;}
function arcTube(b,pts,r,col){
  const path=new T.CatmullRomCurve3(pts.map(p=>V(...p)));
  b.add(new T.TubeGeometry(path,Math.max(8,pts.length*3),r,6,false),col);
}
const lampMaterial=new T.MeshStandardMaterial({color:0xffa51b,emissive:0xff9b09,emissiveIntensity:0,roughness:.22,metalness:.16});
function beacon(p,x,y,z){
  const n=new T.Mesh(new T.CylinderGeometry(.086,.103,.14,12),lampMaterial.clone());
  n.name='amber rotating beacon';n.position.set(x,y,z);p.add(n);return n;
}
function bumper(b,x,y,width){
  box(b,x,y,0,.16,.23,width,black);
  for(let i=0;i<6;i++) {
    const z=-width*.43+i*width*.167;
    b.skin([[V(x+Math.sign(x)*.082,y-.109,z-.10),V(x+Math.sign(x)*.082,y-.109,z+.03)],
      [V(x+Math.sign(x)*.082,y+.109,z+.015),V(x+Math.sign(x)*.082,y+.109,z+.145)]],yellow);
  }
}
function wheel(p,x,z,r,width,front,shared){
  const steer=node(p,front?'steering knuckle':'axle');steer.position.set(x,r,z);
  const spin=node(steer,'rolling wheel');const mesh=shared.clone();spin.add(mesh);
  return {steer,spin,r,front,axle:x,lateral:z};
}
function wheelMesh(r,w){
  const g=new T.Group(),b=fitting(g,'tyre, rim, wheel nuts and valve');
  const wheelProfile=[[.04,-.49],[.60,-.49],[.65,-.57],[.80,-.57],[.97,-.47],[1,-.34],[1,.34],[.97,.47],[.80,.57],[.65,.57],[.6,.49],[.04,.49]];
  const geo=new T.LatheGeometry(wheelProfile.map(([rad,h])=>new T.Vector2(rad*r,h*w)),20);geo.rotateX(Math.PI/2);b.add(geo,black);
  pin(b,[0,0,-w*.53],[0,0,w*.53],r*.59,silver);
  for(const s of [-1,1]){
    for(let i=0;i<6;i++){const a=i*Math.PI/3,x=Math.cos(a)*r*.32,y=Math.sin(a)*r*.32;pin(b,[x,y,s*w*.53],[x,y,s*w*.58],r*.063,steel);}
    pin(b,[0,0,s*w*.53],[0,0,s*w*.61],r*.19,steel);
    box(b,r*.44,0,s*w*.543,r*.09,r*.11,.01,black);
  }
  return b.build();
}
function chassis(p,axle,track,r,width){
  const shared=wheelMesh(r,width),wheels=[];
  for(const x of [-axle,axle]) for(const s of [-1,1])wheels.push(wheel(p,x,s*track/2,r,width,x>0,shared));
  return wheels;
}
function lowerCab(b,x,z,w,h){
  const base=.59, roof=base+h;
  profile(b,[[x-.60,base],[x+.79,base],[x+.83,base+.54],[x+.55,roof-.16],[x+.43,roof],[x-.55,roof],[x-.65,roof-.09]],z,w,white);
  for(const s of [-1,1]){
    const side=z+s*(w*.5+.008);
    profile(b,[[x-.49,base+.58],[x+.48,base+.58],[x+.63,base+.67],[x+.40,roof-.13],[x-.48,roof-.13]],side,.013,glass);
    box(b,x-.04,base+.49,side,.94,.06,.026,blue);box(b,x-.34,base+.37,side,.18,.03,.034,black);
    box(b,x,base-.13,z+s*w*.56,.79,.065,.15,steel);
    pin(b,[x+.39,roof-.20,side],[x+.59,roof-.24,side+s*.18],.018);
    box(b,x+.60,roof-.25,side+s*.18,.095,.17,.07,black);
    box(b,x+.825,base+.26,z+s*w*.32,.025,.15,.18,0xffecd1);
  }
  b.skin([[V(x+.794,base+.66,z-w*.44),V(x+.794,base+.66,z+w*.44)],
    [V(x+.552,roof-.17,z-w*.44),V(x+.552,roof-.17,z+w*.44)]],glass);
  box(b,x,roof+.015,z,1.09,.055,w+.055,white);
}
function dials(b,x,y,z){
  for(const off of [-.23,.20]){
    pin(b,[x+off,y,z],[x+off,y,z+.035],.159,black);
    pin(b,[x+off,y,z+.035],[x+off,y,z+.041],.133,0xf4ead9);
    for(let i=0;i<9;i++){
      const a=(i*1.5/8-.25)*Math.PI;pin(b,[x+off+.094*Math.cos(a),y+.094*Math.sin(a),z+.045],[x+off+.119*Math.cos(a),y+.119*Math.sin(a),z+.045],.006,black);
    }
    pin(b,[x+off,y,z+.048],[x+off+.068,y+.068,z+.048],.012,red);
  }
}
function faceLabel(parent,length,height,x,y,z,paint){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=80;
  const ctx=canvas.getContext('2d'),texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  const material=new T.MeshStandardMaterial({map:texture,roughness:.55,metalness:.19});
  const face=new T.Mesh(new T.PlaneGeometry(length,height),material);
  face.position.set(x,y,z);parent.add(face);paint(ctx);texture.needsUpdate=true;
  return {ctx,texture};
}
function lettering(ctx,background,ink,title,subtitle){
  ctx.fillStyle=background;ctx.fillRect(0,0,256,80);ctx.textAlign='center';ctx.fillStyle=ink;
  ctx.font='bold 41px Arial';ctx.fillText(title,128,40);ctx.font='bold 21px Arial';ctx.fillText(subtitle,128,70);
}
function fuelSocket(batch,anchor,sign){
  const {x,y,z}=anchor.position;
  // Hollow turned coupling: the hose meets the annular shoulder at station
  // zero. Keep the bore open behind that face and put the lugs outside it.
  const section=[[.064,-.15],[.099,-.15],[.113,-.13],[.113,-.104],[.091,-.089],
    [.091,-.030],[.103,-.023],[.103,0],[.066,0],[.064,-.15]];
  const housing=new T.LatheGeometry(section.map(([r,a])=>new T.Vector2(r,a)),24);
  housing.rotateX(sign*Math.PI/2);batch.add(housing,silver,tr(x,y,z));
  for(let i=0;i<3;i++){
    const a=i*Math.PI*2/3,dx=.102*Math.cos(a),dy=.102*Math.sin(a);
    pin(batch,[x+dx,y+dy,z-sign*.081],[x+dx,y+dy,z-sign*.037],.016,steel);
  }
}
export function hydrantTruck(p){
  const wheels=chassis(p,1.72,1.73,.42,.23),b=fitting(p,'hydrant dispenser, meter cabinet, pipework, hose drum');
  const inlet=at(p,-1.24,.88,1.10);
  box(b,0,.48,0,5.65,.26,1.65,steel);box(b,-.1,.75,0,5.31,.19,1.97,white);
  bumper(b,-2.80,.58,1.99);bumper(b,2.74,.58,1.96);
  lowerCab(b,1.88,0,1.82,1.48);
  // Exposed reels instead of a storage tank. The hose is wound between two flanges.
  for(const side of [-1,1]){
    const z=side*.56;
    profile(b,[[-2.57,.86],[-1.53,.86],[-1.93,1.45],[-2.17,1.45]],z,.09,steel);
    pin(b,[-2.06,1.46,z],[-2.06,1.46,z+side*.055],.54,silver);
  }
  for(let i=0;i<13;i++){
    const z=-.50+i*.083;const t=new T.TorusGeometry(.437,.055,6,22);b.add(t,black,tr(-2.06,1.46,z));
  }
  pin(b,[-2.06,1.46,-.66],[-2.06,1.46,.66],.115,steel);
  box(b,-.57,1.25,.44,1.2,.84,.69,steel);box(b,-.57,1.30,.80,1.12,.67,.06,black);
  dials(b,-.55,1.39,.839);box(b,-.56,1.09,.853,.52,.11,.025,0xd9e3c7);
  for(let i=0;i<4;i++){
    const x=.19+i*.15;pin(b,[x,.88,.70],[x,1.36,.70],.048,i%2?steel:silver);
    pin(b,[x,1.1,.75],[x,1.2,.89],.023,red);
  }
  for(let i=0;i<2;i++)arcTube(b,[[-2.21,.91,.82],[-2.24,.95,1.04],[-1.72,.94,1.04],[-1.51,.97,.80],[-1.41,1.12,.72+i*.06]],.050+i*.011,black);
  for(const z of [.91]){
    pin(b,[-1.55,.82,z],[-1.55,1.64,z],.022);pin(b,[.93,.82,z],[.93,1.64,z],.022);
    pin(b,[-1.55,1.64,z],[.93,1.64,z],.022);
  }
  for(let i=0;i<3;i++)pin(b,[.58,.81-i*.16,-.84],[.86,.81-i*.16,-.84],.022);
  // Ground supply enters the metering unit on the outboard face. The
  // delivery line crosses under the platform to its guarded umbilical.
  fuelSocket(b,inlet,1);
  arcTube(b,[[-1.24,.88,.952],[-1.24,.88,.84],[-1.18,.92,.72],[-1.10,1.02,.65],[-.99,1.08,.61]],.079,steel);
  arcTube(b,[[-.51,.91,.49],[-.51,.69,.49],[-.56,.66,-.17],[-.66,.66,-.78],[-.66,.72,-.94]],.071,steel);
  pin(b,[-.66,.70,-.94],[-.66,1.12,-.94],.086,black);
  for(const y of [.74,.87,1.1])pin(b,[-.66,y,-.94],[-.66,y+.022,-.94],.094,steel);
  const intakeHousing=b.build();
  faceLabel(p,.87,.27,1.85,.88,.918,ctx=>lettering(ctx,'#f4f4e9','#164660','JET A-1','HYDRANT  /  208'));
  const counter=faceLabel(p,.49,.117,-.56,1.09,.869,()=>{});let baseline=null,last=-1;
  const platform=node(p,'dispenser lift platform'),deck=fitting(platform,'perforated platform and safety rails');
  box(deck,-.38,0,-.57,1.80,.12,.92,steel);
  for(const z of [-1.01,-.13]){for(const x of [-1.25,.50])pin(deck,[x,.055,z],[x,.76,z],.022);pin(deck,[-1.25,.76,z],[.50,.76,z],.024,yellow);}
  pin(deck,[-1.25,.75,-1.01],[-1.25,.75,-.13],.023,yellow);
  const outlet=at(platform,-.66,.31,-1.23);
  fuelSocket(deck,outlet,-1);
  pin(deck,[-.66,-.29,-.94],[-.66,.20,-.94],.068,steel);
  pin(deck,[-.66,.059,-.94],[-.66,.087,-.94],.105,silver);
  arcTube(deck,[[-.66,.165,-.94],[-.66,.245,-.94],[-.66,.303,-.99],[-.66,.31,-1.082]],.070,silver);
  const outletHousing=deck.build();
  const rods=[];
  for(const z of [-.89,-.22])for(const s of [-1,1]){
    const bar=node(p,'scissor linkage'),m=fitting(bar,'scissor arm');box(m,0,0,0,1.64,.093,.056,steel);m.build();bar.position.z=z+s*.033;rods.push({bar,s});
  }
  return {chassis:intakeHousing,wheels,beacon:beacon(p,1.81,2.20,.57),axle:3.44,inlet,bond:at(p,-2.85,.64,.95),outlet,
    couplings:[{node:inlet,mesh:intakeHousing,sign:1},{node:outlet,mesh:outletHousing,sign:-1}],
    meter(state){
      const onboard=state.fuel?.levels?.reduce((a,n)=>a+n,0)??0;
      if(baseline===null||state.vehicles?.fuel?.travel===0||onboard<baseline)baseline=onboard;
      const total=Math.floor(Math.max(0,onboard-baseline));
      if(last===total)return;last=total;const {ctx,texture}=counter;
      ctx.fillStyle='#d8e1cb';ctx.fillRect(0,0,256,80);ctx.fillStyle='#1d312c';ctx.textAlign='center';
      ctx.font='bold 40px monospace';ctx.fillText(String(total).padStart(6,'0')+' kg',128,43);
      ctx.font='bold 18px Arial';ctx.fillText('DELIVERED     /     TOTAL',128,70);texture.needsUpdate=true;
    },
    update(s){const h=.18+s.lift*.42;platform.position.y=.79+h;
      for(const {bar,s:sign} of rods){bar.position.set(-.38,.79+h/2,bar.position.z);bar.rotation.z=sign*Math.asin(h/1.64);}
    }};
}

function luggageModel(p,col){
  const g=node(p,'checked bag'),b=fitting(g,'shell, reinforcement and handle');
  box(b,0,0,0,.40,.235,.30,col);for(const side of [-1,1]){
    box(b,side*.13,0,0,.035,.244,.309,black);pin(b,[side*.07,.119,0],[side*.07,.159,0],.014,black);
  }pin(b,[-.07,.159,0],[.07,.159,0],.014,black);b.build();return g;
}
export function baggageLoader(p){
  const wheels=chassis(p,1.30,1.47,.29,.195),b=fitting(p,'belt loader open driving station and chassis');
  box(b,0,.37,0,4.34,.21,1.49,steel);box(b,0,.56,0,4.15,.24,1.56,white);
  bumper(b,-2.16,.43,1.62);bumper(b,2.14,.43,1.58);
  box(b,.77,.74,.61,1.68,.32,.30,white);
  for(let i=0;i<10;i++)box(b,.12+i*.13,.77,.772,.072,.146,.014,black);
  box(b,.21,.79,-.65,.51,.115,.45,black);box(b,-.025,1.00,-.65,.09,.41,.45,black,-.12);
  pin(b,[.72,.70,-.64],[.62,1.05,-.64],.035,steel);
  const steering=new T.TorusGeometry(.138,.019,6,14);steering.rotateX(1.1);b.add(steering,black,tr(.61,1.06,-.64));
  box(b,1.02,.78,-.65,.53,.27,.43,blue);box(b,-.32,.51,-.79,.75,.07,.19,steel);const chassisBody=b.build();
  const boom=node(p,'belt boom'),m=fitting(boom,'framed conveyor with rollers');
  box(m,3.0,0,0,6,.095,.71,black);
  for(const z of [-.38,.38]){
    box(m,3.0,-.042,z,5.96,.155,.057,white);box(m,3,-.015,z*1.078,5.79,.026,.010,blue);
  }
  for(const x of [.07,1,2,3,4,5,5.95])pin(m,[x,-.011,-.385],[x,-.011,.385],.053,steel);
  m.build();
  const rails=[];
  for(const sign of [-1,1]){
    const rail=node(boom,'folding belt handrail');rail.position.set(0,.049,sign*.383);
    const f=fitting(rail,'upper and intermediate rail');for(const x of [.6,2,3.55,5.15])pin(f,[x,0,0],[x,.57,0],.019);
    pin(f,[.6,.57,0],[5.15,.57,0],.023);pin(f,[.6,.32,0],[5.15,.32,0],.015);f.build();rails.push({rail,sign});
  }
  const bags=[0x995b40,0x34556b,0x526455,0xb59158,0x4a424e].map(col=>luggageModel(boom,col));
  const ram=at(p,.10,.49,0),rod=fitting(ram,'tilt cylinder barrel');
  box(rod,.26,0,0,.53,.105,.105,steel);rod.build();
  const piston=at(ram,0,0,0),chrome=fitting(piston,'tilt cylinder piston');box(chrome,-.32,0,0,.64,.061,.061,silver);chrome.build();
  const tip=at(boom,6,.049,0);let cycle=0;
  return {chassis:chassisBody,wheels,beacon:beacon(p,1.29,.997,.62),axle:2.60,tip,bags,
    update(s,dt,state,dock){
      const y=.54,pitch=Math.asin((dock.y-y-.049)/6),base=dock.x-6*Math.cos(pitch)+.049*Math.sin(pitch);
      boom.rotation.z=T.MathUtils.lerp(.046,pitch,s.lift);boom.position.set(T.MathUtils.lerp(base-.40,base,s.lift),y,0);
      for(const {rail,sign} of rails)rail.rotation.x=-sign*(1-s.rails)*1.10;
      const pinX=boom.position.x+3.48*Math.cos(boom.rotation.z),pinY=y+3.48*Math.sin(boom.rotation.z)-.11;
      ram.rotation.z=Math.atan2(pinY-ram.position.y,pinX-ram.position.x);
      piston.position.x=Math.hypot(pinY-ram.position.y,pinX-ram.position.x);
      if(s.lift>.995&&state.baggageDirection&&!state.paused)cycle=(cycle+dt*state.baggageDirection*.74+9)%9;
      bags.forEach((bag,i)=>{const x=(cycle+i*1.8)%9-.8;
        bag.visible=s.lift>.995&&x>0&&x<6.85&&!!state.baggageDirection;
        bag.position.set(x,.185-Math.max(0,x-6)*Math.tan(pitch),0);bag.rotation.z=x>6?-pitch:0;
      });
    }};
}

export function boardingStairs(p){
  const wheels=chassis(p,1.43,1.68,.355,.195),b=fitting(p,'passenger stair chassis');
  box(b,0,.45,0,4.95,.26,1.72,steel);box(b,0,.66,0,4.68,.22,1.80,white);
  bumper(b,-2.42,.45,1.81);bumper(b,2.41,.45,1.80);
  lowerCab(b,.99,-.47,.76,1.02);
  for(const s of [-1,1]){
    box(b,-1.32,.85,s*.77,1.22,.26,.27,white);
    for(let i=0;i<8;i++)box(b,-1.78+i*.124,.85,s*.913,.063,.13,.02,steel);
  }
  const chassisBody=b.build(),feet=[];
  for(const x of [-1.82,1.83])for(const sign of [-1,1]){
    const brace=fitting(p,'jack housing');pin(brace,[x,.46,sign*.79],[x,.37,sign*.99],.086,steel);brace.build();
    const foot=node(p,'hydraulic stabilizer'),f=fitting(foot,'shaft and ground pad');
    pin(f,[0,.02,0],[0,.46,0],.047,silver);pin(f,[0,0,0],[0,.048,0],.14,black);f.build();foot.position.set(x,0,sign*1.0);feet.push(foot);
  }
  const span=4.72,nose=.68,baseY=.39,stair=node(p,'inclined stair flight'),platform=node(p,'level boarding bridge');
  const f=fitting(stair,'sheeted stringers and handrails');
  for(const sign of [-1,1]){
    const z=sign*.61,guardEnd=sign<0?span-.88:span;
    const top=sign<0?[[span,0],[guardEnd+.09,0],[guardEnd,.64]]:[[span,.64]];
    profile(f,[[0,-.12],[span,-.12],...top,[.24,.64],[0,.54]],z,.061,white);
    box(f,guardEnd*.49,.49,z+sign*.032,guardEnd*.94,.063,.009,blue);
    pin(f,[.10,.70,z],[guardEnd,.70,z],.033,silver);
  }f.build();
  const treadSource=new T.Group(),tf=fitting(treadSource,'level tread and anti-slip nosing');
  box(tf,0,0,0,.39,.072,1.18,silver);for(const dx of [-.14,-.10,-.06])box(tf,dx,.037,0,.017,.008,1.13,black);
  box(tf,.170,-.081,0,.036,.122,1.15,0xc2cbd0);const tread=tf.build();
  const steps=new T.InstancedMesh(tread.geometry,tread.material,15);steps.name='fifteen aluminium nonslip treads';p.add(steps);
  const stepMatrix=new T.Matrix4();
  const deck=fitting(platform,'boarding platform and rubber approach edge');
  // The tapered docking tongue fits within the clear door width. Full-width
  // square corners would touch the forward hinge side on the curved fuselage.
  const tongue=[[0,-.62],[.31,-.62],[nose,-.385],[nose,.385],[.31,.62],[0,.62]];
  const edgeAt=y=>tongue.map(([x,z])=>V(x,y,z));
  const top=edgeAt(.004),underside=edgeAt(-.074);const skin=new T.Shape(tongue.map(([x,z])=>new T.Vector2(x,-z)));
  const sheet=new T.ExtrudeGeometry(skin,{depth:.078,bevelEnabled:false});sheet.rotateX(-Math.PI/2);sheet.translate(0,-.074,0);deck.add(sheet,steel);
  deck.skin([[top[2],top[3]],[underside[2],underside[3]]],black);
  // Rails finish before the bumper, leaving room for the passenger door sweep.
  for(const sign of [1]){const z=sign*.61;box(deck,.08,.27,z,.18,.57,.054,white);
    pin(deck,[.03,.68,z],[.18,.68,z],.025);pin(deck,[.18,.68,z],[.24,.58,z],.025);}
  deck.build();
  const tip=at(platform,nose,.005,0);
  return {chassis:chassisBody,wheels,beacon:beacon(p,1.30,1.71,-.53),axle:2.86,tip,feet,
    update(s,dt,state,dock){
      const pitch=Math.asin((dock.y-.005-baseY)/span),a=T.MathUtils.lerp(.32,pitch,s.lift);
      const deployed=dock.x-nose-span*Math.cos(pitch),base=T.MathUtils.lerp(deployed-1.03,deployed,s.lift);
      stair.position.set(base,baseY,0);stair.rotation.z=a;platform.position.set(base+span*Math.cos(a),baseY+span*Math.sin(a),0);
      for(let i=0;i<15;i++){let d=span*(i+.35)/15;stepMatrix.makeTranslation(base+d*Math.cos(a),baseY+d*Math.sin(a),0);steps.setMatrixAt(i,stepMatrix);}
      steps.instanceMatrix.needsUpdate=true;steps.computeBoundingSphere();
      for(const foot of feet)foot.position.y=.31*(1-s.legs);
    }};
}

export function fuelSafety(group){
  const b=fitting(group,'fuel exclusion cones and reflective stripes'),cone=(x,z,y)=>{
    box(b,x,y+.039,z,.40,.078,.40,black);
    pin(b,[x,y+.06,z],[x,y+.23,z],.145,0xf06523,.110);pin(b,[x,y+.23,z],[x,y+.33,z],.110,white,.089);
    pin(b,[x,y+.33,z],[x,y+.51,z],.089,0xf06523,.052);pin(b,[x,y+.51,z],[x,y+.59,z],.052,white,.035);
    pin(b,[x,y+.59,z],[x,y+.65,z],.035,0xf06523,.021);
  };return {cone,build:()=>b.build()};
}
