//! A single instance is owned by one worker. The host writes one bucket into
//! the reserved scratch area and copies the result out before the next call.
//! All ABI offsets except the address returned by reserve are 32-bit words.

use std::cell::RefCell;

mod lod;

thread_local! {
    static SCRATCH: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
}

const MAX_WORDS: usize = 8 * 1024 * 1024;
const INVALID: f64 = -2.;
const UNCHANGED: f64 = -1.;

/// Return a byte offset, or 0 if this bucket must take the JS path.
#[no_mangle]
pub extern "C" fn reserve(words: usize) -> usize {
    if !(1..=MAX_WORDS).contains(&words) {
        return 0;
    }
    SCRATCH.with(|cell| {
        let mut data = cell.borrow_mut();
        let len = data.len();
        if words > len {
            if data.try_reserve_exact(words - len).is_err() {
                return 0;
            }
            data.resize(words, 0);
        }
        data.as_mut_ptr() as usize
    })
}

/// Input order: positions, optional normals/UV/colors (flags 1/2/4, all f32),
/// indices (u32), slots [start,end), segments [offset,count]. Return the
/// maximum error, -1 for LOD0 only, or -2 for invalid layout. On success the
/// scratch prefix becomes count, indices, segment AABBs (f32), ranges (u32).
/// The host must reacquire memory.buffer after either exported call.
#[no_mangle]
pub extern "C" fn reduce(
    n: usize, ni: usize, slots: usize, segments: usize, flags: u32, colors: usize,
) -> f64 {
    if n > 262_144 || ni > 1_572_864 || ni % 3 != 0 || slots > 262_144 ||
        segments > 131_072 || flags & !7 != 0 || (flags & 4 != 0 && !matches!(colors, 3 | 4))
    {
        return INVALID;
    }
    let normals = if flags & 1 != 0 {3 * n} else {0};
    let uv = if flags & 2 != 0 {2 * n} else {0};
    let color_size = if flags & 4 != 0 {colors} else {0};
    let floats = 3*n + normals + uv + color_size*n;
    let words = floats + ni + 2*slots + 2*segments;
    SCRATCH.with(|cell| {
        let mut data = cell.borrow_mut();
        if data.len() < words.max(1 + ni + 8*segments) {
            return INVALID;
        }
        let (positions, rest) = data[..words].split_at(3*n);
        let (normal, rest) = rest.split_at(normals);
        let (uv, rest) = rest.split_at(uv);
        let (color, rest) = rest.split_at(color_size*n);
        let (indices, rest) = rest.split_at(ni);
        let (slots, segments) = rest.split_at(2*slots);
        let mut end = 0;
        for pair in slots.chunks_exact(2) {
            if pair[0] < end || pair[1] < pair[0] || pair[1] as usize > n {
                return INVALID;
            }
            end = pair[1];
        }
        if indices.iter().any(|&v| v as usize >= n) {
            return INVALID;
        }
        let mut remaining = ni;
        for pair in segments.chunks_exact(2) {
            let count = pair[1] as usize;
            if pair[0] % 3 != 0 || count % 3 != 0 || count > remaining || pair[0] as usize > ni-count {
                return INVALID;
            }
            remaining -= count;
        }
        if data[..floats].iter().any(|&x| !f32::from_bits(x).is_finite()) {
            return INVALID;
        }
        let mesh = lod::Mesh { positions, normal, uv, color, color_size, indices };
        let Some(out) = mesh.reduce(slots, segments) else { return UNCHANGED };
        let len = out.indices.len();
        data[0] = len as u32;
        data[1..1+len].copy_from_slice(&out.indices);
        let start = 1 + len;
        let split = start + out.bounds.len();
        data[start..split].copy_from_slice(&out.bounds);
        data[split..split+out.ranges.len()].copy_from_slice(&out.ranges);
        out.error
    })
}
