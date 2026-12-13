//! Seats, sidewall reveals and bins in the visible cabin sections.
use super::*;
impl Cabin {
    pub(super) fn furnish_rows(&mut self, x0: f64, x1: f64, rows: &[f64], s: f64) {
        let start = x0.max(rows[0] - 14.);
        let end = x1.min(rows[rows.len() - 1] + 14.);
        // Stations coincide with the non-exit glazing in the airframe.
        for x in [
            192., 212., 549.5, 568.5, 651.375, 674.375, 1069., 1089., 1109., 1129.,
        ] {
            if x - 6.5 < x0 || x + 6.5 > x1 {
                continue;
            }
            let pane = at(x, 846.08, s, 3.36);
            let outline = |a| ring(x, 846.08, 9.6 + a, 13.6 + a, 3.18 + a * 0.5);
            let inner = outline(0.);
            let outer = outline(2.94);
            let mut edge = Vec::new();
            for i in 0..24 {
                let j = (i + 1) % 24;
                let p = |a: [f64; 2], d| at(a[0], a[1], s, d);
                let a = p(inner[i], 3.36);
                let b = p(inner[j], 3.36);
                edge.push(a);
                self.glass.triangle(pane, a, b);
                self.lining.quad(a, b, p(outer[j], 4.23), p(outer[i], 4.23));
                self.shell.quad(
                    p(outer[i], 4.23),
                    p(outer[j], 4.23),
                    p(outer[j], 2.78),
                    p(outer[i], 2.78),
                );
            }
            edge.push(edge[0]);
            self.recess.tube(&edge, INCH * 0.16, 6);
        }
        // Equalize bin spans rather than leaving a sliver at the end.
        let count = ((end - start) / 39.).ceil() as usize;
        let length = (end - start) / count as f64;
        for k in 0..count {
            let u = start + length * k as f64;
            self.bin(u, u + length - 0.19, s);
        }
        for &sx in rows {
            let between = sx == 608.;
            for n in 0..3 {
                let z = s * (20. + 17.6 * n as f64);
                let depth = if between { 14.74 } else { 17. };
                let cx = sx + 7.1 - depth * 0.5;
                rolled(
                    &mut self.dark,
                    [sx + 7.3, 837.54, z],
                    [2.98, 29.12, 16.62],
                    2.34,
                    0.84,
                );
                rolled(
                    &mut self.seats,
                    [sx + 5.18, 837.61, z],
                    [2.24, 26.73, 16.24],
                    1.76,
                    0.86,
                );
                rolled(
                    &mut self.fabric,
                    [sx + 3.74, 849.03, z],
                    [2.87, 8.15, 15.83],
                    2.15,
                    1.1,
                );
                rolled(
                    &mut self.shell,
                    [sx + 8.79, 838.14, z],
                    [0.23, 10.86, 13.61],
                    1.1,
                    0.091,
                );
                block(&mut self.recess, [sx + 8.93, 843.22, z], [0.12, 1.1, 2.19]);
                rolled(
                    &mut self.seats,
                    [cx, 825.04, z],
                    [depth, 4.35, 16.42],
                    1.74,
                    1.42,
                );
                block(
                    &mut self.steel,
                    [cx, 822.23, z],
                    [depth - 1.32, 1.32, 15.84],
                );
                for k in [-1., 1.] {
                    if n == 0 || k > 0. {
                        let side = z + s * 8.65 * k;
                        tube(
                            &mut self.steel,
                            &[
                                [sx + 4., 824., side],
                                [sx + 4., 830.6, side],
                                [sx - 5.94, 830.6, side],
                            ],
                            0.58,
                        );
                        rolled(
                            &mut self.dark,
                            [sx - 0.82, 831.64, side],
                            [11.94, 1.32, 1.58],
                            0.6,
                            0.43,
                        );
                        disc(
                            &mut self.chrome,
                            [sx + 4., 830.9, side - 0.86],
                            2,
                            1.72,
                            0.53,
                            10,
                        );
                    }
                }
                if n != 1 {
                    tube(
                        &mut self.steel,
                        &[
                            [sx - 5., 808.6, z],
                            [sx - 2., 822., z],
                            [sx + 3., 822., z],
                            [sx + 5., 808.6, z],
                        ],
                        0.77,
                    );
                    block(&mut self.shell, [sx, 808.88, z], [12.34, 0.67, 2.36]);
                }
            }
        }
    }

    fn bin(&mut self, a: f64, b: f64, s: f64) {
        let profile =
            |x: f64, t: f64| [x, 865. + 13.6 * t * t, s * (width(x, 865.) - 3. - 18. * t)];
        let back = |x: f64| at(x, 865., s, 2.8);
        // Moulded door rolls up to the light trough. Form solid end caps
        // and the upper return so the cabin ceiling doesn't show through.
        for j in 0..12 {
            let t = j as f64 / 12.;
            let r = t + 1. / 12.;
            let q = |x, t| world(profile(x, t));
            self.lining.quad(q(a, t), q(b, t), q(b, r), q(a, r));
            for x in [a, b] {
                self.shell.triangle(back(x), q(x, t), q(x, r));
            }
        }
        let back_top = |x| at(x, 878.6, s, 2.8);
        for x in [a, b] {
            self.shell
                .triangle(back(x), world(profile(x, 1.)), back_top(x));
        }
        self.shell.quad(
            world(profile(a, 1.)),
            world(profile(b, 1.)),
            back_top(b),
            back_top(a),
        );
        self.lining.quad(
            world(profile(a, 0.)),
            world(profile(b, 0.)),
            back(b),
            back(a),
        );
        let mid = (a + b) / 2.;
        tube(&mut self.lamps, &[profile(a, 1.), profile(b, 1.)], 0.66);
        tube(
            &mut self.shell,
            &[profile(a, 0.31), profile(b, 0.31)],
            0.136,
        );
        let [_, y, z] = profile(mid, 0.57);
        // Recess and the separate silver paddle.
        block(
            &mut self.recess,
            [mid, y - 0.34, z - 0.33 * s],
            [5.9, 0.65, 1.13],
        );
        block(
            &mut self.steel,
            [mid, y - 0.68, z - 0.68 * s],
            [4.73, 0.28, 0.81],
        );
        let unit = |x| s * (width(x, 865.) - 9.45);
        let point = |x, y, d| world([x, y, unit(x) + d * s]);
        for d in [-3.36, 3.36] {
            self.shell.quad(
                point(a, 862.4, d),
                point(b, 862.4, d),
                point(b, 869., d),
                point(a, 869., d),
            );
        }
        self.lining.quad(
            point(a, 862.4, -3.36),
            point(a, 862.4, 3.36),
            point(b, 862.4, 3.36),
            point(b, 862.4, -3.36),
        );
        for x in [a, b] {
            self.shell.quad(
                point(x, 862.4, -3.36),
                point(x, 862.4, 3.36),
                point(x, 869., 3.36),
                point(x, 869., -3.36),
            );
        }
        for dx in [-3.8, 0., 3.8] {
            let x = mid + dx;
            let z = unit(x);
            disc(&mut self.chrome, [x, 862.46, z], 1, -0.32, 1.39, 14);
            disc(&mut self.recess, [x, 862.12, z], 1, -0.09, 0.99, 12);
            disc(&mut self.shell, [x, 862.02, z], 1, -0.22, 0.62, 10);
            disc(
                &mut self.lamps,
                [x, 862.42, z + s * 2.29],
                1,
                -0.24,
                0.68,
                10,
            );
        }
        block(
            &mut self.amber,
            [mid + 7., 862.34, unit(mid + 7.)],
            [1.26, 0.19, 0.84],
        );
    }
}
