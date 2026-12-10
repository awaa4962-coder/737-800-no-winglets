// The codes identify the system being taught; safety accessories are indexed
// under the component they protect. A photo key reuses the calibrated camera.
export const chapters=[
  ['06/07','区域、站位与顶升','Zones, stations and lifting'],['12/38','勤务与水系统','Servicing and water'],
  ['21','空调与增压','Air conditioning'],['23/33','通信、静电与灯光','Communications, static discharge and lighting'],
  ['24','电源','Electrical power'],['26/29','防火与液压','Fire protection and hydraulics'],
  ['27','飞行操纵','Flight controls'],['28','燃油','Fuel'],['32','起落架与刹车','Landing gear and brakes'],
  ['34','导航与大气数据','Navigation and air data'],['36','气源','Pneumatics'],['49','辅助动力','Auxiliary power'],
  ['52/53/56','舱门、机身与风挡','Doors, fuselage and windows'],['71/72/78/79','动力装置、反推与滑油','Powerplant, reverse thrust and oil']
];
const rows=[
  ['jack-aft','07','后机身主顶升点 C','Aft fuselage jack point C','aftEntry','将顶升载荷传给加强结构。','Transfers a jack load into reinforced structure.','沿定位标记辨认接触面。','Identify the marked contact surface.'],
  ['jack-left','07','左翼主顶升点','Left wing jack point','wingLower','翼下加强位置承受顶升载荷。','The reinforced fitting carries lifting loads.','辨认翼下顶升标记和周围蒙皮。','Identify the marking and surrounding skin.'],
  ['jack-right','07','右翼主顶升点','Right wing jack point','wingLower','与左翼顶升点成对布置。','This fitting pairs with the left wing jack point.','观察顶升座、标记和蒙皮状态。','Check the seat, marking and adjacent skin.'],
  ['potable-water','38','饮用水勤务面板','Potable Water Service Panel','aftService','连接地面饮用水勤务设备。','Connects the potable water servicing equipment.','辨认加水口、盖板和液体痕迹。','Identify the fill connection, cap and traces of leakage.'],
  ['lavatory-service','38','污水勤务面板','Lavatory Service Panel','aftEntry','隔离和保护污水勤务接口。','Protects the waste servicing connections.','辨认排污口、冲洗口及盖板锁扣。','Identify the drain, flush connection and panel latch.'],
  ['outflow-valve','21','后排气活门','Aft Outflow Valve','outflow','调节机舱排气以控制舱压。','Regulates cabin outflow for pressurization.','观察阀片、边框及周围异物。','Inspect the flap, frame and surrounding area for debris.'],
  ['conditioned-air','21','地面预调空气接口','Preconditioned Air Connection','bellyPanels','供地面调温空气进入飞机。','Admits conditioned air from a ground unit.','辨认接口盖及锁扣。','Locate the access cover and its fasteners.'],
  ['external-power','24','外接电源插座','External Power Receptacle','groundPower','连接地面电源。','Connects the aircraft to external power.','观察插座盖是否齐平、周围是否损伤。','Inspect the cover for flush fit and surrounding damage.'],
  ['static-wick','23','静电放电刷','Static Discharger (Static Wick)','wingUpper','在后缘释放机体积聚的静电。','Dissipates accumulated static charge at the trailing edge.','对照安装座，辨认缺失或断裂的刷杆。','Compare each mounting base with the adjacent wicks.'],
  ['beacon','33','红色防撞信标','Red Anti-Collision Beacon','dorsal','向地面人员和其他航空器发出醒目的红色信号。','Provides a conspicuous red anti-collision signal.','观察灯罩完整性和通电效果。','Inspect the lens and observe the powered indication.'],
  ['strobe','33','白色频闪灯','White Strobe Light','wing','产生醒目的白色闪光。','Produces a conspicuous white flash.','检查透镜和包边，观察通电节拍。','Inspect the lens and surround; observe the flash sequence.'],
  ['nav-light','33','翼尖航行灯','Wingtip Position Light','wing','左红右绿指示飞机方位。','Red on the left and green on the right indicate orientation.','核对颜色与飞机左右侧的对应。','Match the colour to the aircraft side.'],
  ['hydraulic-reservoir','29','液压油箱','Hydraulic Reservoir','baydetail','储存液压油。','Stores hydraulic fluid.','观察箱体、固定箍和接管的渗漏痕迹。','Inspect the tank, straps and fittings for leakage.'],
  ['fire-bottle','26','灭火瓶','Fire Extinguisher Bottle','baydetail','储存带压灭火剂。','Stores pressurized extinguishing agent.','辨认瓶体、固定带和接头。','Identify the bottle, mounting band and connections.'],
  ['hydraulic-lines','29','轮舱液压管路','Wheel Well Hydraulic Lines','baydetail','把液压油输送至对应组件。','Route hydraulic fluid to components.','观察卡箍、接头、磨擦和渗漏痕迹。','Inspect clamps and unions for chafing or leakage.'],
  ['aileron','27','副翼','Aileron','wingUpper','左右差动偏转控制滚转。','Differential movement controls roll.','结合滚转输入观察铰线与后缘。','Apply roll input and observe the hinge and trailing edge.'],
  ['spoiler','27','扰流板','Spoiler Panel','wingUpper','升起后降低机翼升力。','Reduces wing lift when raised.','对照地面与飞行扰流板的联动。','Compare ground and flight spoiler movement.'],
  ['slat','27','前缘缝翼','Leading Edge Slat','wingLower','沿导轨展开以改变前缘弯度与缝道。','Extends along tracks to change leading-edge camber and slot geometry.','改变襟翼手柄档位，观察翼尖方向的分段。','Change flap setting and observe the outboard segments.'],
  ['krueger','27','克鲁格襟翼','Krueger Flap','wingLower','从内翼前缘下方翻出。','Deploys from the underside of the inboard leading edge.','辨认收起和放出时的翻转方向。','Trace the panel as it moves between positions.'],
  ['flap','27','后缘襟翼','Trailing Edge Flap','wingLower','后移、下偏以增加机翼弯度。','Travels aft and down to increase wing camber.','对照主襟翼、后襟翼和轨道整流罩。','Compare the main flap, aft flap and track fairing.'],
  ['rudder','27','方向舵','Rudder','tailControls','通过偏转产生偏航力矩。','Deflects to produce a yawing moment.','观察铰线和方向舵后缘。','Observe the hinge line and trailing edge.'],
  ['stabilizer','27','可调水平安定面','Trimmable Horizontal Stabilizer','tailControls','改变安定面安装角以实现俯仰配平。','Changes stabilizer incidence for pitch trim.','分别改变配平和升降舵输入，对照运动。','Compare trim movement with elevator deflection.'],
  ['elevator','27','升降舵','Elevator','tailControls','绕平尾后缘偏转以操纵俯仰。','Deflects about the stabilizer trailing edge for pitch control.','观察左右升降舵是否同步运动。','Observe movement of both elevator surfaces.'],
  ['fin-pitot','27','升降舵感觉系统皮托管','Elevator Feel Pitot Probe','tailControls','向升降舵感觉系统提供压力信号。','Provides a pressure input to the elevator feel system.','核对垂尾两侧探管与开口状态。','Locate the probes and openings on both sides of the fin.'],
  ['pressure-refuel','28','单点压力加油面板','Pressure Refueling Control Panel','wingLower','集中布置压力加油接头和控制器。','Groups the pressure refueling adapter and controls.','开盖辨认接头、控制电门与盖板锁扣。','Open the panel to locate the adapter, switches and latch.'],
  ['brake-wear-pin','32','刹车磨损指示销','Brake Wear Indicator Pin','maingear','指示刹车磨损状态。','Provides a visual indication of brake wear.','对照正常伸出与教学故障的齐平状态；实机按批准程序判定。','Compare projection with the simulated flush condition. Use approved data for an actual wear check.'],
  ['brake-accumulator','32','刹车蓄压器勤务组件','Brake Accumulator Servicing Components','baydetail','表与勤务阀提供远置的蓄压器指示与勤务位置。','The gauge and valve provide remote indication and servicing for the brake accumulator.','检查右主轮舱后隔框上的表盘和阀件。','Identify the gauge and valve on the right main wheel well aft bulkhead.'],
  ['gear-control','32','起落架控制组件','Landing Gear Control Module','baydetail','参与控制起落架液压回路。','Controls hydraulic flow within the gear system.','辨认管路连接和组件安装位置。','Identify the connections and mounting location.'],
  ['downlock-pin','32','起落架地面安全销','Landing Gear Ground Lock Pin','nosegear','在地面限制起落架收起。','Mechanically secures the gear against ground retraction.','辨认销体及红色飘带。','Identify the pin and red streamer.'],
  ['steering-bypass-pin','32','前轮转弯旁通销','Nose Gear Steering Bypass Pin','nosegear','配合牵引时的前轮转弯旁通机构。','Secures the steering bypass for towing.','核对销体与飘带，检查场景是否仍装销。','Locate the pin and streamer and assess the scenario.'],
  ['tail-skid','32','机尾防擦橇','Tail Skid','aftEntry','在尾部触地时保护后机身。','Protects the aft fuselage during tail contact.','对照正常与故障场景中的指示条。','Compare the indication in normal and fault scenarios.'],
  ['wheel-chocks','32','轮挡','Wheel Chocks','nosegear','限制停场飞机机轮滚动。','Limit wheel movement while parked.','核对各机轮前后轮挡位置。','Compare the chock positions at the wheels.'],
  ['safety-cones','06','地面警示锥','Safety Cones','quarter','标示停机位周围的注意区域。','Identify areas requiring attention on the stand.','辨认警示锥与翼尖和发动机的相对位置。','Locate the cones relative to the engines and tips.'],
  ['pitot-cover','34','皮托管保护套','Pitot Probe Cover','probes','停场时保护探头开口。','Protects the probe opening while parked.','辨认套体和移除飘带。','Identify the cover and removal streamer.'],
  ['pitot-probe','34','皮托管','Pitot Probe','probes','向大气数据系统提供总压。','Provides total pressure to the air data system.','目视检查开口、管体和异物。','Visually inspect the opening and body for obstruction or damage.'],
  ['aoa-vane','34','迎角传感器叶片','Angle of Attack (AOA) Vane','probes','感受局部气流方向。','Senses the direction of local airflow.','观察叶片与安装基座的外观。','Visually inspect the vane and mounting base.'],
  ['static-port','34','主静压孔','Primary Static Port','portsRight','采集外部静压。','Senses ambient static pressure.','观察取压孔和禁漆区是否洁净。','Observe the orifices and paint-free area for contamination.'],
  ['pneumatic','36','地面气源接口','Ground Pneumatic Connection','bellyPanels','供地面压缩空气接入。','Provides a connection for an external pneumatic supply.','辨认接口盖、锁扣与周围蒙皮。','Identify the cover, latches and surrounding skin.'],
  ['apu-inlet','49','APU 进气活门','APU Air Inlet Door','aftService','控制空气进入辅助动力装置进气道。','Controls airflow into the APU inlet.','观察右后机身进气门边缘、铰线与贴合。','Inspect the right aft inlet door edges, hinge and fit.'],
  ['apu-exhaust','49','APU 尾喷口','APU Exhaust Outlet','aftEntry','将辅助动力装置排气引出尾锥。','Directs APU exhaust through the tailcone.','辨认喷口卷边及内壁，从侧后方对照热影响区。','Inspect the outlet rim and liner; identify the exhaust area.'],
  ['entry-door','52','客舱登机门','Passenger Entry Door','entry','提供客舱出入口。','Provides access to the cabin.','观察门框、把手与门槛。','Inspect the frame, handle and sill.'],
  ['service-door','52','客舱服务门','Cabin Service Door','service','提供客舱勤务出入口。','Provides access for cabin servicing.','观察盖边、封严与把手位置。','Inspect the door edge, seal and handle position.'],
  ['cargo-door','52','货舱门','Cargo Door','cargo','封闭下货舱开口。','Closes the lower cargo compartment opening.','观察门边与曲面蒙皮的贴合。','Inspect the fit of the door to the curved fuselage skin.'],
  ['overwing-exit','52','翼上应急出口','Overwing Emergency Exit','exits','提供机翼上方的撤离通路。','Provides an escape route onto the wing.','观察门框与外部识别标记。','Locate the frame and exterior markings.'],
  ['radome','53','雷达罩','Radome','quarter','覆盖机鼻气象雷达天线。','Covers the weather radar antenna.','观察表面、搭接处和防雷条。','Inspect the surface, joint and diverter strips.'],
  ['ice-detector','30','结冰探测器','Ice Detector','probes','探头感知积冰。','The probe detects ice accretion.','辨认前机身上的探头和安装座。','Locate the sensor and its mounting base.'],
  ['oxygen-blowout-disc','35','机组氧气超压释放指示片','Crew Oxygen Overboard Discharge Indicator','probes','绿色指示片标出机组氧气系统的过压排放口。','The green disc marks the crew oxygen overboard discharge outlet.','在右前机身找到绿色指示片和氧气标牌。','Locate the green disc and oxygen placard on the forward right fuselage.'],
  ['ee-bay-access','52','前电子设备舱口','Electrical and Electronic Equipment Bay Access','nosebay','提供通往电子设备舱的外部通道。','Provides external access to the equipment bay.','沿门框找到手柄和锁扣。','Locate the handle and catches along the door frame.'],
  ['ram-air-exhaust','21','冲压空气排气百叶','Ram Air Exhaust Louvers','bellyPanels','将流经空调热交换器的冷却空气排出机外。','Discharges cooling air from the pack heat exchangers.','与前方可动的冲压进气门对照观察。','Compare the louvers with the ram air inlet door ahead.'],
  ['fairing-access','53','翼身整流罩检查盖','Wing-to-Body Fairing Access Panels','bellyPanels','提供整流罩内设备的检查通道。','Provides access to equipment inside the fairing.','沿排布检查盖板接缝和扣件。','Trace the panel boundaries and fasteners.'],
  ['belly-antennas','34','机腹航电天线','Lower Fuselage Avionics Antennas','ventral','机腹设有应答机、测距和无线电高度表等天线。','Ventral installations include transponder, DME and radio altimeter antennas.','辨认突出的天线与齐平的收发天线板。','Compare blade antennas with flush transmitting and receiving panels.'],
  ['crown-antennas','34','机背航电天线','Upper Fuselage Avionics Antennas','dorsal','机背装有通信和导航天线。','The upper fuselage carries communication and navigation antennas.','对照卫星导航天线罩与刀状天线的外形。','Compare the GPS antenna covers with the blade antennas.'],
  ['drain-mast','38','加热排液桅杆','Heated Drain Mast','ventral','将排水导离机身，桅杆加热用于防冰。','The heated mast directs drain water clear of the fuselage.','辨认排液口与邻近警示标识。','Locate the discharge opening and nearby markings.'],
  ['pressure-relief','21','正压释压活门','Positive Pressure Relief Valve','outflow','用于限制座舱正压差。','Limits positive cabin differential pressure.','对照两个凹入口和相邻的外流活门。','Identify both recessed ports beside the outflow valve.'],
  ['apu-oil-cooler','49','APU 滑油冷却器排气口','APU Oil Cooler Exhaust','aftService','将流过滑油冷却器的空气排出尾段。','Discharges air from the APU oil cooler.','从尾部侧面观察格栅和口沿。','Inspect the louvers and rim from the side.'],
  ['tailcone-access','53','尾锥检查盖','Tailcone Access Panels','aftService','提供尾锥检查通道。','Provides access to the tailcone.','辨认盖板接缝、铰链与锁扣。','Identify the panel seams, hinges and catches.'],
  ['fan-cowl','71','风扇包皮','Fan Cowl Door','inlet','打开后可接近风扇机匣上的附件。','Opens to provide access to fan case accessories.','对照关合、正常支撑和模拟未锁闭状态。','Compare closed, supported-open and simulated unlatched positions.'],
  ['fan-case','71','风扇机匣','Fan Case','inlet','包围风扇并承载外部附件。','Surrounds the fan and supports external accessories.','开包皮后辨认机匣与附件。','Identify the case and mounted accessories with the cowls open.'],
  ['nacelle-chine','71','短舱内侧导流片','Nacelle Strake (Chine)','inlet','改善短舱附近进入机翼区域的气流。','Influences airflow from the nacelle toward the wing.','核对内侧位置及根部安装。','Check the inboard position and mounting root.'],
  ['agb','72','附件齿轮箱','Accessory Gearbox (AGB)','inlet','向发动机附件传递轴功率。','Transmits shaft power to engine accessories.','开包皮辨认齿轮箱与所连附件。','Identify the gearbox and attached accessories.'],
  ['idg','24','整体驱动发电机','Integrated Drive Generator (IDG)','inlet','将发动机的机械功转换为电力。','Converts mechanical input into aircraft electrical power.','观察壳体与附件齿轮箱的相对位置。','Inspect the housing location relative to the gearbox.'],
  ['oil-tank','79','发动机滑油箱与视油镜','Engine Oil Tank and Sight Glass','inlet','储存回路滑油并提供油量观察位置。','Stores engine oil and provides a quantity indication.','在打开的包皮内寻找油箱和视油镜。','Locate the tank and sight glass inside the open cowl.'],
  ['hold-open-strut','71','风扇包皮撑杆','Fan Cowl Hold-Open Strut','inlet','支撑打开的包皮门。','Supports the cowl door in the open position.','观察撑杆两端与门和机匣的连接。','Trace the strut from its door attachment to its support.']
];
export const catalog=Object.fromEntries(rows.map(([id,ata,zh,en,photo,fnZh,fnEn,checkZh,checkEn])=>[id,{id,ata,photo,name:{zh,en},purpose:{zh:fnZh,en:fnEn},check:{zh:checkZh,en:checkEn}}]));
const doorTypes={
  door:['entry-door','观察门体内收抬升、铰链臂前摆及门槛滑梯挂杆。','Follow the inward unseating, hinge arm and slide girt fittings.'],
  cargo:['cargo-door','沿舱内导轨观察门体向内上方收纳。','Follow the inward travel into the overhead cargo tracks.'],
  exit:['overwing-exit','观察上铰链与门扇两端的气弹簧连接。','Trace the top hinge and the attachments of the gas strut.']
};
export function registerPanelTerms(entries){
  for(const p of entries){
    if(catalog[p.id])continue;
    const family=doorTypes[p.id.split('-')[0]];
    const pack=p.id.startsWith('pack-');
    const oil=p.id.startsWith('oil-access-'),lockout=p.id.startsWith('tr-lockout-');
    const item=oil?{...catalog['oil-tank'],
      purpose:{zh:'打开小门可看到滑油加注盖和油位视窗。',en:'The access door exposes the oil filler and sight glass.'},
      check:{zh:'观察小门、锁扣与门后的油箱。',en:'Locate the latch, filler cap and oil level window.'}
    }:lockout?{ata:'78',photo:'reverser',
      purpose:{zh:'为反推锁定机构提供检查通道。',en:'Provides access to the thrust reverser lockout mechanism.'},
      check:{zh:'辨认盖板铰链、锁扣与内侧锁定机构。',en:'Identify the hinge, latch and lockout mechanism.'}
    }:p.cowlKind==='fan-cowl'?catalog['fan-cowl']:p.cowlKind==='core-cowl'?{
      ata:'78',photo:'reverser',
      purpose:{zh:'两扇 C 型反推罩绕吊架上方的铰链向外翻起，露出核心机外壁。',en:'The two thrust reverser halves hinge upward at the pylon to expose the engine core.'},
      check:{zh:'从短舱侧面观察上铰链、两半流道和开启后露出的核心机。',en:'Inspect the upper hinges, the two duct halves and the exposed core.'}
    }:family?catalog[family[0]]:{
      ata:'21',photo:'bellyPanels',
      purpose:pack?{zh:'提供空调组件维护通道。',en:'Provides access to the air conditioning pack.'}:
        {zh:'调节流经热交换器的冲压空气。',en:'Controls ram airflow through the pack heat exchanger.'},
      check:pack?{zh:'对照水分离器、空气循环机和换热器的相对位置。',en:'Identify the water separator, air cycle machine and heat exchanger.'}:
        {zh:'观察进气唇口、活动门与周边整流罩。',en:'Identify the inlet lip, movable door and adjacent fairing.'}
    };
    catalog[p.id]={...item,id:p.id,name:{zh:p.label,en:p.en},check:family?{zh:family[1],en:family[2]}:item.check};
  }
}
export const photoTerms={
  profile:['06','整机左侧','Left profile'],quarter:['06','整机右前方','Right forward quarter'],wing:['06','右主翼全景','Right wing overview'],
  wingUpper:['27','翼上观察','Upper wing'],wingLower:['27','翼下观察','Wing underside'],tailControls:['27','尾舵后视','Tail flight controls'],
  windshield:['56','驾驶舱风挡','Flight deck windshields'],flightDeck:['56','驾驶舱内视','Flight deck interior'],
  portsLeft:['34','左侧静压孔','Left static ports'],portsRight:['34','右侧静压孔','Right static ports'],groundPower:['24','地面电源盖','External power cover'],
  bellyPanels:['21','机腹勤务口盖','Belly service panels'],outflow:['21','后排气活门','Aft outflow valve'],
  nosegear:['32','前起落架','Nose landing gear'],maingear:['32','主起落架','Main landing gear'],nosebay:['32','前轮舱','Nose wheel well'],mainbay:['32','主轮舱','Main wheel well'],baydetail:['32','主轮舱内部','Main wheel well fittings'],
  entry:['52','左前登机门','Forward entry door'],service:['52','右前服务门','Forward service door'],rivets:['53','门框铆钉','Door surround rivets'],cabinWindows:['56','客舱舷窗','Cabin windows'],
  exits:['52','翼上出口','Overwing exits'],aftEntry:['52','左后登机门','Aft entry door'],aftService:['52','右后服务门','Aft service door'],cargo:['52','前货舱门','Forward cargo door'],aftcargo:['52','后货舱门','Aft cargo door'],
  probes:['34','机头探头','Nose probes'],dorsal:['23','机背天线','Dorsal antennas'],ventral:['23','机腹天线','Ventral antennas'],
  root:['33','翼根灯','Wing root light'],inlet:['71','发动机进气口','Engine inlet'],reverser:['78','反推装置','Thrust reverser']
};
export function localized(pair,lang){return lang==='en'?pair.en:lang==='bi'?pair.zh+' · '+pair.en:pair.zh}

export const viewChecks={
  profile:'Compare the fuselage profile and the tailplane incidence.',quarter:'Compare the nose, wings and ground attitude.',
  wing:'Follow the span from root to standard wingtip.',root:'Locate the landing light in the inboard leading edge.',inlet:'Inspect the inlet lip, spinner and fan blades.',
  reverser:'Compare the fixed fan cowl with the translating sleeve and exposed cascade.',
  wingUpper:'Compare roll-assist flight spoilers with all six speedbrake panels.',wingLower:'Trace the inboard Krueger flaps and outboard slats.',
  tailControls:'Compare stabilizer trim, elevator deflection and rudder movement.',windshield:'Inspect the wipers, seals and windscreen frames.',
  flightDeck:'Identify the two control wheels, display units, thrust levers and windshield post.',
  portsLeft:'Inspect the left static ports and their paint-free surface.',portsRight:'Inspect the right static ports and their paint-free surface.',
  groundPower:'Locate the external power receptacle door on the right forward fuselage.',bellyPanels:'Distinguish the conditioned-air and pneumatic connections from the pack access doors.',
  outflow:'Locate the outflow valve flap and frame below the right aft service door.',nosegear:'Compare the dual nose wheels, steering hardware and torque links.',
  maingear:'Inspect the main wheel faces, brake assemblies and attachment points.',nosebay:'Look between the doors at the well frames, strut and bay walls.',
  mainbay:'Look through the main gear opening at the structural frames, lines and containers.',baydetail:'Trace the lines, clamps and fittings on the main wheel well walls.',
  entry:'Inspect the forward entry door sill, handle and hinges.',service:'Identify the forward service door hinges, handle and sill.',
  rivets:'Follow the fastener rows around the door frame and skin joint.',cabinWindows:'Compare the flush window plugs with glazed cabin windows.',
  exits:'Identify both overwing exits by their perimeter and exterior markings.',aftEntry:'Inspect the aft entry door behind the last cabin window.',
  aftService:'Identify the aft service door and the outflow valve below it.',cargo:'Inspect the forward cargo door handle and skin joint.',
  aftcargo:'Follow the aft cargo door contour around the narrowing lower fuselage.',probes:'Distinguish the pitot probes from the AOA vane and static ports.',
  dorsal:'Locate the dorsal blade and low-profile antenna housings.',ventral:'Inspect the ventral antenna bases and adjacent skin.'
};

// Camera targets and distances use the same inch datums as the source drawing.
export const photoViews={
  reverser:{part:'engine',anchor:[578,753,192],direction:[-.24,.18,.97],distance:525,height:211,aspect:1.46,at:[.48,.52],title:'左发反推',note:'从侧面观察滑套与固定前罩之间露出的叶栅。点选发动机可查看挡流门。'},
  wingUpper:{part:'wing',anchor:[729,815,353],direction:[.65,.86,.62],distance:840,height:436,aspect:1.65,at:[.50,.50],title:'翼面俯视',note:'操作副翼时，上偏一侧的四块飞行扰流板随之升起。单独推起扰流板滑块，可对照两侧全部六块面板的动作。'},
  wingLower:{part:'wing',anchor:[685,800,244],direction:[.42,-.92,.61],distance:650,height:270,aspect:1.65,at:[.50,.50],title:'前缘与翼下机构',note:'从发动机向翼根看，克鲁格襟翼由翼下翻出。向翼尖看，四段缝翼沿导轨伸出。'},
  tailControls:{part:'tail',anchor:[1375,984,28],direction:[1,.45,.80],distance:780,height:365,aspect:1.5,at:[.50,.50],title:'尾舵后视',note:'左右偏转方向舵，或让两侧升降舵一起抬起、压下。平尾配平会带动整片水平安定面。'},
  windshield:{part:'airframe',anchor:[13,848,12],direction:[-.78,.18,.60],distance:258,height:63,aspect:1.52,at:[.50,.51],paintSide:1,title:'驾驶舱风挡',note:'沿前窗下沿可看到雨刷转轴、折臂和刮片。从斜上方透过风挡可见两只驾驶盘和中央油门杆，转到侧窗后方可看见朝向机组的仪表面。'},
  flightDeck:{part:'airframe',anchor:[19,839,0],direction:[1,.59,0],distance:39.6,height:57,aspect:1.52,at:[.50,.50],title:'驾驶舱内视',note:'两侧各有一个驾驶盘。由外向内可见主飞行显示器和导航显示器，中间上方显示发动机参数。两根白色推力手柄位于双座之间。'},
  portsLeft:{part:'airframe',anchor:[201,826,71],direction:[-.10,.035,.995],distance:161,height:85,aspect:1.6,at:[.52,.50],paintSide:1,title:'左侧主静压孔',note:'前登机门后、客舱窗下方，椭圆金属盘上有两个上下排列的取压孔。切换紫孔雀和鲸鲨涂装，可以对照孔盘与孔雀颈部、第一道鱼鳃的位置。'},
  portsRight:{part:'airframe',anchor:[199,826,-71],direction:[-.10,.035,-.995],distance:161,height:85,aspect:1.6,at:[.48,.50],paintSide:-1,title:'右侧主静压孔',note:'右前服务门后也有一块双孔静压盘。两孔采集机身表面静压，孔盘与周围漆面近乎齐平。'},
  groundPower:{part:'airframe',anchor:[34,796,-49],direction:[-.14,-.17,-.98],distance:98,height:38,aspect:1.45,at:[.5,.5],paintSide:-1,title:'地面电源接口盖',note:'右前机身下部的小盖保护地面电源插座，停场时可在这里连接地面供电设备。打开盖板可观察插座针脚和指示灯。'},
  bellyPanels:{part:'airframe',anchor:[580,744,0],direction:[.09,-1,-.035],distance:203,height:169,aspect:1.45,at:[.5,.5],roll:85,title:'机腹勤务与检修盖板',note:'机腹中线的椭圆盖对应地面预调空气接口，右侧窄长盖对应高压气源接口。向后可见两侧空调组件检修门的阶梯形边缘与周边快卸锁扣。分缝、尺寸及锁扣间距按实拍近似。'},
  outflow:{part:'airframe',anchor:[1185,793,-42],direction:[.16,-.58,-.80],distance:96,height:43,aspect:1.45,at:[.50,.51],paintSide:-1,title:'后部排气活门',note:'右后服务门下方，排气活门调节客舱空气排出量。斜看红框内可以看到活门叶片和后方的通道。切换开度可观察两片锯齿闸板的相对运动。'},
  nosegear:{part:'gear',anchor:[90,731,0],direction:[-.982,.18,.065],distance:164,height:61,aspect:1.25,at:[.50,.51],title:'前起落架',note:'双轮中心距 16 英寸。两只轮胎之间上方可见滑行灯。绕到后侧能看到防扭臂，向上看可见舱门内侧。'},
  maingear:{part:'gear',anchor:[699,745,110],direction:[.78,-.14,.61],distance:186,height:125,aspect:1.17,at:[.50,.50],title:'主起落架',note:'同侧两只主轮的中心距为 34 英寸。外轮有轮毂罩，刹车组件位于车轮内侧。可旋转查看折叠撑杆与支柱的连接。'},
  nosebay:{part:'gear',anchor:[64,775,0],direction:[.16,-1,.055],distance:72,height:91,aspect:1.28,at:[.50,.50],title:'前轮舱',note:'从两扇舱门之间向上看，可以沿舱口看到舱壁、横框和支柱。舱内构件按可见外形近似布置。'},
  mainbay:{part:'gear',anchor:[701,778,32],direction:[.12,-1,-.07],distance:76,height:84,aspect:1.28,at:[.50,.5],title:'主轮舱',note:'从圆形轮口向内看，可见舱壁框架、管路和容器。737 NG 的主轮收起后，外侧轮毂罩朝向机腹。舱内布置参考实拍。'},
  baydetail:{part:'gear',anchor:[705,784,34],direction:[.40,-.78,.46],distance:36,height:48,aspect:1.22,at:[.5,.5],title:'主轮舱内部',note:'近看容器的环箍、管束上的卡箍和横向接头。各机的设备布置会有差异，这里展示照片可辨认的外观特征。'},
  // Fit the same airframe in report photos 29 and 30. The near wingtip and
  // the far main wheel provide depth constraints unavailable in a side view.
  profile:{part:'all',anchor:[700,820,0],direction:[-.25929,-.02479,.96548],distance:1444.2,height:596.8,aspect:3,at:[.4979,.6311],roll:-.48},
  quarter:{part:'all',anchor:[700,820,0],direction:[-.85677,-.03255,-.51466],distance:1434.25,height:608.6,aspect:1200/407,at:[.48916,.56361],roll:.385},
  wing:{part:'wing',anchor:[459,758.5,-191.5],direction:[-.912,-.015,-.411],distance:1723,height:186,aspect:1521/412,at:[.834,.619],roll:.79},
  root:{part:'wing',anchor:[522,795,-90.6],direction:[-.976,-.054,-.211],distance:447,height:103,aspect:1200/489,at:[.158,.26]},
  // OE-LNT's EXIF gives 187 mm full-frame equivalent, about 7.37 degrees vertically.
  inlet:{part:'engine',anchor:[459,758.5,-191.5],direction:[-.852,-.012,-.523],distance:739,height:95,aspect:3872/2592,at:[.568,.507],roll:1.5},
  entry:{part:'airframe',anchor:[130,843,64],direction:[-.24,.08,.97],distance:178,height:96,aspect:1.22,at:[.50,.50],title:'左前登机门',note:'观察门框周围的齐平铆钉、圆形观察窗、收起的外把手和门槛。右前服务门的位置和尺寸另按波音图册定位。'},
  service:{part:'airframe',anchor:[116,840,-64],direction:[-.14,.10,-.98],distance:175,height:97,aspect:1.22,at:[.50,.50],title:'右前服务门',note:'对照右前门实拍，可以沿门顶的雨槽找到前侧两处铰链接缝，再看窗下的嵌入式把手和底部防擦板。'},
  rivets:{part:'airframe',anchor:[146,816,69],direction:[.27,-.04,.96],distance:68,height:22,aspect:1.46,at:[.50,.50],title:'门框与蒙皮铆钉',note:'左前门下角的紧固件沿圆角排列，向后可见纵向搭接缝的双排错列铆钉。钉头中央透出本机漆色。排列和间距作外观示意。'},
  cabinWindows:{part:'airframe',anchor:[194,846,72],direction:[-.16,.04,.99],distance:156,height:44,aspect:1.8,at:[.50,.50],paintSide:1,title:'舷窗与封窗',note:'左前登机门后，第一块封窗沿用机身漆色，周围有一圈细缝。后方客舱窗可见窗框、深色密封边和玻璃。'},
  exits:{part:'airframe',anchor:[608,842,74],direction:[.14,.24,.96],distance:173,height:84,aspect:1.3,at:[.50,.50],title:'翼上应急出口',note:'每扇出口门各有一扇舷窗，窗上方是齐平的外部按压面板。可对照门缝、外圈识别线和两扇门之间的蒙皮。'},
  aftEntry:{part:'airframe',anchor:[1166,842,61],direction:[-.13,.03,.99],distance:243,height:103,aspect:1.5,at:[.50,.50],paintSide:1,title:'左后登机门',note:'最后一扇客舱窗与后门之间留有一段蒙皮。左后门与右后服务门处于同一个纵向站位，左侧门顶更高。'},
  aftService:{part:'airframe',anchor:[1166,842,-61],direction:[-.13,.03,-.99],distance:243,height:103,aspect:1.5,at:[.50,.50],paintSide:-1,title:'右后服务门',note:'右后门与左后门同宽，门顶更低。下方的排气活门有独立的外部轮廓。'},
  cargo:{part:'airframe',anchor:[268,778,-55],direction:[-.18,-.42,-.89],distance:144,height:77,aspect:1.28,at:[.50,.50],title:'右前货舱门',note:'前货舱门沿下机身弧面包覆。门边两侧的紧固件、锁柄凹槽和门缝可以分别辨认。'},
  aftcargo:{part:'airframe',anchor:[1032.5,778,-56],direction:[.15,-.32,-.94],distance:151,height:80,aspect:1.28,at:[.50,.50],title:'右后货舱门',note:'后货舱门位于主翼后方。门板沿向尾部收拢的机身曲面铺设，轮廓单独取形。'},
  probes:{part:'airframe',anchor:[8,818,-37],direction:[-.37,.02,-.93],distance:132,height:65,aspect:1.36,at:[.50,.50],paintSide:-1,title:'右侧机头探头',note:'上方两根金属管是主用和备用皮托管，用于感受总压。下方的短叶片感受迎角。转到左侧还可见总温探头。'},
  dorsal:{part:'airframe',anchor:[216,904,0],direction:[-.32,.42,.85],distance:165,height:53,aspect:1.65,at:[.50,.50],title:'机背天线',note:'刀片形通信天线旁是低矮的卫星导航天线罩。这里展示常见外形，实际布置随飞机选装而异。'},
  ventral:{part:'airframe',anchor:[380,744,0],direction:[-.34,-.48,.81],distance:144,height:55,aspect:1.32,at:[.50,.50],title:'机腹天线',note:'从斜下方可见刀片天线、流线形底座与蒙皮之间的密封边。机腹前后两处展示常见通信天线外形。'}
};
