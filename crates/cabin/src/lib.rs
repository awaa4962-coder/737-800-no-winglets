//! Individually hinged door components and shared static interior zones.
use airframe::{skin, Opening, DOORS};
use contracts::{world, MeshData, Part, Point, INCH};
use geometry::Builder;
use std::f64::consts::FRAC_PI_2;
mod freight;
mod links;
mod travel;
pub use travel::pose as door_pose;
mod rooms;
mod signs;
mod trim;
pub use links::linkage;
pub use signs::placard_rgba;

fn member(id: &str) -> Option<Opening> {
    DOORS.iter().copied().find(|o| o.0 == id)
}
fn emit(parts: &mut Vec<Part>, id: &str, b: Builder, rgb: u32) {
    if !b.mesh.indices.is_empty() {
        let (roughness, metalness) = match rgb {
            0xb9c2c6 => (0.31, 0.66),
            0x253542 => (0.72, 0.02),
            0x9d7040 | 0x4a535c | 0x253d5d => (0.79, 0.01),
            _ => (0.53, 0.08),
        };
        parts.push(Part::new(id, b.finish(), rgb).finish(roughness, metalness))
    }
}
fn ring(cx: f64, cy: f64, w: f64, h: f64, r: f64) -> Vec<[f64; 2]> {
    (0..24)
        .map(|i| {
            let corner = i / 6;
            let a = (corner as f64 + (i % 6) as f64 / 5.) * FRAC_PI_2;
            [
                cx + (w / 2. - r) * if corner == 0 || corner == 3 { 1. } else { -1. } + r * a.cos(),
                cy + (h / 2. - r) * if corner < 2 { 1. } else { -1. } + r * a.sin(),
            ]
        })
        .collect()
}
/// Shared skin seam in station-space inches. Used by both the seals and selection.
pub fn border((id, _, x, y, w, h): Opening) -> Vec<[f64; 2]> {
    ring(
        x,
        y + h / 2.,
        w,
        h,
        if id.starts_with("cargo") { 3. } else { 4. },
    )
}
fn window((id, _, x, y, w, h): Opening) -> [f64; 5] {
    if id.starts_with("exit") {
        [x, 846.08, 9.8, 13.8, 3.22]
    } else {
        // Both dimensions of the observation port scale with the door width.
        [x + w * 0.01, y + h * 0.69, w * 0.216, w * 0.185, 1.66]
    }
}
// Keep the internal release on the narrow land above the reveal.
fn exit_latch(h: f64) -> f64 {
    h - 3.
}
fn at(x: f64, y: f64, side: f64, depth: f64) -> Point {
    let mut p = skin(x, y, side);
    p[2] -= side * depth * INCH;
    p
}
fn both(b: &mut Builder, p: [Point; 4]) {
    let [a, c, d, e] = p;
    b.quad(a, c, d, e);
    b.quad(e, d, c, a);
}
/// Long chords across a curved door can disappear under the fuselage.
fn sample_edges(line: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let mut path = vec![];
    for (&[x, y], &[u, v]) in line.iter().zip(line.iter().cycle().skip(1)) {
        let count = ((x - u).hypot(y - v) / 2.5).ceil() as usize;
        for i in 0..count {
            let t = i as f64 / count as f64;
            path.push([x + t * (u - x), y + t * (v - y)]);
        }
    }
    path
}
/// The loft assigns rectangular strips to each leaf. Return the painted
/// corners to the fixed fuselage before cutting the windows in the leaves.
pub fn fit_doors(parts: &mut [Part]) {
    for d @ (id, s, ..) in DOORS {
        let host = if s > 0. { "body/l" } else { "body/r" };
        let find = |name| parts.iter().position(|p| p.id == name);
        if let (Some(i), Some(j)) = (find(id), find(host)) {
            let [leaf, fixed] = parts.get_disjoint_mut([i, j]).unwrap();
            let mesh = &mut leaf.mesh;
            let inside = split(mesh, &border(d));
            let corners = std::mem::replace(&mut mesh.indices, inside);
            let skin = &mut fixed.mesh;
            for k in corners {
                let j = k as usize;
                skin.indices.push(skin.positions.len() as u32);
                skin.positions.push(mesh.positions[j]);
                skin.normals.push(mesh.normals[j]);
                skin.uvs.push(mesh.uvs[j]);
            }
        }
    }
}
pub fn cut_window(part: &mut Part) {
    let Some(opening) = member(&part.id) else {
        return;
    };
    if opening.0.starts_with("cargo") {
        return;
    }
    let [x, y, w, h, r] = window(opening);
    split(&mut part.mesh, &ring(x, y, w, h, r));
}

/// Return indices inside the convex mask, leaving the outside in the mesh.
/// Both sides reuse each intersection, including the source normals and UVs.
fn split(mesh: &mut MeshData, points: &[[f64; 2]]) -> Vec<u32> {
    let old = std::mem::take(&mut mesh.indices);
    let mut inside = vec![];
    let bounds = [0, 1].map(|k| {
        points
            .iter()
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), p| {
                (lo.min(p[k]), hi.max(p[k]))
            })
    });
    let planes: Vec<_> = points
        .iter()
        .zip(points.iter().cycle().skip(1))
        .map(|(&[x, y], &[u, v])| {
            let inv = 1. / (u - x).hypot(v - y);
            [x, y, (y - v) * inv, (u - x) * inv]
        })
        .collect();
    // Positions in metres have already been rounded to f32.
    const EPS: f64 = 0.00005;
    for &tri in old.as_chunks::<3>().0 {
        let xyz = tri.map(|v| contracts::station(mesh.positions[v as usize].map(f64::from)));
        if bounds
            .into_iter()
            .enumerate()
            .any(|(k, (lo, hi))| xyz.iter().all(|q| q[k] < lo) || xyz.iter().all(|q| q[k] > hi))
        {
            mesh.indices.extend(tri);
            continue;
        }
        if planes
            .iter()
            .all(|&[x, y, a, b]| xyz.iter().all(|q| a * (q[0] - x) + b * (q[1] - y) >= -EPS))
        {
            inside.extend(tri);
            continue;
        }
        let mut inner = tri.to_vec();
        for &[x0, y0, dx, dy] in &planes {
            let mut next = vec![];
            let mut outer = vec![];
            let distances: Vec<_> = inner
                .iter()
                .map(|&v| {
                    let [x, y, _] = contracts::station(mesh.positions[v as usize].map(f64::from));
                    let d = dx * (x - x0) + dy * (y - y0);
                    if d.abs() < EPS {
                        0.
                    } else {
                        d
                    }
                })
                .collect();
            if distances.iter().all(|&d| d >= 0.) {
                continue;
            }
            for j in 0..inner.len() {
                let k = (j + 1) % inner.len();
                let (u, v) = (inner[j], inner[k]);
                let (a, b) = (distances[j], distances[k]);
                if a <= 0. {
                    outer.push(u)
                }
                if a >= 0. {
                    next.push(u)
                }
                if a * b < 0. {
                    let t = (a / (a - b)) as f32;
                    let q = mesh.positions.len() as u32;
                    let (u, v) = (u as usize, v as usize);
                    let mix = |x: f32, y: f32| x + (y - x) * t;
                    mesh.positions
                        .push([0, 1, 2].map(|k| mix(mesh.positions[u][k], mesh.positions[v][k])));
                    mesh.normals
                        .push([0, 1, 2].map(|k| mix(mesh.normals[u][k], mesh.normals[v][k])));
                    mesh.uvs
                        .push([0, 1].map(|k| mix(mesh.uvs[u][k], mesh.uvs[v][k])));
                    next.push(q);
                    outer.push(q);
                }
            }
            for j in 2..outer.len() {
                mesh.indices.extend([outer[0], outer[j - 1], outer[j]]);
            }
            inner = next;
            if inner.len() < 3 {
                break;
            }
        }
        for j in 2..inner.len() {
            inside.extend([inner[0], inner[j - 1], inner[j]]);
        }
    }
    inside
}
/// A flush pull and thumb pad aligned to the local tangent plane. In
/// particular, the cargo grips sit low on the sloping belly of the hull.
fn pull(handle: &mut Builder, dark: &mut Builder, lever: &mut Builder, d: Opening) {
    use geometry::{add, cross, scale, sub, unit};
    let (id, s, x, y, w, h) = d;
    let (py, width, height) = if id.starts_with("cargo") {
        (y + h * 0.49, 7.6, 3.5)
    } else {
        (y + h * 0.54, w * 0.46, 3.25)
    };
    let origin = skin(x, py, s);
    let along = unit(sub(skin(x + 0.1, py, s), origin));
    let normal = unit(cross(along, sub(skin(x, py + 0.1, s), origin)));
    let up = cross(normal, along);
    let q = |[u, v]: [f64; 2], depth| {
        add(
            origin,
            scale(
                add(add(scale(along, u), scale(up, v)), scale(normal, s * depth)),
                INCH,
            ),
        )
    };
    let face = |b: &mut Builder, cx, w, h, r, base, z| {
        let line = ring(cx, 0., w, h, r);
        let centre = q([cx, 0.], z);
        for (&a, &b1) in line.iter().zip(line.iter().cycle().skip(1)) {
            let (l, r) = (q(a, z), q(b1, z));
            b.quad(q(a, base), q(b1, base), r, l);
            if s > 0. {
                b.triangle(centre, l, r)
            } else {
                b.triangle(centre, r, l)
            }
        }
    };
    // Captive stem rises out of the recess as the outside grip turns.
    lever.cylinder(
        q(
            [0., 0.],
            if id.starts_with("cargo") {
                -1.56
            } else {
                -1.13
            },
        ),
        q([0., 0.], 0.37),
        0.33 * INCH,
        18,
    );
    face(handle, 0., width, height, 0.79, -0.22, 0.17);
    face(dark, 0., width - 0.53, height - 0.51, 0.62, 0.17, 0.27);
    face(
        lever,
        -width * 0.075,
        width * 0.67,
        height * 0.48,
        0.43,
        0.27,
        0.46,
    );
    face(
        lever,
        width * 0.323,
        width * 0.20,
        height * 0.62,
        0.27,
        0.27,
        0.43,
    );
}

pub fn frames() -> Vec<Part> {
    let mut parts = vec![];
    let mut seals = Builder::new();
    let mut jamb = Builder::new();
    for d @ (id, s, x, y, w, h) in DOORS {
        let mut handle = Builder::new();
        let mut dark = Builder::new();
        let line = sample_edges(&border(d));
        let q = |p: [f64; 2], dep| at(p[0], p[1], s, dep);
        for i in 0..line.len() {
            let a = line[i];
            let b = line[(i + 1) % line.len()];
            let outer = |p: [f64; 2]| {
                [
                    x + (p[0] - x) * (1. + 0.92 / w),
                    y + h / 2. + (p[1] - y - h / 2.) * (1. + 0.92 / h),
                ]
            };
            both(
                &mut seals,
                [
                    q(a, -0.22),
                    q(b, -0.22),
                    q(outer(b), -0.22),
                    q(outer(a), -0.22),
                ],
            );
            both(
                &mut jamb,
                [q(a, -0.22), q(b, -0.22), q(b, 2.51), q(a, 2.51)],
            );
        }
        if !id.starts_with("cargo") {
            let [cx, cy, w, h, r] = window(d);
            let lip = |dw| ring(cx, cy, w + dw, h + dw, r + dw / 2.);
            let p = |u, v, dep| at(u, v, s, dep);
            trim::loft(&mut handle, &lip(1.10), 0.03, &lip(0.48), -0.20, p);
            trim::loft(&mut dark, &lip(0.48), -0.20, &lip(-0.28), -0.06, p);
            trim::loft(&mut dark, &lip(-0.28), -0.06, &lip(-0.28), 1.63, p);
            let outline = sample_edges(&lip(0.));
            let mut panes = Builder::new();
            for i in 0..outline.len() {
                let a = outline[i];
                let b = outline[(i + 1) % outline.len()];
                for depth in [0.2, 1.45] {
                    let o = at(cx, cy, s, depth);
                    let (l, r) = (q(a, depth), q(b, depth));
                    panes.triangle(o, l, r);
                    panes.triangle(o, r, l);
                }
            }
            // The fan triangles share one smooth tangent at the centre.
            // Keep the two faces opposite even on the tapered aft doors.
            for (v, n) in panes.mesh.positions.iter().zip(&mut panes.mesh.normals) {
                let [u, t, _] = contracts::station(v.map(f64::from));
                let du = geometry::sub(skin(u + 0.1, t, s), skin(u - 0.1, t, s));
                let dv = geometry::sub(skin(u, t + 0.1, s), skin(u, t - 0.1, s));
                let sign = n[2].signum();
                *n = geometry::unit(geometry::cross(du, dv)).map(|k| sign * k as f32);
            }
            let mut glass =
                Part::new(format!("{id}/glass"), panes.finish(), 0x9dbac4).finish(0.13, 0.10);
            glass.opacity = 0.155;
            parts.push(glass);
        }
        // The overwing push plate is flush and retains the painted surface.
        if !id.starts_with("exit") {
            let mut lever = Builder::new();
            pull(&mut handle, &mut dark, &mut lever, d);
            emit(&mut parts, &format!("{id}/pull"), lever, 0xb9c2c6);
        }
        if id.starts_with("door") {
            let gutter: Vec<_> = (0..=16)
                .map(|i| {
                    let t = i as f64 / 16.;
                    at(
                        x + (t - 0.5) * (w + 5.),
                        y + h + 2.15 + 0.55 * (std::f64::consts::PI * t).sin(),
                        s,
                        -0.29,
                    )
                })
                .collect();
            jamb.tube(&gutter, 0.19 * INCH, 7);
        }
        emit(&mut parts, &format!("{id}/hardware"), handle, 0xb9c2c6);
        emit(&mut parts, &format!("{id}/recess"), dark, 0x344248);
    }
    emit(&mut parts, "cabin/perimeter", seals, 0x454f57);
    emit(&mut parts, "cabin/jamb", jamb, 0xb9c2c6);
    parts
}

/// A vestibule is a single lazy unit. Its opposite closed door remains visible
/// from inside, while each moving leaf retains the ID used by the hinge system.
pub fn owner(index: usize) -> usize {
    match index {
        1 | 2 => 1,
        3 | 4 => 3,
        5..=8 => 5,
        _ => index,
    }
}
pub fn active(index: usize, mut visible: impl FnMut(usize) -> bool) -> bool {
    let i = owner(index);
    match i {
        1 | 3 => visible(i) || visible(i + 1),
        5 => (5..=8).any(visible),
        _ => visible(i),
    }
}
pub fn interior(id: &str) -> Vec<Part> {
    let Some(index) = DOORS.iter().position(|d| d.0 == id) else {
        return vec![];
    };
    let key = owner(index + 1);
    let mut out = vec![];
    if key < 9 {
        rooms::passenger(&mut out, DOORS[key - 1]);
    }
    if key >= 9 {
        rooms::hold(&mut out, DOORS[key - 1]);
    }
    for (j, &door) in DOORS.iter().enumerate() {
        if owner(j + 1) == key {
            out.extend(leaf(door.0));
        }
    }
    out
}

/// The door with its own jamb is committed on request. Adjacent leaves and the
/// shared room are separate upload units, never duplicated on reverse/reopen.
#[derive(Default)]
pub struct CabinJobs(u32);
impl CabinJobs {
    pub fn pending(&self, key: usize) -> bool {
        self.0 & (1 << key) == 0
    }
    pub fn complete(&mut self, key: usize) {
        self.0 |= 1 << key;
    }
    pub fn next(&self, door: usize) -> Option<usize> {
        let zone = owner(door);
        [door, 10 + zone]
            .into_iter()
            .chain((1..=8).filter(|i| owner(*i) == zone))
            .find(|&i| self.pending(i))
    }
    pub fn build(key: usize) -> (usize, Vec<Part>) {
        if key <= 10 {
            return (owner(key), leaf(DOORS[key - 1].0));
        }
        let zone = key - 10;
        let mut parts = vec![];
        if zone < 9 {
            rooms::passenger(&mut parts, DOORS[zone - 1]);
        } else {
            rooms::hold(&mut parts, DOORS[zone - 1]);
        }
        (zone, parts)
    }
}

fn leaf(id: &str) -> Vec<Part> {
    let Some(d @ (_, s, x, y, w, h)) = member(id) else {
        return vec![];
    };
    let mut out = vec![];
    let mut trim = Builder::new();

    let mut hardware = Builder::new();

    let p = |dx, dy, dep| at(x + dx, y + dy, s, dep);
    for side in [-1., 1.] {
        for step in [0.22, 0.53, 0.79] {
            let (dx, dy) = (side * (w / 2. + 1.56), step * h);
            // The lower aft cargo wall curves sharply below each stop.
            let mount = if id.starts_with("cargo") { 3.5 } else { 2.46 };
            hardware.cuboid(p(dx, dy, mount), [1.8 * INCH, 2.7 * INCH, 1.38 * INCH]);
            hardware.cylinder(
                p(dx, dy - 0.65, 3.34),
                p(dx, dy + 0.67, 3.34),
                0.31 * INCH,
                8,
            );
        }
        hardware.cuboid(
            p(side * w * 0.34, 0.3, 3.5),
            [2.2 * INCH, 0.88 * INCH, 2.7 * INCH],
        );
    }
    // The outboard lip follows the skin at *both* elevations. A flat sill
    // based on the centre protrudes through the taper at the ends.
    let sill = |u| {
        [
            p(u, -0.60, 0.42),
            p(u, 0.06, 0.42),
            p(u, 0.06, 6.),
            p(u, -0.60, 6.),
        ]
    };
    let mut l = sill(-w / 2.);
    hardware.quad(l[0], l[1], l[2], l[3]);
    for i in 1..=12 {
        let r = sill(w * (i as f64 / 12. - 0.5));
        for j in 0..4 {
            let k = (j + 1) % 4;
            hardware.quad(l[j], r[j], r[k], l[k]);
        }
        l = r;
    }
    hardware.quad(l[3], l[2], l[1], l[0]);
    let cargo = id.starts_with("cargo");
    if cargo {
        let contour = border(d);
        let path = sample_edges(&contour);
        for (&[u, v], &[a, b]) in path.iter().zip(path.iter().cycle().skip(1)) {
            let q = |x, y, z| at(x, y, s, z);
            trim.quad(q(u, v, 0.), q(u, v, 1.), q(a, b, 1.), q(a, b, 0.));
        }
        // Join matching stations of the rounded top and bottom corners.
        let mut rows = vec![];
        for &[u, v] in &contour[18..24] {
            rows.push([u - x, v - y]);
        }
        for i in 1..12 {
            rows.push([w / 2., 3. + (h - 6.) * i as f64 / 12.]);
        }
        for &[u, v] in &contour[0..6] {
            rows.push([u - x, v - y]);
        }
        for line in rows.windows(2) {
            let point = |row: usize, k: usize| {
                let [r, t] = line[row];
                p(r * (k as f64 / 3. - 1.), t, 1.)
            };
            for k in 0..6 {
                trim.quad(point(0, k), point(0, k + 1), point(1, k + 1), point(1, k));
            }
        }
        freight::fit(&mut out, d);
    } else {
        trim::door(&mut out, d);
        links::build(&mut out, d, &mut hardware);
    }
    emit(&mut out, &format!("{id}/liner"), trim, 0xc9c5b6);
    emit(&mut out, &format!("jamb/{id}"), hardware, 0xb9c2c6);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stowed_cargo_plugs_clear_the_restraint_net() {
        for &(id, s, x, y, _, h) in &DOORS[8..] {
            let parts = interior(id);
            let net = parts.iter().find(|p| p.id.ends_with("/webbing")).unwrap();
            let limit = net
                .mesh
                .positions
                .iter()
                .map(|v| f64::from(v[2]))
                .fold(f64::INFINITY, f64::min);
            let stowed = travel::pose((id, s, x, y, 48., h), id, 1.);
            for p in parts.iter().filter(|p| p.id.starts_with(id)) {
                for v in &p.mesh.positions {
                    let tip = contracts::transform(stowed, v.map(f64::from));
                    assert!(tip[2] < limit - INCH, "{} {tip:?}", p.id);
                }
            }
        }
    }

    #[test]
    fn aft_rooms_clear_the_waste_service_bay_and_apu_inlet() {
        // Measured bounds in station inches, rounded outwards to include
        // the swinging lids. Test whole faces spanning each service bay.
        for (door, lo, hi) in [
            ("cargo-aft", [1056.8, 746.4, 20.2], [1080.6, 770.3, 35.2]),
            ("door-l2", [1214.2, 817.7, -58.3], [1243.9, 841.6, -27.5]),
        ] {
            for part in interior(door) {
                let m = &part.mesh;
                for tri in m.indices.as_chunks::<3>().0 {
                    let pts = tri.map(|i| {
                        contracts::station(contracts::transform(
                            part.model,
                            m.positions[i as usize].map(f64::from),
                        ))
                    });
                    assert!(
                        (0..3).any(|k| pts.iter().all(|p| p[k] < lo[k])
                            || pts.iter().all(|p| p[k] > hi[k])),
                        "{} overlaps service bay: {pts:?}",
                        part.id
                    );
                }
            }
        }
    }

    #[test]
    fn observation_ports_share_the_glazing_outline_and_cut() {
        let frames = frames();
        let mut shell = airframe::build(&[]);
        fit_doors(&mut shell);
        for &d @ (id, _, _, _, w, _) in &DOORS[..4] {
            let [cx, cy, ww, hh, _] = window(d);
            let pane = frames
                .iter()
                .find(|p| p.id == format!("{id}/glass"))
                .unwrap();
            let extent = |k: usize, mid: f64| {
                pane.mesh
                    .positions
                    .iter()
                    .map(|v| (contracts::station(v.map(f64::from))[k] - mid).abs() * 2.)
                    .fold(0., f64::max)
            };
            assert!((extent(0, cx) - w * 0.216).abs() < 0.0001);
            assert!((extent(1, cy) - w * 0.185).abs() < 0.0001);
            let plug = shell.iter_mut().find(|p| p.id == id).unwrap();
            cut_window(plug);
            let inside = leaf(id);
            // Check sight lines near all four sides, including the interior
            // reveal, so a solid panel behind the transparent glass fails.
            for p in frames.iter().chain(&inside).chain(std::iter::once(&*plug)) {
                if !p.id.starts_with(id) || p.id.ends_with("/glass") {
                    continue;
                }
                for tri in p.mesh.indices.as_chunks::<3>().0 {
                    let pts = tri.map(|i| {
                        contracts::station(contracts::transform(
                            p.model,
                            p.mesh.positions[i as usize].map(f64::from),
                        ))
                    });
                    for (u, v) in [
                        (0., 0.),
                        (ww * 0.4, 0.),
                        (-ww * 0.4, 0.),
                        (0., hh * 0.4),
                        (0., -hh * 0.4),
                    ] {
                        let signs = [0, 1, 2].map(|i| {
                            let ([a, b, _], [c, d, _]) = (pts[i], pts[(i + 1) % 3]);
                            (c - a) * (cy + v - b) - (d - b) * (cx + u - a)
                        });
                        if signs.iter().all(|s| s.abs() < 1e-8) {
                            continue;
                        }
                        assert!(
                            signs.iter().any(|&s| s < -1e-8) && signs.iter().any(|&s| s > 1e-8),
                            "{} {pts:?}",
                            p.id
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn external_grips_are_short_and_leave_the_push_panels_clear() {
        let frames = frames();
        for &(id, _, x, y, _, h) in &DOORS[4..] {
            for p in frames.iter().filter(|p| p.id.starts_with(id)) {
                for &v in &p.mesh.positions {
                    let [u, t, _] = contracts::station(v.map(f64::from));
                    if id.starts_with("exit") {
                        assert!(t < y + h - 5.28, "{id} {t}");
                    } else {
                        assert!(
                            (u - x).abs() < 4. && (t - y - h * 0.49).abs() < 2.0,
                            "{id} {u} {t}"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn overwing_seats_clear_the_exits_and_handles_clear_the_windows() {
        let parts = interior("exit-lf");
        for &d @ (id, _, x, _, w, _) in &DOORS[4..8] {
            for name in ["room/overwing/seats", "room/overwing/trim"] {
                let seats = parts.iter().find(|p| p.id == name).unwrap();
                for p in &seats.mesh.positions {
                    let sx = contracts::station(p.map(f64::from))[0];
                    assert!((sx - x).abs() > w / 2. + 0.4, "{id} {name} {sx}");
                }
            }
            let [_, cy, _, h, _] = window(d);
            let handles = parts
                .iter()
                .find(|p| p.id == format!("{id}/handles"))
                .unwrap();
            for p in &handles.mesh.positions {
                let y = contracts::station(p.map(f64::from))[1];
                assert!((y - cy).abs() > h / 2. + 1.225, "{id} {y}");
            }
        }
    }

    #[test]
    fn rounded_leaves_return_painted_corners_without_losing_area() {
        let mut parts = airframe::build(&[]);
        let area = |m: &MeshData| {
            m.indices
                .as_chunks::<3>()
                .0
                .iter()
                .map(|tri| {
                    let [a, b, c] =
                        tri.map(|v| contracts::station(m.positions[v as usize].map(f64::from)));
                    ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).abs() / 2.
                })
                .sum::<f64>()
        };
        let before: Vec<_> = parts
            .iter()
            .map(|p| (area(&p.mesh), p.mesh.positions.len()))
            .collect();
        fit_doors(&mut parts);
        for sign in [1., -1.] {
            let host = if sign > 0. { "body/l" } else { "body/r" };
            let i = parts.iter().position(|p| p.id == host).unwrap();
            let body = &parts[i].mesh;
            let mut delta = area(body) - before[i].0;
            for k in before[i].1..body.positions.len() {
                let [x, y, _] = contracts::station(body.positions[k].map(f64::from));
                let uv = airframe::uv(x, y);
                assert!((0..2).all(|j| (body.uvs[k][j] as f64 - uv[j]).abs() < 1e-6));
            }
            for door in DOORS.iter().copied().filter(|d| d.1 == sign) {
                let i = parts.iter().position(|p| p.id == door.0).unwrap();
                let leaf = &parts[i].mesh;
                let ring = border(door);
                for &v in &leaf.indices {
                    let [x, y, _] = contracts::station(leaf.positions[v as usize].map(f64::from));
                    for (&a, &b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
                        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
                        assert!(
                            dx * (y - a[1]) - dy * (x - a[0]) >= -0.0001 * dx.hypot(dy),
                            "{} {x} {y}",
                            door.0
                        );
                    }
                }
                delta += area(leaf) - before[i].0;
            }
            assert!(delta.abs() < 0.01, "{host} area change {delta}");
        }
    }

    #[test]
    fn sills_slide_packs_and_cargo_nets_stay_within_the_skin() {
        for key in [1, 3, 5, 9, 10] {
            for part in interior(DOORS[key - 1].0) {
                let lip = if part.id.ends_with("/seal") || part.id.ends_with("/threshold") {
                    0.27
                } else {
                    0.
                };
                for p in part.mesh.positions {
                    let [x, y, z] =
                        contracts::station(contracts::transform(part.model, p.map(f64::from)));
                    let width = skin(x, y, 1.)[2] / INCH;
                    assert!(
                        z.abs() < width + lip + 0.0001,
                        "{} {x} {y} {z} > {width}",
                        part.id
                    );
                }
            }
        }
    }

    #[test]
    fn phased_interiors_equal_full_build_and_reopen_once() {
        for door in 1..=10 {
            let mut jobs = CabinJobs::default();
            assert_eq!(jobs.next(door), Some(door));
            let mut staged = vec![];
            while let Some(k) = jobs.next(door) {
                let (zone, parts) = CabinJobs::build(k);
                assert_eq!(owner(door), zone);
                staged.extend(parts);
                jobs.complete(k);
            }
            let fingerprint = |parts: Vec<Part>| {
                let mut v = parts
                    .into_iter()
                    .map(|p| (p.id, p.mesh.indices.len()))
                    .collect::<Vec<_>>();
                v.sort();
                v
            };
            assert_eq!(
                fingerprint(staged),
                fingerprint(interior(DOORS[door - 1].0))
            );
            for other in 1..=10 {
                if owner(other) == owner(door) {
                    assert_eq!(jobs.next(other), None)
                }
            }
        }
    }

    #[test]
    fn opposite_leaf_and_jamb_survive_independent_close() {
        for key in [1, 3, 5, 9, 10] {
            let meshes = interior(DOORS[key - 1].0);
            for (i, d) in DOORS.iter().enumerate() {
                let expected = owner(i + 1) == key;
                assert_eq!(active(key, |j| j == i + 1), expected);
                assert_eq!(
                    meshes.iter().any(|p| p.id == format!("{}/liner", d.0)),
                    expected
                );
                if expected && key < 9 {
                    assert!(meshes.iter().any(|p| p.id == format!("jamb/{}/seal", d.0)));
                }
            }
            assert!(!active(key, |_| false));
            for part in meshes {
                assert!(part.mesh.positions.iter().flatten().all(|x| x.is_finite()));
                assert!(part
                    .mesh
                    .indices
                    .iter()
                    .all(|&i| (i as usize) < part.mesh.positions.len()));
            }
        }
    }
    #[test]
    fn arming_and_exit_labels_clear_moulding_on_all_leaf_sizes() {
        for (id, s, _, _, _, _) in DOORS[..4].iter().copied() {
            let parts = leaf(id);
            let labels = parts
                .iter()
                .find(|p| p.id == format!("{id}/placards"))
                .unwrap();
            assert_eq!(labels.mesh.positions.len(), 20);
            for p in labels.mesh.positions.iter().take(8) {
                let [x, y, _] = contracts::station(p.map(f64::from));
                let clearance = s * (at(x, y, s, 2.19)[2] - f64::from(p[2]));
                assert!(clearance > 0.002);
            }
        }
    }
}
