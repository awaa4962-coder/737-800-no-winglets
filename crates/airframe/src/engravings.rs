//! Wing access plates. Coordinates in the charts are engineering inches.
//! Project and clip against the actual float32 host faces, reusing their normals.
//! The central unprinted regions stay on the same enamel in all liveries.
use super::{wing_point, Builder, Part, Point};
use contracts::{station, world, MeshData, MeshRange};
use geometry::{cross, length, sub, unit};

mod lettering;
mod upper;
pub(super) use upper::moving;

type XY = [f64; 2];
type Rect = [f64; 4];
const PLATE: Rect = [4., 116., 155., 75.];
const RAMP: Rect = [76., 382., 14., 14.];
const WALL: Rect = [100., 382., 14., 14.];
const THROAT: Rect = [124., 382., 14., 14.];

/// The GL bottom row is first. The upper part of the logical 512 px chart
/// is analytical in wing.glsl, only the printed area takes up texture memory.
pub fn atlas() -> Vec<u8> {
    let mut bytes = vec![0; 768 * 224 * 4];
    let mut draw = |x: usize, y: usize, w: usize, h: usize, color: u32| {
        let [_, r, g, b] = color.to_be_bytes();
        for j in y..y + h {
            for i in x..x + w {
                let p = 4 * ((223 - j) * 768 + i);
                bytes[p..p + 4].copy_from_slice(&[r, g, b, 255]);
            }
        }
    };
    for (text, x, y, s, c) in [
        ("FUEL OVERWING", 195, 29, 4, 0x273334),
        ("JET A-1", 195, 77, 5, 0x293537),
        ("NO STEP", 546, 36, 6, 0xa23836),
        ("DO NOT WALK OUTSIDE THIS AREA", 382, 144, 4, 0x9b3735),
    ] {
        lettering::print(&mut draw, text, x, y, s, c);
    }
    for (i, c) in [0x83908e, 0x424c4c, 0xa3423a, 0x849696, 0xa3b0ad, 0x374849]
        .into_iter()
        .enumerate()
    {
        draw(6 + 36 * i, 201, 21, 21, c);
    }
    // Two staggered fastener rows, one countersunk screw, and a dark
    // forward inspection plug. No extra bitmap or sampler on the aircraft.
    upper::atlas(&mut draw);
    bytes
}
#[derive(Clone, Copy)]
struct Vertex {
    p: Point,
    n: Point,
    uv: XY,
}
impl Vertex {
    fn read(g: &MeshData, id: u32) -> Self {
        let i = id as usize;
        Self {
            p: station(g.positions[i].map(f64::from)),
            n: g.normals[i].map(f64::from),
            uv: g.uvs[i].map(f64::from),
        }
    }
    fn mix(self, other: Self, t: f64) -> Self {
        let at = |a: f64, b: f64| a + (b - a) * t;
        Self {
            p: std::array::from_fn(|i| at(self.p[i], other.p[i])),
            n: std::array::from_fn(|i| at(self.n[i], other.n[i])),
            uv: std::array::from_fn(|i| at(self.uv[i], other.uv[i])),
        }
    }
    fn emit(self, b: &mut Builder, rect: Option<Rect>) -> u32 {
        let [u, v] = self.uv;
        let uv = if let Some([x, y, w, h]) = rect {
            // Sample the centre of a solid chip. Mapping the whole chip across
            // a hairline selected transparent mip levels at grazing angles.
            let (u, v) = if w == 14. { (0.5, 0.5) } else { (u, v) };
            [
                (x + 1. + u * (w - 2.)) / 512.,
                1. - (y + 1. + v * (h - 2.)) / 512.,
            ]
        } else {
            self.uv
        };
        b.vertex(world(self.p), unit(self.n), uv)
    }
}
fn clip(poly: &[Vertex], plane: impl Fn(Vertex) -> f64) -> Vec<Vertex> {
    let Some(&last) = poly.last() else {
        return vec![];
    };
    let mut a = last;
    let mut da = plane(a);
    let mut out = Vec::with_capacity(poly.len() + 1);
    for &b in poly {
        let db = plane(b);
        if da * db < 0. {
            out.push(a.mix(b, da / (da - db)));
        }
        if db >= 0. {
            out.push(b);
        }
        a = b;
        da = db;
    }
    out
}
fn polygon(b: &mut Builder, poly: &[Vertex], rect: Option<Rect>, facing: f64) {
    if poly.len() < 3 {
        return;
    }
    let first = b.mesh.positions.len() as u32;
    for &v in poly {
        v.emit(b, rect);
    }
    let at = |i: usize| b.mesh.positions[first as usize + i].map(f64::from);
    let p = at(0);
    let mut a = at(1);
    for i in 2..poly.len() {
        let c = b.mesh.positions[first as usize + i].map(f64::from);
        let cross = cross(sub(a, p), sub(c, p));
        a = c;
        if length(cross) < 6.5e-11 || (facing != 0. && cross[1] * facing <= length(cross) * 0.65) {
            continue;
        }
        b.face(first, first + i as u32 - 1, first + i as u32);
    }
}

#[derive(Default)]
struct Sheet {
    b: Builder,
    ranges: Vec<MeshRange>,
}
impl Sheet {
    fn mark(&mut self, name: &str, start: usize) {
        let count = self.b.mesh.indices.len() - start;
        if count > 0 {
            self.ranges.push(MeshRange {
                inspect_id: name.into(),
                start: start as u32,
                count: count as u32,
            });
        }
    }
}
#[derive(Clone, Copy)]
struct Face {
    ids: [u32; 3],
    up: bool,
    x: [f64; 2],
    span: [f64; 2],
}
struct Chart<'a> {
    skin: &'a MeshData,
    faces: Vec<Face>,
    s: f64,
}
fn extent(v: [f64; 3]) -> [f64; 2] {
    [v[0].min(v[1]).min(v[2]), v[0].max(v[1]).max(v[2])]
}
impl<'a> Chart<'a> {
    fn new(skin: &'a MeshData, s: f64) -> Self {
        let mut faces = Vec::new();
        for f in skin.indices.as_chunks::<3>().0 {
            let ids = [f[0], f[1], f[2]];
            let p = ids.map(|i| station(skin.positions[i as usize].map(f64::from)));
            let n = unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
            if n[1].abs() > 0.65 {
                faces.push(Face {
                    ids,
                    up: n[1] > 0.,
                    x: extent(p.map(|v| v[0])),
                    span: extent(p.map(|v| s * v[2])),
                });
            }
        }
        Self { skin, faces, s }
    }
    /// This affine map takes a *physical* (x,span) point to a unit chart;
    /// clipping the host instead of the decal preserves seams under grazing light.
    fn print(&self, out: &mut Sheet, kind: &str, rect: Rect, upper: bool, frame: [XY; 3]) {
        let [c, u, v] = frame;
        let det = u[0] * v[1] - u[1] * v[0];
        let dx = (u[0].abs() + v[0].abs()) * 0.5;
        let dz = (u[1].abs() + v[1].abs()) * 0.5;
        let start = out.b.mesh.indices.len();
        for f in &self.faces {
            if f.up != upper
                || f.x[1] < c[0] - dx
                || f.x[0] > c[0] + dx
                || f.span[1] < c[1] - dz
                || f.span[0] > c[1] + dz
            {
                continue;
            }
            let q = f.ids.map(|i| {
                let mut a = Vertex::read(self.skin, i);
                let x = a.p[0] - c[0];
                let z = a.p[2] * self.s - c[1];
                a.uv = [
                    0.5 + (x * v[1] - z * v[0]) / det,
                    0.5 + (z * u[0] - x * u[1]) / det,
                ];
                if matches!(kind, "registration" | "airline") {
                    // The trailing edge changes sweep near the aileron. Keep
                    // the label centred on the local 41% chord throughout.
                    a.uv[1] = 0.5 + (a.p[0] - self.x(a.p[2].abs(), 0.41)) / 25.;
                }
                a
            });
            let mut p = clip(&q, |a| a.uv[0]);
            p = clip(&p, |a| 1. - a.uv[0]);
            p = clip(&p, |a| a.uv[1]);
            p = clip(&p, |a| 1. - a.uv[1]);
            polygon(&mut out.b, &p, Some(rect), if upper { 1. } else { -1. });
        }
        out.mark(kind, start);
    }
    fn x(&self, z: f64, c: f64) -> f64 {
        station(wing_point(z, c, self.s, false))[0]
    }
    fn stamp(&self, out: &mut Sheet, kind: &str, rect: Rect, [z, c, w, h]: Rect, top: bool) {
        let hand = if top { -self.s } else { self.s };
        self.print(
            out,
            kind,
            rect,
            top,
            [[self.x(z, c), z], [0., hand * w], [h, 0.]],
        );
    }
    fn rule(&self, out: &mut Sheet, kind: &str, from: XY, to: XY, width: f64, left: f64) {
        let u = [to[0] - from[0], to[1] - from[1]];
        let r = width / u[0].hypot(u[1]);
        self.print(
            out,
            kind,
            [left, 382., 14., 14.],
            true,
            [
                [from[0] + 0.5 * u[0], from[1] + 0.5 * u[1]],
                u,
                [-u[1] * r, u[0] * r],
            ],
        );
    }
    fn decals(&self, out: &mut Sheet) {
        upper::fixed(self, out);
        // One stick on the skin and seven on removable covers. The surge
        // tank vent has its own actual throat, rather than an oval decal.
        for i in 0..23 {
            let [x, z, w, h] = tank_station(i);
            if i != 19 {
                self.print(
                    out,
                    "manhole",
                    [2., 2., 230., 108.],
                    false,
                    [[x, z], [0., self.s * (h - 0.24)], [w - 0.24, 0.]],
                );
            }
            if has_stick(i) {
                self.print(
                    out,
                    "drip",
                    [238., 2., 86., 86.],
                    false,
                    [[x, z], [0., self.s * 4.3], [4.3, 0.]],
                );
            }
        }
        self.stamp(
            out,
            "drip",
            [238., 2., 86., 86.],
            [139., 0.26, 4.3, 4.3],
            false,
        );
        for z in [135., 220., 385.] {
            self.stamp(
                out,
                "drain",
                [330., 2., 64., 64.],
                [z, 0.42, 3.2, 3.2],
                false,
            );
        }
        for z in [225., 271., 343., 396., 449., 507., 561., 620.] {
            self.stamp(out, "slat-inspection", PLATE, [z, 0.205, 12., 6.], false);
        }
        for z in [167., 231., 368., 492.] {
            self.stamp(out, "upper-inspection", PLATE, [z, 0.27, 13., 7.], true);
        }
        for z in [157., 212., 369., 491.] {
            // Inboard fixed skin extends much further aft of the spar.
            let dim = [z, if z < 180. { 0.679 } else { 0.568 }, 7.9, 1.83];
            self.stamp(out, "noStep", [265., 250., 199., 43.], dim, true);
        }
        self.stamp(
            out,
            "filler",
            [169., 114., 130., 130.],
            [531., 0.37, 9., 9.],
            true,
        );
        self.stamp(
            out,
            "fuelText",
            [3., 253., 256., 66.],
            [543., 0.37, 13., 4.],
            true,
        );
    }
    /// The upper starboard and lower port skins carry the registration.
    /// The other two faces read in the opposite span direction. Clip to the
    /// same facets as the service markings, with one half of the label per face.
    fn lettering(&self, out: &mut Sheet) {
        let a = self.x(287., 0.41);
        let b = self.x(478., 0.41);
        for top in [true, false] {
            let hand = if top { -self.s } else { self.s };
            self.print(
                out,
                if hand > 0. { "registration" } else { "airline" },
                [-1., if hand > 0. { -1. } else { 255. }, 514., 258.],
                top,
                [
                    [(a + b) * 0.5, 382.5],
                    [hand * (b - a), hand * 191.],
                    [25., 0.],
                ],
            );
        }
    }
}

// Cut four trapezoids successively from the lower skin. Preserve the exact
// host intersection for every edge vertex, including contour changes on ribs.
pub fn has_stick(i: usize) -> bool {
    matches!(i, 1 | 4 | 7 | 10 | 12 | 14 | 16)
}
/// Wing stations run along the swept spar. Register the spanwise
/// projection to the existing surge-tank inlet and keep the oval ends
/// inside the fixed skin ahead of the flap break.
pub fn tank_station(i: usize) -> [f64; 4] {
    let ws = [
        168., 192., 216., 265., 290., 313., 337., 367., 390., 417., 443., 470., 496., 523., 549.,
        576., 602., 629., 655., 679., 703., 727., 748.,
    ][i];
    let z = match i {
        20 => 624.,
        21 => 641.,
        22 => 657.,
        _ => 604. + (ws - 679.) * 0.893,
    };
    let x = station(wing_point(
        z,
        if i == 19 {
            0.47
        } else if i < 11 {
            0.365
        } else {
            0.455
        },
        1.,
        false,
    ))[0];
    if i >= 21 {
        [x, z, 8., 12.]
    } else if i == 19 {
        [x, z, 20., 13.]
    } else {
        [x, z, if i < 13 { 10. } else { 8. }, 18.]
    }
}
fn vent(b: &mut Builder, out: &mut Sheet, s: f64) {
    let x0 = station(wing_point(604., 0.47, s, false))[0] - 8.3;
    let sections = [
        [0., 0.36, 0.],
        [0.20, 0.52, 0.23],
        [0.45, 1.11, 0.70],
        [0.70, 2.52, 1.26],
        [1., 3.85, 2.12],
    ];
    for pair in sections.windows(2) {
        let [[t, w, d], [t1, w1, d1]] = [pair[0], pair[1]];
        let a = x0 + 16.6 * t;
        let l = 16.6 * (t1 - t);
        let coord = |v: Vertex| (v.p[0] - a) / l;
        let width = |v: Vertex| w + coord(v) * (w1 - w);
        let ramp = |mut v: Vertex| {
            let t = coord(v);
            v.uv = [t, 0.5 + 0.5 * (s * v.p[2] - 604.) / width(v)];
            v.p[1] += d + t * (d1 - d);
            v
        };
        let plane = |k: usize, v: Vertex| match k {
            0 => v.p[0] - a,
            1 => a + l - v.p[0],
            2 => width(v) + s * v.p[2] - 604.,
            _ => width(v) - s * v.p[2] + 604.,
        };
        let idx = std::mem::take(&mut b.mesh.indices);
        b.mesh.indices.reserve(idx.len() + 150);
        let mut walls = Vec::new();
        let start = out.b.mesh.indices.len();
        for f in idx.as_chunks::<3>().0 {
            let p = [f[0], f[1], f[2]].map(|id| Vertex::read(&b.mesh, id));
            if p.iter().all(|v| v.n[1] > -0.25)
                || (0..4).any(|k| p.iter().all(|&q| plane(k, q) <= 1e-9))
            {
                b.mesh.indices.extend_from_slice(f);
                continue;
            }
            let mut inside = p.to_vec();
            for k in 0..4 {
                let outside = clip(&inside, |q| -plane(k, q));
                polygon(b, &outside, None, 0.);
                inside = clip(&inside, |q| plane(k, q));
                if inside.len() < 3 {
                    break;
                }
            }
            if inside.len() < 3 {
                continue;
            }
            let mut raised: Vec<_> = inside.iter().copied().map(ramp).collect();
            for v in &mut raised {
                v.n[0] += (d1 - d) / l;
            }
            polygon(&mut out.b, &raised, Some(RAMP), -1.);
            for j in 0..inside.len() {
                let p = inside[j];
                let q = inside[(j + 1) % inside.len()];
                if length(sub(p.p, q.p)) < 1e-7 {
                    continue;
                }
                for k in (if t1 == 1. { 1 } else { 2 })..4 {
                    if plane(k, p).abs() > 1e-7 || plane(k, q).abs() > 1e-7 {
                        continue;
                    }
                    let mut side = [q, p, ramp(p), ramp(q)];
                    let normal = unit(cross(sub(p.p, q.p), [0., 1., 0.]));
                    for (r, v) in side.iter_mut().enumerate() {
                        v.n = normal;
                        v.uv = [f64::from(r == 1 || r == 2), f64::from(r >= 2)];
                    }
                    walls.push((k, side));
                }
            }
        }
        out.mark("naca-ramp", start);
        for (k, side) in walls {
            let start = out.b.mesh.indices.len();
            polygon(
                &mut out.b,
                &side,
                Some(if k == 1 { THROAT } else { WALL }),
                0.,
            );
            out.mark(
                if k == 1 {
                    "naca-throat"
                } else {
                    "naca-sidewall"
                },
                start,
            );
        }
    }
}

pub(super) fn add_wing(host: &mut Builder, s: f64, hand: &str) -> [Part; 2] {
    let mut sheet = Sheet::default();
    let mut marks = Sheet::default();
    let chart = Chart::new(&host.mesh, s);
    chart.decals(&mut sheet);
    chart.lettering(&mut marks);
    vent(host, &mut sheet, s);
    let mut part =
        Part::new(format!("wing-etch/{hand}"), sheet.b.finish(), 0xc9ced3).finish(0.39, 0.08);
    part.ranges = sheet.ranges;
    let mut ink =
        Part::new(format!("wing-mark/{hand}"), marks.b.finish(), 0xffffff).finish(0.5, 0.);
    ink.ranges = marks.ranges;
    [part, ink]
}

// Use each fairing's own parameter grid, not a projected rectangle in space.
// Clip the bead along facet diagonals before raising the crown 0.6 mm, so the
// cover cannot straighten across the keel or slide off its moving host.
pub(super) fn fairing(b: &mut Builder, first: usize, rows: usize, length: f64) {
    let half = (18. / length).min(0.48) * 0.5 * rows as f64;
    let lo = 0.57 * rows as f64 - half;
    let hi = 0.57 * rows as f64 + half;
    let dx = 0.055 * rows as f64 / length;
    let dy = 0.033;
    let row = |i: usize| first + i * 21;
    for y in [11.69_f64, 18.31] {
        let y0 = y - 0.94;
        let y1 = y + 0.94;
        for i in lo.floor() as usize..hi.ceil() as usize {
            for j in y0 as usize..y1.ceil() as usize {
                let pt = |i: usize, j: usize| {
                    let mut p = Vertex::read(&b.mesh, (row(i) + j) as u32);
                    p.uv = [i as f64, j as f64];
                    p
                };
                let [a, c, d, e] = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)];
                for mut tri in [[a, c, d], [a, d, e]] {
                    let mut normal = unit(cross(sub(tri[1].p, tri[0].p), sub(tri[2].p, tri[0].p)));
                    if geometry::dot(normal, tri[0].n) < 0. {
                        tri.swap(1, 2);
                        normal = geometry::scale(normal, -1.);
                    }
                    let (x, z) = (lo, hi);
                    let surround = [
                        [x, z, y0, y0 + dy],
                        [x, z, y1 - dy, y1],
                        [x, x + dx, y0 + dy, y1 - dy],
                        [z - dx, z, y0 + dy, y1 - dy],
                    ];
                    let screws = [0.09, 0.5, 0.91].into_iter().flat_map(|f| {
                        let u = x + (z - x) * f;
                        [y0 + 0.19, y1 - 0.19]
                            .map(move |v| [u - 2. * dx, u + 2. * dx, v - 0.055, v + 0.055])
                    });
                    for [xl, xh, yl, yh] in surround.into_iter().chain(screws) {
                        if xh < i as f64
                            || xl > i as f64 + 1.
                            || yh < j as f64
                            || yl > j as f64 + 1.
                        {
                            continue;
                        }
                        let mut poly = clip(&tri, |v| v.uv[0] - xl);
                        poly = clip(&poly, |v| xh - v.uv[0]);
                        poly = clip(&poly, |v| v.uv[1] - yl);
                        poly = clip(&poly, |v| yh - v.uv[1]);
                        if poly.len() < 3 {
                            continue;
                        }
                        for v in &mut poly {
                            v.p = geometry::add(v.p, geometry::scale(normal, 0.024));
                            v.n = normal;
                            v.uv = [-4., 0.];
                        }
                        polygon(b, &poly, None, 0.);
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn ray(m: &MeshData, x: f64, z: f64) -> Option<(f64, u32)> {
        let mut hit = None;
        for (i, f) in m.indices.as_chunks::<3>().0.iter().enumerate() {
            let [a, b, c] = f.map(|id| Vertex::read(m, id).p);
            let u = sub(b, a);
            let v = sub(c, a);
            let det = u[0] * v[2] - u[2] * v[0];
            if det < 1e-8 {
                continue;
            }
            let dx = x - a[0];
            let dz = z - a[2];
            let l = (dx * v[2] - dz * v[0]) / det;
            let r = (dz * u[0] - dx * u[2]) / det;
            if l >= -1e-8 && r >= -1e-8 && l + r <= 1. + 1e-8 {
                let y = a[1] + l * u[1] + r * v[1];
                if hit.is_none_or(|(h, _)| y < h) {
                    hit = Some((y, i as u32 * 3));
                }
            }
        }
        hit
    }
    #[test]
    fn counts_orientation_and_recess() {
        let bitmap = atlas();
        assert_eq!(bitmap.len(), 768 * 224 * 4);
        let parts = crate::build(&[]);
        for (hand, s) in [("l", 1.), ("r", -1.)] {
            let part = parts
                .iter()
                .find(|p| p.id == format!("wing-etch/{hand}"))
                .unwrap();
            let host = parts
                .iter()
                .find(|p| p.id == format!("wing/{hand}"))
                .unwrap();
            let m = &part.mesh;
            for r in part.ranges.iter().filter(|r| {
                matches!(
                    r.inspect_id.as_str(),
                    "spar-joint" | "rib-joint" | "exit-walkway" | "no-step-border"
                )
            }) {
                let ids = &m.indices[r.start as usize..(r.start + r.count) as usize];
                let [u, v] = m.uvs[ids[0] as usize];
                assert!(ids.iter().all(|&i| m.uvs[i as usize] == [u, v]));
                let x = (u * 768.) as usize;
                let y = ((512. * (1. - v) - 248.) * 1.5) as usize;
                assert_eq!(bitmap[4 * (768 * (223 - y) + x) + 3], 255);
            }
            for (id, n, sign) in [
                ("exit-arrow", 2, 1.),
                ("manhole", 22, -1.),
                ("drip", 8, -1.),
                ("drain", 3, -1.),
                ("slat-inspection", 8, -1.),
                ("filler", 1, 1.),
                ("upper-inspection", 4, 1.),
                ("walk", 1, 1.),
                ("noStep", 4, 1.),
                ("exit-walkway", 4, 1.),
                ("fuelText", 1, 1.),
                ("naca-ramp", 4, -1.),
            ] {
                let mut count = 0;
                for r in part.ranges.iter().filter(|r| r.inspect_id == id) {
                    let ids = &m.indices[r.start as usize..(r.start + r.count) as usize];
                    for f in ids.as_chunks::<3>().0 {
                        let [a, b, c] = f.map(|i| Vertex::read(m, i));
                        assert!(
                            sign * unit(cross(sub(b.p, a.p), sub(c.p, a.p)))[1] > 0.65,
                            "{id}"
                        );
                        if matches!(id, "walk" | "noStep" | "fuelText") {
                            let det = (b.uv[0] - a.uv[0]) * (c.uv[1] - a.uv[1])
                                - (c.uv[0] - a.uv[0]) * (b.uv[1] - a.uv[1]);
                            assert!(det > 0., "{id} UV {det}");
                        }
                    }
                    count += 1;
                }
                assert_eq!(count, n, "{id} {hand}");
            }
            let x = station(wing_point(604., 0.47, s, false))[0] + 7.3;
            for dx in [-0.7, 0., 0.45] {
                for dz in [-0.6, 0., 0.6] {
                    let (x, z) = (x + dx, s * 604. + dz);
                    assert!(ray(&host.mesh, x, z).is_none());
                    let (floor, idx) = ray(m, x, z).unwrap();
                    assert!(part.ranges.iter().any(|r| r.inspect_id == "naca-ramp"
                        && (r.start..r.start + r.count).contains(&idx)));
                    let d = floor
                        - 0.5
                            * (ray(&host.mesh, x, z - 5.).unwrap().0
                                + ray(&host.mesh, x, z + 5.).unwrap().0);
                    assert!(d > 1.35 && d < 2.85, "vent: {d} inches");
                }
            }
            eprintln!(
                "wing {hand}: {} faces, {} ranges",
                m.indices.len() / 3,
                part.ranges.len()
            );
        }
    }

    #[test]
    fn wing_labels_cover_both_skins_without_mirroring() {
        let parts = crate::build(&[]);
        for (hand, side) in [("l", 1.), ("r", -1.)] {
            let marks = parts
                .iter()
                .find(|p| p.id == format!("wing-mark/{hand}"))
                .unwrap();
            assert_eq!(marks.ranges.len(), 2);
            for range in &marks.ranges {
                let reg = range.inspect_id == "registration";
                let direction = if reg { 1. } else { -1. };
                let upper = side * direction < 0.;
                let mut area = 0.;
                let ids =
                    &marks.mesh.indices[range.start as usize..(range.start + range.count) as usize];
                for f in ids.as_chunks::<3>().0 {
                    let [a, b, c] = f.map(|i| Vertex::read(&marks.mesh, i));
                    for pt in [a, b, c] {
                        let z = pt.p[2] * side;
                        let [u, v] = pt.uv;
                        assert!((u - (0.5 + direction * (z - 382.5) / 191.)).abs() < 1e-5);
                        assert!((v - if reg { 0.75 } else { 0.25 }).abs() <= 0.25001);
                        assert_eq!(pt.n[1] > 0., upper);
                    }
                    let det = (b.uv[0] - a.uv[0]) * (c.uv[1] - a.uv[1])
                        - (c.uv[0] - a.uv[0]) * (b.uv[1] - a.uv[1]);
                    assert!(det > 0., "mirrored {hand}: {}", range.inspect_id);
                    area += det / 2.;
                }
                assert!(
                    (area - 0.5).abs() < 1e-5,
                    "missing or duplicated label area {area}"
                );
            }
        }
    }
}
