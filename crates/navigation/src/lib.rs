//! Ground-level camera in metres. Keyboard and touch share one collision step.
#[derive(Clone, Copy)]
struct Station {
    at: [f32; 2],
    look: [f32; 3],
    low: bool,
}
const STATIONS: &[Station] = &[
    Station {
        at: [-16.28, 1.12],
        look: [-15.63, 0.67, 0.17],
        low: true,
    },
    Station {
        at: [0.65, 4.83],
        look: [-0.04, 0.73, 3.45],
        low: true,
    },
    Station {
        at: [1.56, 2.52],
        look: [-0.04, 0.66, 2.86],
        low: true,
    },
    Station {
        at: [-9., 8.30],
        look: [-7.75, 4.05, 1.65],
        low: false,
    },
    Station {
        at: [-15.80, 3.72],
        look: [-16.65, 3.02, 1.44],
        low: false,
    },
    Station {
        at: [-0.27, 0.85],
        look: [0.04, 2.4, 0.83],
        low: true,
    },
];
type Profile = fn(f32) -> (f32, f32);
#[derive(Default)]
pub struct Walk {
    pub active: bool,
    pub low: bool,
    pub station: usize,
    pub magnified: bool,
    pub apron: bool,
    eye_override: Option<f32>,
    at: [f32; 2],
    profile: Option<Profile>,
    pitch: f32,
    yaw: f32,
    run: bool,
    keys: u16,
    stick: [f32; 2],
    sprint: bool,
    drag: Option<[f32; 3]>,
}
fn floor(x: f32) -> f32 {
    -10.05 / 614. * (x + 0.0381) - 0.003
}
impl Walk {
    pub fn set_profile(&mut self, f: Profile) {
        self.profile = Some(f)
    }
    pub fn height(&self) -> f32 {
        if let Some(h) = self.eye_override {
            return h;
        }
        if self.low {
            0.95
        } else {
            1.65
        }
    }
    pub fn running(&self) -> bool {
        self.run || self.sprint || self.keys & 0x100 != 0
    }
    pub fn speed(&self) -> f32 {
        match (self.running(), self.low) {
            (true, true) => 2.2,
            (true, false) => 5.8,
            (false, true) => 1.3,
            (false, false) => 2.6,
        }
    }
    pub fn eye(&self) -> [f32; 3] {
        [self.at[0], floor(self.at[0]) + self.height(), self.at[1]]
    }
    pub fn look(&self) -> [f32; 3] {
        let [x, y, z] = self.eye();
        let (s, c) = self.yaw.sin_cos();
        let (p, q) = self.pitch.sin_cos();
        [x - s * q, y + p, z - c * q]
    }
    pub fn fov(&self) -> f32 {
        if self.magnified {
            30.2
        } else {
            68.
        }
    }
    pub fn place(&mut self, at: [f32; 2], look: [f32; 3], low: bool) {
        self.observe(at, look, low, None)
    }
    pub fn observe(&mut self, at: [f32; 2], look: [f32; 3], low: bool, eye: Option<f32>) {
        self.stop();
        self.eye_override = eye;
        self.active = true;
        self.low = low;
        self.magnified = false;
        self.at = at;
        let [x, y, z] = self.eye();
        self.yaw = (x - look[0]).atan2(z - look[2]);
        self.pitch = (look[1] - y).atan2((look[0] - x).hypot(look[2] - z));
    }
    pub fn jump(&mut self, i: usize) {
        if let Some(s) = STATIONS.get(i) {
            self.station = i;
            self.place(s.at, s.look, s.low)
        }
    }
    fn stop(&mut self) {
        self.keys = 0;
        self.drag = None;
        self.stick = [0.; 2];
        self.sprint = false
    }
    pub fn leave(&mut self) {
        self.stop();
        self.active = false;
        self.run = false
    }
    fn posture(&mut self) {
        self.eye_override = None;
        let [x, z] = self.at;
        if self.low && !self.clear(x, 1.65, z) {
            host::status("上方净空不足，请移到轮舱外再起身。");
            return;
        }
        self.low = !self.low
    }
    pub fn input(&mut self, k: u32, a: f32, b: f32, _c: f32, d: f32) -> bool {
        let code = a as u32;
        match (k, code) {
            (8, 44) => {
                if !self.active {
                    self.jump(0)
                }
                return true;
            }
            (8, 46) => {
                self.jump(b as usize);
                return true;
            }
            _ if !self.active => return false,
            (8, 45) | (6, 27) => self.leave(),
            (8, 47) | (6, 67) => self.posture(),
            (8, 48) => self.run = !self.run,
            (8, 49) => self.magnified = !self.magnified,
            (1, _) => self.drag = Some([a, b, d]),
            (2, _) => {
                if let Some([x, y, id]) = self.drag {
                    if id == d {
                        self.yaw -= (a - x) * 0.004;
                        self.pitch = (self.pitch - (b - y) * 0.004).clamp(-1.48, 1.48);
                        self.drag = Some([a, b, d])
                    }
                }
            }
            (3 | 4, _) => self.drag = None,
            (5, _) => self.magnified = a < 0.,
            (6 | 7, _) => {
                let bit = match code {
                    87 => 1,
                    38 => 2,
                    83 => 4,
                    40 => 8,
                    65 => 16,
                    37 => 32,
                    68 => 64,
                    39 => 128,
                    16 => 256,
                    _ => return false,
                };
                if k == 6 {
                    self.keys |= bit
                } else {
                    self.keys &= !bit
                }
            }
            (9, _) => {
                self.stop();
                return false;
            }
            (10, _) => {
                self.stick = [a, b];
                self.sprint = _c != 0.
            }
            (8, 1..=7 | 10 | 11 | 20..=30) => {
                self.leave();
                return false;
            }
            _ => return false,
        }
        true
    }
    // Match the same inch datum as the 27" and H44.5" tyre footprints.
    pub fn clear(&self, wx: f32, height: f32, wz: f32) -> bool {
        let (length, width) = if self.apron { (40., 36.) } else { (19.6, 23.6) };
        if wx.abs() > length || wz.abs() > width {
            return false;
        }
        let x = wx / 0.0254 + 708.5;
        let y = (height + floor(wx)) / 0.0254 + 694.75;
        let z = wz.abs() / 0.0254;
        if ((x - 93.).abs() < 20.5 && z < 17.875)
            || ((x - 707.).abs() < 29.25 && (z - 112.5).abs() < 31.25)
        {
            return false;
        }
        if ((x - 534.) / 120.).powi(2) + ((z - 191.5) / 53.).powi(2) < 1. {
            return false;
        }
        if (-66.0..1427.).contains(&x) {
            let (mut lo, hi) = self.profile.map_or((752., 903.), |f| f(x));
            let fairing = ((x - 427.) / 88.).clamp(0., 1.) * ((887. - x) / 120.).clamp(0., 1.);
            lo -= 7. * fairing;
            if y + 2. >= lo && y < hi {
                let frac = ((y + 2. - lo) * 2. / (hi - lo)).clamp(0., 1.);
                let radius = 78. * (1. - (1. - frac).powi(2)).sqrt() + 6.;
                if z < radius {
                    return false;
                }
            }
        }
        true
    }
    pub fn update(&mut self, dt: f64) -> bool {
        self.update_with(dt, |_, _, _| true)
    }
    pub fn update_with(&mut self, dt: f64, mut free: impl FnMut(f32, f32, f32) -> bool) -> bool {
        if !self.active {
            return false;
        }
        let key = |bit: u16| u8::from(self.keys & bit != 0) as f32;
        let f = key(3) - key(12) + self.stick[1];
        let r = key(192) - key(48) + self.stick[0];
        let mag = r.hypot(f);
        if mag < 0.03 {
            return false;
        }
        let scale = self.speed() * dt.clamp(0., 1.) as f32 / mag.max(1.);
        let n = ((scale * mag / 0.2).ceil() as u32).max(1);
        let (s, c) = self.yaw.sin_cos();
        let dx = (r * c - f * s) * scale / n as f32;
        let dz = (-r * s - f * c) * scale / n as f32;
        let h = self.height();
        for _ in 0..n {
            let [x, z] = self.at;
            if dx != 0. && self.clear(x + dx, h, z) && free(x + dx, h + floor(x + dx), z) {
                self.at[0] += dx
            }
            let x = self.at[0];
            if dz != 0. && self.clear(x, h, z + dz) && free(x, h + floor(x), z + dz) {
                self.at[1] += dz
            }
        }
        true
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stations_and_keyboard() {
        let mut w = Walk::default();
        w.input(8, 46., 3., 0., 0.);
        let p = w.eye();
        w.input(6, 87., 0., 0., 0.);
        w.update(1.);
        let q = w.eye();
        assert!(((p[0] - q[0]).hypot(p[2] - q[2]) - 2.6).abs() < 0.0001);
        w.input(6, 16., 0., 0., 0.);
        assert_eq!(w.speed(), 5.8);
        w.input(9, 0., 0., 0., 0.);
        assert!(!w.update(1.));
        w.input(8, 47., 0., 0., 0.);
        assert_eq!(w.speed(), 1.3);
        w.input(8, 48., 0., 0., 0.);
        assert_eq!(w.speed(), 2.2)
    }
    #[test]
    fn cannot_tunnel_through_wheel_or_engine() {
        for x in [-15.63, -4.45, -0.04] {
            let mut w = Walk::default();
            w.place([x, 7.], [x, 0., 0.], false);
            w.input(10, 0., 1., 1., 0.);
            for _ in 0..3 {
                w.update(1.);
            }
            assert!(w.eye()[2] > 0.3);
        }
    }
}
