//! Lazy service fixtures. No GL state or shared memory with the viewer.
use std::cell::RefCell;
thread_local! {static PACKET:RefCell<Vec<u8>>=const { RefCell::new(Vec::new()) };}
#[no_mangle]
pub extern "C" fn bay_build(index: usize) -> usize {
    let Some(p) = service::PANELS.get(index) else {
        return 0;
    };
    PACKET.with(|store| {
        let mut b = store.borrow_mut();
        b.clear();
        let parts = p.interior();
        b.extend((parts.len() as u32).to_le_bytes());
        for a in parts {
            let m = a.mesh;
            debug_assert!(a.ranges.is_empty() && a.opacity == 1.);
            for n in [
                a.id.len() as u32,
                a.rgb,
                a.roughness.to_bits(),
                a.metalness.to_bits(),
                m.positions.len() as u32,
                m.indices.len() as u32,
            ] {
                b.extend(n.to_le_bytes());
            }
            b.extend(a.id.bytes());
            for v in m
                .positions
                .iter()
                .flatten()
                .chain(m.normals.iter().flatten())
                .chain(m.uvs.iter().flatten())
            {
                b.extend(v.to_le_bytes());
            }
            for i in m.indices {
                b.extend(i.to_le_bytes());
            }
        }
        b.len()
    })
}
#[no_mangle]
pub extern "C" fn bay_data() -> *const u8 {
    PACKET.with(|b| b.borrow().as_ptr())
}
