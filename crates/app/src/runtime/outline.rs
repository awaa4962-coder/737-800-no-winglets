//! The same station curves and service masks cut the skin and define its outline.
//! Only the hovered or selected ring owns a GPU allocation.
use super::*;
use geometry::{Builder, Point};
#[derive(Default)]
pub(super) struct Outline {
    choice: u32,
    hover: u32,
    current: Option<(u32, Draw)>,
}
fn applicable(a: u32) -> bool {
    matches!(a,20..=30|70..=81|401..=459)
}
fn contour(a: u32) -> Vec<Point> {
    if a == 20 {
        let (lo, hi) = airframe::height(-20.);
        return (0..=96)
            .map(|i| {
                let r = i as f64 * std::f64::consts::TAU / 96.;
                airframe::skin(
                    -20.,
                    (hi + lo) as f64 * 0.5 + ((hi - lo) as f64 * 0.5) * r.sin(),
                    r.cos().signum(),
                )
            })
            .collect();
    }
    let mut path = Vec::new();
    if a < 70 {
        let door = airframe::DOORS[(a - 21) as usize];
        let ring = cabin::border(door);
        for (i, &[x, y]) in ring.iter().enumerate() {
            let [u, v] = ring[(i + 1) % ring.len()];
            let n = ((u - x).hypot(v - y) / 1.4).ceil() as usize;
            for j in 0..n {
                let t = j as f64 / n as f64;
                let mut p = airframe::skin(x + (u - x) * t, y + (v - y) * t, door.1);
                p[2] += door.1 * 0.008;
                path.push(p);
            }
        }
    } else {
        let p = &service::PANELS[service::index(a)];
        let ring = p.contour();
        for (i, &[x, y]) in ring.iter().enumerate() {
            let [u, v] = ring[(i + 1) % ring.len()];
            let n = (((u - x).hypot(v - y) / 1.4).ceil() as usize).max(1);
            for j in 0..n {
                let t = j as f64 / n as f64;
                path.push(p.point(x + t * (u - x), y + t * (v - y)));
            }
        }
    }
    path.push(path[0]);
    path
}
impl Outline {
    pub fn focus(&mut self, a: u32) {
        if applicable(a) {
            self.choice = if self.choice == a { 0 } else { a };
        } else if !matches!(a, 2 | 3 | 8 | 40) {
            self.choice = 0;
        }
    }
    pub fn hover(&mut self, a: u32, on: bool) {
        self.hover = if on && applicable(a) { a } else { 0 };
    }
    pub fn draw(&mut self, r: &mut Renderer, draws: &mut Vec<Draw>) -> Result<(), String> {
        let key = if self.hover > 0 {
            self.hover
        } else {
            self.choice
        };
        if self.current.is_some_and(|(a, _)| a != key) {
            if let Some((_, d)) = self.current.take() {
                r.remove(d.mesh);
            }
        }
        if key == 0 {
            return Ok(());
        }
        if self.current.is_none() {
            let mut b = Builder::new();
            b.tube(&contour(key), if key < 70 { 0.008 } else { 0.004 }, 6);
            let mut m = gfx::Material::paint(0xff9508, 0.52, 0.);
            m.shading = gfx::Shading::Unlit;
            m.emissive = [1., 0.16, 0.];
            m.polygon_offset = Some([-1., -1.]);
            let mut d = Draw::new(r.upload(&b.finish())?, m);
            d.cast_shadow = false;
            d.receive_shadow = false;
            self.current = Some((key, d));
        }
        draws.push(self.current.unwrap().1);
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn outline_matches_rounded_seals() {
        for (i, &d) in airframe::DOORS.iter().enumerate() {
            let pts = contour(21 + i as u32);
            for [x, y] in cabin::border(d) {
                let p = airframe::skin(x, y, d.1);
                assert!(pts
                    .iter()
                    .any(|q| geometry::length(geometry::sub(*q, p)) < 0.009));
            }
        }
    }
    #[test]
    fn contours_follow_openings() {
        for a in (20..=30).chain(70..=81).chain(401..=459) {
            let pts = contour(a);
            assert!(pts.len() >= 16);
            assert!(geometry::length(geometry::sub(pts[0], *pts.last().unwrap())) < 1e-6);
            assert!(
                pts.windows(2)
                    .all(|p| geometry::length(geometry::sub(p[0], p[1])) < 0.35),
                "{a} {:?}",
                pts.windows(2)
                    .find(|p| geometry::length(geometry::sub(p[0], p[1])) >= 0.35)
            );
        }
    }
}
