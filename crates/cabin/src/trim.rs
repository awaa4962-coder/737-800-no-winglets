//! Inboard liners, slide packs and sill hardware, in station inches.
use super::*;
type Loop = Vec<[f64; 2]>;

pub(super) fn loft(
    b: &mut Builder,
    a: &Loop,
    z0: f64,
    c: &Loop,
    z1: f64,
    map: impl Fn(f64, f64, f64) -> Point,
) {
    for i in 0..a.len() {
        let j = (i + 1) % a.len();
        let mix = |f: f64, g: f64, t: f64| f + (g - f) * t;
        let span = |p: &Loop| (p[j][0] - p[i][0]).abs().max((p[j][1] - p[i][1]).abs());
        let along = (span(a).max(span(c)) / 2.).ceil() as usize;
        let cross = ((a[i][1] - c[i][1]).abs().max((a[j][1] - c[j][1]).abs()) / 2.).ceil() as usize;
        let (along, cross) = (along.max(1), cross.max(1));
        let point = |k: usize, r: usize| {
            let (u, v) = (k as f64 / along as f64, r as f64 / cross as f64);
            let xy = |ax| mix(mix(a[i][ax], a[j][ax], u), mix(c[i][ax], c[j][ax], u), v);
            map(xy(0), xy(1), mix(z0, z1, v))
        };
        for k in 0..along {
            for r in 0..cross {
                b.quad(
                    point(k, r),
                    point(k + 1, r),
                    point(k + 1, r + 1),
                    point(k, r + 1),
                );
            }
        }
    }
}
fn stamp(
    b: &mut Builder,
    label: usize,
    width: f64,
    height: f64,
    s: f64,
    at: impl Fn(f64, f64) -> Point,
) {
    let u = s * width / 2.;
    signs::plaque(
        b,
        label,
        [at(u, 0.), at(-u, 0.), at(-u, height), at(u, height)],
    );
}

pub fn door(out: &mut Vec<Part>, d: Opening) {
    let (id, s, x, y, w, h) = d;
    let p = |u: f64, v: f64, z| at(x + u, y + v, s, z);
    let [cx, cy, ww, hh, r] = window(d);
    let exit = id.starts_with("exit");
    let mut lever = Builder::new();
    let mut liner = Builder::new();
    let mut dark = Builder::new();
    let mut metal = Builder::new();
    let mut red = Builder::new();
    let mut labels = Builder::new();
    let mut enamel = Builder::new();
    let mut gasket = Builder::new();
    let mut step = Builder::new();
    let mut jaw = Builder::new();
    let mut gold = Builder::new();
    let mut stripe = Builder::new();
    let border = |k: f64| ring(0., h / 2., w + k, h + k, 4. + k / 2.);
    let port = |k: f64| ring(cx - x, cy - y, ww + k, hh + k, r + k / 2.);
    // A through-window reveal. Sampling long edges in station space matters,
    // especially at the sharply curved upper door corners.
    loft(&mut dark, &border(-0.18), 0.08, &border(-0.18), 1.63, p);
    loft(&mut dark, &border(-0.18), 1.63, &border(-0.89), 1.94, p);
    loft(&mut liner, &border(-0.89), 1.94, &border(-2.), 2.19, p);
    loft(&mut liner, &border(-2.), 2.19, &port(2.45), 2.19, p);
    loft(&mut enamel, &port(2.45), 2.19, &port(1.42), 2.59, p);
    loft(&mut enamel, &port(1.42), 2.59, &port(0.55), 2.55, p);
    loft(&mut dark, &port(0.55), 2.55, &port(-0.30), 1.56, p);
    // Fixed jamb. Fill the rounded corner transition into the cabin lining.
    let square = ring(0., h / 2., w + 1.35, h + 1.35, 0.2);
    loft(&mut gasket, &border(0.), 2.51, &square, 2.96, p);
    loft(&mut gasket, &border(0.12), -0.25, &border(0.84), -0.27, p);
    loft(&mut jaw, &border(0.85), -0.23, &border(1.24), -0.17, p);
    for side in [-1., 1.] {
        for f in [0.17, 0.42, 0.68, 0.82] {
            let a = side * (w * 0.5 + 0.31);
            let b = side * (w * 0.5 - 0.38);
            let dy = f * h;
            jaw.cuboid(p(a, dy, 1.79), [0.77 * INCH, 2.3 * INCH, 1.81 * INCH]);
            step.cylinder(p(a, dy, 1.63), p(b, dy, 1.63), 0.35 * INCH, 10);
            gasket.cylinder(
                p(b, dy, 1.63),
                p(b - side * 0.16, dy, 1.63),
                0.41 * INCH,
                10,
            );
        }
        if exit {
            continue;
        }
        let u = side * w * 0.33;
        for dx in [-1.07, 1.07] {
            for z in [3.1, 6.4] {
                jaw.cylinder(p(u + dx, 0.35, z), p(u + dx, 0.397, z), 0.117 * INCH, 10);
            }
        }
        step.cuboid(p(u, 0.14, 4.75), [2.84, 0.45, 4.2].map(|q| q * INCH));
        gasket.cuboid(p(u, 0.43, 4.75), [1.18, 0.13, 2.8].map(|q| q * INCH));
        step.tube(
            &[
                p(u - 0.72, 0.12, 4.16),
                p(u - 0.60, 0.94, 4.16),
                p(u + 0.60, 0.94, 4.16),
                p(u + 0.72, 0.12, 4.16),
            ],
            0.19 * INCH,
            7,
        );
    }
    for n in 0..6 {
        let v = 0.42 + n as f64 * 0.6;
        step.cylinder(p(-w * 0.47, 0.02, v), p(w * 0.47, 0.02, v), 0.07 * INCH, 6);
    }

    let handle = if exit { exit_latch(h) } else { h * 0.511 };
    for dy in [Some(handle), exit.then_some(6.2)].into_iter().flatten() {
        // Recessed handle with an overhung metal lever.
        let (height, radius) = if exit && dy == handle {
            (2.36, 1.10)
        } else {
            (3.18, 1.23)
        };
        let profile = |v: f64| ring(0., dy, 10. + v, height + v, radius + v / 2.);
        loft(&mut enamel, &profile(1.14), 2.18, &profile(0.36), 2.57, p);
        loft(&mut metal, &profile(0.36), 2.57, &profile(0.), 2.66, p);
        loft(&mut dark, &profile(0.), 2.66, &profile(-0.46), 2.40, p);
        // Carry the backing plate right to the curved recess lip. The ends
        // of a level plate can cut across the bezel on the tapered aft doors.
        let lip = profile(-0.46);
        for (&[a, b], &[c, d]) in lip.iter().zip(lip.iter().cycle().skip(1)) {
            dark.triangle(p(0., dy, 2.40), p(a, b, 2.40), p(c, d, 2.40));
        }
        // NG evacuation hatch: an upper rotating red release with two
        // ferrules, and a fixed finger pocket moulded into the lower trim.
        if exit {
            if dy == handle {
                for k in [-1., 1.] {
                    let x = k * 4.08;
                    metal.cylinder(
                        p(x, dy + 0.51, 2.43),
                        p(x, dy + 0.51, 2.79),
                        0.30 * INCH,
                        12,
                    );
                    lever.cylinder(
                        p(x, dy + 0.51, 2.60),
                        p(x * 0.9, dy - 0.26, 3.09),
                        0.22 * INCH,
                        14,
                    );
                }
                lever.cylinder(
                    p(-3.76, dy - 0.26, 3.09),
                    p(3.76, dy - 0.26, 3.09),
                    0.345 * INCH,
                    22,
                );
                for i in -14..=14 {
                    let a = i as f64 * 0.23;
                    lever.cylinder(
                        p(a, dy - 0.26, 3.09),
                        p(a + 0.041, dy - 0.26, 3.09),
                        0.361 * INCH,
                        12,
                    );
                }
            } else {
                let lip = |k: f64| ring(0., dy - 0.72, 9.85 - k, 1.87 - k, 0.84 - k / 2.);
                loft(&mut enamel, &lip(0.), 2.62, &lip(0.43), 3.04, p);
                let edge = lip(0.43);
                for (&[a, b], &[c, d]) in edge.iter().zip(edge.iter().cycle().skip(1)) {
                    enamel.triangle(p(0., dy - 0.72, 3.09), p(a, b, 3.04), p(c, d, 3.04));
                }
            }
        } else {
            // The latch spindle is fixed. A broad, tapered, rolled-edge
            // handle and its cap rotate as one rigid part above the spindle.
            for k in [-1., 1.] {
                metal.cylinder(p(k * 4.18, dy, 2.4), p(k * 4.18, dy, 2.48), 0.145 * INCH, 8);
            }
            for (a, b, r) in [(2.36, 2.75, 1.32), (2.75, 2.94, 1.13), (2.94, 3.12, 0.86)] {
                metal.cylinder(p(0., dy, a), p(0., dy, b), r * INCH, 32);
            }
            let blade = |d: f64| ring(s * 1.74, dy, 7.63 - d, 1.17 - d, 0.515 - d / 2.);
            loft(&mut lever, &blade(0.26), 3.02, &blade(0.), 3.32, p);
            loft(&mut lever, &blade(0.), 3.32, &blade(0.22), 3.57, p);
            for (k, z) in [(0.26, 3.02), (0.22, 3.57)] {
                let side = blade(k);
                for (&[a, b], &[c, d]) in side.iter().zip(side.iter().cycle().skip(1)) {
                    lever.triangle(p(s * 1.74, dy, z), p(a, b, z), p(c, d, z));
                }
            }
            lever.cylinder(p(0., dy, 3.06), p(0., dy, 3.62), 0.87 * INCH, 32);
            lever.cylinder(p(0., dy, 3.62), p(0., dy, 3.72), 0.54 * INCH, 20);
        }
    }
    emit(
        out,
        &format!("{id}/{}", if exit { "release" } else { "lever" }),
        lever,
        if exit { 0xc32b16 } else { 0xb9c2c6 },
    );
    if exit {
        stamp(&mut labels, 5, 5.7, 1.46, s, |a, b| p(a, 9.1 + b, 2.56));
        stamp(&mut labels, 0, 7.9, 2.73, s, |a, b| p(a, 11.6 + b, 2.56));
    } else {
        // Plaques sit above a constant-depth curved liner. Clear the frame
        // and reveal on both the taller entry and shorter service doors.
        let cy = cy - y;
        stamp(&mut labels, 0, 7.9, 2.73, s, |a, b| p(a, h - 6.95 + b, 2.6));
        let flag = cy + hh / 2. + 1.99;
        stamp(&mut labels, 3, 11., 1.41, s, |a, b| p(a, flag + b, 2.61));
        for side in [-1., 1.] {
            let end = side * 6.45;
            red.quad(
                p(side * 5.4, flag, 2.58),
                p(end, flag, 2.58),
                p(end, flag + 1.41, 2.58),
                p(side * 5.4, flag + 1.41, 2.58),
            );
            let stud = |z| p(side * 6., flag + 0.7, z);
            metal.cylinder(stud(2.16), stud(2.69), 0.23 * INCH, 8);
        }
        stamp(&mut labels, 1, 4.8, 1.19, s, |a, b| {
            p(a, handle + 2.29 + b, 2.58)
        });
        let limit = 0.396 * w;
        let arc_h = cy - handle;
        for sign in [-s, s] {
            let arc: Vec<_> = (0..=24)
                .map(|i| {
                    let a = i as f64 / 24. * 1.21;
                    p(sign * limit * a.cos(), handle + arc_h * a.sin(), 2.51)
                })
                .collect();
            red.tube(&arc, 0.31 * INCH, 7);
            if sign == -s {
                red.triangle(
                    p(sign * limit, handle - 1.84, 2.62),
                    p(sign * limit - 1.04, handle + 0.8, 2.62),
                    p(sign * limit + 1.04, handle + 0.8, 2.62),
                );
            }
        }
        let grip = s * w * 0.378;
        enamel.tube(
            &[
                p(grip, cy + 1.8, 2.2),
                p(grip, cy + 2.3, 3.65),
                p(grip, cy + 3., 4.1),
                p(grip, cy + 7.31, 4.1),
                p(grip, cy + 8.36, 3.7),
                p(grip, cy + 8.96, 2.2),
            ],
            0.55 * INCH,
            9,
        );
        // Fit a single plane to the lower leaf. At the aft doors, the sill
        // and the girt bar are well inboard of the skin at mid-pack height.
        let anchor = p(0., 0., 0.);
        let z = anchor[2];
        let dx = (p(w * 0.42, 3., 0.)[2] - p(-w * 0.42, 3., 0.)[2]) / (0.84 * w * INCH);
        let dy = (p(0., 27., 0.)[2] - z) / (27. * INCH);
        let offset = |u: f64, v: f64| dx * (u - anchor[0]) + dy * (v - anchor[1]);
        let face = |u: f64, v: f64, depth: f64| {
            let mut q = p(u, v, 0.);
            q[2] = z - s * depth * INCH;
            q
        };
        let cy = 15.;
        let shell = |e: f64| ring(0., cy, w * 0.821 + e, 24. + e, 3. + e / 2.);
        loft(&mut dark, &shell(0.), 2.15, &shell(0.), 3.35, p);
        let lip = shell(-0.19);
        for i in 0..lip.len() {
            let j = (i + 1) % lip.len();
            let t = |k: usize| p(lip[k][0], lip[k][1], 3.29);
            let f = |k: usize| {
                let [a, b, c] = face(lip[k][0], lip[k][1], 6.25);
                [a, b, c + offset(a, b)]
            };
            enamel.quad(t(i), t(j), f(j), f(i));
        }
        let starts =
            [&enamel, &gold, &dark, &metal, &stripe, &red, &labels].map(|b| b.mesh.positions.len());
        for (d0, e0, d1, e1) in [
            (6.25, -0.19, 7.51, -0.56),
            (7.51, -0.56, 8.23, -1.24),
            (8.23, -1.24, 8.61, -2.82),
        ] {
            loft(&mut enamel, &shell(e0), d0, &shell(e1), d1, face);
        }
        // Recess rather than an applique. The opening and front cap share
        // exactly the same boundary, even after the aft-door plane correction.
        let u = -s * w * 0.26;
        let bezel = |e: f64| ring(u, 21.45, 4.19 + e, 4.88 + e, 0.95 + e / 2.);
        loft(&mut enamel, &shell(-2.82), 8.61, &bezel(0.), 8.61, face);
        loft(&mut gold, &bezel(0.), 8.61, &bezel(-0.16), 8.68, face);
        loft(&mut gold, &bezel(-0.16), 8.68, &bezel(-0.85), 8.68, face);
        loft(&mut dark, &bezel(-0.85), 8.68, &bezel(-1.04), 7.63, face);
        let meter = |z| face(u, 21.45, z);
        let base = bezel(-1.04);
        for (&[a, b], &[c, d]) in base.iter().zip(base.iter().cycle().skip(1)) {
            dark.triangle(meter(7.63), face(a, b, 7.63), face(c, d, 7.63));
        }
        for i in [-1., 1.] {
            for j in [-1., 1.] {
                let screw = |d| face(u + i * 1.66, 21.45 + j * 1.92, d);
                metal.cylinder(screw(8.66), screw(8.73), 0.099 * INCH, 10);
                dark.cylinder(screw(8.73), screw(8.74), 0.043 * INCH, 6);
            }
        }
        metal.cylinder(meter(7.59), meter(8.14), 1.42 * INCH, 40);
        dark.cylinder(meter(8.14), meter(8.2), 1.31 * INCH, 40);
        stripe.cylinder(meter(8.20), meter(8.23), 1.19 * INCH, 40);
        for i in -12_i32..=12 {
            let a = i as f64 * 0.178;
            let radial = |n: f64| face(u + a.sin() * n, 21.45 + a.cos() * n, 8.262);
            let tick = if i.abs() >= 9 { &mut red } else { &mut dark };
            tick.cylinder(
                radial(if i % 3 == 0 { 0.78 } else { 0.96 }),
                radial(1.123),
                0.028 * INCH,
                6,
            );
        }
        red.triangle(
            face(u - 0.078, 21.46, 8.34),
            face(u + 0.46, 22.3, 8.34),
            face(u + 0.078, 21.39, 8.34),
        );
        dark.cylinder(meter(8.24), meter(8.4), 0.143 * INCH, 12);
        for k in [-1., 1.] {
            let a = k * (w * 0.33);
            metal.cuboid(face(a, 5.15, 8.69), [1.24, 1.22, 0.18].map(|v| v * INCH));
            dark.cylinder(face(a, 5.15, 8.76), face(a, 5.15, 8.80), 0.28 * INCH, 8);
            metal.cylinder(face(a, 5.15, 8.8), face(a, 5.15, 8.85), 0.152 * INCH, 6);
        }
        stamp(&mut labels, 4, 9.9, 1.36, s, |a, b| {
            face(s * 2.02 + a, 20.71 + b, 8.77)
        });
        enamel.cylinder(
            face(-0.33 * w, 10., 8.83),
            face(0.33 * w, 10., 8.83),
            0.48 * INCH,
            9,
        );
        dark.cylinder(
            face(-0.33 * w, 9.58, 8.7),
            face(0.33 * w, 9.58, 8.7),
            0.1 * INCH,
            5,
        );
        metal.cylinder(
            face(-w * 0.42, 1.82, 4.),
            face(w * 0.42, 1.82, 4.),
            0.43 * INCH,
            10,
        );
        for s in [-1., 1.] {
            metal.cylinder(
                face(s * w * 0.304, 1.82, 4.),
                face(s * w * 0.304, 3.86, 4.),
                0.31 * INCH,
                8,
            );
            dark.cylinder(
                face(s * w * 0.365, 1.82, 4.),
                face(s * w * 0.287, 1.82, 4.),
                0.54 * INCH,
                10,
            );
        }
        stripe.cuboid(face(0., 1.85, 4.), [w * 0.53, 1.62, 1.21].map(|v| v * INCH));
        stamp(&mut labels, 2, 12.4, 1.39, s, |a, b| {
            face(a, 1.16 + b, 4.72)
        });
        // Carry the gauge, markings and bar with the face. The inverse
        // transpose keeps their lighting consistent with the tilted surface.
        for (builder, start) in [
            &mut enamel,
            &mut gold,
            &mut dark,
            &mut metal,
            &mut stripe,
            &mut red,
            &mut labels,
        ]
        .into_iter()
        .zip(starts)
        {
            let m = &mut builder.mesh;
            for (v, n) in m.positions[start..].iter_mut().zip(&mut m.normals[start..]) {
                v[2] += offset(v[0] as f64, v[1] as f64) as f32;
                let [a, b, c] = n.map(f64::from);
                *n = geometry::unit([a - dx * c, b - dy * c, c]).map(|x| x as f32);
            }
        }
    }
    for (name, b, c) in [
        ("liner", liner, 0xe5e3d9),
        ("handles", metal, 0xb9c2c6),
        ("grip", dark, 0x343b3e),
        ("cover", enamel, 0xfaf9f4),
        ("arc", red, 0xb52c1d),
        ("pressure-window", gold, 0xd4a52e),
        ("girt", stripe, 0xe1d6b0),
        ("placards", labels, 0xffffff),
    ] {
        emit(out, &format!("{id}/{name}"), b, c)
    }
    for (name, b, c) in [
        ("stop", step, 0xb9c2c6),
        ("threshold", jaw, 0x747b7b),
        ("seal", gasket, 0x212d32),
    ] {
        emit(out, &format!("jamb/{id}/{name}"), b, c)
    }
}
