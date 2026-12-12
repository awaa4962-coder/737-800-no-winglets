import * as T from 'three';
import {freshPanelSlice} from './panel-motion.js';
import {fitting} from './model-geometry.js';
import {dimensions,ring} from './door-window.js';
import {V,arc,box,oval,path,rounded,band,fill,lining,finish,placards} from './doorway-hardware.js';

const seal=0x333938,alloy=0xc2c6c4,steel=0x667078,cream=0xe4e1d5;
export function* passengerDoorHardware(d,onSide,inner,frame,outline,hardware,jamb,at){
  yield freshPanelSlice;
  const {w,h,side,type}=d,c=dimensions(d),exit=type==='exit';
  const form=fitting(inner,exit?'overwing-moulded-exit-liner':'moulded-door-liner-and-slide-bustle');
  const notices=placards(inner,'door-opening-and-slide-placards'),frameNotices=placards(frame,'illuminated-exit-and-instructions');
  const right=V(-side,0,0),up=V(0,1,0);
  const curvedNotices=[];
  const panel=rounded(d.x,d.y+h*.5,w-1.6,h-1.9,exit?4.4:4.3).map(([x,y])=>at(x-d.x,y-d.y,1.72));
  const nearWindow=(dw,dh,r,depth)=>ring(onSide,d,c,c.w+dw,c.h+dh,c.r+r,depth);
  const outer=nearWindow(2.8,3.0,1.1,2.22),inside=nearWindow(.6,.6,.26,2.54);
  // The barrel narrows rapidly above the window. Chords drawn directly
  // from sill to crown would pass in front of the lever, arrow and stencils.
  form.skin(arc(12,t=>panel.concat(panel[0]).map((p,i)=>{
    const q=outer[i%outer.length];
    return at(p.x+(q.x-p.x)*t-d.x,p.y+(q.y-p.y)*t-d.y,1.72+.50*t);
  })),cream);
  band(form,outer,inside,0xf0eee4);
  band(hardware,inside,nearWindow(-.3,-.3,-.15,1.56),0x626762);
  const sealLine=depth=>outline.map(p=>at((p.x-d.x)*(1-1.4/w),h/2+(p.y-d.y-h/2)*(1-1.5/h),depth));
  band(hardware,sealLine(.54),sealLine(1.55),seal);
  yield;
  function face(dx,dy,width,height,r,depth){
    return rounded(dx,dy,width,height,r).map(([x,y])=>at(x,y,depth));
  }
  function plaque(text,p,width,height){notices.add(text,p,right,up,width,height);}
  // Striker fittings sit in a milled well on the jamb. The pin and its
  // backing plate clear the axial ends of the moving pressure plug.
  for(const sign of [-1,1]){
    for(const y of [h*.22,h*.53,h*.79]){
      const x=sign*(w/2+1.56);
      box(jamb,at(x,y,2.46),1.8,2.7,1.38,alloy);
      box(jamb,at(x,y,3.23),1.26,1.99,.24,0x414a4d);
      jamb.pin(at(x,y-.65,3.34),at(x,y+.67,3.34),.31,.31,0x9da5a6);
      for(const dy of [-1.02,1.02])oval(jamb,at(x,dy+y,3.23),.17,.17,.10,steel);
    }
    yield;
  }
  if(exit){
    // The top release handle sits in a dark finger pocket with a rolled
    // moulded lip. The lower lift grip remains independent of the hinge.
    const py=h*.845,grip=face(0,py,8,3.4,1.1,2.47);
    band(form,face(0,py,9,4.3,1.4,2.26),grip,0xc8c7be);
    fill(hardware,grip,at(0,py,2.45),0x535853);
    path(hardware,[at(-3.45,py-.35,2.6),at(-2.9,py+.3,3.03),at(2.9,py+.3,3.03),at(3.45,py-.35,2.6)],.39,alloy);
    path(hardware,[at(-3.8,7.4,1.94),at(-3.4,7.8,3.06),at(3.4,7.8,3.06),at(3.8,7.4,1.94)],.43,cream);
    plaque('PULL',at(0,py-2.65,2.35),3.2,1.1);
    plaque('EXIT',at(0,11.6,2.36),4.9,1.45);
  }else{
    const cy=h*.245;
    const shell=[face(0,cy,w*.81,h*.38,3,1.97),face(0,cy,w*.815,h*.38,3.2,4.1),
      face(0,cy,w*.775,h*.358,3.1,7.15),face(0,cy,w*.73,h*.335,2.7,7.82)];
    for(let i=1;i<shell.length;i++)band(form,shell[i-1],shell[i],i===1?0xbdbbb1:0xe1dcca);
    form.skin(arc(7,t=>shell.at(-1).concat(shell.at(-1)[0]).map(p=>
      at((p.x-d.x)*(1-t),cy+(p.y-d.y-cy)*(1-t),7.82+.33*Math.sin(t*Math.PI*.5)))),0xe6dfc9);
    const ridgeY=cy-h*.085;
    path(form,arc(12,t=>at((t-.5)*w*.67,ridgeY+.18*Math.sin(t*Math.PI),8.08)),.38,0xc3bfad);
    const gx=-side*w*.255,gy=cy+h*.09;
    const plate=face(gx,gy,3.6,4.6,1,8.1);fill(hardware,plate,at(gx,gy,8.17),0xdfbc45);
    oval(hardware,at(gx,gy+.45,8.29),1.22,1.20,.24,steel);
    oval(hardware,at(gx,gy+.45,8.52),.94,.92,.09,0xe8dfaa);
    path(hardware,arc(7,t=>at(gx+.72*Math.cos(t*1.8+.2),gy+.44+.72*Math.sin(t*1.8+.2),8.63)),.105,0x658454);
    hardware.pin(at(gx-.32,gy+.10,8.64),at(gx+.42,gy+.96,8.64),.10,.07,0x343d3a);
    plaque('CHECK PRESSURE',at(gx,gy-1.28,8.26),3.0,.57);
    yield;
    const hy=h*.495;
    const pocket=face(0,hy,w*.47,2.8,1.0,2.34);
    fill(hardware,pocket,at(0,hy,2.32),0x747977);
    path(hardware,[at(-w*.205,hy-.15,2.44),at(-w*.17,hy+.22,3.64),
      at(w*.13,hy+.42,4.06),at(w*.21,hy+.04,3.49)],.72,alloy);
    for(const dir of [-1,1]){
      const pts=arc(12,t=>{
        const a=.12+t*1.04;return at(dir*w*.288*Math.cos(a),hy+1.9+h*.158*Math.sin(a),2.35);
      });
      path(hardware,pts,.34,0xa63227);
    }
    const arrowX=-side*w*.286;
    hardware.skin([[at(arrowX-1,hy+3.05,2.35),at(arrowX+1,hy+3.05,2.35)],
      [at(arrowX,hy+1.50,2.35),at(arrowX,hy+1.50,2.35)]],0xa63227);
    plaque('OPEN',at(-arrowX,hy+2.25,2.46),3.5,.91);
    const fy=c.y-d.y+c.h*.5+2.7;
    const flagPts=arc(8,t=>at((t-.5)*w*.42,fy-.38*Math.sin(t*Math.PI),2.59+.18*Math.sin(t*Math.PI)));
    form.skin([flagPts.map(p=>p.clone().add(V(0,.57,0))),flagPts.map(p=>p.clone().add(V(0,-.57,0)))],0xb74a26);
    curvedNotices.push(['SLIDE ARMED',w*.31,.76,dx=>fy-.38*Math.sin(Math.PI*(.5+dx/(w*.42)))]);
    for(const sign of [-1,1])oval(hardware,at(sign*w*.21,fy,2.69),.32,.32,.14,alloy);
    curvedNotices.push(['EXIT',6.7,1.95,()=>h*.87]);
    const barY=2.9,from=-w*.365,to=w*.365;
    hardware.pin(at(from,barY,4.30),at(to,barY,4.30),.43,.43,alloy);
    hardware.skin([[at(-w*.21,barY-.15,4.57),at(w*.21,barY-.15,4.57)],
      [at(-w*.205,barY+1.65,5.0),at(w*.205,barY+1.65,5.0)]],0xbbb79c);
    plaque('THIS SIDE DOWN',at(0,barY+.77,5.15),w*.37,.89);
    for(const x of [from,to]){
      box(hardware,at(x,barY+.04,3.45),1.55,1.55,1.0,steel);
      const p=at(x,.40,7.5);box(jamb,p,2.8,.56,2.8,steel);
      for(const off of [-.73,.73])path(jamb,[p.clone().add(V(off,0,0)),p.clone().add(V(off,1.20,0)),
        p.clone().add(V(off,1.35,.62*side))],.21,alloy);
    }
    const gx2=side*(w/2+2.75);
    path(jamb,[at(gx2,h*.42,3.8),at(gx2,h*.45,5.0),at(gx2,h*.66,5.0),at(gx2,h*.69,3.8)],.51,0xc4c3ba);
    frameNotices.add('EXIT  •  SALIDA',at(0,h+2.1,3.65),right,up,11,1.7);
  }
  const moulding=finish(form,lining);
  yield moulding;
  if(curvedNotices.length){
    // Project onto the actual tessellated surface (the orange fabric flag sits
    // ahead of the moulding). Work in leaf coordinates even if the door moved
    // while this lazy module was being fetched. 0.1 drawing inch = 2.54 mm.
    const g=moulding.geometry,pos=g.attributes.position,index=g.index;
    const ray=new T.Ray(),a=V(),b=V(),c=V(),hit=V(),normal=V(),target=V();
    const towardSkin=V(0,0,side);ray.direction.copy(towardSkin);
    for(const [text,width,height,baseline] of curvedNotices){
      // All rays are parallel to Z. Reject triangles outside this label's
      // projected UV footprint once, then intersect the original faces exactly.
      const candidates=[],cy=d.y+baseline(0),xmin=d.x-width/2,xmax=d.x+width/2;
      const ymin=cy-height/2-.5,ymax=cy+height/2+.5;
      for(let i=0;i<(index?.count??pos.count);i+=3){
        const ia=index?index.getX(i):i,ib=index?index.getX(i+1):i+1,ic=index?index.getX(i+2):i+2;
        const ax=pos.getX(ia),bx=pos.getX(ib),cx=pos.getX(ic);
        if(Math.max(ax,bx,cx)<xmin||Math.min(ax,bx,cx)>xmax)continue;
        const ay=pos.getY(ia),by=pos.getY(ib),vy=pos.getY(ic);
        if(Math.max(ay,by,vy)>=ymin&&Math.min(ay,by,vy)<=ymax)candidates.push(ia,ib,ic);
      }
      yield;
      notices.add(text,null,right,up,width,height,(u,v)=>{
        const dx=-side*u;ray.origin.copy(at(dx,baseline(dx)+v,20));
        let nearest=Infinity;
        for(let i=0;i<candidates.length;i+=3){
          a.fromBufferAttribute(pos,candidates[i]);b.fromBufferAttribute(pos,candidates[i+1]);c.fromBufferAttribute(pos,candidates[i+2]);
          if(!ray.intersectTriangle(a,b,c,false,hit))continue;
          const distance=side*(hit.z-ray.origin.z);
          if(distance>=nearest)continue;
          nearest=distance;T.Triangle.getNormal(a,b,c,normal);
          if(normal.dot(towardSkin)>0)normal.negate();
          target.copy(hit).addScaledVector(normal,.1);
        }
        if(nearest===Infinity)throw Error('Missing door liner underneath '+d.id+' '+text);
        return target;
      });
    }
  }
  yield notices.build();yield frameNotices.build();
}
