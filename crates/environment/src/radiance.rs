//! RGBE RLE decodes in linear space, +Y points upwards in the reflection probe.
fn half(v: f32) -> u16 {
    if v <= 0. {
        return 0;
    }
    if v < 2f32.powi(-14) {
        return (v * 16_777_216.).round() as u16;
    }
    ((v.min(65504.).to_bits() - 0x3800_0000 + 0x1000) >> 13) as u16
}
pub fn levels(bytes: &[u8]) -> Result<Vec<Vec<u16>>, &'static str> {
    let err = "Invalid hangar RGBE";
    let mut src = bytes
        .strip_prefix(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 128 +X 256\n")
        .ok_or(err)?
        .iter()
        .copied();
    let (mut w, mut h) = (256usize, 128usize);
    let mut color = vec![[0.; 3]; w * h];
    let mut row = [[0u8; 4]; 256];
    for y in (0..h).rev() {
        for val in [2, 2, 1, 0] {
            if src.next() != Some(val) {
                return Err(err);
            }
        }
        for j in 0..4 {
            let mut rest = &mut row[..];
            while !rest.is_empty() {
                let code = src.next().ok_or(err)? as usize;
                let len = if code > 128 { code - 128 } else { code };
                if len == 0 || len > rest.len() {
                    return Err(err);
                }
                let (run, tail) = rest.split_at_mut(len);
                if code > 128 {
                    let v = src.next().ok_or(err)?;
                    for p in run {
                        p[j] = v
                    }
                } else {
                    for p in run {
                        p[j] = src.next().ok_or(err)?
                    }
                }
                rest = tail;
            }
        }
        for (x, p) in row.iter().enumerate() {
            let f = if p[3] == 0 {
                0.
            } else {
                2f32.powi(p[3] as i32 - 136)
            };
            color[y * w + x] = std::array::from_fn(|i| p[i] as f32 * f);
        }
    }
    let mut levels = Vec::new();
    loop {
        let mut data = Vec::with_capacity(w * h * 4);
        for [r, g, b] in &color[..w * h] {
            data.extend([half(*r), half(*g), half(*b), 0x3c00])
        }
        levels.push(data);
        if w == 1 && h == 1 {
            break;
        }
        let (m, n) = ((w / 2).max(1), (h / 2).max(1));
        for y in 0..n {
            for x in 0..m {
                let p = 2 * (y * w + x);
                let q = if h > 1 { p + w } else { p };
                color[y * m + x] = std::array::from_fn(|j| {
                    (color[p][j] + color[p + 1][j] + color[q][j] + color[q + 1][j]) * 0.25
                });
            }
        }
        (w, h) = (m, n);
    }
    Ok(levels)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn decode_light() {
        let maps = levels(include_bytes!("../../../assets/hangar/hangar-interior.hdr")).unwrap();
        assert_eq!(maps.len(), 9);
        assert_eq!(maps[8].len(), 4);
        assert!(maps[8][0] > 0);
        assert_eq!(half(1.), 0x3c00);
        assert!(levels(b"short").is_err())
    }
}
