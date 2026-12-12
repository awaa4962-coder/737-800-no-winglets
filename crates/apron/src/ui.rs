use super::*;
use host::dom;
#[derive(Default)]
pub(super) struct Ui {
    last: Option<Snapshot>,
}
#[derive(PartialEq, Eq)]
struct Snapshot {
    ticks: [i32; 5],
    targets: [i32; 3],
    msg: &'static str,
    held: Option<usize>,
    bits: u64,
    mode: Demo,
}
impl Apron {
    pub fn sync_ui(&mut self) {
        let mut states = [false; 47];
        states[0] = self.mode != Demo::Manual;
        states[1] = self.mode == Demo::Recover;
        states[2] = self.paused;
        states[4] = self.dusk;
        states[5] = self.xray;
        for i in 0..4 {
            states[i + 10] = self.lid_wanted[i];
            states[i + 14] = self.request[i].unwrap_or(self.open[i]);
        }
        for i in 0..6 {
            states[i + 20] = self.lines[i].occupied();
        }
        for i in 0..3 {
            states[i + 30] = self.vehicles[i].wanted;
            states[i + 43] = self.valves[i];
        }
        states[33] = self.platform;
        states[34] = self.baggage == 1;
        states[35] = self.baggage == -1;
        states[46] = self.filling;
        let bits = states
            .iter()
            .enumerate()
            .fold(0, |acc, (i, &v)| acc | ((v as u64) << i));
        let ticks = [
            self.levels[0],
            self.levels[1],
            self.levels[2],
            self.flow,
            self.water,
        ]
        .map(|x| x.round() as i32);
        let snapshot = Snapshot {
            ticks,
            targets: self.targets.map(|x| x.round() as i32),
            msg: self.message,
            held: self.held(),
            bits,
            mode: self.mode,
        };
        let old = self.ui.last.as_ref();
        if old == Some(&snapshot) {
            return;
        }
        if old.is_none_or(|s| s.msg != snapshot.msg) {
            dom("#gse-message", "text", self.message);
        }
        // Keep the three editable fields in sync after full-tank demo and
        // reset, without moving the caret on each quantity refresh.
        for (i, target) in snapshot.targets.iter().enumerate() {
            if old.is_none_or(|s| s.targets[i] != *target) {
                dom(
                    &format!("#apron-workbench input[data-action='{}']", 140 + i),
                    "value",
                    &target.to_string(),
                );
            }
        }
        if old.is_none_or(|s| s.bits != bits || s.held != snapshot.held) {
            for (i, v) in states.into_iter().enumerate() {
                if matches!(i,0..=2|4|5|10..=17|20..=25|30..=35|43..=46) {
                    dom(
                        &format!("#apron-workbench [data-action='{}']", 100 + i),
                        "aria-pressed",
                        if v { "true" } else { "false" },
                    );
                }
            }
            for i in 0..6 {
                let label = if self.held() == Some(i) {
                    "锁紧"
                } else if self.lines[i].occupied() {
                    "拔下"
                } else {
                    "抓取"
                };
                dom(&format!("#gse-line-{i}"), "text", label);
            }
            dom(
                "#gse-cancel",
                "hidden",
                if self.held().is_some() {
                    "false"
                } else {
                    "true"
                },
            );
            dom(
                "#gse-pause",
                "text",
                if self.paused { "继续" } else { "暂停" },
            );
            dom(
                "#gse-pump",
                "text",
                if self.filling {
                    "停止注油"
                } else {
                    "开始注油"
                },
            );
        }
        if old.is_none_or(|s| s.ticks != ticks) {
            for (i, v) in ticks[..3].iter().enumerate() {
                dom(&format!("#gse-level-{i}"), "text", &v.to_string());
            }
            dom(
                "#gse-total",
                "text",
                &format!(
                    "总油量 {} kg · {} kg/s · 清水 {}%",
                    ticks[0] + ticks[1] + ticks[2],
                    ticks[3],
                    ticks[4]
                ),
            );
        }
        self.ui.last = Some(snapshot);
    }
}
