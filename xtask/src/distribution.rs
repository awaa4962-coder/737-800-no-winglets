use super::{
    codec::{base64, gzip, node, quote, sha256},
    source, Result, TARGET,
};
use std::{env, fs, path::Path, process::Command};

pub const HTML: [&str; 2] = ["737-800 三维研习室.html", "CFM56-7B 发动机剖视.html"];
const PAGES: [&str; 2] = ["index.html", "engine.html"];
const ENTRIES: [&str; 4] = ["core", "engine-core", "lod", "bays"];
const PACKAGES: [&str; 4] = ["airframe-app", "engine-app", "lod", "bay-app"];
const LIMITS: [usize; 2] = [2_936_012, 419_430];
const STARTUP: usize = 512_000;

struct Pack {
    name: String,
    path: String,
    mime: &'static str,
    group: &'static str,
    hash: String,
    raw: usize,
    data: Vec<u8>,
}

impl Pack {
    fn new(name: &str, base: &[u8], mime: &'static str, group: &'static str) -> Result<Self> {
        let data = gzip(base)?;
        let hash = sha256(&data)?;
        let path = format!("packs/{}.{}.bin", name.replace('/', "-"), &hash[..12]);
        println!("{name} {} B -> {} B", base.len(), data.len());
        Ok(Self {
            name: name.to_string(),
            path,
            mime,
            group,
            hash,
            raw: base.len(),
            data,
        })
    }

    fn descriptor(&self) -> String {
        format!(
            r#"{}:{{"path":{},"bytes":{},"uncompressedBytes":{},"sha256":{},"mime":{},"group":{},"requires":[]}}"#,
            quote(&self.name),
            quote(&self.path),
            self.data.len(),
            self.raw,
            quote(&self.hash),
            quote(self.mime),
            quote(self.group)
        )
    }
}

fn compile(out: &Path, index: usize) -> Result<Pack> {
    let pkg = PACKAGES[index];
    let mut flags = env::var("CARGO_ENCODED_RUSTFLAGS").unwrap_or_default();
    if !flags.is_empty() {
        flags.push('\x1f');
    }
    flags.push_str(&format!(
        "--remap-path-prefix={}=/project",
        env::current_dir()?.display()
    ));
    if let Some(home) = env::var_os("RUSTUP_HOME") {
        flags.push_str(&format!(
            "\x1f--remap-path-prefix={}=/rust",
            Path::new(&home).display()
        ));
    }
    // The final release module is stripped. Let wasm-ld encode relocated
    // immediates as minimal LEBs instead of leaving linker padding in the code.
    flags.push_str("\x1f-Clink-arg=--compress-relocations");
    let status = Command::new(env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        .args([
            "build",
            "--locked",
            "--release",
            "--target",
            TARGET,
            "--target-dir",
            "target/wasm",
            "-p",
            pkg,
        ])
        .env("CARGO_ENCODED_RUSTFLAGS", flags)
        .status()?;
    if !status.success() {
        return Err(format!("failed to build {pkg}").into());
    }
    let bin = Path::new("target/wasm")
        .join(TARGET)
        .join("release")
        .join(pkg.replace('-', "_") + ".wasm");
    // Optimize only the aircraft program. The smaller engine and worker
    // keep the rustc output. Validate and inventory the bytes actually used.
    let wasm = if index == 0 {
        let opt = bin.with_extension("opt.wasm");
        let status = Command::new("node")
            .arg("xtask/node_modules/binaryen/bin/wasm-opt")
            .args([
                "-Oz",
                "--enable-bulk-memory",
                "--enable-sign-ext",
                "--enable-nontrapping-float-to-int",
                "--enable-multivalue",
                "--enable-reference-types",
            ])
            .arg(&bin)
            .arg("-o")
            .arg(&opt)
            .status()?;
        if !status.success() {
            return Err("wasm-opt failed; run npm ci --prefix xtask --ignore-scripts".into());
        }
        fs::read(opt)?
    } else {
        fs::read(bin)?
    };
    source::check_wasm(&wasm)?;
    let check=r#"
const m=new WebAssembly.Module(require('node:fs').readFileSync(0));
const imports=WebAssembly.Module.imports(m), exports=WebAssembly.Module.exports(m);
for(const entry of imports) if(!['host','gfx'].includes(entry.module))throw Error('unknown import '+entry.module);
for(const field of [REQUIRED,'memory'])
 if(!exports.some(e=>e.name===field))throw Error('missing export '+field);
process.stdout.write(JSON.stringify({imports,exports},null,2));
"#.replace("REQUIRED",if index==3{"'bay_build','bay_data'"}else if index==2{"'reserve','reduce','reduce_packet'"}else{"'start','frame','resize','input'"});
    let abi = node(&check, &wasm)?;
    fs::write(out.join(format!("{pkg}.abi.json")), abi)?;
    Pack::new(ENTRIES[index], &wasm, "application/wasm", ENTRIES[index])
}

fn resources() -> Result<Vec<Pack>> {
    let mut packs = Vec::new();
    for (key, path, mime, group) in [
        (
            "hangar-shell",
            "hangar/aircraft-hangar.glb",
            "model/gltf-binary",
            "hangar",
        ),
        (
            "hangar-light",
            "hangar/hangar-interior.hdr",
            "application/octet-stream",
            "hangar",
        ),
        (
            "liveries/peacock-body",
            "liveries/peacock-body.webp",
            "image/webp",
            "peacock",
        ),
        (
            "liveries/peacock-fin",
            "liveries/peacock-fin.webp",
            "image/webp",
            "peacock",
        ),
        (
            "liveries/jinbei-body",
            "liveries/jinbei-body.webp",
            "image/webp",
            "jinbei",
        ),
    ] {
        let p = Path::new("assets").join(path);
        packs.push(Pack::new(key, &fs::read(p)?, mime, group)?);
    }
    Ok(packs)
}

fn manifest(modules: &[Pack], assets: &[Pack], release_id: &str) -> String {
    let items = |list: &[Pack]| {
        list.iter()
            .map(Pack::descriptor)
            .collect::<Vec<_>>()
            .join(",")
    };
    let pages = modules
        .iter()
        .map(|x| {
            format!(
                r#""{}":[{}]"#,
                if x.name == "core" {
                    "viewer"
                } else {
                    "engine-viewer"
                },
                quote(&x.name)
            )
        })
        .collect::<Vec<_>>()
        .join(",");
    let warm = assets
        .iter()
        .map(|p| quote(&p.name))
        .collect::<Vec<_>>()
        .join(",");
    format!(
        r#"{{"format":2,"releaseId":{},"pages":{{{pages}}},"preload":{{"core":[{warm}]}},"packs":{{{}}},"assets":{{{}}}}}"#,
        quote(release_id),
        items(modules),
        items(assets)
    )
}

/// Keep all line breaks (including ASI boundaries), quoted text, CSS token
/// spacing and license comments. Opt out entirely for sources which could
/// contain a multiline JS template or a continued string.
fn compact_lines(source: &str, js: bool) -> String {
    if (js && source.contains('`')) || source.lines().any(|l| l.ends_with('\\')) {
        return source.to_owned();
    }
    let mut out = String::with_capacity(source.len());
    for line in source.split_inclusive('\n') {
        let trimmed = line.trim_start_matches([' ', '\t']);
        if js
            && trimmed.starts_with("//")
            && !trimmed.starts_with("//!")
            && !trimmed.contains("@license")
            && !trimmed.contains("SPDX-")
            && !trimmed.contains("opyright")
            && !trimmed.contains("*/")
        {
            if trimmed.ends_with('\n') {
                out.push('\n');
            }
        } else {
            out.push_str(trimmed);
        }
    }
    out
}

#[test]
fn preserves_layout_sensitive_input() {
    assert_eq!(
        compact_lines(
            "  // debug\n  x = 'a  b'\n  // SPDX-License-Identifier: MIT\n",
            true
        ),
        "\nx = 'a  b'\n// SPDX-License-Identifier: MIT\n"
    );
    for source in ["  `hello\n  // literal`", "  'hello\\\n  continued'"] {
        assert_eq!(compact_lines(source, true), source);
    }
    assert_eq!(
        compact_lines("  .a .b { inset: 1em 2em }", false),
        ".a .b { inset: 1em 2em }"
    );
}

// Printable four-byte groups for compressed non-code UI fragments.
// Use only HTML attribute-safe characters. The length prefix preserves
// the last partial group (including real trailing zeroes).
fn ui_payload(data: &[u8]) -> String {
    let digits: Vec<_> = (33..=126u8)
        .filter(|c| !b"\"&<>'".contains(c))
        .take(85)
        .collect();
    let mut out = data.len().to_string() + ".";
    for group in data.chunks(4) {
        let mut word = [0u8; 4];
        word[..group.len()].copy_from_slice(group);
        let mut x = u32::from_le_bytes(word);
        for _ in 0..5 {
            out.push(digits[(x % 85) as usize] as char);
            x /= 85;
        }
    }
    out
}

fn template(i: usize) -> Result<String> {
    let path = Path::new("web/pages").join(PAGES[i]);
    let mut t = if path.is_file() {
        fs::read_to_string(path)?
    } else {
        fs::read_to_string("web/boot/shell.html")?
    };
    if t.matches("<!--BOOT-->").count() != 1
        || !(t.contains("id=\"viewport\"") || t.contains("id=\"model\""))
    {
        return Err(format!(
            "{} requires a unique <!--BOOT--> slot and #viewport",
            PAGES[i]
        )
        .into());
    }
    let title = if i == 0 {
        "737-800 · 机体研习室"
    } else {
        "CFM56-7B · 发动机剖视"
    };
    t = t.replace("%%TITLE%%", title);
    let css = Path::new("web/styles").join(if i == 0 { "style.css" } else { "engine.css" });
    if css.is_file() {
        let mut style = fs::read_to_string(css)?;
        if i == 0 {
            for name in ["apron", "training"] {
                let partial = Path::new("web/pages").join(format!("{name}.html"));
                let extra = Path::new("web/styles").join(format!("{name}.css"));
                if partial.is_file() {
                    let fragment = fs::read_to_string(partial)?;
                    if fragment.to_ascii_lowercase().contains("<script") {
                        return Err(format!("unexpected script in {name}").into());
                    }
                    t = t.replace(&format!("<!--{name}-->"), &fragment);
                }
                if extra.is_file() {
                    style.push_str(&fs::read_to_string(extra)?);
                }
            }
        }
        // Pack whole, build-time workbench subtrees. The viewport, loading
        // indicator, source and offline links remain in the initial document.
        let mut blocks = Vec::new();
        while let Some(start) = t.find("<!--UI-->") {
            let content = start + "<!--UI-->".len();
            let end = content
                + t[content..]
                    .find("<!--/UI-->")
                    .ok_or("unterminated UI block")?;
            let fragment = &t[content..end];
            if fragment.to_ascii_lowercase().contains("<script") || fragment.contains("<!--UI-->") {
                return Err("invalid UI block".into());
            }
            // A shared DEFLATE dictionary reuses bilingual controls between
            // slots. Keep the original insertion order and real link URLs.
            if fragment.contains('\0')
                || fragment.contains("href=")
                || fragment.matches("<div").count() != fragment.matches("</div>").count()
            {
                return Err("unsafe packed UI fragment".into());
            }
            blocks.push(fragment.to_owned());
            t.replace_range(
                start..end + "<!--/UI-->".len(),
                "<template data-ui></template>",
            );
        }
        let style = minify(&style, true)?;
        let css = if i == 0 {
            // Preserve the original cascade (including custom properties and media
            // queries). CSS is data only; no code is evaluated during expansion.
            let data = ui_payload(&gzip(style.as_bytes())?);
            let controls = ui_payload(&gzip(blocks.join("\0").as_bytes())?);
            format!(
                r#"<style id="ui-style" data-gzip="{data}" data-controls="{controls}">body{{visibility:hidden}}[role=alert]{{visibility:visible}}</style>"#
            )
        } else {
            format!("<style>{style}</style>")
        };
        t = t.replace("</head>", &format!("{css}</head>"));
    }
    Ok(t)
}

fn render(
    t: &str,
    script: &str,
    entry: &str,
    manifest: &str,
    payload: Option<(&Pack, &[Pack])>,
) -> Result<String> {
    let body = script
        .replace("%%ENTRY%%", entry)
        .replace("%%MANIFEST_SHA%%", &sha256(manifest.as_bytes())?);
    if body.to_ascii_lowercase().contains("</script") {
        return Err("unexpected closing script tag".into());
    }
    let mut boot = String::new();
    if let Some((wasm, assets)) = payload {
        let inline = std::iter::once(wasm)
            .chain(assets)
            .map(|x| format!("{}:\"{}\"", quote(&x.name), base64(&x.data)))
            .collect::<Vec<_>>()
            .join(",");
        boot.push_str(&format!(r#"<script type="application/json" id="embedded-manifest">{manifest}</script><script type="application/json" id="embedded-packs">{{{inline}}}</script>"#));
    }
    // Only the airframe web entry needs the compressed platform bridge.
    // The module is the same local build output; no remote script, eval,
    // new request, or change to the bytes signed by the pack manifest.
    if payload.is_none() && entry == ENTRIES[0] {
        let packed = base64(&gzip(body.as_bytes())?);
        boot.push_str(&format!(r#"<script>
(async()=>{{let u;try{{
const b=Uint8Array.from(atob("{packed}"),c=>c.charCodeAt(0));
const s=new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"));
u=URL.createObjectURL(new Blob([await new Response(s).arrayBuffer()],{{type:"text/javascript"}}));
await import(u)
}}catch(e){{document.body.style.visibility="visible";document.getElementById("load").textContent="无法加载三维组件，请使用支持 WebGL2 和 gzip 的新版浏览器。";console.error(e)}}finally{{if(u)URL.revokeObjectURL(u)}}}})()
</script>"#));
    } else {
        boot.push_str(&format!("<script>\n(()=>{{\n{body}\n}})();\n</script>"));
    }
    let mut page = t.to_owned();
    if payload.is_some() {
        for (file, offline) in PAGES.into_iter().zip(HTML) {
            page = page.replace(&format!("href=\"{file}\""), &format!("href=\"{offline}\""));
        }
        page = page.replace("href=\"source.zip\"", "href=\"dist-web/source.zip\"");
    }
    Ok(page.replace("<!--BOOT-->", &boot))
}

fn headers() -> String {
    let mut value="/packs/*\n  Cache-Control: public, max-age=31536000, immutable\n  Content-Type: application/octet-stream\n  ! Content-Encoding\n  X-Content-Type-Options: nosniff\n\n".to_owned();
    for path in [
        "/",
        "/index.html",
        "/engine",
        "/engine.html",
        "/manifest.json",
        "/source.zip",
        "/LICENSE.txt",
        "/NOTICE.txt",
        "/THIRD_PARTY_NOTICES.md",
    ] {
        value.push_str(&format!(
            "{path}\n  Cache-Control: public, max-age=0, must-revalidate\n\n"
        ));
    }
    value
}

/// Remove earlier content-addressed revisions, never unrecognized names. Match
/// the prefix and verify the digest of each obsolete generated file first.
fn retire_packs(root: &Path, modules: &[Pack], assets: &[Pack]) -> Result<()> {
    let path = root.join("packs");
    if path.symlink_metadata()?.file_type().is_symlink() {
        return Err("packs must be a real directory".into());
    }
    for e in fs::read_dir(path)? {
        let e = e?;
        if !e.file_type()?.is_file() {
            continue;
        }
        let name = e.file_name();
        let Some(name) = name.to_str() else { continue };
        let Some((stem, hash)) = name.strip_suffix(".bin").and_then(|p| p.rsplit_once('.')) else {
            continue;
        };
        if hash.len() != 12 || !hash.bytes().all(|v| v.is_ascii_hexdigit()) {
            continue;
        }
        let mut used = modules.iter().chain(assets);
        if used.any(|p| {
            p.path
                .strip_prefix("packs/")
                .is_some_and(|n| n != name && n.split('.').next() == Some(stem))
        }) && sha256(&fs::read(e.path())?)?.starts_with(hash)
        {
            fs::remove_file(e.path())?;
        }
    }
    Ok(())
}

// Keep the browser bridge plain JS. Minify before hashing the release so
// the offline and server bundles include exactly the same source.
fn minify(source: &str, css: bool) -> Result<String> {
    let js = compact_lines(source, !css);
    let script = r#"
        const {transformSync}=require('./xtask/node_modules/esbuild');
        const input=require('node:fs').readFileSync(0,'utf8');
        const {code}=transformSync(input,{loader:'LOADER',target:'es2022',
            minify:true,charset:'utf8',legalComments:'inline'});
        process.stdout.write(code);
    "#
    .replace("LOADER", if css { "css" } else { "js" });
    Ok(String::from_utf8(node(&script, js.as_bytes())?)?)
}

pub fn build(out: &Path, web: bool, offline: bool, with_source: bool) -> Result<()> {
    let modules = [compile(out, 0)?, compile(out, 1)?];
    let mut assets = resources()?;
    let pages = [template(0)?, template(1)?];
    let gfx = fs::read_to_string("crates/gfx/gl.js")?
        .replace("export function graphics", "function graphics");
    let base = format!("{gfx}\n{}", fs::read_to_string("web/boot/loader.js")?);
    assets.push(compile(out, 2)?);
    assets.push(compile(out, 3)?);
    let worker = fs::read_to_string("web/boot/detail.js")?;
    let script = [
        minify(&format!("{worker}\n{base}"), false)?,
        minify(&base, false)?,
    ];
    let archive = if with_source {
        Some(source::archive()?)
    } else {
        None
    };
    let source_hash = archive
        .as_deref()
        .map(sha256)
        .transpose()?
        .unwrap_or_default();
    let release = sha256(
        format!(
            "{}\n{}\n{}\n{}\n{}\n{source_hash}",
            manifest(&modules, &assets, ""),
            pages[0],
            pages[1],
            script[0],
            headers()
        )
        .as_bytes(),
    )?;
    println!("Rust release {release}");
    let dir = out.join("dist-web");
    let mut artifacts = Vec::new();
    let mut write = |name: &str, bytes: &[u8]| -> Result<()> {
        fs::write(out.join(name), bytes)?;
        artifacts.push(name.to_owned());
        Ok(())
    };
    let mut over = Vec::new();
    if web {
        fs::create_dir_all(dir.join("packs"))?;
        retire_packs(&dir, &modules, &assets)?;
        let catalog = manifest(&modules, &assets, &release);
        for p in modules.iter().chain(&assets) {
            write(&format!("dist-web/{}", p.path), &p.data)?;
        }
        write("dist-web/manifest.json", catalog.as_bytes())?;
        write("dist-web/_headers", headers().as_bytes())?;
        for i in 0..2 {
            let html = render(&pages[i], &script[i], ENTRIES[i], &catalog, None)?;
            write(&format!("dist-web/{}", PAGES[i]), html.as_bytes())?;
            let first = html.len() + catalog.len() + modules[i].data.len();
            println!("{} first transfer {first} B", PAGES[i]);
            if first > STARTUP {
                over.push(PAGES[i]);
            }
        }
    }
    if offline {
        for i in 0..2 {
            let selected = if i == 0 { assets.as_slice() } else { &[] };
            let catalog = manifest(std::slice::from_ref(&modules[i]), selected, &release);
            let html = render(
                &pages[i],
                &script[i],
                ENTRIES[i],
                &catalog,
                Some((&modules[i], selected)),
            )?;
            println!(
                "{} {} B (remaining {})",
                HTML[i],
                html.len(),
                LIMITS[i] as isize - html.len() as isize
            );
            write(HTML[i], html.as_bytes())?;
            if html.len() > LIMITS[i] {
                over.push(HTML[i]);
            }
        }
    }
    if let Some(bytes) = archive {
        for (file, target) in [
            ("LICENSE", "LICENSE.txt"),
            ("NOTICE", "NOTICE.txt"),
            ("THIRD_PARTY_NOTICES.md", "THIRD_PARTY_NOTICES.md"),
        ] {
            write(&format!("dist-web/{target}"), &fs::read(file)?)?;
        }
        write("dist-web/source.zip", &bytes)?;
    }
    artifacts.sort();
    let mut hashes = String::new();
    for f in artifacts {
        let hash = sha256(&fs::read(out.join(&f))?)?;
        hashes.push_str(&format!("{hash}  {f}\n"));
    }
    fs::write(out.join("SHA-256.txt"), hashes)?;
    fs::write(out.join("release-id.txt"), format!("{release}\n"))?;
    if !over.is_empty() {
        return Err(format!("budget exceeded: {}", over.join(", ")).into());
    }
    Ok(())
}

pub fn audit(out: &Path) -> Result<()> {
    let index = fs::read_to_string(out.join("SHA-256.txt"))?;
    let mut files = std::collections::BTreeSet::new();
    for line in index.lines() {
        let (digest, name) = line.split_once("  ").ok_or("invalid SHA-256 line")?;
        if name.contains("..")
            || name.contains(['\\', ':'])
            || name.starts_with('/')
            || !files.insert(name)
        {
            return Err("invalid SHA-256 path".into());
        }
        if sha256(&fs::read(out.join(name))?)? != digest {
            return Err(format!("hash mismatch for {name}").into());
        }
    }
    for name in HTML.iter().copied().chain([
        "dist-web/index.html",
        "dist-web/engine.html",
        "dist-web/manifest.json",
        "dist-web/_headers",
    ]) {
        if !files.contains(name) {
            return Err(format!("missing artifact {name}").into());
        }
    }
    node(include_str!("audit.cjs"), out.to_str().unwrap().as_bytes())?;
    println!("Verified {} artifact digests", files.len());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn offline_entry_is_self_contained() {
        let entry = Pack::new("core", b"test", "application/wasm", "core").unwrap();
        let metadata = manifest(std::slice::from_ref(&entry), &[], "fixture");
        let page = render(
            "<!--BOOT-->",
            "%%ENTRY%% %%MANIFEST_SHA%%",
            "core",
            &metadata,
            Some((&entry, &[])),
        )
        .unwrap();
        assert!(page.contains("embedded-packs") && page.contains("embedded-manifest"));
        assert!(!page.contains("%%") && !page.contains("engine-core"));
    }
}
