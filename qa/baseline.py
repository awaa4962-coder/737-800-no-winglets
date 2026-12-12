"""Freeze the signed-off Phase 16 files outside all candidate build roots.

The comparison oracle is the release itself, never an approximation rebuilt from
HEAD. A second "freeze" verifies the existing freeze and refuses to replace it.
"""
from argparse import ArgumentParser
from hashlib import sha1, sha256
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
STORE = ROOT / ".stage17-qa"
FROZEN = STORE / "frozen"
OLD = "737-800/第十六阶段验收"
WEB = "737-800/dist-web/"
AIR = "737-800 三维研习室.html"
ENGINE = "CFM56-7B 发动机剖视.html"
COMMIT = "e7238386a681e2c6022bc2b2b1481d8e83970adf"
RELEASE = "30bc0cd1e3c5da25df11f4512c4c69e699c17af058003a96da1835966cf27ab3"
SUITES = ("profile server animation apron panels training kinematics details gear "
          "exhaust hangar liveries default exterior-density ui-ux geometry13 "
          "wing-fit13 tile13 policy13 render13 optics13 livery14 preload14").split()
NATIVE = "early15 diagnose16 doors15 paint15 section15 stalls15".split()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def encode(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def source_hashes(archive):
    # Compare every ZIP member to the frozen commit. Do not extract any member.
    with ZipFile(archive) as z:
        names = z.namelist()
        require(len(names) == len(set(names)) == 199, "Bad source archive inventory")
        result = {}
        for name in names:
            rel = name.removeprefix("737-800/")
            require(rel and rel != name and ".." not in Path(rel).parts, "Non-project source")
            content = z.read(name)
            result[rel] = sha1(b"blob " + str(len(content)).encode() + b"\0" + content).hexdigest()
        return result


def audit(base, git_check=False):
    prior = base / OLD
    report = json.loads((prior / "回归结果.json").read_bytes())
    lines = (prior / "SHA-256.txt").read_text(encoding="utf-8-sig").splitlines()
    hashes = {name: value for value, name in (line.split("  ", 1) for line in lines)}
    require(len(lines) == len(hashes) == 23, "Bad reference hash manifest")
    require(sha256(encode(sorted(hashes.items()))).hexdigest() == RELEASE == report["releaseId"],
            "Release ID mismatch")
    require(hashes == report["sha256"] == json.loads((prior / "待验发布件.json").read_bytes()),
            "The reference release and historical run are different builds")
    web = base / WEB
    actual = {x.relative_to(base).as_posix() for x in web.rglob("*") if x.is_file()}
    require(set(hashes) == actual | {AIR, ENGINE}, "Unexpected web files")
    for name, value in hashes.items():
        require(digest(base / name) == value, f"Changed artifact: {name}")
    manifest = json.loads((web / "manifest.json").read_bytes())
    for item in list(manifest["packs"].values()) + list(manifest["assets"].values()):
        require(hashes[WEB + item["path"]] == item["sha256"] and
                (web / item["path"]).stat().st_size == item["bytes"], "Broken pack manifest")
    sources = source_hashes(web / "source.zip")
    if git_check:
        raw = subprocess.check_output(["git", "ls-tree", "-rz", COMMIT], cwd=ROOT)
        tracked = {}
        for row in raw.decode().rstrip("\0").split("\0"):
            info, name = row.split("\t", 1)
            tracked[name] = info.split()[2]
        require(sources == tracked, "Source archive and baseline Git tree differ")
    require(report["passed"] and not report["failedChecks"], "Historical run failed")
    require([r["name"] for r in report["checks"]] == SUITES, "Missing old regression")
    for row in report["checks"]:
        online = row["name"] in ("server", "preload14")
        require(row["releaseId"] == RELEASE and row["exitCode"] == row["consoleErrors"] == 0
                and (row["httpRequests"] > 0 if online else row["httpRequests"] == 0), row["name"])
    for suite in NATIVE:
        stamp = json.loads((prior / "d3d11" / suite / "run.json").read_bytes())
        require(stamp == {"releaseId": RELEASE, "passed": True}, "Missing or stale " + suite)
    actual_sizes = {
        "airplaneBytes": (base / AIR).stat().st_size,
        "engineBytes": (base / ENGINE).stat().st_size,
        "startupBytes": (sum((web / p).stat().st_size for p in ["index.html", "manifest.json"]) +
                         sum(manifest["packs"][k]["bytes"] for k in manifest["pages"]["viewer"])),
    }
    require(all(report["budgets"][k] == v for k, v in actual_sizes.items()), "Size drift")
    require(all(0 < report["budgets"][k] <= limit for k, limit in report["limits"].items()),
            "Out-of-range reference metric")
    doors = json.loads((prior / "d3d11/doors15/doors15.json").read_bytes())
    require(doors["htmlSha256"] == hashes[AIR], "Wrong doors build")
    slow = [{"id": c["id"], "action": c["action"], "count": c["sliceStats"]["over6ms"],
             "maxMs": c["sliceStats"]["maxSliceMs"]} for c in doors["cases"]
            if c["sliceStats"]["over6ms"]]
    require(doors["allSlicesAtMost6ms"] == (not slow), "Inconsistent door timing data")
    evidence = {p.relative_to(prior).as_posix(): digest(p)
                for p in sorted(prior.rglob("*")) if p.is_file()}
    return {"commit": COMMIT, "releaseId": RELEASE, "sha256": hashes, "sourceCount": len(sources),
            "details": report["budgets"], "limits": report["limits"], "history": evidence,
            "historicalOnly": {"suites": SUITES, "d3d11": NATIVE, "doorSliceOverruns": slow}}


def check():
    record = audit(FROZEN)
    require(record == json.loads((FROZEN / "baseline.json").read_bytes()),
            "Immutable reference record changed")
    return record


def freeze():
    if FROZEN.exists():
        return check()
    record = audit(ROOT.parent, git_check=True)
    STORE.mkdir(exist_ok=True)
    require(STORE.resolve() == STORE, "Refusing a redirected baseline directory")
    with TemporaryDirectory(dir=STORE, prefix="freeze-") as temp:
        base = Path(temp) / "bundle"
        for name in [*record["sha256"], *(f"{OLD}/{p}" for p in record["history"])]:
            src, dst = ROOT.parent / name, base / name
            require(src.resolve().is_relative_to(ROOT.parent), "Unexpected link in reference")
            dst.parent.mkdir(parents=True, exist_ok=True)
            with dst.open("xb") as out:
                out.write(src.read_bytes())
        require(audit(base) == record, "Reference changed while copying")
        (base / "baseline.json").write_bytes(encode(record))
        base.rename(FROZEN)
    return check()


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("check", "freeze"))
    outcome = freeze() if parser.parse_args().command == "freeze" else check()
    print(json.dumps(dict(releaseId=outcome["releaseId"], files=len(outcome["sha256"]),
                          sourceCount=outcome["sourceCount"], evidence=len(outcome["history"]),
                          **outcome["historicalOnly"])))
