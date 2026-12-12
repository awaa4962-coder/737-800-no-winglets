import * as T from 'three';
import {pbr} from './surface-finishes.js';

export const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
export const arc=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n));
export const box=(f,p,w,h,d,color)=>f.add(new T.BoxGeometry(w,h,d).translate(p.x,p.y,p.z),color);
export function oval(f,p,rx,ry,rz,color){
  f.add(new T.SphereGeometry(1,12,7).scale(rx,ry,rz).translate(p.x,p.y,p.z),color);
}
export function path(f,points,r,color){
  for(let i=1;i<points.length;i++)f.pin(points[i-1],points[i],r,r,color);
}
export {rounded} from './door-window.js';
export const loop=pts=>[...pts,pts[0]];
export function band(f,outer,inner,color){f.skin([loop(outer),loop(inner)],color);}
export function fill(f,ring,centre,color){f.skin([loop(ring),ring.map(()=>centre).concat(centre)],color);}
export const vinyl=new T.MeshStandardMaterial({vertexColors:true,roughness:.77,side:T.DoubleSide});
export const lining=new T.MeshStandardMaterial({vertexColors:true,roughness:.59,metalness:.06,side:T.DoubleSide});
export const light=new T.MeshStandardMaterial({vertexColors:true,roughness:.52,emissive:0xffe1ad,emissiveIntensity:.46,side:T.DoubleSide});
function microtexture(woven){
  const dim=64,rgba=new Uint8Array(dim*dim*4);
  for(let j=0;j<dim;j++)for(let i=0;i<dim;i++){
    const k=4*(j*dim+i),noise=((i*1051+j*2557+i*j*227)%71)/71;
    const thread=(i%4===0||j%4===0)?-.6:Math.sin((i+j)*Math.PI*.5)*.23;
    const v=woven?Math.round(222+12*noise+29*thread):Math.round(237+11*noise);
    rgba[k]=rgba[k+1]=rgba[k+2]=v;rgba[k+3]=255;
  }
  const tex=new T.DataTexture(rgba,dim,dim,T.RGBAFormat);
  tex.colorSpace=T.SRGBColorSpace;tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.generateMipmaps=true;tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;tex.needsUpdate=true;
  return tex;
}
export function finish(f,material){
  const mesh=f.build();mesh.material=material;
  if(material===vinyl||material===lining){
    if(!material.map)material.map=microtexture(material===vinyl);
    const g=mesh.geometry,p=g.attributes.position,n=g.attributes.normal,uv=new Float32Array(p.count*2);
    const scale=material===vinyl?.59:.23;
    for(let i=0;i<p.count;i++){
      const nx=Math.abs(n.getX(i)),ny=Math.abs(n.getY(i)),nz=Math.abs(n.getZ(i));
      uv[2*i]=scale*(nx>ny&&nx>nz?p.getZ(i):p.getX(i));
      uv[2*i+1]=scale*(ny>nx&&ny>nz?p.getZ(i):p.getY(i));
    }
    g.setAttribute('uv',new T.BufferAttribute(uv,2));
  }
  return mesh;
}

// All printed notices share a single texture. Each doorway needs one indexed
// label mesh, regardless of the number of placards, mirrors or text sizes.
const signs=[
 ['EXIT','#f3ebd8','#a32324'],['OPEN','#f4ede0','#a82021'],['THIS SIDE DOWN','#d7d2b9','#832c24'],
 ['SLIDE ARMED','#c54526','#fcf0d5'],['CHECK PRESSURE','#e9b82f','#252a24'],['PULL','#e9e5d8','#952823'],
 ['MAX LOAD HEIGHT  /  NO STOWAGE ABOVE THIS LINE','#ac3527','#fff2d1'],
 ['2 IN FIRE CLEARANCE','#ac3527','#fff2d1'],['FWD BHD','#e1decc','#444844'],['AFT BHD','#e1decc','#444844'],
 ['LAVATORY','#5c656b','#fbf6e2'],['FLIGHT DECK','#55616a','#fff5db'],['LIFE VESTS','#e5e0cc','#504a41'],
 ['OVEN 1','#39424c','#f2e9d5'],['OVEN 2','#39424c','#f2e9d5'],['STOW & LATCH','#d9dbcf','#574f47'],
 ['CREW ONLY','#5a6670','#f9edd9'],['EXIT  •  SALIDA','#f9ecce','#a82e27'],['TO OPEN','#e8e2d6','#9a3027']
];
let printMaterial;
function signageMaterial(){
  if(printMaterial)return printMaterial;
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=480;
  const ctx=canvas.getContext('2d');
  let pair=0;
  signs.forEach(([text,bg,ink],i)=>{
    // Full-length cargo stencil owns row zero. Integer centres preserve
    // glyph phase, with solid bleed between paired signs and adjacent rows.
    const wide=i===6,cellWidth=wide?1024:512;
    const row=wide?0:1+Math.floor(pair/2),left=wide?0:(pair++%2)*512;
    const y=row*48,cx=left+cellWidth/2;
    ctx.fillStyle=bg;ctx.fillRect(left,y,cellWidth,48);
    ctx.font='bold 32px Arial';ctx.fillStyle=ink;ctx.textAlign='center';ctx.textBaseline='middle';
    // Atlas cell includes narrow side bearings. UVs select only the lettering
    // and its margin so short words retain normal character proportions.
    const width=Math.ceil(ctx.measureText(text).width)+22;
    if(width>cellWidth-4)throw Error('Doorway notice exceeds its cell: '+text);
    signs[i][3]=[cx-width/2,y+2,cx+width/2,y+46];
    ctx.fillText(text,cx,y+25,1000);
  });
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  map.userData.placardRects=Object.fromEntries(signs.map(([text,,,rect])=>[text,rect]));
  printMaterial=signFinish(map);return printMaterial;
}
function signFinish(map){
  const material=new T.MeshStandardMaterial({map,side:T.DoubleSide,metalness:.04,roughness:.67,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  // Each 48-pixel row occupies an integral number of texels through mip 4.
  // Constrain both trilinear taps to that sign, including the near-vertical
  // edges. Hardware filtering alone would cross the 2-pixel vertical gutter.
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 sheet=vec2(1024.0,480.0),uv=vMapUv,px=uv*sheet;
      vec2 dx=dFdx(px),dy=dFdy(px);
      float lod=clamp(0.5*log2(max(1.0,max(dot(dx,dx),dot(dy,dy)))),0.0,4.0);
      vec2 cell=vec2(px.y>=432.0?1024.0:512.0,48.0);
      vec2 lower=floor(px/cell)*cell, upper=lower+cell;
      float lo=floor(lod),hi=ceil(lod);
      vec2 a=clamp(px,lower+0.5*exp2(lo),upper-0.5*exp2(lo))/sheet;
      vec2 b=clamp(px,lower+0.5*exp2(hi),upper-0.5*exp2(hi))/sheet;
      diffuseColor*=mix(textureLod(map,a,lo),textureLod(map,b,hi),fract(lod));
    `);
  };
  return material;
}
// Supply the real first-open program keys without building a doorway or its
// 1024 x 480 placard sheet. Each prototype matches a submitted vertex layout:
// non-indexed fittings, indexed skins and their static-batch equivalents.
export function makeDoorWarmSamples(){
  const samples=new T.Group(),geometries=new Map(),materials=new Set();
  const pixel=new T.DataTexture(new Uint8Array([255,255,255,255]),1,1);
  pixel.colorSpace=T.SRGBColorSpace;pixel.needsUpdate=true;
  const height=new T.DataTexture(new Uint8Array([128,128,128,255]),1,1);height.needsUpdate=true;
  function sample(material,layout,index,instanced=false){
    const key=layout+':'+index;
    let geometry=geometries.get(key);
    if(!geometry){
      geometry=new T.BufferGeometry();geometries.set(key,geometry);
      const fields={p:['position',3],n:['normal',3],u:['uv',2],c:['color',3]};
      for(const k of layout){
        const [name,size]=fields[k],a=new T.Float32BufferAttribute(new Float32Array(3*size),size);
        if(k==='p'){a.setXYZ(0,-1,-1,0);a.setXYZ(1,1,-1,0);a.setXYZ(2,0,1,0);}
        if(k==='n')for(let i=0;i<3;i++)a.setZ(i,1);
        geometry.setAttribute(name,a);
      }
      if(index)geometry.setIndex(new T.BufferAttribute(index===32?new Uint32Array([0,1,2]):new Uint16Array([0,1,2]),1));
    }
    const mesh=instanced?new T.InstancedMesh(geometry,material,1):new T.Mesh(geometry,material);
    if(instanced)mesh.setMatrixAt(0,new T.Matrix4());
    mesh.receiveShadow=true;materials.add(material);samples.add(mesh);
  }
  const colour=light.clone(),fabric=lining.clone();fabric.map=pixel;
  const enamel=new T.MeshStandardMaterial(),reverse=enamel.clone();reverse.side=T.BackSide;
  const array=enamel.clone();array.side=T.DoubleSide;
  const composite=array.clone();composite.bumpMap=height;
  const stencil=signFinish(pixel);
  // EXIT lettering is created position/UV/normal, while combining material
  // batches emits position/normal/UV. Both forms reach ANGLE on a cold open.
  sample(stencil,'pun',16);sample(stencil,'pnu',16);
  sample(colour,'pnc',0);sample(colour,'pnc',16);
  sample(fabric,'pncu',0);sample(fabric,'pnuc',16);
  sample(enamel,'pn',16);sample(enamel,'pnu',16);sample(reverse,'pnu',32);
  sample(array,'pnu',16);sample(composite,'pnu',16);
  // Instanced repeated metal hardware is submitted natively before batching.
  const metal=pbr('brushed').clone(); // Shares the deployed landing gear's existing packed maps.
  sample(metal,'pnu',16);sample(metal,'pnu',16,true);
  samples.userData.disposeSamples=()=>{
    for(const child of samples.children)if(child.isInstancedMesh)child.dispose();
    samples.clear();
    for(const g of geometries.values())g.dispose();
    for(const m of materials)m.dispose();
    pixel.dispose();height.dispose();
  };
  return samples;
}
export function placards(group,name){
  const points=[],uv=[],indices=[];const material=signageMaterial();
  return {add(text,centre,right,up,width,height,surface){
    const i=signs.findIndex(s=>s[0]===text);if(i<0)throw Error('Unknown doorway notice '+text);
    const [left,top,rightPx,bottom]=signs[i][3],x0=left/1024,x1=rightPx/1024,y0=1-bottom/480,y1=1-top/480;
    const start=points.length/3;
    if(surface){
      // The atlas still uses one draw. A small grid follows the double-curved door liner.
      const cols=8,rows=2;
      for(let row=0;row<=rows;row++)for(let col=0;col<=cols;col++){
        const u=col/cols,v=row/rows;
        points.push(...surface((u-.5)*width,(v-.5)*height).toArray());
        uv.push(x0+(x1-x0)*u,y0+(y1-y0)*v);
        if(col&&row){const k=start+row*(cols+1)+col;indices.push(k-cols-2,k-cols-1,k,k-cols-2,k,k-1);}
      }
      return;
    }
    for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]])
      points.push(...centre.clone().addScaledVector(right,a*width/2).addScaledVector(up,b*height/2).toArray());
    uv.push(x0,y0,x1,y0,x1,y1,x0,y1);indices.push(start,start+1,start+2,start,start+2,start+3);
  },build(){
    if(!indices.length)return;
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(points,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();
    const m=new T.Mesh(g,material);m.name=name;group.add(m);return m;
  }};
}
