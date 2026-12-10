import {installMotionCaster} from './motion-shadow.js';
export {installMotionBatchShadow} from './motion-shadow.js';
import * as T from 'three';

// The selection channel is present in the program from its first draw. A mesh
// lacking an explicit mask receives the constant zero vertex attribute.
export const inspectionFade={value:1};
// PMREM stores every roughness level in level zero of a single 2D atlas.
// Resolve the cube face only once for the two neighbouring tiles. Explicit
// LOD zero avoids gradient-based sampler work on a CPU rasterizer.
export function useSoftwareEnvironmentSampling(){
  const source=T.ShaderChunk.cube_uv_reflection_fragment;
  const start=source.indexOf('vec4 textureCubeUV(');
  if(start<0||source.includes('samplePmremTile('))return;
  T.ShaderChunk.cube_uv_reflection_fragment=source.slice(0,start)+`
  vec3 samplePmremTile(sampler2D atlas,vec2 local,vec2 face,float mip){
    float size=exp2(max(4.0,mip));
    vec2 tile=face*size+vec2(max(4.0-mip,0.0)*48.0,4.0*(exp2(CUBEUV_MAX_MIP)-size));
    vec2 uv=(tile+local*(size-2.0)+1.0)*vec2(CUBEUV_TEXEL_WIDTH,CUBEUV_TEXEL_HEIGHT);
    return textureLod(atlas,uv,0.0).rgb;
  }
  vec4 textureCubeUV(sampler2D atlas,vec3 d,float roughness){
    vec3 a=abs(d);vec2 face,local;
    if(a.x>a.z && a.x>a.y){
      face=vec2(0.0,float(d.x<0.0));local=vec2(d.x>0.0?d.z:-d.z,d.y)/a.x;
    }else if(a.y>=a.x && a.y>=a.z){
      face=vec2(1.0,float(d.y<0.0));local=vec2(-d.x,d.y>0.0?-d.z:d.z)/a.y;
    }else{
      face=vec2(2.0,float(d.z<0.0));local=vec2(d.z>0.0?-d.x:d.x,d.y)/a.z;
    }
    local=0.5*local+0.5;
    float mip=clamp(roughnessToMip(roughness),cubeUV_m0,CUBEUV_MAX_MIP);
    float low=floor(mip),blend=mip-low;
    // The seven broadest lobes occupy adjacent 48-by-32 tiles. They share
    // their direction, footprint, face coordinates and gutter.
    if(mip<=4.0){
      vec2 uv=local*14.0+1.0+16.0*face+vec2((4.0-low)*48.0,4.0*(exp2(CUBEUV_MAX_MIP)-16.0));
      uv*=vec2(CUBEUV_TEXEL_WIDTH,CUBEUV_TEXEL_HEIGHT);
      vec3 color=textureLod(atlas,uv,0.0).rgb;
      if(blend>0.0)color=mix(color,textureLod(atlas,uv-vec2(48.0*CUBEUV_TEXEL_WIDTH,0.0),0.0).rgb,blend);
      return vec4(color,1.0);
    }
    vec3 color=samplePmremTile(atlas,local,face,low);
    if(blend>0.0)color=mix(color,samplePmremTile(atlas,local,face,low+1.0),blend);
    return vec4(color,1.0);
  }
#endif`;
}
export function detectHardware(renderer){
  const gl=renderer.getContext(),extension=gl.getExtension('WEBGL_debug_renderer_info');
  const name=String(gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL??gl.RENDERER));
  const threads=navigator.hardwareConcurrency||2,memory=navigator.deviceMemory||0;
  const tier=/swiftshader|llvmpipe|software|softpipe|microsoft basic render/i.test(name)?'software':
    /intel|mali|adreno|apple|iris|radeon.*graphics|powervr/i.test(name)||threads<=4||(memory&&memory<=4)?'integrated':'gpu';
  return {tier,name,threads,memory};
}
// Three expands shadowmap_pars_fragment after onBeforeCompile. Keep both
// kernels in the shared chunk; the material program key selects one at compile time.
export function installShadowKernel(){
  const key='shadowmap_pars_fragment',branch='#elif defined( SHADOWMAP_TYPE_PCF_SOFT )';
  if(T.ShaderChunk[key].includes('NG_SHADOW_FOUR'))return;
  T.ShaderChunk[key]=T.ShaderChunk[key].replace(branch,`#elif defined(SHADOWMAP_TYPE_PCF_SOFT) && defined(NG_SHADOW_FOUR)
    vec2 texel=1.0/shadowMapSize;
    vec2 f=fract(shadowCoord.xy*shadowMapSize+0.5);
    vec2 uv=shadowCoord.xy-f*texel;
    shadow=mix(mix(texture2DCompare(shadowMap,uv,shadowCoord.z),
                   texture2DCompare(shadowMap,uv+vec2(texel.x,0.),shadowCoord.z),f.x),
               mix(texture2DCompare(shadowMap,uv+vec2(0.,texel.y),shadowCoord.z),
                   texture2DCompare(shadowMap,uv+texel,shadowCoord.z),f.x),f.y);
    ${branch}`);
}
export function setSurfaceTier(mat,shortShadow,baseCoat){
  if(!mat?.isMeshStandardMaterial&&!mat?.isShadowMaterial)return;
  const defs=mat.defines ||= {};
  const omit=!!(baseCoat&&mat.isMeshPhysicalMaterial&&mat.clearcoat>0);
  if(('NG_SHADOW_FOUR' in defs)===shortShadow&&('NG_BASE_COAT' in defs)===omit)return;
  if(shortShadow)defs.NG_SHADOW_FOUR=1;else delete defs.NG_SHADOW_FOUR;
  if(omit)defs.NG_BASE_COAT=1;else delete defs.NG_BASE_COAT;
  mat.needsUpdate=true;
}
const registered=new WeakSet();
const highlightColour='vec3(0.78,0.42,0.10)';
export function registerSurfaceMaterial(mat,reflectiveFinish,daylightTexture){
  if(!mat||registered.has(mat))return;
  if(!mat.isMeshStandardMaterial)return;
  registered.add(mat);
  if(mat.userData.skyReflection&&daylightTexture){
    mat.envMap=daylightTexture;
    mat.envMapIntensity=mat.userData.skyReflection===true?1.18:mat.userData.skyReflection;
  }
  const customize=mat.onBeforeCompile.bind(mat),key=mat.customProgramCacheKey;
  const originalKey=mat.onBeforeCompile.toString();
  mat.customProgramCacheKey=function(){
    const base=key===T.Material.prototype.customProgramCacheKey?originalKey:key.call(this);
    return base+'|refl-v1';
  };
  mat.defaultAttributeValues={...mat.defaultAttributeValues,inspectionMask:[0]};
  mat.onBeforeCompile=(shader,context)=>{
    customize(shader,context);shader.uniforms.inspectionFade=inspectionFade;
    shader.fragmentShader='#ifdef NG_BASE_COAT\n#undef USE_CLEARCOAT\n#endif\n'+shader.fragmentShader;
    shader.vertexShader='attribute float inspectionMask; varying float inspectionWeight;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\ninspectionWeight=inspectionMask;');
    shader.fragmentShader='uniform float inspectionFade; varying float inspectionWeight;\n'+shader.fragmentShader;
    shader.uniforms.surfaceReflections=reflectiveFinish;
    shader.fragmentShader='uniform float surfaceReflections;\n'+shader.fragmentShader
      .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor *= surfaceReflections;')
      .replace('#include <opaque_fragment>',
        'outgoingLight=mix(totalDiffuse+totalEmissiveRadiance,outgoingLight,surfaceReflections);\n'+
        'if(inspectionWeight>0.0){float inspectionRim=pow(1.0-clamp(abs(dot(normal,normalize(vViewPosition))),0.0,1.0),2.5);\n'+
        'outgoingLight=mix(outgoingLight,'+highlightColour+',inspectionFade*(0.065+0.29*inspectionRim));}\n#include <opaque_fragment>');
  };
}
export function updateSurfaceEnvironment(mat,texture,rotation){
  if(!mat.userData.skyReflection)return;
  mat.envMap=texture;if(rotation)mat.envMapRotation.copy(rotation);
}

const largeParts=new Set(['fixed-wing-skin','main-flap','aft-flap','slat','krueger','spoiler','aileron',
  'stabilizer-trim','rudder','elevator','fan-cowl-moving-skin','translating-sleeve','fixed-cowl-crown','pylon']);
const hiddenParts=new Set(['fan-accessory-bay','cowl-door-inside','refuel-recess','refuel-door-liner',
  'installed-fan','inlet-liner','fixed-cascade-vanes','fixed-cascade-frames','nacelle-cut-faces',
  'cockpit-interior','hartwell-latch-row']);
// A 2K directional depth map covers the apron. Reuse actual outer-skin
// vertices, grouped into small spatial cells, to retain the silhouette without
// submitting tread grooves, microscopic holes and coincident interior rims.
function silhouetteIndex(geometry,start,count,target){
  const points=geometry.attributes.position,source=geometry.index?.array;
  const end=Math.min(start+count,source?.length??points.count);
  const b=geometry.boundingBox,span=b.getSize(new T.Vector3());
  const q=[span.x,span.y,span.z].map(length=>length?target/length:0),indexAt=i=>source?source[i]:i;
  const key=i=>(Math.round((points.getX(i)-b.min.x)*q[0])*(target+1)
    +Math.round((points.getY(i)-b.min.y)*q[1]))*(target+1)+Math.round((points.getZ(i)-b.min.z)*q[2]);
  const bins=new Map(),cell=new Int32Array(points.count);cell.fill(-1);
  for(let j=start;j<end;j++){
    const i=indexAt(j);
    if(cell[i]!==-1)continue;
    const k=key(i);cell[i]=k;
    let c=bins.get(k);
    if(!c){c={x:0,y:0,z:0,n:0,near:Infinity,vertex:i};bins.set(k,c);}
    c.x+=points.getX(i);c.y+=points.getY(i);c.z+=points.getZ(i);c.n++;
  }
  for(const c of bins.values()){c.x/=c.n;c.y/=c.n;c.z/=c.n;}
  for(let i=0;i<cell.length;i++){
    if(cell[i]===-1)continue;
    const c=bins.get(cell[i]);
    const d=(points.getX(i)-c.x)**2+(points.getY(i)-c.y)**2+(points.getZ(i)-c.z)**2;
    if(d<c.near){c.near=d;c.vertex=i;}
  }
  const indices=[];
  for(let j=start;j+2<end;j+=3){
    const a=bins.get(cell[indexAt(j)]).vertex,b=bins.get(cell[indexAt(j+1)]).vertex,c=bins.get(cell[indexAt(j+2)]).vertex;
    if(a!==b&&b!==c&&c!==a)indices.push(a,b,c);
  }
  return points.count>65535?new T.Uint32BufferAttribute(indices,1):new T.Uint16BufferAttribute(indices,1);
}
const shadowRanges=new WeakMap();
function useShadowSilhouette(mesh){
  const g=mesh.geometry;
  let byGroup=shadowRanges.get(g);
  if(!byGroup){
    byGroup=new Map();
    const groups=Array.isArray(mesh.material)?g.groups:[null];
    for(const group of groups){
      const range=group||g.drawRange;
      byGroup.set(group,silhouetteIndex(g,range.start,range.count,mesh.material?.name==='Tire'?30:58));
    }
    shadowRanges.set(g,byGroup);
  }
  mesh.userData.shadowTriangles=[...byGroup.values()].reduce((n,attr)=>n+attr.count/3,0);
  return byGroup;
}
export function applyShadowPolicy(mesh){
  if(!mesh.isMesh)return;
  mesh.receiveShadow=!mesh.userData.glazing;
  mesh.castShadow=false;
  if(mesh.userData.decal||mesh.userData.glazing||mesh.isInstancedMesh)return;
  const geometry=mesh.geometry,materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
  if(materials.every(m=>m.transparent&&m.opacity<.75))return;
  let parent=mesh,assembly,large=false;
  while(parent){
    if(hiddenParts.has(parent.name))return;
    if(largeParts.has(parent.name))large=true;
    if(parent.userData.part){assembly=parent;break;}
    parent=parent.parent;
  }
  if(!geometry.boundingBox)geometry.computeBoundingBox();
  const b=geometry.boundingBox,dx=b.max.x-b.min.x,dy=b.max.y-b.min.y,dz=b.max.z-b.min.z;
  let fullRanges;
  if(large)mesh.castShadow=Math.max(dx,dy,dz)>=12;
  else if(mesh.parent?.name==='nose-wheel-well'&&materials.some(m=>m.userData.wheelBayStructure)){
    mesh.castShadow=true;
  }else if(materials.some(m=>m.name==='Tire')){mesh.castShadow=true;fullRanges=useShadowSilhouette(mesh);}
  else if(mesh.name==='radome')mesh.castShadow=true;
  else if(assembly)switch(assembly.userData.part){
    case 'airframe':
      mesh.castShadow=mesh.parent===assembly&&dx>180&&dy>65;
      if(mesh.castShadow)fullRanges=useShadowSilhouette(mesh);
      break;
    case 'tail': mesh.castShadow=Math.max(dy,dz)>45&&dx>35;break;
    case 'engine': mesh.castShadow=mesh.parent?.name==='nacelle'&&dy>55&&dz>45;break;
    case 'gear': mesh.castShadow=dy>22&&dy>dx*1.4&&dy>dz*1.4;break;
  }
  if(mesh.castShadow)installMotionCaster(mesh,fullRanges);
}
