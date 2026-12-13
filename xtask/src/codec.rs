//! Build-time codecs use Node crypto/zlib and optional 7-Zip for Wasm deflate.
//! No npm modules, shell evaluation, network downloads or runtime JS engine.
use super::Result;
use std::{
    io::Write,
    process::{Command, Stdio},
};

pub fn node(script: &str, data: &[u8]) -> Result<Vec<u8>> {
    let mut child = Command::new("node")
        .args(["-e", script])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()?;
    let input = child.stdin.take().unwrap().write_all(data);
    let out = child.wait_with_output()?;
    if !out.status.success() {
        return Err(format!("codec subprocess failed with {}", out.status).into());
    }
    input?;
    Ok(out.stdout)
}

pub fn sha256(data: &[u8]) -> Result<String> {
    let out=node("process.stdout.write(require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync(0)).digest('hex'))",data)?;
    let hash = String::from_utf8(out)?;
    if hash.len() != 64 || !hash.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("invalid digest".into());
    }
    Ok(hash)
}

pub fn gzip(data: &[u8]) -> Result<Vec<u8>> {
    node(include_str!("gzip.cjs"), data)
}

pub fn base64(data: &[u8]) -> String {
    const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for group in data.chunks(3) {
        let a = group[0];
        let b = group.get(1).copied().unwrap_or_default();
        let c = group.get(2).copied().unwrap_or_default();
        out.push(DIGITS[(a >> 2) as usize] as char);
        out.push(DIGITS[((a & 3) << 4 | b >> 4) as usize] as char);
        out.push(if group.len() >= 2 {
            DIGITS[((b & 15) << 2 | c >> 6) as usize] as char
        } else {
            '='
        });
        out.push(if group.len() == 3 {
            DIGITS[(c & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

pub fn quote(value: &str) -> String {
    let mut s = String::with_capacity(value.len() + 2);
    s.push('"');
    for c in value.chars() {
        match c {
            '"' => s.push_str("\\\""),
            '\\' => s.push_str("\\\\"),
            '<' | '>' | '&' | '\0'..='\x1f' => s.push_str(&format!("\\u{:04x}", c as u32)),
            _ => s.push(c),
        }
    }
    s.push('"');
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn round_trip_gzip_and_hash() {
        let bytes = gzip(b"abc").unwrap();
        assert_eq!(node("process.stdout.write(require('node:zlib').gunzipSync(require('node:fs').readFileSync(0)))",&bytes).unwrap(), b"abc");
        assert_eq!(
            sha256(b"abc").unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
    #[test]
    fn wasm_gzip_is_reproducible_and_has_no_filename_or_clock() {
        let mut wasm = b"\0asm\x01\0\0\0".to_vec();
        for _ in 0..512 {
            // Custom section with a one-byte name and no payload.
            wasm.extend_from_slice(b"\0\x02\x01x");
        }
        let packed = gzip(&wasm).unwrap();
        assert_eq!(packed, gzip(&wasm).unwrap());
        assert_eq!(&packed[..10], &[31, 139, 8, 0, 0, 0, 0, 0, 2, 255]);
        assert_eq!(
            node(
                "process.stdout.write(require('node:zlib').gunzipSync(require('node:fs').readFileSync(0)))",
                &packed,
            ).unwrap(),
            wasm
        );
    }
    #[test]
    fn base64_vectors() {
        for (raw, out) in [
            ("", ""),
            ("a", "YQ=="),
            ("ab", "YWI="),
            ("abc", "YWJj"),
            ("abcd", "YWJjZA=="),
        ] {
            assert_eq!(base64(raw.as_bytes()), out);
        }
    }
    #[test]
    fn quoted_script_cannot_break_out() {
        assert_eq!(quote("</script>"), r#""\u003c/script\u003e""#);
    }
}
