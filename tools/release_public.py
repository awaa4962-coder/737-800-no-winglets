"""Create a deterministic source offer and audit the files proposed for publication."""
import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
DOCUMENTS = {"LICENSE": "LICENSE.txt", "NOTICE": "NOTICE.txt",
             "THIRD_PARTY_NOTICES.md": "THIRD_PARTY_NOTICES.md"}
CONFIG = [".gitignore", "README.md", "wrangler.jsonc", *DOCUMENTS]
BINARY = {"dist/hangar/aircraft-hangar.glb", "dist/hangar/hangar-interior.hdr",
          "dist/liveries/peacock-body.webp",
          "dist/liveries/peacock-fin.webp", "dist/liveries/jinbei-body.webp"}
CHECKS = {
    "personal or machine path": re.compile(rb"(?i)(?<![\w./])[a-z]:[\\/](?![\\/])[^\x00-\x1f\x22\x27{}<>|,; ]+|/(?:Users|home|mnt)/[^/\s]+/"),
    "email": re.compile(rb"(?i)(?<![\w.])[\w.+-]+@[\w.-]+\.[a-z]{2,}(?![\w.])"),
    "Cloudflare account identifier": re.compile(rb"(?i)(?:account[_ -]?id[\x22\x27\s:=]+|/accounts/)[a-f0-9]{32}"),
    "private token": re.compile(rb"(?:BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:cfut_|cfat_|github_pat_|ghp_|npm_)[A-Za-z0-9_]{24,}|(?i:(?:cloudflare_api_token|cf_api_token|api_token)[\x22\x27 ]*[:=][\x22\x27 ]*[A-Za-z0-9_-]{30,}))"),
}


def source_paths():
    files = {ROOT / name for name in CONFIG + sorted(BINARY)}
    for folder, extensions in [("dist", {".js", ".css", ".html", ".txt"}), ("tools", {".py", ".cjs"})]:
        for p in (ROOT / folder).rglob("*"):
            if p.is_file() and p.suffix in extensions and not any(s.startswith(".") for s in p.relative_to(ROOT).parts):
                files.add(p)
    # Ship the optional kernel's preferred sources even in JS-only builds.
    # Cargo's target/ tree (including generated .rs files) is never an input.
    crate = ROOT / "rust/geometry-kernel"
    if crate.is_dir():
        files.update(crate / name for name in ("Cargo.toml", "Cargo.lock"))
        for name in (".gitignore", "rust-toolchain.toml", "README.md", "tests/differential.cjs"):
            if (crate / name).is_file():
                files.add(crate / name)
        for folder in ("src", "tests"):
            files.update(p for p in (crate / folder).rglob("*.rs")
                         if p.is_file() and not any(s.startswith(".") for s in p.relative_to(crate).parts))
    if any(p.is_symlink() or not p.resolve().is_relative_to(ROOT) for p in files):
        raise ValueError("Source archive contains a link outside the release")
    return sorted(files, key=lambda p: p.relative_to(ROOT).as_posix())


def scan(files):
    findings = []
    # Report the kind and location of a match, never its value.
    personal = {p for p in (os.environ.get("USERNAME"), os.environ.get("USER")) if p and len(p) >= 3}
    rules = dict(CHECKS)
    if personal:
        rules["local user name"] = re.compile(rb"(?i)(?<![\w.])(?:" + b"|".join(re.escape(p.encode()) for p in personal) + rb")(?![\w.])")
    for path in files:
        data = path.read_bytes()
        # Inspect binary metadata too; arbitrary compressed pixels are not text.
        if path.suffix == ".glb" and data[:4] == b"glTF":
            data = data[20:20+int.from_bytes(data[12:16], "little")]
        elif path.suffix in {".png", ".hdr", ".webp"}:
            from PIL import Image
            if path.suffix == ".hdr":
                data = data.partition(b"\n\n")[0]
            else:
                with Image.open(path) as image:
                    data = repr(image.info).encode() + repr(dict(image.getexif())).encode()
        for label, pattern in rules.items():
            for match in pattern.finditer(data):
                findings.append((path.relative_to(ROOT).as_posix(), data.count(b"\n", 0, match.start())+1, label))
    return findings


def inventory():
    with tempfile.TemporaryDirectory() as temporary:
        opts = dict(cwd=ROOT, capture_output=True, check=True)
        in_repo = subprocess.run(["git","rev-parse","--show-toplevel"], cwd=ROOT, capture_output=True)
        cmd = ["git"]
        if in_repo.returncode:
            subprocess.run(["git","init","--bare","--quiet",temporary], **opts)
            cmd += ["--git-dir="+temporary,"--work-tree="+str(ROOT)]
        listing = subprocess.run([*cmd,"ls-files","-z","--cached","--others","--exclude-standard","--","."], **opts)
        return sorted({ROOT / os.fsdecode(item) for item in listing.stdout.split(b"\0") if item and (ROOT/os.fsdecode(item)).is_file()})


def publish_files(output):
    files = source_paths()
    findings = scan(files)
    if findings:
        raise ValueError("Private values in publication files: " + str(findings[:20]))
    for src, dest in DOCUMENTS.items():
        shutil.copyfile(ROOT / src, output / dest)
    temp = output / "source.zip.tmp"
    with ZipFile(temp, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for p in files:
            info = ZipInfo("737-800/" + p.relative_to(ROOT).as_posix(), (2020,1,1,0,0,0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, p.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    temp.replace(output / "source.zip")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audit", required=True, type=Path, help="Write the proposed Git file list and scan results")
    args = parser.parse_args()
    files = inventory()
    findings = scan(files)
    names = [p.relative_to(ROOT).as_posix() for p in files]
    report = {"files":names, "count":len(names), "findings":findings,
              "sourceFiles":[p.relative_to(ROOT).as_posix() for p in source_paths()]}
    args.audit.parent.mkdir(parents=True, exist_ok=True)
    args.audit.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf8")
    print(f"{len(files)} proposed files, {len(findings)} privacy findings")
    if findings:
        raise SystemExit(1)
