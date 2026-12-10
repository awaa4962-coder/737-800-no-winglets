export const inkURL=import.meta.url;
const TAU=Math.PI*2;
const red='#a72526', ink='#4b5050', seam='rgba(59,67,66,.69)';
export function rounded(w,h,r,n=3){
  const points=[];
  for(let k=0;k<4;k++)for(let i=0;i<=n;i++){
    const a=(k+i/n)*Math.PI/2;
    points.push([[1,-1,-1,1][k]*(w/2-r)+r*Math.cos(a),[1,1,-1,-1][k]*(h/2-r)+r*Math.sin(a)]);
  }
  return points;
}
function label(c,s,text,x,y,size,color){
  c.save();c.translate(x,y);c.scale(s,-1);c.textAlign='center';c.fillStyle=color;
  c.font='600 '+size+'px Arial,sans-serif';c.fillText(text,0,0);c.restore();
}
function path(c,pts,color,width,closed=false){
  c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));if(closed)c.closePath();
  c.lineWidth=width;c.strokeStyle=color;c.stroke();
}
function panel(c,x,y,w,h,r=1.3,project=(u,v)=>[u,v]){
  const loop=rounded(w,h,r);
  path(c,loop.map(([a,b])=>project(x+a,y+b)),seam,.24,true);
  c.fillStyle='#707674';
  for(let j=0;j<2;j++)for(let i=0,n=Math.ceil(w/6);i<=n;i++){
    const u=(w-2*r)*(i/n-.5),at=project(x+u,y+(j-.5)*(h-1.2));
    c.beginPath();c.arc(at[0],at[1],.16,0,TAU);c.fill();
  }
}
function brackets(c,x,y,w,h){
  for(const a of [-1,1])for(const b of [-1,1]){
    const u=x+a*w/2,v=y+b*h/2;
    path(c,[[u-a*1.6,v],[u,v],[u,v-b*1.25]],red,.39);
  }
}
export const reliefs=[
  {id:'positive-relief-upper',x:1184,y:798.8,w:7.4,h:2.9},
  {id:'positive-relief-lower',x:1186,y:783.1,w:6.1,h:1.4}
];
export const fairingPanels=[[508,773,21,9],[538,773,28,9],[558,782,11,8],
  [624,767,23,9],[655,767,28,9],[682,767,19,9],[815,774,28,11],[847,776,24,11]];
// 737-800 CAD projected intersections, one per trim degree from -4 through +10.
const trimTicks=[[1286.68683,879.18768],[1287.0914,877.94012],[1287.47656,876.70244],[1287.84543,875.47345],[1288.20035,874.25201],[1288.5437,873.03716],[1288.87706,871.82793],[1289.20245,870.62358],[1289.52143,869.4233],[1289.83516,868.22636],[1290.14444,867.03205],[1290.44999,865.83961],[1290.75294,864.64847],[1291.05369,863.45786],[1291.35303,862.26718]];
export function paintFuselageDetails(c,side,onSide){
  c.save();c.lineCap='round';c.lineJoin='round';
  // The forward pair shares one keep-clean zone. Only the four outside
  // corners bound it; keep the separate lower nose port's own warning.
  // paintServiceMarkings supplies the paired ports' common outer corners in
  // colours matched to each livery; a second inner border would duplicate it.
  brackets(c,70,790,11.5,12.5);
  for(const [x,y,halfHeight] of [[70,790,6.25],[208.65,818.9,11]]){
    label(c,side,'DO NOT PAINT',x,y+halfHeight+.45,.95,red);
    label(c,side,'KEEP CLEAN',x,y-halfHeight-1.05,.88,red);
  }
  label(c,side,'NO PAINT',-27.8,819.2,.86,ink);
  if(side===1){
    // The jetbridge datum follows the changing slope of the port cheek (09).
    const rail=t=>[68+11*t-3*t*t,884-88*t];
    for(let i=0;i<18;i++)path(c,[rail(i/18),rail((i+1)/18)],i%2?'#eeeae2':red,.78);
    'AIRBRIDGE'.split('').forEach((letter,i)=>{const [x,y]=rail(.20+i*.067);label(c,side,letter,x-2.25,y,2.15,red);});
  }else{
    brackets(c,94,779,9.5,8.2);label(c,side,'OXYGEN',94,784.2,1.05,ink);
    label(c,side,'GROUND INTERPHONE',49,786.4,.75,ink);
    panel(c,49,790,5.3,4.5,.68);
    for(const {x,y,h} of reliefs){
      label(c,side,'SAFETY RELIEF VALVE',x,y+h*.72, .64,ink);
      label(c,side,'STATIC PORT',x,y-h*.83,.57,ink);
      label(c,side,'DO NOT PLUG OR OBSTRUCT',x,y-h*.83-.73,.53,ink);
    }
    // Boeing 737NG 21-30-00 locates the negative relief door forward of the
    // outflow valve on the right lower fuselage.
    panel(c,1153.5,795.1,9.8,5.8,1.15);
    label(c,side,'NEGATIVE PRESSURE RELIEF',1153.5,799.15,.55,ink);
    brackets(c,1167.2,791,5.1,4.1);
  }
  const project=onSide?(x,y)=>[x,onSide(x,y,side).y]:undefined;
  for(const [x,y,w,h] of fairingPanels)panel(c,x,y,w,h,1.4,project);
  panel(c,450,766.5,24,6.2,1.3,project); // retractable landing-light cover
  if(side===1)panel(c,285,769.5,12.4,5.3,1.0);
  for(const [x,y,w,h] of [[1292,828,26,9],[1335,835,27,10],[1372,843,18,7]])panel(c,x,y,w,h,1.1);
  const [tx,ty]=trimTicks[4];
  label(c,side,'STAB TRIM',tx-14.5,ty+11.2,1.5,ink);
  for(let d=-4;d<=10;d++){
    const [x,y]=trimTicks[d+4],w=(d%2===0?2.6:1.4);
    path(c,[[x-7.8-w,y],[x-7.8,y]],d>=0&&d<=5?'#277c4e':ink,.52);
    if(d===-4||d===0||d===5||d===10)label(c,side,String(d),x-12.7,y-.44,1.15,ink);
  }
  c.restore();
}

