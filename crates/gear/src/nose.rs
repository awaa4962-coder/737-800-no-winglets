//! Nose strut and folding drag brace. The upper fork turns about a fixed
//! roof pin, while the lower fork follows the moving collar on the barrel.
use super::*;

pub(super) const TRUNNION: Point = [99.5, 764.5, 0.];
const FIXED: Point = [79.5, 782.4, 0.];
const MOVING: Point = [89.25, 743.2, 0.];

fn pins(progress: f64) -> [Point; 3] {
    let [a, b, o] = [FIXED, MOVING, TRUNNION].map(world);
    let [x, y, _] = sub(b, o);
    let (s, c) = (-FRAC_PI_2 * progress).sin_cos();
    let end = add(o, [x * c - y * s, x * s + y * c, 0.]);
    // A small knee offset at full extension selects a single solution
    // throughout travel, including an immediate reversal near downlock.
    let len2 = geometry::dot(sub(b, a), sub(b, a)) * 0.25 + (contracts::INCH * 1.27).powi(2);
    let d = sub(end, a);
    let mid = add(a, scale(d, 0.5));
    let h = (len2 - 0.25 * geometry::dot(d, d)).max(0.).sqrt();
    let knee = add(mid, scale(unit([-d[1], d[0], 0.]), h));
    [a, knee, end]
}

pub(super) fn drag_pose(id: &str, t: f64) -> Mat4 {
    let i = usize::from(id == "lower");
    let old = pins(0.);
    let new = pins(t);
    let direction = |p: [Point; 3]| {
        let [x, y, _] = sub(p[i + 1], p[i]);
        y.atan2(x)
    };
    let (s, c) = (direction(new) - direction(old)).sin_cos();
    let turn = [c, s, 0., 0., -s, c, 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.].map(|x| x as f32);
    multiply(
        translation(new[i]),
        multiply(turn, translation(scale(old[i], -1.))),
    )
}

fn lateral(p: Point, z: f64) -> Point {
    add(p, [0., 0., z])
}

pub(super) fn trunnion(
    out: &mut Vec<Part>,
    enamel: &mut Builder,
    metal: &mut Builder,
    steel: &mut Builder,
    head: Point,
) {
    let journal = sub(TRUNNION, NOSE.station);
    let foot = sub(MOVING, NOSE.station);
    enamel.frustum(head, journal, 3.08, 2.32, 24);
    disc(enamel, journal, 2.38, 17., 26);
    // Stop at the inner faces of the journal bosses, not in the sidewall.
    disc(steel, journal, 1.22, 22.598, 20);
    disc(metal, foot, 0.67, 5.4, 20);

    for s in [-1., 1.] {
        disc(metal, lateral(journal, 8.15 * s), 2.57, 0.72, 24);
        disc(steel, lateral(journal, 9.16 * s), 1.54, 1.25, 20);
        enamel.frustum(
            lateral(journal, 6.5 * s),
            add(head, [0., -5.48, 1.8 * s]),
            1.75,
            1.35,
            12,
        );
        let clevis = lateral(foot, 1.80 * s);
        enamel.cylinder(clevis, add(clevis, [4.9, 0., 0.]), 0.94, 14);
        disc(enamel, clevis, 1.44, 1.02, 24);
        disc(steel, lateral(foot, 2.45 * s), 1.03, 0.28, 20);
        disc(metal, lateral(foot, 2.73 * s), 0.76, 0.43, 6);
    }

    let [root, knee, elbow] = pins(0.).map(contracts::station);
    let mut mounts = Builder::new();
    let mut upper = Builder::new();
    let mut lower = Builder::new();
    // Split the exposed shaft at the rotating fork bosses.
    disc(&mut mounts, root, 1.02, 10.376, 18);
    for s in [-1., 1.] {
        // Two journal cheeks on the bay sidewalls and a fork clevis
        // beneath the roof channel carry the fixed end of each link.
        mounts.cuboid(lateral(TRUNNION, 13.98 * s), [6.85, 8.6, 1.84]);
        disc(&mut mounts, lateral(TRUNNION, 12.46 * s), 2.93, 1.90, 24);
        disc(&mut mounts, lateral(TRUNNION, 11.46 * s), 1.91, 0.32, 24);
        for i in 0..8 {
            let (v, u) = (TAU * i as f64 / 8.).sin_cos();
            disc(
                &mut mounts,
                add(TRUNNION, [2.49 * u, 2.49 * v, 11.32 * s]),
                0.23,
                0.39,
                6,
            );
        }
        for z in [4.23, 7.16] {
            let a = lateral(root, z * s);
            mounts.cuboid(add(a, [0., 2.74, 0.]), [2.87, 5.48, 0.72]);
            disc(&mut mounts, a, 1.52, 0.76, 18);
        }
        disc(&mut mounts, lateral(root, s * 8.46), 1.1, 0.48, 6);
        disc(&mut mounts, lateral(root, s * 7.36), 1.02, 2.096, 18);
        let a = lateral(root, s * 5.75);
        let b = lateral(knee, s * 1.86);
        web_link(&mut upper, a, b, [0., 0., 1.], 1.03, 0.88);
        disc(&mut upper, a, 1.43, 1.72, 20);
        disc(&mut upper, b, 1.50, 1.12, 24);
        disc(&mut upper, lateral(knee, 2.57 * s), 1.10, 0.32, 24);
        disc(&mut upper, lateral(knee, 2.94 * s), 0.84, 0.50, 6);
        disc(&mut upper, lateral(knee, 3.22 * s), 0.45, 0.24, 18);
    }
    // The two cheeks converge onto ONE fluted drag member. Keep the
    // through-pin coaxial with the existing solved knee, even in reverse.
    disc(&mut upper, knee, 0.66, 5.6, 18);
    disc(&mut lower, knee, 1.36, 2.56, 24);
    disc(&mut lower, elbow, 1.22, 2.48, 24);
    web_link(&mut lower, knee, elbow, [0., 0., 1.], 1.63, 1.03);
    let axis = unit(sub(knee, root));
    let along = |d| add(root, scale(axis, d));
    upper.frustum(along(0.32), along(13.9), 1.63, 1.28, 22);
    for d in [1.1, 3.4, 7.5, 12.6] {
        upper.cylinder(along(d), along(d + 0.42), 1.70 - 0.021 * d, 22);
    }
    upper.cylinder(along(13.9), along(18.96), 0.74, 20);
    for s in [-1., 1.] {
        let foot = lateral(along(15.9), 1.24 * s);
        upper.cylinder(along(15.9), foot, 0.57, 12);
        disc(&mut upper, foot, 0.86, 0.64, 16);
    }
    emit(out, "nose-trunnion/cast", mounts, [0.; 3], 1., ALLOY);
    emit(out, "gear/nose/drag-upper", upper, [0.; 3], 1., PAINT);
    emit(out, "gear/nose/drag-lower", lower, [0.; 3], 1., ALLOY);
}

// Bellcrank on the side wall, pushrod to the door. The endpoint follows
// the same compound rotation as the curved skin, including its seal offset.
const EYE: Point = [89., 750., 10.7];
fn linkage(s: f64, t: f64) -> [Point; 3] {
    let a = [89., 772.45, s * 13.76];
    let leaf = if s > 0. {
        "gear/nose-door/l"
    } else {
        "gear/nose-door/r"
    };
    let b = contracts::station(contracts::transform(
        pose(leaf, t),
        world([EYE[0], EYE[1], s * EYE[2]]),
    ));
    let v = sub(b, a);
    let len = geometry::dot(v, v).sqrt();
    let u = (len * len + 7.7f64.powi(2) - 15.43f64.powi(2)) / (2. * len);
    let j = add(
        add(a, scale(v, u / len)),
        scale(unit([v[1], -v[0], 0.]), (7.7 * 7.7 - u * u).sqrt()),
    );
    [a, j, b]
}
pub(super) fn drive_pose(id: &str, t: f64) -> Mat4 {
    let s = if id.ends_with("/l") { 1. } else { -1. };
    let i = usize::from(id.contains("/rod/"));
    let old = linkage(s, 0.);
    let new = linkage(s, t);
    seat(old[i], old[i + 1], new[i], new[i + 1])
}
pub(super) fn door_gear(
    out: &mut Vec<Part>,
    panel: &mut Builder,
    hand: &str,
    s: f64,
    p: Point,
    q: Point,
) {
    let [a, j, b] = linkage(1., 0.);
    // Double flanges and a shear web around the articulated door shoe.
    for off in [-0.42, 0.42] {
        let [l, r, o] = [p, q, b].map(|v| add(v, [off, 0., 0.]));
        panel.triangle(l, r, o);
        panel.triangle(l, o, r);
        for end in [l, r] {
            panel.cylinder(o, end, 0.24, 8);
        }
    }
    panel.cylinder(p, q, 0.46, 10);
    panel.cylinder(add(b, [-0.76, 0., 0.]), add(b, [0.76, 0., 0.]), 0.63, 16);
    let mut rocker = Builder::new();
    web_link(&mut rocker, a, j, [1., 0., 0.], 1.16, 0.43);
    disc(&mut rocker, a, 0.90, 1.76, 16);
    disc(&mut rocker, j, 0.69, 1.32, 16);
    for point in [a, j] {
        disc(&mut rocker, lateral(point, -0.83), 0.42, 0.62, 6);
    }
    let mut rod = Builder::new();
    rod.cylinder(j, b, 0.23, 12);
    for (start, end) in [(j, b), (b, j)] {
        let v = unit(sub(end, start));
        rod.sphere(start, 0.53, 12);
        rod.cylinder(start, add(start, scale(v, 1.86)), 0.34, 12);
        rod.cylinder(
            add(start, scale(v, 1.64)),
            add(start, scale(v, 2.03)),
            0.42,
            6,
        );
    }
    emit(
        out,
        &format!("gear/nose-drive/rocker/{hand}"),
        rocker,
        [0.; 3],
        s,
        PAINT,
    );
    emit(
        out,
        &format!("gear/nose-drive/rod/{hand}"),
        rod,
        [0.; 3],
        s,
        (0xc0a16e, 0.34, 0.65),
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use contracts::transform;
    #[test]
    fn door_drive_stays_on_both_pins() {
        for (hand, sign) in [("l", 1.), ("r", -1.)] {
            let base = linkage(sign, 0.);
            for i in 0..=100 {
                let t = i as f64 * 0.01;
                let now = linkage(sign, t);
                for (j, name) in ["rocker", "rod"].iter().enumerate() {
                    let m = pose(&format!("gear/nose-drive/{name}/{hand}"), t);
                    for h in j..=j + 1 {
                        let err = sub(contracts::transform(m, world(base[h])), world(now[h]));
                        assert!(
                            geometry::dot(err, err) < 1e-10,
                            "{hand} {name} {i}% {err:?}"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn drag_both_ends_and_knee_remain_on_their_pins() {
        let [root, knee, foot] = pins(0.);
        let aligned = |a, b| assert!(geometry::length(sub(a, b)) < 0.000005, "{a:?} != {b:?}");
        for step in 0..=100 {
            let t = step as f64 / 100.;
            let upper = pose("gear/nose/drag-upper", t);
            let lower = pose("gear/nose/drag-lower", t);
            let leg = pose("gear/nose/strut", t);
            aligned(root, transform(upper, root));
            aligned(transform(lower, foot), transform(leg, foot));
            aligned(transform(upper, knee), transform(lower, knee));
            aligned(transform(leg, world(TRUNNION)), world(TRUNNION));
        }
    }
}
