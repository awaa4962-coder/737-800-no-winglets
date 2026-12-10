import * as T from 'three';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';

const seam=new T.LineBasicMaterial({color:0x647a80,transparent:true,opacity:.76});
const TAU = Math.PI * 2;
const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const mix = T.MathUtils.lerp;
const vec = (x,y,z) => new T.Vector3(x,y,z);
const material = (color, metalness=0, roughness=.44) => new T.MeshStandardMaterial({color,metalness,roughness});
// Compare construction-time material state before a renderer installs its own
// environment/highlight hooks. Texture identity and independent optical or
// animation state must survive even when the current colours look identical.
const stockMaterials=new Set([T.MeshStandardMaterial,T.MeshPhysicalMaterial,T.MeshBasicMaterial,T.LineBasicMaterial]);
function materialSignature(mat){
  if(!stockMaterials.has(mat.constructor)||mat.clippingPlanes||mat._listeners||
    mat.onBeforeCompile!==T.Material.prototype.onBeforeCompile||
    mat.customProgramCacheKey!==T.Material.prototype.customProgramCacheKey)return null;
  const record=[];
  for(const key of Object.keys(mat).sort()){
    if(key==='uuid'||key==='version')continue;
    let value=mat[key];
    if(value?.isTexture)value=['texture',value.uuid];
    else if(value?.toArray)value=value.toArray();
    else if(key==='defines'||key==='userData'){
      const keys=Object.keys(value).sort();
      if(keys.some(k=>!['string','boolean','number'].includes(typeof value[k])))return null;
      value=keys.map(k=>[k,value[k]]);
    }else if(value!==null&&typeof value==='object'&&!Array.isArray(value)||typeof value==='function')return null;
    record.push([key,typeof value==='number'&&!Number.isFinite(value)?String(value):value]);
  }
  return JSON.stringify(record);
}
export function createMaterialPool(independent=[]){
  const privateSet=new WeakSet(independent),known=new WeakMap(),bySignature=new Map();
  function shared(mat){
    if(privateSet.has(mat))return mat;
    if(known.has(mat))return known.get(mat);
    const key=materialSignature(mat);
    const result=key===null?mat:(bySignature.get(key)??mat);
    if(key!==null)bySignature.set(key,result);
    known.set(mat,result);return result;
  }
  return function shareMaterials(root){
    root.traverse(obj=>{
      if(Array.isArray(obj.material))obj.material=obj.material.map(shared);
      else if(obj.material)obj.material=shared(obj.material);
    });
  };
}
function mesh(parent, geometry, mat){
  const m=new T.Mesh(geometry,mat); parent.add(m);return m;
}
function line(parent, points, mat=seam){
  const obj=new T.Line(new T.BufferGeometry().setFromPoints(points),mat);parent.add(obj);return obj;
}
function batchLines(group){
  const byMaterial=new Map();
  for(const obj of group.children){
    if(obj.type!=='Line')continue;
    if(!byMaterial.has(obj.material))byMaterial.set(obj.material,[]);
    byMaterial.get(obj.material).push(obj);
  }
  for(const [mat,lines] of byMaterial){
    if(lines.length<2)continue;
    const positions=[];
    for(const obj of lines){
      const points=obj.geometry.attributes.position;
      for(let i=1;i<points.count;i++){
        positions.push(points.getX(i-1),points.getY(i-1),points.getZ(i-1),points.getX(i),points.getY(i),points.getZ(i));
      }
      group.remove(obj);obj.geometry.dispose();
    }
    const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    group.add(new T.LineSegments(geo,mat));
  }
}
function skin(parent, rows, mat, uvProject, omitCell){
  const xyz=[],uv=[],idx=[],columns=rows[0].length;
  for(let r=0;r<rows.length;r++)for(let c=0;c<columns;c++){
    const p=rows[r][c];xyz.push(p.x,p.y,p.z);
    if(uvProject)uv.push(...uvProject(p));
    if(r && c && !omitCell?.(r,c)){const i=r*columns+c;idx.push(i-columns-1,i-1,i,i-columns-1,i,i-columns);}
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  if(uvProject)g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(idx);g.computeVertexNormals();return mesh(parent,g,mat);
}
function sample(table,x){
  let lo=0,hi=table.length-1;
  if(x<=table[0][0])return table[0];
  if(x>=table[hi][0])return table[hi];
  while(hi-lo>1){const mid=(lo+hi)>>1;if(table[mid][0]<=x)lo=mid;else hi=mid;}
  const a=table[lo],b=table[hi],t=(x-a[0])/(b[0]-a[0]);
  return a.map((v,i)=>mix(v,b[i],t));
}

const sequence=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n));
function fasteners(group,positions,radius,mat,normals){
  const studs=new T.InstancedMesh(new T.SphereGeometry(1,7,3),mat,positions.length);
  const matrix=new T.Matrix4(),q=new T.Quaternion(),axis=vec(1,0,0),scale=vec(radius*.32,radius,radius);
  positions.forEach((p,i)=>{
    if(normals)q.setFromUnitVectors(axis,normals[i].clone().normalize());
    matrix.compose(p,q,scale);studs.setMatrixAt(i,matrix);
  });
  group.add(studs);
}
const hardware=new T.MeshStandardMaterial({vertexColors:true,metalness:.36,roughness:.41,side:T.DoubleSide});
// Shared opaque, vertex-tinted finishes keep pictorial colors independent of
// the optical response. Slot batching can reuse each material by identity.
function hardwareFinish(name,metalness,roughness,reflectance){
  const mat=new T.MeshStandardMaterial({name,vertexColors:true,metalness,roughness});
  mat.userData.skyReflection=reflectance;
  return mat;
}
export const exteriorHardwareFinish=hardwareFinish('Unpainted steel and alloy',.7,.34,.76);
export const exteriorEnamel=hardwareFinish('Painted exterior fittings',.06,.42,.33);
export const exteriorRubber=hardwareFinish('Brush seals and gaskets',0,.88,.06);
const hardwareColor=new T.Color();
function fitting(parent,name){
  const geometries=[];
  function add(geometry,color,matrix){
    const g=geometry.index?geometry.toNonIndexed():geometry;
    if(g!==geometry)geometry.dispose();
    if(matrix)g.applyMatrix4(matrix);
    for(const key of Object.keys(g.attributes))if(key!=='position'&&key!=='normal')g.deleteAttribute(key);
    if(!g.attributes.normal)g.computeVertexNormals();
    const colors=new Float32Array(g.attributes.position.count*3);
    hardwareColor.set(color);
    for(let i=0;i<colors.length;i+=3)hardwareColor.toArray(colors,i);
    g.setAttribute('color',new T.BufferAttribute(colors,3));geometries.push(g);
  }
  function pin(a,b,r1,r2,color){
    const delta=b.clone().sub(a);
    const matrix=new T.Matrix4().compose(a.clone().lerp(b,.5),
      new T.Quaternion().setFromUnitVectors(vec(0,1,0),delta.clone().normalize()),vec(1,1,1));
    add(new T.CylinderGeometry(r2,r1,delta.length(),10),color,matrix);
  }
  function skin(rows,color){
    const positions=[],indices=[],cols=rows[0].length;
    rows.forEach((row,i)=>row.forEach((p,j)=>{
      positions.push(...p.toArray());
      if(i&&j){const k=i*cols+j;indices.push(k-cols-1,k-cols,k,k-cols-1,k,k-1);}
    }));
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setIndex(indices);g.computeVertexNormals();add(g,color);
  }
  function build(){
    const combined=mergeGeometries(geometries);
    for(const g of geometries)g.dispose();
    const mesh=new T.Mesh(combined,hardware);mesh.name=name;parent.add(mesh);return mesh;
  }
  return {add,pin,skin,build};
}

export {TAU,clamp,mix,vec,material,mesh,line,batchLines,skin,sample,sequence,fasteners,fitting};

// Preserve the analytic normals on custom lofts when reversing a mirrored CAD profile.
export function reverseFaces(g){
  const index=g.index.array;
  for(let i=0;i<index.length;i+=3)[index[i+1],index[i+2]]=[index[i+2],index[i+1]];
  const normal=g.attributes.normal;
  if(normal)for(let i=0;i<normal.array.length;i++)normal.array[i]*=-1;
  return g;
}
export function faceToward(obj,direction){
  const normals=obj.geometry.attributes.normal;
  for(let i=Math.floor(normals.count/2);i<normals.count;i++){
    const dot=normals.getX(i)*direction.x+normals.getY(i)*direction.y+normals.getZ(i)*direction.z;
    if(Math.abs(dot)<1e-6)continue;
    if(dot<0)reverseFaces(obj.geometry);
    break;
  }
  return obj;
}
// Keep station endpoints and sample only where the piecewise-linear CAD
// profile departs from its chord. All measured dimensions stay in drawing inches.
export function contourStations(rows,tolerance,maxStep){
  const kept=[rows[0]];
  function append(a,b){
    if(b===a+1){kept.push(rows[b]);return;}
    const first=rows[a],last=rows[b],length=last[0]-first[0];
    let split=-1,worst=tolerance;
    for(let i=a+1;i<b;i++){
      const row=rows[i],t=(row[0]-first[0])/length;
      for(let k=1;k<row.length;k++){
        const error=Math.abs(row[k]-mix(first[k],last[k],t));
        if(error>worst){worst=error;split=i;}
      }
    }
    if(split<0&&length>maxStep)split=(a+b)>>1;
    if(split<0){kept.push(last);return;}
    append(a,split);append(split,b);
  }
  append(0,rows.length-1);return kept;
}
