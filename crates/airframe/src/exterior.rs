//! Station-driven external fittings. Work in inches inside the builders and
//! convert each batch once. The listed identities are also inspection targets.
use super::*;
use contracts::station;
use geometry::{add, scale};
use std::f64::consts::TAU;

fn emit(out: &mut Vec<Part>, id: &str, b: Builder, rgb: u32, r: f32, m: f32) {
    let mut mesh = b.finish();
    for v in &mut mesh.positions {
        *v = world(v.map(f64::from)).map(|a| a as f32);
    }
    out.push(Part::new(id, mesh, rgb).finish(r, m));
}
fn mount(x: f64, y: f64, s: f64) -> impl Fn(f64, f64, f64) -> Point {
    let o = station(skin(x, y, s));
    let dx = unit(sub(station(skin(x + 0.1, y, s)), o));
    let n = scale(unit(cross(dx, sub(station(skin(x, y + 0.1, s)), o))), s);
    let up = scale(cross(n, dx), s);
    move |a, b, c| add(o, add(scale(dx, a), add(scale(up, b), scale(n, c))))
}
fn sweep(b: &mut Builder, path: &[[f64; 4]], q: impl Fn(f64, f64, f64) -> Point, s: f64) {
    let ring = |[u, h, rx, ry]: [f64; 4], i: usize| {
        let (v, c) = (i as f64 * TAU / 16.).sin_cos();
        q(u + rx * c, s * ry * v, h)
    };
    for pair in path.windows(2) {
        for i in 0..16 {
            b.quad(
                ring(pair[0], i),
                ring(pair[0], i + 1),
                ring(pair[1], i + 1),
                ring(pair[1], i),
            );
        }
    }
    let end = *path.last().unwrap();
    for i in 1..15 {
        b.triangle(ring(end, 0), ring(end, i), ring(end, i + 1));
    }
}
fn ellipse(b: &mut Builder, p: Point, axis: Point, size: Point) {
    let u = unit(axis);
    let w = unit(cross(u, [0., 1., 0.]));
    let v = cross(w, u);
    let start = b.mesh.positions.len();
    b.ellipsoid([0.; 3], size, 16);
    let orient = |[x, y, z]: Point| add(scale(u, x), add(scale(v, y), scale(w, z)));
    for a in &mut b.mesh.positions[start..] {
        *a = add(p, orient(a.map(f64::from))).map(|v| v as f32);
    }
    for a in &mut b.mesh.normals[start..] {
        *a = orient(a.map(f64::from)).map(|v| v as f32);
    }
}
fn roof(x: f64, s: f64) -> f64 {
    let [_, lo, hi, _] = sample(BODY, x).unwrap();
    if s > 0. {
        hi
    } else {
        lo
    }
}
fn blade(b: &mut Builder, dark: &mut Builder, x: f64, s: f64, l: f64, h: f64, center: f64) {
    let o = roof(x, s);
    let t = (roof(x + 1., s) - roof(x - 1., s)) / 2.;
    let width = (l / 14.).clamp(0.5, 1.);
    let local =
        |dx: f64, z: f64, y: f64| [x + dx - s * y * t, o + t * dx + s * y, center + z * width];
    dark.ellipsoid(local(0., 0., 0.06), [l * 0.54, 0.46, 1.75 * width], 12);
    b.ellipsoid(local(0., 0., 0.35), [l * 0.53, 0.69, 1.67 * width], 12);
    sweep(
        b,
        &[
            [0., 0.36, l * 0.44, 1.04],
            [0., 1.1, l * 0.42, 0.87],
            [l * 0.07, h * 0.43, l * 0.28, 0.63],
            [l * 0.17, h * 0.91, l * 0.15, 0.34],
            [l * 0.19, h, l * 0.11, 0.18],
        ],
        local,
        -s,
    );
}
fn nose(out: &mut Vec<Part>, dark: &mut Builder) {
    let mut probes = Builder::new();
    let mut vane = Builder::new();
    let mut static_port = Builder::new();
    let mut wipers = Builder::new();
    for s in [1., -1.] {
        for &y in if s > 0. {
            &[823.63][..]
        } else {
            &[823.63, 811.63][..]
        } {
            let q = mount(-6., y, s);
            sweep(
                &mut probes,
                &[
                    [0., -0.1, 2.35, 1.17],
                    [0., 0.15, 2.33, 1.14],
                    [0.15, 0.44, 2.04, 0.86],
                    [0.42, 1.62, 1.68, 0.72],
                    [0.66, 3.55, 1.22, 0.51],
                    [0.36, 4.7, 1.07, 0.4],
                    [-0.1, 5., 0.84, 0.31],
                    [-0.52, 5.13, 0.41, 0.24],
                ],
                &q,
                s,
            );
            let tip = q(-4.9, 0., 5.18);
            probes.frustum(q(0.46, 0., 4.88), tip, 0.37, 0.21, 16);
            dark.ellipsoid(tip, [0.046, 0.126, 0.126], 9);
            for a in [-1.82, 1.82] {
                dark.sphere(q(a, 0., 0.21), 0.1, 6);
            }
        }
        let q = mount(-6., 802.63, s);
        vane.cylinder(q(0., 0., -0.1), q(0., 0., 0.14), 2.27, 26);
        dark.cylinder(q(0., 0., 0.14), q(0., 0., 0.21), 2.04, 26);
        vane.cylinder(q(0., 0., 0.21), q(0., 0., 0.48), 0.73, 12);
        for i in 0..4 {
            let (a, b) = (PI / 4. + i as f64 * FRAC_PI_2).sin_cos();
            vane.sphere(q(1.69 * b, 1.69 * a, 0.22), 0.095, 6);
        }
        sweep(
            &mut vane,
            &[
                [0., 0.32, 0.77, 0.17],
                [0.02, 0.75, 1., 0.14],
                [0.39, 2.75, 0.81, 0.098],
                [0.87, 4.52, 0.49, 0.064],
                [0.92, 4.65, 0.4, 0.04],
            ],
            q,
            s,
        );
        if s > 0. {
            let q = mount(70., 826.63, s);
            probes.cylinder(q(0., 0., -0.08), q(0., 0., 0.22), 1.76, 16);
            probes.frustum(q(0., 0., 0.15), q(0.75, 0., 3.5), 0.7, 0.53, 12);
            probes.frustum(q(1.3, 0., 3.55), q(-1.55, 0., 3.9), 0.61, 0.54, 12);
        }
        let q =
            |du: f64, dv: f64, z: f64| add(station(skin(214. + du, 819. + dv, s)), [0., 0., s * z]);
        for (b, r) in [(1, 3.65), (0, 3.47)] {
            let plate = if b == 0 { &mut static_port } else { &mut *dark };
            let z = if b == 0 { 0.21 } else { 0.14 };
            for i in 0..40 {
                let a = |k| {
                    let (v, c) = (k as f64 * TAU / 40.).sin_cos();
                    q(r * c * s, 1.41 * r * v, z)
                };
                plate.triangle(q(0., 0., z + 0.055), a(i), a(i + 1));
            }
        }
        for y in [-1.21, 1.21] {
            dark.cylinder(q(0., y, 0.21), q(0., y, 0.32), 0.23, 12);
        }
        for (x, y, w, h) in [
            (70., 790., 3.8, 3.25),
            (203.3, 818.8, 3.8, 3.25),
            (1167.2, 791., 2.85, 1.85),
        ] {
            if x > 1100. && s > 0. {
                continue;
            }
            let q = mount(x, y, s);
            sweep(
                &mut static_port,
                &[
                    [0., -0.12, w * 0.5, h * 0.5],
                    [0., 0.13, w * 0.5, h * 0.5],
                    [0., 0.17, w * 0.44, h * 0.44],
                ],
                &q,
                s,
            );
            for dx in [-0.23, 0.23] {
                for dy in [-0.68, 0., 0.68] {
                    dark.cylinder(q(dx, dy, 0.13), q(dx, dy, 0.205), 0.135, 8);
                }
            }
        }
        super::flightdeck::wiper(&mut wipers, s);
        super::flightdeck::fasteners(&mut probes, s);
    }
    let q = mount(53., 810., 1.);
    sweep(
        &mut probes,
        &[
            [0., -0.12, 1.75, 1.025],
            [0., 0.18, 1.75, 1.025],
            [0., 0.21, 0.525, 0.485],
            [0.18, 1.72, 0.43, 0.4],
            [0.47, 3.8, 0.30, 0.27],
        ],
        q,
        1.,
    );
    let oxygen = |i: usize, r: f64, z: f64| {
        let (a, b) = (i as f64 * TAU / 24.).sin_cos();
        let p = station(skin(94. + a * r, 779. + b * r, -1.));
        add(p, [0., 0., -z])
    };
    for i in 0..24 {
        static_port.quad(
            oxygen(i, 1.45, -0.04),
            oxygen(i + 1, 1.45, -0.04),
            oxygen(i + 1, 1.32, 0.12),
            oxygen(i, 1.32, 0.12),
        );
        dark.quad(
            oxygen(i, 1.32, 0.12),
            oxygen(i + 1, 1.32, 0.12),
            oxygen(i + 1, 1.08, 0.06),
            oxygen(i, 1.08, 0.06),
        );
    }
    emit(out, "pitot-probe", probes, 0xcac6bc, 0.36, 0.52);
    emit(out, "aoa-vane", vane, 0xb8bebf, 0.36, 0.61);
    emit(out, "static-port", static_port, 0xacb1ad, 0.38, 0.52);
    emit(out, "wipers", wipers, 0x313b40, 0.5, 0.29);
}
fn tail(out: &mut Vec<Part>, dark: &mut Builder, strobe: &mut Builder) {
    let mut nozzle = Builder::new();
    let lower = roof(1420., -1.);
    let upper = roof(1420., 1.);
    nozzle.loft_x(
        &[
            [1420., (lower + upper) / 2., 0., (upper - lower) / 2., 7.913],
            [1424.8, 873.3, 0., 6.9, 6.2],
            [1429., 873.9, 0., 5.75, 5.6],
        ],
        40,
        false,
    );
    let ring = |x, y, ry: f64, rz: f64, i: usize| {
        let (s, c) = (i as f64 * TAU / 40.).sin_cos();
        [x, y + ry * c, rz * s]
    };
    for i in 0..40 {
        let a = |j| ring(1429., 873.9, 5.75, 5.6, j);
        let b = |j| ring(1428.82, 873.9, 5.34, 5.19, j);
        let c = |j| ring(1424., 873.2, 5.67, 5.4, j);
        let d = |j| ring(1410., 871.3, 6., 5.7, j);
        nozzle.quad(a(i), a(i + 1), b(i + 1), b(i));
        dark.quad(b(i), b(i + 1), c(i + 1), c(i));
        dark.quad(c(i), c(i + 1), d(i + 1), d(i));
        dark.triangle(d(i), d(i + 1), [1402., 872.3, 0.]);
    }
    emit(out, "apu-exhaust", nozzle, 0x838788, 0.41, 0.68);
    strobe.ellipsoid([1421., 883.4, 0.], [2.8, 1.28, 1.85], 12);
    let mut skid = Builder::new();
    let mut flag = Builder::new();
    let sections = [
        [-20., 0.45, 1.1],
        [-16., 2., 2.2],
        [-8., 4.6, 3.5],
        [4., 7.6, 3.85],
        [15., 8.8, 3.5],
        [21., 8., 3.],
    ];
    skid.loft_x(
        &sections.map(|[d, k, w]| {
            [
                1186. + d,
                roof(1186. + d, -1.) + 0.6 - k / 2.,
                0.,
                k / 2.,
                w,
            ]
        }),
        18,
        true,
    );
    let heel = roof(1204., -1.) - 6.7;
    dark.loft_x(
        &[
            [-8., 0.45, 0.6],
            [-1., 1.4, 1.9],
            [13., 3.2, 3.],
            [22., 3.9, 3.35],
            [24., 2.5, 2.95],
            [24.7, 0.2, 0.15],
        ]
        .map(|[d, k, w]| [1186. + d, heel + (d - 18.) * 0.15 - k / 2., 0., k / 2., w]),
        16,
        true,
    );
    flag.cuboid([1207.17, roof(1207., -1.) - 4.82, 0.], [0.27, 1.35, 4.12]);
    emit(out, "tail-skid", skid, 0xc3c6c4, 0.45, 0.42);
    emit(out, "tail-skid/indicator", flag, 0x3d9c60, 0.37, 0.17);
}
fn wick(b: &mut Builder, p: Point, axis: Point) {
    let q = |k| add(p, scale(unit(axis), k));
    b.frustum(q(-1.75), q(1.2), 0.42, 0.34, 8);
    b.frustum(q(1.2), q(8.75), 0.17, 0.085, 8);
    b.frustum(q(8.75), q(9.35), 0.14, 0.135, 8);
}
fn wing(out: &mut Vec<Part>, dark: &mut Builder, strobe: &mut Builder) {
    let mut missing = Builder::new();
    let mut socket = Builder::new();
    let mut landing = Builder::new();
    let mut finpit = Builder::new();
    for s in [-1., 1.] {
        let q = |z, t| {
            station(scale(
                add(wing_point(z, t, s, true), wing_point(z, t, s, false)),
                0.5,
            ))
        };
        let axis = [1., 0.018, 0.085 * s];
        for z in [617., 659.] {
            let p = q(z, 0.992);
            if s < 0. && z == 659. {
                wick(&mut missing, p, axis);
                socket.frustum(
                    add(p, scale(axis, -2.3)),
                    add(p, scale(axis, 0.78)),
                    0.56,
                    0.39,
                    10,
                );
            } else {
                wick(dark, p, axis);
            }
        }
        let mut lamp = Builder::new();
        let a = q(661., 0.007);
        let b = q(668., 0.007);
        let along = unit(sub(b, a));
        let outboard = unit([-along[2].abs(), 0., s * along[0]]);
        let o = add(scale(add(a, b), 0.5), scale(outboard, 0.65));
        ellipse(dark, o, along, [9.1, 1.65, 1.85]);
        let lamps = add(o, scale(outboard, 1.47));
        ellipse(
            &mut lamp,
            add(lamps, scale(along, -3.05)),
            along,
            [3.2, 1.1, 1.14],
        );
        ellipse(
            strobe,
            add(lamps, scale(along, 3.5)),
            along,
            [1.85, 0.92, 0.9],
        );
        if s > 0. {
            emit(out, "nav-light/red", lamp, 0xdc3430, 0.22, 0.07);
        } else {
            emit(out, "nav-light/green", lamp, 0x20b76e, 0.22, 0.07);
        }
        // The bay replaces the rolled leading edge over the lens aperture.
        // Its two optical units sit behind the lip, inside the airfoil.
        let jamb = |z| {
            let [a, b] = [false, true].map(|top| station(surfaces::leading(z, 0., s, top)));
            let x = q(z, 0.)[0] + 12.;
            [a, [x, a[1], a[2]], [x, b[1], b[2]], b]
        };
        for (a, b, rows) in surfaces::LAMP {
            let mut prev = jamb(a);
            for i in 1..=rows {
                let next = jamb(mix_station(a, b, i as f64 / rows as f64));
                let (p, q) = if s > 0. { (prev, next) } else { (next, prev) };
                for k in 0..3 {
                    dark.quad(p[k], q[k], q[k + 1], p[k + 1]);
                }
                prev = next;
            }
        }
        for (z, r) in [(87.58, 2.45), (95.1, 3.5)] {
            let [_, a, b, _] = jamb(z);
            let base = scale(add(a, b), 0.5);
            let lens = add(base, [-3.5, 0., 0.]);
            dark.cylinder(add(base, [2.7, 0., 0.]), lens, r, 20);
            landing.ellipsoid(lens, [0.7, r * 0.9, r * 0.9], 20);
        }
        let [_, le, te] = sample(FIN, 949.).unwrap();
        let x = mix_station(le, te, 0.173);
        let z = sample(FINPLAN, x).unwrap()[1];
        let p = [x, 949., s * z];
        let shoulder = add(p, [-0.7, 0.25, s * 3.6]);
        let nose = add(shoulder, [-6.8, 0.15, s * 0.67]);
        finpit.frustum(
            add(p, [0., 0., s * (-1.9)]),
            add(p, [0., 0., s * 0.32]),
            1.65,
            1.45,
            16,
        );
        finpit.frustum(p, shoulder, 1.1, 0.67, 14);
        finpit.frustum(shoulder, nose, 0.61, 0.29, 14);
        dark.ellipsoid(nose, [0.054, 0.17, 0.17], 8);
    }
    emit(out, "landing-light", landing, 0xe8f3f4, 0.17, 0.14);
    emit(out, "static-wick", missing, 0x333936, 0.58, 0.30);
    emit(out, "static-wick/socket", socket, 0x707571, 0.49, 0.51);
    emit(out, "fin-pitot", finpit, 0xa5aaa8, 0.36, 0.59);
}
fn mix_station(a: f64, b: f64, t: f64) -> f64 {
    a + t * (b - a)
}
pub fn build() -> Vec<Part> {
    fittings(Builder::new())
}
pub(super) fn fittings(mut dark: Builder) -> Vec<Part> {
    let mut out = vec![];
    let mut strobe = Builder::new();
    let mut beacon = Builder::new();
    nose(&mut out, &mut dark);
    tail(&mut out, &mut dark, &mut strobe);
    wing(&mut out, &mut dark, &mut strobe);
    let mut dorsal = Builder::new();
    let mut ventral = Builder::new();
    blade(&mut dorsal, &mut dark, 242., 1., 17., 11., 0.);
    blade(&mut dorsal, &mut dark, 928., 1., 8.6, 3.9, 0.);
    for (x, z, l, h) in [
        (380., 0., 16., 10.2),
        (950., 0., 16., 10.2),
        (310., 0., 5.2, 3.45),
        (880., -1.6, 5.2, 3.45),
        (437., 2.1, 7.5, 4.9),
        (1019., 0., 7.5, 4.9),
    ] {
        blade(&mut ventral, &mut dark, x, -1., l, h, z);
    }
    for (x, s, w, d, h) in [
        (210., 1., 5., 3.25, 1.),
        (322., 1., 7.5, 6., 0.91),
        (328., -1., 5.6, 3.9, 0.18),
        (353., -1., 5.6, 3.9, 0.18),
        (913., -1., 8.6, 2.9, 0.28),
    ] {
        let q = |dx, z, y| [x + dx, roof(x + dx, s) + s * y, z];
        sweep(
            if s > 0. { &mut dorsal } else { &mut ventral },
            &[
                [0., -0.25, w, d],
                [0., h * 0.6, w, d],
                [0., h, 0.85 * w, 0.85 * d],
            ],
            q,
            -s,
        );
    }
    for (x, z) in [(177., 14.), (1152., -15.)] {
        // Follow the belly section at the actual lateral offset of the mast.
        let [_, lo, hi, w] = sample(BODY, x).unwrap();
        let y = lo + (hi - lo) * 0.5 * (1. - (1. - z * z / (w * w)).sqrt());
        let q = |dx, dz, h| [x + dx, y - h, z + dz];
        let base = ventral.mesh.positions.len();
        sweep(
            &mut ventral,
            &[
                [0., -1., 4.75, 1.45],
                [0., 0.44, 4., 1.23],
                [0.35, 2., 3.8, 1.16],
                [1.1, 3.55, 3.4675, 1.0585],
                [1.92, 5.2, 2.85, 0.87],
                [2.67, 6.9, 2.47, 0.754],
                [3.7, 8.5, 2.09, 0.64],
            ],
            q,
            1.,
        );
        // Each loft band is made of sixteen independent quads. The bright
        // stencil follows the facet planes on the middle red band.
        for i in [1, 3, 5] {
            let start = base + 64 * i;
            ventral.mesh.uvs[start..start + 64].fill([-5., 0.]);
        }
        for side in [-1., 1.] {
            let pt = |u: f64, v: f64| {
                let t = (1.1 - v) / 1.65;
                let w = mix_station(0.73, 0.60, t);
                let dz =
                    w * 1.45 - u.abs() * (1. - (PI / 8.).cos()) * 1.45 / ((PI / 8.).sin() * 4.75);
                q(
                    mix_station(1.1, 1.92, t) + u * side,
                    side * (dz + 0.018),
                    4.65 - v,
                )
            };
            for (u, v, w, h) in [
                (-0.91, 0., 0.09, 0.73),
                (-0.51, 0., 0.09, 0.73),
                (-0.71, 0., 0.4, 0.09),
                (-0.17, 0., 0.09, 0.73),
                (0.17, 0., 0.09, 0.73),
                (0., 0.32, 0.34, 0.09),
                (0., -0.32, 0.34, 0.09),
                (0.69, 0.32, 0.52, 0.09),
                (0.69, -0.01, 0.09, 0.7),
            ] {
                let (a, b) = (w * 0.5, h * 0.5);
                ventral.quad(
                    pt(u - a, v - b),
                    pt(u + a, v - b),
                    pt(u + a, v + b),
                    pt(u - a, v + b),
                );
            }
        }
        sweep(
            &mut dark,
            &[[3.7, 8.49, 2.08, 0.63], [3.7, 8.62, 1.52, 0.46]],
            q,
            1.,
        );
    }
    for s in [-1., 1.] {
        for (x, y) in [(1272., 916.), (1288., 940.)] {
            let q = |u, v, d| {
                let [_, le, te] = sample(FIN, y + v).unwrap();
                let p = station(surfaces::fin(y + v, (x + u - le) / (te - le), s));
                add(p, [0., 0., s * d])
            };
            let path = [
                [-5., -3.],
                [-4., -4.],
                [4., -4.],
                [5., -3.],
                [5., 3.],
                [4., 4.],
                [-4., 4.],
                [-5., 3.],
                [-5., -3.],
            ]
            .map(|[u, v]| q(u, v, 0.04));
            dark.tube(&path, 0.14, 6);
            for dx in [-4., 4.] {
                dark.cylinder(q(dx, -2.8, 0.), q(dx, -2.8, 0.17), 0.22, 8);
            }
        }
    }
    dorsal.ellipsoid([190., roof(190., 1.) + 0.2, 0.], [5.1, 0.96, 3.25], 12);
    for (x, s) in [(484., 1.), (695., -1.)] {
        let y = super::well_fairing(x, roof(x, s), 0.);
        dark.ellipsoid([x, y, 0.], [4.2, 0.57, 3.15], 12);
        beacon.ellipsoid([x, y + s * 0.44, 0.], [3.65, 1.83, 2.65], 16);
    }
    emit(&mut out, "crown-antennas", dorsal, 0xe5e4df, 0.37, 0.13);
    emit(&mut out, "belly-antennas", ventral, 0xe5e4df, 0.37, 0.13);
    emit(&mut out, "beacon", beacon, 0xdc3430, 0.22, 0.08);
    emit(&mut out, "strobe", strobe, 0xfff5e2, 0.22, 0.08);
    emit(&mut out, "external-trim", dark, 0x3d4143, 0.67, 0.09);
    out
}
#[test]
fn inventory() {
    let parts = build();
    let n = parts
        .iter()
        .map(|p| p.mesh.indices.len() / 3)
        .sum::<usize>();
    assert!(n <= 50_000 && parts.len() <= 18, "{n}");
    println!("{n} exterior triangles");
    for p in &parts {
        p.mesh.validate().unwrap()
    }
    let ports = parts.iter().find(|p| p.id == "external-trim").unwrap();
    for (x, y, s) in [
        (70., 790., 1.),
        (70., 790., -1.),
        (203.3, 818.8, 1.),
        (203.3, 818.8, -1.),
        (1167.2, 791., -1.),
    ] {
        let q = mount(x, y, s);
        for dx in [-0.23, 0.23] {
            for dy in [-0.68, 0., 0.68] {
                let hole = world(q(dx, dy, 0.205));
                assert!(ports
                    .mesh
                    .positions
                    .iter()
                    .any(|p| geometry::length(sub(hole, p.map(f64::from))) < 0.14 * INCH));
            }
        }
    }
    let probes = parts.iter().find(|p| p.id == "pitot-probe").unwrap();
    for (y, s) in [(823.63, 1.), (823.63, -1.), (811.63, -1.)] {
        let tip = world(mount(-6., y, s)(-4.9, 0., 5.18));
        assert!(probes
            .mesh
            .positions
            .iter()
            .any(|p| geometry::length(sub(tip, p.map(f64::from))) < 0.006));
    }
}
