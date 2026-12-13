use crate::{linear_rgb, Mat4};

pub const IDENTITY: Mat4 = [
    1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.,
];

pub fn mul(a: Mat4, b: Mat4) -> Mat4 {
    let mut result = [0.; 16];
    for (column, values) in b.as_chunks::<4>().0.iter().enumerate() {
        for row in 0..4 {
            result[column * 4 + row] = a[row] * values[0]
                + a[4 + row] * values[1]
                + a[8 + row] * values[2]
                + a[12 + row] * values[3];
        }
    }
    result
}
fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn norm(v: [f32; 3]) -> [f32; 3] {
    let m = dot(v, v).sqrt();
    if m < 1.0e-8_f32 {
        return [0., 0., 1.];
    };
    v.map(|x| x / m)
}
fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn view_matrix(eye: [f32; 3], target: [f32; 3], up: [f32; 3]) -> Mat4 {
    let z = norm([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
    let mut right = cross(up, z);
    if dot(right, right) < 1.0e-8_f32 {
        right = cross(
            if z[2].abs() < 0.9 {
                [0., 0., -1.]
            } else {
                [1., 0., 0.]
            },
            z,
        );
    }
    let x = norm(right);
    let y = cross(z, x);
    [
        x[0],
        y[0],
        z[0],
        0.,
        x[1],
        y[1],
        z[1],
        0.,
        x[2],
        y[2],
        z[2],
        0.,
        -dot(x, eye),
        -dot(y, eye),
        -dot(z, eye),
        1.,
    ]
}
pub fn perspective(deg: f32, aspect: f32, near: f32, far: f32) -> Mat4 {
    let f = 1. / (deg.to_radians() * 0.5).tan();
    [
        f / aspect,
        0.,
        0.,
        0.,
        0.,
        f,
        0.,
        0.,
        0.,
        0.,
        (near + far) / (near - far),
        -1.,
        0.,
        0.,
        2. * near * far / (near - far),
        0.,
    ]
}
pub fn orthographic(half_width: f32, half_height: f32, near: f32, far: f32) -> Mat4 {
    [
        1. / half_width,
        0.,
        0.,
        0.,
        0.,
        1. / half_height,
        0.,
        0.,
        0.,
        0.,
        2. / (near - far),
        0.,
        0.,
        0.,
        (far + near) / (near - far),
        1.,
    ]
}

#[derive(Clone, Copy, Debug)]
pub struct Light {
    pub toward: [f32; 3],
    pub radiance: [f32; 3],
}
impl Light {
    pub fn new(toward: [f32; 3], srgb: u32, intensity: f32) -> Self {
        Self {
            toward: norm(toward),
            radiance: linear_rgb(srgb).map(|v| v * intensity),
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shadow {
    Off,
    Preview,
    Full,
    ExtremePreview,
    Extreme,
}
impl Shadow {
    pub(crate) fn size(self) -> u32 {
        match self {
            Self::Off => 1,
            Self::Preview => 768,
            Self::Full | Self::ExtremePreview => 2048,
            Self::Extreme => 4096,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Frame {
    pub width: u32,
    pub height: u32,
    /// World to WebGL clip coordinates, column-major.
    pub projection_view: Mat4,
    pub eye: [f32; 3],
    pub near: f32,
    pub far: f32,
    /// Output sRGB (or transparent for CSS background).
    pub clear: [f32; 4],
    pub exposure: f32,
    pub environment: f32,
    pub panorama: Option<crate::TextureId>,
    pub panorama_turns: f32,
    pub reflections: bool,
    pub clearcoat: bool,
    pub lights: [Light; 4],
    pub sky: [f32; 3],
    pub ground: [f32; 3],
    pub shadow: Shadow,
    /// Increment on a change to a shadow caster, including its pose or clipping.
    pub shadow_revision: u64,
    pub lamp_view: Mat4,
    pub bias: f32,
    pub normal_bias: f32,
    pub fog: Option<([f32; 3], f32, f32)>,
}
impl Frame {
    pub fn studio(width: u32, height: u32) -> Self {
        let mut f = Self {
            width,
            height,
            projection_view: IDENTITY,
            eye: [0.; 3],
            near: 0.025,
            far: 450.,
            clear: [210. / 255., 226. / 255., 230. / 255., 1.],
            exposure: 1.03,
            environment: 0.78,
            panorama: None,
            panorama_turns: 0.,
            reflections: true,
            clearcoat: true,
            lights: [
                Light::new([-23., 49., 15.], 0xfff9ed, 1.75),
                Light::new([12., 8., -16.], 0xc3e0f2, 0.60),
                Light::new([-20., 12., -28.], 0xfff8ef, 0.70),
                Light::new([0.; 3], 0, 0.),
            ],
            sky: linear_rgb(0xf0f5f8).map(|v| v * 0.55),
            ground: linear_rgb(0x777a7e).map(|v| v * 0.55),
            shadow: Shadow::Full,
            shadow_revision: 0,
            lamp_view: IDENTITY,
            bias: -0.0005,
            normal_bias: 0.025,
            fog: None,
        };
        f.sun([-23., 49., 15.], 0xfff9ed, 1.75);
        f.look_at([-30., 19., 36.], [0., 3., 0.], 34.);
        f
    }
    pub fn engine(width: u32, height: u32) -> Self {
        let mut f = Self::studio(width, height);
        f.clear = [0.; 4];
        f.exposure = 1.25;
        f.far = 60.;
        f.shadow = Shadow::Off;
        f.sky = linear_rgb(0xe5f5ff).map(|v| v * 1.65);
        f.ground = linear_rgb(0x756e65).map(|v| v * 1.65);
        f.lights[0] = Light::new([-3., 5., 3.], 0xffffff, 2.6);
        f.lights[1] = Light::new([2., 1., -4.], 0xa6ddff, 2.1);
        f.lights[2] = Light::new([2., -1., 3.], 0xffcb9b, 0.9);
        f.look_at([-2., 1.1, 5.], [0., 0., 0.], 27.);
        f
    }
    pub fn look_at(&mut self, eye: [f32; 3], target: [f32; 3], fov: f32) {
        self.eye = eye;
        self.projection_view = mul(
            perspective(
                fov,
                self.width.max(1) as f32 / self.height.max(1) as f32,
                self.near,
                self.far,
            ),
            view_matrix(eye, target, [0., 1., 0.]),
        );
    }
    pub fn sun(&mut self, position: [f32; 3], srgb: u32, intensity: f32) {
        self.lights[0] = Light::new(position, srgb, intensity);
        self.lamp_view = mul(
            orthographic(26., 24., 5., 110.),
            view_matrix(position, [0.; 3], [0., 1., 0.]),
        );
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn projection() {
        let v = view_matrix([0., 0., 2.], [0.; 3], [0., 1., 0.]);
        assert_eq!(v[14], -2.);
        assert_eq!(mul(v, IDENTITY), v);
        let p = perspective(35., 1., 0.025, 60.);
        assert!((p[10] * -0.025 + p[14] + 0.025).abs() < 0.00001);
        assert!((p[10] * -60. + p[14] - 60.).abs() < 0.0001);
        let top = view_matrix([0., 1., 0.], [0.; 3], [0., 1., 0.]);
        assert_eq!(top[0], 1.);
        assert_eq!(top[9], -1.);
    }
}
