//! Single 1024x480 linear-addressed label atlas. Row zero at the top is
//! reserved for the long cargo stencil, each other row shares two notices.
use contracts::Point;
use geometry::Builder;

const ENAMEL: u32 = 0xf3ebd8;
const RED: u32 = 0xa32324;
const WHITE: u32 = 0xfff2d1;
const LABELS: [(&str, u32, u32); 19] = [
    ("EXIT", ENAMEL, RED),
    ("OPEN", ENAMEL, RED),
    ("THIS SIDE DOWN", 0xd7d2b9, 0x832c24),
    ("SLIDE ARMED", 0xc54526, WHITE),
    ("CHECK PRESSURE", 0xe9b82f, 0x252a24),
    ("PULL", ENAMEL, RED),
    (
        "MAX LOAD HEIGHT / NO STOWAGE ABOVE THIS LINE",
        0xac3527,
        WHITE,
    ),
    ("2 IN FIRE CLEARANCE", 0xac3527, WHITE),
    ("FWD BHD", ENAMEL, 0x444844),
    ("AFT BHD", ENAMEL, 0x444844),
    ("LAVATORY", 0x5c656b, WHITE),
    ("FLIGHT DECK", 0x55616a, WHITE),
    ("LIFE VESTS", ENAMEL, 0x504a41),
    ("OVEN 1", 0x39424c, WHITE),
    ("OVEN 2", 0x39424c, WHITE),
    ("STOW & LATCH", ENAMEL, 0x574f47),
    ("CREW ONLY", 0x5a6670, WHITE),
    ("EXIT / SALIDA", ENAMEL, RED),
    ("TO OPEN", ENAMEL, RED),
];
use geometry::glyph;
fn center(i: usize) -> (usize, usize, usize) {
    let pair = i - usize::from(i > 6);
    if i == 6 {
        (512, 456, 1024)
    } else {
        (256 + 512 * (pair % 2), 408 - 48 * (pair / 2), 512)
    }
}
fn spacing(i: usize) -> usize {
    if i == 6 {
        22
    } else {
        24
    }
}
pub fn placard_rgba() -> Vec<u8> {
    let mut pixels = vec![0; 1024 * 480 * 4];
    let mut put = |x: usize, y: usize, c: u32| {
        let start = 4 * (x + y * 1024);
        pixels[start..start + 4].copy_from_slice(&[(c >> 16) as u8, (c >> 8) as u8, c as u8, 255]);
    };
    for (i, &(text, bg, fg)) in LABELS.iter().enumerate() {
        let (cx, cy, width) = center(i);
        for y in cy - 24..cy + 24 {
            for x in cx - width / 2..cx + width / 2 {
                put(x, y, bg)
            }
        }
        let step = spacing(i);
        for (col, c) in text.bytes().enumerate() {
            let x = cx - step * text.len() / 2 + col * step + 1;
            for (j, bits) in glyph(c).into_iter().enumerate() {
                for row in 0..7 {
                    if bits & (1 << row) == 0 {
                        continue;
                    }
                    for u in 0..4 {
                        for v in 0..4 {
                            put(x + j * 4 + u, cy + 13 - row * 4 - v, fg);
                        }
                    }
                }
            }
        }
    }
    pixels
}
pub fn plaque(b: &mut Builder, id: usize, p: [Point; 4]) {
    let (cx, cy, _) = center(id);
    let hw = spacing(id) * LABELS[id].0.len() / 2 + 8;
    let (l, r) = ((cx - hw) as f64 / 1024., (cx + hw) as f64 / 1024.);
    let (bottom, top) = ((cy - 22) as f64 / 480., (cy + 22) as f64 / 480.);
    b.quad_uv(p, [[l, bottom], [r, bottom], [r, top], [l, top]]);
}
#[test]
fn atlas_is_disjoint() {
    let rgba = placard_rgba();
    assert_eq!(rgba.len(), 1024 * 480 * 4);
    for (i, (text, _, _)) in LABELS.iter().enumerate() {
        assert!(spacing(i) * text.len() + 16 < center(i).2);
        for c in text.bytes().filter(|&c| c != b' ') {
            assert_ne!(glyph(c), [0; 5]);
        }
    }
}
