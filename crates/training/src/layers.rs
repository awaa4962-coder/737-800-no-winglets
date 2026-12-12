//! Camera-dependent HUD. World-space anchors project to the current viewport,
//! with zero proxy objects added to the picking or rendering scenes.
use super::{dom, mark, visible};
use contracts::Mat4;
use std::{f32::consts::PI, fmt::Write};
type P = [f32; 3];
fn world([x, y, z]: P) -> P {
    [(x - 708.5) * 0.0254, (y - 694.75) * 0.0254, z * 0.0254]
}
fn floor(x: f32, z: f32) -> P {
    [x, -10.05 / 614. * (x + 0.0381), z]
}
fn screen(m: &Mat4, p: P) -> Option<(f32, f32)> {
    let dot = |i: usize| m[i] * p[0] + m[i + 4] * p[1] + m[i + 8] * p[2] + m[i + 12];
    let w = dot(3);
    if w < 0.01 || dot(2).abs() > w {
        return None;
    }
    Some((0.5 + 0.5 * dot(0) / w, 0.5 - 0.5 * dot(1) / w))
}
struct Stroke {
    layer: u8,
    tint: usize,
    points: Vec<P>,
    closed: bool,
}
struct Tag {
    layer: u8,
    p: P,
    zh: &'static str,
    en: &'static str,
}
#[derive(Default)]
pub struct Map {
    mask: u8,
    strokes: Vec<Stroke>,
    tags: Vec<Tag>,
    view: Option<(Mat4, u32, u32)>,
}
impl Map {
    pub fn invalidate(&mut self) {
        self.view = None;
    }
    pub fn toggle(&mut self, n: usize) {
        if self.tags.is_empty() {
            self.init();
        }
        self.mask ^= 1 << n;
        self.invalidate();
        visible("#course-map", self.mask != 0);
        visible("#overlay-note", self.mask != 0);
        mark(
            &format!("[data-action='208'][data-value='{n}']"),
            self.mask & (1 << n) != 0,
        )
    }
    fn polygon(&mut self, tint: usize, pts: Vec<[f32; 2]>) {
        self.strokes.push(Stroke {
            layer: 1,
            tint,
            points: pts.into_iter().map(|[x, z]| floor(x, z)).collect(),
            closed: true,
        });
    }
    fn contour(&mut self, points: Vec<P>, closed: bool) {
        self.strokes.push(Stroke {
            layer: 2,
            tint: 3,
            points,
            closed,
        })
    }
    fn init(&mut self) {
        // Retain the original planning chart conventions: jet contour distance
        // is measured aft of the airframe, not aft of the nozzle.
        let lip = (458. - 708.5) * 0.0254;
        let exit = (609.3 - 708.5) * 0.0254;
        for sign in [-1., 1.] {
            let z = 191.5 * 0.0254 * sign;
            let mut arc: Vec<_> = (0..=48)
                .map(|i| {
                    let a = PI * (0.5 + i as f32 / 48.);
                    [lip + 3.1 * a.cos(), z + 3.1 * a.sin()]
                })
                .collect();
            arc.extend([
                [lip + 1.2, z - 3.1],
                [lip + 1.2, z - 1.02],
                [lip, z - 1.02],
                [lip, z + 1.02],
                [lip + 1.2, z + 1.02],
                [lip + 1.2, z + 3.1],
            ]);
            self.polygon(0, arc);
            let width = [
                (exit, 0.49),
                (exit + 2., 1.42),
                (18.55, 1.12),
                (21.55, 1.09),
                (24.65, 1.01),
                (27.75, 0.91),
                (30.75, 0.7),
                (33.75, 0.4),
                (35.25, 0.05),
            ];
            self.polygon(
                1,
                width
                    .iter()
                    .map(|&(x, w)| [x, z + w])
                    .chain(width.iter().rev().map(|&(x, w)| [x, z - w]))
                    .collect(),
            );
            self.polygon(
                1,
                vec![
                    [0.05, sign * 2.],
                    [3.38, sign * 13.5],
                    [4.5, sign * 13.1],
                    [1.55, sign * 2.],
                ],
            );
            self.polygon(
                1,
                vec![
                    [exit - 0.8, z - 1.32],
                    [exit + 0.1, z - 1.32],
                    [exit + 0.1, z + 1.32],
                    [exit - 0.8, z + 1.32],
                ],
            );
            let wing = [
                [60., 498., 766., 804.],
                [180., 587.6, 765.9, 810.7],
                [198., 593.5, 766., 812.1],
                [390., 696.3, 818.2, 828.1],
                [540., 776.8, 866.6, 841.4],
                [660., 841.2, 906.3, 851.8],
                [672., 889.3, 913.9, 851.2],
                [675.45, 911., 913.1, 849.8],
            ];
            self.contour(
                wing.iter()
                    .map(|w| world([w[1], w[3] + 1.8, sign * w[0]]))
                    .chain(
                        wing.iter()
                            .rev()
                            .map(|w| world([w[2], w[3] + 1.8, sign * w[0]])),
                    )
                    .collect(),
                true,
            );
        }
        self.polygon(
            1,
            vec![[18.4, -0.27], [24.5, -1.65], [24.5, 1.65], [18.4, 0.27]],
        );
        let nose = world([-67.998, 0., 0.])[0];
        let mut beam = vec![[nose, 0.]];
        beam.extend((0..=36).map(|i| {
            let a = (-40. + 80. * i as f32 / 36.).to_radians();
            [nose - 5.5 * a.cos(), 5.5 * a.sin()]
        }));
        self.polygon(2, beam);
        for (x, z, zh, en) in [
            (-9.55, -5.3, "慢车吸入 · 3.1 m", "Idle intake · 10 ft"),
            (24.35, -5., "慢车等速线 · 56 km/h", "Idle contour · 35 mph"),
            (2.8, 9.6, "舵面 / 反推行程示意", "Control travel"),
            (21.18, 1.2, "APU 热流方向示意", "APU plume"),
            (nose - 3.25, 0.12, "雷达波束示意", "Radar beam"),
        ] {
            self.tags.push(Tag {
                layer: 1,
                p: floor(x, z),
                zh,
                en,
            })
        }
        for (p, zh, en) in [
            ([-10.8, 2.3, -1.45], "100 · 下机身", "100 · Lower fuselage"),
            ([-5.7, 5.38, 0.2], "200 · 上机身", "200 · Upper fuselage"),
            ([14.9, 6.6, 0.1], "300 · 尾段", "300 · Empennage"),
            ([-5.5, 2.5, -4.91], "400 · 动力装置", "400 · Powerplants"),
            ([1.37, 3.3, 11.6], "500 · 左翼", "500 · Left wing"),
            ([1.37, 3.3, -11.6], "600 · 右翼", "600 · Right wing"),
            ([0., 0.8, 3.], "700 · 起落架", "700 · Landing gear"),
            ([-15.45, 3.94, 1.68], "800 · 舱门", "800 · Doors"),
        ] {
            self.tags.push(Tag {
                layer: 2,
                p,
                zh,
                en,
            })
        }
        // Restrict inch stations to the region before fuselage plugs.
        let station = |s: f32, y: f32| world([-67.998 + s - 130., y, 87.]);
        self.contour(vec![station(130., 790.), station(360., 790.)], false);
        for i in 13..=36 {
            let x = (i * 10) as f32;
            self.contour(
                vec![
                    station(x, 790.),
                    station(x, if i % 5 == 0 { 800. } else { 795. }),
                ],
                false,
            )
        }
        for (s, name) in [
            (130., "STA 130"),
            (178., "STA 178"),
            (259.5, "STA 259.5"),
            (360., "STA 360"),
        ] {
            self.tags.push(Tag {
                layer: 2,
                p: station(s, 790.),
                zh: name,
                en: name,
            });
        }
        for (p, zh, en) in [
            ([34., 795., -38.], "外接电源", "External power"),
            ([548., 750., -36.], "高压气源", "Pneumatic air"),
            ([595., 745., 0.], "预调空气", "PCA"),
            ([687., 807., -303.], "压力加油", "Pressure refueling"),
            ([1133., 769., -13.], "饮用水", "Potable water"),
            ([1068., 764., 28.], "真空污水", "Vacuum lavatory"),
            ([663., 786., 125.], "左翼主顶升点", "LH jack"),
            ([663., 786., -125.], "右翼主顶升点", "RH jack"),
            ([1265., 799., 0.], "顶升点 C", "Aft jack C"),
        ] {
            self.tags.push(Tag {
                layer: 4,
                p: world(p),
                zh,
                en,
            })
        }
    }
    pub fn project(&mut self, m: &Mat4, eye: P, w: u32, h: u32, lang: usize) {
        if self.mask == 0 || w == 0 || h == 0 || self.view == Some((*m, w, h)) {
            return;
        }
        self.view = Some((*m, w, h));
        let mut paths: [String; 5] = Default::default();
        for s in &self.strokes {
            if self.mask & s.layer == 0 {
                continue;
            }
            let path = &mut paths[s.tint];
            let start = path.len();
            for (j, &v) in s.points.iter().enumerate() {
                let Some((x, y)) = screen(m, v) else {
                    path.truncate(start);
                    break;
                };
                let _ = write!(
                    path,
                    "{}{:.1} {:.1}",
                    if j == 0 { "M" } else { "L" },
                    x * 1000.,
                    y * 1000.
                );
            }
            if s.closed && path.len() > start {
                path.push('Z')
            }
        }
        let mut blocks: Vec<(f32, f32, f32)> = vec![];
        let (w, h) = (w as f32, h as f32);
        for (n, t) in self.tags.iter().enumerate() {
            let id = format!("#course-tag-{n}");
            let distance = (t.p[0] - eye[0])
                .hypot(t.p[1] - eye[1])
                .hypot(t.p[2] - eye[2]);
            let at = screen(m, t.p).filter(|&(x, y)| {
                self.mask & t.layer != 0
                    && (0.0..=1.).contains(&x)
                    && (0.0..=1.).contains(&y)
                    && (t.layer != 4 || distance > 3.5)
            });
            let Some((x, y)) = at else {
                visible(&id, false);
                continue;
            };
            let label = if lang == 2 { t.en } else { t.zh };
            let width = (12.
                + label
                    .chars()
                    .map(|c| if c.is_ascii() { 7. } else { 12. })
                    .sum::<f32>())
                / w;
            let left = x.clamp((width * 0.5).min(0.49), 1. - (width * 0.5).min(0.49));
            let Some(top) = [-1., 1., -2., 2., -3., 3., -4., 4.]
                .iter()
                .map(|k| y + k * 28. / h)
                .find(|cy| {
                    (0.05..0.94).contains(cy)
                        && blocks.iter().all(|(px, py, pw)| {
                            (*px - left).abs() > (pw + width) * 0.51 || (*py - cy).abs() * h > 26.
                        })
                })
            else {
                visible(&id, false);
                continue;
            };
            blocks.push((left, top, width));
            let _ = write!(
                paths[4],
                "M{:.1} {:.1}L{:.1} {:.1}",
                x * 1000.,
                y * 1000.,
                left * 1000.,
                top * 1000.
            );
            let fade = if t.layer == 4 {
                ((distance - 3.5) / 0.8).clamp(0., 1.)
            } else {
                1.
            };
            dom(
                &id,
                "style",
                &format!(
                    "left:{:.3}%;top:{:.3}%;opacity:{fade:.2}",
                    left * 100.,
                    top * 100.
                ),
            );
            dom(&id, "text", label);
            visible(&id, true)
        }
        for (id, d) in ["red", "gold", "purple", "blue", "teal"]
            .into_iter()
            .zip(paths)
        {
            dom(&format!("#layer-{id}"), "d", &d)
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn labels_and_fade() {
        let mut m = Map::default();
        m.toggle(2);
        assert_eq!(m.tags.len(), 26);
        assert_eq!(m.mask, 4);
        m.toggle(0);
        m.toggle(1);
        assert_eq!(m.mask, 7);
        m.project(&contracts::IDENTITY, [0.; 3], 390, 850, 0);
        m.toggle(2);
        assert_eq!(m.mask, 3);
    }
}
