//! One bounded incremental element view for each clipped casing. A view
//! shares all original vertex streams. Only retired EBO/VAO names are freed.
use super::*;
use contracts::{NodeId, Ticket};
use section::{Pending, Progress};
#[derive(Default)]
pub(super) struct Settle {
    version: Option<(Side, u8)>,
    generation: u32,
    index: usize,
    pending: Option<Pending>,
    views: Vec<Option<(Option<gfx::MeshId>, bool)>>,
    edges: Vec<Option<gfx::MeshId>>,
}
impl Settle {
    pub fn run(
        &mut self,
        models: &[Assembly],
        target: Option<(Side, u8)>,
        r: &mut Renderer,
    ) -> Result<bool, String> {
        if self.version != target {
            self.index = 0;
            self.pending = None;
            for id in self.edges.drain(..).flatten() {
                r.remove(id);
            }
            for (id, _) in self.views.drain(..).flatten() {
                if let Some(key) = id {
                    r.remove(key);
                }
            }
            self.version = target;
            self.generation = self.generation.wrapping_add(1);
        }
        let Some((side, q)) = target else {
            return Ok(false);
        };
        let Some(m) = models
            .iter()
            .find(|m| m.engine == Some(side) && m.detailed && m.group == Group::Base)
        else {
            return Ok(false);
        };
        self.views.resize(m.parts.len(), None);
        self.edges.resize(m.parts.len(), None);
        let mut budget = 18000usize;
        while self.index < m.parts.len() && budget > 0 {
            let i = self.index;
            let part = &m.parts[i];
            if !section::is_shell(&part.id) || crate::closed::member(&part.id) {
                self.index += 1;
                continue;
            }
            let job = Ticket {
                owner: NodeId {
                    slot: i as u32,
                    generation: self.generation,
                },
                sequence: self.generation,
                revision: q as u32,
            };
            let pending = self
                .pending
                .get_or_insert_with(|| Pending::new(job, q, part.model));
            match pending.step(job, &part.mesh, budget) {
                Progress::More => return Ok(true),
                Progress::Stale => {
                    self.pending = None;
                    return Ok(true);
                }
                Progress::Complete(mut view) => {
                    if view.boundary && part.model == IDENTITY {
                        if let Some((original, edge)) = section::edge_clip(&part.mesh, q) {
                            if !edge.indices.is_empty() {
                                self.edges[i] = Some(r.upload(&edge)?);
                            }
                            view.indices = Some(original);
                            view.boundary = false;
                        }
                    }
                    let key = match view.indices {
                        Some(indices) if indices.is_empty() => {
                            self.views[i] = Some((None, true));
                            self.index += 1;
                            self.pending = None;
                            continue;
                        }
                        Some(indices) => Some(r.index_view(m.template[i].mesh, &indices)?),
                        None => None,
                    };
                    if !view.boundary || key.is_some() {
                        self.views[i] = Some((key, view.boundary));
                    }
                    self.pending = None;
                    self.index += 1;
                    budget = budget
                        .saturating_sub(part.mesh.positions.len() + part.mesh.indices.len() / 3);
                }
            }
        }
        Ok(self.index < m.parts.len())
    }
    pub fn apply(&self, i: usize, d: &mut Draw, out: &mut Vec<Draw>) -> bool {
        if let Some(Some(mesh)) = self.edges.get(i) {
            let mut fragment = *d;
            fragment.mesh = *mesh;
            fragment.planes = [[0.; 4]; 2];
            out.push(fragment);
        }
        if let Some(Some((mesh, boundary))) = self.views.get(i) {
            if let Some(key) = mesh {
                d.mesh = *key;
            } else if *boundary {
                return false;
            }
            if !boundary {
                d.planes = [[0.; 4]; 2];
            }
        }
        true
    }
}
