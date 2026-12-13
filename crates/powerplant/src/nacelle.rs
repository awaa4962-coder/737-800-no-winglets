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
            [0., nozzle_drop(profile[i][0], 616.4), 0.],
        )
    });
}
// Interpolate between the same two rings as the mesh. The drop starts at the
// rear frame, but the plug and the nozzle reach their next rings at different X.
fn nozzle_drop(s: f64, next: f64) -> f64 {
    -1.8 * INCH * ((s - 611.5) / (next - 611.5)).clamp(0., 1.)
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
fn lip_point(side: Side, i: usize, a: f64) -> Point {
    let (s, c) = a.sin_cos();
    let [station, blend] = LIP[i];
    polar(
        study_x(station - 1.5 * s),
        mix(throat(s, c), rim(side, s, c), blend) * INCH,
        a,
    )
}
const INLET: &[f64] = &[466.8, 473., 478., 483., 493.];
const FAN: &[f64] = &[493.07, 500., 512., 521., 532., 543.93];
const AFT: &[f64] = &[544., 546., 571., 581., 589., 601., 609.3];
// Room for the upper return flange to clear the nozzle as the hinge arcs aft.
pub(super) const INNER_SEAT: f64 = 588.56;
const INNER_AFT: &[f64] = &[544., 555.5, 568.1, 579.7, INNER_SEAT];

// Each quarter exposes two of these meridians. Keep the cold annulus open
// between separate contours for the nacelle and the inner duct/nozzle.
fn section_caps(out: &mut Vec<Part>, side: Side) {
    for q in 0..4 {
        let a = FRAC_PI_2 * q as f64;
        let mut face = Builder::new();
        let mut path = Vec::with_capacity(56);
        for i in 0..LIP.len() - 1 {
            path.push(lip_point(side, i, a));
        }
        for i in 0..=8 {
            path.push(throat_liner(i as f64 / 8., a));
        }
        path.push(polar(study_x(495.2), 30.325 * INCH, a));
        for row in &DUCT[1..] {
            path.push(duct(side, row[0], 1., a));
        }
        for xs in [AFT, FAN, &INLET[1..]] {
            for &s in xs.iter().rev() {
                path.push(outer(side, s, a));
            }
        }
        face.polygon(&path, &[]).unwrap();
        path.clear();
        for row in &DUCT[1..12] {
            path.push(duct(side, row[0], 0., a));
        }
        for [s, r] in NOZZLE.into_iter().chain(LINER.into_iter().rev()) {
            let x = study_x(s);
            let dy = exhaust_axis_y(x);
            // The tailpipe centre drops below the fan axis aft of 611.5.
            path.push(if q % 2 == 0 {
                polar(x, (r * r - dy * dy).sqrt(), a)
            } else {
                add(polar(x, r, a), [0., dy, 0.])
            });
        }
        for row in DUCT[1..12].iter().rev() {
            path.push(duct(side, row[0], -0.055, a));
        }
        face.polygon(&path, &[]).unwrap();
        // The upper services fairing and lower latch beam bridge the duct
        // only at the vertical meridians, downstream of the outlet guides.
        if q % 2 == 1 {
            for rows in DUCT[5..].windows(2) {
                let [l, r] = [rows[0][0], rows[1][0]];
                face.quad(
                    duct(side, l, 0., a),
                    duct(side, r, 0., a),
                    duct(side, r, 1., a),
                    duct(side, l, 1., a),
                );
            }
        }
        push(out, &format!("section-cap/{q}"), face, 0x899399, 0.59, 0.25);
    }
}

// Draw joints and vents on their own moving skin. Coordinates are station
// and height in inches, referenced to the installed centreline at 758.5.
fn fittings(out: &mut Vec<Part>, side: Side, n: usize) {
    let mut inlet = Builder::new();
    let liner = |t, a| add(throat_liner(t, a), polar(0., -0.065 * INCH, a));
    for t in [0.143, 0.66, 0.965] {
        grid(&mut inlet, 1, n, true, true, |i, v| {
            liner(t + i as f64 * 0.005, v * TAU)
        });
    }
    for j in 0..4 {
        grid(&mut inlet, 8, 1, true, false, |i, v| {
            liner(
                0.143 + 0.857 * i as f64 / 8.,
                FRAC_PI_2 * j as f64 + v * 0.004,
            )
        });
    }
    for i in [13., 76., 109., 173.] {
        grid(&mut inlet, LIP.len() - 1, 1, true, false, |j, v| {
            let a = i * TAU / 192. + v * 0.003;
            let p = lip_point(side, j, a);
            let delta = sub(
                lip_point(side, (j + 1).min(LIP.len() - 1), a),
                lip_point(side, j.saturating_sub(1), a),
            );
            add(
                p,
                scale(
                    unit(cross(polar(0., 1., a + FRAC_PI_2), delta)),
                    0.055 * INCH,
                ),
            )
        });
    }
    for lat in [1, -1] {
        let point = |x: f64, h: f64| {
            let a = h / if x < 544. { 44. } else { 38. };
            let a = if lat == 1 { a } else { PI - a };
            add(outer(side, x, a), polar(0., 0.10 * INCH, a))
        };
        let strip = |b: &mut Builder, x: f64, y: f64, w: f64, h: f64| {
            b.quad(
                point(x - w, y - h),
                point(x + w, y - h),
                point(x + w, y + h),
                point(x - w, y + h),
            );
        };
        // Merge consecutive ink pixels down each column. The sign changes
        // reading direction between skins without mirroring the lettering.
        let label = |b: &mut Builder, x: f64, y: f64, text: &str, width: f64| {
            let dx = width / (6 * text.len()) as f64;
            let dy = (1.16 * dx).min(0.115);
            for (i, c) in text.bytes().enumerate() {
                for (j, col) in geometry::glyph(c).into_iter().enumerate() {
                    let mut top = 0;
                    for k in 0..=7 {
                        if (col >> k) & 1 != 0 {
                            continue;
                        }
                        if top < k {
                            strip(
                                b,
                                x + lat as f64 * (dx * (i * 6 + j + 1) as f64 - 0.5 * width),
                                y + dy * (3.5 - (top + k) as f64 * 0.5),
                                dx * 0.5,
                                dy * (k - top) as f64 * 0.5,
                            );
                        }
                        top = k + 1;
                    }
                }
            }
        };
        let panel = |b: &mut Builder, x: f64, y: f64, w: f64, h: f64| {
            for k in [-1., 1.] {
                for i in 0..6 {
                    let t = (i as f64 - 2.5) / 3.;
                    strip(b, x + t * w, y + k * h, w / 6., 0.064);
                    strip(b, x + k * w, y + t * h, 0.064, h / 6.);
                }
                for s in [-1., 1.] {
                    strip(b, x + k * (w - 0.29), y + s * (h - 0.29), 0.095, 0.095);
                }
            }
            strip(b, x, y - h + 0.5, 0.56, 0.24);
        };
        let latch = |b: &mut Builder, x: f64| {
            let p = |dx: f64, u: f64| {
                add(
                    outer(side, x + dx, -FRAC_PI_2 + lat as f64 * u),
                    [0., -0.11 * INCH, 0.],
                )
            };
            for s in [-1., 1.] {
                b.quad(
                    p(s * 1.5, 0.005),
                    p(s * 1.5, 0.049),
                    p(s * 0.97, 0.049),
                    p(s * 0.97, 0.005),
                );
            }
            b.quad(p(-1., 0.04), p(1., 0.04), p(1., 0.049), p(-1., 0.049));
        };
        let mut fan = Builder::new();
        for x in [507., 520., 534.] {
            latch(&mut fan, x);
        }
        panel(&mut fan, 533., 19.5, 3.7, 2.65);
        // This high legend sits above the chine. Convert the measured
        // 23.5-inch elevation to the arc coordinate used by point().
        let h = 44. * (23.5_f64 / (sample(&STATIONS, 501.).unwrap()[1] - 758.5)).asin();
        label(&mut fan, 501., h, "NO STEP", 3.9);
        if lat == -1 {
            // The installed assembly adds the curved oil door and its perimeter.
            for x in [515., 525.] {
                strip(&mut fan, x, 3.95, 1.3, 0.23);
            }
            label(&mut fan, 520., 5.5, "ENGINE OIL", 7.8);
            let mut caution = Builder::new();
            panel(&mut caution, 531., -5.5, 0.95, 3.25);
            label(&mut caution, 531., -9.75, "KEEP CLEAR", 3.7);
            label(&mut caution, 536.3, 16.1, "CAUTION", 3.5);
            push(
                out,
                "casing/fan-cowl/warning/-1",
                caution,
                0xa52421,
                0.6,
                0.,
            );
        } else {
            label(&mut fan, 515., -14.5, "STARTER OVERRIDE ACCESS HOLE", 10.4);
            label(&mut fan, 522., -16.5, "IDG", 2.);
            label(&mut fan, 530., 15.5, "NO HANDHOLD", 5.5);
        }
        push(
            out,
            &format!("casing/fan-cowl/outline/{lat}"),
            fan,
            0x393e41,
            0.6,
            0.2,
        );
        let mut aft = Builder::new();
        for x in [549.8, 565.95, 582.2, 599.8] {
            latch(&mut aft, x);
        }
        panel(&mut aft, 558.8, 7.05, 2.8, 2.25);
        panel(&mut aft, 588., 8.5, 3.8, 2.6);
        label(&mut aft, 558.8, 10.5, "T/R LOCKOUT", 5.5);
        label(&mut aft, 584., 5.1, "CAUTION", 3.3);
        for k in -5..=5 {
            let h = 0.44 * k as f64;
            strip(
                &mut aft,
                577.,
                -3.5 + h,
                3. * (1. - h * h / 6.).sqrt(),
                0.19,
            );
        }
        push(
            out,
            &format!("reverse/outline/{lat}"),
            aft,
            0x33393a,
            0.6,
            0.2,
        );
        panel(&mut inlet, 484., 17.5, 1.2, 0.88);
        label(&mut inlet, 484., 15.5, "GSE", 2.4);
        for i in 0..6 {
            strip(&mut inlet, 471.5 + 3.5 * i as f64, -9.5, 1.75, 0.056);
        }
        for i in 0..9 {
            for h in [-9.95, -9.05] {
                strip(&mut inlet, 471. + 2.45 * i as f64, h, 0.082, 0.082);
            }
        }
        if side.sign() == lat as f64 {
            for i in 0..6 {
                strip(&mut inlet, 481., -26.5 + 0.8 * i as f64, 2.55, 0.35);
            }
        }
    }
    push(out, "casing/inlet-seam", inlet, 0x373b3b, 0.6, 0.2);
}
// Each fitting belongs to one moving door. Keep the livery atlas off the
// projections; its V=0 border is clean paint on both installations.
fn cowl_projections(b: &mut Builder, side: Side, lat: f64) {
    let start = b.mesh.uvs.len();
    if lat == -side.sign() {
        let a = FRAC_PI_2 - lat * PI / 3.;
        let sections = [
            [493.55, 0.15, 0.025],
            [498., 3., 0.46],
            [505., 6.1, 0.76],
            [515., 8.35, 0.8],
            [524.5, 8.8, 0.71],
            [532.2, 7.7, 0.52],
        ]
        .map(|[x, reach, h]| {
            let p = outer(side, x, a);
            let q = |dx, dy, dz| add(p, scale([dx, dy, lat * dz], INCH));
            [
                q(0., h, -0.65 * h - 0.15),
                q(0.44 * reach, 0.29 * reach + 0.26 * h, reach),
                q(0.44 * reach + 0.03, 0.29 * reach - 0.26 * h, reach + 0.03),
                q(0., -h, -0.15),
            ]
        });
        for pair in sections.windows(2) {
            let [left, right] = if lat > 0. {
                [pair[0], pair[1]]
            } else {
                [pair[1], pair[0]]
            };
            for j in 0..4 {
                let k = (j + 1) % 4;
                b.quad(left[j], left[k], right[k], right[j]);
            }
        }
        for (i, mut row) in sections.into_iter().enumerate() {
            if i != 0 && i != sections.len() - 1 {
                continue;
            }
            if (i == 0) == (lat > 0.) {
                row.reverse();
            }
            let [a, b0, c, d] = row;
            b.quad(a, b0, c, d);
        }
    } else {
        let p = outer(side, 533., -FRAC_PI_2 + 0.105 * lat);
        let duct = [
            [0., 0.3, 2.2, 0.88],
            [1.5, -3.75, 1.08, 0.58],
            [1.5, -3.75, 0.82, 0.35],
            [0., 0.3, 1.8, 0.49],
        ];
        grid(b, 3, 16, true, true, |i, t| {
            let [x, y, w, h] = duct[i];
            let (s, c) = (t * TAU).sin_cos();
            add(p, scale([x + w * c, y, h * s], INCH))
        });
    }
    b.mesh.uvs[start..].fill([0.; 2]);
}
fn inlet(out: &mut Vec<Part>, side: Side, n: usize) {
    let mut lip = Builder::new();
    grid(&mut lip, LIP.len() - 1, n, true, true, |i, t| {
        lip_point(side, i, t * TAU)
    });
    grid(&mut lip, 3, n, true, true, |i, t| {
        throat_liner(0.143 * i as f64 / 3., t * TAU)
    });
    push(out, "casing/rolled-lip", lip, 0xc9cdd0, 0.29, 0.89);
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
    push(out, "casing/inlet-liner", liner, 0x86878e, 0.77, 0.18);
    let mut front = Builder::new();
    body(&mut front, side, INLET, 0., TAU, n);
    let shoulder = 68f64.to_radians();
    body(
        &mut front,
        side,
        &[493., 500., 521., 544.],
        shoulder,
        PI - shoulder,
        n / 8,
    );
    body(&mut front, side, AFT, PI / 3., 2. * PI / 3., n / 6);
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
        body(&mut leaf, side, FAN, a, z, n * 7 / 16);
        cowl_projections(&mut leaf, side, lat as f64);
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
    if detail {
        section_caps(out, side);
    }
    inlet(out, side, n);
    fittings(out, side, n);
    let mut thermal = Builder::new();
    // Return the nozzle lip behind the C-duct's rear fire seal. A recessed
    // seat keeps the closed annulus opaque without a sliding skin overlap.
    exhaust(&mut thermal, &[[588.44, 22.52 * INCH], NOZZLE[0]], false, n);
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
        // Both ends of each swept strut follow the tapered bore. A constant
        // tip radius pierces the outer nozzle at the trailing edge.
        grid(&mut barrel, 4, 14, false, true, |i, t| {
            let h = i as f64 / 4.;
            let (v, c) = (TAU * t).sin_cos();
            let u = (1. - c) * 0.5;
            let x = study_x(611.5) + 0.017 * h + 0.066 * u;
            let s = cad_x(x);
            let r = mix(
                sample(&PLUG[..11], s).unwrap()[1] - 0.0004,
                sample(&LINER, s).unwrap()[1] + 0.0004,
                h,
            );
            let q = a + 0.026 * h + 0.013 * v * (1. - 0.55 * u);
            let y = mix(nozzle_drop(s, 618.5), nozzle_drop(s, 616.4), h);
            add(polar(x, r, q), [0., y, 0.])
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
    // Recess the fixed annular flange behind the torque box. The forward
    // face of the box carries the seal and two clipped service lines.
    let flange = 543.12;
    let rows = [
        502.7, 505., 505.6, 509.5, 515.8, 521.6, 531.8, flange, 543.89,
    ];
    for (f, flip) in [(0., false), (-0.055, true), (1., true)] {
        let xs = if f == 1. {
            &rows[1..rows.len() - 1]
        } else {
            &rows[..]
        };
        grid(&mut wall, xs.len() - 1, n, flip, true, |i, t| {
            duct(side, xs[i], f, t * TAU)
        });
    }
    grid(&mut wall, 1, n, false, true, |i, t| {
        duct(side, 502.7, [-0.055, 0.][i], t * TAU)
    });
    grid(&mut wall, 1, n, false, true, |i, t| {
        if i == 0 {
            let a = t * TAU;
            lerp(outer(side, flange, a), duct(side, flange, 1., a), 0.56)
        } else {
            duct(side, flange, 1., t * TAU)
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
        body(&mut skin, side, AFT, a, z, m);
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
        // A narrow seal separates the translating face from the fixed
        // torque box at 544 and the two latch returns at the keel.
        for (station, flip) in [(544.04, true), (609.3, false)] {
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
            // Stitch the flange at the same axial sections as the skin.
            grid(&mut liner, AFT.len() - 1, 1, flip, false, |i, t| {
                let s = AFT[i];
                let mut p = lerp(outer(side, s, angle), duct(side, s, 1., angle), t);
                p[2] += lat as f64 * 0.025 * INCH;
                p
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
        for (f, flip) in [(0., false), (-0.055, true)] {
            grid(&mut inner, INNER_AFT.len() - 1, m, flip, false, |i, t| {
                duct(side, INNER_AFT[i], f, mix(a, z, t))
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
    // The hinge return and the crown must share their axial tessellation;
    // off-grid interpolation can cut into the seam just after unlatching.
    for (f, xs, flip) in [
        (1., AFT, true),
        (0., INNER_AFT, false),
        (-0.055, INNER_AFT, true),
    ] {
        grid(&mut bridge, xs.len() - 1, n / 6, flip, false, |i, t| {
            duct(side, xs[i], f, mix(PI / 3., 2. * PI / 3., t))
        });
    }
    push(out, "casing/bypass-bridge", bridge, 0x564f4d, 0.69, 0.34);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn projections_follow_the_inboard_and_outboard_doors() {
        for side in [Side::Left, Side::Right] {
            for lat in [-1., 1.] {
                let mut b = Builder::new();
                cowl_projections(&mut b, side, lat);
                let mesh = b.finish();
                mesh.validate().unwrap();
                assert!(mesh.uvs.iter().all(|&uv| uv == [0.; 2]));
                for [x, y, z] in mesh.positions {
                    let s = cad_x(x as f64);
                    assert!((492.5..543.9).contains(&s));
                    assert!(z as f64 * lat > 0.);
                    assert_eq!(y > 0., lat == -side.sign());
                }
            }
        }
    }
    #[test]
    fn swept_rear_frame_fits_inside_tapered_nozzle() {
        let mut parts = Vec::new();
        housing(&mut parts, Side::Left, false);
        let p = parts
            .iter()
            .find(|p| p.id == "casing/nozzle-liner")
            .unwrap();
        let range = &p.ranges[0];
        for &i in &p.mesh.indices[range.start as usize..(range.start + range.count) as usize] {
            let [x, y, z] = p.mesh.positions[i as usize].map(f64::from);
            let s = cad_x(x);
            let r = (y - nozzle_drop(s, 616.4)).hypot(z);
            assert!(
                r < sample(&NOZZLE, s).unwrap()[1] - 0.002,
                "station {s}, r={r}"
            );
        }
    }
}
