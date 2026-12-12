//! Browser entry points share one Rust lifecycle per wasm instance.
#[no_mangle]
pub extern "C" fn abi_version() -> u32 {
    2
}
#[no_mangle]
pub extern "C" fn start(width: u32, height: u32) {
    app::start(false, width, height)
}
#[no_mangle]
pub extern "C" fn frame(now_ms: f64) -> u32 {
    app::frame(now_ms)
}
#[no_mangle]
pub extern "C" fn resize(width: u32, height: u32) {
    app::resize(width, height)
}
#[no_mangle]
pub extern "C" fn input(kind: u32, a: f32, b: f32, c: f32, d: f32) {
    app::input(kind, a, b, c, d)
}
#[no_mangle]
pub extern "C" fn bitmap_ready(ticket: u32, handle: u32, width: u32, height: u32) {
    app::bitmap_ready(ticket, handle, width, height)
}
#[no_mangle]
pub extern "C" fn asset_alloc(size: usize) -> *mut u8 {
    app::asset_alloc(size)
}
#[no_mangle]
pub extern "C" fn asset_done(ticket: u32, ptr: *mut u8, size: usize) {
    app::asset_done(ticket, ptr, size)
}
#[no_mangle]
pub extern "C" fn detail_alloc(len: u32) -> u32 {
    app::detail_alloc(len)
}
#[no_mangle]
pub extern "C" fn detail_done(len: u32) {
    app::detail_done(len)
}
#[no_mangle]
pub extern "C" fn context_lost() {
    app::context_lost()
}
#[no_mangle]
pub extern "C" fn context_restored() {
    app::context_restored()
}
#[no_mangle]
pub extern "C" fn destroy() {
    app::destroy()
}
