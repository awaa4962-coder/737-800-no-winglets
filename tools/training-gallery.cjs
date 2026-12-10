const fs=require('node:fs');
const path=require('node:path');

module.exports=function writeTrainingGallery(folder,report){
  const entries=[
    ['01-zones-plan','危险区与 ATA 区域 · 俯视','进气区使用慢车半径 3.1 m，唇后两侧延伸 1.2 m。尾流等速线对应海平面、标准日、无风条件。'],
    ['02-zones-iso','危险区与 ATA 区域 · 轴测','从斜上方辨认机坪上的警示区、机身站位标尺和 100–800 大区。雷达、APU 和舵面行程标记用于辨认方位。'],
    ['03-service-map','勤务接口及主顶升点','右翼压力加油、后腹水勤务和两翼与后机身三个主顶升点共用实体零件坐标。'],
    ['04-nose-pins','停场构型 · 前起落架','比较前轮轮挡、起落架安全销和前轮转弯旁通销的装配位置。'],
    ['05-pitot-covers','皮托管保护套','保护套覆盖总压探头，并带红色 REMOVE BEFORE FLIGHT 飘带。'],
    ['06-main-brake','右主轮刹车','观察轮轴内侧的刹车组件和磨损指示销。考核会在指定位置模拟指示销齐平。'],
    ['07-chocks-cones','机坪地面设备','停场构型放置轮挡和发动机、翼尖周边的警示锥。'],
    ['08-open-cowls','2 号发动机开罩','两片风扇包皮绕各自顶部铰链打开，支撑杆连接活动包皮和固定机匣。'],
    ['09-agb-idg','附件齿轮箱与 IDG','从附件传动侧观察齿轮箱、传动整流外形和整体驱动发电机。'],
    ['10-oil-tank','滑油箱与视油镜','从相对一侧观察滑油箱、加油口与液位视窗。'],
    ['11-refuel','右翼压力加油面板','盖板绕铰链开启，接头和面板控制电门位于固定前缘内。'],
    ['12-potable-water','饮用水勤务面板','从后机身下方向右观察饮用水勤务口。'],
    ['13-lavatory','污水勤务面板','污水勤务口在后腹略偏左，沿机身纵向位于饮用水接口之前。'],
    ['14-apu-inlet','APU 进气门','右后机身齐平门使用连续圆角轮廓。'],
    ['15-windshield','驾驶舱外视','检查侧风挡后上角的内衬与隔板。'],
    ['16-flight-deck','驾驶舱内视','从驾驶员肩后观察前风挡透视效果，外部环境选用机库。'],
    ['17-walk-station','12 站绕机 · 右翼站','中英检查卡包含 ATA、观察项目、异常报告提示与进度。'],
    ['18-classroom','课堂投屏','收起工作台侧栏，保留当前部件的大字号说明。'],
    ['19-ata-workbench','ATA 双语工作台','用 ATA 章节或术语定位检查部件与机位。'],
    ['20-quiz','航前排故 · 教员提示','每轮注入三个不同故障。教员定位带学员前往待检区域。'],
    ['21-quiz-complete','航前排故 · 完成','实测通过三维画布点击发现全部三处故障，同一处重复点击只计一次。']
  ];
  const names=new Set(report.images);
  if(entries.length!==names.size||entries.some(([id])=>!names.has(id)))throw Error('Screenshot gallery is incomplete');
  const figures=entries.map(([id,title,caption])=>`<figure><a href="${id}.png"><img loading="lazy" src="${id}.png" alt="${title}"></a><figcaption><b>${title}</b>${caption}</figcaption></figure>`).join('\n');
  fs.writeFileSync(path.join(folder,'验收图.html'),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>737-800 航线机务实训 · 教学回归验收</title>
<style>*{box-sizing:border-box}body{max-width:1530px;margin:auto;padding:clamp(18px,3vw,48px);background:#f4f5f0;color:#163a3b;font:16px/1.6 system-ui,"Microsoft YaHei",sans-serif}h1{margin:.25em 0;line-height:1.2;font-size:clamp(24px,3vw,40px)}a{color:#145a55}nav{display:flex;gap:1.4em;flex-wrap:wrap;margin:1.2em 0}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(450px,100%),1fr));gap:18px}figure{margin:0;background:white;border:1px solid #d1d9d4}img{width:100%;display:block}figcaption{padding:12px 16px}b{display:block}footer{margin:2em 0}</style>
<h1>737-800 航线机务实训 · 教学回归验收</h1><p>平翼尖 737-800，CFM56-7B。点击任一截图可查看离线整机页面的原始尺寸。</p>
<nav><a href="../../737-800 三维研习室.html">整机教学工作台</a><a href="../../CFM56-7B 发动机剖视.html">独立发动机剖视</a><a href="training.json">本次训练回归数据</a></nav>
<main>${figures}</main><footer>核图资料　<a href="https://www.boeing.com/content/dam/boeing/v2/airports/acaps/737NG_REV_C.pdf#page=152">波音 737-800 地面勤务位置</a>　<a href="https://www.boeing.com/content/dam/boeing/v2/airports/acaps/737NG_REV_C.pdf#page=192">发动机进气危险区</a>　<a href="https://commons.wikimedia.org/wiki/File:Engine_of_United_737-800.jpg">United 737-800 开罩实拍</a></footer></html>`);
};
