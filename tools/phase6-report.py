"""Assemble the Phase 6 gallery and reports from completed browser measurements."""
import argparse
import base64
import hashlib
import io
import json
import os
from html import escape
from pathlib import Path
from urllib.parse import quote

from PIL import Image


PROJECT = Path(__file__).resolve().parents[1]
WING_CROP = (745, 24, 1080, 260)
FILES = ('737-800 三维研习室.html', 'CFM56-7B 发动机剖视.html')
SUITES = {'default', 'kinematics', 'exhaust', 'gear', 'hangar', 'liveries', 'details',
          'profile', 'training', 'server', 'animation'}
VIEWS = {
    '00-overview': '整机外形', '00-hangar': '机库中的整机', '00-section': '发动机剖视与机腹翼根',
    '00-ground': '前轮与机腹投影', '01-open-cowls': '风扇包皮打开', '01b-cowl-liner': '包皮内衬与撑杆',
    '02-agb-idg': '附件齿轮箱与整体驱动发电机', '03-oil-tank': '发动机滑油箱',
    '04-oil-gauge': '视油镜刻度', '05-refueling': '压力加油接头', '05b-fuel-face': '压力加油控制面板',
    '06-brake': '主轮碳刹车与磨损指示销', '07-wheel-well': '主轮舱',
    '07b-hydraulics': '轮舱液压设备', '08-pitot-cover': '皮托管保护套与飘带',
    '09-pitot-reverse': '飘带背面', '10-bypass-pin': '前轮转弯旁通销', '11-wheel-chock': '前轮轮挡',
    '12-safety-cone': '安全锥', '13-potable-water': '饮用水勤务口', '14-lavatory': '污水勤务口',
    '15-apu-inlet': 'APU 进气门', '16-external-power': '外接电源盖板', '17-cowl-instructor': '教员定位未锁包皮',
}


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write(path, text):
    temporary = path.with_suffix(path.suffix + '.tmp')
    temporary.write_text(text, encoding='utf-8')
    temporary.replace(path)


def as_json(value):
    return json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + '\n'


def camera_pairs(folder):
    versions = [folder / '第五阶段', folder / '第六阶段']
    registers = [read(version / 'cameras.json') for version in versions]
    for records in registers:
        if len(records) != len(VIEWS) or {rec['name'] for rec in records} != set(VIEWS):
            raise ValueError('相机记录与 24 个验收机位不匹配')
    pairs = []
    for name, title in VIEWS.items():
        shots = [next(row for row in records if row['name'] == name) for records in registers]
        paths = [v / (name + '.png') for v in versions]
        sizes = []
        for path, shot in zip(paths, shots):
            with Image.open(path) as image:
                sizes.append(image.size)
            if 'position' in shot and sizes[-1] != (shot['width'], shot['height']):
                raise ValueError(f'相机记录尺寸与原图不同 {path}')
        if sizes[0] != sizes[1]:
            raise ValueError(f'对照图画幅不同 {name} {sizes}')
        fixed = name != '17-cowl-instructor'
        if fixed:
            for key in ('position', 'target', 'fov', 'width', 'height'):
                if shots[0][key] != shots[1][key]:
                    raise ValueError(f'同机位 {name} 的 {key} 不匹配')
        pairs.append(dict(name=name, title=title, paths=paths, size=sizes[0], fixed=fixed))
    return pairs


def gallery(folder, pairs):
    def link(p):
        return quote(p.relative_to(folder).as_posix(), safe='/')

    def figure(path, caption, crop=False):
        href = link(path)
        if crop:
            with Image.open(path) as image:
                if image.width < WING_CROP[2] or image.height < WING_CROP[3]:
                    raise ValueError(f'翼根原图未覆盖指定裁切窗口 {path}')
                buffer = io.BytesIO()
                image.crop(WING_CROP).save(buffer, format='PNG')
            source = 'data:image/png;base64,' + base64.b64encode(buffer.getvalue()).decode('ascii')
        else:
            if not path.is_file():
                raise FileNotFoundError(path)
            source = href
        return (f'<figure><a href="{href}" target="_blank" rel="noopener">'
                f'<img loading="lazy" decoding="async" src="{source}" alt="{escape(caption)}"></a>'
                f'<figcaption>{escape(caption)}</figcaption></figure>')

    def duo(figures):
        return '<div class="pair">' + ''.join(figures) + '</div>'

    def plate(pair):
        w, h = pair['size']
        camera = '同机位' if pair['fixed'] else '两版各自的教员定位视角'
        caption = f'{camera} · {w} × {h} px'
        images = [figure(p, v + ' · ' + pair['title'])
                  for p, v in zip(pair['paths'], ('第五阶段', '第六阶段'))]
        return (f'<article id="v-{pair["name"]}"><h3>{pair["title"]}</h3>'
                f'<p class="meta">{caption}</p>{duo(images)}</article>')

    wing = next(p for p in pairs if p['name'] == '00-section')
    wing_crops = duo([figure(path, version + ' · 翼根高光原像素局部', True)
                      for path, version in zip(wing['paths'], ('第五阶段', '第六阶段'))])
    motions = [
        ('风扇包皮及撑杆', [('包皮半开', '右发包皮中间位置'), ('包皮全开', '同机位全开位置')]),
        ('右翼压力加油门', [('加油门半开', '铰链行程中段')]),
        ('飘带微风', [('飘带-1', '同一绑点 · 第一时刻'), ('飘带-2', '同一绑点 · 第二时刻')]),
    ]
    blocks = []
    for title, samples in motions:
        blocks.append('<h3>' + title + '</h3>' + duo(figure(folder / (n + '.png'), caption) for n, caption in samples))
    progress = [('服务器下载进度', 'HTTP 分包的实际下载字节'),
                ('服务器装配进度', '服务器版的装配节点'), ('离线装配进度', '离线单文件的装配节点')]
    load_images = duo(figure(folder / (n + '.png'), caption) for n, caption in progress)
    return '''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>737-800 第六阶段验收</title>
<style>
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;color:#152c33;background:#f2f4f2;font:16px/1.6 "Microsoft YaHei",system-ui,sans-serif}
main,header,nav{max-width:1320px;margin:auto;padding:0 clamp(18px,4vw,56px)}header{padding-top:42px}
h1,h2,h3{line-height:1.25;text-wrap:balance}h1{font-size:clamp(30px,4vw,52px);margin:0 0 12px}h2{font-size:28px;margin:48px 0 16px}h3{font-size:19px;margin:22px 0 8px}
p{margin:5px 0 16px}nav{display:flex;flex-wrap:wrap;gap:10px 22px;padding-top:12px;padding-bottom:16px}
a{color:#155e57;text-underline-offset:.22em}section{border-top:1px solid #bfc9c5}article{margin:0 0 30px}
.meta,figcaption{color:#455b61;font-size:14px}.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:12px}
figure{margin:0;min-width:0;background:white;border:1px solid #cbd3d0;border-radius:8px;overflow:hidden}
figure a{display:grid;place-items:center;background:#dce5e9}figure img{display:block;width:100%;height:auto}figcaption{padding:8px 12px}
.crop figure img{width:min(100%,335px)}.crop figure a{min-height:236px}.pair:has(>figure:only-child){max-width:660px}main{padding-bottom:48px}
@media(max-width:580px){h2{font-size:23px;margin-top:32px}.pair{grid-template-columns:1fr}}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
</style><header><h1>737-800 第六阶段验收</h1><p>对照第五、六阶段的整机与机务近景。点击图像可打开原尺寸截图。</p></header>
<nav><a href="#root">翼根高光</a><a href="#motion">机构动作</a><a href="#loading">加载过程</a><a href="#views">整机与勤务机位</a>
<a href="profile.json">性能数据</a><a href="回归结果.json">回归记录</a>
<a href="../../737-800 三维研习室.html">进入整机研习室</a><a href="../../CFM56-7B 发动机剖视.html">打开独立发动机</a></nav><main>
<section id="root"><h2>发动机剖视背景中的翼根</h2>''' + plate(wing) + (
        '<div class="crop"><p>两张原图均从横坐标 745、纵坐标 24 处截取 335 × 236 像素。'
        '观察机腹整流面高光沿轮廓延伸时的连续性。</p>' + wing_crops + '</div></section>'
        '<p><a href="翼根曲面法线对照.png">放大对照初始网格、加密网格与曲面法线</a> · <a href="翼根曲面法线.json">高光测量</a></p>'
        '<section id="motion"><h2>机构行程与飘带</h2><p>包皮、加油门与飘带按固定步长复现实际动画状态。'
        '互动中的实测时序见性能数据。</p>' + ''.join(blocks) + '</section>'
        '<section id="loading"><h2>两种发布方式的加载过程</h2>' + load_images + '</section>'
        '<section id="views"><h2>整机与勤务机位</h2><p>23 对使用相同相机位置、目标、视场角与画幅。'
        '最后一对保留各版教员定位机位。发动机剖视全图列在翼根对照区。</p>'
        + ''.join(plate(p) for p in pairs if p is not wing) + '</section></main></html>')


def matched_frames(before, after):
    if before['method'] != after['method']:
        raise ValueError('两版帧节奏采样口径不同')
    results = {}
    for key in ('flight', 'exposedCowl'):
        a, b = before[key], after[key]
        if ((a['width'], a['height']) != (b['width'], b['height'])
                or len(a['samplesMs']) != len(b['samplesMs']) or len(a['samplesMs']) not in (24, 48)):
            raise ValueError(f'两版画幅或采样帧数不同 {key}')
        deltas = {metric: b[metric] - a[metric] for metric in ('medianMs', 'p95Ms')}
        results[key] = {'width': b['width'], 'height': b['height'], 'before': a, 'after': b,
                        'deltaMs': deltas, 'deltaPercent': {k: 100 * d / a[k] for k, d in deltas.items()}}
    return {'method': before['method'], 'workloads': results}


def build_reports(folder, baseline_profile, release, checks_path, survey_path, pairs):
    checks, survey = read(checks_path), read(survey_path)
    server, anim, hardware = [read(folder / f) for f in ('server.json', 'animation.json', '硬件分档.json')]
    old, new = read(baseline_profile), read(folder / '第六阶段性能/profile.json')
    frames = matched_frames(*(read(folder / p / 'frame-pacing.json') for p in ('第五阶段性能', '第六阶段性能')))
    artifacts = {}
    for name in FILES:
        data = (release / name).read_bytes()
        artifacts[name] = {'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}
        recorded = checks['sha256'].get(name)
        if isinstance(recorded, str) and recorded.lower() != artifacts[name]['sha256']:
            raise ValueError(f'检查记录和交付文件的 SHA-256 不一致 {name}')

    inv = new['overview']['inventory']
    metrics = [
        ('overviewTriangles', new['overview']['triangles'], 400000, 'triangles'),
        ('overviewDrawCalls', new['overview']['calls'], 210, 'calls'),
        ('doubleSidedFraction', inv['sideShare'], .12, 'ratio'),
        ('shadowPassTriangles', inv['shadowTriangles'], 150000, 'triangles'),
        ('shadowCasterTriangles', inv['casterTriangles'], 150000, 'triangles'),
        ('staticTextureBytes', inv['textureBytes'], 36 * 2**20, 'bytes'),
        ('serverCoreGzip', server['coreBytes'], 500 * 1024, 'bytes'),
        ('serverStartupTransfer', server['startupBytes'], 500 * 1024, 'bytes'),
        ('aircraftHtml', artifacts[FILES[0]]['bytes'], int(1.65 * 2**20), 'bytes'),
        ('engineHtml', artifacts[FILES[1]]['bytes'], int(.40 * 2**20), 'bytes'),
    ]
    budgets = {k: {'value': v, 'limit': lim, 'unit': unit, 'withinBudget': v <= lim}
               for k, v, lim, unit in metrics}
    opening = {
        'phase5InstantConfiguration': old['firstCowl'], 'phase6InstantConfiguration': new['firstCowl'],
        'phase6FirstVisibleOuterLeafMs': anim['firstCowlMotionMs'],
        'phase6FirstRenderedFrameMs': anim['firstCowlFrameMs'],
        'phase6FirstVisibleAccessoriesMs': anim['firstAccessoryMs'],
        'phase6FirstFullyOpenSampleMs': next(f['ms'] for f in anim['opening'] if f['cowl'] >= 1),
        'method': '前两项为确定性构型下点击至首次完整绘制。实时计时从点击起，记录首个动画帧、外叶转角首次超过 0.01 rad、附件组可见及第一次达到全开。第五阶段没有连续开盖行程。'
    }
    profile = {
        'renderer': 'Edge / ANGLE SwiftShader',
        'budgetScope': '静止整机摄影棚。提交量采用渲染器实际绘制统计。静态贴图按唯一图像源的基础层 RGBA 逻辑字节计。',
        'budgets': budgets, 'actualViewsPhase6': new, 'matchedRenderPacing': frames,
        'liveMotionPhase6': anim['liveFrameTiming'], 'liveWindmillingOverviewPhase6': anim.get('windmillingOverview'),
        'liveMotionMethod': '实时动画取浏览器观察到的相邻呈现帧的间隔，包括动画、主线程调度与渲染。'
                            '同负载对照单列固定机位序列、固定画幅的同步 GPU 回读耗时。',
        'firstCowl': opening, 'artifacts': artifacts,
        'phase5Overview': {k:old['overview'][k] for k in ('width','height','calls','triangles','medianMs')},
        'phase5OverviewResources': {k:old['overview']['inventory'][k] for k in ('textureBytes','sideShare','casterTriangles','shadowTriangles')},
        'sources': {'beforeProfile': Path(os.path.relpath(baseline_profile, folder)).as_posix(),
                    'afterProfile': '第六阶段性能/profile.json', 'server': 'server.json', 'liveMotion': 'animation.json'}
    }
    rows = checks['checks']
    found = {str(row['name']).removeprefix('--') for row in rows}
    missing = sorted(SUITES - found)
    summary = {
        'model': '737-800 / CFM56-7B · 平翼尖', 'run': checks, 'missingChecks': missing,
        'allRequiredChecksPassed': not missing and all(
            r['exitCode'] == 0 and not r['consoleErrors']
            and (r['name'].removeprefix('--') == 'server' or not r['httpRequests']) for r in rows),
        'allAbsoluteBudgetsMet': all(row['withinBudget'] for row in budgets.values()),
        'coldOpenComparison': {
            'instantConfigurationImproved': new['firstCowl']['firstDisplayedMs'] < old['firstCowl']['firstDisplayedMs'],
            'liveFullStrokeUnderPhase5Wait': opening['phase6FirstFullyOpenSampleMs'] < old['firstCowl']['firstDisplayedMs']
        },
        'matchedTimingDeltaMs': {view: item['deltaMs'] for view, item in frames['workloads'].items()},
        'timingReplicates': checks.get('timingReplicates'),
        'artifacts': artifacts, 'performance': 'profile.json', 'gallery': '验收图.html',
        'screenshots': {'pairs': len(pairs), 'fixedCamera': sum(p['fixed'] for p in pairs), 'cropBoxPx': WING_CROP},
        'server': server, 'hardware': hardware, 'exteriorSurvey': survey, 'firstCowl': opening,
        'animation': {'source': 'animation.json', **{k: v for k, v in anim.items() if k not in {
            'flight', 'opening', 'closing', 'loops', 'fuelFrames', 'liveFrameTiming'}}}
    }
    return profile, summary


def main():
    parser = argparse.ArgumentParser(description='用已完成的第六阶段实测记录重建验收图集与两份汇总 JSON')
    parser.add_argument('--acceptance', type=Path, default=PROJECT / '第六阶段验收')
    parser.add_argument('--baseline-profile', type=Path, help='第五阶段确定性构型的原始 profile.json')
    parser.add_argument('--artifacts-dir', type=Path, default=PROJECT.parent, help='最终两份离线 HTML 所在目录')
    parser.add_argument('--checks', type=Path, help='默认使用验收目录中的 检查记录.json')
    parser.add_argument('--survey', type=Path, help='默认使用验收目录中的 外形射线复核.json')
    parser.add_argument('--validate-only', action='store_true', help='核对全部输入且不写入文件')
    args = parser.parse_args()
    folder = args.acceptance.resolve()
    baseline = args.baseline_profile or folder / '第五阶段性能/profile.json'
    if not args.baseline_profile and not baseline.is_file():
        baseline = PROJECT / '第五阶段验收/第五阶段性能/profile.json'
    pairs = camera_pairs(folder)
    page = gallery(folder, pairs)
    profile, results = build_reports(folder, baseline.resolve(), args.artifacts_dir,
                                     args.checks or folder / '检查记录.json',
                                     args.survey or folder / '外形射线复核.json', pairs)
    if not args.validate_only:
        write(folder / 'profile.json', as_json(profile))
        write(folder / '回归结果.json', as_json(results))
        write(folder / '验收图.html', page)
    print(f'{len(pairs)} pairs; checks passed={results["allRequiredChecksPassed"]}; '
          f'absolute budgets met={results["allAbsoluteBudgetsMet"]}')


if __name__ == '__main__':
    main()
