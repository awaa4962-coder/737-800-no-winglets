//! Procedural artwork, projected onto each half of the atlas independently.
//! The external path files are CC BY-SA 2.0. See assets/liveries/NOTICE.md.
use super::{Bounds, Livery};
use std::{f32::consts::PI, fmt::Write};

pub(super) fn coords(x: f32, y: f32, side: bool, bounds: Bounds) -> (f32, f32) {
    let (low, high) = bounds(x);
    let meridian = ((2. * y - low - high) / (high - low).max(0.1))
        .clamp(-1., 1.)
        .acos();
    (
        (x + 72.) * 4096. / 1552.,
        meridian * 512. / PI + if side { 512. } else { 0. },
    )
}
fn shape(out: &mut String, xy: (f32, f32), wh: (f32, f32), color: &str, svg: (&str, f32, f32)) {
    let (x, y) = xy;
    let (w, h) = wh;
    let (data, dx, dy) = svg;
    let _ = writeln!(
        out,
        "path\t{color}\t{}\t{}\t{}\t{}\t{data}",
        x - w / 2.,
        y - h / 2.,
        w / dx,
        h / dy
    );
}
fn text(out: &mut String, xy: (f32, f32), size: (f32, f32), words: &str, color: &str, font: &str) {
    let (x, y) = xy;
    let (width, em) = size;
    let _ = writeln!(
        out,
        "text\t{color}\t{x}\t{y}\t{width}\t1\t{words}\t{font} {em}px Arial,sans-serif"
    );
}
pub fn body(name: Livery, bounds: Bounds) -> String {
    let mut out = String::with_capacity(23_000);
    for right in [false, true] {
        let sign = if right { -1. } else { 1. };
        let at = |x, y| coords(x, y, right, bounds);
        let width = |distance: f32| distance * 4096. / 1552.;
        let word = |dst: &mut String, x, y, w, h, txt: &str, color: &str, font: &str| {
            let (_, top) = at(x, y + h);
            let (cx, cy) = at(x, y);
            text(dst, (cx, cy), (sign * width(w), cy - top), txt, color, font);
        };
        if name == Livery::Peacock {
            let (title, sub) = if right {
                (
                    (
                        include_str!("../../../assets/liveries/china-r-0.txt"),
                        985.,
                        125.,
                    ),
                    (
                        include_str!("../../../assets/liveries/yunnan-r-0.txt"),
                        621.,
                        120.,
                    ),
                )
            } else {
                (
                    (
                        include_str!("../../../assets/liveries/china-l-0.txt"),
                        577.,
                        71.,
                    ),
                    (
                        include_str!("../../../assets/liveries/yunnan-l-0.txt"),
                        381.,
                        71.,
                    ),
                )
            };
            for (x, y, w, h, svg) in [
                (458., 876., 181., 19., title),
                (933., 877., 116., 18.4, sub),
            ] {
                let height = at(x, y - h * 0.5).1 - at(x, y + h * 0.5).1;
                let (cx, cy) = at(x, y);
                let (path, dx, dy) = svg;
                let sw = sign * width(w);
                // Closed subpixel counters lose a stroke at grazing mips.
                // Expand the source ink by ~0.45 native pixels *per edge*.
                let _ = writeln!(
                    out,
                    "stroke\t#851030\t{}\t{}\t{}\t{}\t{path}\t{}",
                    cx - sw / 2.,
                    cy - height / 2.,
                    sw / dx,
                    height / dy,
                    0.90 * dx / sw.abs()
                );
                shape(
                    &mut out,
                    at(x, y),
                    (sign * width(w), height),
                    "#95193c",
                    svg,
                );
            }
            word(
                &mut out,
                713.,
                868.,
                200.,
                21.,
                "CHINA EASTERN",
                "#21466a",
                "italic bold",
            );
            word(
                &mut out,
                1066.,
                868.,
                79.,
                18.,
                "B-5701",
                "#24323c",
                "italic bold",
            );
            let xc = if right { 76. } else { 85. };
            let (x, y) = at(xc, 851.);
            let sw = width(sign);
            let sh = at(xc, 850.).1 - y;
            let _=writeln!(out,"stroke\t#3b4a61\t{x}\t{y}\t{sw}\t{sh}\tM-6.6 0a6.6 6.8 0 1 1 13.2 0a6.6 6.8 0 1 1 -13.2 0Z\t.32");
            for offset in [-1.6, 0., 1.6] {
                let _=writeln!(out,"stroke\t#3b4a61\t{x}\t{}\t{sw}\t{sh}\tM-4.9 1.5C-2.8 3.1 -2 -1.4 .55 -1.9C2.1 -2.4 3.6 -1.2 4.8 -2.9\t.55",y+offset*sh);
            }
            word(&mut out, xc, 846.4, 8., 1.55, "SKYTEAM", "#303e53", "bold");
        } else if name == Livery::Jinbei {
            word(
                &mut out,
                899.,
                875.,
                359.,
                20.,
                "JAPAN TRANSOCEAN AIR",
                "#222b34",
                "italic 900",
            );
            shape(
                &mut out,
                at(899. + sign * 189., 882.),
                (width(4.8), 11.),
                "#b82545",
                ("M0 1a1 1 0 1 1 2 0a1 1 0 1 1 -2 0", 2., 2.),
            );
            word(
                &mut out, 1242., 873., 59., 13.7, "JA05RK", "#222832", "bold",
            );
            word(
                &mut out,
                1242.,
                834.,
                62.,
                7.2,
                "BOEING 737-800",
                "#27313a",
                "italic bold",
            );
            let x = 1242. - 19.4 * sign;
            let (a, b) = at(x, 862.6);
            let _ = writeln!(
                out,
                "rect\t#178aba\t{}\t{b}\t{}\t{}",
                a - width(9.5),
                width(19.),
                at(x, 855.5).1 - b
            );
            word(
                &mut out,
                x,
                859.4,
                17.,
                2.85,
                "沖縄美ら海",
                "#fafdf5",
                "bold",
            );
            word(
                &mut out, x, 856.65, 15., 2.05, "AQUARIUM", "#fafdf5", "normal",
            );
            word(
                &mut out,
                1242. - 5.7 * sign,
                857.2,
                4.,
                5.5,
                "×",
                "#293c4a",
                "normal",
            );
            shape(
                &mut out,
                at(1242. + sign * 0.3, 859.4),
                (sign * width(7.5), 18.),
                "#bf1636",
                (CRANE, 319., 333.),
            );
            word(
                &mut out,
                1242. + 14.7 * sign,
                856.3,
                18.,
                8.4,
                "JTA",
                "#24303a",
                "italic 900",
            );
        }
        // Skin joints, in the same side elevation datum as the fuselage.
        let mut path = String::new();
        for (a, b, y) in [
            (151., 386., 813.),
            (397., 565., 813.),
            (647., 1159., 813.),
            (229., 740., 877.),
            (740., 1098., 877.),
        ] {
            for i in 0..=24 {
                let (x, y) = at(a + (b - a) * (i as f32 / 24.), y);
                let _ = write!(path, "{}{x:.2} {y:.2}", if i == 0 { "M" } else { "L" });
            }
        }
        for x in [204., 304., 480., 707., 906., 1060., 1140.] {
            for (a, b) in [(766., 830.), (861., 899.)] {
                let (u, v) = at(x, a);
                let y = at(x, b).1;
                let _ = write!(path, "M{u} {v}V{y}");
            }
        }
        let _ = writeln!(out, "stroke\trgba(55,59,61,.20)\t0\t0\t1\t1\t{path}\t.45");
    }
    out
}

const CRANE: &str = include_str!("../../../assets/liveries/jinbei-0.txt");
pub fn fin(name: Livery) -> String {
    let mut out = String::new();
    for right in [false, true] {
        let side = if right { -1. } else { 1. };
        let at = |x: f32, y: f32| {
            (
                (x - 1030.) * 1024. / 450.,
                (1185. - y) * 512. / 302. + if right { 512. } else { 0. },
            )
        };
        if name == Livery::Jinbei {
            shape(
                &mut out,
                at(1348., 995.),
                (side * 107. * 1024. / 450., 107. * 512. / 302.),
                "#bf1636",
                (CRANE, 319., 333.),
            );
            for i in 0..101 {
                let y = 901. + i as f32 * 2.6;
                let (x, y) = at(1296.54 + 137.67 * (y - 898.54) / 263.27 - 2.1, y);
                let _ = writeln!(out, "rect\trgba(67,76,83,.35)\t{x}\t{y}\t.96\t.72");
            }
        } else if name == Livery::Peacock {
            for (path, color) in [
                (
                    include_str!("../../../assets/liveries/peacock-0.txt"),
                    "#c61e36",
                ),
                (
                    include_str!("../../../assets/liveries/peacock-1.txt"),
                    "#14377d",
                ),
            ] {
                shape(
                    &mut out,
                    at(1359., 1049.),
                    (94. * 1024. / 450., 98. * 512. / 302.),
                    color,
                    (path, 281., 298.),
                );
            }
        }
    }
    out
}

/// The native 1024-pixel nacelle chart only has ink between rows 608 and
/// 735. The matching UV chart uses this lossless strip, not a 512px resample.
pub fn fish() -> String {
    let mut out = String::new();
    let body="M0 2 C-1 -10 8 -20 24 -23 Q28 -31 36 -30 L33 -25 Q52 -29 64 -21 Q71 -20 76 -21 Q78 -30 83 -38 Q83 -28 86 -23 Q93 -17 104 -15 Q99 -12 83 -13 L73 -14 Q72 -4 65 1 L71 8 Q64 8 58 6 Q48 14 29 17 Q6 19 0 8 Z";
    for x in [138, 393] {
        let mut draw = |op: &str, col: &str, d: &str| {
            let _ = writeln!(out, "{op}\t{col}\t{x}\t54\t1.55\t-1.45\t{d}\t2.2");
        };
        draw("path", "#ffcb27", body);
        draw("stroke", "#24292a", body);
        draw("clip", "#fff", body);
        for k in [10, 25, 41, 57] {
            draw(
                "path",
                "#24292a",
                &format!(
                    "M{} -32 Q{} -12 {} 13 L{} 22 Q{} -4 {} -26 Z",
                    k - 6,
                    k + 5,
                    k + 22,
                    k + 18,
                    k + 10,
                    k - 11
                ),
            );
        }
        draw("restore", "#fff", "");
        draw(
            "path",
            "#f4a720",
            "M33 2 Q42 -7 49 -6 Q50 0 43 5 Q39 10 34 9 Z",
        );
        draw(
            "path",
            "#fff",
            "M4.8 0a4.2 3.9 0 1 1 8.4 0a4.2 3.9 0 1 1 -8.4 0",
        );
        draw(
            "path",
            "#24292a",
            "M7.3 0a2.7 2.6 0 1 1 5.4 0a2.7 2.6 0 1 1 -5.4 0 M1 8 Q6 11 13 8 Q8 14 2 11 Z",
        );
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_sides_are_upright() {
        let ops = body(Livery::Peacock, |_| (750., 900.));
        let widths: Vec<_> = ops
            .lines()
            .filter(|row| row.contains("B-5701"))
            .map(|row| row.split('\t').nth(4).unwrap().parse::<f32>().unwrap())
            .collect();
        assert_eq!(widths.len(), 2);
        assert_eq!(widths[0], -widths[1]);
        assert!(widths[0] > 0.);
        assert_eq!(fin(Livery::Jinbei).matches(CRANE).count(), 2);
    }
}
