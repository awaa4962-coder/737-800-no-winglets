use super::*;
use contracts::{station, INCH};
#[test]
fn wheel_dimensions_and_fit() {
    let parts = build();
    let mut total = 0;
    for p in &parts {
        p.mesh.validate().unwrap();
        total += p.mesh.indices.len() / 3;
    }
    for p in props() {
        p.mesh.validate().unwrap();
    }
    let mut axles = Vec::new();
    for p in parts.iter().filter(|p| p.id.ends_with("/tire")) {
        let spec = if p.id.contains("nose") { NOSE } else { MAIN };
        let [lo, hi] = geometry::bounds(&p.mesh, 0..p.mesh.indices.len())
            .unwrap()
            .unwrap()
            .map(station);
        assert!((hi[1] - lo[1] - spec.diameter).abs() < 0.0001);
        assert!((hi[2] - lo[2] - spec.spacing - spec.width).abs() < 0.0001);
        let axle = (lo[2] + hi[2]) * 0.5;
        axles.push(axle);
        for sign in [-1., 1.] {
            let (mut min, mut max) = (f64::INFINITY, f64::NEG_INFINITY);
            for xyz in &p.mesh.positions {
                let dz = xyz[2] as f64 / INCH - axle;
                if dz * sign > 0. {
                    min = min.min(dz);
                    max = max.max(dz);
                }
            }
            assert!((max - min - spec.width).abs() < 0.0001);
        }
    }
    assert_eq!(axles.len(), 3);
    assert!((axles[1] - axles[2] - 225.).abs() < 0.0001);
    println!("{} draws, {total} triangles", parts.len());
}
#[test]
fn cut_removes_centres_preserves_sides() {
    for (x, z) in [(80., 0.), (704., 32.), (704., -32.)] {
        let mut b = Builder::new();
        let p = |u, v| world([x + u, 750., z + v]);
        b.quad(p(-33., -33.), p(33., -33.), p(33., 33.), p(-33., 33.));
        let mut mesh = b.finish();
        cut_wells(&mut mesh, true);
        mesh.validate().unwrap();
        let [qx, _, qz] = p(0., 0.);
        for &tri in mesh.indices.as_chunks::<3>().0 {
            let t = tri.map(|i| mesh.positions[i as usize].map(f64::from));
            let d = [0, 1, 2].map(|i| {
                let a = t[i];
                let b = t[(i + 1) % 3];
                (b[0] - a[0]) * (qz - a[2]) - (b[2] - a[2]) * (qx - a[0])
            });
            assert!(d.iter().any(|&v| v < 0.) || d.iter().all(|&v| v.abs() < 1e-10));
        }
    }
}
