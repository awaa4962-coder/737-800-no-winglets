import {vec} from './model-geometry.js';
import {nacelleFitting} from './nacelle-exterior-panels.js';

// A service access cover exposes a recessed lockout fixture, not the bypass
// stream. Keep the well, safety pin bore and release cam behind the sleeve.
export function buildLockoutBay(owner,w,surface){
  const f=nacelleFitting(owner,'lockout-release-mechanism'),l=w.lateral;
  const p=(x,y,d)=>surface(x,y,l,d);
  const corners=[[w.x0,w.y0],[w.x1,w.y0],[w.x1,w.y1],[w.x0,w.y1],[w.x0,w.y0]];
  f.skin(corners.map(([x,y])=>[p(x,y,-.18),p(x,y,-.88)]),0x87917a);
  const a=w.x0,b=w.x1,c=w.y0,d=w.y1,x=(a+b)/2,y=(c+d)/2;
  f.skin([[p(a,c,-.88),p(b,c,-.88)],[p(a,d,-.88),p(b,d,-.88)]],0x8f9680);
  f.pin(p(x,y,-.86),p(x,y,-.49),1.1,.94,0x9eaaa3);
  f.pin(p(x,y,-.49),p(x,y,-.44),.48,.46,0x353d3d);
  f.pin(p(x+.64,y-.48,-.66),p(x+1.55,y-.96,-.53),.19,.16,0xbb8b3e);
  const bar=p(x-1.76,y,-.54);f.pin(bar.clone().add(vec(0,-.7,0)),bar.clone().add(vec(0,.7,0)),.19,.19,0x718079);
  return f.build();
}
