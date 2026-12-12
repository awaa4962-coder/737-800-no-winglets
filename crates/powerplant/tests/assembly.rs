use contracts::{transform, Part, Point, Side};
use geometry::{cross, dot, length, sub};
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
        for id in ["rotor/spinner", "rotor/spiral"] {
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
