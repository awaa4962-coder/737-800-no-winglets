float wingStroke(float d,float halfWidth,float aa){
  return 1.-smoothstep(halfWidth-aa*.5,halfWidth+aa*.5,abs(d));
}
// x = surface coverage, y = bare-metal fraction, z = linear albedo.
vec3 wingEngraving(vec2 p){
  bool panel=p.y>110. && p.x<162., cap=p.y>110. && !panel;
  bool drip=p.y<110. && p.x>235. && p.x<327.;
  vec2 center,axes;float screws;
  if(panel){center=vec2(81.5,153.5);axes=vec2(72.,32.);screws=6.;}
  else if(cap){center=vec2(234,179);axes=vec2(58);screws=12.;}
  else if(p.x>327.){center=vec2(362,34);axes=vec2(26);screws=4.;}
  else if(drip){center=vec2(281,45);axes=vec2(36);screws=6.;}
  else{center=vec2(117,56);axes=vec2(110,48);screws=24.;}
  vec2 q=p-center,l=q/axes,fw=max(fwidth(q),vec2(.1));
  float aa=min(4.,max(fw.x,fw.y)),d;
  if(panel){
    vec2 b=abs(q)-axes+vec2(10.);
    d=length(max(b,0.))+min(max(b.x,b.y),0.)-10.;
  }else d=(length(l)-1.)*min(axes.x,axes.y);
  // Keep every unpainted fragment on its single original skin. The large
  // central blank and outer margins never execute angular fastener work.
  if(d>1.3+aa || (d < -9.-aa && !cap && !drip))discard;
  float edge=wingStroke(d,.64,aa);
  float collar=wingStroke(d+1.65,.96,aa);
  float metal=collar,coverage=max(edge,collar),tone=mix(.075,.59,collar);
  if(cap||drip){
    vec2 hs=cap?vec2(23.,5.4):vec2(11.,2.8);
    vec2 h=abs(q)-hs+1.6;
    float slot=length(max(h,0.))+min(max(h.x,h.y),0.)-1.6;
    float lip=wingStroke(slot,1.05,aa),recess=1.-smoothstep(-aa*.5,aa*.5,slot);
    float pull=1.-smoothstep(-aa*.5,aa*.5,max(abs(q.x)-hs.x+2.3,abs(q.y+1.)-hs.y*.40));
    if(cap && d < -1.5){
      // Machined cap inside the annular gasket. The inset folding handle is
      // surrounded by its pocket, with separate shaded bevel and bright lip.
      coverage=1.;metal=.76;
      float seal=wingStroke(d+4.7,1.5,aa);
      float bevel=wingStroke(d+8.,1.3,aa);
      tone=mix(.24+.065*l.y+.04*l.x,.035,seal);
      tone=mix(tone,.38-.24*l.y,bevel);
    }
    if(recess>0. || lip>0.){
      coverage=max(coverage,max(recess,lip));metal=max(metal,max(lip,pull));
      tone=mix(tone,.065,recess);tone=mix(tone,.66,lip);tone=mix(tone,.36+.18*clamp(-q.y/hs.y,0.,1.),pull);
    }
  }
  // Subpixel fasteners integrate into the collar at distant viewing scales.
  if(max(fw.x,fw.y)<5. && d>=-9.-aa && d<=.3+aa){
    vec2 screw;
    if(panel)screw=vec2(clamp(floor(q.x/(axes.x-7.)+.5),-1.,1.)*(axes.x-7.),sign(q.y)*(axes.y-7.));
    else{
      float a=floor(atan(l.y,l.x)*screws/6.2831853+.5)*6.2831853/screws;
      screw=(axes-4.)*vec2(cos(a),sin(a));
    }
    vec2 bolt=q-screw;
    float head=1.-smoothstep(1.25-aa*.5,1.25+aa*.5,length(bolt));
    coverage=max(coverage,head);metal=max(metal,head);
    tone=mix(tone,mix(.68,.12,smoothstep(-.75,.75,bolt.x+bolt.y)),head);
  }
  return vec3(coverage,metal,tone);
}
