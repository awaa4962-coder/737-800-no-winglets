use super::*;
fn tick(s: &mut Apron, n: usize) {
    for _ in 0..n {
        for (id, v) in s.panels() {
            s.set_open(id, v);
        }
        s.update(0.1);
    }
}
#[test]
fn demo_complete() {
    let mut a = Apron::default();
    for p in &a.parts {
        p.mesh
            .validate()
            .unwrap_or_else(|e| panic!("{} {:?}", p.id, e));
    }
    let n = a.parts.len();
    let tris = a
        .parts
        .iter()
        .map(|p| p.mesh.indices.len() / 3)
        .sum::<usize>();
    eprintln!("parts {n} tris {tris}");
    assert!(a.command(146, 0.).unwrap_err().contains("静电搭接"));
    a.command(100, 0.).unwrap();
    let mut reached = false;
    for _ in 0..3000 {
        tick(&mut a, 1);
        if a.mode == Demo::Fill && !reached {
            reached = true;
            assert!(a.filling);
            assert!(a.valves.iter().all(|v| *v));
            for j in 1..=2 {
                assert!(
                    length(sub(a.vehicles[j].tip(), a.ports.dock[j])) < 0.008,
                    "{} {:?} {:?}",
                    j,
                    a.vehicles[j].tip(),
                    a.ports.dock[j]
                );
            }
        }
        if a.mode == Demo::Manual {
            break;
        }
    }
    assert!(reached);
    assert_eq!(a.mode, Demo::Manual);
    assert_eq!(a.levels, CAPS);
    assert_eq!(a.lids, [0.; 4]);
    assert!(a.vehicles.iter().all(|v| v.travel == 0.));
    assert_eq!(a.open, [false; 6]);
    assert_eq!(a.parts.len(), n);
}
#[test]
fn manual_closure() {
    let mut a = Apron::default();
    let ptr: [_; 6] = std::array::from_fn(|i| a.parts[a.lines[i].mesh].mesh.positions.as_ptr());
    for i in 110..=113 {
        a.command(i, 0.).unwrap();
    }
    tick(&mut a, 10);
    a.grab(0).unwrap();
    assert!(!a.drag(a.target(0)));
    assert!(a.release().unwrap_err().contains("机身盖板"));
    a.command(130, 0.).unwrap();
    tick(&mut a, 75);
    a.command(133, 0.).unwrap();
    tick(&mut a, 17);
    a.grab(5).unwrap();
    a.drag(a.target(5));
    assert!(a.release().unwrap_err().contains("静电搭接"));
    for i in 114..=117 {
        a.command(i, 0.).unwrap();
    }
    tick(&mut a, 8);
    for (i, limit) in LENGTHS.iter().enumerate() {
        a.grab(i).unwrap();
        a.drag([50., 1., 50.]);
        tick(&mut a, 1);
        assert!(a.lines[i].taut);
        assert!(a.lines[i].length <= *limit);
        assert!(a.drag(a.target(i)));
        a.release().unwrap();
        tick(&mut a, 7);
        assert!(a.connected(i));
        assert!(a.lines[i].length <= *limit);
        if i == 1 {
            assert!(a.lines[i].points.windows(2).all(|v| v[0][1] < v[1][1]));
        }
    }
    assert!(a.grab(3).is_err());
    assert!(a.grab(4).is_err());
    for i in 143..=145 {
        a.command(i, 0.).unwrap();
    }
    a.command(146, 0.).unwrap();
    tick(&mut a, 10);
    assert_eq!(a.levels, [880., 330., 880.]);
    assert!(a.grab(5).is_err());
    a.command(101, 0.).unwrap();
    let mut order = Vec::new();
    for _ in 0..180 {
        let mask: [bool; 6] = std::array::from_fn(|i| a.connected(i));
        tick(&mut a, 1);
        for (i, v) in mask.iter().enumerate() {
            if *v && !a.connected(i) {
                order.push(i)
            }
        }
    }
    assert_eq!(order, [5, 4, 3, 2, 1, 0]);
    for (i, old) in ptr.into_iter().enumerate() {
        assert_eq!(a.parts[a.lines[i].mesh].mesh.positions.as_ptr(), old);
    }
}
