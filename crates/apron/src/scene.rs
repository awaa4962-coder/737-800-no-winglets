use super::*;
pub(super) struct Station {
    lids: [usize; 4],
    cones: usize,
    dolly: usize,
    warning: usize,
    tanks: [usize; 3],
    lamps: [usize; 3],
    flood: usize,
}
fn emit(parts: &mut Vec<Part>, id: &str, b: Builder, rgb: u32) -> usize {
    let k = parts.len();
    parts.push(Part::new(format!("apron/{id}"), b.finish(), rgb));
    k
}
fn outline(p: Point, w: f64, h: f64, circle: bool) -> Vec<Point> {
    if circle {
        (0..32)
            .map(|i| {
                let a = TAU * i as f64 / 32.;
                add(p, [w * 0.5 * a.cos(), 0., h * 0.5 * a.sin()])
            })
            .collect()
    } else {
        [[-1., -1.], [1., -1.], [1., 1.], [-1., 1.]]
            .map(|[x, z]| add(p, [x * w * 0.5, 0., z * h * 0.5]))
            .to_vec()
    }
}
fn stripe(b: &mut Builder, [x, z]: [f64; 2], [u, v]: [f64; 2], width: f64, y: f64) {
    let w = scale(unit([v - z, 0., x - u]), width * 0.5);
    b.quad(
        add([x, y, z], w),
        sub([x, y, z], w),
        sub([u, y, v], w),
        add([u, y, v], w),
    )
}
fn glyph(b: &mut Builder, origin: Point, mask: u8, w: f64, h: f64, stroke: f64) {
    for (j, [[x, y], [u, v]]) in [
        [[0., 0.], [1., 0.]],
        [[1., 0.], [1., 1.]],
        [[1., 1.], [1., 2.]],
        [[0., 2.], [1., 2.]],
        [[0., 1.], [0., 2.]],
        [[0., 0.], [0., 1.]],
        [[0., 1.], [1., 1.]],
    ]
    .into_iter()
    .enumerate()
    {
        if mask & (1 << j) != 0 {
            stripe(
                b,
                [origin[0] + x * w, origin[2] + y * h],
                [origin[0] + w * u, origin[2] + v * h],
                stroke,
                origin[1],
            );
        }
    }
}
impl Station {
    pub(super) fn build(parts: &mut Vec<Part>, ports: &Ports) -> Self {
        let mut slabs = Builder::new();
        let mut seams = Builder::new();
        let mut white = Builder::new();
        let mut yellow = Builder::new();
        let mut red = Builder::new();
        let mut wells = Builder::new();
        let mut sockets = Builder::new();
        let mut holes = vec![];
        let mut lids = [0; 4];
        for i in 0..5 {
            let p = if i == 4 {
                [-3.32, 0., -15.6]
            } else {
                ports.pit[i]
            };
            let [w, h] = [
                [0.8, 0.65],
                [1.06, 0.89],
                [0.68, 0.56],
                [0.70, 0.70],
                [0.70, 0.70],
            ][i];
            let points = outline(p, w, h, i >= 3);
            let mut top = Builder::new();
            let mut ring = Builder::new();
            let mut marker = Builder::new();
            let outer = outline(p, w + 0.20, h + 0.20, false);
            for (k, &a) in points.iter().enumerate() {
                let b = points[(k + 1) % points.len()];
                let down = |v| add(v, [0., -0.46, 0.]);
                wells.quad(a, b, down(b), down(a));
                wells.triangle(down(p), down(b), down(a));
                ring.cylinder(a, b, 0.017, 6);
                let lid = |v| {
                    let q = mix(p, v, 0.97);
                    [q[0], 0.012, q[2]]
                };
                top.triangle(lid(p), lid(b), lid(a));
                top.triangle(a, b, p);
                top.quad(a, lid(a), lid(b), b);
            }
            for j in 0..4 {
                let [x, _, z] = outer[j];
                let [u, _, v] = outer[(j + 1) % 4];
                stripe(&mut marker, [x, z], [u, v], 0.065, 0.006)
            }
            for j in -3..=3 {
                let x = p[0] + j as f64 * w * 0.11;
                let span = if i < 3 {
                    0.82
                } else {
                    0.81 * (1. - (j as f64 * 0.22).powi(2)).sqrt()
                };
                top.cuboid([x, 0.016, p[2]], [0.012, 0.008, h * span]);
            }
            sockets.cylinder(add(p, [0., -0.46, 0.]), add(p, [0., -0.18, 0.]), 0.11, 14);
            emit(
                parts,
                &format!("mark-{i}"),
                marker,
                [0xe5b632, 0x32989a, 0x51afd5, 0xd64439, 0xd64439][i],
            );
            emit(parts, &format!("rim-{i}"), ring, 0xcbd3d5);
            let k = emit(parts, &format!("lid-{i}"), top, 0x788487);
            if i < 4 {
                lids[i] = k
            }
            holes.push(points);
        }
        let bounds = [
            [-68., 0., -68.],
            [-68., 0., 68.],
            [68., 0., 68.],
            [68., 0., -68.],
        ];
        slabs
            .polygon(
                &bounds,
                &holes.iter().map(|v| v.as_slice()).collect::<Vec<_>>(),
            )
            .expect("pit apertures");
        for j in -11..=11 {
            let z = 6. * j as f64 + 2.3;
            for k in -11..=11 {
                let x = 6. * k as f64;
                if ports
                    .pit
                    .iter()
                    .any(|[a, _, b]| (x - a).abs() < 3.6 && (z - b).abs() < 3.6)
                {
                    continue;
                }
                for dx in [false, true] {
                    let (u, v) = if dx {
                        (x + 3., z - 3.)
                    } else {
                        (x - 3., z + 3.)
                    };
                    stripe(&mut seams, [x - 3., z - 3.], [u, v], 0.022, 0.001);
                }
            }
        }
        stripe(&mut yellow, [-31., 0.], [21., 0.], 0.16, 0.003);
        stripe(&mut yellow, [-13.49, -2.7], [-13.49, 2.7], 0.16, 0.003);
        for (i, m) in [0x5b, 0x3f, 0x7f].into_iter().enumerate() {
            glyph(
                &mut yellow,
                [-22., 0.004, -5.2 + i as f64 * 1.7],
                m,
                1.05,
                0.63,
                0.15,
            );
        }
        for (i, m) in [0x7c, 0x07, 0x4f, 0x7f].into_iter().enumerate() {
            glyph(
                &mut yellow,
                [-14.88 + i as f64 * 0.56, 0.004, 2.94],
                m,
                0.38,
                0.28,
                0.07,
            );
        }
        let clear = [
            [-20., -5.],
            [-8., -19.],
            [7., -19.],
            [20.5, -8.],
            [20.5, 8.],
            [7., 19.],
            [-8., 19.],
            [-20., 5.],
            [-20., -5.],
        ];
        for v in clear.windows(2) {
            stripe(&mut white, v[0], v[1], 0.27, 0.004);
            stripe(&mut red, v[0], v[1], 0.15, 0.005);
        }
        for (x, z) in [(-23.6, 17.), (-20.6, -16.5), (10., -21.5)] {
            for s in [-1., 1.] {
                stripe(
                    &mut white,
                    [x - 4., z + s * 1.7],
                    [x + 4., z + s * 1.7],
                    0.1,
                    0.004,
                );
                stripe(
                    &mut white,
                    [x + s * 4., z - 1.7],
                    [x + s * 4., z + 1.7],
                    0.1,
                    0.004,
                );
            }
            for k in -3..=3 {
                stripe(
                    &mut white,
                    [x + k as f64 - 0.8, z - 1.65],
                    [x + k as f64 + 0.8, z + 1.65],
                    0.075,
                    0.004,
                );
            }
        }
        emit(parts, "concrete", slabs, 0x9fa19d);
        emit(parts, "seams", seams, 0x737876);
        emit(parts, "yellow", yellow, 0xf1bd31);
        emit(parts, "ecl", red, 0xd13b32);
        emit(parts, "parking", white, 0xe5e6e1);
        emit(parts, "wells", wells, 0x343b40);
        emit(parts, "sockets", sockets, 0x7a8587);
        let mut frames = Builder::new();
        let mut glass = Builder::new();
        let mut lights = Builder::new();
        let mut pools = Builder::new();
        glass.cuboid([-44., 6., 0.], [10., 12., 112.]);
        frames.cuboid([-43., 12., 0.], [15., 0.65, 114.]);
        for j in -18..=18 {
            frames.cuboid([-38.9, 6., j as f64 * 3.], [0.3, 12., 0.15]);
        }
        for j in 0..=5 {
            frames.cuboid([-38.9, j as f64 * 2.35, 0.], [0.32, 0.16, 112.]);
        }
        for (x, z) in [(-30., -52.), (-30., 52.), (29., -52.), (29., 52.)] {
            frames.frustum([x, 0., z], [x, 19., z], 0.34, 0.15, 10);
            for j in -2..=2 {
                lights.cuboid([x + j as f64 * 0.79, 19., z], [0.72, 0.66, 0.45]);
            }
            for j in 0..32 {
                let q = |j: f64| {
                    [
                        x * 0.54 + 13. * (TAU * j / 32.).cos(),
                        0.009,
                        z * 0.32 + 13. * (TAU * j / 32.).sin(),
                    ]
                };
                pools.triangle([x * 0.54, 0.009, z * 0.32], q(j as f64 + 1.), q(j as f64));
            }
        }
        emit(parts, "terminal", glass, 0x42616a);
        emit(parts, "terminal-frame", frames, 0xb6bbb9);
        emit(parts, "mast-lamps", lights, 0xffffdf);
        let flood = emit(parts, "flood", pools, 0xffedb9);
        let mut c = Builder::new();
        let mut stripes = Builder::new();
        for [x, z] in [
            [-4.65, -9.08],
            [2.15, -10.28],
            [3.7, -17.96],
            [6.05, -17.97],
        ] {
            c.cuboid([x, 0.025, z], [0.38, 0.05, 0.38]);
            c.frustum([x, 0.05, z], [x, 0.63, z], 0.15, 0.028, 14);
            for y in [0.22, 0.39] {
                let r = 0.155 - (y - 0.05) * 0.21;
                stripes.frustum([x, y, z], [x, y + 0.081, z], r, r - 0.016, 14);
            }
        }
        let cones = emit(parts, "cones", c, 0xe04b19);
        emit(parts, "cone-reflectors", stripes, 0xeff0e7);
        let mut carrier = Builder::new();
        carrier.cuboid([0., 0.085, 0.], [0.45, 0.07, 0.29]);
        for x in [-0.13, 0.13] {
            carrier.cylinder([x, 0.06, -0.18], [x, 0.06, 0.18], 0.06, 10);
        }
        let dolly = emit(parts, "roller", carrier, GOLD);
        let mut ex = Builder::new();
        ex.cuboid([1.91, 0.33, -9.1], [0.038, 0.66, 0.43]);
        let warning = emit(parts, "ex", ex, GOLD);
        let tanks = std::array::from_fn(|i| {
            let mut b = Builder::new();
            if i == 1 {
                b.cuboid([-0.38, 0.22, 0.], [3.3, 0.44, 3.63]);
            } else {
                let s = if i == 0 { 1. } else { -1. };
                for j in 0..16 {
                    let z = 94. + j as f64 * 26.;
                    let a = airframe::wing_point(z, 0.26, s, false);
                    let b0 = airframe::wing_point(z, 0.7, s, false);
                    let h = airframe::wing_point(z, 0.5, s, true)[1]
                        - airframe::wing_point(z, 0.5, s, false)[1];
                    b.cuboid(
                        [(a[0] + b0[0]) * 0.5, h * 0.42, a[2]],
                        [(b0[0] - a[0]).abs(), h * 0.84, 0.66],
                    );
                }
            }
            emit(parts, &format!("tank-{i}"), b, 0xf6bb37)
        });
        let lamps = std::array::from_fn(|i| {
            let mut b = Builder::new();
            let p = service::panel::pilot(i);
            b.sphere(p, 0.009, 10);
            emit(parts, &format!("valve-{i}"), b, 0x25bdff)
        });
        Self {
            lids,
            cones,
            dolly,
            warning,
            tanks,
            lamps,
            flood,
        }
    }
}
const GOLD: u32 = 0xf3b82a;
pub(super) fn present(a: &mut Apron) {
    let s = &a.station;
    for (i, k) in s.lids.into_iter().enumerate() {
        let p = add(
            a.ports.pit[i],
            [
                [-0.4, 0.0, 0.0],
                [-0.53, 0.0, 0.0],
                [0.34, 0.0, 0.0],
                [-0.35, 0.0, 0.0],
            ][i],
        );
        a.parts[k].model = airframe::pivot(
            p,
            [0., 0., 1.],
            if i == 2 {
                -1.8 * ease(a.lids[i])
            } else {
                1.8 * ease(a.lids[i])
            },
            [0.; 3],
        );
    }
    let show = |yes| if yes { 1. } else { 0. };
    for k in [s.cones, s.cones + 1] {
        a.parts[k].opacity = show(a.vehicles[0].docked())
    }
    a.parts[s.flood].opacity = if a.dusk { 0.19 } else { 0. };
    a.parts[s.dolly].opacity = show(a.lines[4].occupied());
    let [x, _, z] = a.lines[4].points[37];
    a.parts[s.dolly].model = translation([x, 0., z]);
    a.parts[s.warning].opacity = show(a.connected(3));
    for i in 0..3 {
        let level = a.levels[i] / CAPS[i];
        let k = s.tanks[i];
        let y = if i == 1 {
            1.06
        } else {
            airframe::wing_point(178., 0.5, 1., false)[1]
        };
        a.parts[k].model = translation([0., y, 0.]);
        a.parts[k].model[5] = level.max(0.0001) as f32;
        a.parts[k].opacity = if a.xray && level > 0. { 0.61 } else { 0. };
        a.parts[s.lamps[i]].opacity = show(a.connected(5) && a.valves[i]);
    }
    for i in 0..6 {
        let l = &a.lines[i];
        a.parts[l.mesh + 1].opacity = show(a.ready(i) || l.occupied());
        a.parts[l.mesh + 2].opacity = show(a.ready(i) && !l.occupied() && a.mode == Demo::Manual);
    }
}
