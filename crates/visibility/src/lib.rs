//! CPU-side conservative visibility and exact triangle picking in metre space.
use contracts::{Mat4, MeshData};

pub type Vec3 = [f32; 3];
#[inline]
fn sub(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
#[inline]
fn dot(a: Vec3, b: Vec3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
#[inline]
fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
#[inline]
pub fn point(m: &Mat4, p: Vec3) -> Vec3 {
    [0, 1, 2].map(|i| m[i] * p[0] + m[i + 4] * p[1] + m[i + 8] * p[2] + m[i + 12])
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    pub lo: Vec3,
    pub hi: Vec3,
}
impl Bounds {
    pub const EMPTY: Self = Self {
        lo: [f32::INFINITY; 3],
        hi: [f32::NEG_INFINITY; 3],
    };
    pub fn points(points: &[Vec3]) -> Self {
        let mut b = Self::EMPTY;
        for &p in points {
            b.include(p);
        }
        b
    }
    pub fn include(&mut self, p: Vec3) {
        for (axis, value) in p.into_iter().enumerate() {
            self.lo[axis] = self.lo[axis].min(value);
            self.hi[axis] = self.hi[axis].max(value);
        }
    }
    pub fn expand(&mut self, b: Self) {
        if b.valid() {
            self.include(b.lo);
            self.include(b.hi);
        }
    }
    pub fn valid(&self) -> bool {
        (0..3).all(|i| self.hi[i] >= self.lo[i])
    }
    pub fn center(&self) -> Vec3 {
        [0, 1, 2].map(|i| 0.5 * (self.lo[i] + self.hi[i]))
    }
    pub fn transformed(self, m: &Mat4) -> Self {
        if !self.valid() {
            return Self::EMPTY;
        }
        let c = point(m, self.center());
        let size = sub(self.hi, self.lo);
        let r = [0, 1, 2].map(|i| {
            0.5 * (m[i].abs() * size[0] + m[i + 4].abs() * size[1] + m[i + 8].abs() * size[2])
        });
        Self {
            lo: sub(c, r),
            hi: [0, 1, 2].map(|i| c[i] + r[i]),
        }
    }
    pub fn distance_squared(&self, p: Vec3) -> f32 {
        (0..3)
            .map(|i| (self.lo[i] - p[i]).max(0.).max(p[i] - self.hi[i]).powi(2))
            .sum()
    }
    pub fn intersects(&self, ray: &Ray, near: f32, far: f32) -> bool {
        let mut lo = near;
        let mut hi = far;
        for i in 0..3 {
            // Parallel rays on a box face must not produce 0 * infinity.
            let a = self.lo[i] - ray.origin[i] - 1.0e-6;
            let b = self.hi[i] - ray.origin[i] + 1.0e-6;
            if ray.direction[i] == 0. {
                if a > 0. || b < 0. {
                    return false;
                }
                continue;
            }
            let x = a * ray.inv[i];
            let y = b * ray.inv[i];
            lo = lo.max(x.min(y));
            hi = hi.min(x.max(y));
            if hi < lo {
                return false;
            }
        }
        true
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Frustum {
    planes: [[f32; 4]; 6],
}
impl Frustum {
    pub fn new(clip: Mat4) -> Self {
        Self {
            planes: std::array::from_fn(|i| {
                let sign = if i % 2 == 0 { 1. } else { -1. };
                [0, 4, 8, 12].map(|c| clip[c + 3] + sign * clip[c + i / 2])
            }),
        }
    }
    pub fn contains(&self, b: Bounds) -> bool {
        b.valid()
            && self.planes.iter().all(|plane| {
                let mut d = plane[3];
                for i in 0..3 {
                    d += plane[i] * if plane[i] >= 0. { b.hi[i] } else { b.lo[i] };
                }
                d >= -1.0e-5
            })
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Ray {
    pub origin: Vec3,
    pub direction: Vec3,
    inv: Vec3,
}
impl Ray {
    pub fn new(origin: Vec3, direction: Vec3) -> Option<Self> {
        let len = dot(direction, direction).sqrt();
        if !len.is_finite() || len == 0. || origin.iter().any(|x| !x.is_finite()) {
            return None;
        }
        Some(Self::raw(origin, direction.map(|x| x / len)))
    }
    fn raw(origin: Vec3, direction: Vec3) -> Self {
        Self {
            origin,
            direction,
            inv: direction.map(f32::recip),
        }
    }
    pub fn at(self, t: f32) -> Vec3 {
        [0, 1, 2].map(|i| self.origin[i] + self.direction[i] * t)
    }
    /// Keep the transformed direction unnormalised. A local intersection t
    /// remains a world distance for arbitrary non-uniform model scales.
    pub fn to_local(self, m: &Mat4) -> Option<Self> {
        let [x, y, z, t] = [0, 4, 8, 12].map(|i| [m[i], m[i + 1], m[i + 2]]);
        let rows = [cross(y, z), cross(z, x), cross(x, y)];
        let det = dot(x, rows[0]);
        if !det.is_finite() || det.abs() < 1.0e-24 {
            return None;
        }
        let transform = |v| rows.map(|r| dot(r, v) / det);
        Some(Self::raw(
            transform(sub(self.origin, t)),
            transform(self.direction),
        ))
    }
    fn triangle(self, a: Vec3, b: Vec3, c: Vec3, side: Side) -> Option<f32> {
        let e1 = sub(b, a);
        let e2 = sub(c, a);
        let h = cross(self.direction, e2);
        let d = dot(e1, h);
        if d.abs() < 1.0e-14 || (side == Side::Front && d <= 0.) || (side == Side::Back && d >= 0.)
        {
            return None;
        }
        let s = sub(self.origin, a);
        let u = dot(s, h) / d;
        if !(-1.0e-6..=1.000001).contains(&u) {
            return None;
        }
        let q = cross(s, e1);
        let v = dot(self.direction, q) / d;
        if v < -1.0e-6 || u + v > 1.000001 {
            return None;
        }
        let t = dot(e2, q) / d;
        t.is_finite().then_some(t)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Side {
    Front,
    Back,
    Both,
}

#[derive(Clone, Copy, Debug)]
struct Branch {
    bounds: Bounds,
    skip: u32,
    start: u32,
    len: u32,
}
/// Threaded preorder representation uses no per-ray allocation or stack.
pub struct Bvh {
    branches: Vec<Branch>,
    triangles: Vec<u32>,
}
impl Bvh {
    pub fn build(positions: &[Vec3], indices: &[u32]) -> Self {
        let triangles = (0..indices.len() / 3).map(|t| t as u32).collect();
        let mut tree = Self {
            branches: Vec::new(),
            triangles,
        };
        if !tree.triangles.is_empty() {
            tree.partition(positions, indices, 0, tree.triangles.len());
        }
        tree
    }
    pub fn mesh(m: &MeshData) -> Self {
        Self::build(&m.positions, &m.indices)
    }
    fn partition(&mut self, pos: &[Vec3], idx: &[u32], start: usize, len: usize) {
        let mut bounds = Bounds::EMPTY;
        for &t in &self.triangles[start..start + len] {
            let first = t as usize * 3;
            for &v in &idx[first..first + 3] {
                bounds.include(pos[v as usize]);
            }
        }
        let mark = self.branches.len();
        self.branches.push(Branch {
            bounds,
            skip: 0,
            start: start as u32,
            len: 0,
        });
        if len <= 12 {
            self.branches[mark].len = len as u32;
        } else {
            let size = sub(bounds.hi, bounds.lo);
            let axis = if size[0] >= size[1] && size[0] >= size[2] {
                0
            } else if size[1] >= size[2] {
                1
            } else {
                2
            };
            let key = |&t: &u32| {
                let first = t as usize * 3;
                pos[idx[first] as usize][axis]
                    + pos[idx[first + 1] as usize][axis]
                    + pos[idx[first + 2] as usize][axis]
            };
            let half = len / 2;
            self.triangles[start..start + len]
                .select_nth_unstable_by(half, |a, b| key(a).total_cmp(&key(b)));
            self.partition(pos, idx, start, half);
            self.partition(pos, idx, start + half, len - half);
        }
        self.branches[mark].skip = self.branches.len() as u32;
    }
    /// Return the offset into the original index stream and the hit distance.
    pub fn closest(
        &self,
        positions: &[Vec3],
        indices: &[u32],
        ray: Ray,
        query: Query,
        visible: impl Fn(u32, f32) -> bool,
    ) -> Option<(u32, f32)> {
        let mut cursor = 0;
        let mut best = None;
        let mut far = query.far;
        while cursor < self.branches.len() {
            let b = &self.branches[cursor];
            if !b.bounds.intersects(&ray, query.near, far) {
                cursor = b.skip as usize;
                continue;
            }
            cursor += 1;
            for &tri in &self.triangles[b.start as usize..(b.start + b.len) as usize] {
                let offset = tri * 3;
                let i = offset as usize;
                let [a, b, c] = [i, i + 1, i + 2].map(|j| positions[indices[j] as usize]);
                if let Some(t) = ray.triangle(a, b, c, query.side) {
                    if t >= query.near && t < far && visible(offset, t) {
                        best = Some((offset, t));
                        far = t;
                    }
                }
            }
        }
        best
    }
}

#[derive(Clone, Copy)]
pub struct Query {
    pub near: f32,
    pub far: f32,
    pub side: Side,
}
impl Default for Query {
    fn default() -> Self {
        Self {
            near: 0.,
            far: f32::INFINITY,
            side: Side::Both,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use contracts::IDENTITY;
    #[test]
    fn frustum_does_not_depend_on_view_cone() {
        let f = Frustum::new(IDENTITY);
        let b = Bounds::points(&[[-1., -1., -1.], [1., 1., 1.]]);
        assert!(f.contains(b));
        let mut m = IDENTITY;
        m[12] = 2.;
        assert!(f.contains(b.transformed(&m)));
        m[12] = 2.001;
        assert!(!f.contains(b.transformed(&m)));
    }
    #[test]
    fn parallel_and_scaled() {
        let ray = Ray::new([1., 1., 4.], [0., 0., -1.]).unwrap();
        let b = Bounds::points(&[[-1., -1., -1.], [1., 1., 1.]]);
        assert!(b.intersects(&ray, 0., 4.));
        let mut m = IDENTITY;
        m[10] = 2.;
        assert_eq!(ray.to_local(&m).unwrap().at(2.), [1.; 3]);
    }
    #[test]
    fn traversal_preserves_original_ranges_and_filters() {
        let p: Vec<_> = (0..64)
            .flat_map(|i| {
                [
                    [-1., -1., i as f32],
                    [1., -1., i as f32],
                    [0., 1., i as f32],
                ]
            })
            .collect();
        let indices: Vec<_> = (0..192).collect();
        let tree = Bvh::build(&p, &indices);
        let r = Ray::new([0., 0., 65.], [0., 0., -1.]).unwrap();
        assert_eq!(
            tree.closest(&p, &indices, r, Query::default(), |off, _| off < 90),
            Some((87, 36.))
        );
        assert!(tree
            .closest(
                &p,
                &indices,
                r,
                Query {
                    side: Side::Back,
                    ..Default::default()
                },
                |_, _| true
            )
            .is_none());
    }
}
