//! Shared station data for the installed and standalone studies. Assumed
//! educational axial Mach numbers and total temperatures, SI units.
#![forbid(unsafe_code)]
use contracts::{rotate_x, transform, Point, Side};
use geometry::{length, sub, unit};
use powerplant::{polar, study_x, COLD_EXIT, HOT_EXIT};
use std::f64::consts::FRAC_PI_2;
mod presentation;
mod streams;
pub use presentation::Presentation;
pub use streams::Streams;
pub const NOTICE: &str = "各测站为空气轴向速度教学估算，非制造商发动机性能数据。";
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Branch {
    #[default]
    Common,
    Bypass,
    Core,
}
#[derive(Clone, Copy, Debug)]
pub struct Station {
    pub id: &'static str,
    pub name: &'static str,
    pub branch: Branch,
    pub x: f64,
    radius: f64,
    cruise: [f64; 2],
    ground: [f64; 2],
    gas: bool,
    pub note: &'static str,
    offset: Point,
}
const OFFSETS: [Point; 12] = [
    [-0.30, 0.48, -0.32],
    [-0.24, 1.08, 0.24],
    [-0.15, 0.44, 1.02],
    [0.05, 1.14, -0.23],
    [0.30, 0.70, 0.95],
    [-0.38, -0.72, 1.05],
    [-0.29, -1.15, 0.22],
    [-0.04, -0.47, 1.24],
    [0.12, -1.20, 0.69],
    [0.25, -0.44, 1.32],
    [0.44, -0.91, 0.05],
    [0.61, -0.49, 0.83],
];
pub const STATIONS:[Station;12]=[Station{id:"free",name:"远前方来流",branch:Branch::Common,x:study_x(457.2),radius:0.55,cruise:[0.78,0.],ground:[0.,0.],gas:false,note:"在发动机坐标系观察上游空气。地面无风时远前方为零，靠近运转的风扇才逐渐加速。",offset:OFFSETS[0]},
Station{id:"fan",name:"风扇前缘",branch:Branch::Common,x:study_x(496.4),radius:0.65,cruise:[0.48,0.],ground:[0.40,0.],gas:false,note:"进气道将空气引向风扇。风扇接受低压轴的功，给气流增压，随后空气分入内涵和外涵。",offset:OFFSETS[1]},
Station{id:"fanGuide",name:"风扇出口导向叶",branch:Branch::Bypass,x:study_x(511.9),radius:0.70,cruise:[0.52,278.],ground:[0.44,321.],gas:false,note:"在分流唇外侧，风扇推动的空气穿过一圈固定导向叶。导向叶减小气流的旋转，使它沿外涵道向后流。",offset:OFFSETS[2]},
Station{id:"bypass",name:"外涵道中段",branch:Branch::Bypass,x:study_x(545.3),radius:0.77,cruise:[0.48,278.],ground:[0.41,321.],gas:false,note:"蓝色箭头沿核心机整流罩与短舱衬壁之间的环形空间向后移动。外侧白色蒙皮与衬壁在剖口处共同勾出短舱的截面。",offset:OFFSETS[3]},
Station{id:"coldJet",name:"外涵喷口",branch:Branch::Bypass,x:COLD_EXIT,radius:0.70,cruise:[1.,278.],ground:[0.74,321.],gas:false,note:"冷流从短舱后缘与核心机整流罩之间的环形喷口排出。继续向后才到核心热喷口。巡航示例取喷口 M 1.00，真实速度随工况变化。",offset:OFFSETS[4]},
Station{id:"booster",name:"增压级出口",branch:Branch::Core,x:study_x(527.9),radius:0.39,cruise:[0.43,335.],ground:[0.40,357.],gas:false,note:"进入内涵的空气先通过三级增压级。增压级与风扇、低压涡轮连接在同一根低压轴上。",offset:OFFSETS[5]},
Station{id:"compressor",name:"高压压气机出口",branch:Branch::Core,x:study_x(566.2),radius:0.32,cruise:[0.31,696.],ground:[0.28,680.],gas:false,note:"九级压气机交替排列转子与静子，逐级增压、升温。出口后方的扩压段再降低进入燃烧室的速度。",offset:OFFSETS[6]},
Station{id:"diffuser",name:"燃烧室扩压段出口",branch:Branch::Core,x:study_x(573.9),radius:0.35,cruise:[0.13,696.],ground:[0.12,680.],gas:false,note:"扩压后的空气较慢，随后分别进入燃烧区和冷却、掺混通道。此处读数取扩压段出口的截面代表值。",offset:OFFSETS[7]},
Station{id:"burner",name:"燃烧室出口",branch:Branch::Core,x:study_x(589.4),radius:0.36,cruise:[0.22,1420.],ground:[0.20,1330.],gas:true,note:"燃油与部分空气混合燃烧，随后掺入较冷空气。此处显示混合燃气离开火焰筒时的速度。",offset:OFFSETS[8]},
Station{id:"hpt",name:"高压涡轮出口",branch:Branch::Core,x:study_x(598.2),radius:0.36,cruise:[0.42,1100.],ground:[0.39,1040.],gas:true,note:"一级高压涡轮从燃气中取功，通过高压轴驱动前方九级高压压气机。导向叶片固定，转子随轴转动。",offset:OFFSETS[9]},
Station{id:"lpt",name:"低压涡轮出口",branch:Branch::Core,x:study_x(611.5),radius:0.,cruise:[0.42,800.],ground:[0.36,760.],gas:true,note:"燃气继续膨胀，经过四级低压涡轮。它通过内侧的低压轴把功传回风扇和增压级。",offset:OFFSETS[10]},
Station{id:"hotJet",name:"核心喷口",branch:Branch::Core,x:HOT_EXIT,radius:0.,cruise:[0.94,800.],ground:[0.68,760.],gas:true,note:"橙色燃气穿过涡轮后框架的支柱之间，从主喷口内壁和中央尾锥之间排出。外涵冷流在它前方的另一圈喷口排出。",offset:OFFSETS[11]}];
#[derive(Clone, Copy, Debug)]
pub struct Reading {
    pub mach: f64,
    pub kmh: f64,
    pub temperature: f64,
    pub sound_speed: f64,
}
impl Reading {
    pub fn rounded_speed(self) -> i32 {
        (self.kmh / 10.).round() as i32 * 10
    }
    pub fn label(self) -> String {
        format!("{} km/h · M {:0.2}", self.rounded_speed(), self.mach)
    }
}
impl Station {
    pub fn gamma(&self) -> f64 {
        if self.gas {
            1.33
        } else {
            1.40
        }
    }
    pub fn inputs(&self, ground: bool) -> [f64; 2] {
        let [mach, mut total] = if ground { self.ground } else { self.cruise };
        if total <= 0. {
            total = if ground {
                288.15
            } else {
                216.65 * (1. + 0.2 * 0.78 * 0.78)
            };
        }
        [mach, total]
    }
    pub fn reading(&self, ground: bool) -> Reading {
        let [mach, total] = self.inputs(ground);
        let gamma = self.gamma();
        let temperature = total / (1. + (gamma - 1.) * mach * mach * 0.5);
        let sound_speed = (gamma * 287.05 * temperature).sqrt();
        Reading {
            mach,
            kmh: mach * sound_speed * 3.6,
            temperature,
            sound_speed,
        }
    }
    pub fn point(&self, side: Side, q: u8) -> Point {
        let a = 0.75 + (q & 3) as f64 * FRAC_PI_2;
        if self.branch == Branch::Common {
            polar(self.x, self.radius, a)
        } else {
            streams::locate(side, self.branch, self.x, a)
        }
    }
    pub fn label_offset(&self, q: u8) -> Point {
        transform(rotate_x(-(q as f64) * FRAC_PI_2), self.offset)
    }
    pub fn visible(
        &self,
        side: Side,
        q: u8,
        eye: Point,
        mut blocked: impl FnMut(Point, Point, f64) -> bool,
    ) -> bool {
        let delta = sub(eye, self.point(side, q));
        let dir = unit(delta);
        if dir[0] > 0.84 && self.x < COLD_EXIT {
            return false;
        }
        if self.branch == Branch::Core && self.x < HOT_EXIT {
            let local = transform(rotate_x(q as f64 * FRAC_PI_2), dir);
            if local[1] < -0.04 && local[2] < -0.04 {
                return false;
            }
        }
        !blocked(eye, dir.map(|x| -x), length(delta) - 0.002)
    }
    pub fn matches(&self, branch: Branch) -> bool {
        branch == Branch::Common || self.branch == Branch::Common || self.branch == branch
    }
}
pub fn label_scale(px_per_m: f64, screen_width: f64) -> f64 {
    let k = (px_per_m / 265.).tanh();
    if screen_width < 520. {
        0.78 + 0.48 * k
    } else {
        0.75 + 0.83 * k
    }
}
/// Both streams share the upstream stations. A full tour visits them only once.
pub fn step(index: usize, branch: Branch, backwards: bool) -> usize {
    let n = STATIONS.len();
    let step = if backwards { n - 1 } else { 1 };
    let mut i = index;
    loop {
        i = (i + step) % n;
        if STATIONS[i].matches(branch) {
            return i;
        }
    }
}

#[derive(Default)]
pub struct Tour {
    pub index: usize,
    pub running: bool,
    elapsed: f64,
}
impl Tour {
    pub fn restart(&mut self) {
        self.index = 0;
        self.elapsed = 0.;
        self.running = true;
    }
    pub fn next(&mut self, branch: Branch) {
        self.index = step(self.index, branch, false);
        self.elapsed = 0.;
    }
    pub fn advance(&mut self, branch: Branch, dt: f64) -> bool {
        if !self.running {
            return false;
        }
        self.elapsed += dt;
        if self.elapsed < 4.8 {
            return false;
        }
        if step(self.index, branch, false) == 0 {
            self.running = false;
        } else {
            self.next(branch);
        }
        true
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filtered_tour_stops_at_last_station() {
        for (branch, route) in [
            (Branch::Common, &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11][..]),
            (Branch::Bypass, &[0, 1, 2, 3, 4]),
            (Branch::Core, &[0, 1, 5, 6, 7, 8, 9, 10, 11]),
        ] {
            let mut tour = Tour::default();
            tour.restart();
            for &idx in route {
                assert_eq!(tour.index, idx);
                assert!(tour.running);
                assert!(!tour.advance(branch, 4.7));
                assert!(tour.advance(branch, 0.11));
                assert_eq!(step(step(idx, branch, false), branch, true), idx);
            }
            assert!(!tour.running);
            assert_eq!(tour.index, *route.last().unwrap());
        }
    }
    #[test]
    fn stations() {
        assert_eq!(STATIONS[0].reading(false).label(), "830 km/h · M 0.78");
        assert_eq!(STATIONS[1].reading(false).label(), "530 km/h · M 0.48");
        assert_eq!(STATIONS[0].reading(true).kmh, 0.);
        for side in [Side::Left, Side::Right] {
            for q in 0..4 {
                for s in &STATIONS {
                    assert!(s.point(side, q).into_iter().all(f64::is_finite));
                    if s.x < COLD_EXIT {
                        assert!(!s.visible(side, q, [10., 0., 0.], |_, _, _| false))
                    }
                    assert!(!s.visible(side, q, [0., 2., 2.], |_, _, _| true))
                }
            }
        }
    }
}
