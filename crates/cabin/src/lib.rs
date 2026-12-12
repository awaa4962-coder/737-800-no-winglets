//! Individually hinged door components and shared static interior zones.
use airframe::{skin, Opening, DOORS};
use contracts::{world, Part, Point, INCH};
use geometry::Builder;
use std::f64::consts::FRAC_PI_2;
mod rooms;
mod signs;
mod trim;
pub use signs::placard_rgba;

fn member(id: &str) -> Option<Opening> {
    DOORS.iter().copied().find(|o| o.0 == id)
}
fn emit(parts: &mut Vec<Part>, id: &str, b: Builder, rgb: u32) {
    if !b.mesh.indices.is_empty() {
        let (roughness, metalness) = match rgb {
            0xb9c2c6 => (0.31, 0.66),
            0x253542 => (0.72, 0.02),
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
        [x + w * 0.01, y + h * 0.69, w * 0.216, h * 0.185, 1.66]
    }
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
/// Subtract a convex port while interpolating the exact host shell UVs.
/// Positions in this stream are already in world metres.
pub fn cut_window(part: &mut Part) {
    let Some(opening) = member(&part.id) else {
        return;
    };
    if opening.0.starts_with("cargo") {
        return;
    }
    let [x, y, w, h, r] = window(opening);
    let points = ring(x, y, w, h, r);
    let mesh = &mut part.mesh;
    let old = std::mem::take(&mut mesh.indices);
    for &tri in old.as_chunks::<3>().0 {
        let xyz = tri.map(|v| contracts::station(mesh.positions[v as usize].map(f64::from)));
        if [0, 1].into_iter().any(|k| {
            let (center, l) = if k == 0 { (x, w) } else { (y, h) };
            xyz.iter().all(|q| q[k] < center - l / 2.) || xyz.iter().all(|q| q[k] > center + l / 2.)
        }) {
            mesh.indices.extend(tri);
            continue;
        }
        let mut inner = tri.to_vec();
        for i in 0..points.len() {
            let [x0, y0] = points[i];
            let [x1, y1] = points[(i + 1) % points.len()];
            let mut next = vec![];
            let mut outer = vec![];
            let distances: Vec<_> = inner
                .iter()
                .map(|&v| {
                    let [x, y, _] = contracts::station(mesh.positions[v as usize].map(f64::from));
                    (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0)
                })
                .collect();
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
    }
}
pub fn frames() -> Vec<Part> {
    let mut parts = vec![];
    let mut seals = Builder::new();
    let mut jamb = Builder::new();
    for d @ (id, s, x, y, w, h) in DOORS {
        let mut handle = Builder::new();
        let mut dark = Builder::new();
        let line = border(d);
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
            both(&mut jamb, [q(a, 0.), q(b, 0.), q(b, 2.4), q(a, 2.4)]);
        }
        let is_exit = id.starts_with("exit");
        if !id.starts_with("cargo") {
            let [cx, cy, w, h, r] = window(d);
            let outline = ring(cx, cy, w, h, r);
            let mut panes = Builder::new();
            for i in 0..outline.len() {
                let a = outline[i];
                let b = outline[(i + 1) % outline.len()];
                let edge = |p: [f64; 2]| [cx + (p[0] - cx) * 1.18, cy + (p[1] - cy) * 1.12];
                both(
                    &mut handle,
                    [
                        q(a, -0.18),
                        q(b, -0.18),
                        q(edge(b), -0.18),
                        q(edge(a), -0.18),
                    ],
                );
                both(
                    &mut dark,
                    [q(a, -0.16), q(a, 1.68), q(b, 1.68), q(b, -0.16)],
                );
                for depth in [0.2, 1.45] {
                    let o = at(cx, cy, s, depth);
                    let (l, r) = (q(a, depth), q(b, depth));
                    panes.triangle(o, l, r);
                    panes.triangle(o, r, l);
                }
            }
            let mut glass =
                Part::new(format!("{id}/glass"), panes.finish(), 0x8faec2).finish(0.13, 0.10);
            glass.opacity = 0.31;
            parts.push(glass);
        }
        let py = y + h * if is_exit { 0.86 } else { 0.46 };
        let hw = w * 0.18;
        dark.cuboid(
            at(x, py, s, -0.23),
            [hw * 2.4 * INCH, 2.85 * INCH, 0.24 * INCH],
        );
        handle.cylinder(
            at(x - hw, py, s, -0.56),
            at(x + hw, py, s, -0.56),
            0.53 * INCH,
            10,
        );
        for dx in [-hw, hw] {
            handle.cylinder(
                at(x + dx, py, s, -0.2),
                at(x + dx, py, s, -0.58),
                0.5 * INCH,
                8,
            );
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
    let mut bright = Builder::new();

    let mut hardware = Builder::new();

    let p = |dx, dy, dep| at(x + dx, y + dy, s, dep);
    for side in [-1., 1.] {
        for step in [0.22, 0.53, 0.79] {
            let (dx, dy) = (side * (w / 2. + 1.56), step * h);
            hardware.cuboid(p(dx, dy, 2.46), [1.8 * INCH, 2.7 * INCH, 1.38 * INCH]);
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
    hardware.cuboid(p(0., -0.27, 3.), [w * INCH, 0.66 * INCH, 6. * INCH]);
    let cargo = id.starts_with("cargo");
    if cargo {
        for i in 0..12 {
            let t = h * i as f64 / 12.;
            let z = h * (i + 1) as f64 / 12.;
            both(
                &mut trim,
                [
                    p(-w / 2., t, 1.),
                    p(w / 2., t, 1.),
                    p(w / 2., z, 1.),
                    p(-w / 2., z, 1.),
                ],
            );
            if i % 3 == 1 {
                bright.cylinder(p(-w / 2., t, 1.32), p(w / 2., t, 1.32), 0.38 * INCH, 8);
            }
        }
        for side in [-1., 1.] {
            bright.cylinder(
                p(side * w * 0.47, h - 1., 0.),
                p(side * w * 0.47, h - 1., 2.),
                0.75 * INCH,
                12,
            );
        }
    } else {
        trim::door(&mut out, d);
    }
    for (name, b, c) in [("liner", trim, 0xe5e3d9), ("handles", bright, 0xb9c2c6)] {
        emit(&mut out, &format!("{id}/{name}"), b, c)
    }
    emit(&mut out, &format!("jamb/{id}"), hardware, 0xb9c2c6);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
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
