use super::*;
use contracts::{multiply, translation, Mat4, IDENTITY};
use std::collections::BTreeMap;
fn mix(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}
fn foil(t: f64) -> f64 {
    5. * (0.2969 * t.sqrt() - 0.126 * t - 0.3516 * t * t + 0.2843 * t.powi(3) - 0.1036 * t.powi(4))
}
fn blend(x: f64, lo: f64, hi: f64) -> f64 {
    let t = ((x - lo) / (hi - lo)).clamp(0., 1.);
    t * t * t * (t * (t * 6. - 15.) + 10.)
}

pub fn wing_point(z: f64, u: f64, side: f64, upper: bool) -> Point {
    let [_, le, te, lo, hi] = sample(WING, z).unwrap();
    let yc = mix(lo, hi, 0.47 + 0.06 * (u * PI).sin());
    let round = 1. + 0.3 * (-u / 0.055).exp() * (1. - blend(z, 112., 155.));
    let f = (foil(u) * round / 0.5001).clamp(0., 1.);
    let cuff = 1. - blend(z, 60., 83.);
    world([
        mix(le - 11. * cuff, te, u),
        mix(
            yc,
            if upper {
                hi + 3.5 * cuff
            } else {
                lo - 3. * cuff
            },
            f,
        ),
        side * z,
    ])
}
fn tail(z: f64, u: f64, s: f64, top: bool) -> Point {
    let [_, le, te, lo, hi] = sample(STABILIZER, z).unwrap();
    world([
        mix(le, te, u),
        (lo + hi) * 0.5 + (if top { 1. } else { -1. }) * (hi - lo) * foil(u),
        z * s,
    ])
}
fn fin(h: f64, u: f64, s: f64) -> Point {
    let [_, le, te] = sample(FIN, h).unwrap();
    let x = mix(le, te, u);
    let t = sample(FINPLAN, x).unwrap()[1]
        .min(sample(FINWIDTH, h).unwrap()[1] * foil(u) * 2.)
        .max(0.);
    world([x, h, s * t])
}
fn hinge(z: f64, a: f64, b: f64) -> f64 {
    let [_, le, te, _, _] = sample(WING, z).unwrap();
    let x = if b <= 198. {
        mix(720.6, 720.3, ((z - 84.) / 114.).clamp(0., 1.))
    } else if b <= 412. {
        mix(715.3, 788.9, (z - 198.) / 214.)
    } else if a >= 417. && b <= 556. {
        mix(810., 858.5, (z - 417.) / 139.)
    } else {
        return 1.;
    };
    ((x - le) / (te - le)).clamp(0.35, 0.96)
}
fn surface(
    mesh: &mut Builder,
    rows: usize,
    cols: usize,
    reverse: bool,
    f: impl Fn(f64, f64) -> Point,
) {
    let mut prior = vec![0; cols + 1];
    for i in 0..=rows {
        let v = i as f64 / rows as f64;
        let mut upper_left = 0;
        let mut left = 0;
        for (j, up) in prior.iter_mut().enumerate() {
            let u = j as f64 / cols as f64;
            let p = f(v, u);
            let dv = sub(f((v + 0.001).min(1.), u), f((v - 0.001).max(0.), u));
            let du = sub(f(v, (u + 0.001).min(1.)), f(v, (u - 0.001).max(0.)));
            let n = unit(if reverse {
                cross(du, dv)
            } else {
                cross(dv, du)
            });
            let [x, y, _] = contracts::station(p);
            let q = mesh.vertex(p, n, uv(x, y));
            if i > 0 && j > 0 {
                if !reverse {
                    mesh.face(upper_left, left, q);
                    mesh.face(q, *up, upper_left)
                } else {
                    mesh.face(upper_left, *up, q);
                    mesh.face(q, left, upper_left)
                }
            }
            upper_left = *up;
            *up = q;
            left = q;
        }
    }
}
fn pylon(s: f64) -> Part {
    let mut p = Builder::new();
    let sections = [
        [472., 790.5, 791.2, 1.1],
        [491., 791.4, 797.7, 6.4],
        [505., 791., 801., 8.6],
        [535., 789.8, 805., 10.7],
        [575., 785., 808.5, 12.5],
        [596., 777., 808.4, 12.7],
        [616.4, 775.4, 806., 11.8],
        [642.4, 769.6, 805., 10.7],
        [665., 769.8, 804., 9.1],
        [682.1, 770.2, 803.7, 7.2],
        [695., 782., 803.8, 5.],
        [703., 792., 803.8, 2.4],
        [709., 800., 803.5, 0.15],
    ];
    surface(&mut p, 48, 24, s > 0., |t, u| {
        let [x, lo, hi, w] = sample(&sections, 472. + 237. * t).unwrap();
        let (v, c) = (2. * PI * u).sin_cos();
        let z = 191.5 + w * c.signum() * c.abs().powf(0.72);
        let [_, le, te, _, _] = sample(WING, z).unwrap();
        let top = contracts::station(wing_point(
            z,
            ((x - le) / (te - le)).clamp(0., 1.),
            s,
            false,
        ))[1]
            + 2.5;
        world([
            x,
            mix(lo, mix(hi, top, smooth(x, le, le + 19.)), (1. + v) / 2.),
            s * z,
        ])
    });
    Part::new(
        if s > 0. { "pylon/l" } else { "pylon/r" },
        p.finish(),
        0xbfc7cc,
    )
}
const SPOILERS: [(&str, f64, f64); 6] = [
    ("spoiler-0", 86., 132.),
    ("spoiler-1", 132., 179.),
    ("spoiler-2", 222., 264.),
    ("spoiler-3", 264., 311.),
    ("spoiler-4", 311., 359.),
    ("spoiler-5", 359., 409.),
];
fn layer(z: f64, u: f64, s: f64, f: f64) -> Point {
    let a = wing_point(z, u, s, false);
    let b = wing_point(z, u, s, true);
    [a[0], mix(a[1], b[1], f), a[2]]
}
fn chord(z: f64) -> f64 {
    let [_, le, te, _, _] = sample(WING, z).unwrap();
    te - le
}
fn pocket(z: f64, a: f64, b: f64) -> f64 {
    let h = hinge(z, a, b);
    h - 0.115f64.min((h - 0.13) * 0.25)
}
/// Cut a thin upper panel in a recessed shelf. Each bay has its own
/// spanwise hinge line, rather than rotating the entire swept section.
fn spoiler_panel(b: &mut Builder, s: f64, lo: f64, hi: f64) {
    let (a, r) = (lo + if lo == 222. { 0.58 } else { 0.19 }, hi - 0.19);
    let xyz = |t, u, f| {
        let z = mix(a, r, t);
        let nose = pocket(z, lo, hi) + 0.24 / chord(z);
        let tail = hinge(z, lo, hi) - 0.1 / chord(z);
        layer(z, mix(nose, tail, u), s, f)
    };
    for top in [true, false] {
        surface(b, 9, 4, (s > 0.) != top, |t, u| {
            xyz(t, u, if top { 1. } else { 0.91 })
        });
        let edge = if top { 0. } else { 1. };
        surface(b, 9, 1, (s > 0.) != top, |t, k| {
            xyz(t, edge, mix(0.91, 1., k))
        });
        surface(b, 4, 1, (s > 0.) == top, |u, k| {
            xyz(edge, u, mix(0.91, 1., k))
        });
    }
}
/// Selected numerical cross sections of the three canoe fairings, in
/// station inches: x, near edge, far edge and lower keel. Index 4 is the
/// hinge. The crown follows the installed wing section at each station.
const TRACK: [[[f64; 4]; 10]; 3] = [
    [
        [667.465, 158.953, 158.986, 794.],
        [673.001, 156.947, 161.828, 787.],
        [689.608, 155.186, 165.719, 779.5],
        [700.679, 154.982, 167.274, 777.935],
        [721.438, 155.965, 168.858, 776.555],
        [733.893, 156.782, 169.673, 776.321],
        [756.036, 158.318, 171.202, 776.833],
        [767.108, 159.299, 174.237, 777.76],
        [778.179, 163.085, 172.533, 780.103],
        [787.867, 167.709, 169.75, 783.882],
    ],
    [
        [692.148, 252.856, 252.976, 800.],
        [695.059, 249.089, 256.228, 798.352],
        [703.790, 247.092, 258.319, 792.737],
        [715.431, 245.37, 260.067, 788.303],
        [734.348, 244.672, 260.492, 786.596],
        [750.355, 244.453, 260.271, 786.316],
        [773.637, 244.317, 260.072, 785.910],
        [796.920, 246.175, 260.564, 787.196],
        [808.561, 248.736, 257.808, 789.383],
        [820.202, 252.674, 252.779, 791.8],
    ],
    [
        [728.248, 352.857, 352.891, 813.],
        [730.963, 349.777, 356.019, 810.088],
        [739.107, 347.771, 358.163, 804.436],
        [749.965, 345.989, 360.026, 799.514],
        [768.966, 344.98, 360.818, 797.093],
        [782.539, 344.794, 360.636, 796.856],
        [804.255, 344.70, 360.478, 796.478],
        [825.971, 346.846, 360.651, 798.107],
        [836.829, 349.325, 357.959, 800.151],
        [846.33, 352.16, 354.61, 801.908],
    ],
];
fn ring(s: f64, i: usize, x: f64, theta: f64) -> Point {
    let row = &TRACK[i];
    let [_, left, right, keel] = sample(row, x).unwrap();
    let z = (left + right) * 0.5;
    let [_, le, te, _, _] = sample(WING, z).unwrap();
    let under = contracts::station(wing_point(
        z,
        ((x - le) / (te - le)).clamp(0., 1.),
        s,
        false,
    ))[1];
    let fade = if x > te - 10. {
        1. - blend(x, te - 10., row[9][0])
    } else {
        1.
    };
    let crown = mix(keel + 1.14, under + 1.4, fade).max(keel + 0.6);
    let (sin, cos) = theta.sin_cos();
    let beam = (right - left) * 0.5;
    world([
        x,
        mix(keel, crown, 0.5 + 0.5 * sin),
        s * (z + beam * cos.signum() * cos.abs().powf(0.86)),
    ])
}
fn track(b: &mut Builder, s: f64, i: usize, tail: bool) {
    let row = &TRACK[i];
    let (a, z) = if tail {
        (row[4][0], row[9][0])
    } else {
        (row[0][0], row[4][0])
    };
    let p = |t, u| ring(s, i, mix(a, z, t), 2. * PI * u);
    let first = b.mesh.positions.len();
    let rows = if tail { 13 } else { 10 };
    surface(b, rows, 20, s < 0., p);
    super::engravings::fairing(b, first, rows, z - a);
    let t = if tail { 1. } else { 0. };
    let mid = geometry::scale(geometry::add(p(t, 0.), p(t, 0.5)), 0.5);
    for k in 0..20 {
        let a = p(t, k as f64 / 20.);
        let c = p(t, (k + 1) as f64 / 20.);
        if tail == (s > 0.) {
            b.triangle(mid, c, a)
        } else {
            b.triangle(mid, a, c)
        }
    }
    if tail {
        // Overlapping nose follows the hinge pin inside the stationary shell.
        let pin = p(0., 0.75);
        surface(b, 6, 20, s > 0., |t, u| {
            let [x, y, z] = sub(p(0., u), pin);
            let (si, co) = (t * 48f64.to_radians()).sin_cos();
            let h = y * (0.97 - t * 0.08) + 0.004;
            geometry::add(pin, [x - h * si, h * co, z * (0.93 - 0.3 * t)])
        });
    }
}
fn skins(groups: &mut BTreeMap<&str, Builder>, s: f64, a: f64, b: f64) {
    let flap = if a >= 79. && b <= 198. {
        "flap-in"
    } else if a >= 198. && b <= 412. {
        "flap-out"
    } else if a >= 417. && b <= 556. {
        "aileron"
    } else {
        "wing"
    };
    let slat = if a >= 212. && b <= 650. {
        "slat"
    } else if a >= 103. && b <= 182. {
        "krueger"
    } else {
        "leading"
    };
    let spoiler = SPOILERS.iter().any(|&(_, l, r)| a >= l && b <= r);
    let rows = (((b - a) / 8.).ceil() as usize).max(3);
    let at = |v| mix(a, b, v);
    let hinge_at = |z| if flap == "wing" { 0.9 } else { hinge(z, a, b) };
    let slot = |z| {
        if spoiler {
            pocket(z, a, b)
        } else {
            hinge_at(z)
        }
    };
    let split = |z| mix(hinge_at(z) + 0.001, 1., 0.63);
    let aft = match flap {
        "flap-in" => "flap-in-aft",
        "flap-out" => "flap-out-aft",
        _ => flap,
    };
    for top in [true, false] {
        let reverse = (s > 0.) != top;
        if slat == "krueger" {
            surface(
                groups.entry("leading").or_default(),
                rows,
                4,
                reverse,
                |v, u| wing_point(at(v), 0.025 * u * u, s, top),
            );
            surface(
                groups.entry("wing").or_default(),
                rows,
                4,
                reverse,
                |v, u| layer(at(v), mix(0.025, 0.13, u), s, if top { 1. } else { 0.19 }),
            );
            surface(
                groups.entry("krueger").or_default(),
                rows,
                4,
                reverse,
                |v, u| layer(at(v), mix(0.0252, 0.129, u), s, if top { 0.18 } else { 0. }),
            );
        } else {
            surface(groups.entry(slat).or_default(), rows, 8, reverse, |v, u| {
                wing_point(at(v), 0.13 * u * u, s, top)
            });
        }
        surface(
            groups.entry("wing").or_default(),
            rows,
            10,
            reverse,
            |v, u| wing_point(at(v), mix(0.13, slot(at(v)), u), s, top),
        );
        if spoiler {
            surface(
                groups.entry("wing").or_default(),
                rows,
                3,
                reverse,
                |v, u| {
                    let z = at(v);
                    layer(
                        z,
                        mix(slot(z), hinge_at(z), u),
                        s,
                        if top { 0.74 } else { 0. },
                    )
                },
            );
        }
        surface(groups.entry(flap).or_default(), rows, 5, reverse, |v, u| {
            let z = at(v);
            wing_point(
                z,
                mix(
                    hinge_at(z) + if flap == "wing" { 0. } else { 0.001 },
                    if aft != flap { split(z) } else { 1. },
                    u,
                ),
                s,
                top,
            )
        });
        if aft != flap {
            surface(groups.entry(aft).or_default(), rows, 4, reverse, |v, u| {
                wing_point(at(v), mix(split(at(v)) + 0.001, 1., u), s, top)
            });
        }
    }
    if spoiler {
        surface(
            groups.entry("wing").or_default(),
            rows,
            1,
            s > 0.,
            |v, f| layer(at(v), slot(at(v)), s, mix(0.74, 1., f)),
        );
    }
    if flap != "wing" {
        surface(
            groups.entry("wing").or_default(),
            rows,
            1,
            s > 0.,
            |v, f| {
                layer(
                    at(v),
                    hinge_at(at(v)),
                    s,
                    if spoiler { 0.74 * f } else { f },
                )
            },
        );
        for (piece, back) in [(flap, false), (aft, true)] {
            if back && aft == flap {
                continue;
            }
            surface(groups.entry(piece).or_default(), rows, 6, s < 0., |v, u| {
                let z = at(v);
                let c = if back { split(z) } else { hinge_at(z) };
                let q = c + 0.001;
                let mut p = layer(z, q, s, 0.5 - 0.5 * (PI * u).cos());
                let reach = (chord(z) * (1. - q) * 0.34).min(15.5);
                let hidden = mix(reach.min(7.5), reach, smooth((z - 191.5).abs(), 9., 24.));
                p[0] -= INCH * (PI * u).sin() * hidden * if back { 0.6 } else { 1. };
                p
            });
        }
        if aft != flap {
            surface(groups.entry(flap).or_default(), rows, 1, s > 0., |v, f| {
                layer(at(v), split(at(v)), s, f)
            });
        }
    }
    if slat == "slat" {
        surface(groups.entry(slat).or_default(), rows, 1, s > 0., |v, f| {
            layer(at(v), 0.13, s, f)
        });
        surface(
            groups.entry("wing").or_default(),
            rows,
            1,
            s < 0.,
            |v, f| layer(at(v), 0.13, s, f),
        );
    }
}
pub fn wing(parts: &mut Vec<Part>, s: f64) {
    let hand = if s > 0. { "l" } else { "r" };
    let mut groups: BTreeMap<&str, Builder> = BTreeMap::new();
    let cuts = [
        60.0_f64, 79., 86., 103., 132., 143., 179., 182., 198., 212., 222., 264., 311., 325., 359.,
        409., 412., 417., 433., 542., 556., 650., 660., 670., 675.45,
    ];
    for pair in cuts.windows(2) {
        skins(&mut groups, s, pair[0], pair[1]);
    }
    for (name, l, r) in SPOILERS {
        spoiler_panel(groups.entry(name).or_default(), s, l, r);
    }
    parts.push(super::engravings::add_wing(
        groups.entry("wing").or_default(),
        s,
        hand,
    ));
    for (i, name) in ["track-0", "track-1", "track-2"].into_iter().enumerate() {
        track(groups.entry("wing").or_default(), s, i, false);
        track(groups.entry(name).or_default(), s, i, true);
    }
    for top in [false, true] {
        for (id, from, to) in [("tail", 0., 0.7), ("elevator", 0.7, 1.)] {
            surface(
                groups.entry(id).or_default(),
                32,
                12,
                (s > 0.) != top,
                |z, u| {
                    tail(
                        mix(6.788, STABILIZER.last().unwrap()[0], z),
                        mix(from, to, u * u),
                        s,
                        top,
                    )
                },
            );
        }
    }
    for (id, from, to) in [("fin", 0., 0.74), ("rudder", 0.74, 1.)] {
        surface(groups.entry(id).or_default(), 46, 18, s > 0., |z, u| {
            fin(mix(887., 1182.4, z), mix(from, to, u * u), s)
        });
    }
    // Each discharge wick stays with its own moving surface, including
    // both sides of the common hinge on the split elevator.
    let wick = |b: &mut Builder, p: Point, axis: Point| {
        let q = |k| geometry::add(p, geometry::scale(unit(axis), k * INCH));
        b.frustum(q(-1.75), q(1.2), 0.42 * INCH, 0.34 * INCH, 7);
        b.frustum(q(1.2), q(8.75), 0.17 * INCH, 0.085 * INCH, 7);
        b.frustum(q(8.75), q(9.35), 0.14 * INCH, 0.135 * INCH, 7);
    };
    for z in [225., 248., 269.] {
        let p = geometry::scale(
            geometry::add(tail(z, 0.995, s, true), tail(z, 0.995, s, false)),
            0.5,
        );
        wick(
            groups.entry("elevator").or_default(),
            p,
            [1., 0.018, 0.035 * s],
        );
    }
    for z in [506., 543.] {
        wick(
            groups.entry("aileron").or_default(),
            layer(z, 0.997, s, 0.5),
            [1., 0.015, 0.035 * s],
        );
    }
    if s > 0. {
        for y in [1017., 1066., 1112., 1157.] {
            wick(
                groups.entry("rudder").or_default(),
                fin(y, 0.996, 0.),
                [1., 0.025, 0.],
            );
        }
    }
    for (id, mesh) in groups {
        let color = match id {
            "slat" | "leading" => 0x9faab1,
            "fin" | "rudder" => 0xf0f3f5,
            _ => 0xc9ced3,
        };
        parts.push(
            Part::new(format!("{id}/{hand}"), mesh.finish(), color)
                .finish(0.39, if color == 0x9faab1 { 0.61 } else { 0.08 }),
        );
    }
    parts.push(pylon(s));
}
/// Rigid rotation around an engineering datum, optionally translated in metres.
pub fn pivot(o: Point, axis: Point, angle: f64, delta: Point) -> Mat4 {
    let [x, y, z] = unit(axis);
    let (s, c) = angle.sin_cos();
    let t = 1. - c;
    let m = [
        t * x * x + c,
        t * x * y + s * z,
        t * x * z - s * y,
        0.,
        t * x * y - s * z,
        t * y * y + c,
        t * y * z + s * x,
        0.,
        t * x * z + s * y,
        t * y * z - s * x,
        t * z * z + c,
        0.,
        0.,
        0.,
        0.,
        1.,
    ]
    .map(|v| v as f32);
    multiply(
        translation(geometry::add(o, delta)),
        multiply(m, translation(o.map(|v| -v))),
    )
}
fn axis(s: f64, a: f64, b: f64, point: impl Fn(f64) -> Point, angle: f64, offset: Point) -> Mat4 {
    if angle == 0. && offset == [0.; 3] {
        return IDENTITY;
    }
    let (left, right) = (point(a), point(b));
    pivot(
        left,
        geometry::scale(sub(right, left), s),
        angle.to_radians(),
        offset.map(|x| x * INCH),
    )
}
fn fowler(index: usize, s: f64, p: f64, aft: bool) -> Mat4 {
    let (a, b) = if index == 0 {
        (79., 198.)
    } else {
        (198., 412.)
    };
    let front = |z| hinge(z, a, b) + 0.001;
    let m = axis(
        s,
        a,
        b,
        |z| layer(z, front(z), s, 0.46),
        -30. * p,
        [12. * p.sqrt() + 8. * p, -3.2 * p, 0.],
    );
    if !aft {
        return m;
    }
    multiply(
        m,
        axis(
            s,
            a,
            b,
            |z| layer(z, mix(front(z), 1., 0.63), s, 0.5),
            -10. * p,
            [4.6 * p, -1.7 * p, 0.],
        ),
    )
}
fn fold_track(i: usize, s: f64, p: f64) -> Mat4 {
    if p == 0. {
        return IDENTITY;
    }
    let x = TRACK[i][4][0];
    let pin = ring(s, i, x, 1.5 * PI);
    let crown = ring(s, i, x, 0.5 * PI);
    let depth = crown[1] - pin[1];
    let arm = [depth * 0.94, depth * 0.33, 0.];
    let other = geometry::add(crown, [5. * INCH, -3.2 * INCH, 0.]);
    let length = geometry::length(sub(other, geometry::add(pin, arm)));
    let ball = contracts::transform(fowler(usize::from(i > 0), s, p, false), other);
    let [dx, dy, dz] = sub(ball, pin);
    let r = geometry::length(arm);
    let d = dx.hypot(dy);
    let cos = (r * r + d * d + dz * dz - length * length) / (2. * r * d);
    let angle = dy.atan2(dx) - cos.clamp(-1., 1.).acos() - arm[1].atan2(arm[0]);
    pivot(pin, [0., 0., 1.], angle, [0.; 3])
}
pub fn control_pose(id: &str, flap: f64, spoiler: f64, yaw: f64, pitch: f64) -> Mat4 {
    control_pose_with_roll(id, flap, spoiler, yaw, pitch, 0.)
}
pub fn control_pose_with_roll(
    id: &str,
    flap: f64,
    spoiler: f64,
    yaw: f64,
    pitch: f64,
    roll: f64,
) -> Mat4 {
    if flap == 0. && spoiler == 0. && yaw == 0. && pitch == 0. && roll == 0. {
        return IDENTITY;
    }
    let s = if id.ends_with("/l") { 1. } else { -1. };
    let key = id.split('/').next().unwrap_or("");
    let flap = flap.clamp(0., 1.);
    let deg = PI / 180.;
    match key {
        "slat" => {
            let t = 0.54 * smooth(flap, 0., 0.025) + 0.46 * smooth(flap, 0.125, 0.25);
            axis(
                s,
                212.,
                650.,
                |z| layer(z, 0.09, s, 0.5),
                19. * t,
                [-9.2 * t, -4.2 * t, 0.],
            )
        }
        "krueger" => axis(
            s,
            103.,
            182.,
            |z| layer(z, 0.025, s, 0.1),
            -122. * smooth(flap, 0., 0.025),
            [0.; 3],
        ),
        "flap-in" | "flap-in-aft" => fowler(0, s, flap, key.ends_with("aft")),
        "flap-out" | "flap-out-aft" => fowler(1, s, flap, key.ends_with("aft")),
        "track-0" => fold_track(0, s, flap),
        "track-1" => fold_track(1, s, flap),
        "track-2" => fold_track(2, s, flap),
        "aileron" => axis(
            s,
            417.,
            556.,
            |z| layer(z, hinge(z, 417., 556.), s, 0.49),
            -s * roll * if roll * s > 0. { 15. } else { 20. },
            [0.; 3],
        ),
        "rudder" => pivot(
            world([1296.54, 898.54, 0.]),
            [0.52, 1., 0.],
            27. * deg * yaw,
            [0.; 3],
        ),
        "elevator" => axis(
            s,
            6.788,
            STABILIZER.last().unwrap()[0],
            |z| {
                geometry::scale(
                    geometry::add(tail(z, 0.7, s, true), tail(z, 0.7, s, false)),
                    0.5,
                )
            },
            24. * pitch,
            [0.; 3],
        ),
        _ => {
            if let Some(&(_, l, r)) = SPOILERS.iter().find(|&&(k, _, _)| k == key) {
                let assist = if l > 86. && r < 409. {
                    32. * smooth(-s * roll, 0., 1.)
                } else {
                    0.
                };
                let angle = (48. * spoiler).max(assist);
                axis(
                    s,
                    l + if l == 222. { 0.58 } else { 0.19 },
                    r - 0.19,
                    |z| layer(z, pocket(z, l, r) + 1.06 / chord(z), s, 0.995),
                    angle,
                    [0.; 3],
                )
            } else {
                IDENTITY
            }
        }
    }
}
