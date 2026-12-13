use crate::gl::*;
use crate::gpu::{Mesh, ShadowMap, Texture};
use crate::program::{Program, Variant};
use crate::{
    Draw, Face, Frame, Mat4, Material, MeshId, Shading, Shadow, Stats, TextureId, TextureOptions,
};
use contracts::MeshData;
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Primitive {
    Triangles,
    Lines,
    Points,
}
impl Primitive {
    fn mode(self) -> u32 {
        match self {
            Self::Triangles => 4,
            Self::Lines => 1,
            Self::Points => 0,
        }
    }
}

type ShadowKey = (u64, Shadow, Mat4);
pub struct Renderer {
    meshes: BTreeMap<MeshId, Mesh>,
    textures: BTreeMap<TextureId, Texture>,
    next: u32,
    surface: Program,
    opaque: Program,
    bare: Program,
    depth: Program,
    wing: Option<Program>,
    scratch: ShadowMap,
    full: Option<ShadowMap>,
    preview: Option<ShadowMap>,
    last_shadow: Option<ShadowKey>,
    fallback: Texture,
    order: Vec<(usize, bool, i16, f32)>,
    pending: Stats,
    warm: bool,
}

fn toggle(name: u32, active: bool) {
    if active {
        enable(name)
    } else {
        disable(name)
    }
}
#[derive(Default)]
struct State {
    face: Option<Face>,
    blend: Option<bool>,
    depth_write: Option<bool>,
    depth_test: Option<bool>,
    offset: Option<[f32; 2]>,
    textures: [u32; 8],
}
impl State {
    fn texture(&mut self, unit: usize, id: u32) {
        if self.textures[unit] != id {
            active_texture(TEX0 + unit as u32);
            bind_texture(TEX, id);
            self.textures[unit] = id;
        }
    }
    fn pipeline(&mut self, m: &Material, depth: bool) {
        let face = if depth {
            match m.face {
                Face::Front => Face::Back,
                Face::Back => Face::Front,
                _ => Face::Both,
            }
        } else {
            m.face
        };
        if self.face != Some(face) {
            toggle(CULL, face != Face::Both);
            if face != Face::Both {
                cull(if face == Face::Back { 0x0404 } else { 0x0405 })
            }
            self.face = Some(face);
        }
        let alpha = !depth && m.transparent;
        if self.blend != Some(alpha) {
            toggle(BLEND, alpha);
            self.blend = Some(alpha);
        }
        let test = depth || m.depth_test;
        if self.depth_test != Some(test) {
            toggle(DEPTH_TEST, test);
            self.depth_test = Some(test)
        }
        let write = depth || m.depth_write;
        if self.depth_write != Some(write) {
            depth_write(write as u32);
            self.depth_write = Some(write)
        }
        let bias = if depth { None } else { m.polygon_offset };
        if self.offset != bias {
            toggle(OFFSET, bias.is_some());
            if let Some([factor, units]) = bias {
                offset(factor, units);
            }
            self.offset = bias;
        }
    }
}

impl Renderer {
    pub fn new() -> Result<Self, String> {
        if context_lost() != 0 {
            return Err("WebGL2 context lost".into());
        }
        let surface = Program::new(Variant::Surface)?;
        let depth = Program::new(Variant::Depth)?;
        let scratch = ShadowMap::new(1)?;
        let fallback = Texture::rgba(
            1,
            1,
            &[255; 4],
            TextureOptions {
                srgb: false,
                repeat: false,
                mipmapped: false,
                anisotropy: 1,
            },
        )?;
        depth_func(LEQUAL);
        blend(0x0302, 0x0303, 1, 0x0303);
        attrib4(3, 1., 1., 1., 1.);
        Ok(Self {
            meshes: BTreeMap::new(),
            textures: BTreeMap::new(),
            next: 1,
            surface,
            opaque: Program::new(Variant::Opaque)?,
            bare: Program::new(Variant::Bare)?,
            depth,
            wing: None,
            scratch,
            full: None,
            preview: None,
            last_shadow: None,
            fallback,
            order: Vec::new(),
            pending: Stats::default(),
            warm: true,
        })
    }
    /// Call when restoring after a context loss. Old resource handles become
    /// invalid. Re-upload the retained mesh / texture recipes in the caller.
    pub fn restore(&mut self) -> Result<(), String> {
        let mut fresh = Self::new()?;
        fresh.next = self.next;
        *self = fresh;
        Ok(())
    }
    fn id(&mut self) -> u32 {
        let i = self.next;
        self.next = self
            .next
            .checked_add(1)
            .expect("WebGL resource id exhausted");
        i
    }
    pub fn upload(&mut self, mesh: &MeshData) -> Result<MeshId, String> {
        self.upload_streams(mesh, &[], &[], Primitive::Triangles, false)
    }
    pub fn upload_streams(
        &mut self,
        mesh: &MeshData,
        colors: &[[f32; 4]],
        transforms: &[Mat4],
        primitive: Primitive,
        dynamic: bool,
    ) -> Result<MeshId, String> {
        let m = Mesh::create(mesh, colors, transforms, primitive.mode(), dynamic)?;
        Ok(self.insert(m))
    }
    fn uploaded(&mut self, bytes: usize) {
        self.pending.upload_bytes += bytes;
        self.pending.uploads += 1;
    }
    fn insert(&mut self, m: Mesh) -> MeshId {
        let key = MeshId(self.id());
        let size = m.bytes_at_insert_or_removal();
        self.pending.geometry_bytes += size;
        self.uploaded(size);
        self.meshes.insert(key, m);
        self.last_shadow = None;
        key
    }
    pub fn index_view(&mut self, parent: MeshId, indices: &[u32]) -> Result<MeshId, String> {
        let view = self
            .meshes
            .get(&parent)
            .ok_or("Stale geometry")?
            .view(indices)?;
        // Colour-only LOD views share the parent shadow caster. No depth change.
        let previous = self.last_shadow;
        let key = self.insert(view);
        self.last_shadow = previous;
        Ok(key)
    }
    pub fn update_vertices(
        &mut self,
        key: MeshId,
        positions: &[[f32; 3]],
        normals: &[[f32; 3]],
    ) -> Result<(), String> {
        let bytes = self
            .meshes
            .get(&key)
            .ok_or("Stale geometry")?
            .update_vertices(positions, normals)?;
        self.uploaded(bytes);
        Ok(())
    }
    pub fn update_indices(&mut self, key: MeshId, indices: &[u32]) -> Result<(), String> {
        let bytes = self
            .meshes
            .get_mut(&key)
            .ok_or("Stale geometry")?
            .update_indices(indices)?;
        self.uploaded(bytes);
        Ok(())
    }
    pub fn update_instances(&mut self, key: MeshId, matrices: &[Mat4]) -> Result<(), String> {
        let bytes = self
            .meshes
            .get(&key)
            .ok_or("Stale geometry")?
            .update_instances(matrices)?;
        self.uploaded(bytes);
        Ok(())
    }
    pub fn remove(&mut self, key: MeshId) {
        if let Some(m) = self.meshes.remove(&key) {
            self.pending.geometry_bytes -= m.bytes_at_insert_or_removal();
            self.last_shadow = None;
        }
    }
    fn insert_texture(&mut self, tex: Texture) -> TextureId {
        let id = TextureId(self.id());
        self.pending.texture_bytes += tex.bytes;
        self.uploaded(tex.bytes);
        self.textures.insert(id, tex);
        id
    }
    pub fn upload_rgba(
        &mut self,
        w: u32,
        h: u32,
        rgba: &[u8],
        options: TextureOptions,
    ) -> Result<TextureId, String> {
        Ok(self.insert_texture(Texture::rgba(w, h, rgba, options)?))
    }
    pub fn upload_bitmap(
        &mut self,
        w: u32,
        h: u32,
        id: u32,
        options: TextureOptions,
    ) -> Result<TextureId, String> {
        let t = Texture::bitmap(w, h, id, options);
        forget(id);
        Ok(self.insert_texture(t?))
    }
    pub fn upload_hdr(&mut self, w: u32, h: u32, levels: &[&[u16]]) -> Result<TextureId, String> {
        Ok(self.insert_texture(Texture::hdr(w, h, levels)?))
    }
    pub fn update_rgba(&mut self, id: TextureId, rgba: &[u8]) -> Result<(), String> {
        let bytes = self
            .textures
            .get(&id)
            .ok_or("Stale texture")?
            .update(rgba)?;
        self.uploaded(bytes);
        Ok(())
    }
    pub fn update_bitmap(&mut self, id: TextureId, handle: u32) -> Result<(), String> {
        let result = self
            .textures
            .get(&id)
            .ok_or_else(|| String::from("Stale texture"))
            .and_then(|texture| texture.update_bitmap(handle));
        forget(handle);
        self.uploaded(result?);
        Ok(())
    }
    pub fn set_texture_filter(&mut self, id: TextureId, level: u32) {
        if let Some(tex) = self.textures.get(&id) {
            active_texture(TEX0);
            bind_texture(TEX, tex.handle);
            anisotropy(TEX, level);
        }
    }
    pub fn remove_texture(&mut self, id: TextureId) {
        if let Some(t) = self.textures.remove(&id) {
            self.pending.texture_bytes -= t.bytes;
        }
    }
    pub fn prepare_wing(&mut self) -> Result<(), String> {
        if self.wing.is_none() {
            self.wing = Some(Program::new(Variant::Wing)?);
        }
        Ok(())
    }
    /// A quality change retires both maps, including the inactive movement
    /// pass. Switching back therefore never retains the 4K depth texture.
    pub fn reset_shadows(&mut self) {
        self.last_shadow = None;
        self.full = None;
        self.preview = None;
    }
    fn map(&self, mode: Shadow) -> &ShadowMap {
        match mode {
            Shadow::Off => &self.scratch,
            Shadow::Preview | Shadow::ExtremePreview => self.preview.as_ref().unwrap(),
            Shadow::Full | Shadow::Extreme => self.full.as_ref().unwrap(),
        }
    }
    fn prepare(&mut self, frame: &Frame, draws: &[Draw]) -> Result<(), String> {
        let map = match frame.shadow {
            Shadow::Full | Shadow::Extreme => Some(&mut self.full),
            Shadow::Preview | Shadow::ExtremePreview => Some(&mut self.preview),
            Shadow::Off => None,
        };
        if let Some(slot) = map {
            if slot
                .as_ref()
                .is_none_or(|m| m.depth.width != frame.shadow.size())
            {
                self.last_shadow = None;
                *slot = None;
                *slot = Some(ShadowMap::new(frame.shadow.size())?);
            }
        }
        if self.wing.is_none() && draws.iter().any(|d| d.material.shading == Shading::Wing) {
            self.prepare_wing()?;
        }
        self.order.clear();
        for (i, d) in draws.iter().enumerate() {
            let mesh = self
                .meshes
                .get(&d.mesh)
                .ok_or("Stale mesh in render queue")?;
            if let Some((start, count)) = d.range {
                if start > mesh.count || count > mesh.count - start {
                    return Err("Draw out of range".into());
                }
            }
            if d.shadow_mesh
                .is_some_and(|id| !self.meshes.contains_key(&id))
            {
                return Err("Stale shadow mesh".into());
            }
            let transparent = d.material.transparent;
            let depth = {
                let [x, y, z] = mesh.center();
                let m = &d.model;
                let mut dist = 0.;
                for axis in 0..3 {
                    let v = m[axis] * x + m[axis + 4] * y + m[axis + 8] * z + m[axis + 12]
                        - frame.eye[axis];
                    dist += v * v;
                }
                if transparent {
                    -dist
                } else {
                    dist
                }
            };
            self.order.push((i, transparent, d.order, depth));
        }
        self.order.sort_unstable_by(|a, b| {
            a.1.cmp(&b.1)
                .then(a.2.cmp(&b.2))
                .then_with(|| a.3.total_cmp(&b.3))
                .then(a.0.cmp(&b.0))
        });
        Ok(())
    }
    fn pass(&self, f: &Frame, draws: &[Draw], depth: bool, warm: bool, stats: &mut Stats) {
        let mut state = State::default();
        let mut variant = None;
        let mut material = None;
        let env = f
            .panorama
            .and_then(|k| self.textures.get(&k))
            .unwrap_or(&self.fallback);
        disable(OFFSET);
        depth_write(1);
        if depth {
            let target = self.map(if warm { Shadow::Off } else { f.shadow });
            bind_fbo(FBO, target.fbo);
            viewport(0, 0, target.depth.width as i32, target.depth.height as i32);
            clear(DEPTH);
        } else {
            bind_fbo(FBO, 0);
            viewport(0, 0, f.width as i32, f.height as i32);
            if warm {
                enable(SCISSOR);
                scissor(0, 0, 1, 1);
            }
            let [r, g, b, a] = f.clear;
            clear_color(r, g, b, a);
            clear(COLOR | DEPTH);
            state.texture(6, self.map(f.shadow).depth.handle);
            state.texture(7, env.handle);
        }
        let mut seen = 0u32;
        let mut warm_section = false;
        for &(i, _, _, _) in &self.order {
            let d = &draws[i];
            let m = &d.material;
            if depth && !d.cast_shadow && !warm {
                continue;
            }
            let shadow = if depth { d.shadow_mesh } else { None };
            let mesh = &self.meshes[&shadow.unwrap_or(d.mesh)];
            let (start, mut count) = if shadow.is_some() {
                (0, mesh.count)
            } else {
                d.range.unwrap_or((0, mesh.count))
            };
            if count == 0 {
                continue;
            }
            // The first static opaque buffer primes the real clipped colour and
            // shadow variants without ever changing its production draw.
            let section_sample = warm
                && !warm_section
                && !m.transparent
                && m.shading == Shading::Surface
                && mesh.instances() == 0
                && count >= 3;
            warm_section |= section_sample;
            let kind = if depth {
                Variant::Depth
            } else if section_sample {
                Variant::Surface
            } else if m.shading == Shading::Wing {
                Variant::Wing
            } else if m.alpha_test <= 0. && d.planes == [[0.; 4]; 2] {
                if m.clearcoat == 0.
                    && m.albedo.is_none()
                    && m.roughness_map.is_none()
                    && m.normal_map.is_none()
                    && m.bump_map.is_none()
                {
                    Variant::Bare
                } else {
                    Variant::Opaque
                }
            } else {
                Variant::Surface
            };
            if warm {
                let key = 1
                    << ((kind as u32) * 4
                        + 2 * (mesh.instances() > 0) as u32
                        + m.transparent as u32);
                if seen & key != 0 {
                    continue;
                }
                seen |= key;
                count = count.min(3);
            }
            let prog = match kind {
                Variant::Depth => &self.depth,
                Variant::Surface => &self.surface,
                Variant::Opaque => &self.opaque,
                Variant::Bare => &self.bare,
                Variant::Wing => self.wing.as_ref().unwrap(),
            };
            if variant != Some(kind) {
                prog.frame(f, env.levels);
                variant = Some(kind);
                material = None;
            }
            if material != Some(m) {
                state.pipeline(m, depth);
                prog.material(m);
                let textures = [
                    m.albedo,
                    m.roughness_map,
                    m.normal_map,
                    m.bump_map,
                    m.inspection,
                    m.profile,
                ];
                for (unit, id) in textures
                    .into_iter()
                    .enumerate()
                    .take(if depth { 1 } else { 6 })
                {
                    state.texture(
                        unit,
                        id.and_then(|key| self.textures.get(&key))
                            .unwrap_or(&self.fallback)
                            .handle,
                    );
                }
                material = Some(m);
            }
            let planes = if section_sample {
                [[0., -1., 0., 0.], [0., 0., -1., 0.]]
            } else if depth && !d.clip_shadow {
                [[0.; 4]; 2]
            } else {
                d.planes
            };
            prog.draw(&d.model, mesh.instances(), &planes, d.receive_shadow, f);
            mesh.draw(start, count);
            let tris = if mesh.mode == 4 {
                count / 3 * mesh.instances().max(1)
            } else {
                0
            };
            if warm {
                stats.warmup_calls += 1;
            } else if depth {
                stats.shadow_calls += 1;
                stats.shadow_triangles += tris;
            } else {
                stats.calls += 1;
                stats.triangles += tris;
            }
        }
        if warm && !depth {
            disable(SCISSOR)
        }
    }
    /// Request one hidden warmup in the same presentation callback as the
    /// full visible frame. No extra scene objects or resource uploads.
    pub fn request_warmup(&mut self) {
        self.warm = true;
    }
    pub fn render(&mut self, f: &Frame, draws: &[Draw]) -> Result<Stats, String> {
        if context_lost() != 0 {
            return Err("WebGL2 context lost".into());
        }
        if f.width == 0 || f.height == 0 {
            return Err("Empty viewport".into());
        }
        self.prepare(f, draws)?;
        let mut stats = self.pending;
        self.pending.upload_bytes = 0;
        self.pending.uploads = 0;
        stats.programs = 4 + self.wing.is_some() as u32;
        if self.warm && !draws.is_empty() {
            self.pass(f, draws, true, true, &mut stats);
            self.pass(f, draws, false, true, &mut stats);
            self.warm = false;
        }
        let key = (f.shadow_revision, f.shadow, f.lamp_view);
        if f.shadow != Shadow::Off && self.last_shadow != Some(key) {
            self.pass(f, draws, true, false, &mut stats);
            self.last_shadow = Some(key);
        }
        self.pass(f, draws, false, false, &mut stats);
        bind_vao(0);
        active_texture(TEX0);
        depth_write(1);
        disable(OFFSET);
        Ok(stats)
    }
}
