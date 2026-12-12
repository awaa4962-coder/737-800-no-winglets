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
            let skin = at(&all, front);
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
    assert_eq!(paired, 52);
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
            assert!(top[2].abs() < end[2].abs() - 0.5);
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
