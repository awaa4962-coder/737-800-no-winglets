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
pub fn nose_number(name: Livery) -> String {
    let mut out = String::new();
    for (row, x) in [(0, 325), (96, 52)] {
        let _ = writeln!(out, "rect\t#8b1c2c\t{x}\t{}\t6\t94", row + 1);
        let (number, width) = if name == Livery::Peacock {
            ("5701", 114.)
        } else {
            ("05", 57.)
        };
        text(
            &mut out,
            (192., (row + 68) as f32),
            (width, 51.),
            number,
            "#202329",
            "500",
        );
    }
    out
}

pub fn tire(nose: bool) -> String {
    let mut out = String::from("rect\t#26272a\t0\t0\t1024\t256\n");
    let (size, w) = if nose {
        ("27 × 7.75 – 15", 141)
    } else {
        ("H44.5 × 16.5 – 21", 177)
    };
    // The opposite sidewall is rotated by 180°, not reflected.
    for (y, s) in [(32, -1), (224, 1)] {
        let _ = writeln!(
            out,
            "text\t#4f5152\t512\t{}\t{}\t{s}\t{size}\t600 21px Arial,sans-serif",
            y + 7 * s,
            s * w
        );
        for k in [-24, 21] {
            let _ = writeln!(out, "rect\t#393a3c\t0\t{}\t1024\t{}", y + k * s, 2 * s);
        }
    }
    out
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
        // Mark the metal, including the unbranded skin. Project every edge
        // through the same station profile as the bitmap and its zoom tiles.
        let ink = match name {
            Livery::Jinbei => "#e2eef2",
            Livery::Peacock => "#b6788e",
            Livery::Plain => "#60595b",
        };
        let red = if name == Livery::Jinbei {
            "#e6e6d7"
        } else {
            "#963f43"
        };
        let grey = "rgba(53,62,67,.55)";
        let stroke = |out: &mut String, points: &[(f32, f32)], color: &str, weight: f32| {
            let _ = write!(out, "stroke\t{color}\t0\t0\t1\t1\t");
            for (i, &(x, y)) in points.iter().enumerate() {
                let (a, b) = at(x, y);
                let _ = write!(out, "{}{a:.2} {b:.2}", if i == 0 { "M" } else { "L" });
            }
            let _ = writeln!(out, "\t{}", width(weight));
        };
        let ring =
            |out: &mut String, x: f32, y: f32, w: f32, h: f32, r: f32, c: &str, weight: f32| {
                let mut points = Vec::with_capacity(33);
                for (sq, dx, dy) in [(0, 1., 1.), (1, -1., 1.), (2, -1., -1.), (3, 1., -1.)] {
                    let xx = x + dx * (w * 0.5 - r);
                    let yy = y + dy * (h * 0.5 - r);
                    // A straight station line can be curved in the unrolled chart.
                    for i in 0..=4 {
                        let a = (sq * 4 + i) as f32 * PI / 8.;
                        points.push((xx + r * a.cos(), yy + r * a.sin()));
                    }
                    for i in 1..4 {
                        let v = 1. - i as f32 * 0.5;
                        points.push(if sq % 2 == 0 {
                            (x + dx * (w * 0.5 - r) * v, y + dy * h * 0.5)
                        } else {
                            (x + dx * w * 0.5, y + dy * (h * 0.5 - r) * v)
                        });
                    }
                }
                points.push(points[0]);
                stroke(out, &points, c, weight);
            };
        for (x, y, wx, hy) in [
            (214., 819., 28., 11.),
            (70., 790., 5.75, 6.25),
            (94., 779., 4.75, 4.1),
            (1167.2, 791., 2.55, 2.05),
        ] {
            if !right && (x == 94. || x > 1000.) {
                continue;
            }
            for dx in [-1., 1.] {
                for dy in [-1., 1.] {
                    let color = if x != 214. {
                        red
                    } else if name == Livery::Jinbei {
                        "#c2deea"
                    } else if dx > 0. && name == Livery::Peacock {
                        "#dfbacb"
                    } else {
                        "#87494b"
                    };
                    let (a, b) = (x + wx * dx, y + hy * dy);
                    let k = if x == 214. { 3. } else { 1.2 };
                    stroke(
                        &mut out,
                        &[(a, b - k * dy), (a, b), (a - k * dx, b)],
                        color,
                        if x == 214. { 0.45 } else { 0.23 },
                    );
                }
            }
        }
        word(
            &mut out,
            223.4,
            819.8,
            7.,
            0.86,
            "STATIC PORTS",
            ink,
            "bold",
        );
        word(
            &mut out,
            223.4,
            818.59,
            9.,
            0.52,
            "DO NOT PLUG OR DEFORM HOLES",
            ink,
            "bold",
        );
        for (x, y, d) in [(208.65, 818.9, 11.), (70., 790., 6.25)] {
            word(
                &mut out,
                x,
                y + d + 0.45,
                7.2,
                0.95,
                "DO NOT PAINT",
                red,
                "bold",
            );
            word(
                &mut out,
                x,
                y - d - 1.05,
                5.8,
                0.88,
                "KEEP CLEAN",
                red,
                "bold",
            );
        }
        word(&mut out, -27.8, 819.2, 4.8, 0.86, "NO PAINT", grey, "bold");
        if right {
            let (a, b) = at(94., 779.);
            let _ = writeln!(
                out,
                "path\t#398943\t{a}\t{b}\t{}\t{}\tM-1 0a1 1 0 1 1 2 0a1 1 0 1 1 -2 0Z",
                width(1.115),
                at(94., 777.885).1 - b
            );
            word(&mut out, 94., 784.2, 4.5, 1.05, "OXYGEN", grey, "bold");
            word(
                &mut out,
                49.,
                786.4,
                7.7,
                0.75,
                "GROUND INTERPHONE",
                grey,
                "bold",
            );
            ring(&mut out, 49., 790., 5.3, 4.5, 0.68, grey, 0.18);
            word(
                &mut out,
                34.,
                789.,
                7.9,
                0.78,
                "EXTERNAL POWER",
                red,
                "bold",
            );
            ring(&mut out, 1153.5, 795.1, 9.8, 5.8, 1.15, grey, 0.21);
            word(
                &mut out,
                1153.5,
                799.15,
                9.,
                0.55,
                "NEGATIVE PRESSURE RELIEF",
                grey,
                "bold",
            );
            ring(&mut out, 1185., 790., 15.64, 8.7, 1.05, "#ad4943", 0.7);
            word(
                &mut out, 1185., 794.18, 3.4, 0.65, "DANGER", "#fff9dc", "bold",
            );
            for (x, y, h) in [(1184., 798.8, 2.9), (1186., 783.1, 1.4)] {
                word(
                    &mut out,
                    x,
                    y + h * 0.72,
                    7.5,
                    0.64,
                    "SAFETY RELIEF VALVE",
                    grey,
                    "bold",
                );
                word(
                    &mut out,
                    x,
                    y - h * 0.83,
                    4.2,
                    0.57,
                    "STATIC PORT",
                    grey,
                    "bold",
                );
                word(
                    &mut out,
                    x,
                    y - h * 0.83 - 0.73,
                    8.,
                    0.53,
                    "DO NOT PLUG OR OBSTRUCT",
                    grey,
                    "bold",
                );
            }
        } else {
            let rail = |t: f32| (68. + 11. * t - 3. * t * t, 884. - 88. * t);
            for i in 0..18 {
                stroke(
                    &mut out,
                    &[rail(i as f32 / 18.), rail((i + 1) as f32 / 18.)],
                    if i % 2 == 0 { "#a83c45" } else { "#eeeae2" },
                    0.78,
                );
            }
            for (i, b) in "AIRBRIDGE".as_bytes().iter().enumerate() {
                let (x, y) = rail(0.2 + i as f32 * 0.067);
                word(
                    &mut out,
                    x - 2.25,
                    y,
                    1.5,
                    2.15,
                    &(*b as char).to_string(),
                    "#a83c45",
                    "bold",
                );
            }
            ring(&mut out, 285., 769.5, 12.4, 5.3, 1., grey, 0.17);
        }
        // Window plugs retain the underlying livery, unlike a glazed pane.
        for x in [154., 172.] {
            if x == 172. || right {
                ring(&mut out, x, 846.08, 10.08, 14.06, 3.39, "#b5b8b8", 0.14);
            }
        }
        // One source of truth for the door skin, opening, placards and jamb.
        for (id, s, x, y, w, h) in contracts::DOORS {
            if right != (s < 0.) {
                continue;
            }
            let (x, y, w, h) = (x as f32, y as f32, w as f32, h as f32);
            let cargo = id.starts_with("cargo");
            let exit = id.starts_with("exit");
            let offset = if cargo {
                0.1
            } else if exit {
                1.54
            } else {
                0.85
            };
            for (color, thickness) in [
                ("rgba(241,241,235,.90)", if cargo { 0.69 } else { 1.75 }),
                ("#485059", if cargo { 0.33 } else { 0.89 }),
            ] {
                ring(
                    &mut out,
                    x,
                    y + h * 0.5,
                    w + 2. * offset,
                    h + 2. * offset,
                    if cargo { 3.1 } else { 4. + offset },
                    color,
                    thickness,
                );
            }
            if exit {
                ring(&mut out, x, y + h - 3.655, 6.7, 3.25, 0.66, grey, 0.16);
                word(
                    &mut out,
                    x,
                    y + h - 3.28,
                    5.65,
                    0.58,
                    "EMERGENCY EXIT",
                    red,
                    "bold",
                );
                word(&mut out, x, y + h - 4.13, 1.9, 0.58, "PUSH", red, "bold");
            } else {
                if !cargo {
                    let (left, top) = at(x - w * 0.5, y - 0.28);
                    let _ = writeln!(
                        out,
                        "path\t#888782\t{left}\t{top}\t{}\t{}\tM0 0H{w}l-1.9 1.45H1.9Z",
                        width(1.),
                        at(x, y - 1.28).1 - top
                    );
                    let py = y + h * 0.815;
                    word(&mut out, x, py, 7.5, 1.1, "EMERGENCY", red, "bold");
                    word(&mut out, x, py - 1.25, 3., 1.1, "EXIT", red, "bold");
                    for dy in [0.29, 0.64] {
                        ring(
                            &mut out,
                            x - w * 0.5 + w * 0.155 - 2.7,
                            y + h * (1. - dy),
                            w * 0.31,
                            1.38,
                            0.27,
                            grey,
                            0.13,
                        );
                    }
                }
                let py = y + h * if cargo { 0.49 } else { 0.54 };
                word(&mut out, x, py - 4.8, 2.7, 0.83, "OPEN", red, "bold");
                let a = x - sign * 5.6;
                stroke(
                    &mut out,
                    &[
                        (x - sign * 3., py + 2.6),
                        (a + sign, py + 2.45),
                        (a, py + 1.85),
                        (a + sign * 0.5, py + 1.95),
                    ],
                    red,
                    0.19,
                );
            }
        }
        for (x, y, w, h) in [
            (508., 773., 21., 9.),
            (538., 773., 28., 9.),
            (558., 782., 11., 8.),
            (624., 767., 23., 9.),
            (655., 767., 28., 9.),
            (682., 767., 19., 9.),
            (815., 774., 28., 11.),
            (847., 776., 24., 11.),
            (450., 766.5, 24., 6.2),
            (1292., 828., 26., 9.),
            (1335., 835., 27., 10.),
            (1372., 843., 18., 7.),
        ] {
            ring(&mut out, x, y, w, h, 1.1, grey, 0.15);
        }
        word(&mut out, 1273.7, 885.5, 9.8, 1.5, "STAB TRIM", grey, "bold");
        for (i, (x, y)) in [
            (1286.69, 879.19),
            (1287.09, 877.94),
            (1287.48, 876.70),
            (1287.85, 875.47),
            (1288.20, 874.25),
            (1288.54, 873.04),
            (1288.88, 871.83),
            (1289.20, 870.62),
            (1289.52, 869.42),
            (1289.84, 868.23),
            (1290.14, 867.03),
            (1290.45, 865.84),
            (1290.75, 864.65),
            (1291.05, 863.46),
            (1291.35, 862.27),
        ]
        .into_iter()
        .enumerate()
        {
            let degree = i as i32 - 4;
            let w = if i % 2 == 0 { 2.6 } else { 1.4 };
            stroke(
                &mut out,
                &[(x - 7.8 - w, y), (x - 7.8, y)],
                if (0..=5).contains(&degree) {
                    "#277c4e"
                } else {
                    grey
                },
                0.52,
            );
            if matches!(degree, -4 | 0 | 5 | 10) {
                word(
                    &mut out,
                    x - 12.7,
                    y - 0.44,
                    1.8,
                    1.15,
                    &degree.to_string(),
                    grey,
                    "bold",
                );
            }
        }
        // Map the service chart from X/Z to the same arc coordinates as
        // the lower skin. Clip at the keel so the two halves of GROUND AIR
        // cannot overwrite the opposite crown row or mirror one another.
        let belly = |x: f32, z: f32| {
            let p = airframe::belly(x as f64, z as f64);
            (x, contracts::station(p)[1] as f32)
        };
        let page = if right { 512 } else { 0 };
        let _ = writeln!(out, "clip\t#fff\t0\t{page}\t1\t1\tM0 0H4096V512H0Z");
        for (a, b, z) in [(497., 674., 53.), (557., 661., 13.8)] {
            let pts: Vec<_> = (0..=20)
                .map(|i| belly(a + (b - a) * i as f32 / 20., z))
                .collect();
            stroke(&mut out, &pts, grey, 0.19);
        }
        for x in [508., 557., 661.] {
            stroke(&mut out, &[belly(x, 0.), belly(x, 56.)], grey, 0.17);
            let _ = write!(out, "path\t{grey}\t0\t0\t1\t1\t");
            for i in 0..12 {
                let (u, v) = belly(x + 1.12, 53. - i as f32 * 4.5);
                let (a, b) = at(u, v);
                let _ = write!(
                    out,
                    "M{a:.2} {b:.2}m-.42 0a.42 .42 0 1 0 .84 0a.42 .42 0 1 0 -.84 0Z"
                );
            }
            out.push('\n');
        }
        for (x, z, w, h, label) in [
            (595., 0., 18., 13., "GROUND AIR"),
            (548., -36., 15.2, 8.1, "PNEUMATIC"),
            (1133., -13., 12.5, 8.8, "POTABLE WATER"),
            (1068., 28., 21., 12., "LAVATORY SERVICE"),
        ] {
            if z != 0. && right != (z < 0.) {
                continue;
            }
            let (u, v) = belly(x, z);
            let (a, b) = at(u, v);
            let up = if z < 0. && x > 700. { -1. } else { 1. };
            let em = (b - at(x, belly(x, z.abs() + h * 0.19).1).1).abs();
            let _ = writeln!(
                out,
                "text\t#45484c\t{a}\t{}\t{}\t{}\t{label}\tbold {em}px Arial,sans-serif",
                b + 0.35 * em * sign * up,
                width(w * 0.72) * up,
                sign * up
            );
        }
        out.push_str("restore\t#fff\t0\t0\t1\t1\n");
        // Skin joints, in the same side elevation datum as the fuselage.
        let mut path = String::new();
        let mut rivets = String::new();
        for (a, b, y) in [
            (151., 386., 813.),
            (397., 565., 813.),
            (647., 1159., 813.),
            (229., 740., 877.),
            (740., 1098., 877.),
        ] {
            for i in 0..=24 {
                let (x, y) = at(a + (b - a) * (i as f32 / 24.), y);
                let cmd = if i == 0 { "M" } else { "L" };
                let _ = write!(path, "{cmd}{x:.2} {y:.2}");
                let _ = write!(rivets, "{cmd}{x:.2} {:.2}", y - 2.);
            }
        }
        let other_row = rivets.clone();
        for x in [204., 304., 480., 707., 906., 1060., 1140.] {
            for (a, b) in [(766., 830.), (861., 899.)] {
                let (u, v) = at(x, a);
                let y = at(x, b).1;
                let _ = write!(path, "M{u} {v}V{y}");
                let _ = write!(rivets, "M{} {v}V{y}M{} {v}V{y}", u - 2., u + 2.);
            }
        }
        let _ = writeln!(out, "stroke\trgba(55,59,61,.20)\t0\t0\t1\t1\t{path}\t.45");
        // A dash pattern with round caps gives a row of countersunk fasteners
        // with no per-rivet allocations, including during detail-tile redraw.
        let _ = writeln!(out, "fasteners\trgba(66,70,73,.39)\t0\t0\t1\t1\t{rivets}\t.44\nfasteners\trgba(66,70,73,.39)\t0\t4\t1\t1\t{other_row}\t.44");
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

pub fn wing_mark() -> String {
    // Two 1536×256 charts. The old vector title belongs on the fuselage;
    // use the original block lettering and dimensions on the wings.
    let mut ink = String::from("transparent\n");
    for (y, line) in [(135, "B-5701"), (391, "中国东方航空")] {
        let _ = writeln!(ink, "label\t#28323b\t768\t{y}\t1\t1\t{line}\t600 202px \"Microsoft YaHei\", \"Noto Sans CJK SC\", sans-serif");
    }
    ink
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
    fn maintenance_stencils_survive_plain_and_livery_changes() {
        for livery in [Livery::Plain, Livery::Peacock, Livery::Jinbei] {
            let ops = body(livery, |_| (738., 910.));
            assert!(!ops.contains("NaN"));
            for (label, n) in [
                ("STATIC PORTS", 2),
                ("PUSH", 4),
                ("EMERGENCY EXIT", 4),
                ("OPEN", 6),
                ("EXTERNAL POWER", 1),
                ("GROUND AIR", 2),
                ("LAVATORY SERVICE", 1),
                ("PNEUMATIC", 1),
                ("POTABLE WATER", 1),
                ("OXYGEN", 1),
                ("STAB TRIM", 2),
            ] {
                assert_eq!(ops.matches(&format!("\t{label}\t")).count(), n);
            }
            assert_eq!(ops.matches("fasteners\t").count(), 4);
            assert_eq!(ops.contains("B-5701"), livery == Livery::Peacock);
        }
        assert_eq!(nose_number(Livery::Peacock).matches("\t5701\t").count(), 2);
        assert_eq!(nose_number(Livery::Jinbei).matches("\t05\t").count(), 2);
        for nose in [true, false] {
            let chart = tire(nose);
            let orientations: Vec<_> = chart
                .lines()
                .filter(|l| l.starts_with("text\t"))
                .map(|l| {
                    let f: Vec<_> = l.split('\t').collect();
                    (f[4].starts_with('-'), f[5].starts_with('-'))
                })
                .collect();
            assert_eq!(orientations, [(true, true), (false, false)]);
        }
    }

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
