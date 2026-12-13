//! Upper-wing paint and removable skins. Position is measured in inches on
//! the component which carries the paint (including the two Fowler leaves).
//! A mark crossing a hinge is clipped separately on either side of the gap.
use super::*;
use std::f64::consts::{FRAC_PI_2, TAU};

// Logical coordinates of the existing analytic/bitmap sheet, in the strip
// beside the colour swatches. Keep four pixels of gutter for the mip chain.
const RIVETS: Rect = [259., 369., 193., 26.];
const PLUG: Rect = [455., 369., 26., 26.];
const SCREW: Rect = [484., 369., 26., 26.];

pub(super) fn atlas(draw: &mut impl FnMut(usize, usize, usize, usize, u32)) {
    // Lit lip, darker annular counterbore and a recessed drive on large heads.
    let mut head = |cx: i32, cy: i32, r: i32, plug: bool| {
        for x in -r..=r {
            for y in -r..=r {
                let d = (x * x + y * y) as f64 / (r * r) as f64;
                if d > 1. {
                    continue;
                }
                let c = if d > 0.74 {
                    if x - y > 0 {
                        0x465154
                    } else {
                        0x9ca6aa
                    }
                } else if plug {
                    if d < 0.53 {
                        0x354041
                    } else {
                        0x8c979c
                    }
                } else if r > 7 && (x + y).abs() <= 1 && d < 0.43 {
                    0x3d494a
                } else if x > y {
                    0x839093
                } else {
                    0x959fa2
                };
                draw((x + cx) as usize, (y + cy) as usize, 1, 1, c);
            }
        }
    };
    for i in 0..12 {
        head(396 + i * 24, 193, 3, false);
        head(408 + i * 24, 209, 3, false);
    }
    head(702, 201, 15, true);
    head(746, 201, 14, false);
}

fn upper_face(chart: &Chart, f: &Face) -> bool {
    // Exclude the recessed spoiler shelf, rounded hidden flap noses and
    // paint strips already attached by surfaces::outline.
    f.up && f.ids.into_iter().all(|i| {
        let pt = Vertex::read(chart.skin, i);
        if pt.uv[0] < 0. {
            return false;
        }
        let z = (pt.p[2] * chart.s).clamp(60., 675.45);
        let [_, le, te, _, _] = geometry::sample(crate::stations::WING, z).unwrap();
        let c = ((pt.p[0] - le) / (te - le)).clamp(0., 1.);
        let y = station(wing_point(z, c, chart.s, true))[1];
        (pt.p[1] - y).abs() < 0.012
    })
}

fn top<'a>(chart: &Chart<'a>) -> Chart<'a> {
    Chart {
        skin: chart.skin,
        s: chart.s,
        faces: chart
            .faces
            .iter()
            .copied()
            .filter(|f| upper_face(chart, f))
            .collect(),
    }
}

#[derive(Clone, Copy)]
enum Ink {
    Joint,
    Route,
}
struct Painter<'a, 'b> {
    chart: &'b Chart<'a>,
    out: &'b mut Sheet,
    on_control: bool,
}

impl Painter<'_, '_> {
    /// Convex footprint clipped in plan view. Retain interpolated host
    /// positions/normals at *every* edge and internal facet diagonal.
    fn patch(&mut self, pts: &[XY], ink: Ink) {
        let c = self.chart;
        let mut bounds = [
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
        ];
        let mut area = 0.;
        for (&p, &q) in pts.iter().zip(pts.iter().cycle().skip(1)) {
            bounds[0] = bounds[0].min(p[0]);
            bounds[1] = bounds[1].max(p[0]);
            bounds[2] = bounds[2].min(p[1]);
            bounds[3] = bounds[3].max(p[1]);
            area += p[0] * q[1] - p[1] * q[0];
        }
        let orient = area.signum();
        if area.abs() < 1e-7 {
            return;
        }
        let uv = if self.on_control {
            [
                match ink {
                    Ink::Joint => -3.,
                    Ink::Route => -4.,
                },
                0.,
            ]
        } else {
            // Centre sample on a solid chip. No mip-induced gaps at oblique angles.
            [
                match ink {
                    Ink::Joint => 11.,
                    Ink::Route => 131.,
                } / 512.,
                1. - 389. / 512.,
            ]
        };
        for f in &c.faces {
            if f.x[1] < bounds[0]
                || f.x[0] > bounds[1]
                || f.span[1] < bounds[2]
                || f.span[0] > bounds[3]
            {
                continue;
            }
            let mut poly = f.ids.map(|i| Vertex::read(c.skin, i)).to_vec();
            for (&a, &b) in pts.iter().zip(pts.iter().cycle().skip(1)) {
                poly = clip(&poly, |v| {
                    orient
                        * ((v.p[2] * c.s - a[1]) * (b[0] - a[0]) - (v.p[0] - a[0]) * (b[1] - a[1]))
                });
                if poly.len() < 3 {
                    break;
                }
            }
            for pt in &mut poly {
                pt.uv = uv;
                // Fixed wing uses GL polygon offset. The mobile surface has
                // a single material, so keep this film just above the enamel.
                if self.on_control {
                    pt.p[1] += 0.016;
                }
            }
            polygon(&mut self.out.b, &poly, None, 1.);
        }
    }
    fn stroke(&mut self, a: XY, b: XY, w: f64, ink: Ink) {
        let (x, y) = (b[0] - a[0], b[1] - a[1]);
        let t = 0.5 * w / x.hypot(y);
        let side = |[u, v]: XY, d: f64| [u - y * d * t, v + x * d * t];
        self.patch(&[side(a, -1.), side(b, -1.), side(b, 1.), side(a, 1.)], ink);
    }
    fn bolt(&mut self, [x, z]: XY, r: f64) {
        self.patch(
            &std::array::from_fn::<_, 6, _>(|j| {
                let (s, c) = (j as f64 * TAU / 6.).sin_cos();
                [x + c * r, z + s * r]
            }),
            Ink::Joint,
        );
    }
    fn arrow(&mut self, x: f64, z: f64, w: f64) {
        self.stroke([x - w * 0.55, z], [x + w * 0.12, z], w * 0.19, Ink::Route);
        self.patch(
            &[
                [x + w * 0.11, z - w * 0.34],
                [x + w * 0.53, z],
                [x + w * 0.11, z + w * 0.34],
            ],
            Ink::Route,
        );
    }
    fn turn(&mut self, x: f64, z: f64, r: f64) {
        // The exit centres are at stations 589.5 and 627.5 on both sides.
        let start = self.out.b.mesh.indices.len();
        self.stroke([x, 77.5], [x, z - r], 2.95, Ink::Route);
        let arc = |t: usize, u: f64| {
            let (sn, cs) = (t as f64 * FRAC_PI_2 / 15.).sin_cos();
            [x + r - (r + u) * cs, z - r + (r + u) * sn]
        };
        for k in 0..15 {
            self.patch(
                &[
                    arc(k, -1.48),
                    arc(k, 1.48),
                    arc(k + 1, 1.48),
                    arc(k + 1, -1.48),
                ],
                Ink::Route,
            );
        }
        self.patch(
            &[
                [x + r - 0.03, z - 5.15],
                [x + r + 6.37, z],
                [x + r - 0.03, z + 5.15],
            ],
            Ink::Route,
        );
        self.out.mark("exit-arrow", start);
    }
    fn lanes(&mut self) {
        // Two paths turn aft, then continue across the ground spoiler,
        // main inboard flap and its independently moving aft element.
        let start = self.out.b.mesh.indices.len();
        for z in [96., 116.] {
            for (x, w) in [
                (656., 14.),
                (681., 14.),
                (707., 14.),
                (734., 14.),
                (756.8, 12.),
            ] {
                self.arrow(x, z, w);
            }
        }
        self.out.mark("exit-lanes", start);
        if self.on_control {
            self.stroke([685., 127.8], [765., 127.8], 1.32, Ink::Route);
        } else {
            for [a, b] in [
                [[574.6, 76.], [574.6, 116.]],
                [[586.4, 127.8], [640., 127.8]],
                [[640., 127.8], [665., 127.8]],
                [[665., 127.8], [694., 127.8]],
            ] {
                self.chart.rule(self.out, "exit-walkway", a, b, 1.32, 124.);
            }
            let start = self.out.b.mesh.indices.len();
            let arc = |i: usize, r: f64| {
                let (s, c) = (FRAC_PI_2 * i as f64 / 14.).sin_cos();
                [586.4 - r * c, 116. + r * s]
            };
            for i in 0..14 {
                self.patch(
                    &[
                        arc(i, 11.14),
                        arc(i, 12.46),
                        arc(i + 1, 12.46),
                        arc(i + 1, 11.14),
                    ],
                    Ink::Route,
                );
            }
            self.out.mark("exit-bend", start);
            self.turn(589.5, 116., 12.9);
            self.turn(627.5, 96., 8.95);
        }
    }
}

fn fasteners(c: &Chart, out: &mut Sheet, a: XY, b: XY) {
    let u = [b[0] - a[0], b[1] - a[1]];
    let t = 1. / u[0].hypot(u[1]);
    c.print(
        out,
        "flush-fasteners",
        RIVETS,
        true,
        [
            [a[0] + u[0] * 0.5, a[1] + u[1] * 0.5],
            u,
            [-u[1] * t * 2.7, u[0] * t * 2.7],
        ],
    );
}

pub(super) fn fixed(chart: &Chart, out: &mut Sheet) {
    let c = &top(chart);
    Painter {
        chart: c,
        out,
        on_control: false,
    }
    .lanes();
    c.print(
        out,
        "walk",
        [4., 326., 502., 36.],
        true,
        [[639., 124.96], [34., 0.], [0., c.s * 2.55]],
    );
    // The broad rear limit and narrow forward limit converge at the
    // removable plain tip. Panel and fastener lines sit inside the paint.
    let at = |z, f| [c.x(z, f), z];
    for (u, v, width, z0) in [(0.164, 0.181, 0.39, 145.), (0.55, 0.55, 0.87, 152.)] {
        let mut a = z0;
        for b in [
            178., 198., 224., 250., 276., 302., 328., 354., 380., 406., 432., 458., 484., 510.,
            536., 562., 588., 614., 640.,
        ] {
            let pa = at(a, u);
            let pb = at(b, u);
            c.rule(out, "spar-joint", pa, pb, width, 124.);
            // Straight physical strips stop before removable covers and labels.
            let rear = u > 0.3;
            if !rear || (a >= 224. && b <= 354.) || (a >= 380. && b <= 484.) || a >= 510. {
                let delta = if rear { 1.84 } else { 1.55 };
                let row = |z| [c.x(z, v) + delta, z];
                fasteners(c, out, row(a), row(b));
            }
            a = b;
        }
    }
    c.rule(
        out,
        "spar-joint",
        at(640., 0.164),
        at(640., 0.55),
        0.4,
        124.,
    );
    // Butt splices are not a full-span rectangular checkerboard. Keep
    // the removable cover and registration fields uninterrupted.
    for z in [
        149., 192., 217., 261., 314., 354., 412., 457., 502., 562., 608., 650.,
    ] {
        let end = if (285. ..480.).contains(&z) {
            0.27
        } else {
            0.54
        };
        c.rule(out, "rib-joint", at(z, 0.189), at(z, end), 0.075, 4.);
        if end > 0.3 {
            let a = at(z, 0.248)[0];
            let b = at(z, 0.51)[0];
            let n = ((b - a) / 26.).ceil().max(1.) as usize;
            let pos = |j: usize| [a + (b - a) * j as f64 / n as f64, z];
            for j in 0..n {
                fasteners(c, out, pos(j), pos(j + 1));
            }
        }
    }
    for z in [
        154., 183., 209., 244., 278., 313., 349., 384., 419., 454., 489., 524., 559., 594., 623.,
    ] {
        let x = c.x(z, 0.164) + 0.016 * (c.x(z, 1.) - c.x(z, 0.)) + 3.9;
        c.print(
            out,
            "top-plug",
            PLUG,
            true,
            [[x, z], [0., 2.14], [2.14, 0.]],
        );
    }
    for z in [198., 325., 433., 542., 650.] {
        let a = at(z, 0.131);
        let b = at(z, 0.164);
        c.rule(out, "leading-joint", a, b, 0.116, 28.);
        for v in [-0.7, 0.7] {
            c.print(
                out,
                "leading-screw",
                SCREW,
                true,
                [[(a[0] + b[0]) * 0.5, z + v], [0., 0.47], [0.47, 0.]],
            );
        }
    }
    for (z, u, w, h) in [
        (189., 0.70, 9.4, 6.),
        (210., 0.647, 8.8, 6.4),
        (414.6, 0.66, 4., 5.8),
        (590., 0.733, 10.8, 6.4),
        (631., 0.734, 9.6, 6.4),
    ] {
        c.stamp(out, "hinge-cover", PLATE, [z, u, w, h], true);
    }
    // Spar-to-aileron transition, metal fasteners and balance-panel cutout.
    for (a, b) in [
        (421., 450.),
        (450., 477.),
        (477., 504.),
        (504., 532.),
        (532., 554.),
    ] {
        let nose = |z| [810. + (z - 417.) * 48.5 / 139. - 2.2, z];
        c.rule(out, "aileron-balance", nose(a), nose(b), 0.145, 28.);
        for v in [a + 1., b - 1.] {
            c.print(
                out,
                "balance-screw",
                SCREW,
                true,
                [[nose(v)[0] - 0.53, v], [0., 0.55], [0.55, 0.]],
            );
        }
        let mut q = nose(a);
        q[0] -= 3.15;
        c.rule(out, "balance-joint", q, nose(a), 0.1, 4.);
    }
    for [a, b] in [
        [[668., 135.], [674., 157.]],
        [[674., 157.], [685., 156.]],
        [[685., 156.], [680., 134.]],
    ] {
        c.rule(out, "no-step-border", a, b, 0.17, 52.);
    }
}

pub(crate) fn moving(host: &mut Builder, side: f64, id: &str) {
    let chart = top(&Chart::new(&host.mesh, side));
    if chart.faces.is_empty() {
        return;
    }
    let mut out = Sheet::default();
    let mut painter = Painter {
        chart: &chart,
        out: &mut out,
        on_control: true,
    };
    match id {
        "spoiler-0" | "spoiler-1" | "flap-in" | "flap-in-aft" => painter.lanes(),
        _ => (),
    }
    // Each moving assembly carries its own hardware. Use the first and
    // last actual skin vertices at each span station rather than a generic
    // nominal chord, including the knuckle break on the inner slat.
    let mut rows = std::collections::BTreeMap::new();
    for f in &chart.faces {
        for &id in &f.ids {
            let [x, _, z] = Vertex::read(&host.mesh, id).p;
            let z = z * side;
            let row = rows.entry((z * 1000.).round() as i32).or_insert([z, x, x]);
            row[1] = x.min(row[1]);
            row[2] = x.max(row[2]);
        }
    }
    let rows: Vec<_> = rows.into_values().collect();
    let mut length = 0.;
    let mut next = 1.25;
    let mut next_seam = match id {
        "slat" => f64::INFINITY,
        "aileron" => 28.,
        s if s.starts_with("spoiler-") => f64::INFINITY,
        _ => 37.,
    };
    for row in rows.windows(2) {
        let [[z, x0, x1], [w, y0, y1]] = [row[0], row[1]];
        if w - z < 0.01 {
            continue;
        }
        let at = |v: f64, u: f64| {
            let loc = (v - length) / (w - z);
            let nose = x0 + (y0 - x0) * loc;
            let tail = x1 + (y1 - x1) * loc;
            [nose + (tail - nose) * u, z + loc * (w - z)]
        };
        let end = length + w - z;
        if id == "slat" {
            let a = at(length, 0.83);
            let b = at(end, 0.83);
            painter.stroke(a, b, 0.065, Ink::Joint);
        }
        if id == "aileron" && z >= 450. && w <= 542. {
            painter.stroke(at(length, 0.72), at(end, 0.72), 0.118, Ink::Joint);
        }
        while next <= end {
            let row = if id == "slat" { 0.905 } else { 0.072 };
            let a = at(next, row);
            let r = if id.starts_with("spoiler-") {
                0.106
            } else {
                0.089
            };
            painter.bolt(a, r);
            if id.starts_with("flap-") || id == "aileron" {
                painter.bolt(at(next, 0.936), 0.084);
            }
            next += if id == "slat" { 3.45 } else { 2.95 };
        }
        while next_seam <= end {
            painter.stroke(
                at(next_seam, 0.025),
                at(next_seam, 0.976),
                0.069,
                Ink::Joint,
            );
            for u in [0.20, 0.42, 0.64, 0.86] {
                for k in [-1., 1.] {
                    let [x, z] = at(next_seam, u);
                    painter.bolt([x, z + k * 0.43], 0.091);
                }
            }
            next_seam += if id == "aileron" { 27. } else { 38. };
        }
        length = end;
    }
    // Retain the draw material, alpha, batching and original moving node.
    let added = out.b.finish();
    let offset = host.mesh.positions.len() as u32;
    host.mesh.positions.extend(added.positions);
    host.mesh.normals.extend(added.normals);
    host.mesh.uvs.extend(added.uvs);
    host.mesh
        .indices
        .extend(added.indices.into_iter().map(|i| offset + i));
}

#[cfg(test)]
mod tests {
    use super::*;

    // Sample the physical host triangles, not wing_point, to catch paint
    // bridging a hinge, buried in the sheet or floating on a nominal curve.
    fn probe(c: &Chart, x: f64, z: f64) -> Option<f64> {
        for f in &c.faces {
            if x < f.x[0] - 0.0001
                || x > f.x[1] + 0.0001
                || z < f.span[0] - 0.0001
                || z > f.span[1] + 0.0001
            {
                continue;
            }
            let [a, b, d] = f.ids.map(|i| Vertex::read(c.skin, i).p);
            let [u, v] = [sub(b, a), sub(d, a)];
            let (dx, dz) = (x - a[0], z * c.s - a[2]);
            let det = u[0] * v[2] - v[0] * u[2];
            if det.abs() < 1e-10 {
                continue;
            }
            let t = (dx * v[2] - dz * v[0]) / det;
            let w = (dz * u[0] - dx * u[2]) / det;
            if t >= -0.0001 && w >= -0.0001 && t + w <= 1.0001 {
                return Some(a[1] + u[1] * t + v[1] * w);
            }
        }
        None
    }

    #[test]
    fn escape_lanes_are_cut_at_real_hinges_and_move_with_each_leaf() {
        let parts = crate::build(&[]);
        for (s, side) in [(1., "l"), (-1., "r")] {
            let at = |key: &str| {
                parts
                    .iter()
                    .find(|p| p.id == format!("{key}/{side}"))
                    .unwrap()
            };
            let fixed = at("wing-etch");
            let mut route = Chart::new(&fixed.mesh, s);
            route.faces.retain(|f| {
                f.up && f
                    .ids
                    .iter()
                    .all(|&i| fixed.mesh.uvs[i as usize][0] == 131. / 512.)
            });
            for (x, z) in [
                (589.5, 91.),
                (627.5, 84.),
                (656., 96.),
                (656., 116.),
                (681., 96.),
                (681., 116.),
            ] {
                assert!(
                    probe(&route, x, z).is_some(),
                    "fixed route missing at {x},{z}"
                );
            }
            for (key, x) in [
                ("spoiler-0", 707.),
                ("flap-in", 734.),
                ("flap-in-aft", 756.8),
            ] {
                let p = at(key);
                let mut ink = Chart::new(&p.mesh, s);
                let host = top(&ink);
                ink.faces
                    .retain(|f| f.up && f.ids.iter().all(|&i| p.mesh.uvs[i as usize] == [-4., 0.]));
                for z in [96., 116.] {
                    assert!(
                        probe(&route, x, z).is_none(),
                        "duplicate on the spoiler shelf {key}"
                    );
                    let y = probe(&host, x, z).unwrap();
                    let printed = probe(&ink, x, z).unwrap();
                    assert!((printed - y - 0.016).abs() < 0.0001, "{key} {side}");
                    for t in [0., 0.25, 0.5, 0.75, 1.] {
                        let pose = crate::control_pose(&p.id, t, t, 0., 0.);
                        let at = |height| contracts::transform(pose, world([x, height, s * z]));
                        let dist = length(sub(at(printed), at(y))) / contracts::INCH;
                        assert!((dist - 0.016).abs() < 0.0001);
                    }
                }
            }
        }
    }

    #[test]
    fn plugs_splices_and_controls_stay_on_their_own_skin() {
        let parts = crate::build(&[]);
        for (s, hand) in [(1., "l"), (-1., "r")] {
            let at = |key: &str| {
                &parts
                    .iter()
                    .find(|p| p.id == format!("{key}/{hand}"))
                    .unwrap()
                    .mesh
            };
            let host = top(&Chart::new(at("wing"), s));
            let sheet = parts
                .iter()
                .find(|p| p.id == format!("wing-etch/{hand}"))
                .unwrap();
            for (kind, n) in [
                ("top-plug", 15),
                ("leading-screw", 10),
                ("hinge-cover", 5),
                ("exit-bend", 1),
                ("balance-screw", 10),
            ] {
                let mut found = 0;
                for r in sheet.ranges.iter().filter(|r| r.inspect_id == kind) {
                    found += 1;
                    for &i in &sheet.mesh.indices[r.start as usize..(r.start + r.count) as usize] {
                        let [x, y, z] = Vertex::read(&sheet.mesh, i).p;
                        let check = probe(&host, x, s * z).unwrap();
                        assert!((check - y).abs() < 0.0003, "{kind} {x} {z} {check} {y}");
                    }
                }
                assert_eq!(found, n, "{kind} {hand}");
            }
            for key in [
                "slat",
                "flap-in",
                "flap-in-aft",
                "flap-out",
                "flap-out-aft",
                "spoiler-0",
                "spoiler-1",
                "spoiler-2",
                "spoiler-3",
                "spoiler-4",
                "spoiler-5",
                "aileron",
            ] {
                let m = at(key);
                let host = top(&Chart::new(m, s));
                let mut count = 0;
                for (i, uv) in m.uvs.iter().enumerate() {
                    if *uv != [-3., 0.] {
                        continue;
                    }
                    let [x, y, z] = Vertex::read(m, i as u32).p;
                    let h = probe(&host, x, s * z).unwrap();
                    assert!((h + 0.016 - y).abs() < 0.0005, "{key} {x} {z} {h} {y}");
                    count += 1;
                }
                assert!(count > 15, "{key} {hand}");
            }
        }
    }
}
