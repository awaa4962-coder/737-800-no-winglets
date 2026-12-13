//! Soft contact darkening for the rigid parts of a bay. Rasterise a coarse
//! volume in local coordinates once on mount. Filtered occupancy is baked
//! into vertex colours. There is no recurring pass or resident 3D texture.
use contracts::Part;
const N: usize = 64;
const STRIDE: [usize; 3] = [1, N, N * N];
type V = [f32; 3];
fn offset(p: V) -> usize {
    p[0] as usize + N * (p[1] as usize + N * p[2] as usize)
}
fn fixed(p: &Part) -> bool {
    let id = &p.id;
    let tag = id.split_once('/').map_or("", |(_, s)| s);
    p.opacity >= 1.
        && p.model == contracts::IDENTITY
        && !id.starts_with("radome/")
        && !id.starts_with("door-")
        && !id.starts_with("cargo-")
        && !id.starts_with("exit-")
        && !tag.starts_with("back")
        && !tag.starts_with("aft-")
        && !tag.starts_with("switch-")
        && !matches!(tag, "actuator" | "piston" | "port-lid")
        && !id.ends_with("/placards")
        && !id.ends_with("/stencil")
}
fn sample(v: &[f32], p: V) -> f32 {
    let i = offset(p);
    let [x, y, z] = p.map(f32::fract);
    let mix = |a: f32, b: f32, k: f32| a + k * (b - a);
    let line = |j: usize| mix(v[j], v[j + 1], x);
    let slice = |j: usize| mix(line(j), line(j + N), y);
    mix(slice(i), slice(i + N * N), z)
}
pub(super) struct Occlusion {
    start: V,
    scale: f32,
    volume: Vec<f32>,
}
impl Occlusion {
    fn grid(&self, p: V) -> V {
        std::array::from_fn(|i| 5. + (p[i] - self.start[i]) * self.scale)
    }
    pub(super) fn build(parts: &[Part]) -> Option<Self> {
        let mut lo = [f32::INFINITY; 3];
        let mut hi = [f32::NEG_INFINITY; 3];
        let rigid = || parts.iter().filter(|p| fixed(p));
        for &v in rigid().flat_map(|p| p.mesh.positions.iter()) {
            for j in 0..3 {
                lo[j] = lo[j].min(v[j]);
                hi[j] = hi[j].max(v[j]);
            }
        }
        let span = (0..3).map(|j| hi[j] - lo[j]).fold(0., f32::max);
        if span <= 0. {
            return None;
        }
        let mut ao = Self {
            start: lo,
            scale: 53. / span,
            volume: vec![0.; N * N * N],
        };
        for p in rigid() {
            let mesh = &p.mesh;
            let grid: Vec<_> = mesh.positions.iter().map(|&p| ao.grid(p)).collect();
            for tri in mesh.indices.as_chunks::<3>().0 {
                let [a, b, c] = tri.map(|i| grid[i as usize]);
                let step = (0..3)
                    .map(|j| a[j].max(b[j]).max(c[j]) - a[j].min(b[j]).min(c[j]))
                    .fold(1., f32::max)
                    .ceil() as usize;
                let inv = 1. / step as f32;
                for i in 0..=step {
                    let start: V =
                        std::array::from_fn(|j| a[j] + (b[j] - a[j]) * (i as f32 * inv) + 0.5);
                    for t in 0..=step - i {
                        let v =
                            std::array::from_fn(|j| start[j] + (c[j] - a[j]) * (t as f32 * inv));
                        ao.volume[offset(v)] = 1.;
                    }
                }
            }
        }
        let mut dst = vec![0.; N * N * N];
        for d in STRIDE {
            let src = &ao.volume;
            for i in 2 * d..src.len() - 2 * d {
                dst[i] = src[i - 2 * d] + src[i - d] + src[i] + src[i + d] + src[i + 2 * d];
            }
            std::mem::swap(&mut dst, &mut ao.volume);
        }
        Some(ao)
    }
    pub(super) fn colors(&self, part: &Part) -> Vec<[f32; 4]> {
        if !fixed(part) {
            return Vec::new();
        }
        part.mesh
            .positions
            .iter()
            .zip(&part.mesh.normals)
            .map(|(&p, &n)| {
                let v = self.grid(p);
                // Both faces share one stream. Use the freer side so inconsistent
                // sheet winding and the closed shell cannot bake a black silhouette.
                let side = |s: f32| {
                    sample(
                        &self.volume,
                        std::array::from_fn(|i| v[i] + s * n[i].clamp(-1., 1.)),
                    )
                };
                let occluded = ((side(-2.15).min(side(2.15)) - 12.) / 54.).clamp(0., 1.);
                let l = 1. - 0.45 * occluded;
                [l, l, l, 1.]
            })
            .collect()
    }
}
#[test]
fn trim_cannot_shadow_an_open_bay_or_lose_alpha() {
    for group in [
        cabin::CabinJobs::build(11).1,
        service::PANELS[0].interior(),
        service::radar::build(),
    ] {
        let baked = Occlusion::build(&group).unwrap();
        let mut range = [1.0_f32, 0.0_f32];
        for part in group {
            let colors = baked.colors(&part);
            if part.id.starts_with("radome/") || part.id.contains("/back") {
                assert!(colors.is_empty());
            }
            for [l, _, _, a] in colors {
                assert!(l >= 0.55 && l <= 1. && a == 1.);
                range = [l.min(range[0]), l.max(range[1])];
            }
        }
        assert!(range[1] - range[0] > 0.08);
    }
}
