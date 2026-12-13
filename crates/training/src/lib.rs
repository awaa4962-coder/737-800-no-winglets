//! Immutable knowledge data, a deterministic exercise and view selection.
mod layers;
use host::dom;
use navigation::Walk;
const CATALOG: &str = include_str!("../../../assets/terms/catalog.tsv");
const CHAPTERS: &str = include_str!("../../../assets/terms/chapters.tsv");
const VIEWS: &str = include_str!("../../../assets/terms/views.tsv");
const STOPS: &str = include_str!("../../../assets/terms/stations.tsv");
const FAULTS: &str = include_str!("../../../assets/terms/faults.tsv");
type Row = Vec<&'static str>;
type View = ([f32; 3], f32, f32, f32, f32, [f32; 3]);
fn row(table: &'static str, index: usize) -> Row {
    table.lines().nth(index).unwrap_or("").split('\t').collect()
}
fn number(s: &str) -> f32 {
    s.parse()
        .expect("numeric field validated in curriculum tests")
}
fn visible(s: &str, value: bool) {
    dom(s, "hidden", if value { "false" } else { "true" })
}
fn mark(s: &str, value: bool) {
    dom(s, "aria-pressed", if value { "true" } else { "false" })
}
fn action(id: &str) -> Option<u32> {
    let ids = [
        "radome",
        "door-l1",
        "door-r1",
        "door-l2",
        "door-r2",
        "exit-lf",
        "exit-la",
        "exit-rf",
        "exit-ra",
        "cargo-forward",
        "cargo-aft",
    ];
    let panels = [
        "external-power",
        "pack-left",
        "pack-right",
        "conditioned-air",
        "pneumatic",
        "potable-water",
        "lavatory-service",
        "apu-inlet",
        "outflow-valve",
        "ram-air-left",
        "ram-air-right",
        "pressure-refuel",
    ];
    match id {
        "fan-cowl" => Some(13),
        "core-cowl" => Some(43),
        _ => ids
            .iter()
            .position(|&k| k == id)
            .map(|i| 20 + i as u32)
            .or_else(|| panels.iter().position(|&k| k == id).map(|i| 70 + i as u32)),
    }
}
fn view(v: &[&str], aspect: f32) -> View {
    let at = [
        (number(v[1]) - 708.5) * 0.0254,
        (number(v[2]) - 694.75) * 0.0254,
        number(v[3]) * 0.0254,
    ];
    let [x, y, z] = [number(v[4]), number(v[5]), number(v[6])];
    let angle = y.atan2(x.hypot(z));
    let mut r = number(v[7]) * 0.0254;
    if angle < 0. {
        r = r.min((at[1] - 0.28).max(0.13) / (-angle.sin()));
    }
    // Ground clearance shortens the boom on belly views. Preserve the
    // original framing instead of pushing the lens into a blank panel.
    let span = number(v[8]) * 0.0254;
    let reference = number(v[12]);
    let framed = span * (reference / aspect.max(0.1)).max(1.);
    let fov = (2. * (framed * 0.5 / r).atan().to_degrees()).clamp(3., 112.);
    // Normalised-device offset and optical roll. Keep the original camera
    // position so close-up parallax and occlusion agree with the reference.
    let lens = [
        (2. * number(v[13]) - 1.) * reference * span / (framed * aspect),
        (1. - 2. * number(v[14])) * span / framed,
        number(v[15]).to_radians(),
    ];
    (at, r, x.atan2(z), angle, fov, lens)
}
#[derive(Default)]
pub struct Lesson {
    at: Option<usize>,
    checked: u16,
    assigned: u8,
    found: u8,
    hint: usize,
    lang: usize,
    view: Option<Row>,
    inspect: Option<usize>,
    map: layers::Map,
}
impl Lesson {
    pub fn take_view(&mut self, aspect: f32) -> Option<View> {
        self.view.take().map(|v| view(&v, aspect))
    }
    pub fn quiz(&self) -> bool {
        self.assigned != 0
    }
    pub fn active(&self) -> bool {
        self.at.is_some()
    }
    pub fn score(&self) -> u32 {
        self.found.count_ones()
    }
    pub fn checked(&self) -> u32 {
        self.checked.count_ones()
    }
    pub fn index(&self) -> Option<usize> {
        self.at
    }
    fn slot(id: &str) -> Option<usize> {
        FAULTS
            .lines()
            .position(|r| r.split('\t').next() == Some(id))
    }
    pub fn fault(&self, id: &str) -> bool {
        self.assigned != 0 && Self::slot(id).is_some_and(|i| self.assigned & (1 << i) != 0)
    }
    fn tr(&self, z: &str, en: &str) -> String {
        match self.lang {
            1 => format!("{z} · {en}"),
            2 => en.into(),
            _ => z.into(),
        }
    }
    fn sync(&self) {
        for id in ["#lesson-card", "#lesson-navigation", "#course-float"] {
            visible(id, self.active())
        }
        visible("#quiz-navigation", self.quiz());
        visible("#course-locate", self.quiz() && self.score() < 3);
        let Some(i) = self.at else { return };
        let s = row(STOPS, i);
        let title = format!("{:02}/12 · {} · ATA {}", i + 1, self.tr(s[2], s[3]), s[1]);
        let status = if self.quiz() {
            self.tr(
                &format!("已找到 {} / 3", self.score()),
                &format!("Found {} / 3", self.score()),
            )
        } else {
            self.tr(
                &format!("已查 {} / 12", self.checked()),
                &format!("Checked {} / 12", self.checked()),
            )
        };
        dom("#lesson-title", "text", &title);
        dom("#lesson-score", "text", &status);
        dom("#lesson-checks", "text", &self.tr(s[4], s[5]));
        dom("#lesson-limit", "text", &self.tr(s[6], s[7]));
        dom(
            "#course-float-title",
            "text",
            &format!("{title} · {status}"),
        );
        dom("#course-float-hint", "text", &self.tr(s[4], s[5]));
        mark("[data-action='204']", self.checked & (1 << i) != 0);
        dom("#lesson-progress", "value", &self.checked().to_string());
        dom(
            "#walk-prev",
            "disabled",
            if i == 0 { "true" } else { "false" },
        );
        dom(
            "#walk-next",
            "disabled",
            if i == 11 { "true" } else { "false" },
        );
    }
    fn observe(w: &mut Walk, r: &[&str], offset: usize) {
        let p = &r[offset..];
        let h = p.get(6).map(|s| number(s)).filter(|&v| v > 0.);
        w.observe(
            [number(p[0]), number(p[1])],
            [number(p[2]), number(p[3]), number(p[4])],
            p[5] == "1",
            h,
        )
    }
    fn visit(&mut self, n: usize, w: &mut Walk) {
        if n >= 12 {
            return;
        }
        self.at = Some(n);
        Self::observe(w, &row(STOPS, n), 8);
        self.feedback("");
        self.sync()
    }
    fn feedback(&self, s: &str) {
        dom("#lesson-feedback", "text", s);
        if !s.is_empty() {
            dom("#course-float-hint", "text", s)
        }
    }
    pub fn reset(&mut self) {
        self.at = None;
        self.checked = 0;
        self.assigned = 0;
        self.found = 0;
        self.hint = 0;
        self.inspect = None;
        visible("#ata-inspect-card", false);
        self.feedback("");
        self.sync();
    }
    pub fn start_quiz(&mut self, seed: u32, w: &mut Walk) {
        self.reset();
        let mut random = seed;
        let mut pool = [0, 1, 2, 3, 4, 5];
        for i in 0..3 {
            random = random.wrapping_mul(1664525).wrapping_add(1013904223);
            let j = i + ((random >> 16) as usize % (pool.len() - i));
            pool.swap(i, j);
            self.assigned |= 1 << pool[i];
        }
        self.visit(0, w);
    }
    fn locate(&mut self, w: &mut Walk) {
        for _ in 0..6 {
            let i = self.hint;
            self.hint = (i + 1) % 6;
            if (self.assigned & !self.found) & (1 << i) != 0 {
                let f = row(FAULTS, i);
                self.at = f[1].parse().ok();
                Self::observe(w, &f, 5);
                self.sync();
                self.feedback(&self.tr(
                    "已到待查区域，请在三维视图中辨认异常。",
                    "Inspect this area to identify the discrepancy.",
                ));
                break;
            }
        }
    }
    pub fn report(&mut self, id: &str) -> bool {
        if !self.quiz() {
            return false;
        }
        let text = match Self::slot(id) {
            Some(i) if self.assigned & (1 << i) != 0 => {
                if self.found & (1 << i) != 0 {
                    self.tr(
                        "该处已记录，不重复计分。",
                        "Already recorded. No additional point.",
                    )
                } else {
                    self.found |= 1 << i;
                    let f = row(FAULTS, i);
                    format!("ATA {} · {}", f[2], self.tr(f[3], f[4]))
                }
            }
            _ => self.tr(
                "此处没有本轮注入的故障。",
                "No fault was injected at this location.",
            ),
        };
        self.sync();
        self.feedback(&text);
        true
    }
    fn term(&mut self, index: usize, focus: bool) {
        let r = row(CATALOG, index);
        if r.len() != 9 {
            return;
        }
        self.inspect = Some(index);
        if focus {
            self.view = VIEWS
                .lines()
                .find(|l| l.split('\t').next() == Some(r[4]))
                .map(|s| s.split('\t').collect::<Row>());
        }
        visible("#ata-inspect-card", true);
        dom(
            "#inspect-title",
            "text",
            &format!("ATA {} · {}", r[1], self.tr(r[2], r[3])),
        );
        dom("#inspect-function", "text", &self.tr(r[5], r[6]));
        dom("#inspect-check", "text", &self.tr(r[7], r[8]));
        let id = action(r[0]);
        visible("#inspect-toggle", id.is_some());
        if let Some(id) = id {
            dom("#inspect-toggle", "data-action", &id.to_string())
        }
    }
    pub fn inspect(&mut self, id: &str) -> bool {
        if let Some(i) = CATALOG
            .lines()
            .position(|s| s.split('\t').next() == Some(id))
        {
            self.term(i, false);
            true
        } else {
            false
        }
    }
    fn filter(&self) {
        let q = host::field("#catalog-search")
            .trim()
            .trim_start_matches("ATA")
            .trim()
            .to_lowercase();
        let mut counts = [0; 15];
        for (i, line) in CATALOG.lines().enumerate() {
            let hit = line.to_lowercase().contains(&q);
            visible(&format!("#term-{i}"), hit);
            if hit {
                let ata = line.split('\t').nth(1).unwrap();
                if let Some(g) = CHAPTERS
                    .lines()
                    .position(|s| s.split('\t').next().unwrap().split('/').any(|n| n == ata))
                {
                    counts[g] += 1;
                }
            }
        }
        for (i, n) in counts.into_iter().enumerate() {
            let id = format!("#ata-group-{i}");
            visible(&id, n > 0);
            dom(&id, "open", if q.is_empty() { "false" } else { "true" });
        }
    }
    pub fn input(&mut self, k: u32, a: f32, b: f32, _c: f32, _d: f32, w: &mut Walk) -> bool {
        if k == 6 && a == 27. && self.active() {
            self.reset();
            w.leave();
            return true;
        }
        if k != 8 {
            return false;
        }
        let v = b as usize;
        match a as u32 {
            200 => {
                self.reset();
                self.visit(0, w)
            }
            201 => self.start_quiz((host::now_ms() * 1000.) as u32, w),
            202 => {
                if let Some(i) = self.at {
                    self.visit(i.saturating_sub(1), w)
                }
            }
            203 => {
                if let Some(i) = self.at {
                    self.visit((i + 1).min(11), w)
                }
            }
            204 => {
                if let Some(i) = self.at {
                    self.checked ^= 1 << i;
                    self.sync()
                }
            }
            205 => {
                self.reset();
                w.leave()
            }
            206 => self.locate(w),
            207 => {
                self.lang = v.min(2);
                let val = self.lang.to_string();
                dom("body", "data-lang", &val);
                dom("[data-action='207']", "value", &val);
                self.sync();
                if let Some(i) = self.inspect {
                    self.term(i, false)
                }
                self.map.invalidate()
            }
            208 if v < 3 => self.map.toggle(v),
            209 => {
                if self.active() {
                    self.reset()
                }
                w.leave();
                self.term(v, true)
            }
            210 => {
                let r = row(VIEWS, v);
                if r.len() >= 16 {
                    self.reset();
                    w.leave();
                    self.view = Some(r);
                }
            }
            211 => {
                self.inspect = None;
                visible("#ata-inspect-card", false)
            }
            213 => self.filter(),
            1..=7 | 10 | 11 | 20..=30 | 45 | 46 | 70..=81 | 401..=459 | 90 | 91
                if self.active() =>
            {
                self.reset();
                w.leave();
                return false;
            }
            _ => return false,
        }
        true
    }
    pub fn project(&mut self, pv: &contracts::Mat4, eye: [f32; 3], width: u32, height: u32) {
        self.map.project(pv, eye, width, height, self.lang)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn references() {
        let mut keys = std::collections::BTreeSet::new();
        for line in CATALOG.lines() {
            let r = line.split('\t').collect::<Row>();
            assert_eq!(r.len(), 9);
            assert!(keys.insert(r[0]));
            assert!(
                VIEWS.lines().any(|s| s.split('\t').next() == Some(r[4])),
                "{}",
                r[4]
            );
            assert!(CHAPTERS.lines().any(|s| s
                .split('\t')
                .next()
                .unwrap()
                .split('/')
                .any(|n| n == r[1])));
        }
        assert_eq!(keys.len(), 78);
        for f in FAULTS.lines() {
            assert!(keys.contains(f.split('\t').next().unwrap()))
        }
        assert_eq!(STOPS.lines().count(), 12);
    }
    #[test]
    fn quiz_and_restore() {
        let mut lesson = Lesson::default();
        let mut w = Walk::default();
        let mut combos = std::collections::BTreeSet::new();
        for s in 0..256 {
            lesson.start_quiz(s, &mut w);
            assert_eq!(lesson.assigned.count_ones(), 3);
            let assigned = lesson.assigned;
            combos.insert(assigned);
            lesson.start_quiz(s, &mut w);
            assert_eq!(lesson.assigned, assigned);
            assert!(lesson.report("normal"));
            assert_eq!(lesson.score(), 0);
            for line in FAULTS.lines() {
                let k = line.split('\t').next().unwrap();
                if lesson.fault(k) {
                    lesson.locate(&mut w);
                    lesson.report(k);
                    let score = lesson.score();
                    lesson.report(k);
                    assert_eq!(lesson.score(), score)
                }
            }
            assert_eq!(lesson.score(), 3);
            lesson.reset();
            assert_eq!(lesson.score(), 0);
            assert!(!lesson.quiz());
        }
        assert_eq!(
            combos.len(),
            20,
            "all six choose three combinations must be reachable"
        );
    }
    #[test]
    fn reference_framing_is_respected_on_mobile_and_desktop() {
        for line in VIEWS.lines() {
            let row: Vec<_> = line.split('\t').collect();
            assert_eq!(row.len(), 16);
            for aspect in [0.48, 1.31, 1.85] {
                let (at, r, _, pitch, fov, lens) = view(&row, aspect);
                assert!(fov.is_finite() && fov > 0. && lens.iter().all(|v| v.abs() <= 1.5));
                if at[1] > 0.28 {
                    assert!(at[1] + r * pitch.sin() >= 0.279);
                }
                if row[0] == "inlet" && aspect > 1.5 {
                    let height = 2. * r * (fov.to_radians() * 0.5).tan();
                    assert!((height - 95. * 0.0254).abs() < 0.001);
                }
            }
        }
    }
    #[test]
    fn all_stops() {
        let mut lesson = Lesson::default();
        let mut w = Walk::default();
        for n in 0..12 {
            lesson.visit(n, &mut w);
            assert_eq!(lesson.index(), Some(n));
            lesson.input(8, 204., 0., 0., 0., &mut w);
        }
        assert_eq!(lesson.checked(), 12)
    }
}
