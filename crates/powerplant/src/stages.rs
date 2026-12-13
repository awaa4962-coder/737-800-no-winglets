use super::*;

const CORE: [[f64; 2]; 12] = [
    [505.6, 0.514],
    [508.5, 0.539],
    [519.7, 0.557],
    [532.7, 0.531],
    [545.8, 0.494],
    [566.2, 0.439],
    [573.9, 0.461],
    [586.5, 0.488],
    [594.8, 0.478],
    [605.4, 0.520],
    [608.8, 0.534],
    [611.5, 0.540],
];
fn case_radius(x: f64) -> f64 {
    sample(&CORE, cad_x(x)).unwrap()[1]
}
fn hub_x(r: f64) -> f64 {
    let hub = [
        [0., 486.3],
        [3.4, 486.4],
        [5.85, 486.65],
        [6.2, 486.9],
        [7.7, 488.5],
        [8.8, 492.7],
        [9.4, 496.8],
    ];
    study_x(sample(&hub, r).unwrap()[1])
}
// Connect the pressure and suction surfaces using matching chord stations.
// A fan around the centre can protrude through a strongly cambered blade.
fn tip_cap(b: &mut Builder, rim: usize, cols: usize, outward: bool) {
    let point = |i: usize| b.mesh.positions[i].map(f64::from);
    let ends: Vec<_> = (0..=cols / 2)
        .map(|j| [point(rim + j), point(rim + cols - j)])
        .collect();
    let mut emit = |a, p, q| {
        let n = cross(sub(p, a), sub(q, a));
        if dot(n, n) < 1e-24 {
            return;
        }
        if (n[1] * a[1] + n[2] * a[2] > 0.) == outward {
            b.triangle(a, p, q);
        } else {
            b.triangle(a, q, p);
        }
    };
    for pair in ends.windows(2) {
        let [[a, b], [c, d]] = [pair[0], pair[1]];
        emit(a, b, c);
        emit(b, d, c);
    }
}
fn spiral() -> Builder {
    let curves = [
        [197., 242., 219., 272., 248., 278.],
        [277., 283., 296., 261., 294., 237.],
        [293., 217., 276., 203., 271., 216.],
        [267., 224., 273., 230., 279., 227.],
        [293., 220., 294., 242., 278., 247.],
        [254., 253., 239., 231., 247., 209.],
        [258., 179., 294., 196., 300., 225.],
        [309., 258., 287., 298., 247., 298.],
        [198., 299., 170., 254., 158., 199.],
    ];
    let point = |x: f64, y: f64| {
        [
            0.,
            (237. - y) * 6.1 / 135. * INCH,
            (x - 206.) * 6.1 / 120. * INCH,
        ]
    };
    let mut rim = vec![point(158., 199.), point(185., 207.)];
    for [bx, by, cx, cy, dx, dy] in curves {
        let a = *rim.last().unwrap();
        let b = point(bx, by);
        let c = point(cx, cy);
        let d = point(dx, dy);
        for i in 1..=12 {
            let t = i as f64 / 12.;
            let ab = lerp(a, b, t);
            let bc = lerp(b, c, t);
            let cd = lerp(c, d, t);
            rim.push(lerp(lerp(ab, bc, t), lerp(bc, cd, t), t));
        }
    }
    let mut ink = Builder::new();
    ink.polygon(&rim, &[])
        .expect("spinner paint is a simple closed path");
    if ink.mesh.normals[0][0] > 0. {
        for tri in ink.mesh.indices.as_chunks_mut::<3>().0 {
            tri.swap(1, 2)
        }
    }
    for (p, n) in ink.mesh.positions.iter_mut().zip(&mut ink.mesh.normals) {
        p[0] = (hub_x((p[1] as f64).hypot(p[2] as f64) / INCH) - 0.12 * INCH) as f32;
        *n = [-1., 0., 0.];
    }
    ink
}
pub(super) fn fan(out: &mut Vec<Part>) {
    let mut blade = Builder::new();
    let mut edge = Builder::new();
    let (rows, cols) = (8, 18);
    for k in 0..24 {
        let point = |f: f64, v: f64, back: bool| {
            let a = TAU * k as f64 / 24. + 0.135 * f - 0.038 * f * f - (0.487 - 0.123 * f) * v;
            let thickness = (0.86 - 0.48 * f) * v.sqrt() * (1. - v);
            let x = 496.4 + 0.57 * f + (5.65 - 2.05 * f) * v - (1.29 - 0.42 * f) * (PI * v).sin()
                + if back { thickness } else { -thickness };
            polar(study_x(x), mix(8.65, 30.15, f) * INCH, a)
        };
        grid(&mut blade, rows, cols, true, true, |i, t| {
            point(i as f64 / rows as f64, 0.5 - 0.5 * (TAU * t).cos(), t > 0.5)
        });
        let rim = blade.mesh.positions.len() - cols - 1;
        tip_cap(&mut blade, rim, cols, true);
        grid(&mut edge, rows, 1, true, false, |i, t| {
            let mut p = point(i as f64 / rows as f64, 0.005 * t, false);
            p[0] -= 0.0007;
            p
        });
    }
    // The two removable spinner bands and their fasteners rotate with N1.
    for [a, b] in [[6.03, 6.23], [8.95, 9.31]] {
        sweep(
            &mut blade,
            &[a, b].map(|r| [hub_x(r) - 0.065 * INCH, r * INCH]),
            64,
        );
    }
    for (r, count, d) in [(5.65, 18, 0.13), (9.12, 32, 0.12)] {
        for i in 0..count {
            let p = polar(hub_x(r), r * INCH, TAU * i as f64 / count as f64);
            // Follow the sloping cone at the second row.
            let n = unit([-0.1 * INCH, 0., hub_x(r + 0.1) - hub_x(r)]);
            let n = polar(n[0], n[2], TAU * i as f64 / count as f64);
            edge.cylinder(
                add(p, scale(n, -0.04 * INCH)),
                add(p, scale(n, 0.07 * INCH)),
                d * INCH,
                6,
            );
        }
    }
    push(out, "rotor/fan", blade, 0x48484b, 0.63, 0.43);
    push(out, "rotor/leading-edge", edge, 0x9fa5ac, 0.4, 0.66);
    let mut hub = Builder::new();
    let mut profile = [0., 1.5, 3.4, 4.8, 5.85, 6.2, 6.9, 7.7, 8.25, 8.8, 9.4]
        .map(|r| [hub_x(r), r * INCH])
        .to_vec();
    profile.extend([
        [study_x(500.6), 0.245],
        [study_x(509.25), 0.260],
        [study_x(509.25), 0.248],
        [study_x(501.), 0.234],
        [study_x(497.5), 0.065],
    ]);
    sweep(&mut hub, &profile, 64);
    push(out, "rotor/spinner", hub, 0x292c2d, 0.57, 0.25);
    push(out, "rotor/spiral", spiral(), 0xe7e6dc, 0.49, 0.02);
}
struct Row {
    x: f64,
    hub: f64,
    chord: f64,
    count: usize,
    turbine: bool,
    stator: bool,
}
impl Row {
    fn emit(&self, b: &mut Builder, rows: usize, cols: usize) {
        let (lean, pitch, camber) = match (self.stator, self.turbine) {
            (true, true) => (0.035, 0.27, 0.063),
            (true, false) => (0.035, 0.105, 0.02),
            (false, true) => (0.048, -0.13, 0.045),
            (false, false) => (-0.048, -0.16, -0.024),
        };
        let clearance = if self.stator {
            -0.0003
        } else if self.turbine {
            0.003
        } else {
            0.0025
        };
        // Evaluate the first casting once and rotate its vertex and normal
        // streams. The radius at each tip sample follows the local casing.
        let first = b.mesh.positions.len();
        let begin = b.mesh.indices.len();
        grid(b, rows, cols, false, true, |i, t| {
            let f = i as f64 / rows as f64;
            let theta = TAU * t;
            let v = (1. - theta.cos()) * 0.5;
            let offset = self.chord * (1. - 0.25 * f) * (0.18 * f * f + v);
            let x = self.x + offset;
            let tip = case_radius(x) - 0.012 - clearance;
            let a = PI / self.count as f64
                + lean * f * f
                + (v - 0.5) * pitch * (1.38 - 0.66 * f)
                + camber * (PI * v).sin()
                + 0.012 * theta.sin() * (1. - 0.4 * f);
            polar(x, mix(self.hub, tip, f), a)
        });
        let tip = if self.stator {
            first
        } else {
            b.mesh.positions.len() - cols - 1
        };
        tip_cap(b, tip, cols, !self.stator);
        let vertices = b.mesh.positions.len() - first;
        let end = b.mesh.indices.len();
        b.mesh.positions.reserve(vertices * (self.count - 1));
        b.mesh.normals.reserve(vertices * (self.count - 1));
        b.mesh.uvs.reserve(vertices * (self.count - 1));
        b.mesh.indices.reserve((end - begin) * (self.count - 1));
        for k in 1..self.count {
            let (s, c) = (TAU * k as f64 / self.count as f64).sin_cos();
            let rotate = |[x, y, z]: [f32; 3]| {
                [
                    x,
                    (c * y as f64 + s * z as f64) as f32,
                    (c * z as f64 - s * y as f64) as f32,
                ]
            };
            for v in first..first + vertices {
                b.mesh.positions.push(rotate(b.mesh.positions[v]));
                b.mesh.normals.push(rotate(b.mesh.normals[v]));
                b.mesh.uvs.push(b.mesh.uvs[v]);
            }
            for j in begin..end {
                b.mesh
                    .indices
                    .push(b.mesh.indices[j] + (vertices * k) as u32)
            }
        }
    }
}
fn shaft(b: &mut Builder, s: f64, e: f64, outer: f64, inner: f64) {
    let x = study_x(s);
    let y = study_x(e);
    sweep(
        b,
        &[[x, inner], [x, outer], [y, outer], [y, inner], [x, inner]],
        48,
    );
}
fn disc(b: &mut Builder, x: f64, step: f64, hub: f64, bore: f64, n: usize) {
    let shoulder = hub - 0.035;
    let middle = (bore + shoulder) * 0.5;
    let profile = [
        [0.05, bore],
        [0.05, bore + 0.017],
        [0.17, middle],
        [0.10, shoulder],
        [-0.03, hub - 0.008],
        [0., hub],
        [0.47, hub],
        [0.47, hub - 0.008],
        [0.34, shoulder],
        [0.28, middle],
        [0.33, bore + 0.017],
        [0.33, bore],
        [0.05, bore],
    ]
    .map(|[t, r]| [x + t * step, r]);
    sweep(b, &profile, n);
}
fn shell(b: &mut Builder, profile: &[[f64; 2]]) {
    let mut looped: Vec<_> = profile.iter().map(|&[s, r]| [study_x(s), r]).collect();
    looped.extend(profile.iter().rev().map(|&[s, r]| [study_x(s), r - 0.012]));
    looped.push(looped[0]);
    sweep(b, &looped, 48);
}
fn combustor(out: &mut Vec<Part>) {
    let mut liners = Builder::new();
    shell(
        &mut liners,
        &[
            [569.3, 0.329],
            [573.4, 0.402],
            [577.8, 0.431],
            [585.1, 0.425],
            [589.9, 0.402],
        ],
    );
    shell(
        &mut liners,
        &[
            [569.6, 0.248],
            [574.9, 0.24],
            [584.6, 0.284],
            [589.9, 0.300],
        ],
    );
    push(out, "casing/combustor-liners", liners, 0x987f64, 0.37, 0.6);
    let mut injectors = Builder::new();
    let mut flame = Builder::new();
    let jet = [
        [572.6, 0.332, 0.010, 0.010],
        [573.27, 0.333, 0.015, 0.013],
        [575.6, 0.337, 0.030, 0.022],
        [578.7, 0.345, 0.040, 0.027],
        [583.1, 0.354, 0.034, 0.024],
        [587.3, 0.356, 0.013, 0.010],
        [588.4, 0.356, 0.002, 0.002],
    ];
    for j in 0..20 {
        let a = TAU * (j as f64 + 0.5) / 20.;
        let tip = [
            [569.9, 0.455],
            [569.9, 0.443],
            [570.25, 0.402],
            [570.9, 0.356],
            [571.55, 0.335],
            [572., 0.332],
            [572.6, 0.332],
        ]
        .map(|[s, r]| polar(study_x(s), r, a));
        injectors.tube(&tip, 0.011, 10);
        injectors.cylinder(tip[0], tip[1], 0.021, 10);
        injectors.cylinder(tip[5], tip[6], 0.014, 10);
        grid(&mut flame, jet.len() - 1, 12, false, true, |i, t| {
            let [s, r, w, h] = jet[i];
            add(
                polar(study_x(s), r + h * (TAU * t).cos(), a),
                polar(0., w * (TAU * t).sin(), a + FRAC_PI_2),
            )
        });
    }
    for j in 0..5 {
        let x = study_x(574.9 + j as f64 * 2.5);
        sweep(
            &mut injectors,
            &[
                [x, 0.413],
                [x, 0.422],
                [x + 0.009, 0.422],
                [x + 0.009, 0.413],
                [x, 0.413],
            ],
            48,
        );
    }
    push(
        out,
        "casing/combustor-injectors",
        injectors,
        0xb49a70,
        0.39,
        0.59,
    );
    let mut jets = Part::new("casing/combustor-flames", flame.finish(), 0xffac68).finish(0.84, 0.);
    jets.opacity = 0.24;
    out.push(jets);
}

pub(super) fn shaft_train(out: &mut Vec<Part>, detail: bool) {
    let mut low = Builder::new();
    let mut high = Builder::new();
    let mut guide = Builder::new();
    let mut hot = Builder::new();
    let mut low_hot = Builder::new();
    shaft(
        &mut low,
        if detail { 496.4 } else { 607.45 },
        610.2,
        0.065,
        0.042,
    );
    if detail {
        shaft(&mut high, 528.4, 594., 0.078, 0.071);
        let mut case = Builder::new();
        shell(&mut case, &CORE);
        push(out, "casing/core-case", case, 0x68777d, 0.37, 0.55);
        let mut bands = Builder::new();
        let mut bolts = Builder::new();
        for s in [521.1, 544.4, 566.7, 587., 604.9] {
            let x = study_x(s);
            let r = case_radius(x) + 0.008;
            let r1 = case_radius(x + 0.018) + 0.008;
            sweep(
                &mut bands,
                &[
                    [x, r - 0.012],
                    [x, r],
                    [x + 0.018, r1],
                    [x + 0.018, r1 - 0.012],
                    [x, r - 0.012],
                ],
                48,
            );
            for j in 0..28 {
                let a = TAU * (j as f64 + 0.5) / 28.;
                bolts.cylinder(
                    polar(x - 0.006, r - 0.006, a),
                    polar(x + 0.006, r - 0.006, a),
                    0.009,
                    6,
                );
            }
        }
        for a in [2.15, 2.45, 2.70, 3.1, 3.38, 4., 4.32, 5.] {
            bands.tube(
                &[
                    [521.6, 0.58, a],
                    [530.3, 0.57, a + 0.05],
                    [551.2, 0.494, a + 0.19],
                    [566.7, 0.48, a + 0.19],
                    [572.5, 0.49, a + 0.27],
                ]
                .map(|[s, r, t]| polar(study_x(s), r, t)),
                0.009,
                7,
            );
        }
        push(out, "casing/core-bands", bands, 0xb49a70, 0.4, 0.55);
        push(out, "casing/core-bolts", bolts, 0x394750, 0.37, 0.55);
        combustor(out);
    }
    for i in (if detail { 0 } else { 16 })..17usize {
        let k = i as f64;
        let (station, interval, hub, count) = match i {
            0..=2 => (509.5 + k * 6.1, 6.1, 0.260 + k * 0.014, 36 + i * 2),
            3..=11 => (
                529.2 + (k - 3.) * 4.02,
                4.02,
                0.248 + 0.004 * (k - 3.),
                34 + (i - 3) * 2,
            ),
            12 => (591.9, 4.8, 0.292, 50),
            13..=15 => (
                596.7 + (k - 13.) * 3.68,
                if i == 15 { 3.64 } else { 3.68 },
                0.30 - (k - 13.) * 0.012,
                48 + (i - 13) * 3,
            ),
            _ => (607.7, 3.64, 0.264, 54),
        };
        let x = study_x(station);
        let step = interval * INCH;
        let turbine = i >= 12;
        let hp = (3..=12).contains(&i);
        let target = match i {
            0..=2 => &mut low,
            3..=11 => &mut high,
            12 => &mut hot,
            _ => &mut low_hot,
        };
        disc(
            target,
            x,
            step,
            hub,
            if hp { 0.078 } else { 0.065 },
            // Discs are less than half the fan diameter. Forty-eight angular
            // segments keep their perimeter within 0.65 mm of the true circle.
            if detail { 48 } else { 32 },
        );
        Row {
            x,
            hub,
            chord: step * 0.47,
            count,
            turbine,
            stator: false,
        }
        .emit(
            target,
            if detail { 3 } else { 2 },
            if i == 2 {
                16
            } else if detail {
                10
            } else {
                6
            },
        );
        if detail {
            Row {
                x: x + step
                    * if i == 12 {
                        -0.39
                    } else if turbine {
                        -0.46
                    } else {
                        0.53
                    },
                hub: hub + 0.006,
                chord: step * if i == 12 { 0.32 } else { 0.40 },
                count: if i == 16 { 61 } else { count + 4 },
                turbine,
                stator: true,
            }
            .emit(&mut guide, 3, 10);
        }
    }
    push(out, "rotor/low", low, 0xb1b9b3, 0.37, 0.68);
    push(out, "rotor/lpt", low_hot, 0x806e58, 0.52, 0.59);
    if detail {
        push(out, "high/hpc", high, 0x7b909b, 0.31, 0.73);
        push(out, "high/hpt", hot, 0x987f64, 0.37, 0.60);
        push(out, "casing/stators", guide, 0x68777d, 0.37, 0.55);
    }
}
