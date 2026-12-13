//! Radome mounts and weather antenna. Parent assembly uses the same hinge datum as the shell.
use contracts::{transform, world, Mat4, Part, Point, INCH};
use geometry::{add, length, scale, sub, unit, Builder};
use std::f64::consts::TAU;
// Common transverse pins let both stays share each moving draw. Overlapping
// sleeves slide along the pin-to-pin axis without stretching their geometry.
const Z: f64 = 22.;
const TUBE: f64 = 0.5;
const STAYS: [&str; 4] = [
    "radome/stay0",
    "radome/stay1",
    "radome/stay2",
    "radome/stay3",
];
fn pins() -> [Point; 2] {
    let (lo, hi) = airframe::height(-20.);
    let h = (hi - lo) as f64;
    [
        world([-21.8, lo as f64 + 0.31 * h, 0.]),
        world([-31., lo as f64 + 0.61 * h, 0.]),
    ]
}
pub fn pose(id: &str, p: f64) -> Mat4 {
    let hinge = world([-20., airframe::height(-20.).1 as f64, 0.]);
    let m = airframe::pivot(hinge, [0., 0., 1.], -102f64.to_radians() * p, [0.; 3]);
    let Some(stage) = STAYS.iter().position(|&key| id == key) else {
        return m;
    };
    let [a, b] = pins();
    let d = sub(transform(m, b), a);
    let axis = unit(d);
    let base = add(a, scale(axis, (length(d) - TUBE) * stage as f64 / 3.));
    airframe::pivot([0.; 3], [0., 0., 1.], d[1].atan2(d[0]), base)
}

/// A separate inner face keeps the external paint off the open radome.
/// Match the existing seal at the lip and follow the nose loft to its tip.
fn liner() -> Builder {
    let mut b = Builder::new();
    let section = |x: f64, a: f64| {
        let (lo, hi) = airframe::height(x as f32);
        let y = (hi + lo) as f64 * 0.5;
        let h = (hi - lo) as f64 * 0.5 - 0.8;
        let w = airframe::skin(x, y, 1.)[2] / INCH - 0.75;
        world([x, y + h * a.sin(), w * a.cos()])
    };
    const N: u32 = 48;
    for i in 0..=16 {
        let x = -66.6 + 45.99 * (1. - i as f64 / 16.).powi(2);
        for j in 0..N {
            let a = TAU * j as f64 / N as f64;
            let du = sub(section(x + 0.1, a), section(x - 0.1, a));
            let dv = sub(section(x, a + 0.01), section(x, a - 0.01));
            let normal = unit(geometry::cross(dv, du));
            let k = b.vertex(section(x, a), normal, [0.; 2]);
            if i > 0 {
                let next = i * N + (j + 1) % N;
                b.face(k - N, k, next);
                b.face(k - N, next, next - N);
            }
        }
    }
    let tip = b.vertex(world([-67., 806.99, 0.]), [1., 0., 0.], [0.; 2]);
    for j in 0..N {
        b.face(16 * N + j, tip, 16 * N + (j + 1) % N);
    }
    b
}

pub fn build() -> Vec<Part> {
    let (low, high) = airframe::height(-20.);
    let y = (low + high) as f64 / 2.;
    let mut structure = Builder::new();
    let mut frame = Builder::new();
    let mut array = Builder::new();
    let mut rubber = Builder::new();
    let mut slots = Builder::new();
    let mut loc = Builder::new();
    let mut lip = Builder::new();
    let mut lugs = Builder::new();
    let p = |x, dy, z| world([x, y + dy, z]);
    let radii = [
        (high - low) as f64 * 0.5,
        airframe::skin(-20., y, 1.)[2] / INCH,
    ];
    let edge = |a: f64| p(-19.97, a.sin() * radii[0], a.cos() * radii[1]);
    for i in 0..64 {
        let a = i as f64 * TAU / 64.;
        let (s, c) = a.sin_cos();
        structure.triangle(p(-19.97, 0., 0.), edge(a), edge(a + TAU / 64.));
        let rivet = |x| p(x, s * radii[0] * 0.9, c * radii[1] * 0.9);
        frame.cylinder(rivet(-19.97), rivet(-20.5), 0.006, 6);
        if i % 8 == 4 {
            frame.cuboid(rivet(-20.52), [0.029, 0.052, 0.052]);
            rubber.cylinder(rivet(-21.), rivet(-21.35), 0.011, 8);
        }
    }
    rubber.tube(
        &(0..=64)
            .map(|i| edge(TAU * i as f64 / 64.))
            .collect::<Vec<_>>(),
        0.023,
        8,
    );
    lip.tube(
        &(0..=72)
            .map(|i| {
                let a = i as f64 * TAU / 72.;
                p(
                    -20.61,
                    0.968 * radii[0] * a.sin(),
                    0.968 * radii[1] * a.cos(),
                )
            })
            .collect::<Vec<_>>(),
        0.011,
        8,
    );
    let rx = -0.61 * radii[0];
    frame.cuboid(p(-22.6, rx, 0.), [0.102, 0.071, 0.26]);
    let [fixed, moving] = pins();
    // Pressed webs with return flanges and a separate chromated doubler.
    // The web actually touches the bulkhead, including the transverse runs.
    let mut caps = Builder::new();
    let mut fittings = Builder::new();
    let mut motor = Builder::new();
    let mut loom = Builder::new();
    let mut guide = Builder::new();
    for i in -3..=3 {
        let t = i as f64 / 4.;
        let outer = (1. - t * t).sqrt() * 0.93;
        let (height, width) = (outer * radii[0], outer * radii[1]);
        let z = t * radii[1];
        let u = t * radii[0];
        structure.cuboid(
            p(-20.41, 0., z),
            [0.93 * INCH, 2. * height * INCH, 0.29 * INCH],
        );
        caps.cuboid(
            p(-20.91, 0., z),
            [0.15 * INCH, 2. * height * INCH, 0.96 * INCH],
        );
        structure.cuboid(
            p(-20.58, u, 0.),
            [1.30 * INCH, 0.32 * INCH, 2. * width * INCH],
        );
        caps.cuboid(
            p(-21.29, u, 0.),
            [0.17 * INCH, 0.9 * INCH, 2. * width * INCH],
        );
        for j in -8..=8 {
            let t = j as f64 * 0.121;
            fittings.cylinder(p(-21.35, u, t * width), p(-21.46, u, t * width), 0.0032, 10);
            let h = height * t;
            if (h / radii[0] * 4.).fract().abs() > 0.09 {
                fittings.cylinder(p(-20.84, h, z), p(-21.11, h, z), 0.0032, 10);
            }
        }
    }
    for i in 0..96 {
        let a = TAU * i as f64 / 96.;
        let b = TAU * (i + 1) as f64 / 96.;
        let outer = |a: f64, r: f64| p(-20.025, r * radii[0] * a.sin(), r * radii[1] * a.cos());
        caps.quad(
            outer(a, 0.87),
            outer(a, 0.985),
            outer(b, 0.985),
            outer(b, 0.87),
        );
        if i % 3 != 0 {
            fittings.cylinder(
                outer(a, 0.955),
                sub(outer(a, 0.955), [0.004, 0., 0.]),
                0.004,
                8,
            );
        }
    }
    // Rectangular guide with a flanged elbow under the gimbal bearing.
    guide.cuboid(p(-23.5, -8., -1.85), [7.1 * INCH, 1.17 * INCH, 1.83 * INCH]);
    guide.cuboid(
        p(-26.44, -5.62, -1.85),
        [1.19 * INCH, 4.9 * INCH, 1.83 * INCH],
    );
    for x in [-21.5, -24.7, -25.02] {
        fittings.cuboid(p(x, -8., -1.85), [0.26 * INCH, 1.96 * INCH, 2.66 * INCH]);
        for u in [-0.77, 0.77] {
            for z in [-2.90, -0.8] {
                motor.cylinder(p(x, -8. + u, z), p(x - 0.28, -8. + u, z), 0.0034, 6);
            }
        }
    }
    fittings.cuboid(
        p(-26.44, -3.23, -1.85),
        [1.96 * INCH, 0.42 * INCH, 2.54 * INCH],
    );
    for s in [-1., 1.] {
        // Black end bells, electrical glands and connectors sit outboard
        // of the fork. Cable loops clear the back of the antenna plate.
        let v = |x, h, z| p(x, h, s * z);
        motor.cylinder(v(-30., 0., 11.4), v(-30., 0., 13.05), 0.074, 32);
        fittings.cylinder(v(-30., 0., 13.), v(-30., 0., 13.31), 0.079, 32);
        motor.frustum(v(-30., 0., 13.30), v(-30., 0., 13.89), 0.062, 0.051, 32);
        fittings.cylinder(v(-30., 0., 13.82), v(-30., 0., 14.24), 0.021, 6);
        for j in 0..12 {
            let (sn, cs) = (j as f64 * TAU / 12.).sin_cos();
            let at = |z| v(-30. + 2.79 * cs, 2.79 * sn, z);
            motor.cylinder(at(13.25), at(13.49), 0.0047, 6);
        }
        // Feed-throughs are retained on the plate, not suspended in a loop.
        for k in [0., 1.] {
            let z = 15.5 + 2.4 * k;
            let h = -11. + 0.38 * k;
            caps.cuboid(v(-20.41, h, z), [0.026, 0.055, 0.055]);
            fittings.cylinder(v(-20.8, h, z), v(-21.53, h, z), 0.024, 8);
            motor.cylinder(v(-21.39, h, z), v(-22.26, h, z), 0.017, 16);
            fittings.cylinder(v(-21.78, h, z), v(-22.09, h, z), 0.021, 18);
            let path = [
                v(-22.2, h, z),
                v(-23.15, h, z),
                v(-23.85, h + 0.31, z),
                v(-24.32, h + 1.18, z),
                v(-24.47, h + 5.1, z - 0.12),
                v(-25.65, -3.32, z - 0.51),
                v(-27.07, -2.58, 14.2 + k * 0.83),
                v(-29.65 + k * 1.02, -2.14, 12.17),
            ];
            if k == 0. {
                loom.tube(&path, 0.0071, 12);
            } else {
                rubber.tube(&path, 0.0065, 12);
            }
            let clamp = |x| v(x, h + 3.46, z - 0.08);
            caps.cylinder(clamp(-20.), clamp(-24.39), 0.0048, 8);
            fittings.cylinder(
                sub(clamp(-24.39), [0., 0.008, 0.]),
                add(clamp(-24.39), [0., 0.008, 0.]),
                0.0092,
                12,
            );
        }
        // Lower receiver saddle and the two mounting bolt rows.
        caps.cuboid(v(-20.95, rx, 3.62), [0.052, 0.126, 0.066]);
        for k in [-1., 1.] {
            fittings.cylinder(
                v(-21.85, rx + 2.04 * k, 3.62),
                v(-22.26, rx + 2.04 * k, 3.62),
                0.0076,
                6,
            );
        }
        fittings.cylinder(v(-23.2, rx, 5.14), v(-23.2, rx, 5.67), 0.031, 18);
    }
    for s in [-1., 1.] {
        let rec = |z| p(-23.2, rx, z * s);
        rubber.cylinder(rec(4.8), rec(5.8), 0.028, 12);
        loc.frustum(rec(5.8), rec(13.), 0.026, 0.014, 14);
        rubber.tube(
            &[
                rec(4.),
                p(-23.8, rx - 2., 8. * s),
                p(-22.6, -13., 13. * s),
                p(-20., -5., 13. * s),
            ],
            0.005,
            7,
        );
        // Forked pin lugs sit on the inner skin, outside the array sweep.
        let pin = |a: Point, z: f64| add(a, [0., 0., s * z * INCH]);
        for (anchor, b) in [(fixed, &mut frame), (moving, &mut lugs)] {
            b.cylinder(pin(anchor, Z - 1.1), pin(anchor, Z + 1.1), 0.009, 10);
            for offset in [-0.8, 0.8] {
                b.cuboid(pin(anchor, Z + offset), [0.055, 0.039, 0.009]);
            }
        }
        frame.cuboid(add(pin(fixed, Z), [0.034, 0., 0.]), [0.038, 0.049, 0.055]);
        lugs.cuboid(pin(moving, Z + 1.25), [0.054, 0.048, 0.028]);
        // Bridge the varying local skin curvature at the saddle.
        let z = airframe::skin(-31., y + 0.22 * radii[0], s)[2];
        lugs.cylinder(
            pin(moving, Z + 1.5),
            [moving[0], moving[1], z - 0.009 * s],
            0.014,
            10,
        );
        let h = radii[0] * 0.91;
        let a = p(-20.9, h, s * 7.);
        let b = p(-22.4, h - 2.4, s * 7.);
        lugs.cylinder(a, p(-20.1, radii[0] - 0.85, s * 1.7), 0.011, 10);
        lugs.cylinder(a, b, 0.017, 8);
        lugs.cylinder(b, p(-26., h - 3.2, s * 7.), 0.017, 8);
        lugs.cylinder(pin(a, -1.), pin(a, 1.), 0.018, 10);
        let z = s * 10.;
        frame.cuboid(p(-26., 0., z), [0.27, 0.062, 0.048]);
        frame.cylinder(p(-30., 0., z - 1.5), p(-30., 0., z + 1.5), 0.089, 16);
        frame.cuboid(p(-23., -13., s * 5.), [0.095, 0.075, 0.073]);
        rubber.tube(
            &[
                p(-21., -14., s * 7.),
                p(-24., -10., s * 10.),
                p(-26., -4., z),
                p(-30., 0., z),
            ],
            0.012,
            8,
        );
    }
    frame.cuboid(p(-25., 2., 0.), [0.078, 0.08, 0.54]);
    frame.cylinder(p(-25., -3., 0.), p(-25., 3., 0.), 0.114, 16);
    // Keep the face clear of the yoke. A common hub supports the back ribs.
    let (ry, rz) = (radii[0] * 0.395, radii[0] * 0.44);
    frame.frustum(
        p(-35.6, 1.4, 0.),
        p(-28., 1.4, 0.),
        3. * INCH,
        2.1 * INCH,
        16,
    );
    for i in 0..16 {
        let (s, c) = (TAU * i as f64 / 16.).sin_cos();
        frame.cylinder(
            p(-34.55, 1.4 + 2.5 * s, 2.5 * c),
            p(-35.5, 1.4 + 0.95 * ry * s, 0.95 * rz * c),
            0.006,
            6,
        );
    }
    array.cylinder(p(-36.44, 1.4, 0.), p(-35.56, 1.4, 0.), ry * INCH, 64);
    for (v, n) in array.mesh.positions.iter_mut().zip(&mut array.mesh.normals) {
        v[2] *= (rz / ry) as f32;
        let [x, y, z] = n.map(f64::from);
        *n = unit([x, y, z * ry / rz]).map(|a| a as f32);
    }
    let bezel: Vec<_> = (0..=112)
        .map(|j| {
            let (sn, cs) = (j as f64 * TAU / 112.).sin_cos();
            p(-36., 1.4 + ry * sn, rz * cs)
        })
        .collect();
    fittings.tube(&bezel, 0.007, 12);
    for j in 0..32 {
        let (sn, cs) = (j as f64 * TAU / 32.).sin_cos();
        let at = |x| p(x, 1.4 + (ry - 0.35) * sn, (rz - 0.35) * cs);
        fittings.cylinder(at(-36.39), at(-36.52), 0.0034, 8);
    }
    for j in -11..=11 {
        let t = j as f64 / 12.;
        let limit = rz * (1. - t * t).sqrt() - 0.9;
        let mut u = (j & 1) as f64 * 0.83 - (rz / 1.66).ceil() * 1.66;
        while u < limit {
            if u >= -limit {
                slots.cuboid(p(-36.46, 1.4 + ry * t, u), [0.0013, 0.003, 0.022]);
            }
            u += 1.66;
        }
    }
    let mut parts: Vec<_> = [
        ("radar-frame", structure, 0xbda55c, 0.66, 0.23),
        ("radar-doubler/primer", caps, 0x958544, 0.54, 0.18),
        ("radar-flanges/steel", fittings, 0xe2ddd2, 0.32, 0.65),
        ("radar-drive/anodized", motor, 0x303b40, 0.42, 0.47),
        ("radar-bond/braid", loom, 0xc5b699, 0.34, 0.51),
        ("radar-waveguide/brushed", guide, 0xca9745, 0.35, 0.55),
        ("radar-yoke", frame, 0x8e999c, 0.35, 0.56),
        ("radar-array", array, 0xcca969, 0.46, 0.43),
        ("radar-wiring", rubber, 0x233438, 0.81, 0.07),
        ("radar-slots", slots, 0x4a3827, 0.64, 0.4),
        ("loc-gs", loc, 0xd9d6c5, 0.52, 0.11),
        ("radome/liner", liner(), 0xbdae91, 0.85, 0.08),
        ("radome/seal", lip, 0x383531, 0.81, 0.07),
        ("radome/fittings", lugs, 0x9aa0a2, 0.35, 0.56),
    ]
    .into_iter()
    .map(|(id, b, c, r, m)| Part::new(id, b.finish(), c).finish(r, m))
    .collect();
    for (i, id) in STAYS.iter().enumerate() {
        let mut b = Builder::new();
        for z in [-Z * INCH, Z * INCH] {
            let radius = 0.014 - 0.002 * i as f64;
            b.cylinder([0., 0., z], [TUBE, 0., z], radius, 10);
            b.cylinder([TUBE - 0.022, 0., z], [TUBE, 0., z], radius + 0.002, 10);
        }
        parts.push(
            Part::new(*id, b.finish(), if i == 0 { 0x52665e } else { 0xd0d5d6 }).finish(0.31, 0.57),
        );
    }
    parts
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_struts_keep_pin_centres_and_sleeve_overlap() {
        let parts = build();
        for part in &parts {
            part.mesh.validate().unwrap();
        }
        for id in ["radome/seal", "loc-gs", "radome/fittings"] {
            assert!(parts.iter().any(|p| p.id == id));
        }
        let [a, b] = pins();
        for n in 0..=128 {
            let p = n as f64 / 128.;
            let lid = pose("radome/l", p);
            for z in [-Z * INCH, Z * INCH] {
                let foot = add(a, [0., 0., z]);
                let top = transform(lid, add(b, [0., 0., z]));
                let axis = unit(sub(top, foot));
                let mut last = foot;
                for (i, id) in STAYS.iter().enumerate() {
                    let m = pose(id, p);
                    let begin = transform(m, [0., 0., z]);
                    let end = transform(m, [TUBE, 0., z]);
                    if i == 0 {
                        assert!(length(sub(begin, foot)) < 0.00001);
                    } else {
                        assert!(geometry::dot(sub(last, begin), axis) > 0.08);
                    }
                    assert!((length(sub(end, begin)) - TUBE).abs() < 0.00001);
                    assert!(length(sub(unit(sub(end, begin)), axis)) < 0.00001);
                    last = end;
                }
                assert!(length(sub(last, top)) < 0.00001);
            }
        }
    }
    #[test]
    fn fitting_envelope_inside_nose() {
        for part in build() {
            if !matches!(
                part.id.as_str(),
                "radome/fittings"
                    | "radome/seal"
                    | "radome/liner"
                    | "radar-yoke"
                    | "radar-array"
                    | "radar-slots"
                    | "radar-doubler/primer"
                    | "radar-flanges/steel"
                    | "radar-drive/anodized"
                    | "radar-bond/braid"
                    | "radar-waveguide/brushed"
            ) {
                continue;
            }
            for point in part.mesh.positions {
                let [x, y, z] = contracts::station(point.map(f64::from));
                let w = airframe::skin(x, y, 1.)[2] / INCH;
                assert!(z.abs() <= w, "{} {x} {y} {z} > {w}", part.id);
            }
        }
    }
}
