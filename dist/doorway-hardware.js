import * as T from 'three';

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
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=1024;
  const ctx=canvas.getContext('2d');
  signs.forEach(([text,bg,ink],i)=>{
    const y=i*48;ctx.fillStyle=bg;ctx.fillRect(0,y,1024,48);
    ctx.font='bold 32px Arial';ctx.fillStyle=ink;ctx.textAlign='center';ctx.textBaseline='middle';
    // Atlas cell includes narrow side bearings. UVs select only the lettering
    // and its margin so short words retain normal character proportions.
    const width=Math.ceil(ctx.measureText(text).width)+22;signs[i][3]=width;
    ctx.fillText(text,512,y+25,1000);
  });
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  printMaterial=new T.MeshStandardMaterial({map,side:T.DoubleSide,metalness:.04,roughness:.67,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  return printMaterial;
}
export function placards(group,name){
  const points=[],uv=[],indices=[];const material=signageMaterial();
  return {add(text,centre,right,up,width,height,surface){
    const i=signs.findIndex(s=>s[0]===text);if(i<0)throw Error('Unknown doorway notice '+text);
    const half=signs[i][3]/2048,x0=.5-half,x1=.5+half,y0=1-(i*48+46)/1024,y1=1-(i*48+2)/1024;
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
