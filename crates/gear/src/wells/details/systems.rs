//! Equipment on the flared walls, shared headroom and exposed branch runs.
//! These are visual fits, not maintenance dimensions or a hydraulic schematic.
use super::*;

pub(super) fn nose_rack(k: &mut Kit) {
    // Aft wall viewed down the centreline: two hardlines and a flexible
    // harness bundle on the opposite side of the steering collar.
    for s in [-1., 1.] {
        let p = |x, y, z| [x, y, z * s];
        let h = p(89., 772.45, 14.55);
        k[FRAME].cuboid(h, [2.67, 3.67, 0.98]);
        for y in [771.12, 773.8] {
            ring(&mut k[STEEL], p(89., y, 13.91), Z, 0.24, 0.47, 6);
        }
        let amount = if s > 0. { 2 } else { 4 };
        for i in 0..amount {
            let d = i as f64 * 0.71;
            let a = p(105.8, 784.4, 7. + d);
            let b = p(104.6, 769.45, 3.28 + d);
            let line = [
                a,
                p(105.7, 782., 7. + d),
                p(105.1, 780.1, 5.8 + d),
                p(104.9, 779.6, 3.53 + d),
                p(104.7, 778., 3.28 + d),
                b,
            ];
            let r = if i == 1 && s > 0. { 0.32 } else { 0.17 };
            k[if i % 2 == 0 { STEEL } else { BLACK }].tube(&line, r, 8);
            union(k, at(b, Y, 1.8), Y, r, BRASS);
            roof_port(k, a, 788.79, r);
        }
        let lug = p(106.13, 769., 4.32);
        k[FRAME].cuboid(lug, [3.52, 1.97, 4.28]);
        for dz in [3., 5.] {
            ring(&mut k[BLACK], p(104.3, 769., dz), X, 0.52, 0.31, 14);
            ring(&mut k[STEEL], p(104.1, 769., dz), X, 0.33, 0.27, 6);
        }
        // Riveted webs on both faces of the extended jamb.
        for (x, z) in [(38., 13.42), (58., 13.46), (80., 14.29), (96., 15.20)] {
            k[FRAME].cuboid(p(x, 772., z), [1.72, 21., 0.39]);
            for n in 0..9 {
                ring(
                    &mut k[STEEL],
                    p(x, 762. + n as f64 * 2.47, z - 0.26),
                    Z,
                    0.115,
                    0.23,
                    8,
                );
            }
        }
    }
}

fn valve_bank(k: &mut Kit, x: f64, z: f64, h: f64, count: usize) {
    let p = |u, v, w| [x + u, h + v, z + w];
    let span = count as f64 * 2.12;
    k[FRAME].cuboid(p(0., (807.3 - h) * 0.5, 0.), [3.7, 807.3 - h, span + 0.82]);
    k[STEEL].cuboid(p(0., -0.19, 0.), [4.18, 0.48, span + 1.36]);
    for i in 0..count {
        let d = i as f64 * 2.12 - span * 0.5 + 1.06;
        ring(&mut k[STEEL], p(0., -1.3, d), X, 0.93, 4.4, 14);
        ring(&mut k[GREEN], p(-0.46, -1.3, d), X, 1., 1.82, 10);
        ring(&mut k[BLACK], p(1.14, -1.3, d), X, 1., 0.35, 16);
        ring(&mut k[BRASS], p(2.3, -1.3, d), X, 0.65, 0.55, 6);
        let path = [
            p(-2.2, -1.3, d),
            p(-2.78, -1.3, d),
            p(-3.17, -1.91, d),
            p(-2.96, -2.87, d),
            p(-1.91, -3.45, d),
            p(2.29, -3.45, d),
            p(3.39, -2.63, d),
            p(3.4, -1.3, d),
            p(2.4, -1.3, d),
        ];
        k[if i % 2 == 0 { BRAID } else { BLACK }].tube(&path, 0.234, 9);
        union(k, path[0], X, 0.31, VIOLET);
        k[WHITE].cuboid(p(-0.58, -2.29, d), [1.14, 0.065, 0.48]);
    }
    for s in [-1., 1.] {
        for t in [-1., 1.] {
            ring(
                &mut k[STEEL],
                p(1.61 * s, -0.51, (span * 0.5 + 0.29) * t),
                Y,
                0.18,
                0.36,
                6,
            );
        }
    }
}

pub(super) fn bay(k: &mut Kit, s: f64) {
    let p = |x, y, z| [704. + x, y, s * z];
    // Web stiffeners surround the risers at the rear of the opening.
    for x in [-22.4_f64, 22.4] {
        for h in [0., 1.] {
            let a = p(x, 783. + h * 2., 52.6);
            let b = p(x * 0.62, 795.3, 58.9 + h * 1.3);
            let c = p(x * 0.68, 780. + h * 2., 59. + h * 0.88);
            let n = unit(sub(b, a));
            k[FRAME].cylinder(a, b, 0.56, 9);
            k[FRAME].cylinder(a, c, 0.47, 9);
            k[FRAME].cylinder(c, b, 0.54, 9);
            k[FRAME].cylinder(c, at(c, X, x.signum() * 5.4), 0.55, 9);
            k[FRAME].cylinder(a, at(a, X, x.signum() * 5.7), 0.67, 9);
            k[FRAME].cylinder(b, at(b, Y, 2.39), 0.55, 9);
            ring(&mut k[STEEL], a, n, 0.86, 1.08, 6);
            ring(&mut k[STEEL], c, X, 0.88, 1.24, 12);
        }
    }
    // Spar-mounted trunnion cheeks capture the rotating transverse pin.
    for x in [3.09, 8.91] {
        k[WHITE].cuboid(p(x, 793., 81.), [0.79, 5.40, 4.13]);
        ring(&mut k[WHITE], p(x, 791., 81.), X, 2.08, 0.87, 20);
        let side = if x > 6. { 1. } else { -1. };
        ring(
            &mut k[STEEL],
            p(x + 0.5 * side, 791., 81.),
            X,
            1.07,
            0.21,
            18,
        );
        ring(
            &mut k[BRASS],
            p(x + 0.71 * side, 791., 81.),
            X,
            0.76,
            0.28,
            6,
        );
        for z in [79.6, 82.4] {
            ring(&mut k[STEEL], p(x, 794., z), X, 0.28, 1.16, 6);
        }
    }
    // Hanger for the fixed barrel end of the retract jack. Plates sit
    // outside its swept diameter; the top flange meets the spar shelf.
    for d in [-1., 1.] {
        let x = -11. + d * 2.89;
        k[FRAME].cuboid(p(x, 791.75, 59.), [0.78, 9.5, 4.21]);
        ring(&mut k[FRAME], p(x, 787., 59.), X, 2.1, 0.78, 20);
        ring(&mut k[STEEL], p(x + d * 0.46, 787., 59.), X, 1.25, 0.32, 20);
        ring(&mut k[BRASS], p(x + d * 0.72, 787., 59.), X, 0.76, 0.37, 6);
        for z in [57.1, 60.9] {
            k[FRAME].cuboid(p(x, 792.35, z), [1.16, 5.2, 0.39]);
        }
    }
    // Formed hat channels over the retract bay with captive hose clips
    // on the spar, distinct from the spring hardware on the deck above.
    for z in [66., 73., 80., 87., 95.] {
        let y = 795. + ((z - 78.) * 0.129_f64).max(0.);
        k[FRAME].cuboid(p(-1.2, y - 0.14, z), [28.4, 0.46, 1.64]);
        for d in [-0.67, 0.67] {
            k[WHITE].cuboid(p(-1.2, y - 0.42, z + d), [28.4, 0.42, 0.22]);
        }
        for j in -3..=3 {
            ring(
                &mut k[STEEL],
                p(j as f64 * 3.82, y - 0.43, z),
                Y,
                0.17,
                0.22,
                6,
            );
        }
    }
    for (i, x) in [-6., -4.71, -3.42, -2.13].into_iter().enumerate() {
        let r = if i == 1 { 0.37 } else { 0.24 };
        let c = p(x, 793.97, 64.4);
        let end = p(x, 794.9, 89.);
        k[[BRAID, GREEN, STEEL, BLACK][i]].tube(
            &[c, p(x, 793.97, 75.), p(x, 794.26, 81.), end],
            r,
            9,
        );
        for pt in [c, end] {
            union(k, pt, Z, r, VIOLET);
            roof_port(k, pt, if pt[1] > 794.5 { 796.42 } else { 795. }, r);
        }
        for z in [66., 73., 80., 87.] {
            let y = 793.98 + ((z - 77.) * 0.076_f64).max(0.);
            ring(&mut k[BLACK], p(x, y, z), Z, r * 1.38, 0.47, 10);
            k[STEEL].cuboid(p(x, y + 0.33, z), [0.36, 0.75, 0.37]);
        }
    }
    // Pressed flutes between the channels of the transverse deck. Lower
    // flanges cast a distinct lip even at normal incidence.
    for j in 0..21 {
        let z = 6.8 + j as f64 * 2.36;
        let w = 30. * (1. - ((z - 32.6) / 28.).powi(2)).sqrt();
        for (h, b, d) in [(807.18, 1.32, 0.22), (807.01, 0.88, 0.20)] {
            k[WHITE].cuboid(p(0., h, z), [w * 2., d, b]);
        }
    }
    if s > 0. {
        // Bundles and their carriers cross the common centre section once.
        for j in -3..=3 {
            let x = j as f64 * 1.34;
            k[STEEL].cuboid(p(x, 807., 0.), [0.57, 0.5, 9.1]);
            let a = p(x, 803.5, -12.);
            let b = p(x, 803.5, 12.);
            let r = if j == 1 { 0.43 } else { 0.27 };
            k[if j % 2 == 0 { GREEN } else { STEEL }].cylinder(a, b, r, 10);
            for q in [a, b] {
                roof_port(k, q, 807.3, r);
                union(k, at(q, Z, -q[2].signum() * 1.83), Z, r, VIOLET);
            }
        }
        for z in [-4.8, 4.8] {
            k[FRAME].cuboid(p(0., 802.78, z), [11., 0.46, 0.91]);
            for j in [-1., 1.] {
                ring(&mut k[STEEL], p(5.02 * j, 804.78, z), Y, 0.18, 5.04, 8);
            }
        }
    }
    // Clipped four-way manifold on the front wall and graduated risers.
    // Staggering the two stations leaves the RH gauge and LH mains visible.
    let u = if s > 0. { 1. } else { -1. };
    valve_bank(k, 704. + 27.32 * u, 27. * s, 795.1, 3);
    valve_bank(k, 704. - 26.62 * u, 44. * s, 795.3, 2);
    for i in 0..4 {
        let d = i as f64 * 1.21;
        let r = if i == 0 { 0.41 } else { 0.255 };
        let q = |x: f64, y, z| p(u * (x + d), y, z);
        let start = q(23.7, 805.7, 20.);
        let line = [
            start,
            q(23.7, 802., 20.),
            q(23.96, 801., 19.45),
            q(24.17, 799.4, 18.32),
            q(24.17, 792.2, 18.32),
            q(24.59, 789.54, 19.46),
            q(25., 788.4, 21.31),
            q(25., 788.4, 25.25 + d),
            q(25., 789.6, 26.5 + d),
            q(25., 795.62, 26.5 + d),
        ];
        k[[GREEN, STEEL, BLACK, BRAID][i]].tube(&line, r, 10);
        roof_port(k, start, 807.3, r);
        union(k, q(24.17, 796.4, 18.32), Y, r, VIOLET);
        union(k, q(25., 790.72, 26.5 + d), Y, r, BRASS);
        ring(
            &mut k[WHITE],
            q(24.17, 794.93, 18.32),
            Y,
            r * 1.09,
            0.57,
            10,
        );
    }
    // Vertical filter bowls hang off the lower shoulders. Return bends
    // turn into the wall, clear of both the rim seal and the tyre sweep.
    for i in 0..2 {
        let z = 28. + 5.1 * i as f64;
        let x = if s < 0. { -26.1 } else { 26.1 };
        let h = if i == 0 { 777. } else { 781. };
        let q = |u: f64, v: f64, w: f64| p(x + u * s, h + v, z + w);
        k[FRAME].cuboid(q(2.9, 4., 0.), [4.4, 2.5, 3.31]);
        k[STEEL].cuboid(q(0., 4., 0.), [3.77, 3., 3.74]);
        k[STEEL].cylinder(q(0., 2.5, 0.), q(0., -4., 0.), 1.40, 22);
        k[STEEL].sphere(q(0., -4., 0.), 1.39, 16);
        for v in [-3.86, 1.45, 2.17] {
            ring(&mut k[BLACK], q(0., v, 0.), Y, 1.51, 0.27, 20);
        }
        ring(&mut k[BRASS], q(0., -5.52, 0.), Y, 0.49, 0.73, 6);
        let hose = [
            q(-1.8, 4., 0.),
            q(-2.42, 4., 0.),
            q(-2.83, 4.64, 0.),
            q(-2.83, 6.21, 0.),
            q(-2.55, 7.19, 0.71),
            q(-1.56, 8.66, 1.34),
            p(x, 792., z + 0.67),
            p(x, 795.1, z - 0.51),
        ];
        k[BLACK].tube(&hose, 0.395, 10);
        union(k, hose[1], X, 0.39, BRASS);
        union(k, hose[3], Y, 0.39, VIOLET);
    }
    // Grounded cable trays on the back of each wheel aperture. Route
    // signal leads in a separate layer from the pressure lines.
    for i in 0..4 {
        let d = i as f64 * 0.36;
        let a = p(-u * (19.6 + d), 805.7, 16.1);
        let b = p(-u * (26.42 + d), 796.5, 42.9);
        let line = [
            a,
            p(-u * (20.5 + d), 801., 17.),
            p(-u * (21. + d), 800.5, 19.),
            p(-u * (22.7 + d), 799.8, 25.3),
            p(-u * (22.9 + d), 799.3, 28.),
            p(-u * (25.8 + d), 796.6, 34.),
            p(-u * (26.42 + d), 796.5, 37.),
            b,
        ];
        k[if i == 0 { BLACK } else { WHITE }].tube(&line, 0.139, 7);
        roof_port(k, a, 807.3, 0.14);
    }
    for (x, y, z) in [(21., 800.5, 19.), (22.9, 799.3, 28.), (26.42, 796.5, 37.)] {
        k[BLACK].cuboid(p(-u * (x + 0.54), y, z), [1.61, 0.42, 0.23]);
        k[FRAME].cuboid(
            p(-u * (x + 1.41), (807.3 + y) * 0.5, z),
            [0.21, 807.3 - y, 0.41],
        );
    }
    // The large squat white vessel and support frame appear on the
    // starboard walk-in photos; do not reflect the assembly onto port.
    if s < 0. {
        let q = p(26.7, 794., 43.);
        k[WHITE].sphere(q, 4.34, 24);
        ring(&mut k[WHITE], q, Y, 4.35, 2.47, 32);
        ring(&mut k[STEEL], q, Y, 4.48, 0.24, 32);
        for d in [-1., 1.] {
            k[FRAME].cuboid(p(26.7 + d * 3.66, 799.51, 43.), [0.68, 15.38, 1.54]);
            ring(
                &mut k[BRASS],
                p(26.7 + d * 4.26, 794., 43.),
                X,
                0.58,
                1.14,
                6,
            );
        }
        k[WHITE].cuboid(p(26.7, 790., 43.), [7.41, 0.68, 2.32]);
        k[BLACK].cuboid(p(26.7, 789.6, 43.), [5.62, 0.16, 1.37]);
        for i in -4..=4 {
            k[WHITE].cuboid(p(26.7 + i as f64 * 0.54, 789.48, 43.), [0.13, 0.14, 0.77]);
        }
        let pipe = [
            p(26.7, 790., 43.),
            p(26.7, 787.4, 43.),
            p(27.2, 786.1, 42.),
            p(27.2, 786.1, 33.4),
            p(27., 787., 32.),
            p(27., 795., 32.),
        ];
        k[GREEN].tube(&pipe, 0.39, 12);
        union(k, pipe[1], Y, 0.39, BRASS);
        union(k, p(27.2, 786.1, 38.), Z, 0.39, VIOLET);
    }
}
