// Look-at positions use the assembled aircraft's world coordinate system (metres).
// +X is aft and +Z is port. Each stop begins with the aircraft parked, engines off.
const bi=(zh,en)=>({zh,en});
function stop(id,ata,name,checks,limit,at,look,crouch=false){
  return {id,ata,name,checks,limit,pose:{at,look,crouch}};
}
export const walkStations=[
  stop('nose-probes','34 / 53',bi('雷达罩与大气数据探头','Radome and air data probes'),
    bi('沿雷达罩接缝查看表面与锁闭状态。辨认皮托探头、迎角叶片，逐侧确认空速管套已撤。','Follow the radome joint and inspect its surface and closure. Identify the pitot probes and AOA vanes. Check both sides for covers.'),
    bi('发现保护套、堵塞或明显撞击痕迹，记录位置并交机务核实。','Report any fitted cover, visible obstruction or impact damage.'),
    [-19.28,2.69],[-18.12,3.28,.92]),
  stop('nose-gear','32',bi('前起落架与轮舱','Nose gear and wheel well'),
    bi('蹲下看双轮胎肩、支柱与舱门。顺着飘带辨认转弯旁通销和起落架地面安全销。','Inspect both tire shoulders, the strut and the gear doors. Trace the streamers to distinguish the steering bypass pin from a gear downlock pin.'),
    bi('航前仍留有旁通销或地面安全销时，标记并报告。','Report any steering bypass or ground lock pin still fitted in the preflight configuration.'),
    [-16.28,1.12],[-15.63,1.02,.17],true),
  stop('right-forward','24 / 34 / 52',bi('右前机身及前货舱','Right forward fuselage and forward hold'),
    bi('核对外接电源门锁闭、静压孔禁漆区清洁，再查看前货舱门的轮廓与手柄。','Inspect the external power door, the unpainted static-port area and the forward cargo door handle and perimeter.'),
    bi('静压孔受堵或货舱门锁闭状态存疑时，提交检查。','Report a blocked static port or an uncertain cargo-door latch indication.'),
    [-11.9,-4.1],[-12.55,3.09,-1.77]),
  stop('right-engine','71 / 72',bi('2 号发动机进气道与短舱','No. 2 inlet and nacelle'),
    bi('从停转风扇前方查看进气唇与叶片。沿靠机身一侧检查导流片，再看短舱底部排液桅杆与可见渗迹。','With the fan stopped, inspect the inlet lip and visible blades. Follow the inboard side to the strake, then look for staining near the drain mast.'),
    bi('进气道内有异物、叶片有可见损伤或存在活动渗漏，交有资质人员评估。','Report inlet FOD, visible blade damage or active leakage for assessment.'),
    [-8.05,-3.53],[-6.05,1.61,-4.8]),
  stop('right-wing','28 / 33 / 57',bi('右翼前缘、加油口与翼尖','Right leading edge, refueling panel and wingtip'),
    bi('从压力加油面板向外沿前缘巡视。检查面板锁扣、翼尖灯罩与放电刷安装座。','Trace the leading edge outboard from the pressure refueling panel. Inspect its latches, the tip-light lens and static-discharge wick bases.'),
    bi('加油接头有渗漏、盖板翘起或放电刷缺失，应标记具体位置。','Record the exact position of a leak, raised panel edge or missing wick.'),
    [-2.9,-8.64],[-.64,2.83,-7.68]),
  stop('right-main','32',bi('右主轮、刹车与轮舱','Right main wheels, brakes and well'),
    bi('从轮轴内侧查看刹车磨损指示销。绕轮检查外胎和轮辋，抬头辨认轮舱内的管束与液压组件。','Inspect the brake wear pins from the inboard face. Check tires and rims, then look up into the well at the lines and hydraulic components.'),
    bi('本练习中齐平的指示销需登记；实机读数须满足适用刹车检查工况。','Log a flush wear pin in this exercise. On the aircraft use the applicable brake inspection conditions.'),
    [1.34,-2.53],[-.04,.65,-2.86],true),
  stop('belly-packs','21 / 36',bi('机腹空调组件与勤务气源','Belly packs and air connections'),
    bi('区分机腹中心的低压预调空气口和右侧的高压气源口。检查组件舱盖锁扣与蒙皮接缝。','Distinguish the central preconditioned-air port from the right-hand pneumatic connection. Check pack panel fasteners and skin joints.'),
    bi('盖板未锁或接口周围有损伤、松脱时，记录并报告。','Report an unlatched panel or damaged or loose servicing connection.'),
    [-3.45,-2.18],[-3.95,1.76,-.55],true),
  stop('right-aft','21 / 49 / 52',bi('右后机身与 APU 进气门','Right aft fuselage and APU inlet'),
    bi('沿后货舱门向后查找排气活门和 APU 进气门。检查门缘、铰链侧和周边有无挂物。','Walk aft from the aft cargo door to the outflow valve and APU inlet door. Look along their edges and hinges for damage and obstructions.'),
    bi('可动门口有异物或门缘损伤，记录所属口位并报告。','Report an obstruction or damaged edge and identify the affected opening.'),
    [11.52,-3.95],[12.15,2.88,-1.2]),
  stop('empennage','27 / 32 / 49 / 53',bi('尾橇、APU 喷口及尾翼','Tail skid, APU outlet and empennage'),
    bi('先看尾橇滑靴与指示标，再看 APU 喷口和尾灯。沿垂尾前缘辨认升降舵感觉系统皮托管。','Inspect the tail-skid shoe and indicator, APU exhaust and tail light. Identify the elevator-feel pitot probes on the fin.'),
    bi('指示标进入红区或可见擦尾痕迹时，提交擦尾专项评估。','Refer a red tail-skid indicator or signs of tail contact for assessment.'),
    [15.5,-3.35],[13.15,2.71,0]),
  stop('left-main-wing','27 / 32 / 57',bi('左翼与左主起落架','Left wing and left main gear'),
    bi('自翼下观察襟翼、轨道整流罩、扰流板后缘，再检查左轮胎、刹车与轮舱。','From beneath the wing inspect flaps, track fairings and spoiler edges, then the left tires, brakes and wheel well.'),
    bi('活动部件有异物、整流罩松动或胎面有可见损伤，逐项记录。','Record FOD at moving surfaces, loose fairings or visible tire damage.'),
    [.68,4.83],[-.04,.86,3.45],true),
  stop('left-engine','71 / 78',bi('1 号发动机与反推区域','No. 1 engine and thrust reverser'),
    bi('沿风扇包皮底缝核对每个锁扣齐平，再向后检查反推滑套与固定结构之间的间隙。','Follow the fan-cowl bottom seam and inspect each latch for flushness. Continue aft to the gap between the reverser sleeve and its fixed structure.'),
    bi('风扇包皮边缘翘起、锁扣外凸或反推区有异物时，需报告。','Report a lifted cowl edge, protruding latch or FOD in the reverser area.'),
    [-5.38,6.63],[-4.8,1.30,4.9],true),
  stop('left-entry','34 / 52 / 53',bi('左前登机门与静压孔','Forward entry door and left static ports'),
    bi('沿登机门框查看手柄、门槛和附近机身蒙皮。复核左静压孔区域表面平整、清洁。','Inspect the entry-door handle, sill and surrounding skin. Recheck the smooth, clean surface surrounding the left static ports.'),
    bi('门锁状态不确定、静压孔区域有覆盖物或损伤，应报告并交接。','Report an uncertain door-latch condition or a covered or damaged static-port area.'),
    [-12.18,3.7],[-12.7,3.2,1.69])
];

function fault(id,station,ata,text,pose){
  return {id,station,ata,text,pose:pose||walkStations[station].pose};
}
export const faultPool=[
  fault('pitot-cover',0,'34',bi('皮托管套仍遮住探头；该点的总压采集会受影响。','A fitted cover obstructs the pitot probe and interferes with total-pressure sensing.')),
  fault('steering-bypass-pin',1,'32',bi('前轮转弯旁通销仍在拖行位置，转弯系统构型需要核实。','The steering bypass pin remains in the towing position. Verify the steering configuration.')),
  fault('tail-skid',8,'32',bi('尾橇指示标为红色；记录擦尾迹象并转交专项评估。','The red tail-skid indication requires a tail-contact assessment.'),
    {at:[14.05,-.49],look:[12.67,2.05,0],crouch:false}),
  fault('brake-wear-pin',5,'32',bi('训练模型中的指示销已齐平；需按该刹车适用条件核实磨损。','The training brake pin is flush. Verify wear under the conditions specified for the brake.')),
  fault('static-wick',4,'23',bi('翼尖安装座仍在，但刷体缺失；记录位置并核对构型要求。','The mounting base remains but the wick is missing. Record its location and verify configuration requirements.'),
    {at:[5.95,-17.82],look:[4.95,3.9,-17],crouch:false}),
  fault('fan-cowl',3,'71',bi('风扇包皮下缘翘起，可见锁闭状态异常。','The raised lower fan-cowl edge indicates an abnormal latch condition.'),
    // Oblique ground viewpoint keeps the inlet lip and lower parting line in
    // the same frame. Aim at the latch row rather than the whole convex door.
    {at:[-6.55,-6.34],look:[-4.79,.87,-4.99],crouch:true,eyeHeight:.23,featureTarget:true})
];
const byFault=new Map(faultPool.map(entry=>[entry.id,entry]));

export function createWalkaround({goTo=()=>{},setFaults=()=>{},onChange=()=>{},random=Math.random}={}){
  let index=-1,active=false,feedback=null,hintCursor=0;
  const checks=new Set(),assigned=new Set(),found=new Set();
  function snapshot(){
    return {index,station:walkStations[index]||null,checks:[...checks],progress:{checked:checks.size,total:walkStations.length},
      quizActive:active,found:[...found],score:found.size,totalFaults:assigned.size,
      complete:active&&found.size===assigned.size,feedback};
  }
  function publish(){const state=snapshot();onChange(state);return state;}
  function go(pos,pose,hintId){
    if(!Number.isInteger(pos)||pos<0||pos>=walkStations.length)return snapshot();
    index=pos;goTo(pose||walkStations[pos].pose,hintId);return publish();
  }
  function check(){
    if(index<0)return snapshot();
    if(checks.has(index))checks.delete(index);else checks.add(index);
    return publish();
  }
  function reset(){
    active=false;hintCursor=0;assigned.clear();found.clear();checks.clear();feedback=null;setFaults([]);
  }
  function startQuiz(){
    reset();
    const draw=faultPool.slice();
    for(let i=0;i<3;i++){
      const j=i+Math.floor(random()*(draw.length-i));
      [draw[i],draw[j]]=[draw[j],draw[i]];
      assigned.add(draw[i].id);
    }
    active=true;setFaults([...assigned]);return go(0);
  }
  function report(id){
    if(!active)return snapshot();
    const item=byFault.get(id);
    if(!assigned.has(id)){
      feedback={kind:'normal',id,ata:item?.ata||'',text:bi('这里没有本轮注入的故障。','No fault was injected at this location.')};
    }else if(found.has(id)){
      feedback={kind:'repeat',id,ata:item.ata,text:bi('该处已记录，此次检查不重复计分。','This finding has already been recorded.')};
    }else{
      found.add(id);feedback={kind:found.size===assigned.size?'complete':'correct',id,ata:item.ata,text:item.text};
    }
    return publish();
  }
  function locate(){
    const pending=[...assigned].filter(id=>!found.has(id));
    if(!active||!pending.length)return snapshot();
    const item=byFault.get(pending[hintCursor++%pending.length]);
    feedback={kind:'hint',id:null,ata:item.ata,text:bi('已到待查区域，请在三维视图中辨认异常。','Inspect this area in the 3D view to identify the discrepancy.')};
    return go(item.station,item.pose,item.id);
  }
  return {get state(){return snapshot();},go,next:()=>go(Math.min(index+1,walkStations.length-1)),
    previous:()=>go(Math.max(index-1,0)),check,startQuiz,report,locate,
    reset(){reset();return publish();},stop(){reset();index=-1;return publish();}};
}
