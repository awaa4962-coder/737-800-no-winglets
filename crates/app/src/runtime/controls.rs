//! Whole-aircraft controls. All transforms are composed before updating the
//! picking scene so ray hits and displayed parts use the same world matrix.
use super::*;

#[derive(Default)]
pub(super) struct Controls {
    pub split: Ramp,
    pub trim: f64,
    pub props: u8,
}
impl Controls {
    pub fn visible(&self, id: &str) -> bool {
        let slot = match id.split('/').next().unwrap_or("") {
            "wheel-chocks" => 0,
            "downlock-pin" => 2,
            "steering-bypass-pin" => 3,
            "pitot-cover" => 4,
            _ => 1,
        };
        self.props & (1 << slot) != 0
    }
    pub fn pose(&self, d: &mut Draw, id: &str, engine: Option<Side>) {
        let base = id.split('/').next().unwrap_or("");
        if self.trim != 0. && matches!(base, "tail" | "elevator") {
            let angle = self.trim * if self.trim < 0. { 4. } else { 10. };
            d.model = multiply(
                airframe::pivot(
                    contracts::world([1362., 873., 0.]),
                    [0., 0., 1.],
                    angle.to_radians(),
                    [0.; 3],
                ),
                d.model,
            );
        }
        let t = self.split.value() as f32;
        if t == 0. {
            return;
        }
        let side = if base.starts_with("53")
            || id.ends_with("/l")
            || id.ends_with("-left")
            || id.contains("main-l")
        {
            1.
        } else {
            -1.
        };
        let offset = if let Some(hand) = engine {
            [-2., -0.24, hand.sign() as f32 * 7.2]
        } else if base == "gear" {
            [
                0.,
                0.,
                if id.starts_with("gear/main-") {
                    side * 2.4
                } else {
                    0.
                },
            ]
        } else if matches!(base, "tail" | "elevator") {
            [1.4, 3., side * 2.8]
        } else if matches!(base, "fin" | "rudder") {
            [1.4, 5.7, 0.]
        } else if matches!(
            base,
            "wing"
                | "pylon"
                | "aileron"
                | "krueger"
                | "slat"
                | "leading"
                | "wing-etch"
                | "wing-mark"
                | "pressure-refuel"
        ) || base.starts_with("flap-")
            || base.starts_with("track-")
            || base.starts_with("530")
            || base.starts_with("53")
            || base.starts_with("63")
            || base.starts_with("spoiler-")
        {
            [0., 2.8, side * 4.5]
        } else if base == "ground" || base.starts_with("safety-") || base == "wheel-chocks" {
            [0.; 3]
        } else {
            [if base == "radome" { -2.8 } else { 0. }, 2.8, 0.]
        };
        for (i, x) in offset.into_iter().enumerate() {
            d.model[i + 12] += x * t;
        }
    }
}
impl Runtime {
    pub(super) fn latch_hatches(&mut self) {
        for r in &mut self.panels[17..25] {
            *r = Ramp::default();
        }
    }
    fn region(&mut self, open: bool) -> Result<(), String> {
        let which = host::field("#panel-scope");
        let active = |name: &str| which == "all" || which == name;
        let mut occupied = false;
        for k in 0..11 + service::PANELS.len() {
            let category = match k {
                1..=4 => "cabin",
                5..=8 => "overwing",
                9..=10 => "cargo",
                23..=27 => "equipment",
                28..=35 => "small-cowl",
                36.. => "tank",
                _ => "service",
            };
            if open
                && category == "small-cowl"
                && (which == "all"
                    || self.interlock.active != Mode::Closed
                    || self.interlock.wanted != Mode::Closed)
            {
                continue;
            }
            if !active(category) {
                continue;
            }
            let id = match k {
                0 => "radome",
                1..=10 => airframe::DOORS[k - 1].0,
                _ => service::PANELS[k - 11].id,
            };
            if self.stand.occupied(id) {
                occupied = true;
                continue;
            }
            if open {
                self.ensure(k)?
            }
            let r = if k < 11 {
                &mut self.doors.motion[k]
            } else {
                &mut self.panels[k - 11]
            };
            r.target = if open { 1. } else { 0. };
        }
        if active("engine") {
            self.latch_hatches();
            if open {
                self.ensure_accessories()?;
            }
            self.interlock
                .request(if open { Mode::Core } else { Mode::Closed });
        }
        if occupied {
            host::status("已跳过接有地面设备的舱门，请先撤收。");
        }
        Ok(())
    }
    pub fn equipment(&mut self, action: u32, v: f32) -> Result<(), String> {
        match action {
            92 => {
                if self.stand.env == 2 {
                    host::status("请先切换至摄影棚或机库。");
                    return Ok(());
                }
                self.interlock.request(Mode::Closed);
                self.controls.split.toggle();
                self.camera.home(false);
                self.camera.radius *= 1. + 0.29 * self.controls.split.target as f32;
            }
            93 => self.region(v != 0.)?,
            94 => {
                self.select_travel(78);
                self.seek_travel(v)?;
            }
            95 => self.controls.trim = (v as f64 / 100.).clamp(-1., 1.),
            96 if v == 5. => self.lights = !self.lights,
            96 if (0.0..5.0).contains(&v) => {
                if !self.safety {
                    self.toggle_props()?;
                    self.controls.props = 0;
                }
                self.controls.props ^= 1 << (v as u8);
                self.safety = self.controls.props != 0;
            }
            97 => {
                let (at, r, y, p) = match v as u8 {
                    1 => ([630., 828., 0.], 40., -0.14, 0.07),
                    2 => ([697., 788., 358.], 24., -0.57, 0.76),
                    3 => {
                        self.camera.engine(Side::Left);
                        return Ok(());
                    }
                    4 => ([1280., 913., 0.], 21., 0.57, 0.2),
                    5 => ([700., 744., 116.], 5.4, -0.34, -0.19),
                    _ => {
                        self.camera.home(false);
                        return Ok(());
                    }
                };
                self.camera
                    .set(contracts::world(at).map(|x| x as f32), r, y, p);
            }
            _ => {}
        }
        self.revision += 1;
        Ok(())
    }
    pub fn sync_equipment(&self) {
        let flag = |b| if b { "true" } else { "false" };
        host::dom(
            "[data-mode=split]",
            "aria-pressed",
            flag(self.controls.split.target > 0.),
        );
        host::dom(
            "[data-mode=whole]",
            "aria-pressed",
            flag(self.controls.split.target == 0. && !self.walk.active),
        );
        let valve = (self.panels[8].target * 100.).round() as u32;
        host::dom("#outflow-opening", "value", &valve.to_string());
        host::dom("#outflow-percent", "text", &format!("{valve}%"));
        for i in 0..6 {
            let on = if i == 5 {
                self.lights
            } else {
                self.safety && self.controls.props & (1 << i) != 0
            };
            host::dom(
                &format!("[data-action='96'][data-value='{i}']"),
                "aria-pressed",
                flag(on),
            );
        }
    }
}
