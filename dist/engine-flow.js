// Stations use SI units in the engine-fixed frame. Positions are schematic metres.
import {coldExit,studyX} from './bypass-duct.js';
import {frameStart,hotExit,hotStreamRadius} from './engine-shell.js';
export const conditions = {
  cruise: {name:'巡航示例', detail:'11 000 m · 来流 M 0.78', ambient:216.65, flightMach:.78},
  ground: {name:'地面静止示例', detail:'海平面 · 无风 · 发动机运转', ambient:288.15, flightMach:0}
};

// Each pair is [representative axial Mach, total temperature in K]. These are
// assumed teaching points, not an OEM engine deck. The first two share inlet Tt.
export const stations = [
  {id:'free',name:'远前方来流',stream:'common',x:studyX(457.2),r:.55, cruise:[.78,null],ground:[0,null], note:'在发动机坐标系观察上游空气。地面无风时远前方为零，靠近运转的风扇才逐渐加速。'},
  {id:'fan',name:'风扇前缘',stream:'common',x:studyX(496.4),r:.65, cruise:[.48,null],ground:[.40,null], note:'进气道将空气引向风扇。风扇接受低压轴的功，给气流增压，随后空气分入内涵和外涵。'},
  {id:'fanGuide',name:'风扇出口导向叶',stream:'bypass',x:studyX(511.9),r:.70,cruise:[.52,278],ground:[.44,321],note:'在分流唇外侧，风扇推动的空气穿过一圈固定导向叶。导向叶减小气流的旋转，使它沿外涵道向后流。'},
  {id:'bypass',name:'外涵道中段',stream:'bypass',x:studyX(545.3),r:.77,cruise:[.48,278],ground:[.41,321],note:'蓝色箭头沿核心机整流罩与短舱衬壁之间的环形空间向后移动。外侧白色蒙皮与衬壁在剖口处共同勾出短舱的截面。'},
  {id:'coldJet',name:'外涵喷口',stream:'bypass',x:coldExit,r:.70,cruise:[1,278],ground:[.74,321],note:'冷流从短舱后缘与核心机整流罩之间的环形喷口排出。继续向后才到核心热喷口。巡航示例取喷口 M 1.00，真实速度随工况变化。'},
  {id:'booster',name:'增压级出口',stream:'core',x:studyX(527.9),r:.39,cruise:[.43,335],ground:[.40,357],note:'进入内涵的空气先通过三级增压级。增压级与风扇、低压涡轮连接在同一根低压轴上。'},
  {id:'compressor',name:'高压压气机出口',stream:'core',x:studyX(566.2),r:.32,cruise:[.31,696],ground:[.28,680],note:'九级压气机交替排列转子与静子，逐级增压、升温。出口后方的扩压段再降低进入燃烧室的速度。'},
  {id:'diffuser',name:'燃烧室扩压段出口',stream:'core',x:studyX(573.9),r:.35,cruise:[.13,696],ground:[.12,680],note:'扩压后的空气较慢，随后分别进入燃烧区和冷却、掺混通道。此处读数取扩压段出口的截面代表值。'},
  {id:'burner',name:'燃烧室出口',stream:'core',x:studyX(589.4),r:.36,cruise:[.22,1420],ground:[.20,1330],gas:true,note:'燃油与部分空气混合燃烧，随后掺入较冷空气。此处显示混合燃气离开火焰筒时的速度。'},
  {id:'hpt',name:'高压涡轮出口',stream:'core',x:studyX(598.2),r:.36,cruise:[.42,1100],ground:[.39,1040],gas:true,note:'一级高压涡轮从燃气中取功，通过高压轴驱动前方九级高压压气机。导向叶片固定，转子随轴转动。'},
  {id:'lpt',name:'低压涡轮出口',stream:'core',x:frameStart,r:hotStreamRadius(frameStart),cruise:[.42,800],ground:[.36,760],gas:true,note:'燃气继续膨胀，经过四级低压涡轮。它通过内侧的低压轴把功传回风扇和增压级。'},
  {id:'hotJet',name:'核心喷口',stream:'core',x:hotExit,r:hotStreamRadius(hotExit),cruise:[.94,800],ground:[.68,760],gas:true,note:'橙色燃气穿过涡轮后框架的支柱之间，从主喷口内壁和中央尾锥之间排出。外涵冷流在它前方的另一圈喷口排出。'}
];
export function reading(station,key){
  const condition=conditions[key];
  const [mach,total]=station[key];
  const gamma=station.gas?1.33:1.40;
  const inletTotal=condition.ambient*(1+.2*condition.flightMach**2);
  const temperature=(total??inletTotal)/(1+(gamma-1)*mach**2/2);
  const soundSpeed=Math.sqrt(gamma*287.05*temperature);
  return {mach,temperature,soundSpeed,kmh:mach*soundSpeed*3.6};
}
export const route = {
  all:stations.map(s=>s.id),
  core:stations.filter(s=>s.stream!=='bypass').map(s=>s.id),
  bypass:stations.filter(s=>s.stream!=='core').map(s=>s.id)
};
