//! Equipment mounted above the swept tyre shoulders. Dimensions in inches.
//! The RAF-YYC main bay has painted and bare lines sharing rail clips, violet
//! unions, white wire bundles and a paired coil assembly beside the valves.
use super::*;
mod systems;
const FRAME: usize = 0;
const GREEN: usize = 1;
const STEEL: usize = 2;
const BLACK: usize = 3;
const VIOLET: usize = 4;
const BRASS: usize = 5;
const WHITE: usize = 6;
const BRAID: usize = 7;
const X: Point = [1., 0., 0.];
const Y: Point = [0., 1., 0.];
const Z: Point = [0., 0., 1.];
type Kit = [Builder; 8];

pub(super) fn kit() -> Kit {
    std::array::from_fn(|_| Builder::new())
}

pub(super) fn finish(out: &mut Vec<Part>, k: Kit) {
    let finishes = [
        ("frame/primer", (0xb5ac84, 0.57, 0.23)),
        ("pressure/primer", (0x94ad66, 0.48, 0.33)),
        ("retainers/brushed", CHROME),
        ("seal/conduit", (0x292728, 0.69, 0.04)),
        ("union/anodized", (0x763168, 0.37, 0.55)),
        ("coupling/anodized", (0xc68c3e, 0.34, 0.68)),
        ("harness", (0xdeddd4, 0.52, 0.16)),
        ("bond/braid", (0x9c9b92, 0.37, 0.68)),
    ];
    for (b, (name, m)) in k.into_iter().zip(finishes) {
        emit(out, &format!("gear/wells/{name}"), b, [0.; 3], 1., m);
    }
}
fn at(p: Point, n: Point, d: f64) -> Point {
    add(p, scale(n, d))
}
fn ring(b: &mut Builder, p: Point, n: Point, r: f64, w: f64, sides: usize) {
    b.cylinder(at(p, n, -w * 0.5), at(p, n, w * 0.5), r, sides);
}
fn union(k: &mut Kit, p: Point, n: Point, r: f64, m: usize) {
    ring(&mut k[m], p, n, 1.58 * r, r * 2.32, 6);
    for s in [-1., 1.] {
        ring(
            &mut k[STEEL],
            at(p, n, s * r * 1.48),
            n,
            1.31 * r,
            r * 0.61,
            9,
        );
    }
}
pub(super) fn roof_port(k: &mut Kit, p: Point, top: f64, r: f64) {
    let foot = [p[0], top, p[2]];
    k[STEEL].cylinder(p, foot, r * 1.22, 9);
    ring(&mut k[FRAME], at(foot, Y, -0.23), Y, r * 2.63, 0.51, 10);
    ring(&mut k[BLACK], at(foot, Y, -0.50), Y, r * 1.67, 0.22, 12);
    ring(&mut k[BRASS], at(p, Y, 0.23), Y, r * 1.75, 0.41, 6);
    k[STEEL].sphere(p, r * 1.24, 8);
}
pub(super) fn wall_port(k: &mut Kit, p: Point, prev: Point, n: Point, r: f64) {
    let dir = unit(sub(prev, p));
    let inward = unit(n);
    k[GREEN].cylinder(p, at(p, inward, 1.31), r * 1.18, 10);
    k[STEEL].sphere(p, 1.28 * r, 9);
    ring(
        &mut k[BLACK],
        at(p, inward, 0.89),
        inward,
        r * 1.99,
        0.44,
        12,
    );
    ring(
        &mut k[BRASS],
        at(p, inward, 0.45),
        inward,
        r * 1.72,
        0.35,
        6,
    );
    union(k, at(p, dir, 0.71), dir, r, VIOLET);
}
// Retaining blocks sit on the measured flared wall. Route the small
// insulated returns beside the hard line, following its elbows and fittings.
pub(super) fn looms(k: &mut Kit, path: &[Point], dir: f64, s: f64, row: usize) {
    let run = &path[6..19];
    let h: f64 = if row == 2 { 0.79 } else { -0.74 };
    let n = if row == 2 && s * dir > 0. { 3 } else { 2 };
    for j in 0..n {
        let pts: Vec<_> = run
            .iter()
            .map(|&a| add(a, [-0.15 * dir, h + (j as f64 * 0.29) * h.signum(), 0.]))
            .collect();
        k[[BRAID, if row == 2 { GREEN } else { WHITE }, BLACK][j]].tube(&pts, 0.119, 8);
        for a in [pts[0], pts[pts.len() - 1]] {
            k[STEEL].cylinder(a, at(a, X, -dir * 0.88), 0.153, 9);
            union(
                k,
                at(a, X, -dir * 0.35),
                X,
                0.153,
                if j == 1 { BRASS } else { VIOLET },
            );
        }
    }
    for (i, arm) in run.windows(2).enumerate() {
        let u = unit(sub(arm[1], arm[0]));
        if i % 3 == 0 {
            let a = at(arm[0], u, 0.38);
            let b = add(a, [0.52 * dir, 0.44 * h.signum(), 0.]);
            ring(
                &mut k[BLACK],
                a,
                u,
                if row == 2 { 0.46 } else { 0.365 },
                0.42,
                12,
            );
            k[STEEL].cuboid(b, [0.157, 2.21, 0.406]);
            for y in [-1., 1.] {
                let e = at(b, Y, y);
                k[FRAME].cylinder(e, at(e, X, -1.41 * dir), 0.19, 9);
                ring(&mut k[STEEL], at(e, X, dir * 0.127), X, 0.145, 0.16, 6);
            }
        } else if i % 4 == 1 {
            union(
                k,
                at(arm[0], u, 0.94),
                u,
                if row == 2 { 0.391 } else { 0.27 },
                if row == 2 { STEEL } else { VIOLET },
            );
        }
    }
}
fn side_pipe(k: &mut Kit, s: f64) {
    let widths: Vec<_> = rows(0).iter().map(|row| row[1]).collect();
    let p = |x: f64, y: f64, d: f64| [x, y, s * (geometry::sample(&widths, x).unwrap()[1] - d)];
    for (x, span) in [
        (36., 5.8),
        (46., 7.7),
        (58., 7.7),
        (75., 6.6),
        (85., 6.5),
        (92., 4.9),
    ] {
        let center = p(x, 769.3, 0.10);
        k[FRAME].cuboid(center, [span, 13.2, 0.22]);
        for off in [-1., 1.] {
            let pt = at(center, X, off * (span / 2. - 0.14));
            k[GREEN].cuboid(at(pt, Z, -0.147 * s), [0.37, 13.2, 0.17]);
            for j in 0..5 {
                disc(
                    &mut k[STEEL],
                    add(pt, [0., -5.58 + 2.79 * j as f64, -0.279 * s]),
                    0.119,
                    0.13,
                    6,
                );
            }
        }
    }
    for (i, y) in [764.85, 765.69, 766.52, 773.42].into_iter().enumerate() {
        let line = [
            p(29.8, y + 2.72, 0.56),
            p(32., y + 2.72, 0.56),
            p(35., y, 0.56),
            p(44., y, 0.56),
            p(52., y, 0.56),
            p(62., y, 0.56),
            p(70., y, 0.56),
            p(74., y + 2., 0.71),
            p(83., y + 2., 0.71),
            p(90., y + 1., 0.71),
            p(93.37, y + 1., 0.71),
        ];
        let r = if i == 3 { 0.211 } else { 0.147 };
        k[[GREEN, STEEL, BRAID, BLACK][i]].tube(&line, r, 8);
        for (j, a) in [(0, 1), (10, 9)] {
            wall_port(k, line[j], line[a], [0., 0., s], r);
        }
        for j in [3, 5, 8] {
            union(
                k,
                at(line[j], X, -1.27),
                X,
                r,
                if j == 3 { VIOLET } else { BRASS },
            );
        }
    }
    for (x, y) in [
        (37., 765.6),
        (54., 765.6),
        (68., 765.6),
        (78., 767.6),
        (91., 766.6),
    ] {
        let block = p(x, y, if x > 70. { 0.77 } else { 0.58 });
        k[STEEL].cuboid(at(block, Z, -0.203 * s), [0.54, 2.94, 0.18]);
        for d in [-1.33, 1.33] {
            disc(
                &mut k[BLACK],
                add(block, [0., d, -0.31 * s]),
                0.124,
                0.22,
                6,
            );
            disc(&mut k[FRAME], add(block, [0., d, 0.27 * s]), 0.155, 0.83, 8);
        }
    }
}
fn dome(k: &mut Kit, p: Point, r: f64) {
    ring(&mut k[FRAME], at(p, Y, 0.08), Y, r + 0.51, 0.32, 18);
    ring(&mut k[BLACK], p, Y, r + 0.11, 0.26, 22);
    k[STEEL].frustum(at(p, Y, -0.10), at(p, Y, -0.28), r, r * 0.92, 24);
    k[WHITE].frustum(at(p, Y, -0.27), at(p, Y, -0.46), r * 0.79, r * 0.71, 24);
    for i in 0..6 {
        let (u, v) = (TAU * i as f64 / 6.).sin_cos();
        let q = add(p, [(r + 0.28) * u, -0.16, (r + 0.28) * v]);
        ring(&mut k[STEEL], q, Y, 0.101, 0.17, 6);
    }
    for s in [-1., 1.] {
        let a = at(p, X, r * 0.36 * s);
        let b = at(a, Y, -0.58);
        k[STEEL].tube(
            &[
                at(a, Z, -r * 0.91),
                at(b, Z, -r * 0.61),
                at(b, Z, r * 0.61),
                at(a, Z, r * 0.91),
            ],
            0.044,
            6,
        );
    }
}

pub(super) fn nose(k: &mut Kit) {
    let roof = |x: f64| 787.8 + 0.028 * (x - 70.);
    // Narrow hat sections, a centre stiffener, flush fasteners, and a
    // recessed lamp. All stay above the tyre crown at full retraction.
    for x in [29., 34., 42., 50., 59., 69., 78., 87., 94., 101.] {
        let y = roof(x);
        let w = if x < 34. { 10. } else { 12. };
        k[FRAME].cuboid([x, y - 0.19, 0.], [2.18, 0.35, 2. * w]);
        for d in [-0.84, 0.84] {
            k[FRAME].cuboid([x + d, y - 0.37, 0.], [0.15, 0.44, 2. * w]);
        }
        for j in -3..=3 {
            ring(
                &mut k[STEEL],
                [x + 0.73, y - 0.54, j as f64 * 2.8],
                Y,
                0.118,
                0.21,
                6,
            );
        }
    }
    for s in [-1., 1.] {
        side_pipe(k, s);
        let z = s * 4.25;
        for (a, b) in [
            (25., 33.),
            (35., 49.),
            (51., 68.),
            (70., 86.),
            (88., 100.),
            (102., 107.),
        ] {
            let h = roof(a) - 0.65;
            k[GREEN].cuboid([(a + b) * 0.5, h, z], [b - a, 1.07, 0.49]);
        }
        for i in 0..3 {
            let p = |x: f64, h: f64, z: f64| [x, h + i as f64 * 0.68, s * z];
            let line = [
                p(26.4, 776.9, 6.8),
                p(31., 776.9, 8.4),
                p(34., 779.5, 9.7),
                p(36., 781.5, 10.45),
                p(43., 783.27, 11.),
                p(48., 785.02, 11.7),
                p(70., 784.64, 12.55),
                p(75., 780.21, 12.6),
                p(83., 780.21, 12.85),
                p(91., 777.1, 13.05),
                p(100., 777.1, 13.5),
                p(104.5, 777.1, 11.8),
            ];
            let r = if i == 1 { 0.196 } else { 0.239 };
            k[[STEEL, GREEN, BRAID][i]].tube(&line, r, 8);
            for x in [38., 41.] {
                union(
                    k,
                    p(x, 781.5 + 1.77 * (x - 36.) / 7., 10.45 + (x - 36.) * 0.0786),
                    X,
                    r,
                    if i == 1 { BRASS } else { VIOLET },
                );
            }
            for x in [78.4, 81.3] {
                union(k, p(x, 780.21, 12.6 + (x - 75.) * 0.03125), X, r, VIOLET);
            }
        }
        for (x, z, h) in [(26.4, 6.8, 777.53), (104.5, 11.8, 777.7)] {
            k[GREEN].cuboid([x, h, s * z], [1.6, 3.1, 2.36]);
            k[FRAME].cuboid([x, 0.5 * (h + roof(x)), s * z], [1.75, roof(x) - h, 1.83]);
            for i in [-1., 0., 1.] {
                ring(
                    &mut k[BRASS],
                    [x, h + i * 0.73, s * (z - 1.35)],
                    Z,
                    0.35,
                    0.36,
                    6,
                );
            }
        }
        for &(x, z, y) in &[
            (34., 9.7, 779.5),
            (49.3, 11.74, 785.02),
            (69., 12.51, 784.64),
            (87., 12.95, 778.66),
            (99., 13.45, 777.1),
        ] {
            k[FRAME].cuboid([x, y + 0.68, s * (z + 0.65)], [0.8, 2.5, 1.41]);
            k[STEEL].cuboid([x, y + 0.68, s * (z - 0.32)], [0.69, 2.78, 0.15]);
            for h in [-0.41, 1.81] {
                disc(&mut k[BLACK], [x, y + h, s * (z - 0.49)], 0.147, 0.27, 6);
            }
        }
        for (x, z) in [(32., 12.4), (71., 14.23), (90., 15.02), (103., 15.)] {
            let h = if x < 35. { 772.4 } else { 768.7 };
            k[FRAME].cuboid([x, h, s * (z - 0.31)], [1.41, 11.83, 0.59]);
            for j in -2..=2 {
                disc(
                    &mut k[STEEL],
                    [x, h + 2.23 * j as f64, s * (z - 0.63)],
                    0.16,
                    0.17,
                    6,
                );
            }
        }
    }
    systems::nose_rack(k);
    let front = [26.48, 775.65, 0.];
    k[GREEN].cuboid(front, [4.7, 7.39, 10.7]);
    k[STEEL].cuboid(at(front, X, 2.43), [0.32, 6.75, 10.26]);
    for j in -2..=2 {
        let p = at(at(front, Z, j as f64 * 1.86), X, 2.74);
        ring(&mut k[BLACK], p, X, 0.77, 0.41, 14);
        ring(&mut k[BRASS], at(p, X, 0.54), X, 0.56, 0.84, 6);
        let lead = at(p, X, 1.);
        k[BRAID].tube(
            &[
                lead,
                at(lead, X, 1.14),
                add(lead, [2., 1., 0.]),
                add(lead, [2.5, 4.16, 0.]),
                add(lead, [2., 6.82, 0.]),
                add(lead, [1., 8., 0.]),
                add(lead, [0., 8., 0.]),
            ],
            0.166,
            7,
        );
    }
    k[FRAME].cuboid([29., 784., 0.], [2., 4.41, 9.7]);
    dome(k, [63.8, 787.29, 0.], 1.87);
}

// Spring pair and their captive clevises on a raised deck behind the
// perimeter hard lines. Coil turns are geometry, not a colour stripe.
fn spring_bank(k: &mut Kit, s: f64) {
    let p = |x: f64, y: f64, z: f64| [704. + x * s, y, z * s];
    k[FRAME].cuboid(p(-22.9, 806.93, 23.52), [7.94, 0.71, 12.81]);
    for x in [-25.38, -20.42] {
        for z in [18.6, 28.4] {
            k[STEEL].cuboid(p(x, 805.33, z), [1.18, 2.77, 0.85]);
            ring(&mut k[BLACK], p(x, 803.95, z), X, 0.58, 1.48, 12);
        }
        let helix: Vec<_> = (0..=144)
            .map(|i| {
                let t = i as f64 / 144.;
                let (u, v) = (TAU * 12. * t).sin_cos();
                p(x + 0.60 * u, 803.95 + 0.60 * v, 19.65 + 7.66 * t)
            })
            .collect();
        k[WHITE].tube(&helix, 0.166, 6);
        ring(&mut k[STEEL], p(x, 803.95, 23.46), Z, 0.19, 9.63, 12);
        for z in [19.23, 27.79] {
            ring(&mut k[STEEL], p(x, 803.95, z), Z, 0.48, 0.66, 12);
        }
    }
    for z in [18.6, 28.4] {
        ring(&mut k[STEEL], p(-22.9, 803.95, z), X, 0.29, 7.67, 16);
        for x in [-26.79, -19.01] {
            ring(&mut k[BRASS], p(x, 803.95, z), X, 0.41, 0.41, 6);
        }
    }
    k[GREEN].cuboid(p(-22.9, 805.7, 22.4), [2.76, 2.46, 6.89]);
    k[STEEL].cuboid(p(-22.9, 804.36, 22.4), [2.1, 0.29, 4.16]);
    ring(&mut k[BLACK], p(-22.9, 803.95, 20.35), Z, 0.43, 3.52, 14);
    k[STEEL].cuboid(p(-22.9, 803.83, 26.5), [0.85, 1., 3.68]);
    for x in [-23.68, -22.12] {
        for z in [21.41, 23.73] {
            ring(&mut k[BLACK], p(x, 804.10, z), Y, 0.15, 0.3, 6);
        }
    }
}
fn roof_fittings(k: &mut Kit, s: f64) {
    let p = |x: f64, y: f64, z: f64| [704. + x * s, y, z * s];
    for (x, w) in [(-18., 14.), (-10., 19.), (0., 22.), (12., 19.), (20., 13.)] {
        k[FRAME].cuboid(p(x, 807.19, 32.6), [1.63, 0.22, 2. * w]);
        for m in [-1., 1.] {
            k[FRAME].cuboid(p(x + m * 0.68, 806.97, 32.6), [0.18, 0.46, 2. * w]);
        }
        for j in -3..=3 {
            let z = 32.6 + j as f64 * w / 3.6;
            ring(&mut k[STEEL], p(x, 806.96, z), Y, 0.16, 0.28, 6);
        }
    }
    dome(k, p(3.21, 807.02, 34.8), 1.86);
    // Lower bundles run across the roof in two layers. Each family has
    // an offset dog-leg, end blocks and its own holddown saddles.
    for (i, x) in [-7., 7.].into_iter().enumerate() {
        let last = if i == 0 { 53. } else { 43. };
        for d in if i == 0 {
            &[-0.96, 0., 0.96][..]
        } else {
            &[-0.5, 0.5][..]
        } {
            for (dx, z) in [(0., 19.3), (0., 23.75), (3., last - 2.44)] {
                union(
                    k,
                    p(x + dx + d, 805.85, z),
                    Z,
                    if i == 0 { 0.28 } else { 0.36 },
                    VIOLET,
                );
            }
            for z in [14.16, 21.07, 27.51] {
                ring(
                    &mut k[WHITE],
                    p(x + d, 805.85, z),
                    Z,
                    if i == 0 { 0.30 } else { 0.38 },
                    0.24,
                    8,
                );
            }
        }
    }
    for (j, z) in [17.72, 24.27, 28.08, 37.4, 45.28].into_iter().enumerate() {
        let a = if j == 0 { -15. } else { -16.6 };
        let b = if j == 4 { 11. } else { 15.9 };
        let y = 805.05;
        for (x, d) in [(a, -1.), (b, 1.)] {
            k[FRAME].cuboid(p(x, y + 1.07, z + d * 1.58), [1.64, 2.26, 2.6]);
            for i in [-1., 0., 1.] {
                let q = p(x, y - 0.10, z + d * 1.58 + i * 0.76);
                ring(&mut k[BRASS], q, Y, 0.31, 0.6, 6);
            }
        }
        for m in [-1., 0., 1.] {
            let path = [
                p(a, y, z - 1.58 + m * 0.76),
                p(a + 0.61, y, z - 1.58 + m * 0.76),
                p(a + 1.91, y, z + m * 0.58),
                p(-1. + m, y, z + m * 0.58),
                p(1. + m, y, z + 1.58 + m * 0.58),
                p(b, y, z + 1.58 + m * 0.76),
            ];
            let material = if m < 0. {
                BRAID
            } else if m == 0. {
                GREEN
            } else {
                STEEL
            };
            k[material].tube(&path, 0.174, 8);
            union(k, p(-10.72, y, z + m * 0.58), X, 0.174, VIOLET);
            union(
                k,
                p(4.68, y, z + 1.58 + m * 0.613),
                X,
                0.174,
                if m == 0. { BRASS } else { VIOLET },
            );
        }
        for (x, d) in [(-5.2, 0.), (8.5, 1.58)] {
            k[GREEN].cuboid(p(x, 804.74, z + d), [0.59, 0.22, 2.82]);
            for m in [-1., 1.] {
                ring(
                    &mut k[STEEL],
                    p(x, 805.94, z + d + m * 1.23),
                    Y,
                    0.107,
                    2.71,
                    7,
                );
                ring(
                    &mut k[STEEL],
                    p(x, 804.51, z + d + m * 1.23),
                    Y,
                    0.17,
                    0.24,
                    6,
                );
            }
        }
    }
    // White signal loom with a loose but supported service bend.
    for i in 0..4 {
        let dz = i as f64 * 0.31;
        let path = [
            p(-16.13, 802.9, 35.8 + dz),
            p(-14.7, 802.96, 35.8 + dz),
            p(-12.41, 803.53, 37.61 + dz),
            p(-9.41, 804.1, 37.51 + dz),
            p(-4.71, 804.12, 36.1 + dz),
            p(0.37, 804.22, 37.26 + dz),
            p(5.45, 804.2, 40.3 + dz),
            p(7.05, 804.21, 40.24 + dz),
            p(8.34, 805.36, 39.8 + dz),
        ];
        k[WHITE].tube(&path, 0.105, 6);
    }
    for (x, y, z) in [
        (-14.7, 802.96, 36.26),
        (-9.41, 804.1, 37.97),
        (-4.71, 804.12, 36.56),
        (0.37, 804.22, 37.72),
        (5.45, 804.2, 40.76),
    ] {
        k[BLACK].cuboid(p(x, y, z), [0.16, 0.32, 1.33]);
    }
    // Distribution bank: domed end caps, solenoid terminals and leads.
    for z in [33.4, 36., 38.6] {
        ring(&mut k[VIOLET], p(-21.21, 802., z), X, 0.79, 0.44, 12);
        ring(&mut k[GREEN], p(-19.95, 802., z), X, 0.78, 1.56, 12);
        ring(&mut k[BRASS], p(-22.26, 802., z), X, 0.52, 0.54, 6);
        for x in [-22.5, -17.48] {
            ring(&mut k[BLACK], p(x, 802.45, z - 0.62), Y, 0.16, 0.27, 6);
        }
    }
    for (j, z) in [20., 31., 43., 50.].into_iter().enumerate() {
        let x = -15. + 2.3 * j as f64;
        for dx in [-0.87, 0.87] {
            ring(&mut k[VIOLET], p(x + dx, 804.13, z), Y, 0.56, 0.61, 6);
            ring(&mut k[BRASS], p(x + dx, 804.53, z), Y, 0.63, 0.34, 12);
        }
        k[BLACK].cuboid(p(x, 804.47, z - 1.21), [2.86, 0.14, 0.51]);
        for i in 0..4 {
            k[WHITE].cuboid(
                p(x - 0.86 + i as f64 * 0.54, 804.35, z - 1.21),
                [0.32, 0.11, 0.20],
            );
        }
    }
}
fn vessels(k: &mut Kit, s: f64) {
    // Enameled tanks with a purple identification panel, mounting-ring
    // bolts, end bosses and distinct line unions, not generic red bottles.
    for [x, z, q] in [[17.1, 50.5, 0.78], [23.75, 40., 0.61]] {
        let p = |u: f64, v: f64, w: f64| {
            [
                704. + s * (x + q * u),
                807.3 + (v - 9.8) * q,
                s * (z + q * w),
            ]
        };
        ring(&mut k[FRAME], p(0., 8.97, 0.), Y, 5.31 * q, 0.65 * q, 28);
        ring(&mut k[GREEN], p(0., 8.47, 0.), Y, 4.87 * q, 0.61 * q, 28);
        ring(&mut k[STEEL], p(0., 7.95, 0.), Y, 3.98 * q, 0.61 * q, 28);
        for i in 0..12 {
            let (u, v) = (TAU * i as f64 / 12.).sin_cos();
            ring(
                &mut k[STEEL],
                p(5. * u, 8.57, 5. * v),
                Y,
                0.17 * q,
                0.55 * q,
                6,
            );
        }
        for h in [-3.7, 3.7] {
            ring(&mut k[WHITE], p(0., h, 0.), Y, 4.74 * q, 0.32 * q, 24);
        }
        for m in [-1., 1.] {
            ring(
                &mut k[BRASS],
                p(m * 1.14, -9.37, 0.),
                Y,
                0.69 * q,
                0.57 * q,
                6,
            );
            ring(
                &mut k[VIOLET],
                p(m * 1.14, -9.89, 0.),
                Y,
                0.48 * q,
                0.48 * q,
                9,
            );
            ring(
                &mut k[STEEL],
                p(m * 1.14, -10.29, 0.),
                Y,
                0.33 * q,
                0.35 * q,
                9,
            );
            // Paired returns leave the tank and curve out to distinct
            // bulkhead sockets. A loop back into the same tank hid the ports.
            let root = p(m * 1.14, -10.4, 0.);
            let back = if x > 20. { 25.5 } else { 19.4 };
            let end = [704. + s * (back + m * 0.61), 805.3, s * (z - 6.8)];
            let route = [
                root,
                at(root, Y, -1.08),
                add(root, [0., -1.8, -0.85 * s]),
                add(root, [s * 0.35, -2.04, -2.6 * s]),
                [end[0], root[1] - 1.8, s * (z - 4.9)],
                [end[0], root[1] - 0.78, s * (z - 6.3)],
                [end[0], root[1] + 1.11, end[2]],
                end,
            ];
            let r = 0.27 * q + 0.063;
            k[if m < 0. { BRAID } else { BLACK }].tube(&route, r, 10);
            union(k, at(end, Y, -1.21), Y, r, VIOLET);
            union(k, at(root, Y, -0.42), Y, r, BRASS);
            roof_port(k, end, 807.3, r);
        }
        let face = |u: f64, v: f64, r: f64| {
            let (a, b) = (-0.99 - u * 0.21).sin_cos();
            p(-r * b, v, r * a)
        };
        for (j, h) in [(0, -2.0), (1, 0.92)] {
            let half = if j == 0 { 0.64 } else { 0.97 };
            for i in 0..9 {
                let u = -2. + i as f64 * 0.445;
                k[if j == 0 { VIOLET } else { BLACK }].quad(
                    face(u, h - half, 4.67),
                    face(u, h + half, 4.67),
                    face(u + 0.445, h + half, 4.67),
                    face(u + 0.445, h - half, 4.67),
                );
                for (a, b) in if j == 0 {
                    &[(-0.17, 0.16)][..]
                } else {
                    &[(-0.59, -0.45), (-0.22, -0.09), (0.37, 0.62)][..]
                } {
                    if i == 0 || i == 8 || i == 2 {
                        continue;
                    }
                    k[WHITE].quad(
                        face(u, h + a, 4.71),
                        face(u, h + b, 4.71),
                        face(u + 0.34, h + b, 4.71),
                        face(u + 0.34, h + a, 4.71),
                    );
                }
            }
        }
    }
}

pub(super) fn main(k: &mut Kit, s: f64, edge: impl Fn(f64, f64) -> f64) {
    roof_fittings(k, s);
    spring_bank(k, s);
    vessels(k, s);
    systems::bay(k, s);

    // The wheel opening is lined by a segmented dark rubber lip and
    // stainless backing strip. Follow the skin, not a flat circle.
    let rim = |t: f64, r: f64, h: f64| {
        let (u, v) = (-std::f64::consts::PI - 0.83_f64.asin()
            + (std::f64::consts::PI + 2. * 0.83_f64.asin()) * t)
            .sin_cos();
        // The lip closes the inboard shoulder gap. Its inner edge follows
        // the swept tyre envelope at the skin, not the flared equipment bay.
        let (x, z) = if r < 0. {
            (704. + 24.4 * v, s * (43.8 + 24.25 * u))
        } else {
            (704. + (25.85 + r) * v, mouth_z((32.6 + (25.4 + r) * u) * s))
        };
        [x, edge(x, z) + h, z]
    };
    for i in 0..80 {
        let a = i as f64 / 80.;
        let b = (i as f64 + 1.) / 80.;
        let quad = |q: &mut Builder, r0: f64, r1: f64, h: f64| {
            let [a, b] = if s < 0. { [b, a] } else { [a, b] };
            q.quad(rim(a, r0, h), rim(a, r1, h), rim(b, r1, h), rim(b, r0, h));
        };
        quad(&mut k[BLACK], -1., 1.36, -0.21);
        // Backing flange, stepped scarf joints and fasteners are separate
        // from the flexible lip. Follow the variable width of the shoulder.
        let strip = |t: f64, u: f64| {
            let p = rim(t, -1., -0.30);
            add(p, scale(sub(rim(t, 1.36, -0.30), p), u))
        };
        let [l, r] = if s < 0. { [b, a] } else { [a, b] };
        k[FRAME].quad(strip(l, 0.83), strip(l, 1.0), strip(r, 1.0), strip(r, 0.83));
        k[BLACK].quad(
            rim(l, -1., 0.22),
            rim(l, -1., -0.21),
            rim(r, -1., -0.21),
            rim(r, -1., 0.22),
        );
        if i % 4 == 0 {
            k[BLACK].cylinder(strip(a, 0.), strip(a, 0.84), 0.109, 7);
        }
        for t in [a, (a + b) * 0.5] {
            ring(&mut k[STEEL], strip(t, 0.92), Y, 0.095, 0.19, 6);
        }
        quad(&mut k[STEEL], 1.36, 1.75, -0.17);
        if i % 2 == 0 {
            ring(
                &mut k[BLACK],
                rim((a + b) * 0.5, 1.59, -0.22),
                Y,
                0.108,
                0.16,
                7,
            );
        }
    }
    // Vertical lightening rails follow the flared wall of the upper bay.
    // Leave the lower part clear of the tyre passage and retract actuator.
    let curves = rows(if s > 0. { 1 } else { -1 });
    for (i, pair) in curves.iter().enumerate().take(26).skip(2) {
        for v in pair {
            let [x, z] = *v;
            let bottom = [x, edge(x, mouth_z(z)), mouth_z(z)];
            let crown = [
                704. + (x - 704.) * 1.35,
                807.3,
                32.6 * s + (z - 32.6 * s) * 1.13,
            ];
            let inward = unit([704. - x, 0., 32.6 * s - z]);
            let pos = |t: f64, d: f64| at(add(bottom, scale(sub(crown, bottom), t)), inward, d);
            if i == 6 || i >= 8 && i % 4 == 0 {
                let l = pos(0.38, 0.38);
                let h = pos(0.98, 0.38);
                k[FRAME].cylinder(l, h, 0.57, 7);
                for f in [0.39, 0.44, 0.70, 0.92, 0.97] {
                    ring(&mut k[STEEL], pos(f, 1.03), inward, 0.166, 0.33, 6);
                }
                k[STEEL].tube(
                    &[
                        pos(0.69, 0.64),
                        pos(0.703, 1.63),
                        pos(0.912, 1.63),
                        pos(0.92, 0.64),
                    ],
                    0.138,
                    7,
                );
                for f in [0.705, 0.905] {
                    ring(&mut k[BLACK], pos(f, 1.69), inward, 0.196, 0.17, 6);
                }
            }
        }
    }
    for j in 0..2 {
        let surface = |i: usize, t: f64, h: f64| {
            let [x, z] = curves[i][j];
            let low = [x, edge(x, mouth_z(z)), mouth_z(z)];
            let top = [
                704. + (x - 704.) * 1.35,
                807.3,
                32.6 * s + (z - 32.6 * s) * 1.13,
            ];
            at(
                add(low, scale(sub(top, low), t)),
                unit([704. - x, 0., 32.6 * s - z]),
                h,
            )
        };
        for i in 3..24 {
            for (t, w) in [(0.32, 0.022), (0.671, 0.031), (0.938, 0.031)] {
                let [a, b] = if (s > 0.) == (j == 0) {
                    [i, i + 1]
                } else {
                    [i + 1, i]
                };
                let p = |i, t| surface(i, t, 0.145);
                k[FRAME].quad(p(a, t), p(a, t + w), p(b, t + w), p(b, t));
                k[GREEN].cylinder(p(i, t + w), p(i + 1, t + w), 0.118, 7);
                let n = unit(sub(p(i, t), surface(i, t, 0.)));
                ring(&mut k[STEEL], p(i, t + 0.011), n, 0.128, 0.196, 6);
            }
        }
        // The two sidewalls carry different routing ladders. Keep a
        // clear shoulder radius at the lower edge of the tyre aperture.
        let aft = j == 1;
        for h in 0..3 {
            let d = h as f64;
            let f = if aft { 15 + h } else { 17 + h };
            let r = if h == 1 { 0.39 } else { 0.228 };
            let pipe = |i, t| surface(i, t, 1.43 + d * 0.22);
            let z = 0.215 + 0.039 * d;
            let bends = [
                pipe(f - 3, 0.65),
                pipe(f - 3, 0.47),
                pipe(f - 2, 0.415),
                pipe(f - 1, 0.396),
                pipe(f, 0.35),
                pipe(f, z),
                pipe(f + 1, z - 0.045),
                pipe(f + 2, z - 0.045),
                pipe(f + 3, z),
                pipe(f + 3, 0.54),
                pipe(f + 2, 0.63),
                pipe(f + 2, 0.79),
            ];
            let m = if aft {
                [BRAID, BLACK, WHITE]
            } else {
                [STEEL, GREEN, BLACK]
            };
            k[m[h]].tube(&bends, r, 10);
            for (a, b) in [(0, 1), (8, 9), (10, 11)] {
                let n = unit(sub(bends[b], bends[a]));
                let c = scale(add(bends[a], bends[b]), 0.5);
                union(k, c, n, r, if a == 0 { BRASS } else { VIOLET });
            }
            for (a, b) in [(0, 1), (11, 10)] {
                let c = bends[a];
                let n = unit(sub(c, [704., c[1], s * 32.6]));
                let boss = at(c, n, 1.44);
                ring(&mut k[FRAME], boss, n, 0.99, 1.42, 12);
                wall_port(k, c, bends[b], n, r);
            }
            let q = bends[7];
            let n = unit(sub(q, [704., q[1], s * 32.6]));
            k[FRAME].cylinder(q, at(q, n, 2.04), 0.29, 9);
            ring(
                &mut k[STEEL],
                q,
                unit(sub(bends[8], bends[6])),
                r * 1.34,
                0.4,
                10,
            );
        }
        let bulkhead = |i, t| surface(i, t, 0.82);
        let loom: Vec<_> = (4..=22)
            .map(|i| bulkhead(i, 0.43 + 0.011 * (0.75 * i as f64).sin()))
            .collect();
        k[WHITE].tube(&loom, 0.205, 8);
        for idx in [0, 18] {
            let p = loom[idx];
            let dir = sub(p, [704., p[1], 32.6 * s]);
            wall_port(k, p, loom[if idx == 0 { 1 } else { 17 }], dir, 0.205);
        }
        for i in [2, 6, 10, 14] {
            let p = loom[i];
            let n = unit(sub(p, [704., p[1], 32.6 * s]));
            k[FRAME].cylinder(p, at(p, n, 1.36), 0.24, 7);
            ring(
                &mut k[BLACK],
                p,
                unit(sub(loom[i + 1], loom[i - 1])),
                0.28,
                0.31,
                9,
            );
        }
        for i in 0..4 {
            let t = 0.732 + i as f64 * 0.052;
            let path: Vec<_> = (4..=23).map(|j| bulkhead(j, t)).collect();
            let r = if i == 2 { 0.36 } else { 0.235 };
            k[[GREEN, STEEL, GREEN, BRAID][i]].tube(&path, r, 9);
            for j in [0, 3, 7, 11, 14, 18] {
                let p = scale(add(path[j], path[j + 1]), 0.5);
                let n = unit(sub(path[j + 1], path[j]));
                union(k, p, n, r, if j == 11 { BRASS } else { VIOLET });
            }
            for (a, b) in [(0, 1), (19, 18)] {
                let p = path[a];
                wall_port(k, p, path[b], sub(p, [704., p[1], 32.6 * s]), r);
            }
        }
    }
}
