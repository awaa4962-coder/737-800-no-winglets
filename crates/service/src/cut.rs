//! Split the host triangles along the physical aperture, carrying every
//! vertex stream across the boundary. Both halves share the same intersection.
use contracts::MeshData;
#[derive(Clone, Copy)]
struct Vertex {
    p: [f32; 3],
    n: [f32; 3],
    uv: [f32; 2],
}
impl Vertex {
    fn at(m: &MeshData, i: u32) -> Self {
        let j = i as usize;
        Self {
            p: m.positions[j],
            n: m.normals[j],
            uv: m.uvs[j],
        }
    }
    fn mix(self, b: Self, t: f32) -> Self {
        fn lerp<const N: usize>(a: [f32; N], b: [f32; N], t: f32) -> [f32; N] {
            std::array::from_fn(|i| a[i] + t * (b[i] - a[i]))
        }
        Self {
            p: lerp(self.p, b.p, t),
            n: lerp(self.n, b.n, t),
            uv: lerp(self.uv, b.uv, t),
        }
    }
}
fn emit(m: &mut MeshData, vertices: &[Vertex]) {
    if vertices.len() < 3 {
        return;
    }
    let base = m.positions.len() as u32;
    for v in vertices {
        m.positions.push(v.p);
        m.normals.push(v.n);
        m.uvs.push(v.uv);
    }
    for i in 2..vertices.len() as u32 {
        m.indices.extend([base, base + i - 1, base + i]);
    }
}
pub fn split(
    m: &mut MeshData,
    out: &mut MeshData,
    axis: usize,
    clip: &[[f32; 2]],
    accept: impl Fn([f32; 3]) -> bool,
) {
    split_face(m, out, axis, clip, |v, _| accept(v))
}
pub(super) fn split_face(
    m: &mut MeshData,
    out: &mut MeshData,
    axis: usize,
    clip: &[[f32; 2]],
    accept: impl Fn([f32; 3], [f32; 3]) -> bool,
) {
    let (lo, hi) = clip.iter().fold(
        ([f32::INFINITY; 2], [f32::NEG_INFINITY; 2]),
        |(lo, hi), q| {
            (
                std::array::from_fn(|j| lo[j].min(q[j])),
                std::array::from_fn(|j| hi[j].max(q[j])),
            )
        },
    );
    let source = std::mem::take(&mut m.indices);
    m.indices.reserve(source.len());
    for tri in source.as_chunks::<3>().0 {
        let pts = tri.map(|k| m.positions[k as usize]);
        if [0, axis]
            .into_iter()
            .enumerate()
            .any(|(j, k)| pts.iter().all(|p| p[k] < lo[j]) || pts.iter().all(|p| p[k] > hi[j]))
            || !accept(pts[0], m.normals[tri[0] as usize])
        {
            m.indices.extend(tri);
            continue;
        }
        let mut poly = tri.map(|i| Vertex::at(m, i)).to_vec();
        for (a, b) in clip.iter().zip(clip.iter().cycle().skip(1)) {
            if poly.len() < 3 {
                break;
            }
            let d =
                |v: Vertex| (b[0] - a[0]) * (v.p[axis] - a[1]) - (b[1] - a[1]) * (v.p[0] - a[0]);
            let mut outside = vec![];
            let mut inside = vec![];
            let mut prev = poly[poly.len() - 1];
            let mut last = d(prev);
            for curr in poly {
                let now = d(curr);
                if (last < 0.) != (now < 0.) {
                    let q = prev.mix(curr, last / (last - now));
                    outside.push(q);
                    inside.push(q);
                }
                if now < 0. {
                    outside.push(curr)
                } else {
                    inside.push(curr)
                }
                prev = curr;
                last = now;
            }
            emit(m, &outside);
            poly = inside;
        }
        emit(out, &poly);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn conservation() {
        let mut b = geometry::Builder::new();
        b.quad([0., 0., 0.], [2., 0., 0.], [2., 2., 0.], [0., 2., 0.]);
        let mut m = b.finish();
        let mut o = MeshData::default();
        split(
            &mut m,
            &mut o,
            1,
            &[[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5]],
            |_| true,
        );
        let area = |g: &MeshData| {
            g.indices
                .as_chunks::<3>()
                .0
                .iter()
                .map(|t| {
                    let [a, b, c] = t.map(|k| g.positions[k as usize]);
                    ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2.
                })
                .sum::<f32>()
        };
        assert!((area(&o) - 1.).abs() < 1e-5 && (area(&m) - 3.).abs() < 1e-5);
    }
}
