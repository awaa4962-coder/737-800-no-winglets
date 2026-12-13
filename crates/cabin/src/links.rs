//! Two pivot centres on the forward jamb and two on the moving edge.
//! Pin spacing and sections are visual fits to the NG door photographs,
//! not dimensions for adjustment or fabrication.
use super::*;
use contracts::{transform, Mat4, IDENTITY};
use geometry::{add, cross, length, scale, sub, unit};
use travel::{hinge_axis, BEARINGS};

const EXIT_SLEEVE: f64 = 12. * INCH;
const ARMS: [[f64; 2]; 2] = [[4.40, 6.02], [4.42, 6.16]];
fn pt(x: f64, y: f64, z: f64) -> Point {
    [x, y, z].map(|v| v * INCH)
}
fn mount((_, s, x, y, w, h): Opening, i: usize) -> [Point; 2] {
    let v = y + BEARINGS[i] * h;
    let edge = x - w / 2.;
    [at(edge - 0.45, v, s, 2.25), at(edge + 1.55, v, s, 2.09)]
}

// Both members are rigid. Select the inboard solution at the closed stop
// and follow that same branch through lift, rollout and the return stroke.
fn pins(d: Opening, i: usize, m: Mat4) -> [Point; 3] {
    let [a, b] = mount(d, i);
    let end = transform(m, b);
    let v = sub(end, a);
    let r = length(v);
    let [l, k] = ARMS[i].map(|j| j * INCH);
    let run = (r * r + l * l - k * k) / (2. * r);
    let rise = ((l - run) * (l + run)).max(0.).sqrt();
    let normal = unit(cross(v, hinge_axis(d)));
    let joint = add(add(a, scale(v, run / r)), scale(normal, -d.1 * rise));
    [a, joint, end]
}
fn frame(a: Point, b: Point, up: Point, unit_length: Option<f64>) -> Mat4 {
    let delta = sub(b, a);
    let u = scale(
        delta,
        1. / unit_length.unwrap_or_else(|| length(delta)).max(1e-8),
    );
    let v = unit(cross(up, u));
    let mut m = IDENTITY;
    for (col, vec) in m
        .as_chunks_mut::<4>()
        .0
        .iter_mut()
        .zip([u, v, unit(cross(u, v)), a])
    {
        col[..3].copy_from_slice(&vec.map(|x| x as f32));
    }
    m
}
fn damper([a, mid, b]: [Point; 3], axis: Point) -> [Point; 2] {
    let below = scale(axis, -1.30 * INCH);
    [
        add(add(mid, scale(sub(a, mid), 0.29)), below),
        add(b, below),
    ]
}
pub fn linkage(id: &str, leaf: Mat4) -> Mat4 {
    let Some((door, leg)) = id.split_once("/link-") else {
        return leaf;
    };
    let Some(d @ (_, s, x, y, _, h)) = member(door) else {
        return leaf;
    };
    if door.starts_with("exit") {
        let a = at(x, y + h - 3.35, s, 3.7);
        let tip = at(x, y + h - 11., s, 2.35);
        let b = transform(leaf, tip);
        let v = sub(b, a);
        let stroke = 0.72 * length(sub(tip, a));
        let mid = add(a, scale(v, (stroke / length(v).max(0.001)).min(0.84)));
        let (p, q) = if leg == "0" { (a, mid) } else { (mid, b) };
        return frame(p, q, [1., 0., 0.], Some(EXIT_SLEEVE));
    }
    let up = hinge_axis(d);
    let [a, mid, b] = pins(d, usize::from(matches!(leg, "2" | "3")), leaf);
    let (from, to) = match leg {
        "0" | "2" => (a, mid),
        "1" | "3" => (mid, b),
        "case" | "rod" => {
            let [p, q] = damper([a, mid, b], up);
            if leg == "case" {
                (p, q)
            } else {
                (q, p)
            }
        }
        _ => return leaf,
    };
    frame(from, to, up, None)
}

fn install(out: &mut Vec<Part>, id: &str, tag: &str, b: Builder, color: u32) {
    let key = format!("{id}/link-{tag}");
    let mut p = Part::new(&key, b.finish(), color).finish(0.31, 0.64);
    p.model = linkage(&key, IDENTITY);
    out.push(p);
}

// The two cheeks of the frame link straddle the tongue of the long arm.
// The web tapers into the bosses. The lower carrier also holds a dashpot.
fn carrier(i: usize, short: bool) -> Builder {
    let l = ARMS[i][usize::from(!short)];
    let mut b = Builder::new();
    let shaft =
        |b: &mut Builder, x, a, c, r, n| b.cylinder(pt(x, 0., a), pt(x, 0., c), r * INCH, n);
    for x in [0., l] {
        if short && x == l {
            for s in [-1., 1.] {
                shaft(&mut b, x, s * 0.395, s * 0.67, 0.705, 24);
                shaft(&mut b, x, s * 0.67, s * 0.73, 0.49, 20);
                shaft(&mut b, x, s * 0.73, s * 0.84, 0.30, 6);
            }
        } else {
            let h = if x == 0. && !short { 0.39 } else { 0.662 };
            shaft(&mut b, x, -h, h, 0.65, 24);
        }
    }
    for s in [-1., 1.] {
        let z = if short { 0.51 } else { 0.28 };
        let p = |x, w| pt(x, w, s * z);
        // Broad stamped flanges with radiused shoulders and an inset web.
        b.cuboid(p(l * 0.5, 0.), pt(l, 1.14, 0.195));
        for u in [-1., 1.] {
            b.cylinder(p(0., 0.51 * u), p(l, 0.51 * u), 0.105 * INCH, 8);
        }
        if !short {
            b.cuboid(pt(l * 0.58, 0., s * 0.463), pt(l * 0.61, 1.02, 0.177));
            for x in [1.97, l - 1.] {
                shaft(&mut b, x, s * 0.54, s * 0.61, 0.22, 12);
                shaft(&mut b, x, s * 0.61, s * 0.7, 0.148, 6);
            }
        }
    }
    if short {
        b.cuboid(pt(1.46, 0., 0.), pt(2.1, 0.55, 0.97));
        if i == 0 {
            shaft(&mut b, l * 0.71, -1.51, -0.54, 0.265, 14);
        } else {
            // Upper guide and its follower, parallel to the upper cheek.
            b.cylinder(pt(0., 0., 0.98), pt(l, 0., 0.98), 0.153 * INCH, 12);
            for u in [0., l] {
                shaft(&mut b, u, 0.69, 1.18, 0.25, 14);
            }
        }
    } else {
        b.cuboid(pt(0.5 * l, 0., 0.), pt(l, 0.54, 0.56));
        for s in [-1., 1.] {
            b.cylinder(
                pt(l * 0.23, 0., s * 0.25),
                pt(l - 0.63, 0., s * 0.58),
                0.14 * INCH,
                8,
            );
        }
    }
    b
}

fn fittings(d: Opening, jamb: &mut Builder, out: &mut Vec<Part>) {
    let mut leaf = Builder::new();
    let mut shoes = Builder::new();
    let axis = hinge_axis(d);
    for i in 0..2 {
        let [a, b] = mount(d, i);
        for (anchor, builder, side) in [(a, &mut *jamb, -1.), (b, &mut leaf, 1.)] {
            let q = |x: f64, z: f64| add(add(anchor, pt(side * x, 0., 0.)), scale(axis, z * INCH));
            // Recessed hinge fitting, bearing ears, collars and castellated pin.
            builder.cuboid(q(0.83, 0.), pt(0.63, 3.61, 1.10));
            for s in [-1., 1.] {
                builder.cuboid(q(0.36, 0.853 * s), pt(1.08, 0.32, 1.23));
                builder.cylinder(q(0., 0.67 * s), q(0., 1.034 * s), 0.692 * INCH, 20);
                builder.cylinder(q(0., 1.03 * s), q(0., 1.155 * s), 0.51 * INCH, 18);
                builder.cylinder(q(0., 1.15 * s), q(0., 1.31 * s), 0.335 * INCH, 6);
                for k in [-1., 1.] {
                    let p = |v| add(q(v, 1.47 * s), pt(0., 0., k * 0.32));
                    builder.cylinder(p(0.40), p(0.54), 0.135 * INCH, 6);
                }
            }
        }
        let (_, s, x, y, w, h) = d;
        let pad = |dx, dz| at(x - w / 2. + dx, y + h * BEARINGS[i], s, dz);
        shoes.cuboid(pad(2.28, 2.15), pt(1.08, 4.04, 0.74));
        shoes.cuboid(pad(1.95, 1.91), pt(1.86, 2.11, 0.62));
    }
    emit(out, &format!("{}/fittings", d.0), leaf, 0xb9c2c6);
    emit(out, &format!("{}/pockets", d.0), shoes, 0x253542);
}
pub fn build(out: &mut Vec<Part>, d: Opening, jamb: &mut Builder) {
    let (id, s, x, y, w, h) = d;
    if id.starts_with("exit") {
        for i in [0, 1] {
            let mut b = Builder::new();
            for dx in [-0.35 * w, 0.35 * w] {
                if i == 0 {
                    let q = |a| at(x + dx + a, y + h, s, 1.3);
                    jamb.cylinder(q(-1.5), q(1.5), 0.64 * INCH, 10);
                    jamb.cylinder(q(0.), at(x + dx, y + h - 3.35, s, 3.7), 0.36 * INCH, 8);
                }
                let z = dx * INCH;
                b.cylinder(
                    [0., 0., z],
                    [EXIT_SLEEVE, 0., z],
                    if i == 0 { 0.52 } else { 0.27 } * INCH,
                    10,
                );
            }
            install(
                out,
                id,
                &i.to_string(),
                b,
                if i == 0 { 0x899498 } else { 0xb9c2c6 },
            );
        }
        return;
    }
    fittings(d, jamb, out);
    for i in 0..4 {
        install(
            out,
            id,
            &i.to_string(),
            carrier(i / 2, i % 2 == 0),
            if i % 2 == 0 { 0x96a4ac } else { 0xc8ccca },
        );
    }
    for sleeve in [false, true] {
        let mut b = Builder::new();
        let radius = if sleeve { 0.29 } else { 0.138 };
        b.cylinder(pt(0., 0., 0.), pt(3.82, 0., 0.), radius * INCH, 16);
        b.cylinder(pt(0., 0., -0.18), pt(0., 0., 0.18), 0.39 * INCH, 18);
        if sleeve {
            for u in [0.46, 3.23, 3.65] {
                b.cylinder(pt(u, 0., 0.), pt(u + 0.14, 0., 0.), 0.363 * INCH, 16);
            }
        }
        install(
            out,
            id,
            if sleeve { "case" } else { "rod" },
            b,
            if sleeve { 0x45545d } else { 0xe0e5e8 },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_pins_follow_their_frames_throughout_the_swing() {
        for &d @ (id, s, x, y, _, h) in &DOORS[..8] {
            let exit = id.starts_with("exit");
            let parts = leaf(id);
            let links = parts.iter().filter(|p| p.id.contains("/link-")).count();
            assert_eq!(links, if exit { 2 } else { 6 });
            for step in 0..=200 {
                let t = step as f64 / 200.;
                let leaf = travel::pose(d, id, t);
                assert_eq!(linkage(id, leaf), leaf);
                let mat = |k: usize| linkage(&format!("{id}/link-{k}"), leaf);
                for (i, lens) in ARMS.iter().enumerate().take(if exit { 1 } else { 2 }) {
                    let (a, tip, l, k) = if exit {
                        (
                            at(x, y + h - 3.35, s, 3.7),
                            at(x, y + h - 11., s, 2.35),
                            EXIT_SLEEVE,
                            EXIT_SLEEVE,
                        )
                    } else {
                        let [a, b] = mount(d, i);
                        (a, b, lens[0] * INCH, lens[1] * INCH)
                    };
                    let (m, n) = (mat(i * 2), mat(i * 2 + 1));
                    let err =
                        |p, q| assert!(length(sub(p, q)) < 1e-5, "{id} {step} {i}: {p:?} {q:?}");
                    err(transform(m, [0.; 3]), a);
                    err(transform(m, [l, 0., 0.]), transform(n, [0.; 3]));
                    err(transform(n, [k, 0., 0.]), transform(leaf, tip));
                    if !exit && i == 0 {
                        let [p, q] = damper(pins(d, 0, leaf), hinge_axis(d));
                        let gap = length(sub(p, q)) / INCH;
                        assert!((4.0..7.64).contains(&gap), "{id} {step} {gap}");
                        for (tag, v) in [("case", p), ("rod", q)] {
                            err(
                                transform(linkage(&format!("{id}/link-{tag}"), leaf), [0.; 3]),
                                v,
                            );
                        }
                    }
                }
            }
        }
    }
    #[test]
    fn bearing_hardware_passes_through_the_opening() {
        for &d @ (id, s, x, _, w, _) in &DOORS[..4] {
            let parts = leaf(id);
            let mut worst = (f64::INFINITY, 0, "", 0.);
            for p in parts.iter().filter(|p| p.id.contains("/link-")) {
                for step in 0..=100 {
                    let m = linkage(&p.id, travel::pose(d, id, step as f64 / 100.));
                    for q in &p.mesh.positions {
                        let [u, v, z] = contracts::station(transform(m, q.map(f64::from)));
                        let offset = z * s - skin(u, v, 1.)[2] / INCH;
                        if offset.abs() <= 0.12 && u - x + w / 2. < worst.0 {
                            worst = (u - x + w / 2., step, p.id.as_str(), offset);
                        }
                    }
                }
            }
            eprintln!("{id} closest sampled hinge station relative to the jamb (in): {worst:?}");
            assert!(worst.0.is_finite() && worst.0 >= 0., "{id}: {worst:?}");
        }
    }
    #[test]
    fn moving_edge_does_not_slice_back_into_the_fixed_skin() {
        for &d @ (id, s, x, _, w, _) in &DOORS[..4] {
            let outline = sample_edges(&border(d));
            for step in 0..=200 {
                let m = travel::pose(d, id, step as f64 / 200.);
                for &[u, v] in &outline {
                    for z in [0., 1.63] {
                        let [a, b, c] = contracts::station(transform(m, at(u, v, s, z)));
                        if (a - x).abs() > w * 0.5 + 0.02 {
                            let gap = c.abs() - skin(a, b, 1.)[2] / INCH;
                            assert!(gap > 0., "{id} {step} {u} {v} {z} gap {gap}");
                        }
                    }
                }
            }
        }
    }
}
