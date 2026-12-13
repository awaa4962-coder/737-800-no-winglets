//! Compare holes, front and reverse faces, and moving fixtures on production geometry.
//! Probes use ray/triangle intersections calculated by the independent test harness.
use super::*;

fn hits(part: &Part, t: Mat4, a: Point, b: Point) -> Vec<f64> {
    let mut result: Vec<_> = tris(part, t).filter_map(|tr| hit(tr, a, b)).collect();
    result.sort_by(f64::total_cmp);
    result.dedup_by(|x, y| (*x - *y).abs() < 1e-6);
    result
}
fn line(c: Point, n: Point, reach: f64) -> (Point, Point) {
    let d = n.map(|x| x / len(n) * reach);
    (sub(c, d), sub(c, d.map(|v| -v)))
}
#[test]
fn panel_back_rays_and_shutter_clearance() {
    let all = flight();
    let mut paired = 0;
    for panel in service::PANELS {
        let mut local = vec![];
        if panel.engine() {
            let side = if panel.id.starts_with("41") {
                contracts::Side::Left
            } else {
                contracts::Side::Right
            };
            local = service::engine_hatches(powerplant::build(side, false), side);
            for a in &mut local {
                for v in &mut a.mesh.positions {
                    *v = side.install(v.map(f64::from)).map(|x| x as f32);
                }
            }
        }
        let inners = panel.interior();
        for part in &inners {
            part.mesh.validate().unwrap();
        }
        let mut check = vec![(
            panel.id,
            "back",
            if panel.id == "outflow-valve" {
                -2.8
            } else {
                0.
            },
        )];
        if panel.id == "outflow-valve" {
            check.push(("outflow-valve/aft-lid", "aft-back", 2.8));
        }
        for (front, liner, offset) in check {
            let skin = if panel.engine() {
                local
                    .iter()
                    .find(|a| a.id.contains(panel.id) && !a.id.contains("trim"))
                    .unwrap()
            } else if panel.id.ends_with("33BB") {
                at(&all, &format!("{front}/etch"))
            } else {
                at(&all, front)
            };
            let support = at(&inners, &format!("{}/{liner}", panel.id));
            let n = cross(
                sub(panel.point(0.2, 0.), panel.point(0., 0.)),
                sub(panel.point(0., 0.2), panel.point(0., 0.)),
            );
            for j in [0, 4, 7, 10] {
                let stage = j as f64 / 10.;
                let pose = panel.pose_for(front, stage);
                let back = panel.pose_for(&support.id, stage);
                assert_eq!(pose, back, "split seam {front}");
                let (a, b) = line(panel.point(offset, 0.), n, 0.065);
                let (eye, target) = (project(pose, b), project(pose, a));
                let f = hits(skin, pose, eye, target);
                let g = hits(support, back, eye, target);
                assert_eq!(f.len(), 1, "{front} direct panel probe {j} {f:?}");
                assert_eq!(g.len(), 1, "{front} reverse liner probe {j} {g:?}");
                let thickness = (f[0] - g[0]).abs() * len(sub(target, eye));
                assert!(
                    thickness > 0.001 && thickness < 0.016,
                    "{front} thickness {thickness}"
                );
                paired += 1;
            }
        }
        if panel.id == "outflow-valve" {
            let first = at(&all, panel.id);
            let second = at(&all, "outflow-valve/aft-lid");
            for i in 0..=20 {
                let p = i as f64 / 20.;
                let a = panel.pose_for(&first.id, p);
                let b = panel.pose_for(&second.id, p);
                let f = tris(first, a).chain(tris(at(&inners, "outflow-valve/back"), a));
                let g: Vec<_> = tris(second, b)
                    .chain(tris(at(&inners, "outflow-valve/aft-back"), b))
                    .collect();
                assert_eq!(interference(f, &g), 0, "shutters collide at {p}");
            }
        }
    }
    assert_eq!(paired, 72 * 4);
}
#[test]
fn door_leaf_windows_and_shared_cabins() {
    let parts = flight();
    let mut checked = 0;
    for (i, (id, s, x, y, w, h)) in airframe::DOORS.iter().copied().enumerate() {
        let interior = cabin::interior(id);
        let group = match i {
            0..=1 => 0..=1,
            2..=3 => 2..=3,
            4..=7 => 4..=7,
            _ => i..=i,
        };
        for (k, door) in airframe::DOORS.iter().enumerate() {
            let liner = format!("{}/liner", door.0);
            assert_eq!(
                interior.iter().filter(|p| p.id == liner).count(),
                usize::from(group.contains(&k)),
                "shared vestibule {id} {liner}"
            );
        }
        let skin = at(&parts, id);
        let glass = format!("{id}/glass");
        if i >= 8 {
            assert!(!parts.iter().any(|v| v.id == glass));
            let q = app::inspection_pose(id, 1.).unwrap();
            let start = airframe::skin(x, y, s);
            let end = airframe::skin(x, y + h, s);
            let top = project(q, end);
            let lower = project(q, start);
            assert!((top[1] - lower[1]).abs() < 1e-5);
            // The pivot lives above the aperture. A half-metre translation
            // of the upper edge would model a ceiling slider, not the NG plug.
            let inboard = end[2].abs() - top[2].abs();
            assert!((0.10..0.26).contains(&inboard));
            assert!(
                lower[2].abs() < start[2].abs() - 0.5,
                "{id} {lower:?} {start:?} {end:?} {top:?}"
            );
            assert!(top[1] > end[1]);
            continue;
        }
        let panes = at(&parts, &glass);
        assert!(panes.opacity > 0. && panes.opacity < 0.5);
        let (cx, cy) = if i < 4 {
            (x + w * 0.01, y + h * 0.69)
        } else {
            (x, 846.08)
        };
        for f in [0., 0.32, 0.66, 1.] {
            let t = app::inspection_pose(id, f).unwrap();
            for v in [
                panes,
                at(&parts, &format!("{id}/hardware")),
                at(&interior, &format!("{id}/liner")),
            ] {
                assert_eq!(app::inspection_pose(&v.id, f), Some(t));
            }
            let (a, b) = line(airframe::skin(cx + 0.29, cy + 0.61, s), [0., 0., s], 0.15);
            let (a, b) = (project(t, a), project(t, b));
            assert!(hits(skin, t, a, b).is_empty(), "{id} opaque at {f}");
            let loss = hits(panes, t, a, b);
            assert_eq!(loss.len(), 2, "{id} panes at {f}: {loss:?}");
            assert!(((loss[1] - loss[0]) * len(sub(a, b)) - 1.25 * INCH).abs() < 2e-5);
            checked += 1;
        }
    }
    assert_eq!(checked, 32);
}
#[test]
fn refuel_displays_and_power_contacts() {
    let initial = [850., 300., 850.];
    let pixels = service::panel::screen_data(&initial);
    assert_eq!(pixels.len(), 512 * 256 * 4);
    for i in 0..3 {
        let mut next = initial;
        next[i] += 255.;
        let raster = service::panel::screen_data(&next);
        let mut changed = 0;
        for (n, (a, b)) in pixels.iter().zip(&raster).enumerate() {
            if a == b {
                continue;
            }
            let (x, y) = (n / 4 % 512, n / 4 / 512);
            assert!(y >= 200 && (168 * i..168 * (i + 1)).contains(&x));
            changed += 1;
        }
        assert!(changed > 90);
    }
    let fuel = service::PANELS[11].interior();
    for i in 0..3 {
        let sw = at(&fuel, &format!("pressure-refuel/switch-{i}"));
        assert!(sw.mesh.indices.len() > 100);
    }
    let socket = service::PANELS[0].interior();
    let pins = at(&socket, "external-power/brass");
    // Each contact has a shoulder and taper, with both end caps.
    assert_eq!(pins.mesh.indices.len() / 3, 6 * 2 * 18 * 4);
    for assembly in [&fuel, &socket] {
        let plate = assembly
            .iter()
            .find(|p| p.id.ends_with("/stencil"))
            .unwrap();
        assert!(plate
            .mesh
            .uvs
            .iter()
            .flatten()
            .all(|u| (0.0..=1.0).contains(u)));
    }
}

#[test]
fn equipment_leaf_stays_inboard_on_both_rails() {
    let parts = flight();
    let p = service::PANELS.iter().find(|p| p.id == "117A").unwrap();
    let lid = at(&parts, p.id);
    let hardware = p.interior();
    for j in 0..=100 {
        let u = j as f64 / 100.;
        for v in std::iter::once(lid).chain(
            hardware
                .iter()
                .filter(|part| part.id.starts_with("117A/back")),
        ) {
            let t = p.pose_for(&v.id, u);
            assert!(rigid(t));
            for pt in &v.mesh.positions {
                let [x, y, z] = station(project(t, pt.map(f64::from)));
                let boundary = station(airframe::belly(x, z))[1];
                if j >= 26 {
                    assert!(
                        y > boundary + 1.,
                        "{} {j} {x} {y} {z} floor {boundary}",
                        v.id
                    );
                }
                if j == 100 {
                    assert!(z < -14., "open E/E leaf still obscures hatch at {z}");
                }
            }
        }
    }
}

#[test]
fn main_panel_gap() {
    let parts = flight();
    for side in ["gear/main-l", "gear/main-r"] {
        let covers = ["shield", "shield-centre", "shield-inboard"]
            .map(|name| at(&parts, &format!("{side}/{name}")));
        let bounds = covers.map(|v| {
            let pts = v
                .mesh
                .positions
                .iter()
                .map(|p| station(project(gear::pose(&v.id, 1.), p.map(f64::from)))[2].abs());
            [
                pts.clone().fold(f64::INFINITY, f64::min),
                pts.fold(0., f64::max),
            ]
        });
        for pair in bounds.windows(2) {
            let gap = pair[0][0] - pair[1][1];
            assert!((0.26..0.34).contains(&gap), "stowed {side} gap {gap} in");
        }
        let corner = |v: &Part, end: f64| {
            let t = gear::pose(&v.id, 1.);
            v.mesh
                .positions
                .iter()
                .map(|p| p.map(f64::from))
                .filter(|p| (station(project(t, *p))[2].abs() - end).abs() < 0.02)
                .min_by(|p, q| {
                    (station(*p)[0] - 698.)
                        .abs()
                        .total_cmp(&(station(*q)[0] - 698.).abs())
                })
                .unwrap()
        };
        let a = corner(covers[1], bounds[1][0]);
        let b = corner(covers[2], bounds[2][1]);
        for i in 0..=100 {
            let t = i as f64 / 100.;
            let sep = len(sub(
                project(gear::pose(&covers[1].id, t), a),
                project(gear::pose(&covers[2].id, t), b),
            ));
            assert!(sep < 0.023, "{side} floating knee {i}% {sep}");
        }
    }
}
