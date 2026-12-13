//! Main side strut in the trunnion plane. The two rigid arms use the
//! existing barrel transform. Stations are a fit to this model's spar and
//! oleo; no claim of measured Boeing hardpoints.
use super::*;

fn joints(sign: f64, swing: Mat4) -> [Point; 3] {
    let a = [710., 791., 81. * sign];
    let b = contracts::station(contracts::transform(
        swing,
        world([710., 758., 116. * sign]),
    ));
    let d = sub(b, a);
    let n = unit([0., -sign * d[2], sign * d[1]]);
    let h = ((33. * 33. + 35. * 35. - geometry::dot(d, d)) * 0.25 + 1.21)
        .max(0.)
        .sqrt();
    [a, add(scale(add(a, b), 0.5), scale(n, h)), b]
}

pub(super) fn motion(id: &str, s: f64, swing: Mat4) -> Mat4 {
    let i = usize::from(id.ends_with("-lower"));
    let p = joints(s, IDENTITY);
    let q = joints(s, swing);
    seat(p[i], p[i + 1], q[i], q[i + 1])
}

pub(super) fn build(out: &mut Vec<Part>, prefix: &str, s: f64, barrel: &mut Builder) {
    let [root, knee, end] = joints(1., IDENTITY);
    let x = [1., 0., 0.];
    barrel.cylinder(
        sub(end, MAIN.station),
        sub(add(end, [-8.6, 0., 0.]), MAIN.station),
        1.88,
        18,
    );
    for (kind, a, b) in [("upper", root, knee), ("lower", end, knee)] {
        let mut part = Builder::new();
        let collar = |k: &mut Builder, p: Point, w: f64, r: f64, n| {
            k.cylinder(add(p, scale(x, -w)), add(p, scale(x, w)), r, n);
        };
        if kind == "upper" {
            for f in [-1., 1.] {
                let at = |p| add(p, scale(x, 1.48 * f));
                web_link(&mut part, at(a), at(b), x, 0.56, 1.29);
                collar(&mut part, at(b), 0.57, 1.89, 20);
            }
            collar(&mut part, b, 2.34, 1.03, 20);
            collar(&mut part, b, 2.52, 0.81, 6);
            collar(&mut part, a, 2.46, 2.03, 20);
        } else {
            web_link(&mut part, a, b, x, 1.39, 1.52);
            collar(&mut part, b, 0.88, 1.76, 20);
            collar(&mut part, a, 1.64, 1.82, 20);
        }
        if kind == "lower" {
            collar(&mut part, a, 2.69, 0.86, 6);
        }
        emit(
            out,
            &format!("{prefix}/brace-{kind}"),
            part,
            [0.; 3],
            s,
            PAINT,
        );
    }
}

#[cfg(test)]
#[test]
fn elbow_closes_at_both_ends() {
    for (id, s) in [("gear/main-l", 1.), ("gear/main-r", -1.)] {
        let p = joints(s, IDENTITY);
        for j in 0..=100 {
            let t = j as f64 / 100.;
            let q = joints(s, pose(&format!("{id}/barrel"), t));
            for (i, arm) in ["upper", "lower"].iter().enumerate() {
                let m = pose(&format!("{id}/brace-{arm}"), t);
                for h in i..=i + 1 {
                    let err = sub(contracts::transform(m, world(p[h])), world(q[h]));
                    assert!(geometry::dot(err, err) < 1e-10, "{id} {arm} {j}%");
                }
            }
        }
    }
}
