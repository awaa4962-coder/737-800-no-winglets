//! Each actuator rotates around its own fixed pin; the chromed rod follows
//! the leaf pin. Neither segment is scaled as the distance between pins changes.
use super::*;
use contracts::transform;
use geometry::length;

struct Pins {
    anchor: Point,
    clevis: Point,
    reach: f64,
}
fn pins(p: &Panel, f: Frame) -> Pins {
    if p.id == "315A" {
        let mut b = f.inverse(p.point(-30.2, -10.8));
        b[2] -= 1.05;
        return Pins {
            anchor: [b[0], -10.5, -22.4],
            clevis: b,
            reach: 15.2,
        };
    }
    let apu = p.id == "apu-inlet";
    let sign = if p.id == "ram-air-right" { -1. } else { 1. };
    let x = if apu { 0.16 } else { -0.16 };
    let mut b = f.inverse(p.point(x * p.w, 0.165 * p.h));
    b[2] -= 1.05;
    Pins {
        anchor: [-0.40 * p.w * sign, b[1], if apu { -18.3 } else { -14.55 }],
        clevis: b,
        reach: if apu { 10.3 } else { 8.55 },
    }
}
pub(crate) fn actuator_pose(p: &Panel, piston: bool, t: f64) -> Mat4 {
    if t == 0. {
        return IDENTITY;
    }
    let frame = Frame::new(p);
    let x = pins(p, frame);
    let a = frame.world(x.anchor);
    let b = frame.world(x.clevis);
    let end = transform(p.pose(t), b);
    let (old, new) = (unit(sub(b, a)), unit(sub(end, a)));
    let axis = cross(old, new);
    let angle = length(axis).atan2(dot(old, new));
    let (o, shift) = if piston {
        (b, sub(end, b))
    } else {
        (a, [0.; 3])
    };
    airframe::pivot(o, axis, angle, shift)
}

pub(super) fn actuator(g: &mut Rack, depth: f64) {
    let Pins {
        anchor: a,
        clevis: b,
        reach,
    } = pins(g.p, g.frame);
    let dir = unit(sub(b, a));
    let pair = |v: Point, y| add(v, [0., y, 0.]);
    let at = |s| add(a, scale(dir, s));
    let tip = |s| sub(b, scale(dir, s));
    // Rear mounting shoe, motor head and paired lugs seated in the door.
    g.m(ALLOY)
        .cuboid([a[0], a[1], -depth + 0.25], [2.85, 2.7, 0.52]);
    g.screws([a[0], a[1], -depth + 0.5], 1.16, 1.05, 0.12);
    g.m(BLACK).cuboid(
        [a[0], a[1], (a[2] - depth) * 0.5 - 0.21],
        [2.04, 1.7, depth + a[2] - 0.54],
    );
    for s in [-1., 1.] {
        let u = pair(b, s * 0.37);
        g.item("back-clevis", PRIMER)
            .cuboid(add(u, [0., 0., 0.43]), [0.84, 0.17, 0.92]);
        g.item("back-clevis", PRIMER)
            .cylinder(pair(u, -0.085), pair(u, 0.085), 0.42, 18);
        g.m(AL)
            .cylinder(pair(a, s * 0.57), pair(a, s * 0.88), 0.59, 18);
        g.m(AL)
            .cuboid(add(pair(a, s * 0.73), [0., 0., -0.55]), [1.2, 0.31, 1.13]);
    }
    g.item("back-hardware", SS)
        .cylinder(pair(b, -0.57), pair(b, 0.57), 0.16, 16);
    g.item("back-hardware", SS)
        .cylinder(pair(b, 0.55), pair(b, 0.70), 0.25, 6);
    g.m(SS).cylinder(pair(a, -1.), pair(a, 1.), 0.23, 16);
    // Captive shaft overlaps the bore even at the largest pin separation.
    let housing = g.item("actuator", 0x74815e);
    housing.cylinder(pair(a, -0.52), pair(a, 0.52), 0.50, 20);
    housing.cylinder(at(0.), at(reach - 0.48), 0.39, 20);
    housing.frustum(at(reach - 0.58), at(reach), 0.47, 0.35, 20);
    for x in [0.78, 1.12, reach - 1.10, reach - 0.76] {
        housing.cylinder(at(x), at(x + 0.14), 0.46, 20);
    }
    let rod = g.item("piston", SS);
    rod.cylinder(tip(reach), tip(0.25), 0.192, 18);
    rod.cylinder(tip(0.92), tip(0.57), 0.285, 6);
    rod.cylinder(pair(b, -0.26), pair(b, 0.26), 0.33, 18);
    let y = a[1] - 1.;
    let cord = [
        [a[0], y + 0.68, a[2] - 1.32],
        [a[0], y - 0.68, a[2] - 1.47],
        [a[0] + 1.3, y - 1.17, a[2] - 1.52],
        [a[0] + 1.7, y - 1.17, -depth],
    ];
    g.item("conduit", BLACK).tube(&cord, 0.128, 12);
    g.m(BRASS)
        .cylinder(cord[0], add(cord[0], [0., -0.37, 0.]), 0.215, 6);
}

pub(super) fn build(g: &mut Rack) {
    let p = g.p;
    let (w, h, depth, count) = match p.id {
        "apu-inlet" => (p.w * 0.59, p.h * 0.78, 22., 5),
        "outflow-valve" => (p.w * 0.72, p.h * 0.78, 11., 0),
        _ => (p.w * 0.60, p.h * 1.46, 18., 9),
    };
    let towards = if p.id == "ram-air-right" { -1. } else { 1. };
    if count == 0 {
        // A discharge opening is a throat, not the ram-air louvre bank.
        let f = g.frame;
        let mut path = Vec::new();
        for [x, y] in p.rim() {
            let [u, v, _] = f.inverse(p.point(x, y));
            path.push([u * 0.91, v * 0.91, -depth + 0.38]);
        }
        path.push(path[0]);
        g.m(ALLOY).tube(&path, 0.145, 10);
        for j in [-1., 1.] {
            g.m(ALLOY)
                .cuboid([0., j * h * 0.66, -depth + 0.35], [w * 0.85, 0.45, 0.70]);
            for i in -2..=2 {
                let x = i as f64 * w * 0.18;
                g.m(SS).cylinder(
                    [x, j * h * 0.66, -depth + 0.65],
                    [x, j * h * 0.66, -depth + 0.80],
                    0.13,
                    6,
                );
            }
        }
        return;
    }
    // The grille lands on a continuous pair of rails at the far end of
    // the duct. The space alongside it contains the motor and feed cable.
    let cx = 0.105 * p.w * towards;
    let pitch = w / count as f64;
    for sign in [-1., 1.] {
        g.m(ALLOY)
            .cuboid([cx, h * 0.5 * sign, -depth + 1.48], [w + 0.54, 0.29, 3.]);
        g.m(SS).cylinder(
            [cx - w * 0.5, h * 0.5 * sign, -depth + 2.96],
            [cx + w * 0.5, h * 0.5 * sign, -depth + 2.96],
            0.105,
            12,
        );
        g.m(ALLOY)
            .cuboid([cx + sign * w * 0.5, 0., -depth + 1.48], [0.28, h, 3.]);
    }
    for i in 0..count {
        let x = cx - w * 0.5 + (i as f64 + 0.5) * pitch;
        // Rolled, curved vanes, with the lip anchored at both side rails.
        let at = |j: f64, y: f64| {
            [
                x + towards * pitch * (0.59 * j * j - 0.29),
                y * h * 0.5,
                -depth + 0.14 + 2.68 * j,
            ]
        };
        for j in 0..5 {
            let (a, b) = (j as f64 / 5., (j + 1) as f64 / 5.);
            g.m(ALLOY)
                .quad(at(a, -1.), at(a, 1.), at(b, 1.), at(b, -1.));
        }
        g.m(AL).cylinder(at(1., -1.), at(1., 1.), 0.07, 10);
    }
    actuator(g, depth);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strokes_keep_both_pins_and_a_positive_overlap() {
        for i in [7, 9, 10] {
            let p = &PANELS[i];
            let f = Frame::new(p);
            let x = pins(p, f);
            let (a, b) = (f.world(x.anchor), f.world(x.clevis));
            let ab = unit(sub(b, a));
            for i in 0..=100 {
                let t = i as f64 / 100.;
                let (h, r) = (p.pose_for("a/actuator", t), p.pose_for("a/piston", t));
                let moving = transform(p.pose(t), b);
                let span = length(sub(moving, a));
                let stroke = x.reach * INCH;
                assert!(length(sub(transform(h, a), a)) < 1e-5);
                assert!(length(sub(transform(r, b), moving)) < 1e-5);
                let ha = transform(h, add(a, scale(ab, stroke)));
                let rb = transform(r, sub(b, scale(ab, stroke)));
                let axis = unit(sub(moving, a));
                assert!(length(sub(ha, add(a, scale(axis, stroke)))) < 1e-5);
                assert!(length(sub(rb, sub(moving, scale(axis, stroke)))) < 1e-5);
                assert!(
                    span > stroke + INCH && 2. * stroke > span + INCH,
                    "{} {} {}",
                    p.id,
                    t,
                    span / INCH
                );
            }
        }
    }
}
