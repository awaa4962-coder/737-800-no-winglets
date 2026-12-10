import {submit,runSync} from './workers/pool.js';
import * as T from 'three';

// The colour bitmap remains available to standard materials and printed
// variants. The GPU tile contains height (R), roughness (G), and linear
// luminance (B) so a close-up can reuse one filtered sample for all three.
const finishes={
  brushed:['brushed',0xc8cdd0,.83,.48],cast:['cast',0xaaa69d,.66,.78],
  black:['anodized',0x34393b,.68,.52],red:['anodized',0xa93634,.64,.46],
  blue:['anodized',0x336490,.66,.48],chrome:['brushed',0xe1e3e5,.96,.25],
  braid:['braid',0xb8bbb9,.82,.66],primer:['primer',0xa6a775,.28,.74],
  carbon:['carbon',0x413f3b,.12,.94],conduit:['conduit',0x323638,.06,.85],
};
const tiles=new Map(),materials=new Map(),tileColours=new WeakMap(),prepared=new Map(),jobs=new Map();
const baseKinds=Object.keys(finishes);
export function addFinishes(specs){Object.assign(finishes,specs);}
export function preparePBRTextures(kinds=baseKinds){
  const styles=new Set(kinds.map(kind=>finishes[kind][0]));
  const pending=[];
  for(const style of styles){
    if(tiles.has(style)||prepared.has(style))continue;
    if(!jobs.has(style))jobs.set(style,submit('pbr',{style}).then(pixels=>{
      if(!tiles.has(style))prepared.set(style,pixels);
    }).finally(()=>jobs.delete(style)));
    pending.push(jobs.get(style));
  }
  return Promise.all(pending);
}
function tile(style){
  if(tiles.has(style))return tiles.get(style);
  const size=128;
  function raster(){const c=document.createElement('canvas');c.width=c.height=size;return c.getContext('2d');}
  const colour=raster(),relief=raster(),pixels=prepared.get(style)||runSync('pbr',{style});
  prepared.delete(style);
  colour.putImageData(new ImageData(pixels.albedo,size,size),0,0);
  relief.putImageData(new ImageData(pixels.data,size,size),0,0);
  const map=new T.CanvasTexture(colour.canvas),packed=new T.CanvasTexture(relief.canvas);
  map.name=style+' albedo';map.colorSpace=T.SRGBColorSpace;packed.name=style+' height, roughness and luminance';
  for(const t of [map,packed]){
    t.wrapS=t.wrapT=T.RepeatWrapping;
    t.anisotropy=t===map?4:style==='canvas'||style==='braid'?2:1;
    if(style==='braid'||style==='conduit')t.repeat.set(4,2);
    else if(style==='canvas'||style==='brushed')t.repeat.set(2,2);
  }
  const result={map,packed};tiles.set(style,result);tileColours.set(packed,map);return result;
}
class MaintenanceFinish extends T.MeshStandardMaterial{
  tileMode(){
    const packed=this.roughnessMap;
    if(!packed||this.bumpMap!==packed||!tileColours.has(packed))return 0;
    const colour=this.map;
    return colour===tileColours.get(packed)&&colour.channel===packed.channel&&
      colour.offset.equals(packed.offset)&&colour.repeat.equals(packed.repeat)&&
      colour.rotation===packed.rotation&&colour.center.equals(packed.center)?2:1;
  }
  customProgramCacheKey(){return 'maintenance-tile-v1-'+this.tileMode();}
  onBeforeCompile(shader){
    const mode=this.tileMode();
    if(!mode)return;
    const sample='vec4 maintenanceTile = texture2D(roughnessMap, vRoughnessMapUv);';
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <map_fragment>',sample+'\n'+(mode===2?
        'diffuseColor.rgb *= maintenanceTile.b;':'#include <map_fragment>'))
      .replace('#include <roughnessmap_fragment>','float roughnessFactor = roughness * maintenanceTile.g;');
    // Fragment derivatives use the same filtered neighbouring texels as the
    // roughness sample. The stock relief basis still handles double-sided and
    // mirrored meshes. An independent normal map keeps its normal-map path.
    if(!this.normalMap)shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',
      'normal = perturbNormalArb(-vViewPosition, normal, bumpScale * vec2(dFdx(maintenanceTile.r), dFdy(maintenanceTile.r)), faceDirection);');
  }
}
export function pbr(kind){
  if(materials.has(kind))return materials.get(kind);
  const spec=finishes[kind];
  if(!spec)throw new RangeError('Unknown maintenance finish '+kind);
  const [style,color,metalness,roughness]=spec,{map,packed}=tile(style);
  const bumpScale=style==='foil'?.055:style==='braid'||style==='conduit'?.024:.012;
  const m=new MaintenanceFinish({color,metalness,roughness,map,bumpMap:packed,roughnessMap:packed,
    bumpScale});
  m.name='Maintenance '+kind;m.userData.pbrKind=kind;
  if(metalness>=.25)m.userData.skyReflection=kind==='chrome'?1.08:.88;
  materials.set(kind,m);return m;
}
