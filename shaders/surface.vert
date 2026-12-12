#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 texcoord;
layout(location=3) in vec4 color;
layout(location=4) in mat4 instanceTransform;
uniform mat4 model;
uniform mat4 projectionView;
uniform bool instanced;

out vec3 p;
out vec2 uv;
#ifndef DEPTH
out vec4 tint;
out vec3 n;
out vec2 inkUv;
uniform sampler2D profile;
uniform vec2 sheet;
#endif

void main(){
    mat4 transform = model;
    if(instanced) transform *= instanceTransform;
    p = (transform * vec4(position,1.)).xyz;
    gl_Position = projectionView * vec4(p,1.);
    uv = texcoord;
#ifndef DEPTH
    tint = color;
    // Exact for orthogonal columns with independent scales. Normals use the
    // reciprocal scale even for tiny fasteners attached to an inch-space root.
    mat3 m = mat3(transform);
    n = m * (normal / vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
    inkUv = uv;
    if(sheet.x > 1.5){
        vec2 coord = vec2(-72.,732.) + uv*vec2(1552.,448.);
        inkUv = vec2((coord.x-1030.)/450.,.5+.5*clamp((coord.y-883.)/302.,.001,.999)-sheet.y);
    } else if(sheet.x > .5){
        vec4 bounds = textureLod(profile,vec2((clamp(uv.x,0.,1.)*1023.+.5)/1024.,.5),0.);
        vec2 weights = vec2(65280.,255.)/65535.;
        float lo = dot(bounds.rg,weights), hi = dot(bounds.ba,weights);
        float angle = acos(clamp((2.*uv.y-lo-hi)/max(.0001,hi-lo),-1.,1.));
        inkUv.y = 1.-clamp(angle/3.141592654,.00098,.99902)*.5-sheet.y;
    }
#endif
}
