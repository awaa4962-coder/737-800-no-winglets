//! Flight deck in inches around the original station datum. Glass, cut-outs,
//! rubber returns and wipers share the same forward and lateral seat planes.
use super::*;
use contracts::{station, MeshData};
use geometry::{add, glyph, scale};
fn toward(a: Point, b: Point, t: f64) -> Point {
    add(a, scale(sub(b, a), t))
}
fn pane(i: usize, x: f64, z: f64) -> f64 {
    if i == 0 {
        x + 854.9 - 0.57 * (z - 2.)
    } else {
        850. + 2. * (34.2 + (x - 20.) / 3. - z)
    }
}
fn windows() -> [Vec<Point>; 3] {
    let f = |z, y| [y - 846. - 8.9 + 0.57 * (z - 2.), y, z];
    let s = |x, y| [x, y, 34.2 + (x - 20.) / 3. - (y - 850.) / 2.];
    [
        (
            [
                f(1.7, 846.6),
                f(31.35, 845.45),
                f(28.2, 859.2),
                f(1.7, 860.),
            ],
            1.25,
        ),
        (
            [
                s(11.7, 845.6),
                s(27., 840.3),
                s(35.6, 859.8),
                s(22.45, 859.25),
            ],
            1.55,
        ),
        (
            [
                s(32., 841.9),
                s(59.6, 849.6),
                s(59.7, 860.75),
                s(39.4, 859.9),
            ],
            1.4,
        ),
    ]
    .map(|(q, r)| {
        let mut path = Vec::with_capacity(16);
        for i in 0..4 {
            let a = q[i];
            let point = |k: usize| add(a, scale(unit(sub(q[k % 4], a)), r));
            for j in 0..4 {
                let t = j as f64 / 3.;
                path.push(toward(
                    toward(point(i + 3), a, t),
                    toward(a, point(i + 1), t),
                    t,
                ));
            }
        }
        path
    })
}
fn edges(path: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    path.iter()
        .copied()
        .zip(path.iter().copied().cycle().skip(1))
}
fn normal(i: usize, sign: f64) -> Point {
    unit(if i == 0 {
        [-1., 1., 0.57 * sign]
    } else {
        [-2. / 3., 1., 2. * sign]
    })
}
fn cut(mesh: &mut MeshData, path: &[Point], sign: f64) {
    let mut bounds = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
    for &[x, _, z] in path {
        bounds = [
            bounds[0].min(x),
            bounds[1].min(z),
            bounds[2].max(x),
            bounds[3].max(z),
        ];
    }
    let [left, inner, right, outer] = bounds;
    let old = std::mem::take(&mut mesh.indices);
    let at = |mesh: &MeshData, i: u32| {
        let [x, y, z] = station(mesh.positions[i as usize].map(f64::from));
        [x, y, z * sign]
    };
    for tri in old.as_chunks::<3>().0 {
        let p = tri.map(|i| at(mesh, i));
        if p.iter().all(|&[x, _, _]| x < left)
            || p.iter().all(|&[x, _, _]| x > right)
            || p.iter().all(|&[_, y, _]| y < 817.)
            || p.iter().all(|&[_, _, z]| z < inner)
            || p.iter().all(|&[_, _, z]| z > outer)
        {
            mesh.indices.extend_from_slice(tri);
            continue;
        }
        let mut inside = tri.to_vec();
        let mut next = Vec::with_capacity(8);
        let mut outside = Vec::with_capacity(8);
        for ([x, _, z], [x1, _, z1]) in edges(path) {
            if inside.len() < 3 {
                break;
            }
            let distance = |mesh: &MeshData, i| {
                let p = at(mesh, i);
                (p[0] - x) * (z1 - z) - (p[2] - z) * (x1 - x)
            };
            next.clear();
            outside.clear();
            for j in 0..inside.len() {
                let a = inside[j];
                let b = inside[(j + 1) % inside.len()];
                let u = distance(mesh, a);
                let v = distance(mesh, b);
                if u >= 0. {
                    next.push(a)
                }
                if u <= 0. {
                    outside.push(a)
                }
                if u * v < 0. {
                    let id = mesh.positions.len() as u32;
                    let (a, b) = (a as usize, b as usize);
                    let linear = |pair: &[[f32; 3]]| {
                        toward(pair[a].map(f64::from), pair[b].map(f64::from), u / (u - v))
                            .map(|f| f as f32)
                    };
                    mesh.positions.push(linear(&mesh.positions));
                    mesh.normals.push(linear(&mesh.normals));
                    // Clipping can split an exterior triangle below the
                    // blending region. Its paint coordinates must be valid
                    // even if the window seat never displaces this vertex.
                    let [x, y, _] = at(mesh, id);
                    mesh.uvs.push(uv(x, y).map(|f| f as f32));
                    next.push(id);
                    outside.push(id);
                }
            }
            for j in 2..outside.len() {
                mesh.indices
                    .extend([outside[0], outside[j - 1], outside[j]]);
            }
            std::mem::swap(&mut next, &mut inside);
        }
    }
}
fn blend(p: &[Vec<Point>; 3], m: &mut MeshData, s: f64) {
    for path in p {
        cut(m, path, s);
    }
    for (i, a) in m.positions.iter_mut().enumerate() {
        let [x, y, z] = station(a.map(f64::from));
        if !(-20.1..72.1).contains(&x) || y < 812. {
            continue;
        }
        let z = z * s;
        let [_, _, _, w] = sample(BODY, x).unwrap();
        let fade = smooth(x, -20., -12.) * (1. - smooth(x, 64., 72.)) * smooth(w - z, 0., 2.5);
        let mut n = m.normals[i].map(f64::from);
        let (mut dy, mut weight) = (0., 1.);
        for (k, path) in p.iter().enumerate() {
            let mut d2 = 169.;
            for ([a, _, b], [c, _, d]) in edges(path) {
                let (u, v) = (c - a, d - b);
                let t = (((x - a) * u + (z - b) * v) / (u * u + v * v)).clamp(0., 1.);
                let ds = (x - a - u * t).powi(2) + (z - b - v * t).powi(2);
                if ds < d2 {
                    d2 = ds;
                }
            }
            let wt = (1. - d2 / 169.).powi(3) * 22. / d2.max(1e-8);
            dy += (pane(k, x, z) - y) * wt;
            n = add(n, scale(normal(k, s), wt * fade));
            weight += wt;
        }
        if weight > 1. {
            let y = y + fade * dy / weight;
            a[1] = ((y - 694.75) * INCH) as f32;
            m.normals[i] = unit(n).map(|f| f as f32);
            m.uvs[i] = uv(x, y).map(|f| f as f32);
        }
    }
}
pub(super) fn mount(parts: &mut Vec<Part>, s: f64) {
    let paths = windows();
    let hand = if s > 0. { "l" } else { "r" };
    let key = format!("body/{hand}");
    let body = parts.iter_mut().find(|p| p.id == key).unwrap();
    blend(&paths, &mut body.mesh, s);
    let mut glass = Builder::new();
    let mut frame = Builder::new();
    for (i, path) in paths.iter().enumerate() {
        let c = scale(
            path.iter().copied().fold([0.; 3], add),
            1. / path.len() as f64,
        );
        let pt = |[x, y, z]: Point| world([x, y, s * z]);
        let rim: Vec<_> = path.iter().copied().chain([path[0]]).map(pt).collect();
        for pair in rim.windows(2) {
            let (a, b) = (pair[0], pair[1]);
            if s > 0. {
                glass.triangle(pt(c), a, b);
            } else {
                glass.triangle(pt(c), b, a);
            }
        }
        frame.tube(&rim, 0.64 * INCH, 8);
        let lip: Vec<_> = rim
            .iter()
            .map(|&v| add(toward(v, pt(c), 0.035), scale(normal(i, s), -0.45 * INCH)))
            .collect();
        frame.tube(&lip, 0.39 * INCH, 6);
    }
    parts
        .push(Part::new(format!("windscreen/{hand}"), glass.finish(), 0x203d4c).finish(0.14, 0.28));
    parts.push(
        Part::new(format!("windscreen-seal/{hand}"), frame.finish(), 0x52595c).finish(0.49, 0.27),
    );
}

pub(super) fn fasteners(b: &mut Builder, s: f64) {
    for (i, path) in windows().iter().enumerate() {
        let n = normal(i, s);
        for (a, c) in edges(path) {
            let mirror = |[x, y, z]: Point| [x, y, z * s];
            let (a, c) = (mirror(a), mirror(c));
            let count = (geometry::length(sub(c, a)) / 1.55).floor() as usize;
            let u = unit(sub(c, a));
            let v = cross(n, u);
            for j in 0..count {
                let p = toward(a, c, (j as f64 + 0.5) / count as f64);
                let rim = |k| {
                    let (sin, cos) = (k as f64 * PI / 3.).sin_cos();
                    add(
                        add(p, scale(n, 0.6)),
                        add(scale(u, 0.15 * cos), scale(v, 0.15 * sin)),
                    )
                };
                for k in 0..6 {
                    b.triangle(add(p, scale(n, 0.73)), rim(k), rim(k + 1));
                }
            }
        }
    }
}

pub(super) fn wiper(b: &mut Builder, s: f64) {
    let at = |z, y, d| {
        add(
            [y - 846. - 8.9 + 0.57 * (z - 2.), y, z * s],
            scale(normal(0, s), d),
        )
    };
    let base = at(11.9, 844.55, -0.14);
    let spindle = at(11.9, 844.55, 0.65);
    let joint = at(21.1, 847.25, 0.61);
    let heel = at(11.1, 847.48, 0.24);
    let toe = at(30., 846.76, 0.24);
    b.frustum(base, spindle, 0.58, 0.46, 12);
    b.tube(&[spindle, at(15., 846.08, 0.74), joint], 0.26, 8);
    for t in [0.23, 0.74] {
        b.frustum(joint, toward(heel, toe, t), 0.14, 0.09, 7);
    }
    b.frustum(heel, toe, 0.145, 0.12, 7);
}

fn strip(b: &mut Builder, sections: impl IntoIterator<Item = Vec<Point>>) {
    let mut prev: Vec<Point> = vec![];
    for row in sections {
        for i in 0..prev.len() {
            let j = (i + 1) % prev.len();
            b.quad(prev[i], prev[j], row[j], row[i]);
        }
        prev = row;
    }
}
fn transform_box(b: &mut Builder, o: Point, size: Point, angle: f64) {
    let first = b.mesh.positions.len();
    b.cuboid([0.; 3], size);
    let (s, c) = angle.sin_cos();
    let rot = |v: [f32; 3]| {
        let [x, y, z] = v.map(f64::from);
        [x * c - y * s, x * s + y * c, z]
    };
    for v in &mut b.mesh.positions[first..] {
        *v = add(o, rot(*v)).map(|f| f as f32);
    }
    for v in &mut b.mesh.normals[first..] {
        *v = rot(*v).map(|f| f as f32);
    }
}
/// Called lazily upon first entry. Screens are a single six-quad draw.
pub fn interior() -> Vec<Part> {
    let mut hull = Builder::new();
    let mut cast = Builder::new();
    let mut grip = Builder::new();
    let mut ivory = Builder::new();
    let mut cloth = Builder::new();
    let mut face = Builder::new();
    let [x, lo, hi, w] = sample(BODY, 72.).unwrap();
    let mid = (hi + lo) * 0.5;
    let rim = |j: usize| {
        let (s, c) = (j as f64 * PI / 36.).sin_cos();
        [x, mid + (hi - lo) * 0.499 * s, w * c * 0.998]
    };
    for i in 0..72 {
        hull.triangle([x, mid, 0.], rim(i), rim(i + 1));
    }
    // Keep light out of the gap between the glazing and the glare shield.
    // Reuse the six actual window rims: the outside skin is front-facing
    // and cannot serve as the inside finish of the posts and sill.
    let panes = windows();
    for sign in [1., -1.] {
        let inner = |k, [x, y, z]: Point| add([x, y, z * sign], scale(normal(k, sign), -0.55));
        let corners = |k: usize, i: usize| inner(k, panes[k][i]);
        for (k, path) in panes.iter().enumerate() {
            let c = scale(
                path.iter().copied().fold([0.; 3], add),
                1. / path.len() as f64,
            );
            let pt = |v: Point| {
                let border = add(v, scale(unit(sub(v, c)), 0.92));
                [
                    inner(k, v),
                    add(inner(k, border), scale(normal(k, sign), -0.75)),
                ]
            };
            for (a, b) in edges(path) {
                let [i, j] = pt(a);
                let [m, n] = pt(b);
                cast.quad(i, j, n, m);
            }
            if k > 0 {
                grip.quad(
                    corners(k - 1, 5),
                    corners(k, 2),
                    corners(k, 13),
                    corners(k - 1, 10),
                );
                cast.quad(
                    corners(k, 1),
                    corners(k, 6),
                    [path[6][0], 839., sign * (path[6][2] - 2.)],
                    [path[1][0], 839., sign * (path[1][2] - 2.)],
                );
            }
        }
    }
    let post = |z: f64, y: f64| [y - 854.9 + 0.6, y - 0.25, z];
    cast.quad(
        post(-1.78, 846.),
        post(1.78, 846.),
        post(1.78, 860.),
        post(-1.78, 860.),
    );
    grip.cylinder(post(0., 846.), post(0., 860.), 0.29, 8);
    strip(
        &mut hull,
        (0..=18).map(|i| {
            let x = i as f64 * 4.;
            let z = |y| station(skin(x, y, 1.))[2] - 1.75;
            let (a, b) = (z(823.5), z(840.1));
            vec![
                [x, 823.5, a],
                [x, 840.1, b],
                [x, 839.8, b - 0.20],
                [x, 823.8, a - 0.27],
                [x, 823.8, 0.27 - a],
                [x, 839.8, 0.20 - b],
                [x, 840.1, -b],
                [x, 823.5, -a],
            ]
        }),
    );
    for upper in [true, false] {
        strip(
            if upper { &mut grip } else { &mut cast },
            (-16..=16).map(|j| {
                let q = j as f64 / 16.;
                let t = q * q;
                if upper {
                    let z = q * 33.2;
                    let y = 844.8 - 3.4 * t;
                    // One continuous ledge from the inside of the windshield
                    // seal to the rolled glare shield, with no overlapping lip.
                    let sill = 846.6 - 1.15 * (z.abs() - 1.7) / 29.65;
                    vec![
                        [sill - 854.5 + 0.57 * (z.abs() - 2.), sill - 0.36, z],
                        [-3. + 13. * t, y, z],
                        [12. + 6. * t, y - 0.4, z],
                        [15. + 6. * t, y - 1.1, z],
                        [15.3 + 6. * t, y - 2.6, z],
                        [-5. + 14. * t, y - 2.4, z],
                    ]
                } else {
                    let z = q * 32.;
                    let y = 842.4 - 2. * t;
                    let x = 15.3 + 0.007 * z * z;
                    vec![
                        [x, y, z],
                        [x + 3.8, y - 16.4, z],
                        [x - 0.2, y - 16.4, z],
                        [x - 3., y - 0.8, z],
                    ]
                }
            }),
        );
    }
    for (z, format) in [(26., 0), (15., 1), (0., 2), (-15., 1), (-26., 0), (0., 3)] {
        let y = if format == 3 {
            829.8
        } else {
            838. - 1.6 * z * z / (26. * 26.)
        };
        let x = 16.8 + 0.007 * z * z + 0.23 * (838. - y);
        transform_box(&mut grip, [x - 0.4, y, z], [1.65, 7.05, 8.4], 0.225);
        let uv = |t: f64| {
            if format == 3 {
                1252. / 1256.
            } else {
                (format as f64 * 416. + 1. + 414. * t) / 1256.
            }
        };
        let point = |u: f64, v: f64| {
            let h = (v - 0.5) * 5.8;
            [x + 0.57 - 0.23 * h, y + h, z + (0.5 - u) * 7.25]
        };
        face.quad_uv(
            [point(0., 0.), point(1., 0.), point(1., 1.), point(0., 1.)],
            [
                [uv(0.), 0.0024],
                [uv(1.), 0.0024],
                [uv(1.), 0.9976],
                [uv(0.), 0.9976],
            ],
        );
    }
    grip.cuboid([15.75, 843., 0.], [1.4, 2.5, 24.4]);
    for z in [-9.3, -4.8, 0.4, 5.2, 9.5] {
        cast.frustum([16.3, 842.55, z], [17.12, 842.55, z], 0.52, 0.45, 12);
        hull.cuboid([16.49, 843.55, z], [0.1, 0.51, 2.55]);
    }
    strip(
        &mut cast,
        [
            [17., 828.],
            [21., 831.],
            [25.6, 832.4],
            [32., 833.1],
            [39., 831.9],
            [46.4, 831.4],
        ]
        .map(|[x, y]| {
            vec![
                [x, 824., -5.4],
                [x, y - 1., -5.4],
                [x, y, -4.8],
                [x, y, 4.8],
                [x, y - 1., 5.4],
                [x, 824., 5.4],
            ]
        }),
    );
    for z in [-1.16, 1.16, 3.7] {
        grip.cuboid([31.6, 833.11, z], [6.15, 0.25, 0.74]);
    }
    cast.frustum([33., 832., 3.7], [34.6, 836.7, 3.7], 0.21, 0.2, 8);
    ivory.cuboid([34.6, 836.8, 3.7], [1.3, 0.76, 1.23]);
    for side in [1., -1.] {
        let z = side * 1.16;
        grip.frustum([31.4, 832.7, z], [28.1, 838.3, z], 0.51, 0.42, 12);
        ivory.cylinder([28.1, 838.3, z - 0.88], [28.1, 838.3, z + 0.88], 0.79, 16);
        grip.cylinder([31.7, 831., side * 4.8], [31.7, 831., side * 5.17], 2.9, 24);
        let z = side * 19.;
        let base = [24.2, 824.1, z];
        cast.frustum(base, [27.2, 841., z], 1.45, 0.95, 16);
        grip.frustum(base, [24.6, 827.1, z], 2.05, 1.55, 16);
        grip.frustum([26.2, 841., z], [28.75, 841., z], 1.65, 1.5, 16);
        for d in [-1., 1.] {
            let q = |x, y, w| [x, y, z + d * w];
            let elbow = q(29.1, 841.38, 6.35);
            let tip = q(28.75, 844.6, 6.14);
            grip.tube(
                &[
                    q(28.2, 841., 0.),
                    q(28.85, 840.35, 2.2),
                    q(29.2, 839.15, 4.6),
                    q(29.3, 839.65, 5.95),
                    elbow,
                ],
                0.66,
                10,
            );
            grip.frustum(elbow, tip, 0.98, 0.85, 12);
            cast.frustum(tip, q(28.75, 844.85, 6.14), 0.8, 0.57, 12);
        }
        grip.cuboid([29.35, 841.3, z], [0.93, 3.1, 4.]);
        cast.cuboid([29.87, 841.35, z], [0.15, 2.55, 3.35]);
        grip.cylinder([29.99, 842.28, z - 1.5], [29.99, 842.28, z + 1.5], 0.13, 8);
        cast.cuboid([28.94, 844.03, z + side * 6.15], [0.56, 0.52, 0.87]);
        transform_box(&mut cloth, [43.3, 840.3, z], [3.2, 17.7, 15.4], -0.11);
        cloth.ellipsoid([44.6, 851., z], [2.2, 3.5, 5.3], 18);
        transform_box(&mut cloth, [36.4, 832., z], [11.6, 3.2, 15.5], -0.06);
    }
    for [x, w] in [[19., 6.7], [25., 7.6], [33., 8.1], [40., 8.4]] {
        let [_, l, h, b] = sample(BODY, x).unwrap();
        let y = (h + l) * 0.5 + (h - l) * 0.5 * (1. - ((w + 1.9) / b).powi(2)).sqrt() - 3.35;
        transform_box(&mut cast, [x, y, 0.], [6.9, 0.71, 2. * w], 0.4);
        transform_box(
            &mut grip,
            [x, y - 0.54, 0.],
            [5.8, 0.51, 2. * w - 0.75],
            0.4,
        );
        for i in -3..=3 {
            ivory.cylinder(
                [x, y - 0.75, i as f64 * 1.7],
                [x, y - 1.34, i as f64 * 1.7],
                0.18,
                6,
            );
        }
    }
    [
        ("flight-deck-aft-bulkhead", hull, 0x1a2024),
        ("flight-deck-fittings", cast, 0x647075),
        ("flight-deck-yoke", grip, 0x303639),
        ("flight-deck-handles", ivory, 0xd4d6c7),
        ("flight-deck-seats", cloth, 0x494e4e),
        ("flight-deck-displays", face, 0xffffff),
    ]
    .into_iter()
    .map(|(id, b, color)| {
        let mut mesh = b.finish();
        for v in &mut mesh.positions {
            *v = world(v.map(f64::from)).map(|n| n as f32);
        }
        Part::new(id, mesh, color).finish(0.71, 0.07)
    })
    .collect()
}

const BLACK: u32 = 0x091013;
const WHITE: u32 = 0xf1f3eb;
const GREEN: u32 = 0x70ed83;
const CYAN: u32 = 0x84dfef;
const MAGENTA: u32 = 0xef76d7;
struct Panel {
    rgba: Vec<u8>,
    x: usize,
}
impl Panel {
    fn rect(&mut self, x: i32, y: i32, w: i32, h: i32, color: u32) {
        let [_, r, g, b] = color.to_be_bytes();
        for j in y.max(0)..(y + h).min(416) {
            for i in x.max(0)..(x + w).min(416) {
                let k = 4 * ((415 - j as usize) * 1256 + self.x + i as usize);
                self.rgba[k..k + 4].copy_from_slice(&[r, g, b, 255]);
            }
        }
    }
    fn text(&mut self, x: i32, y: i32, text: &str, size: i32, color: u32) {
        let x = x - text.len() as i32 * 3 * size;
        for (k, c) in text.bytes().enumerate() {
            for (u, line) in glyph(c).iter().enumerate() {
                for v in 0..7 {
                    if line & (1 << v) != 0 {
                        self.rect(
                            x + (6 * k + u) as i32 * size,
                            y + (v - 3) * size,
                            size,
                            size,
                            color,
                        );
                    }
                }
            }
        }
    }
    fn line(&mut self, [x, y]: [i32; 2], [u, v]: [i32; 2], color: u32) {
        let n = (u - x).abs().max((v - y).abs()).max(1);
        for i in 0..=n {
            self.rect(x + (u - x) * i / n, y + (v - y) * i / n, 2, 2, color);
        }
    }
    fn arc(&mut self, x: i32, y: i32, r: f64, a: f64, b: f64, color: u32) {
        let n = (r * (b - a) * 1.5).ceil() as i32;
        for j in 0..=n {
            let (s, c) = (a + (b - a) * j as f64 / n as f64).sin_cos();
            self.rect(x + (s * r) as i32, y - (c * r) as i32, 2, 2, color);
        }
    }
}
/// 416 px per live DU, with a protected dark swatch for the blank lower DU.
/// Reads in the same static teaching condition as the legacy cockpit.
pub fn displays() -> Vec<u8> {
    let mut p = Panel {
        rgba: [9, 16, 19, 255].repeat(1256 * 416),
        x: 0,
    };
    for (x, mode) in [(72, "MCP SPD"), (205, "HDG SEL"), (341, "ALT HLD")] {
        p.text(x, 18, mode, 2, GREEN);
    }
    p.rect(10, 35, 396, 2, 0x93aa97);
    p.rect(84, 86, 248, 124, 0x3d73a7);
    p.rect(84, 210, 248, 119, 0x94643c);
    p.rect(84, 209, 248, 2, WHITE);
    p.text(208, 61, "CMD", 3, GREEN);
    p.text(118, 308, "FD", 2, GREEN);
    p.text(376, 348, "STD", 2, GREEN);
    p.text(36, 348, "VREF", 2, GREEN);
    for x in [6, 338] {
        p.rect(x, 86, 72, 243, 0x343c40);
    }
    p.text(41, 67, "200", 3, MAGENTA);
    p.text(375, 67, "0000", 3, MAGENTA);
    for n in -3..=3 {
        let y = 210 + 35 * n;
        p.text(30, y, &(170 - 10 * n).to_string(), 2, WHITE);
        p.text(382, y, &(1000 - 100 * n).to_string(), 2, WHITE);
        p.rect(55, y, 20, 2, WHITE);
        p.rect(340, y, 12, 2, WHITE);
        if n < 3 {
            p.rect(65, y + 18, 10, 2, WHITE);
            p.rect(340, y + 18, 8, 2, WHITE);
        }
    }
    for (x, label) in [(6, "170"), (338, "1000")] {
        p.rect(x - 2, 192, 76, 36, WHITE);
        p.rect(x, 194, 72, 32, BLACK);
        p.text(x + 36, 209, label, 3, WHITE);
    }
    for n in -4i32..=4 {
        let y = 210 + n * 19;
        let l = if n % 2 == 0 { 29 } else { 14 };
        p.rect(208 - l, y, l * 2, 2, WHITE);
        if n != 0 && n % 2 == 0 {
            for x in [161, 255] {
                p.text(x, y, &(n.abs() * 5).to_string(), 2, WHITE);
            }
        }
    }
    p.rect(173, 209, 70, 3, MAGENTA);
    p.rect(207, 187, 3, 46, MAGENTA);
    for x in [128, 252] {
        p.rect(x, 211, 36, 4, 0xf5dc69);
    }
    p.arc(208, 451, 108., -0.76, 0.76, WHITE);
    for (x, y, v) in [(164, 374, "24"), (208, 360, "27"), (252, 374, "30")] {
        p.text(x, y, v, 2, WHITE);
    }
    p.text(208, 394, "270", 3, MAGENTA);

    p.x = 416;
    p.text(49, 17, "GS 184", 2, WHITE);
    p.text(49, 38, "TAS 195", 2, WHITE);
    p.text(208, 22, "TRK 270 MAG", 2, GREEN);
    p.text(355, 20, "RANGE 40", 2, CYAN);
    for (r, d) in [(95, "10"), (180, "20"), (265, "30")] {
        p.arc(208, 350, r as f64, -1.02, 1.02, 0x849797);
        p.text(155, 368 - r, d, 2, WHITE);
    }
    p.arc(208, 350, 304., -0.72, 0.72, WHITE);
    for i in -6..=6 {
        let (s, c) = (i as f64 * PI / 36.).sin_cos();
        let at = |r: f64| [208 + (r * s) as i32, 350 - (r * c) as i32];
        p.line(at(296.), at(304.), WHITE);
        let [x, y] = at(282.);
        if i % 2 == 0 {
            p.text(x, y, &(27 + i / 2).to_string(), 2, WHITE);
        }
    }
    for pair in [[208, 350], [182, 255], [235, 157], [273, 110]].windows(2) {
        p.line(pair[0], pair[1], MAGENTA);
    }
    for pair in [[198, 351], [208, 329], [218, 351], [208, 347], [198, 351]].windows(2) {
        p.line(pair[0], pair[1], WHITE);
    }
    p.text(222, 244, "D024", 2, WHITE);
    p.text(282, 152, "RW27", 2, WHITE);
    p.text(44, 391, "VOR 1", 2, CYAN);
    p.text(369, 391, "MAP", 2, GREEN);
    p.x = 832;
    p.text(75, 19, "TAT +14 C", 2, WHITE);
    p.text(366, 19, "CLB", 2, GREEN);
    for (y, name, values) in [(131, "N1", ["84.3", "84.5"]), (285, "EGT", ["623", "628"])] {
        p.text(208, y - 69, name, 3, WHITE);
        for (x, v) in [(98, values[0]), (318, values[1])] {
            p.arc(x, y, 64., 0., 3.44, WHITE);
            p.arc(x, y, 65., 3.02, 3.28, 0xe6a846);
            let at =
                |theta: f64, r: f64| [x + (r * theta.sin()) as i32, y - (r * theta.cos()) as i32];
            p.line([x, y], at(if y < 160 { 1.93 } else { 1.72 }, 60.), WHITE);
            for i in 0..8 {
                let a = i as f64 * 0.47;
                p.line(at(a, 58.), at(a, 65.), WHITE);
            }
            p.rect(x - 65, y + 21, 88, 34, WHITE);
            p.rect(x - 63, y + 23, 84, 30, BLACK);
            p.text(x - 21, y + 37, v, 3, WHITE);
        }
    }
    p.text(208, 358, "FUEL QTY / KG", 2, WHITE);
    p.text(208, 389, "3.20    0.00    3.20", 3, WHITE);
    p.rgba
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn du_layout_and_glass() {
        let display = displays();
        assert_eq!(display.len(), 1256 * 416 * 4);
        assert!(display.as_chunks::<4>().0.contains(&[61, 115, 167, 255]));
        let parts = interior();
        assert!(parts.iter().all(|p| p.mesh.validate().is_ok()));
        let du = &parts
            .iter()
            .find(|p| p.id == "flight-deck-displays")
            .unwrap()
            .mesh;
        assert_eq!(du.positions.len(), 24);
        assert!(du.normals.iter().all(|n| n[0] > 0.94));
        let mut front = vec![];
        for s in [1., -1.] {
            hull(&mut front, s, &[]);
            mount(&mut front, s);
            let body = &front
                .iter()
                .find(|p| p.id == if s > 0. { "body/l" } else { "body/r" })
                .unwrap()
                .mesh;
            for &id in &body.indices {
                let [x, y, _] = station(body.positions[id as usize].map(f64::from));
                let expected = uv(x, y);
                for (a, b) in body.uvs[id as usize].into_iter().zip(expected) {
                    assert!(
                        (a as f64 - b).abs() < 1e-6,
                        "unmapped windshield cut at ({x}, {y})"
                    );
                }
            }
            let glass = &front[front.len() - 2].mesh;
            assert_eq!(glass.indices.len(), 3 * 16 * 3);
            assert!(glass
                .normals
                .iter()
                .all(|n| n[1] > 0.3 && f64::from(n[2]) * s > 0.2));
        }
    }
}
