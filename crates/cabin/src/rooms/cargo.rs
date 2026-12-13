//! Lower hold hardware, grouped by finish and built only for the opened hold.
use super::*;

#[derive(Default)]
pub(super) struct Fixtures {
    alloy: Builder,
    zinc: Builder,
    shadow: Builder,
    edging: Builder,
    canvas: Builder,
    stripe: Builder,
}

impl Fixtures {
    pub(super) fn publish(self, out: &mut Vec<Part>, zone: &str) {
        for (id, b, color, rough, metal) in [
            ("anodised", self.alloy, 0x9f9d95, 0.5, 0.63),
            ("fasteners", self.zinc, 0xdedcd5, 0.27, 0.81),
            ("sockets", self.shadow, 0x25272a, 0.56, 0.19),
            ("joint", self.edging, 0xaca79b, 0.74, 0.05),
            ("sling", self.canvas, 0xc9c3b4, 0.88, 0.01),
            ("web-stripe", self.stripe, 0x33678f, 0.86, 0.01),
        ] {
            batch(out, zone, id, b, color, rough, metal);
        }
    }

    // Bind the flange and fasteners to a single cell of the curved liner.
    // Interpolation here must match the actual lining, including the step
    // behind the aft waste-service box.
    pub(super) fn joint(&mut self, cell: [Point; 4], s: f64, long: bool, cross: bool) {
        let point = |u: f64, v: f64| {
            let lerp =
                |p: Point, q: Point, t| geometry::add(p, geometry::scale(geometry::sub(q, p), t));
            let mut p = lerp(lerp(cell[0], cell[1], u), lerp(cell[3], cell[2], u), v);
            p[2] -= s * 0.055 * INCH;
            p
        };
        if long {
            self.edging.quad(
                point(0., 0.),
                point(1., 0.),
                point(1., 0.21),
                point(0., 0.21),
            );
            let p = point(0.51, 0.11);
            self.zinc.cylinder(
                p,
                geometry::add(p, [0., 0., -s * 0.065 * INCH]),
                0.134 * INCH,
                8,
            );
        }
        if cross {
            self.edging.quad(
                point(0., 0.),
                point(0.086, 0.),
                point(0.086, 1.),
                point(0., 1.),
            );
        }
    }

    // Inset double-lobe cargo restraint sockets, with the countersunk heads
    // arranged outside the slot. Each plate follows the local floor incline.
    pub(super) fn anchor(&mut self, x: f64, z: f64, floor: &impl Fn(f64) -> f64) {
        let p = |u: f64, v: f64, delta: f64| world([x + u, floor(x + u) + delta, z + v]);
        let quad = |b: &mut Builder, h: f64, d: f64, a: f64| {
            b.quad(p(-h, -d, a), p(-h, d, a), p(h, d, a), p(h, -d, a))
        };
        quad(&mut self.alloy, 1.94, 1.18, 0.056);
        quad(&mut self.zinc, 1.48, 0.77, 0.074);
        quad(&mut self.shadow, 0.83, 0.31, 0.102);
        for hand in [-1., 1.] {
            let u = hand * 0.82;
            let c = p(u, 0., 0.105);
            for k in 0..12 {
                let q = |i: usize| {
                    let (sn, cs) = (std::f64::consts::TAU * i as f64 / 12.).sin_cos();
                    p(u + 0.52 * cs, 0.52 * sn, 0.105)
                };
                self.shadow.triangle(c, q(k + 1), q(k));
            }
            for side in [-1., 1.] {
                let a = p(hand * 1.66, side * 0.91, 0.06);
                self.shadow
                    .cylinder(a, geometry::add(a, [0., 0.039 * INCH, 0.]), 0.135 * INCH, 8);
            }
        }
    }

    // The short triangular side nets beside the jambs are clipped to the
    // sloping liner and terminate before the center of the cargo floor.
    pub(super) fn side_curtain(&mut self, station: f64, floor: f64, top: f64, side: f64) {
        use std::f64::consts::PI;
        let point = |u: f64, v: f64, depth: f64| {
            let sag = (PI * u).sin();
            let y = floor + 2.7 + (top - floor - 8.1) * v - 0.72 * sag;
            let edge = width(station, y) - 1.83;
            let fold = 0.51 * (PI * 5. * u + 2.3 * v).sin() * sag;
            [
                station + side * (fold - depth),
                y,
                -edge + (edge - 9.85) * u,
            ]
        };
        let strip = |mat: &mut Builder, d: f64, lo: f64, hi: f64, vertical: bool| {
            for j in 0..14 {
                let v = j as f64 / 14.;
                let b = v + 1. / 14.;
                let p = |a, t| {
                    world(if vertical {
                        point(a, t, d)
                    } else {
                        point(t, a, d)
                    })
                };
                mat.quad(p(lo, v), p(hi, v), p(hi, b), p(lo, b));
            }
        };
        for k in 0..10 {
            strip(
                &mut self.canvas,
                0.,
                k as f64 / 10.,
                (k + 1) as f64 / 10.,
                true,
            );
        }
        strip(&mut self.stripe, 0.126, 0.529, 0.568, false);
        for u in [0., 0.965] {
            strip(&mut self.edging, 0.14, u, u + 0.035, true);
            strip(&mut self.edging, 0.14, u, u + 0.035, false);
        }
        for u in [0.018, 0.982] {
            for v in [0.021, 0.979] {
                let p = point(u, v, 0.1);
                let mut anchor = p;
                anchor[1] = if v > 0.5 { top } else { floor };
                anchor[2] = if u > 0.5 {
                    -11.
                } else {
                    -width(station, anchor[1]) + 1.
                };
                tube(&mut self.alloy, &[p, anchor], 0.16);
                disc(&mut self.zinc, p, 0, -0.22 * side, 0.47, 12);
                block(&mut self.alloy, anchor, [1.61, 0.27, 1.26]);
            }
        }
        for i in 0..12 {
            let p = |j: usize, offset| {
                let v = j as f64 / 12.;
                world(point(0.068 + v * 0.86 + offset, v, 0.47))
            };
            self.canvas
                .quad(p(i, -0.023), p(i, 0.023), p(i + 1, 0.023), p(i + 1, -0.023));
        }
        let [x, y, z] = point(0.412, 0.4, 0.56);
        block(&mut self.alloy, [x, y, z], [0.5, 2.42, 2.65]);
        block(
            &mut self.shadow,
            [x - side * 0.31, y, z],
            [0.19, 1.77, 1.99],
        );
        tube(
            &mut self.zinc,
            &[
                [x - side * 0.45, y, z - 1.21],
                [x - side * 0.45, y, z + 1.21],
            ],
            0.15,
        );
    }

    pub(super) fn end_wall(&mut self, base: f64, top: f64, dir: f64) {
        let x = |u: f64| base + dir * u;
        let y = top - 18.8;
        // Perforated pressure relief panel beside the rectangular wire guard.
        rolled(
            &mut self.edging,
            [x(0.21), y, 7.6],
            [0.31, 5.9, 9.66],
            2.61,
            0.1,
        );
        for row in 0..4 {
            for col in 0..(6 - row % 2) {
                let z = 7.6 + 1.36 * (col as f64 - 2.5 + (row % 2) as f64 / 2.);
                disc(
                    &mut self.shadow,
                    [x(0.37), y + (row as f64 - 1.5) * 1.21, z],
                    0,
                    0.08 * dir,
                    0.43,
                    10,
                );
            }
        }
        rolled(
            &mut self.alloy,
            [x(0.19), y, -6.71],
            [0.32, 12.92, 16.42],
            0.97,
            0.11,
        );
        rolled(
            &mut self.edging,
            [x(0.41), y, -6.71],
            [0.2, 11.63, 14.98],
            0.41,
            0.08,
        );
        for i in -5..=5 {
            tube(
                &mut self.shadow,
                &[
                    [x(0.62), y - 5.73, -6.71 + i as f64 * 1.39],
                    [x(0.62), y + 5.73, -6.71 + i as f64 * 1.39],
                ],
                0.074,
            );
        }
        for i in -4..=4 {
            tube(
                &mut self.shadow,
                &[
                    [x(0.67), y + 1.3 * i as f64, -13.9],
                    [x(0.67), y + 1.3 * i as f64, 0.5],
                ],
                0.072,
            );
        }
        for k in -2..=2 {
            for s in [-1., 1.] {
                disc(
                    &mut self.zinc,
                    [x(0.34), y + 6.11 * s, -6.71 + 3.43 * k as f64],
                    0,
                    0.1 * dir,
                    0.17,
                    8,
                );
            }
        }
    }

    pub(super) fn luminaire(&mut self, x: f64, y: f64, z: f64) {
        // A stamped bezel and two crossed lamp guards. The adjacent smoke
        // detector has a rectangular cage, separate from the circular light.
        block(&mut self.edging, [x, y - 0.063, z], [10.44, 0.11, 10.44]);
        disc(&mut self.zinc, [x, y - 0.08, z], 1, -0.35, 4.38, 24);
        for k in 0..6 {
            let (sn, cs) = (std::f64::consts::TAU * k as f64 / 6.).sin_cos();
            disc(
                &mut self.shadow,
                [x + 4.1 * sn, y - 0.44, z + 4.1 * cs],
                1,
                -0.085,
                0.16,
                8,
            );
        }
        for axis in [0, 2] {
            let arc: Vec<_> = (-5..=5)
                .map(|i| {
                    let t = i as f64 / 5.;
                    let mut p = [x, y - 0.69 - 0.77 * (1. - t * t), z];
                    p[axis] += t * 3.72;
                    p
                })
                .collect();
            tube(&mut self.alloy, &arc, 0.117);
        }
        let c = x + 9.33;
        block(&mut self.edging, [c, y - 0.11, z], [6.54, 0.2, 9.85]);
        block(&mut self.shadow, [c, y - 0.68, z], [4.54, 1.21, 4.74]);
        for h in [-1., 1.] {
            let w = z + h * 1.9;
            tube(
                &mut self.alloy,
                &[
                    [c - 3., y - 0.2, w],
                    [c - 2.7, y - 1.84, w],
                    [c + 2.7, y - 1.84, w],
                    [c + 3., y - 0.2, w],
                ],
                0.18,
            );
        }
        tube(
            &mut self.alloy,
            &[
                [c, y - 0.2, z - 4.35],
                [c, y - 1.98, z - 3.5],
                [c, y - 1.98, z + 3.5],
                [c, y - 0.2, z + 4.35],
            ],
            0.18,
        );
    }

    pub(super) fn restraints(&mut self, point: &impl Fn(f64, f64) -> Point) {
        // A dyed edge woven into the belt and two sewn diagonal load paths.
        for i in 0..11 {
            let p = |k: usize, d: f64| {
                let mut v = point(k as f64 / 11., 4. / 7.);
                v[1] += d;
                v[2] -= 0.21;
                world(v)
            };
            self.stripe
                .quad(p(i, -0.46), p(i + 1, -0.46), p(i + 1, 0.46), p(i, 0.46));
        }
        for side in [-1., 1.] {
            let p = |v: f64, d: f64| {
                let mut t = point(0.5 + side * (0.29 + 0.21 * v), v);
                t[0] += d;
                t[2] -= 0.34;
                t
            };
            for i in 0..8 {
                let f = i as f64 / 8.;
                let t = f + 0.125;
                self.canvas.quad(
                    world(p(f, -0.44)),
                    world(p(t, -0.44)),
                    world(p(t, 0.44)),
                    world(p(f, 0.44)),
                );
            }
            let [x, y, z] = p(0.44, 0.);
            block(&mut self.alloy, [x, y, z - 0.07], [2.26, 1.88, 0.41]);
            block(&mut self.shadow, [x, y, z - 0.3], [1.53, 1.08, 0.16]);
            tube(
                &mut self.zinc,
                &[[x - 0.88, y, z - 0.38], [x + 0.88, y, z - 0.38]],
                0.17,
            );
            for v in [0., 0.5, 1.] {
                let [x, y, z] = point(0.5 + side * 0.5, v);
                let outline: Vec<_> = (0..=12)
                    .map(|k| {
                        let (sn, cs) = (k as f64 * std::f64::consts::TAU / 12.).sin_cos();
                        [x + side * (0.55 + 0.72 * cs), y + 0.62 * sn, z - 0.12]
                    })
                    .collect();
                tube(&mut self.zinc, &outline, 0.141);
            }
        }
    }
}
