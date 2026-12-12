use super::*;
const BLACK: u32 = 0x202628;
const WHITE: u32 = 0xe6e9e5;
const STEEL: u32 = 0x77858b;
const GOLD: u32 = 0xf4bd36;
const BLUE: u32 = 0x255b77;
fn rz(a: f64) -> Mat4 {
    let (s, c) = (a as f32).sin_cos();
    [c, s, 0., 0., -s, c, 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.]
}
fn ry(a: f64) -> Mat4 {
    let (s, c) = (a as f32).sin_cos();
    [c, 0., -s, 0., 0., 1., 0., 0., s, 0., c, 0., 0., 0., 0., 1.]
}
fn at(v: Point, a: f64) -> Mat4 {
    multiply(translation(v), rz(a))
}
#[derive(Clone, Copy)]
enum Motion {
    Chassis,
    Tire(Point),
    Lamp,
    Deck,
    Arm(f64),
    Boom,
    Rail(f64),
    Bag(usize),
    Step(usize),
    Bridge,
    Foot,
}
struct Track {
    points: Vec<[f64; 3]>,
    total: f64,
}
impl Track {
    fn new(knots: &[[f64; 2]]) -> Self {
        let mut points = vec![[0., knots[0][0], knots[0][1]]];
        let mut total = 0.;
        for i in 0..knots.len() - 1 {
            let p = |j: usize| [knots[j][0], 0., knots[j][1]];
            let a = p(i.saturating_sub(1));
            let b = p(i);
            let c = p(i + 1);
            let d = p((i + 2).min(knots.len() - 1));
            for k in 1..=48 {
                let u = k as f64 / 48.;
                let q = add(
                    mix(b, c, ease(u)),
                    scale(
                        add(scale(sub(c, a), 1. - u), scale(sub(b, d), u)),
                        u * (1. - u) * 0.5,
                    ),
                );
                let [_, x, z] = points[points.len() - 1];
                total += (q[0] - x).hypot(q[2] - z);
                points.push([total, q[0], q[2]]);
            }
        }
        Self { points, total }
    }
    fn point(&self, d: f64) -> Point {
        let i = self
            .points
            .partition_point(|p| p[0] < d)
            .clamp(1, self.points.len() - 1);
        let (a, b) = (self.points[i - 1], self.points[i]);
        let t = ((d - a[0]) / (b[0] - a[0])).clamp(0., 1.);
        let [_, x, z] = mix(a, b, t);
        [x, 0., z]
    }
    fn yaw(&self, d: f64) -> f64 {
        let [x, _, z] = sub(self.point(d + 0.015), self.point(d - 0.015));
        (-z).atan2(x)
    }
}
pub struct Vehicle {
    pub travel: f64,
    pub lift: f64,
    pub rails: f64,
    pub legs: f64,
    pub wanted: bool,
    path: Track,
    kind: usize,
    start: usize,
    motion: Vec<Motion>,
    dock: Point,
    cycle: f64,
}
impl Vehicle {
    pub(super) fn new(kind: usize, ports: &Ports, parts: &mut Vec<Part>) -> Self {
        let dock = ports.dock[kind];
        let [x, _, z] = dock;
        let path = match kind {
            0 => Track::new(&[
                [10., -21.5],
                [8.2, -21.5],
                [6.55, -20.75],
                [5.8, -18.5],
                [5.55, -16.1],
                [4.95, -13.4],
                [3.75, -10.85],
                [1.65, -9.26],
                [0.38, -9.05],
                [-1.25, -9.05],
            ]),
            1 => Track::new(&[
                [-20.6, -16.5],
                [-18.95, -16.5],
                [-15.9, -15.7],
                [-13., -13.6],
                [x - 0.45, -10.55],
                [x, -8.7],
                [x, -7.15],
                [x, z - 3.885],
            ]),
            _ => Track::new(&[
                [-23.6, 17.],
                [-21.95, 17.],
                [-19.1, 16.5],
                [-16.55, 14.8],
                [x + 0.02, 11.6],
                [x, 9.],
                [x, 7.],
                [x, z + 3.283],
            ]),
        };
        let start = parts.len();
        let mut motion = vec![];
        let mut emit = |b: Builder, c: u32, m: Motion| {
            let key = ["dispenser", "belt", "stairs"][kind];
            let tag = if matches!(m, Motion::Lamp) {
                "lamp"
            } else {
                "part"
            };
            parts.push(
                Part::new(format!("apron/{key}/{tag}-{}", motion.len()), b.finish(), c)
                    .finish(0.52, if c == STEEL { 0.72 } else { 0.08 }),
            );
            motion.push(m);
        };
        let [axle, w, r, span] = [
            [1.72, 1.74, 0.36, 5.7],
            [1.30, 1.47, 0.29, 4.34],
            [1.43, 1.68, 0.355, 4.95],
        ][kind];
        let mut metal = Builder::new();
        let mut white = Builder::new();
        let mut black = Builder::new();
        let mut gold = Builder::new();
        let mut blue = Builder::new();
        metal.cuboid([0., 0.4, 0.], [span, 0.24, w]);
        white.cuboid([0., 0.62, 0.], [span - 0.18, 0.21, w + 0.1]);
        for s in [-1., 1.] {
            for x in [-axle, axle] {
                let mut tire = Builder::new();
                tire.cylinder([0., 0., -0.11], [0., 0., 0.11], r, 20);
                for j in 0..12 {
                    let (sn, cs) = (TAU * j as f64 / 12.).sin_cos();
                    tire.cylinder(
                        [sn * r * 0.81, cs * r * 0.81, 0.],
                        [sn * r * 0.99, cs * r * 0.99, 0.116 * s],
                        0.024,
                        5,
                    );
                }
                emit(tire, BLACK, Motion::Tire([x, r, s * w * 0.5]));
                metal.cylinder(
                    [x, r, s * w * 0.5],
                    [x, r, s * (w * 0.5 + 0.117)],
                    r * 0.52,
                    16,
                );
            }
            black.cuboid([s * span * 0.5, 0.43, 0.], [0.1, 0.25, w + 0.05]);
            for j in 0..6 {
                gold.cuboid(
                    [s * (span * 0.5 + 0.052), 0.43, w * (j as f64 / 6. - 0.42)],
                    [0.015, 0.22, 0.12],
                );
            }
        }
        if kind == 1 {
            black.cuboid([0.21, 0.79, -0.65], [0.51, 0.11, 0.45]);
            black.cuboid([-0.025, 1., -0.65], [0.09, 0.41, 0.45]);
            metal.cylinder([0.72, 0.70, -0.64], [0.62, 1.05, -0.64], 0.034, 8);
            blue.cuboid([1.02, 0.78, -0.65], [0.53, 0.27, 0.43]);
            white.cuboid([0.77, 0.74, 0.61], [1.68, 0.32, 0.30]);
            for i in 0..10 {
                black.cuboid([0.12 + i as f64 * 0.13, 0.77, 0.772], [0.072, 0.146, 0.014]);
            }
        } else {
            let cab = kind == 0;
            let x = if cab { 1.81 } else { 0.99 };
            let y = if cab { 2.16 } else { 1.66 };
            let z = if cab { 0. } else { -0.47 };
            let width = if cab { 1.6 } else { 0.79 };
            white.cuboid([x, 0.98, z], [1.42, 0.55, width]);
            blue.cuboid([x, (y + 1.25) * 0.5, z], [1.31, y - 1.25, width - 0.05]);
            white.cuboid([x, y, z], [1.47, 0.09, width + 0.06]);
            for a in [-1., 1.] {
                for b in [-1., 1.] {
                    white.cuboid(
                        [
                            x + a * 0.665,
                            (y + 1.25) * 0.5,
                            z + b * (width * 0.5 - 0.03),
                        ],
                        [0.07, y - 1.25, 0.07],
                    );
                }
            }
            for s in [-1., 1.] {
                blue.cuboid([x, 1., z + s * (width * 0.5 + 0.007)], [1.4, 0.11, 0.012]);
            }
        }
        let mut lamp = Builder::new();
        let p = [[1.81, 2.20, 0.57], [1.29, 0.997, 0.62], [1.30, 1.71, -0.53]][kind];
        lamp.cylinder(p, add(p, [0., 0.14, 0.]), 0.095, 12);
        emit(lamp, 0xff9f19, Motion::Lamp);
        match kind {
            0 => {
                white.cuboid([-0.56, 1.16, 0.62], [1.10, 0.89, 0.52]);
                black.cuboid([-0.56, 1.1, 0.895], [0.72, 0.18, 0.035]);
                for i in 0..3 {
                    let x = -0.88 + i as f64 * 0.32;
                    metal.cylinder([x, 1.4, 0.87], [x, 1.4, 0.92], 0.115, 16);
                    white.cylinder([x, 1.4, 0.92], [x, 1.4, 0.93], 0.087, 16);
                    black.cylinder([x, 1.4, 0.934], [x + 0.035, 1.45, 0.934], 0.008, 6);
                }
                for s in [-1., 1.] {
                    metal.cylinder([-2.03, 1.31, 0.71 * s], [-2.03, 1.31, 0.76 * s], 0.59, 24);
                }
                for j in 0..11 {
                    let z = -0.6 + j as f64 * 0.12;
                    let circle: [Point; 23] = std::array::from_fn(|i| {
                        let (s, c) = (TAU * i as f64 / 22.).sin_cos();
                        [-2.03 + 0.48 * s, 1.31 + 0.48 * c, z]
                    });
                    black.tube(&circle, 0.055, 6);
                }
                metal.cylinder([-1.24, 0.88, 0.73], [-1.24, 0.88, 1.1], 0.109, 12);
                metal.cylinder([-2.85, 0.64, 0.8], [-2.85, 0.64, 0.95], 0.03, 10);
                let mut deck = Builder::new();
                deck.cuboid([-0.38, 0., -0.57], [1.8, 0.12, 0.92]);
                deck.cylinder([-0.66, 0.31, -0.94], [-0.66, 0.31, -1.23], 0.09, 12);
                for z in [-1.01, -0.13] {
                    for x in [-1.25, 0.50] {
                        deck.cylinder([x, 0.055, z], [x, 0.76, z], 0.022, 6);
                    }
                    deck.cylinder([-1.25, 0.76, z], [0.50, 0.76, z], 0.024, 7);
                }
                emit(deck, STEEL, Motion::Deck);
                for s in [-1., 1.] {
                    let mut arm = Builder::new();
                    for z in [-0.89, -0.22] {
                        arm.cuboid([0., 0., z + s * 0.033], [1.64, 0.093, 0.056]);
                    }
                    emit(arm, GOLD, Motion::Arm(s));
                }
            }
            1 => {
                let mut belt = Builder::new();
                belt.cuboid([3., 0., 0.], [6., 0.095, 0.71]);
                emit(belt, BLACK, Motion::Boom);
                let mut boom = Builder::new();
                for s in [-1., 1.] {
                    boom.cuboid([3., -0.042, s * 0.38], [5.96, 0.155, 0.057]);
                    let mut rail = Builder::new();
                    for x in [0.6, 2., 3.55, 5.15] {
                        rail.cylinder([x, 0., 0.], [x, 0.57, 0.], 0.019, 6);
                    }
                    for y in [0.32, 0.57] {
                        rail.cylinder([0.6, y, 0.], [5.15, y, 0.], 0.021, 6);
                    }
                    emit(rail, STEEL, Motion::Rail(s));
                }
                for x in [0.07, 1., 2., 3., 4., 5., 5.95] {
                    boom.cylinder([x, -0.011, -0.385], [x, -0.011, 0.385], 0.053, 10);
                }
                emit(boom, WHITE, Motion::Boom);
                for (i, c) in [0x995b40, 0x34556b, 0x526455, 0xb59158, 0x4a424e]
                    .into_iter()
                    .enumerate()
                {
                    let mut bag = Builder::new();
                    bag.cuboid([0.; 3], [0.4, 0.235, 0.30]);
                    bag.cuboid([0., 0.14, 0.], [0.155, 0.036, 0.024]);
                    emit(bag, c, Motion::Bag(i));
                }
            }
            _ => {
                let mut legs = Builder::new();
                for x in [-1.82, 1.83] {
                    for s in [-1., 1.] {
                        legs.cylinder([x, 0.02, s], [x, 0.46, s], 0.047, 8);
                        legs.cylinder([x, 0., s], [x, 0.048, s], 0.14, 12);
                    }
                }
                emit(legs, STEEL, Motion::Foot);
                let mut upper = Builder::new();
                for s in [-1., 1.] {
                    let z = s * 0.61;
                    let end = if s < 0. { 3.84 } else { 4.72 };
                    upper.cuboid([end * 0.5, 0.26, z], [end, 0.76, 0.061]);
                    upper.cylinder([0.10, 0.70, z], [end, 0.70, z], 0.033, 8);
                }
                emit(upper, WHITE, Motion::Boom);
                for i in 0..15 {
                    let mut step = Builder::new();
                    step.cuboid([0.; 3], [0.39, 0.072, 1.18]);
                    step.cuboid([0.17, -0.081, 0.], [0.036, 0.122, 1.15]);
                    emit(step, STEEL, Motion::Step(i));
                }
                let mut deck = Builder::new();
                deck.cuboid([0.165, -0.035, 0.], [0.33, 0.078, 1.21]);
                deck.cuboid([0.503, -0.035, 0.], [0.354, 0.078, 0.76]);
                deck.cylinder([0.03, 0.68, 0.61], [0.18, 0.68, 0.61], 0.025, 8);
                deck.cylinder([0.03, 0., 0.61], [0.03, 0.68, 0.61], 0.025, 8);
                emit(deck, STEEL, Motion::Bridge);
            }
        }
        for (b, c) in [
            (metal, STEEL),
            (white, WHITE),
            (black, BLACK),
            (gold, GOLD),
            (blue, BLUE),
        ] {
            emit(b, c, Motion::Chassis);
        }
        Self {
            travel: 0.,
            lift: 0.,
            rails: 0.,
            legs: 0.,
            wanted: false,
            path,
            kind,
            start,
            motion,
            dock,
            cycle: 0.,
        }
    }
    pub fn docked(&self) -> bool {
        self.wanted && self.travel == 1.
    }
    pub fn center(&self) -> Point {
        self.path.point(self.travel * self.path.total)
    }
    pub(super) fn advance(
        &mut self,
        dt: f64,
        platform: bool,
        baggage: i8,
        open: bool,
        ask: &mut Option<bool>,
    ) -> bool {
        let drive = dt / if self.kind == 0 { 7. } else { 6. };
        if self.kind == 0 {
            if self.wanted && self.travel < 1. {
                approach(&mut self.travel, true, drive);
                return true;
            }
            if !approach(&mut self.lift, self.wanted && platform, dt / 1.5) {
                return true;
            }
            if !self.wanted && self.travel > 0. {
                approach(&mut self.travel, false, drive);
                return true;
            }
            return false;
        }
        if self.wanted {
            if !approach(&mut self.travel, true, drive) {
                return true;
            }
            if self.kind == 2 && !approach(&mut self.legs, true, dt) {
                return true;
            }
            if !open {
                *ask = Some(true);
                return true;
            }
            if !approach(&mut self.lift, true, dt / 1.6)
                || !approach(&mut self.rails, true, dt / 0.7)
            {
                return true;
            }
            if self.kind == 1 && baggage != 0 {
                self.cycle = (self.cycle + dt * baggage as f64 * 0.74).rem_euclid(9.);
                return true;
            }
        } else if self.travel > 0. {
            if !approach(&mut self.rails, false, dt / 0.7)
                || !approach(&mut self.lift, false, dt / 1.6)
            {
                return true;
            }
            if self.travel == 1. && (open || *ask == Some(true)) {
                *ask = Some(false);
                return true;
            }
            if !approach(&mut self.legs, false, dt) {
                return true;
            }
            approach(&mut self.travel, false, drive);
            return true;
        }
        false
    }
    fn boom(&self) -> (Point, f64) {
        if self.kind == 1 {
            let pitch = ((self.dock[1] - 0.54 - 0.049) / 6.).asin();
            let full = 3.885 - 6. * pitch.cos() + 0.049 * pitch.sin();
            (
                [full - 0.4 * (1. - self.lift), 0.54, 0.],
                0.046 + (pitch - 0.046) * self.lift,
            )
        } else {
            let pitch = ((self.dock[1] - 0.005 - 0.39) / 4.72).asin();
            (
                [
                    3.283 - 0.68 - 4.72 * pitch.cos() - 1.03 * (1. - self.lift),
                    0.39,
                    0.,
                ],
                0.32 + (pitch - 0.32) * self.lift,
            )
        }
    }
    pub fn tip(&self) -> Point {
        let (o, a) = self.boom();
        let mut v = transform(
            at(o, a),
            if self.kind == 1 {
                [6., 0.049, 0.]
            } else {
                [4.72, 0.005, 0.]
            },
        );
        if self.kind == 2 {
            v[0] += 0.68;
        }
        transform(
            multiply(
                translation(self.center()),
                ry(self.path.yaw(self.travel * self.path.total)),
            ),
            v,
        )
    }
    pub(super) fn pose(&self, parts: &mut [Part], clock: f64, dusk: bool) {
        let d = self.travel * self.path.total;
        let parent = multiply(translation(self.center()), ry(self.path.yaw(d)));
        let (o, a) = self.boom();
        let boom = at(o, a);
        let curvature = (self.path.yaw(d + 0.2) - self.path.yaw(d - 0.2)).sin() / 0.4;
        for (k, m) in self.motion.iter().enumerate() {
            let p = &mut parts[self.start + k];
            p.opacity = 1.;
            let local = match *m {
                Motion::Chassis => IDENTITY,
                Motion::Lamp => {
                    let phase = (clock * 1.9 + self.kind as f64 * 0.33).fract();
                    p.rgb = if dusk && (phase - 0.5).abs() < 0.15 {
                        0xffdc31
                    } else {
                        0xe27711
                    };
                    IDENTITY
                }
                Motion::Tire(q) => {
                    let steer = if q[0] > 0. {
                        (2. * q[0] * curvature)
                            .atan2(1. - q[2] * curvature)
                            .clamp(-0.66, 0.66)
                    } else {
                        0.
                    };
                    multiply(translation(q), multiply(ry(steer), rz(-d / q[1])))
                }
                Motion::Arm(s) => {
                    let h = 0.18 + self.lift * 0.42;
                    at([-0.38, 0.79 + h * 0.5, 0.], s * (h / 1.64).asin())
                }
                Motion::Deck => translation([0., 0.97 + 0.42 * self.lift, 0.]),
                Motion::Boom => boom,
                Motion::Rail(s) => multiply(
                    boom,
                    multiply(
                        translation([0., 0.049, s * 0.383]),
                        rotate_x(-s * (1. - self.rails) * 1.1),
                    ),
                ),
                Motion::Bag(j) => {
                    let x = (self.cycle + j as f64 * 1.8).rem_euclid(9.) - 0.4;
                    if self.rails < 1. || x < 0. || x > 5.8 {
                        p.opacity = 0.;
                    }
                    multiply(boom, translation([x, 0.171, 0.]))
                }
                Motion::Step(j) => {
                    let u = 4.72 * (j as f64 + 0.35) / 15.;
                    translation(add(o, [u * a.cos(), u * a.sin(), 0.]))
                }
                Motion::Bridge => translation(add(o, [4.72 * a.cos(), 4.72 * a.sin(), 0.])),
                Motion::Foot => translation([0., 0.31 * (1. - self.legs), 0.]),
            };
            p.model = multiply(parent, local);
        }
    }
}
