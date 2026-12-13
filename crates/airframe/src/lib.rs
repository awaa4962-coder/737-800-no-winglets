//! Airframe loft. Stations are in inches until the final vertex transform.
pub mod engravings;
pub mod exterior;
pub mod flightdeck;
mod stations;
mod surfaces;
use contracts::{world, Part, Point, INCH};
use geometry::{cross, sample, sub, unit, Builder};
use stations::*;
use std::f64::consts::{FRAC_PI_2, PI};
pub use surfaces::{control_pose, control_pose_with_roll, pivot, wing_point};

pub fn height(x: f32) -> (f32, f32) {
    let [_, lo, hi, _] = sample(BODY, f64::from(x)).unwrap();
    (lo as f32, hi as f32)
}

pub use contracts::{Opening, DOORS};

fn smooth(x: f64, a: f64, b: f64) -> f64 {
    let t = ((x - a) / (b - a)).clamp(0., 1.);
    t * t * (3. - 2. * t)
}
pub fn skin(x: f64, y: f64, sign: f64) -> Point {
    let [_, lo, hi, width] = sample(BODY, x).unwrap();
    let h = ((2. * y - hi - lo) / (hi - lo)).clamp(-1., 1.);
    let blend = smooth(x, 64., 302.) * (1. - smooth(x, 959., 1270.));
    let breadth =
        width * (1. - h * h).max(0.).sqrt() * (1. + blend * (sample(BARREL, h).unwrap()[1] - 1.));
    world([x, y, sign * breadth])
}
/// Shared cylindrical projection for the belly hatches and their stencil ink.
pub fn belly(x: f64, u: f64) -> Point {
    let (lo, hi) = height(x as f32);
    let (mut a, mut b) = (lo as f64, 0.5 * (lo as f64 + hi as f64));
    for _ in 0..24 {
        let m = (a + b) * 0.5;
        if skin(x, m, 1.)[2] < u.abs() * INCH {
            a = m;
        } else {
            b = m;
        }
    }
    world([x, (a + b) * 0.5, u])
}
pub fn uv(x: f64, y: f64) -> [f64; 2] {
    [(x + 72.) / 1552., (y - 732.) / 448.]
}

// Blend the wheel-well fairing into the pressure barrel aft of the packs.
// Its lower surface meets the outer sidewalls of the folded wheels; the
// well rim, leg cutout and belly light all follow this same loft.
pub fn well_fairing(x: f64, y: f64, z: f64) -> f64 {
    let f = smooth(x, 654., 680.) * smooth(x, 834., 729.) * smooth(y, 808., 778.);
    y + f * (contracts::main_bay_skin(z) - y)
}

fn polar(x: f64, a: f64, sign: f64) -> Point {
    let [_, lo, hi, _] = sample(BODY, x).unwrap();
    let y = (hi + lo + (hi - lo) * a.sin()) * 0.5;
    let mut p = skin(x, y, sign);
    p[1] += (well_fairing(x, y, p[2] / INCH) - y) * INCH;
    p
}
fn station_angle(x: f64, y: f64) -> f64 {
    let [_, lo, hi, _] = sample(BODY, x).unwrap();
    ((2. * y - lo - hi) / (hi - lo)).clamp(-1., 1.).asin()
}
fn hull(parts: &mut Vec<Part>, sign: f64, extra: &[Opening]) {
    let side = if sign > 0. { "l" } else { "r" };
    let mut skin_mesh = Builder::new();
    let mut nose = Builder::new();
    let opens: Vec<_> = DOORS
        .into_iter()
        .chain(extra.iter().copied())
        .filter(|r| r.1 == sign)
        .collect();
    let mut leaves = vec![];
    let mut xs = vec![-20., 1420.];
    let mut levels = vec![];
    for &(_, _, x, y, w, h) in &opens {
        for k in 0..=6 {
            xs.push(x + w * (k as f64 / 6. - 0.5));
        }
        levels.extend([y, y + h]);
        leaves.push(Builder::new());
    }
    let mut prev = -100.;
    for &[x, _, _, _] in BODY {
        if x > 1420. {
            break;
        }
        if x - prev
            >= if (135.0..1080.).contains(&x) {
                12.
            } else if (60.0..1250.).contains(&x) {
                4.
            } else {
                0.8
            }
            || x == BODY.last().unwrap()[0]
        {
            xs.push(x);
            prev = x;
        }
    }
    xs.sort_by(f64::total_cmp);
    xs.dedup_by(|a, b| (*a - *b).abs() < 1e-7);
    levels.sort_by(f64::total_cmp);
    levels.dedup();
    // Shared longitudinal stations and exact sill angles prevent cracks
    // between the movable pieces and their host, including the curved belly.
    type SectionPoint = (Point, Point, [f64; 2], f64);
    let mut strips: Vec<Vec<SectionPoint>> = vec![];
    for &x in &xs {
        let mut angles: Vec<f64> = (0..=36).map(|i| PI * i as f64 / 36. - FRAC_PI_2).collect();
        for &y in &levels {
            angles.push(station_angle(x, y));
        }
        // Use a common angular grid along each section. Additional aperture
        // bounds vary smoothly in the belly and merge at the crown.
        angles.sort_by(f64::total_cmp);
        let row = angles
            .into_iter()
            .map(|a| {
                let p = polar(x, a, sign);
                let u = sub(polar(x + 0.04, a, sign), polar(x - 0.04, a, sign));
                let v = sub(
                    polar(x, (a + 0.001).min(FRAC_PI_2), sign),
                    polar(x, (a - 0.001).max(-FRAC_PI_2), sign),
                );
                let n = unit(cross(u, v)).map(|c| c * sign);
                let y = p[1] / INCH + 694.75;
                (p, n, uv(x, y), y)
            })
            .collect();
        strips.push(row);
    }
    for (i, rows) in strips.windows(2).enumerate() {
        let x = (xs[i] + xs[i + 1]) * 0.5;
        let mut cache: Vec<Option<(usize, u32, u32)>> = vec![None; leaves.len() + 2];
        for j in 1..rows[0].len() {
            let p = [rows[0][j - 1], rows[1][j - 1], rows[1][j], rows[0][j]];
            let y = p.iter().map(|v| v.3).sum::<f64>() * 0.25;
            let owner = opens
                .iter()
                .position(|&(_, _, cx, cy, w, h)| (cx - x).abs() < w / 2. && y > cy && y < cy + h);
            let (mesh, k) = match owner {
                Some(k) => (&mut leaves[k], k + 2),
                None if x < -20. => (&mut nose, 1),
                _ => (&mut skin_mesh, 0),
            };
            let (a, b) = match cache[k] {
                Some((last, a, b)) if last + 1 == j => (a, b),
                _ => (
                    mesh.vertex(p[0].0, p[0].1, p[0].2),
                    mesh.vertex(p[1].0, p[1].1, p[1].2),
                ),
            };
            let c = mesh.vertex(p[2].0, p[2].1, p[2].2);
            let d = mesh.vertex(p[3].0, p[3].1, p[3].2);
            cache[k] = Some((j, d, c));
            let valid = |a: Point, b: Point, c: Point| {
                geometry::length(cross(sub(b, a), sub(c, a))) > 1e-10
            };
            if valid(p[0].0, p[1].0, p[2].0) {
                if sign > 0. {
                    mesh.face(a, b, c)
                } else {
                    mesh.face(a, c, b)
                }
            }
            if valid(p[0].0, p[2].0, p[3].0) {
                if sign > 0. {
                    mesh.face(a, c, d)
                } else {
                    mesh.face(a, d, c)
                }
            }
        }
    }
    for (id, b) in [
        (format!("body/{side}"), skin_mesh),
        (format!("radome/{side}"), nose),
    ]
    .into_iter()
    .chain(
        leaves
            .into_iter()
            .zip(opens)
            .map(|(b, o)| (o.0.to_owned(), b)),
    ) {
        let m = b.finish();
        if !m.indices.is_empty() {
            parts.push(Part::new(id, m, 0xf0f3f5).finish(0.33, 0.05));
        }
    }
}

fn windows(parts: &mut Vec<Part>, s: f64) {
    let mut frames = Builder::new();
    let mut panes = Builder::new();
    let mut end = Builder::new();
    for x in WINDOWS
        .iter()
        .copied()
        .chain(if s < 0. { Some(467.) } else { None })
    {
        if x <= 172. || x == 589.5 || x == 627.5 {
            continue;
        }
        let mut ring = vec![];
        let port_last = s > 0. && x == 1129.;
        let c = skin(x, 846.08, s);
        for i in 0..=16 {
            let k = (i % 16) / 4;
            let a = FRAC_PI_2 * (k as f64 + (i % 4) as f64 / 3.);
            let dx = if k == 0 || k == 3 { 1.62 } else { -1.62 };
            let dy = if k < 2 { 3.62 } else { -3.62 };
            let mut p = skin(x + dx + 3.18 * a.cos(), 846.08 + dy + 3.18 * a.sin(), s);
            p[2] += s * 0.005;
            ring.push(p);
        }
        let centre = [c[0], c[1], c[2] + s * 0.006];
        for pair in ring.windows(2) {
            let pane = if port_last { &mut end } else { &mut panes };
            if s > 0. {
                pane.triangle(centre, pair[0], pair[1]);
            } else {
                pane.triangle(centre, pair[1], pair[0]);
            }
            if !port_last {
                let outer = |p: Point| {
                    [
                        c[0] + (p[0] - c[0]) * 1.12,
                        c[1] + (p[1] - c[1]) * 1.09,
                        p[2] + s * 0.0005,
                    ]
                };
                let (a, b) = if s > 0. {
                    (pair[0], pair[1])
                } else {
                    (pair[1], pair[0])
                };
                frames.quad(a, outer(a), outer(b), b);
            }
        }
    }
    // Glazing is a continuous lens. A separate face normal for each
    // triangle in a pane produced a false four-point star in reflections.
    for b in [&mut panes, &mut end] {
        for (p, n) in b.mesh.positions.iter().zip(&mut b.mesh.normals) {
            let [x, y, _] = contracts::station(p.map(f64::from));
            let du = sub(skin(x + 0.1, y, s), skin(x - 0.1, y, s));
            let dv = sub(skin(x, y + 0.1, s), skin(x, y - 0.1, s));
            *n = unit(cross(du, dv)).map(|u| (u * s) as f32);
        }
    }
    let hand = if s > 0. { "l" } else { "r" };
    parts.push(Part::new(format!("windows/{hand}"), panes.finish(), 0x162b39).finish(0.21, 0.26));
    parts.push(Part::new(format!("frames/{hand}"), frames.finish(), 0x929fa7).finish(0.4, 0.55));
    if s > 0. {
        parts.push(Part::new("last-port-window", end.finish(), 0x162b39));
    }
    flightdeck::mount(parts, s);
}
pub fn build(extra: &[Opening]) -> Vec<Part> {
    let mut parts = vec![];
    let mut trim = Builder::new();
    for s in [1., -1.] {
        hull(&mut parts, s, extra);
        windows(&mut parts, s);
        surfaces::wing(&mut parts, s);
        parts.push(surfaces::pylon(s, &mut trim));
    }
    parts.extend(exterior::fittings(trim));
    parts
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn doors_and_surfaces() {
        let parts = build(&[]);
        println!(
            "{} draws, {} triangles",
            parts.len(),
            parts
                .iter()
                .map(|p| p.mesh.indices.len() / 3)
                .sum::<usize>()
        );
        for p in &parts {
            assert_eq!(p.mesh.validate(), Ok(()), "{}", p.id);
        }
        for (id, ..) in DOORS {
            assert_eq!(parts.iter().filter(|p| p.id == id).count(), 1);
        }
        let tip = parts
            .iter()
            .flat_map(|p| &p.mesh.positions)
            .map(|v| v[2].abs())
            .fold(0_f32, f32::max);
        assert!((tip - 675.45 * 0.0254).abs() < 0.002);
    }
}
