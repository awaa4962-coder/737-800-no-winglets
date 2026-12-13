//! Access hardware. Inches in the local opening frame, +Z outwards.
//! Relief and colours are interpreted from NG photographs. Dimensions are
//! for visualisation only, not part manufacture or maintenance.
use super::*;
pub(super) const GREEN: u32 = 0x829653;
pub(super) const IVORY: u32 = 0xdcd9c6;
pub(super) const OCHRE: u32 = 0xe3b932;
pub(super) const BROWN: u32 = 0x745248;
pub(super) const SEAL: u32 = 0x362432;
const FOIL: u32 = 0xb7b5a8;
fn block(g: &mut Rack, c: u32, p: Point, d: Point) {
    g.m(c).cuboid(p, d)
}
fn rod(g: &mut Rack, c: u32, a: Point, b: Point, r: f64) {
    g.m(c).cylinder(a, b, r, 12)
}
fn hose(g: &mut Rack, c: u32, path: &[Point], r: f64) {
    g.m(c).tube(path, r, 9)
}
fn bolt(g: &mut Rack, c: u32, [x, y, z]: Point, r: f64) {
    g.m(c).cylinder([x, y, z - 0.09], [x, y, z + 0.085], r, 6)
}
// Letter mask drawn directly in the plate plane. Each painted row is
// coalesced into spans, with no new GPU textures or material per label.
fn lettering(g: &mut Rack, c: u32, [x, y, z]: Point, h: f64, text: &str) {
    let k = h / 7.;
    let left = x - (text.len() * 6 - 1) as f64 * 0.5 * k;
    for (n, ch) in text.bytes().enumerate() {
        let mask = glyph(ch);
        for r in 0..7 {
            let mut i = 0;
            while i < 5 {
                if mask[i] & (1 << r) == 0 {
                    i += 1;
                    continue;
                }
                let a = left + (6 * n + i) as f64 * k;
                while i < 5 && mask[i] & (1 << r) != 0 {
                    i += 1;
                }
                let b = left + (6 * n + i) as f64 * k;
                let t = y + (3.5 - r as f64) * k;
                g.m(c)
                    .quad([a, t - k, z], [b, t - k, z], [b, t, z], [a, t, z]);
            }
        }
    }
}
fn badge(g: &mut Rack, [x, y, z]: Point, w: f64, c: u32) {
    block(g, c, [x, y, z], [w, w * 0.53, 0.04]);
    for j in 0..4 {
        block(
            g,
            BLACK,
            [x - w * 0.05, y + w * (0.17 - 0.104 * j as f64), z + 0.025],
            [w * (0.55 + 0.09 * (j % 3) as f64), w * 0.041, 0.012],
        );
    }
}
fn flange(g: &mut Rack, x: f64, y: f64, z: f64, r: f64) {
    rod(g, AL, [x, y, z - 0.37], [x, y, z], r);
    for j in 0..8 {
        let (s, c) = (TAU * j as f64 / 8.).sin_cos();
        bolt(g, SS, [x + c * r * 0.81, y + s * r * 0.81, z], r * 0.085);
    }
}
pub(super) fn wing_depth(p: &Panel) -> f64 {
    let Tank(i, s) = p.plane else { return 0. };
    let [_, z, _, _] = airframe::engravings::tank_station(i);
    let a = airframe::wing_point(z, 0.51, s, true);
    (geometry::dot(sub(p.point(0., 0.), a), p.normal()) / INCH - 0.68).clamp(2.6, 13.5)
}
fn tank(g: &mut Rack, i: usize) {
    let p = g.p;
    let frame = g.frame;
    let d = wing_depth(p);
    let a = p.w / 2.;
    let h = p.h / 2.;
    let shape = |t: f64, f: f64, depth: f64| {
        let e = if i == 19 { 0.58 } else { 0.79 };
        let (s, c) = t.sin_cos();
        sub(
            frame.inverse(p.point(
                a * f * c.abs().powf(e) * c.signum(),
                h * f * s.abs().powf(e) * s.signum(),
            )),
            [0., 0., depth],
        )
    };
    for j in 0..46 {
        let t = TAU * j as f64 / 46.;
        let u = t + TAU / 46.;
        g.m(GREEN).quad(
            shape(t, 1., 0.22),
            shape(u, 1., 0.22),
            shape(u, 0.90, 0.22),
            shape(t, 0.90, 0.22),
        );
        g.m(SEAL).quad(
            shape(t, 0.915, 0.23),
            shape(u, 0.915, 0.23),
            shape(u, 0.89, 0.39),
            shape(t, 0.89, 0.39),
        );
        if j % 2 == 0 {
            bolt(g, BRASS, shape(t, 0.956, 0.18), 0.082);
            let v = shape(t, 0.89, 0.24);
            let q = shape(t, 0.89, 0.65);
            g.item("back-boss", GREEN).frustum(v, q, 0.26, 0.15, 10);
            g.item("back-screw", SS)
                .cylinder(q, add(q, [0., 0., -0.06]), 0.09, 6);
        }
    }
    for k in [-1., 1.] {
        let x = a * 0.47 * k;
        block(g, GREEN, [x, 0., 0.31 - d], [0.36, h * 1.53, 0.61]);
        block(g, SEAL, [x + 0.27, 0., 0.06 - d], [0.15, h * 1.55, 0.11]);
        for j in -5..=5 {
            bolt(g, BRASS, [x, j as f64 * h * 0.133, 0.61 - d], 0.088);
        }
        if i < 21 {
            hose(
                g,
                if k < 0. { AL } else { BLACK },
                &[
                    [k * a * 0.74, -0.54 * h, 1.1 - d],
                    [k * a * 0.69, -0.1 * h, 1.3 - d],
                    [k * a * 0.72, 0.54 * h, 1.2 - d],
                ],
                0.12,
            );
        }
    }
    if i == 19 {
        // keep the vent ramp and its duct unobstructed
        block(g, BLACK, [0., 0., 0.17 - d], [p.w * 0.88, 6.4, 0.27]);
        return;
    }
    for y in [-0.61 * h, -0.27 * h, 0.27 * h, 0.61 * h] {
        let v = frame.inverse(p.point(0., y));
        g.item("back-rib", GREEN).cuboid(
            sub(v, [0., 0., 0.54]),
            [a * if y.abs() > 4. { 1.13 } else { 1.50 }, 0.27, 0.64],
        );
    }
    if airframe::engravings::has_stick(i) {
        for (c, r, z, end) in [
            (AL, 1.04, 0.27, 0.61),
            (RED, 0.44, 0.57, d * 0.86),
            (RUBBER, 0.92, d * 0.46, d * 0.69),
            (IVORY, 0.48, d * 0.86, d * 0.91),
        ] {
            g.item("back-stick", c)
                .cylinder([0., 0., -z], [0., 0., -end], r, 20);
        }
    }
}
fn forward(g: &mut Rack) {
    // The equipment is behind the full swept radius of the inward leaf.
    let mut bay = Rack {
        p: g.p,
        frame: g.frame,
        parts: BTreeMap::new(),
    };
    shelf(&mut bay);
    for (key, b) in bay.parts {
        let shift = contracts::translation([0., 0., -17.8]);
        g.parts
            .entry(key)
            .or_default()
            .append_transformed(&b.finish(), shift)
            .expect("local rack");
    }
}
fn shelf(g: &mut Rack) {
    for k in [-1., 1.] {
        block(g, GREEN, [k * 7.9, 0., -24.08], [0.88, 19.8, 2.62]);
        for j in 0..6 {
            let u = -7.7 + j as f64 * 2.91;
            block(g, IVORY, [u, 8.94 * k, -20.9], [1.36, 0.76, 0.59]);
            bolt(g, SS, [u, 8.94 * k, -20.56], 0.19);
        }
        for j in -2..=2 {
            let y = j as f64 * 3.66;
            block(g, GREEN, [k * 10., y, -21.1], [3.79, 0.51, 6.9]);
            bolt(g, BRASS, [k * 10.84, y, -17.58], 0.18);
        }
    }
    for s in [-1., 1.] {
        block(g, GREEN, [s * 7.9, 0., -18.], [0.8, 19.8, 11.]);
        for j in -4..=4 {
            bolt(g, SS, [s * 7.9, j as f64 * 2., -12.5], 0.16);
        }
        for j in 0..4 {
            let y = s * (6.5 + 0.32 * j as f64);
            hose(
                g,
                [IVORY, OCHRE, BLACK, AL][j],
                &[
                    [-11.4, y, -21.],
                    [-6., y, -20.],
                    [2., y, -20.],
                    [6., 0.88 * y, -18.],
                    [11., 0.88 * y, -17.],
                ],
                0.12,
            );
        }
        for y in [-4.8, 4.8] {
            rod(
                g,
                SS,
                [-11., y * s, -9. - s * 0.5],
                [9., y * s, -9. - s * 0.5],
                0.07,
            );
        }
        let x = 6.5;
        let path: Vec<_> = (0..=180)
            .map(|j| {
                let (sin, cos) = (j as f64 * TAU / 12.).sin_cos();
                [
                    x + cos * 0.46,
                    4.6 + s * 0.75 + sin * 0.46,
                    -18.5 + j as f64 / 32.,
                ]
            })
            .collect();
        hose(g, SS, &path, 0.102);
        block(g, GREEN, [x, 4.6 + s * 0.75, -13.], [1.4, 0.68, 0.5]);
    }
    for (y, c, r, z) in [
        (3.3, GREEN, 1.14, -14.7),
        (7.6, AL, 0.48, -11.8),
        (-7., SS, 0.39, -13.),
    ] {
        rod(g, c, [-11.6, y, z], [10., y, z], r);
        for x in [-8., -5., 4., 7.8] {
            rod(
                g,
                if x > 0. { ALLOY } else { GREEN },
                [x - 0.23, y, z],
                [x + 0.23, y, z],
                r + 0.17,
            );
        }
    }
    for i in [-1., 1.] {
        let u = 7.9 * i;
        rod(g, ALLOY, [u, 0., -15.], [u, 0., -8.88], 0.48);
        rod(g, IVORY, [u, 0., -8.9], [3.88 * i, -1., -8.77], 0.39);
        bolt(g, SS, [u, 0., -8.76], 0.4);
    }
    // Cable drum, bored sprocket and the faceted ivory guard.
    rod(g, ALLOY, [-3., -1., -17.], [3., -1., -17.], 4.2);
    for j in -25..26 {
        let x = j as f64 * 0.104;
        rod(g, SS, [x, -1., -17.], [x + 0.079, -1., -17.], 4.27);
    }
    flange(g, -6., 0., -12.1, 2.84);
    for j in 0..6 {
        let (s, c) = (TAU * j as f64 / 6.).sin_cos();
        rod(
            g,
            BLACK,
            [-6. + c * 1.8, s * 1.8, -12.1],
            [-6. + c * 1.8, s * 1.8, -11.99],
            0.50,
        );
    }
    let corners = [
        [-5., -3.],
        [-3., -5.],
        [3., -5.],
        [5., -3.],
        [5., 3.],
        [3., 5.],
        [-3., 5.],
        [-5., 3.],
    ];
    for (&[x, y], &[u, v]) in corners.iter().zip(corners.iter().cycle().skip(1)) {
        let a = [x, y - 1., -8.];
        let b = [u, v - 1., -8.];
        g.m(IVORY).triangle([0., -1., -7.54], a, b);
        g.m(IVORY).quad(a, b, [u, v - 1., -12.], [x, y - 1., -12.]);
    }
    for s in [-1., 1.] {
        block(g, IVORY, [s * 3.76, -1., -7.68], [2.37, 1.48, 0.35]);
        block(g, BROWN, [s * 3.27, -1., -7.502], [0.71, 0.76, 0.05]);
        bolt(g, BRASS, [s * 3.27, -1., -7.48], 0.174);
        bolt(g, BLACK, [s * 3.27, -1., -7.445], 0.084);
        if s > 0. {
            for j in 0..3 {
                let y = 6.68 + j as f64 * 0.39;
                hose(
                    g,
                    [IVORY, RED, BLACK][j],
                    &[
                        [-10., y, -14.],
                        [-7., y, -12.5],
                        [3., y, -11.76],
                        [10., y, -13.],
                    ],
                    0.14,
                );
            }
        }
        for y in [-4., 4.] {
            block(g, GREEN, [s * 8., y, -10.45], [1.03, 1.41, 4.2]);
            bolt(g, SS, [s * 8., y, -8.31], 0.33);
        }
    }
}
fn electronics(g: &mut Rack) {
    // Cross-bay rails, bearing housings and the four captive rollers.
    for s in [-1., 1.] {
        let x = s * 16.;
        for (offset, r, color, width) in [(0., 62.95, AL, 0.24), (s * 0.69, 63.89, GREEN, 0.35)] {
            let rail: Vec<_> = (0..=26)
                .map(|i| {
                    let (sn, cs) = (0.20 - i as f64 * 0.036).sin_cos();
                    [x + offset, r * sn, r * cs - 72.]
                })
                .collect();
            hose(g, color, &rail, width);
        }
        for y in [-10., 10.] {
            g.item("back-shoe", GREEN)
                .cuboid([x, y, -1.1], [1., 2.2, 1.8]);
            g.item("back-bearing", SS).cylinder(
                [x - 0.53, y, -1.22],
                [x + 0.53, y, -1.22],
                0.48,
                16,
            );
        }
    }
    for y in [-8., 0., 8.] {
        g.item("back-rib", GREEN)
            .cuboid([0., y, -0.91], [29., 0.59, 1.35]);
    }
    for row in 0..3 {
        let y = row as f64 * 7.6 - 7.2;
        block(g, AL, [0., y - 3.7, -20.6], [28., 0.52, 8.5]);
        for i in 0..7 {
            let x = (i as f64 - 3.) * 3.74;
            let z = -17. - ((row * 2 + i) % 4) as f64 * 0.36;
            let c = if i == 0 && row == 2 {
                0x215685
            } else if i % 3 == 0 {
                0x292c30
            } else {
                0x14181d
            };
            if (row, i) == (1, 4) {
                // Unoccupied tray exposes the sockets, guides and perforated floor.
                block(g, IVORY, [x, y, z - 7.86], [3.66, 7.05, 0.43]);
                for sign in [-1., 1.] {
                    let u = x + sign * 1.54;
                    block(g, AL, [u, y - 3.23, z - 3.89], [0.31, 0.44, 8.0]);
                    block(g, BLACK, [u, y - 2.95, z - 3.81], [0.085, 0.14, 7.4]);
                    for j in -2..3 {
                        let v = y + j as f64 * 0.82;
                        bolt(g, BRASS, [u, v, z - 7.61], 0.145);
                        rod(
                            g,
                            RUBBER,
                            [x + sign * 0.46, v, z - 7.58],
                            [x + sign * 0.46, v, z - 7.05],
                            0.39,
                        );
                        for k in -1..2 {
                            bolt(
                                g,
                                BRASS,
                                [x + sign * 0.46, v + k as f64 * 0.18, z - 7.045],
                                0.063,
                            );
                        }
                    }
                }
                continue;
            }
            block(g, c, [x, y, z - 4.25], [3.52, 6.72, 8.5]);
            for sign in [-1., 1.] {
                let a = [x + sign * 1.3, y - 2.76, z + 0.2];
                bolt(g, SS, a, 0.19);
                rod(g, BLACK, a, add(a, [0., 0., 0.37]), 0.145);
            }
            let t = x - 1.08;
            hose(
                g,
                RUBBER,
                &[
                    [t, y - 1.6, z],
                    [t, y - 1.6, z + 0.92],
                    [t, y + 1.8, z + 0.92],
                    [t, y + 1.8, z],
                ],
                0.108,
            );
            block(
                g,
                IVORY,
                [x + 0.33, y + 1.84, z + 0.044],
                [1.96, 0.66, 0.052],
            );
            lettering(g, BLACK, [x + 0.33, y + 1.84, z + 0.079], 0.39, "LRU");
            for j in 0..4 {
                let u = x - 0.32 + 0.42 * j as f64;
                bolt(g, ALLOY, [u, y + 0.62, z + 0.08], 0.164);
                bolt(
                    g,
                    if (row + i + j) % 5 == 2 { OCHRE } else { BLACK },
                    [u, y + 0.62, z + 0.11],
                    0.091,
                );
            }
            block(
                g,
                if i % 2 == 0 { RED } else { OCHRE },
                [x + 0.3, y + 2.62, z + 0.06],
                [1.32, 0.22, 0.07],
            );
            for j in 0..6 {
                block(
                    g,
                    ALLOY,
                    [x + 0.27, y - 1.9 + j as f64 * 0.29, z + 0.02],
                    [1.44, 0.095, 0.04],
                );
            }
        }
    }
    for s in [-1., 1.] {
        block(g, GREEN, [s * 13.55, 0., -18.8], [0.71, 25., 5.9]);
        for i in 0..10 {
            let y = i as f64 * 2.3 - 10.4;
            bolt(g, SS, [s * 13.55, y, -15.78], 0.13);
            hose(
                g,
                IVORY,
                &[
                    [s * 15.78, y, -23.],
                    [s * 14.44, y, -15.],
                    [s * 14.44, y + 1.35, -14.],
                    [s * 15.7, y + 2., -14.8],
                ],
                0.158,
            );
            block(
                g,
                if i % 3 == 1 { BLUE } else { OCHRE },
                [s * 14.45, y + 0.47, -13.89],
                [0.47, 0.34, 0.26],
            );
        }
        for j in 0..5 {
            let y = s * (11.52 + j as f64 * 0.27);
            hose(
                g,
                [IVORY, BLUE, IVORY, BLACK, OCHRE][j],
                &[
                    [-14., y * 0.74, -17.],
                    [-12., y, -14.],
                    [-5., y, -13.62],
                    [4., y, -13.69],
                    [10.2, y, -14.],
                    [12., y * 1.07, -17.],
                ],
                0.129,
            );
        }
        for x in [-10., -5., 0., 5., 10.] {
            block(g, SS, [x, 12.02 * s, -13.43], [0.27, 1.52, 0.2]);
        }
        g.item("foil", FOIL)
            .cuboid([0., s * 12.8, -21.], [32., 2., 9.]);
    }
    block(g, GREEN, [0., -11.65, -14.35], [26., 1.54, 0.58]);
    for j in -2..=2 {
        let x = j as f64 * 4.7;
        rod(g, RUBBER, [x, -11.65, -14.1], [x, -11.65, -14.02], 0.57);
    }
}
fn apu(g: &mut Rack) {
    // The installed NG unit is behind a silver acoustic shroud, with an
    // edged rectangular opening and the hot-air duct alongside it.
    let profiles = [
        [-34., 6., 6.],
        [-30., 10., 10.],
        [-21., 11., 11.],
        [8., 11., 11.],
        [18., 10., 10.],
        [26., 7., 7.],
        [33., 5., 5.],
    ];
    let pt = |[x, a, b]: Point, j: usize| {
        let (s, c) = (TAU * j as f64 / 16.).sin_cos();
        [x, 1. + s * a, -17.6 + c * b]
    };
    for pair in profiles.windows(2) {
        for j in 0..16 {
            let v = |n, k| pt(pair[n], k);
            g.item("blanket", 0xbdb39e)
                .quad(v(0, j), v(0, j + 1), v(1, j + 1), v(1, j));
            if j % 4 == 0 {
                rod(g, AL, v(0, j), v(1, j), 0.093);
            }
        }
    }
    for x in [-26., -21., 3., 14., 23.] {
        let r = if x > 20. {
            8.1
        } else if x < -23. {
            10.68
        } else {
            11.17
        };
        let pts: Vec<_> = (0..=16).map(|i| pt([x, r, r], i)).collect();
        hose(g, SS, &pts, 0.17);
        for j in (0..16).step_by(2) {
            bolt(g, AL, pts[j], 0.27);
        }
    }
    block(g, ALLOY, [9., 1., -6.45], [10., 6., 0.74]);
    block(g, SILICONE, [9., 1., -5.93], [9.4, 5.4, 0.47]);
    block(g, RUBBER, [9., 1., -5.62], [8.35, 4.43, 0.23]);
    for i in 0..7 {
        block(
            g,
            BLACK,
            [5.7 + 1.11 * i as f64, 1., -5.49],
            [0.13, 4., 0.15],
        );
    }
    for s in [-1., 1.] {
        let y = s * 13.7;
        let r = if s < 0. { 2.55 } else { 1.26 };
        hose(
            g,
            if s < 0. { BLACK } else { AL },
            &[
                [-34., y, -18.],
                [-30., y, -14.],
                [-25., y, -12.],
                [16., y, -12.],
                [23., y, -17.],
                [26., y, -23.],
            ],
            r,
        );
        for j in 0..6 {
            let x = -23. + 7.3 * j as f64;
            rod(g, SS, [x - 0.36, y, -12.], [x + 0.36, y, -12.], r + 0.16);
            rod(g, GREEN, [x, y, -12.], [x, y, -24.], 0.36);
        }
        for j in 0..3 {
            let b = y + s * (2.9 + j as f64 * 0.52);
            hose(
                g,
                [AL, BLACK, SILICONE][j],
                &[
                    [-34., b, -12.],
                    [-23., b, -9.9],
                    [11., b, -10.],
                    [24., b, -14.],
                    [34., b, -15.],
                ],
                0.203,
            );
        }
    }
    for x in [-25., 0., 25.] {
        let a = g.frame.inverse(g.p.point(x, 15.9));
        g.item("back-lock-keeper", ALLOY)
            .cuboid(sub(a, [0., 0., 0.69]), [3., 1.2, 0.95]);
        for k in [-1., 1.] {
            let b = add(a, [k, 0., -1.15]);
            g.item("back-hardware", SS)
                .cylinder(b, sub(b, [0., 0., 0.16]), 0.167, 6);
        }
    }
    for (x0, x1) in [(-19., -6.), (-2., 2.)] {
        let mut edge = Vec::new();
        for j in -2..=2 {
            let a = pt([x0, 11.19, 11.19], (16 + j) as usize);
            let b = pt([x1, 11.19, 11.19], (16 + j) as usize);
            if j > -2 {
                let [u, v] = edge.pop().unwrap();
                g.item("foil", FOIL).quad(u, v, b, a);
            }
            edge.push([a, b]);
            for u in [a, b] {
                bolt(g, ALLOY, u, 0.15);
            }
        }
    }
    ducts::actuator(g, 30.);
}
fn trim(g: &mut Rack) {
    let at = |y| [0., y, -12.];
    for j in 0..2 {
        let x = if j == 0 { -8. } else { 8. };
        block(g, GREEN, [x, 0., -14.], [1.2, 22., 3.2]);
        for i in -4..5 {
            bolt(g, AL, [x, i as f64 * 2.1, -12.35], 0.15);
        }
    }
    rod(g, ALLOY, at(-11.3), at(11.3), 1.05);
    let thread: Vec<_> = (0..=384)
        .map(|i| {
            let (s, c) = (TAU * i as f64 / 16.).sin_cos();
            [c * 1.02, -10.8 + i as f64 * 0.05625, -12. + s * 1.02]
        })
        .collect();
    hose(g, SS, &thread, 0.155);
    for y in [-7., 3., 5.] {
        rod(g, GREEN, at(y - 0.68), at(y + 0.68), 2.25);
    }
    for s in [-1., 1.] {
        rod(g, GREEN, at(4.), [s * 7.7, 5., -14.], 1.32);
        flange(g, 5.8 * s, -5., -10.5, 1.86);
        rod(
            g,
            BLACK,
            [5.8 * s, -5., -10.56],
            [5.8 * s, -5., -10.39],
            1.35,
        );
        rod(g, AL, [5.8 * s, -5., -10.39], [5.8 * s, -5., -10.26], 0.77);
        bolt(g, BRASS, [5.8 * s, -5., -10.25], 0.38);
        for j in -2..3 {
            let y = j as f64 * 4.25;
            block(g, GREEN, [s * 9.8, y, -14.3], [3.55, 0.5, 3.91]);
            bolt(g, AL, [s * 10., y, -12.26], 0.19);
        }
        for i in 0..4 {
            let x = s * (9.1 + i as f64 * 0.44);
            hose(
                g,
                [BLACK, SS, AL, BLACK][i],
                &[
                    [x, -11., -13.],
                    [x, -6., -11.5],
                    [x, 6., -11.5],
                    [x - s, 11., -16.],
                ],
                0.144,
            );
        }
        for y in [-6., 0., 6.] {
            block(g, SS, [s * 9.74, y, -11.4], [2.13, 0.31, 0.41]);
        }
        for i in [-1., 1.] {
            rod(
                g,
                AL,
                [s * 5.8 + i * 1.2, -11., -10.3],
                [s * 5.8 + i * 1.2, 10., -10.3],
                0.06,
            );
        }
    }
}
fn brake(g: &mut Rack) {
    block(g, 0x9d6658, [0., 0., -7.84], [15.8, 11.8, 0.32]);
    for x in [-6., 0., 6.] {
        block(g, 0xb17961, [x, 0., -7.55], [0.52, 11.8, 0.28]);
        for j in -5..6 {
            bolt(g, ALLOY, [x, j as f64, -7.34], 0.079);
        }
    }
    block(g, 0x71374e, [-3.6, 3.2, -7.53], [4.2, 4.1, 0.19]);
    for j in 0..6 {
        block(
            g,
            IVORY,
            [-3.6, 1.78 + j as f64 * 0.52, -7.42],
            [3.6, 0.029, 0.039],
        );
    }
    for x in [0., 1.] {
        let a = if x == 0. { ALLOY } else { SS };
        let d = 0.23 * x;
        rod(
            g,
            a,
            [-0.8 + d, -4., -4.74],
            [-0.8 + d, 2., -4.74],
            0.47 - x * 0.17,
        );
    }
    for (y, c) in [(1., SEAL), (1.6, BRASS), (2.1, OCHRE), (-3.3, SS)] {
        rod(g, c, [-0.8, y, -4.74], [-0.8, y + 0.39, -4.74], 0.56);
    }
    hose(
        g,
        SS,
        &[
            [-6., -5.7, -6.7],
            [-5.6, 0., -5.9],
            [-5., 0.6, -5.4],
            [-0.8, 0.6, -4.7],
            [0.4, 0.6, -4.7],
            [0.4, -4., -4.7],
            [1.1, -4.8, -4.7],
            [7., -4.8, -6.],
        ],
        0.14,
    );
    block(g, BLACK, [3.4, 0., -5.6], [3.81, 3.62, 3.95]);
    g.screws([3.4, 0., -3.57], 3.17, 3.1, 0.13);
    flange(g, 3.4, 0., -3.32, 1.3);
    rod(g, IVORY, [3.4, 0., -3.32], [3.4, 0., -3.25], 0.99);
    for i in 0..32 {
        let (s, c) = (i as f64 * 0.15 - 0.78).sin_cos();
        rod(
            g,
            BLACK,
            [3.4 + c * 0.84, s * 0.84, -3.23],
            [3.4 + c * 0.96, s * 0.96, -3.23],
            0.021,
        );
    }
    rod(g, RED, [3.4, 0., -3.21], [3.06, 0.68, -3.21], 0.046);
    bolt(g, ALLOY, [3.4, 0., -3.18], 0.122);
    for j in 0..4 {
        let x = 0.8 + 0.32 * j as f64;
        hose(
            g,
            [IVORY, BLACK, OCHRE, BLACK][j],
            &[
                [x, 5.8, -7.2],
                [x, 3., -6.9],
                [x - 0.72, 1.94, -5.2],
                [x - 0.68, -2.76, -5.19],
                [x + 2., -3.84, -4.27],
                [6.8, -3.82, -5.62],
            ],
            0.091,
        );
    }
    for y in [1.76, 2.39] {
        rod(g, ALLOY, [-2., y, -4.78], [0.5, y, -4.78], 0.33);
        bolt(g, BRASS, [0.4, y, -4.5], 0.31);
    }
    for i in 0..4 {
        let a = i as f64 * 1.235 - 0.39;
        lettering(
            g,
            BLACK,
            [3.4 + 0.64 * a.cos(), 0.64 * a.sin(), -3.227],
            0.14,
            &i.to_string(),
        );
    }
    lettering(g, BLACK, [3.4, -0.43, -3.222], 0.15, "PSI");
    for i in 0..6 {
        let y = 1.98 - 0.69 * i as f64;
        let edge = |x, d| add(g.frame.inverse(g.p.point(x, y)), [0., 0., d]);
        let [a, b, c, d] = [
            edge(-4.25, 0.049),
            edge(4.25, 0.049),
            edge(4.25, 0.22),
            edge(-4.25, 0.22),
        ];
        let u = [0., 0.34, 0.];
        g.item("back-vents", ALLOY).quad(a, b, c, d);
        g.item("back-lip", AL).quad(d, c, add(b, u), add(a, u));
    }
}
fn nacelle(g: &mut Rack) {
    let name = &g.p.id[2..];
    match name {
        "4AR" => {
            block(g, BROWN, [0., 0., -4.15], [8.75, 10., 2.68]);
            // Raised rolled boss, face plate and recessed sight glass. The
            // two safety-wired plugs are different sizes on the same pad.
            let x = -0.62;
            let oblong = |g: &mut Rack, c, x, r: f64, h: f64, z| {
                block(g, c, [x, 0., z], [r * 2., h * 2., 0.136]);
                for y in [-h, h] {
                    rod(g, c, [x, y, z - 0.068], [x, y, z + 0.066], r);
                }
            };
            for side in [-1., 1.] {
                rod(
                    g,
                    BROWN,
                    [-3.7, 4.34 * side, -3.39],
                    [3.7, 4.34 * side, -3.39],
                    0.68,
                );
                rod(
                    g,
                    BROWN,
                    [3.83 * side, -4.3, -3.28],
                    [3.83 * side, 4.3, -3.28],
                    0.53,
                );
            }
            block(g, 0x573832, [1.24, 0., -2.71], [4.06, 5.72, 0.31]);
            for sy in [-1., 1.] {
                rod(
                    g,
                    BROWN,
                    [x, sy * 2.86, -2.71],
                    [2.76, sy * 2.86, -2.71],
                    0.18,
                );
                let y = sy * 1.51;
                let r = if sy > 0. { 1.023 } else { 0.79 };
                rod(g, ALLOY, [2.22, y, -2.73], [2.22, y, -2.49], r + 0.094);
                g.m(SS).cylinder([2.22, y, -2.51], [2.22, y, -2.03], r, 6);
                rod(g, AL, [2.22, y, -2.03], [2.22, y, -1.96], r * 0.71);
                g.ring([2.22, y, -1.94], r * 0.71, 0.047, SS);
                for (u, v) in [(0.55, 0.), (0.23, -0.57)] {
                    rod(
                        g,
                        SS,
                        [2.22 - u, y - v, -1.93],
                        [2.22 + u, y + v, -1.93],
                        0.034,
                    );
                }
            }
            for j in [-1., 1.] {
                let wire: Vec<_> = (0..=94)
                    .map(|i| {
                        let t = i as f64 / 94.;
                        let (sn, cs) = (t * TAU * 10.).sin_cos();
                        [
                            2.55 - 0.72 * t + 0.025 * sn * j,
                            0.78 - t * 1.79,
                            -2.14 + 0.025 * cs * j,
                        ]
                    })
                    .collect();
                hose(g, SS, &wire, 0.028);
            }
            oblong(g, BROWN, x, 2.04, 1.62, -2.76);
            oblong(g, SEAL, x, 1.91, 1.65, -2.64);
            oblong(g, SS, x, 1.81, 1.65, -2.51);
            oblong(g, 0xb7a07b, x, 1.774, 1.65, -2.399);
            for sign in [-1., 1.] {
                for (i, y) in [-2.22, -0.84, 0.66, 2.19].into_iter().enumerate() {
                    let u = x + sign * if i == 0 || i == 3 { 1.21 } else { 1.37 };
                    rod(g, 0x4a3830, [u, y, -2.34], [u, y, -2.298], 0.335);
                    rod(g, ALLOY, [u, y, -2.305], [u, y, -2.28], 0.284);
                    for k in [-1., 1.] {
                        rod(
                            g,
                            BLACK,
                            [u - 0.154, y - k * 0.118, -2.266],
                            [u + 0.154, y + k * 0.118, -2.266],
                            0.039,
                        );
                    }
                }
                for v in [1.19, 1.64] {
                    block(g, RED, [x + 1.14 * sign, v, -2.318], [1.29, 0.036, 0.015]);
                }
                lettering(g, RED, [x + 1.15 * sign, 1.409, -2.301], 0.298, "FULL");
            }
            lettering(g, RED, [x, 2.704, -2.308], 0.41, "OIL");
            lettering(g, RED, [x, -2.85, -2.308], 0.39, "LEVEL");
            oblong(g, ALLOY, x, 0.502, 1.52, -2.315);
            oblong(g, BLACK, x, 0.385, 1.52, -2.242);
            oblong(g, 0x281b13, x, 0.305, 1.52, -2.17);
            block(g, 0x754010, [x, -0.46, -2.096], [0.438, 2.185, 0.047]);
            block(g, 0xd6923b, [x - 0.16, -0.48, -2.06], [0.07, 2.23, 0.021]);
            block(g, SS, [x + 0.205, 0., -2.065], [0.032, 2.85, 0.021]);
            badge(g, [-3.33, -3.43, -2.74], 1.52, IVORY);
        }
        "3BL" => {
            block(g, ALLOY, [0., 0., -4.52], [8., 7., 1.92]);
            for j in -1..=1 {
                let x = j as f64 * 2.37;
                flange(g, x, 0., -3.37, 1.1);
                rod(g, ALLOY, [x, 0., -3.35], [x, 0., -2.07], 0.76);
                g.ring([x, 0., -2.43], 0.73, 0.089, RUBBER);
                bolt(g, SS, [x, 0., -2.], 0.62);
                block(g, AL, [x, 0., -1.84], [1.02, 0.22, 0.16]);
                block(g, IVORY, [x, 1.89, -3.51], [2.17, 0.74, 0.048]);
                lettering(
                    g,
                    BLACK,
                    [x, 1.89, -3.478],
                    0.29,
                    ["FWD", "AFT", "AGB TGB"][(j + 1) as usize],
                );
                let v = if j == 0 { 0.33 } else { -0.34 };
                hose(
                    g,
                    SS,
                    &[
                        [x + 0.35, 0., -1.74],
                        [x + 0.7, v, -1.77],
                        [x + 0.67, 1.04, -2.4],
                        [x + 0.05, 1., -3.31],
                    ],
                    0.029,
                );
                bolt(g, BRASS, [x, -0.39, -1.88], 0.096);
            }
            for y in [-3., 3.] {
                rod(g, SS, [-4.3, y, -3.], [4.3, y, -3.], 0.23);
            }
        }
        "3AL" => {
            block(g, AL, [0., 0., -4.36], [9.2, 10.2, 2.25]);
            for i in 0..7 {
                block(
                    g,
                    ALLOY,
                    [0., -4.25 + 0.26 * i as f64, -3.1],
                    [8.98, 0.16, 0.51],
                );
            }
            flange(g, -1.4, 0., -3., 2.19);
            rod(g, RUBBER, [-1.4, 0., -3.], [-1.4, 0., -2.89], 1.57);
            for (i, c) in [BLUE, OCHRE, RED].into_iter().enumerate() {
                block(
                    g,
                    [BROWN, SS, BLACK][i],
                    [-1.4, -0.78 + i as f64 * 0.78, -2.82],
                    [0.65, 0.74, 0.13],
                );
                block(
                    g,
                    IVORY,
                    [
                        -1.4 + (i as f64 - 1.) * 0.75,
                        0.45 - 0.19 * i as f64,
                        -2.746,
                    ],
                    [0.71, 0.045, 0.025],
                );
                let x = -2.8 + i as f64 * 2.32;
                hose(
                    g,
                    BLACK,
                    &[[x, 5., -4.], [x, 3.6, -2.8], [x + 0.84, 3.21, -2.2]],
                    0.26,
                );
                bolt(g, c, [x + 0.84, 3.21, -2.21], 0.42);
            }
            for (s, mark) in [(-1., "L"), (1., "R")] {
                let u = -1.4 + 0.925 * s;
                let y = 0.62 - s * 0.22;
                block(g, IVORY, [u, y, -2.754], [0.87, 0.065, 0.04]);
                lettering(g, IVORY, [u, y + 0.26, -2.739], 0.31, mark);
            }
            lettering(g, IVORY, [-1.4, -1.13, -2.721], 0.214, "DRAIN");
            lettering(g, BLACK, [2.36, 2.02, -3.201], 0.34, "IDG");
            flange(g, 2.36, 0.47, -3.05, 1.03);
            rod(g, OCHRE, [2.36, 0.47, -3.05], [2.36, 0.47, -2.23], 0.52);
            badge(g, [2.37, -1.69, -3.18], 2.41, 0xa24135);
        }
        _ => {
            block(g, ALLOY, [0., 0., -3.69], [5.7, 6.2, 0.21]);
            flange(g, 0., 0., -3.42, 2.38);
            for ix in [-1., 1.] {
                block(g, AL, [ix * 2.28, 0., -3.32], [0.18, 5.96, 0.52]);
                for n in -2..3 {
                    bolt(g, ALLOY, [ix * 2.28, n as f64 * 1.07, -3.04], 0.115);
                }
            }
            block(g, BLACK, [0., -2.69, -3.41], [3.92, 0.65, 0.18]);
            lettering(g, IVORY, [0., -2.69, -3.309], 0.36, "T12");
            bolt(g, ALLOY, [0., 0., -3.29], 1.42);
            for s in [-1., 1.] {
                rod(g, BRASS, [s * 0.68, 0., -3.2], [s * 0.68, 0., -1.81], 0.42);
                hose(
                    g,
                    BLACK,
                    &[
                        [s * 0.68, 0., -1.86],
                        [s * 0.69, 1., -1.63],
                        [s * 1.13, 1.86, -2.3],
                        [s * 2.8, 3.2, -3.],
                    ],
                    0.174,
                );
                bolt(g, SS, [s * 0.68, 0., -1.78], 0.45);
            }
        }
    }
}
pub(super) fn build(g: &mut Rack) {
    match g.p.plane {
        Engine(..) => nacelle(g),
        Tank(i, _) => tank(g, i),
        _ => match g.p.id {
            "112A" => forward(g),
            "117A" => electronics(g),
            "311BL" => trim(g),
            "315A" => apu(g),
            "brake-service" => brake(g),
            _ => unreachable!(),
        },
    }
}
