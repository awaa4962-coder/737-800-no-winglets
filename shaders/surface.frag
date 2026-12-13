in vec4 tint;
in vec3 n;
in vec2 inkUv;
in vec3 shopSpace;
out vec4 outColor;
uniform mat4 lampView;
uniform vec3 eye;
uniform vec4 fog;
uniform vec4 haze;
uniform vec3 hemisphere[2];
uniform vec3 direction[4];
uniform vec3 energy[4];
uniform vec3 emission;
uniform vec4 finish; // roughness, metalness, clearcoat, coat roughness
uniform vec4 lens; // exposure, environment intensity, reflection enable, precise coat
uniform vec4 shadow; // texel size, bias, normal bias, receive shadow
uniform vec4 tile;
uniform vec3 detail; // normal gain, height scale, highlight fade
uniform int mode;
uniform sampler2D inspection;
uniform sampler2D normalMap;
uniform sampler2D roughnessMap;
uniform sampler2D relief;
uniform highp sampler2DShadow depthMap;
uniform sampler2D panorama;
const float pi=3.141592654;

float visibility(vec3 norm) {
    if (shadow.w < .5) return 1.;
    vec3 q = (lampView * vec4(p+shadow.z*norm,1.)).xyz*.5+.5;
    q.z += shadow.y;
    if (any(lessThan(q,vec3(.0))) || any(greaterThan(q,vec3(1.)))) return 1.;
    // Four hardware bilinear comparisons give a tent footprint.
    vec2 h = vec2(shadow.x*.5,0.);
    return .25*(texture(depthMap,q+vec3(h.xy,0.)) + texture(depthMap,q-vec3(h.xy,0.)) +
                texture(depthMap,q+vec3(h.yx,0.)) + texture(depthMap,q-vec3(h.yx,0.)));
}

vec3 environment(vec3 d,float r) {
    if(haze.z>0.){
        vec2 st = vec2(atan(d.z,d.x)*(.5/pi)+.5,asin(clamp(d.y,-1.,1.))/pi+.5);
        st.x += haze.w;
        return textureLod(panorama,st,r*haze.z).rgb;
    }
    // Daylight hemisphere and studio softboxes. Broaden each reflected
    // emitter with roughness and preserve energy through the wider lobe.
    vec3 ground=mix(vec3(.22,.21,.19),vec3(.095,.11,.125),smoothstep(-.62,-.04,d.y));
    vec3 sky=mix(vec3(.85,.95,1.06),vec3(.34,.52,.79),smoothstep(.03,.90,d.y));
    vec3 value=mix(ground,sky,smoothstep(-.035-r*.33,.055+r*.33,d.y));
    vec2 wall=d.xy/max(abs(d.z),.001);
    vec2 offset=abs(wall-(d.z>0.?vec2(-.45,.56):vec2(.55,.39)));
    vec2 edge=vec2(.58,.065)+r*r*1.5;
    vec2 panel=1.-smoothstep(vec2(2.4,.12)-edge,vec2(2.4,.12)+edge,offset);
    vec2 roof=abs(d.xz/max(.001,d.y)-vec2(-.58,-.04));
    edge=vec2(.38,.13)+r*r*1.5;
    vec2 top=1.-smoothstep(vec2(1.6,.34)-edge,vec2(1.6,.34)+edge,roof);
    return value+(vec3(6.7,6.45,6.1)*panel.x*panel.y+vec3(2.65,2.95,3.25)*top.x*top.y*step(.01,d.y))/(1.+9.*r*r);
}

// Fitted RRT/ODT and color transforms as in the reference's ACES pass.
vec3 display(vec3 linear){
    vec3 v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*(linear*(lens.x/.6));
    vec3 c=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
    c=clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);
    return mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,greaterThan(c,vec3(.0031308)));
}

float specular(float r,float nv,float nl,float nh){
    float a=max(.000001,r*r*r*r), b=nh*nh*(a-1.)+1.;
    float g=nl*sqrt(nv*nv*(1.-a)+a)+nv*sqrt(nl*nl*(1.-a)+a);
    return a/(pi*b*b)*(.5/max(g,.0001));
}
float fifth(float x){ float q=x*x; return q*q*x; }

// Finish coordinates belong to the part before hinge, translation or explosion.
// Millimetre-sized features fade at their Nyquist limit, including at grazing angles.
float stipple(vec3 v) {
    vec3 t=fract(v*vec3(.1031,.1030,.0973));
    t+=dot(t,t.yzx+33.33);
    return fract((t.x+t.y)*t.z)-.5;
}
float grain(vec3 q){
    vec3 i=floor(q),f=fract(q);
    f=f*f*(3.-2.*f);
    const vec2 o=vec2(0.,1.);
    return mix(mix(mix(stipple(i),stipple(i+o.yxx),f.x),
                   mix(stipple(i+o.xyx),stipple(i+o.yyx),f.x),f.y),
               mix(mix(stipple(i+o.xxy),stipple(i+o.yxy),f.x),
                   mix(stipple(i+o.xyy),stipple(i+o.yyy),f.x),f.y),f.z);
}
void shopFinish(inout vec3 rgb, inout float rough, inout vec3 normal){
    vec3 mm=shopSpace*1000.;
    vec3 u=dFdx(mm), v=dFdy(mm);
    float footprint=max(length(u),length(v));
    float mid=1.-smoothstep(1.3,6.,footprint);
    float fine=1.-smoothstep(.33,1.38,footprint);
    float textureHeight=0.;
    if(mode==8){
        // Waxy primer: slow amber drift, spray mottling and narrow vertical
        // streaks. Object coordinates keep the finish continuous across seams.
        float stain=grain(mm*vec3(.018,.005,.018))+.45*grain(mm*.054)*mid;
        float dust=grain(mm*.38)*fine;
        float fade=smoothstep(1.2,2.84,shopSpace.y);
        rgb*=mix(vec3(.81,.71,.59),vec3(1.13,1.05,.86),fade)
             * (1.+vec3(.22,.39,.55)*stain+.15*dust);
        rough+=.11*stain+.08*dust;
        textureHeight=.14*dust+.17*stain;
    }else if(mode==5){
        // Metal grain interrupted by wider streaks of passivation.
        float satin=grain(mm*vec3(.047,.88,.81))*fine+
                    grain(mm*vec3(.029,.25,.24))*.63*mid;
        rough=clamp(rough+.18*satin,.14,.7);
        rgb*=1.+.19*satin;
        textureHeight=.061*satin;
    }else if(mode==6){
        vec3 thread=sin(mm*vec3(3.9,4.3,3.7));
        float weave=dot(thread,thread.yzx)*.38*fine+grain(mm*.28)*mid;
        rgb*=1.+.26*weave;
        textureHeight=.15*weave;
    }else if(mode==7){
        float foil=grain(mm*.095)+.45*grain(mm*.32)*mid;
        rgb*=1.+.22*foil;
        rough+=.14*foil;
        textureHeight=.85*foil*mid;
    }else{
        float finishNoise=grain(mm*.76)*fine+.35*grain(mm*.22)*mid;
        rgb*=1.+.073*finishNoise;
        rough+=.09*finishNoise;
        textureHeight=.085*finishNoise;
    }
    vec3 a=dFdx(p)*1000.,b=dFdy(p)*1000.;
    vec3 dr=cross(b,normal),ds=cross(normal,a);
    float det=dot(a,dr);
    vec3 slope=dr*dFdx(textureHeight)+ds*dFdy(textureHeight);
    normal=normalize(normal-sign(det)*slope/max(abs(det),1e-6));
}

void main(){
#ifndef OPAQUE
    if(isClipped()) discard;
#endif
    vec4 base=baseColor*tint;
    float rough=finish.x, metal=finish.y;
#ifdef WING
    vec2 page=vec2(uv.x,1.-uv.y)*512.;
    if(page.y<248.){
        vec3 stamp=wingEngraving(page);
        if(stamp.x<.015)discard;
        rough=mix(rough,.33,stamp.y);
        metal=mix(metal,.78,stamp.y);
        base.rgb=mix(base.rgb,stamp.z*vec3(.93,.99,1.),stamp.x);
    } else {
        base=texture(albedo,vec2(uv.x,1.-(page.y-248.)*(1.5/224.)));
    }
#elif !defined(BARE)
    if((maps&1)!=0){
        vec4 ink;
        if(mode==3){
            vec2 size=vec2(1024.,480.), px=uv*size;
            vec2 dx=dFdx(px),dy=dFdy(px);
            float lod=clamp(.5*log2(max(1.,max(dot(dx,dx),dot(dy,dy)))),0.,4.);
            vec2 cell=vec2(px.y>=432.?1024.:512.,48.);
            vec2 lo=floor(px/cell)*cell, hi=lo+cell;
            float a=floor(lod),b=ceil(lod);
            vec2 s=clamp(px,lo+.5*exp2(a),hi-.5*exp2(a))/size;
            vec2 t=clamp(px,lo+.5*exp2(b),hi-.5*exp2(b))/size;
            ink=mix(textureLod(albedo,s,a),textureLod(albedo,t,b),fract(lod));
        }else{ink=texture(albedo,inkUv);}
        if((maps&16)!=0){
            vec2 q=(inkUv-tile.xy)*tile.zw, inner=min(q,1.-q);
            ink=mix(ink,texture(inspection,q),smoothstep(0.,.055,min(inner.x,inner.y)));
        }
        base*=ink;
    }
#endif
#ifndef OPAQUE
    if(base.a<cutoff)discard;
#endif
#ifdef WING
    // The decal is an alpha-tested cutout over opaque metal. Never let
    // partially covered mip texels open holes into the page background.
    base.a=1.;
#endif
    vec3 V=normalize(eye-p);
    vec3 N=normalize(n)*(gl_FrontFacing?1.:-1.);
    if(mode>=4) shopFinish(base.rgb,rough,N);
    float sun=visibility(N);
    if(mode==2){
        outColor=vec4(display(base.rgb),base.a*(1.-sun));return;
    }
    if(mode==1){
        outColor=vec4(display(base.rgb+emission),base.a);return;
    }
#ifndef BARE
    if((maps&2)!=0) rough*=texture(roughnessMap,uv).g;
    if((maps&12)!=0){
        vec3 dx=dFdx(p),dy=dFdy(p);
        vec2 a=dFdx(uv),b=dFdy(uv);
        vec3 r=cross(dy,N),s=cross(N,dx);
        if((maps&4)!=0){
            vec3 T=r*a.x+s*b.x,B=r*a.y+s*b.y;
            float scale=inversesqrt(max(max(dot(T,T),dot(B,B)),1.e-14));
            vec3 m=texture(normalMap,uv).xyz*2.-1.;
            N=normalize(N*m.z+(m.x*T+m.y*B)*scale*detail.x);
        }
        if((maps&8)!=0){
            float h=texture(relief,uv).r,det=dot(dx,r);
            vec3 slope=(texture(relief,uv+a).r-h)*r+(texture(relief,uv+b).r-h)*s;
            N=normalize(N-detail.y*sign(det)*slope/max(abs(det),1.e-12));
        }
    }
#endif
    rough=clamp(rough,.0525,1.);
    float nv=clamp(dot(N,V),.0001,1.);
#ifdef BARE
    const float coat=0.;
#else
    float coat=finish.z*lens.w*lens.z;
#endif
    metal*=lens.z;
    vec3 f0=mix(vec3(.04),base.rgb,metal);
    vec3 diffuse=base.rgb*(1.-metal);
    vec3 R=reflect(-V,N);
    vec3 hemi=mix(hemisphere[1],hemisphere[0],N.y*.5+.5);
    vec3 result=diffuse*(hemi/pi+environment(N,1.)*lens.y);
    if(lens.z>.5){
        result+=environment(R,rough)*lens.y*mix(f0,max(vec3(1.-rough),f0),fifth(1.-nv))/(1.+rough*rough);
        if(coat>0.) result+=coat*(.04+.96*fifth(1.-nv))*environment(R,finish.w)*lens.y;
    }
    for(int i=0;i<4;i++){
        vec3 L=direction[i];
        float nl=max(0.,dot(N,L));
        if(nl<=0.)continue;
        vec3 response=diffuse/pi;
        if(lens.z>.5){
            vec3 H=normalize(V+L);
            float nh=max(dot(N,H),0.), f=fifth(1.-max(dot(V,H),0.));
            response+=mix(f0,vec3(1.),f)*specular(rough,nv,nl,nh);
            if(coat>0.)response+=coat*(.04+.96*f)*specular(max(finish.w,.0525),nv,nl,nh);
        }
        result+=energy[i]*nl*response*(i==0?sun:1.);
    }
    if(mode>=4){
        // Subtle diffuse bounce from the opening, including shaded inner faces.
        float edge=1.-smoothstep(.03,.42,nv);
        result=result*(.91-.13*edge)+diffuse*vec3(.078,.069,.058)*nv;
    }
    result+=emission;
    if(detail.z>0.) result=mix(result,vec3(.78,.42,.10),detail.z*(.065+.29*pow(1.-nv,2.5)));
    if(fog.w>0.)result=mix(result,fog.rgb,smoothstep(haze.x,haze.y,length(eye-p)));
    outColor=vec4(display(result),base.a);
}
