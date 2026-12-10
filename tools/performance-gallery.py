"""Pair fourth/fifth edition WebGL captures taken by maintenance-views.cjs."""
from pathlib import Path
from html import escape
import json

root = Path(__file__).resolve().parents[1] / '第五阶段验收'
def read(path):
    return json.loads(path.read_text(encoding='utf8'))

views = {
    '00-overview':'整机与平翼尖', '00-hangar':'维修机库', '00-section':'原位发动机剖视',
    '00-ground':'地面漫游与前轮', '01-open-cowls':'风扇包皮与撑杆', '01b-cowl-liner':'包皮内衬和附件区',
    '02-agb-idg':'附件齿轮箱与 IDG', '03-oil-tank':'发动机滑油箱', '04-oil-gauge':'油量刻度与视油镜',
    '05-refueling':'加油舱开口与门内侧','05b-fuel-face':'压力加油面板与三爪接头',
    '06-brake':'碳刹车与磨损销','07-wheel-well':'主轮舱','07b-hydraulics':'液压储油器',
    '08-pitot-cover':'皮托管套和飘带','09-pitot-reverse':'飘带背面文字','10-bypass-pin':'前轮转弯旁通销',
    '11-wheel-chock':'轮挡与前轮毂','12-safety-cone':'地面警示锥','13-potable-water':'饮用水勤务盖',
    '14-lavatory':'污水勤务盖','15-apu-inlet':'APU 进气门','16-external-power':'外接电源盖',
    '17-cowl-instructor':'教员定位未锁风扇包皮'}
editions=['第四阶段','第五阶段']
manifests=[{v['name']:v for v in read(root/e/'cameras.json')} for e in editions]
sections=[]
for key,title in views.items():
    a,b=(m[key] for m in manifests)
    if key!='17-cowl-instructor':
        for field in ['position','target','width','height','fov']:
            if a[field]!=b[field]:
                raise ValueError(f'Different camera at {key}: {field} {a[field]} / {b[field]}')
    figures=[]
    for edition in editions:
        src=edition+'/'+key+'.png'
        if not (root/src).is_file(): raise FileNotFoundError(src)
        frame=manifests[editions.index(edition)][key]
        size=f'width="{frame.get("width",1440)}" height="{frame.get("height",900)}"'
        figures.append(f'<figure><figcaption>{edition}</figcaption><a href="{src}"><img {size} loading="lazy" src="{src}" alt="{edition} · {title}"></a></figure>')
    sections.append(f'<section id="{key}"><h2>{title}</h2><div class="pair">{"".join(figures)}</div></section>')
perf=read(root/'profile.json')
rows=[]
for row in perf['comparison']:
    def fmt(x):
        return f'{x:,.2f}'.rstrip('0').rstrip('.') if isinstance(x,float) else f'{x:,}'
    rows.append(f'<tr><th>{escape(row["view"])}</th><td>{escape(row["metric"])}</td><td>{fmt(row["before"])}</td><td>{fmt(row["after"])}</td></tr>')
nav=''.join(f'<a href="#{key}">{views[key]}</a>' for key in ['00-overview','00-hangar','00-section','00-ground','02-agb-idg','05b-fuel-face','06-brake','08-pitot-cover','13-potable-water'])
page=f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>737-800 · 第五阶段验收</title><style>*{{box-sizing:border-box}}body{{margin:auto;max-width:1560px;background:#f5f6f3;color:#1e3936;font:16px/1.6 system-ui,'Microsoft YaHei',sans-serif;padding:clamp(16px,3vw,48px)}}h1{{margin:.3em 0;font-size:clamp(28px,4vw,48px)}}h2{{font-size:clamp(20px,2vw,30px);margin:0 0 .35em}}a{{color:#185c55;text-underline-offset:.2em}}nav{{display:flex;gap:.4em 1em;flex-wrap:wrap}}section{{padding-top:2em}}.pair{{display:grid;grid-template-columns:1fr 1fr;gap:12px}}figure{{margin:0}}figcaption{{font-size:14px;color:#4f605b}}img{{width:100%;height:auto;display:block;background:#dce4e7}}table{{border-collapse:collapse;min-width:min(100%,540px);font-variant-numeric:tabular-nums}}td,th{{padding:.3em .8em;text-align:right;border-bottom:1px solid #cad4d1}}th:first-child,td:nth-child(2){{text-align:left}}@media(max-width:690px){{.pair{{grid-template-columns:1fr}}}}</style>
<h1>737-800 第五阶段验收</h1><p>点击截图可看原图。前 23 组复用了相机位置、目标点、视角和画布尺寸，最后一组通过各版本的教员定位按钮进入。</p>
<nav><a href="../../737-800 三维研习室.html">打开整机</a><a href="../../CFM56-7B 发动机剖视.html">打开独立发动机</a><a href="#performance">性能实测</a><a href="回归结果.json">回归记录</a><a href="profile.json">性能数据</a><a href="外形射线复核.json">外形射线复核</a></nav><nav>{nav}</nav>
{"".join(sections)}<section id="performance"><h2>同机实测</h2><p>整机与剖视使用 1094 × 828 的 SwiftShader 画布，预热后同步读回七帧，取中位数。阴影栏记录独立重绘一次阴影时增加的三角形数。</p><table><thead><tr><th>机位</th><th>指标</th><th>第四阶段</th><th>第五阶段</th></tr></thead><tbody>{"".join(rows)}</tbody></table></section></html>'''
(root/'验收图.html').write_text(page,encoding='utf8')

