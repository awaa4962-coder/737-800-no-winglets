"""Build the two standalone lessons from the ESM modules reachable from each entry."""
import argparse
import base64
import gzip
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

import build_kernel

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
AIRFRAME = "737-800 三维研习室.html"
ENGINE = "CFM56-7B 发动机剖视.html"
ALIASES = {
    "vendor/three.module.js": "three", "vendor/three.core.js": "three-core",
    "vendor/OrbitControls.js": "orbit", "vendor/utils/BufferGeometryUtils.js": "buffer-utils",
    "vendor/GLTFLoader.js": "gltf-loader", "vendor/HDRLoader.js": "hdr-loader",
}
# Both static imports/re-exports and literal dynamic imports must remain
# resolvable from blob: URLs, which have no relative directory.
SPECIFIER = re.compile(r"""(?<![\w$.])(?P<head>from\s+|import\s*\(\s*|import\s+)(?P<q>["'])(?P<path>three|\.\.?/[^"'\n]+\.js)(?P=q)""")
ASSETS = {
    "./hangar/aircraft-hangar.glb": ("hangar-shell", "model/gltf-binary"),
    "./hangar/hangar-interior.hdr": ("hangar-light", "application/octet-stream"),
}
LIVERY_ASSETS = {
    f"liveries/{sheet}": f"liveries/{sheet}.webp"
    for sheet in ("peacock-body", "peacock-fin", "jinbei-body")
}


def packed(data):
    return base64.b64encode(gzip.compress(data, mtime=0)).decode("ascii")


def esbuild_path(explicit):
    if explicit:
        return str(Path(explicit).resolve(strict=True))
    binary = "esbuild.exe" if os.name == "nt" else "esbuild"
    local = ROOT / "node_modules/@esbuild" / ("win32-x64" if os.name == "nt" else "linux-x64") / binary
    if local.is_file():
        return str(local)
    installed = shutil.which("esbuild")
    if installed:
        return installed
    # npm exec caches are usable without contacting a registry at build time.
    cache = Path(os.environ.get("npm_config_cache") or
                 (Path(os.environ.get("LOCALAPPDATA", "")) / "npm-cache" if os.name == "nt" else Path.home() / ".npm"))
    roots = [cache]
    if os.name == "nt":
        roots.append(Path.home() / "AppData/Local/npm-cache")
    for cache_dir in roots:
        for candidate in sorted((cache_dir / "_npx").glob("*/node_modules/@esbuild/*/" + binary)):
            return str(candidate)
    raise SystemExit("Install esbuild or specify --esbuild /path/to/esbuild.")


def alias(path):
    return ALIASES.get(path.relative_to(DIST).as_posix(), path.stem)


def minify(source, compiler, loader="js", *, module=False):
    flags = ["--loader=" + loader, "--minify", "--charset=utf8", "--legal-comments=inline"]
    if loader == "js":
        if "__AIRFRAME_RUST_LOD__" in source:
            # Only the optional Worker bridge uses this compile-time switch.
            enabled = os.environ.get("AIRFRAME_RUST_LOD") == "1"
            flags += ["--tree-shaking=true", "--define:__AIRFRAME_RUST_LOD__=" + str(enabled).lower()]
        # Public exports, object properties, and class/function names are part
        # of the runtime API (including workers loaded through data: URLs).
        flags += ["--target=es2022", "--keep-names"]
        if module:
            flags.append("--format=esm")
    result = subprocess.run([compiler, *flags], input=source.encode("utf-8"),
                            stdout=subprocess.PIPE, check=True)
    return result.stdout.decode("utf-8")


def dependencies(entry, minifier, *, web=False):
    modules, assets = {}, {}

    def visit(path):
        name = alias(path)
        if name in modules:
            return name
        modules[name] = ""  # allow circular ESM dependencies
        code = path.read_text(encoding="utf-8")

        def rewrite(match):
            spec = match["path"]
            target = DIST / "vendor/three.module.js" if spec == "three" else (path.parent / spec).resolve()
            return match["head"] + json.dumps(visit(target))

        code = SPECIFIER.sub(rewrite, code)
        # Optional packs register their import-map entries only when opened.
        # Offline APRON is a separate embedded gzip block, including on file://.
        code = re.sub(r"""(?<![\w$.])import\s*\(\s*["']([a-zA-Z0-9_-]+)["']\s*\)""",
                      lambda m: f'globalThis.studyModules.import("{m[1]}")'
                      if web or m[1].startswith("apron-") else m[0], code)
        if path.name == "hangar.js":
            for src, (asset, mime) in ASSETS.items():
                literal = repr(src)
                if literal not in code:
                    raise ValueError(f"Cannot find hangar asset {src}")
                assets[asset] = packed((DIST / src).read_bytes())
                code = code.replace(literal, f'await assetUrl("{asset}","{mime}")')
            code += "\nconst assetUrl=(key,mime)=>globalThis.studyModules.assetUrl(key,mime);\n"
        modules[name] = minify(code, minifier, module=True)
        return name

    visit(DIST / entry)
    return modules, assets


def page_template(page_name, entry, mode, esbuild, *, kernel=False):
    page = (DIST / page_name).read_text(encoding="utf-8")
    if kernel and entry == "viewer.js":
        page = page.replace("</head>", build_kernel.META + "\n</head>")
    page = re.sub(r'<link rel="stylesheet" href="([^"]+)">',
                  lambda m: "<style>" + minify((DIST / m[1]).read_text(encoding="utf-8"), esbuild, "css") + "</style>", page)
    page = re.sub(r'<script type="importmap">.*?</script>', "", page, flags=re.S)
    page = page.replace('class="brand" href="./"', 'class="brand" href="#"')
    if mode == "offline":
        page = page.replace('href="index.html"', f'href="{AIRFRAME}"').replace('href="engine.html"', f'href="{ENGINE}"')
    source_href = "737-800/dist-web/source.zip" if mode == "offline" else "source.zip"
    page = page.replace('href="../dist-web/source.zip"', f'href="{source_href}"')
    legal = "<!-- Original software: SPDX-License-Identifier: AGPL-3.0-only. Corresponding source: " \
            "https://737-800.no-winglets.workers.dev/source.zip . See NOTICE.txt and THIRD_PARTY_NOTICES.md. -->"
    page = page.replace("</head>", legal+"\n</head>")
    loader = (DIST / "lesson-loader.js").read_text(encoding="utf-8")
    page = page.replace('<script src="lesson-loader.js"></script>', '<script>' + minify(loader, esbuild) + '</script>')
    engine = Path(entry).stem
    tag = f'<script type="module" src="{entry}"></script>'
    if tag not in page:
        raise ValueError(f"Cannot find page entry {entry}")
    page = page.replace(tag, '@@PACKED@@' + f'<script>studyModules.boot("{mode}","{engine}");</script>')
    if entry == "viewer.js":
        credits = """<!-- Livery outline adaptations, traced from aircraft photographs:
B-5701 left and right by byeangel, CC BY-SA 2.0 (https://creativecommons.org/licenses/by-sa/2.0/).
https://commons.wikimedia.org/wiki/File:B-5701_-_China_Eastern_Airlines_-_Boeing_737-89P(WL)_-_Purple_Peacock_Livery_-_ICN_(17124230620).jpg
https://commons.wikimedia.org/wiki/File:B-5701_-_China_Eastern_Airlines_-_Boeing_737-89P(WL)_-_Purple_Peacock_Livery_-_CAN_(9682381409).jpg
JA05RK left by Steven Byles, CC BY-SA 2.0.
https://commons.wikimedia.org/wiki/File:JAPAN_TRANSOCEAN_AIR_B737-800_JA05RK_HND_RJTT_01-DEC-2022_(52544462238).jpg
Derived outlines are available under the same license. Airline names and marks belong to their respective owners.
-->"""
        page = page.replace("</head>", credits + "\n</head>")
    license_text = (DIST / "vendor/THREE-LICENSE.txt").read_text(encoding="utf-8")
    if mode == "offline":
        # Ship readable terms even if this HTML is copied away from its source archive.
        from html import escape
        documents = [ROOT / name for name in ("LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md")]
        terms = "\n\n".join(path.read_text(encoding="utf-8") for path in documents)
        page = page.replace("</body>", '<template id="distribution-licenses"><pre>' + escape(terms) + '</pre></template>\n</body>')
    return page.replace("</head>", "<!-- three.js\n" + license_text + "\n-->\n</head>")


def build(page_name, entry, output, esbuild):
    kernel = build_kernel.optional_kernel() if entry == "viewer.js" else None
    page = page_template(page_name, entry, "offline", esbuild, kernel=kernel is not None)
    modules, assets = dependencies(entry, esbuild)
    if kernel is not None:
        # Standalone's assetUrl reads a separate gzip block after first paint.
        assets[build_kernel.ASSET] = packed(kernel)
    # Artwork is already compressed. Keep each sheet in its own block so
    # reading the startup module dictionary never decodes it on the main path.
    if entry == "viewer.js":
        for name, relative in LIVERY_ASSETS.items():
            assets[name] = packed((DIST / relative).read_bytes())
    apron = {key: modules.pop(key) for key in list(modules) if key.startswith("apron-")}
    raw = json.dumps(modules, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    data = f'<meta id="offline-size" content="{len(raw)}"><script type="application/octet-stream" id="offline-code">{packed(raw)}</script>\n'
    data += "".join(f'<script type="application/octet-stream" id="{key}">{content}</script>\n' for key, content in assets.items())
    if apron:
        payload = json.dumps(apron, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        data += f'<script type="application/octet-stream" id="offline-apron">{packed(payload)}</script>\n'
    output.write_text(page.replace('@@PACKED@@',data), encoding="utf-8")
    print(f"{output.name}: {output.stat().st_size / 1048576:.3f} MiB, {len(modules)} modules")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=ROOT.parent)
    parser.add_argument("--esbuild", default=os.environ.get("ESBUILD_BINARY_PATH"))
    args = parser.parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    compiler = esbuild_path(args.esbuild)
    build("index.html", "viewer.js", args.output_dir / AIRFRAME, compiler)
    build("engine.html", "engine-viewer.js", args.output_dir / ENGINE, compiler)
