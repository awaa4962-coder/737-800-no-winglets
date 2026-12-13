//! Station-space geometry used by both the rails and the moving leaf.
//! Intermediate waypoints are interpolated teaching poses, not rigging data.
use super::*;
use airframe::pivot;
use contracts::{multiply, Mat4, IDENTITY};
use geometry::{cross, scale, sub, unit};

fn ease(p: f64, a: f64, b: f64) -> f64 {
    let u = ((p - a) / (b - a)).clamp(0., 1.);
    u * u * (3. - 2. * u)
}

pub fn cargo_pose((_, s, x, y, _, h): Opening, t: f64) -> Mat4 {
    let top = skin(x, y + h, s);
    let angle = (h * INCH).atan2((top[2] - skin(x, y, s)[2]).abs());
    // Twin overhead hinge arms carry the upper edge on an arc. The plug
    // unseats first. No translation across the cargo ceiling.
    let plug = ease(t, 0., 0.22);
    let sweep = ease(t, 0.14, 1.);
    let (sn, cs) = (angle * sweep).sin_cos();
    pivot(
        top,
        [1., 0., 0.],
        s * angle * sweep,
        [
            0.,
            (4.4 * sn - 4.1 * (1. - cs)) * INCH,
            -s * (1.37 * plug + 4.4 * (1. - cs) + 4.1 * sn) * INCH,
        ],
    )
}

pub(super) const BEARINGS: [f64; 2] = [0.285, 0.61];

pub(super) fn hinge_axis((_, s, x, y, w, h): Opening) -> Point {
    let [lo, hi] = BEARINGS.map(|v| skin(x - 0.5 * w, y + h * v, s));
    unit(sub(hi, lo))
}

pub fn pose(d: Opening, id: &str, p: f64) -> Mat4 {
    let (key, s, x, y, w, h) = d;
    if p <= 0. {
        return IDENTITY;
    }
    let exit = key.starts_with("exit");
    let cargo = key.starts_with("cargo");
    let leaf = if cargo {
        cargo_pose(d, ((p - 0.125) / 0.875).max(0.))
    } else if exit {
        let unseat = ease(p, 0.025, 0.107) * (1. - ease(p, 0.107, 0.245));
        pivot(
            skin(x, y + h, s),
            [1., 0., 0.],
            -s * 125f64.to_radians() * ease(p, 0.107, 1.),
            [0., -0.44 * unseat * INCH, -s * 0.86 * unseat * INCH],
        )
    } else {
        // A vertical world axis lifts the upper hinge away from the tapered
        // fuselage as the door turns. Fit the axis to both bearing stations.
        let u = x - 0.5 * w;
        let axis = hinge_axis(d);
        let lift = ease(p, 0.065, 0.216);
        let withdraw = ease(p, 0.216, 0.51);
        let sweep = ease(p, 0.375, 1.);
        let clear = -1.9 * lift + 5.8 * withdraw - 1.92 * ease(p, 0.64, 1.);
        let rise = 1.05 * (lift - ease(p, 0.22, 0.32));
        pivot(
            skin(u, y + h * 0.45, s),
            axis,
            -s * 170f64.to_radians() * sweep,
            [
                -1.78 * ease(p, 0.55, 1.) * INCH,
                (rise - s * axis[2] * clear) * INCH,
                s * axis[1] * clear * INCH,
            ],
        )
    };
    let motion = if id.ends_with("/pull") {
        let py = y + h * if cargo { 0.49 } else { 0.54 };
        let mount = skin(x, py, s);
        let normal = unit(cross(
            sub(skin(x + 0.1, py, s), mount),
            sub(skin(x, py + 0.1, s), mount),
        ));
        let release = ease(p, 0., 0.075) * (1. - ease(p, 0.19, 0.37));
        let rotate = ease(p, 0.052, 0.172) * (1. - ease(p, 0.20, 0.34));
        let reach = if cargo { 1.56 } else { 1.13 };
        pivot(
            mount,
            normal,
            s * rotate * if cargo { 1.40 } else { 0.88 },
            scale(normal, s * reach * release * INCH),
        )
    } else if id.ends_with("/lever") {
        let pivot_at = at(x, y + h * 0.511, s, 3.08);
        let axis = unit(cross(
            sub(at(x + 0.1, y + h * 0.511, s, 3.08), pivot_at),
            sub(at(x, y + h * 0.511 + 0.1, s, 3.08), pivot_at),
        ));
        // Lever moves on the moulding, not on the fixed fuselage.
        pivot(pivot_at, axis, -s * 1.04 * ease(p, 0., 0.166), [0.; 3])
    } else if id.ends_with("/release") {
        pivot(
            at(x, y + exit_latch(h) + 0.51, s, 2.6),
            [1., 0., 0.],
            s * 0.85 * ease(p, 0., 0.13),
            [0.; 3],
        )
    } else {
        return leaf;
    };
    multiply(leaf, motion)
}

#[cfg(test)]
mod tests {
    use super::*;
    use contracts::transform;
    use geometry::{dot, length};
    #[test]
    fn reversible_rigid_motion_and_handedness() {
        for d @ (id, s, x, y, _, h) in DOORS {
            let tip = skin(x, y, s);
            let top = skin(x, y + h, s);
            let handle = format!(
                "{id}/{}",
                if id.starts_with("exit") {
                    "release"
                } else {
                    "pull"
                }
            );
            assert_eq!(pose(d, &handle, 0.), IDENTITY);
            let mut last = tip;
            for j in 0..=200 {
                let p = j as f64 / 200.;
                let m = pose(d, id, p);
                let a = transform(m, tip);
                assert!(length(sub(a, last)) < 0.055, "{id} {p}");
                last = a;
                for k in [m, pose(d, &handle, p)] {
                    let axis = |i: usize| [0, 1, 2].map(|j| f64::from(k[4 * i + j]));
                    assert!((dot(axis(0), cross(axis(1), axis(2))) - 1.).abs() < 1e-5);
                }
                if id.starts_with("cargo") {
                    assert!(s * (a[2] - tip[2]) < 1e-5);
                    assert!(a[1] >= tip[1] - 1e-5);
                } else if id.starts_with("exit") {
                    let q = transform(m, top);
                    if j == 20 {
                        assert!(q[1] < top[1] && (q[2] - top[2]) * s < 0.);
                    }
                    if j >= 49 || j == 0 {
                        assert!(length(sub(q, top)) < 1e-5);
                        assert!((a[2] - tip[2]) * s >= -1e-5);
                    }
                    if j == 200 {
                        assert!((m[5] as f64 - 125f64.to_radians().cos()).abs() < 1e-5);
                    }
                } else {
                    if j == 40 {
                        assert!(a[1] > tip[1] && (a[2] - tip[2]) * s < 0.)
                    }
                    if j == 200 {
                        assert!(a[0] < tip[0] - 0.55 && (a[2] - tip[2]) * s > 0.)
                    }
                }
            }
        }
    }
}
