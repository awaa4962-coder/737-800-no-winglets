use crate::gl::*;
use crate::Mat4;
use contracts::MeshData;
use std::mem::size_of_val;
use std::rc::Rc;

#[derive(Copy, Clone, Debug, PartialEq, Eq, Ord, PartialOrd)]
pub struct MeshId(pub(super) u32);
#[derive(Copy, Clone, Debug, PartialEq, Eq, Ord, PartialOrd)]
pub struct TextureId(pub(super) u32);

pub(super) fn allocated(id: u32) -> Result<u32, String> {
    if id == 0 {
        Err("WebGL2 resource allocation failed".into())
    } else {
        Ok(id)
    }
}

struct Buffer(u32, usize);
impl Buffer {
    fn new<T>(target: u32, src: &[T], dynamic: bool) -> Result<Self, String> {
        let id = allocated(new_buffer())?;
        bind_buffer(target, id);
        let size = size_of_val(src);
        buffer_data(
            target,
            src.as_ptr().cast(),
            size,
            if dynamic { DYNAMIC } else { STATIC },
        );
        Ok(Self(id, size))
    }
    fn update<T>(&self, target: u32, src: &[T]) {
        bind_buffer(target, self.0);
        buffer_sub(target, 0, src.as_ptr().cast(), size_of_val(src));
    }
}
impl Drop for Buffer {
    fn drop(&mut self) {
        delete_buffer(self.0)
    }
}
struct Vao(u32);
impl Drop for Vao {
    fn drop(&mut self) {
        delete_vao(self.0)
    }
}
struct Streams {
    position: Buffer,
    normal: Buffer,
    uv: Buffer,
    color: Option<Buffer>,
    transforms: Option<Buffer>,
    count: usize,
    instances: u32,
    center: [f32; 3],
}
impl Streams {
    fn bind(&self) {
        let stream = |v: &Buffer, loc, n| {
            bind_buffer(ARRAY, v.0);
            enable_attrib(loc);
            attrib(loc, n, FLOAT, 0, 0, 0);
        };
        stream(&self.position, 0, 3);
        stream(&self.normal, 1, 3);
        stream(&self.uv, 2, 2);
        if let Some(c) = &self.color {
            stream(c, 3, 4)
        }
        if let Some(m) = &self.transforms {
            bind_buffer(ARRAY, m.0);
            for col in 0..4 {
                let i = 4 + col;
                enable_attrib(i);
                attrib(i, 4, FLOAT, 0, 64, col as i32 * 16);
                divisor(i, 1);
            }
        }
    }
    fn bytes(&self) -> usize {
        self.position.1
            + self.normal.1
            + self.uv.1
            + self.color.as_ref().map_or(0, |b| b.1)
            + self.transforms.as_ref().map_or(0, |b| b.1)
    }
}

pub(super) struct Mesh {
    vao: Vao,
    streams: Rc<Streams>,
    indices: Buffer,
    kind: u32,
    pub count: u32,
    pub mode: u32,
}
impl Mesh {
    pub fn create(
        data: &MeshData,
        colors: &[[f32; 4]],
        transforms: &[Mat4],
        mode: u32,
        dynamic: bool,
    ) -> Result<Self, String> {
        if mode == 4 {
            data.validate()?;
        } else if data.positions.is_empty()
            || data.normals.len() != data.positions.len()
            || data.uvs.len() != data.positions.len()
        {
            return Err("Incomplete line/point streams".into());
        }
        if !colors.is_empty() && colors.len() != data.positions.len() {
            return Err("Invalid vertex colors".into());
        }
        let mut lo = [f32::INFINITY; 3];
        let mut hi = [f32::NEG_INFINITY; 3];
        for p in &data.positions {
            for i in 0..3 {
                lo[i] = lo[i].min(p[i]);
                hi[i] = hi[i].max(p[i]);
            }
        }
        let streams = Rc::new(Streams {
            position: Buffer::new(ARRAY, &data.positions, dynamic)?,
            normal: Buffer::new(ARRAY, &data.normals, dynamic)?,
            uv: Buffer::new(ARRAY, &data.uvs, false)?,
            color: if colors.is_empty() {
                None
            } else {
                Some(Buffer::new(ARRAY, colors, false)?)
            },
            transforms: if transforms.is_empty() {
                None
            } else {
                Some(Buffer::new(ARRAY, transforms, true)?)
            },
            count: data.positions.len(),
            instances: transforms.len() as u32,
            center: std::array::from_fn(|i| 0.5 * (lo[i] + hi[i])),
        });
        Self::with_indices(streams, &data.indices, mode, dynamic)
    }
    fn with_indices(
        streams: Rc<Streams>,
        idx: &[u32],
        mode: u32,
        dynamic: bool,
    ) -> Result<Self, String> {
        if idx.is_empty()
            || idx.len() > i32::MAX as usize / 4
            || idx.iter().any(|&i| i as usize >= streams.count)
        {
            return Err("Invalid draw index".into());
        }
        let vao = Vao(allocated(new_vao())?);
        bind_vao(vao.0);
        streams.bind();
        // Reserve the all-ones u16 value for WebGL2 primitive restart.
        let (kind, indices) = if streams.count <= u16::MAX as usize && !dynamic {
            let compact = idx.iter().map(|&i| i as u16).collect::<Vec<_>>();
            (USHORT, Buffer::new(ELEMENT, &compact, false)?)
        } else {
            (UINT, Buffer::new(ELEMENT, idx, dynamic)?)
        };
        bind_vao(0);
        Ok(Self {
            vao,
            streams,
            indices,
            kind,
            count: idx.len() as u32,
            mode,
        })
    }
    /// The two VAOs own separate EBOs and borrow exactly the same VBOs.
    pub fn view(&self, indices: &[u32]) -> Result<Self, String> {
        if self.mode == 4 && !indices.len().is_multiple_of(3) {
            return Err("Incomplete triangle list".into());
        }
        Self::with_indices(self.streams.clone(), indices, self.mode, false)
    }
    pub fn update_vertices(
        &self,
        positions: &[[f32; 3]],
        normals: &[[f32; 3]],
    ) -> Result<usize, String> {
        if positions.len() != self.streams.count || normals.len() != self.streams.count {
            return Err("Vertex resize requires reallocation".into());
        }
        self.streams.position.update(ARRAY, positions);
        self.streams.normal.update(ARRAY, normals);
        Ok(size_of_val(positions) + size_of_val(normals))
    }
    pub fn update_indices(&mut self, idx: &[u32]) -> Result<usize, String> {
        if self.kind != UINT
            || size_of_val(idx) > self.indices.1
            || idx.iter().any(|&i| i as usize >= self.streams.count)
            || (self.mode == 4 && !idx.len().is_multiple_of(3))
        {
            return Err("Invalid compacted index range".into());
        }
        bind_vao(self.vao.0);
        if !idx.is_empty() {
            self.indices.update(ELEMENT, idx);
        }
        self.count = idx.len() as u32;
        bind_vao(0);
        Ok(size_of_val(idx))
    }
    pub fn update_instances(&self, mats: &[Mat4]) -> Result<usize, String> {
        if mats.len() != self.instances() as usize {
            return Err("Instance resize requires reallocation".into());
        }
        let transforms = self
            .streams
            .transforms
            .as_ref()
            .ok_or("Missing instance stream")?;
        transforms.update(ARRAY, mats);
        Ok(size_of_val(mats))
    }
    pub fn center(&self) -> [f32; 3] {
        self.streams.center
    }
    pub fn instances(&self) -> u32 {
        self.streams.instances
    }
    /// Account for shared vertex storage exactly once even if the source
    /// handle is released before its derived views.
    pub fn bytes_at_insert_or_removal(&self) -> usize {
        self.indices.1
            + if Rc::strong_count(&self.streams) == 1 {
                self.streams.bytes()
            } else {
                0
            }
    }
    pub fn draw(&self, start: u32, count: u32) {
        bind_vao(self.vao.0);
        let offset = start as i32 * if self.kind == USHORT { 2 } else { 4 };
        if self.instances() > 0 {
            draw_instanced(
                self.mode,
                count as i32,
                self.kind,
                offset,
                self.instances() as i32,
            )
        } else {
            draw(self.mode, count as i32, self.kind, offset)
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct TextureOptions {
    pub srgb: bool,
    pub repeat: bool,
    pub mipmapped: bool,
    pub anisotropy: u32,
}
impl Default for TextureOptions {
    fn default() -> Self {
        Self {
            srgb: true,
            repeat: false,
            mipmapped: true,
            anisotropy: 8,
        }
    }
}
pub(super) struct Texture {
    pub handle: u32,
    pub width: u32,
    pub height: u32,
    pub levels: u32,
    pub bytes: usize,
}
impl Texture {
    fn new(w: u32, h: u32, bytes_per_pixel: usize) -> Result<Self, String> {
        let bytes = (w as usize)
            .checked_mul(h as usize)
            .and_then(|n| n.checked_mul(bytes_per_pixel))
            .filter(|&n| n > 0)
            .ok_or("Invalid texture size")?;
        let handle = allocated(new_texture())?;
        active_texture(TEX0);
        bind_texture(TEX, handle);
        Ok(Self {
            handle,
            width: w,
            height: h,
            levels: 0,
            bytes,
        })
    }
    fn params(&mut self, opts: TextureOptions) {
        param(TEX, 0x2801, if opts.mipmapped { 0x2703 } else { LINEAR });
        param(TEX, 0x2800, LINEAR);
        for wrap in [0x2802, 0x2803] {
            param(TEX, wrap, if opts.repeat { REPEAT } else { CLAMP });
        }
        if opts.mipmapped {
            mipmaps(TEX);
            self.levels = self.width.max(self.height).ilog2();
        }
        if opts.anisotropy > 1 {
            anisotropy(TEX, opts.anisotropy);
        }
    }
    pub fn rgba(w: u32, h: u32, rgba: &[u8], opts: TextureOptions) -> Result<Self, String> {
        let mut t = Self::new(w, h, 4)?;
        if t.bytes != rgba.len() {
            return Err("Invalid RGBA byte count".into());
        }
        image(
            TEX,
            0,
            if opts.srgb { 0x8c43 } else { 0x8058 },
            w,
            h,
            RGBA,
            UBYTE,
            rgba.as_ptr(),
            rgba.len(),
        );
        t.params(opts);
        Ok(t)
    }
    pub fn update(&self, rgba: &[u8]) -> Result<usize, String> {
        if self.bytes != rgba.len() || self.bytes != self.width as usize * self.height as usize * 4
        {
            return Err("Incompatible texture update".into());
        }
        active_texture(TEX0);
        bind_texture(TEX, self.handle);
        sub_image(
            TEX,
            self.width,
            self.height,
            RGBA,
            UBYTE,
            rgba.as_ptr(),
            rgba.len(),
        );
        if self.levels > 0 {
            mipmaps(TEX);
        }
        Ok(rgba.len())
    }
    pub fn bitmap(w: u32, h: u32, id: u32, opts: TextureOptions) -> Result<Self, String> {
        let mut t = Self::new(w, h, 4)?;
        upload_bitmap(
            TEX,
            if opts.srgb { 0x8c43 } else { 0x8058 },
            RGBA,
            UBYTE,
            id,
        );
        t.params(opts);
        Ok(t)
    }
    pub fn update_bitmap(&self, id: u32) -> Result<usize, String> {
        if self.bytes != self.width as usize * self.height as usize * 4 {
            return Err("Cannot update HDR texture with a bitmap".into());
        }
        active_texture(TEX0);
        bind_texture(TEX, self.handle);
        if sub_bitmap(TEX, self.width, self.height, RGBA, UBYTE, id) == 0 {
            return Err("Invalid bitmap or mismatched dimensions".into());
        }
        if self.levels > 0 {
            mipmaps(TEX);
        }
        Ok(self.bytes)
    }
    pub fn hdr(w: u32, h: u32, levels: &[&[u16]]) -> Result<Self, String> {
        let mut t = Self::new(w, h, 8)?;
        if levels.is_empty() || levels.len() > w.max(h).ilog2() as usize + 1 {
            return Err("Invalid HDR mip count".into());
        }
        for (level, pixels) in levels.iter().enumerate() {
            let (mw, mh) = ((w >> level).max(1), (h >> level).max(1));
            if pixels.len() != mw as usize * mh as usize * 4 {
                return Err("Invalid HDR mip size".into());
            }
            image(
                TEX,
                level as u32,
                0x881a,
                mw,
                mh,
                RGBA,
                0x140b,
                pixels.as_ptr().cast(),
                size_of_val(*pixels),
            );
        }
        t.levels = levels.len() as u32 - 1;
        param(TEX, 0x813d, t.levels);
        param(TEX, 0x2801, 0x2703);
        param(TEX, 0x2800, LINEAR);
        param(TEX, 0x2802, REPEAT);
        param(TEX, 0x2803, CLAMP);
        Ok(t)
    }
}
impl Drop for Texture {
    fn drop(&mut self) {
        delete_texture(self.handle)
    }
}

pub(super) struct ShadowMap {
    pub fbo: u32,
    pub depth: Texture,
}
impl ShadowMap {
    pub fn new(size: u32) -> Result<Self, String> {
        let depth = Texture::new(size, size, 4)?;
        image(
            TEX,
            0,
            0x81a6,
            size,
            size,
            0x1902,
            UINT,
            std::ptr::null(),
            0,
        );
        param(TEX, 0x2801, LINEAR);
        param(TEX, 0x2800, LINEAR);
        param(TEX, 0x2802, CLAMP);
        param(TEX, 0x2803, CLAMP);
        param(TEX, 0x884c, 0x884e);
        param(TEX, 0x884d, LEQUAL);
        let shadow = Self {
            fbo: allocated(new_fbo())?,
            depth,
        };
        bind_fbo(FBO, shadow.fbo);
        attach_tex(FBO, 0x8d00, TEX, shadow.depth.handle);
        draw_buffer(0);
        read_buffer(0);
        let valid = framebuffer_status(FBO) == 0x8cd5;
        bind_fbo(FBO, 0);
        if valid {
            Ok(shadow)
        } else {
            Err("Incomplete shadow framebuffer".into())
        }
    }
}
impl Drop for ShadowMap {
    fn drop(&mut self) {
        delete_fbo(self.fbo);
    }
}
