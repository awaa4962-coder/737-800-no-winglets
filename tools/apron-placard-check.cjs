// Runs in the application document. Probe the physical moving leaves in metres,
// including each glyph region's outer edges and its contact with the underlying part.
module.exports=async function checkApronPlacards(app){
  const T=await import('three'),result=[];
  const V=()=>new T.Vector3(),weights=[[1/3,1/3,1/3],[.96,.02,.02],[.02,.96,.02],[.02,.02,.96]];
  const signCells=new Map([[0,'EXIT'],[3,'SLIDE ARMED']]);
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
      const ray=new T.Raycaster();
      for(let i=0;i<g.index.count;i+=3){
        const faces=[0,1,2].map(k=>g.index.getX(i+k));
        const atlasCell=Math.floor((1-uv.getY(faces[0]))*1024/48);
        const label=signCells.get(atlasCell);if(!label)continue;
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
      for(const label of signCells.values()){
        const r=records.get(label);if(!r?.rays)throw Error('Unprobed placard '+label);
        result.push({...r,minMm:+r.minMm.toFixed(3),maxMm:+r.maxMm.toFixed(3)});
      }
    }finally{await app.panels.set(id,prior,true);}
  }
  return result;
};
