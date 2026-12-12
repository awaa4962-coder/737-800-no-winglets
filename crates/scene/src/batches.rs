//! Event-driven two-phase replacement. Members remain drawable as original
//! geometry until their LOD0 is ready. Late worker results never republish it.
use contracts::NodeId;
use std::collections::{BTreeMap, BTreeSet};
use visibility::Bounds;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Ord, PartialOrd)]
pub struct Key {
    pub scope: u32,
    pub material: u32,
    pub layout: u16,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Request {
    pub key: Key,
    pub revision: u64,
}
pub struct Segment {
    pub node: NodeId,
    pub start: u32,
    pub count: u32,
    pub bounds: Bounds,
}
pub struct Level {
    pub indices: Vec<u32>,
    pub segments: Vec<Segment>,
    pub error: f32,
}
impl Level {
    /// Recompute bounds from referenced vertices, including neighbours
    /// selected by simplification across original segment edges.
    pub fn checked(mut self, positions: &[[f32; 3]]) -> Option<Self> {
        if !self.error.is_finite() || self.error < 0. {
            return None;
        }
        for s in &mut self.segments {
            let end = s.start.checked_add(s.count)?;
            if !s.count.is_multiple_of(3) {
                return None;
            }
            for &i in self.indices.get(s.start as usize..end as usize)? {
                s.bounds.include(*positions.get(i as usize)?);
            }
        }
        Some(self)
    }
}
#[derive(Default)]
struct Batch {
    members: BTreeSet<NodeId>,
    revision: u64,
    levels: Vec<Level>,
}
#[derive(Default)]
pub struct Batches {
    keys: BTreeMap<NodeId, Key>,
    buckets: BTreeMap<Key, Batch>,
    dirty: BTreeSet<Key>,
    revision: u64,
}
impl Batches {
    fn invalidate(&mut self, key: Key) {
        self.revision += 1;
        let b = self.buckets.get_mut(&key).unwrap();
        if b.members.is_empty() {
            self.buckets.remove(&key);
            self.dirty.remove(&key);
        } else {
            b.revision = self.revision;
            b.levels.clear();
            self.dirty.insert(key);
        }
    }
    pub fn remove(&mut self, id: NodeId) {
        if let Some(old) = self.keys.remove(&id) {
            self.buckets.get_mut(&old).unwrap().members.remove(&id);
            self.invalidate(old);
        }
    }
    pub fn assign(&mut self, id: NodeId, key: Key) {
        if self.keys.get(&id) == Some(&key) {
            return;
        }
        self.remove(id);
        self.keys.insert(id, key);
        self.buckets.entry(key).or_default().members.insert(id);
        self.invalidate(key);
    }
    pub fn next_request(&mut self) -> Option<(Request, Vec<NodeId>)> {
        let key = self.dirty.pop_first()?;
        let b = &self.buckets[&key];
        Some((
            Request {
                key,
                revision: b.revision,
            },
            b.members.iter().copied().collect(),
        ))
    }
    pub fn publish(&mut self, request: Request, index: usize, level: Level) -> bool {
        let Some(b) = self.buckets.get_mut(&request.key) else {
            return false;
        };
        if b.revision != request.revision
            || b.levels.len() != index
            || index > 1
            || level.segments.iter().any(|s| !b.members.contains(&s.node))
        {
            return false;
        }
        b.levels.push(level);
        true
    }
    pub fn levels(&self, key: Key) -> &[Level] {
        self.buckets.get(&key).map_or(&[], |b| &b.levels)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replacing_a_member_keeps_unrelated_indices() {
        let mut b = Batches::default();
        let n = NodeId {
            slot: 1,
            generation: 1,
        };
        let k = Key {
            scope: 1,
            material: 1,
            layout: 0,
        };
        b.assign(n, k);
        let (r, _) = b.next_request().unwrap();
        let level = || Level {
            indices: vec![0, 1, 2],
            segments: vec![Segment {
                node: n,
                start: 0,
                count: 3,
                bounds: Bounds::EMPTY,
            }],
            error: 0.,
        };
        assert!(b.publish(r, 0, level()));
        assert!(b.publish(r, 1, level()));
        let ptr = b.levels(k)[1].indices.as_ptr();
        b.assign(NodeId { slot: 2, ..n }, Key { scope: 2, ..k });
        assert_eq!(ptr, b.levels(k)[1].indices.as_ptr());
        b.remove(n);
        b.assign(n, k);
        assert!(!b.publish(r, 0, level()));
        assert!(b.levels(k).is_empty());
    }
}
