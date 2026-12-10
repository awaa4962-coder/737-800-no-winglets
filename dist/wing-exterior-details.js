import * as T from 'three';
import {wingGrey} from './flight-surfaces.js';

// Shared transfer sheet. The area outside an engraving is unprinted, leaving
// the wing enamel (including its lighting and livery) visible between details.
const tiles={
  manhole:[2,2,230,108], drip:[238,2,86,86], drain:[330,2,64,64],
  panel:[4,116,155,75], filler:[169,114,130,130],
  fuelText:[3,253,256,66], noStep:[265,250,199,43], walk:[4,326,502,36],
  seam:[4,382,14,14], edge:[28,382,14,14], red:[52,382,14,14],
  ramp:[76,382,14,14], metal:[100,382,14,14], throat:[124,382,14,14]
};
const finishes=new WeakMap();
let atlas;
function surfaceFinish(host){
  if(finishes.has(host))return finishes.get(host);
  if(!atlas){
    const canvas=document.createElement('canvas');canvas.width=768;canvas.height=224;
    const g=canvas.getContext('2d');g.scale(1.5,1.5);g.translate(0,-248);
    const text=(word,x,y,size,color,max)=>{
      g.fillStyle=color;g.font='bold '+size+'px Arial, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(word,x,y,max);
    };
    text('FUEL OVERWING',130,267,24,'#273334',248);
    text('JET A-1',130,299,29,'#293537',245);
    text('NO STEP',364,272,36,'#a23836',190);
    text('DO NOT WALK OUTSIDE THIS AREA',255,344,27,'#9b3735',488);
    for(const [key,color] of Object.entries({seam:'#83908e',edge:'#424c4c',red:'#a3423a',ramp:'#849696',metal:'#a3b0ad',throat:'#374849'})){
      const [x,y,w,h]=tiles[key];g.fillStyle=color;g.fillRect(x,y,w,h);
    }
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
    atlas=map;
  }
  const finish=host.clone();
  finish.map=atlas;finish.side=T.FrontSide;finish.transparent=false;finish.alphaTest=.32;
  finish.polygonOffset=true;finish.polygonOffsetFactor=-1;finish.polygonOffsetUnits=-1;
  finish.name=host.name+' engraved rims and stencils';
  finish.customProgramCacheKey=()=> 'wing-access-ink-metal-v2';
  finish.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_pars_fragment>',
      '#include <map_pars_fragment>\n'+engravingGLSL)
      .replace('#include <map_fragment>',`
        float wingMetal=0.;
        vec2 page=vec2(vMapUv.x,1.0-vMapUv.y)*512.0;
        if(page.y<248.0){
          vec3 finish=wingEngraving(page);
          if(finish.x<0.015)discard;
          wingMetal=finish.y;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(finish.z)*vec3(.93,.99,1.),finish.x);
        }else{
          vec4 stamp=texture2D(map,vec2(vMapUv.x,1.-(page.y-248.)*(1.5/224.)));
          diffuseColor.rgb=stamp.rgb;
          diffuseColor.a*=stamp.a;
        }`)
      .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor=mix(metalnessFactor,.78,wingMetal);')
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.33,wingMetal);');
  };
  finishes.set(host,finish);return finish;
}

// Page coordinates are independent of camera or atlas resolution. fwidth
// expresses the physical pixel footprint even at a grazing view angle.
const engravingGLSL=`
float wingStroke(float d,float halfWidth,float aa){
  return 1.-smoothstep(halfWidth-aa*.5,halfWidth+aa*.5,abs(d));
}
// x = surface coverage, y = bare-metal fraction, z = linear albedo.
vec3 wingEngraving(vec2 p){
  bool panel=p.y>110. && p.x<162., cap=p.y>110. && !panel;
  bool drip=p.y<110. && p.x>235. && p.x<327.;
  vec2 center,axes;float screws;
  if(panel){center=vec2(81.5,153.5);axes=vec2(72.,32.);screws=6.;}
  else if(cap){center=vec2(234,179);axes=vec2(58);screws=12.;}
  else if(p.x>327.){center=vec2(362,34);axes=vec2(26);screws=4.;}
  else if(drip){center=vec2(281,45);axes=vec2(36);screws=6.;}
  else{center=vec2(117,56);axes=vec2(110,48);screws=24.;}
  vec2 q=p-center,l=q/axes,fw=max(fwidth(q),vec2(.1));
  float aa=min(4.,max(fw.x,fw.y)),d;
  if(panel){
    vec2 b=abs(q)-axes+vec2(10.);
    d=length(max(b,0.))+min(max(b.x,b.y),0.)-10.;
  }else d=(length(l)-1.)*min(axes.x,axes.y);
  // Keep every unpainted fragment on its single original skin. The large
  // central blank and outer margins never execute angular fastener work.
  if(d>1.3+aa || (d < -9.-aa && !cap && !drip))discard;
  float edge=wingStroke(d,.64,aa);
  float collar=wingStroke(d+1.65,.96,aa);
  float metal=collar,coverage=max(edge,collar),tone=mix(.075,.59,collar);
  if(cap||drip){
    vec2 hs=cap?vec2(23.,5.4):vec2(11.,2.8);
    vec2 h=abs(q)-hs+1.6;
    float slot=length(max(h,0.))+min(max(h.x,h.y),0.)-1.6;
    float lip=wingStroke(slot,1.05,aa),recess=1.-smoothstep(-aa*.5,aa*.5,slot);
    float pull=1.-smoothstep(-aa*.5,aa*.5,max(abs(q.x)-hs.x+2.3,abs(q.y+1.)-hs.y*.40));
    if(cap && d < -1.5){
      // Machined cap inside the annular gasket. The inset folding handle is
      // surrounded by its pocket, with separate shaded bevel and bright lip.
      coverage=1.;metal=.91;
      tone=mix(.51+.08*l.y,.095,wingStroke(d+5.2,.92,aa));
    }
    if(recess>0. || lip>0.){
      coverage=max(coverage,max(recess,lip));metal=max(metal,max(lip,pull));
      tone=mix(tone,.065,recess);tone=mix(tone,.66,lip);tone=mix(tone,.36+.18*clamp(-q.y/hs.y,0.,1.),pull);
    }
  }
  // Subpixel fasteners integrate into the collar at distant viewing scales.
  if(max(fw.x,fw.y)<5. && d>=-9.-aa && d<=.3+aa){
    vec2 screw;
    if(panel)screw=vec2(clamp(floor(q.x/(axes.x-7.)+.5),-1.,1.)*(axes.x-7.),sign(q.y)*(axes.y-7.));
    else{
      float a=floor(atan(l.y,l.x)*screws/6.2831853+.5)*6.2831853/screws;
      screw=(axes-4.)*vec2(cos(a),sin(a));
    }
    vec2 bolt=q-screw;
    float head=1.-smoothstep(1.25-aa*.5,1.25+aa*.5,length(bolt));
    coverage=max(coverage,head);metal=max(metal,head);
    tone=mix(tone,mix(.68,.12,smoothstep(-.75,.75,bolt.x+bolt.y)),head);
  }
  return vec3(coverage,metal,tone);
}`;
// The same atlas supplies the colored faces of the recessed vent. Front-side
// winding is chosen explicitly on each loft, including the mirrored port wing.
// Index the host triangles in their 2D chart: x/z for the wing, x/y for
// the fairing flanks. Preserve source positions/normals at every clipped edge.
function hostChart(meshes,axis){
  const grid=new Map(),cell=24,hAxis=axis==='z'?'y':'z';
  const bin=(x,y)=>x+','+y;
  for(const mesh of meshes){
    const g=mesh.geometry,p=g.attributes.position,n=g.attributes.normal,idx=g.index.array;
    for(let i=0;i<idx.length;i+=3){
      const tri=[idx[i],idx[i+1],idx[i+2]];
      const pts=tri.map(id=>new T.Vector3().fromBufferAttribute(p,id));
      const [a,b,c]=pts,dx=b.x-a.x,dy=b[axis]-a[axis],ex=c.x-a.x,ey=c[axis]-a[axis];
      const det=dx*ey-dy*ex;
      if(Math.abs(det)<1e-7)continue;
      const f={pts,normals:tri.map(id=>new T.Vector3().fromBufferAttribute(n,id)),dx,dy,ex,ey,det};
      const bx=pts.map(v=>Math.floor(v.x/cell)),by=pts.map(v=>Math.floor(v[axis]/cell));
      for(let x=Math.min(...bx);x<=Math.max(...bx);x++)
        for(let y=Math.min(...by);y<=Math.max(...by);y++){
          const key=bin(x,y);if(!grid.has(key))grid.set(key,[]);grid.get(key).push(f);
        }
    }
  }
  function clip(poly,distance){
    const clipped=[];
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length],da=distance(a),db=distance(b);
      if(da>=0)clipped.push(a);
      if(da*db<0){
        const t=da/(da-db);
        clipped.push(a.map((v,k)=>v+(b[k]-v)*t));
      }
    }
    return clipped;
  }
  return function project(footprint,outward,emit){
    const hits=new Set();
    const xs=footprint.map(v=>Math.floor(v.p.x/cell)),ys=footprint.map(v=>Math.floor(v.p[axis]/cell));
    for(let x=Math.min(...xs);x<=Math.max(...xs);x++)for(let y=Math.min(...ys);y<=Math.max(...ys);y++)
      for(const f of grid.get(bin(x,y))||[])hits.add(f);
    for(const {pts,normals,dx,dy,ex,ey,det} of hits){
      if(det*(axis==='z'?-1:1)*outward[hAxis]<=0)continue;
      const a=pts[0];
      let poly=footprint.map(({p,u,v})=>{
        const x=p.x-a.x,y=p[axis]-a[axis];
        return [(x*ey-y*ex)/det,(dx*y-dy*x)/det,u,v];
      });
      poly=clip(poly,q=>q[0]);poly=clip(poly,q=>q[1]);poly=clip(poly,q=>1-q[0]-q[1]);
      if(poly.length<3)continue;
      const vertices=poly.map(([b,c,u,v])=>{
        const mix=arr=>arr[0].clone().multiplyScalar(1-b-c).addScaledVector(arr[1],b).addScaledVector(arr[2],c);
        return {p:mix(pts),n:mix(normals).normalize(),u,v};
      });
      emit(vertices,outward);
    }
  };
}

function makeSheet(host,project,minFacing=.65){
  const xyz=[],uv=[],normals=[],indices=[],areas={};
  function overlay(key,cols,rows,point,outward,kind=key,splitChart=false){
    const start=indices.length,[x,y,w,h]=tiles[key];
    function emit(poly,outward){
      // Quantize first so sub-ULP triangles at a shared CAD seam cannot
      // produce a coincident or reversed GPU face after float conversion.
      for(const {p} of poly)p.set(Math.fround(p.x),Math.fround(p.y),Math.fround(p.z));
      const idx=[];
      for(let i=1;i+1<poly.length;i++){
        const a=poly[0].p,b=poly[i].p,c=poly[i+1].p;
        const cross=b.clone().sub(a).cross(c.clone().sub(a));
        const dot=cross.dot(outward);
        if(Math.abs(dot)<1e-7||Math.abs(dot)<cross.length()*minFacing)continue;
        idx.push(0,dot>0?i:i+1,dot>0?i+1:i);
      }
      if(!idx.length)return;
      const offset=xyz.length/3;
      for(const {p,n,u,v} of poly){
        xyz.push(p.x,p.y,p.z);normals.push(n.x,n.y,n.z);
        uv.push((x+1+u*(w-2))/512,1-(y+1+v*(h-2))/512);
      }
      for(const id of idx)indices.push(offset+id);
    }
    const pt=(u,v)=>({p:point(u,v),u,v});
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const a=pt(i/cols,j/rows),b=pt((i+1)/cols,j/rows),c=pt((i+1)/cols,(j+1)/rows),d=pt(i/cols,(j+1)/rows);
      if(splitChart){
        // A tapered flank is a trapezoid in its projected plane. Two affine
        // charts give matching UVs at every boundary of the clipped CAD faces.
        project([a,b,c],outward,emit);project([a,c,d],outward,emit);
      }else project([a,b,c,d],outward,emit);
    }
    (areas[kind]??=[]).push([start,indices.length-start]);
  }
  function patch(key,cols,rows,point,outward,kind=key){
    const offset=xyz.length/3, [x,y,w,h]=tiles[key];
    const start=indices.length;
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const u=i/cols,v=j/rows,p=point(u,v);
      xyz.push(p.x,p.y,p.z);normals.push(0,0,0);uv.push((x+1+u*(w-2))/512,1-(y+1+v*(h-2))/512);
    }
    const pos=i=>new T.Vector3().fromArray(xyz,i*3);
    const a=pos(offset),du=pos(offset+1).sub(a),dv=pos(offset+cols+1).sub(a);
    const flip=du.cross(dv).dot(outward)<0;
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const a=offset+j*(cols+1)+i,b=a+1,c=b+cols+1,d=c-1;
      if(flip)indices.push(a,d,b,b,d,c);else indices.push(a,b,d,b,c,d);
    }
    (areas[kind]??=[]).push([start,indices.length-start]);
  }
  function attach(parent,name){
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(indices);geo.computeVertexNormals();
    const normal=geo.attributes.normal;
    for(let i=0;i<normals.length;i+=3)if(normals[i]||normals[i+1]||normals[i+2])normal.setXYZ(i/3,normals[i],normals[i+1],normals[i+2]);
    const mesh=new T.Mesh(geo,surfaceFinish(host));mesh.name=name;mesh.userData.decal=true;
    mesh.userData.wingDetailRanges=areas;parent.add(mesh);return mesh;
  }
  return {patch,overlay,attach};
}

// Match the actual triangulated metal surface under each marking. Near the
// root the CAD interpolation alone can put a marking behind a coarse facet.
function skinHeight(skin){
  const buckets=new Map(),cell=32;
  for(const mesh of skin.children){
    if(!mesh.isMesh)continue;
    const geometry=mesh.geometry,p=geometry.attributes.position,ix=geometry.index.array;
    for(let j=0;j<ix.length;j+=3){
      const a=new T.Vector3().fromBufferAttribute(p,ix[j]),b=new T.Vector3().fromBufferAttribute(p,ix[j+1]),c=new T.Vector3().fromBufferAttribute(p,ix[j+2]);
      const ax=b.x-a.x,az=b.z-a.z,bx=c.x-a.x,bz=c.z-a.z,det=ax*bz-az*bx;
      if(Math.abs(det)<1e-7)continue;
      const face={a,ax,az,bx,bz,det,dy:b.y-a.y,ey:c.y-a.y};
      for(let z=Math.floor(Math.min(a.z,b.z,c.z)/cell);z<=Math.floor(Math.max(a.z,b.z,c.z)/cell);z++)
        for(let x=Math.floor(Math.min(a.x,b.x,c.x)/cell);x<=Math.floor(Math.max(a.x,b.x,c.x)/cell);x++){
          const key=x+','+z;if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(face);
        }
    }
  }
  return (p,upper)=>{
    let height,nearest=Infinity;
    for(const f of buckets.get(Math.floor(p.x/cell)+','+Math.floor(p.z/cell))||[]){
      if((f.det<0)!==upper)continue;
      const dx=p.x-f.a.x,dz=p.z-f.a.z;
      const u=(dx*f.bz-dz*f.bx)/f.det,v=(f.ax*dz-f.az*dx)/f.det;
      if(u<-.0001||v<-.0001||u+v>1.0001)continue;
      const y=f.a.y+u*f.dy+v*f.ey,d=Math.abs(y-p.y);
      if(d<nearest){nearest=d;height=y;}
    }
    return height??p.y;
  };
}

function cutVent(skin,bays,sign){
  // Subtract each convex section of the S-shaped inlet from the existing
  // underside triangles. No decal or second plane covers the original skin.
  const x0=bays[0][0],x1=bays.at(-1)[0],s0=604-bays.at(-1)[1],s1=604+bays.at(-1)[1];
  let removed=0;
  for(const m of skin.children){
    if(!m.isMesh)continue;
    const geo=m.geometry,attr=geo.attributes.position,norm=geo.attributes.normal,ix=geo.index.array;
    const extra=[],extraN=[],result=[];let changed=false;
    const at=i=>({p:new T.Vector3().fromBufferAttribute(attr,i),n:new T.Vector3().fromBufferAttribute(norm,i),i});
    const vAt=(a,b,t)=>({p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t).normalize()});
    function save(poly){
      const ids=poly.map(v=>{
        if(v.i!==undefined)return v.i;
        v.i=attr.count+extra.length/3;extra.push(...v.p.toArray());extraN.push(...v.n.toArray());return v.i;
      });
      for(let i=1;i<ids.length-1;i++)result.push(ids[0],ids[i],ids[i+1]);
    }
    for(let j=0;j<ix.length;j+=3){
      const ids=[ix[j],ix[j+1],ix[j+2]];
      if(ids.every(i=>attr.getX(i)<x0)||ids.every(i=>attr.getX(i)>x1)||ids.every(i=>sign*attr.getZ(i)<s0)||ids.every(i=>sign*attr.getZ(i)>s1)||ids.every(i=>norm.getY(i)>-.25)){
        result.push(...ids);continue;
      }
      let polys=[ids.map(at)];
      for(let k=1;k<bays.length;k++){
        const [x,w]=bays[k-1],[xx,ww]=bays[k];
        const sides=[p=>p.x-x,p=>xx-p.x,p=>sign*p.z-604+w+(ww-w)*(p.x-x)/(xx-x),p=>604-sign*p.z+w+(ww-w)*(p.x-x)/(xx-x)];
        const next=[];
        for(const poly of polys){
          if(sides.some(f=>poly.every(v=>f(v.p)<=1e-7))){next.push(poly);continue;}
          let inside=poly;
          for(const side of sides){
            const pos=[],neg=[];
            for(let t=0;t<inside.length;t++){
              const a=inside[t],b=inside[(t+1)%inside.length],da=side(a.p),db=side(b.p);
              if(da>=-1e-9)pos.push(a);if(da<=1e-9)neg.push(a);
              if(da*db<-1e-16){const v=vAt(a,b,da/(da-db));pos.push(v);neg.push(v);}
            }
            if(neg.length>=3)next.push(neg);
            inside=pos;if(inside.length<3)break;
          }
          if(inside.length>=3){removed++;changed=true;}
        }
        polys=next;
      }
      for(const poly of polys)save(poly);
    }
    if(!changed)continue;
    // Fixed-wing skin is batched by material before this operation and
    // contains only position/normal on the untextured lower enamel.
    for(const [key,old,tail] of [['position',attr,extra],['normal',norm,extraN]]){
      const values=new Float32Array(old.array.length+tail.length);values.set(old.array);values.set(tail,old.array.length);
      geo.setAttribute(key,new T.BufferAttribute(values,3));
    }
    geo.setIndex(result);
  }
  return removed;
}

export function addWingExteriorDetails(parent,sign,wingPoint){
  const fixed=parent.getObjectByName('fixed-wing-skin'),height=skinHeight(fixed);
  const sheet=makeSheet(wingGrey,hostChart(fixed.children.filter(m=>m.isMesh&&m.material===wingGrey),'z'));
  const down=new T.Vector3(0,-1,0),up=new T.Vector3(0,1,0);
  function surface(x,span,upper){
    const start=wingPoint(span,0,sign,upper),end=wingPoint(span,1,sign,upper);
    const p=wingPoint(span,(x-start.x)/(end.x-start.x),sign,upper);
    p.y=height(p,upper);return p;
  }
  function stamp(key,span,chord,width,length,upper,kind=key){
    const center=wingPoint(span,chord,sign,upper);
    // Canvas V points down the printed page. When viewed from the exposed
    // face, U × V must therefore point into the paint on either wing.
    const hand=upper?-sign:sign;
    sheet.overlay(key,1,1,(u,v)=>surface(center.x+(v-.5)*length,span+hand*(u-.5)*width,upper),upper?up:down,kind);
  }
  for(const span of [139,173,206,241,276,311,346,381,416,451,486,521,556,586]){
    // These cover the removable lower-wing tank access plates, not the
    // entire chord. Ovals stay clear of the hinged slats and trailing edge.
    const factor=1-(span-139)/1450;
    stamp('manhole',span,.59,25*factor,14*factor,false);
  }
  for(const s of [151,232,309,397,484,560])stamp('drip',s,.34,5.4,5.4,false);
  for(const s of [135,220,385])stamp('drain',s,.42,3.2,3.2,false);
  for(const s of [225,271,343,396,449,507,561,620])stamp('panel',s,.205,12,6,false,'slat-inspection');
  for(const s of [167,231,368,492])stamp('panel',s,.27,13,7,true,'upper-inspection');
  // The spanwise centerline on the outer bay runs fore/aft, parallel to
  // local external flow. Its ramp grows gradually deeper toward the throat.
  const center=wingPoint(604,.47,sign,false),x0=center.x-8.3;
  const bays=[[0,.36,0],[.20,.52,.23],[.45,1.11,.70],[.70,2.52,1.26],[1,3.85,2.12]].map(([t,w,d])=>[x0+16.6*t,w,d]);
  const removed=cutVent(fixed,bays,sign);
  const ventPoint=(x,s,depth)=>{const p=surface(x,s,false);p.y+=depth;return p;};
  for(let i=1;i<bays.length;i++){
    const [a,w,d]=bays[i-1],[b,ww,dd]=bays[i];
    const wAt=t=>T.MathUtils.lerp(w,ww,t),depth=t=>T.MathUtils.lerp(d,dd,t),x=t=>T.MathUtils.lerp(a,b,t);
    sheet.patch('ramp',1,1,(u,v)=>ventPoint(x(u),604+(2*v-1)*wAt(u),depth(u)),down,'naca-ramp');
    for(const wall of [-1,1]){
      // Use the wide end first to obtain a non-degenerate face at the
      // waterfall ramp's shallow upstream tip.
      sheet.patch('metal',1,1,(u,v)=>ventPoint(x(1-u),604+wall*wAt(1-u),depth(1-u)*v),new T.Vector3(0,0,-wall*sign),'naca-sidewall');
    }
  }
  const [aft,half,depth]=bays.at(-1);
  sheet.patch('throat',1,1,(u,v)=>ventPoint(aft,604+(2*u-1)*half,depth*(1-v)),new T.Vector3(-1,0,0),'naca-throat');

  function rule(a,b,width,key,kind){
    const dx=b[0]-a[0],ds=b[1]-a[1],norm=Math.hypot(dx,ds);
    sheet.overlay(key,1,1,(u,v)=>surface(
      a[0]+dx*u-ds/norm*width*(v-.5),a[1]+ds*u+dx/norm*width*(v-.5),true),up,kind);
  }
  // Boundaries of the fixed wing box end forward of the spoiler hinges.
  for(const chord of [.185,.485]){
    for(let s=130;s<640;s+=34){
      const e=Math.min(s+34,640);
      rule([wingPoint(s,chord,sign,true).x,s],[wingPoint(e,chord,sign,true).x,e],.085,'seam','spar-joint');
    }
  }
  for(const s of [147,180,215,248,282,316,350,384,418,452,486,520,554,588,622]){
    rule([wingPoint(s,.185,sign,true).x,s],[wingPoint(s,.485,sign,true).x,s],.065,'seam','rib-joint');
  }
  // Keep the solid walkway borders outside both existing arrow centerlines.
  for(const [a,b] of [[[586,85],[652,93]],[[652,93],[704,96]],[[586,121],[650,128]],[[650,128],[704,132]]])
    rule(a,b,.55,'edge','exit-walkway');
  for(const [a,b] of [[[689,133],[693,153]],[[693,153],[707,155]],[[707,155],[703,135]]])
    rule(a,b,.27,'red','no-step-border');
  stamp('noStep',143,.69,13,3.2,true);
  // The warning follows the outboard strip of the escape lane. Use its two
  // real border stations, keeping the entire ink tile inboard of that line.
  sheet.overlay('walk',3,1,(u,v)=>{
    const x=631+27*u,edge=x<650?121+(x-586)*7/64:128+(x-650)*4/54;
    return surface(x,edge-4.3+sign*(v-.5)*2.5,true);
  },up);
  for(const s of [211,377,489])stamp('noStep',s,.48,9,2.6,true);
  // Gravity servicing identification goes on the upper wing only.
  stamp('filler',531,.37,9,9,true);stamp('fuelText',543,.37,13,4,true);
  const mesh=sheet.attach(fixed,'wing-access-covers-and-surge-vent');
  mesh.userData.wingDetailProbe={sign,removed,vent:ventPoint(aft-1,604,0).toArray(),filler:wingPoint(531,.37,sign,true).toArray()};
}

// Both sides of each forward/aft fairing receive a flush screwed cover.
// Sampling its actual circumferential CAD loft keeps the cover bonded to the
// correct shell. Parent is the same rigid transform as the body panels.
export function detailFairingShell(group,shell,sections,sign){
  if(sections.length<2)return;
  const start=sections[0][0].x,end=sections.at(-1)[0].x,center=T.MathUtils.lerp(start,end,.57);
  const length=Math.min((end-start)*.48,18);
  const sheet=makeSheet(shell.material,hostChart([shell],'y'),.01);
  for(const side of [-1,1]){
    sheet.overlay('panel',1,1,(u,v)=>{
      const x=center+(u-.5)*length;
      let i=1;
      while(i<sections.length-1&&sections[i][0].x<x)i++;
      const a=sections[i-1],b=sections[i];
      const theta=side>0?-.53+(v-.5)*.59:Math.PI+.53-(v-.5)*.59;
      const k=((theta+2*Math.PI)%(2*Math.PI))/(2*Math.PI)*(a.length-1),j=Math.floor(k);
      const p=a[j].clone().lerp(a[j+1],k-j).lerp(b[j].clone().lerp(b[j+1],k-j),(x-a[0].x)/(b[0].x-a[0].x));
      return p;
    },new T.Vector3(0,0,sign*side),'fairing-inspection',true);
  }
  const covers=sheet.attach(group,'track-fairing-inspection-covers');
  covers.userData.fairingShell=shell.uuid;
}
