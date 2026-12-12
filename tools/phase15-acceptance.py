"""Run local release regressions and compare compositor/JS timing on the same GPU."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from html import escape
from importlib import import_module
import os
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile

from PIL import Image, ImageChops
from release_public import inventory, source_paths, scan

previous = import_module("phase14-acceptance")
qa = previous.qa
root = qa.PROJECT
output = qa.REVIEW = root / "第十五阶段验收"
qa.LOGS = output / "日志"
frozen = root / ".stage15-qa/frozen"
stacks = ("d3d11", "swiftshader")


def write(name, obj):
    qa.write(output / name, qa.encode(obj))


def specialized(suite, stack, baseline=False):
    directory = output / ("14.1" if baseline else "15") / stack / suite
    directory.mkdir(parents=True, exist_ok=True)
    release = frozen if baseline else root.parent
    env = {**os.environ, "NG_VERIFY_RELEASE": str(release), "NG_VERIFY_ANGLE": stack,
           "NG_PHASE15_BASELINE": str(int(baseline))}
    path = directory / "run.log"
    with path.open("wb") as log:
        result = subprocess.run(["node", "tools/verify.cjs", "--"+suite, str(directory)], env=env,
                                cwd=root, stdout=log, stderr=subprocess.STDOUT)
    healthy = result.returncode == 0 and "Console errors: 0 HTTP(S) requests: 0" in path.read_text("utf8")
    record = {"suite":suite, "stack":stack, "passed":healthy, "exitCode":result.returncode,
              "htmlSha256":sha256((release/previous.AIR).read_bytes()).hexdigest()}
    qa.write(directory/"run.json", qa.encode(record))
    if not healthy:
        raise RuntimeError("专项未通过 "+str(path.relative_to(output)))
    return qa.read(directory/(suite+".json"))


def assemble(hashes, version):
    baseline = qa.read(frozen/"回归结果.json")
    checks = [qa.read(qa.LOGS/(name+".json")) for name in qa.SUITES]
    failures=[]
    for row in checks:
        if row["releaseId"]!=version:raise ValueError("Stale release evidence "+row["name"])
        try:previous.validate(row, version)
        except ValueError:failures.append("regression: "+row["name"])
    profile = qa.read(output/qa.SUITES["profile"]/"profile.json")
    manifest = qa.read(root/"dist-web/manifest.json")
    first = sum(manifest["packs"][key]["bytes"] for key in manifest["pages"]["viewer"])
    first += sum((root/"dist-web"/n).stat().st_size for n in ("index.html","manifest.json"))
    overview,cut=profile["overview"],profile["cut"]
    memory=lambda n: (root.parent/n).stat().st_size
    metrics={"startupBytes":first,"airplaneBytes":memory(previous.AIR),"engineBytes":memory(previous.ENGINE),
             "textureBytes":overview["inventory"]["textureBytes"], "calls":overview["calls"],"triangles":overview["triangles"],
             "overviewMedianMs":overview["medianMs"],"cutMedianMs":cut["medianMs"]}
    limits=dict(startupBytes=512000,airplaneBytes=int(2.8*1048576),engineBytes=419430,textureBytes=40*1048576,
                triangles=340000,calls=200,overviewMedianMs=150,cutMedianMs=308)
    for key,limit in limits.items():
        if not 0<metrics[key]<=limit:failures.append(f"{key}: {metrics[key]} (limit {limit})")
    reports={}
    for generation in ("14.1","15"):
        release_hash=(baseline["sha256"] if generation=="14.1" else hashes)[previous.AIR]
        reports[generation]={}
        for stack in stacks:
            for name in (("early15","stalls15") if generation=="14.1" else ("early15","stalls15","section15")):
                p=output/generation/stack/name
                stamp=qa.read(p/"run.json")
                if not stamp["passed"] or stamp["htmlSha256"]!=release_hash:raise ValueError(str(p))
                reports[generation].setdefault(stack,{})[name]=qa.read(p/(name+".json"))
        p=output/generation/"d3d11"/"paint15"
        stamp=qa.read(p/"run.json")
        if not stamp["passed"] or stamp["htmlSha256"]!=release_hash:raise ValueError(str(p))
        reports[generation]["paint"]=qa.read(p/"paint15.json")
    early_rows=[]
    for stack in stacks:
        early=qa.read(output/"15"/stack/"section15"/"section15-early-open.json")
        reports["15"][stack]["immediateOpen"]=early
        early_rows.append(f"<tr><td>{stack}</td><td>{escape(early['warmAtClick'])}</td>"
                          f"<td>{early['firstMountMs']:.1f}</td><td>{escape(early['warmAtMount'])}</td></tr>")
    metrics["dynamicTextureBytes"]=reports["15"]["paint"]["combined"]["bytes"]
    limits["dynamicTextureBytes"]=52*1048576
    if metrics["dynamicTextureBytes"]>limits["dynamicTextureBytes"]:failures.append("dynamicTextureBytes")
    cold_table=[]
    for stack in stacks:
        for generation in ("14.1","15"):
            test=reports[generation][stack]["early15"]
            events=test["events"]
            if generation=="15" and (events["fixed"]["mainCompile"] or events["fixed"]["mainLink"]):
                failures.append(f"{stack} immediate opening compiled or linked a shader in the production scene")
            values=(stack,generation,round(events["clickReturn"]["ms"],1),round(events["mount"]["ms"],1),
                    round(events["motion"]["ms"],1),round(test["motionGpuCompleteMs"],1),round(events["pose"]["ms"],1),
                    round(events["fixed"]["ms"],1),events["fixed"]["mainCompile"],events["fixed"]["mainLink"])
            cold_table.append("<tr>"+"".join(f"<td>{v}</td>" for v in values)+"</tr>")
    pixel={}
    for name in ("peacock-body","peacock-fin","jinbei-body","jinbei-fin"):
        relative=Path("d3d11/paint15")/(name+".png")
        with Image.open(output/"14.1"/relative) as a,Image.open(output/"15"/relative) as b:
            delta=ImageChops.difference(a.convert("RGBA"),b.convert("RGBA")).getextrema()
        pixel[name]=[v[1] for v in delta]
        if max(pixel[name][:3])>1 or pixel[name][3]:raise ValueError("4K print orientation/alpha "+name)
    checklist=[]
    for stack in stacks:
        rows=reports["15"][stack]["stalls15"]["mechanisms"]
        for r in rows:
            checklist.append({"stack":stack,"id":r["id"],"kind":r["kind"],
                "membershipUnder1ms":r["maxMembershipMsThroughFirst"] is not None and r["maxMembershipMsThroughFirst"]<1,
                "firstMotionCallbackMs":r["firstMotionCallbackMs"]})
    context_path=output/"同机复测条件.json"
    context=qa.read(context_path) if context_path.is_file() else {}
    write("性能与卡顿对照.json", {"releaseId":version,"baseline":baseline["metrics"],"final":metrics,"stackTests":reports,"measurementContext":context,
        "chartMaxRGBADiff":pixel,"membership":checklist})
    proposed=source_paths();names=[p.relative_to(root).as_posix() for p in proposed]
    if set(proposed)!=set(inventory()) or scan(proposed):
        raise ValueError("Public source inventory differs or contains private data")
    with ZipFile(root/"dist-web/source.zip") as archive:
        if set(archive.namelist())!={"737-800/"+n for n in names} or any(
            archive.read("737-800/"+n)!=p.read_bytes() for p,n in zip(proposed,names,strict=True)
        ):
            raise ValueError("Packaged source differs from the reviewed files")
    write("拟入库文件.json",{"count":len(names),"files":names,"sourceFiles":names,"findings":[]})
    membership_ok=all(c["membershipUnder1ms"] for c in checklist)
    if not membership_ok:failures.append("first-frame batch maintenance >= 1 ms")
    for c in checklist:
        if c["id"] in ("door-l1","cargo-forward") and c["firstMotionCallbackMs"]>=25:
            failures.append(f"{c['stack']} {c['id']} {c['kind']} first motion callback >= 25 ms")
    offline=[r for r in checks if r["name"] not in ("server","preload14")]
    def total(field):
        return sum(r[field] for r in offline) if all(r[field] is not None for r in offline) else None
    write("回归结果.json",{"releaseId":version,"previousRelease":baseline["releaseId"],"checks":checks,
        "sha256":hashes,"budgets":metrics,"limits":limits,"offlineHttp":total("httpRequests"),"offlineConsole":total("consoleErrors"),
        "passed":not failures,"failedChecks":failures,
        "firstFrameMembershipPass":membership_ok})
    qa.write(output/"SHA-256.txt","".join(f"{value}  {name}\n" for name,value in sorted(hashes.items())))
    rows=[];figures=[];browse=[]
    for stack in stacks:
        old=reports["14.1"][stack]["stalls15"]; new=reports["15"][stack]["stalls15"]
        if old["adapter"]!=new["adapter"]:raise ValueError("GPU adapter mismatch")
        for a,b in zip(old["mechanisms"],new["mechanisms"],strict=True):
            if (a["id"],a["side"],a["kind"])!=(b["id"],b["side"],b["kind"]):raise ValueError("Interaction mismatch")
            rows.append("<tr>"+"".join(f"<td>{escape(str(v))}</td>" for v in (stack,b["id"],b["kind"],
                round(a["firstPresentedMs"],1),round(b["firstPresentedMs"],1),round(a["mainThread"]["max"],1),
                round(b["mainThread"]["max"],1),b["compile"],b["link"]))+"</tr>")
        for key in ("radome","door-l1","cargo-forward","section"):
            figures.append(f"<figure><figcaption>{stack} · {key}</figcaption>"+''.join(
                f'<a href="{ver}/{stack}/stalls15/{key}.png"><img src="{ver}/{stack}/stalls15/{key}.png" alt="{ver} {key}"></a>' for ver in ("14.1","15"))+"</figure>")
        for key,label in (("orbit","连续拖动"),("zoom-stop","拉近至停稳"),("hd","后台高清涂装")):
            values=[stack,label]
            for sample in (old,new):
                values.extend(round(sample["browsing"][key]["frameInterval"][stat],1) for stat in ("p95","p99","max"))
            browse.append("<tr>"+"".join(f"<td>{v}</td>" for v in values)+"</tr>")
    for key in ("peacock-body","peacock-fin","jinbei-body","jinbei-fin"):
        figures.append(f"<figure><figcaption>{key} · 机身双侧或垂尾图像</figcaption>"+''.join(
            f'<a href="{v}/d3d11/paint15/{key}.png"><img loading="lazy" src="{v}/d3d11/paint15/{key}.png" alt="{v} {key}"></a>'
            for v in ("14.1","15"))+"</figure>")
    for stack in stacks:
        figures.append(f"<figure><figcaption>{stack} · 默认机位首次可操作时打开剖视，到位后截图</figcaption>"+''.join(
            f'<a href="{v}/{stack}/early15/初始机位剖视.png"><img loading="lazy" src="{v}/{stack}/early15/初始机位剖视.png" alt="{v} 初次剖视"></a>'
            for v in ("14.1","15"))+"</figure>")
    figures.append('<figure><figcaption>2 号右侧客舱门内标牌 · 实机位近景</figcaption>'
                   '<a href="停机坪/11-slide-armed.png"><img loading="lazy" src="停机坪/11-slide-armed.png" alt="滑梯标牌与 EXIT"></a> '
                   '<a href="停机坪/apron.json">五档远近采样与相邻标牌串色对照</a></figure>')
    door_dir="15/d3d11/doors15"
    door_audit=output/door_dir/"doors15.json"
    if door_audit.exists():
        sample=qa.read(door_audit)
        if sample.get("htmlSha256")==hashes[previous.AIR] and len(sample.get("placards",[]))==2:
            figures.append('<figure><figcaption>L1 标牌 · 0.75 米与 4.2 米</figcaption>'+''.join(
                f'<a href="{door_dir}/{p["file"]}"><img loading="lazy" src="{door_dir}/{p["file"]}" alt="L1 标牌"></a>'
                for p in sample["placards"])+f' <a href="{door_dir}/doors15.json">反向开关与逐片计时</a></figure>')
    context_links='<p><a href="同机复测条件.json">电源档位与同机基线</a> · <a href="静音档/性能与卡顿对照.json">静音档原始测量</a></p>' if context else ''
    qa.write(output/"验收图.html",'''<!doctype html><html lang="zh"><meta charset="utf-8"><title>737-800 第十五阶段验收</title>
<style>body{font:16px/1.6 system-ui;margin:3vw;color:#18313b}table{border-collapse:collapse}td,th{padding:.3em .8em;text-align:right;border-bottom:1px solid #ccd6d9}figure{margin:2em 0}img{width:49%;vertical-align:top}a{color:#166584}</style>
<h1>737-800 第十五阶段本地验收</h1><p><a href="性能与卡顿对照.json">双栈原始测量</a> · <a href="回归结果.json">23 项回归</a> · <a href="SHA-256.txt">交付件校验值</a></p>
<p>时间单位为毫秒。首帧取当前相机向默认帧缓冲提交运动部件三角形的时点。主线程最大值取点击回调、动画帧回调和浏览器报告的长任务中的最大耗时。每组截图左为 14.1，右为 15。</p>
<table><thead><tr><th>后端<th>机构<th>操作<th>14.1 首帧<th>15 首帧<th>14.1 最大<th>15 最大<th>编译<th>链接</thead><tbody>'''+''.join(rows)+"</tbody></table>"+
        "<h2>浏览期间的主场景帧间隔</h2><table><tr><th>后端<th>操作<th>14.1 P95<th>14.1 P99<th>14.1 最大<th>15 P95<th>15 P99<th>15 最大"+
        ''.join(browse)+"</table><h2>首屏刚可操作时立即打开剖视</h2>"
        "<p>上述冷开指每个新页面完成后台预热后的首次操作。另在页面刚就绪时直接点击，记录点击至发动机内核挂载的时间。"
        "几何挂载和首个实际绘制帧是两个不同的采样点。</p>"
        "<table><tr><th>后端<th>点击时预热状态<th>点击至挂载（ms）<th>挂载时预热状态</tr>"+
        ''.join(early_rows)+"</table><h2>默认机位立即开剖的实际绘制</h2>"
        "<p>首次可交互即点击，使用每个版本的全新浏览器配置。动作提交取主场景绘制回调，GPU 完成时间通过非阻塞 fence 采样，均从点击起计时。最后两列统计从点击直到完整剖面绘制期间主场景的调用。</p>"
        "<table><tr><th>后端<th>版本<th>点击返回<th>内核挂载<th>首次动作提交<th>动作 GPU 完成<th>机构到位<th>完整剖面<th>着色器编译<th>程序链接</tr>"+
        ''.join(cold_table)+"</table>"+context_links+''.join(figures)+"</html>")
    if failures:raise ValueError("Release gates failed: "+", ".join(failures))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--record",action="store_true");parser.add_argument("--all",action="store_true")
    parser.add_argument("--run",nargs="+",choices=qa.SUITES);parser.add_argument("--resume",action="store_true")
    parser.add_argument("--jobs",type=int,default=2);parser.add_argument("--assemble",action="store_true")
    parser.add_argument("--special",nargs="+",choices=("section15","stalls15","paint15","early15","doors15"))
    parser.add_argument("--stack",choices=stacks,default="d3d11");parser.add_argument("--baseline",action="store_true")
    args=parser.parse_args()
    os.environ.setdefault("NG_VERIFY_TRANSPORT","socket")
    os.environ.setdefault("NG_VERIFY_TMP",str(root/".stage15-qa/browser"))
    if args.special:
        for suite in args.special:specialized(suite,args.stack,args.baseline)
        sys.exit()
    hashes=qa.digests();version=qa.release_id(hashes)
    if args.record:write("待验发布件.json",hashes)
    qa.require_recorded(hashes)
    def run(name):
        if args.resume:
            try:
                previous.validate(qa.read(qa.LOGS/(name+".json")),version);return True
            except (ValueError,FileNotFoundError):pass
        row=qa.run_suite(name,version)
        try:previous.validate(row,version);return True
        except ValueError:return False
    suites=list(qa.SUITES) if args.all else args.run or []
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results=list(pool.map(run,[s for s in suites if s not in previous.TIMED]))
    results.extend(run(s) for s in suites if s in previous.TIMED)
    if hashes!=qa.digests():raise ValueError("Artifacts changed during verification")
    if args.assemble:assemble(hashes,version)
    if not all(results):raise SystemExit("A release regression failed")
