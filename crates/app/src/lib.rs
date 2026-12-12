//! Shared host-driven application loop.
mod camera;
mod closed;
#[cfg(feature = "aircraft")]
mod doors;
mod runtime;
#[cfg(feature = "aircraft")]
pub use runtime::{asset_alloc, asset_done, bitmap_ready, detail_alloc, detail_done};
pub use runtime::{context_lost, context_restored, destroy, frame, input, resize, start};

/// Native test harness only. Returns the actual hinge transform for independent ray tests.
#[cfg(all(feature = "aircraft", not(target_arch = "wasm32")))]
pub fn inspection_pose(id: &str, p: f64) -> Option<contracts::Mat4> {
    let mut d = doors::Doors::default();
    d.motion[doors::Doors::index(id)?].position = p;
    d.pose(id)
}
