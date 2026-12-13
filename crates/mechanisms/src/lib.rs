//! Exclusive movement of fan covers, core covers, reverser and installed cutaway.
#[derive(Default, Clone, Copy, Debug)]
pub struct Ramp {
    pub position: f64,
    pub target: f64,
}
impl Ramp {
    pub fn toggle(&mut self) {
        self.target = if self.target > 0. { 0. } else { 1. };
    }
    pub fn tick(&mut self, seconds: f64, duration: f64) -> bool {
        let dist = self.target - self.position;
        let step = seconds.max(0.) / duration;
        if dist.abs() <= step {
            self.position = self.target;
        } else {
            self.position += step.copysign(dist);
        }
        self.position != self.target
    }
    pub fn value(&self) -> f64 {
        let p = self.position;
        p * p * (3. - 2. * p)
    }
}
#[derive(Default, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    #[default]
    Closed,
    Section,
    Fan,
    Core,
    Reverse,
}
#[derive(Default, Debug)]
pub struct Interlock {
    pub active: Mode,
    pub wanted: Mode,
    pub travel: Ramp,
    pub ticket: u64,
}
impl Interlock {
    pub fn request(&mut self, next: Mode) {
        if next == self.wanted {
            return;
        }
        self.ticket = self.ticket.wrapping_add(1);
        self.wanted = next;
        // Fan-only travel is the first half of the combined service path.
        // Reparameterise in place, retaining both actual hinge angles.
        if self.active == Mode::Fan && next == Mode::Core {
            self.active = next;
            self.travel.position *= 0.5;
        } else if self.active == Mode::Core && next == Mode::Fan {
            if self.travel.position > 0.5 {
                self.travel.target = 0.5;
                return;
            }
            self.active = next;
            self.travel.position *= 2.;
        }
        if self.travel.position == 0. {
            self.active = next;
        }
        self.travel.target = if self.active == next && next != Mode::Closed {
            1.
        } else {
            0.
        };
    }
    pub fn toggle(&mut self, next: Mode) {
        self.request(if self.wanted == next {
            Mode::Closed
        } else {
            next
        });
    }
    pub fn progress(&self, mode: Mode) -> f64 {
        if self.active == mode {
            self.travel.value()
        } else {
            0.
        }
    }
    /// The combined maintenance command opens the fan covers before the
    /// translating sleeves can swing. Reversing follows the same path.
    pub fn maintenance(&self) -> [f64; 2] {
        if self.active != Mode::Core {
            return [self.progress(Mode::Fan), 0.];
        }
        let t = self.travel.position;
        let ease = |x: f64| {
            let x = x.clamp(0., 1.);
            x * x * (3. - 2. * x)
        };
        [ease(t / 0.5), ease((t - 0.5) / 0.5)]
    }
    pub fn tick(&mut self, seconds: f64) -> bool {
        let duration = match self.active {
            Mode::Section => 0.78,
            Mode::Reverse => 0.95,
            Mode::Core => 1.36,
            _ => 1.1,
        };
        if self.travel.tick(seconds, duration) {
            return true;
        }
        if self.wanted == Mode::Fan && self.active == Mode::Core {
            self.active = Mode::Fan;
            self.travel = Ramp {
                position: 1.,
                target: 1.,
            };
            return false;
        }
        if self.travel.position == 0. && self.active != self.wanted {
            self.active = self.wanted;
            if self.active != Mode::Closed {
                self.travel.target = 1.;
                return true;
            }
        }
        false
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_halves_retrace_the_same_sequence() {
        let mut m = Interlock::default();
        m.request(Mode::Core);
        for direction in [1, 0] {
            if direction == 0 {
                m.request(Mode::Reverse);
            }
            for _ in 0..150 {
                let [f, c] = m.maintenance();
                assert!(c == 0. || (f - 1.).abs() < 1e-6);
                if m.progress(Mode::Reverse) > 0. {
                    assert_eq!([f, c], [0., 0.]);
                }
                m.tick(0.01);
            }
        }
        assert_eq!(m.active, Mode::Reverse);
    }
    #[test]
    fn fan_stays_up_between_inspections() {
        let mut lock = Interlock::default();
        for i in 0..=100 {
            lock.request(Mode::Fan);
            lock.tick(3.);
            assert_eq!(lock.maintenance(), [1., 0.]);
            lock.request(Mode::Core);
            lock.tick(i as f64 / 100.);
            let before = lock.maintenance();
            lock.request(Mode::Fan);
            assert_eq!(before, lock.maintenance());
            for _ in 0..80 {
                lock.tick(0.012);
                assert_eq!(lock.maintenance()[0], 1.);
            }
        }
    }
    #[test]
    fn interrupted_sweep() {
        let mut lock = Interlock::default();
        lock.request(Mode::Reverse);
        lock.tick(0.43);
        let d = lock.travel.position;
        lock.request(Mode::Section);
        assert_eq!(d, lock.travel.position);
        for _ in 0..24 {
            lock.tick(0.012);
            assert_eq!(lock.progress(Mode::Section), 0.);
        }
        lock.request(Mode::Core);
        for _ in 0..130 {
            lock.tick(0.012);
        }
        assert_eq!(lock.progress(Mode::Core), 1.);
        assert_eq!(lock.progress(Mode::Reverse), 0.);
        lock.toggle(Mode::Core);
        lock.tick(1.5);
        assert_eq!(lock.active, Mode::Closed);
    }
}
