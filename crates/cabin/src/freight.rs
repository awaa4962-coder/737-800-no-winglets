//! Two formed overhead hinges and short curved roller guides.
use super::*;
use contracts::transform;
use geometry::{add, cross, scale, sub, unit};

fn carrier((_, s, x, y, w, h): Opening, end: f64) -> Point {
    add(
        skin(x, y + h, s),
        [end * (w / 2. + 1.08) * INCH, -1.80 * INCH, -s * 3.76 * INCH],
    )
}
fn track(d: Opening, end: f64, t: f64) -> Point {
    transform(travel::cargo_pose(d, t), carrier(d, end))
}
fn ax(p: Point, dx: f64) -> Point {
    add(p, [dx * INCH, 0., 0.])
}

pub fn fit(out: &mut Vec<Part>, d: Opening) {
    let (id, s, x, y, w, h) = d;
    let mut carrier_metal = Builder::new();
    let mut track_steel = Builder::new();
    let mut inner = Builder::new();
    let mut seal = Builder::new();
    let mut bolts = Builder::new();
    let mut axle = Builder::new();
    let mut strip = Builder::new();
    let mut fabric = Builder::new();
    let mut cable = Builder::new();
    let q = |u: f64, v: f64, z: f64| at(x + u, y + v, s, z);
    for end in [-1., 1.] {
        // Formed fork on the plug, not a painted mark on the liner.
        let u = end * w * 0.26;
        let pt = |dx: f64, dy: f64, d: f64| q(u + dx, h + dy, d);
        for dx in [-0.92, 0.92] {
            let a = pt(dx, -6., 1.5);
            let b = pt(dx, -1., 2.7);
            let c = pt(dx, 1., 4.1);
            for (p, r) in [(a, b), (b, c)] {
                let off = |v, du, dz| add(v, [du * INCH, 0., dz * INCH]);
                for sign in [-1., 1.] {
                    carrier_metal.quad(
                        off(p, sign * 0.12, -0.61),
                        off(r, sign * 0.12, -0.61),
                        off(r, sign * 0.12, 0.61),
                        off(p, sign * 0.12, 0.61),
                    );
                    carrier_metal.quad(
                        off(p, -0.12, sign * 0.61),
                        off(r, -0.12, sign * 0.61),
                        off(r, 0.12, sign * 0.61),
                        off(p, 0.12, sign * 0.61),
                    );
                }
            }
            axle.cylinder(ax(c, -0.21), ax(c, 0.21), 0.57 * INCH, 16);
        }
        axle.cylinder(pt(-1.32, 1., 4.1), pt(1.32, 1., 4.1), 0.3 * INCH, 16);
        carrier_metal.cuboid(pt(0., -5., 1.3), [3.2, 2.1, 0.48].map(|n| n * INCH));

        let c = carrier(d, end);
        let shaft = |delta: f64| ax(c, end * delta);
        let inner_tab = q(end * (w / 2. - 3.5), h - 1.82, 1.23);
        carrier_metal.cylinder(inner_tab, shaft(-3.36), 0.57 * INCH, 16);
        carrier_metal.cylinder(shaft(-4.8), shaft(-0.44), 0.46 * INCH, 18);
        for gap in [-4.15, -2.92] {
            let tab = q(end * (w / 2. + 1.08 + gap), h - 1.82, 0.82);
            carrier_metal.cylinder(tab, shaft(gap), 0.44 * INCH, 12);
            carrier_metal.cylinder(shaft(gap - 0.12), shaft(gap + 0.12), 0.61 * INCH, 18);
        }
        // Steel running surfaces, dark tyre and bearing cap.
        axle.cylinder(shaft(-0.88), shaft(0.63), 0.235 * INCH, 16);
        seal.cylinder(shaft(-0.37), shaft(0.37), 0.69 * INCH, 28);
        axle.cylinder(shaft(-0.43), shaft(0.43), 0.5 * INCH, 24);
        for (k, dir) in [(-0.44, -1.), (0.44, 1.)] {
            carrier_metal.cylinder(shaft(k), shaft(k + dir * 0.1), 0.29 * INCH, 6);
        }
        let points: Vec<_> = (0..=40).map(|i| track(d, end, i as f64 / 40.)).collect();
        let mut last = None;
        let top = y + h + 9.2;
        for (i, &centre) in points.iter().enumerate() {
            let tangent = unit(sub(points[(i + 1).min(40)], points[i.saturating_sub(1)]));
            let across = unit(cross(tangent, [1., 0., 0.]));
            let at_rail = |u: f64, v: f64| add(ax(centre, u * end), scale(across, v * INCH));
            let section = [
                (-0.5, -0.76),
                (0.68, -0.76),
                (0.68, 0.76),
                (-0.5, 0.76),
                (-0.5, 0.92),
                (0.84, 0.92),
                (0.84, -0.92),
                (-0.5, -0.92),
            ]
            .map(|(a, b)| at_rail(a, b));
            if let Some(prev) = last {
                let prev: [Point; 8] = prev;
                for k in 0..8 {
                    let j = (k + 1) % 8;
                    let builder = if k == 1 { &mut inner } else { &mut track_steel };
                    builder.quad(prev[k], prev[j], section[j], section[k]);
                }
            }
            last = Some(section);
            if matches!(i, 0 | 21 | 40) {
                let base = at_rail(0.82, 0.);
                let crown = [base[0], world([x, top - 0.15, 0.])[1], base[2]];
                track_steel.cylinder(base, crown, 0.24 * INCH, 12);
                track_steel.cuboid(crown, [1.65, 0.28, 1.64].map(|a| a * INCH));
                bolts.cylinder(at_rail(0.56, 0.), at_rail(1.03, 0.), 0.31 * INCH, 6);
            }
        }
        // Keep the latch hardware on the plug, not on the station frame.
        for j in 0..4 {
            let v = 4.5 + (h - 9.) * j as f64 / 3.;
            let u = end * (w * 0.5 - 1.08);
            // Each foot sits on the local doubly curved belly at its own station.
            let block = |depth| {
                [
                    (-0.76, -0.835),
                    (0.76, -0.835),
                    (0.76, 0.835),
                    (-0.76, 0.835),
                ]
                .map(|(a, b)| q(u + a, v + b, depth))
            };
            let [a, b, c, d] = block(0.88);
            let [e, f, g, i] = block(1.6);
            for [l, m, n, o] in [
                [a, b, c, d],
                [i, g, f, e],
                [a, e, f, b],
                [b, f, g, c],
                [c, g, i, d],
                [d, i, e, a],
            ] {
                carrier_metal.quad(l, m, n, o);
            }
            seal.cylinder(q(u, v, 1.6), q(u, v, 1.79), 0.48 * INCH, 16);
            axle.cylinder(q(u, v, 1.76), q(u, v, 1.93), 0.33 * INCH, 6);
        }
        let u = end * (w * 0.5 - 0.74);
        for j in 0..25 {
            let v = 2.6 + (h - 5.2) * j as f64 / 24.;
            axle.cylinder(q(u, v, 1.), q(u, v, 1.16), 0.102 * INCH, 8);
        }
        cable.tube(
            &[
                q(0., h * 0.49, 1.72),
                q(end * 7., h * 0.49, 1.91),
                q(end * 15., h * 0.51, 2.05),
                q(u - end * 1.4, h * 0.62, 1.74),
                q(u, h * 0.62, 1.41),
            ],
            0.087 * INCH,
            10,
        );
    }
    let skin_ring = |inset: f64| {
        ring(
            0.,
            h / 2.,
            w - inset,
            h - inset,
            (3. - inset * 0.42_f64).max(0.55),
        )
    };
    trim::loft(&mut seal, &skin_ring(0.19), 0.76, &skin_ring(0.58), 1.19, q);
    trim::loft(
        &mut strip,
        &skin_ring(0.58),
        1.19,
        &skin_ring(3.94),
        1.16,
        q,
    );
    // Quilt sections follow the lower fuselage curvature; the edge is clamped
    // flat underneath each retaining strip instead of intersecting the lip.
    let sheet = |i: usize, j: usize| {
        let a = i as f64 / 32.;
        let b = j as f64 / 32.;
        let rise = (std::f64::consts::PI * a).sin() * (std::f64::consts::PI * b).sin();
        let folds = (18. * a + 4. * b).sin() * (b * 29. - a * 13.).sin();
        q(
            (a - 0.5) * (w - 4.12),
            2.06 + b * (h - 4.12),
            1.16 + rise * (0.28 + folds * 0.076),
        )
    };
    for i in 0..32 {
        for j in 0..32 {
            fabric.quad(
                sheet(i, j),
                sheet(i + 1, j),
                sheet(i + 1, j + 1),
                sheet(i, j + 1),
            )
        }
    }
    for v in [2.03, h - 2.03] {
        strip.cylinder(
            q(-w / 2. + 2., v, 1.17),
            q(w / 2. - 2., v, 1.17),
            0.12 * INCH,
            10,
        );
        for j in -9..=9 {
            let u = j as f64 * (w - 5.5) / 18.;
            axle.cylinder(q(u, v, 1.14), q(u, v, 1.32), 0.105 * INCH, 10);
        }
    }
    carrier_metal.cylinder(q(0., h * 0.49, 1.47), q(0., h * 0.49, 1.9), 1.34 * INCH, 28);
    axle.cylinder(q(0., h * 0.49, 1.88), q(0., h * 0.49, 2.02), 0.51 * INCH, 6);
    for (name, mesh, rgb, r, m) in [
        ("rollers", carrier_metal, 0x979389, 0.41, 0.61),
        ("axles", axle, 0xd3d2c9, 0.26, 0.8),
        ("bearing", seal, 0x313638, 0.65, 0.02),
        ("straps", strip, 0xc5ae7a, 0.5, 0.46),
        ("blanket", fabric, 0xbcb7ab, 0.7, 0.13),
        ("cables", cable, 0x776b5d, 0.47, 0.52),
    ] {
        out.push(Part::new(format!("{id}/{name}"), mesh.finish(), rgb).finish(r, m));
    }
    for (name, b, c) in [
        ("tracks", track_steel, 0xb9c2c6),
        ("rail-slots", inner, 0x464d51),
        ("pins", bolts, 0x525b61),
    ] {
        emit(out, &format!("jamb/{id}/{name}"), b, c)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use geometry::{dot, length};
    #[test]
    fn captive_rollers_follow_the_channel_between_samples() {
        for d in DOORS[8..].iter().copied() {
            for e in [-1., 1.] {
                for j in 0..40 {
                    let a = track(d, e, j as f64 / 40.);
                    let b = track(d, e, (j + 1) as f64 / 40.);
                    for i in 1..5 {
                        let t = (j as f64 + i as f64 / 5.) / 40.;
                        let pose: contracts::Mat4 = travel::pose(d, d.0, 0.125 + t * 0.875);
                        let r = transform(pose, carrier(d, e));
                        let v = sub(b, a);
                        let u = (dot(v, sub(r, a)) / dot(v, v)).clamp(0., 1.);
                        let gap = length(sub(r, add(a, scale(v, u))));
                        assert!(gap < 0.05 * INCH, "{} {t} {gap}m", d.0);
                    }
                }
            }
        }
    }
}
