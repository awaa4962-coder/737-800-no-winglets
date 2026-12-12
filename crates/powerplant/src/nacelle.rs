use super::*;

// Station, crown, keel, outboard half width, inboard half width.
const STATIONS: [[f64; 5]; 10] = [
    [473., 797.1, 722.5, 41.3, 39.9],
    [483., 799., 721.4, 43.4, 42.5],
    [500., 800.3, 720.4, 45.4, 44.],
    [521., 798., 719.8, 45.8, 43.9],
    [546., 795.8, 719.6, 43.7, 41.3],
    [571., 792.7, 719.9, 40.3, 37.1],
    [581., 790.7, 719.8, 38.7, 35.3],
    [589., 788.8, 720., 37.4, 33.6],
    [601., 786.2, 722.1, 35., 30.8],
    [609.3, 784.8, 725.9, 33.4, 29.],
];
const LIP: [[f64; 2]; 13] = [
    [466.8, 0.66],
    [465., 0.64],
    [463.2, 0.60],
    [461.6, 0.54],
    [460.1, 0.46],
    [458.9, 0.37],
    [458.2, 0.28],
    [457.9, 0.20],
    [458.1, 0.135],
    [458.75, 0.081],
    [460.1, 0.034],
    [462.1, 0.009],
    [464., 0.],
];
const DUCT: [[f64; 4]; 15] = [
    [FAN_X, 0.47, 30.235 * INCH, 0.],
    [502.7, 0.493, 30.235 * INCH, 0.],
    [505., 0.510, 30.235 * INCH, 0.],
    [505.6, 0.516, 0.775, 0.],
    [509.5, 0.546, 0.793, 0.03],
    [515.8, 0.572, 0.810, 0.08],
    [521.6, 0.603, 0.829, 0.14],
    [531.8, 0.641, 0.850, 0.20],
    [543.9, 0.665, 0.865, 0.27],
    [555.5, 0.677, 0.870, 0.34],
    [568.1, 0.657, 0.861, 0.44],
    [579.7, 0.628, 0.843, 0.55],
    [589., 23.7 * INCH, 0.831, 0.68],
    [
        598.6,
        (23.7 - 1.6 * (598.6 - 589.) / (609.3 - 589.)) * INCH,
        0.814,
        0.83,
    ],
    [609.3, 22.1 * INCH, 0.797, 1.],
];
fn superellipse(s: f64, c: f64, w: f64, h: f64, bottom: f64) -> f64 {
    let k = mix(2., bottom, smooth(-s));
    ((c / w).abs().powf(k) + (s / h).abs().powf(k)).powf(-1. / k)
}
fn throat(s: f64, c: f64) -> f64 {
    superellipse(s, c, 29.25, if s >= 0. { 28. } else { 26.75 }, 2.65)
}
fn rim(side: Side, s: f64, c: f64) -> f64 {
    superellipse(
        s,
        c,
        if c * side.sign() >= 0. { 45.5 } else { 44. },
        if s >= 0. { 42. } else { 39. },
        3.15,
    )
}
/// The lower half blends to a superellipse. No reference outlines or
/// mirrored transforms are required on the other side of the aircraft.
pub fn outer(side: Side, station: f64, a: f64) -> Point {
    let (s, c) = a.sin_cos();
    let [_, top, bottom, ob, ib] = sample(&STATIONS, station).unwrap();
    let base = rim(side, s, c);
    let lip = mix(throat(s, c), base, 0.66);
    let vertical = if s >= 0. {
        (top - 758.5) / 42.
    } else {
        (758.5 - bottom) / 39.
    };
    let lateral = if c * side.sign() >= 0. {
        ob / 45.5
    } else {
        ib / 44.
    };
    let t = ((station - 466.8) / 6.2).clamp(0., 1.);
    let tilt = 1.5 + 0.55 * ((station - 575.) / 34.3).clamp(0., 1.);
    [
        study_x(station - tilt * s),
        s * INCH * mix(lip, base * vertical, t),
        c * INCH * mix(lip, base * lateral, t),
    ]
}

pub fn duct_point(side: Side, x: f64, f: f64, angle: f64) -> Point {
    let station = cad_x(x);
    let [_, ri, ro, fit] = sample(&DUCT, station).unwrap();
    let mut lip = outer(side, station, angle);
    lip[1] *= 0.976;
    lip[2] *= 0.976;
    let limit = lip[1].hypot(lip[2]) - 0.02;
    let out = lerp(polar(x, ro.min(limit), angle), lip, fit);
    lerp(polar(x, ri, angle), out, f)
}
fn duct(side: Side, s: f64, f: f64, a: f64) -> Point {
    duct_point(side, study_x(s), f, a)
}

const NOZZLE: [[f64; 2]; 8] = [
    [589., 23.7 * INCH],
    [609.3, 22.1 * INCH],
    [611.5, 0.546],
    [616.4, 19.1 * INCH],
    [625.3, 0.452],
    [633., 0.402],
    [638.4, 0.363],
    [642.4, 13.15 * INCH],
];
const LINER: [[f64; 2]; 8] = [
    [589., 23.7 * INCH - 0.012],
    [609.3, 22.1 * INCH - 0.014],
    [611.5, 0.528],
    [616.4, 0.475],
    [625.3, 0.436],
    [633., 0.389],
    [638.4, 0.354],
    [642.4, 12.86 * INCH],
];
const PLUG: [[f64; 2]; 14] = [
    [609.7, 0.263],
    [611.5, 0.258],
    [618.5, 0.259],
    [625.3, 0.260],
    [631.1, 0.223],
    [635.5, 0.180],
    [642.4, 4.40 * INCH],
    [645.4, 0.09],
    [647.6, 0.073],
    [651.45 - 0.049 / INCH, 0.066],
    [651.45, 0.063],
    [651.45, 0.055],
    [651.45 - 0.052 / INCH, 0.055],
    [651.45 - 0.053 / INCH, 0.002],
];

pub fn exhaust_axis_y(x: f64) -> f64 {
    -1.8 * INCH * smooth((cad_x(x) - 611.5) / 4.9)
}
pub fn hot_stream_radius(x: f64) -> f64 {
    let s = cad_x(x).clamp(611.5, 642.4);
    mix(
        sample(&PLUG[..11], s).unwrap()[1],
        sample(&LINER, s).unwrap()[1],
        0.55,
    )
}
fn exhaust(b: &mut Builder, profile: &[[f64; 2]], inside: bool, n: usize) {
    grid(b, profile.len() - 1, n, inside, true, |i, t| {
        let x = study_x(profile[i][0]);
        add(
            polar(x, profile[i][1], t * TAU),
            [0., exhaust_axis_y(x), 0.],
        )
    });
}
fn body(b: &mut Builder, side: Side, stations: &[f64], a: f64, z: f64, n: usize) {
    let offset = b.mesh.uvs.len();
    grid(b, stations.len() - 1, n, false, z - a >= TAU, |i, t| {
        outer(side, stations[i], mix(a, z, t))
    });
    for (k, p) in b.mesh.uvs[offset..].iter_mut().enumerate() {
        p[0] = ((stations[k / (n + 1)] - 466.8) / 142.5) as f32;
        let angle = mix(a, z, p[1] as f64);
        let local = if side == Side::Left {
            angle
        } else {
            PI - angle
        };
        // The 1024² source chart carries ink only in rows 608..735.
        // Preserve the chart's pixel phase across all three moving pieces.
        // The texture is white outside of these bounds (CLAMP_TO_EDGE).
        p[1] = ((local / TAU * 1024. - 288.) / 128.) as f32;
    }
}
fn throat_liner(t: f64, a: f64) -> Point {
    let (s, c) = a.sin_cos();
    let r = mix(throat(s, c), 30.235, smooth(t));
    polar(study_x(464. + 28. * t - 1.5 * s), r * INCH, a)
}
fn inlet(out: &mut Vec<Part>, side: Side, n: usize) {
    let mut lip = Builder::new();
    grid(&mut lip, LIP.len() - 1, n, true, true, |i, t| {
        let a = t * TAU;
        let (s, c) = a.sin_cos();
        let [station, blend] = LIP[i];
        polar(
            study_x(station - 1.5 * s),
            mix(throat(s, c), rim(side, s, c), blend) * INCH,
            a,
        )
    });
    grid(&mut lip, 3, n, true, true, |i, t| {
        throat_liner(0.143 * i as f64 / 3., t * TAU)
    });
    push(out, "casing/rolled-lip", lip, 0xb4b6b4, 0.26, 0.85);
    let mut liner = Builder::new();
    grid(&mut liner, 8, n, true, true, |i, t| {
        throat_liner(0.143 + 0.857 * i as f64 / 8., t * TAU)
    });
    grid(&mut liner, 3, n, true, true, |i, t| {
        if i == 0 {
            return throat_liner(1., t * TAU);
        }
        polar(
            study_x([0., 495.2, 497., 505.][i]),
            if i == 1 { 30.325 * INCH } else { 30.235 * INCH },
            t * TAU,
        )
    });
    push(out, "casing/inlet-liner", liner, 0x41474f, 0.71, 0.28);
    let mut front = Builder::new();
    body(
        &mut front,
        side,
        &[466.8, 473., 478., 483., 493.],
        0.,
        TAU,
        n,
    );
    let shoulder = 68f64.to_radians();
    body(
        &mut front,
        side,
        &[493., 500., 521., 544.],
        shoulder,
        PI - shoulder,
        n / 8,
    );
    body(
        &mut front,
        side,
        &[544., 546., 571., 581., 589., 601., 609.3],
        PI / 3.,
        2. * PI / 3.,
        n / 6,
    );
    push(out, "casing/fixed-crown", front, 0xe6e7e6, 0.35, 0.15);
    let mut frame = Builder::new();
    grid(&mut frame, 1, n, false, true, |i, t| {
        let a = TAU * t;
        if i == 0 {
            outer(side, 493., a)
        } else {
            polar(study_x(495.2), 30.325 * INCH, a)
        }
    });
    for (x0, x1, a, z, k) in [
        (473., 493., 0., TAU, n),
        (493., 544., shoulder, PI - shoulder, n / 8),
    ] {
        grid(&mut frame, 3, k, true, z - a >= TAU, |i, t| {
            let a = mix(a, z, t);
            let mut p = outer(side, mix(x0, x1, i as f64 / 3.), a);
            p[1] *= 0.983;
            p[2] *= 0.983;
            p
        });
    }
    push(out, "casing/inlet-aft-bulkhead", frame, 0x959a68, 0.6, 0.25);
    for (lat, a, z) in [(1, -FRAC_PI_2, shoulder), (-1, PI - shoulder, 1.5 * PI)] {
        let mut leaf = Builder::new();
        body(
            &mut leaf,
            side,
            &[493.07, 500., 512., 521., 532., 543.93],
            a,
            z,
            n * 7 / 16,
        );
        push(
            out,
            &format!("casing/fan-cowl/{lat}"),
            leaf,
            0xe6e7e6,
            0.35,
            0.15,
        );
    }
}

pub(super) fn housing(out: &mut Vec<Part>, side: Side, detail: bool) {
    let n = if detail { 96 } else { 72 };
    inlet(out, side, n);
    let mut thermal = Builder::new();
    exhaust(&mut thermal, &NOZZLE, false, n);
    exhaust(&mut thermal, &[NOZZLE[7], LINER[7]], false, n);
    for s in [615.1, 627.2, 638.4] {
        let r = sample(&NOZZLE, s).unwrap()[1];
        exhaust(
            &mut thermal,
            &[
                [s, r],
                [s + 0.04, r + 0.0014],
                [s + 0.20, sample(&NOZZLE, s + 0.20).unwrap()[1]],
            ],
            false,
            n,
        );
    }
    push(out, "casing/primary-nozzle", thermal, 0x73675f, 0.66, 0.60);
    let mut barrel = Builder::new();
    exhaust(&mut barrel, &LINER, true, n);
    let struts_start = barrel.mesh.indices.len() as u32;
    for j in 0..12 {
        let a = TAU * (j as f64 + 0.5) / 12.;
        grid(&mut barrel, 1, 10, false, true, |i, t| {
            let x = study_x(611.5) + 0.0415 * (1. - (TAU * t).cos());
            let r = [0.259, 0.528][i];
            let q = a + 0.008 * (TAU * t).sin() / r;
            add(polar(x, r, q), [0., exhaust_axis_y(x), 0.])
        });
    }
    let count = barrel.mesh.indices.len() as u32 - struts_start;
    push(out, "casing/nozzle-liner", barrel, 0x514943, 0.76, 0.46);
    out.last_mut().unwrap().ranges.push(contracts::MeshRange {
        inspect_id: "rear-frame-strut".into(),
        start: struts_start,
        count,
    });
    let mut plug = Builder::new();
    exhaust(&mut plug, &PLUG, false, n);
    push(out, "core/exhaust-plug", plug, 0x8b786b, 0.65, 0.55);

    // The aft end of the inner bypass wall belongs to the hot nozzle.
    let mut wall = Builder::new();
    let rows = [502.7, 505., 505.6, 509.5, 515.8, 521.6, 531.8, 543.9, 544.];
    for (f, flip) in [(0., false), (-0.055, true), (1., true)] {
        let xs = if f == 1. { &rows[1..] } else { &rows[..] };
        grid(&mut wall, xs.len() - 1, n, flip, true, |i, t| {
            duct(side, xs[i], f, t * TAU)
        });
    }
    grid(&mut wall, 1, n, false, true, |i, t| {
        duct(side, 502.7, [-0.055, 0.][i], t * TAU)
    });
    grid(&mut wall, 1, n, false, true, |i, t| {
        if i == 0 {
            outer(side, 544., t * TAU)
        } else {
            duct(side, 544., 1., t * TAU)
        }
    });
    push(out, "casing/bypass-fwd", wall, 0x555e60, 0.62, 0.34);
    let mut guide = Builder::new();
    for j in 0..76 {
        let a = TAU * (j as f64 + 0.5) / 76.;
        let nr = if detail { 4 } else { 2 };
        grid(
            &mut guide,
            nr,
            if detail { 12 } else { 6 },
            true,
            true,
            |i, t| {
                let h = i as f64 / nr as f64;
                let phi = TAU * t;
                let chord = (1. - phi.cos()) * 0.5;
                duct_point(
                    side,
                    study_x(509.) + 0.095 * chord + 0.025 * h,
                    h,
                    a + 0.037 * h + 0.034 * chord - 0.005 * phi.sin(),
                )
            },
        );
    }
    push(out, "casing/fan-outlet-guides", guide, 0x777b77, 0.49, 0.38);
    for (lat, a, z) in [(1, -FRAC_PI_2, PI / 3.), (-1, 2. * PI / 3., 1.5 * PI)] {
        let m = n * 5 / 12;
        let mut skin = Builder::new();
        body(
            &mut skin,
            side,
            &[544., 546., 571., 581., 589., 601., 609.3],
            a,
            z,
            m,
        );
        push(
            out,
            &format!("reverse/sleeve/{lat}"),
            skin,
            0xe6e7e6,
            0.35,
            0.15,
        );
        let mut liner = Builder::new();
        let rows = [561., 568.1, 579.7, 589., 598.6, 609.3];
        grid(&mut liner, rows.len() - 1, m, true, false, |i, t| {
            duct(side, rows[i], 1., mix(a, z, t))
        });
        for (station, flip) in [(544., true), (609.3, false)] {
            grid(&mut liner, 1, m, flip, false, |i, t| {
                let angle = mix(a, z, t);
                if i == 0 {
                    outer(side, station, angle)
                } else {
                    duct(side, station, 1., angle)
                }
            });
        }
        for (angle, flip) in [(a, false), (z, true)] {
            grid(&mut liner, 8, 1, flip, false, |i, t| {
                let s = mix(544., 609.3, i as f64 / 8.);
                lerp(outer(side, s, angle), duct(side, s, 1., angle), t)
            });
        }
        push(
            out,
            &format!("reverse/liner/{lat}"),
            liner,
            0x565c5f,
            0.75,
            0.28,
        );
        let mut inner = Builder::new();
        let inner_rows = [544., 555.5, 568.1, 579.7, 589.];
        for (f, flip) in [(0., false), (-0.055, true)] {
            grid(&mut inner, inner_rows.len() - 1, m, flip, false, |i, t| {
                duct(side, inner_rows[i], f, mix(a, z, t))
            });
        }
        push(
            out,
            &format!("casing/inner-fixed/{lat}"),
            inner,
            0x706d68,
            0.65,
            0.44,
        );
    }
    let mut bridge = Builder::new();
    for (f, last, flip) in [(1., 609.3, true), (0., 589., false), (-0.055, 589., true)] {
        grid(&mut bridge, 8, n / 6, flip, false, |i, t| {
            duct(
                side,
                mix(544., last, i as f64 / 8.),
                f,
                mix(PI / 3., 2. * PI / 3., t),
            )
        });
    }
    push(out, "casing/bypass-bridge", bridge, 0x564f4d, 0.69, 0.34);
}
