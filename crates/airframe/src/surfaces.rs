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

// The spoiler break at station 86 passes through the landing light. Use
// both span grids for the cut edge and its return, including the end points.
pub(super) const LAMP: [(f64, f64, usize); 2] = [(81.8, 86., 5), (86., 99.4, 14)];
pub(super) fn leading(z: f64, u: f64, s: f64, top: bool) -> Point {
    let side = if top { 1. } else { -1. };
    let start = if (81.8..=99.4).contains(&z) {
        let q = ((z - 90.6) / 8.8).clamp(-1., 1.);
        let half = 0.303 * (1. - q * q).sqrt() * (1. + 0.19 * q);
        ((0.065 - 0.13 * q + side * half) * 0.5).sin()
    } else {
        0.
    };
    let t = mix(start, side * 0.13_f64.sqrt(), u);
    wing_point(z, t * t, s, t >= 0.)
}
fn tail(z: f64, u: f64, s: f64, top: bool) -> Point {
    let [_, le, te, lo, hi] = sample(STABILIZER, z).unwrap();
    world([
        mix(le, te, u),
        (lo + hi) * 0.5 + (if top { 1. } else { -1. }) * (hi - lo) * foil(u),
        z * s,
    ])
}
pub(super) fn fin(h: f64, u: f64, s: f64) -> Point {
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
pub(super) fn pylon(s: f64, trim: &mut Builder) -> Part {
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
    let shell = |t: f64, u: f64| {
        let [x, lo, hi, w] = sample(&sections, 472. + 237. * t).unwrap();
        let (v, c) = (2. * PI * u).sin_cos();
        let z = 191.5 + w * c.signum() * c.abs().powf(0.72);
        let [_, le, te, bottom, crown] = sample(WING, z).unwrap();
        // Ease the crown below the leading-edge centre *before* it meets the
        // airfoil. At the nose both wing skins coincide, so the usual overlap
        // allowance for the lower skin would otherwise break through the top.
        let hi = mix(hi, mix(bottom, crown, 0.40), smooth(x, le - 19., le));
        let top = contracts::station(wing_point(
            z,
            ((x - le) / (te - le)).clamp(0., 1.),
            s,
            false,
        ))[1]
            + 2.5;
        world([
            x,
            mix(
                lo,
                mix(hi, top, smooth(x, le, le + 19.)),
                (1. + v.signum() * v.abs().powf(0.74)) / 2.,
            ),
            s * z,
        ])
    };
    // At theta=0 the two tangents point aft and up. Their cross product
    // points outboard on the port side. Only the mirrored shell reverses.
    surface(&mut p, 48, 24, s < 0., shell);
    let shields = [29, 31, 34, 36, 38, 40, 43];
    // Alternate the finish of the actual shield facets. Duplicate their
    // shared vertices only at the finish change, with no coincident skin.
    for pair in shields.windows(2).step_by(2) {
        for row in pair[0]..pair[1] {
            for col in [14, 15, 20, 21] {
                let k = (row * 24 + col) * 6;
                for i in k..k + 6 {
                    let v = p.mesh.indices[i] as usize;
                    p.mesh.indices[i] = p.vertex(
                        p.mesh.positions[v].map(f64::from),
                        p.mesh.normals[v].map(f64::from),
                        [-3., 0.],
                    );
                }
            }
        }
    }
    for side in [1., -1.] {
        // Interpolate on the rendered triangles. The analytic ellipse can
        // stand off the 24-sided shell by more than the panel seam width.
        let point = |x: f64, a: f64| {
            let row = (x - 472.) * 48. / 237.;
            let col = (if side > 0. { a } else { PI - a }).rem_euclid(2. * PI) * 12. / PI;
            let k = row as usize * 25 + col as usize;
            let (r, c) = (row.fract(), col.fract());
            let v = |i: usize| contracts::station(p.mesh.positions[k + i].map(f64::from));
            let (start, mid, end) = (v(0), v(if r > c { 25 } else { 1 }), v(26));
            let mut q = std::array::from_fn(|i| {
                start[i] * (1. - r.max(c)) + mid[i] * (r - c).abs() + end[i] * r.min(c)
            });
            q[2] += s * side * 0.075;
            q
        };
        let mut patch = |x, a, w, h| {
            let dx = s * side * w;
            trim.quad(
                point(x - dx, a - h),
                point(x + dx, a - h),
                point(x + dx, a + h),
                point(x - dx, a + h),
            );
        };
        for (x, w, a, h) in [
            (505., 5.5, 0.1, 0.29),
            (524., 7., 0.03, 0.38),
            (545., 8., 0.01, 0.35),
            (565., 7.6, 0.12, 0.37),
            (588., 7., -0.12, 0.42),
            (608., 5.8, -0.28, 0.24),
            (628., 5.5, -0.25, 0.27),
        ] {
            for sign in [-1., 1.] {
                for j in 0..8 {
                    let t = (j as f64 + 0.5) * 0.25 - 1.;
                    patch(x + w * t, a + sign * h, w * 0.125, 0.008);
                    patch(x + sign * w, a + h * t, 0.074, h * 0.125);
                }
                for dx in [-0.86, 0., 0.86] {
                    patch(x + w * dx, a + sign * h * 0.79, 0.14, 0.013);
                }
            }
        }
        for row in shields {
            let x = 472. + 237. * row as f64 / 48.;
            for i in 0..6 {
                let a = -0.97 + 0.075 * i as f64;
                patch(x, a, 0.085, 0.0375);
                patch(x + 0.65, a, 0.095, 0.009);
            }
        }
    }
    for t in [0., 1.] {
        let mid = geometry::scale(geometry::add(shell(t, 0.), shell(t, 0.5)), 0.5);
        for j in 0..24 {
            let a = shell(t, j as f64 / 24.);
            let b = shell(t, (j + 1) as f64 / 24.);
            if (t == 0.) == (s > 0.) {
                p.triangle(mid, a, b);
            } else {
                p.triangle(mid, b, a);
            }
        }
    }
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
        if top {
            outline(b, 9, 4, 0, [true, true]);
        }
        let edge = if top { 0. } else { 1. };
        surface(b, 9, 1, (s > 0.) != top, |t, k| {
            xyz(t, edge, mix(0.91, 1., k))
        });
        surface(b, 4, 1, (s > 0.) == top, |u, k| {
            xyz(edge, u, mix(0.91, 1., k))
        });
    }
}

// A narrow painted strip on each moving panel, following the exact upper
// grid. Only true bay boundaries receive an end seam, not every loft cut.
fn outline(b: &mut Builder, rows: usize, cols: usize, start: usize, ends: [bool; 2]) {
    let stride = cols + 1;
    let first = b.mesh.positions.len() - (rows + 1) * stride;
    let mut line = |i: usize, j: usize, k: usize, l: usize| {
        let point = |idx: usize| {
            let mut q = b.mesh.positions[first + idx].map(f64::from);
            q[1] += 0.014 * INCH;
            q
        };
        let [a, c, d, e] = [i, j, k, l].map(point);
        let inset = |p, q| geometry::add(p, geometry::scale(unit(sub(q, p)), 0.258 * INCH));
        let mut face = [a, c, inset(c, d), inset(a, e)];
        if cross(sub(c, a), sub(e, a))[1] < 0. {
            face.reverse();
        }
        b.quad_uv(face, [[-4., 0.]; 4]);
    };
    for i in 0..rows {
        for (j, k) in [(start, start + 1), (cols, cols - 1)] {
            let p = i * stride + j;
            let q = i * stride + k;
            line(p, p + stride, q + stride, q);
        }
    }
    for (end, i, j) in [(ends[0], 0, 1), (ends[1], rows, rows - 1)] {
        if end {
            for col in start..cols {
                let p = i * stride + col;
                let q = j * stride + col;
                line(p, p + 1, q + 1, q);
            }
        }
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
    let rows = LAMP
        .iter()
        .find(|p| p.0 == a)
        .map_or((((b - a) / 8.).ceil() as usize).max(3), |p| p.2);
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
                leading(at(v), u, s, top)
            });
            if top && slat == "slat" {
                outline(
                    groups.get_mut(slat).unwrap(),
                    rows,
                    8,
                    6,
                    [[212., 325., 433., 542.].contains(&a), b == 650.],
                );
            }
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
        if top && flap != "wing" {
            outline(
                groups.get_mut(aft).unwrap(),
                rows,
                if aft == flap { 5 } else { 4 },
                0,
                [
                    [79., 198., 417.].contains(&a),
                    [198., 412., 556.].contains(&b),
                ],
            );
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
        60.0_f64, 79., 81.8, 86., 99.4, 103., 132., 143., 179., 182., 198., 212., 222., 264., 311.,
        325., 359., 409., 412., 417., 433., 542., 556., 650., 660., 670., 675.45,
    ];
    for pair in cuts.windows(2) {
        skins(&mut groups, s, pair[0], pair[1]);
    }
    for (name, l, r) in SPOILERS {
        spoiler_panel(groups.entry(name).or_default(), s, l, r);
    }
    for (name, body) in &mut groups {
        if !matches!(*name, "wing" | "krueger" | "leading") {
            super::engravings::moving(body, s, name);
        }
    }
    parts.extend(super::engravings::add_wing(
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

#[cfg(test)]
mod tests {
    use super::*;
    use contracts::{station, MeshData};
    use geometry::dot;

    // Front-facing triangle hits as seen looking aft from the nose.
    fn ray(mesh: &MeshData, y: f64, z: f64) -> Option<f64> {
        mesh.indices
            .as_chunks::<3>()
            .0
            .iter()
            .filter_map(|tri| {
                let [a, b, c] = tri.map(|i| station(mesh.positions[i as usize].map(f64::from)));
                let u = sub(b, a);
                let v = sub(c, a);
                let det = cross(u, v)[0];
                if det >= -1e-8 {
                    return None;
                }
                let w = [0., y - a[1], z - a[2]];
                let l = cross(w, v)[0] / det;
                let r = cross(u, w)[0] / det;
                (l >= -1e-7 && r >= -1e-7 && l + r <= 1.0000001)
                    .then_some(a[0] + u[0] * l + v[0] * r)
            })
            .min_by(f64::total_cmp)
    }

    #[test]
    fn both_lenses_visible_behind_each_leading_edge() {
        let parts = crate::build(&[]);
        let mesh = |name: &str| &parts.iter().find(|p| p.id == name).unwrap().mesh;
        for (s, hand) in [(1., "l"), (-1., "r")] {
            let skin = mesh(&format!("leading/{hand}"));
            for z in [87.58, 95.1] {
                let [a, b] = [false, true].map(|top| station(leading(z, 0., s, top)));
                let y = (a[1] + b[1]) * 0.5;
                let x = station(wing_point(z, 0., s, true))[0];
                let lens = ray(mesh("landing-light"), y, z * s).unwrap();
                let return_wall = ray(mesh("external-trim"), y, z * s).unwrap();
                assert!(ray(skin, y, z * s).is_none());
                assert!(x < lens && lens < return_wall);
            }
            for z in [80., 101.] {
                let [x, y, z] = station(wing_point(z, 0., s, true));
                assert!((ray(skin, y, z).unwrap() - x).abs() < 0.3);
            }
        }
    }

    #[test]
    fn pylon_exterior_survives_back_face_culling() {
        for side in [-1., 1.] {
            let mut seams = Builder::new();
            let p = pylon(side, &mut seams).mesh;
            let seams = seams.finish();
            seams.validate().unwrap();
            for (q, n) in seams.positions.iter().zip(&seams.normals) {
                let [x, y, z] = q.map(f64::from);
                assert!((z - side * 191.5) * f64::from(n[2]) > 0.);
                let [_, le, te, _, _] = sample(WING, z.abs()).unwrap();
                if x >= le {
                    let top = wing_point(z.abs(), (x - le) / (te - le), side, true);
                    assert!(y < station(top)[1], "panel at {x}, {z}");
                }
            }
            for i in 1..48 {
                let outer = i * 25;
                let inner = outer + 12;
                for j in [outer, inner] {
                    let lateral = p.positions[j][2] as f64 - side * 191.5 * INCH;
                    assert!(lateral * p.normals[j][2] as f64 > 0.);
                }
            }
            for tri in p.indices.as_chunks::<3>().0 {
                let [a, b, c] = tri.map(|i| p.positions[i as usize].map(f64::from));
                let normal = cross(sub(b, a), sub(c, a));
                let sum = tri.iter().fold([0.; 3], |s, &i| {
                    geometry::add(s, p.normals[i as usize].map(f64::from))
                });
                assert!(dot(normal, sum) > 0.);
                for step in 0..=4 {
                    let [x, y, z] = contracts::station(std::array::from_fn(|i| {
                        mix(a[i], b[i], step as f64 / 4.)
                    }));
                    let [_, le, te, _, _] = sample(WING, z.abs()).unwrap();
                    if x >= le {
                        let top = wing_point(z.abs(), (x - le) / (te - le), side, true);
                        assert!(y < station(top)[1], "pylon through wing at x={x}, z={z}");
                    }
                }
            }
        }
    }

    #[test]
    fn surface_finishes_are_per_triangle_and_follow_moving_panels() {
        let parts = crate::build(&[]);
        for p in &parts {
            let expected = match p.id.split('/').next().unwrap() {
                "belly-antennas" => -5.,
                "pylon" => -3.,
                "aileron" | "slat" | "flap-in-aft" | "flap-out-aft" => -4.,
                x if x.starts_with("spoiler-") || x.starts_with("track-") => -4.,
                _ => continue,
            };
            let mut found = false;
            for tri in p.mesh.indices.as_chunks::<3>().0 {
                let uv = tri.map(|k| p.mesh.uvs[k as usize]);
                if uv.contains(&[expected, 0.]) {
                    assert_eq!(uv, [[expected, 0.]; 3], "{}", p.id);
                    found = true;
                }
            }
            assert!(found, "{}", p.id);
        }
    }

    #[test]
    fn main_well_overlaps_both_skins_but_only_the_lower_faces_down() {
        let parts = crate::build(&[]);
        for (hand, s) in [("l", 1.), ("r", -1.)] {
            let wing = &parts
                .iter()
                .find(|p| p.id == format!("wing/{hand}"))
                .unwrap()
                .mesh;
            let mut found = [false; 2];
            for tri in wing.indices.as_chunks::<3>().0 {
                let [a, b, c] = tri.map(|i| station(wing.positions[i as usize].map(f64::from)));
                let [x, y, z] = geometry::scale(geometry::add(a, geometry::add(b, c)), 1. / 3.);
                let z = s * z;
                if !(677.5..=718.2).contains(&x) || z > 131. {
                    continue;
                }
                let n = unit(cross(sub(b, a), sub(c, a)));
                if n[1].abs() < 0.5 {
                    continue;
                }
                let leading = station(wing_point(z, 0., s, true))[0];
                let trailing = station(wing_point(z, 1., s, true))[0];
                let mid = station(layer(z, (x - leading) / (trailing - leading), s, 0.5))[1];
                let upper = y > mid;
                found[usize::from(upper)] = true;
                assert_eq!(n[1] > 0., upper);
                assert!(tri
                    .iter()
                    .all(|&i| (wing.normals[i as usize][1] > 0.) == upper));
            }
            assert_eq!(found, [true; 2]);
        }
    }
}
