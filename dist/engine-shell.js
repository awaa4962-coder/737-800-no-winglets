import * as T from 'three';
import {reverseFaces} from './model-geometry.js';
import {studyX,radialScale,sectionFace} from './bypass-duct.js';

const turn=Math.PI*2, quarter=Math.PI/2;
export const fairingStart=studyX(589), frameStart=studyX(611.5);
export const hotExit=studyX(642.4), plugEnd=studyX(651.45);
const nozzleMetal=new T.MeshStandardMaterial({color:0x73675f,roughness:.66,metalness:.60});
const linerMetal=new T.MeshStandardMaterial({color:0x564c47,roughness:.83,metalness:.42});
const plugMetal=new T.MeshStandardMaterial({color:0x8b786b,roughness:.7,metalness:.53});
const strutMetal=new T.MeshStandardMaterial({color:0x655f58,roughness:.68,metalness:.56});
const edgeMetal=new T.MeshStandardMaterial({color:0x938780,roughness:.55,metalness:.61});

// Profiles share the turbine axis. Dimensions between the installation datums
// are reconstructed. Each row is a station on a physical surface, never a disk
// spanning the flow. The hot liner starts at the turbine rear frame.
const nozzleOuter=[
  [fairingStart,23.7/radialScale],[studyX(609.3),22.1/radialScale],
  [frameStart,.546],[studyX(616.4),19.1/radialScale],[studyX(625.3),.452],
  [studyX(633),.402],[studyX(638.4),.363],[hotExit,13.15/radialScale]
];
const nozzleInner=[
  [frameStart,.528],[studyX(616.4),.475],[studyX(625.3),.436],[studyX(633),.389],
  [studyX(638.4),.354],[hotExit,12.86/radialScale]
];
const fairingBack=nozzleOuter.filter(([x])=>x<frameStart).map(([x,r],i)=>[x,r-(i===0 ? .012 : .014)]);
const centerbody=[
  [studyX(609.7),.263],[frameStart,.258],[studyX(618.5),.259],[studyX(625.3),.260],[studyX(631.1),.223],
  [studyX(635.5),.180],[hotExit,4.40/radialScale],[studyX(645.4),.09],[studyX(647.6),.073],[plugEnd-.049,.066],[plugEnd,.063]
];
function radius(profile,x){
  for(let i=1;i<profile.length;i++){
    const [x1,r1]=profile[i];
    if(x<=x1){const [x0,r0]=profile[i-1];return T.MathUtils.lerp(r0,r1,T.MathUtils.clamp((x-x0)/(x1-x0),0,1))}
  }
  return profile.at(-1)[1];
}
export function hotStreamRadius(x){
  const bore=radius(nozzleInner,x),hub=radius(centerbody,x);
  return T.MathUtils.lerp(hub,bore,.55);
}
export const exhaustAxisY=x=>-1.80/radialScale*T.MathUtils.smoothstep(x,frameStart,studyX(616.4));
function polar(x,r,a){return new T.Vector3(x,exhaustAxisY(x)+r*Math.sin(a),r*Math.cos(a))}
function loft(profile,a,arc,n,mat,name){
  const points=[],indices=[];
  for(const [x,r] of profile)for(let i=0;i<=n;i++)points.push(polar(x,r,a+arc*i/n));
  for(let row=1;row<profile.length;row++)for(let i=0;i<n;i++){
    const j=(row-1)*(n+1)+i,k=j+n+1;indices.push(j,k,j+1,j+1,k,k+1);
  }
  const g=new T.BufferGeometry().setFromPoints(points);g.setIndex(indices);g.computeVertexNormals();
  if(name==='primary-nozzle-liner')reverseFaces(g);
  const mesh=new T.Mesh(g,mat);mesh.name=name;return mesh;
}
function frameStrut(){
  const a=0;
  const points=[],indices=[],rings=4,steps=14;
  for(let j=0;j<=rings;j++)for(let i=0;i<=steps;i++){
    const h=j/rings,t=i*turn/steps,u=(1-Math.cos(t))*.5;
    const x=frameStart+.017*h+.066*u;
    const r=T.MathUtils.lerp(radius(centerbody,x),radius(nozzleInner,x),h);
    points.push(polar(x,r,a+.026*h+.013*Math.sin(t)*(1-.55*u)));
    const k=points.length-1;if(i&&j)indices.push(k-steps-2,k-1,k,k-steps-2,k,k-steps-1);
  }
  const g=new T.BufferGeometry().setFromPoints(points);g.setIndex(indices);g.computeVertexNormals();
  return g;
}
// Four matching nozzle quadrants let the aircraft and standalone lesson expose
// the same cut. The centre plug stays round, including its small recessed tip.
export function exhaustAssembly(){
  const root=new T.Group(),sectors=[],faces=[],strutGeometry=frameStrut();
  root.name='exhaust-assembly';
  for(let q=0;q<4;q++){
    const group=new T.Group(),a=q*quarter;
    group.name='exhaust-quadrant';sectors.push(group);root.add(group);
    const add=(path,mat,name)=>group.add(loft(path,a,quarter,16,mat,name));
    add(nozzleOuter,nozzleMetal,'primary-nozzle-outside');
    add([...fairingBack,...nozzleInner],linerMetal,'primary-nozzle-liner');
    add([nozzleOuter.at(-1),nozzleInner.at(-1)],edgeMetal,'primary-nozzle-lip');
    for(const x of [615.1,627.2,638.4].map(studyX)){
      const r=radius(nozzleOuter,x);
      add([[x,r],[x+.001,r+.0014],[x+.005,radius(nozzleOuter,x+.005)]],edgeMetal,'nozzle-joint');
    }
    const struts=new T.InstancedMesh(strutGeometry,strutMetal,3),rotation=new T.Matrix4();
    struts.name='rear-frame-strut';
    // Account for the surveyed downward slope across the rear frame. Rotation
    // is about the engine axis at each station rather than about the scene origin.
    const x0=frameStart,x1=frameStart+.083;
    const slope=(exhaustAxisY(x1)-exhaustAxisY(x0))/(x1-x0),intercept=exhaustAxisY(x0)-slope*x0;
    for(let j=0;j<3;j++){
      const theta=-a-quarter*(j+.5)/3,dy=1-Math.cos(theta),dz=-Math.sin(theta);
      rotation.makeRotationX(theta);
      rotation.elements[1]=dy*slope;rotation.elements[2]=dz*slope;
      rotation.setPosition(0,dy*intercept,dz*intercept);struts.setMatrixAt(j,rotation);
    }
    group.add(struts);
    const profile=[...nozzleOuter,...[...fairingBack,...nozzleInner].reverse()];
    const cap=sectionFace(profile.map(([x,r])=>polar(x,r,a)),a);
    cap.name='nozzle-section-edge';cap.visible=false;root.add(cap);faces.push(cap);
  }
  root.add(loft(centerbody,0,turn,64,plugMetal,'exhaust-plug'));
  const tip=loft([[plugEnd,.063],[plugEnd,.055],[plugEnd-.052,.055],
    [plugEnd-.053,.002]],0,turn,64,linerMetal,'plug-tip-recess');root.add(tip);
  return {root,setCut(q){
    sectors.forEach((s,i)=>s.visible=i!==q);
    faces.forEach((s,i)=>s.visible=q>=0&&(i===q||i===(q+1)%4));
  }};
}

// Join the painted loft to the flow-side liner only across the trailing lip.
// The open space inside that lip is the cold nozzle outlet.
export function fanCowl(rows,endInside,material,u0=0,u1=1,v0=0,v1=1){
  const count=rows[0].length,positions=[],index=[],uv=[];
  if(endInside&&endInside.length!==count)throw Error('Mismatched cold nozzle rings');
  for(let j=0;j<rows.length;j++)for(let i=0;i<count;i++){
    const p=rows[j][i];positions.push(p.x,p.y,p.z);uv.push(T.MathUtils.lerp(u0,u1,j/(rows.length-1)),T.MathUtils.lerp(v0,v1,i/(count-1)));
    if(j&&i){const t=j*count+i;index.push(t-count-1,t-1,t,t-count-1,t,t-count)}
  }
  const geom=new T.BufferGeometry();geom.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geom.setIndex(index);geom.computeVertexNormals();
  // With x increasing aft, a clockwise chord-to-ring chart winds outward.
  // Use the visible radial normal to account for both engines and partial sectors.
  const p=rows[0][(count/2)|0],axisZ=Math.sign(p.z)*191.5;
  const n=geom.attributes.normal,i=(count/2)|0;
  if(n.getY(i)*(p.y-758.5)+n.getZ(i)*(p.z-axisZ)<0)reverseFaces(geom);
  const outside=new T.Mesh(geom,material);outside.name='fan-cowl-skin';
  if(!endInside)return [outside];
  const edgeGeom=new T.BufferGeometry().setFromPoints([...rows.at(-1),...endInside]),edgeIdx=[];
  for(let i=1;i<count;i++)edgeIdx.push(i-1,i+count-1,i,i,i+count-1,i+count);
  edgeGeom.setIndex(edgeIdx);edgeGeom.computeVertexNormals();
  if(edgeGeom.attributes.normal.getX(i)<0)reverseFaces(edgeGeom);
  const lip=new T.Mesh(edgeGeom,edgeMetal);lip.name='fan-nozzle-lip';return [outside,lip];
}
