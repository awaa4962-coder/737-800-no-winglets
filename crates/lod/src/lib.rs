//! A single instance is owned by one worker. The host writes one bucket into
//! the reserved scratch area and copies the result out before the next call.
//! All ABI offsets except the address returned by reserve are 32-bit words.

use std::cell::RefCell;

mod reducer;
mod transport;
pub use reducer::Output;
pub use transport::reduce_packet;

/// Borrow a worker packet containing f32 streams encoded as IEEE-754 words.
/// This path never needs a host ABI scratch copy or JS fallback.
pub fn simplify(
    words: &[u32],
    n: usize,
    ni: usize,
    slot_count: usize,
    segment_count: usize,
    flags: u32,
    colors: usize,
) -> Result<Option<Output>, &'static str> {
    if n > 262_144
        || ni > 1_572_864
        || !ni.is_multiple_of(3)
        || slot_count > 262_144
        || segment_count > 131_072
        || flags & !7 != 0
        || (flags & 4 != 0 && !matches!(colors, 3 | 4))
    {
        return Err("invalid mesh dimensions");
    }
    let normals = if flags & 1 != 0 { 3 * n } else { 0 };
    let uv_count = if flags & 2 != 0 { 2 * n } else { 0 };
    let color_size = if flags & 4 != 0 { colors } else { 0 };
    let floats = 3 * n + normals + uv_count + color_size * n;
    let len = floats + ni + 2 * slot_count + 2 * segment_count;
    if len > words.len()
        || words[..floats]
            .iter()
            .any(|&x| !f32::from_bits(x).is_finite())
    {
        return Err("truncated or non-finite vertex data");
    }
    let (positions, rest) = words[..len].split_at(3 * n);
    let (normal, rest) = rest.split_at(normals);
    let (uv, rest) = rest.split_at(uv_count);
    let (color, rest) = rest.split_at(color_size * n);
    let (indices, rest) = rest.split_at(ni);
    let (slots, segments) = rest.split_at(2 * slot_count);
    let mut end = 0;
    for pair in slots.as_chunks::<2>().0 {
        if pair[0] != end || pair[1] < pair[0] || pair[1] as usize > n {
            return Err("invalid slot range");
        }
        end = pair[1];
    }
    if end as usize != n || indices.iter().any(|&v| v as usize >= n) {
        return Err("uncovered vertex or index out of bounds");
    }
    // Draw segments may be a subset in visibility order, including empty spans.
    let mut remaining = ni;
    for pair in segments.as_chunks::<2>().0 {
        let count = pair[1] as usize;
        if !pair[0].is_multiple_of(3)
            || !count.is_multiple_of(3)
            || count > remaining
            || pair[0] as usize > ni - count
        {
            return Err("invalid element range");
        }
        remaining -= count;
    }
    let mesh = reducer::Mesh {
        positions,
        normal,
        uv,
        color,
        color_size,
        indices,
    };
    Ok(mesh.reduce(slots, segments))
}

#[test]
fn malformed_streams_are_rejected() {
    let mut words = [
        0,
        0,
        0,
        1f32.to_bits(),
        0,
        0,
        0,
        1f32.to_bits(),
        0,
        0,
        1,
        2,
        0,
        3,
        0,
        3,
    ];
    assert!(matches!(simplify(&words, 3, 3, 1, 1, 0, 0), Ok(None)));
    assert!(simplify(&words[..14], 3, 3, 1, 1, 0, 0).is_err());
    for (at, value) in [(0, f32::NAN.to_bits()), (11, 3), (12, 2), (14, 3), (15, 1)] {
        let old = std::mem::replace(&mut words[at], value);
        assert!(simplify(&words, 3, 3, 1, 1, 0, 0).is_err());
        words[at] = old;
    }
}

thread_local! {
    static SCRATCH: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
}

const MAX_WORDS: usize = 8 * 1024 * 1024;
const INVALID: f64 = -2.;
const UNCHANGED: f64 = -1.;

/// Return a byte offset, or 0 if this bucket must retain LOD0.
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
    n: usize,
    ni: usize,
    slots: usize,
    segments: usize,
    flags: u32,
    colors: usize,
) -> f64 {
    SCRATCH.with(|cell| {
        let mut data = cell.borrow_mut();
        let out = match simplify(&data, n, ni, slots, segments, flags, colors) {
            Err(_) => return INVALID,
            Ok(None) => return UNCHANGED,
            Ok(Some(result)) => result,
        };
        if data.len() < 1 + out.indices.len() + out.bounds.len() + out.ranges.len() {
            return INVALID;
        }
        let len = out.indices.len();
        data[0] = len as u32;
        data[1..1 + len].copy_from_slice(&out.indices);
        let start = 1 + len;
        let split = start + out.bounds.len();
        data[start..split].copy_from_slice(&out.bounds);
        data[split..split + out.ranges.len()].copy_from_slice(&out.ranges);
        out.error
    })
}
