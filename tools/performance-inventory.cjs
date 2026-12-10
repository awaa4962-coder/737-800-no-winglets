// Inventory the frame actually submitted by WebGL, including instancing,
// index ranges and material groups. Scene-graph triangle counts alone include
// hidden meshes and omit the cost of drawing repeated geometry.
module.exports = async function inventory() {
  const T=await import('three');
  const {scene,cam,renderer:r}=inspection;
  const cleanup=[],draws=[],textures=new Map();
  const root=scene.children.find(o=>o.children.some(n=>n.userData.part));
  let previous=0;
  function describe(o) {
    const labels=[];
    for(let n=o;n&&n!==scene;n=n.parent)if(n.name||n.userData.part)labels.unshift(n.name||n.userData.part);
    return labels.join('/')||o.type;
  }
  function maps(mat) {
    if(!mat)return;
    const uniforms=r.properties.get(mat).uniforms||{};
    for(const [key,t] of [...Object.entries(mat),...Object.entries(uniforms).map(([k,u])=>[k,u.value])]){
      if(!t?.isTexture||t.isRenderTargetTexture||key==='envMap'||!t.image?.width||!t.image.height)continue;
      const id=t.source?.uuid||t.uuid;
      if(!textures.has(id))textures.set(id,{name:t.name||key,width:t.image.width,height:t.image.height,bytes:t.image.width*t.image.height*4});
    }
  }
  root.traverse(o=>{for(const m of [].concat(o.material||[]))maps(m)});
  let casterTriangles=0;
  root.traverseVisible(o=>{
    if(!o.isMesh||!o.castShadow)return;
    const g=o.geometry,entries=g.index?.count??g.attributes.position.count;
    casterTriangles+=o.userData.shadowTriangles??Math.min(entries,g.drawRange.count)/3*(o.isInstancedMesh?o.count:1);
  });
  scene.traverse(o=>{
    if(!o.isMesh&&!o.isLine&&!o.isSprite)return;
    const after=o.onAfterRender;
    o.onAfterRender=function(rr,s,c,g,m,...rest){
      const triangles=r.info.render.triangles-previous;
      previous=r.info.render.triangles;
      draws.push({node:describe(this),material:m.name||m.type,triangles,side:m.side});
      after.call(this,rr,s,c,g,m,...rest);
    };
    cleanup.push(()=>{o.onAfterRender=after;});
  });
  // Count this software GPU's actual shadow submissions by differencing the
  // same pose with the cached shadow and with a fresh directional shadow map.
  let counts,shadowTriangles;
  try{
    r.info.autoReset=false;r.shadowMap.needsUpdate=false;r.info.reset();
    r.render(scene,cam);
    counts={calls:r.info.render.calls,triangles:r.info.render.triangles};
    for(const restore of cleanup.splice(0))restore();
    r.info.reset();r.shadowMap.needsUpdate=true;
    r.render(scene,cam);shadowTriangles=r.info.render.triangles-counts.triangles;
  }finally{r.info.autoReset=true;for(const restore of cleanup)restore();}
  const oneFrame=draws;
  const doubleTriangles=oneFrame.filter(d=>d.side===T.DoubleSide).reduce((a,d)=>a+d.triangles,0);
  const measured=oneFrame.reduce((a,d)=>a+d.triangles,0);
  const sideShare=measured?doubleTriangles/measured:0;
  const textureBytes=Array.from(textures.values()).reduce((a,t)=>a+t.bytes,0);
  return {...counts,shadowTriangles,casterTriangles,doubleTriangles,measured,sideShare,textureBytes,textures:[...textures.values()].sort((a,b)=>b.bytes-a.bytes),
    top:oneFrame.sort((a,b)=>b.triangles-a.triangles).slice(0,60)};
};
