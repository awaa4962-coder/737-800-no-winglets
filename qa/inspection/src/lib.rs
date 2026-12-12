//! Independent station-space measurements for native production meshes.
//! Tests never consult production pickers, collision checks or visibility.
//! Right-handed coordinates, CAD inches in airframe checks and metres for
//! the segment intersection kernel. Ignore boundary-only contact.
#![cfg(test)]
mod apertures;
use contracts::{Mat4, Part, Point, Side, IDENTITY};
use std::f64::consts::TAU;
const INCH: f64 = 0.0254;
type Triangle = [Point; 3];

fn sub(a: Point, b: Point) -> Point {
    std::array::from_fn(|i| a[i] - b[i])
}
fn dot(a: Point, b: Point) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: Point, b: Point) -> Point {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn len(a: Point) -> f64 {
    dot(a, a).sqrt()
}
fn m(p: Point) -> Point {
    sub(p, [708.5, 694.75, 0.]).map(|v| v * INCH)
}
fn station(p: Point) -> Point {
    [708.5 + p[0] / INCH, 694.75 + p[1] / INCH, p[2] / INCH]
}
fn project(t: Mat4, v: Point) -> Point {
    [0, 1, 2].map(|row| {
        t[12 + row] as f64
            + t[row] as f64 * v[0]
            + t[row + 4] as f64 * v[1]
            + t[row + 8] as f64 * v[2]
    })
}
fn rigid(t: Mat4) -> bool {
    let cols = [0, 4, 8].map(|j| [t[j] as f64, t[j + 1] as f64, t[j + 2] as f64]);
    (dot(cross(cols[0], cols[1]), cols[2]) - 1.).abs() < 1e-5
        && cols.iter().all(|v| (len(*v) - 1.).abs() < 1e-5)
}
fn at<'a>(parts: &'a [Part], key: &str) -> &'a Part {
    parts
        .iter()
        .find(|p| p.id == key)
        .unwrap_or_else(|| panic!("missing {key}"))
}
fn tris(p: &Part, t: Mat4) -> impl Iterator<Item = Triangle> + '_ {
    p.mesh
        .indices
        .as_chunks::<3>()
        .0
        .iter()
        .map(move |v| v.map(|j| project(t, p.mesh.positions[j as usize].map(f64::from))))
}
fn hit([a, b, c]: Triangle, p: Point, q: Point) -> Option<f64> {
    let (ray, e1, e2) = (sub(q, p), sub(b, a), sub(c, a));
    let h = cross(ray, e2);
    let det = dot(e1, h);
    if det.abs() < 1e-13 {
        return None;
    }
    let s = sub(p, a);
    let u = dot(s, h) / det;
    if !(-1e-8..=1.00000001).contains(&u) {
        return None;
    }
    let k = cross(s, e1);
    let v = dot(ray, k) / det;
    if v < -1e-8 || v + u > 1.00000001 {
        return None;
    }
    let d = dot(e2, k) / det;
    (1e-6..0.999999).contains(&d).then_some(d)
}
fn cuts(a: Triangle, b: Triangle) -> bool {
    (0..3).any(|i| hit(a, b[i], b[(i + 1) % 3]).is_some() || hit(b, a[i], a[(i + 1) % 3]).is_some())
}
fn interference(a: impl Iterator<Item = Triangle>, b: &[Triangle]) -> usize {
    a.filter(|t| {
        b.iter().any(|u| {
            (0..3).all(|i| {
                let (lo, hi) = (
                    t[0][i].min(t[1][i]).min(t[2][i]),
                    t[0][i].max(t[1][i]).max(t[2][i]),
                );
                !(u.iter().all(|v| v[i] < lo) || u.iter().all(|v| v[i] > hi))
            }) && cuts(*t, *u)
        })
    })
    .count()
}
fn flight() -> Vec<Part> {
    let mut parts = airframe::build(&[]);
    for p in &mut parts {
        cabin::cut_window(p);
        if p.id.starts_with("body/") || p.id.starts_with("wing/") {
            gear::cut_wells(&mut p.mesh, true);
        }
    }
    service::cut_host(&mut parts);
    parts.extend(gear::build_with_body(&parts));
    parts.extend(cabin::frames());
    parts
}
#[test]
fn rejects_negative_fixtures() {
    let mut flipped = IDENTITY;
    flipped[10] = -1.;
    assert!(!rigid(flipped));
    let a = [[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]];
    let b = [[0.1, 0.1, -1.], [0.1, 0.1, 1.], [0., 0.3, 1.]];
    assert!(cuts(a, b));
    assert_eq!(hit(a, b[0], b[1]), Some(0.5));
    assert!(!cuts(a, b.map(|p| [p[0] + 1., p[1], p[2]])));
}
#[test]
fn exhaust_576() {
    let mut struts = 0;
    let mut obstructed = std::collections::BTreeMap::new();
    for side in [Side::Left, Side::Right] {
        let parts = powerplant::build(side, false);
        // Original verify.cjs start/end stations, independent of any model constants.
        let start = (654.357 - 496.4) * INCH - 1.42;
        let end = (610.410 - 496.4) * INCH - 1.42;
        let faces: Vec<_> = parts
            .iter()
            .flat_map(|part| {
                tris(part, part.model)
                    .enumerate()
                    .filter(|(_, f)| f.iter().any(|v| v[0] >= end))
                    .map(move |(i, f)| {
                        let j = 3 * i as u32;
                        let id = part
                            .ranges
                            .iter()
                            .find(|r| j >= r.start && j < r.start + r.count)
                            .map_or(&part.id, |r| &r.inspect_id);
                        (id.as_str(), f)
                    })
            })
            .collect();
        for i in 0..72 {
            let a = TAU * (i as f64 + 0.19) / 72.;
            for r in [11.286304, 11.403059, 11.519814, 11.636569] {
                let (y, z) = ((-0.778366 + r * a.sin()) * INCH, r * a.cos() * INCH);
                let mut strut = false;
                for &(id, f) in &faces {
                    if hit(f, [start, y, z], [end, y, z]).is_some() {
                        if id.ends_with("rear-frame-strut") {
                            strut = true
                        } else {
                            *obstructed.entry(id.to_string()).or_insert(0) += 1;
                        }
                    }
                }
                if strut {
                    struts += 1;
                }
            }
        }
    }
    println!(
        "exhaust survey: {} struts, {:?} other intersections",
        struts, obstructed
    );
    assert!(obstructed.is_empty() && struts > 0 && 576 - struts >= 450);
}
#[test]
fn static_gear_dimensions_and_chines() {
    let parts = gear::build();
    let mut xz = vec![];
    for p in parts.iter().filter(|p| p.id.ends_with("/tire")) {
        let xyz: Vec<_> = p
            .mesh
            .positions
            .iter()
            .map(|p| station(p.map(f64::from)))
            .collect();
        let mm = |k: usize| {
            xyz.iter()
                .map(|p| p[k])
                .fold((f64::INFINITY, f64::NEG_INFINITY), |(l, r), x| {
                    (l.min(x), r.max(x))
                })
        };
        let ((x0, x1), (y0, y1), (z0, z1)) = (mm(0), mm(1), mm(2));
        let nose = p.id.contains("nose");
        let (diameter, width, spacing) = if nose {
            (27., 7.75, 16.)
        } else {
            (44.5, 16.5, 34.)
        };
        let (x, y, z) = ((x0 + x1) / 2., (y0 + y1) / 2., (z0 + z1) / 2.);
        xz.push((x, z));
        assert!((y1 - y0 - diameter).abs() < 0.0001 && (z1 - z0 - width - spacing).abs() < 0.0001);
        for sign in [-1., 1.] {
            let (mut lip, mut outer, mut inner) = (0f64, 0f64, 0f64);
            for v in &xyz {
                let r = (v[0] - x).hypot(v[1] - y) * 2. / diameter;
                let u = sign * (v[2] - z) - 8.;
                if r > 0.876 && r < 0.892 {
                    lip = lip.max(u)
                }
                if r > 0.92 && r < 0.931 && u.abs() < 4. {
                    outer = outer.max(u);
                    inner = inner.max(-u);
                }
            }
            if nose {
                assert!(lip > 3.84 && lip - outer > 0.55 && inner > outer);
            }
        }
        for i in 0..=10 {
            assert!(rigid(gear::pose(&p.id, i as f64 / 10.)));
        }
    }
    xz.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
    assert!(
        xz.len() == 3
            && (xz[1].0 - xz[0].0 - 614.).abs() < 0.0001
            && (xz[2].1 - xz[1].1 - 225.).abs() < 0.0001
    );
}
#[test]
fn portals_and_keel() {
    let parts = flight();
    let top = |x, z, id: &str| {
        let (p, q) = (m([x, 680., z]), m([x, 950., z]));
        parts
            .iter()
            .filter(|v| v.id.starts_with(id))
            .flat_map(|v| tris(v, IDENTITY))
            .filter_map(|t| hit(t, p, q))
            .map(|t| 680. + 270. * t)
            .fold(f64::INFINITY, f64::min)
    };
    for (x, z) in [(64., 0.), (704., 33.), (704., -33.)] {
        let (a, b) = (top(x, z, "wheel-well-liner"), top(x, z, "body/"));
        println!("well {x},{z} roof {a}, body {b}");
        assert!(a + 5. < b);
    }
    assert!(top(704., 0., "body/") < 780. && top(704., 0., "wheel-well-liner") == f64::INFINITY);
    let mut samples = 0;
    for side in ["r", "l"] {
        let p = at(&parts, &format!("gear/nose-door/{side}"));
        for x in [
            25., 26., 28., 32., 37., 44., 52., 62., 73., 84., 93., 100., 104., 105.,
        ] {
            let skin = p
                .ranges
                .iter()
                .find(|r| r.inspect_id.starts_with("nose-door-skin/"))
                .unwrap();
            let v = p.mesh.indices[skin.start as usize..(skin.start + skin.count) as usize]
                .iter()
                .map(|i| station(p.mesh.positions[*i as usize].map(f64::from)))
                .filter(|q| (q[0] - x).abs() < 0.0002)
                .max_by(|a, b| {
                    a[1].total_cmp(&b[1])
                        .then(a[2].abs().total_cmp(&b[2].abs()))
                })
                .unwrap();
            let gap = top(x, v[2] + 0.12 * v[2].signum(), "body/") - v[1];
            assert!((0.0..0.15).contains(&gap), "hinge {side} {v:?} {gap}");
            samples += 1;
        }
    }
    assert_eq!(samples, 28);
}
#[test]
fn panel_portals_and_material() {
    let parts = flight();
    let mut issues = vec![];
    assert_eq!(service::PANELS.len(), 12);
    for panel in service::PANELS {
        let p = at(&parts, panel.id);
        let host = if panel.id == "pressure-refuel" {
            "wing/r"
        } else {
            "body/"
        };
        let face = parts.iter().find(|h| h.id.starts_with(host)).unwrap();
        assert_eq!(
            (p.rgb, p.roughness, p.metalness),
            (face.rgb, face.roughness, face.metalness)
        );
        let cen = panel.point(0., 0.);
        let n = cross(
            sub(panel.point(0.2, 0.), cen),
            sub(panel.point(0., 0.2), cen),
        );
        let d = n.map(|v| v / len(n) * 0.04);
        let (o, q) = (sub(cen, d), sub(cen, d.map(|c| -c)));
        // The center now crosses a tooth of the aft half of the split valve.
        // Keep the center probe and include BOTH real shutters at every pose.
        let mut leaves = vec![p];
        if panel.id == "outflow-valve" {
            leaves.push(at(&parts, "outflow-valve/aft-lid"));
        }
        if !leaves
            .iter()
            .any(|d| tris(d, IDENTITY).any(|t| hit(t, o, q).is_some()))
        {
            issues.push((panel.id, "missing lid"))
        }
        if parts
            .iter()
            .filter(|h| h.id.starts_with(host))
            .flat_map(|h| tris(h, IDENTITY))
            .any(|t| hit(t, o, q).is_some())
        {
            issues.push((panel.id, "blocked host"));
        }
        for k in 0..=8 {
            for d in &leaves {
                let t = panel.pose_for(&d.id, k as f64 / 8.);
                assert!(rigid(t));
            }
        }
        if leaves
            .iter()
            .any(|d| tris(d, panel.pose_for(&d.id, 1.)).any(|t| hit(t, o, q).is_some()))
        {
            issues.push((panel.id, "open lid"))
        }
    }
    assert!(issues.is_empty(), "{issues:?}");
}
#[test]
fn doors_kinematics_apertures_and_uv() {
    let parts = flight();
    let mut count = 0;
    for (id, s, x, y, w, h) in airframe::DOORS {
        let p = at(&parts, id);
        let all = cabin::interior(id);
        assert!(all.iter().any(|p| p.id.ends_with("/placards")));
        for p in &all {
            p.mesh.validate().unwrap();
            if p.id.ends_with("/placards") {
                assert!(p.mesh.uvs.iter().flatten().all(|v| (0.0..=1.0).contains(v)));
            }
        }
        for (&xyz, &[a, b]) in p.mesh.positions.iter().zip(&p.mesh.uvs) {
            let [u, v, _] = station(xyz.map(f64::from));
            assert!(
                (a as f64 - (u + 72.) / 1552.).abs() < 1e-6
                    && (b as f64 - (v - 732.) / 448.).abs() < 1e-6,
                "{id}"
            );
        }
        let (o, e) = (m([x, y + h * 0.37, s * 95.]), m([x, y + h * 0.37, 0.]));
        assert!(
            tris(p, IDENTITY).any(|t| hit(t, o, e).is_some()),
            "closed leaf {id}"
        );
        assert!(
            !parts
                .iter()
                .filter(|v| v.id.starts_with("body/"))
                .flat_map(|p| tris(p, IDENTITY))
                .any(|t| hit(t, o, e).is_some()),
            "blocked aperture {id}"
        );
        for k in 0..=25 {
            let t = app::inspection_pose(id, k as f64 / 25.).unwrap();
            assert!(rigid(t));
            if k == 0 {
                assert_eq!(t, IDENTITY)
            }
            if k == 25 {
                let center = airframe::skin(x, y, s);
                let q = project(t, center);
                let top = project(t, airframe::skin(x, y + h, s));
                if id.starts_with("cargo") {
                    assert!(q[2].abs() < center[2].abs() && (q[1] - top[1]).abs() < 1e-5);
                } else if id.starts_with("door") {
                    assert!(
                        (t[0] as f64 - 170f64.to_radians().cos()).abs() < 1e-5
                            && station(q)[0] < x - w / 2.
                    );
                } else {
                    assert!(q[1] > top[1] && q[2].abs() > center[2].abs(), "{id}");
                }
                assert!(!tris(p, t).any(|f| hit(f, o, e).is_some()), "{id} open ray");
            }
        }
        count += 1;
    }
    assert_eq!(count, 10);
}
#[test]
fn two_wing_sweeps() {
    let parts = flight();
    let mut errors = vec![];
    for hand in ["l", "r"] {
        let pylon: Vec<_> = tris(at(&parts, &format!("pylon/{hand}")), IDENTITY).collect();
        assert!(pylon.len() > 50);
        for stop in [0, 1, 2, 5, 10, 15, 25, 30, 40] {
            for piece in ["flap-in", "flap-out", "flap-in-aft", "flap-out-aft"] {
                let p = at(&parts, &format!("{piece}/{hand}"));
                let t = airframe::control_pose(&p.id, stop as f64 / 40., 0., 0., 0.);
                assert!(rigid(t));
                let n = interference(tris(p, t), &pylon);
                if n > 0 {
                    errors.push((hand, stop, piece, n));
                }
            }
        }
    }
    assert!(errors.is_empty(), "flap-pylon {errors:?}");
}
#[test]
fn spoiler_hinge_clearance() {
    let parts = flight();
    let mut report = vec![];
    for hand in ["l", "r"] {
        let wing = at(&parts, &format!("wing/{hand}"));
        let skin: Vec<_> = tris(wing, IDENTITY).collect();
        for bay in 0..6 {
            let spoiler = at(&parts, &format!("spoiler-{bay}/{hand}"));
            for amount in [0., 0.1, 0.25, 0.5, 0.6666667, 0.75, 1.] {
                let m = airframe::control_pose(&spoiler.id, 0., amount, 0., 0.);
                assert!(rigid(m));
                let n = interference(tris(spoiler, m), &skin);
                if n > 0 {
                    report.push((hand, bay, amount, n));
                }
            }
        }
    }
    assert!(report.is_empty(), "{report:?}");
}
#[test]
fn fairing_pins() {
    let parts = flight();
    let mut worst = 0f64;
    let mut angles = vec![];
    let calc = |p: &Part| p.mesh.indices.len() / 3;
    println!(
        "body {} parts {} triangles, two engines {} parts {} triangles (before batching)",
        parts.len(),
        parts.iter().map(calc).sum::<usize>(),
        powerplant::build(Side::Left, false).len() * 2,
        powerplant::build(Side::Left, false)
            .iter()
            .map(calc)
            .sum::<usize>()
            * 2
    );
    for hand in ["l", "r"] {
        let wing = at(&parts, &format!("wing/{hand}"));
        for i in 0..3 {
            let p = at(&parts, &format!("track-{i}/{hand}"));
            let startx = [721.438, 734.348, 768.966][i];
            let hinge = p
                .mesh
                .positions
                .iter()
                .map(|p| p.map(f64::from))
                .filter(|&v| (station(v)[0] - startx).abs() < 0.0001)
                .min_by(|a, b| a[1].total_cmp(&b[1]))
                .unwrap();
            let stationary = wing
                .mesh
                .positions
                .iter()
                .map(|p| p.map(f64::from))
                .min_by(|a, b| len(sub(*a, hinge)).total_cmp(&len(sub(*b, hinge))))
                .unwrap();
            for detent in [0, 1, 2, 5, 10, 15, 25, 30, 40] {
                let m = airframe::control_pose(&p.id, detent as f64 / 40., 0., 0., 0.);
                worst = worst.max(len(sub(project(m, hinge), stationary)) / INCH);
                if detent == 40 {
                    angles.push(m[1].atan2(m[0]));
                }
            }
        }
    }
    println!("Fairing angle {angles:?}, hinge gap {worst} in.");
    assert!(worst < 0.02 && angles.iter().all(|a| (-0.8..-0.3).contains(a)));
}
#[test]
fn reverser_stroke_links_and_pylon() {
    let body = flight();
    let mut hits = vec![];
    let mut worst = 0f64;
    for (side, hand, s) in [(Side::Left, "l", 1.), (Side::Right, "r", -1.)] {
        let mut engine = powerplant::build(side, false);
        let pylon: Vec<_> = tris(at(&body, &format!("pylon/{hand}")), IDENTITY).collect();
        let offset = m([496.4, 758.5, s * 191.5]);
        let poses = powerplant::blocker_poses(side, 0.);
        for k in 0..=100 {
            let f = k as f64 / 100.;
            powerplant::actuate(&mut engine, side, 0., 0., f);
            let arms = powerplant::blocker_poses(side, f);
            for j in 0..10 {
                let rod = at(&engine, &format!("casing/link/{j}"));
                assert!(rigid(rod.model));
                let a = project(rod.model, poses[j].anchor);
                let b = project(rod.model, poses[j].joint);
                let err = len(sub(a, arms[j].anchor)).max(len(sub(b, arms[j].joint))) / INCH;
                let drift =
                    (len(sub(a, b)) / len(sub(poses[j].anchor, poses[j].joint)) - 1.).abs() * 100.;
                assert!(err < 0.01 && drift < 0.001, "pin drift {err}/{drift}");
                worst = worst.max(drift);
            }
            if k % 25 != 0 {
                continue;
            }
            let mut count = 0;
            for p in engine.iter().filter(|v| {
                v.id.starts_with("reverse/sleeve/") || v.id.starts_with("reverse/liner/")
            }) {
                assert!((p.model[12] as f64 / INCH - 19. * f).abs() < 0.001);
                let t = tris(p, p.model).map(|face| {
                    face.map(|[x, y, z]| [x + offset[0] + 1.42, y + offset[1], z + offset[2]])
                });
                let n = interference(t, &pylon);
                if n > 0 {
                    hits.push((hand, k, p.id.clone(), n));
                }
                count += 1;
            }
            assert_eq!(count, 4);
        }
    }
    println!("Worst link change {worst}%");
    assert!(hits.is_empty(), "sleeve vs pylon {hits:?}");
}
#[test]
fn materials_and_stages() {
    for side in [Side::Left, Side::Right] {
        let parts = powerplant::build(side, true);
        for p in &parts {
            p.mesh.validate().unwrap();
            for v in [p.roughness, p.metalness, p.opacity] {
                assert!((0.0..=1.0).contains(&v));
            }
        }
        for id in [
            "high/hpc",
            "high/hpt",
            "rotor/lpt",
            "rotor/fan",
            "rotor/spiral",
            "casing/stators",
            "casing/combustor-liners",
            "casing/core-case",
        ] {
            let p = at(&parts, id);
            assert!(p.mesh.indices.len() > 30);
            assert!(rigid(p.model));
        }
        assert_ne!(
            at(&parts, "casing/combustor-liners").rgb,
            at(&parts, "rotor/fan").rgb
        );
    }
}
