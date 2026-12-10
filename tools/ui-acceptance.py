"""Build the phase 12 evidence record from verified release hashes and browser runs."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import html
import importlib
from PIL import Image

qa = importlib.import_module("apron-acceptance")
qa.REVIEW = qa.PROJECT / "第十二阶段验收"
qa.LOGS = qa.REVIEW / "日志"
qa.SUITES.update({"exterior-density": "外观特写", "ui-ux": "界面实测"})
UI = {
    "desktop-light": "桌面 · 陶瓷浅色", "desktop-dark": "桌面 · 深空暗色",
    "desktop-clean": "桌面 · 纯净看机", "engine-actions": "发动机就地操作",
    "engine-light": "独立发动机 · 陶瓷浅色", "engine-dark": "独立发动机 · 深空暗色",
    "mobile-peek": "手机 · 默认收起", "mobile-half": "手机 · 半开工作台",
    "mobile-full": "手机 · 全开 ATA 目录", "mobile-card": "零件检查摘要",
    "mobile-walk": "第一人称地面漫游", "mobile-run": "虚拟摇杆跑步",
    "apron-confirm": "停机坪作业切换确认", "mobile-plug-selected": "已拿起地面电源插头",
    "mobile-plug-ready": "打开 114AR 后的对接提示", "mobile-plug-locked": "地面电源插接完成",
}
FIT = {"oil": "发动机滑油门、字标与门缝", "static": "前机身双静压孔",
       "grille": "冲压空气排气百叶边框", "walkway": "翼上撤离通道边界与警示字"}


def assemble(hashes, version):
    rows = [qa.read(qa.LOGS / (name+".json")) for name in qa.SUITES]
    for name, row in zip(qa.SUITES, rows):
        if name != row["name"]:
            raise ValueError(name)
        qa.validate_suite(row, version)
    profile = qa.read(qa.REVIEW / "性能/profile.json")
    server = qa.read(qa.REVIEW / "服务器/server.json")
    ui = qa.read(qa.REVIEW / "界面实测/ui-ux.json")
    fit=qa.read(qa.REVIEW / "贴合测量.json")
    if fit["sha256"] != hashes["737-800 三维研习室.html"]:
        raise ValueError("贴合测量与当前整机发布件的 SHA-256 不一致")
    data = dict(triangles=profile["overview"]["triangles"],calls=profile["overview"]["calls"],
                textureBytes=profile["overview"]["inventory"]["textureBytes"],startupBytes=server["startupBytes"],
                cutMedianMs=profile["cut"]["medianMs"])
    limits = dict(triangles=340000,calls=205,textureBytes=32*1048576,startupBytes=512000,cutMedianMs=661.5)
    if any(not 0 < data[k] <= limit for k, limit in limits.items()) or server["offlineNetworkRequests"] or server["consoleErrors"]:
        raise ValueError("性能预算或离线验证未通过")
    def figure(key, caption):
        f = qa.REVIEW / "界面实测" / (key+".png")
        with Image.open(f) as im:
            width,height=im.size
        if key not in ui["screens"] or min(width,height)<390:
            raise ValueError(f)
        url=qa.href(f)
        return f'<figure><a href="{url}"><img loading="lazy" width="{width}" height="{height}" src="{url}" alt="{html.escape(caption)}"></a><figcaption>{html.escape(caption)}</figcaption></figure>'
    images = "".join(figure(k,v) for k,v in UI.items())
    pairs = "".join('<section><h2>'+v+'</h2><div class="pair">'+figure("before-"+k,"第十一阶段")+figure("after-"+k,"第十二阶段")+"</div></section>" for k,v in FIT.items())
    body = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>737-800 第十二阶段验收</title><style>*{box-sizing:border-box}body{margin:32px auto;max-width:1450px;padding:0 20px;color:#163b40;background:#f2f6f6;font:16px/1.6 system-ui}h1,h2{line-height:1.2}figure{margin:0;background:white;border-radius:10px;overflow:hidden}img{display:block;width:100%;height:auto;max-height:640px;object-fit:contain;background:#e7eeee}figcaption{padding:8px 14px}.grid,.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:12px}.pair{grid-template-columns:1fr 1fr}section{margin:32px 0}a{color:#145f62}@media(max-width:640px){.pair{grid-template-columns:1fr}}</style>"""
    body += f'<h1>737-800 第十二阶段验收</h1><p>15 组回归通过。390 × 844 竖屏实测，默认视口可操作面积 {ui["mobile"]["peekClear"]:.1%}，地面漫游 {ui["mobile"]["walkClear"]:.1%}。点击截图可看原图。</p><p><a href="回归结果.json">测试记录</a> · <a href="SHA-256.txt">发布件校验值</a> · <a href="贴合测量.json">模型贴合测量</a></p><p>整机 {data["triangles"]:,} 个三角形，{data["calls"]} 次绘制。服务器首屏 {data["startupBytes"]/1024:.1f} KiB，固定分辨率下发动机剖视中位帧耗时 {data["cutMedianMs"]:.1f} ms。</p><h2>桌面与手机操作</h2><div class="grid">{images}</div>{pairs}</html>'
    qa.write(qa.REVIEW / "验收图.html",body)
    qa.write(qa.REVIEW / "SHA-256.txt","".join(f"{v}  {k}\n" for k,v in hashes.items()))
    qa.write(qa.REVIEW / "回归结果.json",qa.encode(dict(releaseId=version,checks=rows,measurements=data,limits=limits,
        offlineHttpRequests=server["offlineNetworkRequests"],consoleErrors=len(server["consoleErrors"]),ui=ui,fit=fit,sha256=hashes)))
    print(f"{len(rows)} groups verified, {len(hashes)} release files.")


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--record-release",action="store_true")
    parser.add_argument("--run",nargs="+",choices=list(qa.SUITES))
    parser.add_argument("--run-all",action="store_true",help="Run timing checks in isolation, then the functional suites")
    parser.add_argument("--assemble",action="store_true")
    args=parser.parse_args()
    hashes=qa.digests()
    version=qa.release_id(hashes)
    if args.record_release:
        qa.write(qa.REVIEW/"待验发布件.json",qa.encode(hashes))
    qa.require_recorded(hashes)
    for name in args.run or []:
        qa.validate_suite(qa.run_suite(name,version),version)
    if args.run_all:
        # Time measurements are only comparable while the software renderer
        # has the machine to itself. Each functional suite uses its own profile.
        for name in ("profile", "animation"):
            qa.validate_suite(qa.run_suite(name,version),version)
        functional = ["apron","panels","exterior-density","training","ui-ux","server",
                      "liveries","hangar","kinematics","details","gear","default","exhaust"]
        with ThreadPoolExecutor(max_workers=3) as workers:
            rows=list(workers.map(lambda name: qa.run_suite(name,version),functional))
        for row in rows:
            qa.validate_suite(row,version)
    if args.assemble:
        assemble(hashes,version)
