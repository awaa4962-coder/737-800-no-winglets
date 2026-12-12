//! Ground service access on the host skin. The door is the original material
//! patch, not an independent painted rectangle.
mod cut;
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
pub const PANELS: [Panel; 12] = [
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
];
impl Panel {
    pub fn point(&self, du: f64, dv: f64) -> Point {
        let (x, u) = (self.x + du, self.u + dv);
        match self.plane {
            Side(sign) => airframe::skin(x, u, sign),
            Belly => {
                let (lo, hi) = airframe::height(x as f32);
                let (mut a, mut b) = (lo as f64, 0.5 * (lo as f64 + hi as f64));
                for _ in 0..24 {
                    let m = (a + b) * 0.5;
                    if airframe::skin(x, m, 1.)[2] < u.abs() * INCH {
                        a = m;
                    } else {
                        b = m;
                    }
                }
                world([x, (a + b) * 0.5, u])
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
                Side(s) => s,
                _ => 1.,
            },
        )
    }
    pub fn focus(&self) -> (Point, f32, f32, f32) {
        let p = self.point(0., 0.);
        let r = (self.w.max(self.h) * INCH * 2.3).max(0.78) as f32;
        match self.plane {
            Wing => (p, r * 1.08, -std::f32::consts::FRAC_PI_2, -1.406),
            Side(s) => (p, r, if s > 0. { -0.28 } else { 3.35 }, -0.1),
            _ => (
                p,
                r,
                if self.u > 0. { -0.4 } else { 3.5 },
                -((p[1] as f32 - 0.14) / r).clamp(0.15, 0.975).asin(),
            ),
        }
    }
    pub fn contour(&self) -> Vec<[f64; 2]> {
        let mut result = Vec::new();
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
    pub fn pose(&self, progress: f64) -> Mat4 {
        if progress <= 0. {
            return IDENTITY;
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
        if self.id == "outflow-valve" && suffix.starts_with("aft-") {
            Self {
                hinge: 3,
                turn: 48.,
                ..*self
            }
            .pose(t)
        } else if id == self.id || suffix == "back" || suffix.starts_with("back-") {
            self.pose(t)
        } else {
            IDENTITY
        }
    }
    pub fn interior(&self) -> Vec<Part> {
        panel::build(self)
    }
}
pub fn cut_host(parts: &mut Vec<Part>) {
    let mut lids = Vec::new();
    let mut seals = Builder::new();
    for panel in PANELS {
        let ring = panel.contour();
        let perimeter: Vec<_> = ring.iter().map(|&[x, y]| panel.point(x, y)).collect();
        let axis = if matches!(panel.plane, Side(_)) { 1 } else { 2 };
        let mask: Vec<_> = perimeter
            .iter()
            .map(|p| [p[0] as f32, p[axis] as f32])
            .collect();
        let mut lid = MeshData::default();
        for part in &mut *parts {
            let match_host = match panel.plane {
                Wing => part.id == "wing/r",
                Side(s) => part.id == if s > 0. { "body/l" } else { "body/r" },
                Belly => part.id.starts_with("body/"),
            };
            if !match_host {
                continue;
            }
            let y = panel.point(0., 0.)[1] as f32;
            cut::split(&mut part.mesh, &mut lid, axis, &mask, |v| {
                match panel.plane {
                    Wing => v[1] < y + 0.11,
                    Belly => v[1] < 3.1,
                    _ => true,
                }
            });
        }
        if !lid.indices.is_empty() {
            let paint = if panel.plane == Wing {
                0xc9ced3
            } else {
                0xf0f3f5
            };
            if panel.id == "outflow-valve" {
                panel::shutters(&panel, &mut lids, false);
            } else {
                lids.push(Part::new(panel.id, lid, paint).finish(
                    if panel.plane == Wing { 0.39 } else { 0.33 },
                    if panel.plane == Wing { 0.08 } else { 0.05 },
                ));
            }
            let mut path = perimeter;
            path.push(path[0]);
            seals.tube(&path, 0.003, 5);
        }
    }
    parts.append(&mut lids);
    parts.push(Part::new("service-seals", seals.finish(), 0x4b5356));
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn host_and_hinges() {
        let mut p = airframe::build(&[]);
        cut_host(&mut p);
        for panel in PANELS {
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
