//! Stand 208 transition model. The same interlocks and anchors drive the
//! interactive hose tips, the accessible controls and the automated lesson.
#![forbid(unsafe_code)]
use contracts::{multiply, rotate_x, transform, translation, world, Mat4, Part, Point, IDENTITY};
use geometry::{add, cross, dot, length, scale, sub, unit, Builder};
use std::f64::consts::TAU;
mod hoses;
mod scene;
mod ui;
mod vehicles;
use hoses::{Cable, Ports};
use vehicles::Vehicle;
pub const LINES: [&str; 6] = ["power", "pca", "water", "bond", "fuel", "wing"];
pub const LENGTHS: [f64; 6] = [9., 5., 8., 14., 15., 8.];
pub const PANELS: [&str; 6] = [
    "external-power",
    "conditioned-air",
    "potable-water",
    "pressure-refuel",
    "cargo-forward",
    "door-l1",
];
pub const CAPS: [f64; 3] = [3900., 13000., 3900.];
const PIT_LINES: [usize; 4] = [0, 1, 2, 4];
const SERVICE: [usize; 4] = [0, 1, 2, 5];
type Check = Result<(), &'static str>;
fn mix(a: Point, b: Point, t: f64) -> Point {
    add(a, scale(sub(b, a), t))
}
fn ease(t: f64) -> f64 {
    t * t * (3. - 2. * t)
}
fn approach(v: &mut f64, up: bool, d: f64) -> bool {
    *v = if up {
        (*v + d).min(1.)
    } else {
        (*v - d).max(0.)
    };
    *v == if up { 1. } else { 0. }
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Demo {
    #[default]
    Manual,
    Supply,
    Board,
    Service,
    Fill,
    Recover,
}
pub struct Apron {
    pub parts: Vec<Part>,
    pub dusk: bool,
    pub xray: bool,
    pub paused: bool,
    pub mode: Demo,
    pub lids: [f64; 4],
    pub vehicles: [Vehicle; 3],
    pub lines: [Cable; 6],
    pub levels: [f64; 3],
    pub targets: [f64; 3],
    pub valves: [bool; 3],
    pub filling: bool,
    pub flow: f64,
    pub water: f64,
    pub baggage: i8,
    pub message: &'static str,
    ports: Ports,
    lid_wanted: [bool; 4],
    open: [bool; 6],
    request: [Option<bool>; 6],
    platform: bool,
    clock: f64,
    station: scene::Station,
    ui: ui::Ui,
}
impl Default for Apron {
    fn default() -> Self {
        let ports = Ports::new();
        let mut parts = vec![];
        let station = scene::Station::build(&mut parts, &ports);
        let vehicles = std::array::from_fn(|i| Vehicle::new(i, &ports, &mut parts));
        let lines = std::array::from_fn(|i| Cable::new(i, &ports, &mut parts));
        let mut state = Self {
            parts,
            dusk: false,
            xray: false,
            paused: false,
            mode: Demo::Manual,
            lids: [0.; 4],
            vehicles,
            lines,
            levels: [850., 300., 850.],
            targets: [1800., 1500., 1800.],
            valves: [false; 3],
            filling: false,
            flow: 0.,
            water: 0.,
            baggage: 0,
            message: "先掀开地井盖，再打开对应勤务盖板。",
            ports,
            lid_wanted: [false; 4],
            open: [false; 6],
            request: [None; 6],
            platform: false,
            clock: 0.,
            station,
            ui: ui::Ui::default(),
        };
        state.pose();
        state
    }
}
impl Apron {
    pub fn set_open(&mut self, id: &str, open: bool) {
        if let Some(i) = PANELS.iter().position(|&p| p == id) {
            self.open[i] = open;
            if self.request[i] == Some(open) {
                self.request[i] = None
            }
        }
    }
    pub fn panels(&self) -> Vec<(&'static str, bool)> {
        PANELS
            .into_iter()
            .zip(self.request)
            .filter_map(|(id, to)| to.map(|open| (id, open)))
            .collect()
    }
    pub fn occupied(&self, id: &str) -> bool {
        PANELS.iter().position(|&p| p == id).is_some_and(|i| {
            if i < 4 {
                self.lines[SERVICE[i]].occupied()
            } else {
                self.vehicles[i - 3].lift > 0.
            }
        })
    }
    pub fn dynamic(&self, index: usize) -> bool {
        self.lines.iter().any(|l| l.mesh == index)
    }
    pub fn connected(&self, i: usize) -> bool {
        self.lines[i].connected()
    }
    pub fn command(&mut self, a: u32, v: f32) -> Check {
        let result = self.action(a, v);
        if let Err(msg) = result {
            self.message = msg;
        }
        result
    }
    fn action(&mut self, a: u32, v: f32) -> Check {
        let k = a as usize;
        match a {
            100 | 101 | 103 => {
                self.paused = false;
                self.cancel();
                self.stop();
                self.valves.fill(false);
                self.baggage = 0;
                self.mode = Demo::Recover;
                self.message = "按顺序收管、关盖并撤车。";
                if a == 100 {
                    if self.lines.iter().any(Cable::occupied)
                        || self.vehicles.iter().any(|v| v.travel > 0.)
                    {
                        return Err("正在撤收，完成后可重新开始演练。");
                    }
                    self.mode = Demo::Supply;
                    self.targets = CAPS;
                    self.message = "演练中，接通电源与空调。";
                }
                if a == 103 {
                    self.levels = [850., 300., 850.];
                    self.targets = [1800., 1500., 1800.];
                    self.water = 0.;
                    self.xray = false;
                }
            }
            102 => self.paused = !self.paused,
            104 => self.dusk = !self.dusk,
            105 => self.xray = !self.xray,
            106 => self.cancel(),
            _ if self.paused || self.mode != Demo::Manual => return Err("请先恢复手动实操。"),
            110..=113 => {
                let i = k - 110;
                if self.lines[PIT_LINES[i]].occupied() {
                    return Err("请先收好管线，再合上井盖。");
                }
                self.lid_wanted[i] = !self.lid_wanted[i];
            }
            114..=117 => {
                let i = k - 114;
                let closing = self.request[i].unwrap_or(self.open[i]);
                if closing && self.lines[SERVICE[i]].occupied() {
                    return Err("管线正在使用，请先收回接头。");
                }
                self.request[i] = Some(!closing);
            }
            120..=125 => {
                let i = k - 120;
                if self.held() == Some(i) {
                    self.drag(self.target(i));
                    self.release()?
                } else {
                    self.grab(i)?
                }
            }
            130..=132 => {
                let i = k - 130;
                if i == 0 && self.lines[3..].iter().any(Cable::occupied) {
                    return Err("收回油路和搭接线后才能撤车。");
                }
                let v = &mut self.vehicles[i];
                v.wanted = !v.wanted;
                if !v.wanted {
                    if i == 0 {
                        self.platform = false;
                    }
                    if i == 1 {
                        self.baggage = 0;
                    }
                }
            }
            133 => {
                if !self.vehicles[0].docked() {
                    return Err("管线车停稳后才能升起平台。");
                }
                if self.lines[5].occupied() {
                    return Err("请先收回翼下软管。");
                }
                self.platform = !self.platform;
            }
            134 | 135 => {
                if self.vehicles[1].rails < 1. {
                    return Err("请先靠接传送带并展开护栏。");
                }
                let dir = if a == 134 { 1 } else { -1 };
                self.baggage = if self.baggage == dir { 0 } else { dir };
            }
            140..=142 => {
                let i = k - 140;
                if v.is_finite() {
                    self.targets[i] = (v as f64).round().clamp(0., CAPS[i])
                }
            }
            143..=145 => self.valves[k - 143] = !self.valves[k - 143],
            146 => {
                if self.filling {
                    self.stop()
                } else {
                    self.start()?
                }
            }
            _ => return Err("未识别的保障操作。"),
        }
        Ok(())
    }
    fn stop(&mut self) {
        self.filling = false;
        self.flow = 0.;
    }
    fn start(&mut self) -> Check {
        if !self.connected(3) {
            return Err("安全拦截：尚未完成静电搭接，禁止注油。");
        }
        if !self.connected(4) {
            return Err("安全拦截：请先接通地井供油管。");
        }
        if !self.connected(5) {
            return Err("请先插接并锁紧翼下加油接头。");
        }
        for i in 0..3 {
            self.valves[i] &= self.targets[i] > self.levels[i]
        }
        if !self.valves.contains(&true) {
            return Err("请调高目标油量并打开对应油箱活门。");
        }
        self.filling = true;
        self.message = "正在按目标油量注油。";
        Ok(())
    }
    fn pump(&mut self, dt: f64) {
        if !self.filling || dt <= 0. {
            return;
        }
        let count = self.valves.into_iter().filter(|v| *v).count();
        if count == 0 || !(3..6).all(|i| self.connected(i)) || !self.open[3] {
            self.stop();
            return;
        }
        self.flow = 0.;
        for i in 0..3 {
            if self.valves[i] {
                let delta =
                    (90. * dt / count as f64).min((self.targets[i] - self.levels[i]).max(0.));
                self.flow += delta / dt;
                self.levels[i] += delta;
                self.valves[i] = self.levels[i] < self.targets[i];
            }
        }
        if !self.valves.contains(&true) {
            self.stop();
            self.message = "注油完成，活门已关闭。"
        }
    }
    fn sequence(&mut self) {
        match self.mode {
            Demo::Manual => {}
            Demo::Supply => {
                for i in 0..2 {
                    self.lid_wanted[i] = true;
                    if self.lids[i] == 1. {
                        if !self.open[i] {
                            self.request[i] = Some(true)
                        } else {
                            self.link(i);
                        }
                    }
                }
                if self.connected(0) && self.connected(1) {
                    self.mode = Demo::Board;
                    self.vehicles[2].wanted = true;
                    self.message = "客梯车进场，靠接 L1 门。";
                }
            }
            Demo::Board => {
                if self.vehicles[2].rails == 1. {
                    self.mode = Demo::Service;
                    self.vehicles[0].wanted = true;
                    self.vehicles[1].wanted = true;
                    self.message = "传送带与管线车并行作业。";
                }
            }
            Demo::Service => {
                if self.vehicles[1].rails == 1. {
                    self.baggage = 1;
                }
                if self.vehicles[0].docked() {
                    self.link(3);
                }
                if self.connected(3) {
                    self.lid_wanted[3] = true;
                    if self.lids[3] == 1. {
                        self.link(4)
                    }
                }
                if self.connected(4) {
                    self.platform = true;
                    if !self.open[3] {
                        self.request[3] = Some(true)
                    } else if self.vehicles[0].lift == 1. {
                        self.link(5)
                    }
                }
                if self.connected(5) && self.baggage == 1 {
                    self.valves.fill(true);
                    self.mode = if self.start().is_ok() {
                        Demo::Fill
                    } else {
                        Demo::Recover
                    };
                }
            }
            Demo::Fill => {
                if !self.filling {
                    self.mode = Demo::Recover;
                    self.baggage = 0;
                }
            }
            Demo::Recover => {
                for i in (0..6).rev() {
                    if self.lines[i].occupied() {
                        self.lines[i].stow();
                        return;
                    }
                }
                self.platform = false;
                self.lid_wanted.fill(false);
                for car in &mut self.vehicles {
                    car.wanted = false;
                }
                for i in 0..4 {
                    if self.open[i] || self.request[i] == Some(true) {
                        self.request[i] = Some(false)
                    }
                }
                if self.vehicles.iter().all(|v| v.travel == 0.)
                    && self.lids == [0.; 4]
                    && self.open == [false; 6]
                {
                    self.mode = Demo::Manual;
                    self.message = "管线已收回，车辆已返回待命区。";
                }
            }
        }
    }
    fn pose(&mut self) {
        for v in &mut self.vehicles {
            v.pose(&mut self.parts, self.clock, self.dusk);
        }
        for (i, c) in self.lines.iter_mut().enumerate() {
            c.pose(i, &self.ports, &mut self.parts);
        }
        scene::present(self);
    }
    pub fn update(&mut self, dt: f64) -> bool {
        if self.paused {
            return false;
        }
        let dt = dt.clamp(0., 0.1);
        self.clock += dt;
        self.sequence();
        for i in 0..4 {
            approach(&mut self.lids[i], self.lid_wanted[i], dt / 0.75);
        }
        let mut moving = false;
        for (i, v) in self.vehicles.iter_mut().enumerate() {
            moving |= v.advance(
                dt,
                self.platform,
                self.baggage,
                self.open[i + 3],
                &mut self.request[i + 3],
            );
        }
        for c in &mut self.lines {
            moving |= c.advance(dt);
        }
        if self.connected(2) {
            self.water = (self.water + dt * 3.).min(100.);
        }
        self.pump(dt);
        self.pose();
        self.sync_ui();
        moving
            || self.filling
            || self.dusk
            || self.mode != Demo::Manual
            || self.held().is_some()
            || self.water < 100. && self.connected(2)
            || self.request.iter().any(Option::is_some)
            || self
                .lids
                .iter()
                .zip(self.lid_wanted)
                .any(|(lid, w)| *lid != if w { 1. } else { 0. })
    }
}

#[cfg(test)]
mod tests;
