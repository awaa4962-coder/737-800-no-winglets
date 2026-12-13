//! Formed internal skins and captive hardware. The profiles are evaluated in
//! the actual skin chart, including the step in the aft corner of each PACK.
use super::*;

pub(super) fn leaf(g: &mut Rack, outline: &[[f64; 2]]) {
    let p = g.p;
    let large = p.id.starts_with("pack-") || p.id == "315A";
    let oval = p.id == "conditioned-air";
    let valve = p.id == "outflow-valve";
    let duct = matches!(p.id, "apu-inlet" | "ram-air-left" | "ram-air-right");
    let horizontal = p.hinge < 2;
    let facing = if matches!(p.hinge, 0 | 3) { 1. } else { -1. };
    let (w, h) = if horizontal { (p.w, p.h) } else { (p.h, p.w) };
    let f = g.frame;
    let point = |x, y, d| sub(f.inverse(p.point(x, y)), [0., 0., d]);
    let q = |x, y, d| {
        if horizontal {
            point(x, y, d)
        } else {
            point(y, x, d)
        }
    };
    let n = if large {
        32
    } else if valve {
        8
    } else {
        14
    };
    let span = w * if oval { 0.21 } else { 0.76 };
    let barrel = if large { 0.228 } else { 0.126 };
    for k in 0..if valve { 2 } else { 1 } {
        let edge = if k == 0 { facing } else { -facing };
        let y = h * edge * if oval { 0.482 } else { 0.496 };
        // Form the two knuckle sets around the same straight rotation
        // axis as Panel::pose, even on an arched or oval door. Only the
        // inboard sector of a knuckle is exposed below the skin.
        let pivot = q(0., 0.5 * h * edge, 0.);
        let dir = sub(q(1., 0.5 * h * edge, 0.), pivot);
        let down = unit(sub([0., 0., -1.], scale(dir, -dir[2] / dot(dir, dir))));
        let tangent = unit(cross(dir, down));
        let near = if large { 1.08 } else { 1.04 };
        let radius = if large { 0.54 } else { 0.34 };
        for i in 0..n {
            let step = span / n as f64;
            let x = step * i as f64 - span * 0.5;
            let key = if k == 0 {
                "back-hinges/steel"
            } else {
                "aft-hinges/steel"
            };
            let body = if i % 2 == 0 {
                g.m(ALLOY)
            } else {
                g.item(key, SS)
            };
            let shell = |u: f64, j: usize, r: f64| {
                let (s, c) = (near * (j as f64 / 6. - 1.)).sin_cos();
                let a = add(pivot, scale(dir, x + u * step));
                add(a, add(scale(down, c * r), scale(tangent, s * r)))
            };
            let inner = radius * 0.77;
            for (j, a, b) in [(0, 0.95, 0.), (12, 0., 0.95)] {
                body.quad(
                    shell(a, j, inner),
                    shell(b, j, inner),
                    shell(b, j, radius),
                    shell(a, j, radius),
                );
            }
            for j in 0..12 {
                for (a, b, r) in [(0.95, 0., radius), (0., 0.95, inner)] {
                    body.quad(
                        shell(a, j, r),
                        shell(b, j, r),
                        shell(b, j + 1, r),
                        shell(a, j + 1, r),
                    );
                }
                for (u, a, b) in [(0., radius, inner), (0.95, inner, radius)] {
                    body.quad(
                        shell(u, j, a),
                        shell(u, j, b),
                        shell(u, j + 1, b),
                        shell(u, j + 1, a),
                    );
                }
            }
            if i % 2 == 0 {
                let edge_point = |u| q(x + u * step, 0.5 * h * edge, 0.73);
                body.quad(
                    shell(0.08, 6, radius),
                    shell(0.87, 6, radius),
                    edge_point(0.87),
                    edge_point(0.08),
                );
            } else {
                body.quad(
                    shell(0.04, 6, radius),
                    shell(0.91, 6, radius),
                    q(x + step * 0.91, y, 0.307),
                    q(x + step * 0.04, y, 0.307),
                );
                let limit = y - edge * barrel * 4.6;
                let tab = |u, v| q(x + u * step, v, 0.307);
                body.quad(
                    tab(0.04, y),
                    tab(0.91, y),
                    tab(0.91, limit),
                    tab(0.04, limit),
                );
                let yc = limit + edge * barrel;
                body.cylinder(
                    q(x + step * 0.47, yc, 0.25),
                    q(x + step * 0.47, yc, 0.39),
                    barrel * 0.63,
                    10,
                );
            }
        }
    }
    if valve {
        // The rear and front pieces must follow their own hinge transforms.
        for s in [-1., 1.] {
            let part = g.item(
                if s > 0. {
                    "aft-ribs/steel"
                } else {
                    "back-ribs/steel"
                },
                ALLOY,
            );
            for x in [-0.30 * w, 0., 0.30 * w] {
                let path: Vec<_> = (0..=8)
                    .map(|j| q(x, s * h * (0.05 + j as f64 * 0.048), 0.29))
                    .collect();
                part.tube(&path, 0.094, 8);
                for f in [0.08, 0.41] {
                    part.cylinder(q(x, s * h * f, 0.3), q(x, s * h * f, 0.45), 0.105, 8);
                }
            }
        }
        return;
    }
    // Hemmed edge, countersunk rivets, and a separate compressed liner seal.
    let border = if large { 0.966 } else { 0.90 };
    let inset = |[x, y]: [f64; 2], t, d| point(x * t, y * t, d);
    for (j, (&a, &b)) in outline
        .iter()
        .zip(outline.iter().cycle().skip(1))
        .enumerate()
    {
        let pos = |t, d| inset(a, t, d);
        let left = pos(border, 0.324);
        let right = inset(b, border, 0.324);
        let metal = g.item("back-edge/brushed", AL);
        metal.quad(left, right, inset(b, 0.994, 0.324), pos(0.994, 0.324));
        metal.quad(left, right, inset(b, border, 0.26), pos(border, 0.26));
        if large || j % 2 == 0 {
            let f = (border + 0.994) * 0.5;
            let r = if large { 0.105 } else { 0.053 };
            g.item("back-latch", SS)
                .cylinder(pos(f, 0.3), pos(f, 0.365), r, 10);
        }
    }

    // Pressed hat channels. The feet touch the liner and the crown rises
    // above it; all six bends run continuously along the curved door.
    let spacing = if large {
        0.61
    } else if duct {
        0.13
    } else {
        0.19
    };
    let rib_count = if large { 9 } else { 2 };
    for i in 0..rib_count {
        let x = if large {
            (i as f64 - 4.) * 0.098 * w
        } else {
            (i as f64 - 0.5) * 0.48 * w
        };
        let mut limits = [-0.415 * h, 0.415 * h];
        if large && x > 30. {
            if facing < 0. {
                limits[1] = 8.05;
            } else {
                limits[0] = -8.05;
            }
        }
        let path = |j: usize, u: f64, d: f64| {
            q(
                x + u * spacing,
                limits[0] + (limits[1] - limits[0]) * (j as f64 / 10.),
                0.266 + d * spacing,
            )
        };
        let profile = [
            (-1., 0.),
            (-0.88, 0.12),
            (-0.64, 0.12),
            (-0.48, 0.61),
            (0.48, 0.61),
            (0.64, 0.12),
            (0.88, 0.12),
            (1., 0.),
        ];
        for a in profile.windows(2) {
            let v = |j, k: usize| path(j, a[k].0, a[k].1);
            let rail = g.item("back-ribs", ALLOY);
            for j in 0..10 {
                rail.quad(v(j, 0), v(j, 1), v(j + 1, 1), v(j + 1, 0));
            }
            for j in [0, 10] {
                rail.triangle(v(j, 0), v(j, 1), path(j, 0., 0.));
            }
        }
        for j in (1..10).step_by(2) {
            g.item("back-latch", SS).cylinder(
                path(j, 0., 0.48),
                path(j, 0., 0.78),
                spacing * 0.24,
                8,
            );
        }
    }
    if duct {
        return;
    }
    let r = if large { 0.26 } else { 0.105 };
    for s in [-1., 1.] {
        let x = w * s * if oval { 0.2 } else { 0.32 };
        let y = -facing * h * 0.366;
        let a = |u: f64, v: f64, d: f64| q(x + u * r, y + v * r * facing, 0.26 + r * d);
        let metal = g.item("back-latch", SS);
        metal.cylinder(a(-3.5, 0., 2.2), a(3.5, 0., 2.2), r * 0.66, 12);
        for j in [-1., 1.] {
            let ux = 2.45 * j;
            metal.cylinder(a(ux, 0., 0.), a(ux, 0., 2.24), r * 0.89, 12);
            metal.cylinder(a(ux, -1.45, 0.), a(ux, -1.45, 0.87), r * 0.66, 6);
            metal.cylinder(a(ux, 0., 0.39), a(ux, 4.25, 0.39), r * 0.55, 9);
        }
        let black = g.item("back-lock", BLACK);
        black.cylinder(a(-1.68, 0., 2.2), a(1.68, 0., 2.2), r * 1.47, 16);
        black.frustum(a(0., 0., 2.2), a(0., 4.15, 1.67), r * 1.36, r * 1.08, 12);
        // Spring on the transverse latch pin.
        let spring: Vec<_> = (0..=54)
            .map(|i| {
                let t = i as f64 / 54.;
                let (sn, cs) = (t * TAU * 6.).sin_cos();
                a(3. * t - 1.5, 1.58 * sn, 2.2 + 1.58 * cs)
            })
            .collect();
        g.item("back-latch", SS).tube(&spring, 0.105 * r, 5);
        let y0 = h * facing * if oval { 0.444 } else { 0.492 };
        let y1 = h * facing * 0.306;
        let u = if oval { x * 0.40 } else { x };
        let v = if oval { x * 0.84 } else { x + s * 0.065 * w };
        let wire: Vec<_> = (0..=20)
            .map(|i| {
                let t = i as f64 / 20.;
                q(
                    u + (v - u) * t,
                    y0 + (y1 - y0) * t,
                    0.327 + r * 2.45 * (TAU * 0.5 * t).sin(),
                )
            })
            .collect();
        g.item("back-strap/braid", BRASS).tube(&wire, r * 0.58, 10);
        for (x, y) in [(u, y0), (v, y1)] {
            g.item("back-strap/braid", BRASS)
                .cylinder(q(x, y, 0.207), q(x, y, 0.38), 1.27 * r, 12);
            g.item("back-latch", SS)
                .cylinder(q(x, y, 0.31), q(x, y, 0.442), 0.84 * r, 6);
        }
    }
}

/// Clamp straps and secondary pipes sit on the same datum as the two
/// heat exchanger boxes and the water separator. Avoid unsupported lines
/// hanging in the free space between the ACM and the aft bulkhead.
fn pack_supports(g: &mut Rack) {
    let s = g.p.u.signum();
    let yc = 3.47 * s;
    for y in [-7., 7.].map(|y| y - 2.93 * s) {
        g.m(ALLOY).cuboid([27., y, -15.2], [21.6, 10.9, 2.65]);
        for x in [16., 38.] {
            g.m(PRIMER).cuboid([x, y, -15.1], [1.58, 11.9, 2.78]);
        }
        // Shallow transverse ties above the stacked radiator fins.
        for t in [-1., 1.] {
            g.m(ALLOY)
                .cuboid([27., y + 2.22 * t, -6.82], [23.94, 0.16, 0.19]);
            for x in [15.19, 27., 38.8] {
                let cy = y + t * 5.76;
                g.m(ALLOY)
                    .cylinder([x, cy, -6.91], [x, cy, -6.67], 0.225, 6);
                g.m(SS).cylinder([x, cy, -6.71], [x, cy, -6.64], 0.11, 9);
            }
        }
    }
    // The cylinder is carried on two saddles and a fore/aft frame.
    for x in [-31., -22., -7., 6.1] {
        let height = if x < -10. { 5.3 } else { 5.73 };
        for d in [-1., 1.] {
            let a = [x, yc + 4.9 * d, -16.1];
            let b = [x, yc + height * 0.74 * d, -8.31 - height * 0.64];
            g.m(PRIMER).cuboid(a, [2.73, 2.4, 0.93]);
            g.m(AL).cylinder(a, b, 0.35, 14);
            g.m(SS)
                .cylinder(sub(b, [0.6, 0., 0.]), add(b, [0.6, 0., 0.]), 0.42, 8);
        }
    }
    g.m(AL).cuboid([-26., yc, -3.21], [6.06, 1.36, 0.16]);
    g.screws([-26., yc, -3.13], 2.98, 0.55, 0.057);
    // Split-line bolts around the machined flanges, not on the flexible fabric.
    for (x, r) in [(-7., 5.53), (-2., 4.77), (1., 3.99), (6.1, 5.54)] {
        for j in 0..16 {
            let (sn, cs) = ((j as f64 + 0.5) * TAU / 16.).sin_cos();
            let p = |u| [x + u, yc + sn * r, -8.31 + cs * r];
            g.m(ALLOY).cylinder(p(0.31), p(0.51), 0.16, 6);
        }
    }
    for (x, y) in [
        (-33., -9. * s),
        (-16., -9. * s),
        (-1., -9. * s),
        (24., 0.),
        (35., 0.),
    ] {
        for u in [x - 1.17, x + 1.17] {
            g.m(ALLOY).cuboid([u, y, -3.23], [0.61, 1.13, 0.50]);
            g.m(SS)
                .cylinder([u, y - 0.76, -3.12], [u, y + 0.72, -3.12], 0.13, 9);
            g.m(SS)
                .cylinder([u, y + 0.58, -3.12], [u, y + 0.76, -3.12], 0.216, 6);
        }
    }
    // Harness conduits and their individual combs at the outboard bulkhead.
    for x in [-36., -18., 0.] {
        let y = s * 12.96;
        g.m(PRIMER).cuboid([x, y, -11.96], [1.34, 1.24, 9.10]);
        g.m(ALLOY)
            .cylinder([x, 11.52 * s, -7.59], [x, 13. * s, -4.46], 0.27, 10);
        for j in 0..4 {
            let yy = s * (11.5 + 0.47 * j as f64);
            let z = -7.24 + 0.85 * j as f64;
            g.m(SS)
                .cylinder([x - 0.14, yy, z], [x + 0.14, yy, z], 0.35, 14);
        }
    }
    for x in [-24., 3.] {
        let y = -5. * s;
        // Servo with flanged cannon plug and flex loom going to a rigid socket.
        g.m(ALLOY)
            .cylinder([x - 2., y, -4.4], [x - 2.78, y, -4.4], 0.64, 12);
        g.m(BRASS)
            .cylinder([x - 2.72, y, -4.4], [x - 3.17, y, -4.4], 0.52, 8);
        g.item("conduit", BLACK).tube(
            &[
                [x - 3.06, y, -4.4],
                [x - 3.74, y, -4.4],
                [x - 4.2, y, -5.18],
                [x - 4.2, y, -8.6],
                [x - 3.9, -6.3 * s, -13.],
                [x - 3.9, -6.3 * s, -16.4],
            ],
            0.265,
            12,
        );
        for (k, material) in [(0, BRASS), (1, AL)] {
            let z = -3.42 - k as f64 * 0.83;
            g.m(material).tube(
                &[
                    [x + 1.91, y, z],
                    [x + 2.88, y, z],
                    [x + 3.47, -5.24 * s, z - 0.2],
                    [x + 3.57, -6.87 * s, -5.09],
                    [x + 3.57, -8. * s, -5.17],
                ],
                0.124,
                10,
            );
            g.m(SS)
                .cylinder([x + 1.98, y, z], [x + 2.43, y, z], 0.251, 6);
        }
        // The valve boss carries the drive rather than a floating cap.
        g.m(ALLOY).cylinder([x, y, -2.43], [x, y, -2.06], 0.48, 12);
        g.m(SS).cylinder([x, y, -2.15], [x, y, -1.94], 0.32, 6);
    }
}

fn flange(g: &mut Rack, x: f64, y: f64, r: f64, z: f64) {
    g.m(AL).cylinder([x, y, z], [x, y, z + 0.19], r, 42);
    g.ring([x, y, z + 0.165], r * 0.81, r * 0.035, ALLOY);
    for k in 0..8 {
        let (s, c) = (TAU * k as f64 / 8. + 0.12).sin_cos();
        let a = [x + c * r * 0.89, y + s * r * 0.89, z + 0.16];
        g.m(SS).cylinder(a, add(a, [0., 0., 0.15]), r * 0.056, 6);
    }
}

pub(super) fn install(g: &mut Rack) {
    let p = g.p;
    match p.id {
        "pack-left" | "pack-right" => return pack_supports(g),
        "conditioned-air" => {
            for i in 0..24 {
                let (s, c) = (TAU * (i as f64 + 0.5) / 24.).sin_cos();
                // Follow the tapered skirt between the mouth and the recessed edge.
                let x = 7.48 * c;
                let y = 5.10 * s;
                g.m(ALLOY).cylinder([x, y, -4.79], [x, y, -4.37], 0.118, 6);
            }
            return;
        }
        "external-power" => {
            g.m(ALLOY).cuboid([0., 0., -4.42], [6.42, 7.71, 0.59]);
            // The backshell/chassis and the four recessed insulators are
            // separate from the six existing contacts.
            for u in [-1., 1.] {
                for v in [-1., 1.] {
                    let (x, y) = (u * 2.88, -0.71 + v * 1.08);
                    g.m(ALLOY).cylinder([x, y, -2.95], [x, y, -2.67], 0.159, 12);
                    g.m(SS).cylinder([x, y, -2.68], [x, y, -2.565], 0.117, 6);
                }
                g.ring([u * 1.5, 1.24, -2.88], 0.456, 0.059, ALLOY);
            }
        }
        "pressure-refuel" => {
            g.m(ALLOY).cuboid([5.1, 0., -5.51], [13.38, 11.38, 0.22]);
            g.m(ALLOY).cuboid([-7.2, 4.96, -5.50], [9.18, 2.35, 0.27]);
            g.m(ALLOY)
                .cylinder([-6.1, -6.5, -5.64], [-6.1, -6.5, -3.65], 0.7, 22);
            for y in [-5.27, 5.27] {
                for x in [0.21, 10.0] {
                    g.m(SS).cylinder([x, y, -3.95], [x, y, -3.83], 0.141, 14);
                    g.m(ALLOY).cuboid([x, y, -3.83], [0.165, 0.028, 0.012]);
                }
            }
            for i in 0..3 {
                let x = gauge(i);
                g.ring([x, 1.95, -3.86], 0.55, 0.046, BLACK);
                for j in 0..3 {
                    let (sn, cs) = (TAU * (j as f64 + 0.25) / 3.).sin_cos();
                    let p = [x + cs * 1.494, -3.38 + sn * 1.494, -3.58];
                    g.m(SS).cylinder(p, add(p, [0., 0., 0.075]), 0.072, 8);
                }
            }
            // Grounding socket and lock nut.
            g.ring([-2.56, -4.90, -4.15], 0.40, 0.072, SS);
            g.m(ALLOY)
                .cylinder([-2.56, -4.9, -5.60], [-2.56, -4.9, -5.04], 0.64, 6);
        }
        "potable-water" | "lavatory-service" => {
            let water = p.id == "potable-water";
            let (x, u, r, y) = if water {
                (-3.7, 0.07, 1.65, 0.35)
            } else {
                (-5.2, 1.4, 3.01, 0.)
            };
            flange(g, x, y, r, -4.70);
            flange(g, u, 0.35, 1.48, -4.70);
            // Secure the cap in its recess so its chain does not float.
            g.m(ALLOY)
                .cylinder([u, -2.69, -4.7], [u, -2.69, -3.15], 0.789, 20);
            g.m(ALLOY).cuboid(
                [if water { 3.64 } else { 6.70 }, 0., -4.59],
                [2.12, 3.77, 0.25],
            );
            g.m(ALLOY).cuboid(
                [0., if water { 2.94 } else { 4.33 }, -4.49],
                [if water { 7.66 } else { 12.58 }, 1.17, 0.48],
            );
            g.m(AL).cuboid([u, -2.69, -1.75], [1.36, 0.20, 0.34]);
        }
        "pneumatic" => {
            flange(g, -1.4, 0., 2.55, -4.70);
            g.m(ALLOY).cuboid([3.8, 1.3, -4.45], [5.66, 1.11, 0.51]);
            g.m(ALLOY)
                .cylinder([2.67, -0.65, -4.71], [2.67, -0.65, -4.35], 0.84, 6);
            g.m(SS)
                .cylinder([2.67, -0.65, -2.21], [2.67, -0.65, -1.66], 0.25, 6);
        }
        _ => return,
    }
    // Folded return around the fixed recess; independent of lid motion.
    let f = g.frame;
    let rim = p.rim();
    let edge = |[x, y]: [f64; 2], t, d| sub(f.inverse(p.point(x * t, y * t)), [0., 0., d]);
    for (j, (&a, &b)) in rim.iter().zip(rim.iter().cycle().skip(1)).enumerate() {
        g.m(ALLOY).quad(
            edge(a, 1., 0.50),
            edge(b, 1., 0.50),
            edge(b, 0.944, 0.67),
            edge(a, 0.944, 0.67),
        );
        if j % 2 == 0 {
            g.m(SS)
                .cylinder(edge(a, 0.972, 0.647), edge(a, 0.972, 0.50), 0.064, 9);
        }
    }
}
