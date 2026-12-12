//! Perspective tags. Do not query a moving BVH once per rotor revolution.
//! Only changes in the view, selected station or physical opening invalidate.
use super::*;
use geometry::{add, length, sub};
#[derive(Default)]
pub(super) struct Tags {
    last: Option<(Mat4, Side, u8, usize, bool, flow::Branch)>,
    visible: bool,
    width: u32,
}
fn project(m: &Mat4, p: [f64; 3]) -> Option<(f64, f64)> {
    let a = |i: usize| {
        m[i] as f64 * p[0] + m[i + 4] as f64 * p[1] + m[i + 8] as f64 * p[2] + m[i + 12] as f64
    };
    let w = a(3);
    if w <= 0. || a(2).abs() > w {
        return None;
    }
    Some((0.5 + a(0) / (2. * w), 0.5 - a(1) / (2. * w)))
}
impl Runtime {
    pub(super) fn tags(&mut self, frame: &Frame) {
        let show = self.show_flow
            && !self.flow_lesson.hide_labels
            && self.cut.is_some()
            && self.interlock.progress(Mode::Section) > 0.94;
        if show != self.tags.visible {
            host::dom("#flow-tags", "hidden", if show { "false" } else { "true" });
            self.tags.visible = show;
            self.tags.last = None;
        }
        if !show {
            return;
        }
        let side = self.cut.unwrap();
        let key = (
            frame.projection_view,
            side,
            self.quad,
            self.station,
            self.ground,
            self.flow_lesson.branch,
        );
        // WebGL's framebuffer is in device pixels, while both the buttons
        // and the SVG use CSS pixels. The host measures the canvas on resize.
        let css = host::field("#flow-tags")
            .parse::<u32>()
            .unwrap_or(frame.width);
        if self.tags.last == Some(key) && self.tags.width == css {
            return;
        }
        self.tags.last = Some(key);
        self.tags.width = css;
        let Some(engine) = self
            .models
            .iter()
            .find(|m| m.engine == Some(side) && m.detailed && m.group == Group::Base)
        else {
            return;
        };
        let offset = if self.standalone {
            [0.; 3]
        } else {
            side.install([0.; 3])
        };
        let eye = frame.eye.map(f64::from);
        let origin = sub(eye, offset);
        let width = css as f64;
        let height = frame.height as f64 * width / frame.width.max(1) as f64;
        let small = width < 510.;
        let top = if self.standalone { 6. } else { 60. };
        let bottom = height - if self.standalone { 6. } else { 104. };
        // Keep the anchor dots clear of previously placed labels, including
        // those belonging to a different station in the active flow branch.
        let mut placed = Vec::<[f64; 4]>::with_capacity(2 * flow::STATIONS.len());
        for s in &flow::STATIONS {
            if s.matches(self.flow_lesson.branch) {
                let p = add(s.point(side, self.quad), offset);
                if let Some((x, y)) = project(&frame.projection_view, p) {
                    let (x, y) = (x * width, y * height);
                    placed.push([x - 5., y - 5., x + 5., y + 5.]);
                }
            }
        }
        let reserved = placed.len();
        for j in 0..flow::STATIONS.len() {
            let i = (j + self.station) % flow::STATIONS.len();
            let s = &flow::STATIONS[i];
            let sel = format!("#flow-{i}");
            if !s.matches(self.flow_lesson.branch) || small && placed.len() >= reserved + 5 {
                host::dom(&sel, "hidden", "true");
                continue;
            }
            let p = s.point(side, self.quad);
            let ok = s.visible(side, self.quad, origin, |_, dir, max| {
                let Some(ray) = scene::Ray::new(frame.eye, dir.map(|x| x as f32)) else {
                    return true;
                };
                engine
                    .scene
                    .hit(
                        ray,
                        scene::Query {
                            near: 0.001,
                            far: max as f32,
                            ..Default::default()
                        },
                    )
                    .is_some()
            });
            let mut pose = None;
            if ok {
                let k = flow::label_scale(height / (length(sub(p, origin)) * 0.60), width)
                    .min(if small { 1. } else { 1.16 });
                let (w, h) = (107. * k, 34. * k);
                let anchor = add(p, offset);
                if let Some((ax, ay)) = project(&frame.projection_view, anchor).filter(|&(x, y)| {
                    x > 0. && x < 1. && y > 0. && y < 1. && width > w + 12. && bottom > top + h
                }) {
                    let (u, v) = project(
                        &frame.projection_view,
                        add(anchor, s.label_offset(self.quad)),
                    )
                    .unwrap_or((ax, ay));
                    let (ax, ay) = (ax * width, ay * height);
                    let x = (u * width - 0.5 * w).clamp(6., width - w - 6.);
                    let y0 = (v * height - 0.5 * h).clamp(top, bottom - h);
                    for delta in [0., -1., 1., -2., 2., -3., 3.] {
                        let y = y0 + delta * (h + 8.);
                        let (ex, ey) = (ax.clamp(x, x + w), ay.clamp(y, y + h));
                        if y < top
                            || y + h > bottom
                            || (ax - ex).abs() + (ay - ey).abs() < 10.
                            || placed
                                .iter()
                                .any(|&[l, t, r, b]| x < r && x + w > l && y < b && y + h > t)
                        {
                            continue;
                        }
                        placed.push([x - 6., y - 6., x + w + 6., y + h + 6.]);
                        host::dom(&sel, "lead", &format!("{ax:.1} {ay:.1} {ex:.1} {ey:.1}"));
                        pose = Some((x, y, k));
                        break;
                    }
                }
            }
            host::dom(
                &sel,
                "hidden",
                if pose.is_none() { "true" } else { "false" },
            );
            if let Some((x, y, k)) = pose {
                host::dom(
                    &sel,
                    "style",
                    &format!("left:{x:.1}px;top:{y:.1}px;transform:scale({k:.3})"),
                );
                host::dom(
                    &sel,
                    "aria-pressed",
                    if i == self.station { "true" } else { "false" },
                );
                host::dom(&format!("{sel} strong"), "text", s.name);
                host::dom(
                    &format!("{sel} span"),
                    "text",
                    &s.reading(self.ground).label(),
                );
            }
        }
    }
}
