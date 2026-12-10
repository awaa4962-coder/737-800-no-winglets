import * as T from 'three';

const bays=[
  {x:10,z:-21.5,length:7.9,width:3.6},
  {x:-20.6,z:-16.5,length:8,width:3},
  {x:-23.6,z:17,length:8,width:3.8}
];
const standX=-15.63;
const V=(x,y,z)=>new T.Vector3(x,y,z);
const color=value=>new T.Color(value);

// Tileable poured slabs. Joint spacing in metres stays fixed as the camera moves.
function concrete(){
  const size=768,slab=size/4,c=document.createElement('canvas');c.width=c.height=size;
  const ctx=c.getContext('2d'),pixels=ctx.createImageData(size,size);
  let seed=208;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const shade=Array.from({length:16},()=>Math.floor(random()*11)-5);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const sx=x%slab,sy=y%slab,joint=Math.min(sx,sy,slab-sx,slab-sy);
    const grain=7*(random()-.5),base=185+shade[(y/slab|0)*4+(x/slab|0)]+grain+
      1.8*Math.sin(x*Math.PI/96)*Math.cos(y*Math.PI/64);
    const v=base-(joint<.5?49:joint<1.6?19:joint<3?4:0),i=(y*size+x)*4;
    pixels.data.set([v+3,v+2,v,255],i);
  }
  ctx.putImageData(pixels,0,0);
  // Scattered aggregate and sealed hairline repairs, much finer than expansion joints.
  for(let i=0;i<4300;i++){
    ctx.fillStyle=i%3?'rgba(64,61,58,.09)':'rgba(244,240,226,.20)';
    ctx.fillRect(random()*size,random()*size,.4+random()*1.5,.45+random()*.9);
  }
  ctx.strokeStyle='rgba(76,72,69,.24)';ctx.lineWidth=.6;
  for(let i=0;i<11;i++){
    let x=Math.floor(random()*4)*slab,y=random()*size;ctx.beginPath();ctx.moveTo(x,y);
    for(let j=0;j<8;j++){x+=random()*3.7;y+=random()*3.8-1.7;ctx.lineTo(x,y);}ctx.stroke();
  }
  const map=new T.CanvasTexture(c);map.wrapS=map.wrapT=T.RepeatWrapping;
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;return map;
}

function rampFloor(group,holes,groundY){
  const outline=new T.Shape();
  outline.moveTo(-105,-103);outline.lineTo(111,-103);outline.lineTo(111,103);outline.lineTo(-105,103);outline.closePath();
  for(const hole of holes){
    const path=new T.Path(),{x,z,width,length,radius}=hole;
    if(radius)path.absarc(x,-z,radius,0,Math.PI*2,true);
    else{
      const x0=x-width/2,x1=x+width/2,y0=-z-length/2,y1=-z+length/2;
      path.moveTo(x0,y0);path.lineTo(x0,y1);path.lineTo(x1,y1);path.lineTo(x1,y0);path.closePath();
    }
    outline.holes.push(path);
  }
  const g=new T.ShapeGeometry(outline,20),p=g.attributes.position,uv=g.attributes.uv;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),z=-p.getY(i);
    uv.setXY(i,x/22.8,z/22.8);p.setXYZ(i,x,groundY(x,z),z);
  }
  g.computeVertexNormals();
  const m=new T.Mesh(g,new T.MeshStandardMaterial({map:concrete(),metalness:0,roughness:.94}));
  m.name='apron-pavement-with-open-pits';m.receiveShadow=true;group.add(m);return m;
}

function paintMarkings(group,holes,groundY){
  const pos=[],rgb=[],indices=[];
  const yellow=0xe4ae36,white=0xece9dc,red=0xbb4542;
  function stripe(x1,z1,x2,z2,width,ink,lift=.009){
    const dx=x2-x1,dz=z2-z1,len=Math.hypot(dx,dz);if(!len)return;
    const ox=-dz/len*width/2,oz=dx/len*width/2,base=pos.length/3;
    const col=color(ink);
    for(const [x,z] of [[x1+ox,z1+oz],[x2+ox,z2+oz],[x2-ox,z2-oz],[x1-ox,z1-oz]]){
      pos.push(x,groundY(x,z)+lift,z);rgb.push(col.r,col.g,col.b);
    }
    indices.push(base,base+1,base+2,base,base+2,base+3);
  }
  function loop(points,width,ink,lift){
    points.forEach(([x,z],i)=>{const b=points[(i+1)%points.length];stripe(x,z,...b,width,ink,lift);});
  }
  function rect(x,z,l,w,t,ink){
    loop([[x-l/2,z-w/2],[x+l/2,z-w/2],[x+l/2,z+w/2],[x-l/2,z+w/2]],t,ink);
  }
  // Close twin mains leave intermittent parallel rubber traces on the lead-in.
  for(const sign of [-1,1])for(const off of [-.34,.34]){
    const z=sign*2.86+off;
    for(let i=0;i<12;i++){const x=3.8+i*2.21;
      stripe(x,z+.024*Math.sin(i),x+1.1+.18*Math.cos(i*.6),z,.12+(i%3)*.025,0xa8a6a1,.002);
    }
  }
  // The lead-in crosses the PCA access well. Paint stops at the embedded
  // frame: it cannot float across the opening when the lid is lifted.
  const leadWidth=.22,frameLip=.022;
  let leadStart=standX;
  for(const hole of [...holes].sort((a,b)=>a.x-b.x)){
    const hx=hole.width/2||hole.radius,hz=hole.length/2||hole.radius;
    if(Math.abs(hole.z)>hz+leadWidth/2||hole.x+hx<standX||hole.x-hx>58)continue;
    if(hole.x-hx-frameLip>leadStart)stripe(leadStart,0,hole.x-hx-frameLip,0,leadWidth,yellow);
    leadStart=Math.max(leadStart,hole.x+hx+frameLip);
  }
  if(leadStart<58)stripe(leadStart,0,58,0,leadWidth,yellow);
  stripe(standX,-1.25,standX,1.25,.22,yellow);
  for(const sign of [-1,1]){
    const edge=[[-29,sign*6.8],[-24.5,sign*12.7],[-16.4,sign*12.7],[-5,sign*18.6],[6.2,sign*19.7],[20.8,sign*12.3],[26.8,sign*7.9]];
    for(let i=1;i<edge.length;i++){
      const [x,z]=edge[i-1],[u,v]=edge[i];stripe(x,z,u,v,.24,red);
      stripe(x,z+sign*.21,u,v+sign*.21,.085,white);
    }
  }
  for(const b of bays){
    const {x,z,length:l,width:w}=b,rad=.1;
    rect(x,z,l,w,rad,white);
    for(let a=-l/2-w;a<l/2;a+=1.28){
      const lo=Math.max(0,-l/2-a),hi=Math.min(w,l/2-a);
      if(hi>lo)stripe(x+a+lo,z-w/2+lo,x+a+hi,z-w/2+hi,.085,white);
    }
  }
  for(const id of ['fuel','power','pca','water']){
    const pits=holes.filter(p=>p.id===id);if(!pits.length)continue;
    const minX=Math.min(...pits.map(p=>p.x-(p.radius||p.width/2))),maxX=Math.max(...pits.map(p=>p.x+(p.radius||p.width/2)));
    const minZ=Math.min(...pits.map(p=>p.z-(p.radius||p.length/2))),maxZ=Math.max(...pits.map(p=>p.z+(p.radius||p.length/2)));
    rect((minX+maxX)/2,(minZ+maxZ)/2,maxX-minX+.35,maxZ-minZ+.35,.075,
      {fuel:red,power:yellow,pca:0x49988b,water:0x73add1}[id]);
  }
  for(const sign of [-1,1]){
    stripe(-39,sign*24,46,sign*24,.13,white);
    for(let x=-37;x<46;x+=5.3)stripe(x,sign*27.2,x+2.7,sign*27.2,.13,white);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));g.setIndex(indices);g.computeVertexNormals();
  const m=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.91}));
  m.name='stand-centreline-stop-equipment-clearance-and-bays';group.add(m);
  const atlas=document.createElement('canvas');atlas.width=512;atlas.height=256;
  const ctx=atlas.getContext('2d');ctx.fillStyle='#efd16a';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='bold 111px Arial';ctx.fillText('208',256,65);ctx.font='bold 89px Arial';ctx.fillText('B738',256,196);
  const tex=new T.CanvasTexture(atlas);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
  const stamps=new T.BufferGeometry(),xy=[],coords=[],idx=[];
  for(const [x,z,w,h,v] of [[standX-4.7,0,4.7,2.0,1],[standX-.48,-2.22,2.08,.81,.5]]){
    const base=xy.length/3;
    for(const [a,b,u,t] of [[-1,-1,0,v-.5],[1,-1,1,v-.5],[1,1,1,v],[-1,1,0,v]]){
      const px=x-b*h/2,pz=z-a*w/2;xy.push(px,groundY(px,pz)+.012,pz);coords.push(u,t);
    }
    idx.push(base,base+1,base+2,base,base+2,base+3);
  }
  stamps.setAttribute('position',new T.Float32BufferAttribute(xy,3));stamps.setAttribute('uv',new T.Float32BufferAttribute(coords,2));
  stamps.setIndex(idx);stamps.computeVertexNormals();
  const legends=new T.Mesh(stamps,new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,side:T.DoubleSide}));
  legends.name='stand-208-B738-pavement-designators';group.add(legends);
}

// Each material family uses one instanced draw, including repeated mullions and apron masts.
function perimeter(group,groundY){
  const solids=[],glazing=[],luminaires=[];
  const box=(list,x,y,z,w,h,d,ink)=>list.push({x,y,z,w,h,d,ink});
  const y=groundY(-52,0),steel=0x9da9b0;
  box(solids,-56,y+3.25,0,9.5,6.5,101,0x84939b);
  box(solids,-55,y+7.2,0,12,1.15,104,0xbbc3c5);
  box(solids,-55,y+7.93,0,12.7,.34,105,0xa6afb1);
  box(solids,-50.5,y+2.72,0,1.65,.28,103,steel);
  const shades=[0x507482,0x608394,0x688c9a,0x577d8b,0x66818a];
  for(let i=-21;i<=21;i++){
    const z=i*2.32;box(solids,-50.96,y+4.68,z,.2,3.62,.105,0x485763);
    for(let j=0;j<2;j++)box(glazing,-51.12,y+3.60+j*1.77,z+.11,.13,1.66,2.16,shades[(Math.abs(i*7+j*3))%shades.length]);
    if(i%4===0)box(solids,-50.58,y+1.26,z,.74,2.48,.61,0xa9b3b6);
    if(i%6===0){
      box(solids,-50.9,y+1.23,z+1.55,.54,2.3,2.7,0x53616b);
      box(solids,-50.5,y+2.34,z+1.55,.83,.19,3.1,steel);
    }
  }
  box(solids,-50.98,y+4.49,0,.18,.09,101,0x76848b);
  box(solids,-50.95,y+5.89,0,.19,.15,101,0x8c999f);
  const floodPositions=[[-38,-25],[-36,24],[19,-38],[27,33],[-40,-57],[-42,55]];
  for(const [x,z] of floodPositions){
    const floor=groundY(x,z),s=x<0?1:-1;
    box(solids,x,floor+.23,z,.89,.46,.89,0xb9b7a8);
    box(solids,x,floor+6.55,z,.23,12.5,.23,0x8b989e);
    box(solids,x+s*.21,floor+12.82,z,.63,.2,2.19,0x626f76);
    for(let k=-1;k<=1;k++){
      box(solids,x+s*.39,floor+12.79,z+k*.78,.77,.27,.62,0x47545a);
      box(luminaires,x+s*.48,floor+12.646,z+k*.78,.72,.03,.52,0xffedc1);
    }
  }
  function batch(name,list,mat){
    const mesh=new T.InstancedMesh(new T.BoxGeometry(),mat,list.length),o=new T.Object3D();
    for(let i=0;i<list.length;i++){
      const {x,y,z,w,h,d,ink}=list[i];o.position.set(x,y,z);o.scale.set(w,h,d);o.updateMatrix();
      mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,color(ink));
    }mesh.name=name;mesh.computeBoundingSphere();group.add(mesh);return mesh;
  }
  batch('terminal-frame-curtain-wall-mullions-and-apron-masts',solids,new T.MeshStandardMaterial({roughness:.70,metalness:.16}));
  const glass=new T.MeshStandardMaterial({metalness:.29,roughness:.37,emissive:0xc29156,emissiveIntensity:0});
  batch('terminal-glass-curtain-wall',glazing,glass);
  const floods=new T.MeshStandardMaterial({emissive:0xffe1a0,emissiveIntensity:.02,roughness:.55});
  batch('apron-mast-floodlight-lenses',luminaires,floods);
  // The two stands nearest the nose actually light the aircraft and concrete.
  // Distant banks use their emissive lens geometry without extra lighting passes.
  const nearFloods=floodPositions.slice(0,2).map(([x,z])=>{
    const lamp=new T.SpotLight(0xffe3bb,0,65,.49,.72,2);
    lamp.position.set(x+.5,groundY(x,z)+12.64,z);
    lamp.target.position.set(-19,groundY(-19,0),z*.49);lamp.visible=false;
    group.add(lamp,lamp.target);return lamp;
  });
  return {glass,floods,nearFloods,mastCount:floodPositions.length};
}

function apronSky(group){
  const material=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:{
    zenith:{value:color(0x79a4c8)},horizon:{value:color(0xd7e1df)},sunTint:{value:color(0xf6eee0)},dusk:{value:0}
  },vertexShader:`varying vec3 worldRay;
    void main(){worldRay=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec3 worldRay;uniform vec3 zenith,horizon,sunTint;uniform float dusk;
    void main(){vec3 d=normalize(worldRay);
    float h=smoothstep(-.03,.82,d.y);
    float glow=pow(max(0.,dot(d,normalize(vec3(-.85,.045,.51)))),7.)*(1.-smoothstep(.05,.45,d.y));
    gl_FragColor=vec4(mix(mix(horizon,zenith,h),sunTint,glow*(.15+.59*dusk)),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }`});
  const sky=new T.Mesh(new T.SphereGeometry(180,30,10),material);sky.name='apron-sky';sky.renderOrder=-100;group.add(sky);
  return material;
}

// Small optics become sub-pixel at the stand overview. Draw occluded lens
// glare from the actual lamp positions and powered lens intensities in one draw.
function signalGlare(parent,root,vehicles){
  const lamps=[];
  for(const group of [root,vehicles.root])group.traverse(o=>{
    if(['wingtip-navigation','dorsal-beacon','ventral-beacon','amber rotating beacon'].includes(o.name))lamps.push(o);
  });
  const geom=new T.BufferGeometry(),positions=new T.Float32BufferAttribute(lamps.length*3,3).setUsage(T.DynamicDrawUsage);
  const ink=new T.Float32BufferAttribute(lamps.length*3,3),strength=new T.Float32BufferAttribute(lamps.length,1).setUsage(T.DynamicDrawUsage);
  lamps.forEach((o,i)=>{const c=o.material.emissive;ink.setXYZ(i,c.r,c.g,c.b);});
  geom.setAttribute('position',positions);geom.setAttribute('ink',ink);geom.setAttribute('strength',strength);
  const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`attribute vec3 ink;attribute float strength;varying vec3 tint;varying float light;
      void main(){vec4 p=modelViewMatrix*vec4(position,1.);p.z+=min(.10,-p.z*.01);
        gl_Position=projectionMatrix*p;gl_PointSize=clamp(4.+100./max(1.,-p.z),5.,17.);
        tint=ink;light=strength;}`,
    fragmentShader:`varying vec3 tint;varying float light;void main(){
      float r=length(gl_PointCoord-.5)*2.;if(r>=1.)discard;
      gl_FragColor=vec4(tint,light*exp(-5.*r*r)*(1.-r));
      #include <colorspace_fragment>
    }`});
  const points=new T.Points(geom,mat),p=new T.Vector3();
  points.name='apron-signal-glare';points.frustumCulled=false;points.visible=false;points.renderOrder=8;parent.add(points);
  return {update(on){
    points.visible=on;if(!on)return;
    lamps.forEach((o,i)=>{
      o.getWorldPosition(p);positions.setXYZ(i,p.x,p.y,p.z);
      strength.setX(i,Math.min(1,o.material.emissiveIntensity*.43));
    });
    positions.needsUpdate=strength.needsUpdate=true;
  },dispose(){points.removeFromParent();geom.dispose();mat.dispose();}};
}

export function createApronScene({group,app,groundY,ports},vehicles){
  const branch=new T.Group();branch.name='airport-stand-208';group.add(branch);branch.visible=false;
  const holes=ports.pitHoles,pavement=rampFloor(branch,holes,groundY);
  paintMarkings(branch,holes,groundY);
  const fixtures=perimeter(branch,groundY),sky=apronSky(branch);
  const {scene,root}=app;
  const glare=signalGlare(branch,root,vehicles);
  const existingLights=scene.children.filter(l=>l.isHemisphereLight||l.isDirectionalLight&&l.visible);
  const tailOptic=root.getObjectByName('tail-position-strobe');
  const mutable=new Map(),initialLighting=[];
  let active=false,dusk=false,powered=false,previousBackground,previousFog,previousEnvironmentIntensity,previousLights;
  let fresh=true;
  const haze=new T.Fog(0xc8d3d7,50,176);
  function remember(mat){
    if(!mutable.has(mat))mutable.set(mat,{color:mat.emissive.clone(),intensity:mat.emissiveIntensity});
  }
  function illuminate(obj){
    if(!obj.isMesh||!obj.material?.emissive)return;
    const m=obj.material,n=obj.name;
    if(n==='cabin-window-panes'||n==='recessed-cargo-lamp-diffusers'||n==='cabin-light-strip'||n==='wingtip-navigation'){
      remember(m);const base=mutable.get(m),on=dusk||powered;
      if(!on){m.emissive.copy(base.color);m.emissiveIntensity=base.intensity;return;}
      if(n==='cabin-window-panes'){m.emissive.setHex(0xf0c899);m.emissiveIntensity=dusk?1.05:.20;}
      else if(n==='wingtip-navigation'){m.emissive.copy(base.color);m.emissiveIntensity=dusk?3.4:2.6;}
      else {m.emissive.setHex(0xffe1ad);m.emissiveIntensity=1.72;}
    }
  }
  // Newly opened cargo and passenger interiors go through the existing lazy-build subscriptions.
  // The returned registration is process-local and the callback is inert outside this environment.
  const unbind=app.panels.onBuild(node=>{if(active&&(dusk||powered))node.traverse(illuminate);});
  function lighting(){
    scene.background=haze.color;scene.fog=haze;haze.color.setHex(dusk?0x354253:0xc5d6df);
    const u=sky.uniforms;u.zenith.value.setHex(dusk?0x192a4c:0x79a4c8);
    u.horizon.value.setHex(dusk?0x62647a:0xd7e1df);u.sunTint.value.setHex(dusk?0xbd816c:0xf6eee0);u.dusk.value=Number(dusk);
    scene.environmentIntensity=dusk?.13:.75;
    pavement.material.color.setHex(dusk?0x9ba6b7:0xffffff);
    for(const [i,s] of initialLighting.entries()){
      const l=s.light;l.color.copy(s.color);l.intensity=s.intensity;
      if(l.isHemisphereLight){l.color.setHex(dusk?0x99b2df:0xe4f0fc);l.groundColor.setHex(dusk?0x44485a:0xa7a5a0);l.intensity=dusk?.22:.84;}
      else if(l.castShadow){l.color.setHex(dusk?0xffbc85:0xfff4e2);l.position.set(-37,dusk?10:44,20);l.intensity=dusk?.32:1.72;}
      else{l.color.setHex(dusk?(i%2?0xe4c9a7:0x96b7eb):0xdaeafa);l.intensity=dusk?.12:.42;}
    }
    app.renderer.shadowMap.needsUpdate=true;
    fixtures.glass.emissiveIntensity=dusk?.20:0;fixtures.floods.emissiveIntensity=dusk?4.6:.02;
    for(const lamp of fixtures.nearFloods){lamp.visible=dusk;lamp.intensity=dusk?2200:0;}
    if(tailOptic)tailOptic.userData.apronPositionLight=!!(dusk||powered);
    app.maintenance.state.lights=!!(dusk||powered||previousLights);
    app.maintenance.tick(0,matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.traverse(illuminate);
  }
  function setActive(on){
    if(on===active)return;
    active=on;branch.visible=on;
    if(on){
      previousBackground=scene.background;previousFog=scene.fog;previousEnvironmentIntensity=scene.environmentIntensity;
      previousLights=app.maintenance.state.lights;initialLighting.length=0;
      for(const l of existingLights)initialLighting.push({light:l,color:l.color.clone(),ground:l.groundColor?.clone(),intensity:l.intensity,position:l.position.clone()});
      fresh=true;
    }else{
      for(const [m,s] of mutable){m.emissive.copy(s.color);m.emissiveIntensity=s.intensity;}mutable.clear();
      for(const s of initialLighting){s.light.color.copy(s.color);s.light.intensity=s.intensity;s.light.position.copy(s.position);if(s.ground)s.light.groundColor.copy(s.ground);}
      if(tailOptic)delete tailOptic.userData.apronPositionLight;
      app.maintenance.state.lights=previousLights;app.maintenance.tick(0,true);
      scene.background=previousBackground;scene.fog=previousFog;scene.environmentIntensity=previousEnvironmentIntensity;
      app.renderer.shadowMap.needsUpdate=true;
    }
  }
  function update(state){
    if(!active)return;
    const external=!!state.connected?.power;
    if(fresh||dusk!==!!state.dusk||powered!==external){
      fresh=false;dusk=!!state.dusk;powered=external;lighting();
    }
    glare.update(dusk);
  }
  function diagnostics(){
    return {active,dusk,powered,holes:holes.length,masts:fixtures.mastCount,floodIntensity:fixtures.floods.emissiveIntensity,
      floodlightsOn:active?fixtures.nearFloods.filter(l=>l.visible).length:0,
      aircraftLights:app.maintenance.state.lights,cabinEmission:root.getObjectByName('cabin-window-panes')?.material.emissiveIntensity,
      waitBays:bays,groundMesh:pavement.name};
  }
  function dispose(){
    setActive(false);unbind();glare.dispose();branch.removeFromParent();const disposed=new Set();
    branch.traverse(o=>{if(!o.isMesh)return;o.geometry.dispose();
      if(!disposed.has(o.material)){disposed.add(o.material);o.material.map?.dispose();o.material.dispose();}
      if(o.isInstancedMesh)o.dispose();
    });
  }
  return {setActive,update,diagnostics,dispose};
}
