use super::runtime::Ramp;
use crate::camera::Camera;
use airframe::{skin, DOORS};
use contracts::{world, Mat4};
#[derive(Default)]
pub struct Doors {
    pub(crate) motion: [Ramp; 11],
}
impl Doors {
    pub fn index(id: &str) -> Option<usize> {
        let key = id.split('/').next()?;
        if key == "radome" {
            Some(0)
        } else {
            DOORS.iter().position(|r| r.0 == key).map(|v| v + 1)
        }
    }
    pub fn toggle(&mut self, i: usize, c: &mut Camera) {
        let Some(r) = self.motion.get_mut(i) else {
            return;
        };
        r.toggle();
        if i == 0 {
            c.set(world([-23., 814., 0.]).map(|x| x as f32), 7.5, -0.83, 0.08);
        } else {
            let (_, s, x, y, w, h) = DOORS[i - 1];
            // Look across the vestibule towards the galley on the same side.
            // Each aircraft door has a different station relative to the galley.
            let (skew, shift, range, elevation) = match i {
                1 => (0.56, -0.10, 5.08, 0.046),
                2 => (0.41, -0.07, 4.92, 0.046),
                3 | 4 => (0.49, -0.24, 4.91, 0.045),
                9 => (0.28, 0., 3.54, -0.19),
                10 => (-0.28, 0., 3.54, -0.19),
                _ => (-0.33, 0., 3.57, -0.065),
            };
            let aspect = c.width as f32 / c.height.max(1) as f32;
            c.set(
                {
                    let mut aim = skin(x + shift * w, y + h / 2., s);
                    if (5..=8).contains(&i) {
                        aim[1] += 0.20;
                    }
                    aim.map(|v| v as f32)
                },
                range * (0.80 / aspect).max(1.),
                if s > 0. {
                    skew
                } else {
                    std::f32::consts::PI - skew
                },
                elevation,
            );
        }
    }
    pub fn tick(&mut self, dt: f64) -> bool {
        let mut busy = false;
        for (i, m) in self.motion.iter_mut().enumerate() {
            busy |= m.tick(
                dt,
                match i {
                    1..=4 => 1.92,
                    9 | 10 => 1.78,
                    _ => 1.2,
                },
            );
        }
        busy
    }
    pub fn pose(&self, id: &str) -> Option<Mat4> {
        let i = Self::index(id)?;
        let p = self.motion[i].value();
        if i == 0 && (p != 0. || id.starts_with("radome/stay")) {
            return Some(service::radar::pose(id, p));
        }
        if i == 0 {
            return Some(contracts::IDENTITY);
        }
        Some(cabin::door_pose(DOORS[i - 1], id, self.motion[i].position))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cargo_rolls_inward_and_parks_horizontal() {
        let mut d = Doors::default();
        for (i, (key, s, x, y, _, h)) in DOORS.iter().copied().enumerate().skip(8) {
            d.motion[i + 1].position = 1.;
            let m = d.pose(key).unwrap();
            let top = contracts::transform(m, skin(x, y + h, s));
            let sill = contracts::transform(m, skin(x, y, s));
            assert!((top[1] - sill[1]).abs() < 0.00001);
            assert!(sill[2].abs() < skin(x, y, s)[2].abs());
        }
    }
}
