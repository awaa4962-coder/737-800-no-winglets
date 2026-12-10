import * as T from 'three';

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=v(0,1,0),across=v(0,0,1);

// The same indexed strip is unreeled and reeled back. Cable coordinates are
// measured along the full fitted route, so corrugations do not swim as it pays out.
export function hoseMesh(group,name,material,radius,{ribbed=false,sides=12}={}){
  const rings=ribbed?192:52,stride=sides+1,count=(rings+1)*stride;
  const geometry=new T.BufferGeometry();
  const pos=new T.Float32BufferAttribute(count*3,3).setUsage(T.DynamicDrawUsage);
  const nor=new T.Float32BufferAttribute(count*3,3).setUsage(T.DynamicDrawUsage);
  const colors=new T.Float32BufferAttribute(count*3,3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',pos);geometry.setAttribute('normal',nor);
  if(ribbed)geometry.setAttribute('color',colors);
  const indices=[],cs=[],sn=[];
  for(let j=0;j<stride;j++){cs.push(Math.cos(2*Math.PI*j/sides));sn.push(Math.sin(2*Math.PI*j/sides));}
  for(let i=0;i<rings;i++)for(let j=0;j<sides;j++){
    const k=i*stride+j;indices.push(k,k+1,k+stride,k+1,k+stride+1,k+stride);
  }
  geometry.setIndex(indices);
  const mesh=new T.Mesh(geometry,material);group.add(mesh);mesh.name=name;mesh.visible=false;mesh.frustumCulled=false;
  const nodes=Array.from({length:8},()=>v()),curve=new T.CatmullRomCurve3(nodes);
  const center=v(),tangent=v(),side=v(),cross=v(),last=v(),next=v(),dir=v();
  const centerline=Array.from({length:rings+1},()=>v());
  const previousNodes=nodes.map(()=>v(Infinity,Infinity,Infinity));
  let previous=-1,previousProjector;
  function sample(t,out,project){
    curve.getPoint(t,out);
    if(project)project(out);
  }
  function draw(fraction,project){
    mesh.visible=fraction>.001;
    if(!mesh.visible){previous=0;return false;}
    let moved=previous!==fraction||project!==previousProjector;
    for(let i=0;i<nodes.length&&!moved;i++)moved=nodes[i].distanceToSquared(previousNodes[i])>=1e-10;
    if(!moved)return false;
    previous=fraction;previousProjector=project;
    for(let i=0;i<nodes.length;i++)previousNodes[i].copy(nodes[i]);
    let distance=0;
    for(let i=0;i<=rings;i++){
      const t=fraction*i/rings;
      sample(t,center,project);centerline[i].copy(center);
      sample(Math.min(1,t+.00035),next,project);
      if(t>.99965){sample(t-.00035,last,project);tangent.subVectors(center,last);}
      else tangent.subVectors(next,center);
      tangent.normalize();
      // Parallel-transport the ring basis at elbows, including a vertical plug.
      if(i===0)side.crossVectors(tangent,Math.abs(tangent.y)>.87?across:up).normalize();
      else side.addScaledVector(tangent,-side.dot(tangent)).normalize();
      cross.crossVectors(tangent,side).normalize();
      if(i)distance+=center.distanceTo(centerline[i-1]);
      const phase=distance*2*Math.PI/.066,crest=ribbed?(1+Math.cos(phase))*.5:0;
      const r=radius*(1+.074*crest),brightness=.62+.38*crest;
      for(let j=0;j<stride;j++){
        dir.copy(side).multiplyScalar(cs[j]).addScaledVector(cross,sn[j]);
        const k=i*stride+j;pos.setXYZ(k,center.x+r*dir.x,center.y+r*dir.y,center.z+r*dir.z);
        nor.setXYZ(k,dir.x,dir.y,dir.z);
        if(ribbed)colors.setXYZ(k,brightness,brightness,brightness);
      }
    }
    pos.needsUpdate=nor.needsUpdate=true;if(ribbed)colors.needsUpdate=true;
    return true;
  }
  return {mesh,nodes,draw,centerline,tip:centerline[rings],direction:tangent};
}

// DXF wing stations are [semispan, leading/trailing edge, lower/upper skin].
// Each tank has its own planform, with the liquid level below the upper skin.
export function fuelTanks(group,app,wingRows){
  const world=(x,y,z)=>app.root.localToWorld(v(x,y,z));
  function tank(name,sections,color){
    const material=new T.MeshBasicMaterial({color,transparent:true,opacity:.45,depthTest:false,depthWrite:false,side:T.DoubleSide});
    const stations=sections.map(([span,le,te,lo,hi])=>{
      const chord=te-le;
      return [world(le+.23*chord,lo,span),world(te-.29*chord,lo,span),
        world(le+.23*chord,hi,span),world(te-.29*chord,hi,span)];
    });
    const pos=new T.Float32BufferAttribute(stations.length*4*3,3);
    const geometry=new T.BufferGeometry();geometry.setAttribute('position',pos);
    const ix=[];
    for(let i=0;i<stations.length-1;i++)for(const [a,b] of [[0,1],[1,3],[3,2],[2,0]]){
      const j=4*i;ix.push(j+a,j+b,j+a+4,j+b,j+b+4,j+a+4);
    }
    for(const j of [0,4*(stations.length-1)])ix.push(j,j+1,j+2,j+2,j+1,j+3);
    geometry.setIndex(ix);
    const mesh=new T.Mesh(geometry,material);mesh.name='apron-tank-'+name;mesh.renderOrder=6;mesh.frustumCulled=false;group.add(mesh);mesh.visible=false;
    let previous=-1;
    const mark=v();
    return {mesh,set(f,on){
      mesh.visible=Boolean(on)&&f>.0001;if(!mesh.visible||previous===f)return;
      previous=f;mesh.userData.fillFraction=f;
      stations.forEach(([a,b,c,d],i)=>{
        const at=4*i;pos.setXYZ(at,a.x,a.y,a.z);pos.setXYZ(at+1,b.x,b.y,b.z);
        mark.lerpVectors(a,c,f);pos.setXYZ(at+2,mark.x,mark.y,mark.z);
        mark.lerpVectors(b,d,f);pos.setXYZ(at+3,mark.x,mark.y,mark.z);
      });pos.needsUpdate=true;
    }};
  }
  const wings=wingRows.filter(r=>r[0]>=66&&r[0]<=570);
  function rows(sign){
    return wings.map(([s,le,te,lo,hi])=>[sign*s,le,te,lo+.21*(hi-lo),hi-.22*(hi-lo)]);
  }
  const root=wings[0],[,le,te,lo,hi]=root;
  const center=[-root[0],root[0]].map(s=>[s,le,te,lo+.21*(hi-lo),hi-.22*(hi-lo)]);
  return [tank('MAIN 1',rows(1),0x30ddd1),tank('CENTER',center,0xeeb13c),tank('MAIN 2',rows(-1),0x4aace9)];
}
