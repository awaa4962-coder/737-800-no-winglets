import * as T from 'three';
import cad from './cad-data.js';
import {serviceLocations} from './maintenance-props.js';

const inch=.0254;
const v=(x,y,z)=>new T.Vector3(x,y,z);
const world=([x,y,z])=>v((x-708.5)*inch,(y-694.75)*inch,z*inch);
const bi=(zh,en)=>({zh,en});
const colors={intake:0xb74a25,exhaust:0xc66b1e,radar:0x73469b,motion:0x91632a,
  service:0x176b65,jack:0x385f97,zone:0x287580,station:0x414f60};
// The 737-800 standard-tip plan in §5.4.4 is the datum for the service
// hardware as well as these pins. Label displacement affects the callout only.
const connections=[
  ['external-power',bi('外接电源','External power'),[-.9,1.2,-2.4]],
  ['pneumatic',bi('高压气源','Pneumatic air'),[-1.55,1.35,-2.55]],
  ['conditioned-air',bi('预调空气','Preconditioned air'),[-1.6,1.45,2.95]],
  ['pressure-refuel',bi('压力加油','Pressure refueling'),[-1.3,1.75,-1.65]],
  ['potable-water',bi('饮用水','Potable water'),[1.1,1.4,-2.65]],
  ['lavatory-service',bi('真空污水','Vacuum lavatory'),[-1.3,1.25,2.55]],
  ['jack-left',bi('主顶升点 · 左翼','Main jack · LH wing'),[1.35,2.1,2.15]],
  ['jack-right',bi('主顶升点 · 右翼','Main jack · RH wing'),[1.45,2.35,-2.0]],
  ['jack-aft',bi('顶升点 C · 后机身','Main jack C · aft body'),[2.0,1.7,2.7]]
];
const serviceNames=new Map(connections.map(([id,name])=>[id,name]));
const zones=[
  [100,'下机身','Lower fuselage',[-10.8,2.15,-2.92],[-10.8,2.3,-1.45]],
  [200,'上机身','Upper fuselage',[-5.7,5.94,1.52],[-5.7,5.38,.2]],
  [300,'尾段','Empennage',[13.1,8.35,1.70],[14.9,6.60,.1]],
  [400,'动力装置','Powerplants',[-6.8,3.75,-6.6],[-5.5,2.5,-4.91]],
  [500,'左翼','Left wing',[1.15,4.7,11.85],[1.37,3.30,11.6]],
  [600,'右翼','Right wing',[1.15,4.7,-11.85],[1.37,3.30,-11.6]],
  [700,'起落架','Landing gear',[1.2,1.85,5.9],[0,.8,3.0]],
  [800,'舱门','Doors',[-13.5,4.95,4.25],[-15.45,3.94,1.68]]
];
const loop=points=>[...points,points[0]];
function line(group,points,color,opacity=.85){
  const geometry=new T.BufferGeometry().setFromPoints(points);
  const mat=new T.LineBasicMaterial({color,transparent:true,opacity,depthWrite:false});
  const obj=new T.Line(geometry,mat);obj.renderOrder=5;group.add(obj);return obj;
}
function floorPolygon(group,xz,floor,color,opacity){
  const shape=xz.map(([x,z])=>new T.Vector2(x,z));
  const points=xz.map(([x,z])=>v(x,floor(x),z));
  const geometry=new T.BufferGeometry().setFromPoints(points);
  geometry.setIndex(T.ShapeUtils.triangulateShape(shape,[]).flat());
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({color,side:T.DoubleSide,transparent:true,
    opacity,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2}));
  mesh.renderOrder=3;group.add(mesh);line(group,loop(points),color,.89);
  return mesh;
}
function labelImage(label,lang,color){
  const words=typeof label==='string'?[label]:
    lang==='bi'?[label.zh,label.en]:[label[lang]||label.zh];
  const c=document.createElement('canvas');const ctx=c.getContext('2d');
  const font='600 30px "Microsoft YaHei", Arial, sans-serif';
  ctx.font=font;c.width=Math.ceil(Math.max(...words.map(s=>ctx.measureText(s).width)))+32;c.height=words.length===2?84:52;
  ctx.fillStyle='#f7f9f5';ctx.fillRect(0,0,c.width,c.height);
  ctx.fillStyle='#'+color.toString(16).padStart(6,'0');ctx.fillRect(0,0,6,c.height);
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=font;
  words.forEach((s,i)=>ctx.fillText(s,c.width/2+2,words.length===2?24+i*36:c.height/2));
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.minFilter=T.LinearFilter;map.generateMipmaps=false;
  return {map,ratio:c.width/c.height,lines:words.length};
}

export function createMaintenanceOverlays(scene,slope){
  const root=new T.Group();root.name='maintenance-overlays';scene.add(root);
  const groups={},labels=[],targets=[];
  let lang='bi',layoutFrame=-1,layoutDirty=true,lastW=0,lastH=0;
  const floor=x=>Math.tan(slope)*(x+(708.5-707)*inch)-.003+.035;
  const p=(x,z,y=.38)=>v(x,floor(x)+y,z);
  function paint(item){
    const {map,ratio,lines}=labelImage(item.text,lang,item.color);
    const old=item.sprite.material.map;
    item.sprite.material.map=map;item.sprite.material.needsUpdate=true;
    const height=item.h*(lines===2?1.50:1);
    item.sprite.scale.set(height*ratio,height,1);
    item.ratio=ratio;item.height=height;item.lines=lines;
    if(old)old.dispose();
  }
  function tag(group,text,point,color,h=.52,id,anchor=point){
    const sprite=new T.Sprite(new T.SpriteMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));
    sprite.position.copy(point);sprite.renderOrder=8;sprite.frustumCulled=false;group.add(sprite);
    const leader=line(group,[anchor,point],color,.74);leader.frustumCulled=false;
    const item={group,sprite,text,color,h,home:point.clone(),anchor:anchor.clone(),leader};labels.push(item);paint(item);
    if(id){sprite.userData.serviceId=id;leader.userData.serviceLeader=id;targets.push(sprite);}
    return sprite;
  }
  const screenSize=new T.Vector2(),ndc=new T.Vector3(),eye=new T.Vector3();
  const lastView=new T.Matrix4(),lastProjection=new T.Matrix4();
  function occupiedControls(canvas,w,h){
    if(!canvas)return [];
    const view=canvas.closest('.viewer'),origin=canvas.getBoundingClientRect();
    if(!view||!origin.width||!origin.height)return [];
    const blocks=[];
    for(const el of view.querySelectorAll('.viewer-heading,.mode,.zoom,.view-buttons,.gesture,#ata-inspect-card,#projection-card')){
      const b=el.getBoundingClientRect();
      if(b.width&&b.height)blocks.push({l:(b.left-origin.left)*w/origin.width-4,
        r:(b.right-origin.left)*w/origin.width+4,b:(origin.bottom-b.bottom)*h/origin.height-4,
        t:(origin.bottom-b.top)*h/origin.height+4});
    }
    return blocks;
  }
  // Keep each leader attached to its 3-D source. Offset its caption in the
  // camera plane when two stations would print on top of one another.
  function layout(renderer,scene,camera){
    const frame=renderer.info.render.frame;
    if(frame===layoutFrame)return;layoutFrame=frame;
    const {x:w,y:h}=renderer.getSize(screenSize);
    if(!w||!h)return;
    if(!layoutDirty&&w===lastW&&h===lastH&&lastProjection.equals(camera.projectionMatrix)&&
      lastView.equals(camera.matrixWorldInverse))return;
    lastProjection.copy(camera.projectionMatrix);lastView.copy(camera.matrixWorldInverse);
    lastW=w;lastH=h;layoutDirty=false;
    const rects=occupiedControls(renderer.domElement,w,h);
    for(const item of labels){
      if(!item.group.visible)continue;
      const {sprite,leader}=item;
      eye.copy(item.home).applyMatrix4(camera.matrixWorldInverse);ndc.copy(item.home).project(camera);
      const onscreen=ndc.z>=-1&&ndc.z<=1&&Math.abs(ndc.x)<1.14&&Math.abs(ndc.y)<1.14;
      const fade=sprite.userData.serviceId?T.MathUtils.smoothstep(camera.position.distanceTo(item.anchor),3.5,4.3):1;
      sprite.material.opacity=onscreen?fade:0;leader.material.opacity=onscreen?.74*fade:0;
      if(!onscreen||!fade)continue;
      const px=h*.5*camera.projectionMatrix.elements[5]/(camera.isPerspectiveCamera?-eye.z:1);
      const min=typeof item.text==='string'?16:item.lines===2?33:21;
      const height=Math.min(Math.max(min,px*item.height),49,w*.85/item.ratio),width=height*item.ratio;
      const x=(ndc.x+1)*w/2,y=(ndc.y+1)*h/2;
      let best,cost=Infinity;
      for(let j=0;j<=30;j++){
        const dy=j===0?0:(j%2?-1:1)*Math.ceil(j/2)*(height+5)*.63;
        for(const turn of [0,-1,1,-2,2,-3,3]){
          const cx=T.MathUtils.clamp(x+turn*(width+4)*.57,width/2+3,w-width/2-3);
          const cy=T.MathUtils.clamp(y+dy,height/2+4,h-height/2-4);
          const r={l:cx-width/2-2,r:cx+width/2+2,b:cy-height/2-2,t:cy+height/2+2};
          const crowded=rects.reduce((area,o)=>area+Math.max(0,Math.min(r.r,o.r)-Math.max(r.l,o.l))*
            Math.max(0,Math.min(r.t,o.t)-Math.max(r.b,o.b)),0);
          const score=1e8*crowded+(cx-x)**2+(cy-y)**2;
          if(score<cost){cost=score;best={cx,cy,r};}
        }
        if(cost===0||dy*dy>cost)break;
      }
      rects.push(best.r);
      sprite.scale.set(width/px,height/px,1);
      sprite.position.set(2*best.cx/w-1,2*best.cy/h-1,ndc.z).unproject(camera);
      sprite.updateMatrixWorld();
      const pos=leader.geometry.attributes.position;
      pos.setXYZ(1,sprite.position.x,sprite.position.y,sprite.position.z);pos.needsUpdate=true;
    }
  }
  function plate(group,points,color,alpha=.22){return floorPolygon(group,points,floor,color,alpha);}
  function drawHazards(group){
    // Boeing D6-58325-7 Rev C §6.1.28 (6-29), measured from the intake lip.
    // Front semicircle plus the rectangles alongside the cowl. The separate
    // 45-degree feature on that Boeing drawing is aft of the exhaust.
    const lip=(458-708.5)*inch,exit=(609.3-708.5)*inch,engineZ=191.5*inch;
    for(const sign of [-1,1]){
      const z=sign*engineZ,r=3.1,aft=1.2,halfCowl=1.02;
      const intake=Array.from({length:49},(_,i)=>{
        const a=Math.PI/2+i*Math.PI/48;return [lip+r*Math.cos(a),z+r*Math.sin(a)];
      });
      intake.push([lip+aft,z-r],[lip+aft,z-halfCowl],[lip,z-halfCowl],[lip,z+halfCowl],
        [lip+aft,z+halfCowl],[lip+aft,z+r]);
      const inlet=plate(group,intake,colors.intake,.32);
      inlet.name='idle-intake-hazard';inlet.userData.radiusM=r;inlet.userData.aftM=aft;
      // Exhaust stream, qualitative hot area forward of Boeing's aft datum.
      plate(group,[[exit,z-.49],[exit+2,z-1.42],[18.55,z-1.12],[18.55,z+1.12],[exit+2,z+1.42],[exit,z+.49]],
        colors.exhaust,.15);
      // §6.1.3 p6-4: plan view, both engines, no wind, sea level,
      // standard day, 828 lbf/engine. The chart's X zero is the AFT END
      // OF THE AIRPLANE, not the engine nozzle. Approximation of 35 mph
      // contour length and width read against the axes, not a safety limit.
      const end=18.55;
      const halfWidth=[[0,1.12],[3.0,1.09],[6.1,1.01],[9.2,.91],[12.2,.70],[15.2,.40],[16.7,.05]];
      const jet=plate(group,[...halfWidth.map(([x,w])=>[end+x,z+w]),...halfWidth.slice().reverse().map(([x,w])=>[end+x,z-w])],colors.exhaust,.24);
      jet.name='idle-exhaust-contour';jet.userData.speedKmh=56;jet.userData.reference='6.1.3';
      // A projected cue for travel, its footprint deliberately distinct from the inlet.
      plate(group,[[exit-.8,z-1.32],[exit+.10,z-1.32],[exit+.10,z+1.32],[exit-.8,z+1.32]],colors.motion,.38);
      plate(group,[[.05,sign*2],[3.38,sign*13.5],[4.50,sign*13.1],[1.55,sign*2]],colors.motion,.22);
    }
    tag(group,bi('慢车吸入 · 3.1 m / 10 ft','Idle intake · 3.1 m / 10 ft'),p(-9.55,-5.3),colors.intake);
    tag(group,bi('双发慢车 · 56 km/h 等速线','Both engines at idle · 35 mph contour'),p(24.35,-5),colors.exhaust);
    tag(group,bi('舵面 / 反推行程示意','Control / reverser travel'),p(2.8,9.6),colors.motion);
    // ACAP §6.1.3 is main-engine velocity only. These distinct sectors give
    // direction/identification and are not distance or RF exposure envelopes.
    plate(group,[[18.4,-.27],[24.5,-1.65],[24.5,1.65],[18.4,.27]],colors.exhaust,.21);
    tag(group,bi('APU 热流方向 · 示意','APU plume direction · schematic'),p(21.18,1.2),colors.exhaust);
    const nose=(cad.body[0][0]-708.5)*inch,radar=[[nose,0]];
    for(let i=0;i<=36;i++){const a=(-40+80*i/36)*Math.PI/180;radar.push([nose-5.5*Math.cos(a),5.5*Math.sin(a)]);}
    plate(group,radar,colors.radar,.21);
    tag(group,bi('雷达波束 · 示意','Weather radar beam · schematic'),p(nose-3.25,.12),colors.radar);
  }
  function drawZones(group){
    for(const sign of [-1,1]){
      // Highlight the actual CAD wing plan perimeter, including the flat tip.
      const points=[...cad.wing.map(([z,x,,lo,hi])=>world([x,hi+1.8,z*sign])),
        ...cad.wing.slice().reverse().map(([z,,x,lo,hi])=>world([x,hi+1.8,z*sign]))];
      line(group,loop(points),colors.zone,.90);
      const body=cad.body.filter((r,i)=>i%6===0);
      line(group,body.map(([x,b,t,w])=>{
        const y=T.MathUtils.clamp(808.63,b+.01,t-.01);
        const f=(y-(b+t)/2)/((t-b)/2);
        return world([x,y,sign*(w*Math.sqrt(Math.max(0,1-f*f))+2.4)]);
      }),colors.zone,.74);
      const stabilizer=cad.stabilizer.filter((r,i)=>i%2===0);
      const stabOutline=[...stabilizer.map(([z,x,,lo,hi])=>world([x,hi+1.5,z*sign])),
        ...stabilizer.slice().reverse().map(([z,,x,lo,hi])=>world([x,hi+1.5,z*sign]))];
      line(group,loop(stabOutline),colors.zone,.75);
      const ring=Array.from({length:65},(_,i)=>{
        const t=i*2*Math.PI/64;return world([500,760.5+40.2*Math.sin(t),sign*(191.5+45.3*Math.cos(t))]);
      });
      line(group,ring,colors.zone,.71);
    }
    for(const [x,z,r,halfWidth] of [[93,0,20,18],[707,112.5,29,31],[707,-112.5,29,31]]){
      const wheelGroup=Array.from({length:49},(_,i)=>{
        const a=i*Math.PI/24,q=world([x+r*Math.cos(a),695,z+halfWidth*Math.sin(a)]);
        return p(q.x,q.z,.055);
      });
      line(group,wheelGroup,colors.zone,.82);
    }
    // Show one representative door perimeter and lead its label to the frame.
    const entry=scene.userData.lessonApp?.panels?.get('door-l1');
    if(entry?.frameOutline?.length){
      entry.frame.updateWorldMatrix(true,false);
      const outline=entry.frameOutline.map(point=>point.clone().add(v(0,0,1)).applyMatrix4(entry.frame.matrixWorld));
      line(group,loop(outline),colors.zone,.84);
    }
    for(const [n,zh,en,pos,anchor] of zones){
      const obj=tag(group,bi(n+' · '+zh,n+' · '+en),v(...pos),colors.zone,.52,null,v(...anchor));
      obj.name='zone-'+n;
    }
    // The -800 has lettered stations at fuselage plugs. The forward ruler
    // below uses only surveyed stations ahead of those inserts; it must never
    // relabel increasing DXF X coordinates around the entire fuselage as BS.
    const nose=cad.body[0][0],begin=130,end=360;
    const stationPoint=(s,y)=>world([nose+s-begin,y,87]);
    line(group,[stationPoint(begin,790),stationPoint(end,790)],colors.station);
    for(let s=begin;s<=end;s+=10)line(group,[stationPoint(s,790),stationPoint(s,s%50===0?800:795)],colors.station);
    for(const s of [130,178,259.5,360]){
      const q=stationPoint(s,790),r=q.clone().add(v(0,-.34,.18));
      tag(group,'STA '+s,r,colors.station,.29,null,q);
    }
  }
  function drawService(group){
    for(const [id,name,delta] of connections){
      const raw=serviceLocations[id];
      if(!raw)throw new Error('Missing model service anchor: '+id);
      const a=world(raw),b=a.clone().add(v(...delta));
      const entry=scene.userData.lessonApp?.panels?.get(id);
      const owner=entry?.frame||entry?.leaf,points=entry?.frameOutline||entry?.outline;
      if(owner&&points?.length){
        owner.updateWorldMatrix(true,false);
        const toward=b.clone().sub(a).normalize();
        let nearest=-Infinity;
        for(const point of points){
          const edge=point.clone().applyMatrix4(owner.matrixWorld),score=edge.dot(toward);
          if(score>nearest){nearest=score;a.copy(edge);}
        }
      }
      const color=id.startsWith('jack-')?colors.jack:colors.service;
      tag(group,name,b,color,.50,id,a);
    }
  }
  const builders={hazards:drawHazards,zones:drawZones,service:drawService};
  for(const key of Object.keys(builders)){
    const g=new T.Group();g.name='training-layer-'+key;g.visible=false;root.add(g);groups[key]=g;
  }
  function set(key,enabled){
    const group=groups[key];if(!group)return false;
    if(enabled&&!group.children.length){
      builders[key](group);group.traverse(o=>{if(o.isMesh||o.isLine||o.isSprite)o.onBeforeRender=layout;});
    }
    group.visible=Boolean(enabled);layoutFrame=-1;layoutDirty=true;return group.visible;
  }
  function setLanguage(next){
    if(!['zh','en','bi'].includes(next)||next===lang)return;
    lang=next;labels.forEach(paint);layoutFrame=-1;layoutDirty=true;
  }
  function pick(raycaster){
    if(!root.visible||!groups.service.visible)return null;
    groups.service.updateWorldMatrix(true,true);
    return raycaster.intersectObjects(targets,false).find(hit=>hit.object.material.opacity>.05)?.object.userData.serviceId||null;
  }
  function focus(id){
    if(!serviceNames.has(id))return null;
    const a=world(serviceLocations[id]),side=Math.sign(a.z)||1;
    const offset=id.startsWith('jack-')?v(.75,-.65,side*1.35):
      ['pneumatic','conditioned-air'].includes(id)?v(-.62,-1.20,side*.84):
      id==='pressure-refuel'?v(-.65,-1.1,-.62):v(-.4,-.35,side*1.42);
    offset.y=Math.max(offset.y,floor(a.x+offset.x)+.18-a.y);
    return {at:a.toArray(),offset:offset.toArray()};
  }
  return {root,set,isOn:key=>Boolean(groups[key]?.visible),pick,focus,setLanguage};
}
