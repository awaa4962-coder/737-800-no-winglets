#version 300 es
precision highp float;
precision highp int;
in vec3 p;
in vec2 uv;
uniform vec4 planes[2];
uniform vec4 baseColor;
uniform float cutoff;
uniform sampler2D albedo;
uniform int maps;
bool isClipped(){
    vec4 point = vec4(p,1.);
    return dot(point,planes[0])<0. && dot(point,planes[1])<0.;
}
#ifdef DEPTH
void main(){
    if(isClipped()) discard;
    if(cutoff>0. && (maps&1)!=0 && baseColor.a*texture(albedo,uv).a<cutoff) discard;
}
#endif
