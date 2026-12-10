import * as T from 'three';

// Axial stations share the fan and nozzle datums of the aircraft installation.
// The wall spacing between these datums is an educational reconstruction.
export const fanX=496.4, axisY=758.5, axisZ=191.5;
// Every engine-study axis is in metres; the installation drawing is in inches.
export const axialScale=1/.0254, radialScale=axialScale;
export const studyX=cadX=>(cadX-fanX)/axialScale-1.42;
export const coldExit=studyX(609.3);
const afterbody=studyX(589), fullTurn=2*Math.PI;
const sections=[
  // x, inner flow surface, outer flow surface, fraction of installed lip shape
  [fanX,.47,30.235/radialScale,0],[502.7,.493,30.235/radialScale,0],[505,.510,30.235/radialScale,0],[505.6,.516,.775,0],
  [509.5,.546,.793,.03],[515.8,.572,.810,.08],[521.6,.603,.829,.14],
  [531.8,.641,.850,.20],[543.9,.665,.865,.27],[555.5,.677,.870,.34],
  [568.1,.657,.861,.44],[579.7,.628,.843,.55],[589,23.7/radialScale,.831,.68],
  [598.6,(23.7-1.6*(598.6-589)/(609.3-589))/radialScale,.814,.83],[609.3,22.1/radialScale,.797,1]
].map(([cadX,ri,ro,fit])=>[studyX(cadX),ri,ro,fit]);
const angles=64;
export const outerWallXs=sections.filter(s=>s[0]>=studyX(505)).map(s=>s[0]);
const grey=new T.Color(0x566068),fairing=new T.Color(0x776f65),rim=new T.Color(0x9da5a7);
const cutFace=new T.Color(0x566568),back=new T.Color(0x373c40),vane=new T.Color(0x777b77);
const surface=new T.MeshStandardMaterial({vertexColors:true,metalness:.38,roughness:.49});
const linerSurface=new T.MeshStandardMaterial({color:0xadb4b7,vertexColors:true,metalness:.10,roughness:.88});
const mix=T.MathUtils.lerp;

// Samples are in engine-study coordinates. Both the mesh and its airflow use
// this exact lookup, including the tilted, flattened installed nozzle lip.
export function ductSampler(fitOuter){
  const rows=sections.map(([x,ri,ro,fit])=>{
    const row=[];
    for(let j=0;j<angles;j++){
      const a=j*fullTurn/angles,s=Math.sin(a),c=Math.cos(a);
      const inner=new T.Vector3(x,ri*s,ri*c);
      const outer=new T.Vector3(x,ro*s,ro*c);
      if(fitOuter)fitOuter(x,a,fit,outer);
      row.push([inner,outer]);
    }
    return row;
  });
  const v0=new T.Vector3(),v1=new T.Vector3();
  return function sample(x,f,a,out){
    const j=T.MathUtils.euclideanModulo(a,fullTurn)*angles/fullTurn,j0=Math.floor(j)%angles,j1=(j0+1)%angles;
    let n=0;while(n<sections.length-2&&x>sections[n+1][0])n++;
    const t=T.MathUtils.clamp((x-sections[n][0])/(sections[n+1][0]-sections[n][0]),0,1);
    function at(i,v){
      const lo=rows[i][j0],hi=rows[i][j1],k=j-Math.floor(j);
      v.set(mix(mix(lo[0].x,lo[1].x,f),mix(hi[0].x,hi[1].x,f),k),
            mix(mix(lo[0].y,lo[1].y,f),mix(hi[0].y,hi[1].y,f),k),
            mix(mix(lo[0].z,lo[1].z,f),mix(hi[0].z,hi[1].z,f),k));
    }
    at(n,v0);at(n+1,v1);out.lerpVectors(v0,v1,t);
    out.x+=x-T.MathUtils.clamp(x,sections[0][0],coldExit);
    return out;
  };
}

// Slice the section of the nacelle between its painted skin and the cold-flow
// liner. The rounded inlet nose and the trailing lip both belong to this loop.
const sectionMaterial=new T.MeshStandardMaterial({color:0x899399,metalness:.25,roughness:.59,side:T.DoubleSide});
export function sectionFace(contour,a){
  const sa=Math.sin(a),ca=Math.cos(a),points=[];
  for(const v of contour)if(!points.length||v.distanceToSquared(points.at(-1))>1e-10)points.push(v);
  if(points[0].distanceToSquared(points.at(-1))<1e-10)points.pop();
  const outline=points.map(v=>new T.Vector2(v.x,v.y*sa+v.z*ca));
  const g=new T.BufferGeometry().setFromPoints(points);
  g.setIndex(T.ShapeUtils.triangulateShape(outline,[]).flat());g.computeVertexNormals();
  return new T.Mesh(g,sectionMaterial);
}

// The upper services fairing and lower latch beam bridge the cold annulus.
// Their roots follow both fitted flow surfaces, including the skewed cold lip.
// They sit on the fixed structure, outside the angular sweep of the blocker doors.
export function ductBifurcations(sample,lowerPortion=null){
  const group=new T.Group(),metal=new T.MeshStandardMaterial({
    color:0x8d9290,metalness:.42,roughness:.57,side:T.DoubleSide
  });
  group.name='fixed-duct-bifurcations';
  let xs=outerWallXs.filter(x=>x>=studyX(515.8));
  const seam=studyX(543.9);
  if(lowerPortion)xs=xs.filter(x=>lowerPortion==='fore'?x<=seam:x>=seam);
  for(const [name,angle,halfWidth] of [['upper',Math.PI/2,.115],['lower',3*Math.PI/2,.031]]){
    if(lowerPortion&&name!=='lower')continue;
    const positions=[],indices=[],v=new T.Vector3();
    function surface(rows,cols,at){
      const start=positions.length/3;
      for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
        at(i,j,v);positions.push(v.x,v.y,v.z);
        if(i&&j){const k=start+i*(cols+1)+j;indices.push(k-cols-2,k-1,k,k-cols-2,k,k-cols-1)}
      }
    }
    function point(i,f,side,out){
      const x=xs[i],nose=T.MathUtils.smoothstep(x,studyX(515.8),studyX(537));
      const tail=T.MathUtils.smoothstep(x,studyX(580),coldExit);
      const width=halfWidth*(.06+.94*nose)*(1-.84*tail)*(.87+.13*f);
      const across=lowerPortion==='positive'?(side+1)*.5:lowerPortion==='negative'?(side-1)*.5:side;
      return sample(x,f,angle+across*width,out);
    }
    for(const side of [-1,1])surface(xs.length-1,4,(i,j,out)=>point(i,j/4,side,out));
    for(const fraction of [0,1])surface(xs.length-1,4,(i,j,out)=>point(i,fraction,j/2-1,out));
    for(const i of [0,xs.length-1])surface(4,4,(k,j,out)=>point(i,k/4,j/2-1,out));
    // The removable quarter ends exactly on this plane. The internal web
    // supplies the exposed cut face; its edges are inside the closed fairing.
    surface(xs.length-1,4,(i,j,out)=>point(i,j/4,0,out));
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setIndex(indices);g.computeVertexNormals();
    const wall=new T.Mesh(g,metal);wall.name=lowerPortion?'service-latch-beam-'+lowerPortion:'duct-'+name+'-bifurcation';
    wall.userData.flowOccluder=true;group.add(wall);
  }
  return group;
}

export function ductSector(sample,start,arc,sleeveStart=null,doorEnd=null,serviceSeam=null){
  const positions=[],colors=[],indices=[],p=new T.Vector3();
  const sector=new T.Group();sector.name='fan-bypass-duct';
  function finish(name,keep){
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(indices.slice());g.computeVertexNormals();
    const m=new T.Mesh(g,name.startsWith('duct-outer')?linerSurface:surface);m.name=name;m.userData.keepInBypass=keep;sector.add(m);
    positions.length=colors.length=indices.length=0;
  }
  function patch(rows,cols,point,color,recess=false,reverse=false){
    const first=positions.length/3;
    for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
      point(i,j,p);positions.push(p.x,p.y,p.z);
      const ambient=recess ? .32+.68*T.MathUtils.smoothstep(p.x,studyX(532),coldExit) : 1;
      colors.push(color.r*ambient,color.g*ambient,color.b*ambient);
      if(i&&j){const h=first+i*(cols+1)+j;if(reverse)indices.push(h-cols-2,h,h-1,h-cols-2,h-cols-1,h);else indices.push(h-cols-2,h-1,h,h-cols-2,h,h-cols-1)}
    }
  }
  const segments=Math.round(angles*arc/fullTurn);
  const angle=j=>start+arc*j/segments;
  function liner(xs,name){
    patch(xs.length-1,segments,(i,j,p)=>sample(xs[i],1,angle(j),p),grey,true,true);finish(name,false);
  }
  if(sleeveStart===null)liner(outerWallXs,'duct-outer');
  else{
    liner([...outerWallXs.filter(x=>x<sleeveStart),sleeveStart],'duct-outer');
    // The ten blocker doors themselves form the flow-side skin in between.
    liner([doorEnd,...outerWallXs.filter(x=>x>doorEnd)],'duct-outer-sleeve');
  }
  const xs=sections.filter(s=>s[0]>=studyX(502.7)&&s[0]<=afterbody).map(s=>s[0]);
  function innerWall(stations,name){
    patch(stations.length-1,segments,(i,j,p)=>sample(stations[i],0,angle(j),p),fairing,true);
    patch(stations.length-1,segments,(i,j,p)=>sample(stations[i],-.055,angle(j),p),back,false,true);
    for(const x of [stations[0],stations.at(-1)])patch(1,segments,(i,j,p)=>sample(x,i?0:-.055,angle(j),p),rim);
    for(const a of [start,start+arc])patch(stations.length-1,1,(i,j,p)=>sample(stations[i],j?0:-.055,a,p),cutFace);
    finish(name,true);
  }
  if(serviceSeam===null)innerWall(xs,'duct-inner');
  else{
    innerWall([...xs.filter(x=>x<serviceSeam),serviceSeam],'duct-inner');
    innerWall([serviceSeam,...xs.filter(x=>x>serviceSeam)],'reverser-inner-fixed-structure');
  }
  // Fixed outlet guide vanes span the actual annulus. Rotor blades live upstream.
  for(let k=0;k<76;k++){
    const a=(k+.5)*fullTurn/76;if(a<start||a>=start+arc)continue;
    patch(4,12,(i,j,p)=>{
      const h=i/4,phi=j*fullTurn/12,chord=(1-Math.cos(phi))*.5;
      return sample(studyX(509)+.095*chord+.025*h,h,a+.037*h+.034*chord-.005*Math.sin(phi),p);
    },vane);
  }
  finish('fan-outlet-guides',true);
  return sector;
}

