//! Local service fixtures. Units inside each rack are inches, +Z faces
//! the mechanic and +Y is the top of the physical instrument board.
use super::*;
mod equipment;
pub(super) fn removal_depth(p: &Panel) -> f64 {
    equipment::wing_depth(p) + 0.8
}
mod ducts;
mod fittings;
pub(super) use ducts::actuator_pose;
use geometry::{dot, glyph};
use std::collections::BTreeMap;
const AL: u32 = 0xaebdc3;
const ALLOY: u32 = 0x79878a;
const SS: u32 = 0xe6e4d8;
const BLACK: u32 = 0x20282f;
const RUBBER: u32 = 0x0c1217;
const BRASS: u32 = 0xd8a760;
const SILICONE: u32 = 0xc65837;
const RED: u32 = 0xb92f23;
const BLUE: u32 = 0x1579c3;
const PRIMER: u32 = 0xadac6d;
const PLATES: [&str; 20] = [
    "EXTERNAL POWER",
    "CONNECTED",
    "NOT IN USE",
    "115V 400HZ",
    "GROUND SUPPLY",
    "FUEL QUANTITY KG",
    "MAIN 1",
    "CENTER",
    "MAIN 2",
    "VALVE OPEN",
    "CLOSE",
    "TEST",
    "PRESSURE REFUEL",
    "MAX 50 PSI",
    "GROUND AIR",
    "POTABLE WATER",
    "LAVATORY SERVICE",
    "WATER SEPARATOR",
    "PRECONDITIONED AIR",
    "KG",
];
pub fn screen_data(levels: &[f64; 3]) -> Vec<u8> {
    let mut image = vec![0u8; 512 * 256 * 4];
    let mut paint =
        |x: usize, y: usize, w: usize, h: usize, text: &str, k: usize, fg: u32, bg: u32| {
            let left = (w - k * (text.len() * 6 - 1)) / 2;
            let bottom = (h - 7 * k) / 2;
            let letters: Vec<_> = text.bytes().map(glyph).collect();
            for j in 0..h {
                for i in 0..w {
                    let u = i.wrapping_sub(left) / k;
                    let v = j.wrapping_sub(bottom) / k;
                    let on = v < 7
                        && u % 6 < 5
                        && letters
                            .get(u / 6)
                            .is_some_and(|g| g[u % 6] & (1 << (6 - v)) != 0);
                    let c = if on { fg } else { bg };
                    let [_, r, g, b] = c.to_be_bytes();
                    let p = ((y + j) * 512 + x + i) * 4;
                    image[p..p + 4].copy_from_slice(&[r, g, b, 255]);
                }
            }
        };
    for (i, text) in PLATES.iter().enumerate() {
        let (fg, bg) = match i {
            19 => (0xdec67f, 0x0b1617),
            5..=11 => (0x1e272b, 0xdedcca),
            _ => (0xf0eee2, BLACK),
        };
        paint(i % 2 * 256, i / 2 * 20, 256, 20, text, 2, fg, bg);
    }
    for (i, kg) in levels.iter().enumerate() {
        let val = kg.round().clamp(0., 99999.) as u32;
        paint(
            i * 168,
            200,
            168,
            56,
            &format!("{val:04}"),
            5,
            0xf3bd60,
            0x0b1617,
        );
    }
    image
}

#[derive(Clone, Copy)]
struct Frame {
    origin: Point,
    axis: [Point; 3],
}
impl Frame {
    fn new(p: &Panel) -> Self {
        let n = p.normal();
        let right = match p.plane {
            Wing => sub(p.point(0., 1.), p.point(0., -1.)),
            Side(side) | Engine(_, side) => scale(sub(p.point(1., 0.), p.point(-1., 0.)), side),
            _ => sub(p.point(1., 0.), p.point(-1., 0.)),
        };
        let up = unit(cross(n, right));
        Self {
            origin: p.point(0., 0.),
            axis: [cross(up, n), up, n],
        }
    }
    fn rotate(self, [x, y, z]: Point) -> Point {
        add(
            scale(self.axis[0], x),
            add(scale(self.axis[1], y), scale(self.axis[2], z)),
        )
    }
    fn world(self, p: Point) -> Point {
        add(self.origin, scale(self.rotate(p), INCH))
    }
    fn inverse(self, p: Point) -> Point {
        self.axis.map(|v| dot(v, sub(p, self.origin)) / INCH)
    }
}
struct Rack<'a> {
    p: &'a Panel,
    frame: Frame,
    parts: BTreeMap<(&'static str, u32), Builder>,
}
impl Rack<'_> {
    fn item(&mut self, name: &'static str, color: u32) -> &mut Builder {
        self.parts.entry((name, color)).or_default()
    }
    fn m(&mut self, color: u32) -> &mut Builder {
        let name = match color {
            AL => "alloy",
            ALLOY => "cast",
            BLACK => "rubber",
            RUBBER => "seal",
            SS => "steel",
            PRIMER => "primer",
            SILICONE => "silicone",
            BRASS => "brass",
            RED => "red",
            BLUE => "blue",
            equipment::GREEN => "zinc",
            equipment::IVORY => "ivory",
            equipment::BROWN => "brown",
            equipment::OCHRE => "yellow",
            equipment::SEAL => "mastic",
            _ => "enamel",
        };
        self.item(name, color)
    }
    fn finish(self) -> Vec<Part> {
        self.parts
            .into_iter()
            .filter_map(|((suffix, c), b)| {
                let mut g = b.finish();
                if g.indices.is_empty() {
                    return None;
                }
                for v in &mut g.positions {
                    *v = self.frame.world(v.map(f64::from)).map(|x| x as f32);
                }
                for n in &mut g.normals {
                    *n = self.frame.rotate(n.map(f64::from)).map(|x| x as f32);
                }
                let (r, m) = match c {
                    SS => (0.26, 0.66),
                    0xb7a07b | 0xbdb39e | 0xb7b5a8 => (0.38, 0.51),
                    equipment::BROWN => (0.32, 0.24),
                    equipment::GREEN => (0.51, 0.19),
                    BRASS => (0.3, 0.61),
                    AL => (0.35, 0.48),
                    ALLOY => (0.5, 0.4),
                    RUBBER => (0.8, 0.02),
                    BLACK => (0.56, 0.13),
                    PRIMER => (0.61, 0.16),
                    SILICONE => (0.68, 0.06),
                    BLUE => (0.18, 0.22),
                    0x181e21 => (0.29, 0.29),
                    0x74815e => (0.43, 0.34),
                    0x889393 | 0xb9c1bf => (0.38, 0.31),
                    _ => (0.45, 0.08),
                };
                let name = if suffix == "enamel" || suffix == "back-stick" {
                    format!("{}/{}/{:x}", self.p.id, suffix, c)
                } else {
                    format!("{}/{}", self.p.id, suffix)
                };
                Some(Part::new(name, g, c).finish(r, m))
            })
            .collect()
    }
    fn label(&mut self, id: usize, [x, y, z]: Point, w: f64, h: f64) {
        let (cx, cy, dx, dy) = if id < 20 {
            let text = PLATES[id];
            (
                (id % 2 * 256 + 128) as f64,
                (id / 2 * 20 + 10) as f64,
                (text.len() * 6 + 5) as f64,
                9.,
            )
        } else {
            (((id - 20) * 168 + 84) as f64, 228., 80., 25.)
        };
        let corners = [[-1., -1.], [1., -1.], [1., 1.], [-1., 1.]];
        // These two belly stations are approached from starboard. Rotate
        // the printed plate in its own plane, leaving the actual ports fixed.
        let (dx, dy) = if matches!(id, 14 | 15) {
            (-dx, -dy)
        } else {
            (dx, dy)
        };
        self.item("stencil", 0xffffff).quad_uv(
            corners.map(|[u, v]| [x + u * w * 0.5, y + v * h * 0.5, z]),
            corners.map(|[u, v]| [(cx + dx * u) / 512., (cy + dy * v) / 256.]),
        );
    }
    fn ring(&mut self, [x, y, z]: Point, r: f64, t: f64, c: u32) {
        let path: Vec<_> = (0..=48)
            .map(|i| {
                let (s, k) = (i as f64 * TAU / 48.).sin_cos();
                [x + k * r, y + s * r, z]
            })
            .collect();
        self.m(c).tube(&path, t, 9)
    }
    fn nozzle(&mut self, [x, y, z]: Point, r: f64, flap: bool) {
        let at = |a: f64, d: f64, h: f64| [x + d * r * a.cos(), y + d * r * a.sin(), z + r * h];
        let profile = [
            [1.20, -1.04],
            [1.20, -0.89],
            [0.99, -0.77],
            [0.96, -0.27],
            [1.07, -0.21],
            [1.07, -0.04],
            [1., 0.],
            [0.82, 0.],
            [0.78, -0.09],
            [0.82, -0.16],
            [0.76, -0.28],
            [0.76, -0.96],
        ];
        for edge in profile.windows(2) {
            let [[ra, ha], [rb, hb]] = [edge[0], edge[1]];
            for i in 0..64 {
                let a = i as f64 * TAU / 64.;
                let b = a + TAU / 64.;
                self.m(AL)
                    .quad(at(a, ra, ha), at(b, ra, ha), at(b, rb, hb), at(a, rb, hb));
            }
        }
        self.ring(at(0., 0., -0.19), 0.8 * r, 0.054 * r, RUBBER);
        self.ring(at(0., 0., -0.8), r, 0.038 * r, SS);
        self.m(BLACK)
            .cylinder(at(0., 0., -1.08), at(0., 0., -0.86), 0.8 * r, 28);
        for i in 0..3 {
            let a = 0.12 + TAU * i as f64 / 3.;
            self.m(ALLOY)
                .cylinder(at(a, 0.94, -0.46), at(a, 1.25, -0.46), 0.18 * r, 8);
            self.m(SS)
                .cylinder(at(a, 1.22, -0.46), at(a, 1.29, -0.46), 0.13 * r, 6);
        }
        if flap {
            self.m(ALLOY)
                .cylinder(at(0., 0., -0.78), at(0., 0., -0.68), r * 0.72, 24);
            self.m(SS)
                .cylinder(at(0., -0.78, -0.56), at(0., 0.78, -0.56), r * 0.064, 12);
            let turns: Vec<_> = (0..=56)
                .map(|i| {
                    let (s, c) = (i as f64 * TAU / 8.).sin_cos();
                    [
                        x + r * (i as f64 / 98. - 0.28),
                        y + 0.112 * r * c,
                        z + r * (-0.56 + 0.112 * s),
                    ]
                })
                .collect();
            self.m(BLACK).tube(&turns, 0.029 * r, 5);
        } else {
            self.m(ALLOY)
                .frustum(at(0., 0., -0.86), at(0., 0., -0.65), 0.60 * r, 0.41 * r, 24);
            self.m(SS)
                .cylinder(at(0., 0., -0.66), at(0., 0., -0.60), 0.16 * r, 6);
        }
    }
    fn screws(&mut self, [x, y, z]: Point, w: f64, h: f64, r: f64) {
        for u in [-1., 1.] {
            for v in [-1., 1.] {
                let a = [x + w * u, y + h * v, z];
                self.m(BLACK).cylinder(a, add(a, [0., 0., r * 0.37]), r, 10);
                self.m(SS).cylinder(
                    add(a, [0., 0., r * 0.32]),
                    add(a, [0., 0., r * 0.54]),
                    r * 0.72,
                    6,
                );
            }
        }
    }
    fn tether(&mut self, p: Point, q: Point, slack: f64) {
        // Closely interlocked ovals. Align the long axis with the local
        // tangent rather than repeating a horizontal link on a diagonal.
        let curve = |t: f64| {
            add(
                add(p, scale(sub(q, p), t)),
                [0., -slack * 4. * t * (1. - t), 0.],
            )
        };
        let count = (geometry::length(sub(q, p)) / 0.184).ceil() as usize;
        for j in 0..count {
            let a = curve(j as f64 / count as f64);
            let b = curve((j + 1) as f64 / count as f64);
            let o = scale(add(a, b), 0.5);
            let d = sub(b, a);
            let tangent = unit(d);
            let lateral = unit(cross(tangent, [0., 0., 1.]));
            let minor = if j % 2 == 0 {
                lateral
            } else {
                cross(tangent, lateral)
            };
            let major = geometry::length(d) * 0.5 + 0.058;
            let path: Vec<_> = (0..=16)
                .map(|i| {
                    let (s, c) = (i as f64 * TAU / 16.).sin_cos();
                    add(o, add(scale(tangent, c * major), scale(minor, s * 0.091)))
                })
                .collect();
            self.m(SS).tube(&path, 0.022, 6);
        }
    }
}
pub fn socket(p: &Panel) -> Point {
    let origin = match p.id {
        "pressure-refuel" => [-7.2, 0., -0.38],
        "external-power" => [0., -0.71, -1.79],
        "potable-water" => [-3.7, 0.35, -0.86],
        "conditioned-air" => [0., 0., PCA_FACE],
        _ => [0.; 3],
    };
    Frame::new(p).world(origin)
}
fn gauge(i: usize) -> f64 {
    5.1 + (i as f64 - 1.) * 3.82
}
pub fn pilot(i: usize) -> Point {
    Frame::new(&PANELS[11]).world([gauge(i), 1.95, -3.44])
}
/// The lever pivots on a fixed bush. Only the blade and ball move.
pub fn switch_pose(index: usize, on: bool) -> Mat4 {
    if !on || index >= 3 {
        return IDENTITY;
    }
    let rack = Frame::new(&PANELS[11]);
    airframe::pivot(
        rack.world([gauge(index), -0.29, -3.66]),
        rack.axis[0],
        -2.0 * 0.39_f64.atan2(0.90),
        [0.; 3],
    )
}
fn power(g: &mut Rack) {
    g.m(AL).cuboid([0., 0., -3.6], [6.50, 7.80, 1.36]);
    g.screws([0., 0., -2.90], 3., 3.6, 0.14);
    g.m(RUBBER).cuboid([0., -0.71, -2.71], [5.4, 2.84, 0.37]);
    for (w, h, z, r, c) in [
        (2.54, 1.30, -2.43, 0.16, BLACK),
        (2.36, 1.12, -2.48, 0.095, ALLOY),
    ] {
        let p = [
            [w, h - 0.26, z],
            [w - 0.26, h, z],
            [-w + 0.26, h, z],
            [-w, h - 0.26, z],
            [-w, -h + 0.26, z],
            [-w + 0.26, -h, z],
            [w - 0.26, -h, z],
            [w, -h + 0.26, z],
            [w, h - 0.26, z],
        ];
        g.m(c).tube(&p.map(|v| add(v, [0., -0.71, 0.])), r, 8);
    }
    for row in [-1., 1.] {
        for (i, x) in [-1.38, 0., 1.51].into_iter().enumerate() {
            let ctrl = i == 2;
            let (y, r, h) = if ctrl {
                (-0.71 + 0.43 * row, 0.145, 0.43)
            } else {
                (-0.71 + 0.60 * row, 0.245, 0.75)
            };
            g.ring([x, y, -2.50], r + 0.07, 0.061, ALLOY);
            g.m(BRASS)
                .frustum([x, y, -2.56], [x, y, -2.56 + h], r, r * 0.91, 18);
            g.m(BRASS)
                .frustum([x, y, -2.56 + h], [x, y, -2.49 + h], r * 0.91, r * 0.73, 18);
        }
    }
    g.label(0, [0., 2.91, -2.90], 5.87, 0.79);
    g.label(3, [0., -2.79, -2.90], 4.93, 0.66);
    g.label(4, [0., -3.38, -2.90], 4.01, 0.43);
    for (i, x) in [-1.5, 1.5].into_iter().enumerate() {
        g.label(1 + i, [x, 2., -2.90], 2.76, 0.45);
        g.m(BLACK)
            .cylinder([x, 1.24, -2.92], [x, 1.24, -2.70], 0.46, 22);
        g.ring([x, 1.24, -2.69], 0.40, 0.066, SS);
        let (id, c) = if i == 0 {
            ("connected", 0xd3862e)
        } else {
            ("not-in-use", 0xf0ede2)
        };
        g.item(id, c)
            .ellipsoid([x, 1.24, -2.65], [0.32, 0.32, 0.19], 24);
    }
}
fn fuel(g: &mut Rack) {
    g.m(AL).cuboid([5.1, 0., -4.81], [13.55, 11.68, 1.39]);
    g.m(0xdedcca).cuboid([5.1, 0., -4.02], [13.20, 11.28, 0.23]);
    g.screws([5.1, 0., -3.89], 6.25, 5.22, 0.19);
    g.label(5, [5.1, 5., -3.89], 8.7, 0.86);
    for i in 0..3 {
        let x = gauge(i);
        g.m(ALLOY)
            .cylinder([x, 1.95, -3.93], [x, 1.95, -3.63], 0.54, 18);
        g.m(BLUE)
            .ellipsoid([x, 1.95, -3.62], [0.38, 0.38, 0.20], 28);
        g.ring([x, 1.95, -3.55], 0.47, 0.067, SS);
        g.label(9, [x, 3.31, -3.89], 3.49, 0.6);
        g.label(6 + i, [x, 1.01, -3.89], 3.22, 0.58);
        g.m(BLACK)
            .cylinder([x, -3.38, -3.93], [x, -3.38, -3.58], 1.56, 52);
        g.ring([x, -3.38, -3.56], 1.44, 0.07, ALLOY);
        g.m(RUBBER)
            .cylinder([x, -3.38, -3.6], [x, -3.38, -3.55], 1.31, 48);
        g.label(20 + i, [x, -3.29, -3.54], 2.35, 0.94);
        g.label(19, [x, -4.09, -3.54], 0.66, 0.35);
        g.label(10, [x, -1.53, -3.89], 2.41, 0.45);
        g.m(SS)
            .cylinder([x, -0.29, -3.96], [x, -0.29, -3.66], 0.383, 6);
        g.ring([x, -0.29, -3.65], 0.228, 0.051, ALLOY);
        let lever = g.item(["switch-0", "switch-1", "switch-2"][i], SS);
        lever.sphere([x, -0.29, -3.66], 0.19, 16);
        lever.frustum([x, -0.29, -3.68], [x, -0.68, -2.76], 0.155, 0.111, 12);
        lever.sphere([x, -0.68, -2.76], 0.158, 10);
        for s in [-1., 1.] {
            let xx = x + 0.55 * s;
            g.m(RED).tube(
                &[
                    [xx, -0.84, -3.94],
                    [xx, -0.76, -3.06],
                    [xx, 0.07, -3.06],
                    [xx, 0.16, -3.94],
                ],
                0.085,
                8,
            );
        }
    }
    g.m(SS)
        .frustum([11., -0.53, -3.95], [11., -0.3, -3.11], 0.17, 0.11, 10);
    g.label(11, [11., 0.4, -3.89], 1.22, 0.39);
    g.m(SILICONE)
        .cylinder([-7.2, 0., -5.63], [-7.2, 0., -3.88], 3.3, 32);
    g.m(ALLOY)
        .frustum([-7.2, 0., -4.25], [-7.2, 0., -3.5], 3.57, 3.0, 32);
    g.nozzle([-7.2, 0., -0.38], 3., false);
    g.label(12, [-7.2, 5.38, -5.35], 8.9, 1.03);
    g.label(13, [-7.2, 4.23, -5.35], 5.9, 0.86);
    g.m(BRASS)
        .cylinder([-2.56, -4.9, -5.56], [-2.56, -4.9, -4.2], 0.49, 14);
    g.m(BLACK)
        .cylinder([-2.56, -4.9, -4.2], [-2.56, -4.9, -4.1], 0.30, 14);
    for z in [-4.35, -4.06] {
        g.ring([-7.2, 0., z], 3.33, 0.11, SS);
    }
    g.tether([-9.18, -2.03, -2.34], [-6.1, -5.66, -2.25], 0.53);
    g.m(BLACK)
        .cylinder([-6.1, -6.5, -3.67], [-6.1, -6.5, -1.75], 0.89, 20);
    g.ring([-6.1, -6.5, -1.83], 0.91, 0.08, SS);
    for j in 0..3 {
        let y = 6.3 + j as f64 * 0.59;
        g.m(if j == 0 { AL } else { BLACK }).tube(
            &[
                [-11.7, y, -5.14],
                [-3., y, -4.81],
                [0.6, y, -4.83],
                [1.8, 5.7, -4.76],
            ],
            0.19,
            9,
        );
    }
}

fn pack(g: &mut Rack) {
    // Twin radiator cores, ram-air shrouds and barrel edges on the outboard frame.
    let side = g.p.u.signum();
    // Offset the exchanger pair inboard of the step at x=31.
    for y in [-7., 7.].map(|y| y - 2.93 * side) {
        g.m(ALLOY).cuboid([27., y, -10.75], [24.8, 12.4, 6.4]);
        g.m(BLACK).cuboid([27., y, -7.43], [24.1, 11.3, 0.26]);
        for j in 0..76 {
            g.m(AL)
                .cuboid([15.52 + j as f64 * 0.306, y, -7.12], [0.102, 10.95, 0.57]);
        }
        for i in [-1., 1.] {
            g.m(SS)
                .cuboid([27., y + i * 5.75, -7.3], [24.76, 0.47, 0.91]);
            g.m(ALLOY)
                .cuboid([27. + i * 11.92, y, -7.3], [0.67, 12., 0.99]);
        }
        g.m(AL)
            .frustum([38.9, y, -9.72], [41.8, y, -9.72], 5.31, 3.69, 18);
        g.screws([27., y, -6.8], 11.75, 5.71, 0.22);
    }
    for x in [-40., -14., 12., 40.] {
        g.m(PRIMER).cuboid([x, 0., -14.7], [1.65, 29., 2.57]);
        g.m(AL).cuboid([x, 0., -13.46], [2.15, 29., 0.41]);
    }
    let yc = 3.47 * side;
    for (x0, x1, r0, r1, c) in [
        (-39., -34., 2.26, 5.09, BLACK),
        (-34., -20., 5.09, 5.09, BLACK),
        (-20., -14., 5.09, 2.14, BLACK),
        (-14., -9., 2.14, 2.14, AL),
        (-9., -7.4, 3.2, 5.46, ALLOY),
        (-7.4, -2.1, 5.46, 4.8, AL),
        (-2.1, 3.2, 4.01, 4.01, ALLOY),
        (3.2, 6.4, 4.54, 5.65, AL),
        (6.4, 9., 5.65, 2., ALLOY),
        (9., 15., 2., 2., AL),
    ] {
        let shell = if c == BLACK {
            g.item("separator/anodized", 0x181e21)
        } else {
            g.m(c)
        };
        shell.frustum([x0, yc, -8.31], [x1, yc, -8.31], r0, r1, 42);
    }
    for (x, r) in [
        (-35., 4.78),
        (-31., 5.3),
        (-22., 5.29),
        (-18., 4.41),
        (-11., 2.29),
        (-7., 5.73),
        (-2., 4.96),
        (1., 4.18),
        (6.1, 5.73),
        (12., 2.23),
    ] {
        g.m(SS)
            .cylinder([x - 0.35, yc, -8.31], [x + 0.35, yc, -8.31], r, 42);
        g.m(ALLOY).cuboid([x, yc, -8.31 + r], [0.95, 1.83, 0.76]);
        g.m(SS).cylinder(
            [x, yc - 0.97, -7.98 + r],
            [x, yc + 0.91, -7.98 + r],
            0.18,
            6,
        );
    }
    g.label(17, [-26., yc, -3.12], 5.83, 1.12);
    // Curved scrolls on compressor and turbine. Keep the flanges clear of
    // the access leaf while connecting the inlet and outlet elbows.
    for (x, dir) in [(-5.7, -1.), (5.7, 1.)] {
        let turns: Vec<_> = (0..=18)
            .map(|i| {
                let a = i as f64 * 0.31;
                [
                    x,
                    yc + side * dir * (4.1 + 0.06 * i as f64) * a.cos(),
                    -8.22 + (4.1 + 0.06 * i as f64) * a.sin(),
                ]
            })
            .collect();
        g.m(AL).tube(&turns, 1.36, 20);
    }
    let y = -9. * side;
    g.m(AL).tube(
        &[
            [-42., y, -9.31],
            [-38., y, -5.31],
            [-31., y, -5.31],
            [-20., y, -5.31],
            [-8., y, -5.31],
            [3., y, -5.31],
            [6., y, -5.31],
            [8., y + side, -5.31],
            [10., y + 3. * side, -5.31],
            [12., -3. * side, -5.31],
            [15., -side, -5.31],
            [18., 0., -5.31],
            [40., 0., -5.31],
        ],
        1.79,
        24,
    );
    for (x, y) in [(-33., y), (-16., y), (-1., y), (24., 0.), (35., 0.)] {
        g.m(SILICONE)
            .cylinder([x - 1.51, y, -5.31], [x + 1.51, y, -5.31], 2.01, 28);
        for u in [x - 1.17, x + 1.17] {
            g.m(SS)
                .cylinder([u - 0.18, y, -5.31], [u + 0.18, y, -5.31], 2.12, 28);
        }
    }
    for i in 0..9 {
        let x = -11.4 + i as f64 * 0.46;
        g.m(if i % 2 == 0 { ALLOY } else { SS }).cylinder(
            [x, y, -5.31],
            [x + 0.19, y, -5.31],
            2.03,
            14,
        );
    }
    for x in [-24., 3.] {
        g.m(ALLOY)
            .cylinder([x, y, -5.31], [x, y + 4.97 * side, -5.31], 1.52, 12);
        g.m(BLACK)
            .cuboid([x, y + 4. * side, -4.23], [4.07, 3.95, 3.4]);
        g.m(AL).cylinder(
            [x, y + 4. * side, -2.55],
            [x, y + 4. * side, -2.12],
            1.67,
            16,
        );
        g.screws([x, y + 4. * side, -2.5], 1.61, 1.49, 0.16);
    }
    for j in 0..4 {
        let z = -7.24 + j as f64 * 0.85;
        let yy = side * (11.5 + j as f64 * 0.47);
        g.m([AL, BRASS, BLACK, SS][j]).tube(
            &[
                [-43., yy, -11.],
                [-37., yy, z],
                [8., yy, z],
                [11., yy, z - 1.],
                [14., yy, -9.],
                [14., yy, -13.],
            ],
            0.23,
            7,
        );
        for x in [-36., -18., 0.] {
            g.m(ALLOY)
                .cylinder([x - 0.31, yy, z], [x + 0.31, yy, z], 0.31, 8);
        }
    }
    g.m(BRASS).tube(
        &[
            [-32., yc, -5.82],
            [-32., -1.7 * side, -5.82],
            [-31., -2.36 * side, -8.96],
            [-27., -2.36 * side, -11.7],
        ],
        0.31,
        7,
    );
}
fn fluid(g: &mut Rack) {
    let water = g.p.id == "potable-water";
    let air = g.p.id == "pneumatic";
    let r = if air {
        1.5
    } else if water {
        0.91
    } else {
        2.
    };
    let x = if air {
        -1.4
    } else if water {
        -3.7
    } else {
        -5.2
    };
    let y = if water { 0.35 } else { 0. };
    let z = if water { -0.86 } else { -0.48 };
    g.m(ALLOY)
        .cylinder([x, y, -4.8], [x, y, z - r], r * 1.34, 24);
    g.nozzle([x, y, z], r, air);
    if !air {
        let u = if water { 0.07 } else { 1.4 };
        g.m(ALLOY)
            .cylinder([u, 0.35, -4.8], [u, 0.35, -2.], 1.28, 18);
        g.nozzle([u, 0.35, -1.11], 0.94, false);
        let xx = if water { 3.64 } else { 6.7 };
        g.m(ALLOY).cuboid([xx, 0.08, -3.67], [2.21, 3.83, 1.84]);
        g.m(AL).cylinder([xx, 0., -3.29], [xx, 0., -1.14], 0.25, 10);
        g.m(if water { BLUE } else { RED }).cylinder(
            [xx - 1.43, 0., -1.13],
            [xx + 1.43, 0., -1.13],
            0.283,
            13,
        );
        g.screws([xx, 0.08, -2.74], 0.87, 1.51, 0.14);
        g.tether(
            [x + r * 0.60, y - 0.75 * r, z - 0.62 * r],
            [u, -1.72, -1.91],
            0.88,
        );
        g.m(BLACK)
            .cylinder([u, -2.69, -3.21], [u, -2.69, -1.77], 1.02, 16);
        g.ring([u, -2.69, -1.82], 0.91, 0.088, SS);
        g.label(
            if water { 15 } else { 16 },
            [0., if water { 2.94 } else { 4.33 }, -4.24],
            if water { 7.4 } else { 12.3 },
            0.94,
        );
    } else {
        g.label(14, [3.8, 1.3, -4.18], 5.4, 0.96);
        g.m(SS)
            .cylinder([2.67, -0.65, -4.8], [2.67, -0.65, -2.], 0.43, 12);
        g.m(RED).cuboid([3.65, -0.65, -2.01], [2.75, 0.37, 0.49]);
    }
}
// The rolled lip is recessed from the skin. The apron connector seats here,
// not on the top of the closed lid. Dimensions follow the JS plenum profile.
const PCA_FACE: f64 = -1.47;
fn conditioned_air(g: &mut Rack) {
    let oval = |a: f64, [x, rx, ry, z]: [f64; 4]| {
        let (s, c) = a.sin_cos();
        [x + rx * c, ry * s, z]
    };
    let profile = |r: f64, z: f64| [0., 1.43 * r, 0.90 * r, z];
    let flange = [
        [0., 8.91, 6.42, -6.55],
        profile(4.21, -2.45),
        profile(4.53, -2.27),
        profile(4.65, -1.99),
        profile(4.60, -1.68),
        profile(4.31, PCA_FACE),
        profile(4.06, -1.49),
        profile(3.89, -1.68),
        profile(3.73, -2.73),
        profile(3.62, -3.16),
    ];
    let throat = |t: f64| {
        let mut p = profile(3.62 - 1.50 * t, -3.16 - 6.65 * t);
        p[0] = 3.25 * t * t;
        p
    };
    let theta = TAU / 48.;
    for k in 0..48 {
        let a = k as f64 * theta;
        let b = a + theta;
        let mut strip = |p, q, c| g.m(c).quad(oval(a, p), oval(b, p), oval(b, q), oval(a, q));
        for (i, pair) in flange.windows(2).enumerate() {
            strip(
                pair[0],
                pair[1],
                match i {
                    0 | 8 => AL,
                    6 => RUBBER,
                    _ => SS,
                },
            );
        }
        g.m(RUBBER)
            .triangle([3.25, 0., -9.81], oval(a, throat(1.)), oval(b, throat(1.)));
    }
    // Continuous normals around the ellipse and along the eccentric bend.
    // Share ring vertices so the taper does not read as a tiled surface.
    let wall = g.m(AL);
    for j in 0..=12 {
        let t = j as f64 / 12.;
        let section = throat(t);
        for k in 0..=48 {
            let a = k as f64 * theta;
            let (s, c) = a.sin_cos();
            let da = [-section[1] * s, section[2] * c, 0.];
            let dt = [6.5 * t - 1.50 * 1.43 * c, -1.50 * 0.90 * s, -6.65];
            let v = wall.vertex(oval(a, section), unit(cross(da, dt)), [k as f64 / 48., t]);
            if j > 0 && k > 0 {
                wall.face(v - 50, v - 49, v);
                wall.face(v - 50, v, v - 1);
            }
        }
    }
    for x in [-6.54, 6.54] {
        g.m(ALLOY).cuboid([x, 0., -2.21], [0.67, 2.23, 0.50]);
        g.m(SS)
            .cylinder([x, -0.65, -1.85], [x, 0.65, -1.85], 0.18, 12);
    }
    // Plate is mounted on the upper skirt, outside the mouth.
    g.m(BLACK).cuboid([0., 5.18, -4.62], [6.78, 0.86, 1.45]);
    g.label(18, [0., 5.18, -3.88], 6.70, 0.77);
}
/// Two independent toothed shutters. The central edges have complementary
/// height, with a small running clearance. Both reuse the current skin UV.
fn jaw(p: &Panel, aft: bool, inside: bool) -> MeshData {
    let sign = if aft { 1. } else { -1. };
    let outline = p.contour();
    let n = p.normal();
    let mut b = Builder::new();
    let boundary = |j: usize| {
        let y = p.h * (j as f64 / 28. - 0.5);
        let mut edge: f64 = 0.;
        for (a, c) in outline.iter().zip(outline.iter().cycle().skip(1)) {
            let d = c[1] - a[1];
            if d.abs() < 1e-9 {
                continue;
            }
            let t = (y - a[1]) / d;
            if (-1e-7..=1.0000001).contains(&t) {
                edge = edge.max(a[0] + t * (c[0] - a[0]));
            }
        }
        let tooth = if j.is_multiple_of(2) { -0.19 } else { 0.19 };
        let x = sign * 0.033 + tooth;
        (y, sign * edge, x)
    };
    let at = |i: usize, j: usize| {
        let (y, edge, x) = boundary(j);
        p.point(edge + (x - edge) * i as f64 / 6., y)
    };
    let back = |q: Point| sub(q, scale(n, 0.0057));
    for j in 0..28 {
        for i in 0..6 {
            let mut v = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
            if inside {
                if i == 5 {
                    b.quad(v[1], v[2], back(v[2]), back(v[1]));
                }
                if i == 0 {
                    b.quad(v[0], back(v[0]), back(v[3]), v[3]);
                }
                if j == 0 {
                    b.quad(v[0], v[1], back(v[1]), back(v[0]));
                }
                if j == 27 {
                    b.quad(v[2], v[3], back(v[3]), back(v[2]));
                }
                v = v.map(back);
            }
            if inside == aft {
                v.swap(1, 3);
            }
            b.quad_uv(
                v,
                v.map(|pt| {
                    let [x, y, _] = contracts::station(pt);
                    airframe::uv(x, y)
                }),
            );
        }
    }
    b.finish()
}
pub(super) fn shutters(p: &Panel, lids: &mut Vec<Part>, inside: bool) {
    for suffix in [false, true] {
        let name = match (suffix, inside) {
            (true, true) => "outflow-valve/aft-back",
            (true, false) => "outflow-valve/aft-lid",
            (false, true) => "outflow-valve/back",
            _ => p.id,
        };
        lids.push(
            Part::new(
                name,
                jaw(p, suffix, inside),
                if inside { AL } else { 0xf0f3f5 },
            )
            .finish(0.33, if inside { 0.55 } else { 0.05 }),
        );
    }
}
fn frame(g: &mut Rack) {
    let p = g.p;
    let id = p.id;
    let depth = match id {
        "112A" => 43.4,
        "117A" => 36.,
        "311BL" => 22.,
        "315A" => 30.,
        "brake-service" => 8.,
        _ if p.tank() => equipment::wing_depth(p),
        _ if p.engine() => {
            if id.ends_with("2AR") {
                3.8
            } else {
                5.5
            }
        }
        "pack-left" | "pack-right" => 16.5,
        "apu-inlet" => 22.,
        "outflow-valve" => 11.,
        "ram-air-left" | "ram-air-right" => 18.,
        "conditioned-air" => 10.2,
        "pressure-refuel" => 5.6,
        _ => 4.7,
    };
    let duct = matches!(
        id,
        "apu-inlet" | "outflow-valve" | "ram-air-left" | "ram-air-right"
    );
    let large = id.starts_with("pack-");
    let basis = g.frame;
    let xy = |x: f64, y: f64| basis.inverse(p.point(x, y));
    let outline = p.rim();
    let rim: Vec<_> = outline.iter().map(|&[x, y]| xy(x, y)).collect();
    let back = |v: Point| [v[0], v[1], -depth];
    let liner = |v: Point| sub(v, [0., 0., 0.28]);
    let oval = id == "conditioned-air";
    let paint = if duct {
        BLACK
    } else if oval {
        AL
    } else {
        PRIMER
    };
    let offset = if duct {
        0.064
    } else if large {
        0.105
    } else {
        0.076
    };
    for (&a, &b) in rim.iter().zip(rim.iter().cycle().skip(1)) {
        if id == "117A" && a[1].max(b[1]) < -p.h * 0.47 {
            // Provide a lateral pocket for the roller shoes and the plug.
            let at = |q: Point, d: f64, t: f64| {
                let (sn, cs) = (t * 0.053).sin_cos();
                [
                    q[0],
                    cs * q[1] - sn * (72. + d),
                    cs * (72. + d) + sn * q[1] - 72.,
                ]
            };
            let (lo, hi) = (-5.05, -11.);
            for d in [lo, hi] {
                for j in 0..11 {
                    let t = j as f64;
                    g.m(paint)
                        .quad(at(a, d, t), at(b, d, t), at(b, d, t + 1.), at(a, d, t + 1.));
                }
            }
            g.m(paint).quad(a, b, at(b, lo, 0.), at(a, lo, 0.));
            g.m(paint)
                .quad(at(a, hi, 0.), at(b, hi, 0.), back(b), back(a));
            g.m(paint).quad(
                at(a, hi, 11.),
                at(b, hi, 11.),
                at(b, lo, 11.),
                at(a, lo, 11.),
            );
        } else {
            g.m(paint).quad(a, b, back(b), back(a));
        }
        g.m(paint).triangle([0., 0., -depth], back(a), back(b));
    }
    if id != "outflow-valve" {
        let tint = match id {
            "apu-inlet" | "ram-air-left" | "ram-air-right" => 0x889393,
            "pressure-refuel" | "lavatory-service" => 0x989f64,
            "potable-water" => 0xb7ad83,
            "315A" | "112A" | "117A" | "311BL" => 0x9da566,
            _ if p.tank() => 0x999d70,
            _ => 0xb9c1bf,
        };
        let bld = g.item("back", tint);
        // Sample intermediate radii on the curved host. A single triangle
        // from the centre to the rim sinks through the ribs on a pack lid.
        let mut outer = rim.clone();
        let layers = if large || duct { 8 } else { 4 };
        for k in (1..layers).rev() {
            let t = k as f64 / layers as f64;
            let inner: Vec<_> = outline.iter().map(|&[x, y]| xy(t * x, t * y)).collect();
            for i in 0..outer.len() {
                let j = (i + 1) % outer.len();
                bld.quad(
                    liner(inner[i]),
                    liner(inner[j]),
                    liner(outer[j]),
                    liner(outer[i]),
                );
            }
            outer = inner;
        }
        for (&a, &b) in rim.iter().zip(rim.iter().cycle().skip(1)) {
            bld.quad(a, liner(a), liner(b), b);
        }
        for (&a, &b) in outer.iter().zip(outer.iter().cycle().skip(1)) {
            bld.triangle([0., 0., -0.28], liner(b), liner(a));
        }
    }
    let mut seal: Vec<_> = rim
        .iter()
        .map(|&v| [v[0] * 0.986, v[1] * 0.986, v[2] - 0.12])
        .collect();
    seal.push(seal[0]);
    g.m(if id == "outflow-valve" { RED } else { RUBBER })
        .tube(&seal, offset, 6);
    for v in seal.iter_mut() {
        v[2] -= 0.26;
    }
    g.m(AL).tube(&seal, offset * 0.63, 5);
    if !p.tank() && id != "117A" {
        fittings::leaf(g, &outline);
    }
}
pub(super) fn build(p: &Panel) -> Vec<Part> {
    let mut g = Rack {
        p,
        frame: Frame::new(p),
        parts: BTreeMap::new(),
    };
    frame(&mut g);
    match p.id {
        "pressure-refuel" => fuel(&mut g),
        "external-power" => power(&mut g),
        "pack-left" | "pack-right" => pack(&mut g),
        "pneumatic" | "potable-water" | "lavatory-service" => fluid(&mut g),
        "conditioned-air" => conditioned_air(&mut g),
        "apu-inlet" | "outflow-valve" | "ram-air-left" | "ram-air-right" => ducts::build(&mut g),
        _ => equipment::build(&mut g),
    }
    fittings::install(&mut g);
    let mut parts = g.finish();
    if p.id == "outflow-valve" {
        shutters(p, &mut parts, true);
    }
    parts
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn refuelling_toggle_rotates_around_the_bush_without_moving_the_board() {
        let f = Frame::new(&PANELS[11]);
        for i in 0..3 {
            let off = switch_pose(i, false);
            assert_eq!(off, IDENTITY);
            let on = switch_pose(i, true);
            let pivot = f.world([gauge(i), -0.29, -3.66]);
            let tip = f.world([gauge(i), -0.68, -2.76]);
            let end = f.world([gauge(i), 0.10, -2.76]);
            assert!(geometry::length(sub(contracts::transform(on, pivot), pivot)) < 1e-5);
            assert!(geometry::length(sub(contracts::transform(on, tip), end)) < 1e-5);
        }
    }

    #[test]
    fn leaf_hardware_uses_parent_transform_and_keeps_host_channels_separate() {
        for p in PANELS {
            let parts = p.interior();
            assert_eq!(
                parts
                    .iter()
                    .any(|part| part.id.ends_with("back-hinges/steel")),
                !p.tank() && p.id != "117A"
            );
            if p.id == "117A" {
                assert!(parts.iter().any(|part| part.id.ends_with("back-bearing")));
            }
            let mut ids = std::collections::BTreeSet::new();
            for part in parts {
                assert!(ids.insert(part.id.clone()), "duplicate id {}", part.id);
                let suffix = part.id.split_once('/').unwrap().1;
                for t in [0., 0.25, 0.5, 0.75, 1.] {
                    let m = p.pose_for(&part.id, t);
                    if suffix.starts_with("back") {
                        assert_eq!(m, p.pose(t));
                    } else if suffix.starts_with("aft-") {
                        assert_eq!(m, p.pose_for("outflow-valve/aft-lid", t));
                    } else if !matches!(suffix, "piston" | "actuator") {
                        assert_eq!(m, IDENTITY, "fixed equipment followed {}", part.id);
                    }
                }
            }
        }
    }
}
