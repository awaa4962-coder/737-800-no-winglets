import * as T from 'three';

// Clip the real shell against the same two half-spaces as WebGL. Whole
// triangles share the skin VBOs; only the intersection polygons need new
// vertices/UVs. Every compound is the union of two disjoint convex regions.
function clipPolygon(points,axis,positive) {
  const out=[];
  let a=points.at(-1);
  for(const b of points){
    if((a[axis]>=0)!==(b[axis]>=0)){
      const t=a[axis]/(a[axis]-b[axis]);
      out.push(a.map((v,k)=>v+(b[k]-v)*t));
    }
    if(positive?b[axis]>=0:b[axis]<0)out.push(b);
    a=b;
  }
  return out;
}
function cutMesh(entry,changed,drew){
  const {obj,geometry:g,original}=entry,attrs=Object.entries(g.attributes),p=g.attributes.position;
  const index=g.index?.array,step=obj.isMesh?3:2,end=Math.min(index?.length??p.count,g.drawRange.start+g.drawRange.count);
  let view,strip,viewIndex,sideGeometry,boundsStamp='',loY,hiY,loZ,hiZ,baseY,baseZ,typedRows;
  let currentWrite=0;
  const after=obj.onAfterRender;
  function submitted(r,s,c,g,...rest){
    after.call(this,r,s,c,g,...rest);
    if(g===view&&g.drawRange.count>0&&g.drawRange.count<end)drew(r,s,c);
  }
  obj.onAfterRender=submitted;
  function bind(geometry){
    if(obj.geometry!==geometry){obj.geometry=geometry;changed(obj);}
  }
  function makeView(){
    view=new T.BufferGeometry();for(const [key,a] of attrs)view.setAttribute(key,a);
    viewIndex=new T.BufferAttribute(p.count>65535?new Uint32Array(end):new Uint16Array(end),1).setUsage(T.DynamicDrawUsage);
    view.setIndex(viewIndex);view.boundingBox=g.boundingBox;view.boundingSphere=g.boundingSphere;
  }
  function makeEdge(capacity){
    const prev=sideGeometry;sideGeometry=new T.BufferGeometry();
    if(!strip){
      strip=obj.isMesh?new T.Mesh(sideGeometry,original):new T.LineSegments(sideGeometry,original);strip.name='animated-cut-intersections';
      strip.renderOrder=obj.renderOrder;strip.castShadow=obj.castShadow;strip.receiveShadow=obj.receiveShadow;
      strip.frustumCulled=false;
      strip.onAfterRender=(r,s,c)=>drew(r,s,c);
      strip.userData.transientLiner=true;strip.userData.sectionTemporary=true;obj.add(strip);
    }else strip.geometry=sideGeometry;
    typedRows=attrs.map(([key,a],i)=>{
      const array=new a.array.constructor(capacity*a.itemSize);
      if(prev)array.set(prev.attributes[key].array.subarray(0,currentWrite*a.itemSize));
      const dest=new T.BufferAttribute(array,a.itemSize,a.normalized).setUsage(T.DynamicDrawUsage);
      sideGeometry.setAttribute(key,dest);return [a,dest];
    });
    sideGeometry.boundingBox=g.boundingBox;sideGeometry.boundingSphere=g.boundingSphere;
    prev?.dispose();
  }
  function addFace(vertices,tri){
    if(!vertices.length)return;
    const total=vertices.length;
    if(!typedRows||currentWrite+total>typedRows[0][1].count)makeEdge(Math.max(80,(currentWrite+total)*2));
    for(const v of vertices){
      for(const [a,b] of typedRows){
        const size=a.itemSize,at=currentWrite*size;
        for(let k=0;k<size;k++)b.array[at+k]=a.array[tri[0]*size+k]*v[0]+a.array[tri[1]*size+k]*v[1]+(step===3?a.array[tri[2]*size+k]*v[2]:0);
      }
      currentWrite++;
    }
  }
  function face(poly,tri){
    if(step===3){for(let i=2;i<poly.length;i++)addFace([poly[0],poly[i-1],poly[i]],tri);}
    else if(poly.length>=2)addFace([poly[0],poly.at(-1)],tri);
  }
  function part(tri,ys,zs){
    const poly=tri.map((k,i)=>[Number(i===0),Number(i===1),Number(i===2),ys[i],zs[i]]);
    if(step===2){
      // Split at both plane crossings and emit only physically retained spans.
      const ts=[0,1];for(const q of [ys,zs])if(q[0]*q[1]<0)ts.push(q[0]/(q[0]-q[1]));
      ts.sort((a,b)=>a-b);
      const mix=t=>poly[0].map((v,k)=>v+(poly[1][k]-v)*t);
      for(let i=1;i<ts.length;i++){
        const mid=mix((ts[i-1]+ts[i])*.5);
        if(mid[3]>=0||mid[4]>=0)face([mix(ts[i-1]),mix(ts[i])],tri);
      }
    }else{
      face(clipPolygon(poly,3,true),tri);const neg=clipPolygon(poly,3,false);
      if(neg.length)face(clipPolygon(neg,4,true),tri);
    }
  }
  function update(cy,cz,vertical,lateral,offset){
    const m=obj.matrixWorld.elements;
    const stamp=[...m,cy,cz,vertical,lateral,p.version].join(',');
    if(stamp!==boundsStamp){
      boundsStamp=stamp;
      if(!baseY){baseY=new Float32Array(p.count);baseZ=new Float32Array(p.count);}
      loY=loZ=Infinity;hiY=hiZ=-Infinity;
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
        const dy=-vertical*(m[1]*x+m[5]*y+m[9]*z+m[13]-cy),dz=-lateral*(m[2]*x+m[6]*y+m[10]*z+m[14]-cz);
        baseY[i]=Math.abs(dy)<1e-7?0:dy;baseZ[i]=Math.abs(dz)<1e-7?0:dz;
        loY=Math.min(loY,baseY[i]);hiY=Math.max(hiY,baseY[i]);loZ=Math.min(loZ,baseZ[i]);hiZ=Math.max(hiZ,baseZ[i]);
      }
    }
    if(strip)strip.visible=false;
    if(loY>=0||loZ+offset>=0){bind(g);return;}
    if(!view)makeView();bind(view);
    if(hiY<=0&&hiZ+offset<=0){view.setDrawRange(0,0);return;}
    let used=0;currentWrite=0;
    for(let i=g.drawRange.start;i+step<=end;i+=step){
      const a=index?index[i]:i,b=index?index[i+1]:i+1,c=step===3?(index?index[i+2]:i+2):b;
      const ya=baseY[a],yb=baseY[b],yc=baseY[c],za=baseZ[a]+offset,zb=baseZ[b]+offset,zc=baseZ[c]+offset;
      if(Math.min(ya,yb,yc)>=0||Math.min(za,zb,zc)>=0){
        viewIndex.array[used++]=a;viewIndex.array[used++]=b;if(step===3)viewIndex.array[used++]=c;
      }else if(Math.max(ya,yb,yc)>0||Math.max(za,zb,zc)>0){
        part(step===3?[a,b,c]:[a,b],step===3?[ya,yb,yc]:[ya,yb],step===3?[za,zb,zc]:[za,zb]);
      }
    }
    view.setDrawRange(0,used);if(used){viewIndex.clearUpdateRanges();viewIndex.addUpdateRange(0,used);viewIndex.needsUpdate=true;}
    if(currentWrite){
      strip.visible=true;sideGeometry.setDrawRange(0,currentWrite);
      for(const [,a] of typedRows){a.clearUpdateRanges();a.addUpdateRange(0,currentWrite*a.itemSize);a.needsUpdate=true;}
    }
  }
  return {entry,update,restore(){if(strip)strip.visible=false;bind(g);},dispose(){
    if(obj.onAfterRender===submitted)obj.onAfterRender=after;
    bind(g);if(strip){strip.removeFromParent();sideGeometry.dispose();}
    if(view){
      // A baked instance owns its attribute arrays. Its uncut staging geometry
      // might never be drawn, so the clipped view can be their sole GL owner.
      if(!entry.ownsAttributes)for(const key of Object.keys(view.attributes))view.deleteAttribute(key);
      view.dispose();
    }
  }};
}

// Preserve the exact position, normal and each selected morph of the placed
// fasteners, blocker doors and fixed-length links. A line strip similarly
// expands to its original consecutive segment pairs. These temporary geometry
// adapters use the existing finish; no clipped instancing shader is needed.
function expand(entry,changed,drew){
  const {obj,geometry:g,original}=entry;
  const view=new T.BufferGeometry(),p=g.attributes.position,index=g.index?.array;
  const count=index?.length??p.count,inst=obj.isInstancedMesh;
  const clone=inst?new T.Mesh(view,original):new T.LineSegments(view,original);
  const savedMask=obj.layers.mask,savedNoBatch=obj.userData.transientLiner;
  const matrix=new T.Matrix4(),normalMatrix=new T.Matrix3(),point=new T.Vector3(),normal=new T.Vector3(),target=new T.Vector3();
  const morph=inst&&obj.morphTexture?new T.Mesh(g,original):null;
  let generation=-1;
  if(inst){
    for(const [name,a] of Object.entries(g.attributes)){
      const data=new a.array.constructor(a.array.length*obj.count);
      view.setAttribute(name,new T.BufferAttribute(data,a.itemSize,a.normalized));
    }
    const inds=p.count*obj.count>65535?new Uint32Array(count*obj.count):new Uint16Array(count*obj.count);
    for(let i=0;i<obj.count;i++)for(let k=0;k<count;k++)inds[i*count+k]=i*p.count+(index?index[k]:k);
    view.setIndex(new T.BufferAttribute(inds,1));
  }else{
    for(const [name,a] of Object.entries(g.attributes))view.setAttribute(name,a);
    const pairs=[],first=g.drawRange.start,end=Math.min(count,first+g.drawRange.count);
    for(let i=first+1;i<end;i++)pairs.push(index?index[i-1]:i-1,index?index[i]:i);
    if(obj.isLineLoop&&end-first>1)pairs.push(index?index[end-1]:end-1,index?index[first]:first);
    view.setIndex(pairs);
  }
  function refresh(){
    if(!inst)return;
    const ver=obj.instanceMatrix.version+':'+(obj.morphTexture?.version||0);
    if(generation===ver)return;
    generation=ver;
    for(let i=0;i<obj.count;i++){
      obj.getMatrixAt(i,matrix);normalMatrix.getNormalMatrix(matrix);
      if(morph)obj.getMorphAt(i,morph);
      for(const [key,a] of Object.entries(g.attributes)){
        const b=view.attributes[key],base=i*p.count;
        if(key!=='position'&&key!=='normal'){b.array.set(a.array,base*a.itemSize);continue;}
        for(let j=0;j<p.count;j++){
          if(key==='position'){
            if(morph)morph.getVertexPosition(j,point);else point.fromBufferAttribute(a,j);
            point.applyMatrix4(matrix);b.setXYZ(base+j,point.x,point.y,point.z);
          }else{
            normal.fromBufferAttribute(a,j);
            if(morph&&g.morphAttributes.normal){
              const w=morph.morphTargetInfluences,baseNormal=point.copy(normal);
              for(let k=0;k<w.length;k++)if(w[k]){
                target.fromBufferAttribute(g.morphAttributes.normal[k],j);
                if(!g.morphTargetsRelative)target.sub(baseNormal);
                normal.addScaledVector(target,w[k]);
              }
            }
            normal.applyNormalMatrix(normalMatrix);b.setXYZ(base+j,normal.x,normal.y,normal.z);
          }
        }
      }
    }
    for(const a of Object.values(view.attributes))a.needsUpdate=true;
    view.computeBoundingSphere();view.computeBoundingBox();
  }
  refresh();
  clone.castShadow=obj.castShadow;clone.receiveShadow=obj.receiveShadow;clone.renderOrder=obj.renderOrder;
  clone.name='section-topology-'+(obj.name||obj.type);clone.userData.sectionTemporary=true;clone.userData.transientLiner=true;
  obj.add(clone);clone.matrixWorld.copy(obj.matrixWorld);obj.layers.disableAll();obj.userData.transientLiner=true;changed(obj);
  const row=cutMesh({...entry,obj:clone,geometry:view,ownsAttributes:inst},changed,drew);
  return {entry,update(...args){refresh();clone.matrixWorld.copy(obj.matrixWorld);row.update(...args);},
    restore(){refresh();row.restore();},
    dispose(){row.dispose();clone.removeFromParent();
      if(!inst)for(const k of Object.keys(view.attributes))view.deleteAttribute(k);
      view.dispose();if(obj.layers.mask===0)obj.layers.mask=savedMask;
      if(savedNoBatch===undefined)delete obj.userData.transientLiner;else obj.userData.transientLiner=savedNoBatch;
      changed(obj);
    }};
}

export function coldSection(entries,core,renderer,changed,app,prime){
  const rows=[],fallback=[],groups=new Map(),queue=[];
  let drawn=!app,offsetAt=Infinity,wasBypass;
  function drew(r,s,c){
    if(!drawn&&offsetAt<1.30-1e-8&&s===app.scene&&c===app.nav.camera&&r.getRenderTarget()===null)drawn=true;
  }
  for(const entry of entries){
    const o=entry.obj;
    let hidden=false;for(let parent=o;parent;parent=parent.parent){if(!parent.visible){hidden=true;break;}}
    if(hidden)continue;
    const g=entry.geometry,attrs=Object.values(g.attributes);
    if((o.isInstancedMesh&&!o.instanceColor||o.isLine&&!o.isLineSegments)&&attrs.every(a=>!a.isInterleavedBufferAttribute)){
      rows.push(expand(entry,changed,drew));
    }else if((o.isMesh||o.isLineSegments)&&!o.isInstancedMesh&&!o.isSkinnedMesh&&attrs.every(a=>!a.isInterleavedBufferAttribute)){
      rows.push(cutMesh(entry,changed,drew));
    }else{fallback.push(entry);o.material=entry.cut;changed(o);}
  }
  core.traverse(o=>{
    if(!o.isMesh&&!o.isLine&&!o.isPoints||!o.visible)return;
    const m=o.material,g=o.geometry;
    if(renderer.properties.get(m).currentProgram)return;
    const key=[m.type,m.customProgramCacheKey(),!!m.map,!!m.vertexColors,m.side,m.transparent,!!o.isInstancedMesh,!!o.instanceColor,!!g.attributes.color,!!g.attributes.tangent].join('|');
    let group=groups.get(key);if(!group){group=[];groups.set(key,group);queue.push(group);}
    const saved={obj:o,mask:o.layers.mask,noBatch:o.userData.transientLiner};
    group.push(saved);o.layers.disableAll();o.userData.transientLiner=true;changed(o);
  });
  // Actual metal casing and blade geometry takes priority over labels and flow.
  queue.sort((a,b)=>Number(b[0].obj.material.isMeshStandardMaterial===true)-Number(a[0].obj.material.isMeshStandardMaterial===true));
  function admit(saved){
    const {obj,mask,noBatch}=saved;
    if(obj.layers.mask===0)obj.layers.mask=mask;
    if(noBatch===undefined)delete obj.userData.transientLiner;else obj.userData.transientLiner=noBatch;
    changed(obj);
  }
  return {step(cy,cz,vertical,lateral,offset,bypass){
    // The initial physical cut uses the actual skin's resident program. Other
    // program/layout groups follow that submitted opening one family per draw.
    // An off-screen engine may never submit a primitive. Once the mechanism
    // physically reaches full travel allow its remaining equipment to assemble.
    if((drawn||offset===0)&&queue.length){
      const group=queue[0],sample=group[0].obj;
      if(!prime||sample.material.isMeshStandardMaterial||prime(sample))for(const saved of queue.shift())admit(saved);
    }
    if(offsetAt!==offset||bypass!==wasBypass){
      for(const row of rows)if(bypass&&row.entry.obj.userData.keepInBypass)row.restore();else row.update(cy,cz,vertical,lateral,offset);
      for(const e of fallback){
        const m=bypass&&e.obj.userData.keepInBypass?e.original:e.cut;
        if(e.obj.material!==m){e.obj.material=m;changed(e.obj);}
      }
      offsetAt=offset;wasBypass=bypass;
    }
    return !queue.length;
  },dispose(){for(const row of rows)row.dispose();for(const group of queue)for(const saved of group)admit(saved);}};
}
