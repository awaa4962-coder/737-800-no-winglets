import * as T from 'three';
import {studyX} from './bypass-duct.js';
const TAU=Math.PI*2, quarter=Math.PI/2;
const vertex=(x,r,a)=>[x,r*Math.sin(a),r*Math.cos(a)];
function alloy(color, metalness=.55, roughness=.37) {
  return new T.MeshStandardMaterial({color,metalness,roughness});
}
const profileInMetres=rows=>rows.map(([station,r])=>[studyX(station),r]);
const shaftMetal=alloy(0x7e9eaa);
const exhaustRotorMetal=alloy(0x524b46,.54,.75);

function mesh(parent,pos,idx,mat) {
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setIndex(idx);geo.computeVertexNormals();
  const m=new T.Mesh(geo,mat);parent.add(m);return m;
}
// Sweep a closed axial/radial profile. The removable sector has its own real
// thickness. Copper cross sections appear only along the two exposed seams.
function sweep(parent,profile,material,start=0,arc=TAU,n=40) {
  const pos=[],idx=[];
  for(const [x,r] of profile)for(let i=0;i<=n;i++)pos.push(...vertex(x,r,start+arc*i/n));
  for(let k=1;k<profile.length;k++)for(let i=0;i<n;i++){
    const a=(k-1)*(n+1)+i,b=a+n+1;idx.push(a,b,a+1,a+1,b,b+1);
  }
  return mesh(parent,pos,idx,material);
}
function bladeShape(root,tip,chord,lean,pitch,camber,cols) {
  const pos=[],idx=[],rows=4;
  for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
    const f=i/rows,theta=TAU*j/cols,v=(1-Math.cos(theta))*.5;
    const width=chord*(1-.25*f), offset=width*(.18*f*f+v);
    const r=T.MathUtils.lerp(root,tip(offset),f);
    const angle=lean*f*f+(v-.5)*pitch*(1.38-.66*f)+camber*Math.sin(Math.PI*v)+.012*Math.sin(theta)*(1-.4*f);
    pos.push(...vertex(offset,r,angle));
    if(i&&j){const k=i*(cols+1)+j;idx.push(k-cols-2,k-1,k,k-cols-2,k,k-cols-1)}
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();return g;
}
function blades(parent,x,root,tip,chord,num,mat,lean,pitch,camber,name){
  // The LPC3 tip carries the 17-point physical clearance inspection trace.
  const geo=bladeShape(root,tip,chord,lean,pitch,camber,name==='lpc-3-rotor-blades'?16:10);
  const angles=Array.from({length:num},(_,i)=>(i+.5)*TAU/num);
  function place(group,angles){
    const inst=new T.InstancedMesh(geo,mat,angles.length),transform=new T.Matrix4();
    angles.forEach((angle,i)=>{transform.makeRotationX(-angle);transform.setPosition(x,0,0);inst.setMatrixAt(i,transform)});
    inst.name=name;group.add(inst);
  }
  if(Array.isArray(parent))parent.forEach((sector,q)=>place(sector,angles.filter(a=>Math.floor(a/quarter)===q)));
  else place(parent,angles);
}
export function flowRadius(points,x){
  let i=0;while(i<points.length-2&&points[i+1][0]<x)i++;
  const [x0,r0]=points[i],[x1,r1]=points[i+1];return T.MathUtils.lerp(r0,r1,T.MathUtils.clamp((x-x0)/(x1-x0),0,1));
}
const coreCase=profileInMetres([[505.6,.514],[508.5,.539],[519.7,.557],[532.7,.531],
  [545.8,.494],[566.2,.439],[573.9,.461],[586.5,.488],[594.8,.478],[605.4,.520],[608.8,.534],[611.5,.540]]);
const caseThickness=.012,lowShaftRadius=.065,highShaftRadius=.078;
const innerCase=x=>flowRadius(coreCase,x)-caseThickness;
const pitchAt=(station,interval)=>studyX(station+interval)-studyX(station);

// A thin web joins each blade platform to an axial mounting collar. Both
// the collar bore and its shaft land use the same radius and mesh sampling.
function rotorDisc(parent,name,x,hub,spacing,bore,mat){
  const shoulder=hub-.035,middle=(bore+shoulder)/2;
  const profile=[[.05,bore],[.05,bore+.017],[.17,middle],[.10,shoulder],
    [-.03,hub-.008],[0,hub],[.47,hub],[.47,hub-.008],[.34,shoulder],
    [.28,middle],[.33,bore+.017],[.33,bore],[.05,bore]];
  const disc=sweep(parent,profile.map(([f,r])=>[x+f*spacing,r]),mat,0,TAU,64);
  disc.name=name+'-disc';
}

function sleeveShaft(parent,name,start,end,outer,inner,mat){
  const mesh=sweep(parent,[[start,inner],[start,outer],[end,outer],[end,inner],[start,inner]],mat,0,TAU,64);
  mesh.name=name;
}

// The last LP stage remains visible up the tailpipe with the cowling closed.
export function lastTurbineRotor(){
  const rotor=new T.Group();rotor.name='last-turbine-rotor';
  const x=studyX(607.7),spacing=pitchAt(604.06,3.64);
  sleeveShaft(rotor,'low-pressure-shaft-aft',studyX(607.45),studyX(610.2),lowShaftRadius,.042,shaftMetal);
  rotorDisc(rotor,'lpt-4',x,.264,spacing,lowShaftRadius,exhaustRotorMetal);
  blades(rotor,x,.264,d=>innerCase(x+d)-.003,spacing*.47,54,exhaustRotorMetal,.048,-.13,.045,'lpt-4-rotor-blades');
  return rotor;
}


export {TAU,quarter,vertex,alloy,profileInMetres,mesh,sweep,blades,coreCase,caseThickness,lowShaftRadius,highShaftRadius,innerCase,pitchAt,rotorDisc,sleeveShaft,shaftMetal};
