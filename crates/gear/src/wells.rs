use super::*;
use contracts::{MeshData, INCH};
mod details;

type Row = [[f64; 2]; 2];
// The angled axle puts the lower sidewall further out than the top
// shoulder. Flare the opening locally, keeping the strut slot unchanged.
fn mouth_z(z: f64) -> f64 {
    z + z.signum()
        * 9.4
        * ((69. - z.abs()) / 15.).clamp(0., 1.)
        * ((z.abs() - 13.) / 39.).clamp(0., 1.)
}
fn rows(side: i32) -> Vec<Row> {
    if side == 0 {
        return [
            [24., 13.5],
            [32., 13.56],
            [44., 13.4],
            [52., 13.45],
            [62., 13.55],
            [73., 14.02],
            [84., 14.55],
            [93., 15.02],
            [104., 15.92],
            [108., 16.21],
        ]
        .map(|[x, w]| [[x, -w], [x, w]])
        .to_vec();
    }
    let make = |z: f64, a: f64, b: f64| [[a, z * side as f64], [b, z * side as f64]];
    let mut v: Vec<_> = (0..=26)
        .map(|i| {
            let a = -FRAC_PI_2 + (0.83_f64.asin() + FRAC_PI_2) * i as f64 / 26.;
            let w = (25.85 * a.cos()).max(0.28);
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
    cut(mesh, lower_only, true)
}
pub fn cut_wing_wells(mesh: &mut MeshData) {
    cut(mesh, true, false)
}
fn cut(mesh: &mut MeshData, lower_only: bool, hull: bool) {
    let mut strips = Vec::new();
    for side in [0, -1, 1] {
        for pair in rows(side).windows(2) {
            let mut q = [pair[0][0], pair[0][1], pair[1][1], pair[1][0]].map(|[x, z]| {
                [
                    (x - 708.5) * INCH,
                    if side == 0 { z } else { mouth_z(z) } * INCH,
                ]
            });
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
        // A height plane also cuts the wing's upper surface near its root
        // and misses the rising underside outboard. Only pierce the belly.
        if (hull && lower_only && a[1].min(b[1]).min(c[1]) > 2.6)
            || (lower_only && tri.iter().all(|&i| mesh.normals[i as usize][1] >= 0.))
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
                // Strip boundaries meet in f32 storage. Drop the microscopic
                // slivers left by re-clipping the same edge in the next strip.
                let ids = [p[0], p[i], p[i + 1]];
                let [a, b, c] = ids.map(|k| mesh.positions[k as usize].map(f64::from));
                let u = sub(b, a);
                let v = sub(c, a);
                let n = [
                    u[1] * v[2] - u[2] * v[1],
                    u[2] * v[0] - u[0] * v[2],
                    u[0] * v[1] - u[1] * v[0],
                ];
                let norm2 = |x: Point| x[0] * x[0] + x[1] * x[1] + x[2] * x[2];
                if norm2(n) > 4e-12 * norm2(u).max(norm2(v)).max(norm2(sub(b, c))) {
                    mesh.indices.extend(ids);
                }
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
    if z.abs() <= 64. {
        return contracts::main_bay_skin(z);
    }
    748.5 + 79. * (1. - (1. - (z.abs() / 77.5).min(0.80).powi(2)).sqrt())
}
// Raised bezel, pale dial, dark scale and needle. The face is normal to
// the dome at its attachment point, including on the reflected RH bay.
fn dial(body: &mut Builder, face: &mut Builder, ink: &mut Builder, p: Point, n: Point, r: f64) {
    let n = unit(n);
    let u = unit(geometry::cross([0., 1., 0.], n));
    let v = geometry::cross(n, u);
    let point = |a: f64, f: f64, h: f64| {
        let (s, c) = a.sin_cos();
        add(
            p,
            scale(add(scale(n, h), add(scale(u, f * c), scale(v, f * s))), r),
        )
    };
    body.frustum(point(0., 0., -0.23), point(0., 0., 0.19), r * 1.05, r, 20);
    ink.cylinder(point(0., 0., 0.18), point(0., 0., 0.21), r * 0.91, 20);
    face.cylinder(point(0., 0., 0.21), point(0., 0., 0.23), r * 0.85, 20);
    for i in 0..=18 {
        let a = -0.82 + 4.78 * i as f64 / 18.;
        let f = if i % 3 == 0 { 0.56 } else { 0.68 };
        ink.quad(
            point(a - 0.019, f, 0.24),
            point(a - 0.019, 0.78, 0.24),
            point(a + 0.019, 0.78, 0.24),
            point(a + 0.019, f, 0.24),
        );
    }
    ink.cylinder(point(0., 0., 0.22), point(0., 0., 0.28), r * 0.084, 8);
    ink.triangle(
        point(1.25, 0.66, 0.256),
        point(2.82, 0.059, 0.256),
        point(-0.32, 0.059, 0.256),
    );
    for i in 0..4 {
        let a = i as f64 * FRAC_PI_2 + 0.72;
        ink.cylinder(point(a, 0.954, 0.18), point(a, 0.954, 0.214), 0.036 * r, 6);
    }
    let text = |x: f64, y: f64| {
        add(
            p,
            scale(add(scale(n, 0.246), add(scale(u, x), scale(v, y))), r),
        )
    };
    let pitch = 0.046;
    for (col, bits) in b"PSI"
        .iter()
        .flat_map(|&c| geometry::glyph(c).into_iter().chain([0]))
        .enumerate()
    {
        for j in 0..7 {
            if bits & (1 << j) == 0 {
                continue;
            }
            let x = (col as f64 - 8.5) * pitch;
            let y = -0.22 - j as f64 * pitch;
            ink.quad(
                text(x, y),
                text(x, y - pitch),
                text(x + pitch, y - pitch),
                text(x + pitch, y),
            );
        }
    }
}
pub fn liners(body: &[Part], out: &mut Vec<Part>) {
    // Fit before removing the skin. Sample the lower envelope of wing and
    // fuselage, including the part where the two station grids overlap.
    let faces: Vec<_> = body
        .iter()
        .filter(|p| p.id.starts_with("body/") || p.id.starts_with("wing/"))
        .flat_map(|p| {
            let mesh = &p.mesh;
            mesh.indices
                .as_chunks::<3>()
                .0
                .iter()
                .filter(|t| {
                    t.iter().any(|&i| mesh.normals[i as usize][1] < 0.)
                        && t.iter().any(|&i| {
                            let [x, _, z] = mesh.positions[i as usize];
                            ((-17.7..-14.8).contains(&x) && z.abs() < 0.75)
                                || ((-1.4..1.1).contains(&x) && z.abs() < 3.9)
                        })
                })
                .map(|t| t.map(|i| contracts::station(mesh.positions[i as usize].map(f64::from))))
        })
        .collect();
    let edge = |x, z| fitted_edge(&faces, x, z);

    // Reconstruct the leg fairing from the edges of the actual opening.
    // The crown gives the oleo clearance where the wing becomes thin.
    for (id, side) in [("l", 1.), ("r", -1.)] {
        for (name, first, last) in [
            ("shield", 107.8, 129.1),
            ("shield-centre", 90.8, 107.5),
            ("shield-inboard", 79., 90.5),
        ] {
            let mut shield = Builder::new();
            let mut brace = Builder::new();
            let mut bands = Vec::new();
            let outer = name == "shield";
            let (cy, cz, angle) = if outer {
                (794.4, 131., SHIELD_ANGLE)
            } else {
                (794.5, 121.5, main_swing())
            };
            let (sn, cs) = (-angle).sin_cos();
            let section = |z: f64, t: f64, d: f64| {
                let [_, x, end] = geometry::sample(
                    &[
                        [79., 685.5, 716.44],
                        [87., 683., 715.6],
                        [106., 679., 715.],
                        [125., 677.5, 711.],
                        [129.1, 681., 708.],
                    ],
                    z,
                )
                .unwrap();
                let a = x + 0.56 + (end - x - 1.12) * t;
                let h = edge(a, side * z);
                let crown = (1. - (2. * t - 1.).powi(4)) * ((131. - z) * 0.94).clamp(0., 10.8);
                let dy = h - cy - 0.25 - crown + d;
                [
                    a,
                    cy + cs * dy - sn * (z - cz),
                    cz + sn * dy + cs * (z - cz),
                ]
            };
            for j in 0..=9 {
                let z = first + (last - first) * j as f64 / 9.;
                let mut band = Vec::new();
                for i in 0..=28 {
                    let t = i as f64 / 28.;
                    band.push([section(z, t, 0.), section(z, t, 0.52)]);
                }
                bands.push(band);
            }
            // Formed webs follow the crown on the inner skin. Small rolled
            // returns, two corner gussets and the two rows of captive bolts.
            for k in [0.08, 0.39, 0.92] {
                let z = first + (last - first) * k;
                for j in 1..11 {
                    let (t, u) = (j as f64 / 12., (j + 1) as f64 / 12.);
                    let at = |r, d| section(z, r, d);
                    brace.quad(at(t, 0.51), at(u, 0.51), at(u, 0.94), at(t, 0.94));
                    brace.quad(
                        at(t, 0.94),
                        at(u, 0.94),
                        section(z + 0.25, u, 0.94),
                        section(z + 0.25, t, 0.94),
                    );
                    if j % 2 == 1 {
                        brace.cylinder(at(t, 0.86), at(t, 1.02), 0.123, 6);
                    }
                }
            }
            for v in [0.12, 0.88] {
                for j in 0..6 {
                    let at =
                        |a: f64, u| section(first + (last - first) * (0.08 + 0.14 * a), u, 0.68);
                    let a = j as f64;
                    brace.cylinder(at(a, v), at(a + 1., v), 0.18, 7);
                    if outer {
                        brace.cylinder(
                            at(a, v + (0.5 - v) * a / 6.),
                            at(a + 1., v + (0.5 - v) * (a + 1.) / 6.),
                            0.145,
                            7,
                        );
                    }
                }
            }
            for pair in bands.windows(2) {
                for j in 0..28 {
                    let [a, e] = pair[0][j];
                    let [b, f] = pair[0][j + 1];
                    let [c, g] = pair[1][j + 1];
                    let [d, h] = pair[1][j];
                    shield.quad(a, b, c, d);
                    shield.quad(e, h, g, f);
                    if j == 0 {
                        shield.quad(a, d, h, e);
                    }
                    if j == 27 {
                        shield.quad(b, f, g, c);
                    }
                }
            }
            for (i, end) in [0, bands.len() - 1].into_iter().enumerate() {
                for edge in bands[end].windows(2) {
                    let [[a, b], [c, d]] = [edge[0], edge[1]];
                    if i == 0 {
                        shield.quad(a, b, d, c);
                    } else {
                        shield.quad(a, c, d, b);
                    }
                }
            }
            // The centre panel rides on the leg. Both tubular supports and
            // their two-legged brackets share the barrel transform.
            if name == "shield-centre" {
                for (z, t) in [(94.1, 0.56), (104.2, 0.46)] {
                    let a = section(z, t, 0.54);
                    let b = [a[0], a[1], a[2] - 1.21];
                    for off in [-0.71, 0.71] {
                        let end = add(b, [off, 0., 0.]);
                        for v in [-1.33, 1.33] {
                            brace.cylinder(end, section(z + v, t + off / 32., 0.49), 0.196, 9);
                        }
                    }
                    brace.cylinder(add(b, [-1.02, 0., 0.]), add(b, [1.02, 0., 0.]), 0.37, 12);
                    let u = (a[1] - 718.) / 76.5;
                    let c = [707. - 11. * u, a[1], 112.5 + 9. * u + 6.61];
                    brace.cylinder(b, c, 0.28, 12);
                    let d = unit(sub(c, b));
                    for (o, sgn) in [(b, 1.), (c, -1.)] {
                        brace.cylinder(
                            add(o, scale(d, sgn * 0.39)),
                            add(o, scale(d, sgn * 0.89)),
                            0.387,
                            6,
                        );
                    }
                    brace.cylinder(c, sub(c, [0., 0., 1.07]), 0.504, 12);
                }
            }
            emit(
                out,
                &format!("gear/main-{id}/{name}"),
                shield,
                [0.; 3],
                side,
                PAINT,
            );
            emit(
                out,
                &format!("gear/main-{id}/{name}/frame"),
                brace,
                [0.; 3],
                side,
                (0x777f7c, 0.43, 0.47),
            );
        }
    }
    let mut shell = Builder::new();
    let mut ribs = Builder::new();
    let mut pipes = Builder::new();
    let mut cables = Builder::new();
    let mut reservoirs = Builder::new();
    let mut extinguishers = Builder::new();
    let mut gauge = Builder::new();
    let mut control = Builder::new();
    let mut hardware = details::kit();
    for side in [0, -1, 1] {
        let base = rows(side);
        let mut v = vec![base[0]];
        for pair in base.windows(2) {
            let n = if side != 0 && pair[0][0][1].abs() > 52. {
                8
            } else {
                1
            };
            for i in 1..=n {
                v.push(std::array::from_fn(|k| {
                    std::array::from_fn(|j| {
                        pair[0][k][j] + (pair[1][k][j] - pair[0][k][j]) * i as f64 / n as f64
                    })
                }));
            }
        }
        let rim: Vec<_> = v
            .iter()
            .map(|r| r[0])
            .chain(v.iter().rev().map(|r| r[1]))
            .collect();
        let roof = |[x, z]: [f64; 2]| {
            if side == 0 {
                [x, 787.8 + 0.028 * (x - 70.), z]
            } else {
                // Flared upper recess for the tyre shoulders. The spar shelf
                // tapers to the actual lower wing outside the wheel aperture.
                let slope = ((59. - z.abs()) / 5.0).clamp(0., 1.);
                let f = ((71. - z.abs()) / 17.).clamp(0., 1.);
                [
                    x + (x - 704.) * 0.35 * f,
                    (795. + ((z.abs() - 78.) * 0.129).clamp(0., 5.0)).max(793.5 + 13.8 * slope),
                    z + (z - side as f64 * 32.6) * 0.13 * f,
                ]
            }
        };
        for j in 0..rim.len() {
            let ([x, z], [a, b]) = (rim[j], rim[(j + 1) % rim.len()]);
            let lip = |x, z| {
                let z = if side == 0 { z } else { mouth_z(z) };
                [x, edge(x, z), z]
            };
            let q = lip(x, z);
            let t = lip(a, b);
            let (u, w) = (roof([x, z]), roof([a, b]));
            // Shared headroom between the two wheel apertures. Return the
            // lip and ceiling to the aircraft centreline, including the two
            // end walls, so a sightline can never escape into the fuselage.
            let bridge = side != 0 && z.abs().max(b.abs()) <= base[4][0][1].abs();
            let (r, h) = if bridge {
                let mid = |[x, y, z]: Point| [x, y, z.signum() * 1.25];
                let opposite = |[x, y, _]: Point| [x, y, -1.25];
                let r = add(q, scale(sub(u, q), 0.805));
                let h = add(t, scale(sub(w, t), 0.805));
                let order = |k: &mut Builder, l, m, n, o| {
                    if side < 0 {
                        k.quad(l, m, n, o)
                    } else {
                        k.quad(l, o, n, m)
                    }
                };
                // Finish the returns on the centre keel's own top and
                // bottom flanges. Neither liner crosses the keel.
                if side > 0 {
                    ribs.quad(mid(r), opposite(r), opposite(h), mid(h));
                    ribs.quad(mid(u), mid(w), opposite(w), opposite(u));
                    if z == base[4][0][1] {
                        ribs.quad(mid(r), mid(u), opposite(u), opposite(r));
                    }
                    if b == base[4][0][1] {
                        ribs.quad(mid(h), opposite(h), opposite(w), mid(w));
                    }
                }
                order(&mut shell, r, h, mid(h), mid(r));
                order(&mut shell, u, mid(u), mid(w), w);
                if z == base[4][0][1] {
                    order(&mut shell, r, mid(r), mid(u), u);
                }
                if b == base[4][0][1] {
                    order(&mut shell, h, w, mid(w), mid(h));
                }
                ribs.cylinder(r, h, 0.42, 9);
                (r, h)
            } else {
                (u, w)
            };
            if side <= 0 {
                shell.quad(q, t, h, r);
            } else {
                shell.quad(q, r, h, t);
            }
            if side == 0 {
                ribs.cylinder(add(q, [0., 1.1, 0.]), add(t, [0., 1.1, 0.]), 0.18, 8);
            } else {
                ribs.cylinder(q, t, 0.32, 6);
            }
            if side != 0 && !bridge && j % 8 == 2 && z.abs() < 59. {
                let d = scale(unit([704. - u[0], 0., 32.6 * side as f64 - u[2]]), 0.38);
                shell.cylinder(add(add(q, scale(sub(u, q), 0.1)), d), add(u, d), 0.39, 7);
            }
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
            details::nose(&mut hardware);
            for x in [34., 50., 69., 87., 101.] {
                let w =
                    geometry::sample(&base.iter().map(|r| r[1]).collect::<Vec<_>>(), x).unwrap()[1];
                let y = roof([x, 0.])[1];
                ribs.cuboid([x, y - 0.95, 0.], [1.1, 1.9, 2. * w - 0.5]);
                for d in [-1., 1.] {
                    let z = d * (w - 0.32);
                    let low = edge(x, z) + 2.1;
                    shell.cuboid([x, (low + y) * 0.5, z], [0.8, y - low, 0.55]);
                }
            }
            for dir in [-1., 1.] {
                for k in 0..3 {
                    let z = dir * (7.6 + k as f64 * 1.35);
                    let line = if k == 1 { &mut cables } else { &mut pipes };
                    let d = k as f64 * 0.45;
                    line.tube(
                        &[
                            [31., 778. + d, z * 0.81],
                            [42., 784.9, z],
                            [64., 784.9, z],
                            [72., 782. + d, z],
                            [86., 780. + d, z],
                            [102., 776. + d, z],
                        ],
                        0.24,
                        6,
                    );
                    for p in [[31., 778. + d, z * 0.81], [102., 776. + d, z]] {
                        details::roof_port(&mut hardware, p, roof([p[0], p[2]])[1], 0.24);
                    }
                }
            }
            continue;
        }
        let s = side as f64;
        details::main(&mut hardware, s, edge);
        // The flat centre of the main bay is at WL 807.3. Keep the flange
        // above the existing perimeter pipes and mount each bundle on its
        // underside, clear of the tyre shoulders as the leg folds in.
        let at = |x: f64, y: f64, z: f64| [704. + s * x, y, s * z];
        for (z, span) in [(16., 28.), (26., 40.), (39., 40.), (49., 28.)] {
            ribs.cuboid(at(0., 806.95, z), [span, 0.7, 0.62]);
            ribs.cuboid(at(0., 806.48, z), [span, 0.24, 1.46]);
            for x in [-span * 0.5 + 1., 0., 3., span * 0.5 - 1.] {
                pipes.cylinder(at(x, 806.36, z), at(x, 806.14, z), 0.21, 6);
            }
            let clamp = |ribs: &mut Builder, x: f64, half: f64| {
                ribs.cuboid(at(x, 805.23, z), [2. * half + 0.24, 0.22, 0.76]);
                for edge in [x - half, x + half] {
                    ribs.cuboid(at(edge, 805.85, z), [0.24, 1.02, 0.76]);
                }
            };
            clamp(&mut ribs, if z < 30. { -7. } else { -4. }, 1.55);
            if z < 45. {
                clamp(&mut ribs, if z < 30. { 7. } else { 10. }, 1.12);
            }
        }
        // Offset the bends so adjoining lines keep their spacing through
        // the dogleg. Both ends terminate in fittings attached to the roof.
        for (x, z, w) in [
            (-7., 12., 4.2),
            (-4., 53., 4.2),
            (7., 12., 3.2),
            (10., 43., 3.2),
        ] {
            ribs.cuboid(at(x, 806.2, z), [w, 2.2, 1.45]);
        }
        for (x, end) in [(-7., 53.), (7., 43.)] {
            for d in if x < 0. {
                &[-0.96, 0., 0.96][..]
            } else {
                &[-0.5, 0.5][..]
            } {
                let q = |offset: f64, z| at(x + d + offset, 805.85, z);
                let path = [
                    q(0., 12.72),
                    q(0., 29. - d),
                    q(0.46, 30.3 - d),
                    q(2.54, 33.7 - d),
                    q(3., 35. - d),
                    q(3., end - 0.72),
                ];
                if x < 0. {
                    pipes.tube(&path, 0.28, 7);
                } else {
                    cables.tube(&path, 0.36, 7);
                }
                for (a, b) in [
                    (q(0., 12.72), q(0., 13.6)),
                    (q(3., end - 1.6), q(3., end - 0.72)),
                ] {
                    ribs.cylinder(a, b, 0.45, 6);
                }
            }
        }
        // The stowed tyre crowns reach WL 804. Keep bottles at the
        // shoulders of the recess, not in the swept volume of the wheels.
        for [dx, z, k] in [[17.1, 50.5, 0.78], [23.75, 40., 0.61]] {
            let x = 704. + s * dx;
            let y = 807.3 - 9.8 * k;
            let r = 4.6 * k;
            let p = |u: f64, v: f64, w: f64| [x + s * u * k, y + v * k, s * (z + w * k)];
            let a = p(0., -5., 0.);
            let b = p(0., 5., 0.);
            let vessel = if side > 0 {
                &mut extinguishers
            } else {
                &mut reservoirs
            };
            vessel.cylinder(a, b, r, 22);
            vessel.sphere(a, r, 18);
            vessel.sphere(b, r, 18);
            ribs.cuboid(p(5.18, 4.9, 0.), scale([0.76, 9.8, 4.7], k));
            for h in [-3.7, 3.7] {
                pipes.cylinder(p(0., h - 0.41, 0.), p(0., h + 0.41, 0.), r + 0.12 * k, 22);
                ribs.cuboid(p(4.64, h, 0.), scale([1.35, 0.76, 4.7], k));
                cables.cylinder(p(2.91, h, -3.42), p(3.87, h, -3.42), 0.38 * k, 6);
            }
            if side > 0 {
                let n = unit([-0.48, -0.78, 0.39]);
                dial(
                    &mut extinguishers,
                    &mut ribs,
                    &mut cables,
                    add(a, scale(n, r + 0.29 * k)),
                    n,
                    1.46 * k,
                );
                ribs.frustum(p(0., -9.42, 0.), p(0., -10.76, 0.), 0.9 * k, 0.86 * k, 10);
            } else {
                // Recessed sight glass with a separate scale on each tank.
                ribs.cuboid(p(-4.58, 0., 0.), scale([0.34, 4.12, 1.65], k));
                cables.cuboid(p(-4.77, 0., 0.), scale([0.09, 3.53, 1.22], k));
                for j in -3..=3 {
                    reservoirs.cuboid(p(-4.83, j as f64 * 0.48, 0.31), scale([0.06, 0.1, 0.55], k));
                }
            }
            for off in [-1.14, 1.14] {
                cables.cuboid(p(off, -9.6, 0.), scale([0.76, 0.87, 0.82], k));
            }
        }
        // Run the looms along the flared bulkhead. A single polygonal
        // path at roof height made the three separate lines overlap.
        for j in 0..2 {
            let dir = if j == 0 { 1. } else { -1. };
            for k in 0..3 {
                let mut path = Vec::new();
                for i in 4..base.len() - 1 {
                    let [x, z] = base[i][j];
                    let low = [x, edge(x, mouth_z(z)), mouth_z(z)];
                    let top = roof([x, z]);
                    let mut p = add(low, scale(sub(top, low), 0.47 + 0.075 * k as f64));
                    p[0] += dir * 0.84;
                    // Rise over the retract-jack barrel where the forward
                    // wall necks down at the entrance of the strut recess.
                    if j == 0 && i == 27 {
                        p[1] = top[1] - 3.60 + 1.04 * k as f64;
                    }
                    if i % 8 == 4 {
                        ribs.cuboid(add(p, [-0.41 * dir, 0., 0.]), [1.32, 0.89, 0.9]);
                    }
                    path.push(p);
                }
                if k != 1 {
                    details::looms(&mut hardware, &path, dir, s, k);
                }
                let line = if k == 2 { &mut cables } else { &mut pipes };
                line.tube(&path, 0.26 + 0.06 * k as f64, 7);
                for (end, prev) in [(0, 1), (path.len() - 1, path.len() - 2)] {
                    details::wall_port(
                        &mut hardware,
                        path[end],
                        path[prev],
                        [-dir, 0., 0.],
                        0.26 + 0.06 * k as f64,
                    );
                }
            }
        }
        // Stagger the hydraulic distribution blocks, hard lines and
        // flexible returns over the central clamps.
        for (i, z) in [20., 31., 43., 50.].into_iter().enumerate() {
            let x = -15. + 2.3 * i as f64;
            let end = if i < 2 { 17. } else { 9. };
            control.cuboid(at(x, 805.9, z), [3.6, 2.8, 3.2]);
            for d in [-1., 1.] {
                ribs.cuboid(at(x + 0.87 * d, 804.21, z), [0.7, 0.62, 0.9]);
                cables.tube(
                    &[
                        at(x + 0.87 * d, 804., z),
                        at(x + 1.2 * d, 803.9, z + 1.1),
                        at(x + 1.8 * d, 804.2, z + 2.9),
                        at(x + 2.3 * d, 805.94, z + 4.77),
                    ],
                    0.2,
                    6,
                );
                details::roof_port(&mut hardware, at(x + 2.3 * d, 805.94, z + 4.77), 807.3, 0.2);
            }
            let line = if i % 2 == 0 { &mut pipes } else { &mut cables };
            line.tube(
                &[
                    at(x + 1.65, 805., z),
                    at(x + 2.9, 804.3, z),
                    at(end - 3., 804.3, z + 1.),
                    at(end, 804.2, z + 1.8),
                    at(end, 803.62, z + 1.8),
                ],
                0.27,
                7,
            );
            ribs.cuboid(at(end, 805.36, z + 1.8), [1.2, 3.88, 1.14]);
        }
        // Tuck the manifold into the roof and turn the return hoses up
        // before they pass the inboard tyre shoulder near full retraction.
        control.cuboid(at(-20., 805.35, 36.), [5.8, 3.9, 8.9]);
        ribs.cuboid(at(-20., 803., 36.), [6.3, 1., 9.4]);
        for z in [33.4, 36., 38.6] {
            pipes.cylinder(at(-22., 802., z), at(-18., 802., z), 0.73, 12);
            cables.cuboid(at(-18., 802., z), [0.66, 1.44, 1.36]);
            cables.tube(
                &[
                    at(-18., 802., z),
                    at(-17., 802., z),
                    at(-16.35, 802.62, z + 0.77),
                    at(-15.92, 804., z + 1.42),
                    at(-15.92, 807.3, z + 2.),
                ],
                0.22,
                7,
            );
        }
    }
    // The RH service gauge is mounted on a panel. Its pressure line
    // leads aft, with the accumulator itself behind the bulkhead.
    gauge.cuboid([731., 797.4, -32.], [4.9, 5.8, 4.4]);
    gauge.cuboid([731., 803.75, -32.], [1.1, 7.1, 3.8]);
    let n = unit([-0.63, -0.77, 0.]);
    dial(
        &mut pipes,
        &mut gauge,
        &mut cables,
        [729.38, 794.16, -32.2],
        n,
        1.65,
    );
    pipes.tube(
        &[
            [731., 795., -30.4],
            [733., 795., -30.4],
            [735., 796., -32.],
            [737., 798., -35.],
        ],
        0.27,
        7,
    );
    for (name, b, finish) in [
        ("wheel-well-liner", shell, (0xada481, 0.62, 0.18)),
        ("wheel-well-ribs", ribs, ALLOY),
        ("hydraulic-lines", pipes, CHROME),
        ("wheel-well-hoses", cables, DARK),
        ("gear-control", control, ALLOY),
        ("hydraulic-reservoir", reservoirs, (0xbfc6bf, 0.36, 0.55)),
        ("fire-bottle", extinguishers, (0xa9bf77, 0.45, 0.21)),
        ("brake-accumulator", gauge, PAINT),
    ] {
        emit(out, name, b, [0.; 3], 1., finish)
    }
    details::finish(out, hardware);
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
#[cfg(test)]
#[test]
fn bay_vessels_clear_the_main_tyres_during_retraction() {
    let parts = build();
    for (name, gear, s) in [
        ("fire-bottle", "gear/main-l/tire", 1.),
        ("hydraulic-reservoir", "gear/main-r/tire", -1.),
    ] {
        let vessel = parts.iter().find(|p| p.id == name).unwrap();
        for j in 0..=40 {
            let m = pose(gear, j as f64 / 40.);
            let origin = contracts::transform(
                m,
                world([MAIN.station[0], MAIN.station[1], MAIN.station[2] * s]),
            );
            let axis = [m[8], m[9], m[10]].map(f64::from);
            for p in &vessel.mesh.positions {
                let d = scale(sub(p.map(f64::from), origin), 1. / INCH);
                let a = geometry::dot(d, axis);
                let r = geometry::length(sub(d, scale(axis, a)));
                assert!(
                    (a.abs() - MAIN.spacing * 0.5).abs() > MAIN.width * 0.5
                        || r > MAIN.diameter * 0.5,
                    "{name} step {j} vertex {:?} r{r} a{a}",
                    contracts::station(p.map(f64::from))
                );
            }
        }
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
    // Invert the fully closed rigid transform to form the meeting edge.
    // Mirroring in emit() then gives the opposite leaf the same centre seam.
    let m = pose("gear/nose-door/l", 1.);
    let opened = |p| {
        let q = sub(world(p), [m[12], m[13], m[14]].map(f64::from));
        contracts::station(std::array::from_fn(|i| {
            (0..3).map(|j| q[j] * m[4 * i + j] as f64).sum::<f64>()
        }))
    };
    for (side, hand) in [(1., "l"), (-1., "r")] {
        let mut panel = Builder::new();
        let marks = [
            24.56, 25., 26., 28., 32., 37., 44., 52., 62., 73., 84., 93., 100., 104., 105., 107.31,
        ];
        let mut xs = vec![marks[0]];
        for pair in marks.windows(2) {
            let count = ((pair[1] - pair[0]) / 1.16_f64).ceil() as usize;
            xs.extend((1..=count).map(|i| pair[0] + (pair[1] - pair[0]) * i as f64 / count as f64));
        }
        let sections: Vec<_> = xs
            .into_iter()
            .map(|x| {
                // Match the same rigid leaf to the compound curvature at both
                // stops. The open hinge shoe lies further outboard than the
                // closed seal. Solve its offset against the actual lower skin.
                let height = |z| fitted_edge(&faces, x, side * (z + 0.12)) - 0.10;
                let mut z = 15.;
                for _ in 0..5 {
                    let p = world([x, height(z), z]);
                    let [u, v, w] = contracts::station(contracts::transform(m, p));
                    z += v - fitted_edge(&faces, u, side * w) + 0.06;
                }
                let y = height(z);
                let seam = opened([x, fitted_edge(&faces, x, 0.) - 0.035, 0.025]);
                [
                    [x, y, z],
                    seam,
                    add(seam, [0., 0., -0.72]),
                    [x, y - 0.54, z - 0.72],
                ]
            })
            .collect();
        for j in 0..4 {
            for q in sections.windows(2) {
                let k = (j + 1) % 4;
                let uv = |x, f| {
                    let u = (x - marks[0]) / (marks[marks.len() - 1] - marks[0]);
                    let (u, y) = if side > 0. { (u, 1.) } else { (1. - u, 97.) };
                    [u, 1. - (y + f * 94.) / 192.]
                };
                let (a, b) = (q[0][0][0], q[1][0][0]);
                panel.quad_uv(
                    [q[0][j], q[0][k], q[1][k], q[1][j]],
                    [uv(a, 0.), uv(a, 1.), uv(b, 1.), uv(b, 0.)],
                );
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
        for f in [0.136, 0.91] {
            let path: Vec<_> = (0..sections.len()).map(|i| offset(i, f)).collect();
            panel.tube(&path, 0.32, 8);
            for &p in path.iter().step_by(2) {
                disc(&mut panel, add(p, [0., 0., -0.4]), 0.16, 0.22, 6);
            }
        }
        let joint = sections.iter().position(|p| p[0][0] >= 89.).unwrap();
        nose::door_gear(
            out,
            &mut panel,
            hand,
            side,
            offset(joint, 0.09),
            offset(joint, 0.78),
        );
        for mark in [4, 8, 13] {
            let j = sections
                .iter()
                .position(|p| (p[0][0] - marks[mark]).abs() < 0.001)
                .unwrap();
            panel.cylinder(offset(j, 0.14), offset(j, 0.86), 0.47, 8);
            if mark == 4 {
                panel.cylinder(
                    add(offset(j, 0.19), [0., 0., -1.14]),
                    offset(j, 0.38),
                    0.64,
                    8,
                );
            }
        }
        // Only the outward face takes the operator inscription.
        panel.mesh.uvs[(sections.len() - 1) * 4..].fill([0.008, 0.5]);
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
