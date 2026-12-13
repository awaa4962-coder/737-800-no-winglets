//! Rust WebGL2 renderer. A Renderer owns one exclusively bound WebGL2
//! context. The caller keeps CPU mesh and texture recipes for context recovery.
mod camera;
mod gl;
mod gpu;
mod program;
mod render;

pub use camera::{mul, orthographic, perspective, view_matrix, Frame, Light, Shadow, IDENTITY};
pub use contracts::Mat4;
pub use gpu::{MeshId, TextureId, TextureOptions};
pub use render::{Primitive, Renderer};

pub fn linear_rgb(srgb: u32) -> [f32; 3] {
    [16, 8, 0].map(|shift| {
        let c = ((srgb >> shift) & 255) as f32 / 255.;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    })
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Face {
    Front,
    Back,
    Both,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Shading {
    Surface,
    Unlit,
    ShadowOnly,
    Wing,
    Placard,
    Moulded,
    Brushed,
    Woven,
    Insulated,
    WellPrimer,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Ink {
    Uv,
    Body,
    Fin,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Material {
    /// Linear albedo plus opacity. Use paint() for sRGB hex input.
    pub base: [f32; 4],
    pub emissive: [f32; 3],
    pub roughness: f32,
    pub metalness: f32,
    pub clearcoat: f32,
    pub coat_roughness: f32,
    pub shading: Shading,
    pub face: Face,
    pub transparent: bool,
    pub depth_write: bool,
    pub depth_test: bool,
    pub polygon_offset: Option<[f32; 2]>,
    pub alpha_test: f32,
    pub albedo: Option<TextureId>,
    pub roughness_map: Option<TextureId>,
    pub normal_map: Option<TextureId>,
    pub bump_map: Option<TextureId>,
    pub normal_gain: f32,
    pub bump_scale: f32,
    pub inspection: Option<TextureId>,
    pub inspection_region: [f32; 4],
    pub profile: Option<TextureId>,
    pub ink: Ink,
    pub lower_half: bool,
    pub highlight: f32,
}
impl Material {
    pub fn paint(srgb: u32, roughness: f32, metalness: f32) -> Self {
        let [r, g, b] = linear_rgb(srgb);
        Self {
            base: [r, g, b, 1.],
            emissive: [0.; 3],
            roughness,
            metalness,
            clearcoat: 0.,
            coat_roughness: 0.21,
            shading: Shading::Surface,
            face: Face::Front,
            transparent: false,
            depth_write: true,
            depth_test: true,
            polygon_offset: None,
            alpha_test: 0.,
            albedo: None,
            roughness_map: None,
            normal_map: None,
            bump_map: None,
            normal_gain: 1.,
            bump_scale: 0.001,
            inspection: None,
            inspection_region: [0.; 4],
            profile: None,
            ink: Ink::Uv,
            lower_half: false,
            highlight: 0.,
        }
    }
    pub fn transparent(mut self, alpha: f32) -> Self {
        self.transparent = true;
        self.base[3] = alpha;
        self.depth_write = false;
        self
    }
    pub fn shadow_ground() -> Self {
        let mut m = Self::paint(0x516b66, 1., 0.).transparent(0.19);
        m.shading = Shading::ShadowOnly;
        m
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Draw {
    pub mesh: MeshId,
    pub model: Mat4,
    pub material: Material,
    /// Index units. None draws all available indices.
    pub range: Option<(u32, u32)>,
    /// Discard where *both* world-space plane tests are negative.
    /// To clip by one plane set both to that same plane.
    pub planes: [[f32; 4]; 2],
    pub clip_shadow: bool,
    pub cast_shadow: bool,
    pub receive_shadow: bool,
    pub order: i16,
    /// An optional reduced silhouette with the same local transform.
    pub shadow_mesh: Option<MeshId>,
}
impl Draw {
    pub fn new(mesh: MeshId, material: Material) -> Self {
        Self {
            mesh,
            model: IDENTITY,
            material,
            range: None,
            planes: [[0.; 4]; 2],
            clip_shadow: true,
            cast_shadow: !material.transparent && material.shading != Shading::ShadowOnly,
            receive_shadow: true,
            order: 0,
            shadow_mesh: None,
        }
    }
    pub fn from_part(mesh: MeshId, p: &contracts::Part) -> Self {
        let mut material = Material::paint(p.rgb, p.roughness, p.metalness);
        if p.opacity < 1. {
            material = material.transparent(p.opacity);
        }
        let mut draw = Self::new(mesh, material);
        draw.model = p.model;
        draw
    }
}

#[derive(Default, Clone, Copy, Debug)]
pub struct Stats {
    pub calls: u32,
    pub triangles: u32,
    pub shadow_calls: u32,
    pub shadow_triangles: u32,
    pub warmup_calls: u32,
    pub programs: u32,
    pub geometry_bytes: usize,
    pub texture_bytes: usize,
    pub uploads: u32,
    pub upload_bytes: usize,
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn colors_are_linear() {
        let [r, g, b] = linear_rgb(0xff8000);
        assert_eq!(r, 1.);
        assert_eq!(b, 0.);
        assert!((g - 0.21586).abs() < 0.00001);
    }
}
