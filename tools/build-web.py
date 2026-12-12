"""Build both network lessons. Serve the output directory with any static HTTP server."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re

import build_kernel
from standalone import ASSETS, DIST, LIVERY_ASSETS, ROOT, dependencies, esbuild_path, page_template
from release_public import publish_files


def write_headers(output):
    rules = ["/packs/*", "  Cache-Control: public, max-age=31536000, immutable",
             "  Content-Type: application/octet-stream", "  ! Content-Encoding",
             "  X-Content-Type-Options: nosniff", ""]
    for path in ("/", "/index.html", "/engine", "/engine.html", "/manifest.json",
                 "/source.zip", "/LICENSE.txt", "/NOTICE.txt", "/THIRD_PARTY_NOTICES.md"):
        rules.extend((path, "  Cache-Control: public, max-age=0, must-revalidate", ""))
    (output / "_headers").write_bytes(("\n".join(rules)+"\n").encode())


def encode(value):
    return json.dumps(value,separators=(",",":"),ensure_ascii=False).encode("utf-8")


def build(output, esbuild):
    kernel = build_kernel.optional_kernel()
    output.mkdir(parents=True, exist_ok=True)
    (output / "packs").mkdir(exist_ok=True)
    everything, _ = dependencies("viewer.js",esbuild,web=True)
    engine, _ = dependencies("engine-viewer.js",esbuild,web=True)
    everything.update(engine)
    static = {name:set(re.findall(r"""\bfrom\s*["']([\w-]+)["']""",code)).intersection(everything)
              for name,code in everything.items()}

    def closure(entries):
        visited=set()
        def visit(name):
            if name in visited:return
            visited.add(name)
            for dep in static[name]:visit(dep)
        for entry in entries:visit(entry)
        return visited

    air = closure(["viewer"])
    engine = closure(["engine-viewer"])
    interiors = {"radar-interior","core-interior","cargo-hold-interior","passenger-door-interior",
                 "vestibule-interior","cabin-cross-section","nacelle-access-bays","pack-hardware","service-door-hardware","service-ducts"}
    forced_lazy = interiors | {k for k in everything if k.startswith("apron-")} | {"installed-section","engine-model","engine-flow","flow-labels","maintenance-hardware",
                   "ground-gear-props","maintenance-overlays","pbr-materials","walkaround","liveries-extra","hangar"}
    if air & forced_lazy:
        raise ValueError(f"Optional modules statically reachable from first paint: {sorted(air & forced_lazy)}")
    groups={}
    groups["three"]={k for k in ["three","three-core","orbit","buffer-utils"] if k in everything}
    groups["shared"]=(air & engine)-groups["three"]
    groups["core"]=air-groups["shared"]-groups["three"]
    assigned=set.union(*groups.values())
    for key,roots in [("engine-core",["installed-section","engine-viewer"]),("maintenance",["maintenance-hardware",
                       "ground-gear-props","maintenance-overlays","walkaround","radar-interior","nacelle-access-bays"]),("liveries-extra",["liveries-extra"]),
                       ("hangar",["hangar"]),("apron-gse",["apron-controller"])]:
        groups[key]=closure(roots)-assigned
        assigned.update(groups[key])
    if assigned!=everything.keys():raise ValueError(f"Unexpected dependencies: {everything.keys()-assigned}")

    manifest={"format":1,"pages":{"viewer":["three","shared","core"],"engine-viewer":["three","shared","engine-core"]},
              "modules":{},"packs":{},"assets":{}}
    def asset(key,binary):
        data=gzip.compress(binary,mtime=0)
        digest=hashlib.sha256(data).hexdigest()
        relative=f"packs/{key.replace('/', '-')}.{digest[:12]}.bin"
        (output / relative).write_bytes(data)
        return {"path":relative,"bytes":len(data),"uncompressedBytes":len(binary),"sha256":digest}

    for group,members in groups.items():
        for module in sorted(members):
            manifest["modules"][module]=group
    for group,members in groups.items():
        item=asset(group,encode({k:everything[k] for k in sorted(members)}))
        used_groups={manifest["modules"][dep] for name in members for dep in static[name]}
        item["requires"]=sorted(used_groups-{group})
        manifest["packs"][group]=item
    for relative,(name,mime) in ASSETS.items():
        manifest["assets"][name]={**asset(name,(DIST / relative).read_bytes()),"group":"hangar","mime":mime}
    for name,relative in LIVERY_ASSETS.items():
        group=Path(relative).stem.split("-")[0]
        manifest["assets"][name]={**asset(name,(DIST / relative).read_bytes()),"group":group,"mime":"image/webp"}
    if kernel is not None:
        key = build_kernel.ASSET
        manifest["assets"][key] = {**asset(key, kernel), "group":"kernel", "mime":"application/wasm"}
    for name,entry in [("index.html","viewer.js"),("engine.html","engine-viewer.js")]:
        page = page_template(name, entry, "http", esbuild, kernel=kernel is not None)
        (output / name).write_text(page.replace("@@PACKED@@",""),encoding="utf-8")
    (output / "manifest.json").write_bytes(encode(manifest))
    keep={item["path"] for collection in ("assets","packs") for item in manifest[collection].values()}
    for stale in (output/"packs").glob("*.bin"):
        if re.fullmatch(r"[\w-]+\.[0-9a-f]{12}\.bin",stale.name) and stale.relative_to(output).as_posix() not in keep:
            stale.unlink()
    startup = sum(manifest["packs"][k]["bytes"] for k in manifest["pages"]["viewer"])
    startup += (output / "index.html").stat().st_size + (output / "manifest.json").stat().st_size
    print(f"Airframe startup {startup/1024:.1f} KiB including page and manifest, {len(groups)} packages")
    if startup>500*1024:raise ValueError("Airframe first paint exceeds 500 KiB")
    write_headers(output)
    publish_files(output)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir",type=Path,default=ROOT/"dist-web")
    parser.add_argument("--esbuild")
    args=parser.parse_args()
    build(args.output_dir,esbuild_path(args.esbuild))
