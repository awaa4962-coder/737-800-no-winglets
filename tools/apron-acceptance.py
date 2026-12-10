"""Verify a packaged aircraft release and build its local evidence gallery."""
import argparse
import hashlib
import html
import json
import os
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from PIL import Image


PROJECT = Path(__file__).resolve().parents[1]
REVIEW = PROJECT / "第十阶段验收"
LOGS = REVIEW / "日志"
SUITES = {
    "profile": "性能", "server": "服务器", "animation": "动画", "apron": "停机坪",
    "panels": "舱门", "training": "教学", "kinematics": "机构", "details": "外部细节",
    "gear": None, "exhaust": None, "hangar": None, "liveries": None, "default": None,
}
PHOTOS = [
    ("15-drag", "自由视角 · 拖出接头", "按住电源插头向机身拖动，观察电缆与玩家手的位置。", None),
    ("16-shut-panel", "盖板关闭时的拦截", "在 114AR 盖板仍关闭时尝试对接，检查提示与插头状态。", None),
    ("17-magnet", "电源插座 · 磁吸锁紧", "拖入插座接合区，观察绿色对齐环和松手提示。", None),
    ("18-carry", "第一人称 · 携带接头", "在地面漫游视角查看手持接头与操作提示。", None),
    ("19-run", "机坪跑步", "按住 Shift 或使用跑步按钮，检查当前档位和速度。", None),
    ("20-no-bond", "注油联锁", "静电搭接未完成时禁止注油。", None),
    ("manual-p15-switches", "翼下实操 · 三路加油活门", "在飞机的实体面板上点动拨杆，对照工作台、蓝色指示灯及三路油量。", "7/07"),
    ("01-stand-day", "208 机位与待命车道", "地面引导中线通向 B738 停止横线。客梯与机务车辆分居机位两侧。", 2),
    ("02-utilities", "从地井接通勤务接口", "对照机头电源电缆、机腹预调空气软管和后机腹清水接头。", 15),
    ("03-hydrant-pit", "双圆盖燃油地井", "红框围住供油地井与相邻井盖，供油软管从井内引出。", 1),
    ("04-refuel-interlock", "注油联锁", "检查接地线夹尚未接好时的拦截提示与油量状态。", 5),
    ("05-refuelling", "地井至右翼的供油路径", "沿供油软管、管线车和翼下接头核查两段油路。", 5),
    ("06-refuel-panel", "压力加油面板", "观察三路油量读数、活门灯和对接的压力加油嘴。", "7/07"),
    ("07-tank-levels", "三油箱与液位", "对照 MAIN 1、CENTER、MAIN 2 的目标油量、读数与油箱透视。", None),
    ("08-baggage", "前货舱与传送带", "皮带臂对接右前货舱门槛，行李经皮带和货舱口交接。", 18),
    ("09-boarding", "客梯靠接 L1", "从左侧观察客梯平台、伸出的液压支腿与前登机门。", 19),
    ("10-dusk", "黄昏照明", "检查机坪高杆灯、客舱窗带与停机坪设备在黄昏下的位置。", 15),
    ("11-slide-armed", "客舱门标牌", "沿门内衬查看 EXIT 边缘与 SLIDE ARMED 标识。", None),
    ("12-pca", "预调空气软管", "黄色大口径波纹管从井内引出，接入机腹 PCA 混合总管。", "7/05"),
    ("13-water", "后机腹饮用水勤务", "观察井盖、水管与饮用水勤务面板的对接位置。", None),
    ("14-pca-side", "PCA 风管 · 侧视", "从侧面查看出井点、管身弧线与机腹接头。", "7/05"),
]

REVERSE_VIEWS = [
    ("reverse-inlet-left", "左发 · 从附件舱向前看进气道后隔框", "观察环形隔框与机匣之间的接缝。", None),
    ("reverse-inlet-right", "右发 · 从附件舱向前看进气道后隔框", "检查相反安装侧的封口和法兰。", None),
    ("reverse-inlet-bridge", "从附件舱仰视固定桥壳", "检查顶部桥壳与进气道后段的内衬。", None),
    ("reverse-outflow-forward", "外流活门 · 前闸板背面", "沿锯齿边缘查看金属内衬与封边。", None),
    ("reverse-outflow-aft", "外流活门 · 后闸板背面", "从反方向查看另一扇闸板的厚度。", None),
    ("reverse-apu", "APU 进气门 · 从风道看门背", "查看内开门的金属衬板、翻边和连杆耳座。", None),
    ("reverse-ram-left", "左冲压进气门 · 从风道看门背", "查看活动门后面的实体衬板。", None),
    ("reverse-ram-right", "右冲压进气门 · 从风道看门背", "检查对侧活动门的筋条和封边。", None),
]


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(text, encoding="utf-8")
    temp.replace(path)


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"


def digests():
    web = PROJECT / "dist-web"
    manifest = read(web / "manifest.json")
    packages = list(manifest["packs"].values()) + list(manifest["assets"].values())
    distribution = {"_headers", "LICENSE.txt", "NOTICE.txt", "THIRD_PARTY_NOTICES.md", "source.zip"}
    declared = {"index.html", "engine.html", "manifest.json", *distribution, *(p["path"] for p in packages)}
    published = {f.relative_to(web).as_posix() for f in web.rglob("*") if f.is_file()}
    if declared != published:
        raise ValueError(f"dist-web 文件与发布清单不符 {sorted(declared ^ published)}")
    if "apron-gse" not in manifest["packs"]:
        raise ValueError("发布件缺少停机坪独立分包")
    files = [web / n for n in sorted(published)]
    files += [PROJECT.parent / n for n in ("737-800 三维研习室.html", "CFM56-7B 发动机剖视.html")]
    result = {p.relative_to(PROJECT.parent).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
    for item in packages:
        if result["737-800/dist-web/" + item["path"]] != item["sha256"]:
            raise ValueError("分包哈希校验失败 " + item["path"])
    return result


def release_id(hashes):
    return hashlib.sha256(encode(sorted(hashes.items())).encode()).hexdigest()


def require_recorded(hashes):
    snapshot = REVIEW / "待验发布件.json"
    if not snapshot.is_file() or read(snapshot) != hashes:
        raise ValueError("当前构建与待验清单不同，请先执行 --record-release，再运行本构建的回归")


def run_suite(name, version):
    command = ["node", str(PROJECT / "tools/verify.cjs")]
    if name != "default":
        command.append("--" + name)
    if SUITES[name] is not None:
        command.append(str(REVIEW / SUITES[name]))
    env = {**os.environ, "NG_VERIFY_RELEASE": str(PROJECT.parent), "NG_VERIFY_WEB": str(PROJECT / "dist-web")}
    LOGS.mkdir(parents=True, exist_ok=True)
    log = LOGS / (name + ".txt")
    start = datetime.now(timezone.utc)
    with log.open("wb") as f:
        proc = subprocess.run(command, cwd=PROJECT.parent, env=env, stdout=f, stderr=subprocess.STDOUT)
    end = datetime.now(timezone.utc)
    counts = re.search(r"Console errors:\s*(\d+)\s+HTTP\(S\) requests:\s*(\d+)", log.read_text(encoding="utf-8", errors="replace"))
    row = dict(name=name, releaseId=version, exitCode=proc.returncode,
               consoleErrors=int(counts[1]) if counts else None, httpRequests=int(counts[2]) if counts else None,
               startedUtc=start.isoformat(), elapsedSeconds=round((end-start).total_seconds(), 1))
    write(LOGS / (name + ".json"), encode(row))
    print(f"{name}: exit={proc.returncode}, console={row['consoleErrors']}, HTTP={row['httpRequests']}", flush=True)
    return row


def validate_suite(row, version):
    if (row.get("releaseId") != version or row["exitCode"] != 0 or row["consoleErrors"] != 0
            or row["httpRequests"] is None or row["name"] != "server" and row["httpRequests"] != 0):
        raise ValueError("回归记录缺失、过期或失败 " + row["name"])


def href(path):
    return quote(Path(os.path.relpath(path, REVIEW)).as_posix())


def gallery(views, report, photos):
    sections = []
    for key, title, note, ref in photos:
        image, (width, height) = views[key]
        photo = ""
        if ref:
            collection, number = ("phase7-open-panels", int(ref[2:])) if isinstance(ref, str) else ("phase9-apron-gse", ref)
            source = next((PROJECT / "references" / collection).glob(f"{number:02d}_*.jpg"))
            photo = f'　<a href="{href(source)}">实拍参考</a>'
        link = href(image)
        sections.append(f'<figure id="{key}"><a href="{link}"><img src="{link}" width="{width}" height="{height}"'
                        f' loading="lazy" alt="{title}"></a><figcaption><h2>{title}</h2><p>{note}{photo}</p>'
                        '</figcaption></figure>')
    checks = "".join(f'<tr><td><a href="{href(LOGS/(r["name"]+".txt"))}">{html.escape(r["name"])}</a></td>'
                     f'<td>通过</td><td>{r["consoleErrors"]}</td><td>{r["httpRequests"]}</td></tr>' for r in report["checks"])
    fields = report["performance"]
    apron = report["apron"]
    inlet = report["reverseViews"]["inlets"]["engines"]
    hatch = report["reverseViews"]["hatches"]
    poses = [p for leaf in hatch for p in leaf["poses"]]
    pca = apron["pcaRoute"]
    light = apron["dusk"]["pavementLuminance"]["dusk"]
    clearance = apron["vehicleClearance"]
    hoses = apron["hoseClearances"]
    ramp = apron["rendering"]
    practice = apron["practice"]
    gait = practice["walk"]
    return f'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>737-800 · 第十阶段地面实操验收</title><style>
*{{box-sizing:border-box}}body{{margin:0;background:#f4f6f5;color:#142e32;font:16px/1.56 system-ui,"Microsoft YaHei",sans-serif}}
header,main{{max-width:1500px;margin:auto;padding:2rem clamp(1rem,4vw,4rem)}}header{{padding-bottom:0}}
h1{{font-size:clamp(1.9rem,4vw,3.2rem);line-height:1.15;margin:0 0 .75rem}}a{{color:#125e59;text-underline-offset:.2em}}
nav{{display:flex;flex-wrap:wrap;gap:.5rem 1.3rem}}section{{margin-bottom:2.4rem}}.gallery{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,430px),1fr));gap:1.5rem}}
figure{{margin:0;border:1px solid #cbd4d3;background:white}}figure img{{display:block;width:100%;height:auto}}
figcaption{{padding:.8rem 1.1rem}}figcaption h2{{font-size:1.14rem;margin:0}}p{{margin:.4rem 0 .8rem}}table{{border-collapse:collapse}}
th,td{{border-bottom:1px solid #cbd4d3;text-align:left;padding:.35rem .8rem}}summary{{cursor:pointer;font-weight:bold}}
</style></head><body><header><h1>737-800 地面实操 · 第十阶段验收</h1><p>13 组回归通过。点击截图可查看原图。</p>
<nav><a href="#checks">回归与性能</a><a href="回归结果.json">测量记录</a><a href="SHA-256.txt">{len(report["sha256"])} 件发布文件 SHA-256</a>
<a href="{href(PROJECT.parent/"737-800 三维研习室.html")}?environment=apron">进入离线停机坪</a></nav></header><main>
<section class="gallery">{"".join(sections)}</section><section id="checks"><h2>手动拖拽与漫游实测</h2>
<p>浏览器分别抓取、拖动、锁紧与拔除 {len(practice["orbit"])} 根实体接头。六根软管全程复用了原几何与顶点、法线缓冲。
关闭 114AR 盖板、未完成静电搭接、未接通地井供油管三种情况均被拦截。</p>
<p>以按键驱动的单次 125 ms 步进实测，站姿 {gait["walk"]["distance"]/.125:.1f} m/s、跑步 {gait["shift"]["distance"]/.125:.1f} m/s，
蹲姿 {gait["crouch"]["distance"]/.125:.1f} m/s、蹲姿快移 {gait["crouchFast"]["distance"]/.125:.1f} m/s。
地面漫游使用点击与 E 开盖、携带和锁紧，R 回收。各管卷盘长度为本机位教学设定。</p>
<p>电源线到达 {gait["leash"]["limitM"]:.0f} m 放管上限后，继续向外跑的位移为 {gait["leash"]["blockedStepM"]:.3f} m；
反向可走 {gait["leash"]["inwardStepM"]:.2f} m。冲向前机身、主轮和短舱时均在碰撞边界外停下。</p>
<h2>从舱内检查封口</h2>
<p>双发共 {sum(e["annulusRays"] for e in inlet):,} 根反向射线命中环形后隔框，风扇通道内的 {sum(e["openBoreRays"] for e in inlet)} 根射线全部通过。
进气道和顶部桥壳内外表面的实测间距为 {min(e["minSkinGapInches"] for e in inlet):.3f}–{max(e["maxSkinGapInches"] for e in inlet):.3f} 英寸。</p>
<p>从闭合到全开，左右包皮共测 {sum(len(e["doorSweep"]) for e in inlet)} 个位置。活动蒙皮、折边与内件对固定进气壳、后隔框及桥壳的穿边数为 {sum(e["triangleCrossings"] for e in inlet)}。
另有 {sum(e["backedForwardJointRays"] for e in inlet)} 根射线命中前缘接缝下的固定搭边。</p>
<p>五片活动门板在 40%、70%、100% 开度下共接受 {sum(p["backRays"] for p in poses):,} 根背面斜射线及 {sum(p["edgeRays"] for p in poses):,} 根封边射线检查。
每个开度还检查了新增内衬与相邻固定结构、双闸板之间的三角网格相交。</p>
<h2>PCA 风管与黄昏道面</h2>
<p>沿 PCA 波纹管 {pca["rings"]} 个截面测得最小弯曲半径 {pca["minBendRadiusM"]:.3f} m。非相邻管段中心线最近距离 {pca["minNonlocalDistanceM"]:.3f} m，
管壁波峰外径 {2*pca["tubeCrestRadiusM"]:.3f} m。黄昏高杆灯落点的图像亮度由关灯时 {light["withoutFlood"]:.1f} 升至开灯时 {light["underFlood"]:.1f}（0–255），周边道面为 {light["ambient"]:.1f}。</p>
<h2>靠接与撤收</h2>
<p>传送带端部距前货舱门槛 {clearance["beltSillGapM"]*100:.1f} cm，客梯平台距 L1 门槛 {clearance["stairsSillGapM"]*100:.1f} cm。
使用实际模型网格检查了 {clearance["routeAndLiftSamples"]} 个车辆行驶与举升姿态、{clearance["doorSweepSamples"]} 个门扇姿态。
井盖、管壁与插头在 {hoses["poses"]} 个放管采样中检出 {hoses["intersections"]} 处相交。</p>
<p>工作台按 kg 设置目标，翼下 P15 仪表按 lb 显示实存量。演练采用教学流量和油量设定，右主起落架的搭接柱位置为模型示意。</p>
<h2>回归与性能</h2>
<p>默认整机 {fields["triangles"]:,} 个三角形，{fields["calls"]} 次绘制，静态纹理折合 RGBA {fields["textureBytes"] / 1048576:.2f} MiB。
整机服务器首屏传输 {fields["startupBytes"]/1024:.1f} KiB，软件渲染剖视中位帧耗时 {fields["cutMedianMs"]:.1f} ms。
停机坪分包在两次进入过程中下载一次。服务器回归表中的 HTTP(S) 均为本机测试服务请求。</p>
<p>同机位下，停机坪待命为 {ramp["standby"]["calls"]} 次绘制、{ramp["standby"]["triangles"]:,} 个三角形；
三车并行作业为 {ramp["concurrent"]["calls"]} 次绘制、{ramp["concurrent"]["triangles"]:,} 个三角形。
预热后往返切换 {len(ramp["roundTrips"])} 次，GPU 几何、纹理和着色程序计数稳定。</p>
<details open><summary>各组日志</summary><table><thead><tr><th>验证组</th><th>结果</th><th>控制台错误</th><th>HTTP(S) 请求</th></tr></thead>
<tbody>{checks}</tbody></table></details></section></main></body></html>'''


def assemble(hashes):
    version = release_id(hashes)
    checks = [read(LOGS / (name + ".json")) for name in SUITES]
    for name, row in zip(SUITES, checks):
        if row["name"] != name:
            raise ValueError("回归标识与文件不符 " + name)
        validate_suite(row, version)
    server = read(REVIEW / "服务器/server.json")
    perf = read(REVIEW / "性能/profile.json")
    apron = read(REVIEW / "停机坪/apron.json")
    expected_images = {key + ".png" for key, *_ in PHOTOS}
    if expected_images - set(apron["screens"]):
        raise ValueError("本轮停机坪交互记录缺少关键机位")
    if apron["consoleErrors"] or apron["httpRequests"]:
        raise ValueError("离线停机坪存在外链或控制台错误")
    overview = perf["overview"]
    metrics = dict(triangles=overview["triangles"], calls=overview["calls"], textureBytes=overview["inventory"]["textureBytes"],
                   startupBytes=server["startupBytes"], cutMedianMs=perf["cut"]["medianMs"])
    limits = dict(triangles=340_000, calls=205, textureBytes=32*1048576, startupBytes=500*1024, cutMedianMs=661.5)
    for key, value in metrics.items():
        if not 0 < value <= limits[key]:
            raise ValueError(f"性能预算超限 {key}: {value} / {limits[key]}")
    lazy = server["apron"]
    if (server["offlineNetworkRequests"] or server["consoleErrors"] or lazy["startupRequests"]
            or lazy["downloads"] != 1 or lazy["activations"] != 2 or lazy["independentEngineRequests"]):
        raise ValueError("停机坪按需加载或离线入口异常")
    panels = read(REVIEW / "舱门/panels.json")
    reverse_images = {key + ".png" for key, *_ in REVERSE_VIEWS}
    if (not panels.get("inletBackfaces") or not panels.get("hatchBackfaces")
            or not reverse_images.issubset(panels["screenshots"])):
        raise ValueError("本次回归缺少舱内反向几何检查或截图")
    closeups = {"12-pca", "14-pca-side", "10-dusk"}
    manual = apron["practice"]
    if (set(manual["orbit"]) != {"power", "pca", "water", "bond", "fuel", "wing"}
            or not all(v["unplugged"] and v["magneticRing"] and v["errorM"] < .004 for v in manual["orbit"].values())
            or not manual["sameBuffers"] or not all(manual["walk"]["firstPerson"].values())):
        raise ValueError("手动插接或第一人称实测记录不完整")
    practice = [p for p in PHOTOS if p[0].startswith("manual-") or int(p[0][:2]) >= 15]
    photos = practice + [p for p in PHOTOS if p[0] in closeups] + REVERSE_VIEWS + [p for p in PHOTOS if p not in practice and p[0] not in closeups]
    views = {}
    for key, *_ in photos:
        file = REVIEW / ("舱门" if key + ".png" in reverse_images else "停机坪") / (key + ".png")
        with Image.open(file) as image:
            if image.format != "PNG" or min(image.size) < 400:
                raise ValueError("截图格式或分辨率异常 " + str(file))
            image.load()
            dark, bright = image.convert("L").getextrema()
            if dark == bright:
                raise ValueError("截图为空 " + str(file))
            views[key] = (file, image.size)
    report = dict(checks=checks, performance=metrics, limits=limits, sha256=hashes,
                  serverApron=lazy, offlineHttp=server["offlineNetworkRequests"], apron=apron,
                  reverseViews={"inlets": panels["inletBackfaces"], "hatches": panels["hatchBackfaces"]},
                  views=[{"file":f.relative_to(REVIEW).as_posix(),"width":s[0],"height":s[1]} for f,s in views.values()])
    page = gallery(views, report, photos)
    if digests() != hashes:
        raise ValueError("验收报告生成期间发布件发生变化")
    write(REVIEW / "检查记录.json", encode(checks))
    write(REVIEW / "回归结果.json", encode(report))
    write(REVIEW / "SHA-256.txt", "".join(f"{h}  {p}\n" for p,h in hashes.items()))
    write(REVIEW / "验收图.html", page)
    print(f"13/13 checks, {len(views)} screenshots, {len(hashes)} release files.")


def main():
    global REVIEW, LOGS
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review-dir", type=Path, default=REVIEW, help="Output folder for this release's evidence")
    parser.add_argument("--record-release", action="store_true", help="Record hashes before independent verification")
    parser.add_argument("--run", nargs="*", metavar="SUITE", help="Run selected checks, or all 13 if no suite is named")
    parser.add_argument("--assemble", action="store_true", help="Generate the gallery from completed checks for this build")
    args = parser.parse_args()
    REVIEW = args.review_dir.resolve()
    LOGS = REVIEW / "日志"
    hashes = digests()
    if args.record_release:
        write(REVIEW / "待验发布件.json", encode(hashes))
    require_recorded(hashes)
    if args.run is not None:
        selected = args.run or list(SUITES)
        if unknown := set(selected)-SUITES.keys():
            parser.error("Unknown regression suite: " + ", ".join(sorted(unknown)))
        for name in selected:
            if digests() != hashes:
                raise ValueError("发布件已更新，停止当前版本的回归")
            row = run_suite(name, release_id(hashes))
            validate_suite(row, release_id(hashes))
    if args.assemble or args.run == [] or args.run is None and not args.record_release:
        assemble(hashes)


if __name__ == "__main__":
    main()
