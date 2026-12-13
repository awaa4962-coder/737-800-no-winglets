use crate::gl::*;
use crate::{Frame, Ink, Mat4, Material, Shading};

const VERT: &str = include_str!("../../../shaders/surface.vert");
const FRAG: &str = include_str!("../../../shaders/fragment.glsl");
const PBR: &str = include_str!("../../../shaders/surface.frag");
const WING: &str = include_str!("../../../shaders/wing.glsl");

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Variant {
    Surface,
    Opaque,
    Bare,
    Depth,
    Wing,
}
impl Variant {
    pub fn source(self) -> (String, String) {
        let define = |text: &str, flag: &str| {
            text.replacen(
                "#version 300 es",
                &format!("#version 300 es\n#define {flag}"),
                1,
            )
        };
        // GLSL directives are identical across LF and Windows CRLF checkouts.
        let normalize = |s: &str| s.replace("\r\n", "\n");
        let (v, f) = match self {
            Self::Depth => (define(VERT, "DEPTH"), define(FRAG, "DEPTH")),
            Self::Bare => (
                VERT.to_owned(),
                [&define(FRAG, "OPAQUE\n#define BARE"), PBR].join("\n"),
            ),
            Self::Opaque => (VERT.to_owned(), [&define(FRAG, "OPAQUE"), PBR].join("\n")),
            Self::Surface => (VERT.to_owned(), [FRAG, PBR].join("\n")),
            Self::Wing => (
                VERT.to_owned(),
                [&define(FRAG, "WING"), WING, PBR].join("\n"),
            ),
        };
        (normalize(&v), normalize(&f))
    }
}

struct Shader(u32);
impl Shader {
    fn new(kind: u32, src: &str) -> Result<Self, String> {
        let shader = Self(crate::gpu::allocated(new_shader(kind))?);
        shader_source(shader.0, src.as_ptr(), src.len());
        compile(shader.0);
        Ok(shader)
    }
}
impl Drop for Shader {
    fn drop(&mut self) {
        delete_shader(self.0);
    }
}
macro_rules! locations {
    ($($field:ident=>$name:literal),+) => {
        pub(super) struct Program{handle:u32, kind:Variant, $($field:u32),+}
        impl Program{
            fn query(handle:u32, kind:Variant)->Self{
                Self{handle,kind,$($field:location(handle,$name.as_ptr(),$name.len())),+}
            }
        }
        impl Drop for Program{
            fn drop(&mut self){$(if self.$field!=0 {forget(self.$field);})+ delete_program(self.handle);}
        }
    }
}
locations! {
    model=>"model", vp=>"projectionView", instanced=>"instanced", planes=>"planes[0]",
    color=>"baseColor", cutoff=>"cutoff",maps=>"maps", lamp=>"lampView",eye=>"eye",
    sky=>"hemisphere[0]", direction=>"direction[0]",energy=>"energy[0]",emission=>"emission",
    finish=>"finish",lens=>"lens",shadow=>"shadow",tile=>"tile",detail=>"detail",mode=>"mode",
    sheet=>"sheet", fog=>"fog",haze=>"haze"
}
fn u3(loc: u32, v: &[f32]) {
    if loc != 0 {
        uniform_3(loc, v.as_ptr(), v.len())
    }
}
fn u4(loc: u32, v: &[f32]) {
    if loc != 0 {
        uniform_4(loc, v.as_ptr(), v.len())
    }
}

impl Program {
    pub fn new(kind: Variant) -> Result<Self, String> {
        let (vertex, fragment) = kind.source();
        let vs = Shader::new(0x8b31, &vertex)?;
        let fs = Shader::new(0x8b30, &fragment)?;
        let handle = crate::gpu::allocated(new_program())?;
        attach(handle, vs.0);
        attach(handle, fs.0);
        link(handle);
        if linked(handle) == 0 {
            let _ = (compiled(vs.0), compiled(fs.0));
            delete_program(handle);
            return Err("WebGL2 program link failed".into());
        }
        let prog = Self::query(handle, kind);
        use_program(handle);
        for (i, name) in [
            "albedo",
            "roughnessMap",
            "normalMap",
            "relief",
            "inspection",
            "profile",
            "depthMap",
            "panorama",
        ]
        .iter()
        .enumerate()
        {
            let loc = location(handle, name.as_ptr(), name.len());
            if loc != 0 {
                uniform_1i(loc, i as i32);
                forget(loc);
            }
        }
        Ok(prog)
    }
    pub fn frame(&self, f: &Frame, levels: u32) {
        use_program(self.handle);
        if self.kind == Variant::Depth {
            uniform_m4(self.vp, f.lamp_view.as_ptr());
            return;
        }
        uniform_m4(self.vp, f.projection_view.as_ptr());
        uniform_m4(self.lamp, f.lamp_view.as_ptr());
        u3(self.eye, &f.eye);
        u3(self.sky, [f.sky, f.ground].as_flattened());
        u3(self.direction, f.lights.map(|l| l.toward).as_flattened());
        u3(self.energy, f.lights.map(|l| l.radiance).as_flattened());
        u4(
            self.lens,
            &[
                f.exposure,
                f.environment,
                f.reflections as u8 as f32,
                f.clearcoat as u8 as f32,
            ],
        );
        let (col, near, far) = f.fog.unwrap_or(([0.; 3], 0., 1.));
        u4(
            self.fog,
            &[col[0], col[1], col[2], f.fog.is_some() as u8 as f32],
        );
        u4(self.haze, &[near, far, levels as f32, f.panorama_turns]);
    }
    pub fn draw(
        &self,
        model: &Mat4,
        instances: u32,
        planes: &[[f32; 4]; 2],
        receive: bool,
        f: &Frame,
    ) {
        uniform_m4(self.model, model.as_ptr());
        uniform_1i(self.instanced, (instances > 0) as i32);
        u4(self.planes, planes.as_flattened());
        if self.kind != Variant::Depth {
            u4(
                self.shadow,
                &[
                    1. / f.shadow.size() as f32,
                    f.bias,
                    f.normal_bias,
                    (receive && f.shadow != crate::Shadow::Off) as u8 as f32,
                ],
            );
        }
    }
    pub fn material(&self, m: &Material) {
        u4(self.color, &m.base);
        if self.cutoff != 0 {
            uniform_1f(self.cutoff, m.alpha_test);
        }
        let mask = m.albedo.is_some() as i32
            | (m.roughness_map.is_some() as i32) << 1
            | (m.normal_map.is_some() as i32) << 2
            | (m.bump_map.is_some() as i32) << 3
            | (m.inspection.is_some() as i32) << 4;
        if self.maps != 0 {
            uniform_1i(self.maps, mask);
        }
        if self.kind == Variant::Depth {
            return;
        }
        u3(self.emission, &m.emissive);
        u4(
            self.finish,
            &[m.roughness, m.metalness, m.clearcoat, m.coat_roughness],
        );
        u4(self.tile, &m.inspection_region);
        u3(self.detail, &[m.normal_gain, m.bump_scale, m.highlight]);
        uniform_1i(
            self.mode,
            match m.shading {
                Shading::Unlit => 1,
                Shading::ShadowOnly => 2,
                Shading::Placard => 3,
                Shading::Moulded => 4,
                Shading::Brushed => 5,
                Shading::Woven => 6,
                Shading::Insulated => 7,
                Shading::WellPrimer => 8,
                _ => 0,
            },
        );
        let sheet = [
            match m.ink {
                Ink::Uv => 0.,
                Ink::Body => 1.,
                Ink::Fin => 2.,
            },
            if m.lower_half { 0.5 } else { 0. },
        ];
        if self.sheet != 0 {
            uniform_2(self.sheet, sheet.as_ptr());
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shaders_are_glsl_es_3() {
        for kind in [
            Variant::Depth,
            Variant::Surface,
            Variant::Opaque,
            Variant::Wing,
        ] {
            let (v, f) = kind.source();
            assert!(v.starts_with("#version 300 es\n"));
            assert!(f.starts_with("#version 300 es\n"));
            assert_eq!(f.contains("vec3 wingEngraving("), kind == Variant::Wing);
        }
    }
}
