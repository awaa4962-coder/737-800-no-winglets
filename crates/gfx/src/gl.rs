//! Private import declarations. Every pointer argument is borrowed for
//! exactly one synchronous call. The host never stores views into Wasm memory.
#![allow(clippy::too_many_arguments)]
macro_rules! api {
    ($($name:ident($($key:ident : $t:ty),*) $(-> $ret:ty)?; )*) => {
        $(
            #[cfg(not(target_arch="wasm32"))]
            pub(super) fn $name($($key:$t),*) $(-> $ret)? {
                let _=($($key,)*);
                panic!("WebGL2 requires a browser Wasm instance")
            }
            #[cfg(target_arch="wasm32")]
            #[inline]
            pub(super) fn $name($($key:$t),*) $(-> $ret)? {
                #[link(wasm_import_module = "gfx")]
                unsafe extern "C" {
                    fn $name($($key:$t),*) $(-> $ret)?;
                }
                // SAFETY: gfx/gl.js implements the exact scalar ABI below.
                // Caller is private and passes only live, aligned slices.
                unsafe { $name($($key),*) }
            }
        )*
    }
}
api! {
    context_lost()->u32;
    new_shader(kind:u32)->u32;
    shader_source(shader:u32,p:*const u8,n:usize);
    compile(shader:u32);
    compiled(shader:u32)->u32;
    delete_shader(shader:u32);
    new_program()->u32;
    attach(program:u32,shader:u32);
    link(program:u32);
    linked(program:u32)->u32;
    delete_program(program:u32);
    use_program(program:u32);
    location(program:u32,p:*const u8,n:usize)->u32;
    forget(handle:u32);
    uniform_1i(loc:u32,x:i32);
    uniform_1f(loc:u32,x:f32);
    uniform_2(loc:u32,p:*const f32);
    uniform_3(loc:u32,p:*const f32,n:usize);
    uniform_4(loc:u32,p:*const f32,n:usize);
    uniform_m4(loc:u32,p:*const f32);
    new_vao()->u32;
    delete_vao(i:u32);
    bind_vao(i:u32);
    new_buffer()->u32;
    delete_buffer(i:u32);
    bind_buffer(t:u32,i:u32);
    buffer_data(t:u32,p:*const u8,n:usize,usage:u32);
    buffer_sub(t:u32,o:u32,p:*const u8,n:usize);
    attrib(i:u32,n:i32,t:u32,normalized:u32,stride:i32,offset:i32);
    enable_attrib(i:u32);
    attrib4(i:u32,a:f32,b:f32,c:f32,d:f32);
    divisor(i:u32,d:u32);
    new_texture()->u32;
    delete_texture(i:u32);
    active_texture(i:u32);
    bind_texture(t:u32,i:u32);
    param(t:u32,k:u32,v:u32);
    image(t:u32,level:u32,internal:u32,w:u32,h:u32,format:u32,ty:u32,p:*const u8,n:usize);
    sub_image(t:u32,w:u32,h:u32,format:u32,ty:u32,p:*const u8,n:usize);
    upload_bitmap(t:u32,internal:u32,format:u32,ty:u32,id:u32);
    sub_bitmap(t:u32,w:u32,h:u32,format:u32,ty:u32,id:u32)->u32;
    mipmaps(t:u32);
    anisotropy(t:u32,level:u32);
    new_fbo()->u32;
    delete_fbo(i:u32);
    bind_fbo(t:u32,i:u32);
    attach_tex(t:u32,a:u32,tt:u32,i:u32);
    framebuffer_status(t:u32)->u32;
    draw_buffer(i:u32);
    read_buffer(i:u32);
    viewport(x:i32,y:i32,w:i32,h:i32);
    scissor(x:i32,y:i32,w:i32,h:i32);
    enable(i:u32);
    disable(i:u32);
    depth_write(b:u32);
    depth_func(f:u32);
    cull(face:u32);
    blend(s:u32,d:u32,a:u32,b:u32);
    offset(f:f32,u:f32);
    clear_color(r:f32,g:f32,b:f32,a:f32);
    clear(bits:u32);
    draw(mode:u32,count:i32,ty:u32,offset:i32);
    draw_instanced(mode:u32,count:i32,ty:u32,offset:i32,n:i32);
}

pub(super) const TEX: u32 = 0x0de1;
pub(super) const TEX0: u32 = 0x84c0;
pub(super) const FBO: u32 = 0x8d40;
pub(super) const ARRAY: u32 = 0x8892;
pub(super) const ELEMENT: u32 = 0x8893;
pub(super) const DEPTH: u32 = 0x0100;
pub(super) const COLOR: u32 = 0x4000;
pub(super) const CULL: u32 = 0x0b44;
pub(super) const BLEND: u32 = 0x0be2;
pub(super) const DEPTH_TEST: u32 = 0x0b71;
pub(super) const OFFSET: u32 = 0x8037;
pub(super) const SCISSOR: u32 = 0x0c11;
pub(super) const FLOAT: u32 = 0x1406;
pub(super) const UBYTE: u32 = 0x1401;
pub(super) const USHORT: u32 = 0x1403;
pub(super) const UINT: u32 = 0x1405;
pub(super) const RGBA: u32 = 0x1908;
pub(super) const LINEAR: u32 = 0x2601;
pub(super) const CLAMP: u32 = 0x812f;
pub(super) const REPEAT: u32 = 0x2901;
pub(super) const LEQUAL: u32 = 0x0203;
pub(super) const STATIC: u32 = 0x88e4;
pub(super) const DYNAMIC: u32 = 0x88e8;
