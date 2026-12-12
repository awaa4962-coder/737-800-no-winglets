//! Inboard liners, slide packs and sill hardware, in station inches.
use super::*;
type Loop = Vec<[f64; 2]>;

fn loft(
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
    loft(&mut dark, &port(0.55), 2.55, &port(0.), 1.49, p);
    // Fixed jamb. Fill the rounded corner transition into the cabin lining.
    let square = ring(0., h / 2., w + 1.35, h + 1.35, 0.2);
    loft(&mut jaw, &border(0.), 0.03, &border(0.24), 2.51, p);
    loft(&mut gasket, &border(0.24), 2.51, &square, 2.96, p);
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
        let u = side * w * 0.33;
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
    let exit = id.starts_with("exit");
    let handle = if exit { h * 0.855 } else { h * 0.511 };
    for dy in [Some(handle), exit.then_some(6.2)].into_iter().flatten() {
        // Recessed handle with an overhung metal lever.
        let profile = |v: f64| ring(0., dy, 10. + v, 3.18 + v, 1.23 + v / 2.);
        loft(&mut enamel, &profile(1.14), 2.18, &profile(0.36), 2.57, p);
        loft(&mut metal, &profile(0.36), 2.57, &profile(0.), 2.66, p);
        loft(&mut dark, &profile(0.), 2.66, &profile(-0.46), 2.40, p);
        dark.cuboid(p(0., dy, 2.33), [9.53, 2.81, 0.17].map(|a| a * INCH));
        metal.tube(
            &[
                p(-4.24, dy, 2.4),
                p(-3.95, dy, 3.28),
                p(-3.59, dy, 3.45),
                p(3.59, dy, 3.45),
                p(3.95, dy, 3.28),
                p(4.24, dy, 2.4),
            ],
            0.46 * INCH,
            10,
        );
        if !exit {
            metal.cylinder(p(0., dy, 2.4), p(0., dy, 3.76), 1.11 * INCH, 16);
            dark.cylinder(p(0., dy, 3.76), p(0., dy, 3.86), 0.36 * INCH, 10);
        }
    }
    if exit {
        stamp(&mut labels, 5, 5.7, 1.46, s, |a, b| p(a, h - 3. + b, 2.56));
    } else {
        // Plaques sit above a constant-depth curved liner. Clear the frame
        // and reveal on both the taller entry and shorter service doors.
        let cy = cy - y;
        stamp(&mut labels, 0, 7.9, 2.73, s, |a, b| p(a, h - 6.95 + b, 2.6));
        stamp(&mut labels, 3, 11., 1.41, s, |a, b| {
            p(a, cy + hh / 2. + 1.99 + b, 2.61)
        });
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
        // Flat equipment face, attached to a curved door. Pack details use
        // this datum too, rather than a second offset from the fuselage.
        let z = p(0., 14., 0.)[2];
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
            let f = |k: usize| face(lip[k][0], lip[k][1], 6.25);
            enamel.quad(t(i), t(j), f(j), f(i));
        }
        for (d0, e0, d1, e1) in [
            (6.25, -0.19, 7.51, -0.56),
            (7.51, -0.56, 8.23, -1.24),
            (8.23, -1.24, 8.61, -2.82),
        ] {
            loft(&mut enamel, &shell(e0), d0, &shell(e1), d1, face);
        }
        let top = shell(-2.82);
        for i in 0..top.len() {
            let a = top[i];
            let b = top[(i + 1) % top.len()];
            enamel.triangle(
                face(0., cy, 8.61),
                face(a[0], a[1], 8.61),
                face(b[0], b[1], 8.61),
            );
        }
        let u = -s * w * 0.26;
        let meter = |z| face(u, 21.45, z);
        gold.cuboid(meter(8.69), [4.4, 5.13, 0.29].map(|v| v * INCH));
        for (b, depth, radius) in [
            (&mut dark, 8.87, 1.67),
            (&mut metal, 9.12, 1.47),
            (&mut stripe, 9.26, 1.22),
        ] {
            b.cylinder(meter(depth), meter(depth + 0.21), radius * INCH, 22);
        }
        for i in 0..11 {
            let a = (i as f64 - 5.) * 0.401;
            let radial = |n: f64| face(u + a.sin() * n, 21.45 + a.cos() * n, 9.53);
            dark.cylinder(radial(0.85), radial(1.12), 0.045 * INCH, 4);
        }
        red.cylinder(meter(9.59), face(u + 0.49, 22.23, 9.59), 0.11 * INCH, 6);
        dark.cylinder(meter(9.54), meter(9.73), 0.18 * INCH, 8);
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
