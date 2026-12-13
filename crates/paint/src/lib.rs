//! The sampler and lettering use the same measured fuselage coordinates.
//! Only the browser decoder/rasterizer and GPU texture allocation cross the ABI.
mod adaptive;
mod artwork;
mod finishes;

pub use finishes::{Finish, FinishLibrary};
use gfx::{Ink, Material, Renderer, TextureId, TextureOptions};

#[derive(Default, Clone, Copy, Debug, Eq, PartialEq)]
pub enum Livery {
    #[default]
    Peacock,
    Jinbei,
    Plain,
}
type Bounds = fn(f32) -> (f32, f32);

#[derive(Default)]
pub struct Atlas {
    detail: adaptive::Adaptive,
    profile: Option<TextureId>,
    bounds: Option<Bounds>,
    wanted: Option<Livery>,
    body: Option<TextureId>,
    fin: Option<TextureId>,
    fish: Option<TextureId>,
    wing_mark: Option<TextureId>,
    nose_number: Option<TextureId>,
    tires: [Option<TextureId>; 2],
    staging: Option<TextureId>,
    sequence: u32,
    pending: Option<u32>,
}

const BODY: u32 = 0;
const FIN: u32 = 1;
const FISH: u32 = 2;
const MARK: u32 = 3;
const NUMBER: u32 = 4;
const NOSE: u32 = 5;
const MAIN: u32 = 6;

fn source(livery: Livery) -> &'static str {
    match livery {
        Livery::Peacock => "liveries/peacock-body",
        Livery::Jinbei => "liveries/jinbei-body",
        Livery::Plain => "",
    }
}

fn profile_data(bounds: Bounds) -> [u8; 4096] {
    let mut pixels = [0; 4096];
    for (i, row) in pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let x = -72. + (i as f32 / 1023.) * 1552.;
        let (lo, hi) = bounds(x);
        for (out, value) in row.as_chunks_mut::<2>().0.iter_mut().zip([lo, hi]) {
            let bits = (((value - 732.) / 448.).clamp(0., 1.) * 65535.).round() as u16;
            out.copy_from_slice(&bits.to_be_bytes());
        }
    }
    pixels
}
impl Atlas {
    pub fn init_profile(&mut self, renderer: &mut Renderer, bounds: Bounds) -> Result<(), String> {
        self.bounds = Some(bounds);
        let p = renderer.upload_rgba(
            1024,
            1,
            &profile_data(bounds),
            TextureOptions {
                srgb: false,
                repeat: false,
                mipmapped: false,
                anisotropy: 1,
            },
        )?;
        if let Some(old) = self.profile.replace(p) {
            renderer.remove_texture(old);
        }
        Ok(())
    }
    pub fn current(&self) -> Livery {
        self.wanted.unwrap_or_default()
    }
    pub fn ready(&self) -> bool {
        self.body.is_some() && (self.current() == Livery::Plain || self.fin.is_some())
    }
    pub fn busy(&self) -> bool {
        self.pending.is_some()
    }
    pub fn visible(&self, id: &str) -> bool {
        match id {
            "wing-mark/l" | "wing-mark/r" => {
                self.current() == Livery::Peacock && self.wing_mark.is_some()
            }
            "last-port-window" => self.current() != Livery::Jinbei,
            _ => true,
        }
    }
    fn release_paint(&mut self, renderer: &mut Renderer) {
        self.detail.reset(renderer);
        for id in [
            self.body.take(),
            self.fin.take(),
            self.staging.take(),
            self.fish.take(),
            self.wing_mark.take(),
            self.nose_number.take(),
        ]
        .into_iter()
        .flatten()
        {
            renderer.remove_texture(id);
        }
        self.pending = None;
    }
    pub fn dispose(&mut self, renderer: &mut Renderer) {
        self.release_paint(renderer);
        for id in std::mem::take(&mut self.tires).into_iter().flatten() {
            renderer.remove_texture(id);
        }
        if let Some(id) = self.profile.take() {
            renderer.remove_texture(id);
        }
        self.wanted = None;
    }
    pub fn set(&mut self, livery: Livery, renderer: &mut Renderer) {
        if self.wanted == Some(livery) && (self.ready() || self.busy()) {
            return;
        }
        self.release_paint(renderer);
        self.wanted = Some(livery);
        self.sequence = self.sequence.wrapping_add(1);
        self.request(BODY);
    }
    fn request(&mut self, part: u32) {
        let token = ((self.sequence << 3) & !adaptive::DETAIL) | part;
        let livery = self.current();
        let Some(bounds) = self.bounds else {
            return;
        };
        let (key, ops, w, h) = match part {
            BODY => (source(livery), artwork::body(livery, bounds), 4096, 1024),
            FIN => (
                if livery == Livery::Peacock {
                    "liveries/peacock-fin"
                } else {
                    ""
                },
                artwork::fin(livery),
                1024,
                1024,
            ),
            MARK => ("", artwork::wing_mark(), 1536, 512),
            FISH => ("", artwork::fish(), 1024, 128),
            NUMBER => ("", artwork::nose_number(livery), 384, 192),
            NOSE | MAIN => ("", artwork::tire(part == NOSE), 1024, 256),
            _ => return,
        };
        self.pending = Some(token);
        host::request_bitmap(key, &ops, w, h, token);
    }
    pub fn bitmap_ready(
        &mut self,
        ticket: u32,
        handle: u32,
        width: u32,
        height: u32,
        renderer: &mut Renderer,
    ) -> Result<(), String> {
        if ticket & adaptive::DETAIL != 0 {
            return self
                .detail
                .finish(ticket, handle, (width, height), renderer);
        }
        if self.pending != Some(ticket) {
            return Ok(());
        }
        self.pending = None;
        let part = ticket & 7;
        let expected = match part {
            BODY => (4096, 1024),
            FIN => (1024, 1024),
            MARK => (1536, 512),
            NUMBER => (384, 192),
            NOSE | MAIN => (1024, 256),
            _ => (1024, 128),
        };
        if handle == 0 || (width, height) != expected {
            if let Some(id) = self.staging.take() {
                renderer.remove_texture(id);
            }
            return Err("涂装图集解码失败，请重试".into());
        }
        let id = match renderer.upload_bitmap(width, height, handle, TextureOptions::default()) {
            Ok(v) => v,
            Err(e) => {
                if let Some(id) = self.staging.take() {
                    renderer.remove_texture(id);
                }
                return Err(e);
            }
        };
        match part {
            BODY if self.current() == Livery::Plain => self.body = Some(id),
            BODY => {
                self.staging = Some(id);
                self.request(FIN);
            }
            FIN => {
                self.body = self.staging.take();
                self.fin = Some(id);
                if self.current() == Livery::Jinbei {
                    self.request(FISH);
                } else {
                    self.request(MARK);
                }
            }
            MARK => self.wing_mark = Some(id),
            FISH => self.fish = Some(id),
            NUMBER => self.nose_number = Some(id),
            _ => self.tires[(part - NOSE) as usize] = Some(id),
        }
        if !self.busy() {
            // Keep molded rubber across livery changes. The door label belongs
            // to the airframe's current registration, so it must be replaced.
            if self.current() != Livery::Plain && self.nose_number.is_none() {
                self.request(NUMBER);
            } else if let Some(i) = self.tires.iter().position(Option::is_none) {
                self.request(NOSE + i as u32);
            }
        }
        Ok(())
    }
    pub fn apply(&self, id: &str, material: &mut Material) {
        let side = match id {
            "door-l1"
            | "door-l2"
            | "exit-lf"
            | "exit-la"
            | "lavatory-service"
            | "pack-left"
            | "ram-air-left"
            | "112A/port-lid"
            | "117A/port-lid"
            | "315A/port-lid"
            | "311BL"
            | "conditioned-air/port-lid" => false,
            "door-r1"
            | "door-r2"
            | "exit-rf"
            | "exit-ra"
            | "cargo-forward"
            | "cargo-aft"
            | "external-power"
            | "apu-inlet"
            | "outflow-valve"
            | "potable-water"
            | "pack-right"
            | "ram-air-right"
            | "112A"
            | "117A"
            | "315A"
            | "brake-service"
            | "conditioned-air"
            | "pneumatic"
            | "outflow-valve/aft-lid" => true,
            "wing-mark/l" | "wing-mark/r" => {
                *material = material.transparent(1.);
                material.polygon_offset = Some([-2., -2.]);
                material.alpha_test = 0.01;
                material.albedo = self.wing_mark;
                material.face = gfx::Face::Both;
                return;
            }
            "body/l" | "radome/l" | "fin/l" | "rudder/l" => false,
            "body/r" | "radome/r" | "fin/r" | "rudder/r" => true,
            "gear/nose-door/l" | "gear/nose-door/r" => {
                material.albedo = self.nose_number;
                return;
            }
            "gear/nose/tire" | "gear/main-l/tire" | "gear/main-r/tire" => {
                if let Some(tex) = self.tires[usize::from(id != "gear/nose/tire")] {
                    material.base = [1.; 4];
                    material.albedo = Some(tex);
                    material.bump_map = Some(tex);
                    material.bump_scale = 0.0025;
                }
                return;
            }
            "goldfish/l" | "goldfish/r" => {
                material.albedo = self.fish;
                return;
            }
            _ => return,
        };
        self.bind(
            material,
            side,
            id.starts_with("fin/") || id.starts_with("rudder/"),
        );
    }
    pub fn bind(&self, material: &mut Material, starboard: bool, fin: bool) {
        material.clearcoat = 0.62;
        material.coat_roughness = 0.18;
        material.lower_half = starboard;
        material.profile = if fin { None } else { self.profile };
        material.albedo = if fin { self.fin } else { self.body };
        material.ink = if material.albedo.is_none() {
            Ink::Uv
        } else if fin {
            Ink::Fin
        } else {
            Ink::Body
        };
        if !fin && self.body.is_some() {
            self.detail.apply(material, starboard);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn profile_range_and_byte_order() {
        let x = profile_data(|_| (732., 1180.));
        assert_eq!(&x[..4], &[0, 0, 255, 255]);
        let x = profile_data(|_| (751., 900.));
        assert!(
            (f32::from(u16::from_be_bytes([x[0], x[1]])) / 65535. * 448. + 732. - 751.).abs()
                < 0.004
        );
    }
    #[test]
    fn painted_panels_use_their_host_half() {
        let atlas = Atlas::default();
        for (side, ids) in [
            (
                false,
                [
                    "door-l1",
                    "lavatory-service",
                    "pack-left",
                    "ram-air-left",
                    "exit-la",
                    "conditioned-air/port-lid",
                ],
            ),
            (
                true,
                [
                    "door-r1",
                    "potable-water",
                    "pack-right",
                    "ram-air-right",
                    "outflow-valve/aft-lid",
                    "conditioned-air",
                ],
            ),
        ] {
            for id in ids {
                let mut m = Material::paint(0xffffff, 0.5, 0.);
                m.lower_half = !side;
                atlas.apply(id, &mut m);
                assert_eq!(m.lower_half, side, "{id}");
            }
        }
        assert!(!atlas.visible("wing-mark/r"));
    }
    #[test]
    fn port_window_rule() {
        let mut a = Atlas::default();
        assert!(a.visible("last-port-window"));
        a.wanted = Some(Livery::Jinbei);
        assert!(!a.visible("last-port-window"));
        assert!(a.visible("windows/l"));
    }
}
