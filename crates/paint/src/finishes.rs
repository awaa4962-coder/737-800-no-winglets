//! Reusable procedural material tiles. Height and roughness share one linear
//! RGBA map. The albedo is independently filtered in sRGB.
use gfx::{Material, Renderer, TextureId, TextureOptions};
use std::{collections::BTreeMap, f64::consts::TAU};

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub enum Finish {
    Brushed,
    Anodized,
    Braid,
    Canvas,
    Streamer,
    Foil,
    Ribbed,
    Conduit,
    Prism,
    Carbon,
    Cast,
    Primer,
}

fn noise(x: u32, y: u32) -> f64 {
    let mut n = (x + 1).wrapping_mul(73856093) ^ (y + 1).wrapping_mul(19349663);
    n = (n ^ (n >> 13)).wrapping_mul(1274126177);
    (n ^ (n >> 16)) as f64 / 4294967296. - 0.5
}

fn byte(x: f64) -> u8 {
    x.round_ties_even().clamp(0., 255.) as u8
}

impl Finish {
    fn sample(self, x: u32, y: u32) -> [f64; 3] {
        let (u, v) = (x as f64 / 128., y as f64 / 128.);
        let g = noise(x, y);
        let wave = |f: f64| 0.5 - 0.5 * (TAU * f).cos();
        match self {
            Self::Brushed | Self::Anodized => {
                let r = noise(0, y);
                [
                    0.5 + r * 0.33 + g * 0.12,
                    235. + r * if self == Self::Brushed { 23. } else { 8. } + g * 8.,
                    152. + r * 43.,
                ]
            }
            Self::Braid | Self::Canvas | Self::Streamer => {
                let wire = self == Self::Braid;
                let (a, b) = if wire {
                    (u * 6. + v * 5., u * 6. - v * 5.)
                } else {
                    (u * 16., v * 16.)
                };
                let (mut wa, mut wb) = (wave(a), wave(b));
                if (a.floor() as i32 + b.floor() as i32) & 1 == 0 {
                    std::mem::swap(&mut wa, &mut wb);
                }
                let h = 0.13 + 0.72 * wa * (0.66 + 0.34 * wb) + g * 0.08;
                if wire {
                    [h, 165. + 85. * h + g * 7., 190. - 48. * h]
                } else {
                    [h, 197. + 48. * h + g * 7., 224. - 18. * h]
                }
            }
            Self::Foil => {
                let a = (TAU * (u * 3. + v * 2.) + 0.82 * (TAU * v * 3.).sin())
                    .sin()
                    .abs();
                let b = (TAU * (u - v * 3.) + 0.6 * (TAU * u * 2.).sin())
                    .sin()
                    .abs();
                let h = 0.25 + 0.63 * a.min(b) + g * 0.06;
                [h, 199. + h * 49., 147. + h * 56.]
            }
            Self::Ribbed | Self::Conduit | Self::Prism => {
                let f = match self {
                    Self::Ribbed => (u + v) * 5.,
                    Self::Conduit => u * 14.,
                    _ => (u + v) * 24.,
                };
                let h = 0.18 + 0.68 * wave(f) + g * 0.07;
                [
                    h,
                    if self == Self::Conduit { 175. } else { 200. } + 42. * h + g * 8.,
                    218. - h * 27.,
                ]
            }
            Self::Carbon => {
                let drag = (TAU * (v * 21. + 0.4 * (TAU * u * 2.).sin())).sin();
                [
                    0.5 + 0.38 * g + 0.105 * drag,
                    214. + 46. * g + 9. * drag,
                    220. + 24. * g,
                ]
            }
            Self::Cast | Self::Primer => {
                let coarse = noise(x >> 1, y >> 1);
                [
                    0.5 + 0.48 * g + 0.26 * coarse,
                    if self == Self::Cast { 219. } else { 230. } + g * 22. + 20. * coarse,
                    202. + g * 45.,
                ]
            }
        }
    }
    pub fn pixels(self) -> (Vec<u8>, Vec<u8>) {
        let mut diffuse = Vec::with_capacity(128 * 128 * 4);
        let mut data = Vec::with_capacity(128 * 128 * 4);
        for y in 0..128 {
            for x in 0..128 {
                let [height, lum, rough] = self.sample(x, y);
                let lum = byte(lum);
                let srgb = lum as f64 / 255.;
                let linear = if srgb > 0.04045 {
                    ((srgb + 0.055) / 1.055).powf(2.4)
                } else {
                    srgb / 12.92
                };
                diffuse.extend([lum, lum, lum, 255]);
                data.extend([byte(height * 255.), byte(rough), byte(linear * 255.), 255]);
            }
        }
        (diffuse, data)
    }
}

fn streamer(cloth: &[u8]) -> Vec<u8> {
    const TEXT: &[u8] = b"REMOVE BEFORE FLIGHT";
    let mut ink = Vec::with_capacity(512 * 96 * 4);
    for y in 0..96 {
        for x in 0..512 {
            let l = cloth[((x % 128) + 128 * y) * 4] as u16;
            let letter = (16..496).contains(&x)
                && (20..76).contains(&y)
                && geometry::glyph(TEXT[(x - 16) / 24])
                    .get(((x - 16) % 24) / 4)
                    .is_some_and(|b| b & (1 << ((75 - y) / 8)) != 0);
            let rgb = if letter {
                [255, 255, 244]
            } else {
                [222, 37, 42]
            };
            ink.extend(rgb.map(|v: u16| (v * l / 255) as u8));
            ink.push(255);
        }
    }
    ink
}
#[derive(Default)]
pub struct FinishLibrary(BTreeMap<Finish, (TextureId, TextureId)>, bool);
impl FinishLibrary {
    pub fn set_extreme(&mut self, enabled: bool, renderer: &mut Renderer) {
        if self.1 != enabled {
            self.1 = enabled;
            for &(albedo, detail) in self.0.values() {
                renderer.set_texture_filter(albedo, if enabled { 16 } else { 4 });
                renderer.set_texture_filter(detail, if enabled { 16 } else { 2 });
            }
        }
    }
    pub fn apply(
        &mut self,
        style: Finish,
        m: &mut Material,
        renderer: &mut Renderer,
    ) -> Result<(), String> {
        let pair = match self.0.entry(style) {
            std::collections::btree_map::Entry::Occupied(e) => *e.get(),
            std::collections::btree_map::Entry::Vacant(e) => {
                let (color, packed) = style.pixels();
                let opts = TextureOptions {
                    repeat: true,
                    anisotropy: if self.1 { 16 } else { 4 },
                    ..TextureOptions::default()
                };
                let base = if style == Finish::Streamer {
                    renderer.upload_rgba(
                        512,
                        96,
                        &streamer(&color),
                        TextureOptions {
                            repeat: false,
                            ..opts
                        },
                    )?
                } else {
                    renderer.upload_rgba(128, 128, &color, opts)?
                };
                let options = TextureOptions {
                    srgb: false,
                    anisotropy: if self.1 { 16 } else { 2 },
                    ..opts
                };
                match renderer.upload_rgba(128, 128, &packed, options) {
                    Ok(data) => *e.insert((base, data)),
                    Err(error) => {
                        renderer.remove_texture(base);
                        return Err(error);
                    }
                }
            }
        };
        m.albedo = Some(pair.0);
        // Height is in world metres, not in the inch-based modelling frame.
        m.bump_scale = match style {
            Finish::Brushed | Finish::Anodized => 0.000035,
            Finish::Cast | Finish::Primer | Finish::Canvas | Finish::Streamer => 0.00008,
            Finish::Foil | Finish::Ribbed => 0.00032,
            _ => 0.00016,
        };
        m.bump_map = Some(pair.1);
        m.roughness_map = Some(pair.1);
        Ok(())
    }
    pub fn dispose(&mut self, renderer: &mut Renderer) {
        for (_, (color, data)) in std::mem::take(&mut self.0) {
            renderer.remove_texture(color);
            renderer.remove_texture(data);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pbr_layers_remain_nonuniform() {
        for style in [
            Finish::Brushed,
            Finish::Anodized,
            Finish::Braid,
            Finish::Canvas,
            Finish::Foil,
            Finish::Ribbed,
            Finish::Conduit,
            Finish::Prism,
            Finish::Carbon,
            Finish::Cast,
            Finish::Primer,
        ] {
            let (diffuse, data) = style.pixels();
            assert_eq!(diffuse.len(), 65536);
            assert_eq!(data.len(), 65536);
            assert!(diffuse
                .as_chunks::<4>()
                .0
                .iter()
                .any(|p| p[0] != diffuse[0]));
            for i in 0..3 {
                assert!(data.as_chunks::<4>().0.iter().any(|p| p[i] != data[i]));
            }
        }
    }
}
