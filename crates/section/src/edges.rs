//! Exact split of fixed quarter sections. Clip only faces crossing the cut,
//! not the majority of the mesh. Interpolate the same raw, unnormalised
//! attributes as the vertex shader before perspective correction.
use super::{clip, MeshData, INCH};

#[derive(Clone, Copy, Default)]
struct Vertex {
    p: [f32; 3],
    n: [f32; 3],
    uv: [f32; 2],
}
fn intersection(a: Vertex, b: Vertex, k: usize) -> Vertex {
    // Intersect shared edges in a consistent order, even on reversed faces.
    let (a, b) = if a.p[k] < b.p[k] { (a, b) } else { (b, a) };
    let t = a.p[k] as f64 / (a.p[k] as f64 - b.p[k] as f64);
    let mix = |u: f32, v: f32| (u as f64 + (v as f64 - u as f64) * t) as f32;
    let mut q = Vertex {
        p: std::array::from_fn(|i| mix(a.p[i], b.p[i])),
        n: std::array::from_fn(|i| mix(a.n[i], b.n[i])),
        uv: std::array::from_fn(|i| mix(a.uv[i], b.uv[i])),
    };
    q.p[k] = 0.;
    q
}

// A convex triangle clipped twice can grow to a pentagon. The fixed scratch
// space makes the number of allocations independent of boundary complexity.
#[derive(Default)]
struct Polygon {
    vertices: [Vertex; 5],
    n: usize,
}
impl Polygon {
    fn append(&mut self, v: Vertex) {
        self.vertices[self.n] = v;
        self.n += 1;
    }
    fn half(input: &[Vertex], k: usize, sign: f32) -> Self {
        let mut out = Self::default();
        let Some(&last) = input.last() else {
            return out;
        };
        let mut prev = last;
        for &v in input {
            if (v.p[k] > 0. && prev.p[k] < 0.) || (v.p[k] < 0. && prev.p[k] > 0.) {
                out.append(intersection(prev, v, k));
            }
            if sign * v.p[k] >= 0. {
                out.append(v);
            }
            prev = v;
        }
        out
    }
    fn emit(&self, m: &mut MeshData) {
        if self.n < 3 {
            return;
        }
        let base = m.positions.len() as u32;
        for &v in &self.vertices[..self.n] {
            m.positions.push(v.p);
            m.normals.push(v.n);
            m.uvs.push(v.uv);
        }
        for i in 2..self.n as u32 {
            m.indices.extend_from_slice(&[base, base + i - 1, base + i]);
        }
    }
}

/// Call after a completed Pending scan reports boundary faces in an engine-
/// local mesh with identity pose. Empty output lists are legitimate. A `None`
/// result means the caller should simply retain its original Pending view.
pub fn edge_clip(mesh: &MeshData, q: u8) -> Option<(Vec<u32>, MeshData)> {
    if q > 3
        || mesh.positions.len() != mesh.normals.len()
        || mesh.positions.len() != mesh.uvs.len()
        || !mesh.indices.len().is_multiple_of(3)
    {
        return None;
    }
    let planes = clip(q, 1.);
    let sy = planes[0][1];
    let sz = planes[1][2];
    let eps = (0.000003 * INCH) as f32;
    let mut keep = Vec::with_capacity(mesh.indices.len() * 3 / 4);
    let mut edges = MeshData::default();
    let mut boundary = false;
    for tri in mesh.indices.as_chunks::<3>().0 {
        let mut inside = [false; 2];
        let mut outside = [false; 2];
        for &i in tri {
            let p = mesh.positions.get(i as usize)?;
            let d = [p[1] * sy, p[2] * sz];
            for k in 0..2 {
                inside[k] |= d[k] < -eps;
                outside[k] |= d[k] > eps;
            }
        }
        if !inside[0] || !inside[1] {
            keep.extend_from_slice(tri);
            continue;
        }
        if !outside[0] && !outside[1] {
            continue;
        }
        // Retained union: Y+ plus (Y- intersect Z+). Disjoint interiors,
        // same signed orientation as the original triangle.
        boundary = true;
        let src = tri.map(|i| {
            let i = i as usize;
            let mut p = mesh.positions[i];
            if p[1].abs() <= eps {
                p[1] = 0.;
            }
            if p[2].abs() <= eps {
                p[2] = 0.;
            }
            Vertex {
                p,
                n: mesh.normals[i],
                uv: mesh.uvs[i],
            }
        });
        if outside[0] {
            Polygon::half(&src, 1, sy).emit(&mut edges);
        }
        if outside[1] {
            let remainder = Polygon::half(&src, 1, -sy);
            Polygon::half(&remainder.vertices[..remainder.n], 2, sz).emit(&mut edges);
        }
    }
    boundary.then_some((keep, edges))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bidirectional_square_preserves_area_winding_uv_and_normals() {
        for reverse in [false, true] {
            let mut src = MeshData::default();
            for (y, z) in [(-2., -2.), (2., -2.), (2., 2.), (-2., 2.), (0.3, 0.7)] {
                src.positions.push([0., y, z]);
                src.uvs.push([0.5 + y * 0.25, 0.5 + z * 0.25]);
                src.normals.push([1., y * 0.5, z * 0.5]);
            }
            for k in 0..4 {
                let mut f = [k, (k + 1) % 4, 4];
                if reverse {
                    f.swap(1, 2);
                }
                src.indices.extend(f);
            }
            for q in 0..4 {
                let (keep, edge) = edge_clip(&src, q).unwrap();
                let mut area = 0.;
                for (m, ids) in [(&src, &keep), (&edge, &edge.indices)] {
                    for f in ids.as_chunks::<3>().0 {
                        let [a, b, c] = f.map(|i| {
                            let i = i as usize;
                            let [_, y, z] = m.positions[i];
                            assert!((m.uvs[i][0] - (0.5 + y * 0.25)).abs() < 1e-6);
                            assert!((m.uvs[i][1] - (0.5 + z * 0.25)).abs() < 1e-6);
                            assert!((m.normals[i][1] - y * 0.5).abs() < 1e-6);
                            assert!((m.normals[i][2] - z * 0.5).abs() < 1e-6);
                            [y, z]
                        });
                        let da =
                            ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * 0.5;
                        assert!(if reverse { da < 0. } else { da > 0. });
                        area += da.abs();
                    }
                }
                assert!((area - 12.).abs() < 1e-5);
            }
        }
    }
    #[test]
    fn production_splits_are_sparse_and_keep_every_fragment_in_retained_halfspaces() {
        for side in [contracts::Side::Left, contracts::Side::Right] {
            let parts = powerplant::build(side, true);
            for q in 0..4 {
                let planes = clip(q, 1.);
                let mut original = 0;
                let mut split = 0;
                let mut retained = 0;
                for p in parts.iter().filter(|p| crate::is_shell(&p.id)) {
                    original += p.mesh.indices.len();
                    if let Some((keep, edge)) = edge_clip(&p.mesh, q) {
                        split += edge.indices.len();
                        retained += keep.len();
                        if !edge.indices.is_empty() {
                            edge.validate().unwrap();
                        }
                        for (m, ids) in [(&p.mesh, &keep), (&edge, &edge.indices)] {
                            for f in ids.as_chunks::<3>().0 {
                                assert!(planes.iter().any(|h| f.iter().all(|&i| {
                                    let v = m.positions[i as usize];
                                    v[1] * h[1] + v[2] * h[2] >= -1e-7
                                })));
                            }
                        }
                        let mut bad = p.mesh.clone();
                        bad.uvs.pop();
                        assert!(edge_clip(&bad, q).is_none());
                    }
                }
                assert!(retained > original / 4 && split > 0 && split * 8 < original);
                eprintln!(
                    "{side:?} Q{q}: {} seam triangles / {} shell triangles",
                    split / 3,
                    original / 3
                );
            }
        }
    }
}
