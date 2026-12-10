const paths=new Map();
function fixedPath(d){
  if(!paths.has(d))paths.set(d,new Path2D(d));
  return paths.get(d);
}
function fill(ctx, color, path) {
  ctx.fillStyle=color;
  ctx.fill(fixedPath(path));
}
function ellipse(ctx, x, y, rx, ry, color, rotation=0) {
  ctx.beginPath();
  ctx.ellipse(x,y,rx,ry,rotation,0,Math.PI*2);
  ctx.fillStyle=color;
  ctx.fill();
}
// The four golden fish are on the upper inboard sides of the nacelles.
export function paintEngineFish(ctx){
  const yellow='#ffcb27',ink='#24292a';
  ctx.fillStyle='#fff';ctx.fillRect(0,0,1024,1024);
  for(const x of [138,393]){
    ctx.save();ctx.translate(x,662);ctx.scale(1.55,-1.45);
    const body='M0 2 C-1 -10 8 -20 24 -23 Q28 -31 36 -30 L33 -25 Q52 -29 64 -21 Q71 -20 76 -21 Q78 -30 83 -38 Q83 -28 86 -23 Q93 -17 104 -15 Q99 -12 83 -13 L73 -14 Q72 -4 65 1 L71 8 Q64 8 58 6 Q48 14 29 17 Q6 19 0 8 Z';
    const shape=fixedPath(body);
    ctx.fillStyle=yellow;ctx.fill(shape);ctx.strokeStyle=ink;ctx.lineWidth=2.2;ctx.stroke(shape);
    ctx.save();ctx.clip(shape);
    for(const k of [10,25,41,57]){
      fill(ctx,ink,`M${k-6} -32 Q${k+5} -12 ${k+22} 13 L${k+18} 22 Q${k+10} -4 ${k-11} -26 Z`);
    }
    ctx.restore();
    fill(ctx,'#f4a720','M33 2 Q42 -7 49 -6 Q50 0 43 5 Q39 10 34 9 Z');
    ellipse(ctx,9,0,4.2,3.9,'#fff');ellipse(ctx,10,0,2.7,2.6,ink);
    fill(ctx,ink,'M1 8 Q6 11 13 8 Q8 14 2 11 Z');
    ctx.restore();
  }
}

// A plan projection keeps these two underside motifs continuous across the keel.
export function paintBellyFish(ctx){
  function fish(x,y,length,angle){
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(length/180,length/180);
    const shape=new Path2D('M0 0 C1 -12 25 -17 52 -17 Q66 -19 87 -16 C110 -14 132 -5 157 -5 Q171 -8 183 -15 Q172 1 153 4 C128 12 101 11 79 13 C45 20 12 14 0 4 Z');
    ctx.fillStyle='#095793';ctx.fill(shape);ctx.strokeStyle='#172a33';ctx.lineWidth=3.5;ctx.stroke(shape);
    fill(ctx,'#213954','M46 -12 Q51 -32 66 -42 Q62 -24 65 -17 L72 -11 Z');
    fill(ctx,'#f0f1e8','M45 -10 Q51 -26 60 -32 Q56 -21 60 -15 Z');
    fill(ctx,'#213954','M53 8 Q62 12 74 12 Q65 18 62 26 Q54 21 53 8 Z');
    fill(ctx,'#d4e5e2','M84 1 Q134 3 167 -7 Q140 5 96 4 Z');
    ctx.restore();
  }
  fish(33,99,379,.13);fish(495,168,441,-.095);
}

