//! Narrow browser ABI. No WebGL or domain state is held by this crate.
#[cfg(target_arch = "wasm32")]
mod browser {
    #[link(wasm_import_module = "host")]
    extern "C" {
        pub fn status(p: *const u8, n: usize);
        pub fn dom(p: *const u8, n: usize, k: *const u8, m: usize, v: *const u8, b: usize);
        pub fn field(p: *const u8, n: usize, out: *mut u8, capacity: usize) -> usize;
        pub fn error(p: *const u8, n: usize);
        pub fn bay(index: usize, out: *mut u8, size: usize) -> usize;
        pub fn now_ms() -> f64;
        pub fn save_data() -> u32;
        pub fn request_asset(p: *const u8, n: usize, ticket: u32, foreground: u32);
        pub fn release_asset(p: *const u8, n: usize);
        pub fn request_image(p: *const u8, n: usize, ticket: u32);
        pub fn request_bitmap(
            key: *const u8,
            key_len: usize,
            commands: *const u8,
            commands_len: usize,
            width: u32,
            height: u32,
            ticket: u32,
        );
    }
}

/// Element selection is limited to static application selectors. The bridge
/// never parses user-supplied markup or script.
pub fn dom(selector: &str, attribute: &str, value: &str) {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        browser::dom(
            selector.as_ptr(),
            selector.len(),
            attribute.as_ptr(),
            attribute.len(),
            value.as_ptr(),
            value.len(),
        )
    }
    #[cfg(not(target_arch = "wasm32"))]
    let _ = (selector, attribute, value);
}

pub fn field(selector: &str) -> String {
    #[cfg(target_arch = "wasm32")]
    {
        let mut bytes = [0; 512];
        let n = unsafe {
            browser::field(
                selector.as_ptr(),
                selector.len(),
                bytes.as_mut_ptr(),
                bytes.len(),
            )
        };
        String::from_utf8_lossy(&bytes[..n.min(bytes.len())]).into_owned()
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = selector;
        String::new()
    }
}

pub fn status(value: &str) {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        browser::status(value.as_ptr(), value.len())
    }
    #[cfg(not(target_arch = "wasm32"))]
    println!("{value}");
}
pub fn error(value: &str) {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        browser::error(value.as_ptr(), value.len())
    }
    #[cfg(not(target_arch = "wasm32"))]
    eprintln!("{value}");
}
pub fn now_ms() -> f64 {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        browser::now_ms()
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        use std::sync::OnceLock;
        use std::time::Instant;
        static ORIGIN: OnceLock<Instant> = OnceLock::new();
        ORIGIN.get_or_init(Instant::now).elapsed().as_secs_f64() * 1000.
    }
}
pub fn save_data() -> bool {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        browser::save_data() != 0
    }
    #[cfg(not(target_arch = "wasm32"))]
    false
}
pub fn request_asset(name: &str, ticket: u32, foreground: bool) {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        browser::request_asset(name.as_ptr(), name.len(), ticket, u32::from(foreground))
    }
    #[cfg(not(target_arch = "wasm32"))]
    let _ = (name, ticket, foreground);
}
pub fn release_asset(name: &str) {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        browser::release_asset(name.as_ptr(), name.len())
    }
    #[cfg(not(target_arch = "wasm32"))]
    let _ = name;
}
/// Decode an image embedded in a binary asset. WebGL receives the original
/// glTF row order. The host copies the slice before returning to Wasm.
pub fn request_image(data: &[u8], ticket: u32) {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        browser::request_image(data.as_ptr(), data.len(), ticket)
    }
    #[cfg(not(target_arch = "wasm32"))]
    let _ = (data, ticket);
}
/// Request one bitmap from the browser image decoder and rasterizer. Input
/// strings are copied synchronously before Wasm can mutate or grow its memory.
pub fn request_bitmap(name: &str, commands: &str, width: u32, height: u32, ticket: u32) {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        browser::request_bitmap(
            name.as_ptr(),
            name.len(),
            commands.as_ptr(),
            commands.len(),
            width,
            height,
            ticket,
        )
    }
    #[cfg(not(target_arch = "wasm32"))]
    let _ = (name, commands, width, height, ticket);
}

/// The host copies one trusted pack into this buffer and calls asset_done
/// synchronously. Only accept the exact pending allocation once.
#[derive(Default)]
pub struct ReceiveBuffer(Option<Vec<u8>>);

impl ReceiveBuffer {
    pub fn allocate(&mut self, len: usize) -> *mut u8 {
        if len == 0 || len > 64 * 1024 * 1024 || self.0.is_some() {
            return std::ptr::null_mut();
        }
        self.0.insert(vec![0; len]).as_mut_ptr()
    }
    pub fn take(&mut self, ptr: *mut u8, len: usize) -> Option<Vec<u8>> {
        let buf = self.0.as_mut()?;
        if ptr != buf.as_mut_ptr() || len != buf.len() {
            return None;
        }
        self.0.take()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_spurious_completion() {
        let mut recv = ReceiveBuffer::default();
        let ptr = recv.allocate(2);
        assert!(!ptr.is_null());
        assert!(recv.allocate(3).is_null());
        assert!(recv.take(ptr, 4).is_none());
        assert!(recv.take(std::ptr::null_mut(), 2).is_none());
        assert_eq!(recv.take(ptr, 2), Some(vec![0, 0]));
        assert_eq!(recv.take(ptr, 2), None);
    }
}

/// Synchronous copy only after the independently verified module is ready.
/// Both calls are in one JS turn and the producer only exposes its packet.
#[cfg(target_arch = "wasm32")]
pub fn bay(index: usize) -> Option<Vec<u8>> {
    let size = unsafe { browser::bay(index, std::ptr::null_mut(), 0) };
    if size == 0 || size > 32 * 1024 * 1024 {
        return None;
    }
    let mut data = vec![0; size];
    let copied = unsafe { browser::bay(index, data.as_mut_ptr(), size) };
    (copied == size).then_some(data)
}
