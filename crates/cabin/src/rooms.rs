//! Cabin sections are shared between opposite doors. The sidewall breaks
//! are taken from the same aperture table as the external fuselage loft.
use super::*;
fn block(b: &mut Builder, c: Point, d: Point) {
    b.cuboid(world(c), d.map(|n| n * INCH))
}
fn tube(b: &mut Builder, path: &[Point], r: f64) {
    b.tube(
        &path.iter().copied().map(world).collect::<Vec<_>>(),
        r * INCH,
        8,
    )
}
fn wall_x(b: &mut Builder, x: f64, y: f64, z: f64, h: f64, w: f64) {
    both(
        b,
        [[x, y, z], [x, y + h, z], [x, y + h, z + w], [x, y, z + w]].map(world),
    )
}
fn tag_x(b: &mut Builder, id: usize, p: Point, w: f64, h: f64, sign: f64) {
    let [x, y, z] = p;
    let a = w * sign / 2.;
    signs::plaque(
        b,
        id,
        [
            [x, y, z + a],
            [x, y, z - a],
            [x, y + h, z - a],
            [x, y + h, z + a],
        ]
        .map(world),
    )
}
fn breaks(a: f64, b: f64, s: f64) -> Vec<f64> {
    let mut cuts = vec![a, b];
    for (_, side, x, _, w, _) in DOORS {
        if side == s {
            for u in [x - w / 2. - 0.4, x + w / 2. + 0.4] {
                if a < u && u < b {
                    cuts.push(u);
                }
            }
        }
    }
    let mut u = a + 9.;
    while u < b {
        cuts.push(u);
        u += 9.;
    }
    cuts.sort_by(f64::total_cmp);
    cuts
}
fn sidewall(b: &mut Builder, x0: f64, x1: f64, y0: f64, y1: f64, s: f64) {
    let mut ys = vec![y0, y1];
    let mut xs = breaks(x0, x1, s);
    // The inward-opening APU inlet and its duct occupy the starboard
    // galley wall. Return the lining around the sides of this recess.
    let inlet = s < 0. && x0 < 1213. && x1 > 1245.;
    if inlet {
        xs.extend([1213., 1214., 1244., 1245.]);
        xs.sort_by(f64::total_cmp);
        xs.dedup();
        ys.extend([816., 817., 842., 843.]);
    }
    let lining = |x, y| {
        if inlet && (1214. ..=1244.).contains(&x) && (817. ..=842.).contains(&y) {
            world([x, y, -27.2])
        } else {
            at(x, y, s, 2.8)
        }
    };
    for (_, side, _, y, _, h) in DOORS {
        if s == side {
            for u in [y - 0.4, y + h + 0.4] {
                if u > y0 && u < y1 {
                    ys.push(u)
                }
            }
        }
    }
    let mut y = y0 + 4.;
    while y < y1 {
        ys.push(y);
        y += 4.
    }
    ys.sort_by(f64::total_cmp);
    ys.dedup();
    for xs in xs.windows(2) {
        let (l, r) = (xs[0], xs[1]);
        for pair in ys.windows(2) {
            let (a, z) = (pair[0], pair[1]);
            let middle = (a + z) / 2.;
            if DOORS.iter().any(|&(_, side, x, y, w, h)| {
                s == side
                    && ((l + r) / 2. - x).abs() < w / 2. + 0.4
                    && middle > y - 0.4
                    && middle < y + h + 0.4
            }) {
                continue;
            }
            both(b, [lining(l, a), lining(r, a), lining(r, z), lining(l, z)]);
        }
    }
}
/// radius at a station, leaving an installation allowance.
fn width(x: f64, y: f64) -> f64 {
    (skin(x, y, 1.)[2] / INCH - 3.).max(0.)
}
fn roof(x: f64, s: f64, t: f64) -> Point {
    let [x, y, z] = at(x, 882., s, 2.8);
    [x, y + 4.1 * INCH * (1. - t * t), t * z]
}
mod cargo;
mod seating;
mod vestibule;

// All positions below use Boeing station inches until the boundary of the mesh.
// Only the opened room is built. Group by finish rather than by screw, clip or seat.
#[derive(Default)]
struct Cabin {
    lining: Builder,
    floor: Builder,
    steel: Builder,
    lamps: Builder,
    dark: Builder,
    seats: Builder,
    labels: Builder,
    red: Builder,
    shell: Builder,
    fabric: Builder,
    recess: Builder,
    chrome: Builder,
    glass: Builder,
    amber: Builder,
}

fn batch(
    out: &mut Vec<Part>,
    zone: &str,
    name: &str,
    b: Builder,
    rgb: u32,
    rough: f32,
    metal: f32,
) {
    if !b.mesh.indices.is_empty() {
        out.push(Part::new(format!("room/{zone}/{name}"), b.finish(), rgb).finish(rough, metal));
    }
}
impl Cabin {
    fn publish(self, out: &mut Vec<Part>, zone: &str) {
        for (name, b, color, rough, metal) in [
            ("panels", self.lining, 0xe4e2d9, 0.53, 0.04),
            ("floor", self.floor, 0x3e4753, 0.86, 0.01),
            ("track", self.steel, 0xbac2c6, 0.34, 0.68),
            ("seats", self.seats, 0x344d6f, 0.88, 0.01),
            ("trim", self.dark, 0x202834, 0.54, 0.03),
            ("lamps", self.lamps, 0xffebc8, 0.27, 0.05),
            ("latches", self.red, 0xc63d27, 0.39, 0.18),
            ("placards", self.labels, 0xffffff, 0.59, 0.03),
            ("mouldings", self.shell, 0xa6a9aa, 0.49, 0.04),
            ("harness", self.fabric, 0x4d5358, 0.88, 0.01),
            ("recess", self.recess, 0x111820, 0.68, 0.02),
            ("polished", self.chrome, 0xeaeef0, 0.21, 0.86),
            ("glass", self.glass, 0x5c8196, 0.16, 0.08),
            ("indicators", self.amber, 0xffb759, 0.25, 0.03),
        ] {
            batch(out, zone, name, b, color, rough, metal);
        }
    }
}

// A rounded rectangle in the YZ plane swept along X. The panels have separate
// inset end faces so grazing light catches the rolled edge around the join.
fn rolled(b: &mut Builder, [x, y, z]: Point, size: Point, radius: f64, lip: f64) {
    let [depth, h, w] = size.map(|v| v * 0.5);
    let radius = radius.min(h * 0.99).min(w * 0.99);
    let lip = lip.min(radius * 0.96).min(depth * 0.96);
    const SEG: usize = 16;
    let mut rings = [[0u32; SEG]; 4];
    for (k, (offset, r, tilt)) in [
        (-depth, radius - lip, -0.93),
        (-depth + lip, radius, -0.22),
        (depth - lip, radius, 0.22),
        (depth, radius - lip, 0.93),
    ]
    .into_iter()
    .enumerate()
    {
        for i in 0..SEG {
            let corner = i / 4;
            let (v, u) = ((corner as f64 + (i % 4) as f64 / 3.) * FRAC_PI_2).sin_cos();
            let t = if corner == 0 || corner == 3 {
                h - radius
            } else {
                radius - h
            };
            let l = if corner < 2 { w - radius } else { radius - w };
            let p = world([x + offset, y + t + r * u, z + l + r * v]);
            let d = (1_f64 - tilt * tilt).sqrt();
            rings[k][i] = b.vertex(
                p,
                [tilt, u * d, v * d],
                [(t + r * u) / (2. * h) + 0.5, (l + r * v) / (2. * w) + 0.5],
            );
        }
    }
    for pair in rings.windows(2) {
        for i in 0..SEG {
            let j = (i + 1) % SEG;
            b.face(pair[0][i], pair[0][j], pair[1][j]);
            b.face(pair[1][j], pair[1][i], pair[0][i]);
        }
    }
    for (k, s) in [(0, -1.), (3, 1.)] {
        let mut ends = [0; SEG];
        for (i, e) in ends.iter_mut().enumerate() {
            let j = rings[k][i] as usize;
            *e = b.vertex(
                b.mesh.positions[j].map(f64::from),
                [s, 0., 0.],
                b.mesh.uvs[j].map(f64::from),
            );
        }
        for i in 1..SEG - 1 {
            if k == 0 {
                b.face(ends[0], ends[i + 1], ends[i])
            } else {
                b.face(ends[0], ends[i], ends[i + 1])
            }
        }
    }
}

fn disc(b: &mut Builder, p: Point, axis: usize, depth: f64, r: f64, segments: usize) {
    let mut tip = p;
    tip[axis] += depth;
    b.cylinder(world(p), world(tip), r * INCH, segments)
}

pub fn passenger(out: &mut Vec<Part>, d: Opening) {
    let (name, x0, x1, rows): (&str, f64, f64, &[f64]) = if d.2 < 450. {
        ("forward", 74., 225., &[178., 208.])
    } else if d.2 > 900. {
        ("aft", 1062., 1252., &[1078., 1109., 1140.])
    } else {
        // The center row sits between the two exit jambs.
        ("overwing", 530., 687., &[544., 568., 608., 650., 676.])
    };
    let mut room = Cabin::default();
    for s in [-1., 1.] {
        sidewall(&mut room.lining, x0, x1, 808.5, 882., s);
        for station in breaks(x0, x1, s).windows(2) {
            let (a, b) = (station[0], station[1]);
            let q = |x: f64, y: f64| at(x, y, s, 2.8);
            let mid = |x, y| world([x, y, 0.]);
            both(
                &mut room.floor,
                [mid(a, 808.5), mid(b, 808.5), q(b, 808.5), q(a, 808.5)],
            );
            for j in 0..6 {
                let t = j as f64 / 6.;
                let u = t + 1. / 6.;
                both(
                    &mut room.lining,
                    [roof(a, s, t), roof(b, s, t), roof(b, s, u), roof(a, s, u)],
                );
            }
        }
        room.furnish_rows(x0, x1, rows, s);
    }
    if name != "overwing" {
        let front = name == "forward";
        let end = if front { x0 } else { x1 };
        let mid = world([end, 808.5, 0.]);
        for s in [-1., 1.] {
            let mut prev = at(end, 808.5, s, 2.8);
            for j in 1..=19 {
                let next = at(end, (808.5 + j as f64 * 4.).min(882.), s, 2.8);
                room.lining.triangle(mid, prev, next);
                prev = next;
            }
            for j in (0..6).rev() {
                let next = roof(end, s, j as f64 / 6.);
                room.lining.triangle(mid, prev, next);
                prev = next;
            }
        }
        room.vestibule(front);
    }
    room.publish(out, name);
}

pub fn hold(out: &mut Vec<Part>, (id, _, x, y, w, h): Opening) {
    let front = id == "cargo-forward";
    let x0 = x - if front { 83. } else { 90. };
    let x1 = x + if front { 120. } else { 86. };
    let top = y + h + 9.2;
    let lower = |u: f64| {
        y - 0.94
            + if front {
                0.
            } else {
                0.198 * (u - x - w / 2. + 3.).max(0.)
            }
    };
    // The aft hold wraps around the port waste-service box, including
    // its recessed backplate. Keep a continuous lining behind both bays.
    const BAY_START: f64 = 1056.;
    const BAY_END: f64 = 1081.;
    const BAY_TOP: f64 = 774.;
    let beside_bay = |a: f64, s: f64| !front && s > 0. && (BAY_START..=BAY_END).contains(&a);
    let half_width = |a: f64, v: f64, s: f64| {
        let z = width(a, v);
        if beside_bay(a, s) {
            z.min(19.65 + 4. * (v - BAY_TOP).max(0.))
        } else {
            z
        }
    };
    let mut fixtures = cargo::Fixtures::default();
    let mut liner = Builder::new();
    let mut trim = Builder::new();
    let mut floor = Builder::new();
    let mut dark = Builder::new();
    let mut light = Builder::new();
    let mut web = Builder::new();
    let mut labels = Builder::new();
    for s in [-1., 1.] {
        let mut cuts = breaks(x0, x1, s);
        if !front && s > 0. {
            cuts.extend([BAY_START, BAY_END]);
            cuts.sort_by(f64::total_cmp);
        }
        for (k, p) in cuts.windows(2).enumerate() {
            let (l, r) = (p[0], p[1]);
            let at_z = |a: f64, t: f64| {
                let u = lower(a) + (top - lower(a)) * t;
                world([a, u, s * half_width(a, u, s)])
            };
            for j in 0..15 {
                let (t, u) = (j as f64 / 15., (j + 1) as f64 / 15.);
                if s < 0.
                    && ((l + r) / 2. - x).abs() < w / 2. + 0.4
                    && u * (top - y) > 0.
                    && t * (top - y) < h + 1.4
                {
                    continue;
                }
                let cell = [at_z(l, t), at_z(r, t), at_z(r, u), at_z(l, u)];
                both(&mut liner, cell);
                fixtures.joint(cell, s, j % 6 == 2, k % 4 == 0);
                if k % 4 == 0 && j == 14 {
                    let pos = [l, top - 0.074, s * half_width(l, top, s) * 0.5];
                    block(&mut liner, pos, [0.57, 0.13, 2. * pos[2].abs()]);
                }
                if j == 0 {
                    for k in 1..5 {
                        let a = l + (r - l) * k as f64 / 5.;
                        dark.tube(&[at_z(a, 0.015), at_z(a, 0.056)], 0.27 * INCH, 6);
                    }
                }
            }
            both(
                &mut floor,
                [
                    world([l, lower(l), 0.]),
                    world([r, lower(r), 0.]),
                    at_z(r, 0.),
                    at_z(l, 0.),
                ],
            );
            both(
                &mut liner,
                [
                    world([l, top, 0.]),
                    world([r, top, 0.]),
                    at_z(r, 1.),
                    at_z(l, 1.),
                ],
            );
            let (a, b) = (s * 15., s * 17.);
            both(
                &mut trim,
                [
                    [l, lower(l) + 0.08, a],
                    [l, lower(l) + 0.08, b],
                    [r, lower(r) + 0.08, b],
                    [r, lower(r) + 0.08, a],
                ]
                .map(world),
            );
            tube(
                &mut dark,
                &[[l, lower(l) + 0.13, s * 16.], [r, lower(r) + 0.13, s * 16.]],
                0.24,
            );
        }
        for i in -3..=4 {
            let u = x + i as f64 * 22.;
            if u > x1 {
                continue;
            }
            let z = if beside_bay(u, s) { 18.36 } else { 20. };
            fixtures.anchor(u, s * z, &lower);
        }
    }
    // A single woven net faces the loading aperture. Offset alternate
    // crossings to keep the horizontal and vertical tapes from fighting.
    let z = if front { 26. } else { 17.4 };
    let point = |u: f64, v: f64| {
        let a = (u * std::f64::consts::PI).sin();
        [
            x + (u - 0.5) * (w + 3.3),
            lower(x) + 2.05 + v * (h - 8.) - 1.05 * a * (1. - 0.38 * v),
            z - 0.62 * a * (v * std::f64::consts::PI).sin(),
        ]
    };
    fixtures.restraints(&point);
    for (ax, n, m) in [(0, 11, 7), (1, 7, 11)] {
        for i in 0..=n {
            let half = if i == 0 || i == n { 0.43 } else { 0.255 };
            let edge = |j, offset| {
                let (a, b) = (i as f64 / n as f64, j as f64 / m as f64);
                let mut p = if ax == 0 { point(a, b) } else { point(b, a) };
                p[ax] += offset;
                p[2] += if (ax + i + j) % 2 == 0 { 0.12 } else { -0.12 };
                world(p)
            };
            for j in 0..m {
                both(
                    &mut web,
                    [
                        edge(j, -half),
                        edge(j, half),
                        edge(j + 1, half),
                        edge(j + 1, -half),
                    ],
                );
            }
        }
    }
    for s in [-1., 1.] {
        let post = x + s * (w / 2. + 5.75);
        fixtures.side_curtain(post, lower(post), top, s);
        tube(&mut trim, &[[post, lower(post), z], [post, top, z]], 0.52);
        for v in [0.02, 0.48, 0.97] {
            let p = point((s + 1.) / 2., v);
            tube(
                &mut trim,
                &[p, [p[0] + s, p[1] + 0.4, z], [post, p[1], z]],
                0.19,
            );
            block(&mut trim, [post, p[1], z], [1.4, 1.8, 1.6]);
        }
    }
    for u in [x0, x1] {
        let s = if u == x0 { 1. } else { -1. };
        fixtures.end_wall(u, top, s);
        tag_x(
            &mut labels,
            if u == x0 { 8 } else { 9 },
            [u + s * 0.15, top - 10., 0.],
            14.,
            2.4,
            s,
        );
        for j in 0..12 {
            let a = lower(u) + (top - lower(u)) * j as f64 / 12.;
            let b = lower(u) + (top - lower(u)) * (j + 1) as f64 / 12.;
            let (v, w) = (width(u, a), width(u, b));
            both(
                &mut liner,
                [[u, a, -v], [u, a, v], [u, b, w], [u, b, -w]].map(world),
            )
        }
    }
    for u in [x - 48., x, x + 45.] {
        fixtures.luminaire(u, top, 22.);
        trim.cylinder(
            world([u, top, 22.]),
            world([u, top - 0.7, 22.]),
            3.8 * INCH,
            18,
        );
        light.cylinder(
            world([u, top - 0.7, 22.]),
            world([u, top - 0.9, 22.]),
            3.2 * INCH,
            18,
        );
    }
    for (i, dy, a) in [(6, top - 4.1, 30.), (7, top - 7.2, 16.)] {
        let z = width(x, dy) - 3.;
        signs::plaque(
            &mut labels,
            i,
            [
                [x + a, dy, z],
                [x - a, dy, z],
                [x - a, dy + 2.52, z],
                [x + a, dy + 2.52, z],
            ]
            .map(world),
        );
    }
    fixtures.publish(out, id);
    for (name, b, c, roughness, metal) in [
        ("liner", liner, 0xdeddd3, 0.59, 0.04),
        ("floor", floor, 0x817e77, 0.63, 0.54),
        ("guides", trim, 0xb9c2c6, 0.38, 0.69),
        ("vents", dark, 0x343b3f, 0.51, 0.24),
        ("lamps", light, 0xffe8be, 0.23, 0.02),
        ("webbing", web, 0x948e80, 0.89, 0.01),
        ("placards", labels, 0xffffff, 0.59, 0.03),
    ] {
        batch(out, id, name, b, c, roughness, metal)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn independent_room_materials_and_clear_loading_path() {
        for i in [0, 2, 4, 8, 9] {
            let d = DOORS[i];
            let mut parts = Vec::new();
            if i < 8 {
                passenger(&mut parts, d)
            } else {
                hold(&mut parts, d)
            }
            let mut ids = std::collections::HashSet::new();
            for part in &parts {
                assert!(ids.insert(&part.id));
                part.mesh.validate().unwrap();
                for p in &part.mesh.positions {
                    let [x, y, z] = contracts::station(p.map(f64::from));
                    assert!(
                        z.abs() < skin(x, y, 1.)[2] / INCH,
                        "{} {x} {y} {z}",
                        part.id
                    );
                }
            }
            let batch = |suffix: &str| parts.iter().find(|p| p.id.ends_with(suffix)).unwrap();
            let metal = if i < 8 { "/track" } else { "/anodised" };
            assert!(batch(metal).metalness >= 0.5);
            if i < 8 {
                assert!(batch("/seats").roughness >= 0.8);
                assert!(batch("/glass").roughness < 0.3);
                if i < 4 {
                    assert!(batch("/harness").roughness >= 0.8);
                    assert!(batch("/polished").metalness >= 0.5);
                }
            } else {
                let (_, _, cx, _, w, _) = d;
                // Leave a corridor for the moving plug, carriers and the
                // loading belt between the outboard jambs and main net.
                for suffix in ["/webbing", "/sling", "/web-stripe"] {
                    let fabric = batch(suffix);
                    assert!(fabric.roughness >= 0.8);
                    for p in &fabric.mesh.positions {
                        let [x, _, z] = contracts::station(p.map(f64::from));
                        assert!(
                            (x - cx).abs() > w * 0.5 + 2. || z > 12.,
                            "{} {x} {z}",
                            fabric.id
                        );
                    }
                }
            }
        }
    }
}
