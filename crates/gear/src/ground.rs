use super::*;
fn ground(x: f64) -> f64 {
    694.75 + (x - 707.) * (-10.05) / 614. - 0.003 / contracts::INCH
}
pub fn props() -> Vec<Part> {
    let mut out = Vec::new();
    let mut yellow = Builder::new();
    let mut rubber = Builder::new();
    let mut red = Builder::new();
    let mut reflective = Builder::new();

    for (axle, z, d, w) in [
        (93., 0., 27., 24.),
        (707., 129.5, 44.5, 15.),
        (707., -129.5, 44.5, 15.),
    ] {
        for sign in [-1., 1.] {
            let x = axle + sign * d * 0.425;
            let point =
                |dx: f64, y: f64, dz: f64| [x + sign * dx, ground(x + sign * dx) + y, z + dz];
            let q = [
                [-4.35, 0.18],
                [4.65, 0.18],
                [4.46, 4.85],
                [3.5, 5.4],
                [1.1, 5.],
            ];
            for i in 0..q.len() {
                let [x1, y] = q[i];
                let [u, v] = q[(i + 1) % q.len()];
                let a = point(x1, y, -sign * w * 0.5);
                let b = point(u, v, -sign * w * 0.5);
                let c = point(u, v, sign * w * 0.5);
                let d = point(x1, y, sign * w * 0.5);
                yellow.quad(a, b, c, d);
                yellow.triangle(point(1., 2., -sign * w * 0.5), b, a);
                yellow.triangle(point(1., 2., sign * w * 0.5), d, c);
            }
            for j in 0..5 {
                let t = (j as f64 + 0.5) / 5.;
                rubber.cuboid(
                    point(-4.35 + 5.45 * t, 0.32 + 4.82 * t, 0.),
                    [0.42, 0.23, w * 0.95],
                );
            }
            rubber.tube(
                &[
                    point(4.4, 2., -3.),
                    point(7., 2.4, -2.),
                    point(7., 2.4, 2.),
                    point(4.4, 2., 3.),
                ],
                0.27,
                7,
            );
        }
    }
    emit(
        &mut out,
        "wheel-chocks/rubber",
        std::mem::take(&mut rubber),
        [0.; 3],
        1.,
        DARK,
    );
    for (x, z) in [(455., -244.), (455., 244.), (941., -694.), (941., 694.)] {
        let p = |y| [x, ground(x) + y, z];
        rubber.cylinder(p(0.), p(1.7), 8.7, 8);
        let radius = |y: f64| 6. - 0.224 * y;
        for (i, (a, b)) in [
            (1.7, 8.1),
            (8.1, 12.2),
            (12.2, 16.),
            (16., 18.85),
            (18.85, 22.),
        ]
        .into_iter()
        .enumerate()
        {
            let target = if i % 2 == 0 {
                &mut red
            } else {
                &mut reflective
            };
            target.frustum(p(a), p(b), radius(a), radius(b), 20);
        }
    }
    emit(
        &mut out,
        "safety-cones",
        red,
        [0.; 3],
        1.,
        (0xe34b21, 0.48, 0.02),
    );
    emit(&mut out, "safety-reflector", reflective, [0.; 3], 1., PAINT);
    for [x, y, z] in [
        [99.8, 759.1, 2.55],
        [697., 762., 93.],
        [697., 762., -93.],
        [92., 746.8, 5.15],
    ] {
        let s = if z < 0. { -1. } else { 1. };
        let p = |u: f64, v: f64, w: f64| [x + u, y + v, z + s * w];
        let (mut metal, mut cloth, mut reflective) =
            (Builder::new(), Builder::new(), Builder::new());
        metal.cylinder(p(0., 0., -2.), p(0., 0., 3.75), 0.26, 10);
        let ring: Vec<_> = (0..=24)
            .map(|i| {
                let (a, b) = (i as f64 * TAU / 24.).sin_cos();
                p(1.25 * a, 1.25 * b, 3.75)
            })
            .collect();
        metal.tube(&ring, 0.16, 6);
        cloth.cylinder(p(0., 0., 2.1), p(0., 0., 3.2), 0.48, 10);
        cloth.mesh.uvs.fill([0., 0.]);
        ribbon(&mut cloth, &mut reflective, p(0., -1., 3.75), 16., 0.07);
        let id = if x == 92. {
            "steering-bypass-pin"
        } else {
            "downlock-pin"
        };
        for (suffix, b, mat) in [
            ("", metal, CHROME),
            ("/cloth", cloth, (0xffffff, 0.75, 0.02)),
            ("/thread", reflective, PAINT),
        ] {
            emit(&mut out, &format!("{id}{suffix}"), b, [0.; 3], 1., mat);
        }
    }
    let (mut metal, mut cloth, mut reflective, mut band) = (
        Builder::new(),
        Builder::new(),
        Builder::new(),
        Builder::new(),
    );
    let mut cover = Builder::new();
    // Stalk centre lines sampled from the actual -6 in cheek sensor mounts.
    for (tip, heel) in [
        ([-12.568, 825.067, 34.370], [-7.608, 824.984, 36.423]),
        ([-12.568, 825.067, -34.370], [-7.608, 824.984, -36.423]),
        ([-12.298, 811.849, -37.453], [-7.124, 811.836, -38.883]),
    ] {
        let q = |t| add(tip, scale(sub(heel, tip), t));
        cover.frustum(q(-0.19), q(1.09), 0.76, 1.05, 16);
        metal.cylinder(q(0.99), q(1.09), 1.08, 14);
        band.cylinder(q(0.1), q(0.27), 0.95, 14);
        // The upper streamers blow forward, clear of the lower starboard
        // probe and the cheeks that widen toward the bottom of the radome.
        let drift = if tip[1] > 820. { -0.32 } else { 0.07 };
        ribbon(&mut cloth, &mut reflective, q(0.6), 17., drift);
    }
    for (id, b, m) in [
        ("wheel-chocks", yellow, (0xe5af19, 0.88, 0.01)),
        ("safety-base", rubber, DARK),
        ("pitot-cover/band", band, DARK),
        ("pitot-cover/thread", reflective, PAINT),
        ("pitot-cover/metal", metal, CHROME),
        ("pitot-cover", cover, (0xef3227, 0.71, 0.02)),
        ("pitot-cover/cloth", cloth, (0xffffff, 0.75, 0.02)),
    ] {
        emit(&mut out, id, b, [0.; 3], 1., m)
    }
    out
}
fn ribbon(red: &mut Builder, white: &mut Builder, p: Point, len: f64, drift: f64) {
    // Develop each printed face in its own handed local frame.
    for side in [-1., 1.] {
        let q = |u: f64, v: f64, z: f64| {
            add(
                p,
                [u * side + v * drift, -v, side * z + 0.4 * (v * 0.37).sin()],
            )
        };
        for i in 0..16 {
            let a = i as f64 * len / 16.;
            let b = a + len / 16.;
            red.quad_uv(
                [
                    q(-1.4, b, 0.02),
                    q(1.4, b, 0.02),
                    q(1.4, a, 0.02),
                    q(-1.4, a, 0.02),
                ],
                [[b / len, 0.], [b / len, 1.], [a / len, 1.], [a / len, 0.]],
            );
            for u in [-1.27, 1.27] {
                white.cylinder(q(u, a, 0.055), q(u, b, 0.055), 0.033, 4);
            }
        }
    }
}
