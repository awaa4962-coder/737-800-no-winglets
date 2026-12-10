import * as T from 'three';
import {batchStatic,footprint} from './landing-gear.js';
import {travel} from './motion.js';
import {pbr} from './pbr-materials.js';

const v=(x,y,z)=>new T.Vector3(x,y,z);
const up=v(0,1,0);
const groundY=x=>694.75+(x-707)*(694.75-704.8)/(707-93)-.003/.0254;
function group(parent,name,inspectId){
  const o=new T.Group();o.name=name;if(inspectId)o.userData.inspectId=inspectId;parent.add(o);return o;
}
function mesh(owner,geometry,material,position){
  const o=new T.Mesh(geometry,material);owner.add(o);if(position)o.position.copy(position);return o;
}
function rod(owner,a,b,r1,r2,finish,n=12){
  const d=b.clone().sub(a);
  const o=mesh(owner,new T.CylinderGeometry(r2,r1,d.length(),n),finish,a.clone().lerp(b,.5));
  o.quaternion.setFromUnitVectors(up,d.normalize());return o;
}
function loop(owner,points,r,finish){
  const curve=new T.CatmullRomCurve3(points);
  return mesh(owner,new T.TubeGeometry(curve,24,r,6,false),finish);
}
let streamerFinish;
const wind={value:0};
function printedCanvas(){
  if(streamerFinish)return streamerFinish;
  const c=document.createElement('canvas');c.width=512;c.height=100;
  const ctx=c.getContext('2d');
  ctx.fillStyle=ctx.createPattern(pbr('canvas').map.image,'repeat');ctx.fillRect(0,0,c.width,c.height);
  ctx.globalCompositeOperation='multiply';ctx.fillStyle='#c72934';ctx.fillRect(0,0,c.width,c.height);
  ctx.globalCompositeOperation='source-over';
  ctx.strokeStyle='#e7ca9f';ctx.lineWidth=1.9;ctx.setLineDash([5,3]);
  ctx.strokeRect(4,6,504,88);ctx.strokeRect(7,10,498,80);ctx.setLineDash([]);
  ctx.save();ctx.translate(284,53);ctx.scale(.8,1);
  ctx.font='bold 53px Arial, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle='#fff3da';ctx.fillText('REMOVE BEFORE FLIGHT',0,0,540);ctx.restore();
  ctx.globalCompositeOperation='destination-out';ctx.beginPath();ctx.arc(27,50,9,0,2*Math.PI);ctx.fill();
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  streamerFinish=pbr('canvas').clone();streamerFinish.name='Printed woven flight streamer';
  streamerFinish.side=T.FrontSide;streamerFinish.map=map;streamerFinish.color.setHex(0xffffff);streamerFinish.alphaTest=.35;
  streamerFinish.userData.uWindTime=wind;
  streamerFinish.onBeforeCompile=shader=>{
    shader.uniforms.uWindTime=wind;
    shader.vertexShader='uniform float uWindTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nfloat tip=smoothstep(0.06,1.0,uv.x); transformed.z+=tip*(0.69*sin(2.3*uWindTime+4.0*uv.x)+0.24*sin(3.7*uWindTime-5.0*uv.x));transformed.x+=tip*0.27*sin(1.8*uWindTime+2.7*uv.x);');
  };
  return streamerFinish;
}
function streamer(parent,origin,length,sign){
  const owner=group(parent,'rff-streamer');
  const point=(w,t)=>origin.clone().add(v((.5-w)*2.9+.74*Math.sin(t*3.6),-t*length,
    sign*(.48+t*2.2+Math.sin(t*7.3)*.42)+(.5-w)*.24*Math.sin(t*5)));
  parent.updateWorldMatrix(true,false);
  const mirrored=parent.matrixWorld.determinant()<0;
  for(const face of ['front','back']){
    const back=face==='back',position=[],uv=[],index=[];
    for(let j=0;j<=16;j++)for(let i=0;i<=2;i++){
      const w=i/2,t=j/16,p=point(w,t);p.z+=back?-.012:.012;
      position.push(...p.toArray());uv.push(t,(back!==mirrored)?w:1-w);
      if(!i||!j)continue;
      const d=j*3+i,a=d-4,b=d-3,e=d-1;
      if(back)index.push(a,d,b,a,e,d);else index.push(a,b,d,a,d,e);
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(position,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(index);g.computeVertexNormals();
    const o=mesh(owner,g,printedCanvas());o.name='rff-'+face;o.userData.ribbonFace=face;
  }
  const eye=point(.5,27/512);
  mesh(owner,new T.TorusGeometry(.34,.12,7,20),pbr('brushed'),eye);
  return owner;
}
function pin(parent,id,point,sign){
  const o=group(parent,id,id);o.position.copy(point);
  o.userData.travelOffset=[0,0,sign*6.3];
  const z=val=>v(0,0,sign*val);
  rod(o,z(-2.7),z(2.9),.27,.31,pbr('chrome'),16);
  rod(o,z(-2.94),z(-2.7),.15,.27,pbr('chrome'));
  for(const x of [-.24,.24])mesh(o,new T.SphereGeometry(.13,8,6),pbr('chrome'),v(x,0,-2.12*sign));
  rod(o,z(1.2),z(2.0),.45,.45,pbr('red'));
  rod(o,z(2.0),z(3.4),.50,.50,pbr('brushed'),18);
  for(let i=0;i<5;i++)rod(o,z(2.16+i*.23),z(2.24+i*.23),.52,.52,pbr('black'),18);
  const ring=mesh(o,new T.TorusGeometry(1.25,.17,8,30),pbr('chrome'),z(3.75));ring.rotation.y=.68;
  for(let i=0;i<7;i++){
    const a=(.18+i*.10)*Math.PI,grip=mesh(o,new T.TorusGeometry(.185,.037,5,9),pbr('brushed'));
    grip.position.set(1.25*Math.cos(a)*Math.cos(.68),1.25*Math.sin(a),3.75*sign-1.25*Math.cos(a)*Math.sin(.68));
    grip.quaternion.setFromUnitVectors(v(0,0,1),v(-Math.sin(a)*Math.cos(.68),Math.cos(a),Math.sin(a)*Math.sin(.68)).normalize());
  }
  const attach=z(3.75).add(v(0,-1.12,0));
  streamer(o,attach,lengthForPin(id),sign);
  batchStatic(o);return o;
}
function lengthForPin(id){return id==='steering-bypass-pin'?14.5:16;}
function pitotCover(probe){
  const sign=probe.userData.side,o=group(probe,'pitot-cover','pitot-cover');
  o.userData.travelOffset=[-sign*8.5,0,.4];
  const axis=t=>v(sign*(-5.55+6.16*t),0,5.19-.28*t);
  rod(o,axis(0),axis(1),.68,.87,pbr('orange-canvas'),20);
  mesh(o,new T.SphereGeometry(.69,16,10),pbr('orange-canvas'),axis(.02));
  rod(o,axis(.12),axis(.23),.72,.75,pbr('black-web'),18);
  rod(o,axis(.81),axis(.95),.89,.92,pbr('black-web'),18);
  rod(o,axis(.96),axis(1),.92,.94,pbr('brushed'),20);
  rod(o,v(.46*sign,0,5.01),v(.47*sign,0,4.09),.86,.90,pbr('orange-canvas'));
  loop(o,[axis(.16),axis(.17).add(v(0,-.86,.25*sign)),axis(.31).add(v(0,-1.34,.36*sign)),axis(.39).add(v(0,-.52,0))],.14,pbr('black-web'));
  streamer(o,axis(.32).add(v(0,-1.00,0)),12.5,sign);
  batchStatic(o);return o;
}
function chocks(parent){
  const out=group(parent,'wheel-chocks','wheel-chocks');
  for(const [spec,side] of [[footprint.nose,0],[footprint.main,-1],[footprint.main,1]]){
    for(const f of [-1,1]){
      const x=spec.x+f*spec.diameter*.425,w=side===0?24:15,z=side*(spec.track+spec.spacing)/2;
      const chock=group(out,'rubber-wheel-chock');chock.position.set(x,groundY(x),z);
      chock.userData.travelOffset=[f*13,groundY(x+f*13)-groundY(x),0];
      chock.userData.dynamicTransform=true;
      chock.rotation.z=Math.atan2(-10.05,614);
      const shape=new T.Shape();shape.moveTo(-4.35*f,.18);shape.lineTo(4.65*f,.18);shape.lineTo(4.46*f,4.85);
      shape.quadraticCurveTo(4.30*f,5.45,3.5*f,5.40);shape.lineTo(1.1*f,5.0);shape.closePath();
      const body=mesh(chock,new T.ExtrudeGeometry(shape,{depth:w,bevelThickness:.12,bevelSize:.12,bevelSegments:1}),pbr('yellow-rubber'),v(0,0,-w/2));
      // ExtrudeGeometry's side atlas is in object units. Tile in inches.
      const uv=body.geometry.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/5,uv.getY(i)/5);
      for(let j=0;j<5;j++){
        const t=(j+.5)/5,rx=f*(-4.35+5.45*t),ry=.18+4.82*t;
        const rib=mesh(chock,new T.BoxGeometry(.42,.23,w*.95),pbr('rubber'),v(rx,ry+.07,0));
        rib.rotation.z=f*.73;
      }
      for(const n of [-1,1]){
        const zz=n*w*.23;
        rod(chock,v(f*4.47,2.8,zz),v(f*4.78,2.8,zz),.58,.58,pbr('black'),12);
      }
      loop(chock,[v(f*4.62,2.8,-w*.23),v(f*6.10,2.65,-w*.21),v(f*7.9,1.55,-w*.10),v(f*7.9,1.55,w*.10),v(f*6.1,2.65,w*.21),v(f*4.62,2.8,w*.23)],.27,pbr('black-web'));
      batchStatic(chock);
    }
  }
  return out;
}
let conePlastic;
function cones(parent){
  const out=group(parent,'safety-cones','safety-cones');
  if(!conePlastic){
    conePlastic=pbr('red').clone();conePlastic.name='Safety cone molded orange polymer';conePlastic.color.setHex(0xff652c);
    conePlastic.metalness=.035;conePlastic.roughness=.54;conePlastic.userData.skyReflection=false;
  }
  for(const [x,z] of [[455,-244],[455,244],[941,-694],[941,694]]){
    const y=groundY(x),center=v(x,y+.63,z);
    mesh(out,new T.CylinderGeometry(8.25,8.55,1.23,8),pbr('rubber'),center);
    mesh(out,new T.CylinderGeometry(6.05,6.9,.70,28),pbr('rubber'),v(x,y+1.47,z));
    const radius=h=>5.28-(h-1.5)*.211;
    for(const [a,b,mat] of [[1.7,8.1,conePlastic],[8.1,12.2,pbr('silver-band')],[12.2,16.0,conePlastic],[16.0,18.85,pbr('silver-band')],[18.85,22,conePlastic]]){
      mesh(out,new T.CylinderGeometry(radius(b),radius(a),b-a,28,1,true),mat,v(x,y+(a+b)/2,z));
    }
    const lip=mesh(out,new T.TorusGeometry(radius(22)-.08,.13,6,24),conePlastic,v(x,y+22,z));lip.rotation.x=Math.PI/2;
  }
  out.userData.travelOffset=[0,7.5,0];batchStatic(out);return out;
}
export function buildGroundGearProps(root,onBuild){
  const probes=[],legs=[];
  root.traverse(node=>{
    if(node.userData.inspectId==='pitot-probe')probes.push(node);
    if(node.userData.part==='gear')legs.push(node.children[0]);
  });
  const ground=group(root,'training-ground-equipment');
  const channels=new Map();
  const cache={chock:null,cone:null,covers:[],downlocks:[],bypass:null,ensure,set,advance,get windTime(){return wind.value;}};
  function set(node,on,instant){
    const item=channels.get(node);if(!item)return;
    item.motion.set(Number(on),instant);place(node,item);
  }
  function place(owner,{motion,parts}){
    const p=motion.value;owner.visible=p>0;
    owner.userData.installFraction=p;
    for(const {node,origin,offset} of parts)node.position.copy(origin).addScaledVector(offset,1-p);
  }
  function advance(dt,instant,presentation=true){
    let changed=false,active=false,flags=false;
    for(const [owner,item] of channels){
      if(item.motion.step(dt,instant)){place(owner,item);changed=true;}
      active||=item.motion.moving;
      flags||=owner.visible&&item.streamer;
    }
    if(presentation&&flags&&!instant&&dt>0){wind.value=(wind.value+Math.min(1/30,dt))%3600;}
    else if(instant)wind.value=0;
    return {changed,active,wind:presentation&&flags&&!instant};
  }
  function register(node){
    node.visible=false;node.userData.dynamicTransform=true;
    const moving=node.name==='wheel-chocks'?node.children:[node];
    const parts=moving.map(part=>({node:part,origin:part.position.clone(),offset:new T.Vector3(...part.userData.travelOffset)}));
    const item={motion:travel(0,.40),parts,streamer:!!node.getObjectByName('rff-streamer')};
    channels.set(node,item);place(node,item);onBuild(node);return node;
  }
  function ensure(id){
    switch(id){
      case 'wheel-chocks': cache.chock??=register(chocks(ground));break;
      case 'safety-cones': cache.cone??=register(cones(ground));break;
      case 'pitot-cover':
        if(!cache.covers.length)cache.covers=probes.map(probe=>register(pitotCover(probe)));
        break;
      case 'downlock-pin':
        if(!cache.downlocks.length)for(const leg of legs){
          const nose=Math.abs(leg.position.z)<.1;
          cache.downlocks.push(register(pin(leg,id,nose?v(6.8,40.8,2.55):v(-10,45,-19.5),nose?1:-1)));
        }
        break;
      case 'steering-bypass-pin': {
        const nose=legs.find(leg=>Math.abs(leg.position.z)<.1);
        if(nose)cache.bypass??=register(pin(nose,id,v(-1,28.5,5.15),1));
        break;
      }
    }
  }
  return cache;
}
