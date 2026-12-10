"""Write the Phase 7 review gallery from screenshots of the running lesson."""
import argparse
import hashlib
import html
import json
import os
from pathlib import Path
from urllib.parse import quote

from PIL import Image


NAMES = {
    'radome': '雷达罩', 'external-power': '外接电源', 'pressure-refuel': '右翼压力加油面板',
    'pack-left': '左 PACK 舱', 'pack-right': '右 PACK 舱', 'conditioned-air': '低压预调空气',
    'pneumatic': '高压起动气源', 'potable-water': '饮用水勤务口', 'lavatory-service': '真空污水勤务口',
    'apu-inlet': 'APU 进气门', 'outflow-valve': '外流活门',
    'ram-air-left': '左冲压进气门', 'ram-air-right': '右冲压进气门',
    'door-l1': 'L1 前登机门', 'door-r1': 'R1 前服务门', 'door-l2': 'L2 后登机门',
    'door-r2': 'R2 后服务门', 'cargo-forward': '前下货舱门', 'cargo-aft': '后下货舱门',
    'exit-lf': '左前翼上出口', 'exit-la': '左后翼上出口', 'exit-rf': '右前翼上出口', 'exit-ra': '右后翼上出口',
}
PHOTOS = {'radome': '08', 'door-l2': '15', 'door-l1': '19', 'external-power': '25',
          'pressure-refuel': '07', 'pack-right': '02', 'conditioned-air': '05',
          'ram-air-right': '06', 'outflow-valve': '21', 'apu-inlet': '24'}


def main():
    parser = argparse.ArgumentParser()
    project = Path(__file__).resolve().parents[1]
    parser.add_argument('directory', nargs='?', type=Path, default=project/'第七阶段验收')
    folder = parser.parse_args().directory.resolve()
    data = json.loads((folder/'panels.json').read_text(encoding='utf8'))
    shots = set(data['screenshots'])
    if set(data['expected']) != set(NAMES):
        raise ValueError('截图清单与门盖台账不同')
    def figure(file, caption):
        with Image.open(file) as image:
            image.verify()
        src = quote(Path(os.path.relpath(file, folder)).as_posix())
        return (f'<figure><a href="{src}"><img loading="lazy" src="{src}" alt="{html.escape(caption)}"></a>'
                f'<figcaption>{html.escape(caption)}</figcaption></figure>')

    blocks = []
    for part in data['expected']:
        images = []
        if part in PHOTOS:
            ref = next((project/'references/phase7-open-panels').glob(PHOTOS[part]+'_*.jpg'))
            images.append(figure(ref, '实拍 · '+ref.stem[:2]))
        for state, caption in [('half', '机构中间位置'), ('40-percent', 'ATA 工作台设定开度 40%'), ('open', '完全打开')]:
            filename = f'{part}-{state}.png'
            if filename in shots:
                images.append(figure(folder/filename, caption))
            elif state == 'open':
                raise ValueError('缺少全开实测截图 '+part)
        blocks.append('<section><h2>'+NAMES[part]+'</h2><div>'+''.join(images)+'</div></section>')
    paint = ''.join(figure(folder/f'closed-{name}.png', caption)
                    for name, caption in [('peacock','紫孔雀'),('jinbei','蓝色鲸鲨'),('plain','素色')])
    cowls=''.join(figure(folder/f'core-cowl-{side}-maintenance-open.png',caption)
                  for side,caption in [('left','1 号左发'),('right','2 号右发')])
    poses=sum(len(row['poses']) for row in data['rows'])
    rays=sum(row['probes'] for row in data['rows'])
    measurement=(f'<p>23 个机身与机翼门盖共测 {poses} 个运动位置。'
                 f'{rays} 条蒙皮射线核对开孔，三套涂装按相同机位核对闭合门扇。'
                 '发动机维修开盖另行检测。<a href="panels.json">查看几何实测数据</a></p>')
    (folder/'验收图.html').write_text('''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>737-800 门盖开合验收</title>
<style>body{margin:0 auto;padding:2rem 4vw;max-width:1560px;color:#193538;background:#f5f6f4;font:16px/1.5 system-ui,sans-serif}
section{padding:1rem 0 2rem;border-top:1px solid #b9c7bf}section>div{display:flex;gap:14px;flex-wrap:wrap}figure{margin:0;flex:1 1 340px}
img{display:block;width:100%;height:auto;background:#e8ebe7}figcaption{margin:.4em 0}a{color:#1a5b5e}h2{font-size:1.3rem}</style>
<main><h1>737-800 门盖开合验收</h1><p>点击照片或模型截图可查看原图。
气源、水勤务口、货舱门及翼上出口的内部构型依据本地参考索引第 8 节。</p>'''
        + measurement
        + '<section><h2>按区域操作 · 前后货舱</h2><div>'+figure(folder/'workshop-cargo.png','右侧工作台 · 按区域成组开关')+'</div></section>'
        + '<section><h2>同一扇 R1 服务门的闭合涂装</h2><div>'+paint+'</div></section>'
        + '<section><h2>反推 C 型罩维修开启 · 固定核心机</h2><div>'+cowls+'</div></section>'
        + ''.join(blocks)+'</main></html>', encoding='utf8')
    runs = folder/'检查记录.json'
    if runs.exists():
        checks = json.loads(runs.read_text(encoding='utf8'))
        required = {'panels','training','kinematics','exhaust','gear','hangar','liveries','details','profile','server','animation','default'}
        if len(checks['checks']) != len(required) or {row['name'] for row in checks['checks']} != required:
            raise ValueError('回归清单不完整')
        for row in checks['checks']:
            if (row['exitCode'] != 0 or row['consoleErrors'] != 0 or not isinstance(row['httpRequests'], int)
                    or (row['name'] != 'server' and row['httpRequests'] != 0)):
                raise ValueError('回归未通过 '+row['name'])
        for name, digest in checks['sha256'].items():
            src = (project if name.startswith('dist-web/') else project.parent)/name
            if hashlib.sha256(src.read_bytes()).hexdigest() != digest:
                raise ValueError('发布文件与测试版本不同 '+name)
        overview=json.loads((folder/'性能/profile.json').read_text(encoding='utf8'))['overview']
        network=json.loads((folder/'服务器/server.json').read_text(encoding='utf8'))
        report={'checks':checks, 'panelCount':len(data['rows']), 'panelPoses':sum(len(r['poses']) for r in data['rows']),
                'apertureFaceRays':sum(r['probes'] for r in data['rows']),
                'maximumBodyUVError':max(r['maxUVError'] for r in data['rows']),
                'pairwiseBoundingBoxChecks':data['pairBoundsTests'], 'surfacePick':data['pointerHit'],
                'proximityFade':data['labelSamples'], 'closedLiverySamples':data['paintSamples'],
                'engineCowlMaintenance':data['cowls'],
                'openingMeasurements':'panels.json','gallery':'验收图.html','images':data['screenshots'],
                'overview':{k:overview[k] for k in ('triangles','calls','medianMs')},
                'offlineHTTPRequests':network['offlineNetworkRequests'], 'serverStartupBytes':network['startupBytes'],
                'interiorReference':'高压气源、水勤务、下货舱门及翼上出口依据本地参考索引第 8 节。照片和网格检查验证构型；缺少原厂尺寸链和批准的公差数据。'}
        (folder/'回归结果.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf8')


if __name__ == '__main__':
    main()
