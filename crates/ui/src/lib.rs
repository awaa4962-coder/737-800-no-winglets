//! Small DOM patches for deliberate changes only. No layout work in frame().
use host::dom;
use navigation::Walk;

#[derive(Default, Debug)]
pub struct Shell {
    dark: bool,
    clean: bool,
    classroom: bool,
    collapsed: bool,
    sheet: usize,
    menu: u32,
    controls: u16,
    walk: u8,
    sheet_moved: bool,
}
fn bool_attr(selector: &str, attr: &str, on: bool) {
    dom(selector, attr, if on { "true" } else { "false" })
}
fn pressed(selector: &str, on: bool) {
    bool_attr(selector, "aria-pressed", on)
}
fn select(group: &str, value: u32) {
    pressed(group, false);
    pressed(&format!(r#"{group}[data-value="{value}"]"#), true)
}
impl Shell {
    fn mobile(&mut self, menu: u32) {
        if self.menu == menu {
            return;
        }
        self.menu = menu;
        for (id, button, kind) in [
            ("#shell-overflow", "#shell-more", 56),
            ("#mobile-mode", "#mode-trigger", 57),
        ] {
            bool_attr(id, "hidden", menu != kind);
            bool_attr(button, "aria-expanded", menu == kind);
        }
    }
    fn resize(&mut self, sheet: usize) {
        self.sheet = sheet;
        dom("body", "data-sheet", ["peek", "half", "full"][sheet])
    }
    fn clear(&mut self) {
        self.clean = !self.clean;
        bool_attr("body", "class.clean-view", self.clean);
        pressed("#clean-view", self.clean);
    }
    pub fn walk(&mut self, w: &Walk) {
        let bits = if w.active {
            1 + u8::from(w.low) * 2 + u8::from(w.running()) * 4 + u8::from(w.magnified) * 8
        } else {
            0
        };
        if bits == self.walk {
            return;
        }
        if bits & 1 != self.walk & 1 {
            self.mobile(0);
            for s in ["body", ".viewer"] {
                bool_attr(s, "class.walking", w.active)
            }
            bool_attr("#walk-panel", "hidden", !w.active);
            pressed("[data-mode=walk]", w.active);
            pressed("[data-mode=whole]", !w.active);
            dom(
                "#mode-trigger span",
                "text",
                if w.active { "漫游" } else { "整机" },
            );
            self.resize(0);
        }
        self.walk = bits;
        if !w.active {
            return;
        }
        let title = match (w.low, w.running()) {
            (true, true) => "蹲姿快移",
            (true, false) => "蹲姿",
            (false, true) => "跑步",
            (false, false) => "站姿",
        };
        dom(
            "#walk-status",
            "text",
            &format!("{title} · {:.1} m/s · 视高 {:.2} 米", w.speed(), w.height()),
        );
        dom("#walk-height", "text", if w.low { "起身" } else { "蹲下" });
        pressed("#walk-run", w.running());
        pressed("#walk-height", w.low);
        pressed("#walk-magnify", w.magnified);
    }
    pub fn input(&mut self, k: u32, a: f32, b: f32, c: f32, d: f32) -> bool {
        if k == 11 && c > 0. {
            let stage = a as u32;
            if stage == 1 {
                self.sheet_moved = false;
                return true;
            }
            let height = (d - b).clamp(56.0_f32.min(c * 0.82), c * 0.82);
            if stage == 2 {
                if b.abs() > 5. {
                    self.sheet_moved = true
                }
                if self.sheet_moved {
                    bool_attr("#workbench", "class.dragging", true);
                    dom(
                        "#workbench",
                        "style",
                        &format!("--sheet-drag-height:{height:.1}px"),
                    );
                }
            } else {
                bool_attr("#workbench", "class.dragging", false);
                dom("#workbench", "style", "");
                if self.sheet_moved && stage == 3 {
                    let snap = if b.abs() > 28. && (b.abs() / c) < 0.20 {
                        if b < 0. {
                            (self.sheet + 1).min(2)
                        } else {
                            self.sheet.saturating_sub(1)
                        }
                    } else if height / c > 0.635 {
                        2
                    } else if height / c > 0.28 {
                        1
                    } else {
                        0
                    };
                    self.resize(snap);
                }
            }
            return true;
        }
        if k == 1 {
            self.mobile(0);
            return false;
        }
        if k == 6 && c == 0. && d == 0. {
            match a as u32 {
                72 => {
                    self.clear();
                    return true;
                }
                27 if self.clean => {
                    self.clear();
                    return true;
                }
                27 if self.menu != 0 => {
                    self.mobile(0);
                    return true;
                }
                _ => return false,
            }
        }
        if k != 8 {
            return false;
        }
        let action = a as u32;
        let value = b as u32;
        if !matches!(action, 56 | 57) {
            self.mobile(0)
        }
        match action {
            50 => {
                self.dark = !self.dark;
                dom(
                    "html",
                    "data-theme",
                    if self.dark { "dark" } else { "light" },
                );
                pressed("#theme-toggle,[data-action='50']", self.dark);
            }
            51 => self.clear(),
            52 => {
                self.classroom = !self.classroom;
                bool_attr("body", "class.classroom", self.classroom);
                pressed("[data-action='52']", self.classroom)
            }
            53 => {
                self.collapsed = !self.collapsed;
                bool_attr("body", "class.bench-collapsed", self.collapsed);
                bool_attr("#bench-collapse", "aria-expanded", !self.collapsed);
                dom(
                    "#bench-collapse",
                    "aria-label",
                    if self.collapsed {
                        "展开工作台"
                    } else {
                        "收起工作台"
                    },
                );
            }
            54 => {
                if std::mem::take(&mut self.sheet_moved) {
                } else {
                    self.resize((self.sheet + 1) % 3)
                }
            }
            55 if value < 3 => {
                for (i, name) in ["training", "catalog", "model"].iter().enumerate() {
                    bool_attr(&format!("#bench-{name}"), "hidden", i != value as usize)
                }
                if self.sheet == 0 {
                    self.resize(1)
                }
                select("[data-bench]", value)
            }
            56 | 57 => self.mobile(if self.menu == action { 0 } else { action }),
            58 => {
                self.controls ^= 1;
                bool_attr("#walk-destinations", "class.open", self.controls & 1 != 0);
                bool_attr("#walk-teleport", "aria-expanded", self.controls & 1 != 0)
            }
            1 | 4..=7 => {
                pressed("[data-view]", false);
                pressed(&format!("[data-view][data-action='{action}']"), true);
                return false;
            }
            8 => {
                self.controls ^= 2;
                bool_attr("#reflections", "aria-checked", self.controls & 2 == 0);
                return false;
            }
            15 => {
                let text = if value == 0 {
                    "收上".into()
                } else {
                    value.to_string()
                };
                dom("output[for=surface-flap]", "text", &text);
                dom("#surface-flap", "aria-valuetext", &text);
                return false;
            }
            40 => {
                select("[data-livery]", value);
                pressed("#plain-highlight", value == 2);
                dom(
                    "#configuration",
                    "text",
                    match value {
                        1 => "日本越洋航空 · 蓝色鲸鲨 · JA05RK",
                        2 => "737-800 · 素色",
                        _ => "东航云南 · 紫孔雀 · B-5701",
                    },
                );
                return false;
            }
            _ => return false,
        }
        true
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shell_ownership() {
        let mut shell = Shell::default();
        assert!(shell.input(8, 51., 0., 0., 0.));
        assert!(shell.clean);
        assert!(shell.input(6, 27., 0., 0., 0.));
        assert!(!shell.clean);
        assert!(!shell.input(8, 40., 0., 0., 0.));
        assert!(shell.input(8, 55., 2., 0., 0.));
        assert_eq!(shell.sheet, 1)
    }
}
