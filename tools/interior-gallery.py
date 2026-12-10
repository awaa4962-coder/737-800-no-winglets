"""Build the separate phase-eight visual review from two live camera passes."""
import argparse
import hashlib
import html
import json
import os
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import quote

from PIL import Image

PROJECT = Path(__file__).resolve().parents[1]
REVIEW = PROJECT / "第八阶段验收"
BEFORE, AFTER = REVIEW / "同机位基线", REVIEW / "内构特写"
SECTIONS = [
    ("核心机与反推 C 型罩", [
        ("core-port", "核心机左侧", 4, "看总管与供油支管如何分别固定在法兰和支架上。"),
        ("core-starboard", "核心机右侧", 2, "右侧粗引气管的路径、管夹和盒体与左侧不同。两台发动机使用相同的机械手性。"),
        ("c-duct-liner", "半罩内壁与支撑", 9, "实拍能核对后缘颜色、流道壁与吊架关系。完整开盖内壁的分块和作动筒为教学重建。"),
        ("starter-sav", "风扇舱下部的起动机与起动空气活门", 8, "打开前方风扇包皮，沿粗进气弯管查看卡箍、活门和起动机。"),
        ("eec-loom", "对侧风扇机匣的 EEC 与插接线束", 3, "控制盒和起动机位于不同侧。")]),
    ("雷达罩与前压力隔框", [
        ("radar-face", "阵面与隔框", 11, "看罩口密封边、隔框上的凸筋铆钉、悬挑阵面和下方天线。"),
        ("radar-yoke", "阵面背部与云台", 10, "侧面能分清与隔框相连的底座、两轴轴承、矩形波导及阵面背肋。参考照片的天线型号、底漆色调存在差异。")]),
    ("左右 PACK 舱", [
        ("pack-bay", "右 PACK 总成", 12, "留意两级换热芯、空气循环机蜗壳及大管径风道之间的连接。"),
        ("pack-ducts", "左 PACK 管路", 13, "近看波纹节、双喉箍、硅胶套和凝水排放支路。12、13 号图用于零件接法，装机布局另与第七阶段 02、04 号核对。")]),
    ("客舱门、玄关与翼上出口", [
        ("entry-bustle", "L1 门内侧", "7/16", "对照观察窗、滑梯包、压力窗、底端挂杆与门槛。"),
        ("aft-vestibule", "R2 门口", 14, "从舱外核对门体与玄关。"),
        ("aft-galley", "后厨房", 16, "同一扇门打开，从通道内观察烤炉、餐车格和红色锁扣。"),
        ("vestibule-jumpseats", "玄关隔板与折叠乘务座椅", 15, "对照折叠椅靠垫、固定点和临近的厨房、卫生间隔板。"),
        ("hatch", "右前翼上出口", 17, "观察开启门体的双层通窗，以及门框内可见的座椅、行李架和客舱照明。"),
        ("overwing-cabin", "翼上出口内侧客舱", 17, "从走道检查座椅头枕、扶手、暖光灯槽和弧形行李架。")]),
    ("前后下货舱", [
        ("forward-hold", "前货舱门框", 18, "核对内上滑收起后的门体、开口轮廓、压条与限高带。"),
        ("aft-hold", "后货舱门框", 19, "织带、灯具和边框细节参照图 19。该图拍摄的是 BCF，客机下货舱地板构型取自图 18。"),
        ("hold-liner", "货舱内侧视角", 20, "检查弧形衬板、接缝、泄压格栅和底板。图 20 提供 BCF 压条、铆固与格栅工艺参考。")]),
    ("勤务接口与进气道", [
        ("p19", "114AR 外接电源", "7/25", "打开后可辨四根电源针和两根较短控制针。实拍核对外部门位，插座按本地索引的 MS90362 规格建模。"),
        ("air-start", "地面起动气源", 21, "中心轴、弹簧翻板和三耳构成一个快接口。旁边是停放的防尘盖。图 21 仅作勤务门盆与锁扣工艺参考。"),
        ("drinking-water", "饮用水勤务口", 21, "对照盆框、密封条、接头、阀柄与门内锁扣。该照片为通用民航机型。"),
        ("lavatory", "污水勤务口", 22, "观察大排污口、小冲洗口、系链和 T 形手柄。图 22 仅用于齐平盖板与铰链工艺。"),
        ("pca", "地面预调空气", "7/05", "打开后从金属唇口看向偏置风道。"),
        ("refuel", "右机翼压力加油", "7/07", "核对控制板、接头、盆框及翻盖内侧的搭接线和锁扣。"),
        ("apu-duct", "APU 进气门", "7/24", "通过内开门的上游开口观察导流曲面和支承。"),
        ("ram-inlet", "右冲压进气门", "7/06", "从上游斜看门内风道、导叶、连杆及唇口。")])]


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def href(path):
    return quote(Path(os.path.relpath(path, REVIEW)).as_posix())


def figure(path, caption):
    with Image.open(path) as im:
        im.verify()
    url, caption = href(path), html.escape(caption)
    return f'<figure><a href="{url}"><img src="{url}" loading="lazy" alt="{caption}"></a><figcaption>{caption}</figcaption></figure>'


def release_digests():
    files = sorted(p for p in (PROJECT/'dist-web').rglob('*') if p.is_file())
    files += [PROJECT.parent/n for n in ('737-800 三维研习室.html', 'CFM56-7B 发动机剖视.html')]
    if len(files) != 16:
        raise ValueError(f'交付文件数量为 {len(files)}')
    return {p.relative_to(PROJECT.parent).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in files}


def verify_release():
    suites = {'profile':'性能', 'panels':'', 'training':'教学', 'kinematics':'机构',
              'exhaust':None, 'gear':None, 'hangar':None, 'liveries':None, 'details':'外部细节',
              'server':'服务器', 'animation':'动画', 'default':None, 'interior-views':'内构特写'}
    logs = REVIEW/'日志'
    logs.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, 'NG_VERIFY_RELEASE':str(PROJECT.parent), 'NG_VERIFY_WEB':str(PROJECT/'dist-web')}
    checks = []
    def run_suite(name):
        folder = suites[name]
        command = ['node', str(PROJECT/'tools/verify.cjs')]
        if name != 'default':
            command.append('--'+name)
        if folder is not None:
            command.append(str(REVIEW/folder))
        with (logs/(name+'.txt')).open('wb') as log:
            result = subprocess.run(command, cwd=PROJECT.parent, env=env, stdout=log, stderr=subprocess.STDOUT)
        output = (logs/(name+'.txt')).read_text(encoding='utf8',errors='replace')
        counts = re.search(r'Console errors:\s*(\d+)\s+HTTP\(S\) requests:\s*(\d+)', output)
        row = dict(name=name, exitCode=result.returncode,
                   consoleErrors=int(counts[1]) if counts else None, httpRequests=int(counts[2]) if counts else None)
        print(json.dumps(row), flush=True)
        return row

    def record(row):
        if row['name'] != 'interior-views':
            checks.append(row)
            (REVIEW/'检查记录.json').write_text(json.dumps(checks,indent=2)+'\n',encoding='utf8')
        elif row['exitCode'] or row['consoleErrors'] != 0 or row['httpRequests'] != 0:
            raise RuntimeError('近景截图验证失败，请检查日志')

    # Measure real-time interactions, transfer and software rendering with the
    # device to themselves. Geometry and image suites use separate profiles.
    isolated = ('profile','animation','server')
    for name in isolated:
        record(run_suite(name))
    with ThreadPoolExecutor(max_workers=2) as workers:
        tasks = [workers.submit(run_suite,name) for name in suites if name not in isolated]
        for completed in as_completed(tasks):
            record(completed.result())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify-release', action='store_true', help='Run all twelve production checks and the same-camera capture before building the gallery')
    parser.add_argument('--tested-digests', type=Path, help='Release SHA-256 inventory taken before running the suites')
    args = parser.parse_args()
    start = release_digests()
    if args.verify_release:
        verify_release()
    old = {row['name']: row for row in read(BEFORE/'interior-views.json')['shots']}
    new = {row['name']: row for row in read(AFTER/'interior-views.json')['shots']}
    blocks = []
    for index, (name, rows) in enumerate(SECTIONS, 1):
        cards = []
        for shot, title, ref, detail in rows:
            if shot not in old or shot not in new:
                raise ValueError('缺少实测截图 '+shot)
            for key in ('center','position'):
                if max(abs(a-b) for a,b in zip(old[shot][key],new[shot][key]))>.012:
                    raise ValueError('模型机位不同 '+shot+' '+key)
            chapter, number = (('phase7-open-panels',int(ref[2:]))
                                if isinstance(ref,str) else ('phase8-interiors',ref))
            photo = next((PROJECT/'references'/chapter).glob(f'{number:02d}_*.jpg'))
            figs = figure(photo, f'实拍 · 第{7 if isinstance(ref,str) else 8}阶段 {number:02d}') + figure(BEFORE/(shot+'.png'),'第七阶段 · 同机位') + figure(AFTER/(shot+'.png'),'第八阶段 · 同机位')
            if shot in ('core-port', 'core-starboard'):
                atlas = href(PROJECT/'references/CFM56-7B 发动机实物图册与独立建模方案.html')
                detail += f' <a href="{atlas}#bare">查看 NTSB 同一台 CFM56-7B26 两侧的实拍（ESN 875318）</a>'
            cards.append(f'<article><h3>{title}</h3><p>{detail}</p><div>{figs}</div></article>')
        blocks.append(f'<section id="s{index}"><h2>{name}</h2>'+''.join(cards)+'</section>')
    profile, server = read(REVIEW/'性能/profile.json'), read(REVIEW/'服务器/server.json')
    checks = read(REVIEW/'检查记录.json')
    expected={'default','kinematics','exhaust','gear','hangar','liveries','details','training','profile','server','animation','panels'}
    if {row['name'] for row in checks} != expected or len(checks)!=12:
        raise ValueError('回归未齐全')
    if any(row['exitCode']!=0 or row['consoleErrors']!=0 or row['httpRequests'] is None or
           (row['name']!='server' and row['httpRequests']!=0) for row in checks):
        raise ValueError('检测未通过')
    digests=release_digests()
    if digests != start or (args.tested_digests and digests != read(args.tested_digests)):
        raise ValueError('验收期间发布文件发生变化，需重新运行回归')
    if server['offlineNetworkRequests'] or server['startupBytes'] > 500 * 1024:
        raise ValueError('离线请求或首屏传输超出预算')
    (REVIEW/'SHA-256.txt').write_text(''.join(f'{h}  {p}\n' for p,h in digests.items()),encoding='utf8')
    nav=''.join(f'<a href="#s{i}">{html.escape(name)}</a>' for i,(name,_) in enumerate(SECTIONS,1))
    main=profile['overview']
    panels=read(REVIEW/'panels.json')
    report=dict(checks=checks,sha256=digests,photoPairs=len(new),panelPoses=sum(len(r['poses']) for r in panels['rows']),
                cowlClearance=panels['cowls']['adjacent'],liveryNames=list(panels['paintSamples']),
                labelFade=panels['labelSamples'],occludingProxies=panels['occludingProxies'],
                windowsAndRooms=panels['windowsAndRooms'],serviceInteriors=panels['serviceInteriors'],radarInterior=panels['radarInterior'],
                overviewTriangles=main['triangles'],overviewDrawCalls=main['calls'],overviewTextureBytes=main['inventory']['textureBytes'],
                softwareCutMedianMs=profile['cut']['medianMs'],startupBytes=server['startupBytes'],offlineHttp=server['offlineNetworkRequests'])
    (REVIEW/'回归结果.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
    summary=(f"12 组回归通过。默认整机 {main['triangles']:,} 个三角形、{main['calls']} 次绘制，"
             f"静态纹理折合 RGBA {main['inventory']['textureBytes']/1048576:.2f} MiB。"
             f"服务器首屏 {server['startupBytes']/1024:.1f} KiB，"
             f"软件渲染剖视在 {profile['cut']['width']} × {profile['cut']['height']} 下的单帧中位耗时为 "
             f"{profile['cut']['medianMs']:.1f} ms。")
    (REVIEW/'验收图.html').write_text('''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>737-800 开盖内构近景验收</title><style>*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0 auto;padding:2.8rem 3vw 8rem;max-width:1750px;background:#f6f7f4;color:#183336;font:16px/1.5 system-ui,sans-serif}h1{font-size:clamp(1.7rem,4vw,3rem);line-height:1.13}nav{display:flex;flex-wrap:wrap;gap:.5em 1.3em;margin:2rem 0}a{color:#14594f}h2{margin:2.5rem 0 .8rem;border-top:2px solid #94aaa2;padding-top:1rem}h3{margin:0;font-size:1.25rem}article{padding:1.3rem 0;border-bottom:1px solid #d3dcd6}p{margin:.4rem 0 1rem}article div{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1rem}figure{margin:0}img{width:100%;height:auto;aspect-ratio:4/3;object-fit:contain;background:#e0e5e1}figcaption{color:#4c625b;font-size:.9rem}@media(max-width:720px){article div{grid-template-columns:1fr}}</style>
<main><h1>737-800 开盖内构近景验收</h1>'''+f'<p>{summary}</p><p>每组依次为实拍、第七阶段和第八阶段。两次模型截图采用相同的机体坐标和相机位置，点击图片可看原尺寸。</p><p><a href="回归结果.json">回归与性能实测</a>　<a href="SHA-256.txt">16 件发布文件校验值</a></p><nav>{nav}</nav>'+''.join(blocks)+'</main></html>',encoding='utf8')


if __name__=='__main__':
    main()
