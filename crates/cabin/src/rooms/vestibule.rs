//! Doorway furniture is fixed to the aircraft, independent of each door leaf.
//! The galley faces and jumpseat stacks are on opposite sides of the aisle.
use super::*;

impl Cabin {
    pub(super) fn vestibule(&mut self, front: bool) {
        let (gx, dx, partition) = if front {
            (95., 1., 156.)
        } else {
            (1216., -1., 1158.)
        };
        let g = |a: f64| gx + dx * a;

        // Flight deck / lavatory door between the two galley monuments.
        wall_x(&mut self.lining, g(-17.), 808.5, -27., 68., 54.);
        rolled(
            &mut self.dark,
            [g(-16.), 841., 0.],
            [1.9, 64.8, 24.9],
            1.9,
            0.29,
        );
        rolled(
            &mut self.shell,
            [g(-14.83), 841., 0.],
            [0.65, 63.5, 23.4],
            1.48,
            0.16,
        );
        for y in [815., 840., 866.] {
            disc(
                &mut self.chrome,
                [g(-14.5), y - 1., -11.55],
                1,
                2.,
                0.25,
                10,
            );
        }
        let plaque = if front { 11 } else { 10 };
        tag_x(&mut self.labels, plaque, [g(-14.42), 852., 0.], 14., 2., dx);
        tag_x(&mut self.labels, 16, [g(-14.42), 849., 0.], 11., 1.8, dx);
        rolled(
            &mut self.dark,
            [g(-14.35), 837., 7.],
            [0.34, 2.5, 5.6],
            0.48,
            0.12,
        );
        disc(
            &mut self.chrome,
            [g(-14.2), 837., 8.8],
            0,
            dx * 0.8,
            0.48,
            12,
        );
        rolled(
            &mut self.chrome,
            [g(-13.45), 837., 7.],
            [0.56, 0.68, 4.15],
            0.31,
            0.12,
        );
        for j in 0..6 {
            block(
                &mut self.dark,
                [g(-14.43), 812.2 + j as f64 * 0.62, 0.],
                [0.18, 0.28, 14.3],
            );
        }
        for s in [-1., 1.] {
            let inset = !front && s < 0.;
            let face = gx - if inset { 5.5 } else { 0. };
            self.kitchen(face, dx, s, front, inset);
            self.jumpseats(partition, -dx, s);
            let (_, _, cx, cy, _, h) = DOORS[if front { 0 } else { 2 } + usize::from(s < 0.)];
            let q = |dx: f64, dy, dep| at(cx + dx * s, cy + h + dy, s, dep);
            both(
                &mut self.shell,
                [
                    q(9.45, 0.63, 3.23),
                    q(-9.45, 0.63, 3.23),
                    q(-9.45, 3.6, 3.23),
                    q(9.45, 3.6, 3.23),
                ],
            );
            signs::plaque(
                &mut self.labels,
                17,
                [
                    q(9., 0.88, 3.55),
                    q(-9., 0.88, 3.55),
                    q(-9., 3.18, 3.55),
                    q(9., 3.18, 3.55),
                ],
            );
            // Recessed ceiling downlights facing the vestibule.
            let p = roof(cx, s, 0.54);
            let [a, y, z] = contracts::station(p);
            disc(&mut self.steel, [a, y + 0.13, z], 1, -0.6, 2.65, 20);
            disc(&mut self.lamps, [a, y - 0.48, z], 1, -0.12, 2.24, 20);
            let at = |offset: f64| [cx + offset, 808.59, s * 12.6];
            tube(&mut self.steel, &[at(-11.), at(11.)], 0.071);
        }
    }

    fn kitchen(&mut self, face: f64, dx: f64, s: f64, front: bool, inset: bool) {
        let x = |a: f64| face + dx * a;
        let z = 24. * s;
        // Starboard aft APU inlet limits the depth of the outside bin.
        // Recesses return into the lining rather than a painted solid block.
        let depth = if inset { 2.42 } else { 16. };

        if inset {
            block(&mut self.lining, [x(-9.1), 838.5, -19.6], [13.4, 60., 13.]);
        }
        block(
            &mut self.lining,
            [x(0.2 - depth), 838.5, z],
            [0.4, 60., 22.],
        );
        for u in [-10.68, 10.68] {
            block(
                &mut self.lining,
                [x(-depth / 2.), 838.5, z + u],
                [depth, 60., 0.64],
            );
            tube(
                &mut self.steel,
                &[[x(0.05), 809., z + u], [x(0.05), 868.2, z + u]],
                0.22,
            );
        }
        block(
            &mut self.dark,
            [x(0.3 - depth), 837.5, z],
            [0.28, 56., 20.7],
        );
        for y in [809.1, 841.5, 868.15] {
            block(&mut self.lining, [x(-depth / 2.), y, z], [depth, 0.74, 21.]);
        }
        // Machined lip and a dark worktop in front of the equipment rack.
        block(
            &mut self.steel,
            [x(1.12 - depth * 0.5), 841.72, z],
            [depth + 2.15, 0.85, 22.24],
        );
        block(
            &mut self.dark,
            [x(1.08 - depth * 0.5), 842.18, z],
            [depth + 1.84, 0.14, 21.75],
        );
        tube(
            &mut self.chrome,
            &[[x(2.21), 842., z - 10.97], [x(2.21), 842., z + 10.97]],
            0.16,
        );
        // Two different lower bays: trolley front with brakes and an open
        // tray slot. The open slot is shallower beside the aft inlet.
        let cart = z - s * 3.65;
        let open = z + s * 6.9;
        block(
            &mut self.lining,
            [x(-depth / 2.), 825.2, z + s * 3.2],
            [depth, 31.1, 0.51],
        );
        for side in [-1., 1.] {
            block(
                &mut self.steel,
                [x(-depth / 2.), 811., open + side * 2.93],
                [depth, 0.62, 0.38],
            );
            block(
                &mut self.chrome,
                [x(-depth / 2.), 837.4, open + side * 2.93],
                [depth, 0.34, 0.38],
            );
            disc(
                &mut self.dark,
                [x(-1.45), 810.6, cart + side * 4.21],
                2,
                1.18,
                1.14,
                12,
            );
        }
        rolled(
            &mut self.steel,
            [x(-1.24), 826.3, cart],
            [2.4, 28.36, 12.68],
            0.62,
            0.19,
        );
        rolled(
            &mut self.dark,
            [x(0.05), 826.33, cart],
            [0.25, 26.64, 11.42],
            0.45,
            0.08,
        );
        rolled(
            &mut self.fabric,
            [x(0.17), 826.36, cart],
            [0.22, 25.55, 10.67],
            0.37,
            0.08,
        );
        tag_x(&mut self.labels, 15, [x(0.36), 828.6, cart], 9.45, 1.64, dx);
        block(&mut self.recess, [x(0.35), 835.9, cart], [0.22, 2.95, 7.35]);
        tube(
            &mut self.steel,
            &[
                [x(0.47), 835.9, cart - 3.],
                [x(0.95), 835.9, cart - 3.],
                [x(0.95), 835.9, cart + 3.],
                [x(0.47), 835.9, cart + 3.],
            ],
            0.22,
        );
        block(
            &mut self.red,
            [x(0.), 811.3, cart - 1.55],
            [1.45, 0.58, 2.47],
        );
        // Red swivel retainers sit in front of each cart, not on its face.
        for dz in [-8.6, -3.8, 2.5, 7.55] {
            self.retainer(x(2.24), dx, 841.57, z + dz, -1.);
        }
        // The upper modules project less than the countertop. Empty bins
        // have a real back and paired rails, beside a coffee or oven insert.
        let appliance = z - s * 3.55;
        let rack = z + s * 6.86;
        block(
            &mut self.lining,
            [x(-depth * 0.5), 855.2, z + s * 3.37],
            [depth, 25.22, 0.54],
        );
        for y in [849.94, 858.22] {
            block(
                &mut self.lining,
                [x(-depth * 0.5), y, rack],
                [depth, 0.52, 6.44],
            );
            for dz in [-2.74, 2.74] {
                block(
                    &mut self.steel,
                    [x(-depth * 0.5), y + 0.41, rack + dz],
                    [depth, 0.32, 0.44],
                );
            }
            self.retainer(x(0.23), dx, y + 0.3, rack, 1.);
        }
        if front && s < 0. {
            // Twin coffee dispensers with a recessed drip tray.
            for dz in [-3.15, 3.15] {
                let p = appliance + dz;
                rolled(
                    &mut self.dark,
                    [x(-0.92), 857.5, p],
                    [1.96, 14.2, 5.92],
                    0.83,
                    0.31,
                );
                rolled(
                    &mut self.steel,
                    [x(0.17), 862.7, p],
                    [0.23, 2.9, 5.26],
                    0.59,
                    0.1,
                );
                disc(&mut self.chrome, [x(0.54), 856., p], 1, -2.75, 0.52, 10);
                disc(
                    &mut self.red,
                    [x(0.15), 859., p + 1.65],
                    0,
                    0.4 * dx,
                    0.41,
                    10,
                );
                block(&mut self.steel, [x(0.58), 850.94, p], [1.22, 0.33, 4.8]);
                for j in -3..=3 {
                    block(
                        &mut self.dark,
                        [x(0.79), 851.15, p + 0.51 * j as f64],
                        [0.67, 0.1, 0.18],
                    );
                }
            }
        } else {
            rolled(
                &mut self.dark,
                [x(-0.96), 855.09, appliance],
                [2.1, 22.28, 13.06],
                0.6,
                0.27,
            );
            rolled(
                &mut self.steel,
                [x(0.23), 853.3, appliance],
                [0.34, 18.37, 12.34],
                0.58,
                0.14,
            );
            let zc = appliance + 2.25 * s;
            disc(
                &mut self.chrome,
                [x(0.42), 855.4, zc],
                0,
                dx * 0.27,
                1.84,
                20,
            );
            disc(
                &mut self.recess,
                [x(0.7), 855.4, zc],
                0,
                dx * 0.12,
                1.49,
                20,
            );
            disc(
                &mut self.chrome,
                [x(0.85), 856.28, zc + 0.6],
                0,
                dx * 0.03,
                0.21,
                8,
            );
            for j in 0..4 {
                block(
                    &mut self.dark,
                    [x(0.46), 845.44 + j as f64 * 0.48, appliance],
                    [0.11, 0.16, 8.92],
                );
            }
            for j in 0..5 {
                disc(
                    if j == 4 {
                        &mut self.amber
                    } else {
                        &mut self.chrome
                    },
                    [x(0.1), 864.74, appliance - 4.7 + j as f64 * 1.64],
                    0,
                    0.26 * dx,
                    0.35,
                    10,
                );
            }
            tag_x(
                &mut self.labels,
                if s > 0. { 13 } else { 14 },
                [x(0.53), 849., appliance],
                7.65,
                1.54,
                dx,
            );
            tube(
                &mut self.chrome,
                &[
                    [x(0.42), 851.5, appliance - 4.65 * s],
                    [x(1.), 852., appliance - 4.65 * s],
                    [x(1.), 859., appliance - 4.65 * s],
                    [x(0.42), 859.5, appliance - 4.65 * s],
                ],
                0.24,
            );
        }
        for k in -2..=2 {
            block(
                &mut self.shell,
                [x(0.1), 867.25, z + 4.1 * k as f64],
                [0.38, 1.04, 3.36],
            );
        }
    }

    fn retainer(&mut self, x: f64, dx: f64, y: f64, z: f64, dir: f64) {
        disc(&mut self.chrome, [x, y, z], 0, dx * 0.58, 0.57, 12);
        rolled(
            &mut self.red,
            [x + dx * 0.62, y + dir * 0.89, z],
            [0.43, 2.66, 0.74],
            0.33,
            0.11,
        );
        disc(
            &mut self.steel,
            [x + dx * 0.84, y, z],
            0,
            dx * 0.13,
            0.24,
            8,
        );
    }

    fn jumpseats(&mut self, x0: f64, dx: f64, s: f64) {
        let x = |u: f64| x0 + dx * u;
        let z = s * 32.;
        rolled(
            &mut self.lining,
            [x0, 841., z],
            [1.5, 64.9, 37.],
            2.58,
            0.37,
        );
        rolled(
            &mut self.shell,
            [x(0.85), 835., z],
            [0.55, 48., 34.25],
            1.44,
            0.15,
        );
        for dz in [-8.15, 8.15] {
            let m = z + dz;
            rolled(
                &mut self.dark,
                [x(1.69), 838., m],
                [2.2, 29.24, 15.99],
                1.53,
                0.82,
            );
            rolled(
                &mut self.fabric,
                [x(2.88), 840.6, m],
                [1.03, 21., 15.25],
                1.38,
                0.47,
            );
            rolled(
                &mut self.dark,
                [x(3.2), 850.76, m],
                [2.98, 8.21, 15.1],
                1.73,
                0.95,
            );
            // Wide fabric restraints, a lap buckle, and the folded seat pan.
            for hand in [-1., 1.] {
                let p = |a: f64, d: f64| {
                    [
                        x(3.43 + a * 0.31),
                        847.12 - 12.4 * a,
                        m + hand * (5.38 - 4.84 * a) + d,
                    ]
                };
                both(
                    &mut self.recess,
                    [p(0., -0.68), p(0., 0.68), p(1., 0.68), p(1., -0.68)].map(world),
                );
            }
            rolled(
                &mut self.chrome,
                [x(3.87), 835.33, m],
                [0.28, 1.98, 2.44],
                0.43,
                0.11,
            );
            rolled(
                &mut self.fabric,
                [x(3.8), 827.2, m],
                [1.98, 13.37, 15.54],
                1.29,
                0.68,
            );
            rolled(
                &mut self.shell,
                [x(4.93), 827.2, m],
                [0.58, 12.88, 15.12],
                1.13,
                0.24,
            );
            block(&mut self.dark, [x(5.24), 832., m], [0.18, 1.32, 8.14]);
            tube(
                &mut self.chrome,
                &[[x(5.37), 832., m - 3.73], [x(5.37), 832., m + 3.73]],
                0.19,
            );
            disc(
                &mut self.steel,
                [x(3.45), 820.8, m - 7.7],
                2,
                15.4,
                0.48,
                12,
            );
        }
        // Upper stowage and cabin crew controls visible from the open door.
        rolled(
            &mut self.dark,
            [x(1.37), 863.55, z],
            [1.32, 11.64, 30.77],
            1.24,
            0.34,
        );
        rolled(
            &mut self.shell,
            [x(2.03), 863.56, z - s * 5.95],
            [0.52, 10.92, 18.02],
            0.94,
            0.21,
        );
        tag_x(
            &mut self.labels,
            12,
            [x(2.36), 863.7, z - s * 5.95],
            12.08,
            1.9,
            dx,
        );
        rolled(
            &mut self.glass,
            [x(2.11), 864.33, z + s * 9.19],
            [0.25, 6.55, 10.44],
            0.52,
            0.1,
        );
        for i in 0..4 {
            disc(
                if i == 3 {
                    &mut self.amber
                } else {
                    &mut self.chrome
                },
                [x(2.03), 859.63, z + s * (5.1 + 2.7 * i as f64)],
                0,
                0.34 * dx,
                0.34,
                8,
            );
        }
    }
}
