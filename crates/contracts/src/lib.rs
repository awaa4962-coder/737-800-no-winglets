//! Units, mesh exchange and typed scene identity. No browser dependencies.
pub type Point = [f64; 3];
pub type Mat4 = [f32; 16];
pub const IDENTITY: Mat4 = [
    1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.,
];
pub const INCH: f64 = 0.0254;
pub const DATUM: Point = [708.5, 694.75, 0.0];
pub const ENGINE_STATION: Point = [496.4, 758.5, 191.5];

/// Wheel-well fairing waterline in inches at the main wheel centre section.
pub fn main_bay_skin(z: f64) -> f64 {
    732.8 + 0.379 * (z * z + 144.).sqrt()
}
pub fn world(p: Point) -> Point {
    std::array::from_fn(|i| (p[i] - DATUM[i]) * INCH)
}
pub fn station(p: Point) -> Point {
    std::array::from_fn(|i| p[i] / INCH + DATUM[i])
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Left,
    Right,
}
impl Side {
    pub const fn sign(self) -> f64 {
        match self {
            Self::Left => 1.,
            Self::Right => -1.,
        }
    }
    pub fn axis(self) -> Point {
        let [x, y, z] = ENGINE_STATION;
        world([x, y, z * self.sign()])
    }
    /// Translate the study frame without introducing negative scale.
    pub fn install(self, study: Point) -> Point {
        let [x, y, z] = self.axis();
        [study[0] + x + 1.42, study[1] + y, study[2] + z]
    }
}

#[derive(Default, Clone, Debug)]
pub struct MeshData {
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub uvs: Vec<[f32; 2]>,
    pub indices: Vec<u32>,
}
impl MeshData {
    pub fn validate(&self) -> Result<(), &'static str> {
        let count = self.positions.len();
        if count == 0 || self.normals.len() != count || self.uvs.len() != count {
            return Err("mismatched vertex streams");
        }
        if self.indices.is_empty()
            || !self.indices.len().is_multiple_of(3)
            || self.indices.iter().any(|&i| i as usize >= count)
        {
            return Err("invalid triangle range");
        }
        if !self
            .positions
            .iter()
            .chain(&self.normals)
            .flatten()
            .chain(self.uvs.iter().flatten())
            .all(|v| v.is_finite())
        {
            return Err("non-finite vertex");
        }
        Ok(())
    }
}

/// Dense runtime handles are distinct from stable inspect IDs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct NodeId {
    pub slot: u32,
    pub generation: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ticket {
    pub owner: NodeId,
    pub sequence: u32,
    pub revision: u32,
}

#[derive(Clone, Debug)]
pub struct MeshRange {
    pub inspect_id: String,
    pub start: u32,
    pub count: u32,
}

#[derive(Clone, Debug)]
pub struct Anchor {
    pub id: String,
    pub point: Point,
    pub axis: Point,
}

#[derive(Clone, Debug)]
pub struct ApertureSpec {
    pub id: String,
    pub perimeter: Vec<Point>,
    pub normals: Vec<Point>,
    pub uvs: Vec<[f32; 2]>,
}

/// One local-space material range. Indices are triangle lists. All model
/// positions use metres; station-space coordinates must be converted upstream.
#[derive(Clone, Debug)]
pub struct Part {
    pub id: String,
    pub mesh: MeshData,
    pub rgb: u32,
    pub roughness: f32,
    pub metalness: f32,
    pub model: Mat4,
    pub opacity: f32,
    pub ranges: Vec<MeshRange>,
}
impl Part {
    pub fn new(id: impl Into<String>, mesh: MeshData, rgb: u32) -> Self {
        Self {
            id: id.into(),
            mesh,
            rgb,
            roughness: 0.48,
            metalness: 0.08,
            model: IDENTITY,
            opacity: 1.,
            ranges: vec![],
        }
    }
    pub fn finish(mut self, roughness: f32, metalness: f32) -> Self {
        self.roughness = roughness;
        self.metalness = metalness;
        self
    }
}

pub fn translation(delta: Point) -> Mat4 {
    let mut matrix = IDENTITY;
    for i in 0..3 {
        matrix[i + 12] = delta[i] as f32;
    }
    matrix
}
pub fn multiply(a: Mat4, b: Mat4) -> Mat4 {
    std::array::from_fn(|i| (0..4).map(|k| a[i % 4 + 4 * k] * b[k + 4 * (i / 4)]).sum())
}
pub fn transform(m: Mat4, p: Point) -> Point {
    std::array::from_fn(|i| {
        m[i + 12] as f64 + (0..3).map(|j| m[i + 4 * j] as f64 * p[j]).sum::<f64>()
    })
}
pub fn rotate_x(angle: f64) -> Mat4 {
    let (s, c) = angle.sin_cos();
    let (s, c) = (s as f32, c as f32);
    [1., 0., 0., 0., 0., c, s, 0., 0., -s, c, 0., 0., 0., 0., 1.]
}

pub type Opening = (&'static str, f64, f64, f64, f64, f64);
/// id, handedness, centre station, sill, width, height
pub const DOORS: [Opening; 10] = [
    ("door-l1", 1., 130., 808.63, 34., 69.5),
    ("door-r1", -1., 116., 808.63, 30., 63.5),
    ("door-l2", 1., 1187., 808.63, 30., 69.5),
    ("door-r2", -1., 1187., 808.63, 30., 62.5),
    ("exit-lf", 1., 589.5, 821.165, 20., 38.),
    ("exit-la", 1., 627.5, 821.165, 20., 38.),
    ("exit-rf", -1., 589.5, 821.165, 20., 38.),
    ("exit-ra", -1., 627.5, 821.165, 20., 38.),
    ("cargo-forward", -1., 268.25, 757.6, 48., 36.7),
    ("cargo-aft", -1., 1032.5, 759.6, 48., 34.4),
];

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn datums_and_installation() {
        assert_eq!(world(DATUM), [0.; 3]);
        for side in [Side::Left, Side::Right] {
            let axis = side.axis();
            assert_eq!(side.install([-1.42, 0., 0.]), axis);
            assert!((station(axis)[0] - 496.4).abs() < 1e-10);
            assert!((axis[2] - side.sign() * 4.8641).abs() < 1e-10);
            let a = side.install([1., 2., 3.]);
            let b = side.install([1., 2., 4.]);
            assert!((b[2] - a[2] - 1.).abs() < 1e-10);
        }
    }
    #[test]
    fn pivot_order() {
        let m = multiply(
            translation([0., 2., -1.]),
            rotate_x(std::f64::consts::FRAC_PI_2),
        );
        assert_eq!(transform(m, [1., 1., 0.]), [1., 2., 0.]);
    }
}
