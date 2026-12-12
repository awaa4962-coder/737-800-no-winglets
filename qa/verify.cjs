'use strict';
// Fail closed when a legacy assertion has no corresponding primary evidence.
// Run the isolated captures before using this aggregator. See xtask/README.md.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.join(root,'第十七阶段验收'),dir=path.join(root,'target','candidate');
const id=fs.readFileSync(path.join(dir,'release-id.txt'),'utf8').trim();
fs.mkdirSync(out,{recursive:true});
const suite=process.argv[3];
if(process.argv[2]!=='--suite'||!['original23','legacy8','rust17'].includes(suite))throw Error('Choose original23, legacy8 or rust17');
const plan=[["profile","A02 A04","同场景软件帧耗、三角、绘制、纹理，记录实际 renderer 和分辨率"],
["server","A03","两入口、首屏字节、包完整性、缓存头、同源请求、断包重试和对应源码"],
["animation","A11 A14","真实输入起动、连点反向、相机过渡、时钟与静止收敛"],
["apron","A13 A14","四井三车六管、两步触屏、跑步、互锁、黄昏与完整撤回"],
["panels","A07 A10 A11","全部门盖正反向、开口、内衬、材质、背面和曲面轮廓"],
["training","A08 A11 A15","三图层、12 站、三故障、打分、复位与双语授课"],
["kinematics","A07 A09 A12","九档襟翼、五档反推、定长连杆、正尺度与旋向，实际几何求交"],
["details","A07 A08 A11","外观细节、舱内可见面、附件与材质层次"],
["gear","A08 A14","尺寸与轮距、轮舱门户、起落架收放、漫游防穿"],
["exhaust","A09 A12","尾喷和内外涵道双发射线、剖面与独立页"],
["hangar","A02 A05","机库反射、HDR、地面、照明及退场资源释放"],
["liveries","A05 A07","三涂装、两侧字向、素色切换、门盖同步"],
["default","P0 A14","默认整机、页面操作与两份 file 入口错误和请求"],
["exterior-density","A07 A09","密度、法向、短舱封口、机身翼面射线、近景"],
["ui-ux","A13 A14 A15","桌面与移动端布局、真实指针、键盘、两步拉管、投屏"],
["geometry13","A01 A04","原网格、LOD0、LOD1 收敛后再测段表、包围盒、门户和可见三角"],
["wing-fit13","A02 A07","72 组空白区、涂漆、金属领口、NACA 和整流罩"],
["tile13","A05","1536 与 2048 两档、停稳恢复、mip、同尺寸复用和上传"],
["policy13","P0 A03 A11","冷/热 P95、后台调度、静止无多余唤醒"],
["render13","A02 A04","对照视角、软件/硬件档、阴影、静止上传和实际 draw"],
["optics13","A05 A07 A08","六屏数字、表盘无遮挡、翼面与机身近景清晰度"],
["livery14","A05","4K、紫孔雀、鲸鲨、金鱼和垂尾朝向、切离回收"],
["preload14","A03","后台预热、优先级、网络节流、去重、失败处理"],
["early15","P0 A04","冷开首帧、批次接管时点、LOD 后台回填"],
["diagnose16","A06","关联同一构建的 early15 原始时序、归因与异常值"],
["doors15","A10 A11","首动、细节分片、反向、真实切片超限数和复开身份"],
["paint15","A05","位图上传、同驻峰值、颜色和释放"],
["section15","A02 A12","四象限、预热、共享 VBO 零误删、EBO 回收与重开"],
["stalls15","P0 A06","冷热与换边、缩放/拖动、HD 时段的 P95/P99/Max"],
["kernel16","A01","旧版与新 Rust 几何差分、异常输入、真实场景结果"],
["pilot16","A01 A03 A04","原可选 LOD 实验的端到端对照，新生产入口实际使用 Rust"],
["runtime17","P0 A03","运行路径审计，停用 Wasm 仅提示，不能继续运行旧业务 JS"],
["bridge17","A03 A06","ABI 版本错误、过期回包、内存增长、Worker 失败与取消"],
["renderer17","A02 A06","真实 GL 命令、资源生命周期、上下文丢失恢复、预热状态复原"],
["parity17","各域 A06","冻结动作复放、旧新差分、几何与像素负例、主边界回放"],
["release17","P0 A03 A06","可复现构建、包与清单一致、许可隐私、源码闭包和回滚演练"]];
const save=(name,obj)=>fs.writeFileSync(path.join(out,name),JSON.stringify(obj,null,2)+'\n');
const read=file=>{try{return JSON.parse(fs.readFileSync(path.join(out,file+'.json'),'utf8').replace(/^\uFEFF/,''))}catch{return null}};
function evidence(file){
 const report=read(file);
 if(report?.releaseId!==id)return null;
 return report;
}
const testNames=[];
function native(args){
 const r=spawnSync('cargo',['test',...args,'--locked','--offline','--color','never'],{cwd:root,encoding:'utf8'});
 if(r.status!==0) throw Error(r.stderr+'\n'+r.stdout);
 for(const m of r.stdout.matchAll(/^test ([^ ]+) \.\.\. ok/gm))testNames.push(m[1]);
}
native(['--workspace']);native(['--manifest-path','qa/inspection/Cargo.toml']);
save('native17.json',{releaseId:id,passed:testNames.length,tests:testNames});
const cases=(...names)=>names.every(name=>testNames.some(n=>n.split('::').at(-1)===name));
const live=evidence('d3d11/runtime17')?.results, software=evidence('swiftshader/runtime17')?.results;
const offline=a=>a?.length===2 && a.every(x=>x.ok && x.first.wasm && x.first.calls && x.requests.length+x.errors.length+x.failed.length===0);
const profile=evidence('swiftshader/profile17')?.results[0];
const hw=evidence('d3d11/profile17')?.results[0];
const current=live?.[0],f=current?.first;
const behavior=evidence('behavior17'), b=behavior?.tests?.[0], server=evidence('server17');
const shadow=evidence("replay/shadow17"), rebuild=evidence("reproducibility17");
const cut=evidence('cut17'), apron=evidence('apron17/full-d3d11'), bridge=evidence('bridge17');
const jobs=evidence('parity17/runtime-d3d11'), replay=read('parity17/worker');
const ledger=JSON.parse(fs.readFileSync(path.join(dir,'dist-web/manifest.json')));
const lod=ledger.assets.lod;
const lodSHA=crypto.createHash('sha256').update(require('node:zlib').gunzipSync(fs.readFileSync(path.join(dir,'dist-web',lod.path)))).digest('hex');
const worker=replay?.wasmSHA===lodSHA&&replay.cases.length===339&&!replay.errors.length&&replay.cases.every(x=>x.delta===0);
const lodUsed=jobs?.wasmSHA===lodSHA && jobs.reduced>0 && jobs.reduced===jobs.uploads && jobs.packets.length===jobs.submitted && jobs.reducedDraws>0 && !jobs.errors.length && !jobs.framesAfterIdle;
const quiet=behavior?.ok&&behavior.tests.every(x=>x.quiet.raf===0&&x.quiet.drawn===0);
const gl=offline(live)&&offline(software);
const doors=b?.open?.length===23&&b.closed?.length===23&&behavior.ok;
const took=(...keys)=>keys.every(k=>current?.interactions?.[k]?.calls>0);
const perf=profile?.ok && hw?.ok && /SwiftShader/i.test(profile.overview.renderer)&&/Direct3D11|D3D11/i.test(hw.overview.renderer)&& f?.calls<=200 && f.tris<=340000 && f.peak<=40*1048576 && profile.overview.medianMs<=150 && profile.cut.medianMs<=308;
const co=current?.interactions?.coexist?.textures||[];
const rollback=evidence('replay/rollback17'), wing=evidence('replay/surfaces');
const rolled=rollback?.ok&&rollback.tests.length===16&&rollback.errors.length===0;
const lesson=evidence('replay/training17'), classroom=lesson?.tests[0];
const syllabus=lesson?.ok && new Set(classroom.terms.map(t=>t.id)).size===78 &&
 new Set(classroom.layers.filter(a=>a.hidden===!a.wanted).map(a=>a.wanted)).size===8;
const tex=evidence('replay/texture17'), network=evidence('replay/preload17');
const repeated=network?.tests?.find(t=>t.mode==='join-bad')?.requests.filter(q=>q.name==='hangar-light');
const noDuplicate=network?.ok&&network.tests.length===8&&repeated?.length===1;
const textureOK=tex?.ok&&['body','fin','motion','settled','update','mip','complete','trilinear','closed','oneTile','oneBody','baseBudget','released'].every(k=>tex.tests[0].checks[k]);
const check={
 profile:[perf],
 server:[server?.ok&&server.pages.length===2&&server.pages.every(x=>x.startupBytes<=512000)&&server.tests.length>=4],
 animation:[quiet&&doors,'连点反向时钟与相机缓动轨迹'],
 apron:[apron?.ok&&apron.full&&apron.speeds.length>=4,'三车全路径连续碰撞差分'],
 panels:[doors&&cases('panel_back_rays_and_shutter_clearance','door_leaf_windows_and_shared_cabins','contours_follow_openings','doors_kinematics_apertures_and_uv'),'每档间隙及近景引线淡出像素差分'],
 training:[behavior?.ok&&b.stops.length===12&&b.quiz.length===3&&syllabus&&cases('quiz_and_restore','all_stops','references')],
 kinematics:[cases('two_wing_sweeps','spoiler_hinge_clearance','fairing_pins','reverser_stroke_links_and_pylon','both_engines_preserve_streams')&&cut?.ok&&shadow?.ok],
 details:[cases('materials_and_stages','both_hands_and_pins','pbr_layers_remain_nonuniform')&&took('pack','l1','refuel','fan'),cases('both_struts_keep_pin_centres_and_sleeve_overlap')?'六区细件逐件图像对照':'雷达罩支撑与内构'],
 gear:[cases('static_gear_dimensions_and_chines','portals_and_keel','wheel_dimensions_and_fit','cannot_tunnel_through_wheel_or_engine'),'轮舱全部收放行程和轮胎扫掠体'],
 exhaust:[cases('exhaust_576','rejects_negative_fixtures','both_engines_preserve_streams')&&cut?.ok&&offline(live)],
 hangar:[took('hangar','return')&&server?.ok,'反射方向及环境资源释放曲线'],
 liveries:[b?.liveries.length===3&&cases('both_sides_are_upright','port_window_rule')&&took('jinbei','plain'),'开盖蒙皮与各涂装同机位像素差分'],
 default:[gl&&behavior?.ok&&quiet],
 'exterior-density':[cases('inventory','counts_orientation_and_recess'),'全机密度及短舱射线矩阵'],
 'ui-ux':[server?.ok&&behavior?.ok,'实体手机触控及投屏'],
 geometry13:[lodUsed&&cases('replacing_a_member_keeps_unrelated_indices'),'近轮舱和视锥外三角预算'],
 'wing-fit13':[cases('counts_orientation_and_recess'),wing?.ok&&wing.cases.length===72?'整流罩跨棱线贴合复核':'72 组空白区像素差分与整流罩'],
 tile13:[textureOK&&cases('chart_side_level_region_and_budget','no_wide_or_mixed_crops')&&co.includes(2048*1365*4),'静止 2048 档连续同址更新与 mip 边界'],
 policy13:[quiet&&lodUsed,'冷/热长帧与后台竞争分位数'],
 render13:[perf&&quiet&&gl,'多场景多相机阴影像素/上传对照'],
 optics13:[cases('du_layout_and_glass')&&took('deck'),'六屏近景和液压表遮挡检测'],
 livery14:[took('jinbei','plain')&&cases('both_sides_are_upright')&&co.includes(4096*1024*4),'两侧高清纹理、垂尾及金鱼差分'],
 preload14:[server?.ok&&noDuplicate,'预热进度、上次涂装优先与 Worker 调度复核'],
 early15:[lodUsed&&current?.trace?.length>0,'首帧新增批处理独立计时'],
 diagnose16:[current?.trace?.length>0,'逐项对照旧诊断事件'],
 doors15:[evidence('replay/door17')?.ok&&doors&&took('radome','l1','cargo')&&cases('phased_interiors_equal_full_build_and_reopen_once')&&evidence('replay/reduced17')?.ok,'首次加载与中途反向的 6 ms 分片上限'],
 paint15:[textureOK&&co.includes(4096*1024*4)&&co.includes(2048*1365*4)&&co.includes(1024*480*4)&&co.reduce((s,v)=>s+v,0)<=52*1048576,'Worker 解码峰值与双侧颜色对照'],
 section15:[cut?.ok&&cut.tests.every(x=>x.steps?.length>=7)&&cases('quadrants','seam_and_reversal'),shadow?.ok?null:'clipShadows 启闭像素差分'],
 stalls15:[current?.trace?.some(x=>x.id==='orbit')&&current?.trace?.some(x=>x.id==='zoom'),'双栈逐帧冷/热对照及每种工况的独立采样'],
 kernel16:[worker&&cases('malformed_streams_are_rejected','binary_abi_checks_version_and_bounds')],
 pilot16:[worker&&lodUsed],
 runtime17:[bridge?.ok&&gl&&server?.ok],
 bridge17:[bridge?.ok&&bridge.cases.length>=17&&cases('promotion_cancellation_and_retry','invalid_reply_is_not_uploaded','binary_abi_checks_version_and_bounds')],
 renderer17:[cut?.ok&&behavior?.ok&&behavior.tests.every((x,i)=>x.context?.restored&&x.context.lost&&x.context.bufferWrites>0&&(i||x.context.uploads>0))&&shadow?.ok],
 parity17:[worker&&lodUsed&&cases('rejects_negative_fixtures'),'全部旧路径新旧图像与动作金样'],
 release17:[server?.ok&&fs.existsSync(path.join(dir,'source-inventory.json')),rebuild?.ok&&rolled&&rebuild.identicalCount===rebuild.files.length?null:'独立重建与双向回滚演练']
};
const rows=plan.map(([name,owner,scope],i)=>{
 const [ok,missing]=check[name];
 return {suite:i<23?'original23':i<31?'legacy8':'rust17',name,owner,scope,observed:!!ok,status:!ok?'failed-or-missing':missing?'partial':'passed',remaining:missing};
});
save('回归结果.json',{releaseId:id,rows,nativePassed:testNames.length,ready:rows.every(x=>x.status==='passed')});
const list=rows.filter(x=>x.suite===suite);
for(const x of list)console.log(x.name,x.status,x.remaining||'');
if(!list.every(x=>x.status==='passed'))process.exitCode=1;
