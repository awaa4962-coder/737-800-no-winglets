//! The installed and independent views use the same station inputs, sequence
//! and selected branch. The DOM is a projection, never the source of truth.
use super::*;
use flow::{Branch, Tour, STATIONS};
use std::cell::Cell;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Condition {
    Cruise,
    Ground,
    Reverse,
}

#[derive(Default)]
pub(super) struct FlowLesson {
    pub(super) branch: Branch,
    pub(super) hide_labels: bool,
    dark: bool,
    tour: Tour,
    sample: Option<f64>,
    table: Cell<Option<(Condition, Branch, usize)>>,
}

fn flag(v: bool) -> &'static str {
    if v {
        "true"
    } else {
        "false"
    }
}

impl Runtime {
    pub(super) fn flow_command(&mut self, action: u32, value: f32) -> Result<(), String> {
        if action == 67 && !self.flow_lesson.tour.running && self.interlock.wanted != Mode::Section
        {
            self.select(self.cut.unwrap_or(Side::Left))?;
        }
        let l = &mut self.flow_lesson;
        if matches!(action, 60 | 61 | 64 | 66) {
            l.tour.running = false;
        }
        match action {
            50 => {
                // The aircraft's Shell intercepts 50. The independent view has no shell.
                l.dark = !l.dark;
                host::dom("html", "data-theme", if l.dark { "dark" } else { "light" });
                host::dom("[data-action='50']", "aria-pressed", flag(l.dark));
            }
            60 | 61 => self.station = flow::step(self.station, l.branch, action == 60),
            62 => self.ground = !self.ground,
            63 => {
                self.show_flow = !self.show_flow;
                if !self.show_flow {
                    l.tour.running = false;
                }
            }
            64 => {
                let id = value as usize;
                if STATIONS.get(id).is_some_and(|s| s.matches(l.branch)) {
                    self.station = id;
                }
            }
            66 => {
                l.branch = match value as u32 {
                    1 => Branch::Bypass,
                    2 => Branch::Core,
                    _ => Branch::Common,
                };
                if !STATIONS[self.station].matches(l.branch) {
                    self.station = flow::step(1, l.branch, false);
                }
                self.show_flow = true;
            }
            67 => {
                if l.tour.running {
                    l.tour.running = false;
                } else {
                    self.running = true;
                    self.show_flow = true;
                    l.hide_labels = false;
                    self.station = 0;
                    l.tour.restart();
                    l.sample = None;
                }
            }
            68 => {
                if self.show_flow {
                    l.hide_labels = !l.hide_labels;
                } else {
                    self.show_flow = true;
                    l.hide_labels = false;
                }
            }
            _ => {}
        }
        Ok(())
    }

    /// Use presentation time, not the intentionally slowed-down shaft clock.
    /// Exclude time while hidden and while the nacelle is still opening.
    pub(super) fn flow_tick(&mut self, t: f64) -> bool {
        let l = &mut self.flow_lesson;
        if !l.tour.running {
            return false;
        }
        if !self.running || self.interlock.wanted != Mode::Section || self.cut.is_none() {
            l.tour.running = false;
            self.sync();
            return false;
        }
        if self.interlock.progress(Mode::Section) < 0.99 {
            return true;
        }
        let dt = l
            .sample
            .replace(t)
            .map_or(0., |p| ((t - p) / 1000.).clamp(0., 1.));
        if l.tour.advance(l.branch, dt) {
            self.station = l.tour.index;
            self.sync_flow();
        }
        self.flow_lesson.tour.running
    }

    pub(super) fn sync_flow(&self) {
        let l = &self.flow_lesson;
        let s = &STATIONS[self.station];
        // Retain the user's flight condition while the reverser borrows
        // the ground readings, including the interval spent retracting.
        let condition =
            if self.interlock.wanted == Mode::Reverse || self.interlock.active == Mode::Reverse {
                Condition::Reverse
            } else if self.ground {
                Condition::Ground
            } else {
                Condition::Cruise
            };
        let ground = condition != Condition::Cruise;
        let v = s.reading(ground);
        let mode = match condition {
            Condition::Reverse => "地面反推",
            Condition::Ground => "地面静止",
            Condition::Cruise => "高空巡航",
        };
        let selected = format!("{} · {}", s.name, v.label());
        if self.standalone {
            host::status(&selected);
        } else if self.cut.is_some() && self.interlock.wanted == Mode::Section {
            host::status(&format!("{selected}　{}", s.note));
        }
        let tour = l.tour.running && self.running && self.interlock.wanted == Mode::Section;
        host::dom("[data-action='67']", "aria-pressed", flag(tour));
        host::dom(
            "[data-action='67']",
            "text",
            if tour { "停止讲解" } else { "逐站讲解" },
        );
        host::dom(
            "[data-action='68']",
            "aria-pressed",
            flag(self.show_flow && !l.hide_labels),
        );
        let key = (condition, l.branch, self.station);
        let prev = l.table.replace(Some(key));
        if prev == Some(key) {
            return;
        }
        let changed = prev.is_none_or(|(g, b, _)| g != condition || b != l.branch);
        if changed {
            host::dom("[data-action='62']", "text", mode);
            host::dom("[data-action='62']", "aria-pressed", flag(ground));
            host::dom(
                "[data-action='62']",
                "disabled",
                flag(condition == Condition::Reverse),
            );
            host::dom(
                "[data-action='62']",
                "title",
                match condition {
                    Condition::Reverse => "收起反推后可切换工况",
                    Condition::Ground => "切换至高空巡航",
                    Condition::Cruise => "切换至地面静止",
                },
            );
            host::dom(
                "#ambient",
                "text",
                match condition {
                    Condition::Reverse => "地面估值 · 流线仅示意方向",
                    Condition::Ground => "海平面 · 无风 · 发动机运转",
                    Condition::Cruise => "11 000 m · 来流 M 0.78",
                },
            );
            for (i, b) in [Branch::Common, Branch::Bypass, Branch::Core]
                .iter()
                .enumerate()
            {
                host::dom(
                    &format!("[data-action='66'][data-value='{i}']"),
                    "aria-pressed",
                    flag(l.branch == *b),
                );
            }
        }
        for (i, item) in STATIONS.iter().enumerate() {
            if !changed && i != self.station && prev.is_none_or(|(_, _, j)| j != i) {
                continue;
            }
            let row = format!("#reading-{i}");
            if changed {
                host::dom(&row, "hidden", flag(!item.matches(l.branch)));
                if !item.matches(l.branch) {
                    continue;
                }
                let r = item.reading(ground);
                host::dom(&format!("{row} .label"), "text", item.name);
                host::dom(
                    &format!("{row} .speed"),
                    "text",
                    &r.rounded_speed().to_string(),
                );
                host::dom(&format!("{row} .mach"), "text", &format!("{:.2}", r.mach));
                host::dom(
                    &format!("{row} .temp"),
                    "text",
                    &format!("{:.0}", r.temperature),
                );
            }
            host::dom(&row, "aria-current", flag(i == self.station));
            host::dom(
                &format!("{row} .label"),
                "aria-pressed",
                flag(i == self.station),
            );
        }
        if self.standalone {
            host::dom("#station-name", "text", s.name);
            host::dom("#station-note", "text", s.note);
            host::dom("#velocity", "text", &v.rounded_speed().to_string());
            host::dom("#mach", "text", &format!("{:.2}", v.mach));
            host::dom("#temperature", "text", &format!("{:.0}", v.temperature));
            host::dom("#sonic", "text", &format!("{:.1}", v.sound_speed));
        } else {
            host::dom(
                "#flow-description",
                "text",
                &format!("{selected}　{}", s.note),
            );
        }
        let [mach, total] = s.inputs(ground);
        host::dom(
            "#station-input",
            "text",
            &format!(
                "{} · {mode} · M {mach:.2} · 总温 {total:.1} K · γ {:.2}",
                s.name,
                s.gamma()
            ),
        );
    }
}
