//! NGJB packet adapter. Only an owned copy ever reaches this arena.
use super::{simplify, SCRATCH};
use jobs::{Packet, BATCH_LOD, HEADER_LEN, LOD_REJECTED, LOD_UNCHANGED};

/// Returns the length in bytes of the response at the original arena offset.
/// A zero result means an unparseable request, including a truncated ticket.
#[no_mangle]
pub extern "C" fn reduce_packet(bytes: usize) -> usize {
    if bytes < HEADER_LEN + 24 || !bytes.is_multiple_of(4) {
        return 0;
    }
    SCRATCH.with(|cell| {
        let mut data = cell.borrow_mut();
        let len = bytes / 4;
        if len > data.len() {
            return 0;
        }
        // The fixed header and dimensions are aligned LE words. Validate the
        // byte count exactly before exposing a sub-slice of the arena to simplify.
        let raw: Vec<_> = data[..len].iter().flat_map(|v| v.to_le_bytes()).collect();
        let Ok(p) = Packet::parse(&raw) else { return 0 };
        if p.ticket.key.kind != BATCH_LOD || p.status != 0 {
            return 0;
        }
        let [n, ni, slots, segments, flags, colour]: [u32; 6] = data[9..15].try_into().unwrap();
        let result = simplify(
            &data[15..len],
            n as usize,
            ni as usize,
            slots as usize,
            segments as usize,
            flags,
            colour as usize,
        );
        let (status, words) = match result {
            Ok(Some(out)) if !out.indices.is_empty() => {
                let need = 13 + out.indices.len() + out.bounds.len() + out.ranges.len();
                if data.len() < need {
                    data.resize(need, 0);
                }
                let bits = out.error.to_bits();
                data[9..13].copy_from_slice(&[
                    bits as u32,
                    (bits >> 32) as u32,
                    out.indices.len() as u32,
                    segments,
                ]);
                let mut k = 13;
                for list in [&out.indices, &out.bounds, &out.ranges] {
                    data[k..k + list.len()].copy_from_slice(list);
                    k += list.len();
                }
                (0, need)
            }
            Ok(_) => (LOD_UNCHANGED, 9),
            Err(_) => (LOD_REJECTED, 9),
        };
        let Ok(head) = Packet::header(p.ticket, status, words * 4 - HEADER_LEN) else {
            return 0;
        };
        for (dst, word) in data[..9].iter_mut().zip(head.as_chunks::<4>().0) {
            *dst = u32::from_le_bytes(*word);
        }
        words * 4
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ticket_round_trip() {
        let ticket = jobs::Ticket {
            key: jobs::Key {
                kind: BATCH_LOD,
                object: 18,
            },
            id: 2,
            generation: 3,
            request: 4,
            revision: 5,
        };
        let mut input = Vec::new();
        let words: [u32; 22] = [
            3,
            3,
            1,
            1,
            0,
            0,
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
        let data: Vec<_> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
        Packet {
            ticket,
            status: 0,
            payload: &data,
        }
        .encode_into(&mut input)
        .unwrap();
        SCRATCH.with(|b| {
            *b.borrow_mut() = input
                .as_chunks::<4>()
                .0
                .iter()
                .copied()
                .map(u32::from_le_bytes)
                .collect()
        });
        assert_eq!(reduce_packet(input.len() - 4), 0);
        assert_eq!(reduce_packet(input.len()), HEADER_LEN);
        let out: Vec<_> = SCRATCH.with(|b| {
            b.borrow()[..9]
                .iter()
                .flat_map(|w| w.to_le_bytes())
                .collect()
        });
        let packet = Packet::parse(&out).unwrap();
        assert_eq!(packet.status, LOD_UNCHANGED);
        assert_eq!(packet.ticket, ticket);
    }
}
