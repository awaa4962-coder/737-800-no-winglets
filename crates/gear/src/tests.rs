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
fn main_hub_cover_reaches_rim_without_closing_valve_aperture() {
    for p in build()
        .into_iter()
        .filter(|p| p.id.starts_with("gear/main-") && p.id.ends_with("/strut"))
    {
        let seat = MAIN.rim * 0.5;
        let mut edge = 0;
        for (q, n) in p.mesh.positions.iter().zip(&p.mesh.normals) {
            let [x, y, z] = station(q.map(f64::from));
            let (x, y, h) = (
                x - MAIN.station[0],
                y - MAIN.station[1],
                z.abs() - MAIN.station[2] - MAIN.spacing * 0.5 - MAIN.width * 0.415,
            );
            if h < 0.21 || x.hypot(y) > seat {
                continue;
            }
            assert!((x - 0.63 * seat).hypot(y - 0.12 * seat) > 0.769);
            assert!(n[2] as f64 * z > 0.);
            if (x.hypot(y) - (seat - 0.52)).abs() < 0.001 {
                edge += 1;
            }
        }
        assert_eq!(edge, 81);
    }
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

#[test]
fn stowed_nose_tyres_clear_bay_and_both_door_leaves() {
    let parts = build();
    let closed = |name: &str| {
        let m = pose(name, 1.);
        let p = parts.iter().find(|p| p.id == name).unwrap();
        p.mesh
            .positions
            .iter()
            .map(|q| station(contracts::transform(m, q.map(f64::from))))
            .collect::<Vec<_>>()
    };
    let tyre = closed("gear/nose/tire");
    for &[x, y, z] in &tyre {
        assert!(x > 24.32 && x < 107.68 && y < 785.6);
        assert!(z.abs() < 12.5);
    }
    for (id, s) in [("gear/nose-door/l", 1.), ("gear/nose-door/r", -1.)] {
        let door = closed(id);
        let p = parts.iter().find(|p| p.id == id).unwrap();
        let end = p.ranges[0].count as usize / 6 * 4;
        let uv = &p.mesh.uvs;
        assert_eq!((uv[end - 1][0] - uv[0][0]) as f64, s);
        assert!(uv[..end].iter().all(|v| (v[1] as f64 - 0.5) * s > 0.));
        assert!(uv[end..].iter().all(|&v| v == [0.008, 0.5]));
        for q in door[..p.ranges[0].count as usize / 6 * 4]
            .as_chunks::<4>()
            .0
        {
            for edge in [q[1], q[2]] {
                assert!((s * edge[2] - 0.025).abs() < 0.001);
            }
        }
        for f in p.mesh.indices.as_chunks::<3>().0 {
            let [a, b, c] = f.map(|i| door[i as usize]);
            let u = sub(b, a);
            let v = sub(c, a);
            let d = geometry::cross(u, v)[1];
            if d.abs() < 1e-8 {
                continue;
            }
            for &q in &tyre {
                let r = sub(q, a);
                let i = geometry::cross(r, v)[1] / d;
                let j = geometry::cross(u, r)[1] / d;
                if i >= 0. && j >= 0. && i + j <= 1. {
                    assert!(a[1] + i * u[1] + j * v[1] < q[1], "{id} at {q:?}");
                }
            }
        }
    }
}

#[test]
fn upper_streamer_clears_lower_probe_and_its_ribbon() {
    let set = props();
    let vertices = |id: &str| {
        set.iter()
            .find(|p| p.id == id)
            .unwrap()
            .mesh
            .positions
            .iter()
            .map(|v| station(v.map(f64::from)))
            .collect::<Vec<_>>()
    };
    let fabric = vertices("pitot-cover/cloth");
    let probe = vertices("pitot-cover");
    let (upper, lower): (Vec<_>, Vec<_>) = fabric
        .into_iter()
        .filter(|v| v[2] < 0.)
        .partition(|v| v[2] > -37.);
    assert_eq!(upper.len(), lower.len());
    assert!(!upper.is_empty());
    let min_x = lower.iter().map(|q| q[0]).fold(f64::INFINITY, f64::min);
    let outer_z = probe
        .iter()
        .filter(|q| q[1] < 814. && q[2] < 0.)
        .map(|q| q[2])
        .fold(f64::NEG_INFINITY, f64::max);
    assert!(min_x.is_finite() && outer_z.is_finite());
    for [x, y, z] in upper {
        assert!(z > outer_z + 0.2);
        if y < 813. {
            assert!(x < min_x - 0.4);
        }
    }
}

#[test]
fn station_hardware_avoids_all_three_tyre_pairs() {
    let parts = build();
    let fixed: Vec<_> = parts
        .iter()
        .filter(|p| p.id.starts_with("gear/wells/") || p.id == "nose-trunnion/cast")
        .collect();
    assert!(fixed.len() >= 9);
    // Test the continuous sidewall envelope as well as the face of each
    // tyre. A high vertex count is not a substitute for segment tests.
    for (id, s, spec) in [
        ("gear/nose/tire", 1., NOSE),
        ("gear/main-l/tire", 1., MAIN),
        ("gear/main-r/tire", -1., MAIN),
    ] {
        let mut hub = spec.station;
        hub[2] *= s;
        let r = spec.diameter * 0.5;
        let w = spec.width * 0.5;
        let px: Vec<_> = fixed
            .iter()
            .flat_map(|p| {
                p.mesh
                    .positions
                    .iter()
                    .map(move |pos| (p.id.as_str(), station(pos.map(f64::from))))
            })
            .filter(|(_, p)| (p[0] - hub[0]).abs() < 100. && (p[2] * s > 0. || id.contains("nose")))
            .collect();
        assert!(!px.is_empty());
        for step in 0..=100 {
            let m = pose(id, step as f64 / 100.);
            let [x, y, z] = station(contracts::transform(m, world(hub)));
            for &(name, q) in &px {
                let dx = q[0] - x;
                let dy = q[1] - y;
                let dz = q[2] - z;
                if dx.abs() > r || dy.abs() > r + w + spec.spacing * 0.5 {
                    continue;
                }
                let axial = dx * m[8] as f64 + dy * m[9] as f64 + dz * m[10] as f64;
                let radial2 = dx * dx + dy * dy + dz * dz - axial * axial;
                assert!(
                    (axial.abs() - spec.spacing * 0.5).abs() > w || radial2 > r * r,
                    "{id} vs {name} at {q:?}, {step}%"
                );
            }
        }
    }
}
