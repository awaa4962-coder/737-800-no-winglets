use geometry::*;
#[test]
fn hard_edges_seams_and_positive_winding() {
    let mut b = Builder::new();
    b.cuboid([0.; 3], [2., 4., 6.]);
    assert_eq!(b.mesh.positions.len(), 24);
    b.sphere([0.; 3], 1., 18);
    b.loft_x(&[[-1., 0., 0., 1., 2.], [1., 0., 0., 1., 2.]], 12, true);
    b.frustum([-1., 0., 0.], [1., 0., 0.], 2., 0., 12);
    b.tube(
        &[[-1., 0., 0.], [0., 0., 0.], [0., 0., 0.], [1., 0., 0.]],
        1.,
        10,
    );
    let m = b.checked().unwrap();
    for &[i, j, k] in m.indices.as_chunks::<3>().0 {
        let [a, b, c] = [i, j, k].map(|x| m.positions[x as usize].map(f64::from));
        let n = cross(sub(b, a), sub(c, a));
        assert!(dot(a, n) > 0., "{a:?} {b:?} {c:?}");
        assert!(dot(n, m.normals[i as usize].map(f64::from)) > 0.);
    }
    assert_eq!(bounds(&m, 0..36), Ok(Some([[-1., -2., -3.], [1., 2., 3.]])));
}
#[test]
fn two_holes_and_concave_frame() {
    let shape = |a: &[(i32, i32)]| {
        a.iter()
            .map(|&(x, y)| [4., x as f64, y as f64])
            .collect::<Vec<_>>()
    };
    let rim = shape(&[(0, 0), (9, 0), (9, 5), (3, 5), (3, 4), (0, 4), (0, 0)]);
    let a = shape(&[(1, 1), (2, 1), (2, 2), (1, 2)]);
    let b = shape(&[(5, 1), (5, 3), (7, 3), (7, 1)]);
    let mut mesh = Builder::new();
    mesh.polygon(&rim, &[&a, &b]).unwrap();
    let area: f64 = mesh
        .mesh
        .indices
        .as_chunks::<3>()
        .0
        .iter()
        .map(|t| {
            let [x, y, z] = t.map(|v| mesh.mesh.positions[v as usize].map(f64::from));
            let signed = cross(sub(y, x), sub(z, x))[0] * 0.5;
            assert!(signed > 0.);
            signed
        })
        .sum();
    assert_eq!(area, 37.);
    let len = mesh.mesh.indices.len();
    assert!(mesh.polygon(&rim, &[&a, &a]).is_err());
    assert_eq!(mesh.mesh.indices.len(), len);
}
#[test]
fn transforms_keep_separate_ranges_and_uv() {
    let mut b = Builder::new();
    b.cuboid([0.; 3], [2.; 3]);
    let unit = b.finish();
    let mut merged = Builder::new();
    assert_eq!(merged.append(&unit), Ok(0..36));
    assert_eq!(
        merged.append_transformed(&unit, contracts::translation([5., 0., 0.])),
        Ok(36..72)
    );
    assert_eq!(
        bounds(&merged.mesh, 36..72),
        Ok(Some([[4., -1., -1.], [6., 1., 1.]]))
    );
    let mut negative = contracts::IDENTITY;
    negative[0] = -1.;
    assert!(merged.append_transformed(&unit, negative).is_err());
    assert_eq!(merged.mesh.uvs.len(), 48);
}
