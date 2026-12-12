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
fn blade(b: &mut Builder, dark: &mut Builder, x: f64, s: f64, l: f64, h: f64) {
    let o = roof(x, s);
    let t = (roof(x + 1., s) - roof(x - 1., s)) / 2.;
    let local = |dx: f64, z: f64, y: f64| [x + dx - s * y * t, o + t * dx + s * y, z];
    dark.ellipsoid(local(0., 0., 0.06), [l * 0.54, 0.46, 1.75], 12);
    b.ellipsoid(local(0., 0., 0.35), [l * 0.53, 0.69, 1.67], 12);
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
        super::flightdeck::wiper(&mut wipers, s);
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
        // Lens and surround aligned to the leading edge, inboard of the Krueger.
        let a = q(84., 0.);
        let b = q(97., 0.);
        let axis = unit(sub(b, a));
        let front = unit([-axis[2].abs(), 0., s * axis[0]]);
        let mid = scale(add(a, b), 0.5);
        ellipse(dark, mid, axis, [8.4, 3.8, 1.25]);
        ellipse(
            &mut landing,
            add(mid, scale(front, 0.55)),
            axis,
            [3.26, 3.35, 1.17],
        );
        ellipse(
            &mut landing,
            add(mid, scale(front, 0.87)),
            axis,
            [2.72, 2.69, 1.21],
        );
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
    let mut out = vec![];
    let mut dark = Builder::new();
    let mut strobe = Builder::new();
    let mut beacon = Builder::new();
    nose(&mut out, &mut dark);
    tail(&mut out, &mut dark, &mut strobe);
    wing(&mut out, &mut dark, &mut strobe);
    let mut dorsal = Builder::new();
    let mut ventral = Builder::new();
    blade(&mut dorsal, &mut dark, 242., 1., 17., 11.);
    blade(&mut ventral, &mut dark, 380., -1., 16., 10.2);
    blade(&mut ventral, &mut dark, 950., -1., 16., 10.2);
    dorsal.ellipsoid([190., roof(190., 1.) + 0.2, 0.], [5.1, 0.96, 3.25], 12);
    for (x, s) in [(484., 1.), (695., -1.)] {
        let y = roof(x, s);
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
    assert!(n <= 50_000 && parts.len() <= 18);
    for p in &parts {
        p.mesh.validate().unwrap()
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
