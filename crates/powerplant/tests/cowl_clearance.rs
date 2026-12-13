//! Sample complete triangles rather than just a few points on the hinge line.
//! Non-penetrating contact at a common seam or pin is permitted.
use contracts::{transform, Part, Point, Side};
use geometry::{cross, dot, sub};
use powerplant::{actuate, build};

type Tri = [Point; 3];

fn pierces(edges: Tri, [a, b, c]: Tri) -> bool {
    let e = sub(b, a);
    let f = sub(c, a);
    let n = cross(e, f);
    (0..3).any(|i| {
        let d = sub(edges[(i + 1) % 3], edges[i]);
        let den = dot(d, n);
        if den.abs() < 1e-12 {
            return false;
        }
        let l = sub(a, edges[i]);
        let t = dot(l, n) / den;
        let w = cross(l, d);
        let u = dot(w, f) / den;
        let v = -dot(w, e) / den;
        const EPS: f64 = 1e-5;
        t > EPS && t < 1. - EPS && u > EPS && v > EPS && u + v < 1. - EPS
    })
}

#[derive(PartialEq, Copy, Clone)]
enum Body {
    Fan,
    Core,
    Fixed,
}
struct Face<'a> {
    owner: &'a str,
    body: Body,
    lo: Point,
    hi: Point,
    tri: Tri,
}
fn faces(parts: &[Part], core_open: bool) -> Vec<Face<'_>> {
    let mut out = vec![];
    for p in parts {
        let id = p.id.as_str();
        let body = if matches!(id, "casing/fan-cowl/1" | "casing/fan-cowl/-1") {
            Body::Fan
        } else if id.starts_with("reverse/sleeve/")
            || id.starts_with("reverse/liner/")
            || id.starts_with("casing/inner-fixed/")
        {
            if core_open {
                Body::Core
            } else {
                Body::Fixed
            }
        } else if matches!(
            id,
            "casing/fixed-crown"
                | "casing/inlet-aft-bulkhead"
                | "casing/bypass-fwd"
                | "casing/bypass-bridge"
                | "casing/primary-nozzle"
                | "casing/nozzle-liner"
        ) {
            Body::Fixed
        } else {
            continue;
        };
        for idx in p.mesh.indices.as_chunks::<3>().0 {
            let tri = idx.map(|i| transform(p.model, p.mesh.positions[i as usize].map(f64::from)));
            let [a, b, c] = tri;
            out.push(Face {
                owner: id,
                body,
                tri,
                lo: std::array::from_fn(|j| a[j].min(b[j]).min(c[j])),
                hi: std::array::from_fn(|j| a[j].max(b[j]).max(c[j])),
            });
        }
    }
    out.sort_unstable_by(|a, b| a.lo[0].total_cmp(&b.lo[0]));
    out
}

#[test]
fn hinged_skins_clear_the_inlet_crown_and_nozzle() {
    // The outer and inner doors of a single engine cover both opening
    // angles. Check the coarse and detailed tessellations on opposite sides.
    for (side, detail) in [(Side::Left, false), (Side::Right, true)] {
        let mut parts = build(side, detail);
        for (fan, core) in [
            (0.02, 0.),
            (0.08, 0.),
            (0.5, 0.),
            (1., 0.),
            (1., 0.02),
            (1., 0.10),
            (1., 0.19),
            (1., 0.34),
            (1., 0.53),
            (1., 0.85),
            (1., 1.),
        ] {
            actuate(&mut parts, side, fan, core, 0.);
            let tris = faces(&parts, core > 0.);
            for (i, a) in tris.iter().enumerate() {
                for b in &tris[i + 1..] {
                    if b.lo[0] > a.hi[0] {
                        break;
                    }
                    if a.body == b.body
                        || b.lo[1] > a.hi[1]
                        || a.lo[1] > b.hi[1]
                        || b.lo[2] > a.hi[2]
                        || a.lo[2] > b.hi[2]
                    {
                        continue;
                    }
                    assert!(
                        !pierces(a.tri, b.tri) && !pierces(b.tri, a.tri),
                        "{side:?} fan={fan} core={core}: {} intersects {}",
                        a.owner,
                        b.owner
                    );
                }
            }
        }
    }
}
