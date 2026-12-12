//! Optional room and reflection probe. No dependency on a JavaScript scene graph.
mod asset;
mod radiance;
use contracts::{MeshData, Part};
use gfx::{Draw, Renderer, TextureId, TextureOptions};

pub const SHELL: u32 = 0x484000;
pub const LIGHT: u32 = SHELL + 1;
const MAP: u32 = SHELL + 16;
pub fn is_texture(ticket: u32) -> bool {
    (MAP..MAP + 16).contains(&ticket)
}
#[derive(Default)]
pub struct Hangar {
    requested: bool,
    light: Option<TextureId>,
    walls: [Option<TextureId>; 16],
}
impl Hangar {
    pub fn request(&mut self) {
        if self.requested {
            return;
        }
        self.requested = true;
        host::request_asset("hangar-shell", SHELL, true);
        host::request_asset("hangar-light", LIGHT, true);
    }
    pub fn receive(
        &mut self,
        ticket: u32,
        bytes: &[u8],
        renderer: &mut Renderer,
    ) -> Result<Vec<Part>, String> {
        match ticket {
            SHELL => {
                let parts = decode(bytes)?;
                for &(id, start, len) in asset::MAPS {
                    host::request_image(&bytes[start..start + len], MAP + id as u32)
                }
                host::release_asset("hangar-shell");
                Ok(parts)
            }
            LIGHT => {
                let levels = radiance::levels(bytes)?;
                let views: Vec<_> = levels.iter().map(Vec::as_slice).collect();
                let next = renderer.upload_hdr(256, 128, &views)?;
                if let Some(prev) = self.light.replace(next) {
                    renderer.remove_texture(prev)
                }
                host::release_asset("hangar-light");
                Ok(vec![])
            }
            _ => Err("unknown room asset".into()),
        }
    }
    pub fn panorama(&self) -> Option<TextureId> {
        self.light
    }
    pub fn bitmap_ready(
        &mut self,
        ticket: u32,
        handle: u32,
        w: u32,
        h: u32,
        r: &mut Renderer,
    ) -> Result<(), String> {
        if !is_texture(ticket) || handle == 0 {
            return Err("机库纹理解码失败。".into());
        }
        let t = r.upload_bitmap(
            w,
            h,
            handle,
            TextureOptions {
                repeat: true,
                anisotropy: 4,
                ..Default::default()
            },
        )?;
        if let Some(old) = self.walls[(ticket - MAP) as usize].replace(t) {
            r.remove_texture(old)
        }
        Ok(())
    }
    pub fn apply(&self, id: &str, eye: [f32; 3], draw: &mut Draw) -> bool {
        let Some((index, section)) = id.strip_prefix("hangar/").and_then(|s| s.split_once('/'))
        else {
            return true;
        };
        let Ok(i) = index.parse::<usize>() else {
            return false;
        };
        let Some(map) = self.walls.get(i) else {
            return false;
        };
        let [x, y, z] = eye;
        let local_y = y - x * SLOPE;
        // Drop only the segment between the inspector and the aircraft. At human
        // height the shell stays intact; roof and near walls open for orbit views.
        if match section {
            "roof" => local_y > 15.5,
            "left" => z > 28.,
            "right" => z < -28.,
            "aft" => x > 20.,
            "forward" => x < -21.,
            _ => false,
        } {
            return false;
        }
        draw.cast_shadow = false;
        draw.receive_shadow = matches!(i, 6..=8 | 11);
        // A wall panel can span the whole height of the hall. Clip at the
        // actual roof cut instead of classifying its two triangles separately.
        if local_y > 15.5 && !draw.receive_shadow {
            draw.planes = [[SLOPE, -1., 0., 12.5 / SLOPE.hypot(1.).recip()]; 2];
        }
        draw.material.albedo = *map;
        if map.is_some() && i != 11 {
            draw.material.base = [1.; 4];
        }
        draw.material.emissive = match i {
            12 | 13 => [0.7, 0.61, 0.47],
            14 => [0.6, 0.02, 0.01],
            _ => [0.; 3],
        };
        true
    }
}
const SLOPE: f32 = -10.05 / 614.;
const FINISH: [(u32, f32, f32); 16] = [
    (0xc3c7c4, 0.71, 0.14),
    (0x82898a, 0.59, 0.42),
    (0x272727, 0.8, 0.),
    (0x303030, 0.9, 0.),
    (0xbdbfbe, 0.45, 0.9),
    (0xb0b5b7, 0.71, 0.14),
    (0xe1c048, 0.6, 0.),
    (0xdadad6, 0.6, 0.),
    (0xbb4538, 0.6, 0.),
    (0xb2babc, 0.71, 0.14),
    (0xa5afb3, 0.68, 0.18),
    (0xbac2c1, 0.82, 0.),
    (0xfdf0d1, 0.4, 0.),
    (0xf3e4c3, 0.2, 0.),
    (0xcc2a18, 0.2, 0.),
    (0x456475, 0.25, 0.35),
];
fn decode(b: &[u8]) -> Result<Vec<Part>, String> {
    // A glTF replacement must be regenerated against the new accessors. The pack
    // loader independently verifies SHA-256 before passing the asset to Wasm.
    if b.len() != 1_637_360
        || !b.starts_with(b"glTF")
        || b.iter()
            .fold(2166136261u32, |h, x| (h ^ *x as u32).wrapping_mul(16777619))
            != asset::HASH
    {
        return Err("机库模型版本与解码表不符。".into());
    }
    let mut batches = std::collections::BTreeMap::<(usize, &str), MeshData>::new();
    let u16_at = |i: usize| u16::from_le_bytes([b[i], b[i + 1]]);
    let float = |i: usize| f32::from_le_bytes(b[i..i + 4].try_into().unwrap());
    let c = 1. / (1. + SLOPE * SLOPE).sqrt();
    let s = SLOPE * c;
    let rotate = |[x, y, z]: [f32; 3]| [-z * c - y * s, -z * s + y * c, x];
    for &(m, [tx, ty, tz, scale], offset, normal, uv, indices, n) in asset::PARTS {
        let mut remap = std::collections::BTreeMap::new();
        for tri in (indices..indices + 2 * n).step_by(6) {
            let ids = [0, 2, 4].map(|j| u16_at(tri + j) as usize);
            let p = ids.map(|v| {
                std::array::from_fn::<_, 3, _>(|axis| {
                    [tx, ty, tz][axis]
                        + (u16_at(offset + v * 8 + 2 * axis) as i16 as f32 / 32767.).max(-1.)
                            * scale
                })
            });
            let [x, _, z] = std::array::from_fn(|axis| (p[0][axis] + p[1][axis] + p[2][axis]) / 3.);
            let section = if matches!(m, 6..=8 | 11) {
                "floor"
            } else if p.iter().all(|point| point[1] > 12.5) {
                "roof"
            } else if z > 21. {
                "forward"
            } else if z < -20. {
                "aft"
            } else if x > 28. {
                "left"
            } else if x < -28. {
                "right"
            } else {
                "inside"
            };
            let batch = batches.entry((m, section)).or_default();
            for (v, pos) in ids.into_iter().zip(p) {
                let index = remap.entry((section, v)).or_insert_with(|| {
                    let i = batch.positions.len() as u32;
                    batch.positions.push(rotate(pos));
                    batch.normals.push(rotate(std::array::from_fn(|axis| {
                        (b[normal + v * 4 + axis] as i8 as f32 / 127.).max(-1.)
                    })));
                    batch.uvs.push(if uv == 0 {
                        [0.; 2]
                    } else {
                        [float(uv + 8 * v), float(uv + 8 * v + 4)]
                    });
                    i
                });
                batch.indices.push(*index);
            }
        }
    }
    batches
        .into_iter()
        .map(|((m, section), mesh)| {
            let (color, rough, metal) = FINISH[m];
            mesh.validate()?;
            Ok(Part::new(format!("hangar/{m}/{section}"), mesh, color).finish(rough, metal))
        })
        .collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shell_integrity() {
        let p = decode(include_bytes!("../../../assets/hangar/aircraft-hangar.glb")).unwrap();
        assert_eq!(
            p.iter().map(|p| p.mesh.indices.len() / 3).sum::<usize>(),
            43770
        );
        assert!(p.iter().any(|p| p.id == "hangar/11/floor"));
        assert!(p.iter().any(|p| p.id.ends_with("/roof")));
        assert!(decode(b"glTF").is_err())
    }
}
