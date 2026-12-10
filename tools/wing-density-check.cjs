async function checkWing(){
  const {app,T}=window.phase11;
  const assert=(result,message)=>{if(!result)throw Error('Wing density: '+message);};
  const wings=app.assemblies.filter(a=>a.id==='wing').map(a=>a.group);
  const ray=new T.Raycaster();
  ray.layers.enableAll();
  const results=[],moving=[];
  app.root.updateMatrixWorld(true);
  for(const wing of wings){
    const fixed=wing.getObjectByName('fixed-wing-skin');
    const finish=fixed.getObjectByName('wing-access-covers-and-surge-vent');
    assert(finish?.isMesh&&finish.material.side===T.FrontSide&&!finish.material.transparent,'opaque exterior winding');
    const {sign,removed,vent,filler}=finish.userData.wingDetailProbe;
    assert(removed>0,'NACA opening was not cut in lower skin');
    const ranges=finish.userData.wingDetailRanges;
    const normal=i=>{
      const geo=finish.geometry,ix=geo.index.array,p=geo.attributes.position;
      const a=new T.Vector3().fromBufferAttribute(p,ix[i]);
      const b=new T.Vector3().fromBufferAttribute(p,ix[i+1]);
      const c=new T.Vector3().fromBufferAttribute(p,ix[i+2]);
      return b.sub(a).cross(c.sub(a)).normalize();
    };
    const counts={};
    for(const [kind,count,orient] of [['manhole',14,-1],['drip',6,-1],['drain',3,-1],['slat-inspection',8,-1],
      ['filler',1,1],['upper-inspection',4,1],['walk',1,1],['noStep',4,1],['exit-walkway',4,1]]){
      assert(ranges[kind]?.length===count,kind+' count on wing '+sign);
      for(const [start,length] of ranges[kind]){
        for(let i=start;i<start+length;i+=3)assert(normal(i).y*orient>.65,'reversed skin on '+kind+' / '+sign+' at '+i);
      }
      counts[kind]=count;
    }
    // Three's UV V axis points up the page. A triangle with front-facing
    // geometric winding must retain positive UV winding for upright lettering.
    for(const kind of ['fuelText','walk','noStep']){
      const g=finish.geometry,uv=g.attributes.uv,ix=g.index.array;
      for(const [first] of ranges[kind]){
        const pts=Array.from(ix.slice(first,first+3),i=>new T.Vector2().fromBufferAttribute(uv,i));
        assert(pts[1].sub(pts[0]).cross(pts[2].sub(pts[0]))>0,'mirrored stencil '+kind+' / '+sign);
      }
    }
    // Compare a vertical ray down the real recess to the unmodified adjacent
    // lower enamel. Only the recessed ramp should be visible in the cutout.
    const testM=finish.matrixWorld;
    const shoot=(x,z)=>{
      const eye=new T.Vector3(x,vent[1]-4,z).applyMatrix4(testM);
      ray.set(eye,new T.Vector3(0,1,0).transformDirection(testM));
      return ray.intersectObjects(fixed.children,false)[0];
    };
    let depthMin=Infinity;
    for(const dx of [-.7,0,.45])for(const dz of [-.6,0,.6]){
      const center=shoot(vent[0]+dx,vent[2]+dz);
      assert(center?.object===finish,'uncut skin occludes the vent');
      const idx=center.faceIndex*3;
      assert(ranges['naca-ramp'].some(([a,l])=>idx>=a&&idx<a+l),'front-face ray missed recessed ramp');
      const a=shoot(vent[0]+dx,vent[2]-sign*5),b=shoot(vent[0]+dx,vent[2]+sign*5);
      assert(a?.object!==finish&&b?.object!==finish&&a&&b,'adjacent lower skin absent');
      const d=finish.worldToLocal(center.point.clone()).y-
        (finish.worldToLocal(a.point.clone()).y+finish.worldToLocal(b.point.clone()).y)*.5;
      assert(d>1.35&&d<2.85,'NACA recess depth '+d);
      depthMin=Math.min(depthMin,d);
    }
    const fairings=[];
    wing.traverse(m=>{if(m.name==='track-fairing-inspection-covers')fairings.push(m);});
    assert(fairings.length===6,'three articulated track bodies per wing');
    for(const decal of fairings){
      const owner=decal.parent,src=owner.children.find(o=>o.uuid===decal.userData.fairingShell);
      assert(src&&src.isMesh&&['track-fairing-aft','track-fairing-fixed'].includes(owner.name),'fairing attachment');
      assert(decal.userData.wingDetailRanges['fairing-inspection'].length===2,'both flanks of fairing');
      const p=new T.Vector3().fromBufferAttribute(decal.geometry.attributes.position,0);
      moving.push({owner,decal,p,old:decal.localToWorld(p.clone()),mobile:owner.name==='track-fairing-aft'});
    }
    results.push({sign,counts,depthInches:+depthMin.toFixed(3),ventRays:9,shells:fairings.length,vent,filler});
  }
  // Exercise production transforms rather than testing a theoretical hinge.
  app.surfaces.set('flap',8);for(let i=0;i<60;i++)app.surfaces.update(.1);
  app.root.updateMatrixWorld(true);
  try{
    for(const f of moving){
      const actual=f.decal.localToWorld(f.p.clone()),parent=f.owner.localToWorld(f.p.clone());
      const distance=actual.distanceTo(f.old);
      assert(actual.distanceTo(parent)<1e-6&& (f.mobile?distance>.03:distance<1e-6),'track cover slips off shell');
    }
  }finally{
    app.surfaces.set('flap',0);for(let i=0;i<60;i++)app.surfaces.update(.1);
    app.root.updateMatrixWorld(true);app.invalidate();
  }
  const orig=app.livery,coats=[];
  // Switch through the normal UI so both the actual livery materials and
  // overwing registration decal visibility change through production code.
  async function select(name){
    if(name===app.livery)return;
    document.querySelector('[data-livery="'+name+'"]').click();
    const start=performance.now();
    while(app.livery!==name){
      if(performance.now()-start>30000)throw Error('Livery timeout '+name);
      await new Promise(r=>setTimeout(r,50));
    }
  }
  try{
    for(const coat of ['peacock','jinbei','plain']){
      await select(coat);
      for(const wing of wings){
        const sheet=wing.getObjectByName('wing-access-covers-and-surge-vent');
        const arrow=wing.getObjectByName('overwing-escape-arrows');
        const shown=m=>{for(let n=m;n;n=n.parent)if(!n.visible)return false;return !!m;};
        assert(shown(sheet)&&shown(arrow)&&sheet.geometry.attributes.uv?.count===sheet.geometry.attributes.position.count,'markings lost in '+coat);
      }
      coats.push(coat);
    }
  }finally{await select(orig);}
  return {wings:results,verifiedLiveries:coats};
}

module.exports=async function({run,pose,shot}){
  const result=await run('('+checkWing.toString()+')()');
  const wing=result.wings.find(w=>w.sign===1);
  await pose([wing.vent[0]-5,wing.vent[1],wing.vent[2]-15],[.35,-1.5,1.2],46);await shot('wing-underside-naca');
  await pose([740,811,358],[-1.3,-2.5,-1.4],47);await shot('wing-underside-tank-panels');
  await pose(wing.filler,[.35,1.05,.58],43);await shot('wing-upper-filler');
  await pose([659,806,117],[.55,2.2,1.25],48);await shot('wing-upper-exit-walkway');
  return result;
};
