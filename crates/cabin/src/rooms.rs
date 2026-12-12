//! Cabin sections are shared between opposite doors. The sidewall breaks
//! are taken from the same aperture table as the external fuselage loft.
use super::*;
fn block(b: &mut Builder, c: Point, d: Point) {
    b.cuboid(world(c), d.map(|n| n * INCH))
}
fn tube(b: &mut Builder, path: &[Point], r: f64) {
    b.tube(
        &path.iter().copied().map(world).collect::<Vec<_>>(),
        r * INCH,
        8,
    )
}
fn wall_x(b: &mut Builder, x: f64, y: f64, z: f64, h: f64, w: f64) {
    both(
        b,
        [[x, y, z], [x, y + h, z], [x, y + h, z + w], [x, y, z + w]].map(world),
    )
}
fn tag_x(b: &mut Builder, id: usize, p: Point, w: f64, h: f64, sign: f64) {
    let [x, y, z] = p;
    let a = w * sign / 2.;
    signs::plaque(
        b,
        id,
        [
            [x, y, z + a],
            [x, y, z - a],
            [x, y + h, z - a],
            [x, y + h, z + a],
        ]
        .map(world),
    )
}
fn breaks(a: f64, b: f64, s: f64) -> Vec<f64> {
    let mut cuts = vec![a, b];
    for (_, side, x, _, w, _) in DOORS {
        if side == s {
            for u in [x - w / 2. - 0.4, x + w / 2. + 0.4] {
                if a < u && u < b {
                    cuts.push(u);
                }
            }
        }
    }
    let mut u = a + 9.;
    while u < b {
        cuts.push(u);
        u += 9.;
    }
    cuts.sort_by(f64::total_cmp);
    cuts
}
fn sidewall(b: &mut Builder, x0: f64, x1: f64, y0: f64, y1: f64, s: f64) {
    let mut ys = vec![y0, y1];
    for (_, side, _, y, _, h) in DOORS {
        if s == side {
            for u in [y - 0.4, y + h + 0.4] {
                if u > y0 && u < y1 {
                    ys.push(u)
                }
            }
        }
    }
    let mut y = y0 + 4.;
    while y < y1 {
        ys.push(y);
        y += 4.
    }
    ys.sort_by(f64::total_cmp);
    ys.dedup();
    for xs in breaks(x0, x1, s).windows(2) {
        let (l, r) = (xs[0], xs[1]);
        for pair in ys.windows(2) {
            let (a, z) = (pair[0], pair[1]);
            let middle = (a + z) / 2.;
            if DOORS.iter().any(|&(_, side, x, y, w, h)| {
                s == side
                    && ((l + r) / 2. - x).abs() < w / 2. + 0.4
                    && middle > y - 0.4
                    && middle < y + h + 0.4
            }) {
                continue;
            }
            both(
                b,
                [
                    at(l, a, s, 2.8),
                    at(r, a, s, 2.8),
                    at(r, z, s, 2.8),
                    at(l, z, s, 2.8),
                ],
            );
        }
    }
}
/// radius at a station, leaving an installation allowance.
fn width(x: f64, y: f64) -> f64 {
    (skin(x, y, 1.)[2] / INCH - 3.).max(0.)
}
pub fn passenger(out: &mut Vec<Part>, d: Opening) {
    let (name, x0, x1, rows): (&str, f64, f64, &[f64]) = if d.2 < 450. {
        ("forward", 74., 225., &[178., 208.])
    } else if d.2 > 900. {
        ("aft", 1062., 1252., &[1078., 1109., 1140.])
    } else {
        ("overwing", 530., 687., &[550., 574., 612., 650., 676.])
    };
    let mut lining = Builder::new();
    let mut steel = Builder::new();
    let mut floor = Builder::new();
    let mut lamps = Builder::new();
    let mut dark = Builder::new();
    let mut seats = Builder::new();
    let mut red = Builder::new();
    let mut labels = Builder::new();
    for s in [-1., 1.] {
        sidewall(&mut lining, x0, x1, 808.5, 882., s);
        for station in breaks(x0, x1, s).windows(2) {
            let (a, b) = (station[0], station[1]);
            let q = |x: f64, y: f64| at(x, y, s, 2.8);
            let mid = |x, y| world([x, y, 0.]);
            both(
                &mut floor,
                [mid(a, 808.5), mid(b, 808.5), q(b, 808.5), q(a, 808.5)],
            );
            let edge = |x: f64, t: f64| {
                let [x, y, z] = q(x, 882.);
                [x, y + 4.1 * INCH * (1. - t * t), t * z]
            };
            for j in 0..6 {
                let t = j as f64 / 6.;
                let u = t + 1. / 6.;
                both(
                    &mut lining,
                    [edge(a, t), edge(b, t), edge(b, u), edge(a, u)],
                );
            }
        }
        let (mut u, v) = (rows[0] - 14., (rows[rows.len() - 1] + 16.).min(x1));
        while u < v {
            let next = (u + 38.).min(v);
            let profile = |x: f64, t: f64| {
                world([x, 865. + 13.6 * t * t, s * (width(x, 865.) - 3. - 18. * t)])
            };
            for j in 0..7 {
                let t = j as f64 / 7.;
                let r = t + 1. / 7.;
                both(
                    &mut lining,
                    [
                        profile(u, t),
                        profile(next - 0.25, t),
                        profile(next - 0.25, r),
                        profile(u, r),
                    ],
                );
            }
            steel.tube(
                &[profile(u + 0.15, 0.58), profile(next - 0.3, 0.58)],
                0.16 * INCH,
                6,
            );
            lamps.tube(&[profile(u, 1.), profile(next, 1.)], 0.88 * INCH, 8);
            u = next;
        }
        for &sx in rows {
            for n in 0..3 {
                let z = s * (20. + 17.6 * n as f64);
                block(&mut dark, [sx + 7.4, 837.5, z], [2.9, 29., 16.6]);
                block(&mut seats, [sx + 5.6, 837.6, z], [2., 27., 15.9]);
                seats.ellipsoid(
                    world([sx + 3.7, 849.4, z]),
                    [2.4 * INCH, 4.5 * INCH, 7.8 * INCH],
                    10,
                );
                block(&mut seats, [sx - 1.4, 825., z], [17., 4., 16.4]);
                block(&mut steel, [sx, 822.2, z], [14., 1.3, 16.5]);
                for k in [-1., 1.] {
                    if n == 0 || k > 0. {
                        let side = z + s * 8.65 * k;
                        tube(
                            &mut steel,
                            &[
                                [sx + 4., 824., side],
                                [sx + 4., 831., side],
                                [sx - 6., 831., side],
                            ],
                            0.56,
                        );
                        block(&mut dark, [sx - 1., 831.7, side], [12., 1.3, 1.5]);
                    }
                }
                if n != 1 {
                    tube(
                        &mut steel,
                        &[
                            [sx - 5., 808.6, z],
                            [sx - 2., 822., z],
                            [sx + 3., 822., z],
                            [sx + 5., 808.6, z],
                        ],
                        0.77,
                    );
                }
            }
        }
    }
    // Galley faces point towards the door aisle. The flight-deck partition
    // stays in front of the forward galley, the jumpseats remain folded.
    if name != "overwing" {
        let front = name == "forward";
        let (gx, dx, partition) = if front {
            (95., 1., 156.)
        } else {
            (1216., -1., 1158.)
        };
        let g = |a: f64| gx + dx * a;
        wall_x(&mut lining, g(-17.), 808.5, -27., 68., 54.);
        let deck = if front { 11 } else { 10 };
        block(&mut dark, [g(-15.), 840., 0.], [1.4, 63., 23.]);
        tag_x(&mut labels, deck, [g(-14.), 852., 0.], 14., 2., dx);
        block(&mut steel, [g(-13.8), 837., 7.], [0.7, 1.1, 4.6]);
        for s in [-1., 1.] {
            block(&mut lining, [g(-8.), 838.5, 24. * s], [16., 60., 22.]);
            block(&mut steel, [g(0.4), 841.8, 24. * s], [2.5, 1., 22.]);
            for (j, y) in [818., 833., 850., 862.].into_iter().enumerate() {
                let h = if j < 2 { 13.75 } else { 10.64 };
                block(&mut dark, [g(0.3), y, 24. * s], [0.83, h, 20.]);
                block(
                    &mut steel,
                    [g(1.), y - h / 2. + 1.75, 24. * s],
                    [0.74, 1.1, 10.],
                );
                if j >= 2 {
                    tag_x(
                        &mut labels,
                        11 + j,
                        [g(0.87), y + 0.2, 24. * s],
                        8.,
                        1.76,
                        dx,
                    );
                } else {
                    block(&mut red, [g(1.2), y + h / 2., s * 30.], [1.3, 3., 1.]);
                    block(&mut steel, [g(1.3), y + h / 2., s * 30.], [1.6, 0.83, 0.83]);
                }
            }
            let z = s * 32.;
            block(&mut lining, [partition, 841., z], [1.5, 64.5, 37.]);
            for dz in [-8., 8.] {
                block(
                    &mut seats,
                    [partition - dx * 1.85, 839., z + dz],
                    [2.6, 30., 15.],
                );
                block(
                    &mut dark,
                    [partition - dx * 4.1, 831.2, z + dz],
                    [2.85, 13., 14.9],
                );
                tube(
                    &mut steel,
                    &[
                        [partition - dx * 3.5, 846., z + dz - 5.],
                        [partition - dx * 5.9, 836., z + dz],
                        [partition - dx * 3.5, 846., z + dz + 5.],
                    ],
                    0.32,
                );
            }
            tag_x(&mut labels, 12, [partition - dx, 859.8, z], 16., 2., -dx);
        }
        tag_x(&mut labels, 17, [g(-13.), 872.5, 0.], 22., 3.1, dx);
    }
    for (suffix, b, c) in [
        ("panels", lining, 0xe8e6df),
        ("floor", floor, 0x4a535c),
        ("track", steel, 0xb9c2c6),
        ("seats", seats, 0x253d5d),
        ("trim", dark, 0x29323c),
        ("lamps", lamps, 0xffe8be),
        ("latches", red, 0xc93629),
        ("placards", labels, 0xffffff),
    ] {
        emit(out, &format!("room/{name}/{suffix}"), b, c)
    }
}

pub fn hold(out: &mut Vec<Part>, (id, _, x, y, w, h): Opening) {
    let front = id == "cargo-forward";
    let x0 = x - if front { 83. } else { 90. };
    let x1 = x + if front { 120. } else { 86. };
    let top = y + h + 9.2;
    let lower = |u: f64| {
        y - 0.94
            + if front {
                0.
            } else {
                0.198 * (u - x - w / 2. + 3.).max(0.)
            }
    };
    let mut liner = Builder::new();
    let mut trim = Builder::new();
    let mut floor = Builder::new();
    let mut dark = Builder::new();
    let mut light = Builder::new();
    let mut web = Builder::new();
    let mut labels = Builder::new();
    for s in [-1., 1.] {
        let cuts = breaks(x0, x1, s);
        for p in cuts.windows(2) {
            let (l, r) = (p[0], p[1]);
            let at_z = |a: f64, t: f64| {
                let u = lower(a) + (top - lower(a)) * t;
                world([a, u, s * width(a, u)])
            };
            for j in 0..15 {
                let (t, u) = (j as f64 / 15., (j + 1) as f64 / 15.);
                if s < 0.
                    && ((l + r) / 2. - x).abs() < w / 2. + 0.4
                    && u * (top - y) > 0.
                    && t * (top - y) < h + 1.4
                {
                    continue;
                }
                both(&mut liner, [at_z(l, t), at_z(r, t), at_z(r, u), at_z(l, u)]);
                if j % 6 == 2 {
                    trim.tube(&[at_z(l, t), at_z(r, t)], 0.27 * INCH, 6);
                }
                if j == 0 {
                    for k in 1..5 {
                        let a = l + (r - l) * k as f64 / 5.;
                        dark.tube(&[at_z(a, 0.015), at_z(a, 0.056)], 0.27 * INCH, 6);
                    }
                }
            }
            both(
                &mut floor,
                [
                    world([l, lower(l), 0.]),
                    world([r, lower(r), 0.]),
                    at_z(r, 0.),
                    at_z(l, 0.),
                ],
            );
            both(
                &mut liner,
                [
                    world([l, top, 0.]),
                    world([r, top, 0.]),
                    at_z(r, 1.),
                    at_z(l, 1.),
                ],
            );
            let (a, b) = (s * 15., s * 17.);
            both(
                &mut trim,
                [
                    [l, lower(l) + 0.08, a],
                    [l, lower(l) + 0.08, b],
                    [r, lower(r) + 0.08, b],
                    [r, lower(r) + 0.08, a],
                ]
                .map(world),
            );
            tube(
                &mut dark,
                &[[l, lower(l) + 0.13, s * 16.], [r, lower(r) + 0.13, s * 16.]],
                0.24,
            );
        }
        for i in -3..=4 {
            let u = x + i as f64 * 22.;
            if u > x1 {
                continue;
            }
            let path: Vec<_> = (0..=12)
                .map(|j| {
                    let a = j as f64 * std::f64::consts::TAU / 12.;
                    world([
                        u + 1.38 * a.cos(),
                        lower(u) + 0.22,
                        s * 20. + 1.38 * a.sin(),
                    ])
                })
                .collect();
            trim.tube(&path, 0.17 * INCH, 6);
        }
        let u = x + s * (w / 2. + 1.1);
        let arc: Vec<_> = (0..=16)
            .map(|i| {
                let a = i as f64 * FRAC_PI_2 / 16.;
                world([u, top - 13.5 + 10. * a.sin(), -38. - 19. * a.cos()])
            })
            .collect();
        trim.tube(&arc, 0.72 * INCH, 10);
        tube(&mut trim, &[[u, top - 3.5, -38.], [u, top - 3.5, 12.]], 0.7);
        let net_x = x + s * (w / 2. + 6.);
        for j in 0..=7 {
            let z = -35. + j as f64 * 10.;
            wall_x(
                &mut web,
                net_x,
                lower(net_x),
                z,
                top - lower(net_x) - 0.3,
                0.72,
            );
            block(&mut trim, [net_x, top - 1.4, z], [1.4, 1.7, 1.4]);
        }
        for j in 1..=4 {
            wall_x(
                &mut web,
                net_x,
                lower(net_x) + j as f64 * 8.,
                -35.,
                0.83,
                70.,
            );
        }
    }
    for u in [x0, x1] {
        for j in 0..12 {
            let a = lower(u) + (top - lower(u)) * j as f64 / 12.;
            let b = lower(u) + (top - lower(u)) * (j + 1) as f64 / 12.;
            let (v, w) = (width(u, a), width(u, b));
            both(
                &mut liner,
                [[u, a, -v], [u, a, v], [u, b, w], [u, b, -w]].map(world),
            )
        }
    }
    for u in [x - 48., x, x + 45.] {
        trim.cylinder(
            world([u, top, 17.]),
            world([u, top - 0.7, 17.]),
            3.8 * INCH,
            18,
        );
        light.cylinder(
            world([u, top - 0.7, 17.]),
            world([u, top - 0.9, 17.]),
            3.2 * INCH,
            18,
        );
        dark.cylinder(
            world([u + 8., top, 17.]),
            world([u + 8., top - 1.2, 17.]),
            1.9 * INCH,
            12,
        );
    }
    tube(
        &mut trim,
        &[[x - w / 2., top - 6., -54.], [x + w / 2., top - 6., -54.]],
        0.68,
    );
    for (i, dy, a) in [(6, top - 4.1, 30.), (7, top - 7.2, 16.)] {
        let z = width(x, dy) - 3.;
        signs::plaque(
            &mut labels,
            i,
            [
                [x + a, dy, z],
                [x - a, dy, z],
                [x - a, dy + 2.52, z],
                [x + a, dy + 2.52, z],
            ]
            .map(world),
        );
    }
    for (name, b, c) in [
        ("liner", liner, 0xdeddd3),
        ("floor", floor, 0x777d82),
        ("guides", trim, 0xb9c2c6),
        ("vents", dark, 0x343b3f),
        ("lamps", light, 0xffe8be),
        ("webbing", web, 0x3d505b),
        ("placards", labels, 0xffffff),
    ] {
        emit(out, &format!("room/{id}/{name}"), b, c)
    }
}
