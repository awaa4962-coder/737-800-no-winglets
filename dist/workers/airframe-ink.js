// Vector artwork in the aircraft side-elevation datum, shared with the tile worker.
export const airframeInkURL=import.meta.url;
export const sill=808.63;
// Locations measured from the nose in Boeing D6-58325, converted to the DXF datum.
// Heights here are elevations on the curved skin, not distances around the skin.
export function doorsForSide(side){
  const entry=side===1;
  const doors=[
    {type:'entry',x:entry?130:116,y:sill,w:entry?34:30,h:entry?69.5:63.5},
    {type:'exit',x:589.5,y:821.165,w:20,h:38},
    {type:'exit',x:627.5,y:821.165,w:20,h:38},
    {type:'entry',x:1187,y:sill,w:30,h:entry?69.5:62.5},
  ];
  if(!entry)doors.push({type:'cargo',x:268.25,y:757.6,w:48,h:36.7},{type:'cargo',x:1032.5,y:759.6,w:48,h:34.4});
  return doors;
}

export const transverse=[204,304,480,707,906,1060,1140];
export const longitudinal=[[151,386,813],[397,565,813],[647,1159,813],[229,740,877],[740,1098,877]];
export function paintSkinJoints(c,side){
  c.save();c.strokeStyle='rgba(55,59,61,.20)';c.lineWidth=.17;c.beginPath();
  for(const [a,b,y] of longitudinal){c.moveTo(a,y);c.lineTo(b,y);}
  for(const x of transverse){c.moveTo(x,766);c.lineTo(x,830);c.moveTo(x,861);c.lineTo(x,899);}
  c.stroke();c.restore();
  c.save();c.translate(-1.6,sill-6);c.scale(side,-1);
  c.fillStyle='rgba(113,45,40,.77)';c.font='bold .66px Arial';c.textAlign=side===1?'left':'right';
  c.fillText('ANGLE OF ATTACK',0,-.46);c.fillText('DO NOT TOUCH',0,.42);
  c.restore();
  for(const door of doorsForSide(side)){
    const {x,y,w,h}=door;
    c.save();c.translate(x-w/2,y+h);c.scale(1,-1);
    drawDoor(c,door,side);c.restore();
  }
}

function rounded(c,x,y,w,h,r,fill,stroke,width){
  c.beginPath();c.roundRect(x,y,w,h,r);
  if(fill){c.fillStyle=fill;c.fill();}
  if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke();}
}
function drawDoor(c,{w,h,type},side){
  const radius=type==='cargo'?3.4:type==='exit'?5.1:5;
  if(type!=='cargo'){
    // The contrasting exterior surround is wider than the door opening.
    // Keep the narrow metal joint visible inside it, particularly on blue paint.
    const offset=type==='exit'?1.54:.70;
    rounded(c,-offset,-offset,w+2*offset,h+2*offset,radius+offset,null,'#f0f0eb',2.0);
    rounded(c,-offset,-offset,w+2*offset,h+2*offset,radius+offset,null,'#485059',1.04);
  }
  rounded(c,-.55,-.55,w+1.1,h+1.1,radius+.55,null,'rgba(241,239,230,.58)',.40);
  rounded(c,0,0,w,h,radius,null,type==='exit'?'rgba(70,74,76,.55)':'rgba(43,48,49,.88)',type==='exit'?.21:type==='cargo'?.38:.46);
  if(type!=='exit')rounded(c,.42,.42,w-.84,h-.84,radius-.42,null,'rgba(87,91,94,.42)',.20);
  if(type==='exit'){
    // Flush exterior push panel above the glazing. Let the livery show through.
    const panelY=2.03;
    rounded(c,w/2-3.35,panelY,6.7,3.25,.66,null,'rgba(87,92,92,.62)',.16);
    c.save();c.translate(w/2,panelY+1.25);c.scale(side,1);
    c.textAlign='center';c.fillStyle='#5c5350';c.font='bold .58px Arial';
    c.fillText('EMERGENCY EXIT',0,0);c.fillText('PUSH',0,.85);c.restore();
  }
  if(type==='entry'){
    const px=w*.51,py=h*.31;
    c.beginPath();c.ellipse(px,py,2.18,2.28,0,0,Math.PI*2);c.fillStyle='#aeb4b4';c.fill();
    c.beginPath();c.ellipse(px,py,1.72,1.84,0,0,Math.PI*2);
    const glass=c.createLinearGradient(px-2,py-2,px+1,py+2);glass.addColorStop(0,'#60727e');glass.addColorStop(1,'#27343c');c.fillStyle=glass;c.fill();
    c.fillStyle='#888782';c.beginPath();c.moveTo(.6,h-.2);c.lineTo(w-.6,h-.2);c.lineTo(w-2.4,h+1.7);c.lineTo(2.4,h+1.7);c.closePath();c.fill();
    c.lineWidth=.12;c.strokeStyle='rgba(92,97,97,.76)';
    for(const hy of [h*.29,h*.64]){
      rounded(c,-2.7,hy,w*.31,1.38,.27,null,'rgba(100,105,106,.56)',.13);
      for(const dx of [-1.5,.7,4]){c.beginPath();c.moveTo(dx,hy+.09);c.lineTo(dx,hy+1.25);c.stroke();}
    }
    c.save();c.translate(w/2,h*.215);c.scale(side,1);c.fillStyle='#954e48';
    c.font='bold 1.10px Arial';c.textAlign='center';c.fillText('EMERGENCY',0,0);c.fillText('EXIT',0,1.18);c.restore();
  }
  // Small local stencil; its line stays legible when the body paint is changed.
  const cx=w/2,hy=h*(type==='exit'?.12:type==='entry'?.46:.51);
  if(type!=='exit'){
    c.save();c.translate(cx,hy+4.1);c.scale(side,1);
    c.fillStyle='#873f3a';c.textAlign='center';c.font='bold .83px Arial';c.fillText('OPEN',0,.70);
    c.lineWidth=.19;c.strokeStyle='#93433a';c.beginPath();c.moveTo(-3,-6.7);c.quadraticCurveTo(-4.8,-6.8,-5.6,-5.95);c.lineTo(-5.1,-6.0);c.stroke();c.restore();
  }
}

export const staticPort={x:214,y:819};
export const valve={x:1185,y:790,w:14,h:7.6};
// Flush inward-opening door. Skin paint and perimeter metal share one path.
export const apuDoor={x:1231,y:826,outline:[]};
for(let i=0;i<4;i++){
  const a=i*Math.PI/2,cx=[10,-10,-10,10][i],cy=[6,6,-6,-6][i];
  for(let j=0;j<=8;j++)apuDoor.outline.push([cx+2.1*Math.cos(a+j*Math.PI/16),cy+2.1*Math.sin(a+j*Math.PI/16)]);
}
apuDoor.outline.push(apuDoor.outline[0]);

function pen(c,color,width){c.strokeStyle=color;c.lineWidth=width;c.stroke();}
function roundService(c,x,y,w,h,r){c.beginPath();c.roundRect(x,y,w,h,r);}
function oval(c,x,y,rx,ry){c.beginPath();c.ellipse(x,y,rx,ry,0,0,2*Math.PI);}
function mark(c,text,x,y,size,color,side=1){
  c.save();c.translate(x,y);c.scale(side,-1);c.fillStyle=color;
  c.font='600 '+size+'px Arial,sans-serif';c.textAlign='center';c.fillText(text,0,0);c.restore();
}
export function segment(c,x1,y1,x2,y2,color,width){
  c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);pen(c,color,width);
}
export function screw(c,x,y,r){
  oval(c,x,y,r,r);c.fillStyle='#9ba2a3';c.fill();pen(c,'#676e70',r*.21);
  segment(c,x-r*.48,y-r*.25,x+r*.48,y+r*.25,'#626869',r*.23);
}

export function paintServiceMarkings(c,name,side,power){
  c.save();
  const {x,y}=staticPort;
  // On the peacock, the two aft corners fall on dark plumage; the forward
  // corners fall on white enamel. The central area retains the airline paint.
  for(const dx of [-1,1])for(const dy of [-1,1]){
    const color=name==='jinbei'?'#c2deea':name==='peacock'&&dx===1?'#dfbacb':'#87494b';
    c.beginPath();c.moveTo(x+dx*28,y+dy*8.2);c.lineTo(x+dx*28,y+dy*11);
    c.lineTo(x+dx*25,y+dy*11);pen(c,color,.45);
  }
  const ink=name==='jinbei'?'#d8e5e6':name==='peacock'?'#ad7188':'#6e6264';
  const sx=x+9.4;
  mark(c,'STATIC PORTS',sx,y+.8,.86,ink,side);
  mark(c,'DO NOT PLUG OR DEFORM HOLES',sx,y-.41,.52,ink,side);
  if(side<0){
    const inlet=apuDoor;
    c.save();c.translate(inlet.x,inlet.y);
    c.beginPath();inlet.outline.forEach(([dx,dy],i)=>i?c.lineTo(dx,dy):c.moveTo(dx,dy));c.closePath();
    // Keep the airline finish continuous across the closed panel.
    pen(c,name==='jinbei'?'#a9bcc5':'#656b6b',.43);
    for(const dx of [-8.5,9.2])for(const dy of [-4.5,2.5])screw(c,dx,dy,.31);
    c.restore();
    // The external power receptacle has a small hinged cover in the lower
    // right cheek. Its closed exterior is painted with the adjacent skin.
    const [gx,gy]=power;
    roundService(c,gx-3.7,gy-4.3,7.4,8.6,.62);pen(c,'#686d73',.22);
    segment(c,gx-2.7,gy+4.1,gx+2.7,gy+4.1,'#899094',.46);
    for(const dx of [-2.9,2.9])screw(c,gx+dx,gy+3.08,.17);
    roundService(c,gx-.78,gy-3.28,1.56,.66,.21);pen(c,'#515960',.18);
    const {x:ax,y:ay,w,h}=valve;
    roundService(c,ax-w/2-.82,ay-h/2-.55,w+1.64,h+1.1,1.05);
    pen(c,'#ad4943',.8);
    for(const dx of [-1,1])for(const dy of [-.31,0,.31]){
      screw(c,ax+dx*(w/2+.6),ay+dy*h,.18);
    }
    mark(c,'DANGER',ax,ay+h/2+.38,.60,'#f1e2cf',side);

  }
  c.restore();
}


// Exposed stations in the side drawing put the lower pack fairing below the
// cylindrical fuselage baseline. The forward stations are obscured by the cowl.
const bellyStations=[[397,0],[452,1.1],[515,6.1],[589,7.4],[665,5.7],[705,5.2],[751,4.2],[785,2.3],[813,0]];
export function bellyDrop(x,y){
  if(x<=397||x>=813||y>=791)return 0;
  const i=bellyStations.findIndex(([station])=>station>=x);
  const [a,v]=bellyStations[i-1],[b,w]=bellyStations[i];
  const t=Math.max(0,Math.min(1,(y-753)/38));
  return (v+(w-v)*(x-a)/(b-a))*(1-t*t*t*(t*(6*t-15)+10));
}
