use super::{codec::node, Result};
use std::{
    fs,
    path::{Path, PathBuf},
};

fn scan(path: &str, bytes: &[u8]) -> Result<()> {
    node(include_str!("scan.cjs"), bytes)
        .map(|_| ())
        .map_err(|_| format!("privacy check failed for {path}").into())
}

pub fn check_wasm(wasm: &[u8]) -> Result<()> {
    if !wasm.starts_with(b"\0asm\x01\0\0\0") {
        return Err("bad Wasm header".into());
    }
    scan("wasm payload", wasm)
}

fn collect(dir: &Path, files: &mut Vec<PathBuf>) -> Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let name = entry.file_name();
        let n = name.to_str().ok_or("non-UTF8 source path")?;
        if n.starts_with('.')
            || [
                "target",
                "__pycache__",
                "node_modules",
                "references",
                "dist-web",
                "背面与近景验收",
            ]
            .contains(&n)
            || n.ends_with("阶段验收")
        {
            continue;
        }
        let ty = entry.file_type()?;
        if ty.is_symlink() {
            return Err("symlink in source directory".into());
        }
        if ty.is_dir() {
            collect(&path, files)?
        } else if matches!(
            path.extension().and_then(|s| s.to_str()),
            Some(
                "rs" | "toml"
                    | "lock"
                    | "md"
                    | "js"
                    | "cjs"
                    | "py"
                    | "css"
                    | "html"
                    | "glsl"
                    | "vert"
                    | "frag"
                    | "txt"
                    | "webp"
                    | "hdr"
                    | "glb"
                    | "json"
                    | "csv"
                    | "tsv"
                    | "wgsl"
                    | "bin"
            )
        ) {
            files.push(path);
        }
    }
    Ok(())
}

fn sources() -> Result<Vec<PathBuf>> {
    let mut files: Vec<_> = [
        "Cargo.toml",
        "Cargo.lock",
        ".cargo/config.toml",
        "README.md",
        ".gitignore",
        "NOTICE",
        "LICENSE",
        "THIRD_PARTY_NOTICES.md",
        "wrangler.jsonc",
        "tools/cdp-loopback.cjs",
    ]
    .iter()
    .map(PathBuf::from)
    .collect();
    if Path::new("rust-toolchain.toml").is_file() {
        files.push("rust-toolchain.toml".into());
    }
    for path in ["apps", "crates", "web", "shaders", "assets", "xtask", "qa"] {
        let path = Path::new(path);
        if path.exists() {
            if path.is_symlink() {
                return Err("linked source path".into());
            }
            collect(path, &mut files)?;
        }
    }
    files.sort();
    Ok(files)
}

fn u16le(dst: &mut Vec<u8>, x: u16) {
    dst.extend(x.to_le_bytes())
}
fn u32le(dst: &mut Vec<u8>, x: u32) {
    dst.extend(x.to_le_bytes())
}

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = !0u32;
    for b in bytes {
        crc ^= u32::from(*b);
        for _ in 0..8 {
            crc = (crc >> 1) ^ (0xedb88320u32 & (0u32.wrapping_sub(crc & 1)));
        }
    }
    !crc
}

/// Stable ZIP32 writer with no comments, machine paths, system timestamps or
/// external compressor dependencies. Stored entries include UTF-8 path flags.
pub fn archive() -> Result<Vec<u8>> {
    let mut zip = Vec::new();
    let mut directory = Vec::new();
    let files = sources()?;
    let root = std::env::current_dir()?.canonicalize()?;
    let mut to_scan = Vec::new();
    for p in &files {
        if p.is_symlink() || !p.canonicalize()?.starts_with(&root) {
            return Err("source outside project".into());
        }
        let path = format!(
            "737-800/{}",
            p.to_str().ok_or("unsupported path")?.replace('\\', "/")
        );
        let data = fs::read(p)?;
        to_scan.extend(path.as_bytes());
        to_scan.push(0);
        match p.extension().and_then(|s| s.to_str()) {
            Some("glb") if data.len() >= 20 && data.starts_with(b"glTF") => {
                let n = u32::from_le_bytes(data[12..16].try_into()?) as usize;
                to_scan.extend(data.get(20..20 + n).ok_or("bad GLB metadata")?);
            }
            Some("hdr") => to_scan.extend(
                &data[..data
                    .windows(2)
                    .position(|b| b == b"\n\n")
                    .unwrap_or(data.len())],
            ),
            Some("webp") => {
                if !data.starts_with(b"RIFF") || data.get(8..12) != Some(b"WEBP") {
                    return Err("invalid WebP".into());
                }
                let mut i = 12;
                while let Some(header) = data.get(i..i + 8) {
                    let n = u32::from_le_bytes(header[4..8].try_into()?) as usize;
                    let body = data.get(i + 8..i + 8 + n).ok_or("bad WebP chunk")?;
                    if !matches!(&header[..4], b"VP8 " | b"ALPH" | b"VP8L" | b"VP8X") {
                        to_scan.extend(body);
                    }
                    i += 8 + n + (n & 1);
                }
            }
            _ => to_scan.extend(&data),
        }
        to_scan.push(0);
        let offset = u32::try_from(zip.len())?;
        let mut common = Vec::with_capacity(26);
        for v in [20, 0x0800, 0, 0, 0x5021] {
            u16le(&mut common, v);
        }
        let len = u32::try_from(data.len())?;
        for v in [crc32(&data), len, len] {
            u32le(&mut common, v);
        }
        u16le(&mut common, path.len().try_into()?);
        u16le(&mut common, 0);
        u32le(&mut zip, 0x04034b50);
        zip.extend(&common);
        zip.extend(path.as_bytes());
        zip.extend(data);
        u32le(&mut directory, 0x02014b50);
        u16le(&mut directory, 0x0314);
        directory.extend(common);
        directory.extend([0; 6]);
        u32le(&mut directory, 0o100644 << 16);
        u32le(&mut directory, offset);
        directory.extend(path.as_bytes());
    }
    scan("source archive", &to_scan)?;
    let offset = u32::try_from(zip.len())?;
    let size = u32::try_from(directory.len())?;
    let count = u16::try_from(files.len())?;
    zip.extend(directory);
    u32le(&mut zip, 0x06054b50);
    for n in [0, 0, count, count] {
        u16le(&mut zip, n);
    }
    u32le(&mut zip, size);
    u32le(&mut zip, offset);
    u16le(&mut zip, 0);
    Ok(zip)
}

pub fn audit(out: &Path) -> Result<()> {
    if fs::read(out.join("dist-web/source.zip"))? != archive()? {
        return Err("source.zip is stale".into());
    }
    for (name, target) in [
        ("LICENSE", "LICENSE.txt"),
        ("NOTICE", "NOTICE.txt"),
        ("THIRD_PARTY_NOTICES.md", "THIRD_PARTY_NOTICES.md"),
    ] {
        if fs::read(name)? != fs::read(out.join("dist-web").join(target))? {
            return Err(format!("stale {name}").into());
        }
    }
    node(
        include_str!("source-check.cjs"),
        out.to_str().ok_or("unsupported candidate path")?.as_bytes(),
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn standard_crc32_vector() {
        assert_eq!(crc32(b"123456789"), 0xcbf43926)
    }
}
