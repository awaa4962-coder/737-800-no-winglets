//! Background element-buffer simplification. The full position/normal/UV
//! buffer, BVH and shadow source always belong to the authoritative mesh.
use super::{Assembly, Draw, Frame, Renderer, APP};
use contracts::MeshData;
use gfx::{MeshId, Shadow};
use jobs::{Key, Packet, Priority, Queue, Ticket, BATCH_LOD, HEADER_LEN, LOD_TOLERANCE};
use std::{cell::Cell, collections::BTreeMap};
thread_local! {static GENERATION:Cell<u32>=const{Cell::new(0)};}
#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "host")]
extern "C" {
    fn dispatch_detail(ptr: *const u8, size: usize) -> u32;
}
fn dispatch(bytes: &[u8]) -> bool {
    #[cfg(target_arch = "wasm32")]
    // The host copies this slice synchronously and replies on a later turn.
    unsafe {
        dispatch_detail(bytes.as_ptr(), bytes.len()) == 1
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = bytes;
        false
    }
}
#[derive(Clone, Copy)]
struct Candidate {
    assembly: usize,
    index: usize,
    parent: MeshId,
}
struct Reduced {
    mesh: MeshId,
    error: f32,
    selected: bool,
}
struct Slot {
    owner: Candidate,
    view: Option<Reduced>,
}
pub(super) struct Detail {
    generation: u32,
    seen: usize,
    next_id: u32,
    slots: BTreeMap<MeshId, Slot>,
    queue: Queue<Candidate>,
    pending: Option<(Ticket, Candidate)>,
    outgoing: Vec<u8>,
    reply: Vec<u8>,
    complete: bool,
    disabled: bool,
    started: bool,
}
impl Default for Detail {
    fn default() -> Self {
        Self {
            generation: GENERATION.with(|v| {
                v.set(v.get().wrapping_add(1));
                v.get()
            }),
            seen: 0,
            next_id: 0,
            slots: BTreeMap::new(),
            queue: Queue::new(1024),
            pending: None,
            outgoing: vec![],
            reply: vec![],
            complete: false,
            disabled: false,
            started: false,
        }
    }
}
fn payload(dst: &mut Vec<u8>, ticket: Ticket, mesh: &MeshData) {
    let n = mesh.positions.len() as u32;
    let count = mesh.indices.len() as u32;
    let bytes = (6 + n as usize * 8 + count as usize + 4) * 4;
    dst.clear();
    dst.reserve(HEADER_LEN + bytes);
    dst.extend(Packet::header(ticket, 0, bytes).unwrap());
    for i in [n, count, 1, 1, 3, 0] {
        dst.extend(i.to_le_bytes())
    }
    for stream in [&mesh.positions, &mesh.normals] {
        for p in stream {
            for x in p {
                dst.extend(x.to_le_bytes());
            }
        }
    }
    for p in &mesh.uvs {
        for x in p {
            dst.extend(x.to_le_bytes());
        }
    }
    for i in &mesh.indices {
        dst.extend(i.to_le_bytes());
    }
    for i in [0, n, 0, count] {
        dst.extend(i.to_le_bytes());
    }
}
fn indices(reply: &[u8], mesh: &MeshData) -> Option<(Vec<u32>, f32)> {
    if reply.len() < 48 {
        return None;
    }
    let error = f64::from_le_bytes(reply[..8].try_into().ok()?);
    let n = u32::from_le_bytes(reply[8..12].try_into().ok()?) as usize;
    if !(0. ..=LOD_TOLERANCE).contains(&error)
        || n == 0
        || !n.is_multiple_of(3)
        || n >= mesh.indices.len()
        || reply.len() != 48 + 4 * n
        || reply[12..16] != 1u32.to_le_bytes()
    {
        return None;
    }
    let (_, items) = reply.split_at(16);
    let (items, metadata) = items.split_at(n * 4);
    if metadata[24..28] != 0u32.to_le_bytes() || metadata[28..32] != (n as u32).to_le_bytes() {
        return None;
    }
    let mut out = Vec::with_capacity(n);
    for word in items.as_chunks::<4>().0 {
        let i = u32::from_le_bytes(*word);
        if i as usize >= mesh.positions.len() {
            return None;
        }
        out.push(i);
    }
    Some((out, error as f32))
}
fn original(models: &[Assembly], source: Candidate) -> Option<&MeshData> {
    let a = models.get(source.assembly)?;
    if a.template.get(source.index)?.mesh != source.parent {
        return None;
    }
    Some(&a.parts.get(source.index)?.mesh)
}
fn choose(bounds: scene::Bounds, frame: &Frame, lod: &mut Reduced) -> bool {
    let pv = frame.projection_view;
    let mut depth = pv[15];
    for i in 0..3 {
        let w = pv[i * 4 + 3];
        depth += w * if w > 0. { bounds.lo[i] } else { bounds.hi[i] };
    }
    let scale = (pv[1] * pv[1] + pv[5] * pv[5] + pv[9] * pv[9]).sqrt() * frame.height as f32 * 0.5;
    // Minimum projected depth includes the whole object. Near-plane crossings
    // and close study views always retain the exact mesh, even for planar fits.
    lod.selected = depth > 2. && lod.error * scale < depth * if lod.selected { 0.75 } else { 0.55 };
    lod.selected
}
impl Detail {
    fn register(&mut self, models: &[Assembly], renderer: &mut Renderer) {
        if self.seen == models.len() {
            return;
        }
        self.slots.retain(|_, s| {
            if original(models, s.owner).is_some() {
                return true;
            }
            if let Some(view) = &s.view {
                renderer.remove(view.mesh)
            }
            false
        });
        for (assembly, m) in models.iter().enumerate().skip(self.seen.min(models.len())) {
            for (index, (part, draw)) in m.parts.iter().zip(&m.template).enumerate() {
                let mesh = &part.mesh;
                if mesh.indices.len() < 900
                    || mesh.indices.len() > 1_572_864
                    || mesh.positions.len() > 262_144
                    || part.opacity < 1.
                    || !part.ranges.is_empty()
                    || self.slots.contains_key(&draw.mesh)
                {
                    continue;
                }
                let owner = Candidate {
                    assembly,
                    index,
                    parent: draw.mesh,
                };
                self.next_id = self.next_id.wrapping_add(1);
                let key = Key {
                    kind: BATCH_LOD,
                    object: self.next_id,
                };
                if self
                    .queue
                    .submit(key, self.generation, 1, 0, Priority::Idle, owner)
                    .is_ok()
                {
                    self.slots.insert(draw.mesh, Slot { owner, view: None });
                }
            }
        }
        self.seen = models.len()
    }
    fn settle(&mut self, models: &[Assembly], r: &mut Renderer) {
        self.complete = false;
        let Some((ticket, source)) = self.pending.take() else {
            return;
        };
        if self.queue.finish(ticket).is_err() {
            return;
        }
        let Ok(response) = Packet::parse(&self.reply) else {
            return;
        };
        if response.ticket != ticket || response.status != 0 {
            return;
        }
        let Some(mesh) = original(models, source) else {
            return;
        };
        let Some(slot) = self.slots.get_mut(&source.parent) else {
            return;
        };
        let Some((indices, error)) = indices(response.payload, mesh) else {
            return;
        };
        if let Ok(mesh) = r.index_view(source.parent, &indices) {
            if let Some(prior) = slot.view.replace(Reduced {
                mesh,
                error,
                selected: false,
            }) {
                r.remove(prior.mesh);
            }
        }
    }
    pub(super) fn frame(
        &mut self,
        models: &[Assembly],
        draws: &mut [Draw],
        frame: &Frame,
        r: &mut Renderer,
    ) -> bool {
        if !self.started {
            self.started = true;
            return true;
        }
        if self.disabled {
            return false;
        }
        self.register(models, r);
        if self.complete {
            self.settle(models, r);
            self.reply.clear();
        }
        if self.pending.is_none() {
            while let Some(job) = self.queue.take(true, true) {
                let Some(src) = original(models, job.input) else {
                    let _ = self.queue.finish(job.ticket);
                    continue;
                };
                payload(&mut self.outgoing, job.ticket, src);
                if !dispatch(&self.outgoing) {
                    self.disabled = true;
                    let _ = self.queue.finish(job.ticket);
                    return false;
                }
                self.pending = Some((job.ticket, job.input));
                break;
            }
        }
        // Keep consuming the background queue so the standard preset can
        // resume immediately. Never swap in a reduced mesh in extreme mode.
        if matches!(frame.shadow, Shadow::Extreme | Shadow::ExtremePreview) {
            return false;
        }
        for draw in draws.iter_mut() {
            if draw.range.is_some() {
                continue;
            }
            let Some(s) = self.slots.get_mut(&draw.mesh) else {
                continue;
            };
            let Some(lod) = s.view.as_mut() else { continue };
            if let Some(bounds) = models[s.owner.assembly].scene.bounds(s.owner.index) {
                if choose(bounds, frame, lod) {
                    if draw.cast_shadow && draw.shadow_mesh.is_none() {
                        draw.shadow_mesh = Some(draw.mesh);
                    }
                    draw.mesh = lod.mesh;
                }
            }
        }
        // Worker callbacks wake the host; a pending job never schedules a RAF loop.
        false
    }
}
pub fn detail_alloc(len: u32) -> u32 {
    APP.with(|cell| {
        let mut app = cell.borrow_mut();
        let Some(app) = app.as_mut() else { return 0 };
        let d = &mut app.detail;
        if d.complete || d.pending.is_none() || len < HEADER_LEN as u32 || len > 8 * 1024 * 1024 {
            return 0;
        }
        d.reply.resize(len as usize, 0);
        d.reply.as_mut_ptr() as u32
    })
}
pub fn detail_done(len: u32) {
    APP.with(|cell| {
        if let Some(app) = cell.borrow_mut().as_mut() {
            let d = &mut app.detail;
            if len == 0 || len as usize != d.reply.len() {
                d.disabled = true;
                d.reply.clear();
                return;
            }
            d.complete = d.pending.is_some();
        }
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_reply_is_not_uploaded() {
        let mesh = MeshData {
            positions: vec![[0.; 3]; 3],
            indices: vec![0, 1, 2, 2, 1, 0],
            ..Default::default()
        };
        let mut reply = vec![0u8; 60];
        reply[8] = 3;
        reply[12] = 1;
        reply[20] = 1;
        reply[24] = 2;
        reply[56] = 3;
        assert!(indices(&reply, &mesh).is_some());
        reply[24] = 99;
        assert!(indices(&reply, &mesh).is_none());
        reply[24] = 2;
        reply[..8].copy_from_slice(&f64::NAN.to_le_bytes());
        assert!(indices(&reply, &mesh).is_none());
    }
}
