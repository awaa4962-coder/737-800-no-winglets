"""Re-run release-bound WebGL checks and assemble the Phase 14 offline evidence gallery."""
import argparse
from base64 import b64decode
import gzip
from io import BytesIO
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from hashlib import sha256
from html import escape
import importlib
import os
from pathlib import Path
import shutil
from struct import iter_unpack
from urllib.parse import quote

from PIL import Image

qa = importlib.import_module("apron-acceptance")
qa.REVIEW = qa.PROJECT / "第十四阶段验收"
qa.LOGS = qa.REVIEW / "日志"
qa.SUITES.update({
    "liveries": "涂装", "exterior-density": "外观特写", "ui-ux": "界面实测",
    "geometry13": "几何", "wing-fit13": "翼面", "tile13": "瓦片",
    "policy13": "调度", "render13": "采样", "optics13": "近景",
    "livery14": "第十四阶段", "preload14": "预加载",
})
FROZEN = qa.PROJECT / ".stage14-qa/baseline"
FROZEN_14 = qa.PROJECT / ".stage14-qa/14.0-baseline"
REF = qa.PROJECT / "references/phase14-liveries"
MIB = 1048576
TIMED = {"profile", "animation", "render13", "policy13", "preload14", "server"}
AIR = "737-800 三维研习室.html"
ENGINE = "CFM56-7B 发动机剖视.html"
# Reference crops are fractions of each unmodified local photograph. Angles
# the photographer didn't capture get an explicit two-frame comparison.
GALLERY = [
    ("peacock-port", "紫孔雀 · 左舷", "b5701_peacock_left", (.09,.245,.94,.69)),
    ("peacock-starboard", "紫孔雀 · 右舷", "b5701_peacock_right", (.06,.24,.99,.72)),
    ("peacock-titles", "紫孔雀 · 右舷文字读序", "b5701_peacock_right", (.238,.485,.79,.644)),
    ("peacock-nose", "紫孔雀 · 机鼻眉纹与前门 SkyTeam 标", "b5701_peacock_left", (.10,.494,.288,.643)),
    ("peacock-gear-id", "紫孔雀 · 前轮舱门 5701", "b5701_peacock_left", (.135,.586,.226,.672)),
    ("peacock-tail", "紫孔雀 · 垂尾燕标与孔雀翎眼", "b5701_peacock_left", (.665,.264,.9,.617)),
    ("peacock-keel", "紫孔雀 · 腹侧酒紫色边界", None, None),
    ("jinbei-port", "蓝鲸鲨 · 左舷", "ja05rk_jinbei_left_hnd", (.011,.227,.946,.719)),
    ("jinbei-starboard", "蓝鲸鲨 · 右舷", "ja05rk_jinbei_right", (.123,.336,.945,.807)),
    ("jinbei-gills", "蓝鲸鲨 · 鼻部、鳃与伴生斑点", "ja05rk_jinbei_left_oka", (.03,.545,.38,.821)),
    ("jinbei-gear-id", "蓝鲸鲨 · 前轮舱门 05", "ja05rk_jinbei_left_oka", (.068,.766,.18,.883)),
    ("jinbei-aft", "蓝鲸鲨 · 后段字标与鹤丸垂尾", "ja05rk_jinbei_right", (.144,.346,.492,.779)),
    ("jinbei-crown", "蓝鲸鲨 · 机背冠部斑纹", None, None),
    ("jinbei-remoras", "蓝鲸鲨 · 两条机腹䲟鱼", None, None),
    ("jinbei-goldfish", "蓝鲸鲨 · 短舱内侧双金鱼", None, None),
    ("pfd", "驾驶舱 · 预选高度与航向弧", None, None),
    ("nd", "驾驶舱 · 导航显示器", None, None),
]
CREDIT = {"b5701_peacock_left": "byeangel · CC BY-SA 2.0", "b5701_peacock_right": "byeangel · CC BY-SA 2.0",
          "ja05rk_jinbei_right": "BWard 1997 · CC BY 4.0", "ja05rk_jinbei_left_oka": "Alec Wilson · CC BY 2.0",
          "ja05rk_jinbei_left_hnd": "Steven Byles · CC BY-SA 2.0"}


def validate(row, version):
    name = row["name"]
    if name not in ("preload14", "server"):
        return qa.validate_suite(row, version)
    if row["releaseId"] != version or row["exitCode"] != 0 or row["consoleErrors"] != 0 or (row["httpRequests"] or 0) <= 0:
        raise ValueError("本机服务器测试失败 " + str(row))


def sha(path):
    return sha256(path.read_bytes()).hexdigest()


def save(file, data):
    qa.write(qa.REVIEW / file, qa.encode(data))


def url(p):
    return quote(os.path.relpath(p, qa.REVIEW).replace(os.sep, "/"), safe="/")


def reference_image(key,ref,crop):
    src,=REF.glob(ref+"*.jpg")
    dest=qa.REVIEW/"实拍裁切"/(key+".jpg")
    dest.parent.mkdir(parents=True,exist_ok=True)
    with Image.open(src) as im:
        rect=tuple(round(d*s) for d,s in zip(crop,(im.width,im.height)*2))
        thumb=im.crop(rect);thumb.thumbnail((1440,700),Image.Resampling.LANCZOS)
        thumb.convert("RGB").save(dest,quality=90,optimize=True)
    return {"file":dest.relative_to(qa.REVIEW).as_posix(),"source":url(src),"sourceSha256":sha(src),
            "sourcePixelCrop":rect,"credit":CREDIT[ref]}


def baseline_frames(directory, shot_dir):
    frozen = qa.read(directory / "baseline-fingerprints.json")
    report_file = directory / "回归结果.json"
    shot_file = shot_dir / "livery14.json"
    report, frames = qa.read(report_file), qa.read(shot_file)
    if (frozen["releaseRecordSha256"] != sha(report_file) or frozen["frameRecordSha256"] != sha(shot_file)
            or frozen["releaseId"] != report["releaseId"] or frames["releaseSha256"] != report["sha256"][AIR]
            or any(frozen["files"][n]["sha256"] != report["sha256"][n] for n in (AIR, ENGINE))
            or frozen["shots"] != {k:v["sha256"] for k,v in frames["shots"].items()}):
        raise ValueError("历史发布件指纹与同机位记录不一致")
    return frames


def verify_photos(old, current, hashes):
    required = {r[0] for r in GALLERY}
    if set(old["shots"]) != required or set(current["shots"]) != required:
        raise ValueError("新旧机位集合不完整")
    if not (old["baseline"] and not current["baseline"] and old == baseline_frames(FROZEN, qa.REVIEW/"第十三阶段")
            and current["releaseSha256"] == hashes[AIR]):
        raise ValueError("截图与发布件指纹不符")
    previous = baseline_frames(FROZEN_14, FROZEN_14/"第十四阶段")
    photos = []
    for key, title, ref, crop in GALLERY:
        base, mid, new = old["shots"][key], previous["shots"][key], current["shots"][key]
        for k in ("world","lens"):
            if any(max(abs(a-b) for a,b in zip(src[k],new[k],strict=True))>1e-7 for src in (base,mid)):
                raise ValueError("机位不一致 " + key)
        record = {"key":key,"title":title,"camera":{"world":new["world"],"lens":new["lens"]}}
        for folder, row, label in [("第十三阶段",base,"before"),("14.0基线",mid,"previous14"),("第十四阶段",new,"after")]:
            path=qa.REVIEW/folder/(key+".png")
            if label=="previous14":
                path.parent.mkdir(exist_ok=True)
                shutil.copyfile(FROZEN_14/"第十四阶段"/path.name,path)
            with Image.open(path) as im:
                if im.format!="PNG" or im.size!=(row["width"],row["height"]) or im.size!=(1440,700):
                    raise ValueError("图片格式或分辨率错误 "+str(path))
                im.verify()
            if sha(path)!=row["sha256"]: raise ValueError("截图指纹不匹配 "+str(path))
            record[label]={"file":path.relative_to(qa.REVIEW).as_posix(),"sha256":row["sha256"]}
        if ref:record["reference"]=reference_image(key,ref,crop)
        photos.append(record)
    return photos


def gallery(photos, version, actual, checks, performance):
    style="""*{box-sizing:border-box} body{margin:0;background:#eef3f4;color:#132b33;font:16px/1.6 system-ui,sans-serif}
    main{max-width:1650px;margin:auto;padding:clamp(14px,3vw,50px)} h1{font-size:clamp(28px,4vw,49px);margin:0}h2{margin:32px 0 10px;font-size:23px}
    a{color:#125c70} .panel{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:12px}
    figure{margin:0;background:white;border:1px solid #cfdbde;border-radius:9px;padding:9px}figcaption{margin:3px 2px 7px}
    img{display:block;width:100%;height:auto;aspect-ratio:1440/700;object-fit:contain;background:#e5ecec}nav{display:flex;flex-wrap:wrap;gap:20px}
    table{font-variant-numeric:tabular-nums;border-collapse:collapse;background:white}th,td{text-align:left;padding:5px 14px;border-bottom:1px solid #dae4e4}p{max-width:78ch}small{color:#42606a}.numbers{font-variant-numeric:tabular-nums}"""
    cards=[]
    for item in photos:
        figs=[]
        def fig(caption,src,link):
            return '<figure><figcaption>'+escape(caption)+'</figcaption><a href="'+link+'"><img loading="lazy" alt="'+escape(item["title"]+" · "+caption)+'" src="'+src+'"></a></figure>'
        if ref:=item.get("reference"):
            figs.append(fig("实拍裁切 · "+ref["credit"],quote(ref["file"]),ref["source"]))
        for label,k in [("第十三阶段", "before"),("14.0", "previous14"),("14.1","after")]:
            location=quote(item[k]["file"]);figs.append(fig(label,location,location))
        cards.append('<section><h2>'+escape(item["title"])+'</h2><div class="panel">'+''.join(figs)+'</div></section>')
    items=[("首屏传输","startupBytes","B",1),("整机离线文件","airplaneBytes","B",1),("发动机离线文件","engineBytes","B",1),
           ("默认场景纹理","textureBytes","MiB",MIB),("总览绘制调用","calls","",1),("总览","overviewMedianMs","ms",1),("剖视","cutMedianMs","ms",1)]
    def num(v,div):
        return f"{v/div:,.2f}" if div!=1 or not isinstance(v,int) else f"{v:,}"
    metrics="".join(f"<tr><th>{label}</th><td>{num(performance['baseline13'][key],d)} {unit}</td><td>{num(performance['baseline14'][key],d)} {unit}</td><td>{num(actual[key],d)} {unit}</td></tr>" for label,key,unit,d in items)
    warm={x["key"]:x for x in performance["warmClicks"]}
    labels={"cowl":"打开风扇包皮","maintenance":"打开风扇包皮","hangar":"切换机库","engine-core":"进入剖视","section":"进入剖视","apron":"进入停机坪",
            "apron-gse":"进入停机坪","jinbei":"蓝鲸鲨涂装","liveries-extra":"蓝鲸鲨涂装"}
    timings=[]
    for sample in performance["coldClicks"]:
        key=sample["key"];w=warm[key]
        readings=(sample["firstFeedbackMs"],sample["elapsedMs"],w["firstFeedbackMs"],w["elapsedMs"])
        cells="".join(f"<td>{ms:,.1f} ms</td>" for ms in readings)
        timings.append(f"<tr><th>{escape(labels.get(key,key))}</th>{cells}<td>{w['newRequests']}</td></tr>")
    timers="".join(timings)
    body=f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>第十四阶段 · 涂装对照验收</title><style>{style}</style><main><h1>737-800 涂装对照验收</h1>
    <p>三个版本使用相同的相机矩阵、光照环境与 1440 × 700 画幅。点击实拍可查看原片，点击模型图可查看原尺寸截图。机腹、机背、内侧短舱与仪表采用模型对照。</p>
    <p class="numbers">{len(checks)} 项回归通过 · 首屏 {actual['startupBytes']:,} B · 总览 {actual['overviewMedianMs']:.1f} ms · 剖视 {actual['cutMedianMs']:.1f} ms</p>
    <nav><a href="性能与预加载对照.json">性能与预加载数据</a><a href="回归结果.json">回归记录</a><a href="SHA-256.txt">交付文件指纹</a>
    <a href="../references/phase14-liveries/README.md">原片来源与许可</a></nav>
    <h2>发布件实测</h2><table><thead><tr><th>指标</th><th>第十三阶段</th><th>14.0</th><th>14.1</th></tr></thead><tbody>{metrics}</tbody></table>
    <h2>从点击到功能就绪</h2><p>每个读数来自本机一次操作。首响应取点击后工作台的首次界面变化。完成时间包含目标状态生效后的两帧绘制；风扇包皮还需实际走完全行程。详细记录同时给出状态就绪和机构到位时间。</p>
    <table><thead><tr><th>操作</th><th>冷启动首响应</th><th>冷启动完成</th><th>预热后首响应</th><th>预热后完成</th><th>预热后新增请求</th></tr></thead><tbody>{timers}</tbody></table>{''.join(cards)}<p><small>发布件 {version}</small></p></main></html>"""
    qa.write(qa.REVIEW/"验收图.html",body)


def pfd_alignment():
    # Fixed camera, original pixels. Magenta at the right edge of the flight
    # mode area isolates the selected altitude from the flight director bars.
    def measure(path):
        with Image.open(path) as image:
            crop=image.convert("RGB").crop((820,155,1090,215))
            dots=[(i%crop.width+820,i//crop.width+155) for i,(r,g,b) in enumerate(iter_unpack("BBB",crop.tobytes()))
                  if r>g*1.30+12 and b>g*1.23+8 and r>120]
            if len(dots)<40:raise ValueError("未找到实际 PFD 预选高度数字")
            xs,ys=zip(*dots)
            return dict(left=min(xs),right=max(xs),center=(min(xs)+max(xs))/2,pixels=len(dots),top=min(ys),bottom=max(ys))
    before=measure(qa.REVIEW/"第十三阶段/pfd.png")
    after=measure(qa.REVIEW/"第十四阶段/pfd.png")
    if before["right"]-after["right"]<4 or abs(after["pixels"]-before["pixels"])>before["pixels"]*.22:
        raise ValueError("PFD 预选高度的实际右边距未改善，或文字缺笔 "+str((before,after)))
    return {"before":before,"after":after,"rightMarginGainPx":before["right"]-after["right"]}


def measure_retouch(shots=None):
    """Measure paint on the released aircraft using the frozen camera pairs."""
    shots = shots or qa.REVIEW/"第十四阶段"
    previous = FROZEN_14/"第十四阶段"
    def pixels(folder, filename, region):
        with Image.open(folder/(filename+".png")) as image:
            return iter_unpack("BBB",image.convert("RGB").crop(region).tobytes())
    def plume(folder):
        tail = pixels(folder,"peacock-tail",(710,350,814,439))
        red = sum(r-b>58 and abs(b-g)<22 and r-g>35 for r,g,b in tail)
        crest = pixels(folder,"peacock-nose",(1160,5,1404,114))
        ink = [(r,g,b) for r,g,b in crest if r-g>30 and r-b>7]
        if len(ink)<120:
            raise ValueError("凤冠近景检测不到彩绘")
        with Image.open(folder/"peacock-tail.png") as image:
            rgb=image.convert("RGB")
            gaps=[]
            for y in range(570,586):
                row = [(x,rgb.getpixel((x,y))) for x in range(310,530)]
                dark=[x for x,(r,g,b) in row if r<105 and g>r+5 and r+8<b<150]
                magenta=[x for x,(r,g,b) in row if r>g+32 and r>b+14]
                if dark and magenta:
                    gaps.append(min(magenta)-max(dark)-1)
        if len(gaps)<10:
            raise ValueError("机号或羽缘离开同机位测量范围")
        return {"redArcPixels":red,"crestInkPixels":len(ink),
                "crestMeanLuminance":sum(.2126*r+.7152*g+.0722*b for r,g,b in ink)/len(ink),
                "minimumSerialGapPx":min(gaps)}
    before,after=plume(previous),plume(shots)
    if not (after["redArcPixels"]>before["redArcPixels"]+20
            and after["crestInkPixels"]<before["crestInkPixels"]
            and after["crestMeanLuminance"]<before["crestMeanLuminance"]
            and after["minimumSerialGapPx"]>max(1,before["minimumSerialGapPx"])):
        raise ValueError("孔雀同机位复核未通过 "+str((before,after)))
    region=(405,200,950,425)
    old=pixels(previous,"jinbei-goldfish",region)
    new=pixels(shots,"jinbei-goldfish",region)
    changed=sum(max(abs(a-b) for a,b in zip(c,d))>=3 for c,d in zip(old,new))
    if changed<150:
        raise ValueError("金鱼的实际近景像素未见实质变化")
    return {"peacock14":before,"peacock141":after,"fishCameraCrop":region,
            "fishPixelsChangedAtLeast3":changed}


def verify_webp(entries):
    air=(qa.PROJECT.parent/AIR).read_text(encoding="utf8")
    engine=(qa.PROJECT.parent/ENGINE).read_text(encoding="utf8")
    if any('id="liveries/jinbei-fin"' in page for page in (air,engine)) or (qa.PROJECT/"dist/liveries/jinbei-fin.webp").exists():
        raise ValueError("空白鲸鲨垂尾底图未移除")
    measured={}
    for key, entry in entries.items():
        wire=(qa.PROJECT/"dist-web"/entry["path"]).read_bytes()
        raw=gzip.decompress(wire)
        tag=re.compile(r'<script[^>]+id="'+re.escape(key)+r'">([^<]+)</script>')
        packet=tag.search(air)
        if not packet or tag.search(engine) or gzip.decompress(b64decode(packet[1],validate=True))!=raw:
            raise ValueError("离线双入口的 WebP 分包隔离错误 "+key)
        if sha256(raw).hexdigest()!=sha(qa.PROJECT/"dist"/(key+".webp")):
            raise ValueError("WebP 与源码资源不一致 "+key)
        with Image.open(BytesIO(raw)) as im:
            im.load()
            if im.format!="WEBP" or im.mode!="RGBA" or im.getchannel("A").getextrema()[0]!=0:
                raise ValueError("彩绘资源必须为透明 WebP "+key)
            w,h=im.size
            if (w,h)!=( (4096,1024) if key.endswith("-body") else (1024,1024) ):
                raise ValueError("WebP 尺寸不符合要求 "+key)
        measured[key]={**entry,"pixelWidth":w,"pixelHeight":h,"webpBytes":len(raw),"rawSha256":sha256(raw).hexdigest()}
    return measured

def assemble(hashes, version):
    rows={}
    for name in qa.SUITES:
        row=qa.read(qa.LOGS/(name+".json"));validate(row,version);rows[name]=row
    windows={k:(datetime.fromisoformat(row["startedUtc"]),timedelta(seconds=row["elapsedSeconds"])) for k,row in rows.items()}
    for key in TIMED:
        a,dt=windows[key]
        for other,(b,d) in windows.items():
            if other!=key and min(a+dt,b+d)-max(a,b)>timedelta(seconds=.15):
                raise ValueError("测时并发 "+str((key,other)))
    def result(key, filename):
        p=qa.REVIEW/qa.SUITES[key]/filename
        a,dt=windows[key]
        if not a.timestamp()-1<=p.stat().st_mtime<=(a+dt).timestamp()+2:
            raise ValueError("测量结果不属于最终构建 "+str(p))
        return qa.read(p)
    p=result("profile","profile.json");s=result("server","server.json")
    ab=result("render13","render13.json")
    liveries=result("livery14","livery14.json");pre=result("preload14","preload14.json")
    baseline=qa.read(FROZEN/"性能对照.json")["current"]
    old=qa.read(qa.REVIEW/"第十三阶段/livery14.json")
    photos=verify_photos(old,liveries,hashes)
    current=dict(triangles=p["overview"]["triangles"],calls=p["overview"]["calls"],overviewMedianMs=p["overview"]["medianMs"],
                 cutMedianMs=p["cut"]["medianMs"],textureBytes=p["overview"]["inventory"]["textureBytes"],startupBytes=s["startupBytes"],
                 airplaneBytes=(qa.PROJECT.parent/AIR).stat().st_size,engineBytes=(qa.PROJECT.parent/ENGINE).stat().st_size)
    limits={"triangles":340000,"calls":200,"overviewMedianMs":150,"cutMedianMs":308,"textureBytes":40*MIB,
            "startupBytes":512000,"airplaneBytes":2.8*MIB,"engineBytes":.4*MIB}
    for k,v in current.items():
        if not 0<v<=limits[k]: raise ValueError(k+" 超预算 "+str(v))
    for key in ["peacock","jinbei"]:
        rec=liveries["residentBytes"][key]
        if not 0<rec["static"]<=40*MIB or not rec["static"]<rec["dynamic"]<=52*MIB: raise ValueError("涂装显存超预算 "+key)
    for e in ["offlineProgress","offlineEngineProgress"]:
        if s[e][-1]["percent"]!=100:raise ValueError("离线入口未加载完成")
    if s["consoleErrors"] or s["offlineNetworkRequests"] or any(v["downloads"]!=1 for v in s["preload"]["downloads"].values()):
        raise ValueError("网络或离线计数异常")
    for k in ("overview","cut"):
        if sum((t["width"],t["height"])==(4096,1024) for t in p[k]["inventory"]["textures"])!=1:
            raise ValueError("总览或剖视性能未在单张 4K 上屏后测量 "+k)
    for k,scene in ab["scenes"].items():
        if scene["paint"]["quality"]!="hd" or scene["paint"]["name"]!="peacock" or len(scene["hdMaps"])!=1:
            raise ValueError("受控 A/B 场景未使用实装 4K 涂装 "+k)
    expected={"maintenance","hangar","engine-core","jinbei","apron-gse"}
    for timings in (s["warmClicks"],pre["coldClicks"]):
        if len(timings)!=len(expected) or {a["key"] for a in timings}!=expected:
            raise ValueError("缺少独立点击观测")
        for a in timings:
            first,state,full=(a[k] for k in ("firstFeedbackMs","stateReadyMs","elapsedMs"))
            if first is None or not 0<=first<=full or not 0<=state<=full:
                raise ValueError("首响应或状态完成计时异常 "+str(a))
            if a["key"]=="maintenance" and not state<=a["mechanismMs"]<=full:
                raise ValueError("风扇包皮未测到实际行程终点")
    if any(a["newRequests"] for a in s["warmClicks"]):raise ValueError("预热后点击重复发起请求")
    frames={k:{"medianMs":v["medianMs"],"equivalentFps":1000/v["medianMs"],"samplesMs":v["samplesMs"]}
            for k,v in p.items() if isinstance(v,dict) and v.get("medianMs")}
    manifest=qa.read(qa.PROJECT/"dist-web/manifest.json")
    actual_art={k:v for k,v in manifest["assets"].items() if k.startswith("liveries/")}
    if set(actual_art)!={"liveries/peacock-body","liveries/peacock-fin","liveries/jinbei-body"}:
        raise ValueError("缺少独立彩绘资源")
    original_inventory=qa.read(qa.PROJECT/"第十三阶段验收/性能/profile.json")["overview"]["inventory"]["textures"]
    old_base=[t for t in original_inventory if t["width"]==2048 and t["height"]==592]
    if len(old_base)!=2: raise ValueError("第十三阶段机身纹理基线不完整")
    performance=dict(releaseId=version,revision="14.1",baseline13=baseline,
                     baseline14=qa.read(FROZEN_14/"性能与预加载对照.json")["current14"],current14=current,limits=limits,
                     retouch=measure_retouch(),nativeNacelle=liveries["goldfish"],
                     pfdAlignment=pfd_alignment(),phase13BodyMaps=old_base,artworkMemoryMethod="基础 RGBA 按唯一纹理 source 统计，另行跟踪真实 GL 纹理句柄分配与释放",
                     artAssets=verify_webp(actual_art),textureInventory=liveries["residentBytes"],angularUV=liveries["surfaceUv"],
                     rasterArt=dict(baseline13=old["surfaceArt"],current14=liveries["surfaceArt"]),gpuRelease=liveries["returnToPlain"],frames=frames,
                     startup=s["startup"],preload=s["preload"],warmClicks=s["warmClicks"],coldClicks=pre["coldClicks"],
                     priorityAndConnection=pre,clearCoatCoverage=ab["ab"]["shadingHangar"]["coverage"],
                     render13Livery={k:s["paint"] for k,s in ab["scenes"].items()},
                     schedulingOverlap=[],sourceProfile=qa.SUITES["profile"]+"/profile.json")
    save("性能与预加载对照.json",performance)
    rows=[{**row,"passed":True} for row in rows.values()]
    save("回归结果.json",dict(passed=True,revision="14.1",releaseId=version,baselineRelease=qa.read(FROZEN/"回归结果.json")["releaseId"],
         previousRelease=qa.read(FROZEN_14/"回归结果.json")["releaseId"],
         metrics=current,checks=rows,photos=photos,sha256=hashes,offlineHttp=0,offlineConsole=0))
    gallery(photos,version,current,rows,performance)
    qa.write(qa.REVIEW/"SHA-256.txt","".join(f"{h}  {p}\n" for p,h in sorted(hashes.items())))
    print(f"{len(rows)}/{len(qa.SUITES)} 回归通过，{len(photos)} 对截图，{len(hashes)} 个交付件",flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--record",action="store_true")
    parser.add_argument("--run",nargs="+",choices=qa.SUITES)
    parser.add_argument("--all",action="store_true")
    parser.add_argument("--resume",action="store_true")
    parser.add_argument("--jobs",type=int,default=2)
    parser.add_argument("--assemble",action="store_true")
    args=parser.parse_args()
    hashes=qa.digests();version=qa.release_id(hashes)
    if args.record: save("待验发布件.json",hashes)
    qa.require_recorded(hashes)
    names=list(qa.SUITES) if args.all else args.run or []
    def outstanding(name):
        try:
            validate(qa.read(qa.LOGS/(name+".json")),version)
            return False
        except (OSError,ValueError,KeyError):
            return True
    if args.resume:names=[n for n in names if outstanding(n)]
    def run(n):
        row=qa.run_suite(n,version)
        try:validate(row,version)
        except ValueError:return n
        return None
    failures=[]
    with ThreadPoolExecutor(max_workers=max(1,args.jobs)) as workers:
        failures.extend(filter(None,workers.map(run,[n for n in names if n not in TIMED])))
    failures.extend(filter(None,(run(n) for n in names if n in TIMED)))
    if qa.digests()!=hashes:raise ValueError("测试期间发布件发生变更")
    if failures:raise SystemExit("失败的回归 "+", ".join(failures))
    if args.assemble:assemble(hashes,version)
if __name__=="__main__":main()
