//! Physical quarter cut. Both engines use the same study geometry and positive scale.
//! A fixed section owns only an index list and the few triangles split by
//! a clipping plane. All other vertex streams stay on the closed mesh.
#![forbid(unsafe_code)]
use contracts::{rotate_x, transform, Mat4, MeshData, Point, Ticket, INCH};
mod edges;
pub use edges::edge_clip;

pub type Planes = [[f32; 4]; 2];
pub fn quadrant(y: f64, z: f64) -> u8 {
    match (y >= 0., z >= 0.) {
        (true, true) => 0,
        (true, false) => 1,
        (false, false) => 2,
        (false, true) => 3,
    }
}
pub fn is_shell(id: &str) -> bool {
    id.starts_with("casing/") || id.starts_with("reverse/")
}
pub fn spins(clock: f64) -> [Mat4; 2] {
    [rotate_x(-clock * 0.79), rotate_x(-clock * 1.31)]
}

/// In the study coordinate system both normals point into the retained shell.
/// Negative signed distance to both halfspaces removes a fragment.
pub fn clip(q: u8, opening: f64) -> Planes {
    clip_at(q, opening, [0.; 3])
}
pub fn clip_at(q: u8, opening: f64, origin: Point) -> Planes {
    if opening <= 0. {
        return [[0.; 4]; 2];
    }
    let vertical = if q & 2 == 0 { 1. } else { -1. };
    let lateral = if q & 3 == 0 || q & 3 == 3 { 1. } else { -1. };
    let sweep = 1.30 * (1. - opening.min(1.)).powi(2);
    [
        [0., -vertical, 0., vertical * origin[1] as f32],
        [0., 0., -lateral, lateral * origin[2] as f32 + sweep as f32],
    ]
}
pub fn discarded(planes: Planes, p: Point) -> bool {
    planes
        .iter()
        .all(|&[a, b, c, w]| a as f64 * p[0] + b as f64 * p[1] + c as f64 * p[2] + (w as f64) < 0.)
}

#[derive(Debug)]
pub struct IndexView {
    /// None keeps the old draw; an empty list hides the draw completely.
    pub indices: Option<Vec<u32>>,
    pub boundary: bool,
}
pub enum Progress {
    More,
    Stale,
    Complete(IndexView),
}
/// Cooperative settling job. The caller assigns a fresh ticket on close, side,
/// quadrant or material change and never swaps a partial element buffer.
pub struct Pending {
    ticket: Ticket,
    planes: Planes,
    model: Mat4,
    distances: Vec<[f64; 2]>,
    next: usize,
    keep: Vec<u32>,
    boundary: bool,
    done: bool,
}
impl Pending {
    pub fn new(ticket: Ticket, q: u8, model: Mat4) -> Self {
        Self {
            ticket,
            planes: clip(q, 1.),
            model,
            distances: Vec::new(),
            next: 0,
            keep: Vec::new(),
            boundary: false,
            done: false,
        }
    }
    pub fn step(&mut self, active: Ticket, mesh: &MeshData, mut budget: usize) -> Progress {
        if active != self.ticket || self.done {
            self.done = true;
            return Progress::Stale;
        }
        let end = mesh
            .positions
            .len()
            .min(self.distances.len().saturating_add(budget));
        for &position in &mesh.positions[self.distances.len()..end] {
            let p = transform(self.model, position.map(f64::from));
            self.distances.push(std::array::from_fn(|i| {
                let d = p[i + 1] * self.planes[i][i + 1] as f64;
                if d.abs() < 0.000003 * INCH {
                    0.
                } else {
                    d
                }
            }));
            budget -= 1;
        }
        if end < mesh.positions.len() {
            return Progress::More;
        }
        for triangle in mesh.indices[self.next..]
            .as_chunks::<3>()
            .0
            .iter()
            .take(budget)
        {
            self.next += 3;
            let mut inside = [false; 2];
            let mut outside = [false; 2];
            for &index in triangle {
                let d = self.distances[index as usize];
                for j in 0..2 {
                    inside[j] |= d[j] < 0.;
                    outside[j] |= d[j] > 0.;
                }
            }
            if inside[0] && inside[1] {
                if !outside[0] && !outside[1] {
                    continue;
                }
                self.boundary = true;
            }
            self.keep.extend_from_slice(triangle);
        }
        if self.next < mesh.indices.len() {
            return Progress::More;
        }
        self.done = true;
        let indices =
            (self.keep.len() < mesh.indices.len()).then(|| std::mem::take(&mut self.keep));
        Progress::Complete(IndexView {
            indices,
            boundary: self.boundary,
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use contracts::{NodeId, Side, IDENTITY};
    fn ticket() -> Ticket {
        Ticket {
            owner: NodeId {
                slot: 7,
                generation: 3,
            },
            sequence: 1,
            revision: 4,
        }
    }
    #[test]
    fn quadrants() {
        for side in [Side::Left, Side::Right] {
            let origin = side.install([0.; 3]);
            for q in 0..4 {
                for y in [-0.5, 0.5] {
                    for z in [-0.5, 0.5] {
                        let point = side.install([1., y, z]);
                        assert_eq!(
                            discarded(clip_at(q, 1., origin), point),
                            q == quadrant(y, z)
                        );
                        assert!(!discarded(clip_at(q, 0., origin), point));
                        assert!(!discarded(clip_at(q, 0.1, origin), point));
                    }
                }
            }
        }
        for spin in spins(1.) {
            assert!(transform(spin, [0., 1., 0.])[2] < 0.)
        }
    }
    #[test]
    fn seam_and_reversal() {
        let src = MeshData {
            positions: vec![
                [0., 1., 0.1],
                [0.2, 0., 0.2],
                [0.3, 1., 0.1],
                [0.4, -1., 0.1],
            ],
            indices: vec![0, 1, 2, 0, 2, 3],
            ..MeshData::default()
        };
        let mut task = Pending::new(ticket(), 0, IDENTITY);
        for _ in 0..5 {
            assert!(matches!(task.step(ticket(), &src, 1), Progress::More));
        }
        let Progress::Complete(view) = task.step(ticket(), &src, 1) else {
            panic!()
        };
        assert!(view.boundary);
        assert_eq!(view.indices.unwrap(), [0, 2, 3]);
        let mut task = Pending::new(ticket(), 0, IDENTITY);
        assert!(matches!(
            task.step(
                Ticket {
                    revision: 8,
                    ..ticket()
                },
                &src,
                1
            ),
            Progress::Stale
        ));
    }
    #[test]
    fn both_engines_preserve_streams() {
        for side in [Side::Left, Side::Right] {
            let engine = powerplant::build(side, false);
            for q in 0..4 {
                let mut culled = 0;
                for p in engine.iter().filter(|p| is_shell(&p.id)) {
                    let mut job = Pending::new(ticket(), q, p.model);
                    let view = loop {
                        match job.step(ticket(), &p.mesh, 512) {
                            Progress::Complete(view) => break view,
                            Progress::More => {}
                            Progress::Stale => panic!(),
                        }
                    };
                    if let Some(indices) = view.indices {
                        assert!(indices
                            .iter()
                            .all(|i| (*i as usize) < p.mesh.positions.len()));
                        culled += p.mesh.indices.len() - indices.len();
                    }
                }
                assert!(culled > 900);
            }
        }
    }
}
