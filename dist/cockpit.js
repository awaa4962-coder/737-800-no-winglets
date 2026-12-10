import * as T from 'three';
import {batchStatic} from './landing-gear.js';

const V=(x,y,z)=>new T.Vector3(x,y,z);
const mix=T.MathUtils.lerp;
const metal=(c,m=0,r=.55)=>new T.MeshStandardMaterial({color:c,metalness:m,roughness:r});
export const roofStart=-20,roofEnd=72;

// Lay out each laminated pane on its own mounting plane. The two side
// panes share a rake, but have different sill slopes and pillar spacing.
// All sill/header dimensions and corner setbacks are in model inches.
function roundedPane(corners,setback){
  const ring=[];
  for(let i=0;i<corners.length;i++){
    const p=corners[i],prev=corners[(i+3)%4],next=corners[(i+1)%4];
    const start=p.clone().addScaledVector(prev.clone().sub(p).normalize(),setback);
    const end=p.clone().addScaledVector(next.clone().sub(p).normalize(),setback);
    const curve=new T.QuadraticBezierCurve3(start,p,end);
    ring.push(...curve.getPoints(4));
  }
  const center=ring.reduce((s,p)=>s.add(p),V(0,0,0)).divideScalar(ring.length);
  const normal=V(0,0,0);
  for(let i=0;i<ring.length;i++){
    const a=ring[i].clone().sub(center),b=ring[(i+1)%ring.length].clone().sub(center);
    normal.add(a.cross(b));
  }
  normal.normalize();if(normal.y<0)normal.negate();
  const edges=ring.map((a,i)=>[a,ring[(i+1)%ring.length]]);
  return {ring,center,normal,edges,minX:Math.min(...ring.map(p=>p.x)),maxX:Math.max(...ring.map(p=>p.x))};
}

function flightDeckPanes(){
  // On the forward pane, rake and cross-slope determine the longitudinal
  // coordinate. On the side panes the same two measurements give breadth.
  const front=(span,height)=>V(-8.9+height-846+.57*(span-2),height,span);
  const side=(station,height)=>V(station,height,34.2+(station-20)/3-(height-850)/2);
  return [
    roundedPane([front(1.7,846.6),front(31.35,845.45),front(28.2,859.2),front(1.7,860.0)],1.25),
    roundedPane([side(11.7,845.6),side(27.0,840.3),side(35.6,859.8),side(22.45,859.25)],1.55),
    roundedPane([side(32.0,841.9),side(59.6,849.6),side(59.7,860.75),side(39.4,859.9)],1.4)
  ];
}

// Fair the rounded fuselage into the three flat window seats. In plan the
// mounting flange must meet its glass plane exactly at the aperture. Inverse
// distance blends neighbouring planes through the pillars and returns to the
// unmodified crown and cheek away from the glazing.
function glazingHeight(panes,x,z,width,base){
  const edgeFade=T.MathUtils.smoothstep(x-roofStart,0,8)*T.MathUtils.smoothstep(roofEnd-x,0,8)*
    T.MathUtils.smoothstep(width-z,0,2.5);
  if(!edgeFade)return base;
  let sum=0,weight=1;
  for(const {edges,normal,center,minX,maxX} of panes){
    if(x<minX-13||x>maxX+13)continue;
    let gap2=169;
    for(const [a,b] of edges){
      const dx=b.x-a.x,dz=b.z-a.z;
      const t=T.MathUtils.clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1);
      gap2=Math.min(gap2,(x-a.x-t*dx)**2+(z-a.z-t*dz)**2);
    }
    if(gap2>=169)continue;
    const surface=center.y-((x-center.x)*normal.x+(z-center.z)*normal.z)/normal.y;
    if(gap2<1e-10)return mix(base,surface,edgeFade);
    const w=(1-gap2/169)**3*22/gap2;
    sum+=(surface-base)*w;weight+=w;
  }
  return base+edgeFade*sum/weight;
}

function roof(group,panes,stations,ringAt,bodyAt,paint,bodyUV){
  const xs=[...new Set([roofStart,roofEnd,...stations,...panes.flatMap(p=>p.ring.map(q=>q.x))])]
    .filter(x=>x>=roofStart&&x<=roofEnd).sort((a,b)=>a-b);
  const positions=[],normals=[],uv=[],indices=[],vertices=new Map();
  const rows=xs.map(x=>{
    // These are the original ring samples, in order from crown to cheek.
    const ring=ringAt(x),shell=ring.slice(0,(ring.length-1)/4+1).reverse();
    const regular=shell.map(p=>Math.max(0,p.z));regular[0]=0;
    const tips=panes.flatMap(p=>p.ring.filter(q=>q.x===x).map(q=>q.z));
    const splits=[...regular,...tips].sort((a,b)=>a-b);
    const far=x===roofStart||x===roofEnd?splits:[...regular.filter((_,i)=>i%3===0),...tips].sort((a,b)=>a-b);
    return {x,shell,regular,width:regular.at(-1),splits,far};
  });
  function height(row,z){
    const {regular,shell,x}=row;
    let lo=0,hi=regular.length-1;
    while(hi-lo>1){const k=(lo+hi)>>1;if(regular[k]>z)hi=k;else lo=k;}
    const base=mix(shell[lo].y,shell[hi].y,T.MathUtils.clamp((z-regular[lo])/(regular[hi]-regular[lo]),0,1));
    return glazingHeight(panes,x,z,row.width,base);
  }
  function vertex(row,z){
    const key=row.x+'|'+z.toFixed(6);
    if(vertices.has(key))return vertices.get(key);
    const p=V(row.x,height(row,z),z),i=positions.length/3;
    // Strip widths change where a rounded window corner starts. The surface
    // normal depends on the section, not on the density of those triangles.
    const angle=Math.asin(T.MathUtils.clamp(z/row.width,0,1));
    const at=(section,t)=>{
      const [x,lo,hi,w]=section,span=w*Math.sin(t);
      const base=(lo+hi)/2+(hi-lo)/2*Math.cos(t);
      return V(x,glazingHeight(panes,x,Math.abs(span),w,base),span);
    };
    const section=bodyAt(row.x),dx=at(bodyAt(row.x+1),angle).sub(at(bodyAt(row.x-1),angle));
    const dt=at(section,angle+.008).sub(at(section,angle-.008));
    const n=dt.cross(dx).normalize();
    positions.push(p.x,p.y,p.z);normals.push(n.x,n.y,n.z);uv.push(...bodyUV(p));vertices.set(key,i);return i;
  }
  let distant=false,maxError=0;
  function bandRow(row,start,end){
    const zs=[start];
    for(const z of distant?row.far:row.splits)if(z>zs.at(-1)+.00001&&z<end-.00001)zs.push(z);
    if(end>start+.00001)zs.push(end);
    if(distant&&zs.length>1){
      let i=0;
      for(const z of row.splits){
        if(z<=start||z>=end)continue;
        while(i<zs.length-2&&z>zs[i+1])i++;
        const lo=zs[i],hi=zs[i+1],yl=height(row,lo),yh=height(row,hi),y=height(row,z);
        const error=Math.abs((hi-lo)*(y-yl)-(yh-yl)*(z-lo))/Math.hypot(hi-lo,yh-yl);
        maxError=Math.max(maxError,error);
      }
    }
    return zs.map(z=>({i:vertex(row,z),t:(z-start)/(end-start||1)}));
  }
  function join(a,b){
    let i=0,j=0;
    while(i+1<a.length||j+1<b.length){
      if(j+1===b.length||(i+1<a.length&&a[i+1].t<=b[j+1].t)){
        indices.push(a[i].i,a[i+1].i,b[j].i);i++;
      }else{indices.push(a[i].i,b[j+1].i,b[j].i);j++;}
    }
  }
  const edgeZ=([a,b],x)=>mix(a.z,b.z,(x-a.x)/(b.x-a.x));
  function tessellate(){for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i],mid=(a.x+b.x)/2;
    const cuts=[];
    for(const p of panes){
      if(mid<=p.minX||mid>=p.maxX)continue;
      const crossing=p.edges.filter(([u,v])=>(u.x<mid)!==(v.x<mid))
        .sort((e,f)=>edgeZ(e,mid)-edgeZ(f,mid));
      for(let k=0;k+1<crossing.length;k+=2)cuts.push(crossing.slice(k,k+2));
    }
    cuts.sort((u,v)=>edgeZ(u[0],mid)-edgeZ(v[0],mid));
    let l=0,r=0;
    for(const [inner,outer] of cuts){
      join(bandRow(a,l,edgeZ(inner,a.x)),bandRow(b,r,edgeZ(inner,b.x)));
      l=edgeZ(outer,a.x);r=edgeZ(outer,b.x);
    }
    join(bandRow(a,l,a.width),bandRow(b,r,b.width));
  }}
  tessellate();
  const full=indices.slice();indices.length=0;distant=true;tessellate();
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(full);geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  const far=new T.BufferGeometry();far.setIndex(indices);
  for(const [key,attr] of Object.entries(geo.attributes))far.setAttribute(key,attr);
  // Keep every aperture vertex, the end joins, UVs and normals. Both LODs
  // use the same vertex attributes; the far shell has its own static index.
  Object.defineProperty(geo,'distantRoof',{value:{geometry:far,maxError}});
  for(const [index,side] of [1,-1].entries()){
    const shell=new T.Mesh(geo,paint[index]);shell.scale.z=side;group.add(shell);
    const liner=new T.Mesh(geo,new T.MeshStandardMaterial({color:0x343a3c,roughness:.9,side:T.BackSide}));
    // Offset inward to keep the dark reveal behind the exterior skin.
    liner.scale.z=side*.993;liner.position.y=-.27;group.add(liner);
  }
}

// These open sheets include the inside reveal and mirrored seal edges. Seats,
// hardware, fastener heads and controls sharing their finish have outward faces.
const sheetFinishes=new WeakMap();
function sheet(parent,rings,mat){
  const pos=rings.flatMap(row=>row.flatMap(p=>p.toArray())),idx=[],n=rings[0].length;
  for(let j=1;j<rings.length;j++)for(let i=0;i<n;i++){
    const a=(j-1)*n+i,b=(j-1)*n+(i+1)%n;
    idx.push(a,b,b+n,a,b+n,a+n);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(idx);
  if(!sheetFinishes.has(mat)){
    const finish=mat.clone();finish.side=T.DoubleSide;sheetFinishes.set(mat,finish);
  }
  g.computeVertexNormals();const mesh=new T.Mesh(g,sheetFinishes.get(mat));parent.add(mesh);return mesh;
}
function upholstered(parent,x,y,z,width,height,depth,r,mat,tilt){
  const shape=new T.Shape(),w=width/2,h=height/2;
  shape.moveTo(-w+r,-h);shape.lineTo(w-r,-h);shape.quadraticCurveTo(w,-h,w,-h+r);
  shape.lineTo(w,h-r);shape.quadraticCurveTo(w,h,w-r,h);shape.lineTo(-w+r,h);
  shape.quadraticCurveTo(-w,h,-w,h-r);shape.lineTo(-w,-h+r);shape.quadraticCurveTo(-w,-h,-w+r,-h);
  const g=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelThickness:.52,bevelSize:.50,bevelSegments:2,curveSegments:4});
  g.translate(0,0,-depth/2);g.rotateY(Math.PI/2);g.rotateZ(tilt);
  const pad=new T.Mesh(g,mat);pad.position.set(x,y,z);parent.add(pad);
}
function box(parent,x,y,z,length,height,width,mat,tilt=0){
  const part=new T.Mesh(new T.BoxGeometry(length,height,width),mat);
  part.position.set(x,y,z);part.rotation.z=tilt;parent.add(part);
}

// The captain and first officer see the same basic flight and navigation
// presentation. Store each face once and keep the unused lower DU black.
function displays(parent,units){
  const cell=416,unused=8,canvas=document.createElement('canvas');
  canvas.width=cell*3+unused;canvas.height=cell;
  const g=canvas.getContext('2d'),pos=[],uv=[],idx=[];
  const white='#f1f3eb',green='#70ed83',magenta='#ef76d7',cyan='#84dfef';
  function label(x,y,value,size=12,color=white,align='center'){
    g.fillStyle=color;g.font='600 '+size+'px "Consolas",monospace';
    g.textAlign=align;g.textBaseline='middle';g.fillText(value,x,y);
  }
  function line(points,color,width=1.3){
    g.beginPath();g.moveTo(...points[0]);for(const pair of points.slice(1))g.lineTo(...pair);
    g.lineWidth=width;g.strokeStyle=color;g.stroke();
  }
  function arc(x,y,r,start,end,color,width=1.4){
    g.strokeStyle=color;g.lineWidth=width;g.beginPath();g.arc(x,y,r,start,end);g.stroke();
  }
  function pfd(){
    for(const [x,mode] of [[50,'MCP SPD'],[143,'HDG SEL'],[239,'ALT HLD']])label(x,13,mode,13,green);
    line([[7,24],[281,24]],'#93aa97',1);
    const altitudeReadoutX=233+49/2;
    label(19,48,'200',14,magenta);label(altitudeReadoutX,48,'0000',14,magenta);
    g.save();g.beginPath();g.rect(58,60,171,168);g.clip();
    g.fillStyle='#3d73a7';g.fillRect(58,60,171,85);
    g.fillStyle='#94643c';g.fillRect(58,145,171,84);
    line([[58,145],[230,145]],white,2);
    for(let n=-4;n<=4;n++)if(n){
      const y=145+n*13,w=n%2?9:20;line([[144-w,y],[144+w,y]],white,1.6);
      if(!(n%2)){label(144-w-10,y,String(Math.abs(n)*5),9);label(144+w+10,y,String(Math.abs(n)*5),9);}
    }
    const cx=144,cy=145;
    for(const degrees of [-60,-45,-30,-20,-10,0,10,20,30,45,60]){
      const t=degrees*Math.PI/180,r=75,size=degrees%30?4:8;
      line([[cx+r*Math.sin(t),cy-r*Math.cos(t)],[cx+(r-size)*Math.sin(t),cy-(r-size)*Math.cos(t)]],white,1.7);
    }
    line([[88,147],[116,147],[116,153]],'#f5dc69',3);
    line([[201,147],[173,147],[173,153]],'#f5dc69',3);
    line([[120,145],[168,145]],magenta,2);line([[144,128],[144,162]],magenta,2);
    g.restore();
    for(const x of [3,232]){g.fillStyle='#343c40';g.fillRect(x,62,53,165);}
    for(let i=-3;i<=3;i++){
      const yy=145+i*24.3;
      label(31,yy,String(170-i*10),11,white,'right');line([[38,yy],[53,yy]],white,1.6);
      label(279,yy,String(1000-i*100),11,white,'right');line([[233,yy],[242,yy]],white,1.6);
      if(i<3)for(const x of [45,234])line([[x,yy+12],[x+7,yy+12]],white,1);
    }
    for(const [x,width,value] of [[4,49,'170'],[233,49,'1000']]){
      g.fillStyle='#101716';g.fillRect(x,134,width,22);g.strokeStyle=white;g.lineWidth=1.5;g.strokeRect(x,134,width,22);
      label(x+width/2,146,value,15);
    }
    label(145,42,'CMD',15,green);label(83,215,'FD',12,green);label(262,241,'STD',13,green);
    arc(145,314,76,Math.PI*1.27,Math.PI*1.73,white);
    // Put the numbers radially inside the arc, with the same clearance at each bearing.
    for(const [degrees,value] of [[-30,'24'],[0,'27'],[30,'30']]){
      const theta=degrees*Math.PI/180;
      label(145+62*Math.sin(theta),314-62*Math.cos(theta),value,12);
    }
    label(145,272,'270',15,magenta);label(22,242,'VREF',10,green);
  }
  function nd(){
    const cx=144,cy=243;
    label(7,13,'GS 184',12,white,'left');label(7,32,'TAS 195',12,white,'left');
    label(144,17,'TRK 270 MAG',14,green);label(282,15,'RANGE 40',12,cyan,'right');
    for(const [r,d] of [[66,'10'],[125,'20'],[184,'30']]){
      g.setLineDash([5,4]);arc(cx,cy,r,Math.PI*1.15,Math.PI*1.85,'#849797',1);g.setLineDash([]);
      label(108,cy-r+7,d,10,white);
    }
    arc(cx,cy,211,Math.PI*1.27,Math.PI*1.73,white);
    for(let k=-6;k<=6;k++){
      const t=k*Math.PI/36,r=212,x=cx+Math.sin(t)*r,y=cy-Math.cos(t)*r;
      line([[x,y],[cx+Math.sin(t)*(r-6),cy-Math.cos(t)*(r-6)]],white);
      if(!(k%2)) label(cx+Math.sin(t)*(r-18),cy-Math.cos(t)*(r-18),String(27+k/2),10);
    }
    const wps=[[143,242],[126,177],[163,109],[189,76]];
    line(wps,magenta,2.2);
    for(const [x,y,name] of [[126,177,'D024'],[163,109,'RW27']]){
      line([[x,y-4],[x+4,y],[x,y+4],[x-4,y],[x,y-4]],white);label(x+9,y-5,name,10,white,'left');
    }
    line([[137,243],[144,229],[151,243],[144,240],[137,243]],white,2);
    label(9,272,'VOR 1',11,cyan,'left');label(278,272,'MAP',12,green,'right');
  }
  function engines(){
    label(15,14,'TAT +14°C',12,white,'left');label(273,14,'CLB',13,green,'right');
    for(const [y,name,values,unit] of [[92,'N1',['84.3','84.5'],'%'],[199,'EGT',['623','628'],'°C']]){
      label(145,y-49,name,15,white);label(145,y-31,unit,10,cyan);
      for(const [j,x] of [68,220].entries()){
        const r=45;g.beginPath();g.moveTo(x,y);g.arc(x,y,r-2,-Math.PI/2,.47);g.closePath();g.fillStyle='#424b4d';g.fill();
        arc(x,y,r,-Math.PI/2,Math.PI*.60,white,1.8);arc(x,y,r+.5,1.44,1.71,'#e6a846',2.2);
        for(let n=0;n<8;n++){
          const t=-1.57+n*.47;line([[x+(r-4)*Math.cos(t),y+(r-4)*Math.sin(t)],[x+(r+1)*Math.cos(t),y+(r+1)*Math.sin(t)]],white);
        }
        const ang=y<100?.36:.15;line([[x,y],[x+(r-3)*Math.cos(ang),y+(r-3)*Math.sin(ang)]],white,2.5);
        g.fillStyle='#101918';g.fillRect(x-46,y+16,61,23);g.strokeStyle=white;g.lineWidth=1.4;g.strokeRect(x-46,y+16,61,23);
        label(x-16,y+29,values[j],16);
      }
    }
    label(143,248,'FUEL QTY / KG',11,white);label(143,269,'3.20    0.00    3.20',14,white);
  }
  g.fillStyle='#091013';g.fillRect(0,0,canvas.width,canvas.height);
  for(const [i,draw] of [pfd,nd,engines].entries()){
    g.save();g.translate(i*cell,0);g.scale(cell/288,cell/288);
    g.beginPath();g.rect(0,0,288,288);g.clip();draw();g.restore();
  }
  for(const {x,y,z,format} of units){
    const col=['PFD','ND','ENG'].indexOf(format),start=pos.length/3;
    for(const [s,t] of [[0,0],[1,0],[1,1],[0,1]]){
      const h=(t-.5)*5.8;pos.push(x+.57-.23*h,y+h,z+(.5-s)*7.25);
      uv.push(col<0?(3*cell+4)/canvas.width:(col*cell+1+(cell-2)*s)/canvas.width,
        col<0?.5:(1+(cell-2)*t)/cell);
    }
    idx.push(start,start+1,start+2,start,start+2,start+3);
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geometry.setIndex(idx);
  const screens=new T.Mesh(geometry,new T.MeshBasicMaterial({map,toneMapped:false}));screens.name='flight-deck-displays';
  parent.add(screens);
}

function flightControls(group,bodyAt,rod,shroud){
  const deck=new T.Group();deck.name='flight-deck-interior';group.add(deck);
  const cast=metal(0x647075,.12,.67),grip=metal(0x303639,.04,.71),ivory=metal(0xc9c8b8,.05,.54);
  const controls=new T.Group();controls.name='flight-deck-fittings';deck.add(controls);
  const units=[];
  for(const [z,format] of [[26,'PFD'],[15,'ND'],[0,'ENG'],[-15,'ND'],[-26,'PFD'],[0,'OFF']]){
    const y=format==='OFF'?829.8:838.0-1.6*(z/26)**2;
    const x=16.8+.007*z*z+.23*(838-y);
    units.push({x,y,z,format});
    box(controls,x-.4,y,z,1.65,7.05,8.4,grip,.225);
  }
  // Build a faceted panel front under the existing glare shield so the backs
  // of the screens stay inside it when looking in through the windscreens.
  const fascia=[];
  for(let j=-16;j<=16;j++){
    const q=j/16,z=q*32,y=842.4-2*q*q,x=15.3+.007*z*z;
    fascia.push([V(x,y,z),V(x+3.8,y-16.4,z),V(x-.2,y-16.4,z),V(x-3,y-.8,z)]);
  }
  sheet(controls,fascia,cast);
  displays(deck,units);
  // The mode-control panel sits on the aft vertical lip of the glare shield.
  box(controls,15.75,843,0,1.4,2.5,24.4,shroud);
  for(const z of [-9.3,-4.8,.4,5.2,9.5]){
    rod(controls,V(16.3,842.55,z),V(17.12,842.55,z),.52,.45,cast);
    box(controls,16.49,843.55,z,.1,.51,2.55,grip);
  }

  for(const side of [-1,1]){
    const z=side*19,base=V(24.2,824.1,z),head=V(27.2,841,z);
    const yoke=new T.Group();yoke.name='flight-deck-yoke';deck.add(yoke);
    rod(yoke,base,head,1.45,.95,cast);
    rod(yoke,base,base.clone().add(V(.4,3,0)),2.05,1.55,grip);
    rod(yoke,head.clone().add(V(-1,0,0)),head.clone().add(V(1.55,0,0)),1.65,1.5,grip);
    for(const h of [-1,1]){
      // Open-topped Boeing wheel, with an elbow below each upright handgrip.
      const arm=[[1,0,0],[1.65,-.65,2.2],[2,-1.85,4.6],[2.1,-1.35,5.95],[1.9,.38,6.35]];
      const path=new T.CatmullRomCurve3(arm.map(([a,b,c])=>head.clone().add(V(a,b,h*c))));
      yoke.add(new T.Mesh(new T.TubeGeometry(path,14,.66,10,false),grip));
      const foot=path.getPoint(1),tip=head.clone().add(V(1.55,3.6,6.14*h));
      rod(yoke,foot,tip,.98,.85,grip);
      rod(yoke,tip,tip.clone().add(V(0,.25,0)),.80,.57,cast);
    }
    // Crews see the checklist plate on the aft face of both control wheels.
    // A transverse clip, central pad and thumb switches break up the rim.
    box(yoke,29.35,841.3,z,.93,3.1,4.0,grip,-.1);
    box(yoke,29.87,841.35,z,.15,2.55,3.35,cast,-.1);
    rod(yoke,V(29.99,842.28,z-1.5),V(29.99,842.28,z+1.5),.13,.13,grip);
    box(yoke,28.94,844.03,z+side*6.15,.56,.52,.87,cast);
    batchStatic(yoke);
  }

  const pedestal=[];
  for(const [x,top] of [[17,828],[21,831],[25.6,832.4],[32,833.1],[39,831.9],[46.4,831.4]]){
    pedestal.push([V(x,824,-5.4),V(x,top-1,-5.4),V(x,top,-4.8),
      V(x,top,4.8),V(x,top-1,5.4),V(x,824,5.4)]);
  }
  sheet(controls,pedestal,cast);
  // A curved quadrant top and three slotted guides surround the lever stems.
  for(const z of [-1.16,1.16,3.7])box(controls,31.6,833.02,z,6.15,.18,.74,grip,-.04);
  // Trim wheels flank the quadrant. The paired thrust handles face aft.
  for(const side of [-1,1]){
    const z=side*1.16;
    rod(controls,V(31.4,832.7,z),V(28.1,838.3,z),.51,.42,grip);
    rod(controls,V(28.1,838.3,z-.88),V(28.1,838.3,z+.88),.79,.79,ivory);
    rod(controls,V(31.7,831,side*4.8),V(31.7,831,side*5.17),2.9,2.9,grip);
  }
  rod(controls,V(33,832,3.7),V(34.6,836.7,3.7),.21,.20,cast);
  box(controls,34.6,836.8,3.7,1.3,.76,1.23,ivory);

  // Follow the interior side of the centre post and roof. The CAD front
  // panes meet at z = ±1.60 in and never share an edge with this inner cap.
  const post=[];
  for(const t of [0,.1,.87,1]){
    const x=mix(-7.5,5.8,t),y=x+853.85,w=mix(1.18,1.42,t);
    post.push([V(x,y,-w),V(x,y,w),V(x+.85,y-.15,w*.89),V(x+.85,y-.15,-w*.89)]);
  }
  sheet(controls,post,cast);
  const overhead=[];
  for(const [x,w] of [[15,8.1],[20,9.3],[30,10.5],[43,11.1]]){
    const [,lo,hi,b]=bodyAt(x);
    const y=(lo+hi)/2+(hi-lo)/2*Math.sqrt(1-(w/b)**2)-2.9;
    overhead.push([V(x,y+.72,-w),V(x,y,-w),V(x,y,w),V(x,y+.72,w)]);
  }
  sheet(controls,overhead,cast);
  for(const [x,w] of [[19,6.7],[25,7.6],[33,8.1],[40,8.4]]){
    const [,lo,hi,b]=bodyAt(x);
    const y=(lo+hi)/2+(hi-lo)/2*Math.sqrt(1-((w+1.9)/b)**2)-3.25;
    box(controls,x,y,0,2.05,.30,2*w,shroud,.4);
  }
  batchStatic(controls);
}

function cabin(group,bodyAt,rod,ringAt){
  const dark=metal(0x181e21),shroud=metal(0x23292c),seat=metal(0x353b3b,0,.91),fabric=metal(0x56584e,0,.99);
  const wall=new T.Group();group.add(wall);
  const [,lo,hi]=bodyAt(roofEnd),centre=V(roofEnd,(lo+hi)/2,0);
  const rear=ringAt(roofEnd).map(p=>p.clone().lerp(centre,.0015));
  const partition=sheet(wall,[rear,rear.map(()=>centre)],dark);
  partition.name='flight-deck-aft-bulkhead';
  // Instrument coaming across the sill, with a rolled edge facing the crew.
  const coaming=[];
  for(let k=-16;k<=16;k++){
    const q=k/16,z=q*33.2,y=844.8-3.4*Math.abs(q)**2;
    coaming.push([V(-5+14*q*q,y-.9,z),V(-3+13*q*q,y,z),V(12+6*q*q,y-.4,z),
      V(15+6*q*q,y-1.1,z),V(15.3+6*q*q,y-2.6,z),V(-5+14*q*q,y-2.4,z)]);
  }
  sheet(group,coaming,shroud);
  const shell=[];
  for(let x=0;x<=roofEnd;x+=2){
    const [,lo,hi,w]=bodyAt(x),breadth=y=>w*Math.sqrt(Math.max(0,1-((2*y-lo-hi)/(hi-lo))**2))-1.8;
    const sill=840.1,floor=823.5,top=breadth(sill),bottom=breadth(floor);
    // The last edge lies in the floor to keep the opening above the sidewalls.
    shell.push([V(x,floor,0),V(x,floor,bottom),V(x,sill,top),V(x,sill-.28,top-.20),
      V(x,floor+.28,bottom-.28),V(x,floor+.28,-bottom+.28),V(x,sill-.28,-top+.20),
      V(x,sill,-top),V(x,floor,-bottom)]);
  }
  sheet(group,shell,dark);
  for(const side of [-1,1]){
    const z=side*19;
    upholstered(group,43.3,840.3,z,15.4,17.7,3.2,2.2,seat,-.11);
    upholstered(group,44.6,851.0,z,9.6,5.8,3.3,1.6,fabric,-.08);
    upholstered(group,36.4,832,z,15.5,3.2,11.6,1.4,seat,-.06);
  }
  flightControls(group,bodyAt,rod,shroud);
}
function addPane(group,hardware,p,side,materials,heads){
  const {center,normal,ring}=p;
  const mirrored=v=>V(v.x,v.y,side*v.z);
  const n=mirrored(normal);
  // Offset each edge in its own plane so the fastener land has a constant width,
  // including on the short, steeply raked side panes.
  const rays=ring.map(q=>q.clone().sub(center).normalize());
  const supports=[];
  for(const [a,b] of p.edges){
    if(a.distanceToSquared(b)<.0001)continue;
    const outward=b.clone().sub(a).cross(normal).normalize();
    if(outward.dot(a.clone().sub(center))<0)outward.negate();
    // The support of the whole contour also handles the rounded corners.
    const reach=Math.max(...ring.map(q=>outward.dot(q.clone().sub(center))));
    supports.push({outward,reach});
  }
  const outline=(w,h)=>rays.map(ray=>{
    let reach=Infinity;
    for(const s of supports){
      const cosine=s.outward.dot(ray);if(cosine>1e-8)reach=Math.min(reach,(s.reach+w)/cosine);
    }
    return mirrored(center.clone().addScaledVector(ray,reach)).addScaledVector(n,h);
  });
  sheet(hardware,[outline(.36,.03),outline(.30,.14),outline(-.50,.14)],materials.frame);
  sheet(hardware,[outline(-.50,.14),outline(-.66,.19),outline(-.84,.10),outline(-.89,-.04)],materials.seal);
  sheet(hardware,[outline(-.87,-.05),outline(-.84,-.70)],materials.reveal);
  const edge=outline(-.87,-.04),centerPoint=mirrored(center).addScaledVector(n,-.04);
  // Explicit normal on each optical surface; reflections must agree across a flat pane.
  const geo=new T.BufferGeometry(),pos=edge.flatMap(q=>q.toArray()).concat(centerPoint.toArray()),idx=[];
  for(let i=0;i<edge.length;i++){
    const k=(i+1)%edge.length;
    if(edge[i].clone().sub(centerPoint).cross(edge[k].clone().sub(centerPoint)).dot(n)>0)idx.push(edge.length,i,k);
    else idx.push(edge.length,k,i);
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setIndex(idx);
  geo.setAttribute('normal',new T.Float32BufferAttribute(Array.from({length:edge.length+1},()=>n.toArray()).flat(),3));
  const glass=new T.Mesh(geo,materials.glass);glass.userData.glazing=true;glass.renderOrder=2;group.add(glass);
  const path=outline(-.13,.153),lengths=path.map((a,i)=>a.distanceTo(path[(i+1)%path.length]));
  const length=lengths.reduce((s,l)=>s+l,0),count=Math.round(length/1.45);
  let start=0,j=0;
  for(let k=0;k<count;k++){
    const d=(k+.5)*length/count;
    while(j<lengths.length-1&&d>start+lengths[j])start+=lengths[j++];
    heads.push([path[j].clone().lerp(path[(j+1)%path.length],(d-start)/(lengths[j]||1)),n]);
  }
}
function wiper(g,p,side,rod,arm,rubber){
  const {normal:n,center:c}=p;
  function at(z,y,lift){
    const x=c.x-((y-c.y)*n.y+(z-c.z)*n.z)/n.x;
    return V(x+n.x*lift,y+n.y*lift,side*(z+n.z*lift));
  }
  const base=at(11.9,844.55,.05),spindle=at(11.9,844.55,.59);
  rod(g,base,spindle,.58,.46,arm);
  const elbow=at(15.0,846.08,.74),joint=at(21.1,847.25,.61);
  rod(g,spindle,elbow,.32,.26,arm);rod(g,elbow,joint,.235,.15,arm);
  const heel=at(11.1,847.48,.24),toe=at(30.0,846.76,.24);
  for(const t of [.23,.74])rod(g,joint,heel.clone().lerp(toe,t),.14,.09,arm);
  rod(g,heel,toe,.145,.12,rubber);
}
export function buildFlightDeck(group,stations,ringAt,bodyAt,paint,bodyUV,rod){
  const panes=flightDeckPanes();
  roof(group,panes,stations,ringAt,bodyAt,paint,bodyUV);
  const hardware=new T.Group();group.add(hardware);cabin(hardware,bodyAt,rod,ringAt);
  const mats={frame:metal(0xa9aaa2,.36,.43),seal:metal(0x323532,.02,.72),reveal:metal(0x383e3e),
    glass:new T.MeshPhysicalMaterial({color:0x2b3e44,metalness:.14,roughness:.23,ior:1.45,specularIntensity:.56,
      clearcoat:.24,clearcoatRoughness:.25,transparent:true,opacity:.56,depthWrite:false,side:T.DoubleSide})};
  mats.glass.userData.skyReflection=.35;
  mats.glass.forceSinglePass=true;
  // Bound the reflected studio light on the tinted laminate. This retains
  // the moving highlight without turning a glancing pane into white enamel.
  mats.glass.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      if (!gl_FrontFacing) diffuseColor.a *= 0.27;
      vec3 highlight = max(vec3(0.0), outgoingLight - totalDiffuse);
      outgoingLight = totalDiffuse + highlight / (1.0 + 4.8 * max(max(highlight.r, highlight.g), highlight.b));
      #include <opaque_fragment>`);
  };
  const heads=[],arm=metal(0x323637,.30,.48),rubber=metal(0x1b201f,0,.87);
  for(const side of [1,-1]){
    for(const pane of panes)addPane(group,hardware,pane,side,mats,heads);
    wiper(hardware,panes[0],side,rod,arm,rubber);
  }
  const deck=hardware.getObjectByName('flight-deck-interior');
  if(deck){
    // All six panes, plus the rear flight-deck doorway. Other passenger
    // openings can see this area through the latter when doors are open.
    const ports=group.children.filter(o=>o.userData.glazing).map(glass=>{
      glass.geometry.computeBoundingBox();return glass.geometry.boundingBox.clone().expandByScalar(.25);
    });
    ports.push(new T.Box3(V(68,788,-26),V(75,868,26)));
    deck.userData.observationPorts=ports;
  }
  batchStatic(hardware);
  const fasteners=new T.InstancedMesh(new T.CircleGeometry(.103,10),metal(0x666a66,.39,.55),heads.length);
  const pose=new T.Object3D(),axis=V(0,0,1);
  heads.forEach(([pos,normal],i)=>{
    pose.position.copy(pos);pose.quaternion.setFromUnitVectors(axis,normal);pose.updateMatrix();fasteners.setMatrixAt(i,pose.matrix);
  });
  fasteners.userData.decal=true;group.add(fasteners);
}
