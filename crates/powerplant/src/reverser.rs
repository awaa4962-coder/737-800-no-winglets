use super::*;
use contracts::{translation, Mat4, IDENTITY};

const BANKS: [(f64, f64); 2] = [
    (-FRAC_PI_2 + 0.085, PI / 3.),
    (2. * PI / 3., 1.5 * PI - 0.085),
];

fn spin(p: Point, axis: Point, angle: f64) -> Point {
    let (s, c) = angle.sin_cos();
    add(
        add(scale(p, c), scale(cross(axis, p), s)),
        scale(axis, dot(axis, p) * (1. - c)),
    )
}
pub(super) fn pivot(origin: Point, axis: Point, angle: f64) -> Mat4 {
    let mut m = IDENTITY;
    for i in 0..3 {
        let mut e = [0.; 3];
        e[i] = 1.;
        let v = spin(e, axis, angle);
        m[i * 4..i * 4 + 3].copy_from_slice(&v.map(|x| x as f32));
    }
    let delta = sub(origin, spin(origin, axis, angle));
    m[12..15].copy_from_slice(&delta.map(|x| x as f32));
    m
}
fn duct(side: Side, station: f64, f: f64, a: f64) -> Point {
    duct_point(side, study_x(station), f, a)
}
fn root(lo: f64, hi: f64, f: impl Fn(f64) -> f64) -> f64 {
    let (mut low, mut high) = (lo, hi);
    let negative = f(low) < 0.;
    debug_assert_ne!(negative, f(high) < 0.);
    for _ in 0..34 {
        let x = (low + high) * 0.5;
        if (f(x) < 0.) == negative {
            low = x
        } else {
            high = x
        }
    }
    (low + high) * 0.5
}

#[derive(Debug, Copy, Clone)]
pub struct BlockerPose {
    pub hinge: Point,
    pub axis: Point,
    pub angle: f64,
    pub anchor: Point,
    pub joint: Point,
    pub link_length: f64,
}
#[derive(Copy, Clone)]
struct Blocker {
    hinge: Point,
    axis: Point,
    anchor: Point,
    arm: Point,
    radial: Point,
    start: f64,
    end: f64,
    angle: f64,
    tip_scale: f64,
}
impl Blocker {
    fn solve(side: Side, k: usize) -> Self {
        let (a, b) = BANKS[k / 5];
        let start = mix(a, b, (k % 5) as f64 / 5.) + 0.003;
        let end = mix(a, b, ((k % 5) + 1) as f64 / 5.) - 0.003;
        let angle = (start + end) * 0.5;
        let radial = polar(0., 1., angle);
        let axis = polar(0., 1., angle + FRAC_PI_2);
        let tip = duct(side, 561., 1., angle);
        let hinge_at = |station| {
            let center = duct(side, station, 1., angle);
            let recess = [start, angle, end]
                .map(|t| dot(sub(duct(side, station, 1., t), center), radial))
                .into_iter()
                .fold(0., f64::min);
            add(center, scale(radial, recess * 0.65 - 0.06 * INCH))
        };
        let deployed = |p, h| {
            add(
                add(h, spin(sub(p, h), axis, 116f64.to_radians())),
                [STROKE, 0., 0.],
            )
        };
        let hinge = hinge_at(root(544., 561., |s| {
            let v = deployed(tip, hinge_at(s));
            dot(sub(v, duct_point(side, v[0], 0., angle)), radial) - 0.90 * INCH
        }));
        let pin = lerp(hinge, tip, 0.985);
        let open = deployed(pin, hinge);
        let anchor = duct(
            side,
            root(528., 588., |s| {
                let p = duct(side, s, 0., angle);
                let a = sub(open, p);
                let b = sub(pin, p);
                dot(a, a) - dot(b, b)
            }),
            0.,
            angle,
        );
        let opened = deployed(tip, hinge);
        let tip_scale = 0.97 * opened[1].hypot(opened[2]) / tip[1].hypot(tip[2]);
        Self {
            hinge,
            axis,
            anchor,
            arm: sub(pin, hinge),
            radial,
            start,
            end,
            angle,
            tip_scale,
        }
    }
    fn pose(self, t: f64) -> BlockerPose {
        let hinge = add(self.hinge, [STROKE * t.clamp(0., 1.), 0., 0.]);
        let length = length(sub(self.anchor, add(self.hinge, self.arm)));
        let offset = sub(self.anchor, hinge);
        let dr = dot(offset, self.radial);
        let radius = dot(self.arm, self.radial);
        let lateral = dot(sub(offset, self.arm), self.axis);
        let r = self.arm[0].hypot(radius);
        let d = offset[0].hypot(dr);
        let cosine = (d * d + r * r + lateral * lateral - length * length) / (2. * d * r);
        let angle = radius.atan2(self.arm[0]) - dr.atan2(offset[0]) - cosine.clamp(-1., 1.).acos();
        let joint = add(hinge, spin(self.arm, self.axis, angle));
        BlockerPose {
            hinge,
            axis: self.axis,
            anchor: self.anchor,
            angle,
            joint,
            link_length: length,
        }
    }
    fn edge(self, t: f64) -> Point {
        add(
            self.hinge,
            scale(
                self.axis,
                dot(self.hinge, self.radial) * (t - self.angle).tan(),
            ),
        )
    }
    fn tip(self, side: Side, t: f64) -> Point {
        duct(
            side,
            561.,
            1.,
            self.angle + (t - self.angle) * self.tip_scale,
        )
    }
}
thread_local! {
    static BLOCKERS:[[Blocker;10];2]=[Side::Left,Side::Right].map(|side|std::array::from_fn(|i|Blocker::solve(side,i)));
}
pub fn blocker_poses(side: Side, reverse: f64) -> [BlockerPose; 10] {
    BLOCKERS.with(|all| all[(side == Side::Right) as usize].map(|b| b.pose(reverse)))
}
fn cascade(side: Side, s: f64, a: f64, f: f64) -> Point {
    lerp(duct(side, s, 1., a), outer(side, s, a), f)
}

/// The visible liner is the set of blocker panels, not an opaque sleeve
/// covering them. Two streamed banks keep their original element buffers.
pub(super) fn hardware(out: &mut Vec<Part>, side: Side, detail: bool) {
    let doors = BLOCKERS.with(|all| all[(side == Side::Right) as usize]);
    // The cascade pack stays fixed during a reverse stroke, but each bank
    // swings with its own C-duct when opened for maintenance.
    for (bank, (a, b)) in BANKS.into_iter().enumerate() {
        let lat = if bank == 0 { 1 } else { -1 };
        let mut lattice = Builder::new();
        let mut frame = Builder::new();
        let mut apron = Builder::new();
        let start = if a > 0. { a + 0.045 } else { a };
        let end = if b < PI { b - 0.045 } else { b };
        for j in 0..6 {
            let t = mix(start, end, j as f64 / 6.) + 0.008;
            let u = mix(start, end, (j + 1) as f64 / 6.) - 0.008;
            for i in 0..8 {
                let x = 546.5 + i as f64 * 1.99;
                grid(
                    &mut lattice,
                    1,
                    if detail { 7 } else { 3 },
                    true,
                    false,
                    |k, v| cascade(side, x + [1.7, -0.9][k], mix(t, u, v), [0.42, 0.85][k]),
                );
            }
            for i in 0..=4 {
                let a = mix(t, u, i as f64 / 4.);
                grid(
                    &mut frame,
                    if detail { 6 } else { 3 },
                    1,
                    false,
                    false,
                    |k, v| {
                        cascade(
                            side,
                            mix(544.5, 562.45, k as f64 / if detail { 6. } else { 3. }),
                            a + mix(-0.009, 0.009, v),
                            0.79,
                        )
                    },
                );
            }
        }
        for (i, &d) in doors.iter().enumerate().skip(bank * 5).take(5) {
            grid(&mut apron, 1, 12, true, false, |k, t| {
                let a = mix(d.start, d.end, t);
                if k == 0 {
                    duct(side, 544., 1., a)
                } else {
                    sub(d.edge(a), [0.06 * INCH, 0., 0.])
                }
            });
            for a in [d.start, d.end] {
                apron.triangle(d.edge(a), duct(side, 561., 1., a), d.tip(side, a));
            }
            let mut panel = Builder::new();
            grid(&mut panel, 1, 12, true, false, |k, t| {
                let a = mix(d.start, d.end, t);
                if k == 0 {
                    d.edge(a)
                } else {
                    d.tip(side, a)
                }
            });
            let mut link = Builder::new();
            link.cylinder(d.anchor, add(d.hinge, d.arm), 0.42 * INCH, 9);
            push(
                out,
                &format!("casing/blocker/{i}"),
                panel,
                0x68716e,
                0.51,
                0.42,
            );
            push(out, &format!("casing/link/{i}"), link, 0xa5afac, 0.51, 0.42);
        }
        push(
            out,
            &format!("casing/cascade/{lat}"),
            lattice,
            0x555e61,
            0.51,
            0.42,
        );
        push(
            out,
            &format!("casing/cascade-ribs/{lat}"),
            frame,
            0x899497,
            0.51,
            0.42,
        );
        push(
            out,
            &format!("reverse/hinge-carrier/{lat}"),
            apron,
            0x68716e,
            0.51,
            0.42,
        );
    }
}
/// The hinge pins in the inspection model must be collinear with the
/// kinematic pivot, even on the tapered and swept aft section.
pub(super) fn cowl_axis(side: Side, lateral: f64, core: bool) -> (Point, Point) {
    if core {
        let a = if lateral > 0. { PI / 3. } else { 2. * PI / 3. };
        // The hinge barrel sits above the crown on clevises. An axis
        // drawn through the sloped skin buries the torque box in the
        // forward fan frame half way through its outward swing.
        (
            add(
                outer(side, 544., a),
                scale([0., 1.70, lateral * 0.6], INCH),
            ),
            add(
                outer(side, 609.3, a),
                scale([0., 1.40, lateral * 0.6], INCH),
            ),
        )
    } else {
        let shoulder = 68f64.to_radians() - 0.0015;
        let a = if lateral > 0. {
            shoulder
        } else {
            PI - shoulder
        };
        // Allow for the local crown bulge near the two centre trunnions.
        let lift = polar(0., 1.35 * INCH, a);
        (
            add(outer(side, 493.07, a), lift),
            add(outer(side, 543.93, a), lift),
        )
    }
}
pub(crate) fn cowl_pose(side: Side, lateral: f64, core: bool, p: f64) -> Mat4 {
    let (fore, aft) = cowl_axis(side, lateral, core);
    let travel: f64 = if side.sign() != lateral {
        54.
    } else if core {
        66.
    } else {
        67.
    };
    // As the latch handles break over, the leaf first eases clear of the
    // compression seal. Keep a continuous slope when the hydraulic lift takes over.
    let t = p.clamp(0., 1.);
    let lift = t * (1. - 0.65 * (1. - t).powi(8));
    pivot(
        fore,
        unit(sub(aft, fore)),
        -lateral * travel.to_radians() * lift,
    )
}
/// Apply poses in engine-local space. The higher-level mechanism arbiter
/// handles conflicting user requests and time curves.
pub fn actuate(parts: &mut [Part], side: Side, fan_open: f64, core_open: f64, reverse: f64) {
    let p = if core_open > 0. || fan_open > 0. {
        0.
    } else {
        reverse.clamp(0., 1.)
    };
    let stroke = translation([STROKE * p, 0., 0.]);
    let bank = BLOCKERS.with(|all| all[(side == Side::Right) as usize]);
    let poses = bank.map(|d| d.pose(p));
    let core = [1., -1.].map(|sign| cowl_pose(side, sign, true, core_open));
    let fan = [1., -1.].map(|sign| cowl_pose(side, sign, false, fan_open));
    for part in parts {
        let id = &part.id;
        let side_idx = id.ends_with("/-1") as usize;
        if id.starts_with("casing/fan-cowl/") {
            part.model = fan[side_idx]
        } else if id.starts_with("casing/inner-fixed/") || id.starts_with("casing/cascade") {
            part.model = core[side_idx]
        } else if id.starts_with("reverse/") {
            part.model = if core_open > 0. {
                core[side_idx]
            } else {
                stroke
            }
        } else if let Some(i) = id
            .strip_prefix("casing/blocker/")
            .or_else(|| id.strip_prefix("casing/link/"))
            .and_then(|i| i.parse::<usize>().ok())
            .filter(|&i| i < 10)
        {
            let d = bank[i];
            let pose = poses[i];
            part.model = if core_open > 0. {
                core[i / 5]
            } else if id.starts_with("casing/link/") {
                let a = unit(sub(add(d.hinge, d.arm), d.anchor));
                let b = unit(sub(pose.joint, d.anchor));
                let axis = cross(a, b);
                if length(axis) < 1e-10 {
                    IDENTITY
                } else {
                    pivot(d.anchor, unit(axis), length(axis).atan2(dot(a, b)))
                }
            } else {
                contracts::multiply(stroke, pivot(d.hinge, d.axis, pose.angle))
            };
        }
    }
}
