//! Persistent scene selection. Rendering and picking use the same world transforms.
pub mod batches;
use contracts::{multiply, Mat4, MeshRange, NodeId, Part};
use std::cell::OnceCell;
use visibility::Bvh;
pub use visibility::{Bounds, Frustum, Query, Ray, Side, Vec3};

struct Geometry {
    positions: Vec<Vec3>,
    indices: Vec<u32>,
    ranges: Vec<MeshRange>,
    bounds: Bounds,
    bvh: OnceCell<Bvh>,
}
impl Geometry {
    fn new(part: &Part) -> Self {
        Self {
            positions: part.mesh.positions.clone(),
            indices: part.mesh.indices.clone(),
            ranges: part.ranges.clone(),
            bounds: Bounds::points(&part.mesh.positions),
            bvh: OnceCell::new(),
        }
    }
    fn tree(&self) -> &Bvh {
        self.bvh
            .get_or_init(|| Bvh::build(&self.positions, &self.indices))
    }
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum PickMode {
    /// Pick the nearest actual surface.
    Select,
    /// Stop rays without returning a selectable part.
    Block,
    /// Allow rays to reach objects behind, e.g. through glass.
    Through,
}
struct Node {
    geometry: Geometry,
    local: Mat4,
    world: Mat4,
    bounds: Bounds,
    parent: Option<usize>,
    children: Vec<usize>,
    enabled: bool,
    active: bool,
    pick: PickMode,
    clip: [[f32; 4]; 2],
    generation: u32,
    id: String,
}
impl Node {
    fn new(part: &Part) -> Self {
        let geometry = Geometry::new(part);
        let bounds = geometry.bounds.transformed(&part.model);
        Self {
            geometry,
            local: part.model,
            world: part.model,
            bounds,
            parent: None,
            children: Vec::new(),
            enabled: true,
            active: true,
            pick: if part.opacity <= 0. {
                PickMode::Through
            } else {
                PickMode::Select
            },
            clip: [[0.; 4]; 2],
            generation: 1,
            id: part.id.clone(),
        }
    }
}
#[derive(Clone, Copy, Debug)]
pub struct Hit<'a> {
    pub node: NodeId,
    pub inspect_id: &'a str,
    pub offset: u32,
    pub distance: f32,
    pub position: Vec3,
}
#[derive(Default)]
pub struct Scene {
    nodes: Vec<Node>,
    revision: u64,
}
impl Scene {
    pub fn new(parts: &[Part]) -> Self {
        Self {
            nodes: parts.iter().map(Node::new).collect(),
            revision: 1,
        }
    }
    pub fn insert(&mut self, part: &Part) -> NodeId {
        let slot = self.nodes.len();
        self.nodes.push(Node::new(part));
        self.revision += 1;
        NodeId {
            slot: slot as u32,
            generation: 1,
        }
    }
    pub fn replace(&mut self, i: usize, part: &Part) -> Option<NodeId> {
        let n = self.nodes.get_mut(i)?;
        n.id.clone_from(&part.id);
        n.geometry = Geometry::new(part);
        n.local = part.model;
        n.generation = n.generation.checked_add(1)?;
        n.clip = [[0.; 4]; 2];
        n.pick = if part.opacity <= 0. {
            PickMode::Through
        } else {
            PickMode::Select
        };
        let generation = n.generation;
        self.refresh(i);
        Some(NodeId {
            slot: i as u32,
            generation,
        })
    }
    pub fn valid(&self, id: NodeId) -> bool {
        self.nodes
            .get(id.slot as usize)
            .is_some_and(|n| n.generation == id.generation)
    }
    /// Rebuild only dirty subtrees. No traversal is needed for an unchanged local pose.
    fn refresh(&mut self, i: usize) {
        let n = &self.nodes[i];
        let (world, active) = if let Some(parent) = n.parent {
            let p = &self.nodes[parent];
            (multiply(p.world, n.local), p.active && n.enabled)
        } else {
            (n.local, n.enabled)
        };
        let n = &mut self.nodes[i];
        n.world = world;
        n.active = active;
        n.bounds = n.geometry.bounds.transformed(&world);
        self.revision += 1;
        for j in 0..n.children.len() {
            self.refresh(self.nodes[i].children[j]);
        }
    }
    pub fn revision(&self) -> u64 {
        self.revision
    }
    pub fn set_model(&mut self, index: usize, model: Mat4) {
        if let Some(n) = self.nodes.get_mut(index) {
            if n.local != model {
                n.local = model;
                self.refresh(index);
            }
        }
    }
    pub fn set_parent(&mut self, index: usize, parent: Option<usize>) -> bool {
        if index >= self.nodes.len() {
            return false;
        }
        let old = self.nodes[index].parent;
        if old == parent {
            return true;
        }
        let mut ancestor = parent;
        while let Some(i) = ancestor {
            if i == index || i >= self.nodes.len() {
                return false;
            }
            ancestor = self.nodes[i].parent;
        }
        if let Some(i) = old {
            self.nodes[i].children.retain(|&j| j != index);
        }
        if let Some(i) = parent {
            self.nodes[i].children.push(index);
        }
        self.nodes[index].parent = parent;
        self.refresh(index);
        true
    }
    pub fn set_visible(&mut self, i: usize, enabled: bool) {
        if let Some(n) = self.nodes.get_mut(i) {
            if n.enabled != enabled {
                n.enabled = enabled;
                self.refresh(i);
            }
        }
    }
    pub fn set_pick_mode(&mut self, index: usize, mode: PickMode) {
        if let Some(n) = self.nodes.get_mut(index) {
            if n.pick != mode {
                n.pick = mode;
                self.revision += 1;
            }
        }
    }
    pub fn set_clip(&mut self, index: usize, planes: [[f32; 4]; 2]) {
        if let Some(n) = self.nodes.get_mut(index) {
            if n.clip != planes {
                n.clip = planes;
                self.revision += 1;
            }
        }
    }
    pub fn bounds(&self, i: usize) -> Option<Bounds> {
        self.nodes.get(i).map(|n| n.bounds)
    }
    pub fn model(&self, i: usize) -> Option<Mat4> {
        self.nodes.get(i).map(|n| n.world)
    }
    pub fn visible(&self, index: usize, projection_view: Mat4) -> bool {
        self.in_frustum(index, &Frustum::new(projection_view))
    }
    pub fn in_frustum(&self, index: usize, f: &Frustum) -> bool {
        self.nodes
            .get(index)
            .is_some_and(|n| n.active && f.contains(n.bounds))
    }
    /// Called by the idle scheduler. Disabled nodes and stale IDs do no work.
    pub fn prepare_pick(&self, i: usize) {
        if let Some(n) = self.nodes.get(i) {
            if n.active && n.pick != PickMode::Through {
                n.geometry.tree();
            }
        }
    }
    pub fn pick(&self, origin: Vec3, dir: Vec3) -> Option<(usize, f32)> {
        self.hit(Ray::new(origin, dir)?, Query::default())
            .map(|h| (h.node.slot as usize, h.distance))
    }
    pub fn hit(&self, ray: Ray, mut query: Query) -> Option<Hit<'_>> {
        let mut hit = None;
        for (slot, n) in self.nodes.iter().enumerate() {
            if !n.active
                || n.pick == PickMode::Through
                || !n.bounds.intersects(&ray, query.near, query.far)
            {
                continue;
            }
            let Some(local) = ray.to_local(&n.world) else {
                continue;
            };
            let g = &n.geometry;
            let result = g
                .tree()
                .closest(&g.positions, &g.indices, local, query, |_, t| {
                    let [x, y, z] = ray.at(t);
                    !n.clip
                        .iter()
                        .all(|p| x * p[0] + y * p[1] + z * p[2] + p[3] < 0.)
                });
            if let Some((offset, t)) = result {
                query.far = t;
                if n.pick == PickMode::Block {
                    hit = None;
                    continue;
                }
                let inspect_id = g
                    .ranges
                    .iter()
                    .find(|r| offset >= r.start && offset - r.start < r.count)
                    .map_or(n.id.as_str(), |r| r.inspect_id.as_str());
                hit = Some(Hit {
                    node: NodeId {
                        slot: slot as u32,
                        generation: n.generation,
                    },
                    inspect_id,
                    offset,
                    distance: t,
                    position: ray.at(t),
                });
            }
        }
        hit
    }
}
/// Labels fade at the last approach. A highlighted panel outline stays visible.
pub fn leader_opacity(distance: f32) -> f32 {
    let x = ((distance - 3.5) / 0.65).clamp(0., 1.);
    x * x * (3. - 2. * x)
}

#[cfg(test)]
mod tests {
    use super::*;
    use contracts::{translation, MeshData, IDENTITY};
    fn part(z: f64) -> Part {
        let mut p = Part::new(
            "door",
            MeshData {
                positions: vec![[-1., -1., 0.], [1., -1., 0.], [0., 1., 0.]],
                indices: vec![0, 1, 2],
                normals: vec![[0., 0., 1.]; 3],
                uvs: vec![[0.; 2]; 3],
            },
            0xffffff,
        );
        p.ranges.push(MeshRange {
            inspect_id: "latch".into(),
            start: 0,
            count: 3,
        });
        p.model = translation([0., 0., z]);
        p
    }
    #[test]
    fn pick_checks_triangles_not_just_boxes() {
        let mut s = Scene::new(&[part(1.), part(2.)]);
        let ray = Ray::new([0., 0., 5.], [0., 0., -1.]).unwrap();
        let hit = s.hit(ray, Query::default()).unwrap();
        assert_eq!(
            (hit.node.slot, hit.inspect_id, hit.distance),
            (1, "latch", 3.)
        );
        assert_eq!(s.pick([0.9, 0.9, 5.], ray.direction), None);
        s.set_clip(1, [[0., 0., -1., 1.5]; 2]);
        assert_eq!(s.pick(ray.origin, ray.direction), Some((0, 4.)));
        s.set_clip(1, [[0.; 4]; 2]);
        s.set_pick_mode(1, PickMode::Block);
        assert!(s.pick(ray.origin, ray.direction).is_none());
        s.set_pick_mode(1, PickMode::Through);
        assert_eq!(s.pick(ray.origin, ray.direction), Some((0, 4.)));
    }
    #[test]
    fn dirty_subtrees() {
        let mut s = Scene::new(&[part(0.), part(0.)]);
        assert!(s.set_parent(1, Some(0)));
        assert!(!s.set_parent(0, Some(1)));
        let before = s.revision();
        s.set_model(0, IDENTITY);
        assert_eq!(before, s.revision());
        s.set_model(0, translation([7., 0., 0.]));
        assert!(!s.visible(1, IDENTITY));
        s.set_visible(0, false);
        s.set_model(0, IDENTITY);
        assert!(!s.visible(1, IDENTITY));
    }
}
