use crate::{Branch, STATIONS};
use contracts::{MeshData, Part, Point, Side, INCH};
use geometry::{add, cross, length, sample, scale, sub, unit, Builder};
use powerplant::{
    cad_x, duct_point, exhaust_axis_y, hot_stream_radius, outer, polar, study_x, HOT_EXIT,
};
use std::f64::consts::{FRAC_PI_2, PI, TAU};
const CORE: [[f64; 2]; 11] = [
    [457.2, 0.43],
    [481.9, 0.45],
    [497.8, 0.43],
    [506.1, 0.37],
    [527.9, 0.39],
    [541., 0.35],
    [566.2, 0.32],
    [573.9, 0.35],
    [589.4, 0.36],
    [598.2, 0.36],
    [611.5, 0.],
];
pub(super) fn locate(side: Side, branch: Branch, x: f64, a: f64) -> Point {
    let s = cad_x(x);
    if branch == Branch::Bypass {
        if s >= 496.4 {
            return duct_point(side, x, 0.61, a);
        }
        let r = sample(&[[457.2, 0.65], [482.8, 0.67], [496.4, 0.67]], s).unwrap()[1];
        return polar(x, r, a);
    }
    let r = if s >= 611.5 {
        hot_stream_radius(x)
    } else {
        let mut profile = CORE;
        profile[10][1] = hot_stream_radius(study_x(611.5));
        sample(&profile, s).unwrap()[1]
    };
    add(polar(x, r, a), [0., exhaust_axis_y(x), 0.])
}
fn mix(a: Point, b: Point, t: f64) -> Point {
    add(a, scale(sub(b, a), t))
}
struct Path {
    positions: Vec<Point>,
    time: Vec<f64>,
    duration: f64,
}
impl Path {
    fn flight(side: Side, branch: Branch, ground: bool, a: f64) -> Self {
        let refs: Vec<_> = STATIONS
            .iter()
            .filter(|s| s.matches(branch))
            .map(|s| [s.x, s.reading(ground).kmh / 3.6])
            .collect();
        let first = study_x(if ground { 475.6 } else { 457.2 });
        let last = study_x(if branch == Branch::Bypass {
            623.8
        } else {
            656.3
        });
        let dx = (last - first) / 160.;
        let mut positions = vec![locate(side, branch, first, a)];
        let mut time = vec![0.];
        let mut duration = 0.;
        for i in 1..=160 {
            let x = first + i as f64 * dx;
            let v = sample(&refs, x - 0.5 * dx).unwrap()[1];
            duration += dx / v.max(1.);
            time.push(duration);
            positions.push(locate(side, branch, x, a));
        }
        Self {
            positions,
            time,
            duration,
        }
    }
    fn reverse(side: Side, branch: Branch, a: f64) -> Self {
        let controls = if branch == Branch::Bypass {
            let duct = |s, f| duct_point(side, study_x(s), f, a);
            let cascade = |s, f| mix(duct(s, 1.), outer(side, s, a), f);
            let middle = 546.5 + 3.5 * 1.99;
            let enter = cascade(middle + 1.7, 0.42);
            let exit = cascade(middle - 0.9, 0.85);
            let next = |dx, dr| add(exit, polar(dx * INCH, dr * INCH, a));
            vec![
                duct(496.4, 0.55),
                duct(517., 0.55),
                duct(539., 0.55),
                duct(544. + 19. * 0.64, 0.64),
                enter,
                mix(enter, exit, 0.5),
                exit,
                next(-9., 13.),
                next(-28., 26.),
                next(-52., 36.),
            ]
        } else {
            [(0., 0.), (17., 0.8), (43., 2.8), (68., 5.3)]
                .map(|(x, r)| {
                    add(
                        polar(
                            HOT_EXIT + x * INCH,
                            hot_stream_radius(HOT_EXIT) + r * INCH,
                            a,
                        ),
                        [0., exhaust_axis_y(HOT_EXIT), 0.],
                    )
                })
                .to_vec()
        };
        let mut time = vec![0.];
        let mut duration = 0.;
        let mut positions = vec![controls[0]];
        for i in 0..controls.len() - 1 {
            let a = controls[i.saturating_sub(1)];
            let b = controls[i];
            let c = controls[i + 1];
            let d = controls[(i + 2).min(controls.len() - 1)];
            for j in 1..=8 {
                let t = j as f64 / 8.;
                let p = add(
                    mix(b, c, t * t * (3. - 2. * t)),
                    scale(
                        add(scale(sub(c, a), 1. - t), scale(sub(b, d), t)),
                        0.5 * t * (1. - t),
                    ),
                );
                duration += length(sub(p, *positions.last().unwrap())) / 140.;
                positions.push(p);
                time.push(duration)
            }
        }
        Self {
            positions,
            time,
            duration,
        }
    }
    fn at(&self, t: f64, f: f64) -> (Point, Point) {
        let age = (t * 0.003 + f * self.duration).rem_euclid(self.duration);
        let i = self
            .time
            .partition_point(|&x| x <= age)
            .clamp(1, self.time.len() - 1);
        let a = self.positions[i - 1];
        let b = self.positions[i];
        (
            mix(
                a,
                b,
                (age - self.time[i - 1]) / (self.time[i] - self.time[i - 1]),
            ),
            unit(sub(b, a)),
        )
    }
}
struct BranchData {
    paths: Vec<Path>,
    marker: MeshData,
}
impl BranchData {
    fn new(side: Side, q: u8, ground: bool, reverse: bool, branch: Branch) -> (Self, Part, Part) {
        let cold = branch == Branch::Bypass;
        let paths: Vec<_> = if reverse {
            if cold {
                [0., PI]
                    .into_iter()
                    .flat_map(|a| {
                        [-0.69, -0.27, 0.18, 0.65].map(|b| Path::reverse(side, branch, a + b))
                    })
                    .collect()
            } else {
                (0..6)
                    .map(|i| Path::reverse(side, branch, (i as f64 + 0.5) * TAU / 6.))
                    .collect()
            }
        } else {
            let angles = if cold {
                [0.18, 0.61, 1.06]
            } else {
                [0.25, 0.68, 1.12]
            };
            angles
                .into_iter()
                .map(|a| Path::flight(side, branch, ground, a + q as f64 * FRAC_PI_2))
                .collect()
        };
        let mut rails = Builder::new();
        for p in &paths {
            rails.tube(&p.positions, 0.0028, 4);
        }
        let color = if cold { 0x118fae } else { 0xec892d };
        let tag = if cold { "bypass" } else { "core" };
        let mut lines = Part::new(format!("flow/{tag}"), rails.finish(), color);
        lines.opacity = if cold { 0.87 } else { 0.51 };
        let mut mark = Builder::new();
        if cold || reverse {
            mark.frustum([-0.0425, 0., 0.], [0.0425, 0., 0.], 0.022, 0., 9)
        } else {
            mark.sphere([0.; 3], 0.014, 8);
            for p in &mut mark.mesh.positions {
                p[0] *= 1.75;
            }
        }
        let marker = mark.finish();
        let mut beads = Builder::new();
        for _ in 0..if reverse { paths.len() * 6 } else { 36 } {
            beads.append(&marker).unwrap();
        }
        (
            Self { paths, marker },
            lines,
            Part::new(format!("flow/{tag}-particles"), beads.finish(), color),
        )
    }
    fn update(&self, mesh: &mut MeshData, time: f64) {
        let n = self.marker.positions.len();
        let count = mesh.positions.len() / n;
        for k in 0..count {
            let (p, x) = self.paths[k % self.paths.len()].at(time, k as f64 / count as f64);
            let z = unit(cross(
                x,
                if x[1].abs() < 0.90 {
                    [0., 1., 0.]
                } else {
                    [0., 0., 1.]
                },
            ));
            let y = cross(z, x);
            let turn = |[i, j, k]: [f32; 3]| {
                add(
                    add(scale(x, i as f64), scale(y, j as f64)),
                    scale(z, k as f64),
                )
            };
            for i in 0..n {
                mesh.positions[k * n + i] =
                    add(p, turn(self.marker.positions[i])).map(|f| f as f32);
                mesh.normals[k * n + i] = turn(self.marker.normals[i]).map(|f| f as f32);
            }
        }
    }
}
/// Four persistent draw ranges, two of them stream vertex positions in place.
pub struct Streams {
    pub parts: [Part; 4],
    data: [BranchData; 2],
}
impl Streams {
    pub fn new(side: Side, q: u8, ground: bool, reverse: bool) -> Self {
        let [(cold, c0, c1), (hot, h0, h1)] =
            [Branch::Bypass, Branch::Core].map(|b| BranchData::new(side, q, ground, reverse, b));
        let mut this = Self {
            parts: [c0, h0, c1, h1],
            data: [cold, hot],
        };
        this.tick(0.);
        this
    }
    pub fn tick(&mut self, t: f64) {
        for i in 0..self.data.len() {
            self.tick_branch(i, t);
        }
    }
    pub(super) fn tick_branch(&mut self, i: usize, t: f64) -> &MeshData {
        let mesh = &mut self.parts[i + 2].mesh;
        self.data[i].update(mesh, t);
        mesh
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filtered_particles_resume_in_phase() {
        let mut pair = Streams::new(Side::Right, 1, false, false);
        let cold = pair.parts[2].mesh.positions.clone();
        let hot = pair.parts[3].mesh.positions.clone();
        pair.tick_branch(0, 1.25);
        assert_ne!(pair.parts[2].mesh.positions, cold);
        assert_eq!(pair.parts[3].mesh.positions, hot);
        pair.tick_branch(1, 1.25);
        let mut reference = Streams::new(Side::Right, 1, false, false);
        reference.tick(1.25);
        for i in 2..4 {
            assert_eq!(
                pair.parts[i].mesh.positions,
                reference.parts[i].mesh.positions
            );
        }
    }
    #[test]
    fn motion_and_storage() {
        for side in [Side::Left, Side::Right] {
            for reverse in [false, true] {
                for q in 0..4 {
                    let mut streams = Streams::new(side, q, q > 1, reverse);
                    let initial = streams.parts[2].mesh.positions[0];
                    let ptr = streams.parts[2].mesh.positions.as_ptr();
                    streams.tick(1.5);
                    assert_ne!(initial, streams.parts[2].mesh.positions[0]);
                    assert_eq!(ptr, streams.parts[2].mesh.positions.as_ptr());
                    for p in &streams.parts {
                        p.mesh.validate().unwrap();
                    }
                    if reverse {
                        for path in &streams.data[0].paths {
                            let last = path.positions.last().unwrap();
                            assert!(last[0] < study_x(546.));
                            assert!(last[1].hypot(last[2]) > 1.5);
                        }
                    }
                }
            }
        }
    }
}
