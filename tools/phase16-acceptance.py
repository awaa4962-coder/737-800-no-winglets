"""Release-bound regression runner for the airframe and the optional LOD variant.

Build both default artifacts first, then use --record --all --resume --assemble.
Compare a second, Rust-enabled build with verify.cjs --pilot16 and --kernel16.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from importlib import import_module
import os
from pathlib import Path
import subprocess
from zipfile import ZipFile

from release_public import ROOT, inventory, source_paths, scan

previous = import_module("phase14-acceptance")
qa = previous.qa
review = qa.REVIEW = ROOT / "第十六阶段验收"
qa.LOGS = review / "日志"
special = ("early15", "diagnose16", "doors15", "paint15", "section15", "stalls15")
timed = ("profile", "animation", "server", "preload14", "render13", "policy13")


def save(name, value):
    qa.write(review / name, qa.encode(value))


def extra(name, stack, version, resume):
    directory = review / stack / name
    directory.mkdir(parents=True, exist_ok=True)
    stamp = directory / "run.json"
    if resume and stamp.exists() and qa.read(stamp) == {"releaseId":version, "passed":True}:
        return True
    env = {**os.environ, "NG_VERIFY_ANGLE":stack, "NG_VERIFY_RELEASE":str(ROOT.parent),
           "BROWSE_REVISION":"16"}
    if name == "diagnose16":
        env["NG_DIAGNOSE_EARLY"] = str(review / stack / "early15/early15.json")
    log = directory / "run.log"
    qa.write(stamp, qa.encode({"releaseId":version, "passed":False}))
    with log.open("wb") as f:
        result = subprocess.run(["node","tools/verify.cjs","--"+name,str(directory)], cwd=ROOT,
                                env=env, stdout=f, stderr=subprocess.STDOUT)
    passed = result.returncode == 0 and "Console errors: 0 HTTP(S) requests: 0" in log.read_text("utf8")
    qa.write(stamp, qa.encode({"releaseId":version, "passed":passed}))
    print(stack, name, passed, flush=True)
    return passed


def audit():
    files = source_paths()
    names = [f.relative_to(ROOT).as_posix() for f in files]
    if set(files) != set(inventory()) or scan(files):
        raise ValueError("Check source inventory and privacy scan")
    with ZipFile(ROOT / "dist-web/source.zip") as archive:
        if set(archive.namelist()) != {"737-800/"+n for n in names} or any(
            archive.read("737-800/"+n) != p.read_bytes() for n,p in zip(names,files,strict=True)):
            raise ValueError("Source archive no longer matches working files")
    save("拟入库文件.json", {"count":len(names), "files":names, "findings":[]})


def assemble(hashes, version):
    audit()
    rows = [qa.read(qa.LOGS / (s+".json")) for s in qa.SUITES]
    for row in rows:
        previous.validate(row, version)
    for name in special:
        mark = qa.read(review/"d3d11"/name/"run.json")
        if mark != {"releaseId":version, "passed":True}:
            raise ValueError("Failed or stale "+name)
    profile = qa.read(review/qa.SUITES["profile"]/"profile.json")
    manifest = qa.read(ROOT/"dist-web/manifest.json")
    first = sum(manifest["packs"][k]["bytes"] for k in manifest["pages"]["viewer"])
    first += sum((ROOT/"dist-web"/n).stat().st_size for n in ("index.html","manifest.json"))
    overview = profile["overview"]
    paint = qa.read(review/"d3d11/paint15/paint15.json")
    metrics = dict(startupBytes=first, airplaneBytes=(ROOT.parent/previous.AIR).stat().st_size,
                   engineBytes=(ROOT.parent/previous.ENGINE).stat().st_size,
                   textureBytes=overview["inventory"]["textureBytes"],dynamicTextureBytes=paint["combined"]["bytes"],
                   triangles=overview["triangles"],calls=overview["calls"],
                   overviewMedianMs=overview["medianMs"],cutMedianMs=profile["cut"]["medianMs"])
    limits = dict(startupBytes=512000,airplaneBytes=int(2.8*1048576),engineBytes=419430,
                  textureBytes=40*1048576,dynamicTextureBytes=52*1048576,
                  calls=200,triangles=340000,overviewMedianMs=150,cutMedianMs=308)
    failed = [k for k in limits if not 0 < metrics[k] <= limits[k]]
    offline = [r for r in rows if r["name"] not in ("server","preload14")]
    save("回归结果.json",dict(releaseId=version,checks=rows,sha256=hashes,budgets=metrics,limits=limits,
         offlineHttp=sum(r["httpRequests"] for r in offline),offlineConsole=sum(r["consoleErrors"] for r in offline),
         nativeChecks=special,passed=not failed,failedChecks=failed))
    if failed:
        raise ValueError("Budget exceeded "+str(failed))
    print(len(rows), "regressions +", len(special), "native suites passed", metrics)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("record", "all", "resume", "assemble"):
        parser.add_argument("--"+flag,action="store_true")
    parser.add_argument("--run",nargs="+",choices=qa.SUITES)
    parser.add_argument("--special",nargs="+",choices=special)
    parser.add_argument("--stack",choices=("d3d11","swiftshader"),default="d3d11")
    parser.add_argument("--jobs",type=int,default=2)
    args = parser.parse_args()
    os.environ.setdefault("NG_VERIFY_TRANSPORT","socket")
    os.environ.setdefault("NG_VERIFY_TMP",str(ROOT/".stage16-qa/browser"))
    os.environ["NG_VERIFY_ANGLE"]="swiftshader"
    os.environ.pop("NG_POLICY13_SAMPLE",None)
    hashes = qa.digests()
    version = qa.release_id(hashes)
    if args.record:
        audit()
        save("待验发布件.json",hashes)
        qa.write(review/"SHA-256.txt","".join(f"{v}  {k}\n" for k,v in sorted(hashes.items())))
    qa.require_recorded(hashes)

    def run(name):
        if args.resume:
            try:
                previous.validate(qa.read(qa.LOGS/(name+".json")),version)
                return True
            except (ValueError,FileNotFoundError):
                pass
        row=qa.run_suite(name,version)
        try:
            previous.validate(row,version)
            return True
        except ValueError:
            return False

    suites = list(qa.SUITES) if args.all else args.run or []
    outcomes = []
    if "profile" in suites:
        outcomes.append(run("profile"))
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        outcomes.extend(pool.map(run,[s for s in suites if s not in timed]))
    for name in (special if args.all else args.special or []):
        outcomes.append(extra(name,args.stack,version,args.resume))
    for s in timed[1:]:
        if s in suites:
            outcomes.append(run(s))
    if hashes != qa.digests():
        raise ValueError("Build changed during verification")
    if args.assemble:
        assemble(hashes,version)
    if not all(outcomes):
        raise SystemExit("Regression failed")
