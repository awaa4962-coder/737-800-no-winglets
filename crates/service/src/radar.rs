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
        let rivet = p(-20.3, s * radii[0] * 0.9, c * radii[1] * 0.9);
        frame.cylinder(rivet, [rivet[0] - 0.007, rivet[1], rivet[2]], 0.006, 6);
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
    for i in -3..=3 {
        let t = i as f64 / 4.;
        let h = radii[0] * (1. - t * t).sqrt() * 0.96;
        structure.cuboid(p(-20.42, 0., radii[1] * t), [0.025, h * 2. * INCH, 0.024]);
        structure.cuboid(
            p(-20.98, t * radii[0], 0.),
            [0.012, 0.017, 1.8 * radii[1] * (1. - t * t).sqrt() * INCH],
        );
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
    array.cylinder(p(-33., 1., 0.), p(-31.7, 1., 0.), 0.3, 48);
    for j in -10..=10 {
        for i in -10..=10 {
            let u = i as f64 * 0.027;
            let v = j as f64 * 0.024;
            if u * u + v * v < 0.078 {
                let mut o = p(-33.05, 1., 0.);
                o[1] += v;
                o[2] += u;
                slots.cuboid(o, [0.0015, 0.003, 0.017]);
            }
        }
    }
    let mut parts: Vec<_> = [
        ("radar-frame", structure, 0xc1af52),
        ("radar-yoke", frame, 0x8e999c),
        ("radar-array", array, 0xb0a487),
        ("radar-wiring", rubber, 0x233438),
        ("radar-slots", slots, 0x443e32),
        ("loc-gs", loc, 0xf6f4db),
        ("radome/seal", lip, 0x312e29),
        ("radome/fittings", lugs, 0x9aa0a2),
    ]
    .into_iter()
    .map(|(id, b, c)| Part::new(id, b.finish(), c))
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
            if !matches!(part.id.as_str(), "radome/fittings" | "radome/seal") {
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
