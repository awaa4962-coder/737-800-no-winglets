//! Exclusive movement of fan covers, core covers, reverser and installed cutaway.
#[derive(Default, Clone, Copy, Debug)]
pub struct Ramp {
    pub position: f64,
    pub target: f64,
}
impl Ramp {
    pub fn toggle(&mut self) {
        self.target = 1. - self.target;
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
    pub fn tick(&mut self, seconds: f64) -> bool {
        let duration = match self.active {
            Mode::Section => 0.78,
            Mode::Reverse => 0.95,
            _ => 1.1,
        };
        if self.travel.tick(seconds, duration) {
            return true;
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
