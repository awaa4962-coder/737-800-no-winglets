import {el} from './viewer-dom.js';

const scopes=[
  ['all','全部','All'],['nose','机头','Nose'],['belly','机腹','Belly'],['wing','机翼','Wing'],
  ['tail','后机身','Aft fuselage'],['cabin','客舱门','Cabin doors'],
  ['cargo','货舱门','Cargo doors'],['exit','翼上出口','Overwing exits'],['engine','发动机维修包皮','Engine access cowls']
];
function region(entry){
  if(entry.cowlKind||entry.region==='engine')return 'engine';
  if(entry.id.startsWith('door-'))return 'cabin';
  if(entry.id.startsWith('cargo-'))return 'cargo';
  if(entry.id.startsWith('exit-'))return 'exit';
  if(entry.id==='radome'||entry.id==='external-power')return 'nose';
  if(entry.id==='pressure-refuel')return 'wing';
  if(['lavatory-service','potable-water','apu-inlet','outflow-valve'].includes(entry.id))return 'tail';
  return 'belly';
}
function button(text){
  const b=document.createElement('button');b.type='button';b.textContent=text;return b;
}
export function createPanelControls({panels,picker,inspect,selected,tr,invalidate,instant,beginMotion,customSetting,cowlOpen,toggleCowl}){
  const scope=el('panel-scope'),list=el('panel-items'),cardToggle=el('inspect-toggle'),status=el('panel-feedback');
  const slider=el('outflow-opening'),output=el('outflow-percent'),fullyOpen=el('outflow-fully-open');
  const pending=new Map();
  const scoped=()=>panels.entries.filter(p=>scope.value==='all'||region(p)===scope.value);
  const name=p=>tr(p.label,p.en);
  const fraction=p=>Number(pending.get(p.id)?.on??p.target);
  const open=p=>fraction(p)>0;
  const pressed=p=>fraction(p)===1?'true':open(p)?'mixed':'false';
  function sync(){
    for(const b of list.querySelectorAll('[data-panel-toggle]')){
      const p=panels.get(b.dataset.panelToggle);
      b.setAttribute('aria-pressed',pressed(p));
      b.textContent=open(p)?tr('关闭','Close'):tr('打开','Open');
      b.setAttribute('aria-label',b.textContent+' · '+name(p));
    }
    const id=selected(),entry=panels.get(id),fan=id==='fan-cowl';
    cardToggle.hidden=!entry&&!fan;
    if(entry||fan){
      const isOpen=fan?cowlOpen():open(entry);
      cardToggle.textContent=isOpen?tr('关闭此门盖','Close this door or panel'):tr('打开此门盖','Open this door or panel');
      cardToggle.setAttribute('aria-pressed',fan?String(isOpen):pressed(entry));cardToggle.dataset.panelTarget=id;
    }else delete cardToggle.dataset.panelTarget;
    const outflow=id==='outflow-valve';
    el('outflow-control').hidden=!outflow;
    fullyOpen.hidden=true;
    if(outflow){
      const percent=Math.round(100*fraction(entry));
      slider.value=String(percent);output.value=percent+'%';
      slider.setAttribute('aria-valuetext',output.value);
      fullyOpen.hidden=percent===0||percent===100;
    }
    const fuel=panels.get('pressure-refuel');
    if(fuel){
      const opened=open(fuel),oldButton=el('fuel-open');
      oldButton.setAttribute('aria-pressed',String(opened));
      oldButton.textContent=opened?tr('关闭加油面板','Close refueling panel'):tr('打开加油面板','Open refueling panel');
    }
    for(const button of document.querySelectorAll('button[data-cowl]')){
      const entry=panels.get('fan-cowl-'+(Number(button.dataset.cowl)===1?'left':'right'));
      if(entry)button.setAttribute('aria-pressed',String(open(entry)));
    }
  }
  async function command(entry,on){
    if(!entry)return;
    const request={on};pending.set(entry.id,request);
    customSetting();beginMotion?.();sync();
    try{
      await panels.set(entry.id,on,instant());
    }catch(e){
      status.textContent=tr('部件载入失败，可再次操作。','Could not load the part. Try again.');
      throw e;
    }finally{
      if(pending.get(entry.id)===request)pending.delete(entry.id);
      sync();picker.boundsChanged();invalidate();
    }
  }
  function toggle(id){
    const entry=panels.get(id);
    if(entry)command(entry,!open(entry)).catch(()=>{});
  }
  function buildList(){
    list.replaceChildren();status.textContent='';
    for(const p of scoped()){
      const row=document.createElement('div'),label=button(name(p)),action=button('');
      label.dataset.panelId=p.id;action.dataset.panelToggle=p.id;
      label.onclick=()=>inspect(p.id,null,true);
      const intent=()=>p.intent?.().catch(()=>{});
      label.onpointerenter=label.onfocus=()=>{intent();picker.previewPanel(p);invalidate();};
      action.onpointerenter=action.onfocus=intent;
      label.onpointerleave=label.onblur=()=>{picker.previewPanel(null);invalidate();};
      action.onclick=()=>toggle(p.id);row.append(label,action);list.append(row);
    }
    sync();
  }
  function translate(){
    const prior=scope.value||'all';scope.replaceChildren();
    for(const [id,zh,en] of scopes){
      if(id!=='all'&&!panels.entries.some(p=>region(p)===id))continue;
      const option=new Option(tr(zh,en),id);option.dataset.panelScope=id;scope.add(option);
    }
    scope.value=prior;buildList();
  }
  function bulk(on){
    const changed=scoped().filter(p=>fraction(p)!==Number(on));
    if(!changed.length)return;
    status.textContent='';
    Promise.all(changed.map(p=>command(p,on))).catch(()=>{});
  }
  scope.onchange=buildList;el('panels-open').onclick=()=>bulk(true);el('panels-close').onclick=()=>bulk(false);
  cardToggle.onclick=()=>selected()==='fan-cowl'?toggleCowl():toggle(selected());
  slider.oninput=slider.onchange=()=>{
    const entry=panels.get('outflow-valve'),next=slider.valueAsNumber/100;
    if(selected()===entry.id&&next!==fraction(entry))command(entry,next).catch(()=>{});
  };
  fullyOpen.onclick=()=>command(panels.get('outflow-valve'),1).catch(()=>{});
  return {sync,toggle,translate,reset(){pending.clear();panels.reset(instant());status.textContent='';sync();}};
}
