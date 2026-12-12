//! Lazy 7B inspection hardware. Engines share a physical left-hand and
//! right-hand installation of accessories; only the doors depend on side.
use super::*;
use contracts::{transform, Mat4, IDENTITY};
use reverser::cowl_pose;
const X: Point = [1., 0., 0.];
const Z: Point = [0., 0., 1.];
const CAST: usize = 0;
const CHROME: usize = 1;
const RUBBER: usize = 2;
const COPPER: usize = 3;
const BLUE: usize = 4;
const SCARLET: usize = 5;
const OLIVE: usize = 6;
const FOIL: usize = 7;
const FINISH: [(u32, f32, f32); 8] = [
    (0x969c95, 0.51, 0.45),
    (0xc7cfce, 0.28, 0.72),
    (0x323b3b, 0.67, 0.19),
    (0xc9934e, 0.39, 0.56),
    (0x28648e, 0.36, 0.51),
    (0xb53f2b, 0.38, 0.29),
    (0x89986b, 0.56, 0.21),
    (0xb9bbc1, 0.45, 0.63),
];
type Kit = [Builder; 8];
fn kit() -> Kit {
    std::array::from_fn(|_| Builder::new())
}
fn into_engine([x, y, z]: Point) -> Point {
    [study_x(x), y * INCH, z * INCH]
}
fn inches([x, y, z]: Point) -> Point {
    [cad_x(x), y / INCH, z / INCH]
}
fn surface(x: f64, r: f64, a: f64) -> Point {
    [x, r * a.sin(), r * a.cos()]
}
fn normal(a: f64) -> Point {
    surface(0., 1., a)
}
fn move_by(a: Point, axis: Point, d: f64) -> Point {
    add(a, scale(axis, d))
}
fn merge(out: &mut Vec<Part>, prefix: &str, k: Kit, pad: Option<(f64, f64, bool)>) {
    for (i, mut b) in k.into_iter().enumerate() {
        if b.mesh.indices.is_empty() {
            continue;
        }
        if let Some((x, a, invert)) = pad {
            let o = surface(x, 33.35, a);
            let (s, c) = a.sin_cos();
            let d = if invert { -1. } else { 1. };
            let rot = |[u, v, w]: Point| [d * u, d * c * v + s * w, -s * d * v + c * w];
            for p in &mut b.mesh.positions {
                *p = add(o, rot(p.map(f64::from))).map(|n| n as f32);
            }
            for n in &mut b.mesh.normals {
                *n = rot(n.map(f64::from)).map(|v| v as f32);
            }
        }
        for p in &mut b.mesh.positions {
            *p = into_engine(p.map(f64::from)).map(|n| n as f32);
        }
        let (rgb, r, m) = FINISH[i];
        push(out, &format!("{prefix}/{i}"), b, rgb, r, m);
    }
}
fn ring(b: &mut Builder, x: f64, r: f64, d: f64, n: usize) {
    let points: Vec<_> = (0..=n)
        .map(|i| surface(x, r, TAU * i as f64 / n as f64))
        .collect();
    b.tube(&points, d, 7)
}
fn pipe(k: &mut Kit, points: &[Point], r: f64, material: usize) {
    k[material].tube(points, r, 8);
    for q in points.windows(2).step_by(2) {
        let p = lerp(q[0], q[1], 0.54);
        let dir = unit(sub(q[1], q[0]));
        k[CHROME].cylinder(
            move_by(p, dir, -r * 0.27),
            move_by(p, dir, r * 0.27),
            r * 1.25,
            10,
        )
    }
}
fn flange(k: &mut Kit, p: Point, r: f64, n: usize) {
    let top = move_by(p, Z, 0.46);
    k[CAST].frustum(p, top, r * 1.08, r, 22);
    k[RUBBER].cylinder(top, move_by(p, Z, 0.78), r * 0.54, 18);
    k[CHROME].frustum(
        move_by(p, Z, 0.78),
        move_by(p, Z, 1.27),
        r * 0.45,
        r * 0.37,
        16,
    );
    for j in 0..n {
        let (s, c) = (j as f64 * TAU / n as f64 + 0.12).sin_cos();
        let v = add(top, [r * 0.79 * c, r * 0.79 * s, 0.]);
        k[CHROME].cylinder(v, move_by(v, Z, 0.25), r * 0.093, 6);
    }
}
fn gearbox(out: &mut Vec<Part>) {
    let mut k = kit();
    let path = [
        [-15., -1.4],
        [-15.05, 1.5],
        [-14., 3.15],
        [-12.4, 4.],
        [-10.2, 3.9],
        [-8.5, 5.3],
        [-5.1, 5.5],
        [-2.9, 4.6],
        [-1.7, 3.37],
        [3.2, 3.4],
        [4.9, 4.7],
        [7., 4.75],
        [9., 3.02],
        [12.5, 2.8],
        [14.25, 1.21],
        [14.7, -0.1],
        [14., -3.1],
        [11.2, -4.4],
        [7.8, -4.23],
        [4.65, -5.57],
        [1.9, -4.98],
        [-6.8, -4.33],
        [-12.7, -4.8],
        [-15., -1.4],
    ];
    for pair in path.windows(2) {
        let q = |i: usize, z| [pair[i][0], pair[i][1], z];
        k[CAST].quad(q(0, 0.), q(0, 3.35), q(1, 3.35), q(1, 0.));
        k[CAST].triangle([0., 0., 3.35], q(1, 3.35), q(0, 3.35));
        k[CAST].triangle([0., 0., 0.], q(0, 0.), q(1, 0.));
        k[CHROME].cylinder(q(0, 3.34), q(1, 3.34), 0.13, 6);
    }
    for (x, y, r, n) in [
        (-11., 0.15, 3.35, 8),
        (-4.7, 1.38, 2.68, 6),
        (3.47, -0.9, 3.02, 8),
        (10.7, 0.25, 2.44, 6),
        (-1.7, 3.6, 1.5, 6),
    ] {
        flange(&mut k, [x, y, 3.34], r, n);
    }
    for [x, y, u, v] in [
        [-13.7, -2.3, -6.6, -3.7],
        [-8.7, 2.8, -5.7, 4.6],
        [-6.1, -2.5, -2., -3.5],
        [-2.6, 2.4, 1.9, 1.4],
        [0.6, -3.7, 2.9, -2.8],
        [5.5, 1.6, 7.1, 3.5],
        [7.2, -2.5, 10.6, -3.1],
    ] {
        k[CAST].frustum([x, y, 3.35], [u, v, 3.35], 0.33, 0.21, 6)
    }
    k[CAST].tube(
        &[[-1.7, 3.45, 0.65], [-0.45, 8.3, -1.15], [-0.1, 9.4, -2.85]],
        1.13,
        14,
    );
    k[RUBBER].cuboid([-0.1, -2.75, 3.43], [4.55, 1.73, 0.11]);
    for x in [-13.2, 12.5] {
        k[if x < 0. { BLUE } else { SCARLET }].cylinder([x, 2.5, 3.25], [x, 3.2, 4.82], 0.62, 6);
        pipe(
            &mut k,
            &[
                [x, 3.2, 4.82],
                [x + 1.05, 4.45, 4.9],
                [x + 2.2, 6.3, 3.3],
                [x + 3., 7.2, 1.6],
            ],
            0.31,
            FOIL,
        );
    }
    merge(out, "agb", k, Some((518., -0.33, false)));
}
fn generator(out: &mut Vec<Part>) {
    let mut k = kit();
    let profile = [
        [-8.05, 3.54],
        [-6.95, 4.02],
        [-4.25, 3.64],
        [3.7, 3.48],
        [5.05, 3.07],
        [7.8, 2.75],
    ];
    k[CAST].loft_x(&profile.map(|[x, r]| [x, 0., 1.4, r, r]), 28, true);
    for x in [
        -7.35, -5.95, -5.53, -5.13, -4.73, -3.36, -2.02, -0.62, 0.73, 2.09, 3.5, 4.22, 6.72,
    ] {
        let r = sample(&profile, x).unwrap()[1] + 0.18;
        k[CHROME].cylinder([x, 0., 1.4], [x + 0.19, 0., 1.4], r, 24);
    }
    for a in [-1.29, -0.87, -0.45, 0.04, 0.45, 0.88, 1.33] {
        k[CAST].frustum(
            add(surface(-4.2, 3.62, a), [0., 0., 1.4]),
            add(surface(3.32, 3.56, a), [0., 0., 1.4]),
            0.2,
            0.24,
            6,
        );
    }
    k[CHROME].cylinder([-4.6, -1.75, 4.5], [0., -1.75, 4.5], 1.12, 16);
    k[RUBBER].cylinder([-5., -1.75, 4.5], [-4.6, -1.75, 4.5], 1.18, 16);
    k[CHROME].cuboid([1.5, 0.69, 5.03], [3.4, 1.6, 0.34]);
    k[RUBBER].cuboid([1.5, 0.69, 5.22], [3.15, 1.3, 0.05]);
    for (i, m) in [SCARLET, OLIVE, COPPER].into_iter().enumerate() {
        k[m].cuboid([0.57 + i as f64 * 0.93, 0.69, 5.27], [0.9, 0.45, 0.067]);
    }
    k[RUBBER].frustum([5.73, 1.85, 3.12], [6.23, 2.1, 4.62], 0.97, 0.78, 12);
    for i in 0..5 {
        let (s, c) = (TAU * i as f64 / 5.).sin_cos();
        let q = [6.23 + 0.35 * c, 2.1 + 0.35 * s, 4.62];
        k[CHROME].cylinder(q, move_by(q, Z, 0.23), 0.077, 6);
    }
    pipe(
        &mut k,
        &[
            [6.7, -1.48, 3.],
            [7.2, -1.48, 4.65],
            [8.7, -1.6, 5.08],
            [10.6, -0.4, 4.77],
            [12.7, 1.67, 3.3],
        ],
        0.39,
        FOIL,
    );
    merge(out, "idg", k, Some((516., -0.65, false)));
}
fn reservoir(out: &mut Vec<Part>) {
    let mut k = kit();
    let profile = [
        [-8.2, 2.25],
        [-8.02, 3.62],
        [-7.3, 4.65],
        [-6.25, 5.15],
        [-5.6, 5.3],
        [5.25, 5.3],
        [6.1, 5.1],
        [6.85, 4.53],
        [7.35, 3.2],
        [7.47, 1.6],
    ];
    let barrel = |b: &mut Builder, data: &[[f64; 2]]| {
        let start = b.mesh.positions.len();
        b.loft_x(
            &data
                .iter()
                .map(|&[y, r]| [y, 0., 1.7, 1.08 * r, 0.7 * r])
                .collect::<Vec<_>>(),
            32,
            true,
        );
        for a in b.mesh.positions[start..]
            .iter_mut()
            .chain(&mut b.mesh.normals[start..])
        {
            *a = [-a[1], a[0], a[2]]
        }
    };
    barrel(&mut k[CAST], &profile);
    for h in [-4.72, 4.2] {
        barrel(
            &mut k[CHROME],
            &[
                [h - 0.41, 5.32],
                [h - 0.36, 5.48],
                [h + 0.36, 5.48],
                [h + 0.41, 5.32],
            ],
        );
        k[CAST].cuboid([-3.11, h, 4.87], [1.42, 1.06, 0.63]);
        k[CHROME].cylinder([-3.1, h, 5.18], [-3.1, h, 5.36], 0.37, 6);
    }
    let p = [-1.17, 6.4, 4.9];
    let n = unit([0., 0.53, 0.85]);
    k[CAST].frustum(move_by(p, n, -1.6), p, 1.62, 1.71, 24);
    k[CHROME].frustum(p, move_by(p, n, 0.39), 2.2, 2.3, 24);
    k[RUBBER].frustum(move_by(p, n, 0.39), move_by(p, n, 1.05), 1.38, 1.43, 24);
    k[CHROME].cuboid(
        add(move_by(p, n, 1.07), [0., 0.27, 0.13]),
        [2.58, 0.3, 0.32],
    );
    for i in 0..14 {
        let t = i as f64 / 13.;
        let center = [
            -2.46 - t * 1.8,
            6.82 - 1.78 * t - 1.5 * (PI * t).sin(),
            5.83 - t,
        ];
        let path: Vec<_> = (0..=8)
            .map(|j| {
                let (s, c) = (j as f64 * TAU / 8.).sin_cos();
                add(center, [0.18 * c, 0.235 * s, 0.15 * c * (i % 2) as f64])
            })
            .collect();
        k[CHROME].tube(&path, 0.041, 4);
    }
    k[CHROME].cuboid([0.48, -0.12, 5.32], [3.25, 6.71, 0.65]);
    k[RUBBER].cuboid([0.48, -0.12, 5.66], [2.92, 6.12, 0.07]);
    k[COPPER].cuboid([-0.31, -0.4, 5.71], [0.61, 3.04, 0.07]);
    for i in 0..7 {
        let w = if i % 2 == 0 { 1.38 } else { 0.54 };
        k[CHROME].cuboid(
            [0.15 + w / 2., 1.6 - i as f64 * 0.59, 5.72],
            [w, 0.076, 0.06],
        );
    }
    for x in [-0.92, 1.88] {
        for y in [-3.2, 2.96] {
            k[CAST].cylinder([x, y, 5.62], [x, y, 5.74], 0.14, 6);
        }
    }
    k[BLUE].cylinder([1.51, -7.05, 3.85], [2.07, -8.53, 3.95], 0.71, 6);
    pipe(
        &mut k,
        &[
            [2.07, -8.53, 3.95],
            [3.72, -9.2, 3.81],
            [6.29, -6.32, 2.9],
            [8.2, -4.97, 1.6],
        ],
        0.42,
        FOIL,
    );
    merge(out, "oil-tank", k, Some((520., PI + 0.21, true)));
}

fn fan_case(out: &mut Vec<Part>) {
    let mut k = kit();
    let r = |x: f64| 31.4 + 1.4 * (PI * (x - 493.) / 51.).sin();
    let profile: Vec<_> = (0..=12)
        .map(|j| {
            let x = 493.2 + j as f64 * 50.6 / 12.;
            [x, 0., 0., r(x), r(x)]
        })
        .collect();
    k[CHROME].loft_x(&profile, 64, false);
    for x in [494.4, 502., 521.8, 537.5, 543.] {
        ring(&mut k[CAST], x, r(x) + 0.26, 0.53, 52);
        if x == 502. || x == 537.5 {
            for j in 0..32 {
                let a = TAU * (j as f64 + 0.5) / 32.;
                k[CHROME].cylinder(
                    surface(x, r(x) + 0.6, a),
                    surface(x, r(x) + 0.95, a),
                    0.32,
                    6,
                );
            }
        }
    }
    for a in [0.57, 1.24, 2.05, 2.53, 4.33, 5.38] {
        let pts: Vec<_> = (0..=6)
            .map(|j| {
                let x = 494. + 49. * j as f64 / 6.;
                surface(x, r(x) + 0.38, a)
            })
            .collect();
        k[CAST].tube(&pts, 0.34, 7);
    }
    for a in [0.50, 2.15, 3.81] {
        for x0 in [504., 517.4] {
            grid(&mut k[FOIL], 6, 9, false, false, |j, v| {
                let u = j as f64 / 6.;
                let x = x0 + 13. * u;
                surface(
                    x,
                    r(x) + 0.61 + 0.34 * (PI * u).sin() * (PI * v).sin(),
                    a + 0.51 * v,
                )
            })
        }
    }
    for i in 0..8 {
        let f = i as f64;
        let a = if i < 5 {
            -0.81 + f * 0.2
        } else {
            2.65 + (f - 5.) * 0.24
        };
        let path = [
            surface(496., 33.1, a + 0.28),
            surface(500. + f * 0.6, 34., a + 0.2),
            surface(506., 34.45, a + 0.11),
            surface(523., 34.75, a),
            surface(531. + f * 0.62, 34.05, a + 0.08),
            surface(540., 33.7, a + 0.24),
        ];
        let w = if i % 3 == 0 { 0.53 } else { 0.34 };
        pipe(&mut k, &path, w, [FOIL, CAST, RUBBER][i % 3]);
        k[[SCARLET, BLUE, COPPER][i % 3]].cylinder(
            path[3],
            lerp(path[3], path[4], 0.08),
            w * 1.14,
            10,
        );
        for j in [1, 4] {
            k[CHROME].cylinder(path[j], move_by(path[j], normal(a), -1.3), 0.22, 8);
        }
    }
    let a = -0.7;
    let flange = surface(528.1, 34.2, a);
    let end = surface(535.7, 34.92, a);
    k[CAST].frustum(move_by(flange, X, 0.28), end, 2.39, 1.91, 24);
    k[CHROME].cylinder(
        move_by(flange, X, -0.24),
        move_by(flange, X, 0.32),
        2.86,
        24,
    );
    for i in 0..9 {
        let n = normal(i as f64 * TAU / 9.);
        k[CAST].frustum(
            move_by(flange, n, 2.33),
            move_by(end, n, 1.92),
            0.15,
            0.12,
            6,
        );
    }
    let sav = surface(537.48, 36.9, 0.024);
    pipe(
        &mut k,
        &[
            end,
            surface(535.68, 36.35, -0.6),
            surface(535.85, 36.76, -0.41),
            surface(536.21, 36.955, -0.2),
            sav,
            surface(540.17, 35.62, 0.205),
            surface(541.14, 34.16, 0.38),
        ],
        1.16,
        FOIL,
    );
    k[CAST].cuboid(move_by(sav, X, -1.57), [2.45, 2.21, 2.1]);
    merge(out, "fan-case", k, None);
    let mut e = kit();
    e[CAST].cuboid([0.; 3], [15.65, 8.42, 1.47]);
    e[OLIVE].cuboid([0., 0., 1.15], [14.97, 7.82, 0.91]);
    for x in -6..=6 {
        e[CHROME].cuboid([x as f64, 0., 1.76], [0.22, 6.8, 0.45]);
    }
    for x in [-5.4, -2.7, 0., 2.7, 5.4] {
        e[CAST].cylinder([x, -3.95, 1.1], [x, -5.7, 1.1], 0.91, 12);
        pipe(
            &mut e,
            &[
                [x, -5.7, 1.1],
                [x, -7., 1.3],
                [x + 1.4, -8., 1.6],
                [8.5, -8.2, 1.1],
            ],
            0.28,
            RUBBER,
        );
    }
    merge(out, "fan-case/eec", e, Some((514.8, PI - 0.53, false)));
}
const PROFILE: [[f64; 2]; 14] = [
    [540., 17.1],
    [544., 17.75],
    [546., 17.6],
    [550., 17.3],
    [554., 16.85],
    [560.6, 16.35],
    [563.8, 16.35],
    [566.8, 16.9],
    [569.3, 17.38],
    [573.7, 17.75],
    [576.8, 18.38],
    [578.5, 18.55],
    [585.4, 18.28],
    [588.3, 17.95],
];
fn core_case(out: &mut Vec<Part>) {
    let mut k = kit();
    let r = |x| sample(&PROFILE, x).unwrap()[1];
    k[CAST].loft_x(&PROFILE.map(|[x, r]| [x, 0., 0., r, r]), 56, false);
    for x in [544., 552.6, 562.6, 566.8, 575.9, 578.1, 586.8] {
        ring(&mut k[CHROME], x, r(x) + 0.26, 0.39, 42);
        for j in 0..24 {
            let p = surface(x, r(x) + 0.41, TAU * j as f64 / 24.);
            k[CAST].cylinder(move_by(p, X, -0.49), move_by(p, X, 0.49), 0.22, 6);
        }
    }
    for (row, x) in [546.8, 549.65, 552., 554.6].into_iter().enumerate() {
        let radius = r(x);
        ring(&mut k[COPPER], x, radius + 1.05, 0.28, 42);
        for i in 0..26 {
            let a = TAU * (i as f64 + 0.12 * row as f64) / 26.;
            let n = normal(a);
            let pivot = surface(x + 1.02, radius + 0.18, a - 0.045);
            let eye = surface(x, radius + 1.31, a + 0.025);
            k[COPPER].cylinder(move_by(pivot, n, -0.45), move_by(pivot, n, 0.38), 0.31, 6);
            k[CAST].frustum(move_by(pivot, n, 0.29), eye, 0.21, 0.18, 6);
            k[CHROME].frustum(eye, move_by(eye, n, 0.21), 0.25, 0.22, 6);
        }
        k[COPPER].frustum(
            surface(x, radius + 1.24, 0.28),
            surface(x, 19.05, 0.38),
            0.43,
            0.31,
            8,
        );
    }
    pipe(
        &mut k,
        &[
            surface(546.8, 19.06, 0.38),
            surface(555.1, 19.06, 0.38),
            surface(560.2, 18.64, 0.43),
        ],
        0.27,
        CHROME,
    );
    k[CAST].frustum(
        surface(562.25, 17.99, 0.49),
        surface(556.1, 19.2, 0.39),
        0.74,
        0.64,
        14,
    );
    ring(&mut k[COPPER], 566.2, 19., 0.43, 64);
    for i in 0..20 {
        let a = TAU * (i as f64 + 0.25) / 20.;
        let tip = surface(570.9, r(570.9) + 1.19, a + 0.073);
        k[COPPER].frustum(tip, move_by(tip, normal(a), -1.29), 0.55, 0.69, 8);
        let points = [
            surface(566.2, 19., a),
            surface(567.05, 19.23, a + 0.004),
            surface(568.7, 19.53, a + 0.054),
            move_by(tip, normal(a), 0.41),
            tip,
        ];
        pipe(&mut k, &points, 0.235, CHROME);
    }
    let join = surface(563.9, 21.25, PI + 0.26);
    for [x, a, mid, h] in [
        [556.8, PI + 0.42, 560.3, 1.07],
        [563.6, PI - 0.08, 565., 1.18],
    ] {
        pipe(
            &mut k,
            &[
                surface(x, r(x), a),
                surface(x, r(x) + 2.43, a),
                surface(mid, 21.1, a),
                join,
            ],
            h,
            CAST,
        );
    }
    pipe(
        &mut k,
        &[
            join,
            surface(569.1, 21.6, 3.41),
            surface(575.1, 21.5, 3.43),
            surface(580.4, 21., 3.39),
            surface(583.6, 20.85, 3.27),
            surface(584.4, 20.9, 3.04),
            surface(584.3, 20.94, 2.73),
            surface(584.2, 21.1, 2.42),
            surface(582.4, 20.62, 2.22),
            surface(580.15, 20.15, 2.16),
        ],
        1.18,
        CHROME,
    );
    k[OLIVE].cuboid(surface(573.3, 22.47, 3.43), [3.5, 2.3, 1.38]);
    for x in [578.7, 580.15, 581.62, 583.12, 584.65] {
        ring(&mut k[CHROME], x, r(x) + 0.81, 0.36, 56);
    }
    for j in 0..10 {
        let a = TAU * (j as f64 + 0.33) / 10.;
        let edge = |x| surface(x, r(x) + 1.23, a);
        k[CAST].cylinder(edge(578.), edge(585.47), 0.39, 6);
        for x in [578., 585.47] {
            k[CAST].frustum(surface(x, r(x), a), edge(x), 0.32, 0.28, 6);
        }
    }
    for [a, start, x] in [[-0.19, -0.02, 571.9], [PI + 0.88, PI + 0.65, 572.9]] {
        k[OLIVE].cuboid(surface(545., 19., start), [3.7, 3., 2.1]);
        pipe(
            &mut k,
            &[
                surface(543.5, 20., start),
                surface(549.6, 20.12, start + 0.06),
                surface(555.2, 19.68, a + 0.15),
                surface(560.7, 19.56, a + 0.23),
                surface(568.2, 19.99, a + 0.17),
                surface(x, r(x) + 1.5, a),
                surface(x, r(x), a),
            ],
            0.32,
            FOIL,
        );
    }
    for [x, a] in [
        [559.2, -0.22],
        [565.1, 0.81],
        [572.3, 0.82],
        [576.9, -0.53],
        [587.65, -0.22],
        [587.65, 2.16],
        [587.65, 3.79],
    ] {
        let p = surface(x, r(x) + 1.04, a);
        let n = normal(a);
        k[CAST].frustum(surface(x, r(x), a), p, 0.72, 0.57, 10);
        k[SCARLET].frustum(p, move_by(p, n, 0.31), 0.63, 0.57, 8);
        k[SCARLET].cuboid(move_by(p, n, 0.41), [1.09, 0.25, 0.21]);
    }
    merge(out, "core-cowl/case", k, None);
}

// Both the skins and their internal hardware use the same hinge transforms.
// All cowl surface samples are taken on the corresponding engine, including
// its offset and tilted inlet. Body-fixed accessories retain handedness.
fn wall(side: Side, core: bool, x: f64, a: f64, inset: f64) -> Point {
    let p = if core {
        duct_point(side, study_x(x), -0.055, a)
    } else {
        outer(side, x, a)
    };
    move_by(inches(p), normal(a), -inset)
}
fn strut_pins(side: Side, lateral: f64, core: bool) -> [Point; 2] {
    let angle = |v: f64| if lateral > 0. { v } else { PI - v };
    if core {
        [
            surface(546., 22.65, angle(-1.08)),
            wall(side, true, 582., angle(-0.83), 0.68),
        ]
    } else {
        [
            [530., 10., lateral * 31.3],
            wall(side, false, 530., angle(-0.05), 1.18),
        ]
    }
}
fn lining(out: &mut Vec<Part>, side: Side, lateral: f64, core: bool) {
    let mut k = kit();
    let (prefix, kind, first, last, shoulder, depth) = if core {
        ("core-cowl", "core", 544.36, 588.84, PI / 3., 0.16)
    } else {
        (
            "fan-case",
            "fan",
            493.07,
            543.93,
            68f64.to_radians() - 0.0015,
            0.55,
        )
    };
    let (a, z) = if lateral > 0. {
        (-FRAC_PI_2, shoulder)
    } else {
        (PI - shoulder, 1.5 * PI)
    };
    let skin = |u: f64, v: f64, d: f64| wall(side, core, mix(first, last, u), mix(a, z, v), d);
    grid(&mut k[OLIVE], 10, 36, true, false, |j, v| {
        skin(j as f64 / 10., v, depth)
    });
    if !core {
        for u in [0., 1.] {
            grid(&mut k[CAST], 1, 36, u > 0., false, |j, v| {
                skin(u, v, depth * j as f64)
            });
            grid(&mut k[CAST], 10, 1, u == 0., false, |j, v| {
                skin(j as f64 / 10., u, depth * v)
            });
        }
    }
    // Segmented foil/acoustic pads, hooped frames and longitudinal rails.
    for i in 0..4 {
        for j in 0..3 {
            let m = if core && (i + j) % 2 == 0 { CAST } else { FOIL };
            grid(&mut k[m], 3, 12, true, false, |row, t| {
                let s = row as f64 / 3.;
                skin(
                    (i as f64 + 0.062 + 0.876 * s) / 4.,
                    (j as f64 + 0.048 + 0.904 * t) / 3.,
                    depth + 0.12 + 0.063 * (PI * t).sin() * (PI * s).sin(),
                )
            });
        }
    }
    for u in [0.014, 0.25, 0.50, 0.75, 0.986] {
        let arc: Vec<_> = (0..=24)
            .map(|j| skin(u, 0.008 + 0.984 * j as f64 / 24., depth + 0.12))
            .collect();
        k[OLIVE].tube(&arc, 0.24, 6);
        for j in (2..23).step_by(4) {
            let q = skin(u, 0.008 + 0.984 * j as f64 / 24., depth + 0.42);
            k[CHROME].cylinder(arc[j], q, 0.18, 6);
        }
    }
    for t in [0.012, 1. / 3., 2. / 3., 0.988] {
        let rail: Vec<_> = (0..=12)
            .map(|j| skin(0.014 + 0.972 * j as f64 / 12., t, depth + 0.11))
            .collect();
        k[OLIVE].tube(&rail, 0.2, 6);
    }
    for u in [0.09, 0.37, 0.64, 0.91] {
        let low = if lateral > 0. { 0.024 } else { 0.976 };
        let p = skin(u, low, depth + 0.32);
        let h = skin(u, 1. - low, depth + 0.27);
        k[CAST].cuboid(p, [2.71, 0.47, 1.46]);
        k[CHROME].cylinder(move_by(p, X, -0.55), move_by(p, X, 1.16), 0.36, 8);
        k[CAST].cylinder(move_by(h, X, -1.53), move_by(h, X, 1.53), 0.35, 10);
        k[CHROME].cylinder(move_by(h, X, -1.81), move_by(h, X, 1.81), 0.18, 8);
    }
    if core {
        let v = if lateral > 0. { 0.75 } else { 0.25 };
        let cylinder = |u| skin(u, v, depth + 0.53);
        k[CAST].cylinder(cylinder(0.07), cylinder(0.55), 0.49, 12);
        k[CHROME].cylinder(cylinder(0.55), cylinder(0.9), 0.33, 12);
        for u in [0.07, 0.89] {
            k[CAST].cylinder(cylinder(u), cylinder(u + 0.02), 0.64, 10);
        }
    }
    let [foot, tip] = strut_pins(side, lateral, core);
    let mut fixed = kit();
    for (b, p) in [(&mut fixed, foot), (&mut k, tip)] {
        b[CHROME].cylinder(move_by(p, X, -0.85), move_by(p, X, 0.85), 0.22, 10);
        for d in [-0.57, 0.57] {
            let q = move_by(p, X, d);
            b[CAST].cylinder(move_by(q, X, -0.12), move_by(q, X, 0.12), 0.49, 10);
        }
    }
    let attachment = if core {
        scale([0., foot[1], foot[2]], 0.77)
    } else {
        [0., foot[1], lateral * 30.9]
    };
    fixed[CAST].cylinder(foot, [foot[0], attachment[1], attachment[2]], 0.42, 10);
    merge(out, &format!("{prefix}/lugs/{lateral}"), fixed, None);
    merge(out, &format!("{prefix}/leaf/{lateral}"), k, None);
    for (suffix, r, m) in [("tube", 0.37, RUBBER), ("rod", 0.245, CHROME)] {
        let mut b = Builder::new();
        b.cylinder([0.; 3], [0., 1., 0.], r * INCH, 12);
        let (rgb, rough, metal) = FINISH[m];
        push(
            out,
            &format!("hold-open-strut/{kind}/{lateral}/{suffix}"),
            b,
            rgb,
            rough,
            metal,
        );
    }
}
fn segment(from: Point, to: Point) -> Mat4 {
    let d = sub(to, from);
    let z = unit(cross(X, d));
    let x = unit(cross(d, z));
    [
        x[0], x[1], x[2], 0., d[0], d[1], d[2], 0., z[0], z[1], z[2], 0., from[0], from[1],
        from[2], 1.,
    ]
    .map(|n| n as f32)
}
pub fn build(side: Side) -> Vec<Part> {
    let mut out = vec![];
    fan_case(&mut out);
    gearbox(&mut out);
    generator(&mut out);
    reservoir(&mut out);
    core_case(&mut out);
    for core in [false, true] {
        for lat in [1., -1.] {
            lining(&mut out, side, lat, core);
        }
    }
    actuate(&mut out, side, 0., 0.);
    out
}
pub fn actuate(parts: &mut [Part], side: Side, fan: f64, core: f64) {
    let transforms = [false, true].map(|is_core| {
        [1., -1.].map(|lat| {
            let c = cowl_pose(side, lat, is_core, if is_core { core } else { fan });
            let [foot, tip] = strut_pins(side, lat, is_core).map(into_engine);
            let moving = transform(c, tip);
            let mid = lerp(foot, moving, 0.54);
            [c, segment(foot, mid), segment(mid, moving)]
        })
    });
    for p in parts {
        let id = p.id.as_str();
        let c =
            usize::from(id.starts_with("core-cowl/") || id.starts_with("hold-open-strut/core/"));
        let s = usize::from(id.contains("/-1/"));
        p.model = if id.contains("/leaf/") {
            transforms[c][s][0]
        } else if id.starts_with("hold-open-strut/") {
            transforms[c][s][1 + usize::from(id.ends_with("/rod"))]
        } else {
            IDENTITY
        };
    }
}
pub fn visible(id: &str, fan: f64, core: f64) -> bool {
    if id.starts_with("core-cowl/") || id.starts_with("hold-open-strut/core/") {
        core > 0.
    } else {
        fan > 0.
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_hands_and_pins() {
        for side in [Side::Left, Side::Right] {
            let mut parts = build(side);
            assert!(parts.iter().all(|p| p.mesh.validate().is_ok()));
            let tris = parts
                .iter()
                .map(|p| p.mesh.indices.len() / 3)
                .sum::<usize>();
            eprintln!("{side:?} inspection kit {tris} tris");
            assert!(tris <= 100_000);
            for name in [
                "agb/",
                "idg/",
                "oil-tank/",
                "fan-case/eec/",
                "core-cowl/case/",
            ] {
                assert!(parts.iter().any(|p| p.id.starts_with(name)));
            }
            for i in 0..=10 {
                let p = i as f64 / 10.;
                actuate(&mut parts, side, p, p);
                for core in [false, true] {
                    for lat in [1., -1.] {
                        let prefix = if core { "core" } else { "fan" };
                        let pin = |part: &str, pt: Point| {
                            let id = format!("hold-open-strut/{prefix}/{lat}/{part}");
                            transform(parts.iter().find(|q| q.id == id).unwrap().model, pt)
                        };
                        let [a, b] = strut_pins(side, lat, core).map(into_engine);
                        let m = cowl_pose(side, lat, core, p);
                        let end = [0., 1., 0.];
                        assert!(length(sub(pin("tube", [0.; 3]), a)) < 1e-6);
                        assert!(length(sub(pin("tube", end), pin("rod", [0.; 3]))) < 1e-6);
                        assert!(length(sub(pin("rod", end), transform(m, b))) < 1e-6);
                    }
                }
            }
        }
    }
}
