// WebGL2 host ABI. Rust owns the objects and every draw decision.
// Never retain a view over a Wasm buffer beyond a single import call.
export function graphics(gl, memory) {
    const handles = new Map();
    let id = 0;
    // A restored context does not own names from its previous generation.
    // Drop the references before Rust drops stale VAOs/programs. Never reset
    // the counter: delayed destructors must not delete a newly issued name.
    gl.canvas.addEventListener('webglcontextlost', () => handles.clear());
    const own = object => object ? (handles.set(++id, object), id) : 0;
    const get = i => handles.get(i) || null;
    const release = (fn, i) => { if (i && handles.has(i)) { gl[fn](get(i)); handles.delete(i); } };
    const bytes = (p, n) => new Uint8Array(memory().buffer, p, n);
    const floats = (p, n) => new Float32Array(memory().buffer, p, n);
    const decoder = new TextDecoder();
    const str = (p, n) => decoder.decode(bytes(p,n));
    return {
        context_lost: () => gl.isContextLost(),
        new_shader: t => own(gl.createShader(t)),
        shader_source: (s,p,n) => gl.shaderSource(get(s),str(p,n)),
        compile: s => gl.compileShader(get(s)),
        compiled: s => {
            const ok=gl.getShaderParameter(get(s),gl.COMPILE_STATUS);
            if(!ok) console.error(gl.getShaderInfoLog(get(s)));
            return ok;
        },
        delete_shader: i => release('deleteShader',i),
        new_program: () => own(gl.createProgram()),
        attach: (program,s) => gl.attachShader(get(program),get(s)),
        link: program => gl.linkProgram(get(program)),
        linked: program => {
            const ok=gl.getProgramParameter(get(program),gl.LINK_STATUS);
            if(!ok) console.error(gl.getProgramInfoLog(get(program)));
            return ok;
        },
        delete_program: i => release('deleteProgram',i),
        use_program: i => gl.useProgram(get(i)),
        location: (program,p,n) => own(gl.getUniformLocation(get(program),str(p,n))),
        forget: i => { handles.delete(i); },
        uniform_1i: (u,x) => gl.uniform1i(get(u),x),
        uniform_1f: (u,x) => gl.uniform1f(get(u),x),
        uniform_2: (u,p) => gl.uniform2fv(get(u),floats(p,2)),
        uniform_3: (u,p,n) => gl.uniform3fv(get(u),floats(p,n)),
        uniform_4: (u,p,n) => gl.uniform4fv(get(u),floats(p,n)),
        uniform_m4: (u,p) => gl.uniformMatrix4fv(get(u),false,floats(p,16)),
        new_vao: () => own(gl.createVertexArray()),
        delete_vao: i => release('deleteVertexArray',i),
        bind_vao: i => gl.bindVertexArray(get(i)),
        new_buffer: () => own(gl.createBuffer()),
        delete_buffer: i => release('deleteBuffer',i),
        bind_buffer: (t,i) => gl.bindBuffer(t,get(i)),
        buffer_data: (t,p,n,usage) => gl.bufferData(t,bytes(p,n),usage),
        buffer_sub: (t,o,p,n) => gl.bufferSubData(t,o,bytes(p,n)),
        attrib: (i,n,t,r,s,o) => gl.vertexAttribPointer(i,n,t,!!r,s,o),
        enable_attrib: i => gl.enableVertexAttribArray(i),
        attrib4: (i,a,b,c,d) => gl.vertexAttrib4f(i,a,b,c,d),
        divisor: (i,d) => gl.vertexAttribDivisor(i,d),
        new_texture: () => own(gl.createTexture()),
        delete_texture: i => release('deleteTexture',i),
        active_texture: i => gl.activeTexture(i),
        bind_texture: (t,i) => gl.bindTexture(t,get(i)),
        param: (t,k,v) => gl.texParameteri(t,k,v),
        image: (t,level,internal,w,h,format,type,p,n) =>
            gl.texImage2D(t,level,internal,w,h,0,format,type,
                !p ? null : type===gl.HALF_FLOAT ? new Uint16Array(memory().buffer,p,n/2) : bytes(p,n)),
        sub_image: (t,w,h,format,type,p,n) =>
            gl.texSubImage2D(t,0,0,0,w,h,format,type,bytes(p,n)),
        bitmap: object => own(object),
        upload_bitmap: (t,internal,format,type,id) => gl.texImage2D(t,0,internal,format,type,get(id)),
        sub_bitmap: (t,w,h,format,type,id) => {
            const image=get(id);
            if(!image || image.width!==w || image.height!==h) return 0;
            gl.texSubImage2D(t,0,0,0,format,type,image);
            return 1;
        },
        mipmaps: t => gl.generateMipmap(t),
        anisotropy: (t,level) => {
            const ext=gl.getExtension('EXT_texture_filter_anisotropic');
            if(ext) gl.texParameterf(t,ext.TEXTURE_MAX_ANISOTROPY_EXT,
                Math.min(level,gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        },
        new_fbo: () => own(gl.createFramebuffer()),
        delete_fbo: i => release('deleteFramebuffer',i),
        bind_fbo: (t,i) => gl.bindFramebuffer(t,get(i)),
        attach_tex: (t,a,tt,i) => gl.framebufferTexture2D(t,a,tt,get(i),0),
        framebuffer_status: t => gl.checkFramebufferStatus(t),
        draw_buffer: i => gl.drawBuffers([i]),
        read_buffer: i => gl.readBuffer(i),
        viewport: (x,y,w,h) => gl.viewport(x,y,w,h),
        scissor: (x,y,w,h) => gl.scissor(x,y,w,h),
        enable: i => gl.enable(i),
        disable: i => gl.disable(i),
        depth_write: b => gl.depthMask(!!b),
        depth_func: f => gl.depthFunc(f),
        cull: face => gl.cullFace(face),
        blend: (s,d,a,b) => gl.blendFuncSeparate(s,d,a,b),
        offset: (f,u) => gl.polygonOffset(f,u),
        clear_color: (r,g,b,a) => gl.clearColor(r,g,b,a),
        clear: bits => gl.clear(bits),
        draw: (mode,count,t,o) => gl.drawElements(mode,count,t,o),
        draw_instanced: (mode,count,t,o,n) => gl.drawElementsInstanced(mode,count,t,o,n)
    };
}
