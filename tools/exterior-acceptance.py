"""Run release-bound phase 11 checks and render the local photographic record."""
import argparse
import html
import importlib
from PIL import Image

qa = importlib.import_module("apron-acceptance")
qa.REVIEW = qa.PROJECT / "第十一阶段验收"
qa.LOGS = qa.REVIEW / "日志"
qa.SUITES["exterior-density"] = "外观特写"
VIEWS = [
    ("seam-before", "第十阶段闭盖接缝", 1), ("seam-after", "同机位的新接缝与密封背衬", 1),
    ("01-nacelle-seams", "闭盖后的前后环缝", 6), ("02-left-nacelle", "左发外侧与起动机超控孔", 8),
    ("03-right-nacelle", "右发外侧与滑油勤务门", 1), ("04-oil-service-right", "右发油箱加注盖与视窗", 1),
    ("04b-oil-service-left", "左发油箱与同向开孔", 1), ("05-reverser-louvres", "反推罩百叶与维护面板", 2),
    ("05b-reverser-keel-latches", "反推罩腹部锁钩", 7), ("05c-lockout-access", "打开反推锁定勤务门", 2),
    ("06-pylon", "吊架快卸检查盖", 3), ("06b-pylon-aft-shields", "吊架后段隔热蒙皮与排液管", 5),
    ("fan-upper-exciters-harness", "上半机匣点火激励器与编织线束", 4),
    ("fan-upper-anti-ice", "上半机匣热防冰管路与活门", 4),
    ("nose-radome-static", "雷达罩防雷条与前机身", 9), ("forward-static-ports", "静压孔与禁漆区", 9),
    ("nose-oxygen-disc", "机组氧气超压释放指示片", 11), ("belly-antenna-array", "机腹天线与排液桅杆", 10),
    ("belly-fairing-exhaust", "翼身整流罩与冲压排气百叶", 12), ("tail-pressure-relief", "后机身正压释压活门", 14),
    ("tail-trim-brush-scale", "平尾配平槽与标尺", 16), ("wing-underside-naca", "翼下 NACA 凹口", 13),
    ("wing-underside-tank-panels", "翼下油箱检修人孔", 12), ("wing-upper-filler", "翼上重力加油口", 17),
    ("wing-upper-exit-walkway", "翼上撤离通道与警戒线", 18),
]


def assemble(hashes, version):
    checks = []
    for name in qa.SUITES:
        row = qa.read(qa.LOGS / (name + ".json"))
        if row["name"] != name:
            raise ValueError(name)
        qa.validate_suite(row, version)
        checks.append(row)
    density = qa.read(qa.REVIEW / "外观特写/exterior-density.json")
    profile = qa.read(qa.REVIEW / "性能/profile.json")
    server = qa.read(qa.REVIEW / "服务器/server.json")
    panels = qa.read(qa.REVIEW / "舱门/panels.json")
    if not panels["inletBackfaces"] or server["offlineNetworkRequests"] or server["consoleErrors"]:
        raise ValueError("进气道逆向检查或离线入口验证失败")
    def measurements(perf, web):
        ov = perf["overview"]
        return dict(triangles=ov["triangles"], calls=ov["calls"], textureBytes=ov["inventory"]["textureBytes"],
                    startupBytes=web["startupBytes"], cutMedianMs=perf["cut"]["medianMs"])
    metrics = measurements(profile, server)
    old = qa.PROJECT / "第十阶段验收"
    baseline = measurements(qa.read(old/"性能/profile.json"), qa.read(old/"服务器/server.json"))
    limits = dict(triangles=340000, calls=205, textureBytes=32*1048576, startupBytes=500*1024, cutMedianMs=661.5)
    for k, v in metrics.items():
        if not 0 < v <= limits[k]:
            raise ValueError(f"{k}: {v} > {limits[k]}")
    sections = []
    for key, title, ref in VIEWS:
        filename = key + ".png"
        if filename not in density["screens"]:
            if key == "seam-before":
                continue
            raise ValueError("缺少本轮截图 " + filename)
        photo = qa.REVIEW / "外观特写" / filename
        with Image.open(photo) as im:
            if im.width < 1440 or im.height < 900:
                raise ValueError(str(photo))
        refphoto, = (qa.PROJECT / "references/phase11-exterior-density").glob(f"{ref:02d}-*.jpg")
        def figure(p, caption):
            href = qa.href(p)
            return f'<figure><a href="{href}"><img src="{href}" loading="lazy" alt="{caption}"></a><figcaption>{caption}</figcaption></figure>'
        sections.append(f'<section><h2>{html.escape(title)}</h2><div>{figure(photo,"模型实测")}{figure(refphoto,f"本地实拍 {ref:02d}")}</div></section>')
    links = "".join(f'<li><a href="{qa.href(qa.LOGS/(row["name"]+".txt"))}">{row["name"]}</a></li>' for row in checks)
    doc = ('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
           '<title>737-800 · 第十一阶段近景验收</title><style>body{margin:0 auto;max-width:1440px;padding:24px;background:#f4f4ef;color:#202d34;font:16px system-ui}'
           'h1{margin:0}section{padding:12px 0;border-top:1px solid #aab5b3}section div{display:grid;grid-template-columns:1.4fr 1fr;gap:12px}'
           'figure{margin:0}img{width:100%;height:auto;vertical-align:middle}figcaption{font-size:.85em;padding:7px 0;color:#536668}'
           'ul{display:flex;flex-wrap:wrap;gap:20px;list-style:none;padding:0}a{color:#205955}@media(max-width:720px){section div{grid-template-columns:1fr}}</style>'
           '<h1>737-800 外部细节近景验收</h1><p>左图为本地离线模型的实际渲染，右图为对应部位的实拍参考。点击图片可查看原图。'
           '第 13 号实拍为同系列机型，供翼下开口特征对照。</p><ul>'+links+'</ul>'+''.join(sections)+'</html>')
    qa.write(qa.REVIEW/"验收图.html",doc)
    qa.write(qa.REVIEW/"SHA-256.txt","".join(f"{h}  {p}\n" for p,h in hashes.items()))
    qa.write(qa.REVIEW/"回归结果.json",qa.encode(dict(releaseId=version,checks=checks,baseline=baseline,
             measurements=metrics,limits=limits,offlineHttpRequests=server["offlineNetworkRequests"],
             screenshots=density["screens"],density=density,sha256=hashes)))
    print(f"{len(checks)} checks, {len(density['screens'])} photographs, {len(hashes)} verified files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--record-release", action="store_true")
    parser.add_argument("--run", nargs="+", choices=list(qa.SUITES))
    parser.add_argument("--assemble", action="store_true")
    args = parser.parse_args()
    hashes = qa.digests()
    version = qa.release_id(hashes)
    if args.record_release:
        qa.write(qa.REVIEW/"待验发布件.json", qa.encode(hashes))
    qa.require_recorded(hashes)
    for name in args.run or []:
        qa.validate_suite(qa.run_suite(name,version), version)
    if args.assemble:
        assemble(hashes,version)
