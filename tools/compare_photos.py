"""Pair the viewer's WebGL captures with the photographs used to fit its cameras."""
from html import escape
from pathlib import Path
import argparse
import os

from PIL import Image, ImageDraw, ImageFont, ImageOps

project = Path(__file__).resolve().parents[1]
refs = project / "references"
output = refs / "review"
output.mkdir(exist_ok=True)
report = "https://www.gov.pl/documents/905843/1047987/466ang.pdf"
lauda = "https://commons.wikimedia.org/wiki/File:CFM_56Lauda.jpg"
license_url = "https://creativecommons.org/licenses/by/3.0/"
parser = argparse.ArgumentParser()
parser.add_argument("--previous", type=Path, help="Folder containing the preceding before-root.png and before-inlet.png captures.")
previous = parser.parse_args().previous


def font(size, bold=False):
    windows = os.environ.get("WINDIR")
    if windows:
        return ImageFont.truetype(str(Path(windows) / "Fonts" / ("msyhbd.ttc" if bold else "msyh.ttc")), size)
    return ImageFont.truetype("NotoSansCJK-Bold.ttc" if bold else "NotoSansCJK-Regular.ttc", size)


def crop(image, box):
    if box is None:
        return image
    w, h = image.size
    return image.crop(tuple(round(v * (w if i % 2 == 0 else h)) for i, v in enumerate(box)))


# Crops are normalized to their own frame. Both lamp crops preserve their parent camera.
views = [
    ("profile", "整机外形 · 左侧", "profile", "EC-HBM/29-profile.jpg", "EC-HBM · 照片 29",
     None, None, "先看机鼻与窗带的高度，再沿机背看到背鳍、垂尾和平尾。实拍记录事故后检查，左进气唇可见损伤。"),
    ("quarter", "整机外形 · 右前方", "quarter", "EC-HBM/30-quarter.jpg", "EC-HBM · 照片 30",
     None, None, "对照机鼻锥度、风挡分块、发动机轴线与翼根灯的位置。两侧翼尖的投影长度反映拍摄透视。"),
    ("wing", "右主翼与翼根", "wing", "EC-HBM/65-right-wing-front.jpg", "EC-HBM · 照片 65",
     None, None, "从右翼尖沿前缘向机身看。翼根灯在发动机内侧，进气口和翼根的位置可以同时核对。"),
    ("root", "翼根连接", "root", "EC-HBM/66-right-wing-root.jpg", "EC-HBM · 照片 66",
     None, None, "看灯罩内侧的圆肩，以及整流面向机腹收束的线条。实拍中前缘面板与模型的收拢状态有差别。"),
    ("lamp", "翼根着陆灯", "inlet", "inlet-lauda-cfm56-7b-oelnt.jpg", "OE-LNT · Trainler",
     (.85, .108, 1, .274), (.805, .108, .960, .2795), "两幅均从下方的进气口视角局部裁出。灯罩外端圆、靠机身一端收窄，两只灯具的朝向和正面纹理不同。"),
    ("inlet", "CFM56-7B 进气口", "inlet", "inlet-lauda-cfm56-7b-oelnt.jpg", "OE-LNT · Trainler",
     None, None, "沿银色唇口向内看，可以对照内壁深度、叶尖所在的环带，以及轮毂端盖上的白色螺旋。")
]

articles = []
for key, title, camera, source, credit, photo_crop, model_crop, note in views:
    with Image.open(refs / source) as raw, Image.open(output / f"model-{camera}.png") as capture:
        left = crop(raw.convert("RGB"), photo_crop)
        right = crop(capture.convert("RGB"), model_crop)
    panel = 750 if key == "lamp" else 1200
    height = round(panel * left.height / left.width)
    gutter, margin, top, foot = 12, 36, 147, 91
    board = Image.new("RGB", (panel * 2 + gutter + margin * 2, top + height + foot), "#f5f6f3")
    draw = ImageDraw.Draw(board)
    draw.text((margin, 19), title, font=font(40, True), fill="#1b3939")
    draw.text((margin, 96), "实拍  /  " + credit, font=font(24, True), fill="#38605b")
    draw.text((margin + panel + gutter, 96), "三维模型  /  737-800", font=font(24, True), fill="#38605b")
    for i, picture in enumerate([left, right]):
        size = panel, height
        board.paste(ImageOps.fit(picture, size, method=Image.Resampling.LANCZOS), (margin + i * (panel + gutter), top))
    caption_size = 21 if key == "lamp" else 24
    draw.text((margin, top + height + 21), note, font=font(caption_size), fill="#344b48")
    if camera == "inlet":
        draw.text((margin, top + height + 58), "摄影 Trainler · Wikimedia Commons · CC BY 3.0", font=font(15), fill="#526460")
    name = key + "-pair.jpg"
    board.save(output / name, quality=94, subsampling=0, optimize=True)
    if camera in ("profile", "quarter"):
        anchor=f'<a href="{report}#page=47">EC-HBM 调查报告 · 照片 29、30</a>'
    elif camera=="inlet":
        anchor=f'<a href="{lauda}">Trainler 原片</a> · <a href="{license_url}">CC BY 3.0</a>'
    else:
        anchor=f'<a href="{report}#page=65">EC-HBM 调查报告 · 照片 65、66</a>'
    articles.append(f'<figure id="{key}"><img src="{name}" alt="{escape(title)}，左侧实拍，右侧三维截图">'
                    f'<figcaption>{anchor}</figcaption></figure>')

# Retain the limited fields of view used in this revision, so rebuilding the
# comparison needs neither the old application bundle nor a remote resource.
baseline = refs / "review-baseline"
baseline.mkdir(exist_ok=True)
details = [
    ("root", "翼根下唇与内壁", "root", refs / "EC-HBM/66-right-wing-root.jpg",
     (.243,.472,.555,.789), (.243,.472,.555,.789), 223),
    ("lamp", "灯罩、反光杯与安装座", "inlet", refs / "inlet-lauda-cfm56-7b-oelnt.jpg",
     (.850,.121,1,.263), (.805,.121,.960,.268), 335),
    ("fan", "风扇叶片、叶尖环带与进气道", "inlet", refs / "inlet-lauda-cfm56-7b-oelnt.jpg",
     (.321,.317,.800,.740), (.321,.317,.800,.740), 325),
]
panel, margin, gap = 550, 28, 9
width = 2*margin + 3*panel + 2*gap
height = 145 + sum(h+60 for *_,h in details) + 56
sheet = Image.new("RGB", (width,height), "#f5f6f3")
draw = ImageDraw.Draw(sheet)
draw.text((margin,17), "737-800  局部细化对照", font=font(38,True), fill="#1b3939")
for col,label in enumerate(["实拍", "早期模型", "当前模型"]):
    draw.text((margin+col*(panel+gap),90), label, font=font(26,True), fill="#27524c")
y=131
for key,title,camera,photo,source_box,model_box,h in details:
    size=panel,h
    before_path=baseline / (key+".jpg")
    if previous:
        with Image.open(previous / ("before-"+camera+".png")) as im:
            ImageOps.fit(crop(im.convert("RGB"), model_box),size,method=Image.Resampling.LANCZOS).save(before_path,quality=96,subsampling=0)
    draw.text((margin,y+3), title, font=font(22,True),fill="#425754")
    y+=42
    for col,(path,box) in enumerate([(photo,source_box),(before_path,None),(output / ("model-"+camera+".png"),model_box)]):
        with Image.open(path) as im:
            tile=ImageOps.fit(crop(im.convert("RGB"),box),size,method=Image.Resampling.LANCZOS)
        sheet.paste(tile,(margin+col*(panel+gap),y))
    y+=h+18
draw.text((margin,y+6), "翼根实拍  EC-HBM 调查照片 66     ·     灯罩与风扇实拍  Trainler / Wikimedia Commons / CC BY 3.0，局部裁切",font=font(17),fill="#475e58")
sheet.save(output/"detail-pair.jpg",quality=94,subsampling=0,optimize=True)
articles.insert(2, '<figure id="changes"><img src="detail-pair.jpg" alt="翼根、翼根灯和风扇的实拍、早期模型与当前模型三列对照">'
                   f'<figcaption><a href="{report}#page=65">EC-HBM 调查照片</a> · <a href="{lauda}">Trainler 原片</a> · '
                   f'<a href="{license_url}">CC BY 3.0</a></figcaption></figure>')

html = '''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>737-800 实拍与模型对照</title><style>
*{box-sizing:border-box}body{margin:0;background:#e8eeea;color:#203b39;font:16px/1.65 "Segoe UI","Microsoft YaHei",sans-serif}main{width:min(1450px,100%);margin:auto;padding:clamp(16px,4vw,50px)}
h1{margin:0;line-height:1.15;font-size:clamp(28px,4vw,48px);letter-spacing:-.04em}p{max-width:60em}a{color:#205e51;text-underline-offset:.2em}
nav{display:flex;flex-wrap:wrap;gap:8px 23px;margin:18px 0}figure{margin:24px 0;background:#f5f6f3;border:1px solid #cad5ce}img{display:block;width:100%;height:auto}figcaption{padding:0 1.5% 10px;font-size:13px}
</style></head><body><main><h1>737-800 实拍与模型对照</h1>
<p>前两组用 EC-HBM 同一架 737-800 的两张实拍核对素色模型。相机按机鼻、翼尖、进气口和垂尾等可见位置拟合。窗框以三视图取形，曲面的局部弧度由照片约束。</p>
<nav aria-label="对照部件"><a href="#profile">左侧整机</a><a href="#quarter">右前方整机</a><a href="#changes">局部演变</a><a href="#wing">右主翼</a><a href="#root">翼根连接</a><a href="#lamp">翼根灯</a><a href="#inlet">进气口</a></nav>'''
(output / "index.html").write_text(html + "".join(articles) + "</main></body></html>", encoding="utf-8")
