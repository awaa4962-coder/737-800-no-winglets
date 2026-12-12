use super::*;
use contracts::{MeshData, INCH};

type Row = [[f64; 2]; 2];
fn rows(side: i32) -> Vec<Row> {
    if side == 0 {
        return [
            [24., 8.],
            [26., 10.7],
            [32., 12.5],
            [62., 14.1],
            [93., 15.2],
            [104., 15.2],
            [108., 12.4],
        ]
        .map(|[x, w]| [[x, -w], [x, w]])
        .to_vec();
    }
    let make = |z: f64, a: f64, b: f64| [[a, z * side as f64], [b, z * side as f64]];
    let mut v: Vec<_> = (0..=26)
        .map(|i| {
            let a = -FRAC_PI_2 + (0.83_f64.asin() + FRAC_PI_2) * i as f64 / 26.;
            let w = (24.6 * a.cos()).max(0.28);
            make(32.6 + 25.4 * a.sin(), 704. - w, 704. + w)
        })
        .collect();
    for [z, l, r] in [
        [59., 691.6, 718.2],
        [69., 688.6, 717.5],
        [87., 683., 715.6],
        [106., 679., 715.],
        [125., 677.5, 711.],
        [131., 681., 708.],
    ] {
        v.push(make(z, l, r));
    }
    v
}
fn clip(mesh: &mut MeshData, polygon: Vec<u32>, strip: [[f64; 2]; 4], out: &mut Vec<Vec<u32>>) {
    let mut poly = polygon;
    let mut pieces = Vec::new();
    let mut crossing = Vec::new();
    let mut sides = Vec::new();
    for i in 0..4 {
        let [x, z] = strip[i];
        let [x2, z2] = strip[(i + 1) % 4];
        let dist = |id: u32| {
            let p = mesh.positions[id as usize];
            (x2 - x) * (p[2] as f64 - z) - (z2 - z) * (p[0] as f64 - x)
        };
        sides.clear();
        sides.extend(poly.iter().map(|&k| dist(k)));
        if sides.iter().all(|&d| d <= 1e-10) {
            pieces.push(poly);
            out.extend(pieces);
            return;
        }
        if sides.iter().all(|&d| d >= -1e-10) {
            continue;
        }
        crossing.clear();
        let mut outside = vec![];
        for j in 0..poly.len() {
            let k = (j + 1) % poly.len();
            let a = poly[j];
            let b = poly[k];
            let d = sides[j];
            let e = sides[k];
            if d <= 1e-10 {
                outside.push(a)
            }
            if d >= -1e-10 {
                crossing.push(a)
            }
            if d * e < 0. && d.abs() > 1e-10 && e.abs() > 1e-10 {
                let t = (d / (d - e)) as f32;
                let idx = mesh.positions.len() as u32;
                let lerp = |l: f32, r: f32| l + (r - l) * t;
                let (a, b) = (a as usize, b as usize);
                mesh.positions
                    .push([0, 1, 2].map(|l| lerp(mesh.positions[a][l], mesh.positions[b][l])));
                mesh.normals
                    .push([0, 1, 2].map(|l| lerp(mesh.normals[a][l], mesh.normals[b][l])));
                mesh.uvs
                    .push([0, 1].map(|l| lerp(mesh.uvs[a][l], mesh.uvs[b][l])));
                outside.push(idx);
                crossing.push(idx)
            }
        }
        if outside.len() >= 3 {
            pieces.push(outside)
        }
        std::mem::swap(&mut poly, &mut crossing);
        if poly.len() < 3 {
            break;
        }
    }
    out.extend(pieces);
}
/// Cut station-defined bay strips from the lower fuselage or wing roots.
/// Only intersected triangles are split. All original UVs and normals survive.
pub fn cut_wells(mesh: &mut MeshData, lower_only: bool) {
    let mut strips = Vec::new();
    for side in [0, -1, 1] {
        for pair in rows(side).windows(2) {
            let mut q = [pair[0][0], pair[0][1], pair[1][1], pair[1][0]]
                .map(|[x, z]| [(x - 708.5) * INCH, z * INCH]);
            if side <= 0 {
                q.reverse();
            }
            let lo = [0, 1].map(|i| q.iter().map(|p| p[i]).fold(f64::INFINITY, f64::min) as f32);
            let hi =
                [0, 1].map(|i| q.iter().map(|p| p[i]).fold(f64::NEG_INFINITY, f64::max) as f32);
            strips.push((q, lo, hi));
        }
    }
    let old = std::mem::take(&mut mesh.indices);
    mesh.indices.reserve(old.len());
    for &tri in old.as_chunks::<3>().0 {
        let [a, b, c] = tri.map(|i| mesh.positions[i as usize]);
        let lo = [0, 2].map(|i| a[i].min(b[i]).min(c[i]));
        let hi = [0, 2].map(|i| a[i].max(b[i]).max(c[i]));
        if (lower_only && a[1].min(b[1]).min(c[1]) > 2.6)
            || hi[0] < -17.4
            || lo[0] > 0.6
            || (lo[0] > -15.23 && hi[0] < -0.81)
        {
            mesh.indices.extend(tri);
            continue;
        }
        let mut pieces = vec![tri.to_vec()];
        let mut output = Vec::new();
        for &(q, bmin, bmax) in &strips {
            if (0..2).any(|k| hi[k] <= bmin[k] || lo[k] >= bmax[k]) {
                continue;
            }
            for p in pieces.drain(..) {
                clip(mesh, p, q, &mut output);
            }
            std::mem::swap(&mut pieces, &mut output);
            if pieces.is_empty() {
                break;
            }
        }
        for p in pieces {
            for i in 1..p.len() - 1 {
                mesh.indices.extend([p[0], p[i], p[i + 1]]);
            }
        }
    }
}
fn floor(x: f64, z: f64) -> f64 {
    if x < 120. {
        let [_, lo, hi, r] = geometry::sample(
            &[
                [24., 759.687, 871.781, 43.328],
                [32., 757.841, 875.208, 45.569],
                [80., 751.229, 889.828, 57.333],
                [100., 750.03, 893.936, 61.403],
                [108., 749.675, 895.305, 62.894],
            ],
            x,
        )
        .unwrap();
        return lo + (hi - lo) * 0.5 * (1. - (1. - (z / r).powi(2)).sqrt());
    }
    748.5 + 79. * (1. - (1. - (z.abs() / 77.5).min(0.80).powi(2)).sqrt())
}
pub fn liners(out: &mut Vec<Part>) {
    let mut shell = Builder::new();
    let mut ribs = Builder::new();
    let mut pipes = Builder::new();
    let mut cables = Builder::new();
    let mut reservoirs = Builder::new();
    let mut extinguishers = Builder::new();
    let mut gauge = Builder::new();
    let mut control = Builder::new();
    for side in [0, -1, 1] {
        let v = rows(side);
        let rim: Vec<_> = v
            .iter()
            .map(|r| r[0])
            .chain(v.iter().rev().map(|r| r[1]))
            .collect();
        let roof = |[x, z]: [f64; 2]| {
            [
                x,
                if side == 0 {
                    787.8 + 0.028 * (x - 70.)
                } else {
                    793.5
                },
                z,
            ]
        };
        for j in 0..rim.len() {
            let ([x, z], [a, b]) = (rim[j], rim[(j + 1) % rim.len()]);
            let q = [x, floor(x, z), z];
            let t = [a, floor(a, b), b];
            let (u, w) = (roof([x, z]), roof([a, b]));
            if side > 0 {
                shell.quad(q, t, w, u);
            } else {
                shell.quad(q, u, w, t);
            }
            ribs.cylinder(q, t, 0.32, 6);
        }
        for p in v.windows(2) {
            let [a, b] = p[0].map(roof);
            let [c, d] = p[1].map(roof);
            if side > 0 {
                shell.quad(a, b, d, c);
            } else {
                shell.quad(a, c, d, b);
            }
        }
        if side == 0 {
            for x in [34., 50., 69., 87., 101.] {
                ribs.cuboid([x, 786.6, 0.], [1.1, 2., 23.]);
            }
            for dir in [-1., 1.] {
                for k in 0..3 {
                    let z = dir * (7.6 + k as f64 * 1.35);
                    pipes.tube(
                        &[
                            [31., 778., z * 0.81],
                            [42., 782., z],
                            [72., 782., z],
                            [86., 780., z],
                            [102., 776., z],
                        ],
                        0.24,
                        6,
                    );
                }
            }
            continue;
        }
        let s = side as f64;
        for [x, z, k] in if side > 0 {
            [[712., 29., 1.], [716., 46., 0.62]]
        } else {
            [[712., 37., 0.89], [690., 34., 0.56]]
        } {
            let y = 793.5 - 8.7 * k;
            let r = 4.6 * k;
            let builder = if side > 0 {
                &mut extinguishers
            } else {
                &mut reservoirs
            };
            let a = [x, y - 5. * k, s * z];
            let b = [x, y + 5. * k, s * z];
            builder.cylinder(a, b, r, 18);
            builder.sphere(a, r, 14);
            builder.sphere(b, r, 14);
            for dy in [-3.7, 3.7] {
                let oy = y + k * dy;
                pipes.cylinder([x, oy, s * z], [x, oy + 0.82 * k, s * z], r + 0.12 * k, 18);
            }
        }
        for x in [685., 723.] {
            for k in 0..3 {
                let y = 770. + k as f64 * 3.;
                let path = [
                    [704., y, 11. * s],
                    [x, y, 24. * s],
                    [x, y, 39. * s],
                    [704., y, 55. * s],
                    [704., y, 85. * s],
                ];
                if k == 2 {
                    cables.tube(&path, 0.37, 6)
                } else {
                    pipes.tube(&path, 0.29, 6)
                }
            }
        }
        control.cuboid([686., 780., s * 32.], [3.8, 6., 10.]);
        for z in [29., 32., 35.] {
            pipes.cylinder([687., 780., s * z], [690., 780., s * z], 0.58, 8);
        }
    }
    let a = [721., 767., -34.];
    gauge.cylinder(a, [721., 765., -34.], 2.1, 24);
    cables.cylinder([721., 764.98, -34.], [721., 764.8, -34.], 1.85, 20);
    for i in 0..24 {
        let (s, c) = (TAU * i as f64 / 24.).sin_cos();
        gauge.cylinder(
            [721. + s * 1.62, 764.74, -34. + c * 1.62],
            [721. + s * 1.3, 764.74, -34. + c * 1.3],
            0.054,
            5,
        );
    }
    gauge.cylinder([721., 764.69, -34.], [720.3, 764.69, -33.1], 0.074, 6);
    for (name, b, finish) in [
        ("wheel-well-liner", shell, (0x879377, 0.7, 0.12)),
        ("wheel-well-ribs", ribs, ALLOY),
        ("hydraulic-lines", pipes, CHROME),
        ("wheel-well-hoses", cables, DARK),
        ("gear-control", control, ALLOY),
        ("hydraulic-reservoir", reservoirs, CHROME),
        ("fire-bottle", extinguishers, (0xb14d45, 0.73, 0.32)),
        ("brake-accumulator", gauge, PAINT),
    ] {
        emit(out, name, b, [0.; 3], 1., finish)
    }
}

/// Resolve the actual lower hull triangles under the hinge. This includes
/// discretisation of the fuselage station curve, not only its analytic shape.
fn fitted_edge(tris: &[[Point; 3]], x: f64, z: f64) -> f64 {
    let mut y = f64::INFINITY;
    for &[a, b, c] in tris {
        let b = sub(b, a);
        let c = sub(c, a);
        let det = b[0] * c[2] - b[2] * c[0];
        if det.abs() < 1e-10 {
            continue;
        }
        let v = ((x - a[0]) * c[2] - (z - a[2]) * c[0]) / det;
        let w = ((z - a[2]) * b[0] - (x - a[0]) * b[2]) / det;
        if v >= -1e-6 && w >= -1e-6 && v + w <= 1.000001 {
            y = y.min(a[1] + v * b[1] + w * c[1]);
        }
    }
    if y.is_finite() {
        y
    } else {
        floor(x, z)
    }
}
pub fn nose_doors(body: &[Part], out: &mut Vec<Part>) {
    let faces: Vec<_> = body
        .iter()
        .filter(|p| p.id.starts_with("body/"))
        .flat_map(|p| {
            p.mesh
                .indices
                .as_chunks::<3>()
                .0
                .iter()
                .filter(|t| {
                    t.iter().any(|&i| {
                        let [x, y, z] = p.mesh.positions[i as usize];
                        (-17.6..-15.0).contains(&x) && y < 1.9 && z.abs() < 0.65
                    })
                })
                .map(|t| t.map(|i| contracts::station(p.mesh.positions[i as usize].map(f64::from))))
        })
        .collect();
    let boundaries: Vec<_> = rows(0).into_iter().map(|pair| pair[1]).collect();
    let lower = [
        [25., 29.],
        [28., 27.2],
        [33., 26.2],
        [62., 22.],
        [93., 18.8],
        [103., 18.7],
        [105., 20.],
    ];
    for (side, hand) in [(1., "l"), (-1., "r")] {
        let mut panel = Builder::new();
        let sections = [
            25., 26., 28., 32., 37., 44., 52., 62., 73., 84., 93., 100., 104., 105.,
        ]
        .map(|x| {
            let z = geometry::sample(&boundaries, x).unwrap()[1];
            let y = fitted_edge(&faces, x, side * (z + 0.12)) - 0.065;
            let l = NOSE.station[1] + geometry::sample(&lower, x).unwrap()[1];
            [
                [x, y, z],
                [x, l, z + 2.1],
                [x, l, z + 1.38],
                [x, y, z - 0.72],
            ]
        });
        for j in 0..4 {
            for q in sections.windows(2) {
                let k = (j + 1) % 4;
                panel.quad(q[0][j], q[0][k], q[1][k], q[1][j]);
            }
        }
        let [a, b, c, d] = sections[0];
        panel.quad(a, b, c, d);
        let [a, b, c, d] = sections[sections.len() - 1];
        panel.quad(d, c, b, a);
        let offset = |j: usize, f: f64| {
            let [a, b, _, _] = sections[j];
            add(add(a, scale(sub(b, a), f)), [0., 0., -0.94])
        };
        for f in [0.08, 0.91] {
            let path: Vec<_> = (0..sections.len()).map(|i| offset(i, f)).collect();
            panel.tube(&path, 0.45, 7);
            for &p in &path {
                disc(&mut panel, add(p, [0., 0., -0.4]), 0.16, 0.22, 6);
            }
        }
        for j in [3, 7, 10, 12] {
            panel.cylinder(offset(j, 0.14), offset(j, 0.86), 0.47, 8);
            if j == 3 || j == 10 {
                panel.cylinder(
                    add(offset(j, 0.), [0., 0., -2.35]),
                    offset(j, 0.23),
                    0.64,
                    8,
                );
            }
        }
        emit(
            out,
            &format!("gear/nose-door/{hand}"),
            panel,
            [0.; 3],
            side,
            PAINT,
        );
        out.last_mut().unwrap().ranges.push(contracts::MeshRange {
            inspect_id: format!("nose-door-skin/{hand}"),
            start: 0,
            count: 6 * (sections.len() as u32 - 1),
        });
    }
}
