import * as T from 'three';
import {stations,reading,route} from './engine-flow.js';

// Label offsets from each measurement point in engine space (aft, up, out).
// Rotate the label layout to the open quarter in physical engine coordinates.
const offsets={
  free:[-.30,.48,-.32], fan:[-.24,1.08,.24],
  fanGuide:[-.15,.44,1.02], bypass:[.05,1.14,-.23], coldJet:[.30,.70,.95],
  booster:[-.38,-.72,1.05], compressor:[-.29,-1.15,.22], diffuser:[-.04,-.47,1.24],
  burner:[.12,-1.20,.69], hpt:[.25,-.44,1.32], lpt:[.44,-.91,.05], hotJet:[.61,-.49,.83]
};
const ns='http://www.w3.org/2000/svg',gap=5,baseWidth=107,baseHeight=34;
const clamp=T.MathUtils.clamp;
const xAxis=new T.Vector3(1,0,0);
const coldNozzle=stations.find(s=>s.id==='coldJet').x;
const opaqueNames=new Set(['fan-cowl-skin','inlet-liner','fan-nozzle-lip','duct-inner','duct-outer',
  'duct-outer-sleeve','duct-outer-crown','duct-upper-bifurcation','duct-lower-bifurcation',
  'primary-nozzle-outside','primary-nozzle-liner','primary-nozzle-lip',
  'exhaust-plug','plug-tip-recess','rear-frame-strut','nozzle-section-edge']);

// THREE.Raycaster intersects clipped surfaces too. Apply the same world-space
// clipping planes as the shader before accepting a hit as an obstruction.
function blocksStation(hit){
  const mesh=hit.object;
  const mat=Array.isArray(mesh.material)?mesh.material[hit.face.materialIndex]:mesh.material;
  if(!mat?.visible)return false;
  const planes=mat.clippingPlanes;
  if(!planes?.length)return true;
  const outside=p=>p.distanceToPoint(hit.point)<-1e-6;
  return !(mat.clipIntersection?planes.every(outside):planes.some(outside));
}
function svg(type,parent){
  const node=document.createElementNS(ns,type);parent.append(node);return node;
}

// Start at the projection of each 3D label. If that rectangle is occupied,
// find the nearest clear position on the edges of the occupied rectangles.
function arrange(tags,bounds,factor){
  const placed=[];
  for(const t of tags){
    t.scale=t.depthScale*factor;t.w=baseWidth*t.scale;t.h=baseHeight*t.scale;
    const xmax=bounds.right-t.w,ymax=bounds.bottom-t.h;
    if(xmax<bounds.left||ymax<bounds.top)return false;
    const x0=clamp(t.labelX-t.w/2,bounds.left,xmax),y0=clamp(t.labelY-t.h/2,bounds.top,ymax);
    const ys=[y0,bounds.top,ymax];
    for(const p of placed)ys.push(p.top-t.h-gap,p.top+p.h+gap);
    let best=Infinity;
    for(const y of ys){
      if(y<bounds.top||y>ymax||(y-y0)**2>=best)continue;
      const blockers=placed.filter(p=>y<p.top+p.h+gap-.01&&y+t.h+gap-.01>p.top);
      const xs=[x0,bounds.left,xmax];
      for(const p of blockers)xs.push(p.left-t.w-gap,p.left+p.w+gap);
      for(const x of xs){
        const d=(x-x0)**2+(y-y0)**2;
        if(x<bounds.left||x>xmax||d>=best)continue;
        if(blockers.some(p=>x<p.left+p.w+gap-.01&&x+t.w+gap-.01>p.left))continue;
        best=d;t.left=x;t.top=y;
      }
      if(best===0)break;
    }
    if(!Number.isFinite(best))return false;
    placed.push(t);
  }
  return true;
}

export function flowLabels(layer,onSelect,controls={}){
  const canvas=layer.parentElement.querySelector('canvas');
  layer.addEventListener('wheel',e=>{
    // The label sits above the canvas, but the wheel still belongs to the camera.
    const target=canvas||layer.parentElement.querySelector('canvas');
    if(!target)return;
    e.preventDefault();
    target.dispatchEvent(new WheelEvent('wheel',{deltaX:e.deltaX,deltaY:e.deltaY,deltaMode:e.deltaMode,
      clientX:e.clientX,clientY:e.clientY,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,cancelable:true}));
  },{passive:false});
  const wires=svg('svg',layer);wires.setAttribute('aria-hidden','true');
  const tags=stations.map(station=>{
    const leader=svg('g',wires),line=svg('path',leader),dot=svg('circle',leader);
    leader.setAttribute('class',station.stream);dot.setAttribute('r','2.6');
    const button=document.createElement('button');
    button.type='button';button.hidden=true;leader.style.display='none';
    button.className='flow-tag '+station.stream;button.dataset.stationId=station.id;
    const name=document.createElement('strong'),value=document.createElement('span');
    name.textContent=station.name;button.append(name,value);layer.append(button);
    button.onclick=()=>onSelect(station.id);
    return {station,offset:new T.Vector3(...offsets[station.id]),button,value,leader,line,dot,enabled:false};
  });
  const point=new T.Vector3(),eye=new T.Vector3(),ndc=new T.Vector3(),mv=new T.Matrix4();
  const worldPoint=new T.Vector3(),direction=new T.Vector3(),inverse=new T.Matrix4(),offset=new T.Vector3();
  const ray=new T.Raycaster(),hits=[],occluders=[];
  const previousMV=new T.Matrix4(),previousProjection=new T.Matrix4();
  let lastW=0,lastH=0,changed=true;
  function setOccluders(...roots){
    occluders.length=0;changed=true;
    for(const root of roots)root.traverse(o=>{
      if(o.isMesh&&(o.userData.flowOccluder||opaqueNames.has(o.name)||o.parent?.name==='pylon')){
        if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
        occluders.push({mesh:o,bounds:new T.Box3()});
      }
    });
  }
  function obstructed(camera,station,quadrant){
    ray.setFromCamera(ndc,camera);
    const distance=ray.ray.origin.distanceTo(worldPoint);
    direction.copy(ray.ray.direction).negate().transformDirection(inverse);
    // The upstream inlet stations cannot be seen through an entire engine
    // from behind, even on-axis through gaps between individual blade meshes.
    if(direction.x>.84&&station.x<coldNozzle)return true;
    const upper=quadrant===0||quadrant===1,positiveZ=quadrant===0||quadrant===3;
    if(quadrant>=0&&station.stream==='core'&&station.id!=='hotJet'
      &&(upper?direction.y:-direction.y)<-.04&&(positiveZ?direction.z:-direction.z)<-.04)return true;
    ray.far=distance-.002*engineUnit;
    for(const {mesh,bounds} of occluders){
      if(bounds.isEmpty()||!ray.ray.intersectsBox(bounds))continue;
      hits.length=0;ray.intersectObject(mesh,false,hits);
      if(hits.some(blocksStation))return true;
    }
    return false;
  }
  let engineUnit=1;
  function configure(condition,branch,selected,enabled,closed=false){
    layer.hidden=!enabled;
    for(const t of tags){
      t.enabled=route[branch].includes(t.station.id)&&(!closed||t.station.id==='free');
      t.button.setAttribute('aria-pressed',String(t.station.id===selected));
      const v=reading(t.station,condition);
      t.value.textContent=Math.round(v.kmh/10)*10+' km/h · M '+v.mach.toFixed(2);
      if(!t.enabled){t.button.hidden=true;t.leader.style.display='none'}
    }
    changed=true;
  }
  function hide(){layer.hidden=true;changed=true}
  function update(engine,camera){
    if(layer.hidden)return;
    const w=layer.clientWidth,h=layer.clientHeight;if(!w||!h)return;
    camera.updateWorldMatrix(true,false);engine.root.updateWorldMatrix(true,false);
    mv.multiplyMatrices(camera.matrixWorldInverse,engine.root.matrixWorld);
    if(!changed&&lastW===w&&lastH===h&&previousMV.equals(mv)&&previousProjection.equals(camera.projectionMatrix))return;
    lastW=w;lastH=h;changed=false;previousMV.copy(mv);previousProjection.copy(camera.projectionMatrix);
    inverse.copy(engine.root.matrixWorld).invert();
    engineUnit=engine.root.matrixWorld.getMaxScaleOnAxis();
    for(const entry of occluders){
      let visible=true;
      for(let o=entry.mesh;o;o=o.parent)if(!o.visible){visible=false;break}
      if(!visible){entry.bounds.makeEmpty();continue}
      entry.mesh.updateWorldMatrix(true,false);
      entry.bounds.copy(entry.mesh.geometry.boundingBox).applyMatrix4(entry.mesh.matrixWorld);
    }
    const quadrant=engine.root.userData.cutQuadrant;
    const visible=[],py=camera.projectionMatrix.elements[5]*h*.5;
    for(const t of tags){
      if(!t.enabled)continue;
      engine.stationPoint(t.station,point);eye.copy(point).applyMatrix4(mv);
      worldPoint.copy(point).applyMatrix4(engine.root.matrixWorld);
      ndc.copy(eye).applyMatrix4(camera.projectionMatrix);
      const inView=eye.z<0&&Math.abs(ndc.x)<=1&&Math.abs(ndc.y)<=1&&Math.abs(ndc.z)<=1&&!obstructed(camera,t.station,quadrant);
      t.button.hidden=!inView;t.leader.style.display=inView?'':'none';
      if(t.button.getAttribute('aria-pressed')==='true')engine.beacon.visible=inView;
      if(!inView)continue;
      t.x=(ndc.x+1)*w/2;t.y=(1-ndc.y)*h/2;
      offset.copy(t.offset).applyAxisAngle(xAxis,-Math.max(0,quadrant)*Math.PI/2);
      eye.copy(point).add(offset).applyMatrix4(mv);
      if(eye.z>=-camera.near)eye.copy(point).applyMatrix4(mv);
      t.depth=-eye.z;
      ndc.copy(eye).applyMatrix4(camera.projectionMatrix);
      t.labelX=(ndc.x+1)*w/2;t.labelY=(1-ndc.y)*h/2;
      const depthFactor=Math.tanh(py/(camera.isPerspectiveCamera?t.depth:1)/265);
      t.depthScale=w<520 ? .78+.48*depthFactor : .75+.83*depthFactor;
      visible.push(t);
    }
    if(!visible.length)return;
    const rect=layer.getBoundingClientRect(),bounds={left:6,top:6,right:w-6,bottom:h-6};
    if(controls.zoom?.offsetWidth)bounds.right-=controls.zoom.offsetWidth+8;
    if(controls.mode?.offsetHeight)bounds.top=controls.mode.getBoundingClientRect().bottom-rect.top+5;
    for(const toolbar of [controls.actions,controls.walk]){
      if(!toolbar?.offsetHeight)continue;
      const box=toolbar.getBoundingClientRect();
      if(box.top>rect.top+h*.45)bounds.bottom=Math.min(bounds.bottom,box.top-rect.top-5);
      else bounds.top=Math.max(bounds.top,box.bottom-rect.top+5);
    }
    // Compact only if the viewport cannot accommodate the labels at full size.
    let fits=false;
    for(const factor of [1,.9,.8,.7]){
      if(arrange(visible,bounds,factor)){fits=true;break}
    }
    for(const t of visible){
      if(!fits){
        t.scale=t.depthScale*.7;t.w=baseWidth*t.scale;t.h=baseHeight*t.scale;
        t.left=clamp(t.labelX-t.w/2,6,w-6-t.w);t.top=clamp(t.labelY-t.h/2,6,h-6-t.h);
      }
      const ex=clamp(t.x,t.left,t.left+t.w),ey=clamp(t.y,t.top,t.top+t.h);
      t.button.style.transform='translate('+t.left.toFixed(1)+'px,'+t.top.toFixed(1)+'px) scale('+t.scale.toFixed(4)+')';
      t.line.setAttribute('d','M'+t.x.toFixed(1)+' '+t.y.toFixed(1)+' L'+ex.toFixed(1)+' '+ey.toFixed(1));
      t.dot.setAttribute('cx',t.x.toFixed(1));t.dot.setAttribute('cy',t.y.toFixed(1));
    }
    visible.sort((a,b)=>b.depth-a.depth).forEach((t,i)=>t.button.style.zIndex=String(i+1));
  }
  return {configure,update,hide,setOccluders,invalidate(){changed=true}};
}
