//! Single-stroke paths for the four upper wing stencils. One design unit
//! equals half of the old bitmap font cell. Rasterise at atlas resolution so
//! shallow diagonals and circular strokes stay clean in inspection views.
type Stroke = &'static [(u8, u8)];
const PEN: (u8, u8) = (255, 255);
fn strokes(ch: u8) -> Stroke {
    match ch {
        b'A' => &[(0, 12), (4, 0), (8, 12), PEN, (2, 8), (6, 8)],
        b'D' => &[
            (0, 12),
            (0, 0),
            (4, 0),
            (6, 1),
            (8, 3),
            (8, 9),
            (6, 11),
            (4, 12),
            (0, 12),
        ],
        b'E' => &[(8, 0), (0, 0), (0, 12), (8, 12), PEN, (0, 6), (6, 6)],
        b'F' => &[(8, 0), (0, 0), (0, 12), PEN, (0, 6), (6, 6)],
        b'G' => &[
            (8, 2),
            (6, 0),
            (2, 0),
            (0, 2),
            (0, 10),
            (2, 12),
            (6, 12),
            (8, 10),
            (8, 7),
            (5, 7),
        ],
        b'H' => &[(0, 0), (0, 12), PEN, (0, 6), (8, 6), PEN, (8, 0), (8, 12)],
        b'I' => &[(4, 0), (4, 12)],
        b'J' => &[(8, 0), (8, 10), (6, 12), (2, 12), (0, 10), (0, 9)],
        b'K' => &[(0, 0), (0, 12), PEN, (0, 8), (8, 0), PEN, (3, 5), (8, 12)],
        b'L' => &[(0, 0), (0, 12), (8, 12)],
        b'N' => &[(0, 12), (0, 0), (8, 12), (8, 0)],
        b'O' => &[
            (3, 0),
            (5, 0),
            (7, 1),
            (8, 3),
            (8, 9),
            (7, 11),
            (5, 12),
            (3, 12),
            (1, 11),
            (0, 9),
            (0, 3),
            (1, 1),
            (3, 0),
        ],
        b'P' => &[(0, 12), (0, 0), (6, 0), (8, 2), (8, 4), (6, 6), (0, 6)],
        b'R' => &[
            (0, 12),
            (0, 0),
            (6, 0),
            (8, 2),
            (8, 4),
            (6, 6),
            (0, 6),
            PEN,
            (4, 6),
            (8, 12),
        ],
        b'S' => &[
            (8, 2),
            (6, 0),
            (2, 0),
            (0, 2),
            (0, 4),
            (2, 6),
            (6, 6),
            (8, 8),
            (8, 10),
            (6, 12),
            (2, 12),
            (0, 10),
        ],
        b'T' => &[(0, 0), (8, 0), PEN, (4, 0), (4, 12)],
        b'U' => &[(0, 0), (0, 10), (2, 12), (6, 12), (8, 10), (8, 0)],
        b'V' => &[(0, 0), (4, 12), (8, 0)],
        b'W' => &[(0, 0), (2, 12), (4, 6), (6, 12), (8, 0)],
        b'1' => &[(1, 3), (4, 0), (4, 12), PEN, (1, 12), (7, 12)],
        b'-' => &[(1, 6), (7, 6)],
        b' ' => &[],
        _ => unreachable!("not in the wing stencil set"),
    }
}
pub(super) fn print(
    draw: &mut impl FnMut(usize, usize, usize, usize, u32),
    text: &str,
    cx: usize,
    cy: usize,
    scale: usize,
    color: u32,
) {
    let left = cx - (text.len() * 6 - 1) * scale / 2;
    let d = scale as f64 * 0.5;
    for (i, ch) in text.bytes().enumerate() {
        for pair in strokes(ch).windows(2) {
            let (p, q) = (pair[0], pair[1]);
            if p == PEN || q == PEN {
                continue;
            }
            let centre = |(u, v): (u8, u8)| ((1. + u as f64) * d, (1. + v as f64) * d);
            let (x, y) = centre(p);
            let (u, v) = centre(q);
            let (dx, dy) = (u - x, v - y);
            let d2 = dx * dx + dy * dy;
            let radius2 = (d * 0.91).powi(2);
            let x0 = left + 6 * i * scale;
            let y0 = cy - 7 * scale / 2;
            for j in (y.min(v) - d) as usize..(y.max(v) + d) as usize {
                for k in (x.min(u) - d) as usize..(x.max(u) + d) as usize {
                    let (a, b) = (k as f64 + 0.5 - x, j as f64 + 0.5 - y);
                    let t = ((a * dx + b * dy) / d2).clamp(0., 1.);
                    let (ex, ey) = (a - t * dx, b - t * dy);
                    if ex * ex + ey * ey <= radius2 {
                        draw(x0 + k, y0 + j, 1, 1, color);
                    }
                }
            }
        }
    }
}
