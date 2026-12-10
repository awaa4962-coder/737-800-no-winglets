"""Pair genuine offline renders and publish the measured phase-four results."""
import html
import json
from pathlib import Path

project = Path(__file__).resolve().parents[1]
folder = project / "第四阶段验收"
previous = folder / "第三阶段原图"
current = folder / "第四阶段原图"
views = [
    ("01-open-cowls", "风扇包皮与撑杆", "看两片包皮内侧的框肋、下缘锁扣和机匣上的支撑点。"),
    ("01b-cowl-liner", "开盖侧下视", "观察附件、撑杆、活动内衬和固定机匣的相对位置。"),
    ("02-agb-idg", "附件齿轮箱与整体驱动发电机", "同侧对照压铸壳体、安装法兰、油滤壳与管线的连接关系。"),
    ("03-oil-tank", "发动机滑油箱", "筒身、环箍、加油口及回油管使用不同的几何和表面处理。"),
    ("04-oil-gauge", "滑油箱视油镜", "近看刻度、镜框与液面。读数用于教学辨认。"),
    ("05-refueling", "右翼压力加油控制面板", "辨认三路油量窗、蓝色阀位灯、防误触护罩及三爪接头。"),
    ("05b-fuel-face", "加油面板正视", "朝向面板，核对英文丝印、三路显示窗与接头开口。"),
    ("06-brake", "碳刹车与磨损指示销", "比较碳盘叠层、金属压盘、活塞壳体和指示销的导向衬套。"),
    ("07-wheel-well", "主轮舱内部", "从同一舱口辨认容器、箍带、管束、接头和隔框。"),
    ("07b-hydraulics", "轮舱液压油箱", "对照储油器、液位窗、金属环箍和管路。"),
    ("08-pitot-cover", "皮托管套与飘带 · 一侧", "检查保护套收口、帆布纹理和飘带文字。"),
    ("09-pitot-reverse", "皮托管套与飘带 · 另一侧", "绕到同一探头的另一面，核对 REMOVE BEFORE FLIGHT 字序。"),
    ("10-bypass-pin", "前轮转弯旁通销", "近看拉环、插销、金属鸡眼和飘带。"),
    ("11-wheel-chock", "轮挡", "从轮轴前方观察楔体防滑面与绳柄。"),
    ("12-safety-cone", "机坪警示锥", "近看八角橡胶底座、锥身和银白反光带。"),
    ("13-potable-water", "饮用水勤务盖", "观察盖板锁扣、铰链、门缝和丝印的层次。"),
    ("14-lavatory", "污水勤务盖", "从对应勤务侧比较门框内缘和快卸锁扣。"),
    ("15-apu-inlet", "APU 进气门", "比较齐平门边界、紧固件和机身曲面间的过渡。"),
    ("16-external-power", "外接电源盖", "近看机头下方盖板与蒙皮的分界。"),
    ("17-cowl-instructor", "教员定位 · 风扇包皮未锁", "两版分别按真实教员定位按钮，比较学员能看到的缝隙、锁扣与周边短舱。"),
]


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


old_cameras = {item["name"]: item for item in read(previous / "cameras.json")}
new_cameras = {item["name"]: item for item in read(current / "cameras.json")}
figures = []
for key, title, caption in views:
    if key != "17-cowl-instructor":
        old, new = old_cameras[key], new_cameras[key]
        for field in ("position", "target", "fov", "width", "height"):
            if old[field] != new[field]:
                raise ValueError(f"Camera mismatch in {key}: {field}")
    pair = []
    for label, directory in (("第三阶段", previous), ("第四阶段", current)):
        src = directory / (key + ".png")
        if not src.is_file():
            raise FileNotFoundError(src)
        url = html.escape(src.relative_to(folder).as_posix(), quote=True)
        pair.append(f'<figure><a href="{url}"><img loading="lazy" src="{url}" alt="{label} · {title}"></a><figcaption>{label}</figcaption></figure>')
    figures.append(f'<section id="{key}"><h2>{title}</h2><p>{caption}</p><div class="pair">{"".join(pair)}</div></section>')

report = read(folder / "回归结果.json")
checks = report["checks"]
training = report["maintenance"]
verified = sum(item["exitCode"] == 0 for item in checks)
errors = sum(item["consoleErrors"] for item in checks)
requests = sum(item["externalHttpRequests"] for item in checks)
validation = (
    f'<p>离线浏览器回归通过 {verified}/{len(checks)} 组，控制台错误 {errors}，HTTP(S) 请求 {requests}。'
    f'检查了 {training["finishFamilies"]} 类表面处理和 {training["printedFaces"]} 个飘带印字面。'
    f'教员定位视点距未锁包皮锁扣 {training["unlatchedCowl"]["metresToLatches"]:.2f} 米，点击可完成判分。</p>'
)
frames = list(report["culling"].values())
validation += (
    f'<p>额外对 {len(frames)} 个机位逐像素比较了视锥剔除开启和关闭的同一帧，'
    f'共 {sum(f["width"]*f["height"] for f in frames):,} 个像素，'
    f'其中 {sum(f["differentPixels"] for f in frames):,} 个像素有差异。'
    '<a href="culling.json">查看逐机位读回结果</a></p>'
)
rows = []
for metric in report["measurements"]:
    rows.append(f"<tr><th>{html.escape(metric['name'])}</th><td>{metric['before']:,}</td><td>{metric['after']:,}</td><td>{metric['deltaPercent']:+.2f}%</td></tr>")
document = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>737-800 机务检查件 · 第四阶段近景对照</title>
<style>*{box-sizing:border-box}html{scroll-behavior:smooth}body{max-width:1600px;margin:auto;padding:clamp(16px,3vw,48px);font:16px/1.65 system-ui,'Microsoft YaHei',sans-serif;color:#193734;background:#f4f6f3}h1{font-size:clamp(25px,3.1vw,46px);line-height:1.15;margin:.4em 0}h2{font-size:clamp(19px,2.2vw,30px);margin:0}p{max-width:78ch;margin:.4em 0 1em}a{color:#145b54;text-underline-offset:.2em}nav{display:flex;flex-wrap:wrap;gap:1em}section{padding-top:2em;margin-bottom:1em}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}figure{margin:0;position:relative;background:#e1e8e8;border:1px solid #c9d2cf}img{display:block;width:100%;height:auto}figcaption{position:absolute;bottom:.6em;left:.7em;background:#f8f9f3ed;border-radius:3px;padding:.14em .55em;font-size:13px;pointer-events:none}table{border-collapse:collapse;min-width:min(100%,570px);font-variant-numeric:tabular-nums}th,td{padding:.32em .85em;border-bottom:1px solid #c6d3cf;text-align:right}th:first-child{text-align:left;padding-left:0}footer{margin-top:2em}@media(max-width:650px){.pair{grid-template-columns:1fr}nav{gap:.5em 1em}}</style>
<h1>737-800 机务检查件近景对照</h1><p>前 19 组使用同一机位、视角、分辨率和摄影棚。最后一组使用各版本的教员定位。点击图片可按原始分辨率查看。</p>
<nav><a href="../../737-800 三维研习室.html">整机实训</a><a href="../../CFM56-7B 发动机剖视.html">发动机剖视</a><a href="验收图.html">教学回归截图</a><a href="#metrics">体积及渲染开销</a><a href="回归结果.json">回归与校验值</a></nav>
""" + "".join(figures) + """<section id="metrics"><h2>体积及渲染开销</h2><p>同一测试机、1094 × 828 软件渲染画布。耗时取预热后七帧的中位数，包含像素读回。</p>
<table><thead><tr><th>指标</th><th>第三阶段</th><th>第四阶段</th><th>变化</th></tr></thead><tbody>""" + "".join(rows) + """</tbody></table></section><section><h2>回归验收</h2>""" + validation + """</section>
<footer>外形核对　<a href="https://commons.wikimedia.org/wiki/File:Engine_of_United_737-800.jpg">737-800 发动机实拍</a>　<a href="https://www.safran-group.com/products-services/boeing-737-ng-max-carbon-brake">赛峰 737NG 碳刹车</a></footer></html>"""
(folder / "近景对照.html").write_text(document, encoding="utf-8")
