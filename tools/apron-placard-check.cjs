// Runs in the application document. Probe the physical moving leaves in metres,
// including each glyph region's outer edges and its contact with the underlying part.
module.exports=async function checkApronPlacards(app){
  const T=await import('three'),result=[];
  const V=()=>new T.Vector3(),weights=[[1/3,1/3,1/3],[.96,.02,.02],[.02,.96,.02],[.02,.02,.96]];
  const selected=['EXIT','SLIDE ARMED'];
  function mipProbe(original){
    // A sentinel atlas makes contamination measurable even when neighbouring
    // production signs use similar shades. Use the actual placard shader.
    const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=480;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#00ff00';ctx.fillRect(0,0,1024,480);
    ctx.fillStyle='#ff0000';ctx.fillRect(0,48,512,48); // EXIT
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
    const geometry=new T.PlaneGeometry(2,2),mat=new T.MeshStandardMaterial({map,metalness:0,roughness:1,toneMapped:false});
    mat.onBeforeCompile=original.onBeforeCompile;
    mat.customProgramCacheKey=()=>original.customProgramCacheKey()+'-atlas-sentinel';
    const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,4);
    camera.position.z=1;scene.add(new T.AmbientLight(0xffffff,Math.PI),new T.Mesh(geometry,mat));
    const renderer=app.renderer,target=renderer.getRenderTarget(),viewport=renderer.getViewport(new T.Vector4()),
      scissor=renderer.getScissor(new T.Vector4()),scissored=renderer.getScissorTest();
    const rt=new T.WebGLRenderTarget(8,4);rt.texture.colorSpace=T.SRGBColorSpace;
    const pixels=new Uint8Array(4),samples=[];
    try{
      renderer.setRenderTarget(rt);renderer.setViewport(0,0,8,4);renderer.setScissorTest(false);
      const uv=geometry.attributes.uv;
      for(const texelsPerPixel of [1,4,8,16,32])for(const edge of [50,94]){
        for(let k=0;k<4;k++)uv.setXY(k,(256+(k%2-.5)*8*texelsPerPixel)/1024,1-edge/480);
        uv.needsUpdate=true;
        renderer.render(scene,camera);renderer.readRenderTargetPixels(rt,4,2,1,1,pixels);
        if(pixels[0]<130||pixels[1]>3||pixels[2]>3)throw Error('Doorway mip bleed '+texelsPerPixel+' / '+edge+' / '+pixels);
        samples.push({texelsPerPixel,edge,pixel:[...pixels]});
      }
      // A deliberately unguarded production-style sampler must fail the far
      // probe, demonstrating that the fixture really samples across the edge.
      const control=new T.MeshStandardMaterial({map,metalness:0,roughness:1,toneMapped:false});
      try{
        scene.children[1].material=control;renderer.render(scene,camera);
        renderer.readRenderTargetPixels(rt,4,2,1,1,pixels);
        if(pixels[1]<12)throw Error('Unfiltered mip test did not span its neighbour: '+pixels);
      }finally{control.dispose();}
      return {guarded:samples,unguarded:[...pixels]};
    }finally{
      renderer.setRenderTarget(target);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(scissored);
      rt.dispose();mat.dispose();map.dispose();geometry.dispose();
    }
  }
  for(const id of ['door-l1','door-r1','door-l2','door-r2']){
    const entry=app.panels.get(id),prior=entry.target;
    await app.panels.set(id,1,true);
    try{
      app.root.updateWorldMatrix(true,true);
      const lettering=entry.leaf.getObjectByName('door-opening-and-slide-placards');
      const moulding=entry.leaf.getObjectByName('moulded-door-liner-and-slide-bustle');
      if(!lettering||!moulding)throw Error('Missing placard or liner on '+id);
      const neighbours=entry.leaf.getObjectsByProperty('isMesh',true)
        .filter(m=>m!==lettering&&!m.userData.renderBatch&&!m.material.transparent);
      const g=lettering.geometry,{position,uv}=g.attributes,records=new Map();
      const atlas=lettering.material.map,{width,height}=atlas.image,rects=atlas.userData.placardRects;
      if(width!==1024||height!==480||Object.keys(rects).length!==19)throw Error('Wrong doorway atlas allocation');
      const ctx=atlas.image.getContext('2d');
      for(const [key,r] of Object.entries(rects)){
        const long=key.startsWith('MAX LOAD'),origin=long?0:Math.floor(r[0]/512)*512,last=origin+(long?1024:512);
        if(r[0]-origin<8||last-r[2]<8||r[3]-r[1]!==44)throw Error('Missing glyph gutter '+key);
        const row=Math.floor(r[1]/48)*48,background=ctx.getImageData(origin+2,row+2,1,1).data;
        for(const mip of [4,8]){
          const edge=ctx.getImageData(Math.floor(r[0]/mip)*mip,row,mip,mip).data;
          for(let j=0;j<edge.length;j+=4)if(edge[j]!==background[0]||edge[j+1]!==background[1]||edge[j+2]!==background[2])throw Error('MIP gutter bleed '+key);
        }
      }
      const mip=id==='door-l1'?mipProbe(lettering.material):undefined;
      const ray=new T.Raycaster();
      for(let i=0;i<g.index.count;i+=3){
        const faces=[0,1,2].map(k=>g.index.getX(i+k));
        const u=faces.reduce((v,k)=>v+uv.getX(k),0)*width/3;
        const v=(1-faces.reduce((v,k)=>v+uv.getY(k),0)/3)*height;
        const label=selected.find(key=>{const [l,t,r,b]=rects[key];return u>=l&&u<=r&&v>=t&&v<=b;});
        if(!label)continue;
        const record=records.get(label)||{id,label,rays:0,minMm:Infinity,maxMm:0};records.set(label,record);
        const local=faces.map(k=>V().fromBufferAttribute(position,k));
        const tri=local.map(p=>lettering.localToWorld(p.clone()));
        const n=T.Triangle.getNormal(...tri,V());
        const interior=V().set(0,0,-Math.sign(local[0].z)).transformDirection(lettering.matrixWorld);
        if(n.dot(interior)<0)n.negate();
        for(const [a,b,c] of weights){
          const p=V().addScaledVector(tri[0],a).addScaledVector(tri[1],b).addScaledVector(tri[2],c);
          ray.set(p.clone().addScaledVector(n,.016),n.clone().negate());ray.near=0;ray.far=.036;
          const ink=ray.intersectObject(lettering,false)[0],support=ray.intersectObject(moulding,false)[0];
          const blocked=ray.intersectObjects(neighbours,false)[0];
          if(!ink||!support||!blocked||blocked.distance<ink.distance-.00005)throw Error('Obstructed '+id+' '+label);
          const mm=(support.distance-ink.distance)*1000;
          if(mm<1.6||mm>3.65)throw Error('Placard lift '+id+' '+label+' '+mm.toFixed(2)+' mm');
          record.rays++;record.minMm=Math.min(record.minMm,mm);record.maxMm=Math.max(record.maxMm,mm);
        }
      }
      for(const label of selected){
        const r=records.get(label);if(!r?.rays)throw Error('Unprobed placard '+label);
        result.push({...r,...(mip&&label==='EXIT'?{mip}:{}),minMm:+r.minMm.toFixed(3),maxMm:+r.maxMm.toFixed(3)});
      }
    }finally{await app.panels.set(id,prior,true);}
  }
  return result;
};
