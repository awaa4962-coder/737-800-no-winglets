//! Ground service access on the host skin. The door is the original material
//! patch, not an independent painted rectangle.
mod cut;
mod portals;
pub use portals::{engine_hatches, engine_index};
pub mod panel;
pub mod radar;
use contracts::{world, Mat4, MeshData, Part, Point, IDENTITY, INCH};
use geometry::{add, cross, scale, sub, unit, Builder};
use std::f64::consts::{FRAC_PI_2, TAU};
#[derive(Clone, Copy, PartialEq)]
enum Plane {
    Side(f64),
    Belly,
    Wing,
    Engine(contracts::Side, f64),
    Tank(usize, f64),
}
#[derive(Clone, Copy)]
pub struct Panel {
    pub id: &'static str,
    plane: Plane,
    x: f64,
    u: f64,
    w: f64,
    h: f64,
    turn: f64,
    hinge: u8,
}
const fn panel(
    id: &'static str,
    plane: Plane,
    at: [f64; 2],
    size: [f64; 2],
    turn: f64,
    hinge: u8,
) -> Panel {
    Panel {
        id,
        plane,
        x: at[0],
        u: at[1],
        w: size[0],
        h: size[1],
        turn,
        hinge,
    }
}
use Plane::*;
pub const PANELS: [Panel; 71] = [
    panel(
        "external-power",
        Side(-1.),
        [34., 795.],
        [7.4, 8.6],
        103.,
        0,
    ),
    panel("pack-left", Belly, [610., 35.], [88., 32.], 78., 1),
    panel("pack-right", Belly, [610., -35.], [88., 32.], 78., 0),
    panel("conditioned-air", Belly, [595., 0.], [18., 13.], 91., 1),
    panel("pneumatic", Belly, [548., -36.], [15.2, 8.1], 97., 2),
    panel("potable-water", Belly, [1133., -13.], [12.5, 8.8], 93., 0),
    panel("lavatory-service", Belly, [1068., 28.], [21., 12.], 97., 1),
    panel("apu-inlet", Side(-1.), [1231., 826.], [24.2, 16.2], -47., 3),
    panel(
        "outflow-valve",
        Side(-1.),
        [1185., 790.],
        [14., 7.6],
        -62.,
        2,
    ),
    panel("ram-air-left", Side(1.), [480.5, 758.], [27., 4.4], -32., 2),
    panel(
        "ram-air-right",
        Side(-1.),
        [480.5, 758.],
        [27., 4.4],
        -32.,
        2,
    ),
    panel("pressure-refuel", Wing, [687., -303.], [18., 26.], 104., 2),
    panel("112A", Belly, [4., 0.], [24., 20.], -90., 3),
    panel("117A", Belly, [156., 0.], [34., 28.], 0., 1),
    panel("311BL", Side(1.), [1227., 818.], [24., 23.], 107., 1),
    panel("315A", Belly, [1323., 0.], [71., 38.], 98., 1),
    panel("brake-service", Belly, [753., -34.], [16., 12.], 94., 2),
    panel(
        "412AR",
        Engine(contracts::Side::Left, -1.),
        [488., 12.0],
        [6.5, 7.2],
        104.,
        2,
    ),
    panel(
        "413AL",
        Engine(contracts::Side::Left, 1.),
        [501., -18.0],
        [10.0, 11.0],
        104.,
        1,
    ),
    panel(
        "413BL",
        Engine(contracts::Side::Left, 1.),
        [524., -28.0],
        [9.0, 11.0],
        104.,
        1,
    ),
    panel(
        "414AR",
        Engine(contracts::Side::Left, -1.),
        [520., -6.5],
        [9.0, 10.2],
        104.,
        2,
    ),
    panel(
        "422AR",
        Engine(contracts::Side::Right, -1.),
        [488., 12.0],
        [6.5, 7.2],
        104.,
        2,
    ),
    panel(
        "423AL",
        Engine(contracts::Side::Right, 1.),
        [501., -18.0],
        [10.0, 11.0],
        104.,
        1,
    ),
    panel(
        "423BL",
        Engine(contracts::Side::Right, 1.),
        [524., -28.0],
        [9.0, 11.0],
        104.,
        1,
    ),
    panel(
        "424AR",
        Engine(contracts::Side::Right, -1.),
        [520., -6.5],
        [9.0, 10.2],
        104.,
        2,
    ),
    tank("531AB", 0, 1.),
    tank("531BB", 1, 1.),
    tank("532AB", 2, 1.),
    tank("532BB", 3, 1.),
    tank("532CB", 4, 1.),
    tank("532DB", 5, 1.),
    tank("532EB", 6, 1.),
    tank("532FB", 7, 1.),
    tank("532GB", 8, 1.),
    tank("532HB", 9, 1.),
    tank("532JB", 10, 1.),
    tank("532KB", 11, 1.),
    tank("532LB", 12, 1.),
    tank("532MB", 13, 1.),
    tank("532NB", 14, 1.),
    tank("532PB", 15, 1.),
    tank("532QB", 16, 1.),
    tank("532RB", 17, 1.),
    tank("533AB", 18, 1.),
    tank("533BB", 19, 1.),
    tank("533CB", 20, 1.),
    tank("534AB", 21, 1.),
    tank("534BB", 22, 1.),
    tank("631AB", 0, -1.),
    tank("631BB", 1, -1.),
    tank("632AB", 2, -1.),
    tank("632BB", 3, -1.),
    tank("632CB", 4, -1.),
    tank("632DB", 5, -1.),
    tank("632EB", 6, -1.),
    tank("632FB", 7, -1.),
    tank("632GB", 8, -1.),
    tank("632HB", 9, -1.),
    tank("632JB", 10, -1.),
    tank("632KB", 11, -1.),
    tank("632LB", 12, -1.),
    tank("632MB", 13, -1.),
    tank("632NB", 14, -1.),
    tank("632PB", 15, -1.),
    tank("632QB", 16, -1.),
    tank("632RB", 17, -1.),
    tank("633AB", 18, -1.),
    tank("633BB", 19, -1.),
    tank("633CB", 20, -1.),
    tank("634AB", 21, -1.),
    tank("634BB", 22, -1.),
];
const fn tank(id: &'static str, i: usize, hand: f64) -> Panel {
    let dim = if i >= 21 {
        [8., 12.]
    } else if i == 19 {
        [20., 13.]
    } else {
        [if i < 13 { 10. } else { 8. }, 18.]
    };
    panel(id, Tank(i, hand), [0., 0.], dim, 0., 0)
}
pub fn part_index(id: &str) -> Option<usize> {
    let base = id.split_once('/').map_or(id, |v| v.0);
    let range = match base.as_bytes().first()? {
        b'5' => 25..48,
        b'6' => 48..71,
        b'4' => 17..25,
        b'1' | b'3' => 12..16,
        b'b' if base == "brake-service" => 16..17,
        b'e' | b'p' | b'a' | b'r' | b'o' | b'c' | b'l' | b'g' | b'w' | b'h' => 0..12,
        _ => return None,
    };
    range.into_iter().find(|&i| PANELS[i].id == base)
}
pub fn action(i: usize) -> u32 {
    if i < 12 {
        70 + i as u32
    } else {
        389 + i as u32
    }
}
pub fn index(a: u32) -> usize {
    if a < 401 {
        a as usize - 70
    } else {
        a as usize - 389
    }
}
impl Panel {
    pub fn engine(&self) -> bool {
        matches!(self.plane, Engine(..))
    }
    pub fn tank(&self) -> bool {
        matches!(self.plane, Tank(..))
    }
    pub fn lateral(&self) -> f64 {
        match self.plane {
            Tank(_, s) => s,
            _ => 0.,
        }
    }

    pub fn point(&self, du: f64, dv: f64) -> Point {
        let (x, u) = (self.x + du, self.u + dv);
        match self.plane {
            Side(sign) => airframe::skin(x, u, sign),
            Belly => {
                let mut a = airframe::belly(x, u);
                if self.id == "brake-service" {
                    a[1] = (airframe::well_fairing(x, contracts::station(a)[1], u)
                        - contracts::DATUM[1])
                        * INCH;
                }
                a
            }
            Engine(side, lat) => {
                let (mut l, mut h) = (-1.23, 1.23);
                let at = |a| {
                    powerplant::outer(
                        side,
                        x,
                        if lat > 0. {
                            a
                        } else {
                            std::f64::consts::PI - a
                        },
                    )
                };
                for _ in 0..22 {
                    let m = (l + h) * 0.5;
                    if at(m)[1] < u * INCH {
                        l = m;
                    } else {
                        h = m;
                    }
                }
                side.install(at((h + l) * 0.5))
            }
            Tank(i, s) => {
                let [cx, z, _, _] = airframe::engravings::tank_station(i);
                let z = z + s * dv;
                let a = airframe::wing_point(z, 0., s, false)[0];
                let b = airframe::wing_point(z, 1., s, false)[0];
                airframe::wing_point(z, ((cx + du - 708.5) * INCH - a) / (b - a), s, false)
            }
            Wing => {
                let (mut a, mut b) = (0., 1.);
                for _ in 0..20 {
                    let m = (a + b) * 0.5;
                    if airframe::wing_point(u.abs(), m, -1., false)[0] < world([x, 0., 0.])[0] {
                        a = m;
                    } else {
                        b = m;
                    }
                }
                airframe::wing_point(u.abs(), (a + b) * 0.5, -1., false)
            }
        }
    }
    fn normal(&self) -> Point {
        let a = sub(self.point(0.2, 0.), self.point(-0.2, 0.));
        let b = sub(self.point(0., 0.2), self.point(0., -0.2));
        scale(
            unit(cross(a, b)),
            match self.plane {
                Side(s) | Engine(_, s) => s,
                _ => 1.,
            },
        )
    }
    pub fn focus(&self) -> (Point, f32, f32, f32) {
        let p = self.point(0., 0.);
        let r = (self.w.max(self.h) * INCH * 2.3).max(0.78) as f32;
        match self.plane {
            Engine(_, lat) => (
                p,
                r * if self.id.ends_with("4AR") { 0.95 } else { 1.16 },
                if lat > 0. { -0.22 } else { 3.37 },
                (self.u / 45.) as f32,
            ),
            Tank(_, s) => (
                add(p, [self.w * INCH * 0.47, -0.055, 0.]),
                r * 1.78,
                if s > 0. { 0.08 } else { 3.06 },
                -1.43,
            ),
            Belly if self.id == "315A" => (p, r * 1.26, 0.14, -1.04),
            Belly if self.id == "112A" => (p, r * 1.04, 0.05, -1.495),
            Belly if self.id == "117A" => (p, r * 1.1, 0.24, -1.19),
            Belly if self.id == "brake-service" => (p, r * 1.1, 0.08, -1.49),
            Wing => (p, r * 1.08, -std::f32::consts::FRAC_PI_2, -1.406),
            Side(_) if self.id == "apu-inlet" => (p, r * 1.13, 2.59, 0.035),
            Side(_) if self.id == "outflow-valve" => (p, r * 1.071, 3.17, -0.18),
            Side(s) if self.id.starts_with("ram-air") => {
                (p, r * 0.92, if s > 0. { -0.045 } else { 3.187 }, -0.805)
            }
            Side(s) => (p, r, if s > 0. { -0.28 } else { 3.35 }, -0.1),
            _ => (
                p,
                r,
                if self.id == "conditioned-air" {
                    0.
                } else if self.u > 0. {
                    -0.4
                } else {
                    3.5
                },
                -((p[1] as f32 - 0.14) / r).clamp(0.15, 0.975).asin(),
            ),
        }
    }
    pub fn contour(&self) -> Vec<[f64; 2]> {
        let mut result = Vec::new();
        if self.id.starts_with("pack-") {
            let s = self.u.signum();
            let mut corners = vec![
                [-44., -16. * s],
                [44., -16. * s],
                [44., 9. * s],
                [31., 9. * s],
                [31., 15.5 * s],
                [-44., 15.5 * s],
            ];
            if s < 0. {
                corners.reverse();
            }
            return corners;
        }
        if self.tank() {
            return (0..24)
                .map(|i| {
                    let a = i as f64 * TAU / 24.;
                    let e = if self.w > self.h { 0.58 } else { 0.79 };
                    [
                        self.w * 0.5 * a.cos().abs().powf(e) * a.cos().signum(),
                        self.h * 0.5 * a.sin().abs().powf(e) * a.sin().signum(),
                    ]
                })
                .collect();
        }
        if self.id == "conditioned-air" {
            return (0..24)
                .map(|i| {
                    let a = i as f64 * TAU / 24.;
                    [9. * a.cos(), 6.5 * a.sin()]
                })
                .collect();
        }
        let r = (self.w.min(self.h) * 0.12).min(1.3);
        for i in 0..4 {
            for j in 0..=3 {
                let a = (i as f64 + j as f64 / 3.) * FRAC_PI_2;
                result.push([
                    (self.w * 0.5 - r) * if i == 0 || i == 3 { 1. } else { -1. } + r * a.cos(),
                    (self.h * 0.5 - r) * if i < 2 { 1. } else { -1. } + r * a.sin(),
                ]);
            }
        }
        result
    }
    /// The clip is planar, but the seal and the lip need samples along
    /// every long edge to follow the host curvature.
    fn rim(&self) -> Vec<[f64; 2]> {
        let outline = self.contour();
        let mut rim = Vec::new();
        for (&a, &b) in outline.iter().zip(outline.iter().cycle().skip(1)) {
            let count = ((b[0] - a[0]).hypot(b[1] - a[1]) / 3.).ceil().max(1.) as usize;
            for j in 0..count {
                let t = j as f64 / count as f64;
                rim.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
            }
        }
        rim
    }
    pub fn pose(&self, progress: f64) -> Mat4 {
        if progress <= 0. {
            return IDENTITY;
        }
        let ease = |a: f64, b: f64| {
            let t = ((progress - a) / (b - a)).clamp(0., 1.);
            t * t * (3. - 2. * t)
        };
        if self.id == "117A" {
            // Lift onto the internal rails, then follow the cross-section
            // around the lower lobe. A straight slide breaks through the skin.
            let lift = contracts::translation([0., 6.6 * INCH * ease(0., 0.26), 0.]);
            let bend = airframe::pivot(
                add(self.point(0., 0.), [0., 72. * INCH, 0.]),
                [1., 0., 0.],
                0.50 * ease(0.26, 1.),
                [0.; 3],
            );
            return contracts::multiply(bend, lift);
        }
        if let Tank(i, s) = self.plane {
            // Release the external clamp plate and move it clear for inspection.
            let pull = if airframe::engravings::has_stick(i) {
                panel::removal_depth(self)
            } else {
                3.9
            };
            return contracts::translation([
                INCH * (self.w + 1.) * ease(0.43, 1.),
                -INCH * pull * ease(0., 0.43),
                s * INCH * 0.5 * ease(0.43, 1.),
            ]);
        }
        let (x, y, dx, dy) = match self.hinge {
            0 => (0., self.h / 2., 1., 0.),
            1 => (0., -self.h / 2., 1., 0.),
            2 => (-self.w / 2., 0., 0., 1.),
            _ => (self.w / 2., 0., 0., 1.),
        };
        let a = self.point(x, y);
        let axis = sub(self.point(x + dx, y + dy), a);
        let direction =
            geometry::dot(cross(axis, sub(self.point(0., 0.), a)), self.normal()).signum();
        airframe::pivot(
            a,
            axis,
            direction * self.turn.to_radians() * progress,
            [0.; 3],
        )
    }
    pub fn pose_for(&self, id: &str, t: f64) -> Mat4 {
        let suffix = id.split_once('/').map(|(_, s)| s).unwrap_or("");
        if matches!(suffix, "actuator" | "piston") {
            panel::actuator_pose(self, suffix == "piston", t)
        } else if self.id == "outflow-valve" && suffix.starts_with("aft-") {
            Self {
                hinge: 3,
                turn: 48.,
                ..*self
            }
            .pose(t)
        } else if id == self.id
            || suffix == "etch"
            || suffix == "port-lid"
            || suffix == "back"
            || suffix.starts_with("back-")
        {
            self.pose(t)
        } else {
            IDENTITY
        }
    }
    pub fn interior(&self) -> Vec<Part> {
        panel::build(self)
    }
}
// These two aft pressure relief ports and the oil-cooler outlet are
// fixed openings. Do not attach their rims to the moving outflow shutters.
const VENTS: [[f64; 4]; 3] = [
    [1184., 798.8, 7.4, 2.9],
    [1186., 783.1, 6.1, 1.4],
    [1350., 849., 14.2, 6.8],
];

fn fixed_vents(parts: &mut Vec<Part>, dark: &mut Builder) {
    let mut metal = Builder::new();
    let Some(host) = parts.iter_mut().find(|p| p.id == "body/r") else {
        return;
    };
    for [x, y, w, h] in VENTS {
        let p = panel("vent", Side(-1.), [x, y], [w, h], 0., 0);
        let r = h * 0.43;
        let edge: Vec<_> = (0..20)
            .map(|i| {
                let q = i / 5;
                let t = (q as f64 + (i % 5) as f64 / 4.) * FRAC_PI_2;
                [
                    (w * 0.5 - r) * if q == 0 || q == 3 { 1. } else { -1. } + r * t.cos(),
                    (h * 0.5 - r) * if q < 2 { 1. } else { -1. } + r * t.sin(),
                ]
            })
            .collect();
        let clip: Vec<_> = edge
            .iter()
            .map(|&[u, v]| {
                let pt = p.point(u, v);
                [pt[0] as f32, pt[1] as f32]
            })
            .collect();
        let mut removed = MeshData::default();
        cut::split(&mut host.mesh, &mut removed, 1, &clip, |_| true);
        let normal = p.normal();
        let at = |u, v, z: f64| add(p.point(u, v), scale(normal, z * INCH));
        let point = |i: usize, f: f64, z| {
            let [u, v] = edge[i % 20];
            at(u * f, v * f, z)
        };
        for i in 0..20 {
            let j = i + 1;
            // Return the outer lip into the host aperture. The inner wall
            // and the blind rear face must both face the observer.
            for (a, b) in [((1.08, -0.43), (1.08, 0.13)), ((1.08, 0.13), (0.88, 0.13))] {
                metal.quad(
                    point(i, a.0, a.1),
                    point(i, b.0, b.1),
                    point(j, b.0, b.1),
                    point(j, a.0, a.1),
                );
            }
            dark.quad(
                point(i, 0.88, 0.13),
                point(i, 0.77, -1.72),
                point(j, 0.77, -1.72),
                point(j, 0.88, 0.13),
            );
            dark.triangle(
                at(0., 0., -1.72),
                point(j, 0.77, -1.72),
                point(i, 0.77, -1.72),
            );
        }
        if x == 1350. {
            for j in -3i32..=3 {
                let a = j as f64 * 0.67;
                let b = if j.abs() == 3 { 3.95 } else { 4.85 };
                let q = [
                    at(-b, a - 0.19, -0.17),
                    at(-b, a + 0.19, -0.78),
                    at(b, a + 0.19, -0.78),
                    at(b, a - 0.19, -0.17),
                ];
                metal.quad(q[0], q[1], q[2], q[3]);
                metal.quad(q[3], q[2], q[1], q[0]);
            }
        } else {
            let axis = |d| at(w * 0.155, 0., d);
            metal.frustum(
                axis(-1.75),
                axis(-0.53),
                h * 0.26 * INCH,
                h * 0.23 * INCH,
                16,
            );
            dark.cylinder(axis(-0.55), axis(-0.5), h * 0.14 * INCH, 16);
        }
    }
    parts.push(Part::new("aft-vent-frames", metal.finish(), 0x979d9b).finish(0.37, 0.55));
}

pub fn cut_host(parts: &mut Vec<Part>) {
    let mut lids = Vec::new();
    let mut seals = Builder::new();
    for panel in PANELS {
        if panel.engine() {
            continue;
        }
        let ring = panel.contour();
        let perimeter: Vec<_> = ring.iter().map(|&[x, y]| panel.point(x, y)).collect();
        let axis = if matches!(panel.plane, Side(_)) { 1 } else { 2 };
        let mask: Vec<_> = perimeter
            .iter()
            .map(|p| [p[0] as f32, p[axis] as f32])
            .collect();
        // cut::split clips convex polygons. Split the stepped pack hatch
        // along its re-entrant corner and preserve the aft fixed strip.
        let masks = if panel.id.starts_with("pack-") {
            let rect = |a, b, z: f64| {
                let v = -16. * panel.u.signum();
                let u = z * panel.u.signum();
                [[a, v.min(u)], [b, v.min(u)], [b, v.max(u)], [a, v.max(u)]]
                    .map(|[x, y]| {
                        let p = panel.point(x, y);
                        [p[0] as f32, p[2] as f32]
                    })
                    .to_vec()
            };
            vec![rect(-44., 31., 15.5), rect(31., 44., 9.)]
        } else {
            vec![mask]
        };
        let mut lid = MeshData::default();
        let mut port = MeshData::default();
        for part in &mut *parts {
            let match_host = match panel.plane {
                Tank(_, s) => part.id == if s > 0. { "wing/l" } else { "wing/r" },
                Engine(..) => false,
                Wing => part.id == "wing/r",
                Side(s) => part.id == if s > 0. { "body/l" } else { "body/r" },
                Belly => part.id.starts_with("body/"),
            };
            if !match_host {
                continue;
            }
            let y = panel.point(0., 0.)[1] as f32;
            let target = if panel.plane == Belly && panel.u == 0. && part.id == "body/l" {
                &mut port
            } else {
                &mut lid
            };
            for m in &masks {
                cut::split_face(&mut part.mesh, target, axis, m, |v, n| match panel.plane {
                    Wing => v[1] < y + 0.11,
                    Tank(_, _) => n[1] < -0.60,
                    Belly => v[1] < y + 0.46,
                    _ => true,
                });
            }
        }
        if !port.indices.is_empty() {
            lids.push(
                Part::new(format!("{}/port-lid", panel.id), port, 0xf0f3f5).finish(0.33, 0.05),
            );
        }
        if !lid.indices.is_empty() {
            let paint = if panel.plane == Wing || panel.tank() {
                0xc9ced3
            } else {
                0xf0f3f5
            };
            if panel.id == "outflow-valve" {
                panel::shutters(&panel, &mut lids, false);
            } else {
                lids.push(Part::new(panel.id, lid, paint).finish(
                    if panel.plane == Wing || panel.tank() {
                        0.39
                    } else {
                        0.33
                    },
                    if panel.plane == Wing || panel.tank() {
                        0.08
                    } else {
                        0.05
                    },
                ));
            }
            let mut path: Vec<_> = panel
                .rim()
                .into_iter()
                .map(|[x, y]| panel.point(x, y))
                .collect();
            path.push(path[0]);
            seals.tube(&path, 0.003, 5);
        }
    }
    portals::wing_marks(parts);
    fixed_vents(parts, &mut seals);
    parts.append(&mut lids);
    parts.push(Part::new("service-seals", seals.finish(), 0x4b5356));
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pack_liners_follow_the_belly_and_latches_clear_the_skin() {
        for p in PANELS.iter().filter(|p| p.id.starts_with("pack-")) {
            let gap = |v: Point| {
                let [x, _, z] = contracts::station(v);
                (v[1] - p.point(x - p.x, z - p.u)[1]) / INCH
            };
            let thickness = scale(p.normal(), 0.28 * INCH);
            for part in p.interior() {
                let m = part.mesh;
                if part.id.ends_with("/back") {
                    for tri in m.indices.as_chunks::<3>().0 {
                        let [a, b, c] = tri.map(|k| m.positions[k as usize].map(f64::from));
                        let centre = scale(add(add(a, b), c), 1. / 3.);
                        assert!(gap(add(centre, thickness)) < 0.08, "{} {centre:?}", part.id);
                    }
                } else if part.id.contains("/back-") {
                    for v in m.positions {
                        assert!(gap(v.map(f64::from)) > 0.05, "{} {v:?}", part.id);
                    }
                }
            }
        }
    }

    #[test]
    fn pressure_outlets_are_open_through_the_skin() {
        let mut parts = airframe::build(&[]);
        cut_host(&mut parts);
        let mesh = &parts.iter().find(|p| p.id == "body/r").unwrap().mesh;
        let rims = &parts
            .iter()
            .find(|p| p.id == "aft-vent-frames")
            .unwrap()
            .mesh;
        rims.validate().unwrap();
        for [x, y, w, h] in VENTS {
            let (a, b) = (world([x, y, 0.])[0] as f32, world([x, y, 0.])[1] as f32);
            for f in mesh.indices.as_chunks::<3>().0 {
                let area = |i: usize, j: usize| {
                    let l = mesh.positions[f[i] as usize];
                    let r = mesh.positions[f[j] as usize];
                    (l[0] - a) * (r[1] - b) - (l[1] - b) * (r[0] - a)
                };
                let u = [area(0, 1), area(1, 2), area(2, 0)];
                if u.iter().all(|v| v.abs() < 1e-9) {
                    continue;
                }
                assert!(
                    u.iter().any(|v| *v < 0.) && u.iter().any(|v| *v > 0.),
                    "filled vent at {x}"
                );
            }
            assert!(rims.positions.iter().any(|p| {
                let p = contracts::station(p.map(f64::from));
                (p[0] - x).abs() < w * 0.6 && (p[1] - y).abs() < h * 0.6 && p[2] < 0.
            }));
        }
    }

    #[test]
    fn curved_hatch_sides_and_step_remain_on_their_own_chart() {
        let mut p = airframe::build(&[]);
        cut_host(&mut p);
        let pts = |id: &str| &p.iter().find(|a| a.id == id).unwrap().mesh.positions;
        let panel = PANELS.iter().find(|a| a.id == "conditioned-air").unwrap();
        for (id, s) in [("conditioned-air", -1.), ("conditioned-air/port-lid", 1.)] {
            assert!(pts(id).iter().all(|v| v[2] * s >= -0.00001));
            assert_eq!(panel.pose_for(id, 0.72), panel.pose(0.72));
        }
        for id in ["pack-left", "pack-right"] {
            for &xyz in pts(id) {
                let [x, _, z] = contracts::station(xyz.map(f64::from));
                assert!(x <= 641.001 || z.abs() <= 44.001, "{id} {x} {z}");
            }
        }
    }

    #[test]
    fn pca_connector_seats_on_recessed_lip_without_primer_across_throat() {
        let hatch = PANELS.iter().find(|p| p.id == "conditioned-air").unwrap();
        let origin = hatch.point(0., 0.);
        let normal = hatch.normal();
        let inset = |v| geometry::dot(sub(origin, v), normal) / INCH;
        let socket = inset(panel::socket(hatch));
        assert!((socket - 1.47).abs() < 0.001);
        let interior = hatch.interior();
        assert!(!interior.iter().any(|p| p.id == "conditioned-air/primer"));
        let steel = interior
            .iter()
            .find(|p| p.id == "conditioned-air/steel")
            .unwrap();
        let ring = steel
            .mesh
            .positions
            .iter()
            .filter(|v| (inset(v.map(f64::from)) - socket).abs() < 0.002)
            .count();
        assert!(ring >= 48);
        assert!(interior.iter().any(|p| p.id == "conditioned-air/stencil"));
    }

    #[test]
    fn host_and_hinges() {
        let mut p = airframe::build(&[]);
        cut_host(&mut p);
        for panel in PANELS {
            if panel.engine() {
                continue;
            }
            let lid = p
                .iter()
                .find(|q| q.id == panel.id)
                .unwrap_or_else(|| panic!("missing {}", panel.id));
            lid.mesh.validate().unwrap();
            assert_eq!(panel.pose(0.), IDENTITY);
            let origin = panel.point(0., 0.);
            let moved = contracts::transform(panel.pose(1.), origin);
            assert!(geometry::length(sub(moved, origin)) > 0.01, "{}", panel.id);
            for item in panel.interior() {
                item.mesh.validate().unwrap();
            }
        }
    }
}
