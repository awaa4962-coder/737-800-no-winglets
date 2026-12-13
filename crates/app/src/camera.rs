//! Orbit gestures in physical canvas pixels. Pointer capture belongs to the host.
use contracts::Side;
use std::f32::consts::{FRAC_PI_2, PI};
#[derive(Clone, Copy)]
struct Contact {
    id: f32,
    xy: [f32; 2],
    start: [f32; 2],
    pan: bool,
}
pub struct Camera {
    pub width: u32,
    pub height: u32,
    pub target: [f32; 3],
    pub radius: f32,
    pub yaw: f32,
    pub pitch: f32,
    pub fov: f32,
    pub lens: [f32; 3],
    pointers: [Option<Contact>; 2],
    pinching: bool,
}
impl Camera {
    pub fn new(width: u32, height: u32, engine: bool) -> Self {
        let mut c = Self {
            width: width.max(1),
            height: height.max(1),
            target: [0.; 3],
            radius: 1.,
            yaw: 0.,
            pitch: 0.,
            fov: 35.,
            lens: [0.; 3],
            pointers: [None; 2],
            pinching: false,
        };
        c.home(engine);
        c
    }
    pub fn home(&mut self, engine: bool) {
        let aspect = self.width as f32 / self.height as f32;
        self.fov = if engine { 35. } else { 32. };
        self.set(
            if engine {
                [0.; 3]
            } else {
                contracts::world([704., 814., 0.]).map(|x| x as f32)
            },
            if engine {
                6.65 * (1.56 / aspect).max(1.)
            } else {
                59. * (1.36 / aspect).max(1.)
            },
            if engine { -0.38 } else { (-0.83f32).atan() },
            if engine {
                0.27
            } else {
                (0.48f32 / 0.83f32.hypot(1.)).atan()
            },
        );
    }
    pub fn engine(&mut self, s: Side) {
        let sign = if s == Side::Left { 1. } else { -1. };
        let target = contracts::world([555., 758.5, 191.5 * sign]).map(|v| v as f32);
        self.fov = 32.;
        self.set(
            target,
            6.7,
            (-0.19_f32).atan2(sign as f32),
            (0.45_f32 / 0.19_f32.hypot(1.)).atan(),
        );
    }
    pub fn set(&mut self, target: [f32; 3], radius: f32, yaw: f32, pitch: f32) {
        self.lens = [0.; 3];
        self.target = target;
        self.radius = radius;
        self.yaw = yaw;
        self.pitch = pitch;
    }
    pub fn eye(&self) -> [f32; 3] {
        let (s, c) = self.yaw.sin_cos();
        let (v, h) = self.pitch.sin_cos();
        let dir = [h * s, v, h * c];
        std::array::from_fn(|i| self.target[i] + dir[i] * self.radius)
    }
    /// Rotate the film plane, then offset the optical centre. Transform
    /// clip coordinates before frustum culling and projected labels.
    pub fn frame_photo(&self, pv: &mut [f32; 16]) {
        if self.lens == [0.; 3] {
            return;
        }
        let [dx, dy, roll] = self.lens;
        let (s, c) = roll.sin_cos();
        let aspect = self.width as f32 / self.height as f32;
        for col in pv.as_chunks_mut::<4>().0 {
            let [x, y, _, w] = *col;
            col[0] = c * x + s * y / aspect + dx * w;
            col[1] = -s * x * aspect + c * y + dy * w;
        }
    }
    pub fn ray(&self, xy: [f32; 2]) -> [f32; 3] {
        let [dx, dy, roll] = self.lens;
        let (s, c) = roll.sin_cos();
        let (hw, hh) = (self.width as f32 * 0.5, self.height as f32 * 0.5);
        let x = xy[0] - (1. + dx) * hw;
        let y = (1. - dy) * hh - xy[1];
        self.ray_from(
            [hw + c * x - s * y, hh - s * x - c * y],
            self.eye(),
            self.target,
            self.fov,
        )
    }
    pub fn ray_from(&self, xy: [f32; 2], eye: [f32; 3], center: [f32; 3], fov: f32) -> [f32; 3] {
        let target = center;
        let forward = geometry::unit(std::array::from_fn(|i| (target[i] - eye[i]) as f64));
        let right = geometry::unit(geometry::cross(forward, [0., 1., 0.]));
        let up = geometry::cross(right, forward);
        let scale = (fov.to_radians() / 2.).tan() / self.height as f32;
        let sx = (2. * xy[0] - self.width as f32) * scale;
        let sy = (self.height as f32 - 2. * xy[1]) * scale;
        geometry::unit(std::array::from_fn(|i| {
            forward[i] + right[i] * sx as f64 + up[i] * sy as f64
        }))
        .map(|x| x as f32)
    }
    pub fn zoom(&mut self, mag: f32) {
        self.radius = (self.radius * mag).clamp(0.23, 145.);
    }
    fn pan(&mut self, dx: f32, dy: f32) {
        let (s, c) = self.yaw.sin_cos();
        let (v, h) = self.pitch.sin_cos();
        let scale = self.radius * 2. * (self.fov.to_radians() / 2.).tan() / self.height as f32;
        self.target[0] += scale * (-dx * c - dy * v * s);
        self.target[1] += scale * dy * h;
        self.target[2] += scale * (dx * s - dy * v * c);
    }
    pub fn is_moving(&self) -> bool {
        self.pointers[0].is_some()
    }
    pub fn gesture(&mut self, k: u32, x: f32, y: f32, b: f32, id: f32) -> Option<[f32; 2]> {
        if k == 5 {
            self.zoom((x.clamp(-600., 600.) * 0.001).exp());
            return None;
        }
        if k == 9 {
            self.pointers = [None; 2];
            self.pinching = false;
            return None;
        }
        let pos = [x, y];
        let dist = |p: [f32; 2], q: [f32; 2]| (p[0] - q[0]).hypot(p[1] - q[1]);
        if k == 1 {
            if let Some(p) = self.pointers.iter_mut().find(|p| p.is_none()) {
                *p = Some(Contact {
                    id,
                    xy: pos,
                    start: pos,
                    pan: b != 0.,
                });
                self.pinching = self.pointers[1].is_some();
            }
            return None;
        }
        let i = self
            .pointers
            .iter()
            .position(|p| p.is_some_and(|p| p.id == id))?;
        let contact = self.pointers[i]?;
        if k == 2 {
            let dx = x - contact.xy[0];
            let dy = y - contact.xy[1];
            if let Some(q) = self.pointers[1 - i] {
                self.zoom((dist(contact.xy, q.xy) / dist(pos, q.xy).max(2.)).clamp(0.5, 2.));
                self.pan(dx * 0.5, dy * 0.5);
            } else if contact.pan {
                self.pan(dx, dy)
            } else {
                let scale = PI / self.height as f32;
                self.yaw -= dx * scale;
                self.pitch = (self.pitch + dy * scale).clamp(-FRAC_PI_2 + 0.002, FRAC_PI_2 - 0.002);
            }
            self.pointers[i] = Some(Contact { xy: pos, ..contact });
        } else if k == 3 || k == 4 {
            self.pointers[i] = None;
            if i == 0 {
                self.pointers.swap(0, 1)
            }
            if k == 3 && !self.pinching && !contact.pan && dist(pos, contact.start) < 5. {
                return Some(pos);
            }
        }
        None
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn optical_roll_and_offsets_match_pick_rays() {
        for (w, h) in [(876, 672), (393, 844)] {
            let mut c = Camera::new(w, h, false);
            for lens in [[0.12, -0.20, 0.026], [-0.5, 0.1, 1.48], [0.; 3]] {
                c.lens = lens;
                let mut frame = gfx::Frame::studio(w, h);
                frame.look_at(c.eye(), c.target, c.fov);
                c.frame_photo(&mut frame.projection_view);
                for pixel in [[81., 128.], [360., 492.]] {
                    let ray = c.ray(pixel);
                    let p: [f32; 3] = std::array::from_fn(|i| c.eye()[i] + ray[i] * c.radius);
                    let project = |i: usize| {
                        let m = &frame.projection_view;
                        p[0] * m[i] + p[1] * m[i + 4] + p[2] * m[i + 8] + m[i + 12]
                    };
                    assert!(
                        ((1. + project(0) / project(3)) * 0.5 * w as f32 - pixel[0]).abs() < 0.01
                    );
                    assert!(
                        ((1. - project(1) / project(3)) * 0.5 * h as f32 - pixel[1]).abs() < 0.01
                    );
                }
            }
        }
    }
    #[test]
    fn pinch_and_blur() {
        let mut c = Camera::new(1280, 720, false);
        let before = c.radius;
        c.gesture(1, 0., 0., 0., 1.);
        c.gesture(1, 50., 0., 0., 2.);
        c.gesture(2, 100., 0., 0., 2.);
        assert_eq!(c.radius, before * 0.5);
        assert!(c.gesture(3, 0., 0., 0., 1.).is_none());
        c.gesture(9, 0., 0., 0., 0.);
        assert!(!c.is_moving());
    }
}
