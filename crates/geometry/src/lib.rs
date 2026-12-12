//! Parametric geometry in engineering units. Evaluators work in f64 and only
//! round to f32 on the boundary of the GPU mesh. Vertices are never joined
//! across a primitive boundary: hard normals, separate UV charts and material
//! ranges must survive static merges.
#![forbid(unsafe_code)]

pub use contracts::MeshData;
use std::f64::consts::{FRAC_PI_2, PI, TAU};
use std::ops::Range;
mod polygon;
mod transform;

pub type Point = [f64; 3];

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Error {
    NonFinite,
    BadIndex,
    BadAttribute,
    Degenerate,
    NonPlanar,
    InvalidContour,
    TooLarge,
}

/// Column-major bitmap lettering, low bit first.
pub fn glyph(c: u8) -> [u8; 5] {
    match c {
        b'A' => [126, 9, 9, 9, 126],
        b'B' => [127, 73, 73, 73, 54],
        b'C' => [62, 65, 65, 65, 34],
        b'D' => [127, 65, 65, 65, 62],
        b'E' => [127, 73, 73, 73, 65],
        b'F' => [127, 9, 9, 9, 1],
        b'G' => [62, 65, 73, 73, 122],
        b'H' => [127, 8, 8, 8, 127],
        b'I' => [65, 65, 127, 65, 65],
        b'J' => [32, 64, 65, 63, 1],
        b'K' => [127, 8, 20, 34, 65],
        b'L' => [127, 64, 64, 64, 64],
        b'M' => [127, 2, 12, 2, 127],
        b'N' => [127, 4, 8, 16, 127],
        b'O' => [62, 65, 65, 65, 62],
        b'P' => [127, 9, 9, 9, 6],
        b'Q' => [62, 65, 81, 33, 94],
        b'R' => [127, 9, 25, 41, 70],
        b'S' => [38, 73, 73, 73, 50],
        b'T' => [1, 1, 127, 1, 1],
        b'U' => [63, 64, 64, 64, 63],
        b'V' => [31, 32, 64, 32, 31],
        b'W' => [127, 32, 24, 32, 127],
        b'X' => [99, 20, 8, 20, 99],
        b'Y' => [3, 4, 120, 4, 3],
        b'Z' => [97, 81, 73, 69, 67],
        b'0' => [62, 81, 73, 69, 62],
        b'3' => [33, 65, 69, 75, 49],
        b'4' => [24, 20, 18, 127, 16],
        b'5' => [39, 69, 69, 69, 57],
        b'6' => [60, 74, 73, 73, 48],
        b'7' => [1, 113, 9, 5, 3],
        b'8' => [54, 73, 73, 73, 54],
        b'9' => [6, 73, 73, 41, 30],
        b'-' => [8; 5],
        b'.' => [0, 96, 96, 0, 0],
        b'+' => [8, 8, 62, 8, 8],
        b'1' => [0, 66, 127, 64, 0],
        b'2' => [98, 81, 73, 73, 70],
        b'&' => [54, 73, 86, 32, 80],
        b'/' => [64, 32, 8, 2, 1],
        _ => [0; 5],
    }
}

pub fn add(a: Point, b: Point) -> Point {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
pub fn sub(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn scale(a: Point, k: f64) -> Point {
    [a[0] * k, a[1] * k, a[2] * k]
}
pub fn dot(a: Point, b: Point) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub fn cross([x, y, z]: Point, [a, b, c]: Point) -> Point {
    [y * c - z * b, z * a - x * c, x * b - y * a]
}
pub fn length(a: Point) -> f64 {
    dot(a, a).sqrt()
}
pub fn unit(a: Point) -> Point {
    let s = length(a);
    if s > 0.0 && s.is_finite() {
        scale(a, s.recip())
    } else {
        [0.; 3]
    }
}
fn axis_perpendicular(n: Point) -> Point {
    let axis = if n[0].abs() < 0.8 {
        [1., 0., 0.]
    } else {
        [0., 1., 0.]
    };
    unit(cross(n, axis))
}
fn point_ok(p: Point) -> bool {
    p.iter().all(|x| x.abs() <= f32::MAX as f64)
}
fn positive(x: f64) -> bool {
    x > 0. && x.is_finite()
}

/// Sorted station table. Clamp outside the end stations.
pub fn sample<const N: usize>(rows: &[[f64; N]], x: f64) -> Option<[f64; N]> {
    if rows.is_empty() || N == 0 || !x.is_finite() {
        return None;
    }
    let i = rows.partition_point(|r| r[0] <= x);
    if i == 0 {
        return Some(rows[0]);
    }
    let a = rows[i - 1];
    if i == rows.len() {
        return Some(a);
    }
    let b = rows[i];
    let t = (x - a[0]) / (b[0] - a[0]);
    Some(std::array::from_fn(|j| a[j] + (b[j] - a[j]) * t))
}

pub fn validate(m: &MeshData) -> Result<(), Error> {
    let count = m.positions.len();
    if count > u32::MAX as usize || m.indices.len() > u32::MAX as usize {
        return Err(Error::TooLarge);
    }
    if m.normals.len() != count || m.uvs.len() != count {
        return Err(Error::BadAttribute);
    }
    if !m.indices.len().is_multiple_of(3) || m.indices.iter().any(|&i| i as usize >= count) {
        return Err(Error::BadIndex);
    }
    if m.positions
        .iter()
        .chain(&m.normals)
        .flatten()
        .chain(m.uvs.iter().flatten())
        .any(|v| !v.is_finite())
    {
        return Err(Error::NonFinite);
    }
    Ok(())
}

/// Empty ranges are explicitly represented, not infinite bounds.
pub fn bounds(m: &MeshData, range: Range<usize>) -> Result<Option<[Point; 2]>, Error> {
    let idx = m.indices.get(range).ok_or(Error::BadIndex)?;
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    for &i in idx {
        let p = m
            .positions
            .get(i as usize)
            .ok_or(Error::BadIndex)?
            .map(f64::from);
        if !point_ok(p) {
            return Err(Error::NonFinite);
        }
        for j in 0..3 {
            lo[j] = lo[j].min(p[j]);
            hi[j] = hi[j].max(p[j]);
        }
    }
    Ok((!idx.is_empty()).then_some([lo, hi]))
}

pub struct Builder {
    pub mesh: MeshData,
}
impl Default for Builder {
    fn default() -> Self {
        Self::new()
    }
}
impl Builder {
    pub fn new() -> Self {
        Self::with_capacity(0, 0)
    }
    pub fn with_capacity(vertices: usize, indices: usize) -> Self {
        Self {
            mesh: MeshData {
                positions: Vec::with_capacity(vertices),
                normals: Vec::with_capacity(vertices),
                uvs: Vec::with_capacity(vertices),
                indices: Vec::with_capacity(indices),
            },
        }
    }
    pub fn finish(self) -> MeshData {
        self.mesh
    }
    pub fn checked(self) -> Result<MeshData, Error> {
        validate(&self.mesh)?;
        Ok(self.mesh)
    }
    pub fn vertex(&mut self, p: Point, n: Point, uv: [f64; 2]) -> u32 {
        let id = self.mesh.positions.len() as u32;
        self.mesh.positions.push(p.map(|x| x as f32));
        self.mesh.normals.push(n.map(|x| x as f32));
        self.mesh.uvs.push(uv.map(|x| x as f32));
        id
    }
    pub fn face(&mut self, a: u32, b: u32, c: u32) {
        self.mesh.indices.extend([a, b, c]);
    }
    pub fn triangle(&mut self, a: Point, b: Point, c: Point) {
        let normal = unit(cross(sub(b, a), sub(c, a)));
        if normal == [0.; 3] {
            return;
        }
        let i = self.vertex(a, normal, [0., 0.]);
        self.vertex(b, normal, [1., 0.]);
        self.vertex(c, normal, [0., 1.]);
        self.face(i, i + 1, i + 2);
    }
    pub fn quad(&mut self, a: Point, b: Point, c: Point, d: Point) {
        self.quad_uv([a, b, c, d], [[0., 0.], [1., 0.], [1., 1.], [0., 1.]])
    }
    pub fn quad_uv(&mut self, points: [Point; 4], uv: [[f64; 2]; 4]) {
        let [a, b, c, d] = points;
        let normal = unit(cross(sub(c, a), sub(d, b)));
        if normal == [0.; 3] {
            return;
        }
        let i = self.mesh.positions.len() as u32;
        for (p, t) in points.into_iter().zip(uv) {
            self.vertex(p, normal, t);
        }
        self.face(i, i + 1, i + 2);
        self.face(i, i + 2, i + 3);
    }
    pub fn cuboid(&mut self, center: Point, size: Point) {
        if !size.into_iter().all(positive) {
            return;
        }
        let mut corners = [[0.; 3]; 8];
        for (i, p) in corners.iter_mut().enumerate() {
            for j in 0..3 {
                p[j] = center[j] + size[j] * if (i >> j) & 1 == 0 { -0.5 } else { 0.5 };
            }
        }
        for [a, b, c, d] in [
            [0, 4, 6, 2],
            [1, 3, 7, 5],
            [0, 1, 5, 4],
            [2, 6, 7, 3],
            [0, 2, 3, 1],
            [4, 5, 7, 6],
        ] {
            self.quad(corners[a], corners[b], corners[c], corners[d]);
        }
    }
    pub fn sphere(&mut self, center: Point, radius: f64, segments: usize) {
        self.ellipsoid(center, [radius; 3], segments)
    }
    pub fn ellipsoid(&mut self, center: Point, radii: Point, segments: usize) {
        if !radii.into_iter().all(positive) || !valid_steps(segments) {
            return;
        }
        let rows = (segments / 2).max(3);
        let mut prev = None;
        for i in 0..=rows {
            let v = i as f64 / rows as f64;
            let (x, r) = if i == 0 {
                (-1., 0.)
            } else if i == rows {
                (1., 0.)
            } else {
                (v * PI - FRAC_PI_2).sin_cos()
            };
            let ring = self.ring(segments, v, |c, s| {
                let local = [x, r * c, r * s];
                let p = std::array::from_fn(|j| center[j] + radii[j] * local[j]);
                let n = std::array::from_fn(|j| local[j] / radii[j]);
                (p, unit(n))
            });
            if let Some(start) = prev {
                self.connect(start, ring, segments, i > 1, i < rows)
            }
            prev = Some(ring);
        }
    }
    pub fn cylinder(&mut self, a: Point, b: Point, radius: f64, segments: usize) {
        self.frustum(a, b, radius, radius, segments)
    }
    /// A capped cone, cylinder or truncated cone along the segment [a, b].
    pub fn frustum(&mut self, a: Point, b: Point, r0: f64, r1: f64, segments: usize) {
        if !valid_steps(segments) || r0 < 0. || r1 < 0. || !positive(r0 + r1) {
            return;
        }
        let len = length(sub(b, a));
        if !positive(len) {
            return;
        }
        let axis = unit(sub(b, a));
        let x = axis_perpendicular(axis);
        let y = cross(axis, x);
        let slope = scale(axis, (r0 - r1) / len);
        let [first, last] = [(a, r0, 0.), (b, r1, 1.)].map(|(center, r, v)| {
            self.ring(segments, v, |c, s| {
                let radial = add(scale(x, c), scale(y, s));
                (add(center, scale(radial, r)), unit(add(radial, slope)))
            })
        });
        self.connect(first, last, segments, r0 > 0., r1 > 0.);
        if r0 > 0. {
            self.cap(first, segments, a, scale(axis, -1.), true)
        }
        if r1 > 0. {
            self.cap(last, segments, b, axis, false)
        }
    }
    /// Parallel transport the local cross section so that the UV seam does
    /// not jump as the curve crosses a world axis. Repeated points are safe.
    pub fn tube(&mut self, path: &[Point], radius: f64, segments: usize) {
        if !positive(radius) || !valid_steps(segments) || path.len() < 2 {
            return;
        }
        let mut points = path.to_vec();
        points.dedup();
        if points.len() < 2 {
            return;
        }
        let total: f64 = points.windows(2).map(|p| length(sub(p[1], p[0]))).sum();
        if !positive(total) {
            return;
        }
        let mut dist = 0.;
        let mut axis = unit(sub(points[1], points[0]));
        let mut x = axis_perpendicular(axis);
        let mut prev = None;
        for (i, &center) in points.iter().enumerate() {
            if i > 0 {
                let delta = sub(center, points[i - 1]);
                dist += length(delta);
                let incoming = unit(delta);
                let bisector = points
                    .get(i + 1)
                    .map(|&p| add(incoming, unit(sub(p, center))))
                    .unwrap_or(incoming);
                let next = if length(bisector) > 1e-9 {
                    unit(bisector)
                } else {
                    incoming
                };
                let bend = add(axis, next);
                let denom = dot(bend, next);
                x = if denom > 1e-9 {
                    unit(sub(x, scale(bend, dot(x, next) / denom)))
                } else {
                    axis_perpendicular(next)
                };
                axis = next;
            }
            let y = cross(axis, x);
            let ring = self.ring(segments, dist / total, |c, s| {
                let n = add(scale(x, c), scale(y, s));
                (add(center, scale(n, radius)), n)
            });
            if let Some(start) = prev {
                self.connect(start, ring, segments, true, true)
            } else {
                self.cap(ring, segments, center, scale(axis, -1.), true)
            }
            if i + 1 == points.len() {
                self.cap(ring, segments, center, axis, false)
            }
            prev = Some(ring);
        }
    }
    /// Elliptical sections [x, center_y, center_z, radius_y, radius_z].
    /// The axial gradient accounts for taper and lateral centerline shift.
    pub fn loft_x(&mut self, stations: &[[f64; 5]], segments: usize, caps: bool) {
        if stations.len() < 2 || !valid_steps(segments) {
            return;
        }
        if stations.windows(2).any(|p| p[0][0] >= p[1][0])
            || stations.iter().any(|s| s[3] < 0. || s[4] < 0.)
        {
            return;
        }
        let last = stations.len() - 1;
        let mut prev = None;
        let mut prev_open = false;
        for (i, &[x, y, z, ry, rz]) in stations.iter().enumerate() {
            let a = stations[i.saturating_sub(1)];
            let b = stations[(i + 1).min(last)];
            let v = (x - stations[0][0]) / (stations[last][0] - stations[0][0]);
            let ring = self.ring(segments, v, |c, s| {
                let p = [x, y + c * ry, z + s * rz];
                let axial = [
                    b[0] - a[0],
                    b[1] - a[1] + c * (b[3] - a[3]),
                    b[2] - a[2] + s * (b[4] - a[4]),
                ];
                let tangent = if ry + rz > 0. {
                    [0., -ry * s, rz * c]
                } else {
                    [0., -s, c]
                };
                (p, unit(cross(tangent, axial)))
            });
            let open = ry > 0. && rz > 0.;
            if let Some(start) = prev {
                self.connect(start, ring, segments, prev_open, open)
            }
            if caps && open && (i == 0 || i == last) {
                self.cap(
                    ring,
                    segments,
                    [x, y, z],
                    [if i == 0 { -1. } else { 1. }, 0., 0.],
                    i == 0,
                )
            }
            prev = Some(ring);
            prev_open = open;
        }
    }
    fn ring(
        &mut self,
        n: usize,
        v: f64,
        mut sample: impl FnMut(f64, f64) -> (Point, Point),
    ) -> u32 {
        let start = self.mesh.positions.len() as u32;
        for i in 0..=n {
            let u = i as f64 / n as f64;
            let (s, c) = if i == n {
                (0., 1.)
            } else {
                (u * TAU).sin_cos()
            };
            let (p, normal) = sample(c, s);
            self.vertex(p, normal, [u, v]);
        }
        start
    }
    fn connect(&mut self, a: u32, b: u32, n: usize, lower: bool, upper: bool) {
        for i in 0..n as u32 {
            if lower {
                self.face(a + i, a + i + 1, b + i)
            }
            if upper {
                self.face(a + i + 1, b + i + 1, b + i)
            }
        }
    }
    fn cap(&mut self, ring: u32, n: usize, center: Point, normal: Point, reverse: bool) {
        let base = self.vertex(center, normal, [0.5; 2]);
        for j in 0..n {
            let p = self.mesh.positions[ring as usize + j].map(f64::from);
            let (s, c) = (j as f64 * TAU / n as f64).sin_cos();
            self.vertex(p, normal, [0.5 + c * 0.5, 0.5 + s * 0.5]);
        }
        for i in 0..n as u32 {
            let a = base + 1 + i;
            let b = base + 1 + (i + 1) % n as u32;
            if reverse {
                self.face(base, b, a)
            } else {
                self.face(base, a, b)
            }
        }
    }
}
fn valid_steps(n: usize) -> bool {
    (3..=65536).contains(&n)
}
