//! Preserve the original nacelle UVs and the split between metal and ink.
//! Only the installed assemblies have the small inspection doors.
use super::*;
#[cfg(test)]
use contracts::station;
use contracts::Side;

pub fn engine_index(id: &str) -> Option<usize> {
    let key = id
        .strip_prefix("casing/fan-cowl/access/")
        .or_else(|| id.strip_prefix("casing/access/"))?
        .split('/')
        .next()?;
    PANELS[17..25]
        .iter()
        .position(|p| p.id == key)
        .map(|i| 17 + i)
}
pub fn engine_hatches(mut parts: Vec<Part>, hand: Side) -> Vec<Part> {
    let offset = hand.install([0.; 3]);
    for p in &PANELS[17..25] {
        let Engine(side, lat) = p.plane else {
            continue;
        };
        if side != hand {
            continue;
        }
        let inlet = p.x < 493.;
        let key = if inlet {
            "casing/fixed-crown"
        } else if lat > 0. {
            "casing/fan-cowl/1"
        } else {
            "casing/fan-cowl/-1"
        };
        let host = parts.iter_mut().find(|v| v.id == key).unwrap();
        let ring: Vec<_> = p
            .contour()
            .into_iter()
            .map(|[u, v]| {
                let a = sub(p.point(u, v), offset);
                [a[0] as f32, a[1] as f32]
            })
            .collect();
        let mut lid = MeshData::default();
        cut::split(&mut host.mesh, &mut lid, 1, &ring, |v| {
            v[2] * lat as f32 > 0.
        });
        let prefix = if inlet { "casing" } else { "casing/fan-cowl" };
        let name = format!("{prefix}/access/{}/{lat}", p.id);
        // Inset fasteners and perimeter on the actual exposed skin.
        let mut trim = Builder::new();
        let at = |x, y| sub(add(p.point(x, y), scale(p.normal(), 0.0018)), offset);
        let mut edge: Vec<_> = p.rim().into_iter().map(|[x, y]| at(x, y)).collect();
        edge.push(edge[0]);
        trim.tube(&edge, 0.00165, 6);
        for k in if inlet { &[0.][..] } else { &[-1., 1.][..] } {
            let (x, y) = if lat < 0. {
                (0.41 * p.w, 0.25 * p.h * k)
            } else {
                (0.24 * p.w * k, 0.42 * p.h)
            };
            let t = if lat < 0. { 0.52 } else { 0.24 };
            let a = at(x - t, y);
            let b = at(x + t, y);
            trim.cylinder(a, b, 0.0046, 8);
        }
        let trim_id = format!("{prefix}/access/{}/trim/{lat}", p.id);
        parts.push(Part::new(name, lid, 0xe6e7e6).finish(0.35, 0.15));
        parts.push(Part::new(trim_id, trim.finish(), 0x393e41).finish(0.47, 0.34));
    }
    parts
}
/// Detach each stencil and the complete NACA ramp with its own lid. Keep
/// the unselected wing ranges valid for ray picking after reindexing.
pub(super) fn wing_marks(parts: &mut Vec<Part>) {
    for (key, s) in [("wing-etch/l", 1.), ("wing-etch/r", -1.)] {
        let Some(sheet) = parts.iter_mut().find(|p| p.id == key) else {
            continue;
        };
        let src = std::mem::take(&mut sheet.mesh.indices);
        let mut ink: Vec<MeshData> = (0..23).map(|_| MeshData::default()).collect();
        let mut count = 0;
        let mut drip = 0;
        for mut r in std::mem::take(&mut sheet.ranges) {
            let ids = &src[r.start as usize..(r.start + r.count) as usize];
            let ix = match r.inspect_id.as_str() {
                "manhole" => {
                    let k = count;
                    count += 1;
                    if k >= 19 {
                        k + 1
                    } else {
                        k
                    }
                }
                "drip" if drip < 7 => {
                    let k = [1, 4, 7, 10, 12, 14, 16][drip];
                    drip += 1;
                    k
                }
                a if a.starts_with("naca-") => 19,
                _ => {
                    r.start = sheet.mesh.indices.len() as u32;
                    sheet.mesh.indices.extend(ids);
                    sheet.ranges.push(r);
                    continue;
                }
            };
            let m = &mut ink[ix];
            for &j in ids {
                let j = j as usize;
                m.indices.push(m.positions.len() as u32);
                m.positions.push(sheet.mesh.positions[j]);
                m.normals.push(sheet.mesh.normals[j]);
                m.uvs.push(sheet.mesh.uvs[j]);
            }
        }
        for (i, m) in ink.into_iter().enumerate() {
            if !m.indices.is_empty() {
                let p = PANELS[25 + if s > 0. { 0 } else { 23 } + i];
                parts.push(Part::new(format!("{}/etch", p.id), m, 0xc9ced3).finish(0.39, 0.08));
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn real_apertures_move_with_original_skin() {
        let mut parts = airframe::build(&[]);
        cut_host(&mut parts);
        for (k, p) in PANELS.iter().enumerate() {
            assert_eq!(index(action(k)), k);
            assert_eq!(part_index(p.id), Some(k), "{}", p.id);
            if p.tank() {
                let m = &parts.iter().find(|a| a.id == p.id).unwrap().mesh;
                assert!(m.indices.len() > 12);
                for (v, n) in m.positions.iter().zip(&m.normals) {
                    assert!(
                        n[1] < 0.,
                        "{} {:?} {:?}",
                        p.id,
                        station(v.map(f64::from)),
                        n
                    );
                }
                assert!(parts.iter().any(|a| a.id == format!("{}/etch", p.id)));
            }
        }
        for hand in [Side::Left, Side::Right] {
            for detailed in [false, true] {
                let engine = engine_hatches(powerplant::build(hand, detailed), hand);
                let mut count = 0;
                for a in &engine {
                    let Some(k) = engine_index(&a.id) else {
                        continue;
                    };
                    assert!(!a.mesh.indices.is_empty(), "{}", a.id);
                    a.mesh.validate().unwrap();
                    count += 1;
                    let p = PANELS[k];
                    assert!(matches!(p.plane,Engine(s,_) if s==hand));
                    for b in p.interior() {
                        b.mesh.validate().unwrap();
                    }
                }
                assert_eq!(count, 8);
            }
        }
    }
}
