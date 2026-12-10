// Read the interpolated production art coordinate from actual CAD skin triangles.
// The observation pass replaces the final colour only. It uses a private target
// and the same material compiler (including the production cylinder mapping).
module.exports = async function survey() {
  const T=await import('three'),{default:cad}=await import('cad-data');
  const {root,renderer:r}=inspection.scene.userData.lessonApp;
  let body;root.traverse(o=>{if(o.userData.paintedBarrel&&Array.isArray(o.material))body=o;});
  if(!body)throw Error('No split-material airframe skin');
  const materials=body.material.map((source,i)=>{
    const m=source.clone();
    m.onBeforeCompile=(shader,renderer)=>{
      source.onBeforeCompile.call(source,shader,renderer);
      if(!shader.fragmentShader.includes('vLiveryUv'))throw Error('Production art lookup varying is absent');
      shader.fragmentShader=shader.fragmentShader.replace(/}\s*$/, [
        'float probeV = clamp(vLiveryUv.y, 0.0, 1.0) * 255.0;',
        'gl_FragColor = vec4(fract(probeV), floor(probeV)/255.0, 0.5, 1.0);','}'].join('\n'));
    };
    m.customProgramCacheKey=()=>source.customProgramCacheKey()+'-observed-'+i;
    return m;
  });
  const isolated=new T.Scene(),mesh=new T.Mesh(body.geometry,materials);isolated.add(mesh);
  const target=new T.WebGLRenderTarget(1,1,{type:T.UnsignedByteType,depthBuffer:true});
  const old=r.getRenderTarget(),color=r.getClearColor(new T.Color()),alpha=r.getClearAlpha();
  const cam=new T.OrthographicCamera(-.02,.02,.02,-.02,.1,900),rgba=new Uint8Array(4),rows=[];
  try{
    r.setRenderTarget(target);r.setClearColor(0,0);
    for(const x of [330,1091]){
      const i=cad.body.findIndex(a=>a[0]>=x);
      const a=cad.body[i-1],b=cad.body[i],t=(x-a[0])/(b[0]-a[0]);
      const lo=a[1]+t*(b[1]-a[1]),hi=a[2]+t*(b[2]-a[2]);
      for(const side of [1,-1])for(const deg of [12,24,45,90,135,156,168]){
        const y=(hi+lo+(hi-lo)*Math.cos(deg*Math.PI/180))*.5;
        cam.position.set(x,y,side*260);cam.up.set(0,1,0);cam.lookAt(x,y,0);cam.updateMatrixWorld();
        r.clear();r.render(isolated,cam);r.readRenderTargetPixels(target,0,0,1,1,rgba);
        if(rgba[3]!==255||Math.abs(rgba[2]-128)>1)throw Error('No skin visible at '+[x,side,deg,rgba]);
        const v=(rgba[1]+rgba[0]/255)/255,unwrapped=(side===1?1:.5)-v;
        const angle=unwrapped*360;
        const error=Math.abs(deg-angle);
        rows.push({x,side,deg,y,atlasV:v,equivalentDegrees:angle,error});
        if(error>3.5)throw Error('Crown or keel unwrap differs from the physical station: '+JSON.stringify(rows.at(-1)));
      }
    }
  }finally{
    r.setRenderTarget(old);r.setClearColor(color,alpha);target.dispose();for(const m of materials)m.dispose();
    inspection.scene.userData.lessonApp.invalidate();
  }
  const gradients=[];
  for(const x of [330,1091])for(const side of [1,-1]){
    const s=rows.filter(p=>p.x===x&&p.side===side);
    for(let i=1;i<s.length;i++){
      const scale=(s[i].equivalentDegrees-s[i-1].equivalentDegrees)/(s[i].deg-s[i-1].deg);
      if(scale<.76||scale>1.24)throw Error('Locally stretched painted skin: '+[x,side,s[i].deg,scale]);
      gradients.push(scale);
    }
  }
  return {samples:rows,minAngularScale:Math.min(...gradients),maxAngularScale:Math.max(...gradients)};
};
