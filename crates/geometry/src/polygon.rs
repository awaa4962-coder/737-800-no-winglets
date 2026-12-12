//! Planar, concave rings with disjoint internal cutouts. Local projection
//! keeps tolerances independent of aircraft coordinates and wall orientation.
use super::*;
const EPS: f64 = 1e-12;
type P = [f64; 2];

fn orient(a: P, b: P, c: P) -> f64 {
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}
fn edges(r: &[usize]) -> impl Iterator<Item = (usize, usize)> + '_ {
    r.iter().copied().zip(r.iter().copied().cycle().skip(1))
}
fn area(p: &[P], r: &[usize]) -> f64 {
    edges(r).map(|(a, b)| orient([0.; 2], p[a], p[b])).sum()
}
fn within(a: P, b: P, p: P) -> bool {
    (0..2).all(|i| p[i] >= a[i].min(b[i]) - EPS && p[i] <= a[i].max(b[i]) + EPS)
}
fn crosses(a: P, b: P, c: P, d: P) -> bool {
    let x = orient(a, b, c);
    let y = orient(a, b, d);
    let z = orient(c, d, a);
    let w = orient(c, d, b);
    (x * y < 0. && z * w < 0.)
        || (x.abs() <= EPS && within(a, b, c))
        || (y.abs() <= EPS && within(a, b, d))
        || (z.abs() <= EPS && within(c, d, a))
        || (w.abs() <= EPS && within(c, d, b))
}
fn contains(p: &[P], ring: &[usize], q: P) -> bool {
    edges(ring).fold(false, |inside, (a, b)| {
        let (a, b) = (p[a], p[b]);
        inside
            ^ ((a[1] > q[1]) != (b[1] > q[1])
                && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0])
    })
}
fn clear(p: &[P], r: &[usize], a: usize, b: usize) -> bool {
    edges(r).all(|(i, j)| i == a || i == b || j == a || j == b || !crosses(p[a], p[b], p[i], p[j]))
}
fn bridge(
    p: &[P],
    rings: &[Vec<usize>],
    ring: &[usize],
    hole: &[usize],
) -> Result<Vec<usize>, Error> {
    let mut best = None;
    let mut distance = f64::INFINITY;
    // Connect the rightmost vertex to a visible vertex without crossing
    // any remaining hole or existing bridge.
    let (j, &b) = hole
        .iter()
        .enumerate()
        .max_by(|(_, a), (_, b)| p[**a][0].total_cmp(&p[**b][0]))
        .ok_or(Error::Degenerate)?;
    for (i, &a) in ring.iter().enumerate() {
        let d = (p[a][0] - p[b][0]).powi(2) + (p[a][1] - p[b][1]).powi(2);
        if d >= distance || !clear(p, ring, a, b) || !rings.iter().all(|r| clear(p, r, a, b)) {
            continue;
        }
        let mid = std::array::from_fn(|k| (p[a][k] + p[b][k]) * 0.5);
        if !contains(p, &rings[0], mid) || rings[1..].iter().any(|r| contains(p, r, mid)) {
            continue;
        }
        best = Some(i);
        distance = d;
    }
    let i = best.ok_or(Error::InvalidContour)?;
    let mut merged = ring[..=i].to_vec();
    merged.extend_from_slice(&hole[j..]);
    merged.extend_from_slice(&hole[..=j]);
    merged.extend_from_slice(&ring[i..]);
    Ok(merged)
}
fn ears(p: &[P], mut ring: Vec<usize>) -> Result<Vec<[usize; 3]>, Error> {
    let mut tris = Vec::with_capacity(ring.len() - 2);
    while ring.len() > 2 {
        let n = ring.len();
        let mut ear = None;
        for i in 0..n {
            let a = ring[(i + n - 1) % n];
            let b = ring[i];
            let c = ring[(i + 1) % n];
            let turn = orient(p[a], p[b], p[c]);
            if turn.abs() <= EPS && within(p[a], p[c], p[b]) {
                ear = Some(i);
                break;
            }
            if turn <= EPS {
                continue;
            }
            if ring.iter().any(|&v| {
                v != a
                    && v != b
                    && v != c
                    && orient(p[a], p[b], p[v]) >= -EPS
                    && orient(p[b], p[c], p[v]) >= -EPS
                    && orient(p[c], p[a], p[v]) >= -EPS
            }) {
                continue;
            }
            ear = Some(i);
            tris.push([a, b, c]);
            break;
        }
        ring.remove(ear.ok_or(Error::InvalidContour)?);
    }
    Ok(tris)
}

impl Builder {
    /// The outer ring's winding determines the normal. Holes can use either
    /// winding. Invalid or touching contours leave the builder unchanged.
    pub fn polygon(&mut self, contour: &[Point], holes: &[&[Point]]) -> Result<(), Error> {
        if contour.len() < 3 {
            return Err(Error::Degenerate);
        }
        let origin = contour[0];
        let area_vector = contour.windows(2).fold([0.; 3], |acc, edge| {
            add(acc, cross(sub(edge[0], origin), sub(edge[1], origin)))
        });
        let normal = unit(area_vector);
        if normal == [0.; 3] {
            return Err(Error::Degenerate);
        }
        let u = axis_perpendicular(normal);
        let v = cross(normal, u);
        let span = contour
            .iter()
            .map(|&q| length(sub(q, origin)))
            .fold(0., f64::max);
        let mut points = Vec::new();
        let mut rings = Vec::new();
        let mut planar = Vec::new();
        let mut target_area = 0.;
        for source in std::iter::once(contour).chain(holes.iter().copied()) {
            let mut ring = Vec::new();
            for &pt in source {
                if !point_ok(pt) {
                    return Err(Error::NonFinite);
                }
                if !ring.is_empty() && points.last() == Some(&pt) {
                    continue;
                }
                let q = scale(sub(pt, origin), span.recip());
                if dot(q, normal).abs() > 1e-7 {
                    return Err(Error::NonPlanar);
                }
                ring.push(points.len());
                points.push(pt);
                planar.push([dot(q, u), dot(q, v)]);
            }
            if ring.len() > 1 && points[ring[0]] == *points.last().unwrap() {
                points.pop();
                planar.pop();
                ring.pop();
            }
            if ring.len() < 3 {
                return Err(Error::Degenerate);
            }
            let signed = area(&planar, &ring);
            if signed.abs() <= EPS {
                return Err(Error::Degenerate);
            }
            if (signed > 0.) != rings.is_empty() {
                ring.reverse()
            }
            target_area += area(&planar, &ring);
            rings.push(ring);
        }
        if target_area <= EPS {
            return Err(Error::InvalidContour);
        }
        for (j, r) in rings.iter().enumerate() {
            for (a, b) in edges(r) {
                if !rings[..=j].iter().all(|s| clear(&planar, s, a, b)) {
                    return Err(Error::InvalidContour);
                }
            }
            if j > 0
                && (!contains(&planar, &rings[0], planar[r[0]])
                    || rings[1..]
                        .iter()
                        .enumerate()
                        .any(|(k, s)| k + 1 != j && contains(&planar, s, planar[r[0]])))
            {
                return Err(Error::InvalidContour);
            }
        }
        let rightmost = |r: &Vec<usize>| {
            r.iter()
                .map(|&a| planar[a][0])
                .fold(f64::NEG_INFINITY, f64::max)
        };
        rings[1..].sort_by(|a, b| rightmost(b).total_cmp(&rightmost(a)));
        let mut merged = rings[0].clone();
        for hole in &rings[1..] {
            merged = bridge(&planar, &rings, &merged, hole)?
        }
        let triangles = ears(&planar, merged)?;
        let total: f64 = triangles
            .iter()
            .map(|&[a, b, c]| orient(planar[a], planar[b], planar[c]))
            .sum();
        if (total - target_area).abs() > EPS * points.len() as f64 {
            return Err(Error::InvalidContour);
        }
        let base = self.mesh.positions.len() as u32;
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        for q in &planar {
            for i in 0..2 {
                lo[i] = lo[i].min(q[i]);
                hi[i] = hi[i].max(q[i]);
            }
        }
        for (xyz, q) in points.into_iter().zip(planar) {
            self.vertex(
                xyz,
                normal,
                std::array::from_fn(|i| (q[i] - lo[i]) / (hi[i] - lo[i])),
            );
        }
        for [a, b, c] in triangles {
            self.face(base + a as u32, base + b as u32, base + c as u32);
        }
        Ok(())
    }
}
