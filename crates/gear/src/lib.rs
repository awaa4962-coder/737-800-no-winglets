//! Landing gear. All wheel profiles and fittings are dimensioned in station
//! inches, converted once into right-handed metre-space parts on output.
use contracts::{multiply, rotate_x, translation, world, Mat4, Part, Point, IDENTITY};
use geometry::{add, scale, sub, unit, Builder};
use std::f64::consts::{FRAC_PI_2, TAU};

mod ground;
#[cfg(test)]
mod tests;
mod wells;
pub use ground::props;
pub use wells::cut_wells;

#[derive(Clone, Copy)]
pub struct Spec {
    pub station: Point,
    pub spacing: f64,
    pub diameter: f64,
    pub width: f64,
    pub rim: f64,
}
pub const NOSE: Spec = Spec {
    station: [93., 718.3, 0.],
    spacing: 16.,
    diameter: 27.,
    width: 7.75,
    rim: 15.,
};
pub const MAIN: Spec = Spec {
    station: [707., 717., 112.5],
    spacing: 34.,
    diameter: 44.5,
    width: 16.5,
    rim: 21.,
};

fn emit(
    out: &mut Vec<Part>,
    name: &str,
    b: Builder,
    base: Point,
    sign: f64,
    finish: (u32, f32, f32),
) {
    let mut mesh = b.finish();
    if mesh.indices.is_empty() {
        return;
    }
    for p in &mut mesh.positions {
        let mut s = add(p.map(f64::from), base);
        s[2] *= sign;
        *p = world(s).map(|x| x as f32);
    }
    if sign < 0. {
        for n in &mut mesh.normals {
            n[2] *= -1.;
        }
        for tri in mesh.indices.as_chunks_mut::<3>().0 {
            tri.swap(1, 2);
        }
    }
    out.push(Part::new(name, mesh, finish.0).finish(finish.1, finish.2))
}
const CHROME: (u32, f32, f32) = (0xabb5bb, 0.25, 0.77);
const ALLOY: (u32, f32, f32) = (0x92979a, 0.46, 0.52);
const PAINT: (u32, f32, f32) = (0xd5d8d7, 0.43, 0.15);
const DARK: (u32, f32, f32) = (0x303337, 0.78, 0.03);

fn disc(b: &mut Builder, [x, y, z]: Point, r: f64, thickness: f64, n: usize) {
    b.cylinder(
        [x, y, z - thickness * 0.5],
        [x, y, z + thickness * 0.5],
        r,
        n,
    );
}

/// Revolve a meridian starting at the negative Z seat. Cumulative
/// arc-length UVs retain tread spacing, independently of shoulder sampling.
fn lathe(b: &mut Builder, z: f64, profile: &[[f64; 2]], segments: usize) {
    let mut distances = vec![0.];
    for a in profile.windows(2) {
        distances.push(distances.last().unwrap() + (a[1][0] - a[0][0]).hypot(a[1][1] - a[0][1]));
    }
    let base = b.mesh.positions.len() as u32;
    let stride = profile.len() as u32;
    for i in 0..=segments {
        let u = i as f64 / segments as f64;
        let (s, c) = (u * TAU).sin_cos();
        for (j, &[r, h]) in profile.iter().enumerate() {
            let a = profile[j.saturating_sub(1)];
            let d = profile[(j + 1).min(profile.len() - 1)];
            let normal = unit([(d[1] - a[1]) * c, (d[1] - a[1]) * s, a[0] - d[0]]);
            b.vertex(
                [r * c, r * s, h + z],
                normal,
                [u, distances[j] / distances.last().unwrap()],
            );
            if i > 0 && j > 0 {
                let k = base + i as u32 * stride + j as u32;
                b.face(k - stride - 1, k - 1, k);
                b.face(k - stride - 1, k, k - stride);
            }
        }
    }
}
fn tread(b: &mut Builder, spec: Spec, side: f64, nose: bool) {
    let (r, w, seat) = (spec.diameter / 2., spec.width, spec.rim / 2.);
    let shoulder = [
        [seat, 0.37 * w],
        [seat + 0.45, 0.43 * w],
        [r * 0.76, 0.485 * w],
        [r * 0.82, w / 2.],
        [r * 0.89, 0.488 * w],
        [r * 0.925, 0.46 * w],
        [r * 0.947, 0.43 * w],
        [r * 0.983, 0.34 * w],
        [r * 0.997, 0.275 * w],
    ];
    let chine = [
        [seat, 0.37 * w],
        [seat + 0.45, 0.409 * w],
        [r * 0.76, 0.426 * w],
        [r * 0.811, 0.405 * w],
        [r * 0.84, 0.396 * w],
        [r * 0.852, 0.402 * w],
        [r * 0.871, 0.482 * w],
        [r * 0.877, 0.498 * w],
        [r * 0.885, 0.5 * w],
        [r * 0.89, 0.495 * w],
        [r * 0.904, 0.416 * w],
        [r * 0.925, 0.397 * w],
        [r * 0.947, 0.41 * w],
        [r * 0.983, 0.34 * w],
        [r * 0.997, 0.275 * w],
    ];
    let wall = |dir: f64| -> &[[f64; 2]] {
        if nose && side == dir {
            &chine
        } else {
            &shoulder
        }
    };
    let mut profile: Vec<_> = wall(-1.).iter().map(|[x, h]| [*x, -h]).collect();
    let grooves: &[f64] = if nose {
        &[-0.18, 0., 0.18]
    } else {
        &[-0.245, -0.084, 0.084, 0.245]
    };
    let (a, d) = if nose { (0.095, 0.21) } else { (0.16, 0.32) };
    for f in grooves {
        for [offset, cut] in [
            [-a - 0.09, 0.],
            [-a * 0.68, d],
            [a * 0.68, d],
            [a + 0.09, 0.],
        ] {
            profile.push([r - cut, f * w + offset]);
        }
    }
    profile.extend(wall(1.).iter().rev());
    lathe(
        b,
        side * spec.spacing / 2.,
        &profile,
        if nose { 40 } else { 48 },
    );
}
fn gear(out: &mut Vec<Part>, prefix: &str, nose: bool, sign: f64) {
    let spec = if nose { NOSE } else { MAIN };
    let mut tires = Builder::new();
    let mut metal = Builder::new();
    let mut enamel = Builder::new();
    let mut steel = Builder::new();
    let mut hose = Builder::new();
    let mut brakes = Builder::new();
    let mut warning = Builder::new();
    let (seat, w) = (spec.rim / 2., spec.width);
    for side in [-1., 1.] {
        let z = side * spec.spacing / 2.;
        tread(&mut tires, spec, side, nose);
        let outer = z + side * w * 0.415;
        lathe(
            &mut metal,
            z,
            &[
                [seat + 0.35, -0.415 * w],
                [seat + 0.35, 0.415 * w],
                [seat - 0.12, 0.444 * w],
                [seat - 0.66, 0.433 * w],
                [seat - 1., 0.35 * w],
                [seat - 1., -0.35 * w],
                [seat - 0.66, -0.433 * w],
                [seat - 0.12, -0.444 * w],
                [seat + 0.35, -0.415 * w],
            ],
            32,
        );
        let inner = z - side * w * 0.39;
        disc(&mut metal, [0., 0., inner], seat - 0.55, 0.42, 32);
        if !nose && side > 0. {
            // Fairing over the outer main wheel with a real valve opening.
            let radius = seat - 0.52;
            let (hx, hy) = (seat * 0.63, seat * 0.12);
            for i in 0..40 {
                let q = |a: usize, f: f64| {
                    let (s, c) = (a as f64 * TAU / 40.).sin_cos();
                    let v = hx * c + hy * s;
                    let max = -v + (radius * radius - hx * hx - hy * hy + v * v).sqrt();
                    let d = 0.77 + f * (max - 0.77);
                    let (x, y) = (hx + d * c, hy + d * s);
                    [
                        x,
                        y,
                        outer + 0.22 + 1.02 * (1. - (x * x + y * y) / (radius * radius)),
                    ]
                };
                for j in 0..4 {
                    let a = j as f64 / 4.;
                    let b = a + 0.25;
                    enamel.quad(q(i, a), q(i, b), q(i + 1, b), q(i + 1, a));
                }
            }
            disc(&mut hose, [hx, hy, outer], 0.78, 0.22, 12);
            disc(&mut steel, [hx, hy, outer + 0.28], 0.25, 0.52, 8);
        } else {
            let mut profile = [
                [seat - 0.58, 0.04],
                [seat - 1., -0.42],
                [seat - 1.5, -0.82],
                [seat * 0.49, -1.15],
                [seat * 0.28, -0.12],
                [seat * 0.18, 0.52],
                [0.04, 0.55],
            ];
            if side < 0. {
                profile.reverse();
                for v in &mut profile {
                    v[1] *= -1.;
                }
            }
            lathe(&mut enamel, outer, &profile, 32);
            let count = if nose { 10 } else { 12 };
            for i in 0..count {
                let (s, c) = (i as f64 * TAU / count as f64).sin_cos();
                disc(
                    &mut hose,
                    [seat * 0.72 * c, seat * 0.72 * s, outer - side * 0.75],
                    0.46,
                    0.23,
                    10,
                );
                disc(
                    &mut steel,
                    [seat * 0.72 * c, seat * 0.72 * s, outer - side * 0.52],
                    0.29,
                    0.27,
                    6,
                );
            }
            disc(
                &mut metal,
                [0., 0., outer + side * 0.69],
                seat * 0.19,
                0.86,
                18,
            );
        }
        if !nose {
            for i in 0..7 {
                let r = seat * if i % 2 == 0 { 0.84 } else { 0.795 };
                lathe(
                    &mut brakes,
                    inner - side * i as f64 * 0.38,
                    &[
                        [3.6, -0.13],
                        [r, -0.13],
                        [r, 0.13],
                        [3.6, 0.13],
                        [3.6, -0.13],
                    ],
                    24,
                );
            }
            disc(&mut metal, [0., 0., inner - side * 2.8], 8.58, 0.53, 32);
            for i in 0..5 {
                let (s, c) = (i as f64 * TAU / 5.).sin_cos();
                let (x, y) = (seat * 0.64 * c, seat * 0.64 * s);
                metal.cylinder(
                    [3.9 * c, 3.9 * s, inner - side * 3.2],
                    [x, y, inner - side * 3.2],
                    0.77,
                    8,
                );
                for (d, r, t) in [(3.12, 1.37, 0.9), (3.63, 1.17, 0.16), (3.83, 0.68, 0.26)] {
                    disc(&mut metal, [x, y, inner - side * d], r, t, 10);
                }
                disc(&mut steel, [x, y, inner - side * 4.01], 0.46, 0.18, 6);
            }
            let (px, py, face) = (seat * 0.62, -seat * 0.36, inner - side * 3.98);
            disc(&mut metal, [px, py, face + side * 0.45], 0.62, 0.9, 16);
            disc(&mut warning, [px, py, face + side * 0.235], 0.655, 0.19, 16);
            disc(&mut enamel, [px, py, face + side * 0.095], 0.646, 0.086, 16);
            let mut pin = Builder::new();
            disc(&mut pin, [px, py, face - side * 0.62], 0.23, 1.26, 16);
            let end = if side > 0. { "outer" } else { "inner" };
            emit(
                out,
                &format!("{prefix}/brake-wear-pin/{end}"),
                pin,
                spec.station,
                sign,
                CHROME,
            );
            steel.tube(
                &[
                    [-4.85, 5.4, inner - side * 3.45],
                    [-4.85, 5.4, inner - side * 4.3],
                    [-6.2, 8.8, inner - side * 4.25],
                    [-4.6, 10.4, inner - side * 3.4],
                    [-1., 12.3, -side * 5.],
                ],
                0.29,
                6,
            );
        }
    }
    disc(
        &mut metal,
        [0.; 3],
        if nose { 2.18 } else { 3.2 },
        spec.spacing,
        18,
    );
    let upper = if nose {
        [-2., 66., 0.]
    } else {
        [-11., 80., 9.]
    };
    let at = |t| add([0., 1., 0.], scale(sub(upper, [0., 1., 0.]), t));
    let r = if nose { 2.75 } else { 4.25 };
    steel.cylinder(at(0.), at(0.3), r, 18);
    metal.cylinder(at(0.28), at(0.325), r * 1.42, 16);
    enamel.frustum(at(0.325), at(1.), r * 1.36, r * 1.1, 18);
    for t in [0.38, 0.55, 0.83, 0.92] {
        enamel.cylinder(at(t), at(t + 0.025), r * 1.49, 16);
    }
    for z in [-2.4, 2.4] {
        let k = [13., 11., z];
        enamel.cylinder(k, add(at(0.31), [2., 0., z]), 1.25, 8);
        enamel.cylinder(k, [2., 3., z], 1.25, 8);
        disc(&mut metal, k, 1.5, 2., 10);
    }
    if nose {
        enamel.cylinder([-23., 62., 0.], [-12., 48., 0.], 2., 10);
        enamel.cylinder([-12., 48., 0.], at(0.42), 1.9, 10);
        for z in [-3.9, 3.9] {
            metal.cylinder([3., 39., z], [4.5, 27., z * 1.23], 1.1, 12);
            steel.cylinder([4.5, 27., z * 1.23], [1.8, 22., z * 1.42], 0.59, 12);
            hose.tube(
                &[
                    [2., 46., z],
                    [4., 33., z * 1.3],
                    [5., 24., z * 1.25],
                    [12., 13., z * 0.7],
                    [10., 7., z * 0.71],
                ],
                0.36,
                6,
            );
        }
        metal.cuboid([-1.5, 20.5, 0.], [4.5, 5.7, 6.7]);
        metal.cylinder([-2.8, 16., 0.], [-5.6, 16., 0.], 2.6, 18);
        steel.cylinder([-5.6, 16., 0.], [-6.1, 16., 0.], 2.53, 18);
        for z in [-1.3_f64, -0.85, -0.41, 0., 0.41, 0.85, 1.3] {
            let dy = (1.74_f64.powi(2) - z * z).sqrt();
            enamel.cylinder([-6.1, 16. - dy, z], [-6.1, 16. + dy, z], 0.055, 6);
        }
    } else {
        let elbow = [-10., 45., -21.];
        let hanger = [-13., 76., -35.];
        enamel.cylinder([-4., 23., 1.8], elbow, 3., 10);
        enamel.cylinder(elbow, [-17., 65., -54.], 3.2, 10);
        enamel.cylinder(at(0.74), elbow, 1.45, 10);
        metal.cylinder(hanger, at(0.94), 2.15, 10);
        steel.cylinder(hanger, at(0.86), 1.07, 10);
        for z in [-3.6, 3.6] {
            hose.tube(
                &[
                    [-6., 69., 4. + z],
                    [-7., 57., 3. + z],
                    [-6., 40., 2. + z],
                    [-5., 28., z],
                    [0., 22., z],
                    [8.8, 14., z],
                    [8.8, 6., z],
                    [4., 2., z * 1.97],
                ],
                0.47,
                6,
            );
        }
        let a = [
            [-25., 75.],
            [-17., 78.2],
            [9., 76.],
            [15., 70.4],
            [12., 54.],
            [5., 35.],
            [0.5, 27.8],
            [-7.2, 29.6],
            [-12.9, 44.],
            [-18., 58.],
        ];
        for i in 0..a.len() {
            let [x, y] = a[i];
            let [u, v] = a[(i + 1) % a.len()];
            enamel.triangle([-6., 60., 15.1], [u, v, 15.1], [x, y, 15.1]);
            enamel.triangle([-6., 60., 14.], [x, y, 14.], [u, v, 14.]);
            enamel.quad([x, y, 15.1], [u, v, 15.1], [u, v, 14.], [x, y, 14.]);
        }
    }
    for (id, b, finish) in [
        ("tire", tires, (0x28292a, 0.85, 0.02)),
        ("alloy", metal, ALLOY),
        ("strut", enamel, PAINT),
        ("piston", steel, CHROME),
        ("brake-hose", hose, DARK),
        ("carbon", brakes, (0x3b3939, 0.81, 0.05)),
        ("brake-guide", warning, (0xb32d23, 0.5, 0.1)),
    ] {
        emit(
            out,
            &format!("{prefix}/{id}"),
            b,
            spec.station,
            sign,
            finish,
        );
    }
}
pub fn build() -> Vec<Part> {
    build_with_body(&[])
}
pub fn build_with_body(body: &[Part]) -> Vec<Part> {
    let mut parts = Vec::new();
    gear(&mut parts, "gear/nose", true, 1.);
    gear(&mut parts, "gear/main-l", false, 1.);
    gear(&mut parts, "gear/main-r", false, -1.);
    wells::liners(&mut parts);
    wells::nose_doors(body, &mut parts);
    parts
}
pub fn pose(id: &str, retracted: f64) -> Mat4 {
    let t = retracted.clamp(0., 1.);
    if t == 0. || !id.starts_with("gear/") {
        return IDENTITY;
    }
    if id.starts_with("gear/nose-door/") {
        let side = if id.ends_with("/l") { 1. } else { -1. };
        let p = ((t - 0.84) / 0.16).clamp(0., 1.);
        let o = world([62., 754., side * 14.1]);
        return multiply(
            translation(o),
            multiply(rotate_x(side * p * 1.53), translation(scale(o, -1.))),
        );
    }
    let sign = if id.starts_with("gear/main-r") {
        -1.
    } else {
        1.
    };
    let nose = id.starts_with("gear/nose");
    let pivot = world(if nose {
        [91., 784.3, 0.]
    } else {
        [696., 797., 121.5 * sign]
    });
    let rot = if nose {
        let (s, c) = (-t * FRAC_PI_2).sin_cos();
        [
            c as f32, s as f32, 0., 0., -s as f32, c as f32, 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.,
        ]
    } else {
        rotate_x(sign * t * FRAC_PI_2)
    };
    multiply(
        translation(pivot),
        multiply(rot, translation(scale(pivot, -1.))),
    )
}
pub fn worn_offset(id: &str) -> Mat4 {
    if !id.contains("/brake-wear-pin/") {
        return IDENTITY;
    }
    let sign = if id.starts_with("gear/main-r") {
        -1.
    } else {
        1.
    };
    translation([
        0.,
        0.,
        sign * contracts::INCH * if id.ends_with("/outer") { 1.25 } else { -1.25 },
    ])
}
