use contracts::{transform, Part, Point, Side};
use geometry::{add, cross, dot, length, scale, sub};
use powerplant::*;
fn ray(m: &Part, origin: Point, d: Point) -> bool {
    m.mesh.indices.as_chunks::<3>().0.iter().any(|t| {
        let [a, b, c] = t.map(|i| transform(m.model, m.mesh.positions[i as usize].map(f64::from)));
        let (e, f) = (sub(b, a), sub(c, a));
        let h = cross(d, f);
        let det = dot(e, h);
        if det.abs() < 1e-12 {
            return false;
        }
        let g = sub(origin, a);
        let k = cross(g, e);
        let u = dot(g, h) / det;
        let v = dot(d, k) / det;
        u >= 0. && v >= 0. && u + v <= 1. && dot(f, k) / det > 1e-6
    })
}
#[test]
fn exterior_and_study_have_the_same_rotors() {
    for side in [Side::Left, Side::Right] {
        let mut closed = build(side, false);
        let open = build(side, true);
        for p in closed.iter().chain(&open) {
            p.mesh.validate().unwrap();
        }
        let triangles = |v: &[Part]| v.iter().map(|p| p.mesh.indices.len() / 3).sum::<usize>();
        println!(
            "{side:?} closed: {} parts, {} triangles, study: {} parts {} triangles",
            closed.len(),
            triangles(&closed),
            open.len(),
            triangles(&open)
        );
        assert!(closed.len() <= 56 && triangles(&closed) <= 45_363);
        for id in [
            "rotor/fan",
            "rotor/leading-edge",
            "rotor/spinner",
            "rotor/spiral",
        ] {
            assert_eq!(
                closed.iter().find(|p| p.id == id).unwrap().mesh.positions,
                open.iter().find(|p| p.id == id).unwrap().mesh.positions
            );
        }
        let bulk = closed
            .iter()
            .find(|p| p.id.ends_with("aft-bulkhead"))
            .unwrap();
        assert!(ray(bulk, [study_x(512.), 0.1, 0.92], [-1., 0., 0.]));
        for s in [0., 0.25, 0.5, 0.75, 1.] {
            actuate(&mut closed, side, 0., 0., s);
            for e in &closed {
                if e.id.starts_with("reverse/") {
                    assert!((e.model[12] as f64 - STROKE * s).abs() < 1e-6);
                }
            }
        }
        let plug = closed.iter().find(|p| p.id == "core/exhaust-plug").unwrap();
        assert!(ray(
            plug,
            [3., exhaust_axis_y(HOT_EXIT), 0.062],
            [-1., 0., 0.]
        ));
        // A test ray through a rear-frame strut must actually hit it.
        // Sample each strut and both adjacent open sectors at its midpoint.
        for j in 0..24 {
            let a = j as f64 * std::f64::consts::PI / 12.;
            let mut eye = polar(3., 0.27, a);
            eye[1] += exhaust_axis_y(study_x(611.5) + 0.0415);
            let hit = open
                .iter()
                .filter(|e| {
                    matches!(
                        e.id.as_str(),
                        "casing/nozzle-liner" | "casing/primary-nozzle"
                    )
                })
                .any(|e| ray(e, eye, [-1., 0., 0.]));
            assert_eq!(hit, j % 2 == 1, "rear-frame azimuth {j}");
        }
    }
}
#[test]
fn blocker_links_keep_exact_length() {
    for side in [Side::Left, Side::Right] {
        for i in 0..=100 {
            let p = i as f64 / 100.;
            for pose in blocker_poses(side, p) {
                let ratio = length(sub(pose.joint, pose.anchor)) / pose.link_length;
                assert!((ratio - 1.).abs() < 1e-8, "{pose:?}");
                if i == 0 {
                    assert!(pose.angle.abs() < 1e-8)
                }
                if i == 100 {
                    assert!((pose.angle.to_degrees() - 116.).abs() < 1e-6)
                }
            }
        }
    }
}

#[test]
fn maintenance_and_reverse_keep_each_bank_on_its_own_mount() {
    for side in [Side::Left, Side::Right] {
        let mut parts = build(side, false);
        assert!(!parts.iter().any(|p| p.id.starts_with("section-cap/")));
        for (fan, core, reverse) in [
            (1., 0., 0.),
            (0., 0.42, 0.),
            (0., 1., 0.),
            (0., 0., 0.72),
            (0., 0., 0.),
        ] {
            actuate(&mut parts, side, fan, core, reverse);
            let pose = |id: &str| parts.iter().find(|p| p.id == id).unwrap().model;
            for lat in [1, -1] {
                let leaf = pose(&format!("casing/fan-cowl/{lat}"));
                let frame = pose(&format!("casing/inner-fixed/{lat}"));
                let sleeve = pose(&format!("reverse/sleeve/{lat}"));
                assert_eq!(pose(&format!("casing/fan-cowl/outline/{lat}")), leaf);
                if lat == -1 {
                    assert_eq!(pose("casing/fan-cowl/warning/-1"), leaf);
                }
                for prefix in ["casing/cascade", "casing/cascade-ribs"] {
                    let id = format!("{prefix}/{lat}");
                    let p = parts.iter().find(|p| p.id == id).unwrap();
                    assert!(p.mesh.positions.iter().all(|v| v[2] * lat as f32 > 0.));
                    assert_eq!(pose(&id), frame);
                }
                for prefix in ["reverse/hinge-carrier", "reverse/outline", "reverse/liner"] {
                    assert_eq!(pose(&format!("{prefix}/{lat}")), sleeve);
                }
                if core > 0. {
                    assert_eq!(sleeve, frame);
                    let i = if lat == 1 { 0 } else { 5 };
                    assert_eq!(pose(&format!("casing/blocker/{i}")), frame);
                    assert_eq!(pose(&format!("casing/link/{i}")), frame);
                }
                let keel = outer(side, 570., -std::f64::consts::FRAC_PI_2);
                let delta = sub(transform(frame, keel), keel);
                if core > 0. {
                    assert!(delta[2] * lat as f64 > 0.5);
                } else {
                    assert!(length(delta) < 1e-6);
                }
                assert!((sleeve[12] as f64 - frame[12] as f64 - reverse * STROKE).abs() < 1e-6);
            }
        }
    }
}

#[test]
fn study_caps_follow_the_duct_and_leave_the_bypass_open_between_beams() {
    use std::f64::consts::FRAC_PI_2;
    for side in [Side::Left, Side::Right] {
        let parts = build(side, true);
        for q in 0..4 {
            let a = q as f64 * FRAC_PI_2;
            let cap = parts
                .iter()
                .find(|p| p.id == format!("section-cap/{q}"))
                .unwrap();
            let normal = polar(0., 1., a + FRAC_PI_2);
            for &v in &cap.mesh.positions {
                assert!(dot(normal, v.map(f64::from)).abs() < 1e-6);
                assert!(dot(polar(0., 1., a), v.map(f64::from)) > 0.);
            }
            let hit = |point| ray(cap, sub(point, normal), normal);
            let duct = |f| duct_point(side, study_x(531.8), f, a);
            assert!(hit(scale(add(duct(1.), outer(side, 531.8, a)), 0.5)));
            assert!(hit(duct(-0.025)));
            assert_eq!(hit(duct(0.56)), q % 2 == 1);
            assert!(!hit(polar(study_x(510.), 0.67, a)));
            assert!(!hit(polar(study_x(531.8), 0.3, a)));
            let x = study_x(633.);
            let dy = exhaust_axis_y(x);
            let r = if q % 2 == 1 {
                0.395 + dy * a.sin()
            } else {
                (0.395_f64.powi(2) - dy * dy).sqrt()
            };
            assert!(hit(polar(x, r, a)));
        }
    }
}
