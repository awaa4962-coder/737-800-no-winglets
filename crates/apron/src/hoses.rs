use super::*;
const RADII: [f64; 6] = [0.025, 0.105, 0.018, 0.007, 0.063, 0.052];
const COLOUR: [u32; 6] = [0x242729, 0xefb536, 0x559caa, 0xf27927, 0x22262a, 0x22262a];
const HEAD: [f64; 6] = [0.24, 0.09, 0.085, 0.11, 0.10, 0.11];
pub const STRIDE: usize = 65;

pub(super) struct Ports {
    pub target: [Point; 6],
    pub source: [Point; 6],
    pub dock: [Point; 3],
    pub pit: [Point; 4],
    pub normal: [Point; 6],
}
impl Ports {
    pub fn new() -> Self {
        let panel = |k: usize| service::PANELS.iter().find(|p| p.id == PANELS[k]).unwrap();
        let socket = |k| service::panel::socket(panel(k));
        let normal = |k| {
            let p = panel(k);
            let n = unit(cross(
                sub(p.point(0.1, 0.), p.point(-0.1, 0.)),
                sub(p.point(0., 0.1), p.point(0., -0.1)),
            ));
            if k == 0 {
                scale(n, -1.)
            } else {
                n
            }
        };
        let target = [
            socket(0),
            socket(1),
            socket(2),
            world([703.15, 745.65, -121.85]),
            [-0.01, 0.88, -10.15],
            socket(3),
        ];
        let [a, b, c, ..] = target;
        let pit = [
            [a[0] - 0.36, 0., a[2] - 0.40],
            [b[0] - 0.23, 0., b[2] + 0.30],
            [c[0] + 0.30, 0., c[2] - 0.35],
            [-4.3, 0., -15.6],
        ];
        let base = |i: usize| add(pit[i], [0., -0.16, 0.]);
        let source = [
            base(0),
            base(1),
            base(2),
            [1.6, 0.64, -10.],
            base(3),
            [-0.59, 1.7, -7.82],
        ];
        let sill = |k: usize| {
            let &(_, s, x, y, _, _) = airframe::DOORS.iter().find(|p| p.0 == PANELS[k]).unwrap();
            airframe::skin(x, y, s)
        };
        let dock = [
            [-1.25, 0., -9.05],
            add(sill(4), [0., 0.005, -0.035]),
            add(sill(5), [0., -0.045, 0.047]),
        ];
        Self {
            target,
            source,
            dock,
            pit,
            normal: [
                normal(0),
                normal(1),
                normal(2),
                [1., 0., 0.],
                [0., 0., -1.],
                normal(3),
            ],
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Phase {
    Parked,
    Held,
    Locking,
    Locked,
    Return,
}
pub struct Cable {
    pub mesh: usize,
    pub state: Phase,
    pub near: bool,
    pub taut: bool,
    pub length: f64,
    pub points: [Point; STRIDE],
    tip: Point,
    from: Point,
    park: Point,
    target: Point,
    tip_t: f64,
    updated: bool,
    sides: usize,
}
fn axis_matrix(origin: Point, direction: Point) -> Mat4 {
    let x = unit(direction);
    let z = unit(cross(
        x,
        if x[1].abs() > 0.96 {
            [0., 0., 1.]
        } else {
            [0., 1., 0.]
        },
    ));
    let y = cross(z, x);
    let mut matrix = translation(origin);
    for (j, v) in [x, y, z].iter().enumerate() {
        matrix[j * 4..j * 4 + 3].copy_from_slice(&v.map(|k| k as f32));
    }
    matrix
}
fn attachment(i: usize, ports: &Ports, tip: Point, t: f64) -> [Point; 8] {
    let a = ports.source[i];
    let b = ports.target[i];
    let n = ports.normal[i];
    let end = add(b, scale(n, HEAD[i]));
    let mut p = [a; 8];
    p[7] = end;
    match i {
        1 => {
            p[6] = add(end, scale(n, 0.10));
            let last = p[6];
            for (j, point) in p.iter_mut().enumerate().take(6) {
                let u = j as f64 / 6.;
                *point = mix(a, last, ease(u));
                point[1] = a[1] + (last[1] - a[1]) * u;
            }
        }
        3 => {
            p[1] = add(a, [0.63, -0.10, 0.]);
            p[2] = [(a[0] + 0.97).max(b[0] + 1.05), 0.04, a[2] + 0.16];
            p[3] = [b[0] + 1.13, 0.022, (b[2] + a[2]) * 0.5];
            p[4] = [b[0] + 1.08, 0.04, b[2] - 0.55];
            p[5] = add(b, [0.66, -0.42, -0.32]);
            p[6] = add(b, [0.25, 0., 0.]);
        }
        4 => {
            p[1] = [a[0], 0.26, a[2]];
            p[2] = [a[0] + 0.30, 0.25, a[2] + 0.10];
            p[3] = [a[0] + 0.67, 0.11, a[2] + 0.24];
            p[4] = mix(p[3], b, 0.39);
            p[4][2] -= 0.14;
            p[4][1] = 0.19;
            p[5] = mix(p[3], b, 0.76);
            p[5][1] = 0.22;
            p[6] = add(b, [0., 0., -0.27]);
        }
        5 => {
            p[1] = add(a, [0., 0., 0.43]);
            p[2] = add(mix(a, b, 0.23), [0., -0.23, 0.]);
            p[3] = add(mix(a, b, 0.47), [0.22, -0.52, 0.]);
            p[4] = add(mix(a, b, 0.69), [0.31, -0.68, 0.]);
            p[5] = add(add(b, scale(n, 0.53)), [0., 0., -0.12]);
            p[6] = add(b, scale(n, 0.25));
        }
        _ => {
            p[1] = [a[0], 0.13, a[2]];
            p[2] = [a[0] - 0.4, 0.18, a[2] - 0.4];
            p[3] = [a[0] - 0.65, 0.31, a[2] - 0.6];
            p[4] = add(add(b, scale(n, 0.73)), [-0.16, -0.24, -0.16]);
            p[5] = add(b, scale(n, 0.48));
            p[6] = add(end, scale(n, 0.085));
        }
    }
    if t < 1. {
        let delta = sub(tip, a);
        let d = length(delta).max(0.001);
        let free_end = sub(tip, scale(unit(delta), HEAD[i].min(d * 0.5)));
        let slack = (LENGTHS[i] - d).clamp(0., d * 0.55);
        for (j, u) in p.iter_mut().enumerate() {
            let f = j as f64 / 7.;
            let mut free = mix(a, free_end, f);
            free[1] -= slack * 4. * f * (1. - f);
            if (free[0] - a[0]).hypot(free[2] - a[2]) > 0.17 {
                free[1] = free[1].max(RADII[i] + 0.008)
            }
            *u = mix(free, *u, t);
        }
    }
    p
}
impl Cable {
    pub(super) fn new(i: usize, ports: &Ports, parts: &mut Vec<Part>) -> Self {
        let sides = match i {
            1 => 18,
            3 => 7,
            _ => 10,
        };
        let mesh = parts.len();
        let mut b = Builder::new();
        for j in 0..STRIDE {
            for k in 0..sides {
                let n = b.vertex(
                    [0.; 3],
                    [1., 0., 0.],
                    [j as f64 / 64., k as f64 / sides as f64],
                );
                if j > 0 {
                    let m = if k == sides - 1 {
                        n + 1 - sides as u32
                    } else {
                        n + 1
                    };
                    let l = sides as u32;
                    b.face(n - l, m - l, n);
                    b.face(n, m - l, m);
                }
            }
        }
        parts.push(Part::new(
            format!("apron/hose/{}", LINES[i]),
            b.finish(),
            COLOUR[i],
        ));
        let mut nozzle = Builder::new();
        let r = [0.061, 0.133, 0.027, 0.026, 0.084, 0.082][i];
        nozzle.cylinder([0.; 3], [-HEAD[i], 0., 0.], r, 16);
        for dx in [-0.008, -HEAD[i] + 0.013] {
            nozzle.cylinder([dx, 0., 0.], [dx - 0.012, 0., 0.], r * 1.13, 16);
        }
        if i == 3 {
            for z in [-0.012, 0.012] {
                nozzle.cuboid([-0.03, 0.019, z], [0.06, 0.022, 0.008]);
            }
        }
        if i >= 4 {
            for k in 0..3 {
                let (s, c) = (TAU * k as f64 / 3.).sin_cos();
                nozzle.cylinder(
                    [-0.018, r * s, r * c],
                    [-0.018, r * 1.4 * s, r * 1.4 * c],
                    0.014,
                    7,
                );
            }
        }
        let mut tip = nozzle.finish();
        if i == 1 {
            // The round PCA hose ends in an oval adapter. At lock, local Z
            // follows the fuselage and local Y spans the short flange axis.
            for (p, n) in tip.positions.iter_mut().zip(&mut tip.normals) {
                let t = (1. + p[0] / HEAD[1] as f32).clamp(0., 1.);
                let sy = (0.109 - 0.011 * t) / r as f32;
                let sz = (0.109 + 0.047 * t) / r as f32;
                p[1] *= sy;
                p[2] *= sz;
                let ny = n[1] / sy;
                let nz = n[2] / sz;
                let nx =
                    n[0] + (0.011 * p[1] * ny / sy - 0.047 * p[2] * nz / sz) / (HEAD[1] * r) as f32;
                *n = unit([nx, ny, nz].map(f64::from)).map(|v| v as f32);
            }
        }
        parts.push(
            Part::new(
                format!("apron/tip/{}", LINES[i]),
                tip,
                if i == 0 { 0x33393f } else { 0xb7c3c7 },
            )
            .finish(0.32, 0.66),
        );
        for (name, color, radius) in [("grip", 0xffb323, r + 0.046), ("magnet", 0x21ec8b, 0.17)] {
            let mut ring = Builder::new();
            for axis in [false, true] {
                let circle: [Point; 29] = std::array::from_fn(|j| {
                    let (s, c) = (j as f64 / 28. * TAU).sin_cos();
                    if axis {
                        [s * radius, c * radius, 0.]
                    } else {
                        [s * radius, 0., c * radius]
                    }
                });
                ring.tube(&circle, 0.008, 5);
            }
            parts.push(Part::new(
                format!("apron/{name}/{}", LINES[i]),
                ring.finish(),
                color,
            ));
        }
        let park = add(
            ports.source[i],
            match i {
                3 => [0., 0.03, -0.12],
                5 => [0., 0.03, 0.21],
                _ => [0., 0.085, 0.],
            },
        );
        Self {
            mesh,
            state: Phase::Parked,
            near: false,
            taut: false,
            length: 0.,
            points: [park; STRIDE],
            tip: park,
            park,
            from: park,
            target: ports.target[i],
            tip_t: 0.,
            sides,
            updated: true,
        }
    }
    pub fn occupied(&self) -> bool {
        self.state != Phase::Parked
    }
    pub fn connected(&self) -> bool {
        self.state == Phase::Locked
    }
    fn transition(&mut self, state: Phase) {
        self.from = self.tip;
        self.tip_t = 0.;
        self.near = false;
        self.taut = false;
        self.state = state;
        self.updated = true;
    }
    pub fn stow(&mut self) {
        if self.occupied() && self.state != Phase::Return {
            self.transition(Phase::Return)
        }
    }
    pub fn advance(&mut self, dt: f64) -> bool {
        let locking = self.state == Phase::Locking;
        if !locking && self.state != Phase::Return {
            return false;
        }
        self.tip_t = (self.tip_t + dt / if locking { 0.46 } else { 0.62 }).min(1.);
        self.tip = mix(
            self.from,
            if locking { self.target } else { self.park },
            ease(self.tip_t),
        );
        self.updated = true;
        if self.tip_t == 1. {
            self.state = if locking {
                Phase::Locked
            } else {
                Phase::Parked
            };
        }
        true
    }
    pub(super) fn pose(&mut self, i: usize, ports: &Ports, parts: &mut [Part]) {
        let k = self.mesh;
        parts[k].opacity = if self.occupied() { 1. } else { 0. };
        parts[k + 3].opacity = if self.near { 1. } else { 0. };
        parts[k + 3].model = translation(self.target);
        parts[k + 2].model = translation(self.tip);
        if !self.updated {
            return;
        }
        self.updated = false;
        let blend = match self.state {
            Phase::Locked => 1.,
            Phase::Locking => ease(self.tip_t),
            _ => 0.,
        };
        let guide = attachment(i, ports, self.tip, blend);
        let mut prev = guide[0];
        self.length = 0.;
        for j in 0..STRIDE {
            let f = j as f64 * 7. / (STRIDE - 1) as f64;
            let u = (f as usize).min(6);
            let t = f - u as f64;
            let a = guide[u.saturating_sub(1)];
            let b = guide[u];
            let c = guide[u + 1];
            let d = guide[(u + 2).min(7)];
            let mut p = add(
                mix(b, c, ease(t)),
                scale(
                    add(scale(sub(c, a), 1. - t), scale(sub(b, d), t)),
                    t * (1. - t) * 0.5,
                ),
            );
            if (p[0] - guide[0][0]).hypot(p[2] - guide[0][2]) > 0.20 {
                p[1] = p[1].max(RADII[i] + 0.005)
            }
            self.length += length(sub(p, prev));
            prev = p;
            self.points[j] = p;
        }
        parts[k + 1].model = axis_matrix(self.tip, sub(self.tip, guide[7]));
        let mesh = &mut parts[k].mesh;
        let mut radial = [1., 0., 0.];
        for j in 0..STRIDE {
            let axial = unit(sub(
                self.points[(j + 1).min(STRIDE - 1)],
                self.points[j.saturating_sub(1)],
            ));
            if dot(radial, axial).abs() > 0.98 {
                radial = if axial[1].abs() < 0.97 {
                    [0., 1., 0.]
                } else {
                    [0., 0., 1.]
                };
            }
            let side = unit(cross(axial, radial));
            radial = cross(side, axial);
            let radius = RADII[i]
                * if i == 1 {
                    if j % 2 == 0 {
                        1.07
                    } else {
                        0.97
                    }
                } else {
                    1.
                };
            for l in 0..self.sides {
                let (s, c) = (TAU * l as f64 / self.sides as f64).sin_cos();
                let n = add(scale(radial, c), scale(side, s));
                let row = j * self.sides + l;
                mesh.positions[row] = add(self.points[j], scale(n, radius)).map(|x| x as f32);
                mesh.normals[row] = n.map(|x| x as f32);
            }
        }
    }
}
impl Apron {
    pub fn tip(&self, i: usize) -> Point {
        self.lines[i].tip
    }
    pub fn target(&self, i: usize) -> Point {
        self.ports.target[i]
    }
    pub fn held(&self) -> Option<usize> {
        self.lines.iter().position(|l| l.state == Phase::Held)
    }
    pub fn hit(&self, eye: Point, dir: Point) -> Option<(usize, f64)> {
        (0..6)
            .filter_map(|i| {
                if !self.ready(i) && !self.lines[i].occupied() {
                    return None;
                }
                let v = sub(self.tip(i), eye);
                let d = dot(v, dir);
                (d > 0. && length(sub(v, scale(dir, d))) < RADII[i] + 0.14).then_some((i, d))
            })
            .min_by(|a, b| a.1.total_cmp(&b.1))
    }
    pub(super) fn ready(&self, i: usize) -> bool {
        match i {
            0..=2 => self.lids[i] == 1. && self.lid_wanted[i],
            3 => self.vehicles[0].docked(),
            4 => self.lids[3] == 1. && self.lid_wanted[3],
            5 => self.vehicles[0].docked() && self.platform && self.vehicles[0].lift == 1.,
            _ => false,
        }
    }
    fn allowed(&self, i: usize) -> Check {
        if !self.ready(i) {
            return Err(match i {
                3 => "请先让管线加油车入场并停稳。",
                5 => "请先升起管线车作业平台。",
                _ => "请先打开对应地井盖。",
            });
        }
        if i == 5 && !self.connected(3) {
            return Err("安全拦截：请先完成静电搭接。");
        }
        if i == 5 && !self.connected(4) {
            return Err("安全拦截：请先接通地井供油管。");
        }
        if i == 4 && !self.vehicles[0].docked() {
            return Err("请先让管线加油车入场并停稳。");
        }
        if let Some(j) = SERVICE.iter().position(|&x| x == i) {
            if !self.open[j] || self.request[j] == Some(false) {
                return Err("请先打开对应机身盖板。");
            }
        }
        Ok(())
    }
    pub(super) fn link(&mut self, i: usize) {
        if self.lines[i].state == Phase::Parked && self.allowed(i).is_ok() {
            self.lines[i].transition(Phase::Locking)
        }
    }
    pub fn grab(&mut self, i: usize) -> Check {
        if !self.ready(i) {
            return self.allowed(i);
        }
        if self.paused || self.mode != Demo::Manual {
            return Err("请先恢复手动实操。");
        }
        if self.held().is_some() {
            return Err("请先放下手中的接头。");
        }
        if self.connected(i) {
            match i {
                5 if self.filling => return Err("请先停止注油。"),
                4 if self.lines[5].occupied() => return Err("请先收回翼下压力加油软管。"),
                3 if self.lines[4..].iter().any(Cable::occupied) => {
                    return Err("先收回油管，最后撤静电搭接线。")
                }
                _ => {}
            }
            self.lines[i].stow();
            if i >= 3 {
                self.stop();
                self.valves.fill(false);
            }
            self.message = "接头已拔下，正在收管。";
            return Ok(());
        }
        if self.lines[i].occupied() {
            return Err("请等接头到位。");
        }
        self.lines[i].transition(Phase::Held);
        self.message = "已抓起接头，拖到接口或再次点按锁紧。";
        Ok(())
    }
    pub fn drag(&mut self, dest: Point) -> bool {
        let Some(i) = self.held() else { return false };
        if !dest.into_iter().all(f64::is_finite) {
            return false;
        }
        let origin = self.ports.source[i];
        let delta = sub(dest, origin);
        let limit = LENGTHS[i] - 0.08;
        let allowed = self.allowed(i);
        let l = &mut self.lines[i];
        l.taut = length(delta) > limit;
        l.tip = if l.taut {
            add(origin, scale(unit(delta), limit))
        } else {
            dest
        };
        l.tip[1] = l.tip[1].max(RADII[i] + 0.02);
        l.updated = true;
        let near = length(sub(l.tip, l.target)) <= 0.85;
        l.near = near && allowed.is_ok();
        self.message = if l.taut {
            "软管已达最大长度。"
        } else if near {
            allowed.err().unwrap_or("松手或按 E 锁紧接头。")
        } else {
            "移动到目标接口，按 R 取消。"
        };
        l.near
    }
    pub fn release(&mut self) -> Check {
        let Some(i) = self.held() else {
            return Err("当前未手持接头。");
        };
        let check = self.allowed(i).and(if self.lines[i].near {
            Ok(())
        } else {
            Err("未对准目标接口，接头已收回。")
        });
        if let Err(msg) = check {
            self.lines[i].stow();
            self.message = msg;
            return Err(msg);
        }
        self.lines[i].transition(Phase::Locking);
        self.message = "已对齐接口，正在锁紧。";
        Ok(())
    }
    pub fn cancel(&mut self) {
        if let Some(i) = self.held() {
            self.lines[i].stow();
            self.message = "正在收回接头。";
        }
    }
    pub fn carry(&mut self, eye: Point, dir: Point) -> bool {
        let Some(i) = self.held() else { return false };
        let close = length(sub(self.target(i), eye)) <= 2.4;
        self.drag(add(add(eye, scale(dir, 0.72)), [0., -0.41, 0.]));
        if close {
            let allowed = self.allowed(i);
            self.lines[i].near = allowed.is_ok();
            self.message = allowed.err().unwrap_or("按 E 插接锁紧。");
        }
        !self.lines[i].taut
    }
    pub fn interact(&mut self, eye: Point) -> Check {
        if let Some(i) = self.held() {
            if length(sub(self.target(i), eye)) > 2.4 {
                return Err("请靠近目标接口。");
            }
            self.allowed(i)?;
            self.lines[i].near = true;
            return self.release();
        }
        let mut best = (2.4, 0);
        for (i, p) in self.ports.pit.iter().enumerate() {
            let d = length(sub(*p, eye));
            if d < best.0 && !self.ready(PIT_LINES[i]) {
                best = (d, 110 + i)
            }
        }
        for (i, p) in self.ports.target.iter().enumerate() {
            if let Some(k) = SERVICE.iter().position(|j| *j == i) {
                let d = length(sub(*p, eye));
                if !self.open[k] && d < best.0 {
                    best = (d, 114 + k)
                }
            }
            if self.ready(i) {
                let d = length(sub(self.tip(i), eye));
                if d < best.0 {
                    best = (d, 120 + i)
                }
            }
        }
        if best.1 == 0 {
            return Err("请靠近作业点。");
        }
        self.command(best.1 as u32, 0.)
    }
    pub fn focus(&self, i: usize) -> (Point, f32, f32, f32) {
        if i >= 6 {
            return (
                self.vehicles[(i - 6).min(2)].center(),
                9.,
                if i == 8 { -0.7 } else { 3.85 },
                0.32,
            );
        }
        if i == 5 {
            // Sight up the coupling from inside the platform rail. Looking
            // horizontally along the other hoses would hide the switchgear
            // behind the forward-hinged door and the platform guard.
            let panel = service::PANELS.iter().find(|p| p.id == PANELS[3]).unwrap();
            let (center, r, yaw, pitch) = panel.focus();
            let aim = add(center, scale(self.ports.normal[i], 0.12));
            return (aim, r, yaw, pitch);
        }
        let (r, y, p) = [
            (3.5, 3.92, 0.2),
            (2.1, 0.8, 0.16),
            (3.3, 3.93, 0.16),
            (9.57, 1.57, 0.18),
            (9.4, 1.57, 0.4),
        ][i];
        (mix(self.ports.source[i], self.target(i), 0.5), r, y, p)
    }
}
