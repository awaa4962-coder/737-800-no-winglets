//! Components exposed by the maintenance opening. All dimensions in this
//! module are inches, in the engine datum used by accessories. Handed shells
//! are sampled independently. The clock positions of the accessories remain
//! unchanged between the two engines.
use super::*;
use nacelle::INNER_SEAT;
use reverser::cowl_axis;

const FAN_LATCHES: [f64; 3] = [507., 520., 534.];
const CORE_LATCHES: [f64; 4] = [549.8, 565.95, 582.2, 599.8];
const SHOULDER: f64 = 68. * PI / 180.;

fn port(lat: f64, a: f64) -> f64 {
    if lat > 0. {
        a
    } else {
        PI - a
    }
}

fn station(side: Side, x: f64, a: f64, f: f64) -> Point {
    inches(duct_point(side, study_x(x), f, a))
}

fn prefix(core: bool) -> &'static str {
    if core {
        "core-cowl"
    } else {
        "fan-case"
    }
}

fn hinge_line(side: Side, lat: f64, core: bool) -> [Point; 2] {
    let (a, b) = cowl_axis(side, lat, core);
    [inches(a), inches(b)]
}

// The fan panel has a forward and aft telescopic prop. Locate the feet at
// the case frames so that the oil tank and AGB remain accessible in between.
pub(super) fn pins(side: Side, lat: f64, core: bool, forward: bool) -> [Point; 2] {
    if core {
        [
            surface(546., 22.65, port(lat, -1.08)),
            wall(side, true, 582., port(lat, -0.83), 0.84),
        ]
    } else {
        let x = if forward { 496.55 } else { 541.07 };
        [
            surface(x, 35.15, port(lat, -0.265)),
            wall(side, false, x, port(lat, 0.614), 1.38),
        ]
    }
}

fn clevis(k: &mut Kit, root: Point, pin: Point, axis: Point) {
    k[CHROME].cylinder(
        move_by(pin, axis, -0.93),
        move_by(pin, axis, 0.93),
        0.19,
        12,
    );
    for d in [-1., 1.] {
        let v = move_by(pin, axis, d * 0.56);
        let p = move_by(root, axis, d * 0.56);
        k[CAST].cylinder(move_by(v, axis, -0.135), move_by(v, axis, 0.135), 0.49, 12);
        k[CAST].frustum(p, v, 0.48, 0.32, 8);
        k[CHROME].cylinder(
            move_by(pin, axis, d * 0.68),
            move_by(pin, axis, d * 0.87),
            0.32,
            6,
        );
    }
}

fn stay(
    out: &mut Vec<Part>,
    fixed: &mut Kit,
    leaf: &mut Kit,
    side: Side,
    lat: f64,
    core: bool,
    forward: bool,
) {
    let [foot, tip] = pins(side, lat, core, forward);
    let root = |p: Point, r: f64| surface(p[0], r, p[1].atan2(p[2]));
    let base = if core {
        root(foot, 17.48)
    } else {
        root(foot, 31.55)
    };
    let inner = move_by(
        tip,
        normal(tip[1].atan2(tip[2])),
        if core { 0.74 } else { 0.94 },
    );
    clevis(fixed, base, foot, X);
    clevis(leaf, inner, tip, X);
    let kind = if core { "core" } else { "fan" };
    let tag = if forward { "fore/" } else { "" };
    let id = format!("hold-open-strut/{kind}/{lat}/{tag}");
    for (suffix, r, color, rough, metal) in [
        ("tube", 0.255, 0xb8c5c9, 0.19, 0.90),
        ("rod", 0.415, 0x232426, 0.44, 0.59),
        ("collar", 0.507, 0xbcc1bb, 0.27, 0.80),
        ("band", 0.525, 0xe8b43c, 0.43, 0.24),
    ] {
        let mut b = Builder::new();
        b.cylinder([0.; 3], [0., 1., 0.], r * INCH, 16);
        push(out, &format!("{id}{suffix}"), b, color, rough, metal);
    }
}

pub(super) fn stay_pose(side: Side, lat: f64, core: bool, forward: bool, cowl: Mat4) -> [Mat4; 4] {
    let [foot, tip] = pins(side, lat, core, forward).map(into_engine);
    let end = transform(cowl, tip);
    let axis = unit(sub(end, foot));
    // A rigid black sleeve slides over a polished piston. The ferrule stays
    // a fixed distance from the moving lug at every intermediate position.
    let sleeve = if core {
        35.8
    } else if forward {
        31.6
    } else {
        30.35
    };
    let shoulder = move_by(end, axis, -sleeve * INCH);
    let collar = move_by(shoulder, axis, 1.55 * INCH);
    [
        segment(foot, shoulder),
        segment(shoulder, end),
        segment(shoulder, collar),
        segment(collar, move_by(collar, axis, 0.25 * INCH)),
    ]
}

fn hinges(leaf: &mut Kit, fixed: &mut Kit, side: Side, lat: f64, core: bool) {
    let [f, g] = hinge_line(side, lat, core);
    let axis = unit(sub(g, f));
    for u in [0.075, 0.35, 0.65, 0.925] {
        let p = lerp(f, g, u);
        let a = port(lat, if core { PI / 3. } else { SHOULDER });
        let x = mix(
            if core { 544. } else { 493.07 },
            if core { 609.3 } else { 543.93 },
            u,
        );
        let fixed_pad = wall(side, false, x, a + lat * 0.058, 0.60);
        let moving_pad = wall(side, false, x, a - lat * 0.056, 0.58);
        fixed[CHROME].cylinder(move_by(p, axis, -2.1), move_by(p, axis, 2.1), 0.25, 10);
        leaf[CAST].cylinder(move_by(p, axis, -0.95), move_by(p, axis, 0.95), 0.45, 14);
        for d in [-1., 1.] {
            let finger = move_by(p, axis, d * 1.48);
            fixed[CAST].cylinder(
                move_by(finger, axis, -0.48),
                move_by(finger, axis, 0.48),
                0.45,
                12,
            );
            fixed[CAST].frustum(finger, move_by(fixed_pad, axis, d * 1.48), 0.32, 0.54, 8);
            leaf[CAST].frustum(
                move_by(p, axis, d * 0.53),
                move_by(moving_pad, axis, d * 0.53),
                0.28,
                0.56,
                8,
            );
        }
    }
}

// Close the thickness of both the inner fixed structure and the missing
// upper and lower beams. The annulus must remain open fore/aft for airflow.
fn inner_beams(k: &mut Kit, side: Side, lat: f64) {
    for a in [port(lat, -FRAC_PI_2), port(lat, PI / 3.)] {
        let at = |i: usize, f: f64| station(side, mix(544., INNER_SEAT, i as f64 / 20.), a, f);
        grid(
            &mut k[OLIVE],
            20,
            1,
            (a.sin() < 0.) != (lat > 0.),
            false,
            |i, v| at(i, mix(-0.055, 1., v)),
        );
        for f in [0.02, 0.92] {
            let rail: Vec<_> = (0..=20)
                .map(|i| {
                    let pt = at(i, f);
                    if a.sin() > 0. {
                        move_by(pt, Z, lat * 0.22)
                    } else {
                        pt
                    }
                })
                .collect();
            k[CAST].tube(&rail, 0.18, 8);
        }
    }
    for x in [544., INNER_SEAT] {
        let lo = if lat > 0. { -FRAC_PI_2 } else { 2. * PI / 3. };
        grid(&mut k[OLIVE], 1, 48, x > 544., false, |i, t| {
            station(
                side,
                x,
                lo + 5. * PI * t / 6.,
                if i == 0 { -0.055 } else { 0. },
            )
        });
    }
}

// A moulded fan door has painted ribs and strips of reddish damping blanket
// in the crown. Reflective insulation belongs around the hot inner fan duct.
pub(super) fn lining(out: &mut Vec<Part>, side: Side, lat: f64, core: bool, inspection: bool) {
    let mut k = kit();
    let mut fixed = kit();
    let (first, last, shoulder, depth) = if core {
        (544., INNER_SEAT, PI / 3., 0.16)
    } else {
        (493.07, 543.93, SHOULDER, 0.55)
    };
    let (lo, hi) = if lat > 0. {
        (-FRAC_PI_2, shoulder)
    } else {
        (PI - shoulder, PI * 1.5)
    };
    let sample = |u: f64, v: f64, d: f64| {
        // Mitre the inner return against the swept inlet aft bulkhead.
        // Keep the outer edge exactly on the painted cowl seam.
        let bevel = if core {
            0.
        } else {
            d * 0.72 * (1. - u * 8.).max(0.)
        };
        wall(side, core, mix(first, last, u) + bevel, mix(lo, hi, v), d)
    };
    let skin = |u: f64, v: f64, d: f64| sample(u, if lat > 0. { v } else { 1. - v }, depth + d);
    let nr = if inspection { 22 } else { 9 };
    let na = if inspection { 84 } else { 36 };
    grid(&mut k[OLIVE], nr, na, true, false, |i, v| {
        sample(i as f64 / nr as f64, v, depth)
    });
    if core {
        inner_beams(&mut k, side, lat);
    }
    for u in [0., 1.] {
        grid(&mut k[CAST], 1, na, u == 0., false, |i, v| {
            sample(u, v, depth * i as f64)
        });
        grid(&mut k[CAST], nr, 1, u == 0., false, |i, v| {
            sample(i as f64 / nr as f64, u, depth * v)
        });
    }
    let hoops = &[0.018, 0.218, 0.415, 0.61, 0.804, 0.982];
    for arc in hoops.windows(2) {
        let sectors = if core { 4 } else { 1 };
        for j in 0..sectors {
            let low = if core {
                (j as f64 + 0.031) / 4.
            } else {
                0.48 + 0.10 * arc[0]
            };
            let high = if core { (j as f64 + 0.969) / 4. } else { 0.963 };
            let m = if core { FOIL } else { SCARLET };
            let b = &mut k[m];
            let start = b.mesh.uvs.len();
            let n = if inspection { 14 } else { 6 };
            grid(
                b,
                if inspection { 7 } else { 3 },
                n,
                lat > 0.,
                false,
                |row, t| {
                    let s = row as f64 / if inspection { 7. } else { 3. };
                    let u = mix(arc[0] + 0.014, arc[1] - 0.014, s);
                    let ripple = if core {
                        0.035 * (s * 17. + t * 12.).sin()
                    } else {
                        0.
                    };
                    skin(
                        u,
                        mix(low, high, t),
                        0.13 + (0.069 + ripple) * (PI * s).sin() * (PI * t).sin(),
                    )
                },
            );
            if core {
                for uv in &mut b.mesh.uvs[start..] {
                    uv[0] *= 3.;
                    uv[1] *= 5.;
                }
            }
        }
    }
    for &u in hoops {
        let n = if inspection { 60 } else { 26 };
        let arc: Vec<_> = (0..=n)
            .map(|j| skin(u, 0.012 + 0.976 * j as f64 / n as f64, 0.16))
            .collect();
        k[OLIVE].tube(&arc, 0.26, 7);
        if inspection {
            // A shallow flanged hat section, not just a wire hoop.
            for (i, (t, h)) in [(0.013, 0.), (0.007, 0.41), (-0.007, 0.41)]
                .into_iter()
                .enumerate()
            {
                let (tn, hn) = [(0.007, 0.41), (-0.007, 0.41), (-0.013, 0.)][i];
                grid(&mut k[OLIVE], 1, n, lat < 0., false, |row, v| {
                    let (x, y) = if row == 0 { (t, h) } else { (tn, hn) };
                    skin(u + x, 0.012 + v * 0.976, y)
                });
            }
            for j in 0..17 {
                let v = 0.027 + 0.059 * j as f64;
                k[CHROME].cylinder(skin(u, v, 0.377), skin(u, v, 0.465), 0.11, 6);
            }
        }
    }
    for v in [0.019, 0.985] {
        let rail: Vec<_> = (0..=12)
            .map(|j| skin(0.01 + 0.98 * j as f64 / 12., v, 0.14))
            .collect();
        k[OLIVE].tube(&rail, 0.24, 7);
    }
    for u in [0.003, 0.997] {
        let bead: Vec<_> = (0..=na)
            .map(|j| skin(u, 0.004 + 0.992 * j as f64 / na as f64, 0.03))
            .collect();
        k[if core { SCARLET } else { RUBBER }].tube(&bead, 0.145, 7);
    }
    hinges(&mut k, &mut fixed, side, lat, core);
    stay(out, &mut fixed, &mut k, side, lat, core, false);
    if !core {
        stay(out, &mut fixed, &mut k, side, lat, core, true);
    }
    if inspection {
        fittings(out, &mut k, side, lat, core);
    }
    merge(out, &format!("{}/lugs/{lat}", prefix(core)), fixed, None);
    merge(out, &format!("{}/leaf/{lat}", prefix(core)), k, None);
}

fn latch_axis(side: Side, x: f64) -> Point {
    let mut p = wall(side, false, x, -FRAC_PI_2 + 0.045, 0.);
    p[1] -= 0.175;
    p
}
pub(super) fn handle_poses(side: Side, core: bool, angle: f64, leaf: Mat4) -> [Mat4; 4] {
    let stations = if core {
        CORE_LATCHES
    } else {
        [
            FAN_LATCHES[0],
            FAN_LATCHES[1],
            FAN_LATCHES[2],
            FAN_LATCHES[2],
        ]
    };
    stations.map(|x| {
        let axis = into_engine(latch_axis(side, x));
        let opening = smooth(angle / 0.115) * if core { -1.21 } else { -1.39 };
        contracts::multiply(leaf, reverser::pivot(axis, X, opening))
    })
}

fn locks(out: &mut Vec<Part>, k: &mut Kit, side: Side, lat: f64, core: bool) {
    let xs: &[f64] = if core { &CORE_LATCHES } else { &FAN_LATCHES };
    for (j, &x) in xs.iter().enumerate() {
        let mut p = latch_axis(side, x);
        p[2] *= lat;
        let seat = add(p, [0., 0.28, -0.61 * lat]);
        k[CAST].cuboid(seat, [2.77, 0.16, 1.80]);
        k[CHROME].cylinder(move_by(p, X, -1.33), move_by(p, X, 1.33), 0.154, 12);
        for sign in [-1., 1.] {
            let doc = move_by(p, X, sign * 1.07);
            k[CAST].cuboid(add(doc, [0., 0.136, 0.]), [0.34, 0.52, 0.56]);
            let base = add(doc, [0., 0.80, -0.42 * lat]);
            k[OLIVE].cuboid(base, [0.47, 0.62, 1.37]);
            k[CHROME].cylinder(base, add(base, [0., 0.42, 0.]), 0.18, 6);
        }
        if lat < 0. {
            k[CAST].cuboid(add(p, [0., -0.05, 0.64]), [1.58, 0.24, 0.92]);
            continue;
        }
        // All orange handles sit on one keel edge. The opposite half carries
        // the silver keepers. Their rotation follows the door's own pivot.
        let mut lever = Builder::new();
        for d in [-1., 1.] {
            let a = add(p, [d * 0.53, 0., 0.]);
            lever.cylinder(a, add(a, [0., 0., -1.19]), 0.135, 8);
        }
        lever.cuboid(add(p, [0., 0., -0.97]), [1.19, 0.19, 1.]);
        lever.cylinder(
            add(p, [-0.72, 0., -1.44]),
            add(p, [0.72, 0., -1.44]),
            0.14,
            8,
        );
        for v in &mut lever.mesh.positions {
            *v = into_engine(v.map(f64::from)).map(|n| n as f32);
        }
        push(
            out,
            &format!("{}/latch/{j}/{}", prefix(core), if core { 1 } else { 5 }),
            lever,
            if core { 0x9c9d91 } else { 0xeb6725 },
            0.38,
            if core { 0.66 } else { 0.17 },
        );
    }
}

fn fittings(out: &mut Vec<Part>, k: &mut Kit, side: Side, lat: f64, core: bool) {
    locks(out, k, side, lat, core);
    if core {
        torque_box(k, side, lat);
    } else {
        // Paint under the oil access panel and the short longitudinal
        // members between the last two formers are peculiar to this half.
        let plate = |x: f64, a: f64, d: f64| wall(side, false, x, port(lat, a), d);
        for a in [-1.442, -1.312, 0.934] {
            for x in [496., 506., 516., 526., 536.] {
                let pts: Vec<_> = (0..=4)
                    .map(|i| plate(x + 1.61 * i as f64, a, 0.75))
                    .collect();
                k[OLIVE].tube(&pts, 0.235, 8);
                for p in [pts[0], pts[4]] {
                    k[CHROME].sphere(p, 0.246, 7);
                }
            }
        }
        if lat < 0. {
            let mut edges = vec![];
            for (x, a, u, b) in [
                (511., -0.38, 529., -0.38),
                (529., -0.38, 529., 0.08),
                (529., 0.08, 511., 0.08),
                (511., 0.08, 511., -0.38),
            ] {
                for j in 0..10 {
                    let s = j as f64 / 10.;
                    edges.push(plate(mix(x, u, s), mix(a, b, s), 0.99));
                }
            }
            edges.push(edges[0]);
            k[RUBBER].tube(&edges, 0.17, 9);
            for x in [515., 525.] {
                k[CAST].cylinder(
                    plate(x - 1.3, 0.08, 1.02),
                    plate(x + 1.3, 0.08, 1.02),
                    0.34,
                    9,
                );
            }
        }
    }
}

fn torque_box(k: &mut Kit, side: Side, lat: f64) {
    // Green front ring of the C-duct, seen behind the black fan-door props.
    // Do not bridge across the bypass. The lines follow the tilted flange.
    let face = |t: f64, d: f64, shift: f64| {
        let a = port(lat, mix(-FRAC_PI_2, PI / 3., t));
        move_by(
            lerp(
                station(side, 544.04, a, 1.),
                wall(side, false, 544.04, a, 0.),
                d,
            ),
            X,
            -shift,
        )
    };
    grid(&mut k[OLIVE], 1, 80, lat < 0., false, |row, v| {
        face(v, 0.03 + 0.932 * row as f64, 0.055)
    });
    for d in [0.058, 0.90] {
        let path: Vec<_> = (0..=80).map(|j| face(j as f64 / 80., d, 0.14)).collect();
        k[RUBBER].tube(&path, 0.096, 7);
        for j in 0..45 {
            let t = (j as f64 + 0.5) / 45.;
            let dd = if d < 0.5 { 0.13 } else { 0.82 };
            k[CHROME].cylinder(face(t, dd, 0.05), face(t, dd, 0.19), 0.117, 6);
        }
    }
    for (d, m) in [(0.28, CHROME), (0.58, RUBBER)] {
        let line = |t: f64| face(t, d + 0.044 * (13. * t).sin(), 0.395);
        let path: Vec<_> = (0..=56)
            .map(|j| line(0.046 + 0.90 * j as f64 / 56.))
            .collect();
        k[m].tube(&path, 0.164, 9);
        for t in [0.046, 0.17, 0.25, 0.44, 0.57, 0.68, 0.78, 0.90, 0.946] {
            let dir = unit(sub(line(t + 0.012), line(t - 0.012)));
            let p = line(t);
            k[CAST].cylinder(move_by(p, dir, -0.24), move_by(p, dir, 0.24), 0.272, 9);
            k[CAST].cylinder(p, move_by(p, X, 0.38), 0.197, 8);
        }
    }
    // Ribbed keel return and the silicone fire seal on the inner wall.
    let bottom = |x: f64, f: f64, d: f64| move_by(station(side, x, -FRAC_PI_2, f), Z, lat * d);
    for f in [0.01, 0.205, 0.84, 0.979] {
        let rail: Vec<_> = (0..=20)
            .map(|j| bottom(544.24 + j as f64 * 2.22, f, 0.04))
            .collect();
        k[if f < 0.1 { SCARLET } else { OLIVE }].tube(&rail, if f < 0.1 { 0.36 } else { 0.21 }, 9);
    }
    for j in 0..9 {
        let x = 545.41 + 5.2 * j as f64;
        let pts: Vec<_> = (0..=6)
            .map(|i| bottom(x, 0.044 + 0.151 * i as f64, 0.01))
            .collect();
        k[OLIVE].tube(&pts, 0.17, 7);
    }
    for j in 0..36 {
        let x = 544.85 + 1.225 * j as f64;
        for f in [0.28, 0.742] {
            k[CHROME].cylinder(bottom(x, f, 0.035), bottom(x, f, -0.112), 0.105, 6);
        }
    }
    // The actuator's pinned ends are on the hinged structure, not on the
    // compressor case. A shallow saddle keeps the barrel off the insulation.
    let ram = |x| wall(side, true, x, port(lat, 0.702), 1.01);
    k[CAST].cylinder(ram(547.4), ram(566.2), 0.46, 16);
    k[CHROME].cylinder(ram(566.2), ram(583.2), 0.27, 16);
    for x in [547.4, 566., 583.2] {
        let anchor = wall(side, true, x, port(lat, 0.702), 0.14);
        k[CAST].cylinder(anchor, ram(x), 0.42, 10);
        k[CHROME].cylinder(
            move_by(ram(x), X, -0.31),
            move_by(ram(x), X, 0.31),
            0.59,
            12,
        );
    }
}

fn annulus(k: &mut Kit, m: usize, x0: f64, r0: f64, x1: f64, r1: f64) {
    grid(&mut k[m], 1, 92, false, true, |i, t| {
        if i == 0 {
            surface(x0, r0, t * TAU)
        } else {
            surface(x1, r1, t * TAU)
        }
    });
}

pub(super) fn case_details(out: &mut Vec<Part>, side: Side) {
    let mut k = kit();
    // The two halves of the cold structure open to show the engine, not
    // the inside of the turbine. Close the transition to the fixed nozzle.
    annulus(&mut k, CAST, 588.2, 17.89, 588.62, 19.2);
    annulus(&mut k, CHROME, 588.62, 19.18, 589.78, 23.46);
    annulus(&mut k, CAST, 543.72, 25.6, 544.09, 17.60);
    ring(&mut k[CHROME], 544., 22.87, 0.3, 76);
    ring(&mut k[CAST], 588.87, 22.23, 0.19, 76);
    for j in 0..40 {
        let a = TAU * (j as f64 + 0.5) / 40.;
        k[CHROME].cylinder(surface(543.7, 24.5, a), surface(544.16, 24.5, a), 0.151, 6);
        k[CAST].cylinder(
            surface(588.52, 21.69, a),
            surface(588.99, 21.69, a),
            0.162,
            6,
        );
    }
    // Wide steel bands wrap the five narrow cooling manifolds. Fasteners
    // live on the tabs at each end rather than floating on a pipe.
    for j in 0..10 {
        let a = TAU * (j as f64 + 0.33) / 10.;
        let brace = |x: f64, delta: f64, offset: f64| {
            surface(x, sample(&PROFILE, x).unwrap()[1] + offset, a + delta)
        };
        grid(&mut k[CHROME], 8, 3, false, false, |i, v| {
            let x = mix(577.88, 585.59, i as f64 / 8.);
            brace(x, mix(-0.048, 0.048, v), 1.56)
        });
        for x in [578.02, 585.42] {
            for delta in [-0.026, 0.026] {
                k[CAST].cylinder(brace(x, delta, 1.42), brace(x, delta, 1.78), 0.18, 6);
            }
        }
    }
    // Overlapping heat-discoloured collars, narrow bands of temper colour,
    // and circumferential bolt rows at the aft frame.
    for (start, end, r, m) in [
        (574.2, 575.75, 0.055, BLUE),
        (576.03, 576.45, 0.071, COPPER),
        (576.48, 577.72, 0.084, RUBBER),
        (585.76, 586.23, 0.068, BLUE),
        (586.99, 587.43, 0.097, COPPER),
    ] {
        let radius = |x| sample(&PROFILE, x).unwrap()[1] + r;
        annulus(&mut k, m, start, radius(start), end, radius(end));
    }
    for j in 0..48 {
        let a = TAU * (j as f64 + 0.65) / 48.;
        k[CHROME].cylinder(
            surface(575.83, 18.59, a),
            surface(576.18, 18.59, a),
            0.138,
            6,
        );
    }
    // Thin paired line runs, with common bridge clamps. Route around the
    // valve bodies and end on the front and aft case flanges.
    for (j, a) in [-0.72, -0.54, 0.77, 2.26, 3.64, 3.795]
        .into_iter()
        .enumerate()
    {
        let direction = if a > PI { 1. } else { -1. };
        let x = 562.6 + if j % 2 == 0 { 0. } else { 4.2 };
        let radius = sample(&PROFILE, x).unwrap()[1];
        for i in 0..2 {
            let off = 0.032 * i as f64;
            let pts = [
                surface(544., 21.73, a + off),
                surface(546.37, 21.86, a + off),
                surface(551.87, 21.16, a + off),
                surface(554.54, 20.97, a + off + 0.03 * direction),
                surface(556.22, 20.38, a + off + 0.16 * direction),
                surface(559.43, 20.15, a + off + 0.23 * direction),
                surface(x - 1.2, radius + 2.05, a + off + 0.23 * direction),
                surface(x, radius + 1.4, a + off + 0.23 * direction),
                surface(x, radius + 0.40, a + off + 0.23 * direction),
            ];
            pipe(&mut k, &pts, 0.164, if i == 0 { CHROME } else { FOIL });
            k[CAST].cylinder(pts[7], pts[8], 0.34, 6);
            k[CHROME].cylinder(pts[0], lerp(pts[0], pts[1], 0.35), 0.29, 6);
        }
        mounted(&mut k[CAST], 551.87, 21.34, a + 0.016, [0.41, 1.24, 0.18]);
        k[CAST].cylinder(
            surface(551.87, 21.3, a + 0.016),
            surface(551.87, 16.91, a + 0.016),
            0.17,
            8,
        );
    }
    merge(out, "core-cowl/case/inspection", k, None);

    let mut k = kit();
    // Rolled bead, primer doubler and the metal fastener circle around
    // the aft face of the inlet bulkhead.
    let at = |t: f64, f: f64| {
        lerp(
            inches(outer(side, 493., TAU * t)),
            surface(495.2, 30.325, TAU * t),
            f,
        )
    };
    for (f, r, m) in [
        (0.041, 0.206, RUBBER),
        (0.28, 0.094, CHROME),
        (0.70, 0.132, OLIVE),
    ] {
        let line: Vec<_> = (0..=112)
            .map(|j| move_by(at(j as f64 / 112., f), X, 0.051))
            .collect();
        k[m].tube(&line, r, 9);
    }
    for j in 0..72 {
        let p = at(j as f64 / 72., 0.178);
        k[CHROME].cylinder(move_by(p, X, -0.023), move_by(p, X, 0.162), 0.115, 6);
    }
    // Clipped looms and feed-tube collars on the fixed case. Follow the
    // case radius instead of straight chords through the equipment.
    for (x, a, b, m) in [
        (500., -1.04, 0.94, RUBBER),
        (501.18, -1.13, 0.85, CHROME),
        (532.4, 1.88, 4.06, RUBBER),
        (533.26, 1.93, 4.01, CHROME),
    ] {
        let curve = |t: f64| surface(x, 35.67 + 0.35 * (t * PI).sin(), mix(a, b, t));
        let line: Vec<_> = (0..=38).map(|i| curve(i as f64 / 38.)).collect();
        k[m].tube(&line, if m == RUBBER { 0.385 } else { 0.227 }, 12);
        for i in 0..=7 {
            let t = i as f64 / 7.;
            let p = curve(t);
            let tangent = normal(mix(a, b, t) + FRAC_PI_2);
            k[if i == 0 || i == 7 { COPPER } else { CHROME }].cylinder(
                move_by(p, tangent, -0.23),
                move_by(p, tangent, 0.23),
                if m == RUBBER { 0.48 } else { 0.34 },
                10,
            );
            k[CAST].cylinder(surface(x, 32., mix(a, b, t)), p, 0.15, 8);
        }
    }
    merge(out, "fan-case/inspection", k, None);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn inspection_kit_articulates_about_captive_pins() {
        let check = |a, b| assert!(length(sub(a, b)) < 1e-6);
        let mut travel = [(f64::INFINITY, 0_f64); 3];
        for side in [Side::Left, Side::Right] {
            let mut parts = build_inspection(side);
            let mut ids = HashSet::new();
            for p in &parts {
                assert!(ids.insert(&p.id), "duplicate {}", p.id);
                assert!(p.mesh.validate().is_ok(), "bad mesh {}", p.id);
            }
            let count = parts
                .iter()
                .map(|p| p.mesh.indices.len() / 3)
                .sum::<usize>();
            eprintln!("{side:?} inspection {} parts {count} tris", parts.len());
            for step in (0..=40).chain((0..40).rev()) {
                let t = step as f64 / 20.;
                let fan = t.min(1.);
                let core = (t - 1.).max(0.);
                actuate(&mut parts, side, fan, core);
                let model = |name: &str| parts.iter().find(|p| p.id == name).unwrap().model;
                for (is_core, p) in [(false, fan), (true, core)] {
                    let kind = if is_core { "core" } else { "fan" };
                    let xs: &[f64] = if is_core { &CORE_LATCHES } else { &FAN_LATCHES };
                    for lat in [1., -1.] {
                        let m = cowl_pose(side, lat, is_core, p);
                        let (a, b) = cowl_axis(side, lat, is_core);
                        for pt in [a, b] {
                            check(pt, transform(m, pt));
                        }
                        for fore in [false, true] {
                            if fore && is_core {
                                continue;
                            }
                            let stem = format!(
                                "hold-open-strut/{kind}/{lat}/{}",
                                if fore { "fore/" } else { "" }
                            );
                            let pin = |part: &str, t: f64| {
                                transform(model(&format!("{stem}{part}")), [0., t, 0.])
                            };
                            let [fixed, moving] = pins(side, lat, is_core, fore).map(into_engine);
                            check(fixed, pin("tube", 0.));
                            check(pin("tube", 1.), pin("rod", 0.));
                            check(pin("collar", 0.), pin("rod", 0.));
                            check(pin("collar", 1.), pin("band", 0.));
                            check(pin("rod", 1.), transform(m, moving));
                            let sleeve = sub(pin("rod", 1.), pin("rod", 0.));
                            let exposed = dot(sub(pin("rod", 0.), fixed), unit(sleeve)) / INCH;
                            let ratio = exposed * INCH / length(sleeve);
                            let (min, max) =
                                &mut travel[if is_core { 2 } else { usize::from(fore) }];
                            *min = min.min(ratio);
                            *max = max.max(ratio);
                        }
                        if lat > 0. {
                            for (j, &x) in xs.iter().enumerate() {
                                let axis = into_engine(latch_axis(side, x));
                                let h = model(&format!(
                                    "{}/latch/{j}/{}",
                                    prefix(is_core),
                                    if is_core { 1 } else { 5 }
                                ));
                                check(transform(m, axis), transform(h, axis));
                            }
                        }
                    }
                }
            }
        }
        eprintln!("strut travel as fraction of sleeve {travel:?}");
        for (min, max) in travel {
            assert!(min > 0. && max < 0.99);
        }
    }
}
