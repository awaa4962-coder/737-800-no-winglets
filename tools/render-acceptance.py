"""Collect release-bound regression records, controlled GPU samples and paired views."""
import argparse
import hashlib
import html
import importlib
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from PIL import Image

qa = importlib.import_module("apron-acceptance")
qa.REVIEW = qa.PROJECT / "第十三阶段验收"
qa.LOGS = qa.REVIEW / "日志"
qa.SUITES.update({"exterior-density": "外观特写", "ui-ux": "界面实测", "liveries": "涂装"})
legacy = list(qa.SUITES)
qa.SUITES.update({"geometry13": "几何", "wing-fit13": "翼面", "tile13": "瓦片",
                  "policy13": "调度", "render13": "采样", "optics13": "近景"})


def read_optional(path):
    return qa.read(path) if path.is_file() else None


def recorded_after_run(path, row):
    """The same evidence directory may already hold a previous candidate."""
    if not path.is_file() or not row.get("passed") or not row.get("startedUtc"):
        return False
    return path.stat().st_mtime + 1 >= datetime.fromisoformat(row["startedUtc"]).timestamp()


def assemble(hashes, version):
    root = qa.REVIEW
    rows = []
    for name in qa.SUITES:
        row = read_optional(qa.LOGS / (name + ".json")) or {"name": name}
        try:
            qa.validate_suite(row, version)
            row["passed"] = True
        except (ValueError, KeyError):
            row["passed"] = False
        rows.append(row)
    previous = qa.read(qa.PROJECT / "第十二阶段验收/回归结果.json")
    suites = {r["name"]: r for r in rows}
    def result(suite, name):
        path = root / qa.SUITES[suite] / name
        return qa.read(path) if recorded_after_run(path, suites[suite]) else None
    server = result("server", "server.json") or {}
    profile = result("profile", "profile.json") or {}
    scheduling = result("policy13", "policy13-samples.json") or {}
    tiles = result("tile13", "tile13.json") or {}
    geometry = result("geometry13", "geometry-measured.json") or {}
    overview = profile.get("overview", {})
    actual = dict(triangles=overview.get("triangles"), calls=overview.get("calls"), overviewMedianMs=overview.get("medianMs"),
                  textureBytes=overview.get("inventory", {}).get("textureBytes"),
                  startupBytes=server.get("startupBytes"), cutMedianMs=profile.get("cut", {}).get("medianMs"),
                  airplaneBytes=(qa.PROJECT.parent / "737-800 三维研习室.html").stat().st_size,
                  engineBytes=(qa.PROJECT.parent / "CFM56-7B 发动机剖视.html").stat().st_size)
    limits = dict(triangles=340000, calls=200, textureBytes=27.5*1048576, startupBytes=512000,
                  overviewMedianMs=150, cutMedianMs=308, airplaneBytes=1.61*1048576, engineBytes=.4*1048576)
    complete = len(hashes)==17 and all(r["passed"] for r in rows) and all(
        actual[k] is not None and 0 < actual[k] <= v for k,v in limits.items())
    def save(name,data):
        qa.write(root/name,qa.encode(data))
    scene12 = read_optional(root / "基线/render13.json") or {}
    scene13 = result("render13", "render13.json") or {}
    experiments = scene13.get("ab") or {}
    scenes = {"orthographic", "perspective", "section", "accessories", "wheelWell", "groundWalk", "apronStandby", "apronService"}
    measurements_present = (
        scene13.get("schema") == 3 and set(experiments) == {"pixels", "geometry", "shading", "shadingHangar", "shadingCoatOnly", "shadingShadowOnly"}
        and scenes <= scene13.get("scenes", {}).keys() and scenes <= scene12.get("scenes", {}).keys()
        and all(x.get("order") == "ABBA" and "camera" in x.get("heldConstant", []) and
                len(x.get("runs", [])) == 4 and all(len(r.get("samplesMs", [])) == 10 for r in x["runs"])
                for x in experiments.values())
    )
    baseline = dict(previous["measurements"])
    # The original audit measured the old binaries before they were retired.
    # Its fingerprint guards both stored lengths and the cross-release linkage.
    frozen = qa.PROJECT / ".stage14-qa/baseline/性能对照.json"
    if hashlib.sha256(frozen.read_bytes()).hexdigest() != "05eb9d501da6d6cc24d0225aa217eaf53b5b9c6de228f3300eb6acb6616cde66":
        raise ValueError("历史性能记录指纹不符")
    recorded = qa.read(frozen)
    if recorded["baselineHash"] != previous["sha256"]["737-800 三维研习室.html"]:
        raise ValueError("历史测量不属于第十二阶段发布件")
    for key in ("airplaneBytes", "engineBytes"):
        baseline[key] = recorded["baseline"][key]
    pre = qa.PROJECT / ".stage13-qa/rework-before"
    old_path=pre / "第十三阶段验收/回归结果.json"
    if hashlib.sha256(old_path.read_bytes()).hexdigest() != "11f9e13bdbf6f5dd7fa2f6e3de20e213ffdec207821b25b76427d80f42f66aa7":
        raise ValueError("返修前实测记录与原验收清单不符")
    old = qa.read(old_path)
    old_geometry=qa.read(pre / "第十三阶段验收/几何/geometry-measured.json")
    old_profile=qa.read(pre / "第十三阶段验收/性能/profile.json")
    def times(doc):
        return {k:v["medianMs"] for k,v in doc.items() if isinstance(v,dict) and "medianMs" in v}
    exclusive = {"第十二阶段":times(qa.read(pre/"exclusive-phase12/profile.json")),
                 "返修前":times(qa.read(pre/"exclusive-profile/profile.json")), "返修后":times(profile)}
    ablated=qa.read(pre/"ink-ablation/profile.json")
    time_windows={}
    for row in rows:
        if row["passed"]:
            begin=datetime.fromisoformat(row["startedUtc"])
            time_windows[row["name"]]=(begin,begin+timedelta(seconds=row["elapsedSeconds"]))
    overlaps=[]
    for name in ("profile","render13","policy13"):
        if name not in time_windows: continue
        start,end=time_windows[name]
        for other,(a,b) in time_windows.items():
            if other!=name and a<end-timedelta(seconds=.1) and b>start+timedelta(seconds=.1):
                overlaps.append([name,other])
    transitions=tiles.get("resolutionChanges", {})
    tile_rows=transitions.get("rows", [])
    sizes=[(t["moving"], t["pixelWidth"], t["pixelHeight"]) for t in tile_rows]
    verified_tiles=(sizes==[(True,1536,1024),(False,2048,1365)] and transitions.get("peak")==1
                    and tiles.get("gpuTiles")==1 and 0<tiles.get("dynamicBytes",0)<=45*1048576
                    and all([e["op"] for e in row["events"]]==["delete","allocate","upload"] for row in tile_rows))
    verified_offline=(server.get("consoleErrors")==[] and server.get("offlineNetworkRequests")==0
                      and all((server.get(k) or [{}])[-1].get("percent")==100 for k in ("offlineProgress","offlineEngineProgress")))
    wing_fit=result("wing-fit13","wing-fit13.json") or {}
    fits=[t for t in wing_fit.get("tests",[]) if t["stage"]=="after"]
    wing_probes=(result("exterior-density","exterior-density.json") or {}).get("wing",{}).get("wings",[])
    optics=result("optics13","optics13.json") or {}
    hw=geometry.get("hardware", {})
    latency_before=qa.PROJECT/".stage13-qa/first-motion-ab/before-20.json"
    def latency_evidence(doc):
        return dict(p95=doc.get("p95"),animation=[dict(side=row.get("side",1 if i%2==0 else -1),
                    submittedMs=row["firstSubmittedMs"],completedMs=row["firstVisibleMs"])
                    for i,row in enumerate(doc.get("rows",{}).get("animation",[]))])
    complete=bool(complete and not overlaps and verified_tiles and verified_offline and scheduling.get("rounds")==20
                  and len(fits)==72 and max(t["blank"]["max"] for t in fits)<=1 and len(wing_probes)==2
                  and optics.get("releaseSha256")==hashes["737-800 三维研习室.html"]
                  and 0<hw.get("triangles",0)<=150000 and 0<=hw.get("outside",40001)<=40000
                  and 0<hw.get("calls",128)<old_geometry["hardware"]["calls"])
    save("性能对照.json", dict(releaseId=version, baselineHash=previous["sha256"]["737-800 三维研习室.html"],
        baseline=baseline, current=actual, limits=limits, hardware=scene13.get("device"),
        prePatch=dict(releaseId=old["releaseId"],metrics=old["metrics"],profile=times(old_profile),wheelWell=old_geometry["hardware"],
                      scenes=qa.read(pre/"第十三阶段验收/采样/render13.json")["scenes"]),
        exclusiveProfile=exclusive,
        motionLatency=dict(beforeIdlePacing=latency_evidence(qa.read(latency_before)) if latency_before.exists() else None,
                           final=latency_evidence(scheduling),
                           method="软件渲染器完成空闲风扇帧后再启动下一次间隔计时。用户操作可取消等待。各次正式采样保留原始提交和 GPU 完成时间，左右发交替，各十次，P95 取第二大值。"),
        wingSurface=dict(comparisons=len(fits),testedPixels=sum(t["blank"]["count"] for t in fits),
                         maxRGB8LSB=max((t["blank"]["max"] for t in fits),default=None),
                         fixedRibTest=wing_fit.get("webSeam"),nacaAndPartCounts=wing_probes),
        overlappingRegressionProcesses=overlaps,
        prePatchWingAblation={name:ablated[name]["wingDiagnostic"] for name in ("overview","cut")},
        wingAblationMethod="原版第十三阶段离线件，独占运行。固定相机、像素和光照，ABBA 开启与隐藏全部翼面专用刻线材质，记录渲染提交和同步读回。此对照包含这些材质所绘几何的开销。",
        profileMethod="三份发布件分别独占运行相同的 profile 机位和 1094×828 帧缓冲。每个机位预热 2 帧，7 帧逐帧同步读回，取中位数。保留旧验收的历史记录，单次历史波动的来源无法追溯。",
        method="每项固定相机矩阵、投影和 CSS 视口，按 ABBA 顺序每块预热两帧、采十帧，逐帧 readPixels 同步读回。各策略共二十帧。机库分别比对组合变体、仅 4 次阴影采样、仅清漆分级，独立测量各档位。",
        comparisons={
            "pixels":"地面漫游。同一全精几何和着色策略，改变实际像素数。",
            "geometry":"主轮舱。同一分辨率和着色策略，比较当前代码的全提交与硬件空间簇、门户和轮胎 LOD；耗时包括 CPU 提交及 GPU 绘制。",
            "shading":"主轮舱固定几何与像素，比较阴影与清漆组合变体。",
            "shadingHangar":"有投影的机库机身漆面。记录射线命中的清漆面积样本及有效投影光源，固定机位与提交量。",
            "shadingShadowOnly":"在同一机库机位仅将阴影采样从 16 次改为 4 次。",
            "shadingCoatOnly":"在同一机库机位仅切换清漆分级。"},
        controlledComplete=measurements_present, baselineScenes=scene12.get("scenes"), currentScenes=scene13.get("scenes"),
        controlled=experiments, geometry=geometry, scheduling=scheduling, tiles=tiles))
    qa.write(root/"SHA-256.txt","".join(f"{digest}  {name}\n" for name,digest in hashes.items()))
    pairs=[]
    for part,label in [("wing","主翼"),("fairing","轨道整流罩")]:
        for angle in [5,30,90]:
            pairs.append((f"{label} · {angle}°",*[root/f"翼面/{s}-{part}-{angle}.png" for s in ("before","after")]))
    for part,label in [("fuselage","静压孔与机身小字"),("wing","翼面刻线"),("nacelle","发动机滑油门"),
                       ("dial","主轮舱压力表"),("displays","驾驶舱显示屏"),("tire","轮胎侧壁")]:
        for projection,title in [("orthographic","正交"),("perspective","透视")]:
            pairs.append((f"{label} · {title}",*[root/s/(part+"-"+projection+".png") for s in ("基线","近景")]))
    for kind,label in [("static-ortho","静压孔 · 正交瓦片"),("static-perspective","静压孔 · 透视瓦片"),
                       ("door-ortho","舱门字样 · 正交瓦片"),("door-perspective","舱门字样 · 透视瓦片")]:
        pairs.append((label,root/"瓦片"/("before-"+kind+".png"),root/"瓦片"/(kind+".png")))
    pairs.append(("手机地面漫游",root/"基线/mobile-walk.png",root/"近景/mobile-walk.png"))
    for directory,name,label in [("外观特写","wing-upper-filler","翼上重力加油盖"),
                                 ("外观特写","wing-underside-tank-panels","翼下人孔和领口"),
                                 ("翼面","after-fairing-30","轨道整流罩跨棱边缘"),
                                 ("近景","displays-orthographic","主飞行显示 · 正交"),
                                 ("近景","displays-perspective","主飞行显示 · 透视"),
                                 ("近景","navigation-orthographic","导航显示 · 航向与量程"),
                                 ("近景","engineDisplay-orthographic","发动机显示 · N1 与 EGT"),
                                 ("近景","flightdeck-orthographic","驾驶舱六屏全景 · 下中屏关闭，油门台遮住部分屏面"),
                                 ("近景","dial-orthographic","刹车蓄压器表盘 · 正交"),
                                 ("近景","dial-perspective","刹车蓄压器表盘 · 透视")]:
        local=Path(directory)/(name+".png")
        pairs.append((label,root/"返修前"/local,root/local))
    pairs.append(("机库清漆与阴影",root/"采样/hangar-full.png",root/"采样/hangar-lean.png"))
    missing=[]; pair_records=[]; photos={}
    folder_suite={"翼面":"wing-fit13","瓦片":"tile13","近景":"optics13","采样":"render13","外观特写":"exterior-density"}
    for label,a,b in pairs:
        record={"view":label}
        for p in (a,b):
            relative=p.relative_to(root).as_posix()
            suite=folder_suite.get(p.relative_to(root).parts[0])
            if not p.is_file() or (suite and not recorded_after_run(p,suites[suite])):
                missing.append(relative)
                continue
            with Image.open(p) as im:
                width,height=im.size
                im.verify()
            photos[p]=dict(path=relative,width=width,height=height,sha256=hashlib.sha256(p.read_bytes()).hexdigest())
            record["before" if p==a else "after"]=photos[p]
        if a in photos and b in photos:
            if (photos[a]["width"],photos[a]["height"])!=(photos[b]["width"],photos[b]["height"]):
                raise ValueError("前后画幅不同 "+label)
        pair_records.append(record)
    matched=sum("before" in p and "after" in p for p in pair_records)
    complete=bool(complete and measurements_present and not missing)
    save("回归结果.json",dict(releaseId=version,passed=complete,legacy=legacy,checks=rows,
        offlineRequests=server.get("offlineNetworkRequests"), consoleErrors=server.get("consoleErrors"),
        photoPairs=matched,expectedPhotoPairs=len(pairs),photoEvidence=pair_records,missingPhotos=missing,
        controlledComplete=measurements_present,metrics=actual,limits=limits,sha256=hashes))
    def figure(path,caption):
        if path not in photos: return f"<p>{caption}图像待核验</p>"
        url=qa.href(path);width=photos[path]["width"];height=photos[path]["height"]
        return f'<figure><figcaption>{caption} · {width} × {height} px</figcaption><a href="{url}"><img loading="lazy" width="{width}" height="{height}" src="{url}" alt="{caption}"></a></figure>'
    def card(label,a,b):
        captions=("第十二阶段","第十三阶段返修后")
        if "返修前" in a.relative_to(root).parts: captions=("第十三阶段返修前","第十三阶段返修后")
        if a.parent==root/"采样": captions=("16 次阴影采样 · 完整清漆","4 次阴影采样 · 分级清漆")
        return "<section><h2>"+html.escape(label)+"</h2><div>"+figure(a,captions[0])+figure(b,captions[1])+"</div></section>"
    cards="".join(card(*pair) for pair in pairs)
    passed=sum(r["passed"] for r in rows)
    fields=[("总览绘制调用",old["metrics"]["calls"],actual["calls"]),
            ("主轮舱硬件策略绘制调用",old_geometry["hardware"]["calls"],hw.get("calls")),
            ("静态 RGBA 纹理（MiB）",old["metrics"]["textureBytes"]/1048576,(actual["textureBytes"] or 0)/1048576),
            ("整机离线包（字节）",old["metrics"]["airplaneBytes"],actual["airplaneBytes"]),
            ("服务器首屏（字节）",old["metrics"]["startupBytes"],actual["startupBytes"])]
    for key,label in (("overview","总览"),("cut","剖视"),("accessories","附件舱")):
        fields.append((label+"独占中位数（ms）",exclusive["返修前"].get(key),exclusive["返修后"].get(key)))
    def number(x):
        return "待核验" if x is None else f"{x:,}" if isinstance(x,int) else f"{x:,.2f}"
    def table(columns,data):
        return ("<table><thead><tr>"+"".join("<th>"+c+"</th>" for c in columns)+"</tr></thead><tbody>"
                +"".join("<tr><td>"+label+"</td><td>"+number(a)+"</td><td>"+number(b)+"</td></tr>" for label,a,b in data)+"</tbody></table>")
    summary=table(("项目","返修前","返修后"),fields)
    variants=table(("机库机身受控采样","完整变体（ms）","测试变体（ms）"),
                   [(label,experiments.get(k,{}).get("beforeMs"),experiments.get(k,{}).get("afterMs"))
                    for k,label in (("shadingHangar","阴影与清漆一起分级"),("shadingShadowOnly","仅 4 次阴影采样"),("shadingCoatOnly","仅清漆分级"))])
    page=f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>737-800 第十三阶段近景验收</title><style>*{{box-sizing:border-box}}body{{max-width:1440px;margin:2em auto;padding:0 2%;background:#ecf0f1;color:#18343c;font:16px/1.55 system-ui}}section{{margin:2em 0}}section div{{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}}figure{{margin:0;background:white}}figcaption{{padding:5px 12px}}img{{display:block;width:100%;height:auto;max-height:720px;object-fit:contain}}a{{color:#006472}}@media(max-width:640px){{section div{{grid-template-columns:1fr}}}}</style>
<h1>737-800 第十三阶段近景验收</h1><p>当前构建已通过 {passed}/{len(rows)} 项核验，已配对 {matched}/{len(pairs)} 组画面。点击图像可查看原始像素。</p>
<p><a href="性能对照.json">性能与受控实验</a> · <a href="回归结果.json">逐组记录</a> · <a href="SHA-256.txt">交付件校验值</a></p>
<style>table{{border-collapse:collapse;margin:1em 0}}th,td{{padding:.4em .8em;border-bottom:1px solid #bdcbd0;text-align:right;font-variant-numeric:tabular-nums}}th:first-child,td:first-child{{text-align:left}}</style>
<h2>返修实测</h2>{summary}<h2>机库阴影与机身清漆</h2><p>每档 20 帧，锁定机位、画幅和提交几何。耗时越低越好。</p>{variants}{cards}</html>"""
    qa.write(root/"验收图.html",page)
    print(f"{passed}/{len(rows)} checks, {len(hashes)} files, release accepted={complete}",flush=True)
    return complete


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--record",action="store_true")
    parser.add_argument("--run",nargs="+",choices=qa.SUITES)
    parser.add_argument("--resume",action="store_true",help="Skip passing suites with this release's hash")
    parser.add_argument("--jobs",type=int,default=1)
    parser.add_argument("--assemble",action="store_true")
    args=parser.parse_args()
    hashes=qa.digests()
    version=qa.release_id(hashes)
    if args.record:
        qa.write(qa.REVIEW/"待验发布件.json",qa.encode(hashes))
    qa.require_recorded(hashes)
    selection=args.run or []
    if args.resume:
        selected=[]
        for name in selection or list(qa.SUITES):
            row=read_optional(qa.LOGS/(name+".json")) or {}
            try:
                qa.validate_suite(row,version)
                if name=="render13":
                    sample=read_optional(qa.REVIEW/"采样/render13.json") or {}
                    if sample.get("schema")!=3: selected.append(name)
            except (ValueError,KeyError):
                selected.append(name)
        selection=selected
    if selection:
        timed=[n for n in selection if n in ("policy13","profile","animation","render13")]
        functional=[n for n in selection if n not in timed]
        with ThreadPoolExecutor(max_workers=args.jobs) as workers:
            rows=list(workers.map(lambda n:qa.run_suite(n,version),functional))
        for name in timed:
            rows.append(qa.run_suite(name,version))
        for row in rows:
            qa.validate_suite(row,version)
    if args.assemble and not assemble(hashes,version):
        raise SystemExit(1)
