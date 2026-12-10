"""Summarize paired offline measurements for the performance acceptance gallery."""
import base64
import gzip
import hashlib
import json
import re
from pathlib import Path

base = Path(__file__).resolve().parents[1]
out = base / '第五阶段验收'
names = ['737-800 三维研习室.html', 'CFM56-7B 发动机剖视.html']
def read(path):
    return json.loads(path.read_text(encoding='utf8'))
def save(name,obj):
    (out/name).write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding='utf8')
def artifact(path):
    data = path.read_bytes()
    page=data.decode('utf8')
    encoded=re.search(r'<script type="application/octet-stream" id="offline-code">([^<]+)</script>',page)
    modules=json.loads(gzip.decompress(base64.b64decode(encoded[1])))
    if 'engine-housing' not in modules or 'Permission is hereby granted' not in page:
        raise ValueError(f'Missing shared housing or Three.js license in {path}')
    if path.name==names[1] and set(modules).intersection({'aircraft','cad-data','cockpit','liveries','landing-gear','viewer'}):
        raise ValueError('Airframe dependency in standalone engine')
    return dict(file=path.name,bytes=len(data),sha256=hashlib.sha256(data).hexdigest(),modules=list(modules))
def camera_summary(frame):
    return {k:frame[k] for k in ('calls','triangles','lines','medianMs','samplesMs','width','height')}

old = read(out/'第四阶段性能/profile.json')
new = read(out/'第五阶段性能/profile.json')
assets = [artifact(base.parent/n) for n in names]
prior_assets = read(base/'第四阶段验收/回归结果.json')['artifacts']
rows=[]
def compare(view,metric,before,after):
    rows.append(dict(view=view,metric=metric,before=round(before,3),after=round(after,3),
                     changePercent=round(100*(after/before-1),2) if before else None))
labels={'overview':'整机','cut':'发动机剖视','groundWalk':'地面漫游','accessories':'开盖附件','fueling':'加油面板','wheelWell':'主轮舱'}
for k,label in labels.items():
    a,b=old[k],new[k]
    if (a['width'],a['height'])!=(b['width'],b['height']):raise ValueError('Different render dimensions in '+k)
    for field,title in [('triangles','提交三角形'),('calls','绘制调用'),('medianMs','帧耗时中位数 / ms')]:
        compare(label,title,a[field],b[field])
a,b=old['overview']['inventory'],new['overview']['inventory']
compare('整机','阴影通道提交三角形',a['shadowTriangles'],b['shadowTriangles'])
compare('整机','双面三角形占比 / %',100*a['sideShare'],100*b['sideShare'])
compare('整机','静态纹理 RGBA / MiB',a['textureBytes']/2**20,b['textureBytes']/2**20)
compare('首次打开','DOM 可交互至画布就绪 / ms',old['interactive']['domToCanvasMs'],new['interactive']['domToCanvasMs'])
for part,title in [('firstCowl','首次打开风扇包皮'),('firstFuel','首次打开加油舱')]:
    for key,metric in [('handlerMs','按钮同步处理 / ms'),('firstDisplayedMs','至首次完整绘制 / ms')]:
        compare(title,metric,old[part][key],new[part][key])
for va,vb in zip(prior_assets,assets):
    compare(vb['file'].split('.')[0],'离线文件 / MiB',va['bytes']/2**20,vb['bytes']/2**20)
profile={
    'method':{'renderer':'Microsoft Edge, ANGLE SwiftShader, offline file URL',
              'sampling':'Two warm-up draws followed by seven draws with synchronous GPU pixel readback. Median of seven.',
              'firstReady':'DOM interactive timestamp to the first canvas[data-ready] mutation.',
              'opening':'Synchronous click handler and first completed frame including readback.',
              'picking':'Real canvas pointer events, closest original mesh, broad/narrow phase and time measured in pick().',
              'textures':'Logical uncompressed base-level RGBA (width × height × 4 per unique texture source); no driver or mip-chain overhead.',
              'shadows':'Additional submitted triangles when regenerating the directional shadow map at this camera. Also records the total visible caster geometry.',
              'sidedness':'Actual camera-pass submitted triangles / material side from public draw callbacks.'},
    'baseline':'第四阶段性能/profile.json','candidate':'第五阶段性能/profile.json',
    'comparison':rows,'scenes':{k:{'before':camera_summary(old[k]),'after':camera_summary(new[k])} for k in labels},
    'startup':{'before':old['interactive'],'after':new['interactive']},
    'firstOpen':{k:{'before':old[k],'after':new[k]} for k in ['firstCowl','firstFuel']},'picks':new['picks'],
    'casterTriangles':b['casterTriangles'],'loadedTextureBytes':new['groundWalk']['inventory']['textureBytes'],
    'artifacts':assets,'beforeArtifacts':prior_assets,'geometryBudget':'几何预算.json'}
save('profile.json',profile)
checks=read(out/'检查记录.json')
required={'default','kinematics','exhaust','gear','details','training','hangar','liveries','profile'}
if {c['suite'] for c in checks}!=required or any(c['exitCode'] or c['consoleErrors'] or c['httpRequests'] for c in checks):raise ValueError('Missing successful offline regression')
training=read(out/'教学检查/training.json')
report=dict(model='737-800 / CFM56-7B · 平翼尖',artifacts=assets,checks=checks,performance='profile.json',
            gallery='验收图.html',screenshots={'pairs':24,'matchedCamera':23,'instructorCamera':1},
            firstOpen=profile['firstOpen'],picking=profile['picks'],training=training['maintenanceDetails'],
            geometry=training['geometry'],walkStations=len(training['stations']),quizScored=training['faultsPicked'],
            kinematics=read(out/'机构数据.json'),details=read(out/'细节数据.json'),geometryBudget=read(out/'几何预算.json'),
            refuelSightlines=training['refuelSightlines'],sourceRemovals=['sources','reference','offline-review'],
            runtime='Single-file gzip-compressed ESM, bundled local assets and import map, tested with network disabled')
survey=read(out/'外形射线复核.json')
if survey['inputs']['after']['sha256']!=assets[0]['sha256'] or survey['inputs']['before']['sha256']!=prior_assets[0]['sha256']:
    raise ValueError('Exterior survey does not match the delivered packages')
report['surfaceSurvey']='外形射线复核.json'
save('回归结果.json',report)

