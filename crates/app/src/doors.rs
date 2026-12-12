use super::runtime::Ramp;
use crate::camera::Camera;
use airframe::{pivot, skin, DOORS};
use contracts::{world, Mat4, INCH};
use std::f64::consts::FRAC_PI_2;
#[derive(Default)]
pub struct Doors {
    pub(crate) motion: [Ramp; 11],
}
fn blend(p: f64, a: f64, b: f64) -> f64 {
    let x = ((p - a) / (b - a)).clamp(0., 1.);
    x * x * x * (x * (6. * x - 15.) + 10.)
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
                3 | 4 => (-0.61, -0.055, 5.14, 0.055),
                9 => (0.37, 0., 4.3, -0.16),
                10 => (-0.37, 0., 4.3, -0.16),
                _ => (0.27, 0., 4.4, 0.13),
            };
            let aspect = c.width as f32 / c.height.max(1) as f32;
            c.set(
                skin(x + shift * w, y + h / 2., s).map(|v| v as f32),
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
            busy |= m.tick(dt, if (1..=4).contains(&i) { 1.55 } else { 1.2 });
        }
        busy
    }
    pub fn pose(&self, id: &str) -> Option<Mat4> {
        let i = Self::index(id)?;
        let p = self.motion[i].value();
        if i == 0 && (p != 0. || id.starts_with("radome/stay")) {
            return Some(service::radar::pose(id, p));
        }
        if p == 0. {
            return Some(contracts::IDENTITY);
        }
        let (key, s, x, y, w, h) = DOORS[i - 1];
        let upper = skin(x, y + h, s);
        if key.starts_with("door") {
            let arm = skin(x - w / 2., y + h * 0.58, s);
            let a = blend(p, 0., 0.12);
            let swing = blend(p, 0.25, 1.);
            let slide = [
                -2.45 * swing,
                1.05 * a * (1. - blend(p, 0.12, 0.169)),
                s * (-2.6 * a + 15.6 * blend(p, 0.12, 0.33)),
            ]
            .map(|d| d * INCH);
            Some(pivot(
                arm,
                [0., 1., 0.],
                -s * 170f64.to_radians() * swing,
                slide,
            ))
        } else if key.starts_with("cargo") {
            let turn = (h * INCH).atan2((upper[2] - skin(x, y, s)[2]).abs());
            let t = blend(p, 0., 1.);
            let d = [
                0.,
                2.7 * (t * FRAC_PI_2).sin() * INCH,
                -s * (3. * blend(p, 0., 0.17) + 24. * t) * INCH,
            ];
            Some(pivot(
                upper,
                [1., 0., 0.],
                s * turn * blend(p, 0.07, 0.97),
                d,
            ))
        } else {
            Some(pivot(
                upper,
                [1., 0., 0.],
                -s * 104f64.to_radians() * p,
                [0.; 3],
            ))
        }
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
